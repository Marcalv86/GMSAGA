import React, { useState, useEffect, useRef } from 'react';
import { Project } from '../types';
import {
  DEFAULT_DM_INSTRUCTIONS,
  FAERUN_NOVELA_DM_INSTRUCTIONS
} from '../utils/defaultDirectives';

import {
  Check,
  Clock,
  Dices,
  RefreshCw,
  Save,
  Scroll,
  Settings,
  X
} from 'lucide-react';

export const InstructionsView: React.FC<{
  project: Project;
  onUpdate: (fields: Partial<Project>) => Promise<void>;
  onRequestConfirm?: (message: string, onConfirm: () => void) => void;
}> = ({ project, onUpdate, onRequestConfirm }) => {
  const [instructions, setInstructions] = useState(project.instructions || '');
  const [manualDmRolls, setManualDmRolls] = useState<boolean>(project.manualDmRolls || false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [styleSuccessNotice, setStyleSuccessNotice] = useState<string | null>(null);
  const [inlineConfirm, setInlineConfirm] = useState<{ message: string; onConfirm: () => void } | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ instructions: string } | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const pending = pendingRef.current;
      if (pending) {
        pendingRef.current = null;
        void onUpdate(pending);
      }
    };
  }, [onUpdate]);

  useEffect(() => {
    setInstructions(project.instructions || '');
    setManualDmRolls(Boolean(project.manualDmRolls));
    setSaveStatus('saved');
  }, [project.id, project.instructions, project.manualDmRolls]);

  const handleToggleManualDmRolls = async (nextVal: boolean) => {
    setManualDmRolls(nextVal);
    setSaveStatus('saving');
    try {
      await onUpdate({ manualDmRolls: nextVal });
      setSaveStatus('saved');
    } catch (err) {
      console.error('Error updating manualDmRolls:', err);
      setSaveStatus('unsaved');
    }
  };

  const saveChanges = async (newInst?: string) => {
    const payload: Partial<Project> = {
      instructions: newInst !== undefined ? newInst : instructions,
      manualDmRolls
    };

    setSaveStatus('saving');
    try {
      await onUpdate(payload);
      pendingRef.current = null;
      setSaveStatus('saved');
    } catch (e) {
      console.error('Error saving instructions:', e);
      setSaveStatus('unsaved');
    }
  };

  const scheduleDebouncedSave = (newInst?: string) => {
    setSaveStatus('unsaved');
    pendingRef.current = {
      instructions: newInst !== undefined ? newInst : instructions
    };
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      saveChanges(newInst);
    }, 1500);
  };

  const handleRestoreMasterInstructions = () => {
    const propio = instructions?.length || 0;
    const hayTrabajoPropio = propio > 400;

    const message = hayTrabajoPropio
      ? `⚠️ ESTO BORRA LO QUE HAS ESCRITO TÚ.\n\n` +
        `Se sustituyen por las directivas genéricas de fábrica (${propio.toLocaleString('es-ES')} caracteres tuyos que NO se pueden recuperar).\n\n` +
        `¿Seguro que quieres empezar de cero?`
      : '¿Deseas restaurar las directivas narrativas por defecto para este Tomo?';
    const executeRestore = async () => {
      setInstructions(DEFAULT_DM_INSTRUCTIONS);
      await saveChanges(DEFAULT_DM_INSTRUCTIONS);
    };

    if (onRequestConfirm) {
      onRequestConfirm(message, executeRestore);
    } else {
      setInlineConfirm({ message, onConfirm: executeRestore });
    }
  };

  const handleLoadFaerunPreset = () => {
    const propio = instructions?.length || 0;
    const hayTrabajoPropio = propio > 400;
    const message = hayTrabajoPropio
      ? `⚠️ Esto sustituirá tus directivas actuales (${propio.toLocaleString('es-ES')} caracteres) por la plantilla de Faerûn (Reinos Olvidados · Modo Novela Ligero).\n\n¿Continuar?`
      : '¿Cargar la plantilla de directivas para Faerûn (Reinos Olvidados · Modo Novela Ligero) en este Tomo?';

    const executeLoad = async () => {
      setInstructions(FAERUN_NOVELA_DM_INSTRUCTIONS);
      await saveChanges(FAERUN_NOVELA_DM_INSTRUCTIONS);
      setStyleSuccessNotice('Plantilla de Faerûn (Modo Novela Ligero) cargada y guardada.');
    };

    if (onRequestConfirm) {
      onRequestConfirm(message, executeLoad);
    } else {
      setInlineConfirm({ message, onConfirm: executeLoad });
    }
  };

  const handleClearInstructionsToDefault = () => {
    const executeClear = async () => {
      setInstructions('');
      await saveChanges('');
    };

    if (instructions.trim().length > 0) {
      const message =
        '¿Deseas dejar las directivas en blanco? El modelo pasará a operar en modo default con las directivas genéricas.';
      if (onRequestConfirm) {
        onRequestConfirm(message, executeClear);
      } else {
        setInlineConfirm({ message, onConfirm: executeClear });
      }
    } else {
      executeClear();
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-[5%] py-4 md:py-8 font-lora">
      {inlineConfirm && (
        <div className="mb-4 p-4 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-xs space-y-2.5">
          <p className="m-0 whitespace-pre-wrap text-[var(--text-primary)]">{inlineConfirm.message}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setInlineConfirm(null)}
              className="px-3 py-1.5 rounded border border-[var(--user-border)] text-[var(--text-secondary)] font-cinzel cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                const fn = inlineConfirm.onConfirm;
                setInlineConfirm(null);
                fn();
              }}
              className="px-3 py-1.5 rounded bg-[var(--accent)] text-[var(--on-accent)] font-cinzel font-bold cursor-pointer"
            >
              Confirmar
            </button>
          </div>
        </div>
      )}

      {/* SECCIÓN: ARBITRAJE DE TIRADAS Y DADOS DE PNJS (MANUAL VS AUTOMÁTICO) */}
      <div className="bg-[var(--sidebar-bg)] border border-[rgba(139,69,19,0.25)] rounded-lg p-4 md:p-6 shadow-sm mb-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-md bg-amber-900/20 text-[var(--accent)] shrink-0">
              <Dices className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-cinzel text-base md:text-lg m-0 text-[var(--accent)] flex items-center gap-2">
                Arbitraje de Tiradas y Dados de PNJs
              </h3>
              <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5">
                Configura si el Narrador resuelve en secreto las tiradas de los adversarios o si detiene la narración para que las tires tú manualmente.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-cinzel font-bold whitespace-nowrap ${
                manualDmRolls
                  ? 'text-amber-800 dark:text-amber-300'
                  : 'text-emerald-800 dark:text-emerald-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  manualDmRolls ? 'bg-amber-600 dark:bg-amber-400' : 'bg-emerald-600 dark:bg-emerald-400'
                }`}
              />
              {manualDmRolls ? 'Modo manual activo' : 'Modo automático'}
            </span>
          </div>
        </div>

        {/* Toggle Box */}
        <div className="bg-[var(--bg-color)] p-4 rounded-xl border border-[rgba(139,69,19,0.2)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="font-cinzel font-bold text-xs sm:text-sm text-[var(--text-primary)] flex items-center gap-2">
              <span>Tiradas de PNJs y DM Manuales (Exigencia de Mesa)</span>
              {manualDmRolls && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono font-bold">
                  MANUAL
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] font-lora m-0 max-w-2xl leading-relaxed">
              {manualDmRolls
                ? 'Activado: La IA jamás resolverá tiradas de PNJs, guardias, trampas o engaños en secreto. Detendrá la narración en seco y te pedirá explícitamente que tires los dados tú mismo con total transparencia.'
                : 'Desactivado (Automático): La IA utiliza su reserva de dados reales en segundo plano para resolver la perspicacia, ataques y pruebas de los PNJs sin interrumpir el ritmo literario de la escena.'}
            </p>
          </div>

          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={manualDmRolls}
              onChange={e => handleToggleManualDmRolls(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-12 h-6 bg-stone-300 dark:bg-stone-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--accent)]"></div>
          </label>
        </div>
      </div>

      {/* SECCIÓN EDITABLE: DIRECTIVAS DE CAMPAÑA, LORE, SISTEMA Y ESTILO */}
      <div className="bg-[var(--sidebar-bg)] border border-[var(--glass-border)] p-4 md:p-6 rounded-xl shadow-xs mb-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
          <div>
            <h3 className="font-cinzel text-lg md:text-xl m-0 text-[var(--accent)] flex items-center gap-2">
              <Scroll className="w-5 h-5" /> Directivas de Campaña (Personalizables)
            </h3>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
              {saveStatus === 'saved' && (
                <span className="inline-flex items-center gap-1.5 text-green-700 font-semibold">
                  <Check className="w-3.5 h-3.5" />
                  Guardado en el Tomo
                </span>
              )}
              {saveStatus === 'saving' && (
                <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold animate-pulse">
                  <Clock className="w-3.5 h-3.5" />
                  Guardando cambios...
                </span>
              )}
              {saveStatus === 'unsaved' && (
                <span className="text-[var(--accent)] font-semibold"> Cambios pendientes...</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => saveChanges()}
              disabled={saveStatus === 'saved'}
              className="bg-[var(--accent)] text-[var(--on-accent)] rounded p-2 sm:px-3 sm:py-1.5 text-xs font-cinzel font-semibold hover:bg-[var(--accent-hover)] transition-all shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              title="Guardar cambios manualmente"
              aria-label="Guardar"
            >
              <Save className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Guardar</span>
            </button>
            <button
              onClick={handleLoadFaerunPreset}
              className="bg-[var(--bg-color)] text-[var(--text-primary)] border border-[rgba(139,69,19,0.3)] rounded p-2 sm:px-3 sm:py-1.5 text-xs font-cinzel font-semibold hover:border-[var(--accent)] hover:text-[var(--accent)] transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              title="Cargar la plantilla específica de Faerûn (Reinos Olvidados · Modo Novela Ligero)"
              aria-label="Plantilla Faerûn"
            >
              <Scroll className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Plantilla Faerûn</span>
            </button>
            <button
              onClick={handleRestoreMasterInstructions}
              className="bg-[var(--msg-user)] text-[var(--accent)] border border-[var(--user-border)] rounded p-2 sm:px-3 sm:py-1.5 text-xs font-cinzel font-semibold hover:bg-[var(--accent)] hover:text-[var(--on-accent)] transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              title="Restaurar las directivas genéricas por defecto (Modo Novela Ligero)"
              aria-label="Restaurar directivas por defecto"
            >
              <RefreshCw className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Restaurar genéricas</span>
            </button>
          </div>
        </div>

        {styleSuccessNotice && (
          <div className="mb-4 p-2.5 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-lg text-xs flex justify-between items-center animate-[fadeIn_0.2s_ease]">
            <span className="font-cinzel font-bold flex items-center gap-1.5">
              <Check className="w-4 h-4 text-emerald-700" />
              {styleSuccessNotice}
            </span>
            <button
              onClick={() => setStyleSuccessNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="w-full">
          <div className="font-cinzel text-sm font-bold text-[var(--text-secondary)] mb-2 uppercase tracking-wide flex justify-between items-center">
            <span className="inline-flex items-center gap-1.5">
              <Settings className="w-3.5 h-3.5" />
              Directivas del Master (Lore & Conducta)
            </span>
          </div>
          {instructions.trim().length > 0 ? (
            <div className="mb-2 text-[11px] leading-relaxed rounded-lg border border-amber-700/40 bg-amber-500/10 text-amber-950 dark:text-amber-100 px-2.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                ✏️ <strong>Directivas personalizadas activas</strong>: Estas directivas son las <strong>únicas instrucciones</strong> que recibirá el modelo (incluyendo cualquier regla de salud o enfermedades que quieras añadir). Si las dejas en blanco, el modelo pasará al <strong>modo default</strong>.
              </div>
              <button
                type="button"
                onClick={handleClearInstructionsToDefault}
                className="text-[11px] underline font-cinzel font-semibold text-amber-800 dark:text-amber-200 hover:text-amber-950 shrink-0 cursor-pointer self-start sm:self-auto"
                title="Dejar en blanco para usar modo default"
              >
                Dejar en blanco (Modo default)
              </button>
            </div>
          ) : (
            <div className="mb-2 text-[11px] leading-relaxed rounded-lg border border-emerald-700/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100 px-2.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                🛡️ <strong>Modo default activo</strong>: El campo de directivas está en blanco. El modelo operará con las <strong>directivas genéricas por defecto (Modo Novela Ligero)</strong>. Escribe aquí las tuyas o carga la plantilla de Faerûn para sustituirlas.
              </div>
              <button
                type="button"
                onClick={handleRestoreMasterInstructions}
                className="text-[11px] underline font-cinzel font-semibold text-emerald-800 dark:text-emerald-200 hover:text-emerald-950 shrink-0 cursor-pointer self-start sm:self-auto"
                title="Cargar texto de directivas genéricas por defecto para editarlo"
              >
                Cargar directivas genéricas
              </button>
            </div>
          )}
          <textarea
            value={instructions}
            onChange={e => {
              const val = e.target.value;
              setInstructions(val);
              scheduleDebouncedSave(val);
            }}
            onBlur={() => saveChanges()}
            className="w-full h-[400px] md:h-[600px] bg-[var(--sidebar-bg)] border border-[rgba(139,69,19,0.3)] p-3.5 rounded-lg text-xs md:text-sm font-mono outline-none focus:border-[var(--accent)] focus:bg-[var(--bg-color)] leading-relaxed resize-y"
            placeholder="Directivas en blanco — El modelo operará en modo default (directivas genéricas Modo Novela Ligero). Escribe aquí tus directivas personalizadas (incluidas reglas de salud o enfermedades si las usas) para sustituirlas..."
          />
        </div>
      </div>
    </div>
  );
};
