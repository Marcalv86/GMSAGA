import { Message } from '../types';

export type DetectedChatFormat =
  | 'takeout_json'
  | 'takeout_html'
  | 'gemini_html'
  | 'aistudio_json'
  | 'generic_json'
  | 'gemini_text'
  | 'labeled_text'
  | 'separator_text'
  | 'single_block';

export interface ParsedImportedChat {
  messages: Message[];
  format: DetectedChatFormat;
  formatLabel: string;
  suggestedTitle?: string;
  warnings: string[];
  cleanedNoiseLines: number;
}

const FORMAT_LABELS: Record<DetectedChatFormat, string> = {
  takeout_json: 'Google Takeout (JSON)',
  takeout_html: 'Google Takeout (HTML)',
  gemini_html: 'Página o portapapeles de Gemini (HTML)',
  aistudio_json: 'Google AI Studio (JSON)',
  generic_json: 'Archivo JSON de chat',
  gemini_text: 'Texto copiado de Gemini',
  labeled_text: 'Texto con etiquetas de turno',
  separator_text: 'Texto dividido por separadores',
  single_block: 'Bloque único sin etiquetas',
};

/**
 * Líneas de botones de razonamiento/pensamiento de Gemini.
 * En muchas copias desde gemini.google.com NO aparece la cabecera «Gemini dijo»,
 * pero sí aparece «Mostrar pensamiento» justo antes de la respuesta del modelo.
 */
const GEMINI_THINKING_MARKER_RE =
  /^(?:(?:mostrar|ocultar|ver)\s+(?:el\s+)?(?:pensamiento|razonamiento|proceso\s+de\s+pensamiento)s?|(?:show|hide|view)\s+thinking|thinking\s+steps?|thinking\s+process|thought\s+for\s+[\w\s.,]+|pasos\s+de\s+pensamiento|proceso\s+de\s+pensamiento|pensó\s+durante\s+[\w\s.,]+|pensamientos?|razonamiento|thinking|thoughts?|pensando\.{0,3})$/i;

/**
 * Cabeceras de bloques de pensamiento exportados dentro de citas Markdown (`> **Thinking steps**`)
 * o `<details><summary>...</summary></details>` por extensiones de exportación de Gemini/AI Studio.
 */
const EXPORTED_THINKING_HEADER_RE =
  /^(?:thinking\s+steps?|thinking\s+process|thinking|thoughts?|thought\s+for\s+[\w\s.,]+|reasoning|chain\s+of\s+thought|internal\s+thoughts?|model\s+thoughts?|pasos\s+de\s+pensamiento|proceso\s+de\s+pensamiento|pensamientos?|razonamiento|pensó\s+durante\s+[\w\s.,]+|(?:show|hide|view)\s+thinking|(?:mostrar|ocultar|ver)\s+(?:el\s+)?(?:pensamiento|razonamiento)s?)$/i;

/**
 * Cabeceras de metadatos de fecha/hora + modelo que añaden los exportadores de Gemini/AI Studio
 * (ej. `> 12/28/2026 21:57:13 · Neon High`, `> 2026-12-28 21:57:13 · Gemini 2.5 Pro`, `> 12/28/2026 21:57:13`).
 */
const EXPORTED_META_WITH_MODEL_RE =
  /^(?:\d{1,4}[/-]\d{1,2}[/-]\d{1,4})[,\s]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm|a\.?\s*m\.?|p\.?\s*m\.?))?\s*[·•|\-–]\s*[^\n.!?]{1,65}$/i;

const EXPORTED_META_TIMESTAMP_ONLY_RE =
  /^(?:\d{1,4}[/-]\d{1,2}[/-]\d{1,4})[,\s]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm|a\.?\s*m\.?|p\.?\s*m\.?))?$/i;

/**
 * Componentes no soportados que insertan exportadores como Gemini Exporter
 * (ej. `> **Unsupported component** · action\_card\_content`).
 */
const EXPORTED_UNSUPPORTED_COMPONENT_RE =
  /^(?:\*\*|__)?unsupported\s+component(?:\*\*|__)?(?:\s*[·•|\-–:]\s*.*)?$/i;

/**
 * Pie de página automático añadido al final del archivo por extensiones de exportación
 * (ej. `Powered by Gemini Exporter (https://www.ai-chat-exporter.com)`).
 */
const EXPORTED_FOOTER_RE =
  /^(?:powered\s+by|exported\s+(?:with|by|via))\s+(?:\[)?(?:gemini|ai\s+chat|chatgpt|claude)\s+exporter(?:\]\([^)]*\))?(?:\s*\([^)]*\))?\.?$/i;

/**
 * Líneas de metadatos de cabecera en archivos exportados por Gemini Exporter
 * (`**Created:** ...`, `**Updated:** ...`, `**Exported:** ...`, `**Link:** [...]`).
 */
const EXPORTED_FRONTMATTER_META_RE =
  /^(?:\*\*|__)?(?:created|updated|exported|link|url|source|model|date|creado|actualizado|exportado|enlace)(?:\s*:\s*(?:\*\*|__)?\s*|(?:\*\*|__)\s*:\s*)\S/i;

function unwrapMarkdownDecor(s: string): string {
  return s
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[*_~`]+/, '')
    .replace(/[*_~`]+$/, '')
    .replace(/:$/, '')
    .trim();
}

/**
 * Elimina bloques de pensamiento interno del modelo y cabeceras de metadatos
 * (fecha/hora · nombre de modelo) generados por exportadores de Gemini / AI Studio,
 * tanto en formato de citas Markdown (`> **Thinking steps** ...`), como en etiquetas
 * `<details><summary>Thinking...</summary></details>` o `<thinking>...</thinking>`.
 *
 * Respeta intactas las citas narrativas normales (cartas, notas, diálogos citados)
 * que no pertenecen a un bloque de pensamiento ni a metadatos de exportación.
 */
export function stripExportedModelThoughts(raw: string): {
  text: string;
  removedLines: number;
  hadThinkingBlock: boolean;
} {
  if (!raw) return { text: '', removedLines: 0, hadThinkingBlock: false };

  let removedLines = 0;
  let hadThinkingBlock = false;

  // 1) Bloques XML explícitos <thinking> / <thought> / <thoughts> / <reasoning>
  let working = normalizeNewlines(raw).replace(
    /<(thinking|thought|thoughts|reasoning)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi,
    match => {
      removedLines += Math.max(1, match.split('\n').length);
      hadThinkingBlock = true;
      return '';
    }
  );

  // 2) Bloques desplegables <details><summary>Thinking...</summary>...</details>
  working = working.replace(
    /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/gi,
    (match, summary: string) => {
      const cleanSummary = unwrapMarkdownDecor(summary.replace(/<[^>]+>/g, '').trim());
      if (EXPORTED_THINKING_HEADER_RE.test(cleanSummary)) {
        removedLines += Math.max(1, match.split('\n').length);
        hadThinkingBlock = true;
        return '';
      }
      return match;
    }
  );

  // 3) Citas Markdown (`> ...`) de metadatos y bloques `> **Thinking steps**`
  const lines = working.split('\n');
  const kept: string[] = [];
  let inQuotedThinking = false;
  let justStrippedMetaQuote = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const isBlockquote = trimmed.startsWith('>');

    if (inQuotedThinking) {
      if (!trimmed) {
        // Las exportaciones suelen separar los pasos con líneas en blanco entre citas `>`
        continue;
      }
      if (isBlockquote) {
        removedLines += 1;
        continue;
      }
      // Primera línea no vacía fuera de cita `>`: termina el bloque de pensamiento
      inQuotedThinking = false;
      justStrippedMetaQuote = false;
    }

    if (isBlockquote) {
      const inner = trimmed.replace(/^>+\s*/, '').trim();

      // Línea de cita vacía justo tras metadatos o pensamiento (las barras rojas vacías)
      if (!inner && justStrippedMetaQuote) {
        removedLines += 1;
        continue;
      }

      const plainInner = unwrapMarkdownDecor(inner);

      // Cabecera de metadatos de exportación: `> 12/28/2026 21:57:13 · Neon High` o `> 12/28/2026 21:57:13`
      if (
        EXPORTED_META_WITH_MODEL_RE.test(plainInner) ||
        EXPORTED_META_TIMESTAMP_ONLY_RE.test(plainInner) ||
        EXPORTED_UNSUPPORTED_COMPONENT_RE.test(inner)
      ) {
        removedLines += 1;
        justStrippedMetaQuote = true;
        continue;
      }

      // Inicio de bloque de pensamiento en cita Markdown: `> **Thinking steps**`, `> **Pensamiento**`, etc.
      if (plainInner && EXPORTED_THINKING_HEADER_RE.test(plainInner)) {
        removedLines += 1;
        hadThinkingBlock = true;
        inQuotedThinking = true;
        justStrippedMetaQuote = true;
        continue;
      }

      justStrippedMetaQuote = false;
      kept.push(line);
      continue;
    }

    // Fuera de citas: eliminar también líneas de metadatos `12/28/2026 21:57:13 · Neon High` o pie del exportador
    if (trimmed) {
      const plainLine = unwrapMarkdownDecor(trimmed);
      if (EXPORTED_META_WITH_MODEL_RE.test(plainLine) || EXPORTED_FOOTER_RE.test(trimmed)) {
        removedLines += 1;
        justStrippedMetaQuote = true;
        continue;
      }
      justStrippedMetaQuote = false;
    }

    kept.push(line);
  }

  return {
    text: cleanMessageContent(kept.join('\n')),
    removedLines,
    hadThinkingBlock,
  };
}

/**
 * Líneas de interfaz que aparecen al copiar y pegar directamente desde
 * gemini.google.com o la aplicación móvil de Gemini (español e inglés).
 */
const GEMINI_UI_NOISE_PATTERNS: RegExp[] = [
  GEMINI_THINKING_MARKER_RE,
  /^escuchar$/i,
  /^listen$/i,
  /^copiar(?:\s+(?:código|texto|respuesta|enlace))?$/i,
  /^copy(?:\s+(?:code|text|response|link))?$/i,
  /^compartir(?:\s+y\s+exportar)?$/i,
  /^share(?:\s*(?:&|and)\s*export)?$/i,
  /^exportar\s+a\s+(?:documentos|docs|hojas\s+de\s+cálculo|gmail)$/i,
  /^export\s+to\s+(?:docs|sheets|gmail)$/i,
  /^crear\s+borrador\s+en\s+gmail$/i,
  /^draft\s+in\s+gmail$/i,
  /^abrir\s+en\s+(?:documentos|docs)$/i,
  /^modificar(?:\s+respuesta)?$/i,
  /^modify\s+response$/i,
  /^comprobar\s+respuesta$/i,
  /^double-?check\s+response$/i,
  /^(?:mostrar|ver)\s+(?:otros\s+)?borradores$/i,
  /^(?:show|view)\s+(?:other\s+)?drafts$/i,
  /^(?:regenerar|volver\s+a\s+generar|rehacer|reintentar|intentar\s+de\s+nuevo)(?:\s+borrador)?$/i,
  /^(?:regenerate(?:\s+drafts?)?|try\s+again|retry)$/i,
  /^borrador\s+\d+$/i,
  /^draft\s+\d+$/i,
  /^más(?:\s+opciones)?$/i,
  /^more(?:\s+options)?$/i,
  /^(?:me\s+gusta|no\s+me\s+gusta|buena\s+respuesta|mala\s+respuesta)$/i,
  /^(?:good\s+response|bad\s+response|thumbs\s+up|thumbs\s+down)$/i,
  /^editar(?:\s+(?:texto|petición|consulta|mensaje))?$/i,
  /^edit(?:\s+(?:text|prompt|message))?$/i,
  /^leer\s+en\s+voz\s+alta$/i,
  /^read\s+aloud$/i,
  /^fuentes$/i,
  /^sources$/i,
  /^cargando\.{0,3}$/i,
  /^denunciar\s+(?:problema\s+legal|contenido)$/i,
  /^report\s+legal\s+issue$/i,
  /^gemini\s+puede\s+cometer\s+errores.*$/i,
  /^gemini\s+can\s+make\s+mistakes.*$/i,
  /^gemini\s+may\s+display\s+inaccurate\s+info.*$/i,
  /^tus\s+conversaciones\s+con\s+gemini.*$/i,
  /^tu\s+privacidad\s+y\s+las\s+aplicaciones\s+de\s+gemini.*$/i,
  /^your\s+privacy\s+(?:&|and)\s+gemini\s+apps.*$/i,
  /^conversación\s+con\s+gemini$/i,
  /^conversation\s+with\s+gemini$/i,
  /^pregunta\s+a\s+gemini$/i,
  /^ask\s+gemini$/i,
  /^escribe\s+una\s+petición\s+aquí.*$/i,
  /^enter\s+a\s+prompt\s+here.*$/i,
  /^(?:nuevo\s+chat|new\s+chat|conversaciones\s+recientes|chats\s+recientes|recientes|recent|gemas|gems|gestor\s+de\s+gemas|actividad|activity|configuración|ajustes|settings|ayuda|help|gemini\s+advanced)$/i,
  // Pie de página de extensiones de exportación (Gemini Exporter, AI Chat Exporter)
  EXPORTED_FOOTER_RE,
  // Ligaduras de iconos Material Symbols / mat-icon filtradas en copias HTML
  /^(?:thumb_up|thumb_down|content_copy|volume_up|more_vert|share|edit|refresh|expand_more|expand_less|keyboard_arrow_down|keyboard_arrow_up|spark|auto_awesome|check|close|send|mic|add_photo_alternate|open_in_new|flag|redo|tune|menu|search)$/i,
];

/**
 * Cabeceras de hablante que aparecen como línea independiente (con o sin
 * almohadillas Markdown, negritas dobles **, emoji de rol o dos puntos finales).
 * Nota: NO se quitan cursivas simples (*Tú*, _Yo_) para evitar falsos cortes
 * dentro de prosa literaria.
 */
const USER_HEADER_RE =
  /^(?:tú|tu|yo|usuario|usuaria|jugador|jugadora|pj|protagonista|you|user|human|player|prompt|tú\s+dijiste|tu\s+dijiste|has\s+dicho|you\s+said|pregunta|mi\s+turno)$/i;

const MODEL_HEADER_RE =
  /^(?:gemini|gemini\s+dijo|gemini\s+ha\s+dicho|gemini\s+said|gemini\s+\d+(?:\.\d+)?(?:\s+(?:pro|flash|ultra|thinking|exp))?|modelo|model|narrador|narradora|director\s+de\s+juego|gm|dm|máster|assistant|asistente|ia|response)$/i;

/**
 * Prefijos en línea al inicio de un renglón (exigen «:» para no confundir con
 * diálogos literarios).
 */
const USER_INLINE_RE =
  /^(?:[👤🧑🧙‍♀️🧙‍♂️✍️]\s*)?(?:\*\*|__)?(?:tú|tu|yo|usuario|usuaria|jugador|jugadora|pj|you|user|human|player|prompt|tú\s+dijiste|tu\s+dijiste|has\s+dicho|you\s+said|pregunta)(?:\*\*|__)?\s*:\s*(.*)$/i;

const MODEL_INLINE_RE =
  /^(?:[✨🤖🎲📖🖋️🕯️]\s*)?(?:\*\*|__)?(?:gemini|gemini\s+dijo|gemini\s+ha\s+dicho|gemini\s+said|modelo|model|narrador|narradora|director(?:\s+de\s+juego)?|gm|dm|master|máster|assistant|asistente|respuesta|response)(?:\*\*|__)?\s*:\s*(.*)$/i;

/**
 * Prefijos de Google Takeout en `title` (español e inglés).
 */
const TAKEOUT_PROMPT_PREFIX_RE =
  /^(?:prompted|asked|has\s+introducido\s+la\s+petición|has\s+introducido\s+la\s+consulta|has\s+enviado\s+(?:la|una)\s+petición|has\s+preguntado|se\s+ha\s+(?:enviado|introducido)\s+la\s+petición|consulta\s*:|petición\s*:)\s*/i;

/**
 * Entradas de actividad de Google Takeout que NO son turnos de conversación
 * (ej. «Has usado Aplicaciones de Gemini», «Used Gemini Apps», feedback, borrados).
 */
const TAKEOUT_NON_CHAT_TITLE_RE =
  /^(?:used\s+gemini|has\s+usado\s+|you\s+gave\s+feedback|has\s+enviado\s+comentarios|deleted\s+|has\s+eliminado\s+|opened\s+|has\s+abierto\s+|created\s+a\s+gem|has\s+creado\s+un\s+gem)/i;

/**
 * Patrón para reconocer líneas de fecha/hora generadas por Google Takeout HTML
 * (ej. «14 mar 2026, 21:15:02 CET», «Mar 14, 2026, 9:15:02 PM UTC», «30/12/2026 21:15»).
 */
const TAKEOUT_TIMESTAMP_LINE_RE =
  /^(?:(?:\d{1,2}\s+[a-záéíóúñ.]+\s+\d{4})|(?:[a-z]{3,9}\s+\d{1,2},?\s+\d{4})|(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4})),?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm|a\.?\s*m\.?|p\.?\s*m\.?))?(?:\s+[A-Z]{2,5}(?:[+-]\d{1,2})?)?$/i;

function normalizeRole(raw: unknown): 'user' | 'model' | null {
  if (typeof raw !== 'string') return null;
  const r = raw.trim().toLowerCase();
  if (['user', 'human', 'player', 'jugadora', 'jugador', 'pj', 'you', 'tú', 'tu'].includes(r)) {
    return 'user';
  }
  if (['model', 'assistant', 'gemini', 'gm', 'dm', 'narrador', 'narradora', 'ai', 'bot'].includes(r)) {
    return 'model';
  }
  return null;
}

function normalizeNewlines(s: string): string {
  return s.replace(/\r\n?/g, '\n');
}

function cleanMessageContent(s: string): string {
  return normalizeNewlines(s)
    .replace(/\u00a0/g, ' ')
    .replace(/\u200b|\ufeff/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '…',
  '&laquo;': '«',
  '&raquo;': '»',
  '&ldquo;': '“',
  '&rdquo;': '”',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&bull;': '•',
  '&middot;': '·',
  '&copy;': '©',
  '&reg;': '®',
  '&trade;': '™',
  '&euro;': '€',
  '&deg;': '°',
  '&ordm;': 'º',
  '&ordf;': 'ª',
  '&iquest;': '¿',
  '&iexcl;': '¡',
  '&aacute;': 'á',
  '&eacute;': 'é',
  '&iacute;': 'í',
  '&oacute;': 'ó',
  '&uacute;': 'ú',
  '&ntilde;': 'ñ',
  '&uuml;': 'ü',
  '&ccedil;': 'ç',
  '&Aacute;': 'Á',
  '&Eacute;': 'É',
  '&Iacute;': 'Í',
  '&Oacute;': 'Ó',
  '&Uacute;': 'Ú',
  '&Ntilde;': 'Ñ',
  '&Uuml;': 'Ü',
  '&Ccedil;': 'Ç',
  '&agrave;': 'à',
  '&egrave;': 'è',
  '&igrave;': 'ì',
  '&ograve;': 'ò',
  '&ugrave;': 'ù',
  '&acirc;': 'â',
  '&ecirc;': 'ê',
  '&icirc;': 'î',
  '&ocirc;': 'ô',
  '&ucirc;': 'û',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&[a-zA-Z]+;|&#\d+;|&#x[0-9a-fA-F]+;/g, match => {
    if (NAMED_HTML_ENTITIES[match]) return NAMED_HTML_ENTITIES[match];
    if (match.startsWith('&#x') || match.startsWith('&#X')) {
      const code = parseInt(match.slice(3, -1), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (match.startsWith('&#')) {
      const code = parseInt(match.slice(2, -1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return match;
  });
}

/**
 * Elimina elementos HTML completos (respetando etiquetas anidadas del mismo nombre)
 * como <model-thoughts>, <button>, <mat-icon>, <nav>, etc.
 */
function stripBalancedTagElements(html: string, tagNames: string[]): string {
  let result = html;
  for (const tag of tagNames) {
    const openRe = new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi');
    const tokenRe = new RegExp(`<(\\/?)${tag}(?:\\s[^>]*)?>`, 'gi');
    let out = '';
    let cursor = 0;

    while (cursor < result.length) {
      openRe.lastIndex = cursor;
      const startMatch = openRe.exec(result);
      if (!startMatch) {
        out += result.slice(cursor);
        break;
      }
      out += result.slice(cursor, startMatch.index);

      // Self-closing tag
      if (startMatch[0].endsWith('/>')) {
        cursor = startMatch.index + startMatch[0].length;
        continue;
      }

      let depth = 1;
      tokenRe.lastIndex = startMatch.index + startMatch[0].length;
      let endIdx = result.length;
      let tok: RegExpExecArray | null;
      while ((tok = tokenRe.exec(result)) !== null) {
        if (tok[1] === '/') {
          depth -= 1;
          if (depth === 0) {
            endIdx = tok.index + tok[0].length;
            break;
          }
        } else if (!tok[0].endsWith('/>')) {
          depth += 1;
        }
      }
      cursor = endIdx;
    }
    result = out;
  }
  return result;
}

/**
 * Extrae el contenido interno de cada bloque HTML cuya etiqueta de apertura
 * cumpla `openTagRe`, respetando etiquetas anidadas del mismo tipo (evita cortes
 * prematuros cuando un <div> de Takeout o <model-response> contiene <div> hijos).
 */
function extractBalancedTagBlocks(
  html: string,
  tagName: string,
  openTagRe: RegExp
): { openTag: string; innerHtml: string; startIndex: number }[] {
  const blocks: { openTag: string; innerHtml: string; startIndex: number }[] = [];
  const tokenRe = new RegExp(`<(\\/?)${tagName}(?:\\s[^>]*)?>`, 'gi');
  let cursor = 0;

  while (cursor < html.length) {
    openTagRe.lastIndex = cursor;
    const match = openTagRe.exec(html);
    if (!match) break;

    const openStart = match.index;
    const innerStart = openStart + match[0].length;

    if (match[0].endsWith('/>')) {
      cursor = innerStart;
      continue;
    }

    let depth = 1;
    tokenRe.lastIndex = innerStart;
    let innerEnd = html.length;
    let nextCursor = html.length;
    let tok: RegExpExecArray | null;

    while ((tok = tokenRe.exec(html)) !== null) {
      if (tok[1] === '/') {
        depth -= 1;
        if (depth === 0) {
          innerEnd = tok.index;
          nextCursor = tok.index + tok[0].length;
          break;
        }
      } else if (!tok[0].endsWith('/>')) {
        depth += 1;
      }
    }

    blocks.push({
      openTag: match[0],
      innerHtml: html.slice(innerStart, innerEnd),
      startIndex: openStart,
    });
    cursor = nextCursor;
  }

  return blocks;
}

/**
 * Convierte un fragmento HTML de Gemini / Takeout a texto Markdown limpio
 * sin tocar el DOM real (seguro contra XSS y utilizable también en tests Node).
 */
export function htmlFragmentToText(html: string): string {
  if (!html) return '';
  let text = stripBalancedTagElements(html, [
    'script',
    'style',
    'noscript',
    'svg',
    'template',
    'head',
    'model-thoughts',
    'thought-content',
    'message-actions',
    'feedback-buttons',
    'tts-control',
    'source-footnote',
    'sources-carousel',
    'response-container-header',
    'mat-icon',
    'button',
    'nav',
    'header',
    'footer',
    'aside',
    'form',
  ]);

  // Eliminar <details> y <blockquote> HTML que contengan bloques de pensamiento del modelo
  text = text.replace(
    /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/gi,
    (match, summary: string) => {
      const cleanSummary = unwrapMarkdownDecor(summary.replace(/<[^>]+>/g, '').trim());
      return EXPORTED_THINKING_HEADER_RE.test(cleanSummary) ? '' : match;
    }
  );
  text = text.replace(
    /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi,
    (match, inner: string) => {
      const firstLine = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '\n'))
        .split('\n')
        .map(l => unwrapMarkdownDecor(l.trim()))
        .find(Boolean) || '';
      if (
        EXPORTED_THINKING_HEADER_RE.test(firstLine) ||
        EXPORTED_META_WITH_MODEL_RE.test(firstLine) ||
        EXPORTED_META_TIMESTAMP_ONLY_RE.test(firstLine) ||
        EXPORTED_UNSUPPORTED_COMPONENT_RE.test(firstLine)
      ) {
        return '';
      }
      return match;
    }
  );

  text = text
    .replace(/<!--[\s\S]*?-->/g, '')
    // Eliminar spans de iconos Google Symbols / Material Icons
    .replace(/<span\b[^>]*class="[^"]*(?:google-symbols|material-icons|material-symbols)[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
    // Énfasis y negrita
    .replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_, _t, inner: string) => {
      const cleanInner = inner.replace(/<[^>]+>/g, '').trim();
      return cleanInner ? `**${cleanInner}**` : '';
    })
    .replace(/<(em|i)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_, _t, inner: string) => {
      const cleanInner = inner.replace(/<[^>]+>/g, '').trim();
      return cleanInner ? `*${cleanInner}*` : '';
    })
    // Saltos de línea y separadores
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n---\n\n')
    // Elementos de lista
    .replace(/<li(?:\s[^>]*)?>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    // Bloques y encabezados
    .replace(/<\/?(?:p|div|section|article|blockquote|h[1-6]|ul|ol|tr|pre)[^>]*>/gi, '\n\n')
    // Resto de etiquetas
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text);
  return cleanMessageContent(text);
}

function stripFileExtension(fileName?: string): string | undefined {
  if (!fileName) return undefined;
  let cleaned = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Quitar prefijo redundante de exportadores como `Gemini-Sesión 1.md` -> `Sesión 1`
  const withoutGeminiPrefix = cleaned.replace(/^gemini\s+/i, '').trim();
  if (withoutGeminiPrefix && withoutGeminiPrefix.length >= 2) {
    cleaned = withoutGeminiPrefix;
  }
  if (!cleaned) return undefined;
  if (/^(?:myactivity|mi\s*actividad|chat|gemini|export|conversacion|conversación)$/i.test(cleaned)) {
    return undefined;
  }
  return cleaned.slice(0, 72);
}

function isGeminiNoiseLine(trimmed: string): boolean {
  return GEMINI_UI_NOISE_PATTERNS.some(re => re.test(trimmed));
}

function stripGeminiNoiseLines(raw: string): { text: string; removed: number; hadGeminiMarkers: boolean } {
  const lines = normalizeNewlines(raw).split('\n');
  const kept: string[] = [];
  let removed = 0;
  let hadGeminiMarkers = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push('');
      continue;
    }
    if (isGeminiNoiseLine(trimmed)) {
      removed += 1;
      hadGeminiMarkers = true;
      continue;
    }
    kept.push(line);
  }

  return { text: kept.join('\n'), removed, hadGeminiMarkers };
}

function mergeConsecutiveSameRole(messages: Message[]): Message[] {
  const merged: Message[] = [];
  for (const msg of messages) {
    const content = cleanMessageContent(stripExportedModelThoughts(msg.content).text);
    if (!content) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.role === msg.role) {
      prev.content = `${prev.content}\n\n${content}`;
    } else {
      merged.push({ ...msg, content });
    }
  }
  return merged;
}

function formatTimestampShort(iso?: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function extractTextFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map(p => {
      if (typeof p === 'string') return p;
      if (p && typeof p === 'object') {
        const obj = p as Record<string, unknown>;
        if (obj.thought === true) return '';
        if (typeof obj.text === 'string') return obj.text;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function tryParseJsonChat(raw: string, fileName?: string): ParsedImportedChat | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;

  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return null;
  }

  // 1) Google AI Studio prompt export: { chunkedPrompt: { chunks: [...] } }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    const chunked = obj.chunkedPrompt as Record<string, unknown> | undefined;
    if (chunked && Array.isArray(chunked.chunks)) {
      const messages: Message[] = [];
      for (const ch of chunked.chunks) {
        if (!ch || typeof ch !== 'object') continue;
        const item = ch as Record<string, unknown>;
        if (item.isThought === true) continue;
        const role = normalizeRole(item.role);
        const text =
          typeof item.text === 'string'
            ? item.text
            : extractTextFromParts(item.parts);
        if (role && text.trim()) {
          messages.push({ role, content: cleanMessageContent(text) });
        }
      }
      if (messages.length > 0) {
        return {
          messages: mergeConsecutiveSameRole(messages),
          format: 'aistudio_json',
          formatLabel: FORMAT_LABELS.aistudio_json,
          suggestedTitle: stripFileExtension(fileName),
          warnings: [],
          cleanedNoiseLines: 0,
        };
      }
    }
  }

  // 2) Google Takeout MyActivity.json (array de entradas con header/title/safeHtmlItem/time)
  if (Array.isArray(data) && data.length > 0 && typeof data[0] === 'object' && data[0] !== null) {
    const first = data[0] as Record<string, unknown>;
    const looksLikeTakeout =
      'safeHtmlItem' in first ||
      ('header' in first && 'title' in first && 'time' in first);

    if (looksLikeTakeout) {
      type TakeoutEntry = {
        header?: string;
        title?: string;
        time?: string;
        safeHtmlItem?: { html?: string }[];
        subtitles?: { name?: string }[];
        products?: string[];
      };

      let skippedActivityEntries = 0;

      const entries = (data as TakeoutEntry[]).filter(item => {
        if (!item || typeof item !== 'object') return false;
        const header = (item.header || '').toLowerCase();
        const products = Array.isArray(item.products)
          ? item.products.join(' ').toLowerCase()
          : '';
        // Si tiene cabecera explícita de otro producto de Google que no es Gemini, lo saltamos
        if (header && !header.includes('gemini') && !products.includes('gemini')) {
          return false;
        }
        const rawTitle = (item.title || '').trim();
        const hasHtml = Array.isArray(item.safeHtmlItem) && item.safeHtmlItem.length > 0;
        if (!hasHtml && TAKEOUT_NON_CHAT_TITLE_RE.test(rawTitle)) {
          skippedActivityEntries += 1;
          return false;
        }
        return typeof item.title === 'string' || hasHtml;
      });

      // Takeout suele exportar del más reciente al más antiguo: ordenamos cronológicamente
      const sorted = [...entries].sort((a, b) => {
        const ta = a.time ? Date.parse(a.time) : NaN;
        const tb = b.time ? Date.parse(b.time) : NaN;
        if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
        return 0;
      });

      const messages: Message[] = [];
      for (const entry of sorted) {
        const ts = formatTimestampShort(entry.time);
        const rawTitle = (entry.title || '').trim();
        const promptText = TAKEOUT_NON_CHAT_TITLE_RE.test(rawTitle)
          ? ''
          : cleanMessageContent(rawTitle.replace(TAKEOUT_PROMPT_PREFIX_RE, ''));
        if (promptText) {
          messages.push({ role: 'user', content: promptText, ...(ts ? { timestamp: ts } : {}) });
        }

        const htmlParts = Array.isArray(entry.safeHtmlItem)
          ? entry.safeHtmlItem.map(s => htmlFragmentToText(s?.html || '')).filter(Boolean)
          : [];
        const responseText = cleanMessageContent(htmlParts.join('\n\n'));
        if (responseText) {
          messages.push({ role: 'model', content: responseText, ...(ts ? { timestamp: ts } : {}) });
        }
      }

      if (messages.length > 0) {
        const warnings: string[] = [];
        if (entries.length > 25) {
          warnings.push(
            'Google Takeout incluye tu historial completo de Gemini en orden cronológico. Puedes usar «Quitar anteriores» en el primer turno de tu partida para recortar el resto en un clic.'
          );
        }
        return {
          messages,
          format: 'takeout_json',
          formatLabel: FORMAT_LABELS.takeout_json,
          suggestedTitle: stripFileExtension(fileName),
          warnings,
          cleanedNoiseLines: skippedActivityEntries,
        };
      }
    }
  }

  // 3) JSON genérico de conversación (GM Studio chat, extensiones, OpenAI/Gemini API)
  const extractGenericArray = (arr: unknown[]): Message[] => {
    const out: Message[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const role = normalizeRole(rec.role ?? rec.author ?? rec.sender ?? rec.speaker);
      const rawContent =
        typeof rec.content === 'string'
          ? rec.content
          : typeof rec.text === 'string'
          ? rec.text
          : typeof rec.message === 'string'
          ? rec.message
          : extractTextFromParts(rec.parts);
      if (role && rawContent.trim()) {
        out.push({
          role,
          content: cleanMessageContent(rawContent),
          ...(typeof rec.timestamp === 'string' ? { timestamp: rec.timestamp } : {}),
        });
      }
    }
    return out;
  };

  if (Array.isArray(data)) {
    const msgs = extractGenericArray(data);
    if (msgs.length > 0) {
      return {
        messages: mergeConsecutiveSameRole(msgs),
        format: 'generic_json',
        formatLabel: FORMAT_LABELS.generic_json,
        suggestedTitle: stripFileExtension(fileName),
        warnings: [],
        cleanedNoiseLines: 0,
      };
    }
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const titleFromJson =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : stripFileExtension(fileName);

    const candidateArrays: unknown[] = [
      obj.messages,
      obj.turns,
      obj.conversation,
      obj.history,
      obj.contents,
      (obj.chat as Record<string, unknown> | undefined)?.messages,
    ];
    for (const arr of candidateArrays) {
      if (Array.isArray(arr)) {
        const msgs = extractGenericArray(arr);
        if (msgs.length > 0) {
          return {
            messages: mergeConsecutiveSameRole(msgs),
            format: 'generic_json',
            formatLabel: FORMAT_LABELS.generic_json,
            suggestedTitle: titleFromJson,
            warnings: [],
            cleanedNoiseLines: 0,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Comprueba si un fragmento HTML del portapapeles contiene marcadores de turnos
 * de Gemini (u otra app de chat con data-message-author-role) para aprovecharlo
 * al pegar desde el navegador.
 */
export function hasStructuredChatHtml(html: string): boolean {
  if (!html) return false;
  return /<(?:user-query|model-response)\b|data-message-author-role\s*=|class="[^"]*(?:content-cell[^"]*mdl-cell--6-col|query-text|model-response-text)[^"]*"/i.test(
    html
  );
}

function tryParseHtmlChat(raw: string, fileName?: string): ParsedImportedChat | null {
  const looksLikeHtml =
    /<!doctype\s+html|<html\b|<body\b|<div\s+class="[^"]*outer-cell|<user-query\b|<model-response\b|data-message-author-role\s*=/i.test(
      raw
    ) || Boolean(fileName && /\.html?$/i.test(fileName));

  if (!looksLikeHtml) return null;

  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch
    ? cleanMessageContent(decodeHtmlEntities(titleMatch[1])).replace(/\s*[-–|]\s*Gemini$/i, '')
    : undefined;
  const suggestedTitle =
    (htmlTitle && !/^(?:gemini|google\s*gemini|my\s*activity|mi\s*actividad)$/i.test(htmlTitle)
      ? htmlTitle
      : undefined) || stripFileExtension(fileName);

  // 1) Página web guardada o portapapeles HTML de gemini.google.com (<user-query> / <model-response>)
  const userBlocks = extractBalancedTagBlocks(raw, 'user-query', /<user-query(?:\s[^>]*)?>/gi).map(b => ({
    ...b,
    role: 'user' as const,
  }));
  const modelBlocks = extractBalancedTagBlocks(raw, 'model-response', /<model-response(?:\s[^>]*)?>/gi).map(b => ({
    ...b,
    role: 'model' as const,
  }));

  if (userBlocks.length > 0 || modelBlocks.length > 0) {
    const ordered = [...userBlocks, ...modelBlocks].sort((a, b) => a.startIndex - b.startIndex);
    const webMessages: Message[] = [];
    let noiseRemoved = 0;

    for (const blk of ordered) {
      const extracted = htmlFragmentToText(blk.innerHtml);
      const stripped = stripGeminiNoiseLines(extracted);
      noiseRemoved += stripped.removed;
      // Quitar cabeceras redundantes de accesibilidad dentro del propio bloque (ej. «Tú dijiste» / «Gemini dijo»)
      const cleaned = cleanMessageContent(
        stripped.text.replace(/^(?:tú\s+dijiste|tu\s+dijiste|has\s+dicho|you\s+said|gemini\s+dijo|gemini\s+ha\s+dicho|gemini\s+said)\s*\n+/i, '')
      );
      if (cleaned) {
        webMessages.push({ role: blk.role, content: cleaned });
      }
    }

    if (webMessages.length > 0) {
      return {
        messages: mergeConsecutiveSameRole(webMessages),
        format: 'gemini_html',
        formatLabel: FORMAT_LABELS.gemini_html,
        suggestedTitle,
        warnings: [],
        cleanedNoiseLines: noiseRemoved,
      };
    }
  }

  // 1b) HTML con atributos data-message-author-role="user|assistant|model" (extensiones o exportadores web)
  const roleAttrBlocks = extractBalancedTagBlocks(
    raw,
    'div',
    /<div\b[^>]*data-message-author-role\s*=\s*["']([^"']+)["'][^>]*>/gi
  );
  if (roleAttrBlocks.length > 0) {
    const roleMsgs: Message[] = [];
    let noiseRemoved = 0;
    for (const blk of roleAttrBlocks) {
      const m = blk.openTag.match(/data-message-author-role\s*=\s*["']([^"']+)["']/i);
      const role = normalizeRole(m?.[1]);
      if (!role) continue;
      const stripped = stripGeminiNoiseLines(htmlFragmentToText(blk.innerHtml));
      noiseRemoved += stripped.removed;
      const cleaned = cleanMessageContent(stripped.text);
      if (cleaned) {
        roleMsgs.push({ role, content: cleaned });
      }
    }
    if (roleMsgs.length > 0) {
      return {
        messages: mergeConsecutiveSameRole(roleMsgs),
        format: 'gemini_html',
        formatLabel: FORMAT_LABELS.gemini_html,
        suggestedTitle,
        warnings: [],
        cleanedNoiseLines: noiseRemoved,
      };
    }
  }

  // 2) Google Takeout MyActivity.html (bloques content-cell balanceados, sin truncar en <div> anidados)
  const cellBlocks = extractBalancedTagBlocks(
    raw,
    'div',
    /<div\b[^>]*class="[^"]*content-cell[^"]*mdl-cell--6-col[^"]*"[^>]*>/gi
  );
  const takeoutBlocks: { prompt: string; response: string; timestamp?: string }[] = [];

  for (const blk of cellBlocks) {
    const blockText = htmlFragmentToText(blk.innerHtml);
    if (!TAKEOUT_PROMPT_PREFIX_RE.test(blockText)) continue;

    // En Takeout HTML, la petición puede ocupar varias líneas/párrafos antes de la línea de fecha/hora
    const rawLines = blockText.split('\n');
    const nonEmptyLines = rawLines.map(l => l.trim()).filter(Boolean);
    if (nonEmptyLines.length === 0) continue;

    let tsIdx = -1;
    for (let i = 1; i < nonEmptyLines.length; i++) {
      if (TAKEOUT_TIMESTAMP_LINE_RE.test(nonEmptyLines[i])) {
        tsIdx = i;
        break;
      }
    }

    let promptLines: string[];
    let responseLines: string[];
    let ts: string | undefined;

    if (tsIdx !== -1) {
      promptLines = nonEmptyLines.slice(0, tsIdx);
      ts = nonEmptyLines[tsIdx];
      responseLines = nonEmptyLines.slice(tsIdx + 1);
    } else {
      promptLines = [nonEmptyLines[0]];
      responseLines = nonEmptyLines.slice(1);
    }

    promptLines[0] = promptLines[0].replace(TAKEOUT_PROMPT_PREFIX_RE, '').trim();
    const prompt = cleanMessageContent(promptLines.filter(Boolean).join('\n\n'));
    const response = cleanMessageContent(responseLines.join('\n\n'));
    if (prompt || response) {
      takeoutBlocks.push({ prompt, response, timestamp: ts });
    }
  }

  if (takeoutBlocks.length > 0) {
    // Takeout HTML viene de más reciente a más antiguo -> invertimos para dejarlo cronológico
    takeoutBlocks.reverse();
    const messages: Message[] = [];
    for (const blk of takeoutBlocks) {
      if (blk.prompt) messages.push({ role: 'user', content: blk.prompt });
      if (blk.response) messages.push({ role: 'model', content: blk.response });
    }
    return {
      messages,
      format: 'takeout_html',
      formatLabel: FORMAT_LABELS.takeout_html,
      suggestedTitle,
      warnings:
        takeoutBlocks.length > 25
          ? ['Google Takeout incluye todo tu historial de Gemini. Usa «Quitar anteriores» en el primer turno de tu campaña para limpiar el resto de golpe.']
          : [],
      cleanedNoiseLines: 0,
    };
  }

  // 3) Fallback HTML genérico: convertir a texto y delegar al parser de texto
  const plainFromHtml = htmlFragmentToText(raw);
  const parsed = parseTextChat(plainFromHtml, fileName);
  return {
    ...parsed,
    suggestedTitle: parsed.suggestedTitle || suggestedTitle,
  };
}

function matchSpeakerLine(rawLine: string): { role: 'user' | 'model'; rest: string; isGeminiLabel: boolean } | null {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith('>')) return null;

  // Quitar decoración de cabecera Markdown (#, **, __, emoji de rol, :)
  // NO quitar cursiva simple (*texto* / _texto_) ni citas (`>`) para no cortar prosa ni pensamientos citados.
  const strippedHeader = trimmed
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:[👤🧑🧙‍♀️🧙‍♂️✍️✨🤖🎲📖🖋️🕯️]\s*)/, '')
    .replace(/^(?:\*\*|__)/, '')
    .replace(/(?:\*\*|__)$/, '')
    .replace(/:$/, '')
    .trim();

  if (USER_HEADER_RE.test(strippedHeader)) {
    return {
      role: 'user',
      rest: '',
      isGeminiLabel: /^(?:tú\s+dijiste|tu\s+dijiste|has\s+dicho|you\s+said)$/i.test(strippedHeader),
    };
  }
  if (MODEL_HEADER_RE.test(strippedHeader)) {
    return {
      role: 'model',
      rest: '',
      isGeminiLabel: /^gemini(?:\s+(?:dijo|ha\s+dicho|said|\d))?/i.test(strippedHeader),
    };
  }

  // Prefijos en línea ("Tú: texto", "**Gemini:** texto", "PJ: ...")
  const inlineSource = trimmed.replace(/^#{1,6}\s+/, '');
  const userInline = inlineSource.match(USER_INLINE_RE);
  if (userInline) {
    return { role: 'user', rest: userInline[1].trim(), isGeminiLabel: false };
  }
  const modelInline = inlineSource.match(MODEL_INLINE_RE);
  if (modelInline) {
    return {
      role: 'model',
      rest: modelInline[1].trim(),
      isGeminiLabel: /^(?:[✨🤖🎲📖🖋️🕯️]\s*)?(?:\*\*|__)?gemini/i.test(inlineSource),
    };
  }

  return null;
}

/**
 * Detecta si un bloque previo a la primera etiqueta parece prosa real (un primer
 * turno del usuario o narración) en lugar de la barra lateral/menú de Gemini.
 */
function looksLikeRealPreHeaderProse(text: string): boolean {
  const cleaned = cleanMessageContent(text);
  if (!cleaned) return false;
  if (cleaned.length >= 25) return true;
  // Aceptar también frases cortas que acaben en puntuación o parezcan acción/pregunta
  if (/[.?!…—]/.test(cleaned) && cleaned.split(/\s+/).length >= 3) return true;
  return false;
}

function parseTextChat(raw: string, fileName?: string): ParsedImportedChat {
  // Primero limpiamos bloques XML/details y citas de pensamientos exportados (> **Thinking steps** ...)
  // conservando un marcador ligero temporal cuando había pensamiento tras texto de usuario sin cabecera Gemini.
  const preNormalized = normalizeNewlines(raw)
    .replace(/<(thinking|thought|thoughts|reasoning)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi, '\nMostrar pensamiento\n')
    .replace(
      /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/gi,
      (match, summary: string) => {
        const cleanSummary = unwrapMarkdownDecor(summary.replace(/<[^>]+>/g, '').trim());
        return EXPORTED_THINKING_HEADER_RE.test(cleanSummary) ? '\nMostrar pensamiento\n' : match;
      }
    );

  const lines = preNormalized.split('\n');

  const messages: Message[] = [];
  let currentRole: 'user' | 'model' | null = null;
  let currentLines: string[] = [];
  let leadingLines: string[] = [];
  let detectedSpeakersCount = 0;
  let sawGeminiLabel = false;
  let cleanedNoiseLines = 0;
  let inQuotedThinking = false;
  let justStrippedMetaQuote = false;
  let extractedDocTitle: string | undefined;

  const flushCurrent = () => {
    if (!currentRole) {
      currentLines = [];
      return;
    }
    const strippedThoughts = stripExportedModelThoughts(currentLines.join('\n'));
    cleanedNoiseLines += strippedThoughts.removedLines;
    const content = cleanMessageContent(strippedThoughts.text);
    if (content) {
      messages.push({ role: currentRole, content });
    }
    currentLines = [];
  };

  const commitLeadingBefore = (firstDetectedRole: 'user' | 'model') => {
    if (leadingLines.length === 0) return;

    // Extraer cabecera de exportación Markdown (`# Sesión 1` + `**Created:** / **Updated:** / **Exported:** / **Link:**`)
    // para usar el título como nombre de capítulo y evitar que los metadatos se importen como un falso turno 1.
    const rawBlockLines = leadingLines.map(l => l.trim());
    const nonEmptyLeading = rawBlockLines.filter(Boolean);
    const hasExporterMeta = nonEmptyLeading.some(l => EXPORTED_FRONTMATTER_META_RE.test(l));

    let remainingLeading = leadingLines;
    if (hasExporterMeta) {
      const filtered: string[] = [];
      for (const l of leadingLines) {
        const t = l.trim();
        if (!t) {
          filtered.push('');
          continue;
        }
        if (/^#\s+\S/.test(t) && !extractedDocTitle) {
          const candidateTitle = unwrapMarkdownDecor(t.replace(/^#\s+/, '').trim());
          if (candidateTitle && !/^(?:gemini|chat|conversaci[oó]n|export)$/i.test(candidateTitle)) {
            extractedDocTitle = candidateTitle.slice(0, 72);
          }
          cleanedNoiseLines += 1;
          continue;
        }
        if (EXPORTED_FRONTMATTER_META_RE.test(t) || /^-{3,}$/.test(t)) {
          if (/gemini\.google\.com/i.test(t)) sawGeminiLabel = true;
          cleanedNoiseLines += 1;
          continue;
        }
        filtered.push(l);
      }
      remainingLeading = filtered;
    } else if (nonEmptyLeading.length === 1 && /^#\s+\S/.test(nonEmptyLeading[0])) {
      const candidateTitle = unwrapMarkdownDecor(nonEmptyLeading[0].replace(/^#\s+/, '').trim());
      if (candidateTitle && !/^(?:gemini|chat|conversaci[oó]n|export)$/i.test(candidateTitle)) {
        extractedDocTitle = candidateTitle.slice(0, 72);
      }
      cleanedNoiseLines += 1;
      leadingLines = [];
      return;
    }

    const strippedLeading = stripExportedModelThoughts(remainingLeading.join('\n'));
    cleanedNoiseLines += strippedLeading.removedLines;
    const rawLeading = cleanMessageContent(strippedLeading.text);
    leadingLines = [];
    if (!rawLeading) return;

    if (firstDetectedRole === 'model' && looksLikeRealPreHeaderProse(rawLeading)) {
      // Caso muy habitual al copiar desde Gemini: el usuario empieza seleccionando su
      // primer mensaje sin copiar la cabecera «Tú dijiste», y luego sí aparece «Gemini dijo»
      // o «Mostrar pensamiento».
      messages.push({ role: 'user', content: rawLeading });
      return;
    }

    if (firstDetectedRole === 'user') {
      // Si hay prosa larga / HUD antes del primer «Tú:», es la apertura del Narrador;
      // si son líneas cortas sueltas (título de página / menú de Gemini), las descartamos.
      const looksLikeOpeningNarration =
        /📍/.test(rawLeading) ||
        (rawLeading.length > 140 && /[.?!—]/.test(rawLeading));
      if (looksLikeOpeningNarration) {
        messages.push({ role: 'model', content: rawLeading });
      } else {
        cleanedNoiseLines += rawLeading.split('\n').filter(l => l.trim()).length;
      }
    }
  };

  const switchToModelFromThinkingMarker = () => {
    sawGeminiLabel = true;
    if (currentRole === 'user') {
      flushCurrent();
      currentRole = 'model';
      detectedSpeakersCount += 1;
    } else if (currentRole === null && leadingLines.length > 0) {
      commitLeadingBefore('model');
      currentRole = 'model';
      detectedSpeakersCount += 1;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const isBlockquote = trimmed.startsWith('>');

    // 0) Si estamos dentro de un bloque de pensamiento en cita Markdown (`> **Thinking steps** ...`),
    // descartamos todas las líneas citadas y líneas en blanco intermedias hasta la primera línea normal.
    if (inQuotedThinking) {
      if (!trimmed) {
        continue;
      }
      if (isBlockquote) {
        cleanedNoiseLines += 1;
        continue;
      }
      inQuotedThinking = false;
      justStrippedMetaQuote = false;
    }

    // 0b) Metadatos de exportación y cabeceras de pensamiento en cita Markdown (`> ...`)
    if (isBlockquote) {
      const inner = trimmed.replace(/^>+\s*/, '').trim();
      if (!inner && justStrippedMetaQuote) {
        cleanedNoiseLines += 1;
        continue;
      }
      const plainInner = unwrapMarkdownDecor(inner);
      if (
        EXPORTED_META_WITH_MODEL_RE.test(plainInner) ||
        EXPORTED_META_TIMESTAMP_ONLY_RE.test(plainInner) ||
        EXPORTED_UNSUPPORTED_COMPONENT_RE.test(inner)
      ) {
        cleanedNoiseLines += 1;
        justStrippedMetaQuote = true;
        sawGeminiLabel = true;
        continue;
      }
      if (plainInner && EXPORTED_THINKING_HEADER_RE.test(plainInner)) {
        cleanedNoiseLines += 1;
        inQuotedThinking = true;
        justStrippedMetaQuote = true;
        switchToModelFromThinkingMarker();
        continue;
      }
      justStrippedMetaQuote = false;
    } else if (trimmed) {
      const plainLine = unwrapMarkdownDecor(trimmed);
      if (EXPORTED_META_WITH_MODEL_RE.test(plainLine)) {
        cleanedNoiseLines += 1;
        justStrippedMetaQuote = true;
        sawGeminiLabel = true;
        continue;
      }
      justStrippedMetaQuote = false;
    }

    // 1) Botón «Mostrar pensamiento» / «Show thinking» / «Thinking steps»:
    // Si estábamos en turno de usuario (o con texto inicial de usuario), marca el inicio
    // de la respuesta de Gemini incluso cuando no existe cabecera «Gemini dijo».
    if (trimmed && GEMINI_THINKING_MARKER_RE.test(unwrapMarkdownDecor(trimmed))) {
      cleanedNoiseLines += 1;
      switchToModelFromThinkingMarker();
      continue;
    }

    // 2) Otras líneas de interfaz de Gemini (Escuchar, Copiar, Me gusta, etc.)
    if (trimmed && isGeminiNoiseLine(trimmed)) {
      cleanedNoiseLines += 1;
      sawGeminiLabel = true;
      continue;
    }

    // 3) Etiquetas de hablante («Tú dijiste», «Gemini dijo», «**Tú:**», «### Narrador», etc.)
    const speaker = matchSpeakerLine(line);
    if (speaker) {
      if (currentRole === null) {
        commitLeadingBefore(speaker.role);
      } else {
        flushCurrent();
      }
      currentRole = speaker.role;
      detectedSpeakersCount += 1;
      if (speaker.isGeminiLabel) sawGeminiLabel = true;
      if (speaker.rest) {
        currentLines.push(speaker.rest);
      }
      continue;
    }

    // 4) Contenido normal
    if (currentRole) {
      currentLines.push(line);
    } else if (trimmed) {
      leadingLines.push(line);
    } else if (leadingLines.length > 0) {
      leadingLines.push('');
    }
  }
  flushCurrent();

  if (detectedSpeakersCount >= 1 && messages.length > 0) {
    const merged = mergeConsecutiveSameRole(messages);
    const warnings: string[] = [];
    const hasBothRoles = merged.some(m => m.role === 'user') && merged.some(m => m.role === 'model');
    if (!hasBothRoles && merged.length === 1) {
      warnings.push(
        'Solo se ha detectado un turno con etiqueta. Puedes usar «Dividir» o «Editar» abajo si se han juntado varios mensajes.'
      );
    }
    return {
      messages: merged,
      format: sawGeminiLabel ? 'gemini_text' : 'labeled_text',
      formatLabel: sawGeminiLabel ? FORMAT_LABELS.gemini_text : FORMAT_LABELS.labeled_text,
      suggestedTitle: extractedDocTitle || stripFileExtension(fileName),
      warnings,
      cleanedNoiseLines,
    };
  }

  // Fallback 1: texto separado por líneas horizontales (---, ***, ===)
  const { text: withoutThoughts, removedLines: thoughtRemoved } = stripExportedModelThoughts(raw);
  const { text: withoutNoise, removed: fallbackNoise } = stripGeminiNoiseLines(withoutThoughts);
  const cleanedWhole = cleanMessageContent(withoutNoise);
  const sepChunks = cleanedWhole
    .split(/\n[ \t]*(?:-{3,}|\*{3,}|={3,})[ \t]*\n/)
    .map(c => cleanMessageContent(stripExportedModelThoughts(c).text))
    .filter(Boolean);

  if (sepChunks.length >= 2) {
    const sepMessages: Message[] = sepChunks.map((chunk, idx) => ({
      role: idx % 2 === 0 ? 'user' : 'model',
      content: chunk,
    }));
    return {
      messages: sepMessages,
      format: 'separator_text',
      formatLabel: FORMAT_LABELS.separator_text,
      suggestedTitle: stripFileExtension(fileName),
      warnings: [
        'Se han alternado los turnos entre Jugadora y Narrador a partir de los separadores (---). Si empezaba el Narrador, pulsa «Invertir roles».',
      ],
      cleanedNoiseLines: Math.max(cleanedNoiseLines, fallbackNoise + thoughtRemoved),
    };
  }

  // Fallback 2: bloque único sin etiquetas reconocibles
  if (cleanedWhole) {
    // Si tiene HUD de escena o longitud narrativa larga con diálogos, asumimos Narrador por defecto
    const looksLikeNarration =
      /📍/.test(cleanedWhole) ||
      (cleanedWhole.length > 360 && /—/.test(cleanedWhole));
    return {
      messages: [{ role: looksLikeNarration ? 'model' : 'user', content: cleanedWhole }],
      format: 'single_block',
      formatLabel: FORMAT_LABELS.single_block,
      suggestedTitle: stripFileExtension(fileName),
      warnings: [
        'No se detectaron etiquetas de turno («Tú:» / «Gemini:») ni separadores «---». Puedes volver atrás y añadir «Tú:» / «Gemini:» (o «---»), o usar «Dividir» en este turno.',
      ],
      cleanedNoiseLines: Math.max(cleanedNoiseLines, fallbackNoise),
    };
  }

  return {
    messages: [],
    format: 'single_block',
    formatLabel: FORMAT_LABELS.single_block,
    suggestedTitle: stripFileExtension(fileName),
    warnings: ['No se ha encontrado texto para importar.'],
    cleanedNoiseLines,
  };
}

/**
 * Extrae texto y formato básico (párrafos, negritas, cursivas) de un archivo .docx
 * descargado desde Google Docs o Word sin dependencias externas (usa DecompressionStream).
 */
export async function extractDocxText(data: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(data);
  const view = new DataView(data);

  // Localizar End of Central Directory (firma 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('El archivo .docx no parece un documento Word válido.');
  }

  const cdEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  let docXml: string | null = null;
  for (let i = 0; i < cdEntries; i++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
      break;
    }
    const compressionMethod = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const entryName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (entryName !== 'word/document.xml') continue;

    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error('Cabecera ZIP interna de word/document.xml dañada.');
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      docXml = decoder.decode(rawSlice);
    } else if (compressionMethod === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Este navegador no soporta descomprimir .docx directamente. Exporta el Doc como .txt o .md.');
      }
      const stream = new Blob([rawSlice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const uncompressedBuf = await new Response(stream).arrayBuffer();
      docXml = decoder.decode(new Uint8Array(uncompressedBuf));
    } else {
      throw new Error(`Método de compresión .docx no soportado (${compressionMethod}).`);
    }
    break;
  }

  if (!docXml) {
    throw new Error('No se encontró contenido de texto (word/document.xml) dentro del archivo .docx.');
  }

  // Convertir párrafos OOXML (<w:p>) y runs (<w:r>) preservando saltos de línea, negrita y cursiva
  const paragraphs: string[] = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRe.exec(docXml)) !== null) {
    const pXml = pMatch[1];
    let pText = '';
    const rRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rRe.exec(pXml)) !== null) {
      const rXml = rMatch[1];
      const rPrMatch = rXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
      const rPr = rPrMatch ? rPrMatch[1] : '';
      const isBold = /<w:b(?:\s+w:val="(?:true|1)")?\s*\/?>/.test(rPr) && !/<w:b\s+w:val="(?:false|0)"\s*\/>/.test(rPr);
      const isItalic = /<w:i(?:\s+w:val="(?:true|1)")?\s*\/?>/.test(rPr) && !/<w:i\s+w:val="(?:false|0)"\s*\/>/.test(rPr);

      let runText = '';
      const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g;
      let tok: RegExpExecArray | null;
      while ((tok = tokenRe.exec(rXml)) !== null) {
        if (tok[0].startsWith('<w:br')) {
          runText += '\n';
        } else if (tok[0].startsWith('<w:tab')) {
          runText += '\t';
        } else if (typeof tok[1] === 'string') {
          runText += decodeHtmlEntities(tok[1]);
        }
      }

      if (!runText) continue;
      if (isBold && runText.trim()) {
        runText = `**${runText.trim()}**${runText.endsWith(' ') ? ' ' : ''}`;
      } else if (isItalic && runText.trim()) {
        runText = `*${runText.trim()}*${runText.endsWith(' ') ? ' ' : ''}`;
      }
      pText += runText;
    }

    const cleanedP = pText.replace(/[ \t]+\n/g, '\n').trim();
    if (cleanedP) {
      paragraphs.push(cleanedP);
    }
  }

  return cleanMessageContent(paragraphs.join('\n\n'));
}

/**
 * Analiza una conversación exportada o copiada desde la app de Gemini,
 * Google Takeout, Google AI Studio, Google Docs o texto/Markdown.
 */
export function parseExternalChat(
  rawInput: string,
  options?: { fileName?: string; mimeType?: string }
): ParsedImportedChat {
  const input = (rawInput || '').trim();
  if (!input) {
    return {
      messages: [],
      format: 'single_block',
      formatLabel: FORMAT_LABELS.single_block,
      suggestedTitle: stripFileExtension(options?.fileName),
      warnings: ['Pega una conversación o sube un archivo para analizarlo.'],
      cleanedNoiseLines: 0,
    };
  }

  // 1) Intentar JSON (Takeout, AI Studio o chat estructurado)
  const fromJson = tryParseJsonChat(input, options?.fileName);
  if (fromJson) return fromJson;

  // 2) Intentar HTML (página guardada de Gemini, portapapeles HTML o Takeout HTML)
  const fromHtml = tryParseHtmlChat(input, options?.fileName);
  if (fromHtml) return fromHtml;

  // 3) Texto plano / Markdown / copiado desde Gemini web o Docs
  return parseTextChat(input, options?.fileName);
}

/** Invierte los roles de todos los mensajes (Jugadora <-> Narrador). */
export function invertChatRoles(messages: Message[]): Message[] {
  return messages.map(m => ({
    ...m,
    role: m.role === 'user' ? 'model' : 'user',
  }));
}

/** Une el mensaje en `index` al mensaje inmediatamente anterior (`index - 1`). */
export function mergeTurnWithPrevious(messages: Message[], index: number): Message[] {
  if (index <= 0 || index >= messages.length) return messages;
  const copy = messages.map(m => ({ ...m }));
  copy[index - 1].content = `${copy[index - 1].content}\n\n${copy[index].content}`.trim();
  copy.splice(index, 1);
  return copy;
}

/**
 * Divide el mensaje en `index` en dos turnos consecutivos en la posición `splitPos`
 * (por defecto, el primer salto de párrafo o la mitad del texto), asignando al
 * segundo turno el rol opuesto para facilitar separar turnos pegados.
 */
export function splitTurnAt(messages: Message[], index: number, splitPos?: number): Message[] {
  if (index < 0 || index >= messages.length) return messages;
  const target = messages[index];
  const content = target.content;
  if (content.trim().length < 2) return messages;

  let pos = typeof splitPos === 'number' ? splitPos : -1;
  if (pos <= 0 || pos >= content.length) {
    const paraBreak = content.indexOf('\n\n');
    if (paraBreak > 0) {
      pos = paraBreak;
    } else {
      const lineBreak = content.indexOf('\n');
      pos = lineBreak > 0 ? lineBreak : Math.floor(content.length / 2);
    }
  }

  const first = cleanMessageContent(content.slice(0, pos));
  const second = cleanMessageContent(content.slice(pos));
  if (!first || !second) return messages;

  const copy = messages.map(m => ({ ...m }));
  const nextRole: 'user' | 'model' = target.role === 'user' ? 'model' : 'user';
  copy.splice(
    index,
    1,
    { ...target, content: first },
    { role: nextRole, content: second, ...(target.timestamp ? { timestamp: target.timestamp } : {}) }
  );
  return copy;
}
