import React, { useState, useEffect } from 'react';
import {
  AVAILABLE_MODELS,
  AUXILIARY_BACKGROUND_MODELS,
  limitesGratuitos,
  DEFAULT_MODEL_ID,
  DEFAULT_BACKGROUND_MODEL_ID,
  getStoredSafetyLevel,
  setStoredSafetyLevel,
  getStoredThinkingLevel,
  setStoredThinkingLevel,
  getStoredTemperature,
  setStoredTemperature,
  getStoredTopP,
  setStoredTopP,
  getStoredAutoFailover,
  setStoredAutoFailover,
  getStoredAutoNovelize,
  getStoredAutoVincular,
  setStoredAutoNovelize,
  setStoredAutoVincular,
  getStoredAutoBackgroundTasks,
  setStoredAutoBackgroundTasks,
  getStoredBackgroundModel,
  setStoredBackgroundModel,
  getStoredApiKeys,
  setStoredApiKeys,
  getStoredKeyRotationMode,
  setStoredKeyRotationMode,
  KeyRotationMode,
  PrepaidKeyMode,
  getStoredPrepaidApiKey,
  setStoredPrepaidApiKey,
  getStoredPrepaidKeyMode,
  setStoredPrepaidKeyMode,
  SafetyThreshold,
  ThinkingLevelSetting,
  describeApiError,
  cleanApiKey,
  testSingleApiKey,
  testAllApiKeys,
  testKeyAgainstModel,
  ApiKeyDiagnostic,
  HistoryWindowSetting,
  getStoredHistoryWindow,
  setStoredHistoryWindow,
  esGemini4,
  supportsSamplingParams
} from '../utils/geminiHelper';
import {
  ResumenUso,
  borrarUso,
  resumirUso,
  UsoPrepago,
  leerUsoPrepago,
  borrarUsoPrepago
} from '../utils/usageStats';

import {
  Brain,
  Cpu,
  Check,
  Dices,
  Gauge,
  Loader,
  KeyRound,
  Lightbulb,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  X,
  Zap,
  Plus,
  Trash2,
  Layers,
  FileText,
  Upload,
  Download,
  ClipboardList,
  Activity,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  Wallet,
  RotateCcw
} from 'lucide-react';
export interface PromptConfig {
  isOpen: boolean;
  title: string;
  defaultValue: string;
  onConfirm: (val: string) => void;
}

export interface ConfirmConfig {
  isOpen: boolean;
  message: string;
  onConfirm: () => void;
  /**
   * Este diálogo nació para borrar cosas y tenía los botones «Cancelar» y
   * «Eliminar» escritos a fuego. Sirve igual para una decisión que no destruye
   * nada, pero entonces esas palabras asustan sin motivo, así que se pueden
   * cambiar. Y a veces la salida tampoco es «no hacer nada»: al importar una
   * campaña repetida, cancelar significa guardar las dos.
   */
  confirmLabel?: string;
  cancelLabel?: string;
  onCancel?: () => void;
  /** Si es `false`, el botón principal deja de ser rojo de peligro. */
  danger?: boolean;
}

export interface AlertConfig {
  isOpen: boolean;
  title: string;
  message: string;
  actionButton?: {
    label: string;
    onClick: () => void;
  };
}

export const ApiKeyModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  currentKey: string;
  onSaveKey: (key: string) => void;
  currentModel: string;
  onSaveModel: (model: string) => void;
}> = ({ isOpen, onClose, currentKey, onSaveKey, currentModel, onSaveModel }) => {
  const [keyInput, setKeyInput] = useState(currentKey);
  const [selectedModel, setSelectedModel] = useState(currentModel || DEFAULT_MODEL_ID);
  const [selectedBackgroundModel, setSelectedBackgroundModel] = useState(
    getStoredBackgroundModel() || DEFAULT_BACKGROUND_MODEL_ID
  );
  // El gasto medido se lee al abrir el panel: entre medias no cambia.
  const [uso, setUso] = useState<ResumenUso[]>([]);
  /**
   * El gasto de un modelo puede estar repartido en varias entradas —una por
   * configuración, como «con búsqueda»—. Bajo cada modelo se suman todas; el
   * desglose se ve en el cuadro comparativo de abajo, que es donde se compara.
   */
  const usoDe = (id: string) => {
    const partes = uso.filter(u => u.modelo === id || u.modelo.startsWith(`${id} · `));
    if (!partes.length) return undefined;
    const turnos = partes.reduce((a, p) => a + p.turnos, 0);
    const media = (campo: keyof ResumenUso) =>
      Math.round(partes.reduce((a, p) => a + (p[campo] as number) * p.turnos, 0) / turnos);
    return {
      turnos,
      mediaEntrada: media('mediaEntrada'),
      mediaSalida: media('mediaSalida'),
      mediaTotal: media('mediaTotal'),
      porcentajeCache: media('porcentajeCache')
    };
  };
  const [safetyLevel, setSafetyLevel] = useState<SafetyThreshold>(getStoredSafetyLevel());
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevelSetting>(getStoredThinkingLevel());
  const [temperature, setTemperature] = useState<number>(getStoredTemperature());
  const [topP, setTopP] = useState<number>(getStoredTopP());
  const [autoFailover, setAutoFailover] = useState<boolean>(getStoredAutoFailover());
  const [autoNovelize, setAutoNovelize] = useState<boolean>(getStoredAutoNovelize());
  const [autoVincular, setAutoVincular] = useState<boolean>(getStoredAutoVincular());
  const [autoBackgroundTasks, setAutoBackgroundTasks] = useState<boolean>(getStoredAutoBackgroundTasks());
  const [historyWindow, setHistoryWindow] = useState<HistoryWindowSetting>(getStoredHistoryWindow());
  const [keyRotationMode, setKeyRotationMode] = useState<KeyRotationMode>(getStoredKeyRotationMode());
  const [apiKeysList, setApiKeysList] = useState<string[]>(getStoredApiKeys());
  const [prepaidKeyInput, setPrepaidKeyInput] = useState<string>(getStoredPrepaidApiKey());
  const [prepaidKeyMode, setPrepaidKeyMode] = useState<PrepaidKeyMode>(getStoredPrepaidKeyMode());
  const [showPrepaidKey, setShowPrepaidKey] = useState(false);
  const [prepaidDiagnostic, setPrepaidDiagnostic] = useState<ApiKeyDiagnostic | null>(null);
  const [isTestingPrepaidKey, setIsTestingPrepaidKey] = useState(false);
  const [usoPrepago, setUsoPrepago] = useState<UsoPrepago>(() => leerUsoPrepago());
  const [newKeyInput, setNewKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [showBatchBox, setShowBatchBox] = useState(false);
  const [batchRawText, setBatchRawText] = useState('');
  const [batchFeedback, setBatchFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [confirmClearKeys, setConfirmClearKeys] = useState(false);
  const keyFileInputRef = React.useRef<HTMLInputElement>(null);
  const [keyDiagnostics, setKeyDiagnostics] = useState<Record<string, ApiKeyDiagnostic>>({});
  const [isTestingKeys, setIsTestingKeys] = useState(false);
  const [testingSingleKey, setTestingSingleKey] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = useState<'model' | 'sync' | 'safety' | 'thinking' | 'key'>(
    'model'
  );

  const parseKeysFromRawText = (rawText: string): string[] => {
    if (!rawText) return [];
    const foundKeys: string[] = [];

    // 1. Line-by-line / whitespace / comma / semicolon tokens
    const tokens = rawText.split(/[\r\n,;\t\s]+/);
    for (let token of tokens) {
      let clean = cleanApiKey(token);
      if (clean.includes('=')) {
        clean = cleanApiKey(clean.split('=').pop() || '');
      }
      if (clean.length >= 15 && /^[a-zA-Z0-9_.-]+$/.test(clean)) {
        if (!foundKeys.includes(clean)) {
          foundKeys.push(clean);
        }
      }
    }

    // 2. Specific patterns: standard AI Studio (AIzaSy...) and newer/GCP formats (AQ.***)
    const googlePatterns = [
      /AIza[0-9A-Za-z-_]{30,}/g,
      /AQ\.[0-9A-Za-z-_.]+/g
    ];

    for (const pat of googlePatterns) {
      const matches = rawText.match(pat);
      if (matches) {
        for (const m of matches) {
          const cleanM = cleanApiKey(m);
          if (cleanM.length >= 15 && !foundKeys.includes(cleanM)) {
            foundKeys.push(cleanM);
          }
        }
      }
    }

    return foundKeys;
  };

  const handleTestAllKeys = async () => {
    if (apiKeysList.length === 0) return;
    setIsTestingKeys(true);
    try {
      const results = await testAllApiKeys(apiKeysList);
      // Listar modelos lo consigue casi cualquier clave viva. Lo que de verdad
      // importa es si puede NARRAR con el modelo elegido, así que a las que pasan
      // el primer filtro se les pide además una generación mínima: es la única
      // prueba que se parece a lo que hará la app en cada turno.
      const afinadas = await Promise.all(
        results.map(r => (r.status === 'valid' ? testKeyAgainstModel(r.key, selectedModel) : Promise.resolve(r)))
      );
      const map: Record<string, ApiKeyDiagnostic> = {};
      let validCount = 0;
      let invalidCount = 0;
      for (const r of afinadas) {
        map[r.key] = r;
        if (r.status === 'valid') validCount++;
        else if (r.status === 'invalid' || r.status === 'denied') invalidCount++;
      }
      setKeyDiagnostics(map);
      if (invalidCount > 0) {
        setBatchFeedback({
          text: `Diagnóstico completado: ${validCount} ${validCount === 1 ? 'clave válida' : 'claves válidas'}, ${invalidCount} ${invalidCount === 1 ? 'clave no válida/revocada' : 'claves no válidas/revocadas'}. Puedes retirarlas con un clic abajo.`,
          isError: true
        });
      } else {
        setBatchFeedback({
          text: `✓ Diagnóstico completado: las ${validCount} ${validCount === 1 ? 'clave está autorizada y puede narrar' : 'claves están autorizadas y pueden narrar'} con ${selectedModel}.`,
          isError: false
        });
      }
    } catch (err) {
      setBatchFeedback({
        text: `Error al diagnosticar claves: ${describeApiError(err)}`,
        isError: true
      });
    } finally {
      setIsTestingKeys(false);
    }
  };

  const handleTestSingleKey = async (k: string) => {
    setTestingSingleKey(k);
    try {
      const diag = await testSingleApiKey(k);
      const afinado = diag.status === 'valid' ? await testKeyAgainstModel(k, selectedModel) : diag;
      setKeyDiagnostics(prev => ({ ...prev, [k]: afinado }));
    } finally {
      setTestingSingleKey(null);
    }
  };

  const handleRemoveInvalidKeys = () => {
    const filtered = apiKeysList.filter(k => {
      const d = keyDiagnostics[k];
      return !(d && (d.status === 'invalid' || d.status === 'denied'));
    });
    const removedCount = apiKeysList.length - filtered.length;
    setApiKeysList(filtered);
    if (filtered.length > 0) {
      setKeyInput(filtered[0]);
    } else {
      setKeyInput('');
    }
    setBatchFeedback({
      text: `✓ Se ${removedCount === 1 ? 'ha retirado 1 clave inválida' : `han retirado ${removedCount} claves inválidas`} del pool.`,
      isError: false
    });
  };

  const handleImportBatchKeys = (textToImport: string) => {
    const extracted = parseKeysFromRawText(textToImport);
    if (extracted.length === 0) {
      setBatchFeedback({
        text: 'No se detectaron claves de API válidas en el texto. Asegúrate de incluir claves que empiecen por "AIzaSy..." o tengan al menos 20 caracteres.',
        isError: true
      });
      return;
    }

    let addedCount = 0;
    const currentSet = new Set(apiKeysList);
    const updated = [...apiKeysList];

    for (const k of extracted) {
      if (!currentSet.has(k)) {
        currentSet.add(k);
        updated.push(k);
        addedCount++;
      }
    }

    setApiKeysList(updated);
    if (!keyInput.trim() && updated.length > 0) {
      setKeyInput(updated[0]);
    }

    const duplicates = extracted.length - addedCount;
    setBatchFeedback({
      text: `✓ Se ${addedCount === 1 ? 'ha importado 1 clave nueva' : `han importado ${addedCount} claves nuevas`}${
        duplicates > 0 ? ` (${duplicates} ya existían en el pool)` : ''
      }. Total en el pool: ${updated.length}.`,
      isError: false
    });
    setBatchRawText('');
    setShowBatchBox(false);
  };

  const handleKeyFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        handleImportBatchKeys(content);
      }
      if (keyFileInputRef.current) {
        keyFileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      setBatchFeedback({ text: 'Error al leer el archivo seleccionado.', isError: true });
      if (keyFileInputRef.current) {
        keyFileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleExportKeys = () => {
    if (apiKeysList.length === 0) return;
    const content = `# Claves de API Google AI Studio - GM Studio\n# Total: ${apiKeysList.length}\n# Fecha: ${new Date().toLocaleString()}\n\n` + apiKeysList.join('\n') + '\n';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gemini_api_keys_${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleTestPrepaidKey = async () => {
    const clean = cleanApiKey(prepaidKeyInput);
    if (!clean) return;
    setIsTestingPrepaidKey(true);
    setPrepaidDiagnostic(null);
    try {
      let res = await testSingleApiKey(clean);
      if (res.status === 'valid') {
        res = await testKeyAgainstModel(clean, selectedModel || DEFAULT_MODEL_ID);
      }
      setPrepaidDiagnostic(res);
    } finally {
      setIsTestingPrepaidKey(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const storedFree = getStoredApiKeys();
      setKeyInput(storedFree[0] || '');
      setApiKeysList(storedFree);
      setKeyRotationMode(getStoredKeyRotationMode());
      setPrepaidKeyInput(getStoredPrepaidApiKey());
      setPrepaidKeyMode(getStoredPrepaidKeyMode());
      setPrepaidDiagnostic(null);
      setUsoPrepago(leerUsoPrepago());
      setSelectedModel(currentModel || DEFAULT_MODEL_ID);
      setSelectedBackgroundModel(getStoredBackgroundModel() || DEFAULT_BACKGROUND_MODEL_ID);
      setSafetyLevel(getStoredSafetyLevel());
      setThinkingLevel(getStoredThinkingLevel());
      setTemperature(getStoredTemperature());
      setTopP(getStoredTopP());
      setAutoFailover(getStoredAutoFailover());
      setAutoNovelize(getStoredAutoNovelize());
      setAutoVincular(getStoredAutoVincular());
      setAutoBackgroundTasks(getStoredAutoBackgroundTasks());
      setHistoryWindow(getStoredHistoryWindow());
      setUso(resumirUso());
    }
  }, [isOpen, currentKey, currentModel]);

  const handleSave = () => {
    const primaryKey = cleanApiKey(keyInput);
    const prepaidClean = cleanApiKey(prepaidKeyInput);
    let updatedList = [...apiKeysList];
    if (primaryKey && !updatedList.includes(primaryKey)) {
      updatedList = [primaryKey, ...updatedList];
    } else if (!primaryKey) {
      // Si el usuario borró conscientemente el campo de texto
      updatedList = [];
    }
    // Mantener la clave prepago estrictamente separada del pool gratuito
    if (prepaidClean) {
      updatedList = updatedList.filter(k => k !== prepaidClean);
    }
    setStoredApiKeys(updatedList);
    setStoredKeyRotationMode(keyRotationMode);
    setStoredPrepaidApiKey(prepaidClean);
    setStoredPrepaidKeyMode(prepaidKeyMode);
    onSaveKey(updatedList[0] || '');
    onSaveModel(selectedModel);
    setStoredBackgroundModel(selectedBackgroundModel);
    setStoredSafetyLevel(safetyLevel);
    setStoredThinkingLevel(thinkingLevel);
    setStoredTemperature(temperature);
    setStoredTopP(topP);
    setStoredAutoFailover(autoFailover);
    setStoredAutoNovelize(autoNovelize);
    setStoredAutoVincular(autoVincular);
    setStoredAutoBackgroundTasks(autoBackgroundTasks);
    setStoredHistoryWindow(historyWindow);
    setConfirmClearKeys(false);
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 1000);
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
      className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-[fadeIn_0.2s_ease]"
      onClick={e => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-[var(--bg-color)] p-5 md:p-6 rounded-xl shadow-2xl border-2 border-[var(--accent)] w-[640px] max-w-full font-lora max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="flex justify-between items-center pb-3 border-b border-[var(--glass-border)] shrink-0">
          <div>
            <h3 className="font-cinzel text-lg md:text-xl text-[var(--accent)] font-bold m-0 flex items-center gap-2">
              <Settings className="w-4 h-4" /> Configuración del Motor de IA & DM
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] m-0 mt-0.5">
              Control sobre modelos, cuota, respaldo automático, NSFW y pensamiento
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-lg cursor-pointer p-1 rounded hover:bg-black/5"
          >
            <X className="w-4 h-4" />{' '}
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex flex-wrap items-center border-b border-[var(--glass-border)] pt-2 pb-2 gap-1.5 shrink-0">
          {/*
            Cinco nombres largos no caben en 390px: la fila se iba de lado y
            «Filtros & NSFW» quedaba cortado a media palabra, con dos pestañas
            escondidas detrás de un arrastre que no se ve. En el móvil van solo
            los iconos, que caben los cinco de una vez; el nombre vuelve en
            cuanto hay sitio.
          */}
          {[
            { id: 'model', label: 'Modelo', icon: Cpu },
            { id: 'sync', label: 'Rendimiento & Respaldo', icon: Gauge },
            { id: 'safety', label: 'Filtros & NSFW', icon: Shield },
            { id: 'thinking', label: 'Pensamiento & Temp', icon: Brain },
            { id: 'key', label: 'API Keys', icon: KeyRound }
          ].map(tab => {
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSettingsTab(tab.id as any)}
                title={tab.label}
                aria-label={tab.label}
                className={`px-3 py-1.5 rounded-lg font-cinzel text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                  activeSettingsTab === tab.id
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-xs'
                    : 'bg-[color-mix(in_srgb,var(--surface)_40%,transparent)] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]'
                }`}
              >
                <TabIcon className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto py-3 pr-1 space-y-4 text-xs">
          {/* TAB 1: MODEL SELECTION */}
          {activeSettingsTab === 'model' && (
            <div className="space-y-3">
              <div className="bg-emerald-50/90 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 p-2.5 rounded-lg flex items-center gap-2 text-emerald-950 dark:text-emerald-200">
                <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  <strong>Motor Gemini (Google AI Studio):</strong> Optimizado para tu clave de API (<strong>250.000 tokens/min</strong> · ventana de <strong>1M de contexto</strong> · hasta <strong>500 peticiones/día</strong> en Flash Lite, con documentos largos por consulta y disparadores).
                </span>
              </div>

              <label className="font-cinzel font-bold text-[var(--text-primary)] block">
                Selecciona el Modelo de Narración Principal:
              </label>

              <div className="flex flex-col gap-2 max-h-84 md:max-h-96 overflow-y-auto pr-1">
                {AVAILABLE_MODELS.map(m => {
                  const isSelected = selectedModel === m.id;
                  return (
                    <div
                      key={m.id}
                      onClick={() => setSelectedModel(m.id)}
                      className={`p-3 rounded-lg border cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--glass)] shadow-xs'
                          : 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]'
                      }`}
                    >
                      <div className="flex justify-between items-center mb-1 gap-2">
                        <span className="font-cinzel font-bold text-xs md:text-sm text-[var(--accent)] flex items-center gap-2">
                          <input
                            type="radio"
                            name="gemini_model"
                            checked={isSelected}
                            onChange={() => setSelectedModel(m.id)}
                            className="accent-[var(--accent)]"
                          />
                          {m.name}
                        </span>
                        <span className="text-[11px] font-cinzel font-semibold text-[var(--text-secondary)] shrink-0">
                          {m.badge}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] pl-5 m-0 leading-relaxed">
                        {m.desc}
                      </p>
                      {(() => {
                        const u = usoDe(m.id);
                        if (!u) return null;
                        return (
                          <p className="text-[11px] pl-5 m-0 mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[var(--accent)] font-cinzel tabular-nums">
                            <span className="flex items-center gap-1">
                              <Gauge className="w-3 h-3" />
                              {u.mediaTotal.toLocaleString('es-ES')} tokens por turno
                            </span>
                            <span className="text-[var(--text-secondary)] font-lora">
                              {u.mediaEntrada.toLocaleString('es-ES')} de entrada ·{' '}
                              {u.mediaSalida.toLocaleString('es-ES')} de respuesta
                            </span>
                            <span className="text-[var(--text-secondary)] font-lora">
                              {u.turnos} {u.turnos === 1 ? 'turno' : 'turnos'} medidos
                            </span>
                            {u.porcentajeCache > 0 && (
                              <span className="text-emerald-700 font-lora">
                                {u.porcentajeCache}% servido de caché
                              </span>
                            )}
                          </p>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>

              {uso.length > 0 && (
                <div className="bg-[var(--glass)] p-2.5 rounded-lg border border-[var(--glass-border)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-cinzel font-bold text-[11px] text-[var(--text-primary)] flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5" /> Lo que gasta cada modelo en TU campaña
                    </span>
                    <button
                      onClick={() => {
                        borrarUso();
                        setUso([]);
                      }}
                      className="text-[10px] font-cinzel text-[var(--text-secondary)] hover:text-red-500 underline cursor-pointer"
                    >
                      Empezar la cuenta de cero
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] m-0">
                    Son los tokens que ha cobrado Google de verdad en cada turno, no una estimación. La
                    entrada es todo lo que se le manda —directivas, documentos, memoria, escena—; la respuesta
                    es lo que escribe. Cambiar de modelo no cambia la entrada, así que las diferencias que
                    veas están en lo largo que escribe cada uno.
                  </p>
                  <div className="flex flex-col gap-1">
                    {uso.map(u => (
                      <div
                        key={u.modelo}
                        className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] border-b border-[var(--glass-border)] last:border-0 pb-1 last:pb-0"
                      >
                        <span className="font-mono">{u.modelo}</span>
                        <span className="text-[var(--text-secondary)]">
                          <strong className="text-[var(--accent)]">
                            {u.mediaTotal.toLocaleString('es-ES')}
                          </strong>{' '}
                          por turno · {u.turnos} {u.turnos === 1 ? 'turno' : 'turnos'}
                          {u.porcentajeCache > 0 ? ` · ${u.porcentajeCache}% de caché` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: RENDIMIENTO Y RESPALDO */}
          {activeSettingsTab === 'sync' && (
            <div className="space-y-4">
              <div className="bg-emerald-50/90 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 p-3 rounded-lg flex items-start gap-2.5 text-emerald-950 dark:text-emerald-200">
                <Brain className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-cinzel font-bold text-xs">
                    Memoria del Proyecto Persistente (Estilo Claude Projects)
                  </div>
                  <p className="text-[11px] text-emerald-900 dark:text-emerald-300 m-0 leading-relaxed">
                    La memoria y el estado de la campaña (fichas, PNJs, lugares, tramas, notas y resúmenes) son gestionados 100% manualmente por el usuario. No hay procesos opacos de IA que sobrescriban o saturen los modelos. Todo se guarda de forma limpia e instantánea en el proyecto.
                  </p>
                </div>
              </div>

              <div className="bg-[var(--glass)] p-3 rounded-lg border border-[var(--glass-border)] space-y-2">
                <div className="font-cinzel font-bold text-xs text-[var(--text-primary)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" /> Control Total & Cero Saturación
                </div>
                <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
                  El Narrador lee el estado de la memoria y la ficha de personaje en cada turno para mantener coherencia absoluta, mientras tú conservas el control editorial pleno de cada dato.
                </p>
              </div>

              {/* Modelo de Segundo Plano (Background Model) */}
              <div className="pt-3 border-t border-[var(--glass-border)] space-y-2">
                <label className="font-cinzel font-bold text-[var(--text-primary)] block">
                  Modelo de Respaldo y Tareas Auxiliares (Memoria y Chat con el GM):
                </label>
                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  Usado para actualizar los 3 documentos de Memoria (Cuaderno del GM, Ficha viva y Bitácora) al cerrar capítulo, responder en «Habla con el GM» y servir de respaldo rápido.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {AUXILIARY_BACKGROUND_MODELS.map(bgm => {
                    const isBgSelected = selectedBackgroundModel === bgm.id;
                    const cupo = limitesGratuitos(bgm.id);
                    return (
                      <div
                        key={bgm.id}
                        onClick={() => setSelectedBackgroundModel(bgm.id)}
                        className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                          isBgSelected
                            ? 'border-[var(--accent)] bg-[var(--glass)] shadow-xs ring-1 ring-[var(--accent)]'
                            : 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]'
                        }`}
                      >
                        <div className="font-cinzel font-bold text-xs text-[var(--accent)] flex items-center gap-1.5">
                          <input
                            type="radio"
                            name="bg_model"
                            checked={isBgSelected}
                            onChange={() => setSelectedBackgroundModel(bgm.id)}
                            className="accent-[var(--accent)]"
                          />
                          {bgm.name}
                          <span className="ml-auto shrink-0 font-mono tabular-nums text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                            {cupo.rpd.toLocaleString('es-ES')}/día
                          </span>
                        </div>
                        <p className="text-[10px] text-[var(--text-secondary)] pl-4 m-0 mt-0.5">
                          {bgm.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Auto-Failover against Google Server Overloads */}
              <div className="pt-3 border-t border-[var(--glass-border)]">
                <div className="bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-lg flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <label
                      onClick={() => setAutoFailover(!autoFailover)}
                      className="font-cinzel font-bold text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Respaldo Automático ante Saturación (Auto-Failover)
                    </label>
                    <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                      Si los servidores de Google dan error de saturación o límite de tasa (429/503), conmuta instantáneamente al siguiente modelo de respaldo (incluyendo <strong>Gemini 3.5 Flash Lite</strong>) para que la partida nunca se corte.
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
                    <input
                      type="checkbox"
                      checked={autoFailover}
                      onChange={e => setAutoFailover(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-stone-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>
              </div>




              {/* Ventana de Historial de Chat / Control de Tokens */}
              <div className="pt-3 border-t border-[var(--glass-border)]">
                <div className="bg-[var(--bg-secondary)] border border-[var(--glass-border)] p-3 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-cinzel font-bold text-xs text-[var(--text-primary)] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Ventana de Historial de Chat (Control de Contexto)
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      Tope 250k TPM
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                    Limita cuántos mensajes del capítulo activo viajan en cada turno para mantener respuestas ágiles dentro de los <strong>250.000 tokens/minuto</strong> de Gemini en capa gratuita sin perder el ancla de inicio de escena.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                    {[
                      { id: '10', label: '10 turnos', desc: 'Ahorro · Rápido' },
                      { id: '20', label: '20 turnos (Óptimo)', desc: 'Equilibrio · Ancla' },
                      { id: '30', label: '30 turnos', desc: 'Escenas largas' },
                      { id: 'all', label: 'Todo el capítulo', desc: 'Sin recorte' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHistoryWindow(opt.id as HistoryWindowSetting)}
                        className={`p-2 rounded-md text-left transition-all cursor-pointer border ${
                          historyWindow === opt.id
                            ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                            : 'bg-[var(--bg-primary)] border-[var(--glass-border)] text-[var(--text-primary)] hover:border-[var(--accent)]/40'
                        }`}
                      >
                        <div className="text-xs font-cinzel font-bold leading-tight">{opt.label}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-[var(--text-secondary)] italic m-0 pt-0.5">
                    * Los compendios grandes van «De consulta» por disparadores (hasta 8k car. por turno) para ahorrar cuota y mantener el foco narrativo.
                  </p>
                </div>
              </div>
            </div>
          )}
          {activeSettingsTab === 'safety' && (
            <div className="space-y-4">
              <div className="bg-amber-50/90 border border-amber-300 p-3 rounded-lg text-amber-950 flex flex-col gap-1">
                <div className="flex items-center gap-2 font-cinzel font-bold text-xs">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Modo Rol Adulto / 18+ & Dark Fantasy (Sin Censura)</span>
                </div>
                <p className="text-[11px] text-amber-900 m-0 leading-relaxed">
                  Para campañas con combate crudo y realista (heridas, desmembramientos, tácticas letales),
                  intriga política oscura y escenas de romance/intimidad madura al estilo de las novelas de
                  fantasía, selecciona <strong>"Desactivados (BLOCK_NONE)"</strong>.
                </p>
              </div>

              <div className="space-y-2">
                <label className="font-cinzel font-bold text-[var(--text-primary)] block">
                  <Shield className="w-3.5 h-3.5" /> Nivel de Filtros de Seguridad (Safety Threshold):
                </label>

                {[
                  {
                    id: 'BLOCK_NONE',
                    title: 'Desactivados (BLOCK_NONE) • Recomendado para Rol Adulto',
                    badge: 'Sin Censura',
                    badgeColor: 'bg-red-700',
                    desc: 'Desactiva completamente los filtros de acoso, violencia, odio y contenido sexual en la API. Ideal para partidas maduras, romance y combate visceral.'
                  },
                  {
                    id: 'BLOCK_ONLY_HIGH',
                    title: 'Permisivo (BLOCK_ONLY_HIGH)',
                    badge: 'Permisivo',
                    badgeColor: 'bg-amber-600',
                    desc: 'Bloquea únicamente contenido de extrema gravedad. Permite la gran mayoría de situaciones narrativas oscuras y complejas.'
                  },
                  {
                    id: 'BLOCK_MEDIUM_AND_ABOVE',
                    title: 'Moderado (BLOCK_MEDIUM_AND_ABOVE)',
                    badge: 'Standard',
                    badgeColor: 'bg-blue-600',
                    desc: 'Filtros estándar por defecto de Google AI Studio.'
                  },
                  {
                    id: 'BLOCK_LOW_AND_ABOVE',
                    title: 'Estricto (BLOCK_LOW_AND_ABOVE)',
                    badge: 'Máxima Moderación',
                    badgeColor: 'bg-gray-600',
                    desc: 'Máxima protección y bloqueo preventivo de cualquier alusión a violencia o contenido sensible.'
                  }
                ].map(item => {
                  const isSelected = safetyLevel === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSafetyLevel(item.id as SafetyThreshold)}
                      className={`p-3 rounded-lg border cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--glass)] shadow-xs ring-1 ring-[var(--accent)]'
                          : 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]'
                      }`}
                    >
                      <div className="flex justify-between items-center mb-1">
                        <span className="font-cinzel font-bold text-xs text-[var(--accent)] flex items-center gap-2">
                          <input
                            type="radio"
                            name="safety_level"
                            checked={isSelected}
                            onChange={() => setSafetyLevel(item.id as SafetyThreshold)}
                            className="accent-[var(--accent)]"
                          />
                          {item.title}
                        </span>
                        <span
                          className={`text-[10px] font-cinzel font-semibold px-2 py-0.5 rounded-full text-white ${item.badgeColor}`}
                        >
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] pl-5 m-0 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--glass)] p-2.5 rounded border border-[var(--glass-border)]">
                ℹ️ Esta configuración se aplica a las cuatro categorías activas de Gemini: <em>Hate Speech</em>,{' '}
                <em>Sexually Explicit</em>, <em>Dangerous Content</em> y <em>Harassment</em>.
              </div>
            </div>
          )}

          {/* TAB 3: THINKING LEVEL & TEMPERATURE */}
          {activeSettingsTab === 'thinking' && (
            <div className="space-y-4">
              {/* Thinking Level Section */}
              <div className="space-y-2">
                <label className="font-cinzel font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5" /> Nivel de Pensamiento / Razonamiento (Thinking Level):
                </label>
                <p className="text-[11px] text-[var(--text-secondary)] m-0">
                  Controla la profundidad deductiva en los modelos Gemini 4 y Gemini 3 para planificar tácticas de PNJs,
                  deducir misterios y mantener la coherencia cronológica de la campaña.
                </p>

                {[
                  {
                    id: 'LOW',
                    title: '⚡ Razonamiento Rápido (LOW) · Recomendado Ágil',
                    desc: 'Latencia mínima y arranque muy rápido en diálogos y combates. Compatible con Gemini 4 y Flash Lite.'
                  },
                  {
                    id: 'MEDIUM',
                    title: 'Equilibrado (MEDIUM)',
                    desc: 'Buen balance entre profundidad narrativa, memoria de detalles y velocidad de respuesta.'
                  },
                  {
                    id: 'HIGH',
                    title: 'Pensamiento Profundo (HIGH)',
                    desc: 'Análisis exhaustivo de lore, intriga, tácticas de combate y consecuencias antes de escribir.'
                  },
                  {
                    id: 'XHIGH',
                    title: 'Razonamiento Máximo (XHIGH · Gemini 4 Hydrogen / Neon)',
                    desc: 'Máxima profundidad para escenas complejas con múltiples documentos; en otros modelos ajusta automáticamente a HIGH.'
                  },
                  {
                    id: 'AUTO',
                    title: 'Automático (Dinámico)',
                    desc: 'El modelo decide automáticamente la cantidad de razonamiento según la complejidad del turno.'
                  }
                ].map(th => {
                  const isSelected = thinkingLevel === th.id;
                  return (
                    <div
                      key={th.id}
                      onClick={() => setThinkingLevel(th.id as ThinkingLevelSetting)}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--glass)] shadow-xs ring-1 ring-[var(--accent)]'
                          : 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="thinking_level"
                          checked={isSelected}
                          onChange={() => setThinkingLevel(th.id as ThinkingLevelSetting)}
                          className="accent-[var(--accent)]"
                        />
                        <span className="font-cinzel font-bold text-xs text-[var(--accent)]">{th.title}</span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] pl-5 m-0 mt-0.5 leading-relaxed">
                        {th.desc}
                      </p>
                    </div>
                  );
                })}
              </div>

              {esGemini4(selectedModel) && (
                <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--glass)] p-2.5 rounded-lg border border-[var(--glass-border)]">
                  ℹ️ <strong>{selectedModel}</strong> gestiona automáticamente temperatura y Top-P; los deslizadores de
                  abajo solo se envían cuando usas modelos compatibles como Flash Lite.
                </div>
              )}

              {/* Temperature / Creativity Section */}
              <div
                className={`pt-3 border-t border-[var(--glass-border)] space-y-2 ${
                  !supportsSamplingParams(selectedModel) ? 'opacity-55' : ''
                }`}
              >
                <div className="flex justify-between items-center">
                  <label className="font-cinzel font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Dices className="w-3.5 h-3.5" /> Temperatura / Creatividad Narrativa:
                  </label>
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[var(--accent)] text-[var(--on-accent)]">
                    {temperature.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.2"
                  max="1.5"
                  step="0.05"
                  disabled={!supportsSamplingParams(selectedModel)}
                  value={temperature}
                  onChange={e => setTemperature(parseFloat(e.target.value))}
                  className="w-full accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed"
                />
                <div className="flex justify-between text-[10px] text-[var(--text-secondary)] font-cinzel">
                  <span>0.2 (Rígido/Técnico)</span>
                  <span className="font-bold text-[var(--accent)]">0.70 – 0.85 (Rol Óptimo)</span>
                  <span>1.5 (Impredecible)</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  Valores entre <strong>0.70 y 0.85</strong> ofrecen el equilibrio idóneo para partidas de rol: riqueza y variedad descriptiva sin perder coherencia con el lore.
                </p>
              </div>

              {/* Top-P Section */}
              <div
                className={`pt-3 border-t border-[var(--glass-border)] space-y-2 ${
                  !supportsSamplingParams(selectedModel) ? 'opacity-55' : ''
                }`}
              >
                <div className="flex justify-between items-center">
                  <label className="font-cinzel font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5" /> Top-P (Nucleus Sampling):
                  </label>
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[var(--accent)] text-[var(--on-accent)]">
                    {topP.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  disabled={!supportsSamplingParams(selectedModel)}
                  value={topP}
                  onChange={e => setTopP(parseFloat(e.target.value))}
                  className="w-full accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed"
                />
                <div className="flex justify-between text-[10px] text-[var(--text-secondary)] font-cinzel">
                  <span>0.1 (Vocabulario Estrecho)</span>
                  <span className="font-bold text-[var(--accent)]">0.95 (Recomendado)</span>
                  <span>1.0 (Sin Filtrado)</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  Configurado en <strong>0.95</strong> para permitir un léxico amplio, metáforas evocadoras y riqueza narrativa sin derivar en incoherencias.
                </p>
              </div>
            </div>
          )}

          {/* TAB 4: API KEY & KEY POOL */}
          {activeSettingsTab === 'key' && (
            <div className="space-y-4">
              {/* Clave Principal */}
              <div className="space-y-1.5">
                <label className="font-cinzel font-bold text-[var(--text-primary)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" /> Clave de API Principal (Google AI Studio)
                  </span>
                  {apiKeysList.length > 1 && (
                    <span className="text-[10px] font-mono bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-700">
                      Pool activo: {apiKeysList.length} claves
                    </span>
                  )}
                </label>

                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    placeholder="AIzaSy..."
                    value={keyInput}
                    onChange={e => setKeyInput(e.target.value)}
                    className="w-full bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] border border-[var(--user-border)] p-2.5 pr-20 rounded font-mono text-sm outline-none focus:border-[var(--accent)] focus:bg-[var(--surface)] shadow-inner"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    {keyInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setKeyInput('');
                          setApiKeysList([]);
                        }}
                        className="text-xs font-mono text-stone-400 hover:text-red-500 cursor-pointer px-1.5 py-0.5 rounded bg-black/5"
                        title="Borrar clave por completo"
                      >
                        Borrar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowKey(!showKey)}
                      className="text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer px-1.5 py-0.5 rounded bg-black/5"
                      title={showKey ? 'Ocultar' : 'Mostrar'}
                    >
                      {showKey ? 'Ocultar' : 'Ver'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Clave API Prepago / De Pago (aparte del pool gratuito) */}
              <div className="rounded-lg border border-amber-700/40 dark:border-amber-500/40 bg-[color-mix(in_srgb,var(--surface)_88%,rgba(189,131,57,0.08))] p-3.5 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label
                    htmlFor="prepaid-api-key-input"
                    className="font-cinzel font-bold text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5"
                  >
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    Clave API Prepago / De Pago (aparte del pool gratuito)
                  </label>
                  {prepaidKeyInput.trim() && (
                    <span
                      className={`text-[10px] font-cinzel font-bold px-2 py-0.5 rounded border ${
                        prepaidKeyMode === 'off'
                          ? 'border-[var(--user-border)] text-[var(--text-secondary)] bg-[var(--surface)]'
                          : 'border-amber-700/40 dark:border-amber-500/40 text-amber-800 dark:text-amber-200 bg-amber-500/15'
                      }`}
                    >
                      {prepaidKeyMode === 'off'
                        ? 'En pausa'
                        : prepaidKeyMode === 'fallback_only'
                        ? 'Solo respaldo'
                        : prepaidKeyMode === 'narrative_only'
                        ? 'Solo narrar'
                        : 'Principal'}
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  Guarda aquí tu clave con saldo prepago <strong>separada</strong> de las gratuitas para probar si te compensa el gasto sin que la rotación del pool queme tu crédito.
                </p>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <input
                      id="prepaid-api-key-input"
                      type={showPrepaidKey ? 'text' : 'password'}
                      placeholder="AIzaSy... (clave de proyecto con facturación / prepago)"
                      value={prepaidKeyInput}
                      onChange={e => {
                        setPrepaidKeyInput(e.target.value);
                        setPrepaidDiagnostic(null);
                      }}
                      className="w-full bg-[var(--surface)] border border-[var(--user-border)] p-2.5 pr-24 rounded font-mono text-xs sm:text-sm outline-none focus:border-amber-700 dark:focus:border-amber-400 shadow-inner"
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {prepaidKeyInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setPrepaidKeyInput('');
                            setPrepaidDiagnostic(null);
                          }}
                          className="text-[11px] font-mono text-stone-400 hover:text-red-500 cursor-pointer px-1.5 py-0.5 rounded bg-black/5"
                          title="Quitar clave prepago"
                        >
                          Borrar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowPrepaidKey(v => !v)}
                        className="text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer px-1.5 py-0.5 rounded bg-black/5"
                        title={showPrepaidKey ? 'Ocultar clave prepago' : 'Mostrar clave prepago'}
                      >
                        {showPrepaidKey ? 'Ocultar' : 'Ver'}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestPrepaidKey}
                    disabled={!prepaidKeyInput.trim() || isTestingPrepaidKey}
                    className="px-3 py-2 rounded border border-amber-700/45 dark:border-amber-500/45 bg-[var(--surface)] hover:bg-amber-500/10 text-amber-800 dark:text-amber-300 font-cinzel font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0 transition-colors"
                    title="Comprobar validez de la clave prepago"
                  >
                    {isTestingPrepaidKey ? (
                      <Loader className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Activity className="w-3.5 h-3.5" />
                    )}
                    {isTestingPrepaidKey ? 'Probando…' : 'Probar'}
                  </button>
                </div>

                {prepaidDiagnostic && (
                  <div
                    className={`text-xs px-2.5 py-1.5 rounded border flex items-center gap-2 ${
                      prepaidDiagnostic.status === 'valid'
                        ? 'border-emerald-400/50 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                        : 'border-red-400/50 bg-red-50/70 dark:bg-red-950/40 text-red-800 dark:text-red-200'
                    }`}
                  >
                    {prepaidDiagnostic.status === 'valid' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {prepaidDiagnostic.status === 'valid'
                        ? 'Clave prepago válida y lista para narrar.'
                        : prepaidDiagnostic.message || 'No se pudo validar la clave prepago.'}
                    </span>
                  </div>
                )}

                {/* Modos de uso de la clave prepago */}
                <div className="space-y-1.5 pt-1">
                  <div className="font-cinzel font-bold text-[11px] text-[var(--text-primary)]">
                    Cuándo usar la clave prepago:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {(
                      [
                        {
                          id: 'fallback_only',
                          title: 'Solo de respaldo',
                          desc: 'Agota primero tus claves gratuitas; solo usa saldo si todas dan 429.'
                        },
                        {
                          id: 'narrative_only',
                          title: 'Solo para narrar',
                          desc: 'Paga solo tus turnos de historia; las tareas de fondo siguen gratis.'
                        },
                        {
                          id: 'always_primary',
                          title: 'Siempre principal',
                          desc: 'Usa el saldo prepago para todo, con las gratuitas de respaldo.'
                        },
                        {
                          id: 'off',
                          title: 'Desactivada',
                          desc: 'Guardada aparte sin gastar saldo hasta que la actives.'
                        }
                      ] as const
                    ).map(opt => {
                      const active = prepaidKeyMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPrepaidKeyMode(opt.id)}
                          aria-pressed={active}
                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-amber-700 dark:border-amber-400 bg-amber-500/12 ring-1 ring-amber-700/35 dark:ring-amber-400/35'
                              : 'border-[var(--glass-border)] bg-[var(--surface)] hover:border-amber-700/40'
                          }`}
                        >
                          <div className="font-cinzel font-bold text-[11px] text-[var(--text-primary)] flex items-center justify-between gap-1">
                            <span>{opt.title}</span>
                            {active && <Check className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />}
                          </div>
                          <p className="text-[10px] text-[var(--text-secondary)] mt-0.5 leading-snug m-0">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Medidor orientativo de gasto prepago */}
                {(prepaidKeyInput.trim() || usoPrepago.llamadas > 0) && (
                  <div className="pt-2 border-t border-amber-700/20 dark:border-amber-500/20 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-cinzel font-bold text-[11px] text-amber-800 dark:text-amber-300">
                        Consumo registrado en clave prepago
                      </span>
                      {usoPrepago.llamadas > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            borrarUsoPrepago();
                            setUsoPrepago(leerUsoPrepago());
                          }}
                          className="text-[10px] font-cinzel text-[var(--text-secondary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer"
                          title="Poner el contador de gasto prepago a cero"
                        >
                          <RotateCcw className="w-3 h-3" /> Reiniciar medidor
                        </button>
                      )}
                    </div>
                    {usoPrepago.llamadas === 0 ? (
                      <p className="text-[11px] text-[var(--text-secondary)] m-0">
                        Aún no se ha consumido ningún turno con la clave prepago. Aquí verás las llamadas, tokens y el coste estimado en USD en cuanto la uses.
                      </p>
                    ) : (
                      <div className="grid grid-cols-3 gap-2 text-center bg-[var(--surface)] border border-[var(--glass-border)] rounded-lg p-2">
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Llamadas</div>
                          <div className="font-cinzel font-bold text-xs text-[var(--text-primary)]">
                            {usoPrepago.llamadas}
                          </div>
                          <div className="text-[9px] text-[var(--text-secondary)]">
                            {usoPrepago.llamadasNarracion} narr. · {usoPrepago.llamadasFondo} fondo
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Tokens</div>
                          <div className="font-cinzel font-bold text-xs text-[var(--text-primary)]">
                            {Math.round((usoPrepago.entrada + usoPrepago.salida) / 1000).toLocaleString('es-ES')}k
                          </div>
                          <div className="text-[9px] text-[var(--text-secondary)]">
                            {usoPrepago.entrada > 0
                              ? `${Math.round((usoPrepago.cacheados / usoPrepago.entrada) * 100)}% caché`
                              : '0% caché'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-secondary)]">Coste est.</div>
                          <div className="font-cinzel font-bold text-xs text-amber-800 dark:text-amber-300">
                            ${usoPrepago.costeEstimadoUsd.toFixed(4)}
                          </div>
                          <div className="text-[9px] text-[var(--text-secondary)]">
                            ~${(usoPrepago.costeEstimadoUsd / Math.max(1, usoPrepago.llamadas)).toFixed(4)}/llamada
                          </div>
                        </div>
                      </div>
                    )}
                    <p className="text-[10px] text-[var(--text-secondary)] m-0 opacity-80">
                      Estimación orientativa según tarifas estándar de Gemini API; el cargo real figura en tu cuenta de Google Cloud Billing.
                    </p>
                  </div>
                )}
              </div>

              {/* Pool de Claves de Respaldo / Rotación */}
              <div className="bg-[var(--glass)] p-3.5 rounded-lg border border-[var(--glass-border)] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5 font-cinzel font-bold text-xs text-[var(--accent)]">
                    <Layers className="w-3.5 h-3.5" /> Pool de Claves (Rotación Automática Anti-Límite de Cuota)
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] text-[var(--accent)]">
                      {apiKeysList.length} {apiKeysList.length === 1 ? 'clave configurada' : 'claves configuradas'}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-[var(--text-secondary)] m-0 leading-relaxed">
                  Si añades varias claves de Google AI Studio, la app <strong>saltará automáticamente a la siguiente clave</strong> si la actual alcanza el límite de cuota (429 / Resource Exhausted) o rotará entre ellas de forma equitativa.
                </p>

                {/* Feedback banner */}
                {batchFeedback && (
                  <div
                    className={`p-2.5 rounded-lg text-xs flex items-center justify-between gap-2 animate-[fadeIn_0.2s_ease] ${
                      batchFeedback.isError
                        ? 'bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                        : 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    }`}
                  >
                    <span className="flex-1 font-semibold">{batchFeedback.text}</span>
                    <button
                      type="button"
                      onClick={() => setBatchFeedback(null)}
                      className="text-xs cursor-pointer p-0.5 hover:opacity-70"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Barra de Acciones Rápidas (Importar TXT / Pegar Varias / Diagnosticar / Exportar / Vaciar) */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {/* Hidden file input */}
                  <input
                    type="file"
                    ref={keyFileInputRef}
                    onChange={handleKeyFileSelected}
                    accept=".txt,.json,.csv,.env,text/plain"
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => keyFileInputRef.current?.click()}
                    className="px-2.5 py-1.5 bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] hover:bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--user-border)] rounded font-cinzel font-semibold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer hover:border-[var(--accent)]"
                    title="Importar claves desde un archivo .txt, .env o .json"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--accent)]" /> Importar TXT
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowBatchBox(!showBatchBox);
                      setBatchFeedback(null);
                    }}
                    className={`px-2.5 py-1.5 rounded font-cinzel font-semibold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
                      showBatchBox
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] hover:bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--user-border)] hover:border-[var(--accent)]'
                    }`}
                    title="Pegar una lista de múltiples claves a la vez"
                  >
                    <ClipboardList className="w-3.5 h-3.5" /> Pegar Varias
                  </button>

                  {apiKeysList.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleTestAllKeys}
                        disabled={isTestingKeys}
                        className="px-2.5 py-1.5 bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] hover:bg-[var(--surface)] text-[var(--accent)] border border-[var(--accent)]/40 rounded font-cinzel font-semibold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer hover:border-[var(--accent)] disabled:opacity-50"
                        title="Verificar validez y estado de todas las claves con Google AI Studio"
                      >
                        {isTestingKeys ? (
                          <Loader className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Activity className="w-3.5 h-3.5" />
                        )}
                        {isTestingKeys ? 'Comprobando…' : 'Diagnosticar'}
                      </button>

                      <button
                        type="button"
                        onClick={handleExportKeys}
                        className="px-2.5 py-1.5 bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] hover:bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--user-border)] rounded font-cinzel font-semibold text-xs flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                        title="Descargar copia de respaldo en formato .txt"
                      >
                        <Download className="w-3.5 h-3.5" /> Exportar
                      </button>

                      {confirmClearKeys ? (
                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            onClick={() => {
                              setApiKeysList([]);
                              setKeyInput('');
                              setKeyDiagnostics({});
                              setConfirmClearKeys(false);
                              setBatchFeedback({ text: 'Pool de claves vaciado.', isError: false });
                            }}
                            className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-cinzel font-bold text-[11px] cursor-pointer"
                          >
                            Confirmar vaciado
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearKeys(false)}
                            className="px-2 py-1 border border-[var(--user-border)] text-[var(--text-secondary)] rounded font-cinzel text-[11px] cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearKeys(true)}
                          className="px-2 py-1.5 text-stone-400 hover:text-red-500 rounded font-cinzel text-xs flex items-center gap-1 transition-all cursor-pointer ml-auto"
                          title="Vaciar todo el pool"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Vaciar
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Banner de alerta si hay claves inválidas diagnosticadas */}
                {apiKeysList.some(k => keyDiagnostics[k]?.status === 'invalid' || keyDiagnostics[k]?.status === 'denied') && (
                  <div className="bg-red-50/90 dark:bg-red-950/70 border border-red-300 dark:border-red-800 p-2.5 rounded-lg flex items-center justify-between gap-2 text-red-900 dark:text-red-200 animate-[fadeIn_0.2s_ease]">
                    <div className="flex items-center gap-2 text-xs">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>
                        Se detectaron claves inválidas o revocadas que provocan errores 400/403.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveInvalidKeys}
                      className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-cinzel font-bold text-[11px] cursor-pointer shrink-0 transition-colors"
                    >
                      Retirar Inválidas
                    </button>
                  </div>
                )}

                {/* Panel desplegable para Pegar Varias Claves a la vez */}
                {showBatchBox && (
                  <div className="bg-[color-mix(in_srgb,var(--surface)_95%,transparent)] p-3 rounded-lg border-2 border-[var(--accent)]/40 space-y-2 animate-[fadeIn_0.15s_ease]">
                    <div className="flex items-center justify-between">
                      <label className="font-cinzel font-bold text-xs text-[var(--accent)] flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" /> Pega aquí tus claves de API (separadas por saltos de línea, comas o espacios):
                      </label>
                      {batchRawText.trim() && (
                        <span className="text-[11px] font-mono text-[var(--accent)] font-semibold">
                          {parseKeysFromRawText(batchRawText).length} detectadas
                        </span>
                      )}
                    </div>

                    <textarea
                      rows={4}
                      value={batchRawText}
                      onChange={e => setBatchRawText(e.target.value)}
                      placeholder={`AIzaSyA1234567890abcdef...\nAIzaSyB0987654321fedcba...\nAIzaSyC1122334455aabbcc...`}
                      className="w-full bg-[var(--surface)] border border-[var(--user-border)] p-2 rounded font-mono text-xs outline-none focus:border-[var(--accent)] shadow-inner text-[var(--text-primary)] leading-relaxed resize-y"
                    />

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        * Admite formato .env, JSON o texto plano pegado directamente de Google AI Studio.
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowBatchBox(false);
                            setBatchRawText('');
                          }}
                          className="px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleImportBatchKeys(batchRawText)}
                          disabled={!batchRawText.trim()}
                          className="px-3.5 py-1.5 bg-[var(--accent)] text-[var(--on-accent)] rounded font-cinzel font-bold text-xs hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer shadow-xs flex items-center gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" /> Añadir al Pool ({parseKeysFromRawText(batchRawText).length || 0})
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Input para añadir una clave individual */}
                <div className="flex gap-2">
                  <input
                    type="password"
                    placeholder="O añade una clave suelta (AIzaSy...)"
                    value={newKeyInput}
                    onChange={e => setNewKeyInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && newKeyInput.trim()) {
                        e.preventDefault();
                        const val = cleanApiKey(newKeyInput);
                        if (val && !apiKeysList.includes(val)) {
                          const updated = [...apiKeysList, val];
                          setApiKeysList(updated);
                          setNewKeyInput('');
                          if (!keyInput.trim()) setKeyInput(val);
                        }
                      }
                    }}
                    className="flex-1 bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] border border-[var(--user-border)] px-2.5 py-1.5 rounded font-mono text-xs outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = cleanApiKey(newKeyInput);
                      if (val && !apiKeysList.includes(val)) {
                        const updated = [...apiKeysList, val];
                        setApiKeysList(updated);
                        setNewKeyInput('');
                        if (!keyInput.trim()) setKeyInput(val);
                      }
                    }}
                    disabled={!newKeyInput.trim()}
                    className="px-3 py-1.5 bg-[var(--accent)] text-[var(--on-accent)] rounded font-cinzel font-bold text-xs flex items-center gap-1 hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Añadir
                  </button>
                </div>

                {/* Lista de claves configuradas en el Pool */}
                {apiKeysList.length > 0 && (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {apiKeysList.map((k, idx) => {
                      const isMain = idx === 0;
                      const masked = k.length > 10 ? `${k.slice(0, 7)}••••••••${k.slice(-4)}` : '••••••••';
                      const diag = keyDiagnostics[k];
                      const isTestingThis = testingSingleKey === k;
                      return (
                        <div
                          key={idx}
                          className={`flex items-center justify-between p-2 rounded border text-xs gap-2 ${
                            diag?.status === 'invalid' || diag?.status === 'denied'
                              ? 'border-red-400 bg-red-50/60 dark:bg-red-950/40'
                              : isMain
                              ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]'
                              : 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_60%,transparent)]'
                          }`}
                        >
                          <div className="flex items-center gap-2 font-mono min-w-0 flex-wrap">
                            <span className="w-4 h-4 rounded-full bg-black/10 dark:bg-white/10 flex items-center justify-center text-[10px] font-bold shrink-0">
                              {idx + 1}
                            </span>
                            <span className="font-semibold">{masked}</span>
                            {isMain && (
                              <span className="text-[10px] font-cinzel font-bold text-[var(--accent)] bg-[var(--accent)]/15 px-1.5 py-0.2 rounded shrink-0">
                                Principal
                              </span>
                            )}
                            {isTestingThis && (
                              <span className="text-[10px] bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0">
                                <Loader className="w-3 h-3 animate-spin" /> Verificando…
                              </span>
                            )}
                            {!isTestingThis && diag && (
                              <>
                                {diag.status === 'valid' && (
                                  <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> Válida
                                  </span>
                                )}
                                {diag.status === 'invalid' && (
                                  <span
                                    className="text-[10px] bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-700 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0"
                                    title={diag.message}
                                  >
                                    <XCircle className="w-3 h-3 text-red-600 dark:text-red-400" /> No válida (400)
                                  </span>
                                )}
                                {diag.status === 'denied' && (
                                  <span
                                    className="text-[10px] bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-700 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0"
                                    title={diag.message}
                                  >
                                    <XCircle className="w-3 h-3 text-red-600 dark:text-red-400" /> Denegada (403)
                                  </span>
                                )}
                                {diag.status === 'quota' && (
                                  <span
                                    className="text-[10px] bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0"
                                    title={diag.message}
                                  >
                                    <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" /> Pausa Cuota (429)
                                  </span>
                                )}
                                {diag.status === 'network' && (
                                  <span
                                    className="text-[10px] bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-300 dark:border-stone-700 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0"
                                    title={diag.message}
                                  >
                                    <AlertCircle className="w-3 h-3 text-stone-500" /> Error Red
                                  </span>
                                )}
                                {diag.status === 'error' && (
                                  <span
                                    className="text-[10px] bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-300 dark:border-stone-700 px-1.5 py-0.5 rounded font-mono flex items-center gap-1 shrink-0"
                                    title={diag.message}
                                  >
                                    <AlertCircle className="w-3 h-3 text-stone-500" /> Error
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleTestSingleKey(k)}
                              disabled={isTestingThis || isTestingKeys}
                              className="text-stone-400 hover:text-[var(--accent)] p-1 rounded hover:bg-black/5 cursor-pointer disabled:opacity-40"
                              title="Probar validez de esta clave en Google AI Studio"
                            >
                              <Activity className="w-3.5 h-3.5" />
                            </button>
                            {!isMain && (
                              <button
                                type="button"
                                onClick={() => {
                                  const rest = apiKeysList.filter((_, i) => i !== idx);
                                  const reordered = [k, ...rest];
                                  setApiKeysList(reordered);
                                  setKeyInput(k);
                                }}
                                className="text-[10px] font-cinzel text-[var(--accent)] hover:underline cursor-pointer px-1.5 py-0.5"
                                title="Hacer clave principal"
                              >
                                Poner de 1ª
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const updated = apiKeysList.filter((_, i) => i !== idx);
                                setApiKeysList(updated);
                                if (isMain) {
                                  setKeyInput(updated[0] || '');
                                }
                              }}
                              className="text-stone-400 hover:text-red-500 p-1 rounded hover:bg-black/5 cursor-pointer"
                              title="Eliminar del pool"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Selector de Modo de Rotación de Claves */}
                <div className="pt-2 border-t border-[var(--glass-border)] space-y-2">
                  <label className="font-cinzel font-bold text-[var(--text-primary)] block">
                    Modo de Rotación del Pool de Claves:
                  </label>

                  {[
                    {
                      id: 'inteligente',
                      title: '🧠 Reparto según la cuota real — Recomendado',
                      badge: 'Mide antes de repartir',
                      badgeColor: 'bg-emerald-700',
                      desc: 'Se queda en la misma clave mientras le quepa el envío dentro del minuto, y solo cambia cuando de verdad se le acaba el sitio. Entonces no salta a la siguiente de la lista: salta a la MÁS DESCARGADA. Repetir clave hace que la caché de Google se caliente (es por proyecto, y cada clave es un proyecto), así que los turnos arrancan antes; y mirar el gasto real del último minuto evita los 429 en vez de reaccionar a ellos.'
                    },
                    {
                      id: 'round_robin',
                      title: '⚡ Rotación Activa Turno a Turno (Round-Robin)',
                      badge: 'Reparto Ciego',
                      badgeColor: 'bg-stone-600',
                      desc: 'Distribuye cada turno y cada tarea de fondo entre las claves por orden (1ª, 2ª, 3ª...), sin mirar cuánto lleva gastado cada una. Reparte bien la carga, pero como cambia de clave en cada turno ninguna caché llega a calentarse nunca, y puede entregarte justo la clave que acaba de tragarse un envío enorme.'
                    },
                    {
                      id: 'failover_only',
                      title: '🛡️ Respaldo por Saturación (Failover únicamente)',
                      badge: 'Pasivo',
                      badgeColor: 'bg-stone-600',
                      desc: 'Usa siempre la primera clave y solo salta a la siguiente si la actual agota su cuota o devuelve error 429 (Resource Exhausted). Mantiene la caché caliente, pero se entera de que una clave está saturada DESPUÉS de comerse el error, y eso se paga en espera y en un reintento.'
                    }
                  ].map(mode => {
                    const isSelected = keyRotationMode === mode.id;
                    return (
                      <div
                        key={mode.id}
                        onClick={() => setKeyRotationMode(mode.id as KeyRotationMode)}
                        className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--glass)] shadow-xs ring-1 ring-[var(--accent)]'
                            : 'border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,transparent)]'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1">
                          <span className="font-cinzel font-bold text-xs text-[var(--accent)] flex items-center gap-2">
                            <input
                              type="radio"
                              name="key_rotation_mode"
                              checked={isSelected}
                              onChange={() => setKeyRotationMode(mode.id as KeyRotationMode)}
                              className="accent-[var(--accent)]"
                            />
                            {mode.title}
                          </span>
                          <span
                            className={`text-[9px] font-cinzel font-semibold px-2 py-0.5 rounded-full text-white ${mode.badgeColor}`}
                          >
                            {mode.badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] pl-5 m-0 leading-relaxed">
                          {mode.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Guía para conseguir clave */}
              <div className="text-xs text-[var(--text-secondary)] bg-[var(--glass)] p-3 rounded border border-[var(--glass-border)] flex flex-col gap-1.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
                  <Lightbulb className="w-3.5 h-3.5" />
                  ¿Cómo obtener claves gratuitas?
                </span>
                <span>
                  1. Entra en{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--accent)] font-bold underline hover:text-[var(--accent-hover)]"
                  >
                    Google AI Studio (Get API Key)
                  </a>
                </span>
                <span>
                  2. Pulsa en <em>"Create API key"</em> y copia la clave generada.
                </span>
                <span>
                  3. Puedes crear claves en distintos proyectos de Google Cloud para multiplicar tu cuota diaria gratuita.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Success Alert */}
        {savedSuccess && (
          <div className="my-2 text-center text-xs font-bold text-green-800 bg-green-100 py-1.5 rounded border border-green-300 shrink-0 animate-[fadeIn_0.2s_ease]">
            <Check className="w-3.5 h-3.5" /> Configuración de motor de IA, filtros NSFW y parámetros
            guardados con éxito.
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex justify-between items-center pt-3 border-t border-[var(--glass-border)] shrink-0">
          <div className="text-[11px] text-[var(--text-secondary)]">
            Filtros:{' '}
            <strong className="text-[var(--accent)]">
              {safetyLevel === 'BLOCK_NONE' ? 'Sin Censura' : safetyLevel}
            </strong>{' '}
            | Pensamiento: <strong className="text-[var(--accent)]">{thinkingLevel}</strong>
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-cinzel text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              onClick={handleSave}
              className="px-5 py-2 bg-[var(--accent)] text-[var(--on-accent)] text-xs font-cinzel font-bold rounded-lg hover:bg-[var(--accent-hover)] transition-all shadow-sm cursor-pointer"
            >
              Guardar Cambios
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const Modals: React.FC<{
  promptConfig: PromptConfig | null;
  setPromptConfig: (c: PromptConfig | null) => void;
  confirmConfig: ConfirmConfig | null;
  setConfirmConfig: (c: ConfirmConfig | null) => void;
  alertConfig: AlertConfig | null;
  setAlertConfig: (c: AlertConfig | null) => void;
  promptValue: string;
  setPromptValue: (val: string) => void;
}> = ({
  promptConfig,
  setPromptConfig,
  confirmConfig,
  setConfirmConfig,
  alertConfig,
  setAlertConfig,
  promptValue,
  setPromptValue
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (alertConfig?.isOpen) {
          setAlertConfig(null);
        } else if (confirmConfig?.isOpen) {
          confirmConfig.onCancel?.();
          setConfirmConfig(null);
        } else if (promptConfig?.isOpen) {
          setPromptConfig(null);
        }
      }
    };
    if (promptConfig?.isOpen || confirmConfig?.isOpen || alertConfig?.isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [promptConfig, confirmConfig, alertConfig, setPromptConfig, setConfirmConfig, setAlertConfig]);

  return (
    <>
      {promptConfig?.isOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[100] p-4 animate-[fadeIn_0.15s_ease]"
          onClick={e => {
            if (e.target === e.currentTarget) setPromptConfig(null);
          }}
        >
          <div className="bg-[var(--bg-color)] p-6 rounded-xl shadow-2xl border border-[var(--glass-border)] w-96 max-w-full">
            <h3 className="font-cinzel text-xl text-[var(--accent)] mb-4">{promptConfig.title}</h3>
            <input
              type="text"
              value={promptValue}
              onChange={e => setPromptValue(e.target.value)}
              className="w-full bg-[color-mix(in_srgb,var(--surface)_60%,transparent)] border border-[var(--user-border)] p-2 rounded mb-4 font-lora outline-none focus:border-[var(--accent)]"
              autoFocus
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  promptConfig.onConfirm(promptValue);
                  setPromptConfig(null);
                }
              }}
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setPromptConfig(null)}
                className="px-4 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer text-xs font-cinzel font-bold"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  promptConfig.onConfirm(promptValue);
                  setPromptConfig(null);
                }}
                className="px-4 py-2 bg-[var(--accent)] text-[var(--on-accent)] rounded-lg hover:bg-[var(--accent-hover)] transition-colors cursor-pointer text-xs font-cinzel font-bold shadow-xs"
              >
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmConfig?.isOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[100] p-4 animate-[fadeIn_0.15s_ease]"
          onClick={e => {
            if (e.target === e.currentTarget) {
              confirmConfig.onCancel?.();
              setConfirmConfig(null);
            }
          }}
        >
          <div className="bg-[var(--bg-color)] p-6 rounded-xl shadow-2xl border border-[var(--glass-border)] w-96 max-w-full">
            <h3 className="font-cinzel text-xl text-[var(--accent)] mb-3">Confirmar acción</h3>
            <p className="text-[var(--text-primary)] mb-6 font-lora text-xs sm:text-sm whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto">
              {confirmConfig.message}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={() => {
                  confirmConfig.onCancel?.();
                  setConfirmConfig(null);
                }}
                className="px-4 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer text-xs font-cinzel font-bold"
              >
                {confirmConfig.cancelLabel || 'Cancelar'}
              </button>
              <button
                onClick={() => {
                  confirmConfig.onConfirm();
                  setConfirmConfig(null);
                }}
                className={`px-4 py-2 rounded-lg transition-colors cursor-pointer text-xs font-cinzel font-bold shadow-xs ${
                  confirmConfig.danger === false
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]'
                    : 'bg-red-700 text-white hover:bg-red-800'
                }`}
              >
                {confirmConfig.confirmLabel || 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {alertConfig?.isOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[100] p-4 animate-[fadeIn_0.15s_ease]"
          onClick={e => {
            if (e.target === e.currentTarget) setAlertConfig(null);
          }}
        >
          <div className="bg-[var(--bg-color)] p-6 rounded-xl shadow-2xl border border-[var(--glass-border)] w-[480px] max-w-full max-h-[90vh] flex flex-col">
            <h3 className="font-cinzel text-lg sm:text-xl text-[var(--accent)] mb-3 shrink-0">{alertConfig.title}</h3>
            <div className="overflow-y-auto pr-1 mb-6 custom-scrollbar">
              <p className="text-[var(--text-primary)] font-lora text-xs sm:text-sm whitespace-pre-wrap leading-relaxed">
                {alertConfig.message}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--glass-border)] shrink-0">
              {alertConfig.actionButton && (
                <button
                  onClick={() => {
                    alertConfig.actionButton?.onClick();
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors cursor-pointer text-xs font-cinzel font-bold shadow-xs flex items-center gap-1.5"
                >
                  {alertConfig.actionButton.label}
                </button>
              )}
              <button
                onClick={() => setAlertConfig(null)}
                className="px-5 py-2 bg-[var(--accent)] text-[var(--on-accent)] rounded-lg hover:bg-[var(--accent-hover)] transition-colors cursor-pointer text-xs font-cinzel font-bold shadow-xs"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
