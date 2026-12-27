import { ProjectFile } from '../types';

/**
 * Búsqueda dentro de los documentos, sin salir del navegador.
 *
 * El problema que resuelve: un manual de trescientas páginas no cabe en cada
 * turno, pero de él hacen falta dos párrafos por escena. Hasta ahora la única
 * opción era mandarlo entero o anunciarlo y que el Narrador lo pidiera. Esto
 * busca los fragmentos que vienen a cuento y manda solo esos.
 *
 * Es BM25 escrito a mano: la fórmula clásica de recuperación por palabras, la
 * misma que hay debajo de cualquier buscador de texto. No hace falta descargar
 * ningún modelo ni gastar una petición de API por turno, funciona sin conexión y
 * tarda milisegundos. A cambio busca por las palabras que aparecen, no por el
 * sentido: encuentra «Aguasprofundas» y «veneno de serpiente lunar» —que es el
 * 80% de lo que se consulta en una partida— pero no relaciona «me quedo sin
 * comida» con «inanición» si esa palabra no está escrita.
 */

// ---------------------------------------------------------------- tokenizado

/**
 * Palabras tan frecuentes que no distinguen un fragmento de otro. Si se indexan,
 * un documento largo gana siempre por tener más «de» que los demás.
 */
const VACIAS = new Set([
  'para',
  'por',
  'con',
  'sin',
  'sobre',
  'entre',
  'hasta',
  'desde',
  'hacia',
  'durante',
  'segun',
  'contra',
  'que',
  'como',
  'cuando',
  'donde',
  'porque',
  'pero',
  'aunque',
  'mientras',
  'si',
  'no',
  'ni',
  'o',
  'u',
  'y',
  'e',
  'del',
  'las',
  'los',
  'una',
  'uno',
  'unos',
  'unas',
  'este',
  'esta',
  'estos',
  'estas',
  'ese',
  'esa',
  'esos',
  'esas',
  'aquel',
  'aquella',
  'todo',
  'toda',
  'todos',
  'todas',
  'otro',
  'otra',
  'otros',
  'otras',
  'mismo',
  'misma',
  'mas',
  'muy',
  'tan',
  'ya',
  'solo',
  'tambien',
  'cada',
  'algun',
  'alguna',
  'ningun',
  'ninguna',
  'cual',
  'quien',
  'ser',
  'estar',
  'haber',
  'tener',
  'hacer',
  'puede',
  'pueden',
  'debe',
  'deben',
  'tiene',
  'tienen',
  'hay',
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'these',
  'those',
  'you',
  'your',
  'are',
  'can',
  'will',
  'have',
  'has',
  'not',
  'but',
  'was',
  'were',
  'its',
  'into',
  'than',
  'then',
  'when',
  'what',
  'which',
  'they',
  // Palabras genéricas y metatérminos de rol que distorsionan el IDF en BM25
  'personaje',
  'personajes',
  'jugador',
  'jugadora',
  'jugadores',
  'campana',
  'partida',
  'partidas',
  'aventura',
  'aventuras',
  'director',
  'narrador',
  'manual',
  'manuales',
  'documento',
  'documentos',
  'archivo',
  'archivos',
  'capitulo',
  'seccion',
  'pagina',
  'paginas'
]);

export function normalizarTexto(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * Recorta terminaciones para que «monturas» y «montura», o «paralizada» y
 * «paralizar», cuenten como la misma palabra.
 *
 * No es un lematizador de verdad —eso serían diccionarios y megas— sino un
 * recorte de sufijos frecuentes del español. Se queda corto con los verbos
 * irregulares, pero resuelve el caso que más se da al buscar en un manual:
 * preguntar en singular algo que el libro escribió en plural.
 */
function raiz(palabra: string): string {
  if (palabra.length <= 4) return palabra;
  for (const suf of ['aciones', 'iciones', 'amiento', 'imiento', 'antes', 'entes']) {
    if (palabra.length > suf.length + 3 && palabra.endsWith(suf)) return palabra.slice(0, -suf.length);
  }
  for (const suf of ['ando', 'endo', 'ados', 'idos', 'adas', 'idas', 'aron', 'ando']) {
    if (palabra.length > suf.length + 2 && palabra.endsWith(suf)) return palabra.slice(0, -suf.length);
  }
  for (const suf of ['ado', 'ido', 'ada', 'ida', 'ar', 'er', 'ir']) {
    if (palabra.length > suf.length + 3 && palabra.endsWith(suf)) return palabra.slice(0, -suf.length);
  }
  if (palabra.endsWith('es') && palabra.length > 5) return palabra.slice(0, -2);
  if (palabra.endsWith('s') && palabra.length > 4) return palabra.slice(0, -1);
  return palabra;
}

export function tokenizar(texto: string): string[] {
  return normalizarTexto(texto)
    .split(/[^a-z0-9ñ]+/)
    .filter(t => t.length >= 3 && !VACIAS.has(t))
    .map(raiz);
}

// ---------------------------------------------------------------- troceado

export interface Fragmento {
  fileId: string;
  fileName: string;
  /** El encabezado bajo el que cae, para que el fragmento no llegue descolgado. */
  titulo: string;
  texto: string;
  /** Frecuencia de cada término, calculada una vez. */
  frecuencias: Map<string, number>;
  largo: number;
}

const OBJETIVO = 1800;
const SOLAPE = 200;

interface NivelEncabezado {
  nivel: number;
  texto: string;
}

/** Extrae si una línea es encabezado y su nivel (1-6 para #, o 2 para mayúsculas/secciones) */
function analizarEncabezado(linea: string): { esEncabezado: boolean; nivel: number; texto: string } {
  const l = linea.trim();
  if (!l || l.length > 120) return { esEncabezado: false, nivel: 0, texto: '' };

  // 1. Markdown estilo # Encabezado
  const mMarkdown = l.match(/^(#{1,6})\s+(.+)$/);
  if (mMarkdown) {
    return {
      esEncabezado: true,
      nivel: mMarkdown[1].length,
      texto: mMarkdown[2].replace(/^[*_~`#]+|[*_~`#]+$/g, '').trim()
    };
  }

  // 2. Líneas explícitas de capítulo, sección, apéndice, o tabla
  if (/^(?:cap[ií]tulo|secci[oó]n|ap[eé]ndice|tabla|acto|escena)\b/i.test(l)) {
    return {
      esEncabezado: true,
      nivel: 2,
      texto: l.replace(/^[*_~`#]+|[*_~`#]+$/g, '').trim()
    };
  }

  // 3. Líneas en MAYÚSCULAS o títulos cortos sin puntuación final
  if (/^[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9\s:,-]{3,50}$/.test(l) && !/[.!?]$/.test(l)) {
    return {
      esEncabezado: true,
      nivel: 2,
      texto: l.trim()
    };
  }

  return { esEncabezado: false, nivel: 0, texto: '' };
}

/**
 * Trocea respetando los encabezados con jerarquía (breadcrumbs).
 * En canteras y notas de rol, cortar a 900 caracteres parte tabernas, tiendas o
 * bloques de estadísticas por la mitad. Con un objetivo de 1.800 caracteres y
 * migas de pan completas («Aguas Profundas › Muelles › La Sirena Risueña»),
 * cada fragmento preserva su contexto espacial entero y sus detalles.
 */
export function trocear(file: ProjectFile): Fragmento[] {
  const texto = file.content || '';
  if (!texto.trim()) return [];

  const lineas = texto.split(/\r?\n/);
  const fragmentos: Fragmento[] = [];
  const pila: NivelEncabezado[] = [];
  let buffer = '';

  const getBreadcrumb = () => pila.map(p => p.texto).join(' › ');

  const cerrar = () => {
    const t = buffer.trim();
    if (t.length < 40) {
      buffer = '';
      return;
    }
    const titulo = getBreadcrumb();
    fragmentos.push(crearFragmento(file, titulo, t));
    // Se arrastra la cola respetando un corte limpio
    if (t.length > SOLAPE) {
      const cola = t.slice(-SOLAPE);
      const posCorte = cola.search(/[.!?\n]\s+/);
      buffer = posCorte >= 0 ? cola.slice(posCorte + 1).trim() : cola.trim();
    } else {
      buffer = '';
    }
  };

  let enTabla = false;

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    const trim = linea.trim();
    const esFilaTabla = trim.startsWith('|');

    if (esFilaTabla) {
      enTabla = true;
    } else if (enTabla && trim.length > 0) {
      enTabla = false;
    }

    const info = analizarEncabezado(linea);

    if (info.esEncabezado && !enTabla) {
      cerrar();
      buffer = '';
      while (pila.length > 0 && pila[pila.length - 1].nivel >= info.nivel) {
        pila.pop();
      }
      pila.push({ nivel: info.nivel, texto: info.texto });
      continue;
    }

    buffer += (buffer ? '\n' : '') + linea;

    // Si alcanzamos el objetivo pero estamos en mitad de una tabla Markdown,
    // esperamos a que la tabla concluya para no partirla por la mitad.
    if (buffer.length >= OBJETIVO && !enTabla) {
      cerrar();
    }
  }
  cerrar();

  // Partir bloques que hayan superado el máximo por falta de encabezados
  const MAXIMO = OBJETIVO * 1.8;
  const salida: Fragmento[] = [];
  for (const fr of fragmentos) {
    if (fr.texto.length <= MAXIMO) {
      salida.push(fr);
      continue;
    }
    for (let i = 0; i < fr.texto.length; i += OBJETIVO - SOLAPE) {
      const trozo = fr.texto.slice(i, i + OBJETIVO).trim();
      if (trozo.length >= 40) salida.push(crearFragmento(file, fr.titulo, trozo));
    }
  }

  return salida;
}

/**
 * Con qué palabras describe cada etiqueta lo que hay dentro.
 *
 * La categoría NO se indexaba: el índice se construía solo con el título y el
 * texto del fragmento, así que marcar un archivo como «cantera de lugares» no
 * cambiaba absolutamente nada en la búsqueda, por mucho que sea justo lo que
 * uno espera de una etiqueta. Aquí se convierte en términos de verdad, que es
 * lo único que entiende un índice BM25.
 */
const PALABRAS_DE_CATEGORIA: Partial<Record<NonNullable<ProjectFile['category']>, string>> = {
  compendio: 'compendio resumen novelas trasfondo material de fondo canon cronologia',
  cantera: 'cantera lugar lugares localizacion escenario ciudad barrio taberna edificio sitio puerto muelle costa mar isla ruina cueva mazmorra templo fortaleza castillo camino sendero bosque',
  lore: 'lore ambientacion historia cultura facciones religion costumbres mundo ordenes panteon deidades dioses nobleza gremios linajes',
  // Aquí van las palabras de la SITUACIÓN, no las del módulo de origen: una
  // persecución por los tejados de Luskan tiene que enganchar con las reglas de
  // persecución vengan de donde vengan.
  mecanica:
    'mecanica regla reglas subsistema procedimiento tirada prueba complicacion persecucion perseguir huir huida escapar carrera tejados sigilo urbano intriga frio helada ventisca temperatura exposicion agotamiento asedio viaje travesia peligro navegacion naufragio abordaje veneno buceo combate',
  sheet_npc: 'ficha pnj personaje monstruo criatura estadisticas enemigo rival aliado',
  sheet_pj:
    'ficha protagonista personaje jugador diario runas adivinacion posesiones pertenencias equipo trasfondo cuaderno reliquia',
  sheet_companion:
    'ficha compañero familiar montura animal polilla lechuza cuervo mascota vinculo empatico espiritu',
  oracle: 'oraculo tabla tablas azar resultado tirada suceso evento',
  roster: 'elenco reparto personajes lista nombres pnjs habitantes',
  index: 'indice ganchos aventura trama capitulos guia',
  document: 'documento texto referencia apunte arranque prologo premisa inicio introduccion trasfondo origen rescate encuentro'
};

function crearFragmento(file: ProjectFile, titulo: string, texto: string): Fragmento {
  /*
   * El NOMBRE del archivo y su etiqueta entran en el índice de cada fragmento.
   *
   * Un párrafo suelto sobre un barrio no dice de qué documento sale, así que
   * una consulta como «buscamos un sitio donde dormir en Aguas Profundas» no
   * enganchaba con la cantera de Aguas Profundas salvo que esas palabras
   * estuvieran literalmente en el párrafo. Con el nombre y la etiqueta dentro,
   * todos los fragmentos de ese archivo saben de dónde vienen y para qué son.
   */
  /*
   * Las etiquetas de la IA entran DOS veces, y es a propósito.
   *
   * Son la única parte del índice que sabe cosas que el texto no dice —que
   * este documento sobre Menzoberranzan le sirve a Jarlaxle, por ejemplo— y
   * compiten contra fragmentos enteros de prosa donde el término buscado
   * aparece muchas veces. Con una sola aparición se quedaban por debajo del
   * ruido. Es el mismo truco que ya se usa con las cosas de la protagonista en
   * `consultaDelTurno`, y por el mismo motivo.
   *
   * Dos y no más: si pesaran demasiado, un documento bien etiquetado saldría
   * en todas las escenas y volveríamos al acaparamiento que arregló el reparto
   * por documento.
   */
  const etiquetas = (file.etiquetasBusqueda || '').trim();
  const esFijado = file.pinnedToScene ? 'escenario activo escena actual' : '';
  const procedencia = `${file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')} ${
    PALABRAS_DE_CATEGORIA[file.category as NonNullable<ProjectFile['category']>] || ''
  } ${etiquetas} ${etiquetas} ${esFijado}`;
  // El título jerárquico (breadcrumbs) entra doblado para que tanto la ciudad/región superior
  // como el establecimiento específico respondan con firmeza si la escena los menciona.
  const tokens = tokenizar(`${procedencia} ${titulo} ${titulo} ${texto}`);
  const frecuencias = new Map<string, number>();
  for (const t of tokens) frecuencias.set(t, (frecuencias.get(t) || 0) + 1);
  return {
    fileId: file.id,
    fileName: file.name,
    titulo,
    texto,
    frecuencias,
    largo: tokens.length || 1
  };
}

// ---------------------------------------------------------------- índice

export interface Indice {
  fragmentos: Fragmento[];
  /** En cuántos fragmentos aparece cada término. */
  documentos: Map<string, number>;
  largoMedio: number;
  clave: string;
}

const cache = new Map<string, Indice>();

/** Cambia si cambia cualquier archivo o su estado de fijación a la escena, y solo entonces se reindexa. */
function claveDe(files: ProjectFile[]): string {
  return files
    .map(
      f =>
        `${f.id}:${(f.content || '').length}:${(f.etiquetasBusqueda || '').length}:${
          f.pinnedToScene ? 'pin' : '0'
        }`
    )
    .join('|');
}

export function construirIndice(files: ProjectFile[]): Indice {
  const clave = claveDe(files);
  const hit = cache.get(clave);
  if (hit) return hit;

  const fragmentos = files.flatMap(f => trocear(f));
  const documentos = new Map<string, number>();
  for (const fr of fragmentos) {
    for (const termino of fr.frecuencias.keys()) {
      documentos.set(termino, (documentos.get(termino) || 0) + 1);
    }
  }
  const largoMedio = fragmentos.length ? fragmentos.reduce((a, f) => a + f.largo, 0) / fragmentos.length : 1;

  const indice: Indice = { fragmentos, documentos, largoMedio, clave };
  // Solo se guarda el último: son campañas de una en una y el índice de un manual
  // grande ocupa lo suyo en memoria.
  cache.clear();
  cache.set(clave, indice);
  return indice;
}

// ---------------------------------------------------------------- búsqueda

const K1 = 1.5;
const B = 0.75;

export interface Resultado {
  fragmento: Fragmento;
  puntuacion: number;
  /** Los términos de la consulta que han hecho saltar este fragmento. */
  aciertos: string[];
}

/**
 * Cuánto pesa un término que NADIE ha dicho, comparado con uno que sí.
 *
 * Los puentes tienen que empujar, no mandar. A 1 —que es lo que pasaba al
 * pegarlos sin más al final de la consulta, porque `buscar` deduplica y no mira
 * cuántas veces aparece un término— un puente valía tanto como el nombre que la
 * jugadora acaba de escribir, y la escena dejaba de decidir. A 0 no sirven de
 * nada. A la mitad, un documento que solo casa por implicación puede asomar,
 * pero nunca por delante del que casa por lo que de verdad se ha dicho.
 */
const PESO_PUENTE = 0.5;

export function buscar(
  indice: Indice,
  consulta: string,
  maximo = 8,
  terminosPuente?: Set<string>
): Resultado[] {
  const terminos = [...new Set(tokenizar(consulta))];
  if (!terminos.length || !indice.fragmentos.length) return [];

  const N = indice.fragmentos.length;
  const resultados: Resultado[] = [];

  for (const fragmento of indice.fragmentos) {
    let puntuacion = 0;
    const aciertos: string[] = [];

    for (const termino of terminos) {
      const tf = fragmento.frecuencias.get(termino);
      if (!tf) continue;
      const df = indice.documentos.get(termino) || 1;
      // IDF de BM25: un término que sale en casi todos los fragmentos no informa;
      // uno que sale en dos, muchísimo. Es lo que hace que los nombres propios
      // manden sobre las palabras corrientes.
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const norma = 1 - B + (B * fragmento.largo) / indice.largoMedio;
      const peso = terminosPuente?.has(termino) ? PESO_PUENTE : 1;
      puntuacion += peso * idf * ((tf * (K1 + 1)) / (tf + K1 * norma));
      aciertos.push(termino);
    }

    if (puntuacion > 0) resultados.push({ fragmento, puntuacion, aciertos });
  }

  return resultados.sort((a, b) => b.puntuacion - a.puntuacion).slice(0, maximo);
}

/**
 * Recupera fragmentos hasta llenar el presupuesto de caracteres.
 *
 * EL REPARTO IMPORTA TANTO COMO LA PUNTUACIÓN.
 *
 * Antes esto cogía los 12 mejores fragmentos del montón y los metía en orden
 * hasta llenar. Suena razonable y está mal, porque los fragmentos no compiten
 * en igualdad: un documento con muchas secciones que casan puede quedarse con
 * los doce huecos, y entonces los demás no pierden la puja, es que no llegan a
 * jugarla.
 *
 * Medido en la campaña: en una conversación con Jarlaxle —un drow de
 * Menzoberranzan— el compendio de Bregan D'aerthe ganaba todos los turnos por
 * su nombre propio y la cantera de cultura drow sacaba CERO fragmentos, con la
 * escena pidiéndola a gritos. El Narrador, sin ella, no se equivocaba: se
 * quedaba en vaguedades («la pompa de las mujeres de allá abajo»), que es un
 * agujero tapado con un gesto y no se nota leyendo.
 *
 * Así que ahora se reparte en dos vueltas: primero UN fragmento de cada
 * documento que venga al caso, de mejor a peor, y solo después se rellena el
 * hueco que quede con los segundos y terceros. Ningún documento puede
 * acaparar, y el que tiene algo que decir dice al menos una cosa.
 *
 * El corte por puntuación se mantiene —el ruido en un prompt cuesta lo mismo
 * que la información— pero baja del 35% al 15%: con el reparto arreglado, lo
 * que antes había que cortar por acaparamiento ahora se corta solo por
 * presupuesto.
 */
/**
 * 🗺️ EL COMODÍN: amplía la consulta con lo que nadie ha dicho en voz alta.
 *
 * El buscador es léxico y esa es su cárcel: encuentra «Braelin» porque alguien
 * escribió «Braelin», y el compendio de la banda se queda en el estante porque
 * en la frase no salía «Bregan D\'aerthe». Toda la semántica que hace falta
 * —que un lugarteniente arrastra a su banda, a su jefe y a su cuartel— la tiene
 * que poner alguien desde fuera.
 *
 * La pone el árbol de vinculación, una vez, offline. Aquí solo se aplica: si un
 * puente aparece en la consulta del turno, sus términos relacionados entran
 * también. Cuesta cero peticiones y es la diferencia entre un motor que cuenta
 * palabras y uno que sabe de qué va la campaña.
 *
 * ⚠️ Con freno: los términos añadidos van AL FINAL y limitados. Una consulta
 * ampliada sin límite deja de parecerse a la escena —y entonces el buscador
 * rescata el mundo entero, que es igual de inútil que no rescatar nada.
 */
export function ampliarConPuentes(
  consulta: string,
  puentes?: { termino: string; relacionados: string[] }[]
): { consulta: string; puente: Set<string> } {
  if (!consulta || !puentes?.length) return { consulta, puente: new Set() };
  const base = normalizarTexto(consulta);
  const yaEsta = new Set(tokenizar(consulta));
  const extra: string[] = [];

  for (const p of puentes) {
    if (!p.termino) continue;
    const termino = normalizarTexto(p.termino);
    // El puente entra solo si su término se dice DE VERDAD en el turno.
    if (termino.length < 3 || !base.includes(termino)) continue;
    for (const rel of p.relacionados || []) {
      // Y de lo relacionado solo entra lo que aún no estaba: ampliar con lo que
      // ya se ha dicho no amplía nada, solo desequilibra la puntuación.
      const nuevos = tokenizar(rel).filter(t => !yaEsta.has(t));
      if (!nuevos.length) continue;
      nuevos.forEach(t => yaEsta.add(t));
      extra.push(rel);
      if (extra.length >= TOPE_TERMINOS_PUENTE) break;
    }
    if (extra.length >= TOPE_TERMINOS_PUENTE) break;
  }

  if (!extra.length) return { consulta, puente: new Set() };
  // Los términos añadidos se marcan para que `buscar` sepa que valen menos:
  // empujan, no mandan.
  const puente = new Set(extra.flatMap(t => tokenizar(t)).filter(t => !tokenizar(consulta).includes(t)));
  return { consulta: `${consulta} ${extra.join(' ')}`, puente };
}

/** Cuántos términos puente como mucho. Más que esto y la consulta deja de ser la escena. */
const TOPE_TERMINOS_PUENTE = 12;

export interface OpcionesRecuperacion {
  lugarActual?: string;
  archivosFijados?: string[];
}

export function recuperar(
  files: ProjectFile[],
  consulta: string,
  presupuesto = 6000,
  puentes?: { termino: string; relacionados: string[] }[],
  opciones?: OpcionesRecuperacion
): Resultado[] {
  const ampliada = ampliarConPuentes(consulta, puentes);
  const indice = construirIndice(files);
  // Se piden muchos más candidatos que huecos: con doce no había de dónde
  // diversificar, porque los doce eran del mismo puñado de documentos.
  const candidatos = buscar(indice, ampliada.consulta, 40, ampliada.puente);
  if (!candidatos.length) return [];

  // Reconocimiento de cantera o archivo del escenario activo
  const mapaArchivos = new Map(files.map(f => [f.name, f]));
  const tokensLugar = opciones?.lugarActual ? tokenizar(opciones.lugarActual) : [];

  const esDeEscena = (fileName: string): boolean => {
    const f = mapaArchivos.get(fileName);
    if (!f) return false;
    if (f.pinnedToScene) return true;
    if (opciones?.archivosFijados?.includes(f.id)) return true;
    if (tokensLugar.length > 0) {
      const normName = normalizarTexto(f.name);
      const normTags = normalizarTexto(f.etiquetasBusqueda || '');
      // Coincidencia con nombres propios o sustantivos clave del lugar (mínimo 4 caracteres para evitar ruido)
      const match = tokensLugar.some(t => t.length >= 4 && (normName.includes(t) || normTags.includes(t)));
      if (match) return true;
    }
    return false;
  };

  // Impulsar puntuación de los fragmentos que pertenecen al escenario activo
  for (const c of candidatos) {
    if (esDeEscena(c.fragmento.fileName)) {
      c.puntuacion *= 1.25;
    }
  }
  candidatos.sort((a, b) => b.puntuacion - a.puntuacion);

  const corte = candidatos[0].puntuacion * 0.15;

  const elegidos: Resultado[] = [];
  const yaElegidos = new Set<Resultado>();
  const gastadoPor = new Map<string, number>();
  const cuantosDe = new Map<string, number>();
  let gastado = 0;

  const costeDe = (c: Resultado) => c.fragmento.texto.length + c.fragmento.titulo.length + 40;

  const intentar = (c: Resultado, respetarTopeDeDocumento: boolean): boolean => {
    if (yaElegidos.has(c)) return false;
    if (c.puntuacion < corte) return false;
    const doc = c.fragmento.fileName;
    const coste = costeDe(c);
    if (gastado + coste > presupuesto) return false;

    const activo = esDeEscena(doc);
    const maxFrags = activo ? 5 : 3;
    const maxGasto = activo
      ? Math.max(2800, Math.round(presupuesto * 0.65))
      : Math.max(1800, Math.round(presupuesto * 0.4));

    if (respetarTopeDeDocumento) {
      if ((cuantosDe.get(doc) || 0) >= maxFrags) return false;
      if ((gastadoPor.get(doc) || 0) + coste > maxGasto) return false;
    }
    elegidos.push(c);
    yaElegidos.add(c);
    gastado += coste;
    gastadoPor.set(doc, (gastadoPor.get(doc) || 0) + coste);
    cuantosDe.set(doc, (cuantosDe.get(doc) || 0) + 1);
    return true;
  };

  // Primera vuelta: lo mejor de los documentos fijados o del escenario activo primero
  const vistos = new Set<string>();
  for (const c of candidatos) {
    if (esDeEscena(c.fragmento.fileName)) {
      if (vistos.has(c.fragmento.fileName)) continue;
      vistos.add(c.fragmento.fileName);
      intentar(c, true);
    }
  }

  // Luego lo mejor del resto de documentos de fondo
  for (const c of candidatos) {
    if (vistos.has(c.fragmento.fileName)) continue;
    vistos.add(c.fragmento.fileName);
    intentar(c, true);
  }

  // Segunda vuelta: con lo que sobre, se profundiza en los que más puntúan.
  for (const c of candidatos) intentar(c, true);

  // Tercera: si aún sobra presupuesto y ya no hay nada que respete los topes,
  // se rellena sin ellos antes que devolver hueco sin usar.
  for (const c of candidatos) intentar(c, false);

  return elegidos.sort((a, b) => b.puntuacion - a.puntuacion);
}

export interface DisparadoresDeTurno {
  /** Referencias explícitas escritas por la jugadora (@archivo o [consulta: tema]). */
  explicitos: string[];
  /** Categorías temáticas de rol detectadas en el turno (combate, magia, fe, descanso, etc.). */
  categorias: string[];
  /** Términos adicionales de expansión semántica (peso reducido para no pisar nombres propios). */
  terminosExtra: string[];
}

export const DISPARADORES_TEMATICOS_ROL: {
  id: string;
  etiqueta: string;
  patron: RegExp;
  expansion: string[];
}[] = [
  {
    id: 'combate',
    etiqueta: 'Combate y equipo',
    patron: /\b(atac\w*|golpe\w*|espada|daga|arco|flecha|armadura|escudo|iniciativa|esquiv\w*|herid\w*|sangr\w*|veneno|emboscad\w*|combate|pelea|arma|armas|desenfund\w*|dispar\w*)\b/i,
    expansion: ['combate', 'ataque', 'arma', 'armadura', 'dano', 'herida', 'veneno', 'iniciativa', 'resistencia']
  },
  {
    id: 'magia',
    etiqueta: 'Magia y habilidades',
    patron: /\b(conjur\w*|hechiz\w*|magi\w*|truco|ranura|ritual|concentraci[oó]n|forma\s+salvaje|transform\w*|dru[ií]d\w*|arcan\w*|invoc\w*|telepat[ií]a|psi[oó]nic\w*|detectar\s+magia|lanzar)\b/i,
    expansion: ['magia', 'conjuro', 'hechizo', 'truco', 'ranura', 'ritual', 'transformacion', 'habilidad', 'rasgo']
  },
  {
    id: 'fe',
    etiqueta: 'Fe, dioses y espíritu',
    patron: /\b(dios\w*|pante[oó]n|rez\w*|plegaria|templo|altar|ofrenda|esp[ií]ritu|gu[ií]a|eggun|maldici[oó]n|juramento|bendici[oó]n|sagrado|profano|culto)\b/i,
    expansion: ['dios', 'fe', 'espiritu', 'guia', 'plegaria', 'ofrenda', 'maldicion', 'templo', 'culto']
  },
  {
    id: 'descanso',
    etiqueta: 'Descanso y supervivencia',
    patron: /\b(descans\w*|dormir|duerm\w*|trance|acamp\w*|fr[ií]o|helad\w*|hipotermia|mojad\w*|hambre|sed|cansanci\w*|fatiga|agotamiento|curar\w*|vendas|posada)\b/i,
    expansion: ['descanso', 'trance', 'cansancio', 'agotamiento', 'frio', 'hipotermia', 'curacion', 'supervivencia']
  },
  {
    id: 'idiomas_objetos',
    etiqueta: 'Idiomas, diario y objetos',
    patron: /\b(idioma|lengua|se[nñ]as|acento|drow|com[uú]n|[eé]lfico|diario|carta|nota|mapa|mochila|zurr[oó]n|inventario|objeto|moneda|oro|plata|viol[ií]n|instrumento)\b/i,
    expansion: ['idioma', 'lengua', 'acento', 'diario', 'inventario', 'equipo', 'objeto', 'pertenencias']
  },
  {
    id: 'intriga',
    etiqueta: 'Facciones, pistas e intriga',
    patron: /\b(facci[oó]n|gremio|sindicato|casa\s+noble|rumor|pista|secreto|investig\w*|perspicacia|enga[nñ]o|persuasi[oó]n|sigilo|espiar|taberna|muelle|puerto|barco|capit[aá]n)\b/i,
    expansion: ['faccion', 'secreto', 'pista', 'rumor', 'taberna', 'puerto', 'muelle', 'gremio', 'politica']
  }
];

/**
 * Motor determinista de disparadores de consulta (0 peticiones API).
 *
 * Como Gemma 4 no es un agente autónomo que llame a herramientas antes de
 * responder, la aplicación detecta de forma automática qué disparadores se han
 * activado en el turno:
 * 1. Menciones explícitas (`@luskan`, `@ficha`, `[consulta: magia]`).
 * 2. Disparadores temáticos de rol (combate, magia, fe, descanso, idiomas, intriga).
 * 3. Continuidad de escena (si el jugador pulsa `.` o `>`, hereda el último latido y el HUD).
 */
export function detectarDisparadoresDeTurno(
  textoJugadora: string,
  ultimaNarracion?: string
): DisparadoresDeTurno {
  const texto = (textoJugadora || '').trim();
  const esContinuar = /^(\.|>|continuar|sigue|adelante)$/i.test(texto);
  const textoAnalisis = esContinuar
    ? `${ultimaNarracion || ''}`
    : `${texto}\n${(ultimaNarracion || '').slice(-400)}`;

  const explicitos: string[] = [];
  // @nombre o @"nombre con espacios"
  for (const m of texto.matchAll(/@(?:"([^"]{2,50})"|([A-Za-zÁÉÍÓÚÑáéíóúñ0-9_-]{2,40}))/g)) {
    const val = (m[1] || m[2] || '').trim();
    if (val) explicitos.push(val);
  }
  // [consulta: ...] o consulta: ...
  for (const m of texto.matchAll(/(?:\[\s*consulta\s*:\s*([^\]]+)\]|^consulta\s*:\s*(.+)$)/gim)) {
    const val = (m[1] || m[2] || '').trim();
    if (val) explicitos.push(val);
  }

  const categorias: string[] = [];
  const terminosExtra: string[] = [];
  for (const disp of DISPARADORES_TEMATICOS_ROL) {
    if (disp.patron.test(textoAnalisis)) {
      categorias.push(disp.etiqueta);
      terminosExtra.push(...disp.expansion);
    }
  }

  return {
    explicitos: [...new Set(explicitos)],
    categorias,
    terminosExtra: [...new Set(terminosExtra)].slice(0, 14)
  };
}

/**
 * La consulta con la que se busca cada turno.
 *
 * No basta con lo que acaba de escribir la jugadora: «abro la puerta» o «.» no
 * tiene términos buscables por sí solo. Se mezcla con los disparadores
 * detectados (menciones `@archivo`, intención temática), lo último que narró
 * el Narrador, la ubicación del HUD (`📍`), quién está presente (`👥`) y los
 * nombres/posesiones vivos en la memoria.
 */
export function consultaDelTurno({
  textoJugadora,
  ultimaNarracion,
  nombres,
  suyo,
  lugarActual,
  presentesActuales,
  climaActual
}: {
  textoJugadora: string;
  ultimaNarracion?: string;
  nombres?: string[];
  /**
   * Lo que es DE ELLA: su equipo, su compañero animal, su diario.
   */
  suyo?: string[];
  /** Localización de la escena según el HUD o la crónica (📍). */
  lugarActual?: string;
  /** Quién está físicamente presente en la sala o escena (👥). */
  presentesActuales?: string[];
  /** Clima o atmósfera sensorial (🌤). */
  climaActual?: string;
}): string {
  const MAX_NOMBRES = 24;
  const disparadores = detectarDisparadoresDeTurno(textoJugadora, ultimaNarracion);
  const esContinuar = /^(\.|>|continuar|sigue|adelante)$/i.test((textoJugadora || '').trim());

  // Extraer términos del lugar actual (ciudad, distrito, edificio)
  const partesLugar = lugarActual
    ? lugarActual
        .split(/·|—|--|,|\/|\|/)
        .map(p => p.trim().replace(/^[*_\s]+|[*_\s]+$/g, ''))
        .filter(p => p.length >= 2)
    : [];
  const lugarCadena = partesLugar.join(' ');

  const explicitosCadena = disparadores.explicitos.join(' ');

  const partes = [
    // Menciones explícitas (@archivo o consulta:) triplicadas para mandar en BM25
    explicitosCadena,
    explicitosCadena,
    explicitosCadena,
    esContinuar ? '' : textoJugadora || '',
    // Doblado: describe el turno que se va a jugar
    esContinuar ? '' : textoJugadora || '',
    // El LUGAR de la escena (doblado para que la cantera del lugar suba de inmediato)
    lugarCadena,
    lugarCadena,
    // Quién está físicamente presente en la escena
    (presentesActuales || []).join(' '),
    (presentesActuales || []).join(' '),
    // Al pulsar "." heredamos algo más del último latido para no perder el hilo
    (ultimaNarracion || '').slice(esContinuar ? -1100 : -800),
    climaActual || '',
    (nombres || []).slice(0, MAX_NOMBRES).join(' '),
    (suyo || []).join(' '),
    (suyo || []).join(' '),
    // Disparadores temáticos (combate, magia, fe, descanso, idiomas, intriga)
    disparadores.terminosExtra.join(' ')
  ];
  return partes.filter(Boolean).join('\n');
}


/** El encabezado del bloque de puentes dentro del mapa de relaciones. */
export const TITULO_PUENTES = '## 🃏 PUENTES DE BÚSQUEDA — el comodín';

/**
 * Escribe los puentes dentro del mapa, en un bloque que se puede leer y CORREGIR.
 *
 * Los puentes vivían solo en la memoria del proyecto: invisibles. Si el
 * vinculador se inventaba uno malo —«Luskan» tirando de media biblioteca— no
 * había forma de verlo, y mucho menos de arreglarlo. Puestos aquí, en el
 * documento que ya viaja entero cada turno, se miran de un vistazo y se editan
 * a mano desde la pantalla de Archivos.
 *
 * El formato es a propósito lo más tonto posible —«término → uno, dos, tres»—
 * para que escribirlo a mano no tenga misterio y un renglón mal puesto solo se
 * pierda a sí mismo.
 */
export function escribirPuentesEnMapa(
  mapa: string,
  puentes: { termino: string; relacionados: string[] }[]
): string {
  const base = (mapa || '').split(TITULO_PUENTES)[0].trimEnd();
  if (!puentes.length) return base;
  const lineas = puentes.map(p => `- ${p.termino} → ${p.relacionados.join(', ')}`);
  return `${base}

${TITULO_PUENTES}

> Esto NO es prosa: lo lee el buscador. Cuando en una escena se dice el término
> de la izquierda, también se busca lo de la derecha, aunque nadie lo haya
> nombrado. Pesan la mitad que lo que sí se ha dicho, así que empujan sin mandar.
> **Se puede editar a mano**: un renglón por puente, con la flecha \`→\` y las
> palabras separadas por comas. Lo que esté mal escrito simplemente se ignora.

${lineas.join('\n')}
`;
}

/**
 * Lee los puentes de vuelta del documento, para que la edición a mano cuente.
 */
export function leerPuentesDelMapa(contenido?: string): { termino: string; relacionados: string[] }[] {
  if (!contenido || !contenido.includes(TITULO_PUENTES)) return [];
  const bloque = contenido.split(TITULO_PUENTES)[1] || '';
  const out: { termino: string; relacionados: string[] }[] = [];
  for (const linea of bloque.split(/\r?\n/)) {
    const l = linea.trim();
    if (!l.startsWith('-') && !l.startsWith('*')) continue;
    const cuerpo = l.replace(/^[-*]\s*/, '');
    const flecha = cuerpo.split(/→|->|:/);
    if (flecha.length < 2) continue;
    const termino = flecha[0].trim().replace(/^\*+|\*+$/g, '').slice(0, 60);
    const relacionados = flecha
      .slice(1)
      .join(' ')
      .split(',')
      .map(r => r.trim().replace(/^\*+|\*+$/g, '').slice(0, 60))
      .filter(r => r.length >= 3);
    if (termino.length >= 3 && relacionados.length) out.push({ termino, relacionados });
    if (out.length >= 200) break;
  }
  return out;
}


/**
 * `[PUENTE: Soluun | Eldreth Veluuthra, pistoleros, cazadores nocturnos]`
 *
 * El Director apuntando un comodín sobre la marcha, desde el chat de mesa. Es
 * la vía que faltaba: el vinculador teje lo que puede deducir leyendo, pero los
 * puentes que de verdad valen son los que solo sabe quien lleva la campaña —que
 * Soluun caza a la Eldreth Veluuthra no se deduce del módulo, se decidió en una
 * conversación—. Y son justo los que hacen falta en el momento en que se nota
 * que faltan: la jugadora pregunta por algo y no sube nada.
 */
const PUENTE_RE = /\[\s*PUENTE\s*:\s*([^\]]+)\]/gi;

export function leerPuentes(texto: string): { termino: string; relacionados: string[] }[] {
  if (!texto || !/PUENTE/i.test(texto)) return [];
  PUENTE_RE.lastIndex = 0;
  const out: { termino: string; relacionados: string[] }[] = [];
  let m: RegExpExecArray | null;
  while ((m = PUENTE_RE.exec(texto)) !== null) {
    const partes = m[1].split(/\||→|->/);
    if (partes.length < 2) continue;
    const termino = partes[0].trim().slice(0, 60);
    const relacionados = [
      ...new Set(
        partes
          .slice(1)
          .join(',')
          .split(',')
          .map(r => r.trim().slice(0, 60))
          .filter(r => r.length >= 3)
      )
    ].slice(0, 8);
    if (termino.length >= 3 && relacionados.length) out.push({ termino, relacionados });
  }
  return out;
}

/**
 * Añade puentes a los que ya había, sin repetir y sin perder lo anterior.
 *
 * Un término que ya existía se ENRIQUECE —se le suman los relacionados nuevos—
 * en vez de reemplazarse: corregir sobre la marcha no puede borrar lo que tejió
 * el vinculador, igual que el vinculador no borra lo que se escribió a mano.
 */
export function fusionarPuentes(
  previos: { termino: string; relacionados: string[] }[],
  nuevos: { termino: string; relacionados: string[] }[]
): { termino: string; relacionados: string[] }[] {
  const out = previos.map(p => ({ termino: p.termino, relacionados: [...p.relacionados] }));
  for (const n of nuevos) {
    const existente = out.find(p => p.termino.toLowerCase() === n.termino.toLowerCase());
    if (!existente) {
      out.push({ termino: n.termino, relacionados: [...n.relacionados] });
      continue;
    }
    const yaEsta = new Set(existente.relacionados.map(r => r.toLowerCase()));
    for (const r of n.relacionados) {
      if (!yaEsta.has(r.toLowerCase())) {
        existente.relacionados.push(r);
        yaEsta.add(r.toLowerCase());
      }
    }
    existente.relacionados = existente.relacionados.slice(0, 8);
  }
  return out.slice(0, 200);
}
