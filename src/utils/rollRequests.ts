import { quitarEtiquetasInternas } from './etiquetasInternas';
/**
 * Peticiones de tirada del Narrador.
 *
 * El Narrador escribe `[Petición de Tirada: Percepción | CD 15]` cuando una acción
 * del protagonista tiene resultado incierto. Aquí las localizamos para pintarlas
 * como un aviso con botón en vez de dejarlas como texto suelto en mitad del relato.
 */

export interface RollRequest {
  /** Habilidad o característica pedida, tal cual la escribió el Narrador (o contexto si es Story Cubes). */
  skill: string;
  /** Clase de dificultad, si la indicó. */
  dc?: number;
  /** Tipo de tirada solicitada: dado clásico d20 o Story Cubes narrativos. */
  kind?: 'dice' | 'story_cubes';
  /** Cantidad de Story Cubes solicitados (1 a 3 habitualmente). */
  cubeCount?: number;
  /** El texto original completo, para poder recortarlo del cuerpo del mensaje. */
  raw: string;
}

/**
 * Acepta variantes con y sin tilde, con «CD», «DC» o «Dificultad», con «|», «-», «,» o entre paréntesis,
 * con 'Petición de Tirada', 'Petición de Salvación' o 'Tirada requerida'.
 */
const ROLL_REQUEST_RE =
  /(?:\*{1,2})?\[\s*(?:petici[oó]n\s+de\s+(?:tirada|salvaci[oó]n)|tirada\s+requerida)\s*:\s*([^\]]+)\](?:\*{1,2})?/gi;

const DICE_LINE_RE =
  /^[ \t]*(?:\*{1,2})?`?🎲[ \t]*([^\n`]+?(?:\b(?:cd|dc|dificultad)\s*[:=]?\s*\d{1,3}|\bd20\b[^\n`]*))`?(?:\*{1,2})?[ \t]*$/gim;

/**
 * Peticiones explícitas de Story Cubes:
 * - `[Story Cubes: 2]`, `[Story Cubes: 3 — qué esconde]`, `[Petición de Story Cubes: 2]`
 * - `🎲 2 Story Cubes`, `🎲 Story Cubes (3) — qué hay en el cofre`
 * - Línea suelta imperativa al final: `Tira 2 Story Cubes para saber qué esconde.` / `Story Cubes: 2`
 */
const STORY_CUBES_BRACKET_RE =
  /(?:\*{1,2})?\[\s*(?:(?:petici[oó]n|tirada)\s+de\s+)?story\s*cubes?\s*(?::|\||—|-)\s*([^\]]+)\](?:\*{1,2})?/gi;

const STORY_CUBES_LINE_RE =
  /^[ \t]*(?:\*{1,2})?`?(?:🎲\s*)?(?:(?:tira|lanza|pide|tirada\s+de)\s+)?(?:(\d)\s*(?:a\s*(\d)\s*)?story\s*cubes?(?:\s*(?:[:—–-]\s*|\bpara\s+)([^\n`]+))?|story\s*cubes?\s*(?:\(\s*(\d)\s*\)|[:—–-]\s*(\d)(?:\s*[—–-]\s*([^\n`]+))?))`?(?:\*{1,2})?[ \t]*$/gim;

function extractStoryCubesInfo(rawInner: string): { count: number; context: string } | null {
  if (!/story\s*cubes?/i.test(rawInner)) return null;
  const countMatch =
    rawInner.match(/\b([1-9])\s*(?:cubos?|dados?)?\b/i) ||
    rawInner.match(/\(\s*([1-9])\s*\)/);
  const count = countMatch ? Math.max(1, Math.min(9, Number(countMatch[1]))) : 3;
  const context = rawInner
    .replace(/story\s*cubes?/gi, '')
    .replace(/\b(?:tira|lanza|tirada|cubos?|dados?)\b/gi, '')
    .replace(/\(\s*\d+\s*\)/g, '')
    .replace(/\b[1-9]\b/g, '')
    .replace(/^[\s|:—–-]+|[\s|:—–-]+$/g, '')
    .trim();
  return { count, context };
}

export function parseRollRequests(text: string): RollRequest[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const hasBracket = lower.includes('tirada') || lower.includes('salvaci');
  const hasDice = text.includes('🎲');
  const hasStoryCubes = /story\s*cubes?/i.test(text);
  if (!hasBracket && !hasDice && !hasStoryCubes) return [];

  const out: RollRequest[] = [];
  const seen = new Set<string>();

  const pushMatch = (rawContent: string, fullMatch: string) => {
    const clean = rawContent.trim();
    if (!clean) return;

    // Detectar si una [Petición de Tirada: ...] pide en realidad Story Cubes
    const scInfo = extractStoryCubesInfo(clean);
    if (scInfo) {
      const key = `story_cubes:${scInfo.count}:${scInfo.context.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        kind: 'story_cubes',
        cubeCount: scInfo.count,
        skill: scInfo.context || 'Story Cubes',
        raw: fullMatch
      });
      return;
    }

    let dc: number | undefined = undefined;
    const cdMatch = clean.match(/(?:cd|dc|dificultad)\s*[:=]?\s*(\d{1,3})/i);
    if (cdMatch) {
      dc = Number(cdMatch[1]);
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      kind: 'dice',
      skill: clean,
      dc,
      raw: fullMatch
    });
  };

  if (hasBracket) {
    ROLL_REQUEST_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ROLL_REQUEST_RE.exec(text)) !== null) {
      pushMatch(match[1] || '', match[0]);
    }
  }

  if (hasDice) {
    DICE_LINE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = DICE_LINE_RE.exec(text)) !== null) {
      pushMatch(match[1] || '', match[0]);
    }
  }

  if (hasStoryCubes) {
    STORY_CUBES_BRACKET_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = STORY_CUBES_BRACKET_RE.exec(text)) !== null) {
      const inner = (match[1] || '').trim();
      // Evitar confundir resultados ya tirados tipo [Story Cubes (3): Llave · Cuervo · Mapa]
      if (/[·•]/.test(inner)) continue;
      const scInfo = extractStoryCubesInfo(`Story Cubes ${inner}`);
      if (scInfo) {
        const key = `story_cubes:${scInfo.count}:${scInfo.context.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          kind: 'story_cubes',
          cubeCount: scInfo.count,
          skill: scInfo.context || 'Story Cubes',
          raw: match[0]
        });
      }
    }

    STORY_CUBES_LINE_RE.lastIndex = 0;
    while ((match = STORY_CUBES_LINE_RE.exec(text)) !== null) {
      const fullLine = match[0];
      // Si ya viene con corchetes de resultado, lo gestiona RollBadge
      if (/^\s*\[/.test(fullLine)) continue;
      const numRaw = match[2] || match[1] || match[4] || match[5];
      const count = numRaw ? Math.max(1, Math.min(9, Number(numRaw))) : 3;
      const context = (match[3] || match[6] || '').replace(/[.]+$/, '').trim();
      const key = `story_cubes:${count}:${context.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        kind: 'story_cubes',
        cubeCount: count,
        skill: context || 'Story Cubes',
        raw: fullLine
      });
    }
  }

  return out;
}

/** Quita las peticiones del cuerpo del mensaje: se pintan aparte, con su botón. */
export function stripRollRequests(text: string): string {
  if (!text) return text;
  ROLL_REQUEST_RE.lastIndex = 0;
  DICE_LINE_RE.lastIndex = 0;
  STORY_CUBES_BRACKET_RE.lastIndex = 0;
  STORY_CUBES_LINE_RE.lastIndex = 0;
  return text
    .replace(ROLL_REQUEST_RE, '')
    .replace(DICE_LINE_RE, '')
    .replace(STORY_CUBES_BRACKET_RE, (full, inner: string) =>
      /[·•]/.test(inner || '') ? full : ''
    )
    .replace(STORY_CUBES_LINE_RE, full => (/^\s*\[/.test(full) ? full : ''))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * El registro de estado y todas las etiquetas técnicas se recortan al guardar el mensaje,
 * pero un mensaje editado a mano o venido de una importación puede traerlo. Limpiar también
 * al pintar sale gratis y evita que se cuele cualquier etiqueta en mitad del relato.
 */
/**
 * ⛔ LAS PREGUNTAS DEL NARRADOR SE BORRABAN ANTES DE ENSEÑARLAS.
 *
 * `[Pregunta de Mesa: ...]` es la vía por la que el Director pregunta en vez de
 * inventarse un dato: qué arranque se juega, qué encuentra un PNJ en el diario,
 * cómo ayuda exactamente la protagonista. Está documentada por todo el envío y
 * el Narrador la usa.
 *
 * Y `stripStateTag` la BORRABA del texto antes de pintarlo. Así que el Narrador
 * preguntaba, la aplicación se tragaba la pregunta, y a la jugadora le llegaba
 * una escena que se paraba sin decir por qué. La aplicación callándose justo
 * donde tenía que gritar, otra vez.
 *
 * Se siguen quitando de la prosa —para que no salgan como un corchete suelto en
 * mitad del párrafo— pero ahora se recogen antes y se pintan aparte.
 */
export function parsePreguntasDeMesa(text: string): string[] {
  if (!text) return [];
  const fuera: string[] = [];
  for (const m of text.matchAll(/\[\s*Pregunta\s+de\s+Mesa\s*:([^\]]*)\]/gi)) {
    const cuerpo = (m[1] || '').trim();
    if (cuerpo) fuera.push(cuerpo);
  }
  return fuera;
}

export function stripStateTag(text: string): string {
  if (!text) return '';
  return quitarEtiquetasInternas(text)
    .replace(/\[\s*Pregunta\s+de\s+Mesa\s*:[^\]]*\]/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Un dado de verdad: azar criptográfico, no `Math.random`. */
export function rollDie(sides: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / sides) * sides;
  let value = 0;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return (value % sides) + 1;
}

/**
 * El texto que se manda al Narrador. Enviamos el d20 **natural**: los modificadores
 * los aplica él, que es quien tiene la ficha delante y sabe si hay competencia,
 * ventaja o una condición encima.
 */
export function formatRollResult(req: RollRequest, natural: number): string {
  const dc = req.dc ? ` | CD ${req.dc}` : '';
  return `[Tirada de ${req.skill}: d20 natural = ${natural}${dc}]`;
}
