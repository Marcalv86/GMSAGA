/**
 * Detección y ejecución local de Gemma 4 en el PC del usuario.
 *
 * Soporta los dos servidores locales más habituales sin requerir API key:
 * - Ollama (`http://localhost:11434`, p. ej. `gemma4:12b`, `gemma4:e4b`, `gemma4:26b`, `gemma4:31b`)
 * - LM Studio / llama.cpp / OpenAI-compatible (`http://localhost:1234/v1`)
 * - Endpoint personalizado configurado por el usuario en Ajustes.
 */

export type LocalGemmaBackend = 'ollama' | 'openai';

export interface LocalGemmaModel {
  /** Identificador interno: `local:ollama:gemma4:12b` o `local:openai:gemma-4-12b-it` */
  id: string;
  /** Nombre exacto del modelo en el servidor local (p. ej. `gemma4:12b`) */
  rawName: string;
  /** Etiqueta legible para la UI (p. ej. `Gemma 4 12B (Local · Ollama)`) */
  name: string;
  backend: LocalGemmaBackend;
  endpoint: string;
  sizeLabel?: string;
}

export interface LocalGemmaDetectionResult {
  modelos: LocalGemmaModel[];
  servidoresActivos: string[];
  probados: string[];
  detectadoEl: number;
}

const STORAGE_MODELS_KEY = 'gmstudio_local_gemma_models';
const STORAGE_CUSTOM_URL_KEY = 'gmstudio_local_gemma_url';

const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
const DEFAULT_OPENAI_URL = 'http://localhost:1234';

/** Reconoce cualquier variante de Gemma 4 instalada localmente (`gemma4:12b`, `gemma-4-12b-it`, `gemma_4_26b`, etc.). */
export function esNombreGemma4Local(name: string): boolean {
  return /gemma[\s._:-]?4(?:\b|[\s._:-]|$)/i.test((name || '').trim());
}

export function esModeloLocal(modelId?: string | null): boolean {
  return typeof modelId === 'string' && /^local:(ollama|openai):.+/.test(modelId.trim());
}

export function parseLocalModelId(modelId: string): { backend: LocalGemmaBackend; rawName: string } | null {
  const m = (modelId || '').trim().match(/^local:(ollama|openai):(.+)$/);
  if (!m) return null;
  return { backend: m[1] as LocalGemmaBackend, rawName: m[2] };
}

function normalizarUrlBase(url: string): string {
  return (url || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

function extraerEtiquetaTamano(rawName: string, sizeBytes?: number): string | undefined {
  const matchTag = rawName.match(/(?:[:_-])(e?\d+b(?:-a\d+b)?)/i);
  if (matchTag) return matchTag[1].toUpperCase();
  if (typeof sizeBytes === 'number' && sizeBytes > 0) {
    const gb = sizeBytes / (1024 ** 3);
    return `${gb.toFixed(1)} GB`;
  }
  return undefined;
}

export function formatearNombreLocalGemma(rawName: string, backend: LocalGemmaBackend): string {
  const limpio = (rawName || '').trim();
  const tagMatch = limpio.match(/(?:[:_-])(e?\d+b(?:-a\d+b)?)/i);
  const variante = tagMatch ? ` ${tagMatch[1].toUpperCase()}` : '';
  const motor = backend === 'ollama' ? 'Ollama' : 'Local';
  if (/^gemma[\s._:-]?4/i.test(limpio)) {
    return `Gemma 4${variante} (${motor})`;
  }
  return `${limpio} (${motor})`;
}

export function nombreModeloLocal(modelId: string): string {
  const guardados = leerModelosLocalesGuardados();
  const hit = guardados.find(m => m.id === modelId);
  if (hit) return hit.name;
  const parsed = parseLocalModelId(modelId);
  if (!parsed) return modelId;
  return formatearNombreLocalGemma(parsed.rawName, parsed.backend);
}

export function leerModelosLocalesGuardados(): LocalGemmaModel[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is LocalGemmaModel =>
        Boolean(m && typeof m.id === 'string' && esModeloLocal(m.id) && typeof m.rawName === 'string' && typeof m.endpoint === 'string')
    );
  } catch {
    return [];
  }
}

export function guardarModelosLocales(modelos: LocalGemmaModel[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_MODELS_KEY, JSON.stringify(modelos));
  } catch {
    /* ignore storage quota errors */
  }
}

export function getLocalGemmaCustomUrl(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(STORAGE_CUSTOM_URL_KEY) || '';
  } catch {
    return '';
  }
}

export function setLocalGemmaCustomUrl(url: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = normalizarUrlBase(url);
    if (clean) localStorage.setItem(STORAGE_CUSTOM_URL_KEY, clean);
    else localStorage.removeItem(STORAGE_CUSTOM_URL_KEY);
  } catch {
    /* ignore */
  }
}

async function fetchJsonConTimeout(url: string, timeoutMs = 1500): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sondea los puertos locales habituales (Ollama 11434, LM Studio / llama.cpp 1234 y URL personalizada)
 * buscando modelos Gemma 4 instalados en el equipo (incluyendo `gemma4:12b`, `gemma4:e4b`, `gemma4:26b`, `gemma4:31b`).
 */
export async function detectarGemma4Local(customUrl?: string): Promise<LocalGemmaDetectionResult> {
  const custom = normalizarUrlBase(customUrl !== undefined ? customUrl : getLocalGemmaCustomUrl());
  const candidatosOllama = Array.from(
    new Set([DEFAULT_OLLAMA_URL, ...(custom ? [custom] : [])])
  );
  const candidatosOpenAI = Array.from(
    new Set([DEFAULT_OPENAI_URL, ...(custom ? [custom] : [])])
  );

  const modelos: LocalGemmaModel[] = [];
  const vistos = new Set<string>();
  const servidoresActivos = new Set<string>();
  const probados: string[] = [];

  const tareas: Promise<void>[] = [];

  for (const base of candidatosOllama) {
    const endpointTags = `${base}/api/tags`;
    probados.push(endpointTags);
    tareas.push(
      fetchJsonConTimeout(endpointTags).then(data => {
        if (!data || !Array.isArray(data.models)) return;
        servidoresActivos.add(`Ollama (${base})`);
        for (const item of data.models) {
          const rawName = String(item?.name || item?.model || '').trim();
          if (!rawName || !esNombreGemma4Local(rawName)) continue;
          const id = `local:ollama:${rawName}`;
          if (vistos.has(id)) continue;
          vistos.add(id);
          modelos.push({
            id,
            rawName,
            name: formatearNombreLocalGemma(rawName, 'ollama'),
            backend: 'ollama',
            endpoint: base,
            sizeLabel: extraerEtiquetaTamano(rawName, typeof item?.size === 'number' ? item.size : undefined)
          });
        }
      })
    );
  }

  for (const base of candidatosOpenAI) {
    const endpointModels = `${base}/v1/models`;
    probados.push(endpointModels);
    tareas.push(
      fetchJsonConTimeout(endpointModels).then(data => {
        if (!data || !Array.isArray(data.data)) return;
        servidoresActivos.add(`OpenAI local (${base})`);
        for (const item of data.data) {
          const rawName = String(item?.id || '').trim();
          if (!rawName || !esNombreGemma4Local(rawName)) continue;
          const id = `local:openai:${rawName}`;
          if (vistos.has(id)) continue;
          vistos.add(id);
          modelos.push({
            id,
            rawName,
            name: formatearNombreLocalGemma(rawName, 'openai'),
            backend: 'openai',
            endpoint: base,
            sizeLabel: extraerEtiquetaTamano(rawName)
          });
        }
      })
    );
  }

  await Promise.all(tareas);
  guardarModelosLocales(modelos);

  return {
    modelos,
    servidoresActivos: Array.from(servidoresActivos),
    probados,
    detectadoEl: Date.now()
  };
}

function resolverEndpointLocal(modelId: string): { backend: LocalGemmaBackend; rawName: string; endpoint: string } {
  const guardados = leerModelosLocalesGuardados();
  const hit = guardados.find(m => m.id === modelId);
  if (hit) {
    return { backend: hit.backend, rawName: hit.rawName, endpoint: normalizarUrlBase(hit.endpoint) };
  }
  const parsed = parseLocalModelId(modelId);
  if (!parsed) {
    throw new Error(`Identificador de modelo local inválido: ${modelId}`);
  }
  const custom = normalizarUrlBase(getLocalGemmaCustomUrl());
  const defaultEp = parsed.backend === 'ollama' ? DEFAULT_OLLAMA_URL : DEFAULT_OPENAI_URL;
  return {
    backend: parsed.backend,
    rawName: parsed.rawName,
    endpoint: custom || defaultEp
  };
}

export interface LocalChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Convierte `contents` al estilo `@google/genai` (string o array de turnos) a mensajes estándar de chat. */
export function convertirContenidoAMensajes(contents: any, systemInstruction?: string): LocalChatMessage[] {
  const messages: LocalChatMessage[] = [];
  if (systemInstruction && systemInstruction.trim()) {
    messages.push({ role: 'system', content: systemInstruction.trim() });
  }

  if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
    return messages;
  }

  if (Array.isArray(contents)) {
    for (const item of contents) {
      if (typeof item === 'string') {
        messages.push({ role: 'user', content: item });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const role: 'user' | 'assistant' = item.role === 'model' || item.role === 'assistant' ? 'assistant' : 'user';
      const parts = Array.isArray(item.parts) ? item.parts : [];
      const text = parts
        .map((p: any) => (typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : ''))
        .filter(Boolean)
        .join('\n')
        .trim();
      if (text) {
        messages.push({ role, content: text });
      }
    }
    return messages;
  }

  if (contents && typeof contents === 'object' && Array.isArray(contents.parts)) {
    const text = contents.parts
      .map((p: any) => (typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();
    if (text) messages.push({ role: 'user', content: text });
  }

  return messages;
}

/** Ejecuta streaming contra un Gemma 4 local (Ollama NDJSON o OpenAI/LM Studio SSE). */
export async function* streamLocalGemma4({
  modelId,
  contents,
  systemInstruction,
  temperature,
  topP,
  signal
}: {
  modelId: string;
  contents: any;
  systemInstruction?: string;
  temperature?: number;
  topP?: number;
  signal?: AbortSignal;
}): AsyncGenerator<{ text: string; candidates?: any[] }> {
  const { backend, rawName, endpoint } = resolverEndpointLocal(modelId);
  const messages = convertirContenidoAMensajes(contents, systemInstruction);

  if (backend === 'ollama') {
    const res = await fetch(`${endpoint}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: rawName,
        messages,
        stream: true,
        options: {
          ...(typeof temperature === 'number' ? { temperature } : {}),
          ...(typeof topP === 'number' ? { top_p: topP } : {})
        }
      })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Error al conectar con Ollama local (${res.status}): ${detail || res.statusText}`);
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Error('Ollama local no devolvió flujo de lectura.');
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          const text = parsed?.message?.content || '';
          if (text) {
            yield { text };
          }
          if (parsed?.done) {
            yield { text: '', candidates: [{ finishReason: 'STOP' }] };
          }
        } catch {
          /* ignore partial JSON chunk */
        }
      }
    }
    return;
  }

  // OpenAI-compatible (LM Studio, llama.cpp, etc.)
  const res = await fetch(`${endpoint}/v1/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: rawName,
      messages,
      stream: true,
      ...(typeof temperature === 'number' ? { temperature } : {}),
      ...(typeof topP === 'number' ? { top_p: topP } : {})
    })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Error al conectar con el servidor local Gemma 4 (${res.status}): ${detail || res.statusText}`);
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error('El servidor local no devolvió flujo de lectura.');
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') {
        yield { text: '', candidates: [{ finishReason: 'STOP' }] };
        return;
      }
      try {
        const parsed = JSON.parse(payload);
        const delta = parsed?.choices?.[0]?.delta?.content || '';
        if (delta) yield { text: delta };
      } catch {
        /* ignore malformed SSE line */
      }
    }
  }
}

/** Ejecuta una petición completa (no-stream) contra un Gemma 4 local y devuelve formato compatible con `@google/genai`. */
export async function generateLocalGemma4({
  modelId,
  contents,
  systemInstruction,
  temperature,
  topP,
  responseMimeType,
  maxOutputTokens,
  signal
}: {
  modelId: string;
  contents: any;
  systemInstruction?: string;
  temperature?: number;
  topP?: number;
  responseMimeType?: string;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}): Promise<{ text: string; candidates: { content: { parts: { text: string }[] }; finishReason: string }[] }> {
  const { backend, rawName, endpoint } = resolverEndpointLocal(modelId);
  const messages = convertirContenidoAMensajes(contents, systemInstruction);

  if (backend === 'ollama') {
    const body: any = {
      model: rawName,
      messages,
      stream: false,
      options: {
        ...(typeof temperature === 'number' ? { temperature } : {}),
        ...(typeof topP === 'number' ? { top_p: topP } : {}),
        ...(typeof maxOutputTokens === 'number' ? { num_predict: maxOutputTokens } : {})
      }
    };
    if (responseMimeType === 'application/json') {
      body.format = 'json';
    }
    const res = await fetch(`${endpoint}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Error en Ollama local (${res.status}): ${detail || res.statusText}`);
    }
    const data = await res.json();
    const text = String(data?.message?.content || '');
    return {
      text,
      candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }]
    };
  }

  // OpenAI-compatible (LM Studio / llama.cpp)
  const body: any = {
    model: rawName,
    messages,
    stream: false,
    ...(typeof temperature === 'number' ? { temperature } : {}),
    ...(typeof topP === 'number' ? { top_p: topP } : {}),
    ...(typeof maxOutputTokens === 'number' ? { max_tokens: maxOutputTokens } : {})
  };
  const res = await fetch(`${endpoint}/v1/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Error en servidor local Gemma 4 (${res.status}): ${detail || res.statusText}`);
  }
  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '');
  return {
    text,
    candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }]
  };
}
