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
  TOPE_TOKENS_POR_MINUTO,
  AVISO_TOKENS_POR_MINUTO,
  PRESUPUESTO_FRAGMENTOS_CONSULTA,
  isModelDeprecated,
  sanitizeModelId,
  esModeloAbierto,
  esGemma4,
  supportsSamplingParams,
  getStoredModel,
  setStoredModel,
  getStoredBackgroundModel,
  setStoredBackgroundModel,
  getStoredHistoryWindow,
  setStoredHistoryWindow,
  getThinkingBudgetConfig,
  getModelFailoverChain,
  cadenaSinGastarCuotaDeJuego,
  modelosParaElDirector
} from './geminiHelper';
import { sanitizeProjectsForLocalStorage } from './fileStorage';
import { vaDeConsultaPorDefecto, UMBRAL_DE_CONSULTA_POR_DEFECTO } from '../types';
import { detectarDisparadoresDeTurno, consultaDelTurno } from './localSearch';

test('Gemma 4 API only: non-Gemma and legacy local models migrate cleanly to Gemma 4 API defaults', () => {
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

  // Non-Gemma and local PC models are deprecated / rejected
  assert.equal(isModelDeprecated('gemini-4-hydrogen'), true);
  assert.equal(isModelDeprecated('gemini-4-neon'), true);
  assert.equal(isModelDeprecated('gemini-3.1-flash-lite'), true);
  assert.equal(isModelDeprecated('local:ollama:gemma4:12b'), true);
  assert.equal(isModelDeprecated('gemma-4-31b-it'), false);
  assert.equal(isModelDeprecated('gemma-4-26b-a4b-it'), false);

  assert.equal(sanitizeModelId('gemini-4-hydrogen'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('gemini-4-neon'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('local:ollama:gemma4:12b'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('gemini-3.1-flash-lite', DEFAULT_BACKGROUND_MODEL_ID), 'gemma-4-26b-a4b-it');
  assert.equal(sanitizeModelId('gemma-4-31b-it'), 'gemma-4-31b-it');
  assert.equal(sanitizeModelId('gemma-4-26b-a4b-it'), 'gemma-4-26b-a4b-it');
});

test('15k TPM Gemma 4 budget defaults and compact history window', () => {
  store.clear();
  assert.equal(TOPE_TOKENS_POR_MINUTO, 15000);
  assert.equal(AVISO_TOKENS_POR_MINUTO, 12000);
  assert.equal(PRESUPUESTO_FRAGMENTOS_CONSULTA, 4500);
  assert.equal(getStoredHistoryWindow(), '8');

  setStoredHistoryWindow('6');
  assert.equal(getStoredHistoryWindow(), '6');
  setStoredHistoryWindow('all');
  assert.equal(getStoredHistoryWindow(), 'all');
});

test('vaDeConsultaPorDefecto defaults medium/large docs to onDemand while keeping tiny notes & index always present', () => {
  assert.equal(UMBRAL_DE_CONSULTA_POR_DEFECTO, 2500);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Luskan.md', content: 'A'.repeat(3000), category: 'lore' }), true);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Ficha_PJ.md', content: 'A'.repeat(4000), category: 'sheet_pj' }), true);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Ficha_corta.md', content: 'A'.repeat(1800), category: 'sheet_pj' }), false);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Nota_rapida.md', content: 'A'.repeat(900), category: 'lore' }), false);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Indice.md', content: 'A'.repeat(6000), category: 'index' }), false);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Oraculo.md', content: 'A'.repeat(6000), category: 'oracle' }), false);
});

test('presionDelMinuto isolates Gemma 4 31B vs 26B A4B, skips rejected 429 calls, and computes cooldown seconds', async () => {
  const { abrirLlamada, cerrarLlamada, limpiarLlamadas, presionDelMinuto } = await import('./callLog');
  limpiarLlamadas();

  // Accepted call on 31B (~5000 tokens)
  const id1 = abrirLlamada({ proposito: 'Turno narrado', modelo: 'gemma-4-31b-it', claveN: 1, caracteresEnviados: 18500 });
  cerrarLlamada(id1, { estado: 'ok', fichasEntrada: 5000 });

  // Rejected 429 retry on 31B — must NOT inflate the minute bucket
  const id2 = abrirLlamada({ proposito: 'Turno narrado', modelo: 'gemma-4-31b-it', claveN: 1, caracteresEnviados: 18500 });
  cerrarLlamada(id2, { estado: 'fallo', detalle: '429 RESOURCE_EXHAUSTED quota exceeded' });

  // Rejected 503 UNAVAILABLE failover attempt on 31B — must NOT inflate the minute bucket
  const id2b = abrirLlamada({ proposito: 'Turno narrado', modelo: 'gemma-4-31b-it', claveN: 1, caracteresEnviados: 31720 });
  cerrarLlamada(id2b, { estado: 'fallo', detalle: '{"error":{"code":503,"status":"UNAVAILABLE"}}' });

  // Call on 26B A4B — separate 15k TPM bucket, must NOT inflate 31B
  const id3 = abrirLlamada({ proposito: 'Memoria', modelo: 'gemma-4-26b-a4b-it', claveN: 1, caracteresEnviados: 20000 });
  cerrarLlamada(id3, { estado: 'ok', fichasEntrada: 6000 });

  const p31 = presionDelMinuto('gemma-4-31b-it', 1);
  assert.equal(p31.menor, 5000);
  assert.equal(p31.llamadas, 1);
  assert.ok(p31.esperaSegundos > 0 && p31.esperaSegundos <= 60);

  const p26 = presionDelMinuto('gemma-4-26b-a4b-it', 1);
  assert.equal(p26.menor, 6000);
  assert.equal(p26.llamadas, 1);
  limpiarLlamadas();
});

test('detectarDisparadoresDeTurno and consultaDelTurno trigger on @archivo, [consulta: tema], TTRPG intents, and "." continuation', () => {
  const explicito = detectarDisparadoresDeTurno(
    'Saco la daga y miro el símbolo de @Bregan_Daerthe [consulta: veneno drow]',
    ''
  );
  assert.ok(explicito.explicitos.includes('Bregan_Daerthe'));
  assert.ok(explicito.explicitos.includes('veneno drow'));
  assert.ok(explicito.categorias.some(c => /combate/i.test(c)));

  const continuacion = detectarDisparadoresDeTurno(
    '.',
    '📍 Posada del Mástil Roto · Luskan\n👥 Jarlaxle, Kimmuriel\nJarlaxle deja caer una moneda y saca una espada sobre la mesa mientras el viento golpea el puerto.'
  );
  assert.ok(continuacion.categorias.some(c => /combate/i.test(c)));

  const idiomasObj = detectarDisparadoresDeTurno('Toco el violín y respondo en infracomún', '');
  assert.ok(idiomasObj.categorias.some(c => /idioma|objeto/i.test(c)));
  assert.ok(idiomasObj.terminosExtra.some(t => /idioma|inventario|equipo/i.test(t)));

  const consulta = consultaDelTurno({
    textoJugadora: 'Rezo a Tymora y lanzo un conjuro de curación mientras miro el muelle.',
    ultimaNarracion: 'La niebla cubre el muelle.',
    lugarActual: 'Muelles de Luskan',
    presentesActuales: ['Jarlaxle'],
    nombres: ['Aryendell']
  });
  assert.ok(consulta.includes('Muelles de Luskan'));
  assert.ok(consulta.includes('Jarlaxle'));
  assert.ok(/conjuro|hechizo/i.test(consulta));
  assert.ok(/panteón|deidad|fe/i.test(consulta));
});

test('getStoredModel and getStoredBackgroundModel persist Gemma 4 API models and migrate legacy IDs', () => {
  store.clear();
  store.set('gemini_model', 'gemini-4-neon');
  assert.equal(getStoredModel(), 'gemma-4-31b-it');

  store.set('gemini_model', 'local:ollama:gemma4:12b');
  assert.equal(getStoredModel(), 'gemma-4-31b-it');

  store.set('gemini_background_model', 'gemini-3.1-flash-lite');
  assert.equal(getStoredBackgroundModel(), 'gemma-4-26b-a4b-it');

  setStoredModel('gemma-4-26b-a4b-it');
  assert.equal(getStoredModel(), 'gemma-4-26b-a4b-it');

  setStoredBackgroundModel('gemma-4-31b-it');
  assert.equal(getStoredBackgroundModel(), 'gemma-4-31b-it');
});

test('modelosParaElDirector returns ONLY Gemma 4 API models (never Gemini or local models)', () => {
  store.clear();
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

  const lista = modelosParaElDirector();
  assert.deepEqual(
    lista.map(m => m.id),
    ['gemma-4-26b-a4b-it', 'gemma-4-31b-it']
  );
  assert.equal(lista.some(m => m.id.startsWith('gemini-')), false);
  assert.equal(lista.some(m => m.id.startsWith('local:')), false);
});

test('Gemma 4 failover chains stay strictly within Gemma 4 API (no Gemini fallback)', () => {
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
});

test('Gemma 4 thinkingLevel mapping and sampling params', () => {
  assert.equal(esModeloAbierto('gemma-4-31b-it'), true);
  assert.equal(esGemma4('gemma-4-31b-it'), true);
  assert.equal(esGemma4('gemma-4-26b-a4b-it'), true);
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
  assert.match(DEFAULT_DM_INSTRUCTIONS, /Combate vivo y cifras ocultas/);
  assert.match(DEFAULT_DM_INSTRUCTIONS, /Misterios que se ganan, no se regalan/);
  assert.match(DEFAULT_DM_INSTRUCTIONS, /En los descansos/);
  assert.match(DEFAULT_DM_INSTRUCTIONS, /Ahorro de cuota/);

  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /Faerûn \(Modo Novela Ligero\)/);
  assert.doesNotMatch(FAERUN_NOVELA_DM_INSTRUCTIONS, /Aryendell|Luskan/i);
  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /decenas/);
  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /Combate vivo y cifras ocultas/);
  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /En los descansos/);
  assert.match(FAERUN_NOVELA_DM_INSTRUCTIONS, /Ahorro de cuota/);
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
