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
  gemini_html: 'Página guardada de Gemini (HTML)',
  aistudio_json: 'Google AI Studio (JSON)',
  generic_json: 'Archivo JSON de chat',
  gemini_text: 'Texto copiado de Gemini',
  labeled_text: 'Texto con etiquetas de turno',
  separator_text: 'Texto dividido por separadores',
  single_block: 'Bloque único sin etiquetas',
};

/**
 * Líneas de interfaz que aparecen al copiar y pegar directamente desde
 * gemini.google.com o la aplicación móvil de Gemini (español e inglés).
 */
const GEMINI_UI_NOISE_PATTERNS: RegExp[] = [
  /^(?:mostrar|ocultar)\s+(?:pensamiento|razonamiento|proceso\s+de\s+pensamiento)s?$/i,
  /^(?:show|hide)\s+thinking$/i,
  /^pensamiento$/i,
  /^thinking$/i,
  /^escuchar$/i,
  /^listen$/i,
  /^copiar(?:\s+(?:código|texto|respuesta|enlace))?$/i,
  /^copy(?:\s+(?:code|text|response|link))?$/i,
  /^compartir(?:\s+y\s+exportar)?$/i,
  /^share(?:\s*(?:&|and)\s*export)?$/i,
  /^exportar\s+a\s+(?:documentos|docs|hojas\s+de\s+cálculo|gmail)$/i,
  /^export\s+to\s+(?:docs|sheets|gmail)$/i,
  /^abrir\s+en\s+(?:documentos|docs)$/i,
  /^modificar(?:\s+respuesta)?$/i,
  /^modify\s+response$/i,
  /^comprobar\s+respuesta$/i,
  /^double-?check\s+response$/i,
  /^(?:mostrar|ver)\s+(?:otros\s+)?borradores$/i,
  /^(?:show|view)\s+(?:other\s+)?drafts$/i,
  /^regenerar\s+borrador$/i,
  /^regenerate\s+drafts?$/i,
  /^borrador\s+\d+$/i,
  /^draft\s+\d+$/i,
  /^más$/i,
  /^more$/i,
  /^(?:me\s+gusta|no\s+me\s+gusta|buena\s+respuesta|mala\s+respuesta)$/i,
  /^(?:good\s+response|bad\s+response|thumbs\s+up|thumbs\s+down)$/i,
  /^editar(?:\s+texto)?$/i,
  /^edit\s+text$/i,
  /^leer\s+en\s+voz\s+alta$/i,
  /^read\s+aloud$/i,
  /^fuentes$/i,
  /^sources$/i,
  /^cargando\.{0,3}$/i,
  /^gemini\s+puede\s+cometer\s+errores.*$/i,
  /^gemini\s+can\s+make\s+mistakes.*$/i,
  /^gemini\s+may\s+display\s+inaccurate\s+info.*$/i,
  /^tus\s+conversaciones\s+con\s+gemini.*$/i,
  /^conversación\s+con\s+gemini$/i,
  /^conversation\s+with\s+gemini$/i,
];

/**
 * Cabeceras de hablante que aparecen como línea independiente (con o sin
 * almohadillas Markdown, negritas, guiones o dos puntos finales).
 */
const USER_HEADER_RE =
  /^(?:tú|tu|yo|usuario|usuaria|jugador|jugadora|pj|protagonista|you|user|human|player|prompt|tú\s+dijiste|tu\s+dijiste|has\s+dicho|you\s+said|pregunta|mi\s+turno)$/i;

const MODEL_HEADER_RE =
  /^(?:gemini|gemini\s+dijo|gemini\s+ha\s+dicho|gemini\s+said|modelo|model|narrador|narradora|director|directora|director\s+de\s+juego|gm|dm|master|máster|assistant|asistente|ia|respuesta|response)$/i;

/**
 * Prefijos en línea al inicio de un renglón (exigen «:» para no confundir con
 * diálogos literarios).
 */
const USER_INLINE_RE =
  /^(?:\*{1,2}|_{1,2})?(?:tú|tu|yo|usuario|usuaria|jugador|jugadora|pj|you|user|human|player|prompt|tú\s+dijiste|has\s+dicho|you\s+said|pregunta)(?:\*{1,2}|_{1,2})?\s*:\s*(.*)$/i;

const MODEL_INLINE_RE =
  /^(?:\*{1,2}|_{1,2})?(?:gemini|gemini\s+dijo|gemini\s+ha\s+dicho|gemini\s+said|modelo|model|narrador|narradora|director(?:\s+de\s+juego)?|gm|dm|master|máster|assistant|asistente|respuesta|response)(?:\*{1,2}|_{1,2})?\s*:\s*(.*)$/i;

/**
 * Prefijos de Google Takeout en `title` (español e inglés).
 */
const TAKEOUT_PROMPT_PREFIX_RE =
  /^(?:prompted|asked|has\s+introducido\s+la\s+petición|has\s+introducido\s+la\s+consulta|has\s+preguntado|consulta\s*:|petición\s*:|se\s+ha\s+enviado\s+la\s+petición)\s*/i;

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
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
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
  };
  return input
    .replace(/&[a-zA-Z]+;|&#\d+;|&#x[0-9a-fA-F]+;/g, match => {
      if (named[match]) return named[match];
      if (match.startsWith('&#x') || match.startsWith('&#X')) {
        const code = parseInt(match.slice(3, -1), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (match.startsWith('&#')) {
        const code = parseInt(match.slice(2, -1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return match;
    });
}

/**
 * Convierte un fragmento HTML de Gemini / Takeout a texto Markdown limpio
 * sin tocar el DOM real (seguro contra XSS y utilizable también en tests Node).
 */
export function htmlFragmentToText(html: string): string {
  if (!html) return '';
  let text = html
    // Eliminar bloques no textuales completos
    .replace(/<(script|style|noscript|svg|template|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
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
  const cleaned = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  if (/^(?:myactivity|mi\s*actividad|chat|gemini|export|conversacion|conversación)$/i.test(cleaned)) {
    return undefined;
  }
  return cleaned.slice(0, 72);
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
    if (GEMINI_UI_NOISE_PATTERNS.some(re => re.test(trimmed))) {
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
    const content = cleanMessageContent(msg.content);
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
        return typeof item.title === 'string' || Array.isArray(item.safeHtmlItem);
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
        const promptText = cleanMessageContent(rawTitle.replace(TAKEOUT_PROMPT_PREFIX_RE, ''));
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
            'Google Takeout incluye tu historial completo de Gemini en orden cronológico. Puedes quitar abajo los turnos que no pertenezcan a esta partida.'
          );
        }
        return {
          messages,
          format: 'takeout_json',
          formatLabel: FORMAT_LABELS.takeout_json,
          suggestedTitle: stripFileExtension(fileName),
          warnings,
          cleanedNoiseLines: 0,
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

function tryParseHtmlChat(raw: string, fileName?: string): ParsedImportedChat | null {
  const looksLikeHtml =
    /<!doctype\s+html|<html\b|<body\b|<div\s+class="[^"]*outer-cell|<user-query\b|<model-response\b/i.test(raw) ||
    Boolean(fileName && /\.html?$/i.test(fileName));

  if (!looksLikeHtml) return null;

  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch ? cleanMessageContent(decodeHtmlEntities(titleMatch[1])).replace(/\s*[-–|]\s*Gemini$/i, '') : undefined;
  const suggestedTitle =
    (htmlTitle && !/^(?:gemini|google\s*gemini|my\s*activity|mi\s*actividad)$/i.test(htmlTitle)
      ? htmlTitle
      : undefined) || stripFileExtension(fileName);

  // 1) Página web guardada de gemini.google.com (<user-query> / <model-response>)
  const webTagRe = /<(user-query|model-response)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const webMessages: Message[] = [];
  let webMatch: RegExpExecArray | null;
  while ((webMatch = webTagRe.exec(raw)) !== null) {
    const role: 'user' | 'model' = webMatch[1].toLowerCase() === 'user-query' ? 'user' : 'model';
    const text = stripGeminiNoiseLines(htmlFragmentToText(webMatch[2])).text;
    const cleaned = cleanMessageContent(text);
    if (cleaned) {
      webMessages.push({ role, content: cleaned });
    }
  }
  if (webMessages.length > 0) {
    return {
      messages: mergeConsecutiveSameRole(webMessages),
      format: 'gemini_html',
      formatLabel: FORMAT_LABELS.gemini_html,
      suggestedTitle,
      warnings: [],
      cleanedNoiseLines: 0,
    };
  }

  // 2) Google Takeout MyActivity.html (bloques content-cell con "Prompted ..." / "Has introducido la petición ...")
  const cellRe = /<div\s+class="[^"]*content-cell[^"]*mdl-cell--6-col[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  const takeoutBlocks: { prompt: string; response: string; timestamp?: string }[] = [];
  let cellMatch: RegExpExecArray | null;
  while ((cellMatch = cellRe.exec(raw)) !== null) {
    const blockHtml = cellMatch[1];
    const blockText = htmlFragmentToText(blockHtml);
    if (!TAKEOUT_PROMPT_PREFIX_RE.test(blockText)) continue;

    // En Takeout HTML, tras la petición suele venir una fecha/hora y luego la respuesta en párrafos
    const lines = blockText.split('\n').map(l => l.trim());
    const firstLine = lines[0].replace(TAKEOUT_PROMPT_PREFIX_RE, '').trim();
    const restLines = lines.slice(1).filter(l => l.length > 0);

    // Detectar si la siguiente línea es una fecha/hora de Takeout (ej. "14 mar 2026, 21:15:02 CET")
    let responseStart = 0;
    let ts: string | undefined;
    if (restLines.length > 0 && /\d{4}.*\d{1,2}:\d{2}/.test(restLines[0])) {
      ts = restLines[0];
      responseStart = 1;
    }
    const response = cleanMessageContent(restLines.slice(responseStart).join('\n\n'));
    if (firstLine || response) {
      takeoutBlocks.push({ prompt: firstLine, response, timestamp: ts });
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
          ? ['Google Takeout incluye todo tu historial de Gemini. Revisa y quita abajo los turnos ajenos a esta campaña.']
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
  if (!trimmed) return null;

  // Quitar decoración de cabecera Markdown (#, >, *, _, :) para comprobar etiqueta independiente
  const strippedHeader = trimmed
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:\*{1,2}|_{1,2})/, '')
    .replace(/(?:\*{1,2}|_{1,2})$/, '')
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
      isGeminiLabel: /^gemini(?:\s+(?:dijo|ha\s+dicho|said))?$/i.test(strippedHeader),
    };
  }

  // Prefijos en línea ("Tú: texto", "**Gemini:** texto", "PJ: ...")
  const inlineSource = trimmed.replace(/^#{1,6}\s+/, '').replace(/^>\s*/, '');
  const userInline = inlineSource.match(USER_INLINE_RE);
  if (userInline) {
    return { role: 'user', rest: userInline[1].trim(), isGeminiLabel: false };
  }
  const modelInline = inlineSource.match(MODEL_INLINE_RE);
  if (modelInline) {
    return {
      role: 'model',
      rest: modelInline[1].trim(),
      isGeminiLabel: /^[*_]*gemini/i.test(inlineSource),
    };
  }

  return null;
}

function parseTextChat(raw: string, fileName?: string): ParsedImportedChat {
  const { text: withoutNoise, removed: cleanedNoiseLines, hadGeminiMarkers } = stripGeminiNoiseLines(raw);
  const lines = normalizeNewlines(withoutNoise).split('\n');

  const messages: Message[] = [];
  let currentRole: 'user' | 'model' | null = null;
  let currentLines: string[] = [];
  let detectedSpeakersCount = 0;
  let sawGeminiLabel = hadGeminiMarkers;

  const flush = () => {
    if (!currentRole) return;
    const content = cleanMessageContent(currentLines.join('\n'));
    if (content) {
      messages.push({ role: currentRole, content });
    }
    currentLines = [];
  };

  for (const line of lines) {
    const speaker = matchSpeakerLine(line);
    if (speaker) {
      flush();
      currentRole = speaker.role;
      detectedSpeakersCount += 1;
      if (speaker.isGeminiLabel) sawGeminiLabel = true;
      if (speaker.rest) {
        currentLines.push(speaker.rest);
      }
    } else if (currentRole) {
      currentLines.push(line);
    } else if (line.trim()) {
      // Texto antes de la primera etiqueta: lo conservamos solo si luego no aparece ninguna etiqueta
      currentLines.push(line);
    }
  }
  flush();

  if (detectedSpeakersCount >= 1 && messages.length > 0) {
    const merged = mergeConsecutiveSameRole(messages);
    const warnings: string[] = [];
    const hasBothRoles = merged.some(m => m.role === 'user') && merged.some(m => m.role === 'model');
    if (!hasBothRoles && merged.length === 1) {
      warnings.push('Solo se ha detectado un turno con etiqueta. Puedes revisar el rol o añadir más turnos si falta parte de la conversación.');
    }
    return {
      messages: merged,
      format: sawGeminiLabel ? 'gemini_text' : 'labeled_text',
      formatLabel: sawGeminiLabel ? FORMAT_LABELS.gemini_text : FORMAT_LABELS.labeled_text,
      suggestedTitle: stripFileExtension(fileName),
      warnings,
      cleanedNoiseLines,
    };
  }

  // Fallback 1: texto separado por líneas horizontales (---, ***, ===)
  const cleanedWhole = cleanMessageContent(withoutNoise);
  const sepChunks = cleanedWhole
    .split(/\n[ \t]*(?:-{3,}|\*{3,}|={3,})[ \t]*\n/)
    .map(c => cleanMessageContent(c))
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
      cleanedNoiseLines,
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
        'No se detectaron etiquetas de turno («Tú:» / «Gemini:») ni separadores «---». Si has pegado varios turnos, vuelve atrás y escribe «Tú:» y «Gemini:» antes de cada intervención (o sepáralos con una línea «---»).',
      ],
      cleanedNoiseLines,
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

  // 2) Intentar HTML (página guardada de Gemini o Takeout HTML)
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
