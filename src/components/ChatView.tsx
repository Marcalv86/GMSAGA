import { AnteriormenteEn } from './AnteriormenteEn';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import { Chat, PlayerCharacter, Project, ProjectFile, RecuerdoEpisodicoNPC, NPC, EntradaDeBitacora } from '../types';
import { YouTubePreview } from './YouTubePreview';
import { SpotifyPreview } from './SpotifyPreview';
import { OpcionesDeTransicion, SceneTransitionModal } from './SceneTransitionModal';
import { EmojiPickerPopover } from './EmojiPickerPopover';
import { parseRollRequests, stripRollRequests, stripStateTag, parsePreguntasDeMesa, RollRequest } from '../utils/rollRequests';
import { formatNarrativeText } from '../utils/textFormatter';
import { parseMessageSegments, RollBadgeCard } from './RollBadge';
import { parseSceneHUD, SceneHUDCard } from './SceneHUDCard';
import { extractEditorialMeta } from '../utils/editorialNotes';
import { stripExportedModelThoughts } from '../utils/geminiChatImport';
import {
  calendarioValido,
  fechaLegible
} from '../utils/campaignCalendar';
import {
  PROBABILIDADES,
  PROBABILIDAD_POR_DEFECTO,
  Probabilidad,
  leerInvitaciones,
  limpiarInvitaciones,
  nuevaConsulta,
  formatoConsulta
} from '../utils/oracle';
import { formatRollResult } from '../utils/rollRequests';
import {
  rollStoryCubes,
  formatStoryCubesResult,
  parseManualStoryCubes,
  StoryCubeFace
} from '../utils/storyCubes';
import {
  TOPE_TOKENS_POR_MINUTO,
  isNarrativeIncomplete,
  getStoredCoNarrativa,
  setStoredCoNarrativa
} from '../utils/geminiHelper';

import {
  ArchiveRestore,
  Bookmark,
  BookCheck,
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Dices,
  Drama,
  FastForward,
  Feather,
  Flame,
  Sparkles,
  Library,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Search,
  RefreshCw,
  Save,
  Scissors,
  Scroll,
  Send,
  Smile,
  Square,
  Swords,
  Users,
  Trash2,
  X,
  MoreHorizontal,
  Copy,
  FileText,
  Pin,
  Upload
} from 'lucide-react';
interface ChatMessageItemProps {
  m: { role: 'user' | 'model'; content: string; cortadoEnSegundoPlano?: boolean };
  idx: number;
  isEditing: boolean;
  editDraft: string;
  setEditDraft: (v: string) => void;
  isLastMessage: boolean;
  isGenerating: boolean;
  hasOracle: boolean;
  isSearchHit: boolean;
  copiedIndex: number | null;
  handleCopyMessage: (idx: number, content: string) => void;
  handlePinMemory: (idx: number, content: string) => void;
  handleStartEditing: (idx: number, content: string) => void;
  handleCancelEditing: () => void;
  handleSaveEditOnly: (idx: number) => void;
  handleSaveAndRegenerate: (idx: number) => void;
  onContinueNarrative: (fromIndex?: number) => void;
  onRegenerateMessage: (index: number, updatedUserPrompt?: string) => void;
  setDeleteModal: (v: { index: number; role: 'user' | 'model'; isLast: boolean } | null) => void;
  setPreguntaOraculo: (p: string) => void;
  setOraculoAbierto: (open: boolean) => void;
  handleRollRequestClick: (req: RollRequest, autoSend?: boolean) => void;
  project?: Project;
  turnNumber?: number;
}

const areChatMessageItemPropsEqual = (
  prev: ChatMessageItemProps,
  next: ChatMessageItemProps
): boolean => {
  if (prev.turnNumber !== next.turnNumber) return false;
  if (prev.m !== next.m && (prev.m.content !== next.m.content || prev.m.role !== next.m.role)) {
    return false;
  }
  if (prev.idx !== next.idx) return false;
  if (prev.isEditing !== next.isEditing) return false;
  if (next.isEditing && prev.editDraft !== next.editDraft) return false;
  if (prev.isLastMessage !== next.isLastMessage) return false;
  if (prev.isGenerating !== next.isGenerating) return false;
  if (prev.hasOracle !== next.hasOracle) return false;
  if (prev.isSearchHit !== next.isSearchHit) return false;
  if (prev.copiedIndex !== next.copiedIndex) return false;
  if (prev.project?.manualDmRolls !== next.project?.manualDmRolls) return false;
  return true;
};

const extractPlainText = (node: any): string => {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (node && typeof node === 'object' && node.props?.children) {
    return extractPlainText(node.props.children);
  }
  return '';
};

const getDropCapTarget = (markdown: string): { prefix: string; line: number } | null => {
  const lines = markdown.split('\n');
  const firstNonEmptyIdx = lines.findIndex(l => l.trim().length > 0);
  if (firstNonEmptyIdx === -1) return null;

  const firstBlockLines: string[] = [];
  for (let i = firstNonEmptyIdx; i < lines.length; i++) {
    if (lines[i].trim() === '') break;
    firstBlockLines.push(lines[i].trim());
  }
  const firstBlock = firstBlockLines.join(' ').trim();
  if (!firstBlock || /^(#{1,6}\s|>|[-*+]\s|\d+\.\s|---+$|\*\*\*+$)/.test(firstBlock)) {
    return null;
  }

  const plain = firstBlock
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Solo aplicamos capitular a prosa que abre con letra (nunca en diálogos ni líneas muy cortas)
  if (/^[—–\-"«“]/.test(plain)) return null;
  if (!/^[A-ZÁÉÍÓÚÑÜ]/.test(plain) || plain.length < 65) return null;

  return {
    prefix: plain.slice(0, 48),
    line: firstNonEmptyIdx + 1
  };
};

const createMarkdownComponents = (dropCapTarget: { prefix: string; line: number } | null) => ({
  p: ({ node, children }: any) => {
    const str = extractPlainText(children).replace(/\s+/g, ' ').trim();
    const isDialogue = /^[—–\-"«“]/.test(str);
    const nodeLine: number | undefined = node?.position?.start?.line;
    const isDropCap = Boolean(
      dropCapTarget &&
      !isDialogue &&
      (nodeLine === undefined || nodeLine === dropCapTarget.line) &&
      str.startsWith(dropCapTarget.prefix)
    );
    const cls = isDialogue
      ? 'narrative-dialogue'
      : isDropCap
        ? 'narrative-dropcap'
        : undefined;
    return <p className={cls}>{children}</p>;
  },
  strong: ({ children }: any) => <strong className="narrative-strong">{children}</strong>,
  em: ({ children }: any) => <em className="narrative-em">{children}</em>,
  blockquote: ({ children }: any) => <blockquote className="narrative-quote">{children}</blockquote>
});

const ChatMessageItem = React.memo<ChatMessageItemProps>(({
  m,
  idx,
  isEditing,
  editDraft,
  setEditDraft,
  isLastMessage,
  isGenerating,
  hasOracle,
  isSearchHit,
  copiedIndex,
  handleCopyMessage,
  handlePinMemory,
  handleStartEditing,
  handleCancelEditing,
  handleSaveEditOnly,
  handleSaveAndRegenerate,
  onContinueNarrative,
  onRegenerateMessage,
  setDeleteModal,
  setPreguntaOraculo,
  setOraculoAbierto,
  handleRollRequestClick,
  project,
  turnNumber
}) => {
  const isModel = m.role === 'model';
  // El último mensaje enseña sus acciones sin que se pidan; los anteriores solo
  // cuando se piden. Es estado del propio mensaje, no una prop, así que el memo
  // que evita repintar el capítulo entero sigue intacto.
  const [accionesAbiertas, setAccionesAbiertas] = useState(false);
  const [oocExpanded, setOocExpanded] = useState(true);
  const mostrarAcciones = isLastMessage || accionesAbiertas;

  // Memoización completa de análisis léxico, extracción de HUD, notas editoriales y formateo
  const parsedData = useMemo(() => {
    const cleanImportedContent = stripExportedModelThoughts(m.content || '').text;
    if (!isModel) {
      return {
        rollRequests: [] as RollRequest[],
        invitaciones: [] as string[],
        sceneHUD: null,
        oocNotes: [] as string[],
        pendingNotes: [] as string[],
        hadSceneDividerAfterMeta: false,
        preguntasDeMesa: [] as string[],
        isIncomplete: false,
        segments: parseMessageSegments(cleanImportedContent).map(seg => ({
          ...seg,
          formatted: seg.type === 'text' ? seg.content : ''
        })),
        hasSyncTags: false,
        syncItems: [] as string[]
      };
    }

    const rolls = parseRollRequests(cleanImportedContent);
    const invs = hasOracle ? leerInvitaciones(cleanImportedContent) : [];
    const contentSinPeticiones = rolls.length ? stripRollRequests(cleanImportedContent) : cleanImportedContent;
    const contentSinInvitaciones = limpiarInvitaciones(contentSinPeticiones);
    const { narrativeText: textWithoutHUD, sceneHUD: parsedHUD } = parseSceneHUD(contentSinInvitaciones);
    const preguntas = parsePreguntasDeMesa(textWithoutHUD);
    const incomplete = isNarrativeIncomplete(cleanImportedContent) && rolls.length === 0 && preguntas.length === 0;
    const {
      oocNotes,
      pendingNotes,
      cleanedText: textWithoutEditorialMeta,
      hadSceneDividerAfterMeta
    } = extractEditorialMeta(stripStateTag(textWithoutHUD));
    const segs = parseMessageSegments(textWithoutEditorialMeta).map(seg => ({
      ...seg,
      formatted: seg.type === 'text' ? formatNarrativeText(seg.content) : ''
    }));

    const syncList: string[] = [];
    if (/\[\s*ESTADO\s*:/i.test(m.content)) syncList.push('Salud/CA');
    if (/\[\s*INVENTARIO\s*:/i.test(m.content)) syncList.push('Inventario');
    if (/\[\s*TIEMPO\s*:/i.test(m.content)) syncList.push('Tiempo');
    if (/\[\s*AGENDA\s*:/i.test(m.content)) syncList.push('Diario');
    if (/\[\s*HILO\s*:/i.test(m.content)) syncList.push('Hilos de Trama');
    if (/\[\s*V[IÍ]NCULO\s*:/i.test(m.content) || /\[\s*AFINIDAD\s*:/i.test(m.content)) syncList.push('Afinidad PNJs');
    if (/\[\s*PRESENTES\s*:/i.test(m.content)) syncList.push('PNJs en escena');
    if (/\[\s*ENTORNO\s*:/i.test(m.content)) syncList.push('Entorno');

    return {
      rollRequests: rolls,
      invitaciones: invs,
      sceneHUD: parsedHUD,
      oocNotes,
      pendingNotes,
      hadSceneDividerAfterMeta,
      preguntasDeMesa: preguntas,
      isIncomplete: incomplete,
      segments: segs,
      hasSyncTags: syncList.length > 0,
      syncItems: syncList
    };
  }, [m.content, isModel, hasOracle]);

  const {
    rollRequests,
    invitaciones,
    sceneHUD,
    oocNotes,
    pendingNotes,
    hadSceneDividerAfterMeta,
    preguntasDeMesa,
    isIncomplete,
    segments,
    hasSyncTags,
    syncItems
  } = parsedData;

  const hasEditorialHeader = Boolean(sceneHUD) || oocNotes.length > 0 || pendingNotes.length > 0;
  const enableSceneDropCap = isModel && (Boolean(sceneHUD) || idx === 0 || hadSceneDividerAfterMeta);

  // Si por cualquier motivo hay un mensaje interno de transición de escena, nunca se debe mostrar en la crónica
  if (
    m.role === 'user' &&
    (m.content.startsWith('⏳ [Transición') ||
      m.content.startsWith('[Transición de Escena') ||
      m.content.includes('[Transición de Escena'))
  ) {
    return null;
  }

  return (
    <div
      id={`msg-${idx}`}
      className={`flex flex-col group/msg ${
        // El respiro de arriba abre turno: va en la acción de la jugadora, y
        // no en la primera de todas, que no tiene nada de lo que separarse.
        !isModel && idx > 0 ? 'mt-5 md:mt-7 ' : ''
      }${
        m.role === 'user' ? 'items-end' : 'items-start'
      } animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out relative ${
        isSearchHit
          ? 'ring-2 ring-[var(--light-gold)] ring-offset-4 ring-offset-[var(--bg-color)] rounded-lg'
          : ''
      }`}
    >
      {/*
        Ni «Narrador» ni «Tu Acción»: la prosa a todo el ancho y la burbuja
        compacta ya dicen quién habla, y esas dos etiquetas en negrita partían
        la lectura en dos cada pocas líneas. Lo único que sobrevive aquí es el
        aviso de sincronización, y solo cuando hay algo que avisar.
      */}

      {isEditing ? (
        <div className="w-full max-w-[900px] bg-[var(--surface)] border-2 border-[var(--accent)] rounded-lg p-3 shadow-md">
          <div className="text-xs font-cinzel font-bold text-[var(--accent)] mb-2 flex justify-between items-center">
            <span>
              {' '}
              Editando{' '}
              {m.role === 'user' ? 'tu mensaje de acción' : 'la respuesta del Narrador'}
            </span>
            <span className="text-[10px] text-[var(--text-secondary)] font-normal">
              Pulsa Guardar o Guardar y Regenerar
            </span>
          </div>
          <textarea
            value={editDraft}
            onChange={e => setEditDraft(e.target.value)}
            rows={Math.min(10, Math.max(3, editDraft.split('\n').length + 1))}
            className="w-full bg-[var(--surface-soft)] border border-[var(--user-border)] p-3 rounded text-[var(--text-primary)] font-lora text-base leading-relaxed outline-none focus:border-[var(--accent)]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2 border-t border-[var(--glass-border)]">
            <button
              onClick={handleCancelEditing}
              className="px-3 py-1 text-xs font-cinzel border border-[var(--glass-border)] rounded hover:bg-gray-100 cursor-pointer"
            >
              Cancelar
            </button>
            <div className="flex gap-2">
              <button
                onClick={() => handleSaveEditOnly(idx)}
                className="px-3 py-1 text-xs font-cinzel bg-[var(--surface)] border border-[var(--user-border)] text-[var(--text-primary)] rounded hover:bg-amber-50 cursor-pointer font-bold"
                title="Guarda los cambios de texto sin volver a tirar/generar la historia"
              >
                <Save className="w-3.5 h-3.5" /> Guardar texto
              </button>
              {m.role === 'user' ? (
                <button
                  onClick={() => handleSaveAndRegenerate(idx)}
                  className="px-3 py-1 text-xs font-cinzel bg-[var(--accent)] text-[var(--on-accent)] rounded hover:bg-[var(--accent-hover)] cursor-pointer font-bold shadow-xs"
                  title="Guarda esta acción modificada y genera una nueva respuesta del Narrador borrando lo posterior"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Guardar y Regenerar Trama
                </button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      handleSaveEditOnly(idx);
                      onRegenerateMessage(idx);
                    }}
                    className="px-3 py-1 text-xs font-cinzel bg-[var(--surface-soft)] border border-[var(--user-border)] text-[var(--text-primary)] rounded hover:bg-amber-50 cursor-pointer font-bold flex items-center gap-1"
                    title="Borra esta respuesta y pide a la IA que vuelva a generar el turno del Narrador"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Rehacer con IA
                  </button>
                  <button
                    onClick={() => {
                      handleSaveEditOnly(idx);
                      onContinueNarrative(idx);
                    }}
                    className="px-3 py-1 text-xs font-cinzel bg-[var(--accent)] text-[var(--on-accent)] rounded hover:bg-[var(--accent-hover)] cursor-pointer font-bold shadow-xs flex items-center gap-1"
                    title="Guarda el texto corregido y le pide a la IA que continúe narrando desde aquí"
                  >
                    <Play className="w-3.5 h-3.5" /> Guardar y Continuar Relato
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
        <div
          className={
            m.role === 'user'
              ? 'bg-[var(--msg-user)] border border-[var(--user-border)] py-2 sm:py-2.5 px-3.5 sm:px-4 rounded-2xl text-[var(--text-primary)] max-w-[88%] sm:max-w-[80%] font-lora'
              : 'py-1 text-[var(--text-primary)] w-full max-w-[900px] font-lora text-left'
          }
        >
          {/* Cintillo Cinemático de Escena */}
          {isModel && sceneHUD && (
            <SceneHUDCard hud={sceneHUD} messageIndex={idx} project={project} />
          )}

          {/* Notas editoriales de mesa ([OOC: ...], [Nota de Mesa: ...]) integradas con calidez */}
          {isModel && oocNotes.length > 0 && (
            <div className="mb-3 rounded-r-lg border-l-2 border-l-[var(--bronze)]/70 bg-[var(--glass)] px-3.5 py-2 text-xs font-lora text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => setOocExpanded(v => !v)}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
                aria-expanded={oocExpanded}
              >
                <span className="inline-flex items-center gap-1.5 font-cinzel text-[10px] font-bold uppercase tracking-wider text-[var(--bronze)] group-hover:text-[var(--accent)] transition-colors">
                  <Feather className="w-3 h-3 shrink-0" aria-hidden="true" />
                  Nota de mesa
                </span>
                {oocExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
                )}
              </button>
              {oocExpanded && (
                <div className="mt-1.5 space-y-1 italic leading-relaxed text-[13px] text-[var(--text-secondary)]">
                  {oocNotes.map((note, nIdx) => (
                    <p key={`${idx}-ooc-${nIdx}`} className="m-0">
                      {note}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Recordatorios de «Pendiente: ...» integrados antes del arranque literario */}
          {isModel && pendingNotes.length > 0 && (
            <div className="mb-3 flex flex-col gap-1 px-1 text-[13px] font-lora italic text-[var(--text-secondary)]">
              {pendingNotes.map((item, pIdx) => (
                <div key={`${idx}-pend-${pIdx}`} className="flex items-baseline gap-2 leading-snug">
                  <Bookmark className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-75 translate-y-[2px]" aria-hidden="true" />
                  <span>
                    <span className="font-cinzel not-italic text-[10px] font-bold uppercase tracking-wider text-[var(--accent)] mr-1.5">
                      Pendiente
                    </span>
                    {item}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Filete carmesí fino entre el bloque de mesa/HUD y el arranque literario */}
          {isModel && hasEditorialHeader && (oocNotes.length > 0 || pendingNotes.length > 0 || hadSceneDividerAfterMeta) && (
            <div
              className="my-4 h-px w-full"
              style={{
                background:
                  'linear-gradient(90deg, transparent, var(--glass-border), var(--accent), var(--glass-border), transparent)'
              }}
              aria-hidden="true"
            />
          )}

          {/* ❓ LO QUE EL DIRECTOR TE ESTÁ PREGUNTANDO. Antes se borraba. */}
          {preguntasDeMesa.map((q, qIdx) => (
            <div
              key={`${idx}-preg-${qIdx}`}
              className="my-2 rounded-xl border border-sky-500/40 bg-[color-mix(in_srgb,var(--gem)_10%,var(--surface))] p-3 sm:p-3.5 flex items-start gap-3 font-lora shadow-xs"
            >
              <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 text-lg">
                ❓
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-cinzel font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300 mb-0.5">
                  El Director te pregunta
                </div>
                {/*
                  La pregunta va por el mismo renderizador que la prosa: el
                  Narrador escribe con negritas y enumera opciones, y pintarla
                  como texto plano dejaba los asteriscos a la vista y las
                  opciones apelmazadas en un ladrillo.
                */}
                <div className="text-sm text-[var(--text-primary)] break-words markdown-body">
                  <ReactMarkdown>{q}</ReactMarkdown>
                </div>
              </div>
            </div>
          ))}

          {isModel && isLastMessage && isGenerating && (m.content === 'Tirando dados...' || m.content === 'Pensando...') ? (
            <div className="flex items-center gap-3 py-3 px-1 text-[var(--accent)] animate-pulse">
              <div className="w-5 h-5 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin shrink-0" />
              <span className="font-cinzel text-xs sm:text-sm italic text-[var(--text-secondary)]">
                {m.content === 'Tirando dados...' ? 'El Narrador está hilvanando los hilos del destino y asimilando la escena...' : 'El Narrador está escribiendo...'}
              </span>
            </div>
          ) : (
            (() => {
              let firstTextSegmentRendered = false;
              return segments.map((seg, sIdx) => {
                if (seg.type === 'roll') {
                  return (
                    <div key={`${idx}-seg-${sIdx}`} className="my-2">
                      <RollBadgeCard roll={seg.roll} />
                    </div>
                  );
                }
                const formatted = (seg as any).formatted || seg.content;
                if (!formatted) return null;
                const useDropCapHere = enableSceneDropCap && !firstTextSegmentRendered;
                firstTextSegmentRendered = true;
                const dropCapTarget = useDropCapHere ? getDropCapTarget(formatted) : null;
                return (
                  <div key={`${idx}-seg-${sIdx}`} className="markdown-body narrative-body">
                    <ReactMarkdown components={createMarkdownComponents(dropCapTarget)}>
                      {formatted}
                    </ReactMarkdown>
                  </div>
                );
              });
            })()
          )}

          {invitaciones.length > 0 && isLastMessage && !isGenerating && (
            <div className="mt-3 flex flex-col gap-1.5">
              {invitaciones.map((pregunta, iIdx) => (
                <button
                  key={`${idx}-orac-${iIdx}`}
                  onClick={() => {
                    setPreguntaOraculo(pregunta);
                    setOraculoAbierto(true);
                  }}
                  className="group flex items-start gap-2 text-left text-sm text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                  title="Fija la probabilidad y deja que el dado decida"
                >
                  <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-60 group-hover:opacity-100" />
                  <span className="italic border-b border-dashed border-current/40">
                    {pregunta}
                  </span>
                </button>
              ))}
            </div>
          )}

          {rollRequests.length > 0 && (
            <div className="mt-3 flex flex-col gap-2">
              {rollRequests.map((req, rIdx) => {
                if (req.kind === 'story_cubes') {
                  const nCubes = req.cubeCount || 3;
                  const hasContext = req.skill && req.skill.toLowerCase() !== 'story cubes';
                  return (
                    <div
                      key={`${idx}-roll-${rIdx}`}
                      className="relative overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--bronze)_50%,transparent)] bg-[color-mix(in_srgb,var(--surface-soft)_78%,var(--bg-color))] border-l-[3px] border-l-[var(--bronze)] p-2.5 sm:p-3 shadow-xs flex flex-wrap items-center justify-between gap-2.5 font-lora"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[color-mix(in_srgb,var(--bronze)_18%,var(--surface))] text-[var(--bronze)] flex items-center justify-center shrink-0 shadow-xs border border-[color-mix(in_srgb,var(--bronze)_40%,transparent)]">
                          <Boxes className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-cinzel font-bold uppercase tracking-wider text-[var(--bronze)]">
                            Inspiración narrativa · Story Cubes
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-cinzel text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                              Tira {nCubes} {nCubes === 1 ? 'Story Cube' : 'Story Cubes'}
                            </span>
                            {hasContext && (
                              <span className="text-xs italic text-[var(--text-secondary)]">
                                — {req.skill}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {isLastMessage && !isGenerating && (
                        <div className="ml-auto flex items-center gap-1.5 flex-wrap">
                          <button
                            onClick={() => handleRollRequestClick(req, false)}
                            className="px-2.5 py-1.5 bg-[var(--surface)] hover:bg-[var(--glass)] text-[var(--text-primary)] rounded-lg font-cinzel text-xs font-bold border border-[var(--user-border)] flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                            title={`Tira ${nCubes} Story Cubes y añádelos a tu mensaje`}
                          >
                            <Boxes className="w-3.5 h-3.5 text-[var(--bronze)]" />
                            <span>Tirar {nCubes}</span>
                          </button>
                          <button
                            onClick={() => handleRollRequestClick(req, true)}
                            className="px-3 py-1.5 bg-gradient-to-r from-[var(--accent)] to-[var(--accent-hover)] hover:brightness-110 active:scale-95 text-[var(--on-accent)] rounded-lg font-cinzel text-xs font-bold shadow-xs border border-amber-200/30 flex items-center gap-1.5 transition-all cursor-pointer"
                            title={`Tira ${nCubes} Story Cubes y envía el resultado al Narrador`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Tirar y Enviar</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

                let dcBadgeClass = 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300';
                let dcDifficulty = 'Moderada';
                if (req.dc) {
                  if (req.dc <= 10) {
                    dcBadgeClass = 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300';
                    dcDifficulty = 'Fácil';
                  } else if (req.dc <= 15) {
                    dcBadgeClass = 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300';
                    dcDifficulty = 'Media';
                  } else if (req.dc <= 20) {
                    dcBadgeClass = 'bg-orange-500/15 border-orange-500/40 text-orange-700 dark:text-orange-300';
                    dcDifficulty = 'Difícil';
                  } else {
                    dcBadgeClass = 'bg-red-500/15 border-red-500/40 text-red-700 dark:text-red-300';
                    dcDifficulty = 'Muy difícil';
                  }
                }

                return (
                  <div
                    key={`${idx}-roll-${rIdx}`}
                    className="relative overflow-hidden rounded-lg border border-[var(--accent)]/35 bg-gradient-to-r from-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] via-[var(--surface)] to-[color-mix(in_srgb,var(--accent)_5%,var(--surface))] p-2.5 sm:p-3 shadow-xs flex flex-wrap items-center justify-between gap-2.5 font-lora"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-hover)] text-[var(--on-accent)] flex items-center justify-center shrink-0 shadow-xs border border-amber-300/30">
                        <Dices className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-cinzel font-bold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1">
                          <span>Desafío de Acción</span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-cinzel text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                            Tirada de {req.skill}
                          </span>
                          {req.dc && (
                            <span className={`text-[10px] font-cinzel font-bold px-1.5 py-0.5 rounded-full border ${dcBadgeClass}`}>
                              <span>CD {req.dc}</span>
                              <span className="opacity-70 text-[8px] font-normal">({dcDifficulty})</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isLastMessage && !isGenerating && (
                      <div className="ml-auto flex items-center gap-1.5 flex-wrap">
                        <button
                          onClick={() => handleRollRequestClick(req, false)}
                          className="px-2.5 py-1.5 bg-[var(--surface)] hover:bg-[color-mix(in_srgb,var(--surface)_80%,var(--accent))] text-[var(--text-primary)] rounded-lg font-cinzel text-xs font-bold border border-[var(--user-border)] flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                          title="Tira un d20 y añade el resultado al texto para que puedas redactar tu acción antes de enviar."
                        >
                          <Dices className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>Tirar</span>
                        </button>
                        <button
                          onClick={() => handleRollRequestClick(req, true)}
                          className="px-3 py-1.5 bg-gradient-to-r from-[var(--accent)] to-[var(--accent-hover)] hover:brightness-110 active:scale-95 text-[var(--on-accent)] rounded-lg font-cinzel text-xs font-bold shadow-xs border border-amber-200/30 flex items-center gap-1.5 transition-all cursor-pointer"
                          title="Tira un d20 y envía inmediatamente el resultado al Narrador en un solo clic."
                        >
                          <Flame className="w-3.5 h-3.5" />
                          <span>Tirar y Enviar</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <YouTubePreview content={m.content} />
          <SpotifyPreview content={m.content} />

          {isIncomplete && isLastMessage && !isGenerating && (
            <div className="mt-3 p-3 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-transparent text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-3 text-xs font-lora shadow-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/30">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  {/*
                    Decir POR QUÉ se cortó, cuando se sabe.
                    Un relato truncado se ve igual lo haya cortado Google o
                    haberse ido a otra aplicación a mitad de turno, y confundir
                    las dos cosas lleva a reintentar contra un modelo que no
                    tenía la culpa.
                  */}
                  <span className="font-cinzel font-bold text-amber-700 dark:text-amber-300 block">
                    {m.cortadoEnSegundoPlano
                      ? 'Se cortó al salir de la aplicación'
                      : 'Respuesta incompleta o interrumpida'}
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {m.cortadoEnSegundoPlano
                      ? 'Saliste a otra app mientras el Narrador escribía y el móvil congeló la página, así que la petición murió a medias. No ha fallado nada: lo escrito está guardado y se puede rematar aquí mismo.'
                      : 'El relato se interrumpió antes de concluir la escena. Complétalo para cerrar la narración limpiamente en este mismo mensaje sin duplicar chats.'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => onContinueNarrative(idx)}
                className="px-3 py-1.5 bg-gradient-to-r from-[var(--accent)] to-[var(--accent-hover)] text-[var(--on-accent)] rounded-lg font-cinzel font-bold text-xs shadow-xs hover:brightness-110 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                title="Continúa y concluye exactamente esta narración en este mismo mensaje sin duplicar el chat"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Continuar y Completar
              </button>
            </div>
          )}
        </div>
        {/*
          Antes cada mensaje del Narrador arrastraba una botonera de cinco
          botones con su raya de separación, y encima otra igual arriba. En
          una escena larga eso es más interfaz que relato.

          Ahora hay una sola barra, y solo se ve donde hace falta: en el
          último mensaje, que es el único donde «Rehacer» o «Continuar»
          significan algo. En los de más arriba se pide: con el ratón basta
          pasar por encima, y en el móvil se toca el punteado.
        */}
        {!isEditing && (
          <div className="mt-3 pt-2 border-t border-[var(--glass-border)]/45 w-full max-w-[900px] flex items-center gap-2.5">
            {turnNumber !== undefined && (
              <span
                className="text-[10px] font-cinzel font-semibold tracking-wider text-[var(--text-secondary)] opacity-75 px-1 select-none shrink-0"
                title={`Turno ${turnNumber} de este capítulo`}
              >
                T{turnNumber}
              </span>
            )}
            {!mostrarAcciones && (
              <button
                onClick={() => setAccionesAbiertas(true)}
                className="sm:hidden px-2 py-0.5 -ml-1 rounded text-[var(--text-secondary)] opacity-50 hover:opacity-100 cursor-pointer"
                title="Acciones de este mensaje"
                aria-label="Acciones de este mensaje"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            )}
            <div
              className={`${
                mostrarAcciones ? 'flex' : 'hidden sm:group-hover/msg:flex'
              } flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-cinzel`}
            >
              {isModel && (
                <>
                  <button
                    onClick={() => onRegenerateMessage(idx)}
                    disabled={isGenerating}
                    className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer disabled:opacity-40"
                    aria-label="Rehacer esta narración"
                    title="Rehacer esta narración (vuelve a tirar y genera una respuesta diferente)"
                  >
                    <RefreshCw className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">Rehacer</span>
                  </button>
                </>
              )}
              {!isModel && (
                <button
                  onClick={() => onRegenerateMessage(idx)}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer disabled:opacity-40"
                  aria-label="Re-tirar esta acción"
                  title="Re-ejecutar esta acción y generar nueva respuesta"
                >
                  <RefreshCw className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">Re-tirar</span>
                </button>
              )}
              <button
                onClick={() => handleStartEditing(idx, m.content)}
                disabled={isGenerating}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer disabled:opacity-40"
                aria-label="Editar el texto"
                title="Editar texto manualmente"
              >
                <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">Editar</span>
              </button>
              <button
                onClick={() => handleCopyMessage(idx, m.content)}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                aria-label="Copiar el texto"
                title="Copiar texto al portapapeles"
              >
                <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">{copiedIndex === idx ? 'Copiado' : 'Copiar'}</span>
              </button>
              <button
                onClick={() => handlePinMemory(idx, m.content)}
                disabled={isGenerating}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-purple-600 dark:hover:text-purple-400 transition-colors cursor-pointer disabled:opacity-40"
                aria-label="Fijar recuerdo o promesa a un PNJ"
                title="Fijar frase, promesa o momento en la memoria viva de un PNJ"
              >
                <Pin className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">Recordar</span>
              </button>
              <button
                onClick={() =>
                  setDeleteModal({ index: idx, role: m.role, isLast: isLastMessage })
                }
                disabled={isGenerating}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-red-700 transition-colors cursor-pointer disabled:opacity-40"
                title="Borrar o rebobinar la historia desde este punto"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            {/*
              El aviso de sincronización era una etiqueta con texto encima del
              mensaje, y en el móvil acababa metida en la botonera estorbando.
              Se quedó en una chispa al final de la fila… que resultó ser peor:
              un rayo tiene forma de alarma, y salía en casi todos los turnos
              para decir algo que no es una alarma, sino una confirmación. Leer
              una partida con un relámpago parpadeando en cada respuesta cansa.

              Un punto discreto dice lo mismo sin levantar la voz, y quien
              quiera el detalle lo toca igual.
            */}
            {hasSyncTags && (
              <span
                className="ml-auto shrink-0 flex items-center cursor-help"
                title={`Sincronizado en segundo plano: ${syncItems.join(', ')}`}
                aria-label={`Sincronizado en segundo plano: ${syncItems.join(', ')}`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-secondary)]/40" />
              </span>
            )}
          </div>
        )}
        </>
      )}
    </div>
  );
}, areChatMessageItemPropsEqual);

interface ChatMessagesListProps {
  messages: { role: 'user' | 'model'; content: string; cortadoEnSegundoPlano?: boolean }[];
  editingIndex: number | null;
  editDraft: string;
  setEditDraft: (v: string) => void;
  isGenerating: boolean;
  hasOracle: boolean;
  hits: number[];
  activeHit: number;
  copiedIndex: number | null;
  acciones: {
    handleCopyMessage: (idx: number, content: string) => void;
    handlePinMemory: (idx: number, content: string) => void;
    handleStartEditing: (idx: number, content: string) => void;
    handleCancelEditing: () => void;
    handleSaveEditOnly: (idx: number) => void;
    handleSaveAndRegenerate: (idx: number) => void;
    handleRollRequestClick: (req: RollRequest, autoSend?: boolean) => void;
    onContinueNarrative: (fromIndex?: number) => void;
    onRegenerateMessage: (index: number, updatedUserPrompt?: string) => void;
  };
  setDeleteModal: (v: { index: number; role: 'user' | 'model'; isLast: boolean } | null) => void;
  setPreguntaOraculo: (p: string) => void;
  setOraculoAbierto: (open: boolean) => void;
  project?: Project;
}

const ChatMessagesList = React.memo<ChatMessagesListProps>(({
  messages,
  editingIndex,
  editDraft,
  setEditDraft,
  isGenerating,
  hasOracle,
  hits,
  activeHit,
  copiedIndex,
  acciones,
  setDeleteModal,
  setPreguntaOraculo,
  setOraculoAbierto,
  project
}) => {
  const turnNumbers = React.useMemo(() => {
    let t = 0;
    return messages.map((m, i) => {
      if (i === 0 || m.role === 'user') {
        t++;
      }
      return t;
    });
  }, [messages]);

  return (
    <>
      {messages.map((m, idx) => {
        const isEditing = editingIndex === idx;
        const isLastMessage = idx === messages.length - 1;
        const isSearchHit = hits.length > 0 && hits[activeHit] === idx;

        return (
          <ChatMessageItem
            key={idx}
            m={m}
            idx={idx}
            turnNumber={turnNumbers[idx]}
            isEditing={isEditing}
            editDraft={isEditing ? editDraft : ''}
            setEditDraft={setEditDraft}
            isLastMessage={isLastMessage}
            isGenerating={isGenerating}
            hasOracle={hasOracle}
            isSearchHit={isSearchHit}
            copiedIndex={copiedIndex === idx ? idx : null}
            handleCopyMessage={acciones.handleCopyMessage}
            handlePinMemory={acciones.handlePinMemory}
            handleStartEditing={acciones.handleStartEditing}
            handleCancelEditing={acciones.handleCancelEditing}
            handleSaveEditOnly={acciones.handleSaveEditOnly}
            handleSaveAndRegenerate={acciones.handleSaveAndRegenerate}
            onContinueNarrative={acciones.onContinueNarrative}
            onRegenerateMessage={acciones.onRegenerateMessage}
            setDeleteModal={setDeleteModal}
            setPreguntaOraculo={setPreguntaOraculo}
            setOraculoAbierto={setOraculoAbierto}
            handleRollRequestClick={acciones.handleRollRequestClick}
            project={project}
          />
        );
      })}
    </>
  );
});

export const ChatView: React.FC<{
  chat?: Chat;
  chapterIndex: number;
  isGenerating: boolean;
  isStreaming?: boolean;
  /** Qué está pasando ahora mismo: reintentos, esperas, etc. */
  streamingStatus?: string;
  onStopGeneration?: () => void;
  onSendMessage: (text: string) => void;
  /** Devuelve el número sacado, para que la animación enseñe justo lo que se envía. */
  onRollDice: (sides: number) => number;
  /** Resuelve una petición de tirada del Narrador. Devuelve el d20 natural. */
  onRollRequest: (req: RollRequest) => number;
  /** Consulta al oráculo: la app tira, la jugadora fija la probabilidad. */
  onOracleAsk?: (pregunta: string, probabilidad: Probabilidad) => number;
  /** Dos tiradas para las tablas de significado. */
  onOracleMeaning?: () => string;
  /** Si no hay tablas subidas, el oráculo no tiene nada que consultar. */
  hasOracle?: boolean;
  onFileUpload: (files: File[]) => void;
  onExportPDF: () => void;
  onEditMessage: (index: number, newContent: string) => Promise<void> | void;
  onRegenerateMessage: (index: number, updatedUserPrompt?: string) => Promise<void> | void;
  onContinueNarrative: (fromIndex?: number) => Promise<void> | void;
  onSceneTransition?: (
    transitionPrompt: string,
    opciones?: OpcionesDeTransicion
  ) => Promise<void> | void;
  onDeleteMessage: (index: number, deleteSubsequent: boolean) => Promise<void> | void;
  onUpdatePlayerCharacter?: (pc: PlayerCharacter) => void;
  onOpenNovelReader?: () => void;
  isBackgroundSyncing?: boolean;
  project?: Project;
  files?: ProjectFile[];
  onUpdateProject?: (updater: Partial<Project> | ((prev: Project) => Partial<Project>)) => Promise<void> | void;
  onNavigateToDiary?: (absDay?: number) => void;
  isNearTokenLimit?: boolean;
  chatTokensCount?: number;
  onCreateNewChat?: () => void;
  onImportExternalChat?: () => void;
  onArchiveChatAsFile?: () => void;
  onUnarchiveChatAsFile?: () => void;
  isArchived?: boolean;
  onOpenMesa?: () => void;
  /** Si hay mensajes nuevos o reacciones espontáneas del DM sin leer en la Mesa. */
  tieneNovedadMesa?: boolean;
  /** Si este capítulo ya está cerrado, es decir, si hay otro después. */
  estaCerrado?: boolean;
  /** 📜 La entrada de la Bitácora del capítulo anterior, para el «Anteriormente en…». */
  anteriormente?: EntradaDeBitacora;
}> = ({
  chat,
  anteriormente,
  chapterIndex,
  isGenerating,
  isStreaming,
  streamingStatus,
  onStopGeneration,
  onSendMessage,
  onRollDice,
  onRollRequest,
  onOracleAsk,
  onOracleMeaning,
  hasOracle,
  onFileUpload,
  onExportPDF,
  onEditMessage,
  onRegenerateMessage,
  onContinueNarrative,
  onSceneTransition,
  onDeleteMessage,
  onUpdatePlayerCharacter,
  onOpenNovelReader,
  isBackgroundSyncing,
  project,
  onUpdateProject,
  isNearTokenLimit,
  chatTokensCount,
  onCreateNewChat,
  onImportExternalChat,
  onArchiveChatAsFile,
  onUnarchiveChatAsFile,
  isArchived,
  onOpenMesa,
  tieneNovedadMesa,
  estaCerrado
}) => {
  const [inputText, setInputText] = useState('');

  const appendToInput = (fragment: string) => {
    setInputText(prev => {
      const clean = prev.trim();
      return clean ? `${clean} ${fragment} ` : `${fragment} `;
    });
  };

  const handleSend = () => {
    if (!inputText.trim() || isGenerating) return;
    const text = inputText.trim();
    setInputText('');
    if (textareaRef.current) {
      textareaRef.current.style.height = '38px';
    }
    onSendMessage(text);
  };
  const [activeRoll, setActiveRoll] = useState<{ sides: number; result: number } | null>(null);
  const [oraculoAbierto, setOraculoAbierto] = useState(false);
  const [preguntaOraculo, setPreguntaOraculo] = useState('');
  const [probabilidad, setProbabilidad] = useState<Probabilidad>(PROBABILIDAD_POR_DEFECTO);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  // Buscador dentro del capítulo: a partir de cierto punto es imposible encontrar
  // qué dijo un PNJ sin recorrer cientos de mensajes a mano.
  const [editDraft, setEditDraft] = useState('');
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [deleteModal, setDeleteModal] = useState<{
    index: number;
    role: 'user' | 'model';
    isLast: boolean;
  } | null>(null);

  // Modal Roleplay: Pin / Recordar frase a un PNJ
  const [pinModal, setPinModal] = useState<{
    isOpen: boolean;
    messageIndex: number;
    text: string;
    selectedNpcId: string;
    tipo: 'promesa' | 'confidencia' | 'aprendizaje' | 'evolucion';
  } | null>(null);
  const [pinToast, setPinToast] = useState<string | null>(null);
  const [storyCubesAbierto, setStoryCubesAbierto] = useState(false);
  const [storyCubesCount, setStoryCubesCount] = useState<1 | 2 | 3>(3);
  const [storyCubesDrawn, setStoryCubesDrawn] = useState<StoryCubeFace[]>([]);
  const [storyCubesManual, setStoryCubesManual] = useState('');

  const handlePinMemory = useCallback((idx: number, content: string) => {
    let textoParaPin = '';
    const seleccion = window.getSelection()?.toString().trim();
    if (seleccion && seleccion.length > 2) {
      textoParaPin = seleccion;
    } else {
      const matchComillas = content.match(/«([^»]+)»/) || content.match(/"([^"]+)"/);
      if (matchComillas && matchComillas[1]) {
        textoParaPin = matchComillas[1].trim();
      } else {
        const clean = formatNarrativeText(content);
        const oraciones = clean.split(/[.\n]/).map(s => s.trim()).filter(Boolean);
        textoParaPin = oraciones.slice(0, 2).join('. ') + (oraciones.length > 2 ? '.' : '');
      }
    }

    const npcs = project?.memory?.npcs || [];
    let npcAdivinado = npcs[0]?.id || '';
    for (const n of npcs) {
      if (
        n.name.length > 2 &&
        (content.toLowerCase().includes(n.name.toLowerCase()) ||
          textoParaPin.toLowerCase().includes(n.name.toLowerCase()))
      ) {
        npcAdivinado = n.id;
        break;
      }
    }

    setPinModal({
      isOpen: true,
      messageIndex: idx,
      text: textoParaPin,
      selectedNpcId: npcAdivinado,
      tipo: 'promesa'
    });
  }, [project?.memory?.npcs]);

  const handleSavePinMemory = useCallback(async () => {
    if (!pinModal || !pinModal.text.trim() || !pinModal.selectedNpcId) return;

    const targetId = pinModal.selectedNpcId;
    const texto = pinModal.text.trim();
    const tipo = pinModal.tipo;

    if (onUpdateProject) {
      await onUpdateProject(prev => {
        const npcs = prev.memory?.npcs || [];
        const targetNpc = npcs.find(n => n.id === targetId);
        if (!targetNpc) return prev;

        const fechaStr = (calendarioValido(prev.calendar) && prev.currentDate)
          ? fechaLegible(prev.calendar, prev.currentDate)
          : undefined;

        const nuevoRecuerdo: RecuerdoEpisodicoNPC = {
          id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          fecha: fechaStr,
          capitulo: chat?.name,
          tipo,
          texto
        };

        const updatedRecuerdos = [...(targetNpc.recuerdosEpisodicos || []), nuevoRecuerdo];
        let updatedPromesas = [...(targetNpc.promesas || [])];
        let updatedConfidencias = [...(targetNpc.confidencias || [])];
        let updatedAprendizajes = [...(targetNpc.habilidadesAprendidas || [])];

        if (tipo === 'promesa' && !updatedPromesas.includes(texto)) {
          updatedPromesas.push(texto);
        } else if (tipo === 'confidencia' && !updatedConfidencias.includes(texto)) {
          updatedConfidencias.push(texto);
        } else if (tipo === 'aprendizaje' && !updatedAprendizajes.includes(texto)) {
          updatedAprendizajes.push(texto);
        }

        const updatedNpc: NPC = {
          ...targetNpc,
          recuerdosEpisodicos: updatedRecuerdos,
          promesas: updatedPromesas,
          confidencias: updatedConfidencias,
          habilidadesAprendidas: updatedAprendizajes
        };

        return {
          ...prev,
          memory: {
            ...prev.memory,
            npcs: npcs.map(n => n.id === updatedNpc.id ? updatedNpc : n)
          }
        };
      });

      const targetNpcName = (project?.memory?.npcs || []).find(n => n.id === targetId)?.name || 'el personaje';
      setPinToast(`¡Guardado en la memoria de ${targetNpcName}!`);
      setTimeout(() => setPinToast(null), 3500);
    }

    setPinModal(null);
  }, [pinModal, onUpdateProject, project?.memory?.npcs, chat?.name]);

  /*
   * Cuántas jornadas lleva el capítulo.
   *
   * No es un dato de cuota —lo que llena el envío son los mensajes, no los
   * días— sino de ritmo: un capítulo que abarca muchas jornadas es más difícil
   * de reconstruir en el calendario, porque hay que repartir lo que pasó entre
   * más días con las mismas pistas. Teniéndolo a la vista se decide cuándo
   * cerrar, en vez de descubrirlo cuando el diario ya salió torcido.
   *
   * Se recalcula solo cuando cambia el número de mensajes: leer los HUD de un
   * capítulo entero en cada tecla pulsada sería absurdo.
   */
  /*
   * El botón de jornadas pasa a abrirse.
   *
   * Enseñaba una cifra —«1 jornada»— y todo lo demás vivía en un `title`, que
   * en un móvil no existe: es un tooltip de ratón y esto se juega con el dedo.
   * Así que el dato que más se mira mientras se decide qué hacer —qué hora es,
   * qué día, qué tiempo hace— estaba a dos pantallas de distancia, en el
   * Calendario o en el Diario.
   *
   * Aquí, pegado al campo de escribir y al lado del botón de saltar el tiempo,
   * que es justo lo que se decide al mirarlo.
   */
  /*
   * Los roles invertidos son de ESTA campaña, no del navegador.
   *
   * Es un modo de juego, no una preferencia de la aplicación: en una partida
   * apetece llevar tú a los PNJs y en otra lo que se quiere es justo lo
   * contrario, que el reparto sorprenda. Guardarlo global haría que encenderlo
   * en una campaña lo encendiera en todas.
   */
  const [coNarrativa, setCoNarrativa] = useState(() => getStoredCoNarrativa(project?.id));
  useEffect(() => {
    setCoNarrativa(getStoredCoNarrativa(project?.id));
  }, [project?.id]);
  const hayMensajes = Boolean(chat?.messages && chat.messages.length > 0);
  const alternarCoNarrativa = () => {
    const siguiente = !coNarrativa;
    setCoNarrativa(siguiente);
    setStoredCoNarrativa(siguiente, project?.id);
  };
  // Modal de Salto de Tiempo / Cambio de Escena
  const [showTransitionModal, setShowTransitionModal] = useState(false);
  const handleOpenTransitionModal = useCallback(() => {
    setShowTransitionModal(true);
  }, []);
  const handleCloseTransitionModal = useCallback(() => {
    setShowTransitionModal(false);
  }, []);

  const lastMessage = chat?.messages && chat.messages.length > 0 ? chat.messages[chat.messages.length - 1] : null;
  const isLastMessageIncomplete = useMemo(() => {
    return Boolean(
      lastMessage &&
        lastMessage.role === 'model' &&
        isNarrativeIncomplete(lastMessage.content) &&
        parseRollRequests(lastMessage.content).length === 0 &&
        parsePreguntasDeMesa(lastMessage.content).length === 0
    );
  }, [lastMessage?.content, lastMessage?.role]);

  // Ventana rápida de emojis temáticos
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);

  /*
   * El buscador del capítulo, ahora dentro del menú «+».
   *
   * Vivía en la barra superior y allí no se usaba: ese es el sitio más escaso
   * de la aplicación y competía con el selector de Narrador, la hora y el
   * clima. Aquí abajo, en el menú de entrada, está al lado de adjuntar y
   * dictar —cosas que se hacen escribiendo, no leyendo— y no le quita hueco a
   * nada. La caja de búsqueda sigue apareciendo arriba cuando se abre, que es
   * donde tiene que estar para no tapar el texto que se busca.
   */
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [chronicleQuery, setChronicleQuery] = useState('');
  const [activeHit, setActiveHit] = useState(0);

  const normalise = (v: string) =>
    v
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const hits = React.useMemo(() => {
    const q = normalise(chronicleQuery.trim());
    if (q.length < 2 || !chat?.messages) return [] as number[];
    return chat.messages.map((m, i) => (normalise(m.content || '').includes(q) ? i : -1)).filter(i => i >= 0);
  }, [chronicleQuery, chat?.messages]);

  React.useEffect(() => {
    setActiveHit(0);
  }, [chronicleQuery]);

  const goToHit = (next: number) => {
    if (!hits.length) return;
    const idx = (next + hits.length) % hits.length;
    setActiveHit(idx);
    const el = document.getElementById(`msg-${hits[idx]}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Cerrar menú de opciones al hacer clic fuera
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    };
    if (isActionsMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isActionsMenuOpen]);

  const handleInsertEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart ?? inputText.length;
      const end = textarea.selectionEnd ?? inputText.length;
      const before = inputText.substring(0, start);
      const after = inputText.substring(end);
      const newText = `${before}${emoji}${after}`;
      setInputText(newText);

      // Reposicionar cursor después del emoji y mantener foco
      setTimeout(() => {
        textarea.focus();
        const newPos = start + emoji.length;
        textarea.setSelectionRange(newPos, newPos);
      }, 20);
    } else {
      setInputText(prev => (prev ? `${prev} ${emoji}` : emoji));
    }
  };

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (editingIndex === null) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chat?.messages?.length, isGenerating]);

  // El resultado lo decide App.tsx y nos lo devuelve: antes se tiraba dos veces
  // (una para la animación y otra para el texto) y enseñaban números distintos.
  const showRoll = (sides: number, result: number) => {
    setActiveRoll({ sides, result });
    setTimeout(() => {
      setActiveRoll(null);
    }, 2500);
  };

  const handleDieClick = (sides: number) => {
    const roll = onRollDice(sides);
    showRoll(sides, roll);
    appendToInput(`[Tirada d${sides}: ${roll}]`);
  };

  const handleRollRequestClick = (req: RollRequest, autoSend = false) => {
    if (req.kind === 'story_cubes') {
      const drawn = rollStoryCubes(req.cubeCount || 3);
      const context = req.skill && req.skill.toLowerCase() !== 'story cubes' ? req.skill : undefined;
      const resultadoTexto = formatStoryCubesResult(drawn, context);
      if (autoSend && !isGenerating) {
        const previo = inputText.trim();
        const textoFinal = previo ? `${previo}\n\n${resultadoTexto}` : resultadoTexto;
        setInputText('');
        if (textareaRef.current) {
          textareaRef.current.style.height = '38px';
        }
        onSendMessage(textoFinal);
      } else {
        appendToInput(resultadoTexto);
      }
      return;
    }

    const natural = onRollRequest(req);
    showRoll(20, natural);
    const resultadoTexto = formatRollResult(req, natural);
    if (autoSend && !isGenerating) {
      const previo = inputText.trim();
      const textoFinal = previo ? `${previo}\n\n${resultadoTexto}` : resultadoTexto;
      setInputText('');
      if (textareaRef.current) {
        textareaRef.current.style.height = '38px';
      }
      onSendMessage(textoFinal);
    } else {
      appendToInput(resultadoTexto);
    }
  };

  const handleRollStoryCubes = (count: 1 | 2 | 3) => {
    setStoryCubesCount(count);
    setStoryCubesDrawn(rollStoryCubes(count));
  };

  const handleInsertStoryCubes = (autoSend = false) => {
    if (storyCubesDrawn.length === 0) return;
    const texto = formatStoryCubesResult(storyCubesDrawn);
    setStoryCubesAbierto(false);
    setStoryCubesDrawn([]);
    if (autoSend && !isGenerating) {
      const previo = inputText.trim();
      const textoFinal = previo ? `${previo}\n\n${texto}` : texto;
      setInputText('');
      if (textareaRef.current) {
        textareaRef.current.style.height = '38px';
      }
      onSendMessage(textoFinal);
    } else {
      appendToInput(texto);
    }
  };

  const handleInsertManualStoryCubes = () => {
    const parsed = parseManualStoryCubes(storyCubesManual);
    if (parsed.length === 0) return;
    appendToInput(formatStoryCubesResult(parsed));
    setStoryCubesManual('');
    setStoryCubesAbierto(false);
  };

  const consultarOraculo = (pregunta: string) => {
    if (!onOracleAsk || !pregunta.trim()) return;
    const res = onOracleAsk(pregunta, probabilidad);
    showRoll(100, res);
    const consulta = nuevaConsulta(pregunta, probabilidad);
    consulta.resultado = res;
    consulta.doble = res % 11 === 0;
    appendToInput(formatoConsulta(consulta));
    setPreguntaOraculo('');
    setOraculoAbierto(false);
  };

  const handleOracleMeaningClick = () => {
    if (onOracleMeaning) {
      const significado = onOracleMeaning();
      appendToInput(significado);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files);
      onFileUpload(droppedFiles);
    }
  };

  const handleStartEditing = (idx: number, currentContent: string) => {
    setEditingIndex(idx);
    setEditDraft(currentContent);
  };

  const handleCancelEditing = () => {
    setEditingIndex(null);
    setEditDraft('');
  };

  const handleSaveEditOnly = async (idx: number) => {
    if (!editDraft.trim()) return;
    await onEditMessage(idx, editDraft.trim());
    setEditingIndex(null);
    setEditDraft('');
  };

  const handleSaveAndRegenerate = async (idx: number) => {
    if (!editDraft.trim()) return;
    const text = editDraft.trim();
    setEditingIndex(null);
    setEditDraft('');
    await onRegenerateMessage(idx, text);
  };

  const handleCopyMessage = async (idx: number, content: string) => {
    try {
      const cleanContent = formatNarrativeText(content);
      await navigator.clipboard.writeText(cleanContent || content);
      setCopiedIndex(idx);
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch (err) {
      console.error('Failed to copy text:', err);
    }
  };

  /**
   * Acciones de los mensajes con identidad fija.
   *
   * `ChatMessageItem` está envuelto en React.memo, pero el memo no servía de
   * nada: estos manejadores se creaban de nuevo en cada render, así que todas
   * sus props cambiaban de identidad y ningún mensaje se libraba de repintarse.
   * Mientras el Narrador escribe llega un fragmento cada pocos milisegundos, y
   * en cada uno se volvía a convertir a markdown el capítulo ENTERO. De ahí el
   * tirón en las escenas largas.
   *
   * La identidad se congela; el contenido no. Cada función de aquí no hace más
   * que reenviar a la última versión guardada en la referencia, que sí se
   * actualiza en cada render. Congelar las funciones de verdad habría sido peor
   * que el tirón: se quedarían mirando un estado viejo y regenerar un mensaje
   * trabajaría sobre una conversación que ya no existe.
   */
  const ultimasAcciones = useRef({
    handleCopyMessage,
    handlePinMemory,
    handleStartEditing,
    handleCancelEditing,
    handleSaveEditOnly,
    handleSaveAndRegenerate,
    handleRollRequestClick,
    onContinueNarrative,
    onRegenerateMessage
  });
  ultimasAcciones.current = {
    handleCopyMessage,
    handlePinMemory,
    handleStartEditing,
    handleCancelEditing,
    handleSaveEditOnly,
    handleSaveAndRegenerate,
    handleRollRequestClick,
    onContinueNarrative,
    onRegenerateMessage
  };

  const acciones = useMemo(
    () => ({
      handleCopyMessage: (idx: number, content: string) =>
        ultimasAcciones.current.handleCopyMessage(idx, content),
      handlePinMemory: (idx: number, content: string) =>
        ultimasAcciones.current.handlePinMemory(idx, content),
      handleStartEditing: (idx: number, content: string) =>
        ultimasAcciones.current.handleStartEditing(idx, content),
      handleCancelEditing: () => ultimasAcciones.current.handleCancelEditing(),
      handleSaveEditOnly: (idx: number) => ultimasAcciones.current.handleSaveEditOnly(idx),
      handleSaveAndRegenerate: (idx: number) => ultimasAcciones.current.handleSaveAndRegenerate(idx),
      handleRollRequestClick: (req: RollRequest, autoSend?: boolean) =>
        ultimasAcciones.current.handleRollRequestClick(req, autoSend),
      onContinueNarrative: (fromIndex?: number) => ultimasAcciones.current.onContinueNarrative(fromIndex),
      onRegenerateMessage: (index: number, updatedUserPrompt?: string) =>
        ultimasAcciones.current.onRegenerateMessage(index, updatedUserPrompt)
    }),
    []
  );

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex-1 flex flex-col h-full overflow-hidden bg-[var(--bg-color)] relative font-lora"
    >
      {/* Visual overlay when dragging files onto chat */}
      {isDraggingOver && (
        <div className="absolute inset-0 bg-amber-900/60 backdrop-blur-xs z-50 flex flex-col items-center justify-center text-white border-4 border-dashed border-amber-300 pointer-events-none animate-[fadeIn_0.15s_ease]">
          <Library className="w-12 h-12 mb-3 opacity-40" strokeWidth={1.5} />
          <h3 className="font-cinzel text-xl md:text-2xl font-bold">
            ¡Suelta los archivos para añadirlos a la campaña!
          </h3>
          <p className="text-sm opacity-90">
            Se procesarán todos los archivos juntos y estarán disponibles para el Narrador.
          </p>
        </div>
      )}

      {/* Top Header Bar: misma altura, posición y diseño que la barra de la Novela */}
      <div className="bg-[color-mix(in_srgb,var(--surface)_90%,transparent)] border-b border-[var(--glass-border)] px-3 sm:px-4 md:px-6 py-1 sm:py-2.5 flex justify-between items-center gap-2 md:gap-3 shadow-2xs shrink-0 z-10">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {/*
            Con quién hablas: el Narrador o el Director.

            Antes esto era «Jugar | Novela | Mesa», tres cosas juntas que no son
            la misma clase de cosa: dos son conversaciones y la tercera es una
            forma de leer lo ya escrito. Puestas en fila parecían tres pestañas
            equivalentes y no se entendía cuál hacía qué.

            Aquí quedan solo las dos conversaciones, que sí son alternativas
            reales: se habla con uno o con el otro. Leer en novela se ha ido con
            la lupa y la exportación, que es su sitio: herramientas para mirar el
            capítulo, no para jugarlo.
          */}
          <div className="inline-flex items-center rounded-lg border border-[var(--user-border)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] p-0.5 text-xs font-cinzel shadow-2xs shrink-0">
            <span
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded bg-[var(--accent)] text-[var(--on-accent)] font-bold shadow-xs"
              title="Modo de juego: escribes y el Narrador responde"
            >
              <Swords className="w-3.5 h-3.5" /> <span>Jugar</span>
            </span>
            {onOpenMesa && (
              <button
                onClick={onOpenMesa}
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--glass)] cursor-pointer transition-all relative"
                title="Hablar con el Director fuera de personaje: dudas de reglas, aclaraciones, ritmo. No narra ni hace pasar el tiempo."
                aria-label="Hablar con el Director fuera de personaje"
              >
                <Users className="w-3.5 h-3.5" /> <span>GM</span>
                {tieneNovedadMesa && (
                  <span className="relative flex h-2 w-2 ml-0.5" title="Nuevo comentario del Director en la Mesa">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 shadow-xs shadow-emerald-500/50"></span>
                  </span>
                )}
              </button>
            )}
          </div>



          {/* 🎬 Frentes paralelos: dónde está la cámara y cuánto lleva ahí. */}
          {(() => {
            const f = project?.memory?.frentes;
            if (!f || !chat || f.chatId !== chat.id) return null;
            const turnos = Math.max(0, (chat.messages || []).filter(m => m.role === 'model').length - f.desdeMensaje);
            const toca = turnos >= 3 && f.otros.length > 0;
            return (
              <>
                <span className="border-r border-[var(--glass-border)] h-4 inline shrink-0" />
                <span
                  className={`inline-flex items-center gap-1 min-h-[28px] pl-2 pr-1 rounded-full border text-[11px] font-cinzel font-bold shrink-0 whitespace-nowrap ${
                    toca
                      ? 'border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      : 'border-[var(--glass-border)] text-[var(--text-secondary)]'
                  }`}
                  title={`Cámara en: ${f.activo} (${turnos} ${turnos === 1 ? 'turno' : 'turnos'})${
                    f.otros.length ? `\nEsperan: ${f.otros.join(' · ')}` : ''
                  }${toca ? '\nToca corte de cámara: el Narrador ya lo sabe.' : ''}`}
                >
                  <span aria-hidden>🎬</span>
                  <span className="hidden sm:inline truncate max-w-[180px]">{f.activo}</span>
                  <span className="tabular-nums opacity-80">· {turnos}</span>
                  {toca && <span aria-hidden>⏳</span>}
                  {onUpdateProject && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject(p => ({ memory: { ...(p.memory as any), frentes: undefined } }))
                      }
                      aria-label="El grupo vuelve a estar junto"
                      title="El grupo vuelve a estar junto (quitar frentes)"
                      className="hidden sm:flex min-w-[24px] min-h-[24px] rounded-full items-center justify-center hover:bg-[var(--glass)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              </>
            );
          })()}

          <span className="border-r border-[var(--glass-border)] h-4 hidden sm:inline shrink-0" />

          <h3
            className="hidden sm:block font-cinzel text-sm md:text-base font-bold text-[var(--accent)] m-0 truncate"
            title={chat?.name || `Capítulo ${chapterIndex + 1}`}
          >
            {chat?.name || `Capítulo ${chapterIndex + 1}`}
          </h3>
        </div>

        {/* Acciones de la Crónica alineadas a la derecha */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Buscador dentro del capítulo */}
          {/* Leer en novela vive con las demás herramientas de mirar el capítulo. */}
          {onOpenNovelReader && (
            <button
              onClick={onOpenNovelReader}
              className="text-xs font-cinzel text-[var(--text-secondary)] hover:text-[var(--accent)] border border-[var(--user-border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] hover:bg-[var(--glass)] min-h-[32px] min-w-[32px] justify-center px-2 py-1 rounded-lg flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs"
              title="Leer la crónica en formato novela maquetada"
              aria-label="Modo novela"
            >
              <BookOpen className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={onExportPDF}
            disabled={isGenerating || !chat?.messages?.length}
            className="text-xs font-cinzel font-bold text-[var(--on-accent)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] min-h-[32px] min-w-[32px] justify-center px-2 py-1 rounded-lg cursor-pointer disabled:opacity-30 transition-all flex items-center gap-1.5 shadow-2xs"
            title="Exportar este capítulo como libro ilustrado en PDF"
            aria-label="Exportar PDF"
          >
            <Scroll className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* En pantallas estrechas no hay barra lateral visible, así que el estado del
          personaje se mantiene como franja plegable sobre la narración. */}
      {onUpdatePlayerCharacter && (
        <div className="md:hidden">
        </div>
      )}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 md:px-8 py-2 md:py-4 flex flex-col">
        {/* Columna de lectura: mismo ancho que la barra de escritura */}
        <div className="w-full max-w-[850px] mx-auto flex flex-col">
          {/* 🎬 TARJETA INTERACTIVA DE FRENTES PARALELOS */}
          {(() => {
            const f = project?.memory?.frentes;
            if (!f || !chat || f.chatId !== chat.id) return null;
            const turnos = Math.max(0, (chat.messages || []).filter(m => m.role === 'model').length - f.desdeMensaje);
            const toca = turnos >= 3 && f.otros.length > 0;
            return (
              <div className="mb-3 rounded-xl border border-amber-500/35 bg-gradient-to-r from-amber-950/25 via-[var(--surface)] to-amber-950/20 p-3 sm:p-4 shadow-sm backdrop-blur-xs flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap border-b border-amber-500/20 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      <Clapperboard className="w-4 h-4" />
                    </span>
                    <div>
                      <h4 className="font-cinzel font-bold text-xs sm:text-sm text-amber-800 dark:text-amber-300 m-0">
                        Frentes Paralelos <span className="font-sans font-normal opacity-75">(Split Party)</span>
                      </h4>
                      <p className="text-[10px] text-[var(--text-secondary)] m-0 font-cinzel">
                        Turno de cámara · Rotación de foco
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-cinzel font-bold px-2 py-0.5 rounded-md border ${
                        toca
                          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/50 animate-pulse'
                          : 'bg-[var(--surface-soft)] text-[var(--text-secondary)] border-[var(--glass-border)]'
                      }`}
                    >
                      {turnos} {turnos === 1 ? 'turno' : 'turnos'} en este foco
                    </span>
                    {onUpdateProject && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateProject(p => ({ memory: { ...(p.memory as any), frentes: undefined } }))
                        }
                        title="Finalizar frentes: el grupo vuelve a estar junto"
                        className="text-[10px] font-cinzel text-[var(--text-secondary)] hover:text-red-500 px-2 py-1 rounded border border-[var(--glass-border)] hover:border-red-400 cursor-pointer flex items-center gap-1 transition-all"
                      >
                        <X className="w-3 h-3" />
                        <span className="hidden sm:inline">Reunir grupo</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-[var(--text-primary)] font-cinzel">
                      <span className="text-amber-600 dark:text-amber-400 font-bold">En foco:</span>
                      <span className="font-semibold">{f.activo}</span>
                    </div>
                    {f.otros.length > 0 && (
                      <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5 flex-wrap">
                        <span className="font-cinzel text-amber-700/80 dark:text-amber-400/80 font-bold">Esperan:</span>
                        <span>{f.otros.join(' · ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                    {toca && (
                      <span className="text-[11px] text-amber-700 dark:text-amber-300 font-cinzel font-bold flex items-center gap-1">
                        ⏳ Toca corte de cámara
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const siguiente = f.otros[0] || 'el otro frente';
                        setInputText(prev =>
                          prev.trim()
                            ? `${prev}\n\n[Corte de cámara: pasamos al frente de ${siguiente}]`
                            : `[Corte de cámara: pasamos al frente de ${siguiente}]`
                        );
                        textareaRef.current?.focus();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 border border-amber-500/40 text-[11px] font-cinzel font-bold cursor-pointer transition-all flex items-center gap-1 shadow-2xs"
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      Alternar frente
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Chapter Header Ornamental */}
          <div className="text-center my-2 md:my-4 relative">
            <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-gradient-to-r from-transparent via-[var(--glass-border)] to-transparent" />
            <div className="inline-block relative bg-[var(--bg-color)] px-4">
              <h2 className="font-cinzel text-base sm:text-lg md:text-xl text-[var(--accent)] font-bold tracking-wider m-0">
                {chat?.name || `Capítulo ${chapterIndex + 1}`}
              </h2>
              {chat?.messages && chat.messages.length > 0 && (
                <div className="mt-1 flex items-center justify-center gap-2 text-[11px] font-cinzel text-[var(--text-secondary)] opacity-80 select-none">
                  <span className="font-semibold text-[var(--accent)]">
                    {(() => {
                      let t = 0;
                      chat.messages.forEach((m, i) => {
                        if (i === 0 || m.role === 'user') t++;
                      });
                      return t === 1 ? '1 turno jugado' : `${t} turnos jugados`;
                    })()}
                  </span>
                  <span>•</span>
                  <span>{chat.messages.length} mensajes</span>
                </div>
              )}
              {isBackgroundSyncing && (
                <div className="mt-1.5">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] font-cinzel font-semibold animate-pulse shadow-2xs"
                    title="El Narrador está asimilando nuevos detalles para las fichas y el diario..."
                  >
                    <RefreshCw className="w-3 h-3 animate-spin" /> Actualizando memoria...
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Message List */}
          {/*
            EL HUECO GRANDE SEPARA TURNOS, NO MENSAJES.

            Antes había 24-32 px entre CADA mensaje, y eso trata igual a dos
            cosas que no lo son: la acción de la jugadora y la narración que la
            contesta son un mismo latido, y separarlas tanto como se separa un
            turno del siguiente deja la crónica desarmada —sobre todo cuando
            entre medias caen tarjetas de escena y de tirada, que traen su
            propio aire—.

            Ahora el ritmo base es corto y el respiro va delante de cada
            intervención de la jugadora, que es donde de verdad empieza algo.
          */}
          <div className="flex flex-col gap-2.5 md:gap-3 pb-4">
            {anteriormente && (
              <AnteriormenteEn
                key={anteriormente.id}
                entrada={anteriormente}
                empezado={(chat?.messages || []).some(m => m.role === 'model')}
              />
            )}
            {!chat?.messages || chat.messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-6 sm:py-10 px-4 max-w-md mx-auto">
                <div className="w-12 h-12 rounded-full border border-[var(--accent)]/30 bg-[color-mix(in_srgb,var(--surface)_60%,transparent)] flex items-center justify-center mb-3 shadow-2xs">
                  <Scroll className="w-6 h-6 text-[var(--accent)]" />
                </div>
                <h3 className="font-cinzel font-bold text-sm sm:text-base text-[var(--accent)] mb-1">
                  El pergamino aguarda
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] italic font-lora leading-relaxed">
                  Escribe la primera acción de tu personaje o espera a que el Narrador inicie el relato automáticamente.
                </p>
                {onImportExternalChat && (
                  <button
                    type="button"
                    onClick={onImportExternalChat}
                    className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--accent)]/40 bg-[color-mix(in_srgb,var(--surface)_75%,transparent)] hover:border-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] text-[var(--accent)] font-cinzel text-xs font-bold cursor-pointer transition-colors shadow-2xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importar chat de Gemini
                  </button>
                )}
              </div>
            ) : (
              <ChatMessagesList
                messages={chat.messages}
                editingIndex={editingIndex}
                editDraft={editDraft}
                setEditDraft={setEditDraft}
                isGenerating={isGenerating}
                hasOracle={Boolean(hasOracle)}
                hits={hits}
                activeHit={activeHit}
                copiedIndex={copiedIndex}
                acciones={acciones}
                setDeleteModal={setDeleteModal}
                setPreguntaOraculo={setPreguntaOraculo}
                setOraculoAbierto={setOraculoAbierto}
                project={project}
              />
            )}
            <div ref={chatEndRef} />
          </div>
        </div>
      </div>

      {/* Input area */}
      {/*
        El sello de cierre.

        Un capítulo cerrado no se distinguía de uno en curso: se abría y tenía
        el mismo aspecto, con su campo de escribir esperando, aunque la partida
        siguiera tres capítulos más adelante. Aquí queda claro dónde termina lo
        vivido, en la misma línea donde el relato da paso a los controles.
      */}
      {(estaCerrado || isArchived) && (
        <div className="px-2.5 sm:px-4 md:px-8 pt-3">
          <div className="max-w-[900px] mx-auto flex items-center justify-between gap-2 sm:gap-3 text-[var(--accent)]">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[var(--accent)]/35" />
            <div className="flex items-center gap-2 shrink-0">
              <span className="flex items-center gap-1.5 font-cinzel text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.18em] opacity-75">
                {isArchived ? <Library className="w-3.5 h-3.5" /> : <BookCheck className="w-3.5 h-3.5" />}
                {isArchived ? 'Capítulo archivado' : 'Fin del capítulo'}
              </span>
              {onUnarchiveChatAsFile && isArchived && (
                <button
                  type="button"
                  onClick={onUnarchiveChatAsFile}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-cinzel font-bold rounded-full bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent)] hover:text-[var(--on-accent)] transition-all cursor-pointer border border-[var(--accent)]/30 active:scale-95 shadow-2xs"
                  title="Desmarcar capítulo archivado para volver a él y seguir jugando"
                >
                  <ArchiveRestore className="w-3 h-3 shrink-0" />
                  <span>Desmarcar para seguir jugando</span>
                </button>
              )}
            </div>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[var(--accent)]/35" />
          </div>
        </div>
      )}

      <div className="px-2.5 sm:px-4 md:px-8 pt-2.5 pb-4 md:py-5 border-t border-dashed border-[var(--glass-border)] bg-gradient-to-t from-[color-mix(in_srgb,var(--sidebar-bg)_95%,transparent)] to-transparent">
        {/* Mientras narra: aviso discreto y botón de detener, sin tapar el texto */}
        {isStreaming && (
          <div className="max-w-[900px] mx-auto mb-2 flex items-center justify-center gap-3">
            <span className="flex items-center gap-2 text-[11px] font-cinzel text-[var(--text-secondary)] italic text-center">
              <span className="inline-block w-3 h-3 shrink-0 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
              {streamingStatus || 'El Narrador está escribiendo...'}
            </span>
            {onStopGeneration && (
              <button
                onClick={onStopGeneration}
                className="text-[11px] font-cinzel font-bold text-red-800 hover:text-white hover:bg-red-700 border border-red-300 bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] px-3 py-1 rounded-full shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
                title="Detener la narración y conservar lo que lleva escrito"
              >
                <Square className="w-3 h-3" /> Detener
              </button>
            )}
          </div>
        )}

        {/*
          Salto de tiempo y continuar narración.

          Los dos rótulos enteros —«Salto de Tiempo / Escena» y «Continuar
          Narración»— no caben juntos en una pantalla de móvil, así que el
          `flex-wrap` los apilaba uno encima del otro y se comían dos filas
          justo encima del campo de escribir, que es donde menos sitio sobra.

          Primero se probó acortando los rótulos, y dejó de valer al añadir el
          tercer botón: tres nombres cortos tampoco caben. Así que en pantalla
          estrecha se quedan SOLO los iconos, y el texto vuelve en cuanto hay
          ancho.

          Lo que decide qué se puede quitar es qué lleva información: de los
          tres, el único que la lleva es la píldora de jornada —qué día es y
          dónde estás—, y esa conserva su texto. Los otros dos son acciones, y
          una acción no necesita su nombre al lado ocupando media fila. Quedan
          el `title` y el `aria-label`, y el de co-narrativa además se rellena
          de color cuando está encendido, que se ve mejor que la palabra.
        */}
        {/*
          LA CAJA DE BÚSQUEDA, ENCIMA DEL COMPOSITOR Y NO EN LA CABECERA.
          Se abre desde el menú «+», pero aparece aquí: buscando se mira la
          conversación, así que la caja tiene que estar en un borde y no en
          medio. Abajo además cae cerca del pulgar, que es desde donde se
          escribe y se navega entre resultados.
        */}
        {isSearchOpen && (
          <div className="max-w-[900px] mx-auto mb-2 flex items-center gap-1.5 bg-[var(--bg-color)] border border-[var(--user-border)] rounded-lg px-2 py-1.5 shadow-2xs">
            <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
            <input
              autoFocus
              value={chronicleQuery}
              onChange={e => setChronicleQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') goToHit(e.shiftKey ? activeHit - 1 : activeHit + 1);
                if (e.key === 'Escape') {
                  setIsSearchOpen(false);
                  setChronicleQuery('');
                }
              }}
              placeholder="Buscar en este capítulo..."
              className="bg-transparent outline-none text-xs font-lora flex-1 min-w-0"
            />
            {chronicleQuery.trim().length > 1 && (
              <span className="text-[11px] text-[var(--text-secondary)] tabular-nums shrink-0">
                {hits.length ? `${activeHit + 1}/${hits.length}` : '0'}
              </span>
            )}
            <button
              onClick={() => goToHit(activeHit - 1)}
              disabled={!hits.length}
              className="px-1.5 min-h-[28px] text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-30 cursor-pointer"
              title="Anterior"
            >
              ↑
            </button>
            <button
              onClick={() => goToHit(activeHit + 1)}
              disabled={!hits.length}
              className="px-1.5 min-h-[28px] text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-30 cursor-pointer"
              title="Siguiente"
            >
              ↓
            </button>
            <button
              onClick={() => {
                setIsSearchOpen(false);
                setChronicleQuery('');
              }}
              className="px-1.5 min-h-[28px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
              title="Cerrar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/*
          La fila sale aunque el capítulo esté en blanco.
          Estaba atada a «tiene mensajes», y con eso la co-narrativa —que es un
          MODO, no una acción sobre lo ya escrito— desaparecía justo al empezar
          un capítulo nuevo: si quieres abrir narrando tú algo de un PNJ, que es
          para lo que existe, el interruptor no estaba. Lo que sí depende de
          que haya algo escrito —continuar la narración— se gestiona en su
          propio botón, no escondiendo la fila entera.
        */}
        {!isGenerating && (
          // `flex-wrap`: en el móvil eran tres botones en una fila que no da de
          // sí, y el tercero se salía de la pantalla sin forma de pulsarlo.
          <div className="max-w-[900px] mx-auto mb-2 flex flex-wrap justify-between items-center gap-2">
            {/*
              Las jornadas del capítulo, donde se puede hacer algo al respecto.

              Aquí y no en la cabecera: en el móvil el nombre del capítulo está
              escondido y el encabezado ornamental queda arriba del todo, así
              que habría que subir a buscarlo. Esta fila está pegada al campo de
              escribir y tiene al lado las dos salidas —saltar el tiempo o
              cerrar el capítulo—, que es justo lo que se decide al mirarlo.
            */}
            {/*
              ⚠️ EL BOTÓN NO SE ESCONDE PORQUE EL CAPÍTULO ACABE DE EMPEZAR.
              Antes se ocultaba mientras no hubiera ninguna jornada contada, y
              en el primer turno de un capítulo nuevo eso es SIEMPRE: no hay
              todavía ningún HUD fechado que contar. Justo entonces desaparecía
              lo único que enseña la hora, el clima, el sitio y el trayecto
              abierto —con su botón para cerrarlo—, que es cuando más falta
              hace. La cuenta de jornadas es un dato del desplegable, no su
              motivo de existir: mientras haya calendario, el botón está.
            */}

            <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              onClick={handleOpenTransitionModal}
              className="shrink-0 min-h-[36px] min-w-[36px] justify-center text-xs font-cinzel font-bold text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] border border-[var(--user-border)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] px-3 py-1 rounded-full shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              aria-label="Salto de tiempo o de escena"
              title="Avanzar el reloj (descanso largo/corto, horas, días) o cambiar de escenario"
            >
              <FastForward className="w-4 h-4 shrink-0" />
            </button>
            <button
              onClick={alternarCoNarrativa}
              aria-pressed={coNarrativa}
              aria-label="Co-narrativa: llevar también a los PNJs"
              className={`shrink-0 min-h-[36px] min-w-[36px] justify-center text-xs font-cinzel font-bold px-3 py-1 rounded-full shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 border ${
                coNarrativa
                  ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] border-[var(--user-border)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)]'
              }`}
              title={
                coNarrativa
                  ? 'Co-narrativa ACTIVADA: lo que narres de un PNJ es canon y el Narrador construye encima en vez de reescribirlo. Pulsa para devolverle el reparto entero.'
                  : 'Co-narrativa: enciéndela para llevar tú también a los PNJs —ponerles una frase en la boca, describir cómo reaccionan— y que el Narrador lo respete como canon en vez de reescribirlo a su manera.'
              }
            >
              <Drama className="w-4 h-4 shrink-0" />
            </button>
            {hayMensajes && !isLastMessageIncomplete && (
              <button
                onClick={() => onContinueNarrative()}
                className="shrink-0 min-h-[36px] min-w-[36px] justify-center text-xs font-cinzel font-bold text-[var(--accent)] hover:text-[var(--on-accent)] hover:bg-[var(--accent)] border border-[var(--user-border)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] px-3 py-1 rounded-full shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                aria-label="Continuar la narración"
                title="Pide al Narrador que continúe narrando la escena actual sin escribir un nuevo mensaje"
              >
                <Play className="w-4 h-4 shrink-0" />
              </button>
            )}
            </div>
          </div>
        )}

        {/* Dice Bar & Roll Result */}
        <div className="max-w-[900px] mx-auto mb-2 flex flex-col items-center gap-2">
          {activeRoll && (
            <div className="animate-[bounce_1s_infinite] bg-gradient-to-r from-[var(--surface)] via-[var(--bg-color)] to-[var(--surface)] text-[var(--text-primary)] px-4 py-2 rounded-2xl shadow-xl shadow-black/25 border-2 border-[var(--accent)] flex items-center gap-3 z-30">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-cinzel font-bold text-xs sm:text-sm shadow-md border ${
                activeRoll.result === 20 && activeRoll.sides === 20
                  ? 'bg-gradient-to-br from-amber-400 to-amber-600 border-amber-300 text-amber-950 shadow-amber-500/40'
                  : activeRoll.result === 1 && activeRoll.sides === 20
                    ? 'bg-gradient-to-br from-red-500 to-red-700 border-red-300 text-white shadow-red-500/40'
                    : 'bg-gradient-to-br from-[var(--accent)] to-[var(--accent-hover)] border-amber-300/40 text-[var(--on-accent)] shadow-amber-900/30'
              }`}>
                {activeRoll.sides === 20 ? 'd20' : `d${activeRoll.sides}`}
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="font-cinzel text-xs font-semibold text-[var(--text-secondary)]">Resultado:</span>
                  <span className={`font-cinzel text-lg sm:text-xl font-black ${
                    activeRoll.result === 20 && activeRoll.sides === 20
                      ? 'text-amber-500 dark:text-amber-300 drop-shadow-sm'
                      : activeRoll.result === 1 && activeRoll.sides === 20
                        ? 'text-red-500 dark:text-red-400 drop-shadow-sm'
                        : 'text-[var(--accent)]'
                  }`}>
                    {activeRoll.result}
                  </span>
                  {activeRoll.result === 20 && activeRoll.sides === 20 && (
                    <span className="text-[10px] font-cinzel font-bold bg-amber-400/25 text-amber-600 dark:text-amber-300 border border-amber-400/50 px-2 py-0.5 rounded-full shadow-xs">
                      ¡Éxito Crítico!
                    </span>
                  )}
                  {activeRoll.result === 1 && activeRoll.sides === 20 && (
                    <span className="text-[10px] font-cinzel font-bold bg-red-400/25 text-red-600 dark:text-red-300 border border-red-400/50 px-2 py-0.5 rounded-full shadow-xs">
                      ¡Pifia!
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-[var(--text-secondary)] font-lora italic">Añadido automáticamente a tu mensaje</span>
              </div>
            </div>
          )}

          {/* Consulta al oráculo. La probabilidad la pones tú: si la pusiera el
              Narrador, elegiría la que le conviene y el oráculo sería decorado. */}
          {hasOracle && oraculoAbierto && (
            <div className="w-full max-w-[900px] rounded-xl border border-indigo-400/50 bg-gradient-to-b from-indigo-500/10 via-[var(--surface-soft)] to-[var(--surface-soft)] p-3.5 space-y-2.5 shadow-lg shadow-indigo-950/10">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-cinzel text-xs font-bold text-indigo-700 dark:text-indigo-300">
                  <Sparkles className="w-4 h-4 text-indigo-500 animate-pulse" /> Consulta al Oráculo
                </span>
                <button
                  onClick={() => setOraculoAbierto(false)}
                  className="text-[var(--text-secondary)] hover:text-indigo-600 dark:hover:text-indigo-300 cursor-pointer p-1 rounded hover:bg-indigo-500/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <input
                value={preguntaOraculo}
                onChange={e => setPreguntaOraculo(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') consultarOraculo(preguntaOraculo);
                }}
                autoFocus
                placeholder="Pregunta de sí o no. Ej: «¿El tabernero oculta un pasadizo secreto?»"
                className="w-full bg-[var(--bg-color)] border border-indigo-300/40 rounded-lg px-3 py-2 text-sm font-lora outline-none focus:border-indigo-500 shadow-inner"
              />

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={probabilidad}
                  onChange={e => setProbabilidad(e.target.value)}
                  className="bg-[var(--bg-color)] border border-indigo-300/40 rounded-lg px-2.5 py-1.5 text-xs font-cinzel outline-none focus:border-indigo-500 cursor-pointer shadow-xs"
                  title="Cómo de probable te parece que la respuesta sea SÍ"
                >
                  {PROBABILIDADES.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => consultarOraculo(preguntaOraculo)}
                  disabled={!preguntaOraculo.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-purple-600 px-3.5 py-1.5 font-cinzel text-xs font-bold text-white shadow-md shadow-indigo-600/30 hover:brightness-110 disabled:opacity-40 cursor-pointer transition-all"
                >
                  <Dices className="w-3.5 h-3.5" /> Tirar d100 y Preguntar
                </button>

                {onOracleMeaning && (
                  <button
                    onClick={handleOracleMeaningClick}
                    className="ml-auto rounded-lg border border-teal-400/40 bg-teal-500/10 px-3 py-1.5 font-cinzel text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 hover:border-teal-400 cursor-pointer transition-all shadow-xs"
                    title="Dos tiradas en tus tablas de significado, sin pregunta de sí o no"
                  >
                    Descubrir significado
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Panel desplegable de Story Cubes (1 a 3 cubos digitales o físicos de mesa) */}
          {storyCubesAbierto && (
            <div className="w-full max-w-[900px] rounded-xl border border-[color-mix(in_srgb,var(--bronze)_50%,transparent)] bg-[color-mix(in_srgb,var(--surface-soft)_88%,var(--bg-color))] p-3.5 space-y-3 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-cinzel text-xs font-bold uppercase tracking-[0.06em] text-[var(--bronze)]">
                  <Boxes className="w-4 h-4 shrink-0" /> Story Cubes
                </span>
                <button
                  type="button"
                  onClick={() => setStoryCubesAbierto(false)}
                  className="text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer p-1 rounded hover:bg-[var(--glass)] transition-colors"
                  aria-label="Cerrar panel de Story Cubes"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {([1, 2, 3] as const).map(n => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleRollStoryCubes(n)}
                    className={`rounded-lg px-3 py-1.5 font-cinzel text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                      storyCubesDrawn.length === n && storyCubesCount === n
                        ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface))] text-[var(--accent)] shadow-xs'
                        : 'border-[var(--user-border)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                    }`}
                  >
                    <Boxes className="w-3.5 h-3.5" />
                    <span>Tirar {n} {n === 1 ? 'cubo' : 'cubos'}</span>
                  </button>
                ))}
                {storyCubesDrawn.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleRollStoryCubes(storyCubesCount)}
                    className="rounded-lg px-2.5 py-1.5 font-cinzel text-xs text-[var(--text-secondary)] hover:text-[var(--accent)] border border-[var(--glass-border)] hover:bg-[var(--glass)] transition-colors cursor-pointer flex items-center gap-1"
                    title="Volver a tirar estos cubos"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-tirar</span>
                  </button>
                )}
              </div>

              {storyCubesDrawn.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-[var(--glass-border)]">
                  <div className="flex flex-wrap gap-2">
                    {storyCubesDrawn.map((cube, i) => (
                      <span
                        key={`${cube.id}-${i}`}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[color-mix(in_srgb,var(--bronze)_50%,transparent)] bg-[var(--surface)] text-xs sm:text-sm font-cinzel font-bold text-[var(--text-primary)] shadow-2xs"
                      >
                        <span className="text-[10px] text-[var(--accent)] opacity-80">{i + 1}</span>
                        <span>{cube.label}</span>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      onClick={() => handleInsertStoryCubes(false)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--user-border)] bg-[var(--surface)] hover:bg-[var(--glass)] font-cinzel text-xs font-bold text-[var(--text-primary)] cursor-pointer transition-colors"
                    >
                      Añadir al mensaje
                    </button>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => handleInsertStoryCubes(true)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-cinzel text-xs font-bold shadow-xs cursor-pointer transition-colors disabled:opacity-50"
                    >
                      Enviar
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1.5 border-t border-[var(--glass-border)]">
                <input
                  value={storyCubesManual}
                  onChange={e => setStoryCubesManual(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleInsertManualStoryCubes();
                    }
                  }}
                  placeholder="¿Tiraste cubos físicos? Escribe los símbolos (ej. llave, cuervo, puente)"
                  className="flex-1 min-w-[200px] bg-[var(--bg-color)] border border-[var(--glass-border)] rounded-lg px-2.5 py-1.5 text-xs font-lora outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  disabled={!storyCubesManual.trim()}
                  onClick={handleInsertManualStoryCubes}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--user-border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:text-[var(--accent)] font-cinzel text-[11px] font-bold text-[var(--text-primary)] cursor-pointer transition-colors disabled:opacity-40"
                >
                  Añadir físicos
                </button>
              </div>
            </div>
          )}

          {/*
            Barra de dados.

            Estaba en una sola fila con desbordamiento horizontal y la barra de
            desplazamiento oculta. En el móvil, que es donde más se juega, la
            fila no cabe: el oráculo, siete dados y el interruptor de tiradas de
            PNJs suman bastante más que la pantalla, así que lo último se salía
            por la derecha y no había nada que lo indicara —la barra estaba
            escondida a propósito—. El botón de PNJs, sencillamente, no existía
            para quien no supiera que había que deslizar.

            Ahora en pantalla estrecha se reparte en dos filas y todo queda a la
            vista y al alcance del pulgar. Desde `sm` vuelve a caber en una sola
            y se centra como antes.
          */}
          <div className="w-full flex flex-wrap justify-center gap-1.5 sm:flex-nowrap sm:gap-1.5 md:gap-2 items-center sm:justify-center sm:overflow-x-auto no-scrollbar scrollbar-none py-0.5 px-0.5">
            {hasOracle && (
              <button
                onClick={() => {
                  setStoryCubesAbierto(false);
                  setOraculoAbierto(v => !v);
                }}
                className={`shrink-0 rounded-lg px-2 sm:px-3 py-1 text-xs font-cinzel font-semibold border transition-all shadow-xs cursor-pointer flex items-center gap-1.5 ${
                  oraculoAbierto
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-indigo-500/30'
                    : 'bg-[var(--msg-user)] text-indigo-700 dark:text-indigo-300 border-indigo-300/40 hover:border-indigo-400 hover:bg-indigo-500/15 hover:scale-105 active:scale-95'
                }`}
                title="Consultar tus tablas de oráculo"
                aria-label="Oráculo"
              >
                <Sparkles className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Oráculo</span>
              </button>
            )}

            {/*
              Los dados iban cada uno de un color —ámbar, morado, azul, verde,
              rosa, naranja, turquesa— y esa fila de arcoíris era lo más
              llamativo de una pantalla que por lo demás imita un pergamino.
              Ahora comparten el tono del resto de la interfaz y solo destaca el
              d20, que es el que se toca en casi todas las tiradas; los demás se
              distinguen por su etiqueta, que para eso está en negrita.
            */}
            {[
              { sides: 20, label: 'd20', heroe: true },
              { sides: 12, label: 'd12' },
              { sides: 10, label: 'd10' },
              { sides: 8, label: 'd8' },
              { sides: 6, label: 'd6' },
              { sides: 4, label: 'd4' },
              { sides: 100, label: 'd100' }
            ].map(d => (
              <button
                key={d.sides}
                onClick={() => handleDieClick(d.sides)}
                className={`shrink-0 rounded-lg px-2 sm:px-3 py-1 text-xs font-cinzel font-bold border transition-all shadow-xs cursor-pointer hover:scale-105 active:scale-95 ${
                  d.heroe
                    ? 'border-[var(--accent)] text-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] hover:bg-[color-mix(in_srgb,var(--accent)_20%,transparent)]'
                    : 'border-[var(--user-border)] text-[var(--text-primary)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] hover:bg-[var(--glass)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                }`}
                title={`Tirar dado de ${d.sides} caras y añadir al mensaje`}
                aria-label={d.label}
              >
                {d.label}
              </button>
            ))}

            {/* Story Cubes narrativos (1 a 3 cubos) */}
            <button
              type="button"
              onClick={() => {
                setOraculoAbierto(false);
                setStoryCubesAbierto(v => !v);
              }}
              className={`shrink-0 rounded-lg px-2 sm:px-2.5 py-1 text-xs font-cinzel font-bold border transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5 hover:scale-105 active:scale-95 ${
                storyCubesAbierto
                  ? 'border-[var(--bronze)] text-[var(--on-accent)] bg-[var(--bronze)] shadow-sm'
                  : 'border-[color-mix(in_srgb,var(--bronze)_50%,transparent)] text-[var(--bronze)] bg-[color-mix(in_srgb,var(--bronze)_10%,var(--surface))] hover:border-[var(--accent)] hover:text-[var(--accent)]'
              }`}
              title="Tirar 1 a 3 Story Cubes (digitales o registrar cubos físicos)"
              aria-label="Story Cubes"
            >
              <Boxes className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Cubes</span>
            </button>

            {/* Acceso directo a Tiradas de PNJs y DM Manuales */}
            {onUpdateProject && (
              <button
                type="button"
                onClick={() => {
                  onUpdateProject(prev => ({
                    manualDmRolls: !prev.manualDmRolls
                  }));
                }}
                className={`shrink-0 rounded-lg px-2 sm:px-2.5 py-1 text-xs font-cinzel font-bold border transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5 hover:scale-105 active:scale-95 ml-1 min-w-[34px] sm:min-w-0 ${
                  project?.manualDmRolls
                    ? 'border-amber-600 text-amber-950 dark:text-amber-100 bg-amber-500/25 ring-1 ring-amber-500/60'
                    : 'border-[var(--user-border)] text-[var(--text-secondary)] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                }`}
                title={
                  project?.manualDmRolls
                    ? 'Tiradas de PNJs: MODO MANUAL ACTIVO (Tú tiras por los PNJs y oposición). Clic para cambiar a Automáticas.'
                    : 'Tiradas de PNJs: AUTOMÁTICAS (El DM tira en secreto). Clic para cambiar a Manuales.'
                }
                aria-label="Alternar modo de tiradas de PNJs"
              >
                {/*
                  En el móvil, solo el icono.
                  
                  Con el rótulo entero la fila no cabía y este botón se cortaba
                  contra el borde derecho: quedaba un «Manua» a medias, que es
                  peor que no poner nada. Los siete dados y el oráculo ya se
                  comen el ancho, así que aquí se hace lo mismo que con el
                  oráculo —icono suelto— y el estado lo cuenta el color: apagado
                  cuando tira el Director, ámbar encendido y latiendo cuando
                  tiras tú. El rótulo vuelve en cuanto hay sitio.
                */}
                <Dices className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${project?.manualDmRolls ? 'text-amber-700 dark:text-amber-300 animate-pulse' : 'text-[var(--text-secondary)]'}`} />
                <span className="hidden sm:inline">PNJs: {project?.manualDmRolls ? 'Manual' : 'Auto'}</span>
              </button>
            )}
          </div>
        </div>

        {/*
          Aviso de saturación de tokens.

          Era un bloque de dos líneas con su párrafo explicativo, encima del
          campo de escribir y en cada turno a partir del aviso. La explicación
          se lee una vez y a partir de ahí solo estorba justo donde se juega:
          lo que hace falta saber de un vistazo es cuánto queda, y eso lo dice
          mejor una barra que un párrafo.

          Se juega sobre todo en el móvil, así que manda la pantalla estrecha:
          el botón tiene el alto de un dedo (no los veinte píxeles que salían
          de un texto de diez), el rótulo y la cifra se acortan en vez de
          apretarse unos contra otros, y la barra queda a lo ancho para que se
          lea de un golpe de vista y no haya que apuntar a nada.
        */}
        {isNearTokenLimit && !isLastMessageIncomplete && (() => {
          const topeEfectivo = TOPE_TOKENS_POR_MINUTO;
          const usados = chatTokensCount || topeEfectivo;
          const porcentaje = Math.min(100, (usados / topeEfectivo) * 100);
          const pasado = usados >= topeEfectivo;
          /*
           * El tema claro es pergamino (#f4ecd8), no blanco, así que los ámbares
           * medios se le funden encima y el texto deja de leerse. En claro hace
           * falta bajar mucho el tono; en oscuro, subirlo.
           */
          const tono = pasado
            ? {
                texto: 'text-red-950 dark:text-red-200',
                relleno: 'bg-red-700 dark:bg-red-500',
                borde: 'border-red-700/50 hover:bg-red-600/10'
              }
            : {
                texto: 'text-amber-950 dark:text-amber-100',
                relleno: 'bg-amber-600 dark:bg-amber-400',
                borde: 'border-amber-700/50 hover:bg-amber-600/10'
              };
          return (
            <div className="max-w-[900px] mx-auto mb-2 flex items-center gap-2 sm:gap-2.5">
              {/*
                Aquí había un rayo ⚡ latiendo. Fuera: en una barra que sale
                justo encima de donde se escribe, un icono que parpadea no
                informa de nada que no diga ya el color de la propia barra, y lo
                único que consigue es tirar del ojo cada vez que se juega un
                turno. El rótulo y la barra se explican solos.
              */}
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <span className={`font-cinzel text-[11px] font-bold truncate ${tono.texto}`}>
                    {/* En el móvil no cabe la frase entera y truncada no dice nada. */}
                    <span className="sm:hidden">{pasado ? 'Sobre el tope' : 'Cerca del tope'}</span>
                    <span className="hidden sm:inline">
                      {pasado ? 'Capítulo por encima del tope' : 'Capítulo cerca del tope'}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-70 shrink-0">
                    {Math.round(usados / 1000)}k/{Math.round(topeEfectivo / 1000)}k
                    <span className="hidden sm:inline"> por minuto</span>
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--glass-border)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${tono.relleno}`}
                    style={{ width: `${Math.max(3, porcentaje)}%` }}
                  />
                </div>
              </div>
              {onCreateNewChat && (
                <button
                  type="button"
                  onClick={onCreateNewChat}
                  // 40px de alto: lo que hace falta para acertarle con el pulgar.
                  // El texto va entero incluso en el móvil, que «Cerrar» a secas
                  // no dice qué se cierra y esto queda justo encima del campo de
                  // escribir: la duda ahí se paga cara.
                  className={`shrink-0 min-h-[40px] px-3 flex items-center rounded-lg border text-[11px] font-cinzel font-bold transition-all active:scale-95 cursor-pointer ${tono.texto} ${tono.borde}`}
                  title="Cierra este capítulo y abre uno nuevo. La memoria, la ficha, el inventario y el diario se conservan enteros; lo único que se reinicia es el historial que viaja en cada turno."
                >
                  Cerrar capítulo
                </button>
              )}
            </div>
          );
        })()}

        {/* Input Field & Attachments */}
        <div className="max-w-[900px] mx-auto relative">
          {/* Ventana rápida flotante de emojis */}
          <EmojiPickerPopover
            isOpen={isEmojiPickerOpen}
            onClose={() => setIsEmojiPickerOpen(false)}
            onSelectEmoji={handleInsertEmoji}
          />

          <div className="bg-[var(--bg-color)] border border-[var(--user-border)] rounded-xl px-2.5 sm:px-3.5 md:px-4 py-1.5 md:py-2 flex items-center gap-1.5 sm:gap-2 md:gap-3 shadow-inner focus-within:border-[var(--accent)] focus-within:shadow-md transition-all">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.pdf,.json,image/*,audio/*"
              onChange={e => {
                if (e.target.files && e.target.files.length > 0) {
                  onFileUpload(Array.from(e.target.files));
                }
                e.target.value = '';
              }}
              className="hidden"
              id="chat-file-upload"
            />

            {/* Botón único de opciones y herramientas de entrada */}
            <div className="relative shrink-0" ref={actionsMenuRef}>
              <button
                type="button"
                onClick={() => setIsActionsMenuOpen(prev => !prev)}
                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                  isActionsMenuOpen
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-xs scale-105'
                    : 'text-[var(--accent)] hover:text-[var(--accent-hover)] hover:bg-[var(--glass)] active:scale-95'
                }`}
                title="Opciones de entrada: buscar, adjuntar archivos, emojis..."
                aria-label="Opciones de entrada"
              >
                <Plus className={`w-4 h-4 transition-transform duration-200 ${isActionsMenuOpen ? 'rotate-45' : ''}`} />
              </button>

              {/* Menú flotante de opciones */}
              {isActionsMenuOpen && (
                <div className="absolute bottom-full left-0 mb-2 w-64 sm:w-72 bg-[var(--bg-color)] border border-[var(--glass-border)] rounded-xl shadow-2xl backdrop-blur-md p-1.5 z-40 animate-in fade-in slide-in-from-bottom-2 duration-150 font-lora">
                  <div className="px-2.5 py-1 text-[10px] font-cinzel font-bold text-[var(--text-secondary)] tracking-wider border-b border-[var(--glass-border)] mb-1 flex items-center justify-between">
                    <span>OPCIONES DE ENTRADA</span>
                    <span className="text-[9px] opacity-60">Acciones rápidas</span>
                  </div>

                  <div className="flex flex-col gap-0.5">
                    {/* Opción 0: Buscar en el capítulo */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setIsSearchOpen(true);
                      }}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--surface-soft)] text-left transition-colors cursor-pointer group"
                    >
                      <div className="w-7 h-7 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <Search className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-cinzel text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          Buscar en el capítulo
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          Qué se dijo y quién lo dijo
                        </div>
                      </div>
                    </button>

                    {/* Opción 1: Adjuntar Archivo */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--surface-soft)] text-left transition-colors cursor-pointer group"
                    >
                      <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <Paperclip className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-cinzel text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          Adjuntar Archivo / Lore
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          Imágenes, PDFs, audios o textos
                        </div>
                      </div>
                    </button>

                    {/* Opción 2: Selector de Emojis */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setIsEmojiPickerOpen(true);
                      }}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--surface-soft)] text-left transition-colors cursor-pointer group"
                    >
                      <div className="w-7 h-7 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <Smile className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-cinzel text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          Emojis y Símbolos
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          Rol, dados, combate y magia
                        </div>
                      </div>
                    </button>

                    {/* Opción 3: Tiradas de PNJs y DM Manuales */}
                    {onUpdateProject && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          onUpdateProject(prev => ({
                            manualDmRolls: !prev.manualDmRolls
                          }));
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--surface-soft)] text-left transition-colors cursor-pointer group border-t border-[var(--glass-border)] mt-0.5 pt-1.5"
                      >
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform ${
                          project?.manualDmRolls
                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                            : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                        }`}>
                          <Dices className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-cinzel text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors flex items-center justify-between">
                            <span>Tiradas de PNJs</span>
                            <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold ${
                              project?.manualDmRolls
                                ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                : 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                            }`}>
                              {project?.manualDmRolls ? 'Manuales' : 'Auto'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {project?.manualDmRolls
                              ? 'Tú tiras por los PNJs (Transparencia)'
                              : 'El DM tira en secreto (Fluido)'}
                          </div>
                        </div>
                      </button>
                    )}

                    {/* Opción 5: Desmarcar / Archivar Capítulo en Biblioteca (On-Demand) */}
                    {onUnarchiveChatAsFile && isArchived && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          onUnarchiveChatAsFile();
                        }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--surface-soft)] text-left transition-colors cursor-pointer group border-t border-[var(--glass-border)] mt-0.5 pt-1.5"
                      >
                        <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-cinzel text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                            Desmarcar Capítulo Archivado
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            Quitar de la biblioteca para seguir jugando en él
                          </div>
                        </div>
                      </button>
                    )}

                    {onArchiveChatAsFile && chat?.messages && chat.messages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          onArchiveChatAsFile();
                        }}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[var(--surface-soft)] text-left transition-colors cursor-pointer group ${
                          !isArchived ? 'border-t border-[var(--glass-border)] mt-0.5 pt-1.5' : ''
                        }`}
                      >
                        <div className="w-7 h-7 rounded-lg bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-500/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                          <FileText className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-cinzel text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                            {isArchived ? 'Actualizar Crónica en Biblioteca' : 'Archivar en Biblioteca'}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {isArchived ? 'Recompilar resumen con los últimos mensajes' : 'Memoria persistente de consulta (On-Demand)'}
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <textarea
              ref={textareaRef}
              value={inputText}
              onChange={e => {
                const val = e.target.value;
                setInputText(val);
                // Auto-ajustar altura suavemente evitando reflows innecesarios en cada tecla
                const target = e.target;
                if (!val) {
                  target.style.height = '38px';
                } else if (target.scrollHeight > target.clientHeight || target.clientHeight > 45) {
                  target.style.height = 'auto';
                  target.style.height = `${Math.min(target.scrollHeight, 220)}px`;
                }
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="¿Qué hace tu personaje?"
              className="flex-1 bg-transparent border-none text-[var(--text-primary)] text-sm sm:text-base md:text-lg outline-none resize-none min-h-[38px] max-h-[140px] md:max-h-[220px] py-2 px-1 font-lora leading-normal placeholder:text-[var(--text-secondary)] placeholder:opacity-60 overflow-y-auto"
              rows={1}
            />
            <button
              onClick={handleSend}
              disabled={isGenerating || !inputText.trim()}
              className="bg-[var(--accent)] text-[var(--on-accent)] w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-[#5a0000] flex items-center justify-center shrink-0 hover:bg-[var(--accent-hover)] active:scale-95 transition-all disabled:opacity-30 shadow-2xs cursor-pointer"
              title="Enviar acción"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Delete / Rollback Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--bg-color)] p-6 rounded-lg shadow-2xl border border-[var(--glass-border)] max-w-md w-full font-lora">
            <h4 className="font-cinzel text-lg text-[var(--accent)] mb-2 font-bold flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5" /> Opciones de Borrado
            </h4>
            <p className="text-sm text-[var(--text-secondary)] mb-4 leading-relaxed">
              ¿Cómo deseas eliminar este turno de la crónica?
            </p>

            <div className="flex flex-col gap-2.5 mb-5">
              <button
                onClick={async () => {
                  const idx = deleteModal.index;
                  setDeleteModal(null);
                  await onDeleteMessage(idx, false);
                }}
                className="w-full text-left p-3 rounded border border-[var(--user-border)] bg-[var(--surface)] hover:bg-amber-50 cursor-pointer transition-colors"
              >
                <div className="font-cinzel font-bold text-xs text-[var(--text-primary)] mb-0.5">
                  <Trash2 className="w-3.5 h-3.5" /> Borrar solo este mensaje
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Elimina exclusivamente este turno sin tocar los mensajes anteriores ni posteriores.
                </div>
              </button>

              {!deleteModal.isLast && (
                <button
                  onClick={async () => {
                    const idx = deleteModal.index;
                    setDeleteModal(null);
                    await onDeleteMessage(idx, true);
                  }}
                  className="w-full text-left p-3 rounded border border-red-300 bg-red-50/70 hover:bg-red-100/80 cursor-pointer transition-colors"
                >
                  <div className="font-cinzel font-bold text-xs text-red-800 mb-0.5 flex items-center gap-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5" />
                      Rebobinar historia desde aquí
                    </span>
                    <span className="text-[10px] bg-red-200 px-1.5 py-0.2 rounded font-bold">
                      Recomendado para roleo
                    </span>
                  </div>
                  <div className="text-[11px] text-red-700">
                    Borra este mensaje <strong>y todos los mensajes posteriores</strong>, permitiéndote
                    re-tomar la historia desde este punto exacto.
                  </div>
                </button>
              )}
            </div>

            <div className="flex justify-end">
              <button
                onClick={() => setDeleteModal(null)}
                className="px-4 py-1.5 text-xs font-cinzel border border-[var(--glass-border)] rounded hover:bg-[var(--surface)] cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roleplay Pin Modal: Recordar / Fijar momento en la memoria viva del PNJ */}
      {pinModal?.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--bg-color)] p-5 sm:p-6 rounded-2xl shadow-2xl border border-[var(--glass-border)] max-w-lg w-full font-lora space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[var(--glass-border)] pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400">
                  <Pin className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-cinzel text-base font-bold text-[var(--text-primary)] m-0 flex items-center gap-2">
                    Fijar en la Memoria del Personaje
                  </h4>
                  <span className="text-xs text-[var(--text-secondary)] font-sans">
                    No se diluirá ni se olvidará entre capítulos
                  </span>
                </div>
              </div>
              <button
                onClick={() => setPinModal(null)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface)] transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Selector de PNJ */}
            <div className="space-y-1.5">
              <label className="text-xs font-cinzel font-bold text-[var(--text-secondary)] uppercase tracking-wider block">
                ¿Qué PNJ dijo o compartió esto?
              </label>
              {(!project?.memory?.npcs || project.memory.npcs.length === 0) ? (
                <p className="text-xs text-amber-600 italic">No hay personajes registrados en la campaña aún.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1 bg-[var(--surface-soft)] rounded-lg border border-[var(--glass-border)]">
                  {project.memory.npcs.map(n => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => setPinModal(prev => prev ? { ...prev, selectedNpcId: n.id } : null)}
                      className={`px-2.5 py-1 text-xs rounded-md font-cinzel transition-all cursor-pointer flex items-center gap-1.5 ${
                        pinModal.selectedNpcId === n.id
                          ? 'bg-[var(--accent)] text-white font-bold shadow-xs'
                          : 'bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-soft)] border border-[var(--glass-border)]'
                      }`}
                    >
                      <span>{n.name}</span>
                      {n.relation && (
                        <span className="text-[10px] opacity-80 font-sans">({n.relation})</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Selector de Tipo */}
            <div className="space-y-1.5">
              <label className="text-xs font-cinzel font-bold text-[var(--text-secondary)] uppercase tracking-wider block">
                Naturaleza del Recuerdo:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { type: 'promesa', label: '🤝 Promesa' },
                    { type: 'confidencia', label: '🤫 Confidencia' },
                    { type: 'aprendizaje', label: '🎓 Habilidad' },
                    { type: 'evolucion', label: '📜 Momento' }
                  ] as const
                ).map(opt => (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => setPinModal(prev => prev ? { ...prev, tipo: opt.type } : null)}
                    className={`p-1.5 text-xs text-center rounded-lg border font-cinzel transition-all cursor-pointer ${
                      pinModal.tipo === opt.type
                        ? 'bg-purple-600 text-white border-purple-600 font-bold shadow-xs'
                        : 'bg-[var(--surface-soft)] text-[var(--text-secondary)] border-[var(--glass-border)] hover:bg-[var(--surface)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Texto de la frase o promesa */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-cinzel font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                  Frase o pacto exacto:
                </label>
                <span className="text-[11px] text-[var(--text-secondary)] font-sans italic">
                  Editable libremente
                </span>
              </div>
              <textarea
                value={pinModal.text}
                onChange={e => setPinModal(prev => prev ? { ...prev, text: e.target.value } : null)}
                rows={3}
                className="w-full p-2.5 text-xs sm:text-sm rounded-xl bg-[var(--surface-soft)] border border-[var(--glass-border)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] resize-none"
                placeholder="Escribe la frase o promesa dicha por el PNJ..."
              />
            </div>

            {/* Botones de acción */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--glass-border)]">
              <button
                type="button"
                onClick={() => setPinModal(null)}
                className="px-3.5 py-1.5 text-xs rounded-lg bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSavePinMemory}
                disabled={!pinModal.text.trim() || !pinModal.selectedNpcId}
                className="px-4 py-1.5 text-xs rounded-lg bg-[var(--accent)] text-white font-cinzel font-semibold hover:opacity-90 disabled:opacity-40 shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Pin className="w-3.5 h-3.5" />
                <span>Fijar en su Ficha</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast flotante */}
      {pinToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-[var(--surface)] text-[var(--text-primary)] px-4 py-2 rounded-full shadow-lg border border-[var(--accent)] text-xs font-cinzel font-bold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Pin className="w-4 h-4 text-purple-400" />
          <span>{pinToast}</span>
        </div>
      )}

      {/* Scene Transition & Time Skip Modal */}
      <SceneTransitionModal
        isOpen={showTransitionModal}
        onClose={handleCloseTransitionModal}
        onExecuteTransition={(promptText, opciones) => {
          if (onSceneTransition) {
            onSceneTransition(promptText, opciones);
          } else {
            setInputText(promptText);
            handleSend();
          }
        }}
        isGenerating={isGenerating}
      />
    </div>
  );
};
