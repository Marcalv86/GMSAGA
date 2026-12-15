import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';

// Polyfill minimal localStorage for Node test environment
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  }
};

import {
  AVAILABLE_MODELS,
  AUXILIARY_BACKGROUND_MODELS,
  BACKUP_MODEL_ID,
  DEFAULT_MODEL_ID,
  DEFAULT_BACKGROUND_MODEL_ID,
  isModelDeprecated,
  sanitizeModelId,
  esModeloAbierto,
  esGemma4,
  supportsSamplingParams,
  getStoredModel,
  setStoredModel,
  getStoredBackgroundModel,
  setStoredBackgroundModel,
  getThinkingBudgetConfig,
  getModelFailoverChain,
  cadenaSinGastarCuotaDeJuego,
  modelosParaElDirector
} from './geminiHelper';
import {
  esNombreGemma4Local,
  esModeloLocal,
  parseLocalModelId,
  formatearNombreLocalGemma,
  guardarModelosLocales,
  leerModelosLocalesGuardados,
  convertirContenidoAMensajes
} from './localGemma';
import { sanitizeProjectsForLocalStorage } from './fileStorage';

test('Gemma 4 only: non-Gemma models are excluded and migrate cleanly to Gemma 4 defaults', () => {
  store.clear();
  assert.equal(DEFAULT_MODEL_ID, 'gemma-4-31b-it');
  assert.equal(DEFAULT_BACKGROUND_MODEL_ID, 'gemma-4-26b-a4b-it');
  assert.equal(BACKUP_MODEL_ID, 'gemma-4-26b-a4b-it');

  assert.deepEqual(
    AVAILABLE_MODELS.map(m => m.id),
    ['gemma-4-31b-it', 'gemma-4-26b-a4b-it']
  );
  assert.deepEqual(
    AUXILIARY_BACKGROUND_MODELS.map(m => m.id),
    ['gemma-4-26b-a4b-it', 'gemma-4-31b-it']
  );

  // Non-Gemma models are deprecated / rejected
  assert.equal(isModelDeprecated('gemini-4-hydrogen'), true);
  assert.equal(isModelDeprecated('gemini-4-neon'), true);
  assert.equal(isModelDeprecated('gemini-3.1-flash-lite'), true);
  assert.equal(isModelDeprecated('gemma-4-31b-it'), false);
  assert.equal(isModelDeprecated('gemma-4-26b-a4b-it'), false);
  assert.equal(isModelDeprecated('local:ollama:gemma4:12b'), false);

  assert.equal(sanitizeModelId('gemini-4-hydrogen'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('gemini-4-neon'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('gemini-3.1-flash-lite', DEFAULT_BACKGROUND_MODEL_ID), 'gemma-4-26b-a4b-it');
  assert.equal(sanitizeModelId('gemma-4-31b-it'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('gemma-4-26b-a4b-it'), 'gemma-4-26b-a4b-it');
  assert.equal(sanitizeModelId('local:ollama:gemma4:12b'), 'local:ollama:gemma4:12b');
});

test('getStoredModel and getStoredBackgroundModel persist Gemma 4 API & local models and migrate legacy Gemini IDs', () => {
  store.clear();
  store.set('gemini_model', 'gemini-4-neon');
  assert.equal(getStoredModel(), 'gemma-4-31b-it');

  store.set('gemini_background_model', 'gemini-3.1-flash-lite');
  assert.equal(getStoredBackgroundModel(), 'gemma-4-26b-a4b-it');

  setStoredModel('local:ollama:gemma4:12b');
  assert.equal(getStoredModel(), 'local:ollama:gemma4:12b');

  setStoredBackgroundModel('gemma-4-26b-a4b-it');
  assert.equal(getStoredBackgroundModel(), 'gemma-4-26b-a4b-it');
});

test('modelosParaElDirector returns ONLY Gemma 4 models (detected local PC models + Gemma 4 API)', () => {
  store.clear();
  // Even if an old catalog had gemini-* models, they must NEVER appear in Habla con el GM
  store.set(
    'gmstudio_catalogo_modelos',
    JSON.stringify({
      actualizado: Date.now(),
      modelos: [
        { id: 'gemini-4-neon', nombre: 'Gemini 4 Neon', entrada: 1000000, salida: 65536 },
        { id: 'gemini-3.1-flash-lite', nombre: 'Gemini 3.1 Flash Lite', entrada: 1000000, salida: 65536 }
      ]
    })
  );
  guardarModelosLocales([
    {
      id: 'local:ollama:gemma4:12b',
      rawName: 'gemma4:12b',
      name: 'Gemma 4 12B (Ollama)',
      backend: 'ollama',
      endpoint: 'http://localhost:11434',
      sizeLabel: '12B'
    }
  ]);

  const lista = modelosParaElDirector();
  assert.deepEqual(
    lista.map(m => m.id),
    ['local:ollama:gemma4:12b', 'gemma-4-26b-a4b-it', 'gemma-4-31b-it']
  );
  assert.equal(lista[0].local, true);
  assert.equal(lista.some(m => m.id.startsWith('gemini-')), false);
});

test('Gemma 4 failover chains stay strictly within Gemma 4 (no Gemini fallback)', () => {
  store.clear();
  assert.deepEqual(getModelFailoverChain('gemma-4-31b-it'), [
    'gemma-4-31b-it',
    'gemma-4-26b-a4b-it'
  ]);
  assert.deepEqual(getModelFailoverChain('gemini-4-hydrogen'), [
    'gemma-4-31b-it',
    'gemma-4-26b-a4b-it'
  ]);
  assert.deepEqual(cadenaSinGastarCuotaDeJuego('gemma-4-26b-a4b-it'), [
    'gemma-4-26b-a4b-it',
    'gemma-4-31b-it'
  ]);
  // Local model without API keys stays purely local
  assert.deepEqual(getModelFailoverChain('local:ollama:gemma4:12b'), ['local:ollama:gemma4:12b']);
});

test('Gemma 4 thinkingLevel mapping and sampling params', () => {
  assert.equal(esModeloAbierto('gemma-4-31b-it'), true);
  assert.equal(esGemma4('gemma-4-31b-it'), true);
  assert.equal(esGemma4('local:ollama:gemma4:12b'), true);
  assert.equal(supportsSamplingParams('gemma-4-31b-it'), true);
  assert.equal(supportsSamplingParams('gemma-4-26b-a4b-it'), true);

  assert.deepEqual(getThinkingBudgetConfig('MINIMAL', 'gemma-4-31b-it'), {
    thinkingLevel: ThinkingLevel.MINIMAL
  });
  assert.deepEqual(getThinkingBudgetConfig('LOW', 'gemma-4-31b-it'), {
    thinkingLevel: ThinkingLevel.MINIMAL
  });
  assert.deepEqual(getThinkingBudgetConfig('MEDIUM', 'gemma-4-31b-it'), {
    thinkingLevel: ThinkingLevel.HIGH
  });
  assert.deepEqual(getThinkingBudgetConfig('HIGH', 'gemma-4-31b-it'), {
    thinkingLevel: ThinkingLevel.HIGH
  });
  assert.equal(getThinkingBudgetConfig('AUTO', 'gemma-4-31b-it'), undefined);
});

test('localGemma recognizes gemma4:12b and converts chat payloads cleanly', () => {
  store.clear();
  assert.equal(esNombreGemma4Local('gemma4:12b'), true);
  assert.equal(esNombreGemma4Local('gemma4:e4b'), true);
  assert.equal(esNombreGemma4Local('gemma-4-12b-it'), true);
  assert.equal(esNombreGemma4Local('gemma4:26b-a4b'), true);
  assert.equal(esNombreGemma4Local('gemma2:9b'), false);
  assert.equal(esNombreGemma4Local('llama3:8b'), false);

  assert.equal(esModeloLocal('local:ollama:gemma4:12b'), true);
  assert.equal(esModeloLocal('gemma-4-31b-it'), false);
  assert.deepEqual(parseLocalModelId('local:ollama:gemma4:12b'), {
    backend: 'ollama',
    rawName: 'gemma4:12b'
  });
  assert.equal(formatearNombreLocalGemma('gemma4:12b', 'ollama'), 'Gemma 4 12B (Ollama)');
  assert.equal(formatearNombreLocalGemma('gemma-4-12b-it', 'openai'), 'Gemma 4 12B (Local)');

  guardarModelosLocales([
    {
      id: 'local:ollama:gemma4:12b',
      rawName: 'gemma4:12b',
      name: 'Gemma 4 12B (Ollama)',
      backend: 'ollama',
      endpoint: 'http://localhost:11434'
    }
  ]);
  assert.equal(leerModelosLocalesGuardados().length, 1);

  const msgs = convertirContenidoAMensajes(
    [
      { role: 'user', parts: [{ text: 'Hola' }] },
      { role: 'model', parts: [{ text: 'El viento sopla.' }] }
    ],
    'Eres el GM.'
  );
  assert.deepEqual(msgs, [
    { role: 'system', content: 'Eres el GM.' },
    { role: 'user', content: 'Hola' },
    { role: 'assistant', content: 'El viento sopla.' }
  ]);
});

test('3 living documents schema (Cuaderno del GM — privado with Reparto table, Ficha viva, Bitácora)', async () => {
  const {
    SECCIONES_CUADERNO,
    SECCIONES_FICHA,
    plantillaCuaderno,
    plantillaFicha,
    migrarADocumentosVivos,
    contarEntradas,
    bloqueDocumentosParaNarrador
  } = await import('./documentosVivos');

  assert.deepEqual(SECCIONES_CUADERNO, [
    'Decisiones fijas de mesa',
    'Facciones, relojes y semillas ocultas',
    'Reparto (estado vivo)',
    'Quién sabe qué'
  ]);
  assert.deepEqual(SECCIONES_FICHA, [
    'Dónde y cuándo',
    'Salud y condiciones',
    'Contadores',
    'Inventario',
    'Objetivos y pendientes'
  ]);

  const cuadernoTpl = plantillaCuaderno();
  assert.ok(cuadernoTpl.includes('# CUADERNO DEL GM — privado'));
  assert.ok(cuadernoTpl.includes('| PNJ | Afinidad (−10 a +10) | Atracción | Estrés (0–5) | Objetivo actual / Notas |'));

  const fichaTpl = plantillaFicha('Aryendell');
  assert.ok(fichaTpl.includes('# FICHA VIVA — Aryendell'));
  assert.ok(fichaTpl.includes('## Dónde y cuándo'));
  assert.ok(fichaTpl.includes('## Salud y condiciones'));
  assert.ok(fichaTpl.includes('## Contadores'));
  assert.ok(fichaTpl.includes('## Inventario'));
  assert.ok(fichaTpl.includes('## Objetivos y pendientes'));

  const docs = migrarADocumentosVivos({
    story: '',
    current_status: 'En Luskan',
    quests: [],
    npcs: [
      { id: 'n1', name: 'Jarlaxle', relation: 'Neutral', status: 'Activo', vin: 10, notes: 'En Luskan' },
      { id: 'n2', name: 'Kimmuriel', relation: 'Neutral', status: 'Activo', vin: 10, notes: 'Rastreando la costa' }
    ],
    locations: [],
    player_character: { name: 'Aryendell', level: 1, hp: 9, maxHp: 9, ac: 12, agotamiento: 3 }
  });

  // contarEntradas must count Markdown table rows inside Reparto (estado vivo)
  const counts = contarEntradas(docs.cuaderno);
  assert.equal(counts['Reparto (estado vivo)'], 2);

  const bloque = bloqueDocumentosParaNarrador(docs);
  assert.ok(bloque.includes('CUADERNO DEL GM — privado'));
  assert.ok(bloque.includes('FICHA VIVA'));
  assert.ok(bloque.includes('Jarlaxle'));
  assert.ok(bloque.includes('Kimmuriel'));
});

test('sanitizeProjectsForLocalStorage strips heavy base64 portraits while keeping HTTP URLs', () => {
  const bigBase64 = 'data:image/png;base64,' + 'A'.repeat(6000);
  const httpUrl = 'https://example.com/portrait.png';
  const projects: any[] = [
    {
      id: 'p1',
      name: 'Test',
      files: [{ id: 'f1', name: 'doc.txt', content: 'abc' }],
      memory: {
        story: 'ok',
        quests: [],
        current_status: '',
        player_character: { name: 'Lyra', portrait: bigBase64 },
        companions: [{ name: 'Bram', portrait: httpUrl }],
        npcs: [{ name: 'Kael', portrait: bigBase64, characterSheet: { name: 'Kael', portrait: bigBase64 } }],
        locations: [{ name: 'Waterdeep', portrait: bigBase64 }],
        retratos_guardados: [{ nombre: 'Kael', portrait: bigBase64 }],
        visual_memory: [{ id: 'v1', fileId: 'f1', fileName: 'map.png', analysis: 'Map', thumbnail: bigBase64 }]
      }
    }
  ];

  const sanitized: any[] = sanitizeProjectsForLocalStorage(projects as any);
  assert.equal(sanitized[0].files.length, 0);
  assert.equal(sanitized[0].memory.player_character.portrait, undefined);
  assert.equal(sanitized[0].memory.companions[0].portrait, httpUrl);
  assert.equal(sanitized[0].memory.npcs[0].portrait, undefined);
  assert.equal(sanitized[0].memory.locations[0].portrait, undefined);
  assert.equal(sanitized[0].memory.retratos_guardados.length, 0);
  assert.equal(sanitized[0].memory.visual_memory[0].thumbnail, undefined);
});

test('definitive system directives provide generic Modo Novela Ligero default and Faerûn preset', async () => {
  const { DEFAULT_DM_INSTRUCTIONS, FAERUN_NOVELA_DM_INSTRUCTIONS, CORE_INTERFACE_PROTOCOLS } = await import('./defaultDirectives');

  assert.match(DEFAULT_DM_INSTRUCTIONS, /Modo Novela Ligero \(Genérico\)/);
  assert.doesNotMatch(DEFAULT_DM_INSTRUCTIONS, /Aryendell|Luskan|Faerûn|Harptos/i);
  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /Faerûn \(Modo Novela Ligero\)/);
  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /Aryendell/);
  assert.match(CORE_INTERFACE_PROTOCOLS, /Cuaderno del GM — privado/);
});

test('parseRollRequests and stripRollRequests support both clean 🎲 lines and bracketed tags', async () => {
  const { parseRollRequests, stripRollRequests } = await import('./rollRequests');

  const sample =
    'El viento golpea la cubierta mientras buscas pistas.\n\n' +
    '🎲 SAB + Percepción (d20 + 5) vs CD 15\n' +
    '[Petición de Salvación: CON | CD 13]';

  const parsed = parseRollRequests(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed.some(r => r.dc === 15 && r.skill.includes('SAB + Percepción')), true);
  assert.equal(parsed.some(r => r.dc === 13 && r.skill.includes('CON')), true);

  const stripped = stripRollRequests(sample);
  assert.equal(stripped, 'El viento golpea la cubierta mientras buscas pistas.');
});
