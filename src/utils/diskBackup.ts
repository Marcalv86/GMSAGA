import { Project, Chat, ProjectFile } from '../types';
import { getDB } from './fileStorage';
import {
  getStoredApiKeys,
  getStoredKeyRotationMode,
  getStoredModel,
  getStoredBackgroundModel,
  getStoredSafetyLevel,
  getStoredThinkingLevel,
  getStoredTemperature,
  getStoredTopP,
  getStoredAutoFailover
} from './geminiHelper';
import { leerMesa } from './mesaStorage';
import { logError, logWarn } from './logger';

/** Detecta el NotFoundError de Chrome/Edge cuando la carpeta vinculada se movió, borró o caducó. */
export function isFolderNotFoundError(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null | undefined;
  return (
    e?.name === 'NotFoundError' ||
    /requested file or directory could not be found/i.test(String(e?.message || err || ''))
  );
}

/**
 * Copia automática de la campaña a una carpeta real del disco.
 *
 * El navegador sigue siendo donde se trabaja; esto es la red de seguridad. Se usa
 * la File System Access API: la usuaria elige una carpeta una sola vez, el
 * identificador se guarda en IndexedDB y a partir de ahí la app puede escribir
 * ficheros ahí dentro.
 *
 * Dos límites que no dependen de nosotros:
 *  - El selector de carpeta hoy solo existe en navegadores Chromium (Chrome,
 *    Edge) de escritorio y Android. En Firefox, Safari y iOS no está.
 *  - El permiso de escritura se pierde al cerrar todas las pestañas del sitio.
 *    El identificador sobrevive, pero hay que reconfirmar con un clic. Es a
 *    propósito: ninguna web puede escribir en el disco sin que lo autorices.
 */

const APP_STORE = 'app_data';
const HANDLE_KEY = 'disk_backup_dir';

type DirHandle = FileSystemDirectoryHandle;

// Se guarda también en memoria: es lo que se usa durante la sesión, y así una
// escritura no depende de volver a leer IndexedDB cada vez.
let cachedHandle: DirHandle | null | undefined;

export function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function isDiskBackupSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as any).showDirectoryPicker === 'function' &&
    !isRunningInIframe()
  );
}

// Abrir la base es cosa de fileStorage: es quien crea los almacenes. Abrirla aquí
// por separado creaba una base vacía si esta llamada llegaba primero.
const openDB = getDB;

async function readHandle(): Promise<DirHandle | null> {
  if (cachedHandle !== undefined) return cachedHandle;
  try {
    const db = await openDB();
    return await new Promise(resolve => {
      const tx = db.transaction(APP_STORE, 'readonly');
      const get = tx.objectStore(APP_STORE).get(HANDLE_KEY);
      get.onsuccess = () => {
        const found: DirHandle | null = get.result?.handle ?? null;
        cachedHandle = found;
        resolve(found);
      };
      get.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeHandle(handle: DirHandle | null): Promise<void> {
  cachedHandle = handle;
  try {
    const db = await openDB();
    const tx = db.transaction(APP_STORE, 'readwrite');
    const store = tx.objectStore(APP_STORE);
    if (handle) store.put({ key: HANDLE_KEY, handle });
    else store.delete(HANDLE_KEY);
  } catch (err) {
    console.warn('No se pudo recordar la carpeta de copia:', err);
  }
}

/** Pide la carpeta a la usuaria. Requiere un clic suyo, no se puede automatizar. */
export async function chooseBackupFolder(): Promise<{ ok: boolean; name?: string; error?: string }> {
  if (isRunningInIframe()) {
    return {
      ok: false,
      error: 'El navegador bloquea la selección directa de carpetas en disco dentro de un marco integrado (iframe). Abre la aplicación en una pestaña independiente para activar el guardado en disco, o utiliza la pestaña "Copias JSON" para descargar tus campañas.'
    };
  }
  if (!isDiskBackupSupported()) {
    return { ok: false, error: 'Este navegador no admite la selección de carpetas en disco (File System Access API).' };
  }
  try {
    const handle: DirHandle = await (window as any).showDirectoryPicker({
      id: 'gmstudio-backup',
      mode: 'readwrite',
      startIn: 'documents'
    });
    await writeHandle(handle);
    return { ok: true, name: handle.name };
  } catch (err: any) {
    // Cancelar el diálogo no es un fallo que haya que reportar.
    if (err?.name === 'AbortError') return { ok: false };
    if (err?.name === 'SecurityError' || (err?.message && err.message.toLowerCase().includes('sub frame'))) {
      return {
        ok: false,
        error: 'El navegador bloquea el acceso a carpetas locales dentro de un marco integrado (iframe). Abre la app en una pestaña nueva o descarga una copia JSON.'
      };
    }
    return { ok: false, error: err?.message || 'No se pudo abrir la carpeta.' };
  }
}

export async function forgetBackupFolder(): Promise<void> {
  await writeHandle(null);
}

export async function getBackupFolderName(): Promise<string | null> {
  const handle = await readHandle();
  return handle?.name ?? null;
}

/**
 * Comprueba el permiso de escritura. Con `interactive` pide confirmación, cosa
 * que solo funciona dentro de un gesto de la usuaria (un clic).
 */
export async function checkBackupPermission(
  interactive = false
): Promise<'granted' | 'prompt' | 'denied' | 'none'> {
  const handle = await readHandle();
  if (!handle) return 'none';
  try {
    const opts = { mode: 'readwrite' } as any;
    let state = await (handle as any).queryPermission(opts);
    if (state !== 'granted' && interactive) {
      state = await (handle as any).requestPermission(opts);
    }
    return state;
  } catch {
    return 'denied';
  }
}

export function getCampaignFileName(projectName: string): string {
  const clean = projectName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_ ]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${clean || 'campana'}.gmstudio.json`;
}

function safeName(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9-_ ]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'campana'
  );
}

/**
 * Escribe la campaña completa en la carpeta elegida. Devuelve false sin ruido si
 * no hay carpeta o el permiso no está concedido: es una copia de seguridad, no
 * debe interrumpir la partida.
 */
/*
 * UNA ESCRITURA CADA VEZ, EN FILA.
 *
 * Nada impedía que dos guardados corrieran a la vez sobre el mismo archivo, y
 * en un móvil un doble toque en el botón es facilísimo. Dos `createWritable()`
 * abiertos sobre el mismo fichero se pisan, y lo que queda en disco no es la
 * copia de ninguno de los dos: es un archivo roto que solo se descubre el día
 * que hace falta.
 *
 * Con esto el segundo guardado espera al primero en vez de competir con él.
 */
let escrituraEnCurso: Promise<unknown> = Promise.resolve();

export async function writeCampaignToDisk(
  project: Project,
  chats: Chat[],
  files: ProjectFile[],
  targetFileName?: string
): Promise<{ written: boolean; fileName?: string; reason?: 'no-folder' | 'no-permission' | 'folder-missing' | 'error' | 'incompleta' }> {
  const miTurno = escrituraEnCurso.then(
    () => escribirCampanaAhora(project, chats, files, targetFileName),
    () => escribirCampanaAhora(project, chats, files, targetFileName)
  );
  escrituraEnCurso = miTurno.catch(() => undefined);
  return miTurno;
}

async function escribirCampanaAhora(
  project: Project,
  chats: Chat[],
  files: ProjectFile[],
  targetFileName?: string
): Promise<{ written: boolean; fileName?: string; reason?: 'no-folder' | 'no-permission' | 'folder-missing' | 'error' | 'incompleta' }> {
  const handle = await readHandle();
  if (!handle) return { written: false, reason: 'no-folder' };

  try {
    const state = await (handle as any).queryPermission({ mode: 'readwrite' });
    if (state !== 'granted') return { written: false, reason: 'no-permission' };

    const apiKeys = getStoredApiKeys();
    /*
     * La charla OOC con el Director también es la partida.
     *
     * Vive en su propia clave de localStorage, fuera del proyecto, y por eso
     * llevaba desde siempre quedándose fuera de las copias: se guardaba la
     * campaña entera —capítulos, documentos, memoria— y las decisiones que se
     * habían tomado hablando fuera de personaje desaparecían con el navegador.
     */
    const mesa = leerMesa(project.id);
    const payload = JSON.stringify(
      {
        ...project,
        chats,
        files,
        mesa: mesa.length > 0 ? mesa : undefined,
        apiKeys: apiKeys.length > 0 ? apiKeys : undefined,
        keyRotationMode: getStoredKeyRotationMode(),
        geminiSettings: {
          model: getStoredModel(),
          backgroundModel: getStoredBackgroundModel(),
          safetyLevel: getStoredSafetyLevel(),
          thinkingLevel: getStoredThinkingLevel(),
          temperature: getStoredTemperature(),
          topP: getStoredTopP(),
          autoFailover: getStoredAutoFailover()
        },
        exportadaEl: new Date().toISOString()
      },
      null,
      2
    );
    const fileName = targetFileName && targetFileName.trim() 
      ? (targetFileName.endsWith('.json') ? targetFileName.trim() : `${targetFileName.trim()}.json`)
      : `${safeName(project.name)}.gmstudio.json`;

    /*
     * ⚠️ EL ARCHIVO DE 0 BYTES.
     *
     * `getFileHandle({ create: true })` CREA el fichero vacío antes de que se
     * escriba un solo byte. Si a partir de ahí algo falla —y en un móvil falla:
     * el navegador manda la pestaña a segundo plano, la carpeta está
     * sincronizada y se mete por medio, se acaba el espacio— lo que queda en
     * disco es un archivo con el nombre correcto, la fecha de hoy y NADA
     * dentro. Y eso es lo peor que puede pasar con una copia de seguridad: no
     * que falle, sino que parezca que está.
     *
     * Antes el fallo solo iba a `console.warn`, que en un móvil no lo ve nadie.
     */
    if (!payload || payload.length < 2) {
      return { written: false, reason: 'error' };
    }

    const target = await handle.getFileHandle(fileName, { create: true });
    try {
      const writable = await target.createWritable();
      await writable.write(payload);
      await writable.close();
    } catch (err) {
      /*
       * Si no se pudo escribir, el hueco vacío que dejó `create: true` se
       * borra: un archivo de cero bytes con cara de copia es una trampa.
       */
      try {
        await (handle as any).removeEntry(fileName);
      } catch {
        /* Si tampoco se puede borrar, al menos se avisa abajo. */
      }
      logError('storage', 'No se pudo escribir la copia de la campaña en la carpeta', err, {
        projectName: project.name,
        details: `Archivo: ${fileName} · ${(payload.length / 1048576).toFixed(1)} MB`
      });
      return { written: false, reason: 'error', fileName };
    }

    /*
     * SE RELEE LO QUE SE ACABA DE ESCRIBIR.
     *
     * Una copia de seguridad que no se puede abrir es peor que no tener
     * copia: crees que la tienes. Y con documentos y retratos dentro, este
     * archivo se pone en decenas de megas, que es justo donde empiezan a
     * pasar cosas raras —el disco lleno, una carpeta sincronizada que se
     * mete por medio, un navegador que se queda sin memoria al serializar—.
     *
     * Releerlo y parsearlo cuesta un instante y convierte «he guardado»
     * en «he guardado y lo he comprobado». Si no cuadra, se dice AHORA, que
     * es cuando todavía se puede volver a intentar, y no dentro de un mes
     * cuando haga falta de verdad.
     */
    try {
      const comprobacion = await (await target.getFile()).text();
      if (comprobacion.length !== payload.length) {
        logError(
          'storage',
          'La copia en disco salió incompleta',
          new Error(`Esperados ${payload.length} caracteres, escritos ${comprobacion.length}`),
          {
            projectName: project.name,
            details: `Archivo: ${fileName} · esperado ${(payload.length / 1048576).toFixed(1)} MB · escrito ${(
              comprobacion.length / 1048576
            ).toFixed(1)} MB`
          }
        );
        return { written: false, reason: 'incompleta', fileName };
      }
      JSON.parse(comprobacion);
    } catch (err) {
      logError('storage', 'La copia se escribió pero no se puede releer', err, {
        projectName: project.name,
        details: `Archivo: ${fileName}`
      });
      return { written: false, reason: 'incompleta', fileName };
    }

    return { written: true, fileName };
  } catch (err: any) {
    if (isFolderNotFoundError(err)) {
      // Desvinculamos el identificador roto de IndexedDB para que no repita el error en cada guardado.
      await writeHandle(null);
      logWarn(
        'storage',
        'Carpeta local anterior desvinculada automáticamente',
        'La carpeta vinculada ya no existía, se movió o caducó el enlace en Windows. Se ha desvinculado para evitar errores repetidos; tu campaña sigue guardada en el navegador y puedes vincular otra carpeta desde Copias.'
      );
      return { written: false, reason: 'folder-missing' };
    }
    logError('storage', 'Falló el guardado de la campaña en la carpeta', err, {
      projectName: project.name
    });
    return { written: false, reason: 'error' };
  }
}

/**
 * Elimina un archivo de partida específico directamente de la carpeta de disco.
 */
export async function deleteCampaignFileFromDisk(
  fileName: string
): Promise<{ ok: boolean; error?: string }> {
  const handle = await readHandle();
  if (!handle) return { ok: false, error: 'No hay carpeta vinculada.' };

  try {
    const state = await (handle as any).queryPermission({ mode: 'readwrite' });
    if (state !== 'granted') {
      const req = await (handle as any).requestPermission({ mode: 'readwrite' });
      if (req !== 'granted') return { ok: false, error: 'Permiso de escritura no concedido.' };
    }

    if (typeof (handle as any).removeEntry === 'function') {
      await (handle as any).removeEntry(fileName);
      return { ok: true };
    } else {
      return { ok: false, error: 'Tu navegador no soporta la eliminación directa de archivos en disco.' };
    }
  } catch (err: any) {
    console.warn('Error borrando archivo de disco:', err);
    return { ok: false, error: err?.message || 'No se pudo eliminar el archivo de la carpeta.' };
  }
}

export interface DiskCampaignFile {
  name: string;
  size: number;
  lastModified: number;
  getFile: () => Promise<File>;
}

/**
 * Lista los archivos de campaña (.json / .gmstudio.json) guardados en la carpeta activa del disco.
 */
export async function listCampaignFilesFromDisk(): Promise<{
  ok: boolean;
  files: DiskCampaignFile[];
  error?: string;
  permissionNeeded?: boolean;
  folderMissing?: boolean;
}> {
  const handle = await readHandle();
  if (!handle) return { ok: false, files: [], error: 'No hay carpeta vinculada.' };

  try {
    const opts = { mode: 'read' } as any;
    let state = await (handle as any).queryPermission(opts);
    if (state !== 'granted') {
      return { ok: false, files: [], permissionNeeded: true };
    }

    const files: DiskCampaignFile[] = [];
    
    // Iteración compatible con entries() o values()
    if (typeof (handle as any).values === 'function') {
      for await (const entry of (handle as any).values()) {
        if (entry.kind === 'file') {
          const lower = entry.name.toLowerCase();
          if (lower.endsWith('.json') || lower.endsWith('.gmstudio.json')) {
            try {
              const fileObj: File = await (entry as FileSystemFileHandle).getFile();
              files.push({
                name: entry.name,
                size: fileObj.size,
                lastModified: fileObj.lastModified,
                getFile: () => (entry as FileSystemFileHandle).getFile()
              });
            } catch (e) {
              console.warn('Error leyendo archivo en disco:', entry.name, e);
            }
          }
        }
      }
    } else if (typeof (handle as any).entries === 'function') {
      for await (const [name, entry] of (handle as any).entries()) {
        if (entry.kind === 'file') {
          const lower = name.toLowerCase();
          if (lower.endsWith('.json') || lower.endsWith('.gmstudio.json')) {
            try {
              const fileObj: File = await (entry as FileSystemFileHandle).getFile();
              files.push({
                name,
                size: fileObj.size,
                lastModified: fileObj.lastModified,
                getFile: () => (entry as FileSystemFileHandle).getFile()
              });
            } catch (e) {
              console.warn('Error leyendo archivo en disco:', name, e);
            }
          }
        }
      }
    }

    // Ordenar del más recientemente modificado al más antiguo
    files.sort((a, b) => b.lastModified - a.lastModified);
    return { ok: true, files };
  } catch (err: any) {
    if (isFolderNotFoundError(err)) {
      await writeHandle(null);
      return {
        ok: false,
        files: [],
        folderMissing: true,
        error: 'La carpeta vinculada ya no existe o se movió y se ha desvinculado automáticamente.'
      };
    }
    console.warn('Error listando archivos de carpeta en disco:', err);
    return { ok: false, files: [], error: err?.message || 'No se pudieron listar los archivos de la carpeta.' };
  }
}

