import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  FileText,
  ArrowLeftRight,
  ArrowUpDown,
  Merge,
  Trash2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  AlertTriangle,
  Sparkles,
  Check,
  ArrowLeft,
  BookOpen,
  User,
  Feather,
} from 'lucide-react';
import { Message } from '../types';
import {
  parseExternalChat,
  ParsedImportedChat,
  invertChatRoles,
  mergeTurnWithPrevious,
} from '../utils/geminiChatImport';

export type ImportDestination = 'new_chapter' | 'append_current';

export interface ImportedChatSubmission {
  messages: Message[];
  destination: ImportDestination;
  chapterTitle: string;
  sourceLabel: string;
}

interface ImportGeminiChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultChapterTitle: string;
  currentChapterName?: string;
  currentChapterMessageCount?: number;
  onConfirmImport: (payload: ImportedChatSubmission) => void;
}

export const ImportGeminiChatModal: React.FC<ImportGeminiChatModalProps> = ({
  isOpen,
  onClose,
  defaultChapterTitle,
  currentChapterName,
  currentChapterMessageCount = 0,
  onConfirmImport,
}) => {
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [rawText, setRawText] = useState('');
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [showHowTo, setShowHowTo] = useState(false);

  const [parsed, setParsed] = useState<ParsedImportedChat | null>(null);
  const [editableMessages, setEditableMessages] = useState<Message[]>([]);
  const [destination, setDestination] = useState<ImportDestination>('new_chapter');
  const [chapterTitle, setChapterTitle] = useState(defaultChapterTitle);
  const [expandedTurns, setExpandedTurns] = useState<Record<number, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setStep('input');
      setRawText('');
      setLoadedFileName(null);
      setIsReadingFile(false);
      setFileError(null);
      setParsed(null);
      setEditableMessages([]);
      setExpandedTurns({});
      setChapterTitle(defaultChapterTitle);
      setDestination(
        currentChapterName && currentChapterMessageCount === 0
          ? 'append_current'
          : 'new_chapter'
      );
    }
  }, [isOpen, defaultChapterTitle, currentChapterName, currentChapterMessageCount]);

  if (!isOpen) return null;

  const analyzeContent = (text: string, fileName?: string) => {
    setFileError(null);
    const result = parseExternalChat(text, { fileName });
    if (result.messages.length === 0) {
      setFileError(result.warnings[0] || 'No se encontraron mensajes en el texto proporcionado.');
      return;
    }
    setParsed(result);
    setEditableMessages(result.messages);
    setExpandedTurns({});
    if (result.suggestedTitle) {
      setChapterTitle(result.suggestedTitle);
    } else {
      setChapterTitle(defaultChapterTitle);
    }
    setStep('review');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsReadingFile(true);
    setFileError(null);
    try {
      let text = '';
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        const { extractPdfText } = await import('../utils/pdfText');
        const buf = await file.arrayBuffer();
        text = await extractPdfText(buf);
      } else {
        text = await file.text();
      }
      setLoadedFileName(file.name);
      setRawText(text);
      analyzeContent(text, file.name);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo leer el archivo seleccionado.';
      setFileError(msg);
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleToggleRole = (idx: number) => {
    setEditableMessages(prev =>
      prev.map((m, i) => (i === idx ? { ...m, role: m.role === 'user' ? 'model' : 'user' } : m))
    );
  };

  const handleMergeUp = (idx: number) => {
    setEditableMessages(prev => mergeTurnWithPrevious(prev, idx));
    setExpandedTurns({});
  };

  const handleRemoveTurn = (idx: number) => {
    setEditableMessages(prev => prev.filter((_, i) => i !== idx));
    setExpandedTurns({});
  };

  const handleInvertAllRoles = () => {
    setEditableMessages(prev => invertChatRoles(prev));
  };

  const handleReverseOrder = () => {
    setEditableMessages(prev => [...prev].reverse());
    setExpandedTurns({});
  };

  const handleConfirm = () => {
    if (editableMessages.length === 0) return;
    onConfirmImport({
      messages: editableMessages,
      destination,
      chapterTitle: chapterTitle.trim() || defaultChapterTitle,
      sourceLabel: parsed?.formatLabel || 'Chat externo',
    });
    onClose();
  };

  const userCount = editableMessages.filter(m => m.role === 'user').length;
  const modelCount = editableMessages.filter(m => m.role === 'model').length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-gemini-chat-title"
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-xl bg-[var(--surface)] border border-[var(--accent)]/40 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--glass-border)] bg-[var(--glass)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="import-gemini-chat-title"
              className="font-cinzel text-sm sm:text-base font-bold text-[var(--accent)] tracking-wide flex items-center gap-2"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>Importar chat de Gemini</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)] font-lora mt-0.5 leading-snug">
              Trae partidas jugadas en la app de Gemini, Google Takeout, Documentos o texto copiado para seguir jugándolas aquí.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de importación"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)] cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-4">
          {step === 'input' ? (
            <>
              {/* File upload zone */}
              <div className="rounded-lg border border-dashed border-[var(--accent)]/40 bg-[color-mix(in_srgb,var(--bg-color)_55%,transparent)] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg border border-[var(--accent)]/30 bg-[var(--surface)] flex items-center justify-center shrink-0 text-[var(--accent)]">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-cinzel text-xs font-bold text-[var(--text-primary)]">
                      Subir archivo exportado
                    </div>
                    <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] font-lora mt-0.5">
                      Admite <span className="font-semibold">.txt</span>, <span className="font-semibold">.md</span>,{' '}
                      <span className="font-semibold">.html</span> (Takeout o página de Gemini),{' '}
                      <span className="font-semibold">.json</span> (Takeout o AI Studio) y{' '}
                      <span className="font-semibold">.pdf</span>.
                    </p>
                    {loadedFileName && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-lora mt-1 truncate">
                        Archivo cargado: {loadedFileName}
                      </div>
                    )}
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.markdown,.html,.htm,.json,.pdf,text/plain,text/markdown,text/html,application/json,application/pdf"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="Seleccionar archivo de conversación de Gemini"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isReadingFile}
                  className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-[var(--accent)]/50 bg-[var(--surface)] hover:bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] text-[var(--accent)] font-cinzel text-xs font-bold cursor-pointer transition-colors shrink-0 disabled:opacity-50"
                >
                  {isReadingFile ? 'Leyendo...' : 'Elegir archivo'}
                </button>
              </div>

              {/* Paste textarea */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="gemini-chat-paste-input"
                  className="font-cinzel text-xs font-bold text-[var(--text-primary)] flex items-center justify-between gap-2"
                >
                  <span>O pega directamente la conversación aquí</span>
                  {rawText.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText('');
                        setLoadedFileName(null);
                        setFileError(null);
                      }}
                      className="text-[11px] font-lora font-normal text-[var(--text-secondary)] hover:text-[var(--accent)] underline cursor-pointer"
                    >
                      Limpiar
                    </button>
                  )}
                </label>
                <textarea
                  id="gemini-chat-paste-input"
                  value={rawText}
                  onChange={e => {
                    setRawText(e.target.value);
                    if (fileError) setFileError(null);
                  }}
                  rows={8}
                  placeholder={`Ejemplo copiado desde la app de Gemini:\n\nTú dijiste\nMe acerco a la posada con la capucha calada...\n\nGemini dijo\nLa lluvia golpea el letrero de hierro oxidado...`}
                  className="w-full rounded-lg border border-[var(--user-border)] bg-[var(--bg-color)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 p-3 text-xs sm:text-sm font-lora leading-relaxed focus:outline-none focus:border-[var(--accent)] resize-y min-h-[160px]"
                />
              </div>

              {fileError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300 font-lora flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{fileError}</span>
                </div>
              )}

              {/* Collapsible quick guide */}
              <div className="rounded-lg border border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--bg-color)_45%,transparent)]">
                <button
                  type="button"
                  onClick={() => setShowHowTo(v => !v)}
                  aria-expanded={showHowTo}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-cinzel font-bold text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-[var(--accent)]" />
                    ¿Cómo exportar o copiar un chat desde la app de Gemini?
                  </span>
                  {showHowTo ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showHowTo && (
                  <div className="px-3.5 pb-3 pt-0.5 text-xs font-lora text-[var(--text-secondary)] space-y-2 border-t border-[var(--glass-border)]">
                    <p className="pt-2">
                      <strong className="text-[var(--text-primary)]">1. Copiar y pegar (lo más rápido):</strong>{' '}
                      abre tu partida en <em>gemini.google.com</em>, selecciona la conversación, cópiala y pégala arriba. Limpiamos automáticamente botones como «Mostrar pensamiento», «Escuchar» o «Copiar».
                    </p>
                    <p>
                      <strong className="text-[var(--text-primary)]">2. Desde Documentos de Google:</strong>{' '}
                      exporta o pega la partida en un Doc, descárgalo como texto (<code className="text-[11px]">.txt</code>, <code className="text-[11px]">.md</code> o <code className="text-[11px]">.pdf</code>) y súbelo aquí. Si faltan encabezados, separa los turnos con <code className="text-[11px]">Tú:</code> y <code className="text-[11px]">Gemini:</code> o con una línea <code className="text-[11px]">---</code>.
                    </p>
                    <p>
                      <strong className="text-[var(--text-primary)]">3. Google Takeout o AI Studio:</strong>{' '}
                      puedes subir directamente <code className="text-[11px]">MyActivity.json</code>, <code className="text-[11px]">MyActivity.html</code> (de <em>Mi Actividad de Gemini</em>) o un <code className="text-[11px]">.json</code> de AI Studio; los ordenamos cronológicamente y podrás quitar turnos antes de importar.
                    </p>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Summary & Format bar */}
              <div className="rounded-lg border border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--bg-color)_55%,transparent)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-lora text-[var(--text-primary)] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-cinzel font-bold text-[var(--accent)]">
                    {parsed?.formatLabel}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {editableMessages.length} {editableMessages.length === 1 ? 'turno' : 'turnos'} ({userCount}{' '}
                    {userCount === 1 ? 'tuyo' : 'tuyos'} · {modelCount} del Narrador)
                  </span>
                  {parsed && parsed.cleanedNoiseLines > 0 && (
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {parsed.cleanedNoiseLines} líneas de interfaz limpiadas
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleInvertAllRoles}
                    className="px-2.5 py-1 rounded-md border border-[var(--user-border)] bg-[var(--surface)] hover:border-[var(--accent)] text-[11px] font-cinzel text-[var(--text-primary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer transition-colors"
                    title="Intercambia Jugadora y Narrador en todos los turnos"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    Invertir roles
                  </button>
                  <button
                    type="button"
                    onClick={handleReverseOrder}
                    className="px-2.5 py-1 rounded-md border border-[var(--user-border)] bg-[var(--surface)] hover:border-[var(--accent)] text-[11px] font-cinzel text-[var(--text-primary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer transition-colors"
                    title="Invierte el orden cronológico de los turnos"
                  >
                    <ArrowUpDown className="w-3 h-3" />
                    Invertir orden
                  </button>
                </div>
              </div>

              {/* Warnings */}
              {parsed && parsed.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-600/35 bg-amber-50/80 dark:bg-amber-950/35 px-3.5 py-2.5 text-xs font-lora text-amber-950 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                  <div className="space-y-1">
                    {parsed.warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* Destination & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <span className="font-cinzel text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Dónde importarlo
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDestination('new_chapter')}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-cinzel font-bold cursor-pointer transition-colors text-left flex items-center gap-1.5 ${
                        destination === 'new_chapter'
                          ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] text-[var(--accent)]'
                          : 'border-[var(--user-border)] bg-[var(--bg-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Nuevo capítulo</span>
                    </button>
                    <button
                      type="button"
                      disabled={!currentChapterName}
                      onClick={() => setDestination('append_current')}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-cinzel font-bold cursor-pointer transition-colors text-left flex items-center gap-1.5 disabled:opacity-40 ${
                        destination === 'append_current'
                          ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] text-[var(--accent)]'
                          : 'border-[var(--user-border)] bg-[var(--bg-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title={
                        currentChapterName
                          ? `Añadir al final de «${currentChapterName}»`
                          : 'No hay un capítulo activo'
                      }
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {currentChapterMessageCount === 0 ? 'Capítulo actual' : 'Añadir al actual'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="imported-chapter-title"
                    className="font-cinzel text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]"
                  >
                    {destination === 'new_chapter' ? 'Título del capítulo' : 'Capítulo de destino'}
                  </label>
                  {destination === 'new_chapter' ? (
                    <input
                      id="imported-chapter-title"
                      type="text"
                      value={chapterTitle}
                      onChange={e => setChapterTitle(e.target.value)}
                      placeholder={defaultChapterTitle}
                      className="w-full rounded-lg border border-[var(--user-border)] bg-[var(--bg-color)] text-[var(--text-primary)] px-3 py-2 text-xs sm:text-sm font-cinzel focus:outline-none focus:border-[var(--accent)]"
                    />
                  ) : (
                    <div
                      id="imported-chapter-title"
                      className="w-full rounded-lg border border-[var(--glass-border)] bg-[color-mix(in_srgb,var(--bg-color)_50%,transparent)] text-[var(--text-secondary)] px-3 py-2 text-xs font-lora truncate"
                    >
                      {currentChapterName}{' '}
                      <span className="opacity-75">
                        ({currentChapterMessageCount === 0 ? 'vacío' : `${currentChapterMessageCount} turnos actuales`})
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Editable turns preview */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-lora text-[var(--text-secondary)]">
                  <span>Pulsa en la etiqueta de cada turno para cambiar entre Jugadora y Narrador.</span>
                </div>

                {editableMessages.length === 0 ? (
                  <div className="rounded-lg border border-[var(--glass-border)] p-6 text-center text-xs font-lora text-[var(--text-secondary)]">
                    No queda ningún turno para importar. Vuelve al texto para cargar otra conversación.
                  </div>
                ) : (
                  <div
                    data-testid="imported-turns-preview"
                    className="flex flex-col gap-2 max-h-[38vh] overflow-y-auto pr-1"
                  >
                    {editableMessages.map((msg, idx) => {
                      const isUser = msg.role === 'user';
                      const isLong = msg.content.length > 260;
                      const isExpanded = Boolean(expandedTurns[idx]);
                      const displayText =
                        isLong && !isExpanded ? `${msg.content.slice(0, 260).trimEnd()}…` : msg.content;

                      return (
                        <div
                          key={idx}
                          className={`rounded-lg border-l-[3px] border border-[var(--glass-border)] p-2.5 sm:p-3 bg-[var(--bg-color)] ${
                            isUser
                              ? 'border-l-[var(--accent)]'
                              : 'border-l-amber-600 dark:border-l-amber-500'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-cinzel text-[var(--text-secondary)]">
                                #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleToggleRole(idx)}
                                aria-label={`Cambiar rol del turno ${idx + 1} (actualmente ${isUser ? 'Jugadora' : 'Narrador'})`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-cinzel font-bold cursor-pointer transition-colors ${
                                  isUser
                                    ? 'border-[var(--accent)]/40 text-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] hover:bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]'
                                    : 'border-amber-700/40 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 bg-amber-600/10 hover:bg-amber-600/20'
                                }`}
                                title="Clic para alternar Jugadora / Narrador"
                              >
                                {isUser ? <User className="w-3 h-3" /> : <Feather className="w-3 h-3" />}
                                {isUser ? 'Jugadora' : 'Narrador'}
                              </button>
                              {msg.timestamp && (
                                <span className="text-[10px] text-[var(--text-secondary)] font-lora">
                                  {msg.timestamp}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleMergeUp(idx)}
                                  aria-label={`Unir turno ${idx + 1} con el anterior`}
                                  title="Unir este turno con el anterior"
                                  className="px-1.5 py-0.5 rounded text-[10px] font-cinzel text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)] flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Merge className="w-3 h-3" />
                                  <span className="hidden sm:inline">Unir arriba</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveTurn(idx)}
                                aria-label={`Quitar turno ${idx + 1}`}
                                title="Quitar turno"
                                className="p-1 rounded text-[var(--text-secondary)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-xs font-lora text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed break-words">
                            {displayText}
                          </p>
                          {isLong && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTurns(prev => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="mt-1 text-[11px] font-cinzel font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              {isExpanded ? 'Ver menos' : 'Ver turno completo'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[var(--glass-border)] bg-[var(--glass)] flex items-center justify-between gap-2 shrink-0">
          {step === 'review' ? (
            <button
              type="button"
              onClick={() => setStep('input')}
              className="px-3 py-2 rounded-lg border border-[var(--user-border)] text-xs font-cinzel font-bold text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver al texto
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-lg border border-[var(--user-border)] text-xs font-cinzel font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              Cancelar
            </button>
          )}

          <div className="flex items-center gap-2">
            {step === 'input' ? (
              <button
                type="button"
                onClick={() => analyzeContent(rawText, loadedFileName || undefined)}
                disabled={!rawText.trim() || isReadingFile}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] font-cinzel text-xs font-bold shadow-xs hover:opacity-95 disabled:opacity-40 cursor-pointer transition-opacity flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Analizar conversación
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConfirm}
                disabled={editableMessages.length === 0}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] font-cinzel text-xs font-bold shadow-xs hover:opacity-95 disabled:opacity-40 cursor-pointer transition-opacity flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                Importar {editableMessages.length}{' '}
                {editableMessages.length === 1 ? 'turno' : 'turnos'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
