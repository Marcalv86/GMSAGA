import React from 'react';
import { Boxes, Dices, Sparkles, AlertTriangle, Flame } from 'lucide-react';

interface RollInfo {
  type: 'skill' | 'simple' | 'oracle_query' | 'oracle_meaning' | 'story_cubes' | 'dm';
  skillName?: string;
  sides?: number;
  natural?: number;
  dc?: number;
  question?: string;
  probability?: string;
  d100Result?: number;
  d100Pair?: [number, number];
  isDouble?: boolean;
  cubes?: string[];
  cubesContext?: string;
  dmContext?: string;
  /**
   * Contra qué se tira cuando no es una CD numérica: «Engaño pasivo», «SAB
   * pasiva del PJ». El formato que las instrucciones del DM piden en §4 es
   * justo ese, así que sin esto la tirada no se reconocía y salía en crudo.
   */
  contra?: string;
  total?: number;
  modifier?: number;
  rawText: string;
}

/**
 * Las cinco formas de tirada, en un solo sitio.
 *
 * Estaban duplicadas en las dos funciones de lectura y se les fue la mano a
 * cada una por su lado. Como son \`/g\`, guardan estado entre usos: por eso se
 * guardan como texto y se instancia una nueva cada vez.
 */
const PATRONES = {
  habilidad: String.raw`\[\s*Tirada\s+de\s+([^:]+?)\s*:\s*d(\d+)\s+natural\s*=\s*(\d+)(?:\s*[|,]\s*(?:CD|DC)\s*[:=]?\s*(\d+))?\s*\]`,
  simple: String.raw`\[\s*Tirada\s+d(\d+)\s*:\s*(\d+)\s*\]`,
  oraculoPregunta: String.raw`\[\s*Or[aá]culo\s*—\s*[«"']?([^»"'\n|]+?)[»"']?\s*\|\s*probabilidad\s*:\s*([^|\n]+?)\s*\|\s*d100\s*=\s*(\d+)(?:\s*\|\s*D[ÍI]GITOS\s+REPETIDOS)?\s*\]`,
  oraculoSignificado: String.raw`\[\s*Or[aá]culo\s*—\s*descubrir\s+significado\s*\|\s*d100\s*=\s*(\d+)\s+y\s+(\d+)\s*\]`,
  storyCubes: String.raw`\[\s*Story\s*Cubes?(?:\s*\(\s*\d+\s*\))?(?:\s*[—–-]\s*([^:\]\n]+))?\s*:\s*([^\]\n]+)\s*\]`,
  /**
   * Patrón flexible para cualquier tirada de DM, PNJ, Oculta o Resolución con corchetes.
   * Cubre todas las variantes de sintaxis generadas en mesa:
   *   [Tirada DM (DES, goblin acercándose): 14 vs SAB pasiva del PJ]
   *   [Tirada DM: DES (goblin) 14 vs SAB pasiva]
   *   [Tirada DM (DES): 14]
   *   [Tirada PNJ (Jarlaxle): 18 vs CD 15]
   *   [Tirada de PNJ (SAB): 17 vs CD 14]
   *   [Tirada del DM (DES): 14 vs 12]
   *   [Tirada PNJ - Sigilo: 15 vs 12]
   *   [Tirada oculta DM (DES): 14 vs 12]
   *   [Tirada: 14 natural + 3 = 17 vs CD 13 | Éxito]
   *   [Tirada (Perspicacia): 14 vs CD 13]
   */
  tiradaGenerica: String.raw`(?:\x60|[*_]{1,2})?\[\s*Tirada\b([^\]]+)\](?:\x60|[*_]{1,2})?`,
  /**
   * Resolución sin corchetes o fuga al inicio de párrafo:
   *   14 natural frente a CD 13:
   *   16 natural + 3 de Destreza = 19 frente a CD 14:
   */
  resolucionFuga: String.raw`(?:^|\n)\s*(\d+)\s+natural\s*(?:([+-]\s*\d+)(?:\s+de\s+[a-záéíóúñ]+)?)?\s*(?:=\s*(\d+))?\s+(?:frente\s+a|vs|contra)\s+(?:CD|DC)\s*[:=]?\s*(\d+)\s*[:—–-]?\s*`
} as const;

const nuevaRegex = (patron: string) => new RegExp(patron, 'gi');

/** Lee una coincidencia de tirada de DM / PNJ / genérica y la convierte en datos estructurados. */
function parseGenericoTirada(rawText: string, innerContent: string): RollInfo | null {
  // Ignorar si es una petición de tirada para el jugador [Petición de Tirada: ...]
  if (/^petici[oó]n\b/i.test(innerContent.trim())) {
    return null;
  }

  // 1. Contexto (quién o qué tira)
  let dmContext = '';
  const parenMatch = innerContent.match(/\(([^)]+)\)/);
  if (parenMatch) {
    dmContext = parenMatch[1].trim();
  } else {
    const headerMatch = innerContent.match(/^(?:(?:\s*oculta\s+)?(?:de\s+|del\s+)?(?:DM|PNJ|Master|Narrador)\s*[-:]?\s*([^:\d=[|]+)|([^:\d=[|]+):)/i);
    if (headerMatch) {
      dmContext = (headerMatch[1] || headerMatch[2] || '').trim();
    }
  }

  if (!dmContext) {
    if (/DM|Master|Narrador/i.test(innerContent)) {
      dmContext = 'Tirada del DM';
    } else if (/PNJ/i.test(innerContent)) {
      dmContext = 'Tirada de PNJ';
    } else {
      dmContext = 'Resolución';
    }
  }

  // 2. Dado de caras (ej: d20, d100, d6)
  const sidesMatch = innerContent.match(/\bd(\d+)\b/i);
  const sides = sidesMatch ? parseInt(sidesMatch[1], 10) : 20;

  // 3. Resultado natural y modificadores
  // Buscar números principales
  const numMatches = innerContent.match(/(?:d\d+\s*=\s*)?(\d+)(?:\s*natural)?(?:\s*([+-]\s*\d+))?(?:\s*=\s*(\d+))?/i);
  
  let natural = 10;
  let modifier = 0;
  let total: number | undefined = undefined;

  // Si encontramos un patrón numérico claro
  const cleanNums = innerContent.replace(/\(([^)]+)\)/g, '').replace(/d\d+/g, '');
  const digits = cleanNums.match(/\b\d+\b/g);

  if (numMatches && numMatches[1]) {
    natural = parseInt(numMatches[1], 10);
    if (numMatches[2]) {
      modifier = parseInt(numMatches[2].replace(/\s+/g, ''), 10);
    }
    if (numMatches[3]) {
      total = parseInt(numMatches[3], 10);
    } else {
      total = natural + modifier;
    }
  } else if (digits && digits.length > 0) {
    natural = parseInt(digits[0], 10);
    total = natural;
  }

  // 4. Dificultad o Versus
  let dc: number | undefined = undefined;
  let contra: string | undefined = undefined;

  const cdMatch = innerContent.match(/(?:CD|DC)\s*[:=]?\s*(\d+)/i);
  if (cdMatch) {
    dc = parseInt(cdMatch[1], 10);
  } else {
    const vsMatch = innerContent.match(/(?:vs|contra|frente\s+a)\s+([^\]|]+)/i);
    if (vsMatch) {
      const vsVal = vsMatch[1].trim();
      const vsNum = vsVal.match(/^(\d+)/);
      if (vsNum) {
        dc = parseInt(vsNum[1], 10);
      } else {
        contra = vsVal;
      }
    }
  }

  return {
    type: 'dm',
    dmContext,
    sides,
    natural,
    modifier,
    total: total ?? (natural + modifier),
    dc,
    contra,
    rawText
  };
}

/**
 * Todas las tiradas de un mensaje, y la prosa ya sin las etiquetas.
 *
 * Se apoya en parseMessageSegments para no tener dos lectores distintos: eran
 * dos copias de las mismas cinco expresiones, y en cuanto una cambió dejaron
 * de reconocer lo mismo.
 */
export function parseMessageRolls(text: string): { narrativeText: string; rolls: RollInfo[] } {
  if (!text) return { narrativeText: '', rolls: [] };
  const segmentos = parseMessageSegments(text);
  return {
    narrativeText: segmentos
      .filter((s): s is TextSegment => s.type === 'text')
      .map(s => s.content)
      .join('\n\n')
      .trim(),
    rolls: segmentos.filter((s): s is RollSegment => s.type === 'roll').map(s => s.roll)
  };
}

export interface TextSegment {
  type: 'text';
  content: string;
}

export interface RollSegment {
  type: 'roll';
  roll: RollInfo;
}

export type MessageSegment = TextSegment | RollSegment;

export function parseMessageSegments(text: string): MessageSegment[] {
  if (!text) return [];

  const items: Array<{ index: number; endIndex: number; roll: RollInfo }> = [];
  let match;

  // 1. Tirada de Habilidad
  const skillRollRegex = nuevaRegex(PATRONES.habilidad);
  while ((match = skillRollRegex.exec(text)) !== null) {
    const rawText = match[0];
    const skillName = match[1].trim();
    const sides = parseInt(match[2], 10) || 20;
    const natural = parseInt(match[3], 10);
    const dc = match[4] ? parseInt(match[4], 10) : undefined;
    items.push({
      index: match.index,
      endIndex: match.index + rawText.length,
      roll: { type: 'skill', skillName, sides, natural, dc, rawText }
    });
  }

  // 2. Tirada simple
  const simpleRollRegex = nuevaRegex(PATRONES.simple);
  while ((match = simpleRollRegex.exec(text)) !== null) {
    const rawText = match[0];
    const sides = parseInt(match[1], 10);
    const natural = parseInt(match[2], 10);
    items.push({
      index: match.index,
      endIndex: match.index + rawText.length,
      roll: { type: 'simple', sides, natural, rawText }
    });
  }

  // 3. Oráculo con pregunta
  const oracleQueryRegex = nuevaRegex(PATRONES.oraculoPregunta);
  while ((match = oracleQueryRegex.exec(text)) !== null) {
    const rawText = match[0];
    const question = match[1].trim();
    const probability = match[2].trim();
    const d100Result = parseInt(match[3], 10);
    const isDouble = rawText.toUpperCase().includes('DÍGITOS REPETIDOS') || rawText.toUpperCase().includes('DIGITOS REPETIDOS');
    items.push({
      index: match.index,
      endIndex: match.index + rawText.length,
      roll: { type: 'oracle_query', question, probability, d100Result, isDouble, rawText }
    });
  }

  // 4. Oráculo significado
  const oracleMeaningRegex = nuevaRegex(PATRONES.oraculoSignificado);
  while ((match = oracleMeaningRegex.exec(text)) !== null) {
    const rawText = match[0];
    const a = parseInt(match[1], 10);
    const b = parseInt(match[2], 10);
    items.push({
      index: match.index,
      endIndex: match.index + rawText.length,
      roll: { type: 'oracle_meaning', d100Pair: [a, b], rawText }
    });
  }

  // 4b. Story Cubes
  const storyCubesRegex = nuevaRegex(PATRONES.storyCubes);
  while ((match = storyCubesRegex.exec(text)) !== null) {
    const rawText = match[0];
    const cubesContext = match[1]?.trim() || undefined;
    const cubesBody = (match[2] || '').trim();
    const cubes = cubesBody
      .split(/\s*[·•,|]\s*/)
      .map(s => s.trim())
      .filter(Boolean);
    // Solo tratar como resultado si hay símbolos (y no una petición puramente numérica tipo [Story Cubes: 2])
    if (cubes.length > 0 && !(cubes.length === 1 && /^\d+$/.test(cubes[0]))) {
      items.push({
        index: match.index,
        endIndex: match.index + rawText.length,
        roll: { type: 'story_cubes', cubes, cubesContext, rawText }
      });
    }
  }

  const isOverlapping = (idx: number, end: number) => items.some(it => Math.max(it.index, idx) < Math.min(it.endIndex, end));

  // 5. Tiradas de DM, PNJ, Ocultas y Resolución con corchetes
  const genericaRegex = nuevaRegex(PATRONES.tiradaGenerica);
  while ((match = genericaRegex.exec(text)) !== null) {
    if (isOverlapping(match.index, match.index + match[0].length)) continue;
    const rollInfo = parseGenericoTirada(match[0], match[1]);
    if (rollInfo) {
      items.push({
        index: match.index,
        endIndex: match.index + match[0].length,
        roll: rollInfo
      });
    }
  }

  // 6. Tirada Fuga / Sin corchetes (ej: "14 natural frente a CD 13:")
  const resFugaRegex = nuevaRegex(PATRONES.resolucionFuga);
  while ((match = resFugaRegex.exec(text)) !== null) {
    if (isOverlapping(match.index, match.index + match[0].length)) continue;
    const natural = parseInt(match[1], 10);
    const mod = match[2] ? parseInt(match[2].replace(/\s+/g, ''), 10) : 0;
    const total = match[3] ? parseInt(match[3], 10) : natural + mod;
    const dc = match[4] ? parseInt(match[4], 10) : undefined;
    items.push({
      index: match.index,
      endIndex: match.index + match[0].length,
      roll: {
        type: 'dm',
        dmContext: 'Resolución de tirada',
        sides: 20,
        natural,
        modifier: mod,
        total,
        dc,
        rawText: match[0]
      }
    });
  }

  items.sort((a, b) => a.index - b.index);

  const segments: MessageSegment[] = [];
  let currentIndex = 0;

  for (const item of items) {
    if (item.index > currentIndex) {
      const textChunk = text.slice(currentIndex, item.index).trim();
      if (textChunk) {
        segments.push({ type: 'text', content: textChunk });
      }
    }
    segments.push({ type: 'roll', roll: item.roll });
    currentIndex = item.endIndex;
  }

  if (currentIndex < text.length) {
    const remainingText = text.slice(currentIndex).trim();
    if (remainingText) {
      segments.push({ type: 'text', content: remainingText });
    }
  }

  return segments;
}

export const RollBadgeCard: React.FC<{ roll: RollInfo }> = ({ roll }) => {
  if (roll.type === 'dm') {
    const isSuccess = roll.dc !== undefined && roll.total !== undefined ? roll.total >= roll.dc : true;
    return (
      <div className="my-1.5 p-2 sm:p-2.5 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-soft)] shadow-xs flex flex-wrap items-center justify-between gap-2 font-lora">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400">
            <Dices className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-cinzel font-bold text-xs text-[var(--accent)]">
                Tirada de DM / PNJ
              </span>
              {roll.dc !== undefined ? (
                <span className="text-[10px] font-cinzel font-semibold px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--user-border)] text-[var(--text-secondary)]">
                  CD {roll.dc}
                </span>
              ) : roll.contra ? (
                <span className="text-[10px] font-cinzel font-semibold px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--user-border)] text-[var(--text-secondary)]">
                  vs {roll.contra}
                </span>
              ) : null}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] font-lora italic truncate max-w-xs sm:max-w-md">
              {roll.dmContext}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 bg-[var(--bg-color)]/80 px-2.5 py-1 rounded-md border border-[var(--user-border)] shadow-inner">
          <span className="text-[9px] font-cinzel text-[var(--text-secondary)] uppercase">Total</span>
          <span className="text-sm sm:text-base font-cinzel font-bold text-[var(--accent)]">
            {roll.total ?? roll.natural}
          </span>
          <span className="text-[10px] text-[var(--text-secondary)]">
            (d{roll.sides || 20}: {roll.natural}{roll.modifier ? ` + ${roll.modifier}` : ''})
          </span>
          {roll.dc !== undefined && (
            <span className={`text-[10px] font-cinzel font-bold px-1.5 py-0.5 rounded ${isSuccess ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' : 'text-rose-600 dark:text-rose-400 bg-rose-500/10'}`}>
              {isSuccess ? 'Éxito' : 'Fallo'}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (roll.type === 'skill') {
    const isCrit = roll.natural === 20;
    const isFumble = roll.natural === 1;

    let borderClass = 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] shadow-sm';
    let textResultClass = 'text-[var(--accent)]';

    if (isCrit) {
      borderClass = 'border-amber-400/80 bg-gradient-to-r from-amber-500/15 via-yellow-400/10 to-amber-500/20 shadow-md shadow-amber-500/20';
      textResultClass = 'text-amber-500 font-black dark:text-amber-300 drop-shadow-sm';
    } else if (isFumble) {
      borderClass = 'border-red-400/80 bg-gradient-to-r from-red-500/15 via-rose-400/10 to-red-500/20 shadow-md shadow-red-500/20';
      textResultClass = 'text-red-600 font-black dark:text-red-400';
    }

    return (
      <div className={`my-2 p-2.5 sm:p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2.5 transition-all ${borderClass} font-lora`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
            isCrit 
              ? 'bg-amber-400/20 border-amber-400 text-amber-500 dark:text-amber-300 shadow-xs shadow-amber-400/40' 
              : isFumble 
                ? 'bg-red-400/20 border-red-400 text-red-500 dark:text-red-400' 
                : 'bg-[var(--accent)]/15 border-[var(--accent)]/40 text-[var(--accent)]'
          }`}>
            {isCrit ? <Flame className="w-4 h-4 animate-pulse" /> : isFumble ? <AlertTriangle className="w-4 h-4" /> : <Dices className="w-4 h-4" />}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-cinzel font-bold text-xs sm:text-sm text-[var(--text-primary)]">
                Tirada de {roll.skillName}
              </span>
              {roll.dc && (
                <span className="text-[10px] font-cinzel font-semibold px-1.5 py-0.5 rounded bg-[var(--surface-soft)] border border-[var(--user-border)] text-[var(--text-secondary)]">
                  CD {roll.dc}
                </span>
              )}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
              <span>Dado d{roll.sides || 20}</span>
              {isCrit && <span className="text-amber-500 dark:text-amber-400 font-cinzel font-bold">· ¡Éxito Crítico!</span>}
              {isFumble && <span className="text-red-500 dark:text-red-400 font-cinzel font-bold">· ¡Fallo Crítico / Pifia!</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 bg-[var(--bg-color)]/70 px-3 py-1 rounded-lg border border-[var(--user-border)] shadow-inner">
          <span className="text-[10px] font-cinzel text-[var(--text-secondary)] uppercase tracking-wider">Natural</span>
          <span className={`text-base sm:text-lg font-cinzel font-bold ${textResultClass}`}>
            {roll.natural}
          </span>
        </div>
      </div>
    );
  }

  if (roll.type === 'simple') {
    const isMax = roll.sides && roll.natural === roll.sides;
    const isMin = roll.natural === 1;

    let dieColor = 'text-[var(--accent)] border-[var(--accent)]/40 bg-[var(--accent)]/10';
    if (roll.sides === 20) dieColor = 'text-amber-600 dark:text-amber-400 border-amber-400/40 bg-amber-400/10';
    else if (roll.sides === 12) dieColor = 'text-purple-600 dark:text-purple-400 border-purple-400/40 bg-purple-400/10';
    else if (roll.sides === 10) dieColor = 'text-blue-600 dark:text-blue-400 border-blue-400/40 bg-blue-400/10';
    else if (roll.sides === 8) dieColor = 'text-emerald-600 dark:text-emerald-400 border-emerald-400/40 bg-emerald-400/10';
    else if (roll.sides === 6) dieColor = 'text-rose-600 dark:text-rose-400 border-rose-400/40 bg-rose-400/10';
    else if (roll.sides === 4) dieColor = 'text-orange-600 dark:text-orange-400 border-orange-400/40 bg-orange-400/10';
    else if (roll.sides === 100) dieColor = 'text-cyan-600 dark:text-cyan-400 border-cyan-400/40 bg-cyan-400/10';

    return (
      <div className="my-1.5 p-2 sm:p-2.5 rounded-xl border border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] shadow-xs flex items-center justify-between gap-2 max-w-sm">
        <div className="flex items-center gap-2">
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border font-cinzel font-bold text-xs ${dieColor}`}>
            d{roll.sides}
          </div>
          <span className="font-cinzel text-xs font-semibold text-[var(--text-primary)]">
            Tirada de dado d{roll.sides}
          </span>
        </div>

        <div className="flex items-center gap-1 bg-[var(--bg-color)]/70 px-2.5 py-0.5 rounded-md border border-[var(--user-border)] shadow-inner">
          <span className={`text-base font-cinzel font-black ${isMax ? 'text-amber-500' : isMin ? 'text-red-500' : 'text-[var(--text-primary)]'}`}>
            {roll.natural}
          </span>
        </div>
      </div>
    );
  }

  if (roll.type === 'oracle_query') {
    return (
      <div className="my-2 p-2.5 sm:p-3 rounded-xl border border-indigo-400/40 bg-gradient-to-r from-indigo-500/10 via-purple-500/5 to-indigo-500/15 shadow-sm space-y-1.5 font-lora">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-cinzel font-bold text-indigo-700 dark:text-indigo-300">
            <Sparkles className="w-3.5 h-3.5 text-indigo-500 animate-pulse" />
            <span>Consulta al Oráculo</span>
          </div>
          <span className="text-[10px] font-cinzel px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold border border-indigo-400/30">
            Probabilidad: {roll.probability}
          </span>
        </div>

        <div className="text-xs sm:text-sm text-[var(--text-primary)] italic">
          «{roll.question}»
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-indigo-300/20 text-[11px]">
          <span className="text-[var(--text-secondary)]">
            {roll.isDouble ? '✨ Tirada con dígitos repetidos (Giro dramático)' : 'Resultado d100'}
          </span>
          <span className="font-cinzel font-bold text-sm text-indigo-700 dark:text-indigo-300 bg-[var(--bg-color)] px-2 py-0.5 rounded border border-indigo-400/30 shadow-inner">
            {roll.d100Result}
          </span>
        </div>
      </div>
    );
  }

  if (roll.type === 'oracle_meaning') {
    return (
      <div className="my-2 p-2.5 sm:p-3 rounded-xl border border-teal-400/40 bg-gradient-to-r from-teal-500/10 via-cyan-500/5 to-teal-500/15 shadow-sm space-y-1 font-lora">
        <div className="flex items-center gap-1.5 text-xs font-cinzel font-bold text-teal-700 dark:text-teal-300">
          <Sparkles className="w-3.5 h-3.5 text-teal-500" />
          <span>Tablas de Significado del Oráculo</span>
        </div>
        <div className="text-xs text-[var(--text-secondary)]">
          Acción y Tema: d100 = <strong className="text-teal-700 dark:text-teal-300 font-cinzel">{roll.d100Pair?.[0]}</strong> y <strong className="text-teal-700 dark:text-teal-300 font-cinzel">{roll.d100Pair?.[1]}</strong>
        </div>
      </div>
    );
  }

  if (roll.type === 'story_cubes' && roll.cubes?.length) {
    return (
      <div className="my-2 p-2.5 sm:p-3 rounded-xl border border-[color-mix(in_srgb,var(--bronze)_45%,transparent)] bg-[color-mix(in_srgb,var(--surface-soft)_80%,var(--bg-color))] border-l-[3px] border-l-[var(--bronze)] shadow-xs space-y-2 font-lora">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-[11px] font-cinzel font-bold uppercase tracking-[0.06em] text-[var(--bronze)]">
            <Boxes className="w-3.5 h-3.5 shrink-0" />
            <span>Story Cubes ({roll.cubes.length})</span>
          </div>
          {roll.cubesContext && (
            <span className="text-[11px] italic text-[var(--text-secondary)]">
              {roll.cubesContext}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {roll.cubes.map((symbol, i) => (
            <span
              key={`${symbol}-${i}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--glass-border)] bg-[var(--surface)] text-xs font-cinzel font-semibold text-[var(--text-primary)] shadow-2xs"
            >
              <span className="text-[10px] font-bold text-[var(--accent)] opacity-75">{i + 1}</span>
              <span>{symbol}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  return null;
};
