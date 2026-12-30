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

test('Gemini-only catalog: Gemma 4, local PC, and deprecated models migrate cleanly to Gemini defaults', () => {
  store.clear();
  assert.equal(DEFAULT_MODEL_ID, 'gemini-helium');
  assert.equal(DEFAULT_BACKGROUND_MODEL_ID, 'gemini-3.5-flash-lite');
  assert.equal(BACKUP_MODEL_ID, 'gemini-3.5-flash-lite');

  assert.deepEqual(
    AVAILABLE_MODELS.map(m => m.id),
    ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
  );
  assert.deepEqual(
    AUXILIARY_BACKGROUND_MODELS.map(m => m.id),
    ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-helium']
  );
  assert.equal(AVAILABLE_MODELS.some(m => /^gemma/i.test(m.id)), false);
  assert.equal(AUXILIARY_BACKGROUND_MODELS.some(m => /^gemma/i.test(m.id)), false);

  // Gemma 4, local PC, and legacy Gemini 1.5/2.0 models are deprecated / rejected
  assert.equal(isModelDeprecated('gemma-4-31b-it'), true);
  assert.equal(isModelDeprecated('gemma-4-26b-a4b-it'), true);
  assert.equal(isModelDeprecated('local:ollama:gemma4:12b'), true);
  assert.equal(isModelDeprecated('gemini-1.5-flash'), true);
  assert.equal(isModelDeprecated('gemini-2.0-flash'), true);
  assert.equal(isModelDeprecated('gemini-pro'), true);

  // Current Gemini text models are valid
  assert.equal(isModelDeprecated('gemini-helium'), false);
  assert.equal(isModelDeprecated('gemini-4-hydrogen'), false);
  assert.equal(isModelDeprecated('gemini-3.5-flash-lite'), false);
  assert.equal(isModelDeprecated('gemini-3.1-flash-lite'), false);

  assert.equal(sanitizeModelId('gemma-4-31b-it'), 'gemini-helium');
  assert.equal(sanitizeModelId('gemma-4-26b-a4b-it'), 'gemini-helium');
  assert.equal(sanitizeModelId('local:ollama:gemma4:12b'), 'gemini-helium');
  assert.equal(sanitizeModelId('gemma-4-26b-a4b-it', DEFAULT_BACKGROUND_MODEL_ID), 'gemini-3.5-flash-lite');
  assert.equal(sanitizeModelId('gemini-helium'), 'gemini-helium');
  assert.equal(sanitizeModelId('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(sanitizeModelId('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
});

test('250k TPM Gemini budget defaults and comfortable history window', () => {
  store.clear();
  assert.equal(TOPE_TOKENS_POR_MINUTO, 250000);
  assert.equal(AVISO_TOKENS_POR_MINUTO, 180000);
  assert.equal(PRESUPUESTO_FRAGMENTOS_CONSULTA, 8000);
  assert.equal(getStoredHistoryWindow(), '20');

  setStoredHistoryWindow('10');
  assert.equal(getStoredHistoryWindow(), '10');
  setStoredHistoryWindow('all');
  assert.equal(getStoredHistoryWindow(), 'all');
});

test('vaDeConsultaPorDefecto keeps normal character sheets whole while routing huge lore compendiums onDemand', () => {
  assert.equal(UMBRAL_DE_CONSULTA_POR_DEFECTO, 15000);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Luskan_Compendio.md', content: 'A'.repeat(20000), category: 'lore' }), true);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Nota_corta.md', content: 'A'.repeat(4000), category: 'lore' }), false);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Ficha_PJ.md', content: 'A'.repeat(18000), category: 'sheet_pj' }), false);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Ficha_gigante.md', content: 'A'.repeat(40000), category: 'sheet_pj' }), true);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Indice.md', content: 'A'.repeat(25000), category: 'index' }), false);
  assert.equal(vaDeConsultaPorDefecto({ name: 'Oraculo.md', content: 'A'.repeat(25000), category: 'oracle' }), false);
});

test('presionDelMinuto isolates Gemini models, skips rejected 429/503 calls, and computes cooldown seconds', async () => {
  const { abrirLlamada, cerrarLlamada, limpiarLlamadas, presionDelMinuto } = await import('./callLog');
  limpiarLlamadas();

  // Accepted call on gemini-helium (~12000 tokens)
  const id1 = abrirLlamada({ proposito: 'Turno narrado', modelo: 'gemini-helium', claveN: 1, caracteresEnviados: 44400 });
  cerrarLlamada(id1, { estado: 'ok', fichasEntrada: 12000 });

  // Rejected 429 retry on gemini-helium — must NOT inflate the minute bucket
  const id2 = abrirLlamada({ proposito: 'Turno narrado', modelo: 'gemini-helium', claveN: 1, caracteresEnviados: 44400 });
  cerrarLlamada(id2, { estado: 'fallo', detalle: '429 RESOURCE_EXHAUSTED quota exceeded' });

  // Rejected 503 UNAVAILABLE failover attempt on gemini-helium — must NOT inflate the minute bucket
  const id2b = abrirLlamada({ proposito: 'Turno narrado', modelo: 'gemini-helium', claveN: 1, caracteresEnviados: 44400 });
  cerrarLlamada(id2b, { estado: 'fallo', detalle: '{"error":{"code":503,"status":"UNAVAILABLE"}}' });

  // Call on gemini-3.5-flash-lite — separate TPM bucket, must NOT inflate gemini-helium
  const id3 = abrirLlamada({ proposito: 'Memoria', modelo: 'gemini-3.5-flash-lite', claveN: 1, caracteresEnviados: 20000 });
  cerrarLlamada(id3, { estado: 'ok', fichasEntrada: 6000 });

  const pHelium = presionDelMinuto('gemini-helium', 1);
  assert.equal(pHelium.menor, 12000);
  assert.equal(pHelium.llamadas, 1);
  assert.ok(pHelium.esperaSegundos > 0 && pHelium.esperaSegundos <= 60);

  const pLite = presionDelMinuto('gemini-3.5-flash-lite', 1);
  assert.equal(pLite.menor, 6000);
  assert.equal(pLite.llamadas, 1);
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

test('getStoredModel and getStoredBackgroundModel persist Gemini models and migrate Gemma 4 IDs', () => {
  store.clear();
  store.set('gemini_model', 'gemma-4-31b-it');
  assert.equal(getStoredModel(), 'gemini-helium');

  store.set('gemini_model', 'local:ollama:gemma4:12b');
  assert.equal(getStoredModel(), 'gemini-helium');

  store.set('gemini_background_model', 'gemma-4-26b-a4b-it');
  assert.equal(getStoredBackgroundModel(), 'gemini-3.5-flash-lite');

  setStoredModel('gemini-4-hydrogen');
  assert.equal(getStoredModel(), 'gemini-4-hydrogen');

  setStoredBackgroundModel('gemini-3.1-flash-lite');
  assert.equal(getStoredBackgroundModel(), 'gemini-3.1-flash-lite');
});

test('modelosParaElDirector returns ONLY Gemini models sorted by RPD (zero Gemma or local models)', () => {
  store.clear();
  store.set(
    'gmstudio_catalogo_modelos',
    JSON.stringify({
      actualizado: Date.now(),
      modelos: [
        { id: 'gemma-4-31b-it', nombre: 'Gemma 4 31B', entrada: 256000, salida: 8192 },
        { id: 'gemma-4-26b-a4b-it', nombre: 'Gemma 4 26B A4B', entrada: 256000, salida: 8192 },
        { id: 'gemini-3.5-flash', nombre: 'Gemini 3.5 Flash', entrada: 1048576, salida: 65536 }
      ]
    })
  );

  const lista = modelosParaElDirector();
  assert.equal(lista.some(m => /^gemma/i.test(m.id)), false);
  assert.equal(lista.some(m => m.id.startsWith('local:')), false);
  assert.equal(lista[0].id, 'gemini-3.5-flash-lite');
  assert.equal(lista[0].rpd, 500);
  assert.ok(lista.some(m => m.id === 'gemini-3.5-flash'));
});

test('Gemini failover chains exclude Gemma 4 and protect high-RPD background models', () => {
  store.clear();
  const narrativeChain = getModelFailoverChain('gemini-helium');
  assert.equal(narrativeChain[0], 'gemini-helium');
  assert.ok(narrativeChain.includes('gemini-3.5-flash-lite'));
  assert.equal(narrativeChain.some(m => /^gemma/i.test(m)), false);

  // Legacy Gemma selection migrates into Gemini chain
  assert.equal(getModelFailoverChain('gemma-4-31b-it')[0], 'gemini-helium');

  // Background chain from 500-RPD Flash Lite must never downgrade to 20-RPD narrative model
  const bgChain = cadenaSinGastarCuotaDeJuego('gemini-3.5-flash-lite');
  assert.deepEqual(bgChain, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('Gemini 4 vs Gemini 3 thinkingLevel mapping and sampling params', () => {
  assert.equal(esModeloAbierto('gemini-helium'), false);
  assert.equal(esGemma4('gemini-helium'), false);
  assert.equal(supportsSamplingParams('gemini-3.5-flash-lite'), true);
  assert.equal(supportsSamplingParams('gemini-helium'), false);
  assert.equal(supportsSamplingParams('gemini-4-hydrogen'), false);

  assert.deepEqual(getThinkingBudgetConfig('MINIMAL', 'gemini-helium'), {
    thinkingLevel: ThinkingLevel.LOW
  });
  assert.deepEqual(getThinkingBudgetConfig('HIGH', 'gemini-helium'), {
    thinkingLevel: ThinkingLevel.HIGH
  });
  assert.deepEqual(getThinkingBudgetConfig('XHIGH', 'gemini-4-hydrogen'), {
    thinkingLevel: ThinkingLevel.XHIGH
  });
  assert.deepEqual(getThinkingBudgetConfig('MINIMAL', 'gemini-3.5-flash-lite'), {
    thinkingLevel: ThinkingLevel.MINIMAL
  });
  assert.equal(getThinkingBudgetConfig('AUTO', 'gemini-helium'), undefined);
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

test('isFolderNotFoundError detects stale/moved local backup folder handles', async () => {
  const { isFolderNotFoundError } = await import('./diskBackup');
  assert.equal(isFolderNotFoundError({ name: 'NotFoundError', message: '' }), true);
  assert.equal(
    isFolderNotFoundError(new Error('A requested file or directory could not be found at the time an operation was processed.')),
    true
  );
  assert.equal(isFolderNotFoundError(new Error('Permission denied')), false);
});

test('extractEditorialMeta extracts [OOC: ...] and Pendiente lines while preserving prose', async () => {
  const { extractEditorialMeta } = await import('./editorialNotes');
  const sample = [
    '`[OOC: El reloj interno marca 1492, retomamos en 1440 CV.]`',
    '',
    '*Pendiente: Kimmuriel regresa al caer la noche con noticias y ropa limpia.*',
    '',
    '---',
    '',
    'La claridad gris y delgada del amanecer se cuela por las rendijas.'
  ].join('\n');

  const res = extractEditorialMeta(sample);
  assert.deepEqual(res.oocNotes, ['El reloj interno marca 1492, retomamos en 1440 CV.']);
  assert.deepEqual(res.pendingNotes, ['Kimmuriel regresa al caer la noche con noticias y ropa limpia.']);
  assert.equal(res.hadSceneDividerAfterMeta, true);
  assert.equal(res.cleanedText, 'La claridad gris y delgada del amanecer se cuela por las rendijas.');
});

test('esArchivoDeInstrucciones keeps uploaded instruction and campaign-rule files always present by default', async () => {
  const { esArchivoDeInstrucciones, vaDeConsultaPorDefecto } = await import('../types');

  const instruc = { name: '00 - Instrucciones GENÉRICAS.txt', category: 'document', length: 28000 };
  const campana = { name: '00b - Campaña.md', category: 'document', length: 22000 };
  const pegar = { name: 'PEGAR_EN_LAS_INSTRUCCIONES_DEL_PROYECTO.txt', category: 'document', length: 2000 };
  const manual = { name: '2_Manual_del_GM.md', category: 'document', length: 32000 };
  const lore = { name: 'Notas de Ambientación.md', category: 'lore', length: 30000 };

  assert.equal(esArchivoDeInstrucciones(instruc), true);
  assert.equal(esArchivoDeInstrucciones(campana), true);
  assert.equal(esArchivoDeInstrucciones(pegar), true);
  assert.equal(esArchivoDeInstrucciones(manual), true);
  assert.equal(esArchivoDeInstrucciones(lore), false);

  assert.equal(vaDeConsultaPorDefecto(instruc), false);
  assert.equal(vaDeConsultaPorDefecto(campana), false);
  assert.equal(vaDeConsultaPorDefecto(pegar), false);
  assert.equal(vaDeConsultaPorDefecto(manual), false);
  assert.equal(vaDeConsultaPorDefecto(lore), true);
});

test('Story Cubes roller, formatter, manual parser, and roll petition parser work end-to-end', async () => {
  const { rollStoryCubes, formatStoryCubesResult, parseManualStoryCubes } = await import('./storyCubes');
  const { parseRollRequests, stripRollRequests } = await import('./rollRequests');

  const drawn = rollStoryCubes(3);
  assert.equal(drawn.length, 3);
  assert.equal(new Set(drawn.map(d => d.id)).size, 3);

  const formatted = formatStoryCubesResult(drawn, 'qué esconde el capitán');
  assert.match(formatted, /^\[Story Cubes \(3\) — qué esconde el capitán: .+ · .+ · .+\]$/);

  const manual = parseManualStoryCubes('llave, cuervo, puente');
  assert.deepEqual(manual, ['Llave', 'Cuervo', 'Puente']);
  assert.equal(formatStoryCubesResult(manual), '[Story Cubes (3): Llave · Cuervo · Puente]');

  const sample =
    'El cofre cede con un chasquido metálico.\n\n' +
    '🎲 2 Story Cubes — qué hay dentro del cofre';
  const reqs = parseRollRequests(sample);
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].kind, 'story_cubes');
  assert.equal(reqs[0].cubeCount, 2);
  assert.equal(reqs[0].skill, 'qué hay dentro del cofre');
  assert.equal(stripRollRequests(sample), 'El cofre cede con un chasquido metálico.');

  const samplePlainLine = 'Algo se mueve en los muelles.\n\nTira 3 Story Cubes para saber qué pasa mientras tanto.';
  const reqs2 = parseRollRequests(samplePlainLine);
  assert.equal(reqs2.length, 1);
  assert.equal(reqs2[0].kind, 'story_cubes');
  assert.equal(reqs2[0].cubeCount, 3);
  assert.equal(stripRollRequests(samplePlainLine), 'Algo se mueve en los muelles.');

  // Already-rolled Story Cubes results must NOT be stripped as petitions
  const alreadyRolled = '[Story Cubes (3): Llave · Cuervo · Puente]';
  assert.equal(parseRollRequests(alreadyRolled).length, 0);
  assert.equal(stripRollRequests(alreadyRolled), alreadyRolled);
});

test('separate prepaid API key routes cleanly in all 4 modes and tracks estimated spend', async () => {
  const {
    setStoredApiKeys,
    setStoredKeyRotationMode,
    setStoredPrepaidApiKey,
    setStoredPrepaidKeyMode,
    getStoredPrepaidApiKey,
    getStoredPrepaidKeyMode,
    isPrepaidApiKey,
    getRotatedApiKeys,
    hasConfiguredApiKey,
    peekApiKeys
  } = await import('./geminiHelper');
  const {
    leerUsoPrepago,
    registrarUsoPrepago,
    borrarUsoPrepago,
    estimarCosteUsdPrepago
  } = await import('./usageStats');

  store.clear();
  const free1 = 'AIzaSyFreeKeyOne11111111111111111111111';
  const free2 = 'AIzaSyFreeKeyTwo22222222222222222222222';
  const prepaid = 'AIzaSyPrepaidKey99999999999999999999999';

  setStoredApiKeys([free1, free2]);
  setStoredKeyRotationMode('failover_only');
  setStoredPrepaidApiKey(prepaid);
  assert.equal(getStoredPrepaidApiKey(), prepaid);
  assert.equal(isPrepaidApiKey(prepaid), true);
  assert.equal(isPrepaidApiKey(free1), false);

  // Default mode: fallback_only -> free keys first, prepaid strictly last
  assert.equal(getStoredPrepaidKeyMode(), 'fallback_only');
  assert.deepEqual(getRotatedApiKeys().keys, [free1, free2, prepaid]);

  // narrative_only -> prepaid first for story turns, NEVER touched for background when free keys exist
  setStoredPrepaidKeyMode('narrative_only');
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: false }).keys, [prepaid, free1, free2]);
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: true }).keys, [free1, free2]);
  assert.equal(peekApiKeys()[0], prepaid);

  // always_primary -> prepaid first for both story and background
  setStoredPrepaidKeyMode('always_primary');
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: false }).keys, [prepaid, free1, free2]);
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: true }).keys, [prepaid, free1, free2]);

  // off -> prepaid excluded completely
  setStoredPrepaidKeyMode('off');
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: false }).keys, [free1, free2]);
  assert.equal(peekApiKeys().includes(prepaid), false);

  // Only prepaid key configured (no free keys)
  setStoredApiKeys([]);
  assert.equal(hasConfiguredApiKey(), false); // mode is 'off'
  setStoredPrepaidKeyMode('narrative_only');
  assert.equal(hasConfiguredApiKey(), true);
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: true }).keys, [prepaid]);

  // Prepaid usage & cost estimator
  borrarUsoPrepago();
  assert.equal(leerUsoPrepago().llamadas, 0);
  const est = estimarCosteUsdPrepago('gemini-2.5-flash', 100_000, 60_000, 1_000);
  assert.ok(est > 0 && est < 0.05);
  registrarUsoPrepago('gemini-2.5-flash', {
    entrada: 100_000,
    cacheados: 60_000,
    salida: 1_000,
    esTareaDeFondo: false
  });
  const uso = leerUsoPrepago();
  assert.equal(uso.llamadas, 1);
  assert.equal(uso.llamadasNarracion, 1);
  assert.equal(uso.llamadasFondo, 0);
  assert.ok(uso.costeEstimadoUsd > 0);

  borrarUsoPrepago();
  assert.equal(leerUsoPrepago().llamadas, 0);
  store.clear();
});


test('separate prepaid API key routes cleanly in all 4 modes and tracks estimated spend', async () => {
  const {
    setStoredApiKeys,
    setStoredKeyRotationMode,
    setStoredPrepaidApiKey,
    setStoredPrepaidKeyMode,
    getStoredPrepaidApiKey,
    getStoredPrepaidKeyMode,
    isPrepaidApiKey,
    getRotatedApiKeys,
    hasConfiguredApiKey,
    peekApiKeys
  } = await import('./geminiHelper');
  const {
    leerUsoPrepago,
    registrarUsoPrepago,
    borrarUsoPrepago,
    estimarCosteUsdPrepago
  } = await import('./usageStats');

  store.clear();
  const free1 = 'AIzaSyFreeKeyOne11111111111111111111111';
  const free2 = 'AIzaSyFreeKeyTwo22222222222222222222222';
  const prepaid = 'AIzaSyPrepaidKey99999999999999999999999';

  setStoredApiKeys([free1, free2]);
  setStoredKeyRotationMode('failover_only');
  setStoredPrepaidApiKey(prepaid);
  assert.equal(getStoredPrepaidApiKey(), prepaid);
  assert.equal(isPrepaidApiKey(prepaid), true);
  assert.equal(isPrepaidApiKey(free1), false);

  // Default mode: fallback_only -> free keys first, prepaid strictly last
  assert.equal(getStoredPrepaidKeyMode(), 'fallback_only');
  assert.deepEqual(getRotatedApiKeys().keys, [free1, free2, prepaid]);

  // narrative_only -> prepaid first for story turns, NEVER touched for background when free keys exist
  setStoredPrepaidKeyMode('narrative_only');
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: false }).keys, [prepaid, free1, free2]);
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: true }).keys, [free1, free2]);
  assert.equal(peekApiKeys()[0], prepaid);

  // always_primary -> prepaid first for both story and background
  setStoredPrepaidKeyMode('always_primary');
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: false }).keys, [prepaid, free1, free2]);
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: true }).keys, [prepaid, free1, free2]);

  // off -> prepaid excluded completely
  setStoredPrepaidKeyMode('off');
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: false }).keys, [free1, free2]);
  assert.equal(peekApiKeys().includes(prepaid), false);

  // Only prepaid key configured (no free keys)
  setStoredApiKeys([]);
  assert.equal(hasConfiguredApiKey(), false); // mode is 'off'
  setStoredPrepaidKeyMode('narrative_only');
  assert.equal(hasConfiguredApiKey(), true);
  assert.deepEqual(getRotatedApiKeys({ esTareaDeFondo: true }).keys, [prepaid]);

  // Prepaid usage & cost estimator
  borrarUsoPrepago();
  assert.equal(leerUsoPrepago().llamadas, 0);
  const est = estimarCosteUsdPrepago('gemini-2.5-flash', 100_000, 60_000, 1_000);
  assert.ok(est > 0 && est < 0.05);
  registrarUsoPrepago('gemini-2.5-flash', {
    entrada: 100_000,
    cacheados: 60_000,
    salida: 1_000,
    esTareaDeFondo: false
  });
  const uso = leerUsoPrepago();
  assert.equal(uso.llamadas, 1);
  assert.equal(uso.llamadasNarracion, 1);
  assert.equal(uso.llamadasFondo, 0);
  assert.ok(uso.costeEstimadoUsd > 0);

  borrarUsoPrepago();
  assert.equal(leerUsoPrepago().llamadas, 0);
  store.clear();
});




