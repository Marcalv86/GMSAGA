import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Project, Memory, ProjectMemoryEdit, Chat, ProjectFile } from '../types';
import {
  Trash2,
  Check,
  RefreshCw,
  Sparkles,
  Plus,
  Pencil,
  Copy,
  Sliders,
  VenetianMask,
  Lock as LockIcon,
  BookOpen,
  X,
  MessageSquare,
  ChevronDown
} from 'lucide-react';
import { MemoryManager } from './MemoryManager';
import { extractAiDirectives } from '../utils/geminiHelper';

interface SimpleMemoryViewProps {
  project: Project;
  chats?: Chat[];
  files?: ProjectFile[];
  onUpdateMemory: (updater: (prev: Memory) => Memory) => Promise<void>;
  onUpdateProject?: (fields: Partial<Project> | ((prev: Project) => Partial<Project>)) => Promise<void>;
  onTriggerAIUpdate?: () => void;
  onCompletarFichaDesdeDocumento?: () => Promise<void>;
  isGenerating?: boolean;
  /** Pone al día los documentos vivos con el capítulo actual. */
  onVolcarAhora?: () => void;
  onSembrarCuaderno?: () => void;
}

const formatFechaPreferencias = (ts?: number): string => {
  if (!ts) return 'Sin actualizaciones todavía';
  return new Date(ts).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

export const SimpleMemoryView: React.FC<SimpleMemoryViewProps> = ({
  project,
  chats = [],
  files = [],
  onUpdateMemory,
  onUpdateProject,
  onTriggerAIUpdate,
  onCompletarFichaDesdeDocumento,
  isGenerating = false,
  onVolcarAhora,
  onSembrarCuaderno
}) => {
  const memory: Memory = project.memory || {
    story: '',
    current_status: '',
    quests: [],
    npcs: [],
    locations: []
  };

  // Top-level memory mode:
  // - 'bitacora': Ficha viva + Bitácora de sesiones
  // - 'gm': Los 4 documentos privados del GM (Cuaderno, Reparto, Mapa de biblioteca, Guía del módulo)
  // - 'project': Preferencias de narración, lore y mesa
  const [memoryMode, setMemoryMode] = useState<'bitacora' | 'gm' | 'project'>(() => {
    try {
      const saved = localStorage.getItem('preferred_memory_view_mode');
      if (saved === 'gm' || saved === 'project' || saved === 'bitacora') return saved;
      return 'bitacora';
    } catch {
      return 'bitacora';
    }
  });

  /*
   * EL CUADERNO DEL DIRECTOR ENTRA SIEMPRE CERRADO.
   * Se abre a propósito y se vuelve a cerrar al salir para evitar spoilers accidentales.
   */
  const [cuadernoAbierto, setCuadernoAbierto] = useState(false);

  const handleSwitchMode = (mode: 'bitacora' | 'gm' | 'project') => {
    if (mode !== 'gm') setCuadernoAbierto(false);
    setMemoryMode(mode);
    try {
      localStorage.setItem('preferred_memory_view_mode', mode);
    } catch {}
  };

  const [isSavedRecently, setIsSavedRecently] = useState(false);
  const [isCopiedRecently, setIsCopiedRecently] = useState(false);
  const [isExtractingAi, setIsExtractingAi] = useState(false);

  // Preferencias: edición del Resumen
  const defaultResumen = `Cómo quiere la usuaria que narre el GM en la partida de rol en solitario (${project.name})`;
  const currentResumen = (memory.preferencesSummary || '').trim() || defaultResumen;
  const [editingResumen, setEditingResumen] = useState(false);
  const [resumenDraft, setResumenDraft] = useState(currentResumen);

  // Preferencias: añadir / editar Detalles
  const [newDetailInput, setNewDetailInput] = useState('');
  const [editingDetailId, setEditingDetailId] = useState<string | null>(null);
  const [editingDetailDraft, setEditingDetailDraft] = useState('');

  const flashSaved = () => {
    setIsSavedRecently(true);
    setTimeout(() => setIsSavedRecently(false), 2000);
  };

  const handleSaveResumen = async () => {
    const clean = resumenDraft.trim();
    await onUpdateMemory(prev => ({
      ...prev,
      preferencesSummary: clean || undefined,
      preferencesUpdatedAt: Date.now()
    }));
    setEditingResumen(false);
    flashSaved();
  };

  const handleAddDetail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = newDetailInput.trim();
    if (!text) return;
    const newEdit: ProjectMemoryEdit = {
      id: `pref_${Date.now()}`,
      text,
      createdAt: Date.now(),
      source: 'user'
    };
    await onUpdateMemory(prev => ({
      ...prev,
      memory_edits: [...(prev.memory_edits || []), newEdit],
      preferencesUpdatedAt: Date.now()
    }));
    setNewDetailInput('');
    flashSaved();
  };

  const handleSaveEditedDetail = async (id: string) => {
    const clean = editingDetailDraft.trim();
    if (!clean) return;
    await onUpdateMemory(prev => ({
      ...prev,
      memory_edits: (prev.memory_edits || []).map(item =>
        item.id === id ? { ...item, text: clean } : item
      ),
      preferencesUpdatedAt: Date.now()
    }));
    setEditingDetailId(null);
    setEditingDetailDraft('');
    flashSaved();
  };

  const handleDeleteDetail = async (id: string) => {
    await onUpdateMemory(prev => ({
      ...prev,
      memory_edits: (prev.memory_edits || []).filter(e => e.id !== id),
      preferencesUpdatedAt: Date.now()
    }));
    flashSaved();
  };

  const handleExtractAiDirectives = async () => {
    if (isExtractingAi || isGenerating) return;
    setIsExtractingAi(true);
    try {
      const effectiveChats = chats.length > 0 ? chats : project.chats || [];
      const effectiveFiles = files.length > 0 ? files : project.files || [];
      const extracted = await extractAiDirectives({
        chats: effectiveChats,
        files: effectiveFiles,
        project
      });
      if (extracted.length > 0) {
        const existingTexts = new Set((memory.memory_edits || []).map(e => e.text.trim().toLowerCase()));
        const now = Date.now();
        const newEdits: ProjectMemoryEdit[] = extracted
          .filter(t => !existingTexts.has(t.trim().toLowerCase()))
          .map((t, idx) => ({
            id: `ai_pref_${now}_${idx}`,
            text: t,
            createdAt: now,
            source: 'ai' as const
          }));
        if (newEdits.length > 0) {
          await onUpdateMemory(prev => ({
            ...prev,
            memory_edits: [...(prev.memory_edits || []), ...newEdits],
            preferencesUpdatedAt: now
          }));
          flashSaved();
        }
      }
    } catch (err) {
      console.error('Error al extraer preferencias:', err);
    } finally {
      setIsExtractingAi(false);
    }
  };

  const rawMemoryText = (memory.raw_project_memory || '').trim();
  const handleCopyRawMemory = async () => {
    if (!rawMemoryText) return;
    try {
      await navigator.clipboard.writeText(rawMemoryText);
      setIsCopiedRecently(true);
      setTimeout(() => setIsCopiedRecently(false), 2000);
    } catch (e) {
      console.error('Error al copiar notas anteriores:', e);
    }
  };

  const detalles = memory.memory_edits || [];
  const latestEditTs = detalles.reduce((max, item) => Math.max(max, item.createdAt || 0), 0);
  const ultimaActualizacionTs = memory.preferencesUpdatedAt || latestEditTs || project.lastMemoryUpdate || undefined;

  return (
    <div id="simple-memory-container" className="flex-1 flex flex-col h-full bg-[var(--bg-color)] overflow-hidden">
      {/* Barra superior de 3 secciones limpias: Bitácora | Cuaderno GM | Preferencias */}
      <div
        id="memory-mode-toggle-bar"
        className="px-2 sm:px-6 py-2 bg-[var(--surface)] border-b border-[var(--glass-border)] flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar"
      >
        <div
          role="tablist"
          aria-label="Secciones de Memoria"
          className="flex items-center gap-0.5 sm:gap-1 p-0.5 sm:p-1 bg-[color-mix(in_srgb,var(--surface-soft)_80%,transparent)] rounded-lg border border-[var(--glass-border)] shrink-0"
        >
          <button
            id="tab-btn-bitacora-memory"
            type="button"
            role="tab"
            aria-selected={memoryMode === 'bitacora'}
            onClick={() => handleSwitchMode('bitacora')}
            className={`p-2 sm:px-3 sm:py-2 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
              memoryMode === 'bitacora'
                ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-xs font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)]'
            }`}
            title="Bitácora: Ficha viva del personaje y crónica sesión a sesión."
            aria-label="Bitácora"
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span className="font-cinzel text-[11px] sm:text-xs font-bold whitespace-nowrap">Bitácora</span>
          </button>

          <button
            id="tab-btn-gm-memory"
            type="button"
            role="tab"
            aria-selected={memoryMode === 'gm'}
            onClick={() => handleSwitchMode('gm')}
            className={`p-2 sm:px-3 sm:py-2 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
              memoryMode === 'gm'
                ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-xs font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)]'
            }`}
            title="Cuaderno del GM — privado: decisiones fijas de mesa, facciones/relojes/semillas ocultas, tabla de Reparto y quién sabe qué."
            aria-label="Cuaderno GM"
          >
            <VenetianMask className="w-4 h-4 shrink-0" />
            <span className="font-cinzel text-[11px] sm:text-xs font-bold whitespace-nowrap">Cuaderno GM</span>
          </button>

          <button
            id="tab-btn-project-memory"
            type="button"
            role="tab"
            aria-selected={memoryMode === 'project'}
            onClick={() => handleSwitchMode('project')}
            className={`p-2 sm:px-3 sm:py-2 rounded-md flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
              memoryMode === 'project'
                ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-xs font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)]'
            }`}
            title="Preferencias: cómo quieres que narre el GM, qué lore usar y acuerdos de la mesa."
            aria-label="Preferencias"
          >
            <Sliders className="w-4 h-4 shrink-0" />
            <span className="font-cinzel text-[11px] sm:text-xs font-bold whitespace-nowrap">Preferencias</span>
            {detalles.length > 0 && (
              <span className="text-[10px] opacity-80">({detalles.length})</span>
            )}
          </button>
        </div>

        {/* Botón de sincronización (solo relevante en Bitácora / Cuaderno GM) */}
        {onTriggerAIUpdate && memoryMode !== 'project' && (
          <button
            id="btn-unified-sync-memory"
            type="button"
            onClick={onTriggerAIUpdate}
            disabled={isGenerating}
            className="p-2 sm:px-3 sm:py-1.5 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-xs font-cinzel font-bold hover:opacity-90 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-xs shrink-0 whitespace-nowrap"
            title="Relee los chats para poner al día el Diario, la fecha, huecos de la ficha del PJ y los giros."
            aria-label="Repasar con IA"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isGenerating ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isGenerating ? 'Repasando…' : 'Repasar con IA'}</span>
          </button>
        )}
      </div>

      {/* 🕯️ CUADERNO DEL GM — CERRADO POR DEFECTO (ANTI-SPOILER) */}
      {memoryMode === 'gm' && !cuadernoAbierto ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-5 px-6 text-center">
          <div className="w-16 h-16 rounded-2xl border-2 border-[var(--accent)]/40 bg-[var(--accent)]/5 flex items-center justify-center">
            <LockIcon className="w-7 h-7 text-[var(--accent)]" />
          </div>
          <div className="flex flex-col gap-2 max-w-md">
            <h3 className="font-cinzel font-bold text-base sm:text-lg text-[var(--accent)] m-0">
              Cuaderno del GM — cerrado
            </h3>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] m-0 leading-relaxed">
              Memoria secreta del Director: <strong className="text-[var(--text-primary)]">Decisiones fijas de mesa</strong>, <strong className="text-[var(--text-primary)]">Facciones, relojes y semillas ocultas</strong>, tabla de <strong className="text-[var(--text-primary)]">Reparto (estado vivo)</strong> y <strong className="text-[var(--text-primary)]">Quién sabe qué</strong>.
            </p>
            <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] m-0 leading-relaxed opacity-80">
              No se muestra ni se cita en la narración; se actualiza completo con IA en cada «fin de capítulo».
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCuadernoAbierto(true)}
            className="min-h-[44px] px-5 rounded-lg border border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)] text-xs font-cinzel font-bold flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <LockIcon className="w-4 h-4" />
            Abrirlo de todas formas
          </button>
        </div>
      ) : memoryMode === 'gm' ? (
        /* 🕯️ CUADERNO DEL GM — DESBLOQUEADO (4 DOCUMENTOS) */
        <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden">
          <MemoryManager
            project={project}
            files={files}
            chats={chats}
            onUpdateMemory={onUpdateMemory}
            onUpdateProject={onUpdateProject}
            onTriggerAIUpdate={onTriggerAIUpdate ? async () => { onTriggerAIUpdate(); } : undefined}
            onCompletarFichaDesdeDocumento={onCompletarFichaDesdeDocumento}
            isGenerating={isGenerating}
            hasChats={chats.length > 0}
            secciones={['cuaderno']}
            hideTopNav
            onVolcarAhora={onVolcarAhora}
            onSembrarCuaderno={onSembrarCuaderno}
            topBanner={
              <div className="flex flex-col gap-2 pt-1">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/5 px-3 py-2 shadow-xs">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="text-base leading-none mt-0.5 shrink-0" aria-hidden>🕯️</span>
                    <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
                      <strong className="text-[var(--accent)] font-cinzel">Cuaderno del GM — privado.</strong>{' '}
                      Memoria secreta del GM con tabla de Reparto viva, relojes y quién sabe qué. Se actualiza completo al cerrar o volcar capítulo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCuadernoAbierto(false)}
                    className="shrink-0 min-h-[34px] px-2.5 rounded-lg border border-[var(--user-border)] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] text-[11px] font-cinzel font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-[var(--surface)]"
                    title="Vuelve a tapar el cuaderno. Se cierra solo al cambiar de pestaña."
                    aria-label="Cerrar el cuaderno"
                  >
                    <LockIcon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Cerrar</span>
                  </button>
                </div>
              </div>
            }
          />
        </div>
      ) : memoryMode === 'bitacora' ? (
        /* 📖 BITÁCORA — FICHA VIVA + BITÁCORA DE SESIONES */
        <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden">
          <MemoryManager
            project={project}
            files={files}
            chats={chats}
            onUpdateMemory={onUpdateMemory}
            onUpdateProject={onUpdateProject}
            onTriggerAIUpdate={onTriggerAIUpdate ? async () => { onTriggerAIUpdate(); } : undefined}
            onCompletarFichaDesdeDocumento={onCompletarFichaDesdeDocumento}
            isGenerating={isGenerating}
            hasChats={chats.length > 0}
            secciones={['bitacora']}
            hideTopNav
            onVolcarAhora={onVolcarAhora}
            onSembrarCuaderno={onSembrarCuaderno}
            topBanner={
              <div className="pt-1">
                <div className="rounded-lg border border-[var(--user-border)] bg-[var(--surface-soft)] px-3 py-2 flex items-start gap-2 shadow-xs">
                  <span className="text-base leading-none mt-0.5 shrink-0" aria-hidden>🎒</span>
                  <p className="text-[11px] sm:text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
                    <strong className="text-[var(--accent)] font-cinzel">Ficha viva y Bitácora.</strong>{' '}
                    Dónde y cuándo, salud y condiciones, contadores, inventario y objetivos del PJ, junto con el resumen breve por capítulo (sin secretos del GM).
                  </p>
                </div>
              </div>
            }
          />
        </div>
      ) : (
        /* ⭐ PREFERENCIAS — Última actualización, Resumen y Detalles */
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 md:py-7 font-lora">
          <div className="max-w-3xl mx-auto flex flex-col gap-5">
            {/* Encabezado limpio estilo Preferencias */}
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--glass-border)] pb-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="font-cinzel text-xl sm:text-2xl font-bold text-[var(--text-primary)] m-0">
                    Preferencias
                  </h2>
                  {isSavedRecently && (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-cinzel font-semibold">
                      <Check className="w-3.5 h-3.5" /> Guardado
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-col gap-0.5">
                  <span className="text-[11px] uppercase tracking-wider font-cinzel font-bold text-[var(--text-secondary)]">
                    Última actualización
                  </span>
                  <span className="text-xs sm:text-sm text-[var(--text-primary)]">
                    {formatFechaPreferencias(ultimaActualizacionTs)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleExtractAiDirectives}
                disabled={isExtractingAi || isGenerating}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)] text-xs font-cinzel font-bold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                title="Analiza el chat con el GM y las sesiones para proponer preferencias de narración o lore que hayan salido en conversación."
              >
                <Sparkles className={`w-3.5 h-3.5 ${isExtractingAi ? 'animate-spin' : ''}`} />
                <span>{isExtractingAi ? 'Analizando chat…' : 'Extraer del chat GM'}</span>
              </button>
            </header>

            {/* Bloque RESUMEN */}
            <section className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] p-4 sm:p-5 shadow-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="m-0 font-cinzel text-xs uppercase tracking-wider font-bold text-[var(--accent)]">
                  Resumen
                </h3>
                {!editingResumen && (
                  <button
                    type="button"
                    onClick={() => {
                      setResumenDraft(currentResumen);
                      setEditingResumen(true);
                    }}
                    aria-label="Editar resumen de preferencias"
                    title="Editar resumen"
                    className="min-h-[32px] min-w-[32px] px-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)] flex items-center justify-center cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {editingResumen ? (
                <div className="flex flex-col gap-2">
                  <textarea
                    aria-label="Resumen de preferencias"
                    value={resumenDraft}
                    onChange={e => setResumenDraft(e.target.value)}
                    rows={2}
                    className="w-full rounded-lg border border-[var(--accent)]/50 bg-[var(--bg-color)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none resize-y"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingResumen(false)}
                      className="min-h-[34px] px-3 rounded-lg border border-[var(--glass-border)] text-xs font-cinzel font-bold text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveResumen}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-xs font-cinzel font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> Guardar
                    </button>
                  </div>
                </div>
              ) : (
                <p className="m-0 text-sm sm:text-base text-[var(--text-primary)] leading-relaxed">
                  {currentResumen}
                </p>
              )}
            </section>

            {/* Bloque DETALLES */}
            <section className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface)] p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="m-0 font-cinzel text-xs uppercase tracking-wider font-bold text-[var(--accent)]">
                  Detalles
                </h3>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Se aplican en cada turno y también se guardan automáticamente cuando acuerdas algo en el chat del GM.
                </span>
              </div>

              {detalles.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--glass-border)] p-4 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed space-y-1.5">
                  <p className="m-0 font-semibold text-[var(--text-primary)]">
                    Todavía no hay preferencias guardadas.
                  </p>
                  <p className="m-0">
                    Ejemplos: <em>«Al narrar, siempre desde el inicio de mi acción mientras está ocurriendo, mostrando las reacciones de los PNJs durante la acción»</em> o <em>«Para el lore usa el de AD&amp;D (2.ª a 3.ª edición y algo de 4.ª), no el de 5.ª»</em>.
                  </p>
                </div>
              ) : (
                <ul className="m-0 p-0 list-none divide-y divide-[var(--glass-border)]">
                  {detalles.map(item => {
                    const isEditing = editingDetailId === item.id;
                    return (
                      <li key={item.id} className="py-3 first:pt-1 last:pb-1">
                        {isEditing ? (
                          <div className="flex flex-col gap-2">
                            <textarea
                              aria-label="Editar preferencia"
                              value={editingDetailDraft}
                              onChange={e => setEditingDetailDraft(e.target.value)}
                              rows={2}
                              className="w-full rounded-lg border border-[var(--accent)]/50 bg-[var(--bg-color)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none resize-y"
                            />
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingDetailId(null)}
                                className="min-h-[32px] px-2.5 rounded-lg border border-[var(--glass-border)] text-xs font-cinzel text-[var(--text-secondary)] cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveEditedDetail(item.id)}
                                className="min-h-[32px] px-2.5 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-xs font-cinzel font-bold cursor-pointer"
                              >
                                Guardar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-3">
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0" aria-hidden />
                            <div className="flex-1 min-w-0 space-y-1">
                              <p className="m-0 text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                                {item.text}
                              </p>
                              <div className="flex items-center gap-2 text-[10px] text-[var(--text-secondary)]">
                                {item.source === 'ai' ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent)]/10 text-[var(--accent)] font-cinzel font-bold">
                                    <MessageSquare className="w-2.5 h-2.5" /> Chat GM
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--surface-soft)] text-[var(--text-secondary)] border border-[var(--glass-border)] font-cinzel font-bold">
                                    Manual
                                  </span>
                                )}
                                {item.createdAt && (
                                  <span>{formatFechaPreferencias(item.createdAt)}</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDetailId(item.id);
                                  setEditingDetailDraft(item.text);
                                }}
                                aria-label={`Editar preferencia: ${item.text.slice(0, 30)}`}
                                title="Editar"
                                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDetail(item.id)}
                                aria-label={`Eliminar preferencia: ${item.text.slice(0, 30)}`}
                                title="Eliminar"
                                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Añadir nueva preferencia */}
              <form onSubmit={handleAddDetail} className="pt-2 border-t border-[var(--glass-border)] flex flex-col sm:flex-row gap-2">
                <input
                  id="input-new-preference"
                  type="text"
                  aria-label="Nueva preferencia de narración, lore o mesa"
                  placeholder="Añadir preferencia (ej: Para el lore usa AD&D 2.ª/3.ª, narra durante la acción...)"
                  value={newDetailInput}
                  onChange={e => setNewDetailInput(e.target.value)}
                  className="flex-1 min-h-[40px] rounded-xl border border-[var(--glass-border)] bg-[var(--bg-color)] px-3.5 py-2 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 outline-none focus:border-[var(--accent)]"
                />
                <button
                  id="btn-add-preference"
                  type="submit"
                  disabled={!newDetailInput.trim()}
                  className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-xs font-cinzel font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Añadir</span>
                </button>
              </form>
            </section>

            {/* Notas heredadas de memoria del proyecto (solo si ya existían en campañas antiguas) */}
            {rawMemoryText && (
              <details className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)]/50 overflow-hidden group">
                <summary className="px-4 py-3 flex items-center justify-between gap-2 cursor-pointer select-none list-none text-xs font-cinzel font-bold text-[var(--text-secondary)] hover:text-[var(--accent)]">
                  <span className="flex items-center gap-1.5">
                    <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                    Notas importadas / memoria anterior del proyecto
                  </span>
                  <span className="text-[10px] font-normal opacity-75">
                    {rawMemoryText.length.toLocaleString('es-ES')} caracteres
                  </span>
                </summary>
                <div className="px-4 pb-4 pt-2 border-t border-[var(--glass-border)] space-y-3">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleCopyRawMemory}
                      className="px-2.5 py-1 rounded-md border border-[var(--glass-border)] text-[11px] font-cinzel text-[var(--text-secondary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer"
                    >
                      {isCopiedRecently ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopiedRecently ? 'Copiado' : 'Copiar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateMemory(prev => ({ ...prev, raw_project_memory: '' }))}
                      className="px-2.5 py-1 rounded-md border border-red-500/30 text-[11px] font-cinzel text-red-500 hover:bg-red-500/10 flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Limpiar notas antiguas
                    </button>
                  </div>
                  <div className="prose prose-sm max-w-none text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                    <ReactMarkdown>{rawMemoryText}</ReactMarkdown>
                  </div>
                </div>
              </details>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
