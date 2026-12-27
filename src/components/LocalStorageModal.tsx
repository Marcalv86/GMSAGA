import React, { useState, useEffect, useCallback } from 'react';
import {
  HardDrive,
  Download,
  FolderOpen,
  CheckCircle2,
  X,
  Database,
  Trash2,
  FileJson,
  ShieldCheck,
  RefreshCw,
  FolderSync,
  AlertTriangle,
  Save,
  Bug,
  Copy,
  Check
} from 'lucide-react';
import { Project, Chat, ProjectFile } from '../types';
import {
  isDiskBackupSupported,
  isRunningInIframe,
  chooseBackupFolder,
  forgetBackupFolder,
  getBackupFolderName,
  checkBackupPermission,
  writeCampaignToDisk,
  listCampaignFilesFromDisk,
  deleteCampaignFileFromDisk,
  getCampaignFileName,
  DiskCampaignFile
} from '../utils/diskBackup';
import { leerMesa } from '../utils/mesaStorage';
import {
  requestPersistentStorage,
  getStorageEstimate
} from '../utils/fileStorage';
import {
  getLogs,
  exportLogsToTextFile,
  getLogsAsFormattedText,
  clearLogs,
  LogEntry
} from '../utils/logger';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface LocalStorageModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  currentProject: Project | null;
  currentChats: Chat[];
  currentFiles: ProjectFile[];
  onImportCampaignFile?: (file: File) => Promise<void> | void;
}

export const LocalStorageModal: React.FC<LocalStorageModalProps> = ({
  isOpen,
  onClose,
  projects,
  currentProject,
  currentChats,
  currentFiles,
  onImportCampaignFile
}) => {
  const [activeTab, setActiveTab] = useState<'disk' | 'storage' | 'logs'>('disk');
  const [logsList, setLogsList] = useState<LogEntry[]>([]);
  const [logsExported, setLogsExported] = useState(false);
  const [logsCopied, setLogsCopied] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  useEffect(() => {
    if (isOpen && activeTab === 'logs') {
      setLogsList(getLogs());
    }
  }, [isOpen, activeTab]);
  const [backupFolder, setBackupFolder] = useState<string | null>(null);
  const [backupNeedsPermission, setBackupNeedsPermission] = useState(false);
  const [isChoosingFolder, setIsChoosingFolder] = useState(false);
  const [folderSuccessMsg, setFolderSuccessMsg] = useState<string | null>(null);
  const [folderErrorMsg, setFolderErrorMsg] = useState<string | null>(null);
  const [isPersistedStorage, setIsPersistedStorage] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [fileToConfirmDelete, setFileToConfirmDelete] = useState<string | null>(null);
  const [fileToConfirmRestore, setFileToConfirmRestore] = useState<DiskCampaignFile | null>(null);
  /*
   * Sobrescribir un archivo se hacía al primer toque, sin preguntar.
   *
   * Es la única acción de esta pantalla que destruye algo sin remedio —el
   * archivo de la carpeta deja de existir tal como estaba— y era la más fácil
   * de disparar sin querer: un botón de veintidós píxeles de alto, pegado a los
   * otros dos, en un móvil. Cargar sí preguntaba, y borrar también. Esta no.
   */
  const [fileToConfirmOverwrite, setFileToConfirmOverwrite] = useState<DiskCampaignFile | null>(null);
  const [isDeletingFile, setIsDeletingFile] = useState(false);
  const [isOverwritingFile, setIsOverwritingFile] = useState<string | null>(null);

  const handleManualSaveToDisk = async (customTargetFileName?: string) => {
    if (!currentProject) {
      setFolderErrorMsg('No hay ninguna campaña activa para guardar.');
      return;
    }
    setIsSavingManual(true);
    setFolderErrorMsg(null);
    setFolderSuccessMsg(null);
    try {
      if (!backupFolder) {
        // Si aún no ha seleccionado carpeta, abrimos el selector primero
        const res = await chooseBackupFolder();
        if (!res.ok || !res.name) {
          if (res.error) setFolderErrorMsg(res.error);
          return;
        }
        setBackupFolder(res.name);
        setBackupNeedsPermission(false);
      }

      const saveRes = await writeCampaignToDisk(currentProject, currentChats, currentFiles, customTargetFileName);
      if (saveRes.written) {
        /*
         * Decir QUÉ se ha guardado, no solo que se ha guardado.
         *
         * «¡Guardada con éxito!» es verdad aunque dentro no haya una sola
         * línea de roleo, así que no sirve para saber si el archivo vale. El
         * recuento de capítulos y mensajes se lee de un vistazo y se compara
         * con lo que hay en pantalla: si marca 0 mensajes, el problema está
         * antes del guardado y no en el disco.
         */
        const capitulos = currentChats.length;
        const mensajes = currentChats.reduce((a, c) => a + (c.messages?.length || 0), 0);
        const mesa = leerMesa(currentProject.id).length;
        setFolderSuccessMsg(
          `¡Campaña guardada como «${saveRes.fileName || customTargetFileName || getCampaignFileName(currentProject.name)}»! ${capitulos} ${capitulos === 1 ? 'capítulo' : 'capítulos'} · ${mensajes} ${mensajes === 1 ? 'mensaje' : 'mensajes'} · ${currentFiles.length} ${currentFiles.length === 1 ? 'documento' : 'documentos'}${mesa ? ` · ${mesa} de charla OOC` : ''}.`
        );
        setTimeout(() => setFolderSuccessMsg(null), 5000);
        void fetchDiskFiles();
      } else if (saveRes.reason === 'no-permission') {
        setBackupNeedsPermission(true);
        setFolderErrorMsg('El navegador requiere autorizar el permiso de escritura en la carpeta.');
      } else if (saveRes.reason === 'incompleta') {
        /*
         * Se escribió, pero al releerlo no cuadra. Decir «guardada» aquí
         * sería lo peor que puede hacer una copia de seguridad: que creas
         * que la tienes.
         */
        setFolderErrorMsg(
          `El archivo «${saveRes.fileName || 'de la campaña'}» se ha escrito, pero al releerlo no sale entero: ` +
            'probablemente no cabe o algo se metió por medio. NO te fíes de esa copia. ' +
            'Comprueba el espacio libre, y si la carpeta está sincronizada con la nube prueba con una local.'
        );
      } else if (saveRes.reason === 'folder-missing') {
        setBackupFolder(null);
        setBackupNeedsPermission(false);
        setDiskFiles([]);
        setFolderErrorMsg(
          'La carpeta anterior ya no existe o se movió y se ha desvinculado automáticamente. Pulsa «Elegir Carpeta» para vincular otra.'
        );
      } else {
        setFolderErrorMsg('No se pudo guardar la campaña en la carpeta.');
      }
    } catch (err: any) {
      setFolderErrorMsg(err?.message || 'Error al guardar en carpeta.');
    } finally {
      setIsSavingManual(false);
      setIsOverwritingFile(null);
    }
  };

  const handleDeleteDiskFile = async (fileName: string) => {
    setIsDeletingFile(true);
    setFolderErrorMsg(null);
    setFolderSuccessMsg(null);
    try {
      const res = await deleteCampaignFileFromDisk(fileName);
      if (res.ok) {
        setFolderSuccessMsg(`Archivo «${fileName}» eliminado correctamente de tu carpeta.`);
        setTimeout(() => setFolderSuccessMsg(null), 4000);
        setFileToConfirmDelete(null);
        void fetchDiskFiles();
      } else {
        setFolderErrorMsg(res.error || 'No se pudo eliminar el archivo.');
      }
    } catch (err: any) {
      setFolderErrorMsg(err?.message || 'Error al eliminar el archivo.');
    } finally {
      setIsDeletingFile(false);
    }
  };

  const handleRestoreDiskFile = async (diskFile: DiskCampaignFile) => {
    if (!onImportCampaignFile) {
      setFolderErrorMsg('Función de importación no disponible.');
      return;
    }
    setFolderErrorMsg(null);
    try {
      const file = await diskFile.getFile();
      await onImportCampaignFile(file);
      setFolderSuccessMsg(`¡Campaña «${diskFile.name}» cargada y restaurada con éxito!`);
      setFileToConfirmRestore(null);
      setTimeout(() => {
        setFolderSuccessMsg(null);
        onClose();
      }, 1200);
    } catch (err: any) {
      setFolderErrorMsg(err?.message || 'Error al restaurar el archivo de partida.');
    }
  };
  const [storageStats, setStorageStats] = useState<{ usageMB: string; quotaMB: string; percent: number } | null>(null);

  // Archivos de partida encontrados en la carpeta activa de disco
  const [diskFiles, setDiskFiles] = useState<DiskCampaignFile[]>([]);
  const [isLoadingDiskFiles, setIsLoadingDiskFiles] = useState(false);
  const [diskFilesPermissionNeeded, setDiskFilesPermissionNeeded] = useState(false);

  const fetchDiskFiles = useCallback(async () => {
    if (!isDiskBackupSupported()) return;
    setIsLoadingDiskFiles(true);
    try {
      const res = await listCampaignFilesFromDisk();
      if (res.ok) {
        setDiskFiles(res.files);
        setDiskFilesPermissionNeeded(false);
      } else if (res.permissionNeeded) {
        setDiskFilesPermissionNeeded(true);
      } else if (res.folderMissing) {
        setBackupFolder(null);
        setBackupNeedsPermission(false);
        setDiskFiles([]);
        setFolderErrorMsg(res.error || 'La carpeta vinculada ya no existe o se movió y se ha desvinculado.');
      }
    } catch (err) {
      console.warn('Error listando archivos de disco:', err);
    } finally {
      setIsLoadingDiskFiles(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    // Check backup folder
    (async () => {
      const name = await getBackupFolderName();
      setBackupFolder(name);
      if (name) {
        const state = await checkBackupPermission(false);
        const needsPerm = state !== 'granted';
        setBackupNeedsPermission(needsPerm);
        if (!needsPerm) {
          void fetchDiskFiles();
        }
      }
    })();

    // Check storage estimate & persistence
    (async () => {
      const { persisted } = await requestPersistentStorage();
      setIsPersistedStorage(persisted);
      const estimate = await getStorageEstimate();
      if (estimate && estimate.quota > 0) {
        const usageMB = (estimate.usage / (1024 * 1024)).toFixed(1);
        const quotaMB = (estimate.quota / (1024 * 1024)).toFixed(0);
        const percent = Math.min(100, Math.round((estimate.usage / estimate.quota) * 100));
        setStorageStats({ usageMB, quotaMB, percent });
      }
    })();
  }, [isOpen, fetchDiskFiles]);

  const handleChooseFolder = async () => {
    setIsChoosingFolder(true);
    setFolderErrorMsg(null);
    setFolderSuccessMsg(null);
    try {
      const res = await chooseBackupFolder();
      if (res.ok && res.name) {
        setBackupFolder(res.name);
        setBackupNeedsPermission(false);
        if (currentProject) {
          await writeCampaignToDisk(currentProject, currentChats, currentFiles);
        }
        setFolderSuccessMsg(`Copia en disco activada en la carpeta: "${res.name}".`);
        setTimeout(() => setFolderSuccessMsg(null), 5000);
        void fetchDiskFiles();
      } else if (res.error) {
        setFolderErrorMsg(res.error);
      }
    } catch (err: any) {
      setFolderErrorMsg(err?.message || 'No se pudo seleccionar la carpeta.');
    } finally {
      setIsChoosingFolder(false);
    }
  };

  const handleGrantPermission = async () => {
    const state = await checkBackupPermission(true);
    setBackupNeedsPermission(state !== 'granted');
    if (state === 'granted') {
      if (currentProject) {
        await writeCampaignToDisk(currentProject, currentChats, currentFiles);
      }
      setFolderSuccessMsg('Permiso reactivado y sincronizado.');
      setTimeout(() => setFolderSuccessMsg(null), 4000);
      void fetchDiskFiles();
    }
  };

  const handleForgetFolder = async () => {
    await forgetBackupFolder();
    setBackupFolder(null);
    setBackupNeedsPermission(false);
    setDiskFiles([]);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-[var(--bg-color)] border border-[var(--glass-border)] w-full max-w-xl rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-[fadeIn_0.2s_ease]">
        {/* Header */}
        <div className="p-4 border-b border-[var(--glass-border)] bg-[var(--glass)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <FolderSync className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-cinzel font-bold text-base md:text-lg text-[var(--accent)] m-0">
                Copias de Seguridad y Almacenamiento
              </h3>
              <p className="text-xs text-[var(--text-secondary)] m-0 font-lora">
                100% privado en tu ordenador, sin registros ni servidores externos
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--glass-border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            title="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="flex border-b border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_40%,transparent)] px-4 pt-2 gap-2 text-xs font-cinzel font-bold">
          <button
            onClick={() => setActiveTab('disk')}
            className={`pb-2 px-3 border-b-2 flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'disk'
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FolderSync className="w-3.5 h-3.5" />
            <span>Auto-Guardado en Disco</span>
          </button>
          <button
            onClick={() => setActiveTab('storage')}
            className={`pb-2 px-3 border-b-2 flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'storage'
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Estado del Almacén</span>
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`pb-2 px-3 border-b-2 flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'logs'
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Bug className="w-3.5 h-3.5" />
            <span>Registro & Depuración</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {/* TAB 1: DISK AUTO-BACKUP */}
          {activeTab === 'disk' && (
            <div className="space-y-4 font-lora">
              <div className="bg-sky-500/10 border border-sky-500/20 p-3.5 rounded-lg space-y-1.5">
                <div className="font-cinzel font-bold text-xs text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                  <FolderOpen className="w-4 h-4" />
                  <span>Copia en Carpeta de tu Ordenador</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
                  Si juegas en Chrome, Edge o navegadores compatibles con File System, puedes elegir una carpeta local en tu disco. Cada vez que el Narrador termine un turno, la campaña se guardará como archivo <code>.json</code> en esa carpeta de forma transparente.
                </p>
                <p className="text-[11px] text-sky-700 dark:text-sky-400 font-semibold m-0 pt-0.5">
                  💡 Truco: Si seleccionas una carpeta sincronizada con Google Drive, OneDrive o Dropbox en tu ordenador, tendrás sincronización automática entre dispositivos.
                </p>
              </div>

              {folderSuccessMsg && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-300 p-2.5 rounded text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                  <span>{folderSuccessMsg}</span>
                </div>
              )}

              {folderErrorMsg && (
                <div className="bg-red-500/10 border border-red-500/30 text-red-900 dark:text-red-300 p-2.5 rounded text-xs flex items-start gap-2">
                  <X className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
                  <div className="flex-1 leading-relaxed">
                    <span>{folderErrorMsg}</span>
                  </div>
                </div>
              )}

              {isRunningInIframe() && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs space-y-1.5 text-amber-900 dark:text-amber-300">
                  <div className="font-cinzel font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Aviso de marco embebido (iFrame)</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                    Las políticas de seguridad del navegador impiden que ventanas embebidas o vistas previas accedan directamente a las carpetas locales de tu ordenador. Para respaldar tu campaña aquí, usa la pestaña <strong>Descargar Copia JSON</strong> o abre la aplicación en una pestaña propia de tu navegador.
                  </p>
                </div>
              )}

              {isDiskBackupSupported() ? (
                <div className="border border-[var(--glass-border)] bg-[var(--glass)] p-4 rounded-lg space-y-3">
                  {!backupFolder ? (
                    <div className="text-center py-4 space-y-3">
                      <p className="text-xs text-[var(--text-secondary)] m-0">
                        No hay ninguna carpeta de disco vinculada actualmente.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={handleChooseFolder}
                          disabled={isChoosingFolder}
                          className="min-h-[44px] py-2.5 px-4 rounded-lg font-cinzel font-bold text-xs bg-[var(--accent)] text-[var(--on-accent)] hover:opacity-90 transition-opacity inline-flex items-center gap-2 cursor-pointer shadow-xs"
                        >
                          <FolderOpen className="w-4 h-4" />
                          <span>Elegir Carpeta y Activar Auto-Guardado</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManualSaveToDisk()}
                          disabled={isSavingManual || !currentProject}
                          className="min-h-[44px] py-2.5 px-4 rounded-lg font-cinzel font-bold text-xs bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] border border-[var(--accent)] text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_25%,var(--surface))] transition-all inline-flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          {/* Es una subida: de la partida al disco. Llevaba el icono de descargar. */}
                          <Save className="w-4 h-4" />
                          <span>{isSavingManual ? 'Guardando…' : 'Guardar la partida en una carpeta'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] border border-[var(--glass-border)]">
                        <div className="flex items-center gap-2 min-w-0">
                          <HardDrive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div className="truncate">
                            <span className="font-cinzel font-bold text-xs text-[var(--accent)] block truncate">
                              {backupFolder}
                            </span>
                            <span className="text-[10px] text-emerald-700 dark:text-emerald-400">
                              Activa · Se actualiza tras cada turno
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleManualSaveToDisk()}
                            disabled={isSavingManual || !currentProject}
                            className="min-h-[40px] py-1.5 px-3 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] font-cinzel font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity shadow-xs disabled:opacity-50 active:scale-95"
                            title="Volcar la partida abierta a su archivo de esta carpeta"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{isSavingManual ? 'Guardando…' : 'Guardar ahora'}</span>
                          </button>
                          <button
                            onClick={handleForgetFolder}
                            className="text-red-600 hover:text-red-800 p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0"
                            title="Desvincular esta carpeta"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {backupNeedsPermission && (
                        <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded flex items-center justify-between gap-2">
                          <span className="text-[11px] text-amber-900 dark:text-amber-300">
                            El navegador requiere confirmar el permiso de acceso para sincronizar.
                          </span>
                          <button
                            onClick={handleGrantPermission}
                            className="min-h-[40px] py-1 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-cinzel font-bold cursor-pointer shrink-0"
                          >
                            Reactivar
                          </button>
                        </div>
                      )}

                      {/* Lista de Partidas en la Carpeta Activa */}
                      <div className="p-3 rounded-lg border border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_60%,transparent)] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <FolderSync className="w-3.5 h-3.5 text-[var(--accent)]" />
                            <span className="font-cinzel font-bold text-xs text-[var(--accent)]">
                              Partidas en esta Carpeta ({diskFiles.length})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={fetchDiskFiles}
                            disabled={isLoadingDiskFiles}
                            className="text-[11px] font-cinzel text-[var(--text-secondary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer transition-colors"
                            title="Actualizar lista de archivos"
                          >
                            <RefreshCw className={`w-3 h-3 ${isLoadingDiskFiles ? 'animate-spin' : ''}`} />
                            <span>Actualizar</span>
                          </button>
                        </div>

                        {diskFilesPermissionNeeded ? (
                          <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded flex items-center justify-between gap-2">
                            <span className="text-[11px] text-amber-900 dark:text-amber-300">
                              Pulsa para autorizar la lectura de los archivos de esta carpeta.
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await handleGrantPermission();
                                await fetchDiskFiles();
                              }}
                              className="min-h-[40px] py-1 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-cinzel font-bold cursor-pointer shrink-0"
                            >
                              Autorizar
                            </button>
                          </div>
                        ) : isLoadingDiskFiles ? (
                          <div className="py-3 text-center text-[11px] text-[var(--text-secondary)] italic flex items-center justify-center gap-1.5">
                            <span className="inline-block w-3.5 h-3.5 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
                            <span>Explorando carpeta...</span>
                          </div>
                        ) : diskFiles.length === 0 ? (
                          <p className="text-[11px] text-[var(--text-secondary)] italic m-0 py-1">
                            No se han detectado archivos <code>.json</code> de partidas en esta carpeta todavía. Se guardará uno aquí al jugar un turno o pulsar guardar.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                            {diskFiles.map(df => {
                              const isCurrentCampaignFile =
                                currentProject &&
                                (df.name === getCampaignFileName(currentProject.name) ||
                                  df.name.toLowerCase().includes(currentProject.name.toLowerCase().replace(/\s+/g, '-').slice(0, 15)));

                              return (
                                <div
                                  key={df.name}
                                  className={`p-2.5 rounded-lg border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                    isCurrentCampaignFile
                                      ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,var(--surface))]'
                                      : 'border-[var(--glass-border)] bg-[var(--surface)] hover:border-[var(--accent)]/40'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <FileJson className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                      <span className="font-semibold text-xs text-[var(--text-primary)] break-all">
                                        {df.name}
                                      </span>
                                      {isCurrentCampaignFile && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-cinzel font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                          Tomo Actual
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-[var(--text-secondary)] mt-1 flex items-center gap-2">
                                      <span>{formatFileSize(df.size)}</span>
                                      <span>•</span>
                                      <span>
                                        {new Date(df.lastModified).toLocaleDateString('es-ES', {
                                          day: '2-digit',
                                          month: '2-digit',
                                          year: 'numeric',
                                          hour: '2-digit',
                                          minute: '2-digit'
                                        })}
                                      </span>
                                    </div>
                                  </div>

                                  {/*
                                    Las dos direcciones, dichas con todas las letras.

                                    «Cargar» y «Sobrescribir» no decían qué
                                    reemplaza a qué: quien las mira no sabe si
                                    sobrescribir mete el archivo en la partida o
                                    la partida en el archivo, y equivocarse
                                    borra horas de juego. Ahora cada botón lleva
                                    la dirección escrita —«← al archivo», «del
                                    archivo →»— y su explicación debajo, que en
                                    el móvil no hay tooltip que valga.

                                    Y ocupan una fila entera con alto de dedo:
                                    tres botones de diez píxeles apretados en una
                                    esquina eran imposibles de acertar.
                                  */}
                                  <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 shrink-0 w-full sm:w-auto">
                                    {onImportCampaignFile && (
                                      <button
                                        type="button"
                                        onClick={() => setFileToConfirmRestore(df)}
                                        className="min-h-[40px] py-1.5 px-3 rounded-lg bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] hover:bg-[color-mix(in_srgb,var(--accent)_22%,var(--surface))] text-[var(--accent)] border border-[var(--accent)]/40 font-cinzel font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-2xs active:scale-95"
                                        title={`Sustituir la campaña abierta por lo que hay guardado en ${df.name}`}
                                      >
                                        <Download className="w-3.5 h-3.5 shrink-0" />
                                        <span>Cargar del archivo</span>
                                      </button>
                                    )}

                                    {currentProject && (
                                      <button
                                        type="button"
                                        onClick={() => setFileToConfirmOverwrite(df)}
                                        disabled={isSavingManual && isOverwritingFile === df.name}
                                        className="min-h-[40px] py-1.5 px-3 rounded-lg bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] hover:bg-[var(--glass-border)] text-[var(--text-primary)] border border-[var(--glass-border)] font-cinzel font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 active:scale-95"
                                        title={`Sustituir el contenido de ${df.name} por el estado actual de «${currentProject.name}»`}
                                      >
                                        <Save className={`w-3.5 h-3.5 shrink-0 ${isSavingManual && isOverwritingFile === df.name ? 'animate-spin' : ''}`} />
                                        <span>
                                          {isSavingManual && isOverwritingFile === df.name
                                            ? 'Guardando…'
                                            : 'Guardar en el archivo'}
                                        </span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => setFileToConfirmDelete(df.name)}
                                      className="min-h-[40px] px-3 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/30 transition-colors cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
                                      title={`Eliminar ${df.name} definitivamente de la carpeta`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                      <span className="sm:hidden font-cinzel text-[11px] font-semibold">Eliminar</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="pt-2 border-t border-[var(--glass-border)] text-[10px] text-[var(--text-secondary)] space-y-1">
                          <p className="m-0 leading-relaxed">
            💡 <strong>Las dos direcciones, para no confundirlas:</strong>{' '}
                            <strong>«Cargar del archivo»</strong> trae lo guardado y sustituye la partida que tengas abierta.{' '}
                            <strong>«Guardar en el archivo»</strong> hace lo contrario: vuelca la partida abierta encima de ese archivo. Las dos preguntan antes.
                            <br />
                            Cada campaña se guarda sola con su propio nombre (ej. <code>{currentProject ? getCampaignFileName(currentProject.name) : 'Mi-Campana.gmstudio.json'}</code>). Si le cambiaste el nombre a una campaña te quedará el archivo viejo suelto: bórralo con la papelera, o vuelca encima la versión buena.
                          </p>
                        </div>
                      </div>

                      {/* Confirmation Modal for Deleting File from Folder */}
                      {fileToConfirmDelete && (
                        <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs text-red-900 dark:text-red-300 animate-[fadeIn_0.15s_ease]">
                          <div className="flex items-center gap-1.5 font-cinzel font-bold text-red-700 dark:text-red-400">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>¿Eliminar archivo de la carpeta?</span>
                          </div>
                          <p className="text-[11px] m-0 leading-relaxed text-[var(--text-secondary)]">
                            Se borrará permanentemente el archivo <strong>«{fileToConfirmDelete}»</strong> de tu carpeta de disco. Esta acción no se puede deshacer.
                          </p>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setFileToConfirmDelete(null)}
                              disabled={isDeletingFile}
                              className="min-h-[40px] py-1 px-3 rounded-lg bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--glass-border)] font-cinzel text-[11px] cursor-pointer hover:bg-[var(--glass-border)] transition-colors"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDiskFile(fileToConfirmDelete)}
                              disabled={isDeletingFile}
                              className="min-h-[40px] py-1 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-cinzel font-bold text-[11px] cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{isDeletingFile ? 'Borrando...' : 'Sí, Eliminar Archivo'}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Confirmation Modal for Restoring/Loading File */}
                      {fileToConfirmRestore && (
                        <div className="p-3 bg-sky-500/10 border border-sky-500/30 rounded-lg space-y-2 text-xs text-sky-900 dark:text-sky-300 animate-[fadeIn_0.15s_ease]">
                          <div className="flex items-center gap-1.5 font-cinzel font-bold text-sky-700 dark:text-sky-400">
                            <Download className="w-4 h-4 shrink-0" />
                            <span>¿Cargar la partida del archivo?</span>
                          </div>
                          {/*
                            Se dice en qué dirección va, con nombres propios a
                            los dos lados. «Se importará la partida» no aclara
                            qué le pasa a lo que tienes abierto ahora mismo, que
                            es justo lo que preocupa al pulsar.
                          */}
                          <p className="text-[11px] m-0 leading-relaxed text-[var(--text-secondary)]">
                            El archivo <strong>«{fileToConfirmRestore.name}»</strong> ({formatFileSize(fileToConfirmRestore.size)}) pasa a ser tu partida.
                            {currentProject ? (
                              <>
                                {' '}Lo que tengas ahora en <strong>«{currentProject.name}»</strong> sin guardar en la carpeta se pierde.
                              </>
                            ) : null}
                          </p>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setFileToConfirmRestore(null)}
                              className="min-h-[40px] py-1 px-3 rounded-lg bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--glass-border)] font-cinzel text-[11px] cursor-pointer hover:bg-[var(--glass-border)] transition-colors"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRestoreDiskFile(fileToConfirmRestore)}
                              className="min-h-[40px] py-1 px-3 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] font-cinzel font-bold text-[11px] cursor-pointer hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Sí, cargar del archivo</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/*
                        La confirmación que faltaba.

                        Guardar en un archivo destruye lo que hubiera dentro, y
                        era la única de las tres acciones que se ejecutaba al
                        primer toque. Ahora dice, con nombres propios, qué
                        sustituye a qué y qué se pierde.
                      */}
                      {fileToConfirmOverwrite && (
                        <div className="p-3 bg-amber-500/15 border border-amber-700/40 rounded-lg space-y-2 text-xs text-amber-950 dark:text-amber-100 animate-[fadeIn_0.15s_ease]">
                          <div className="flex items-center gap-1.5 font-cinzel font-bold">
                            <Save className="w-4 h-4 shrink-0" />
                            <span>¿Guardar la partida en el archivo?</span>
                          </div>
                          <p className="text-[11px] m-0 leading-relaxed">
                            Tu partida <strong>«{currentProject?.name}»</strong>, tal como está ahora, pasa a ocupar el
                            archivo <strong>«{fileToConfirmOverwrite.name}»</strong>. Lo que ese archivo guardaba
                            {' '}({formatFileSize(fileToConfirmOverwrite.size)}, del{' '}
                            {new Date(fileToConfirmOverwrite.lastModified).toLocaleDateString('es-ES', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                            ) se pierde y no se puede recuperar.
                          </p>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setFileToConfirmOverwrite(null)}
                              className="min-h-[36px] py-1 px-3 rounded-lg bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--glass-border)] font-cinzel text-[11px] cursor-pointer hover:bg-[var(--glass-border)] transition-colors"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const destino = fileToConfirmOverwrite.name;
                                setFileToConfirmOverwrite(null);
                                setIsOverwritingFile(destino);
                                void handleManualSaveToDisk(destino);
                              }}
                              className="min-h-[36px] py-1 px-3 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] font-cinzel font-bold text-[11px] cursor-pointer hover:opacity-90 transition-opacity inline-flex items-center gap-1.5"
                            >
                              <Save className="w-3 h-3" />
                              <span>Sí, guardar encima</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-1">
                        <button
                          onClick={handleChooseFolder}
                          className="text-xs text-[var(--accent)] hover:underline font-cinzel inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Cambiar a otra carpeta</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3 bg-stone-100 dark:bg-stone-900/60 border border-stone-300 dark:border-stone-700 rounded text-[11px] text-[var(--text-secondary)]">
                  Tu navegador actual no admite la API File System nativa para acceso a carpetas locales. Puedes utilizar las funciones de importación y gestión local para respaldar tus partidas.
                </div>
              )}
            </div>
          )}

          {/* TAB 2: STORAGE STATUS */}
          {activeTab === 'storage' && (
            <div className="space-y-4 font-lora">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg border border-[var(--glass-border)] bg-[var(--glass)]">
                  <span className="text-[11px] font-cinzel text-[var(--text-secondary)] block mb-1">
                    Tomos Guardados
                  </span>
                  <span className="font-cinzel font-bold text-lg text-[var(--accent)]">
                    {projects.length}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-[var(--glass-border)] bg-[var(--glass)]">
                  <span className="text-[11px] font-cinzel text-[var(--text-secondary)] block mb-1">
                    Almacén Persistente
                  </span>
                  <span className={`font-cinzel font-bold text-xs flex items-center gap-1.5 ${isPersistedStorage ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}`}>
                    <ShieldCheck className="w-4 h-4" />
                    {isPersistedStorage ? 'Protegido' : 'Estándar'}
                  </span>
                </div>
              </div>

              {storageStats && (
                <div className="border border-[var(--glass-border)] bg-[var(--glass)] p-3.5 rounded-lg space-y-2">
                  <div className="flex justify-between text-xs font-cinzel">
                    <span className="text-[var(--text-secondary)]">Uso de Almacenamiento Local</span>
                    <span className="font-bold text-[var(--accent)]">{storageStats.usageMB} MB usados</span>
                  </div>
                  <div className="w-full bg-stone-200 dark:bg-stone-700 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-[var(--accent)] h-full transition-all duration-300 rounded-full"
                      style={{ width: `${Math.max(2, storageStats.percent)}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-[var(--text-secondary)] m-0">
                    Capacidad asignada por el navegador: ~{storageStats.quotaMB} MB
                  </p>
                </div>
              )}

              <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-xs space-y-1">
                <div className="font-cinzel font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Sin conexión ni dependencias externas</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  Todo tu contenido funciona 100% offline. No necesitas mantener cuentas de Firebase ni permisos de Google Workspace. Tus partidas son tuyas y quedan archivadas en tu propio dispositivo.
                </p>
              </div>
            </div>
          )}

          {/* TAB 3: ERROR LOGS & DIAGNOSTICS */}
          {activeTab === 'logs' && (
            <div className="space-y-4 font-lora">
              <div className="bg-amber-500/10 border border-amber-500/20 p-3.5 rounded-lg space-y-1.5">
                <div className="font-cinzel font-bold text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Bug className="w-4 h-4" />
                  <span>Registro de Errores y Depuración de Hilos</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed m-0">
                  Captura incidencias en la generación de hilos, saltos temporales, streaming con la IA y sincronización de estado. Puedes exportar el registro completo a un archivo <code>.txt</code> para compartirlo o analizarlo.
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-[var(--surface-soft)] border border-[var(--glass-border)] rounded-lg">
                <div className="text-xs font-cinzel">
                  <span className="font-bold text-[var(--accent)]">{logsList.length}</span> eventos capturados
                  {logsList.filter(l => l.level === 'error').length > 0 && (
                    <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-mono font-bold">
                      {logsList.filter(l => l.level === 'error').length} errores
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const ok = exportLogsToTextFile();
                      if (ok) {
                        setLogsExported(true);
                        setTimeout(() => setLogsExported(false), 2500);
                      }
                    }}
                    disabled={logsList.length === 0}
                    className="px-3 py-1.5 rounded-lg text-xs font-cinzel font-bold bg-[var(--accent)] text-[var(--on-accent)] hover:opacity-90 transition-opacity cursor-pointer flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                    title="Descargar archivo .txt completo"
                  >
                    {logsExported ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{logsExported ? '¡Descargado!' : 'Exportar a TXT'}</span>
                  </button>

                  <button
                    onClick={() => {
                      const text = getLogsAsFormattedText();
                      navigator.clipboard.writeText(text);
                      setLogsCopied(true);
                      setTimeout(() => setLogsCopied(false), 2000);
                    }}
                    disabled={logsList.length === 0}
                    className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-cinzel border border-[var(--user-border)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Copiar texto de depuración"
                  >
                    {logsCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{logsCopied ? 'Copiado' : 'Copiar'}</span>
                  </button>

                  {logsList.length > 0 && (
                    confirmClearLogs ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            clearLogs();
                            setLogsList([]);
                            setConfirmClearLogs(false);
                          }}
                          className="px-2 py-1 rounded-lg text-[11px] font-cinzel font-bold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                        >
                          Confirmar
                        </button>
                        <button
                          onClick={() => setConfirmClearLogs(false)}
                          className="px-2 py-1 rounded-lg text-[11px] font-cinzel border border-[var(--user-border)] text-[var(--text-secondary)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmClearLogs(true)}
                        className="p-1.5 rounded-lg text-xs border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        title="Limpiar registro"
                        aria-label="Limpiar registro"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Mini preview of logs */}
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {logsList.length === 0 ? (
                  <div className="text-center py-6 text-xs text-[var(--text-secondary)] italic border border-dashed border-[var(--glass-border)] rounded-lg">
                    No hay errores ni eventos registrados. Todo opera con normalidad.
                  </div>
                ) : (
                  logsList.slice(0, 10).map(item => (
                    <div
                      key={item.id}
                      className={`p-2.5 rounded-lg border text-xs ${
                        item.level === 'error'
                          ? 'bg-rose-950/10 border-rose-500/30'
                          : item.level === 'warn'
                            ? 'bg-amber-950/10 border-amber-500/30'
                            : 'bg-[var(--surface-soft)] border-[var(--glass-border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-secondary)] mb-1">
                        <span className="font-bold text-[var(--accent)] uppercase font-cinzel">
                          [{item.category}] {item.level.toUpperCase()}
                        </span>
                        <span>{item.formattedTime}</span>
                      </div>
                      <div className="font-bold font-cinzel text-xs text-[var(--text-primary)] mb-0.5">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] font-sans line-clamp-2">
                        {item.message}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-[var(--glass-border)] bg-[var(--glass)] flex justify-end">
          <button
            onClick={onClose}
            className="min-h-[40px] px-4 py-1.5 rounded-lg font-cinzel font-bold text-xs bg-[var(--accent)] text-[var(--on-accent)] hover:opacity-90 transition-opacity cursor-pointer active:scale-95"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
