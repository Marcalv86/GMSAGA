import React, { useState, useRef, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { Project, ProjectFile, FileCategory, viajaSiemprePorCategoria, vaDeConsultaPorDefecto } from '../types';
import { classifyFileAuto, CARACTERES_POR_TOKEN, TOPE_TOKENS_POR_MINUTO, PRESUPUESTO_FRAGMENTOS_CONSULTA } from '../utils/geminiHelper';
import { detectarDisparadoresDeTurno, leerPuentesDelMapa, normalizarTexto, recuperar } from '../utils/localSearch';

import {
  BookOpen,
  Tags,
  Brain,
  Download,
  Drama,
  Image,
  Map,
  MapPin,
  Pin,
  RefreshCw,
  Save,
  Scissors,
  Scroll,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
  Layers,
  User,
  Users,
  ShieldAlert,
  Dices,
  ClipboardList,
  ListFilter,
  Music,
  FileText,
  Eye,
  Edit3,
  Copy,
  Check
} from 'lucide-react';
export const FilesView: React.FC<{
  project: Project;
  files: ProjectFile[];
  onUpload: (files: File[]) => void;
  onDeleteFile: (file: ProjectFile) => Promise<void>;
  onDeleteMultipleFiles?: (files: ProjectFile[]) => Promise<void>;
  onOpenMap: (file: ProjectFile) => void;
  onAnalyzeImageFile?: (file: ProjectFile) => Promise<void>;
  onUpdateFileAnalysis?: (fileId: string, analysis: string) => Promise<void>;
  onDeleteFileAnalysis?: (fileId: string) => Promise<void>;
  onUpdateFileContent?: (fileId: string, content: string) => Promise<void>;
  onUpdateFileCategory?: (fileId: string, category: FileCategory) => Promise<void>;
  onToggleOnDemand?: (fileId: string, onDemand: boolean) => Promise<void>;
  onToggleAllOnDemand?: (onDemand: boolean) => Promise<void>;
  onTogglePinnedToScene?: (fileId: string, pinned: boolean) => Promise<void>;
  /** Manda a la biblioteca varios archivos de una vez. */
  onPasarAConsulta?: (ids: string[]) => Promise<void>;
  /** Deja de una hoja de oráculo solo las tablas y las reglas. */
  onDistillOracle?: (file: ProjectFile) => Promise<void>;
  onGenerarEtiquetas?: (file: ProjectFile) => Promise<void>;
  onGuardarEtiquetas?: (fileId: string, etiquetas: string) => Promise<void>;
  onAutoClassifyAll?: () => Promise<void>;
  isRelacionando?: boolean;
  onUsePortraitAsPc?: (file: ProjectFile) => Promise<void>;
  isGenerating: boolean;
  extractingFileIds?: string[];
}> = ({
  project,
  files,
  onUpload,
  onDeleteFile,
  onDeleteMultipleFiles: _onDeleteMultipleFiles,
  onOpenMap,
  onAnalyzeImageFile,
  onUpdateFileAnalysis,
  onDeleteFileAnalysis,
  onUpdateFileContent,
  onUpdateFileCategory,
  onToggleOnDemand,
  onToggleAllOnDemand,
  onTogglePinnedToScene,
  onPasarAConsulta,
  onDistillOracle,
  onGenerarEtiquetas,
  onGuardarEtiquetas,
  onAutoClassifyAll,
  isRelacionando = false,
  onUsePortraitAsPc,
  isGenerating,
  extractingFileIds = []
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [activeCategory, setActiveCategory] = useState<FileCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Fit modes per image (cover vs contain)
  const [imageFits, setImageFits] = useState<Record<string, 'cover' | 'contain'>>({});

  // Lightbox preview modal
  const [lightboxFile, setLightboxFile] = useState<ProjectFile | null>(null);

  // Modal for viewing & editing visual analysis
  const [selectedAnalysisFile, setSelectedAnalysisFile] = useState<ProjectFile | null>(null);
  const [analysisDraft, setAnalysisDraft] = useState('');
  const [isEditingModalOpen, setIsEditingModalOpen] = useState(false);

  const toggleImageFit = (fileId: string, defaultFit: 'cover' | 'contain') => {
    setImageFits(prev => {
      const current = prev[fileId] || defaultFit;
      return { ...prev, [fileId]: current === 'cover' ? 'contain' : 'cover' };
    });
  };

  // Helper to get effective category using comprehensive heuristic + memory match
  const getFileCategory = (f: ProjectFile): FileCategory => {
    if (f.category && f.category !== 'other') return f.category;
    return classifyFileAuto(f, project.memory);
  };

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<FileCategory | 'all', number> = {
      all: files.length,
      map: 0,
      sheet_pj: 0,
      sheet_companion: 0,
      sheet_npc: 0,
      portrait_pj: 0,
      portrait_companion: 0,
      portrait_npc: 0,
      scene: 0,
      document: 0,
      compendio: 0,
      cantera: 0,
      lore: 0,
      mecanica: 0,
      style_sample: 0,
      oracle: 0,
      roster: 0,
      index: 0,
      audio: 0,
      other: 0
    };

    files.forEach(f => {
      const cat = getFileCategory(f);
      counts[cat] = (counts[cat] || 0) + 1;
    });

    return counts;
  }, [files, project.memory]);

  // Filtered files list
  // Solo el texto viaja en cada turno; las imágenes cuestan un coste fijo aparte.
  const CONTEXT_BUDGET_CHARS = 4000000;
  const countsAsContext = (f: ProjectFile) =>
    !f.isImage &&
    !f.isAudio &&
    f.category !== 'style_sample' &&
    // La lista de excepciones vive en un solo sitio (types.ts). Tenerla
    // duplicada aquí es lo que hizo que esta pantalla contara tres categorías
    // y el motor aplicara seis: se marcaba media biblioteca de consulta, aquí
    // salía verde, y el motor la seguía mandando entera.
    (!f.onDemand || viajaSiemprePorCategoria(f.category));
  const textChars = files.reduce((acc, f) => acc + (countsAsContext(f) ? f.length || 0 : 0), 0);
  const budgetShare = (textChars / CONTEXT_BUDGET_CHARS) * 100;
  /*
   * Lo que frena de verdad no es la ventana de contexto (un millón de tokens
   * da para casi todo), sino la cuota por MINUTO: cada turno manda estos
   * documentos enteros, y 250.000 tokens por minuto se acaban con uno solo si
   * la biblioteca pesa mucho. Esta franja decía «margen de sobra» mientras la
   * barra lateral marcaba la cuota en rojo.
   */
  const tokensPorTurno = Math.round(textChars / CARACTERES_POR_TOKEN);
  const cuotaShare = (tokensPorTurno / TOPE_TOKENS_POR_MINUTO) * 100;
  const budgetLevel = cuotaShare < 20 ? 'holgado' : cuotaShare < 40 ? 'ajustado' : 'excesivo';

  const pesadosSiemprePresentes = files.filter(
    f => !f.onDemand && vaDeConsultaPorDefecto({ ...f, category: getFileCategory(f) })
  );

  // La búsqueda corre entera en el navegador, así que probarla no cuesta nada:
  // ni una petición a Google ni esperar a nadie.
  const [pruebaBusqueda, setPruebaBusqueda] = useState('');
  const archivosBuscables = useMemo(
    () =>
      files.filter(
        f =>
          !f.isImage &&
          !f.isAudio &&
          f.onDemand &&
          !viajaSiemprePorCategoria(f.category)
      ),
    [files]
  );
  const disparadoresPrueba = useMemo(
    () => (pruebaBusqueda.trim().length >= 2 ? detectarDisparadoresDeTurno(pruebaBusqueda) : null),
    [pruebaBusqueda]
  );

  const resultadosPrueba = useMemo(() => {
    if (pruebaBusqueda.trim().length < 2 || !archivosBuscables.length) return [];
    const mapa = files.find(f => f.name?.includes('Red Semántica'));
    const puentes = leerPuentesDelMapa(mapa?.content);
    const lugarActivo = project?.timeline?.length
      ? [...project.timeline].reverse().find(t => t.lugar)?.lugar
      : undefined;
    const disp = detectarDisparadoresDeTurno(pruebaBusqueda);
    const porMencion = disp.explicitos.length
      ? archivosBuscables
          .filter(f => {
            const normName = normalizarTexto(f.name);
            const normTags = normalizarTexto(f.etiquetasBusqueda || '');
            return disp.explicitos.some(exp => {
              const needle = normalizarTexto(exp);
              return needle.length >= 2 && (normName.includes(needle) || normTags.includes(needle));
            });
          })
          .map(f => f.id)
      : [];
    const archivosFijados = Array.from(
      new Set([...files.filter(f => f.pinnedToScene).map(f => f.id), ...porMencion])
    );
    const consultaPrueba = [
      ...disp.explicitos,
      ...disp.explicitos,
      pruebaBusqueda,
      ...disp.terminosExtra
    ]
      .filter(Boolean)
      .join(' ');
    return recuperar(
      archivosBuscables,
      consultaPrueba,
      PRESUPUESTO_FRAGMENTOS_CONSULTA,
      puentes.length ? puentes : project?.memory?.puentes_de_busqueda,
      {
        lugarActual: lugarActivo,
        archivosFijados
      }
    );
  }, [pruebaBusqueda, archivosBuscables, files, project?.timeline, project?.memory?.puentes_de_busqueda]);

  const filteredFiles = useMemo(() => {
    return files.filter(f => {
      const cat = getFileCategory(f);
      const matchesCategory = activeCategory === 'all' || cat === activeCategory;
      const matchesQuery =
        !searchQuery.trim() ||
        f.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (f.analysis && f.analysis.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesCategory && matchesQuery;
    });
  }, [files, activeCategory, searchQuery, project.memory]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files);
      onUpload(droppedFiles);
    }
  };

  /*
   * LAS ETIQUETAS TIENEN QUE PODER VERSE, Y NO SOLO UNA VEZ.
   *
   * Vivían en un aviso que sale al generarlas y en el `title` del botón. Lo
   * primero se ve una vez y lo segundo no existe en un móvil: un `title` es un
   * tooltip de ratón y esto se juega con el dedo. O sea que en la práctica se
   * generaban a ciegas y no había forma de volver a mirarlas.
   *
   * Aquí se ven, se editan a mano y se regeneran. Editarlas importa tanto como
   * verlas: quien montó la biblioteca sabe cosas que no están escritas en los
   * documentos, y ese es justo el hueco que las etiquetas existen para tapar.
   */
  const [archivoDeEtiquetas, setArchivoDeEtiquetas] = useState<ProjectFile | null>(null);
  const [borradorEtiquetas, setBorradorEtiquetas] = useState('');

  // Lector Markdown y Editor de Documentos
  const [documentoEnLectura, setDocumentoEnLectura] = useState<ProjectFile | null>(null);
  const [modoEdicionDoc, setModoEdicionDoc] = useState(false);
  const [borradorDoc, setBorradorDoc] = useState('');
  const [docCopiado, setDocCopiado] = useState(false);
  const [isGuardandoDoc, setIsGuardandoDoc] = useState(false);

  const abrirLectorDocumento = (file: ProjectFile, empezarEditando = false) => {
    setDocumentoEnLectura(file);
    setBorradorDoc(file.content || '');
    setModoEdicionDoc(empezarEditando);
    setDocCopiado(false);
  };

  const handleGuardarContenidoDoc = async () => {
    if (!documentoEnLectura || !onUpdateFileContent) return;
    setIsGuardandoDoc(true);
    try {
      await onUpdateFileContent(documentoEnLectura.id, borradorDoc);
      setDocumentoEnLectura(prev => (prev ? { ...prev, content: borradorDoc, length: borradorDoc.length } : null));
      setModoEdicionDoc(false);
    } finally {
      setIsGuardandoDoc(false);
    }
  };

  const handleCopiarDoc = async () => {
    if (!borradorDoc) return;
    await navigator.clipboard.writeText(borradorDoc);
    setDocCopiado(true);
    setTimeout(() => setDocCopiado(false), 2000);
  };

  const abrirEtiquetas = (file: ProjectFile) => {
    setArchivoDeEtiquetas(file);
    setBorradorEtiquetas(file.etiquetasBusqueda || '');
  };

  const handleOpenAnalysisModal = (file: ProjectFile) => {
    setSelectedAnalysisFile(file);
    // Un elenco recién extraído guarda la lista en el propio archivo, no en el
    // análisis. Si abriera el cuadro en blanco parecería que se ha perdido, y al
    // guardar se quedaría una lista vacía tapando a la buena.
    setAnalysisDraft(file.analysis || (file.category === 'roster' ? file.content || '' : ''));
    setIsEditingModalOpen(true);
  };

  const handleSaveAnalysis = async () => {
    if (!selectedAnalysisFile || !onUpdateFileAnalysis) return;
    await onUpdateFileAnalysis(selectedAnalysisFile.id, analysisDraft.trim());
    setIsEditingModalOpen(false);
    setSelectedAnalysisFile(null);
  };

  const categoryLabels: { key: FileCategory | 'all'; label: string; icon: React.ComponentType<{ className?: string }>; desc: string }[] = [
    { key: 'all', label: 'Todos', icon: Layers, desc: 'Todo el material' },
    { key: 'sheet_pj', label: 'Fichas y Diario PJ (OC)', icon: User, desc: 'Ficha, diario íntimo, runas y pertenencias del protagonista' },
    { key: 'sheet_companion', label: 'Familiares y Compañeros', icon: Users, desc: 'Familiares mágicos, polillas, monturas y compañeros' },
    { key: 'sheet_npc', label: 'Fichas PNJs / Monstruos', icon: ShieldAlert, desc: 'Statblocks de PNJs y criaturas' },
    { key: 'portrait_pj', label: 'Retratos PJ', icon: Sparkles, desc: 'Personajes protagonistas' },
    { key: 'portrait_npc', label: 'Retratos PNJ', icon: Drama, desc: 'PNJs, criaturas y villanos' },
    { key: 'map', label: 'Mapas', icon: Map, desc: 'Mapas tácticos y del mundo' },
    { key: 'scene', label: 'Ilustraciones', icon: Image, desc: 'Paisajes y escenas' },
    { key: 'compendio', label: 'Compendios', icon: BookOpen, desc: 'Resúmenes de novelas y material de fondo de la campaña' },
    { key: 'cantera', label: 'Canteras', icon: Map, desc: 'Lugares, barrios y escenarios listos para usar' },
    { key: 'lore', label: 'Lore', icon: Scroll, desc: 'Ambientación, facciones, historia y cultura' },
    { key: 'mecanica', label: 'Mecánicas', icon: Dices, desc: 'Subsistemas portátiles: persecuciones, clima extremo, intriga urbana' },
    { key: 'document', label: 'Documentos', icon: BookOpen, desc: 'Reglas y todo lo que no encaje en las otras' },
    {
      key: 'style_sample',
      label: 'Muestras de estilo',
      icon: Scroll,
      desc: 'Fragmentos que solo sirven de referencia de escritura'
    },
    {
      key: 'oracle',
      label: 'Oráculos y tablas',
      icon: Dices,
      desc: 'Tablas que se consultan tirando dados, no lore que se lee'
    },
    {
      key: 'roster',
      label: 'Elenco',
      icon: ClipboardList,
      desc: 'Quién es quién y qué es qué: nombres propios que no debe inventarse'
    },
    {
      key: 'index',
      label: 'Índices de aventura',
      icon: ListFilter,
      desc: 'Qué se puede jugar en los módulos que has subido, una línea por capítulo'
    },
    { key: 'audio', label: 'Audios', icon: Music, desc: 'BSO y efectos' }
  ];

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-[5%] py-4 md:py-8 font-lora">
      {/* Upload Zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-lg p-6 md:p-8 text-center cursor-pointer transition-all mb-8 ${
          isDragging
            ? 'border-[var(--accent)] bg-amber-50/50 scale-[1.01]'
            : 'border-[var(--user-border)] bg-[var(--surface-soft)] hover:border-[var(--accent)] hover:bg-[var(--surface-soft)]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={e => {
            if (e.target.files && e.target.files.length > 0) {
              onUpload(Array.from(e.target.files));
            }
          }}
        />
        <div className="flex flex-col items-center gap-2">
          <div className="flex justify-center text-[var(--accent)] opacity-70">
            <Download className="w-10 h-10" strokeWidth={1.5} />
          </div>
          <div className="font-cinzel text-base md:text-lg font-bold text-[var(--accent)]">
            Añadir Documentos, Fichas de PJ, Mapas, Retratos o Audios
          </div>
          <div className="text-xs md:text-sm text-[var(--text-secondary)] max-w-xl">
            Arrastra o haz clic para subir fichas de personaje (.pdf, .txt, .md), retratos (.png, .jpg), mapas
            tácticos o música. Se clasificarán y sincronizarán automáticamente con la Memoria de la campaña.
          </div>
        </div>
      </div>

      {/* Presupuesto de contexto */}
      {textChars > 0 && (
        <div
          className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            budgetLevel === 'excesivo'
              ? 'border-red-300 bg-red-50/70 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
              : budgetLevel === 'ajustado'
                ? 'border-amber-300 bg-amber-50/70 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
                : 'border-emerald-300 bg-emerald-50/60 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
          }`}
          title={`Además de esto, cada turno lleva las directivas, la memoria y el capítulo en curso. Ventana de contexto: ${budgetShare < 1 ? '<1' : Math.round(budgetShare)}%.`}
        >
          <span className="font-cinzel font-bold">
            {budgetLevel === 'excesivo' ? '🔴' : budgetLevel === 'ajustado' ? '🟡' : '🟢'} Lo que viaja siempre: ≈
            {Math.round(tokensPorTurno / 1000).toLocaleString('es-ES')}k tokens por turno ·{' '}
            {cuotaShare < 1 ? '<1' : Math.round(cuotaShare)}% de la cuota por minuto
          </span>
          <span className="italic">
            {budgetLevel === 'holgado'
              ? 'Ligero: queda sitio para directivas y capítulos.'
              : budgetLevel === 'ajustado'
                ? 'Pesa: los turnos tardan más. Pasa a consulta lo que no haga falta siempre.'
                : 'Demasiado: con esto se agota la cuota en uno o dos turnos. Pasa compendios a consulta.'}
          </span>
        </div>
      )}

      {/* Disparadores de consulta + probador local (0 peticiones API) */}
      <div className="mb-6 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-soft)] p-4 space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="font-cinzel font-bold text-xs text-[var(--accent)] flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" /> Disparadores de consulta automática (Modo 15k TPM)
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
            {archivosBuscables.length}{' '}
            {archivosBuscables.length === 1 ? 'archivo de consulta' : 'archivos de consulta'} · tope {(PRESUPUESTO_FRAGMENTOS_CONSULTA / 1000).toFixed(1).replace('.', ',')}k car./turno
          </span>
        </div>
        <p className="text-xs text-[var(--text-secondary)] m-0 leading-relaxed">
          Gemma 4 no decide por su cuenta cuándo abrir un archivo: la app dispara la consulta automáticamente antes de cada turno al detectar <strong>nombres propios, lugar (📍) y presentes (👥)</strong>, <strong>acciones temáticas</strong> (combate, magia, fe, descanso, idiomas, intriga), <strong>archivos fijados (📌)</strong> o una mención directa como <code className="px-1 py-0.5 rounded bg-[var(--glass)] text-[var(--text-primary)]">@luskan</code> o <code className="px-1 py-0.5 rounded bg-[var(--glass)] text-[var(--text-primary)]">[consulta: magia]</code>.
        </p>

        {archivosBuscables.length > 0 && (
          <>
            <input
              value={pruebaBusqueda}
              onChange={e => setPruebaBusqueda(e.target.value)}
              placeholder="Prueba un turno o disparador: «lanzo forma salvaje», «@luskan», «me congelo en el muelle»"
              className="w-full bg-[var(--bg-color)] border border-[var(--user-border)] rounded-lg px-3 py-2 text-sm font-lora outline-none focus:border-[var(--accent)]"
            />
            {disparadoresPrueba && (disparadoresPrueba.explicitos.length > 0 || disparadoresPrueba.categorias.length > 0) && (
              <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-cinzel font-bold text-[var(--accent)]">Disparadores detectados:</span>
                {disparadoresPrueba.explicitos.map(e => (
                  <span key={e} className="font-mono text-[var(--text-primary)]">@{e}</span>
                ))}
                {disparadoresPrueba.categorias.map(c => (
                  <span key={c}>· {c}</span>
                ))}
              </div>
            )}
            {pruebaBusqueda.trim().length >= 2 && (
              <div className="space-y-1.5 pt-1">
                {resultadosPrueba.length === 0 && (
                  <p className="text-[11px] text-[var(--text-secondary)] italic m-0">
                    Sin coincidencias. Usa un nombre propio del documento, sus etiquetas o cítalo con <code className="font-mono">@archivo</code>.
                  </p>
                )}
                {resultadosPrueba.map((r, i) => (
                  <div key={i} className="rounded-lg border border-[var(--glass-border)] bg-[var(--bg-color)] p-2.5">
                    <div className="text-[11px] font-cinzel font-bold text-[var(--accent)] flex items-center justify-between gap-2">
                      <span className="truncate">
                        {r.fragmento.fileName}
                        {r.fragmento.titulo ? ` › ${r.fragmento.titulo}` : ''}
                      </span>
                      {files.find(f => f.name === r.fragmento.fileName)?.pinnedToScene && (
                        <span className="shrink-0 text-[10px] text-amber-800 dark:text-amber-300 font-cinzel font-bold">
                          📍 Escenario activo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] m-0 mt-0.5 line-clamp-3">
                      {r.fragmento.texto.slice(0, 260)}…
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Category Tabs & Search Bar */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 mb-6 pb-4 border-b border-[var(--glass-border)]">
        {/* Category filters: show Todos + active + categories with files to avoid empty-button clutter */}
        <div className="flex flex-wrap gap-1.5 sm:gap-2">
          {categoryLabels
            .filter(cat => cat.key === 'all' || activeCategory === cat.key || (categoryCounts[cat.key] || 0) > 0)
            .map(cat => {
            const count = categoryCounts[cat.key] || 0;
            const isActive = activeCategory === cat.key;
            const CatIcon = cat.icon;
            return (
              <button
                key={cat.key}
                onClick={() => setActiveCategory(cat.key)}
                className={`px-3 py-1.5 rounded-md text-xs font-cinzel font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-xs'
                    : 'bg-[var(--surface-soft)] text-[var(--text-secondary)] hover:bg-[var(--glass)] hover:text-[var(--accent)] border border-[var(--glass-border)]'
                }`}
                title={cat.desc}
              >
                <CatIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{cat.label}</span>
                <span
                  className={`text-[10px] tabular-nums font-semibold ${
                    isActive
                      ? 'text-[var(--on-accent)] opacity-85'
                      : 'text-[var(--text-secondary)] opacity-75'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Actions */}
        <div className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-64">
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar archivo o lore..."
              className="w-full pl-8 pr-3 py-1.5 bg-[var(--surface)] border border-[var(--user-border)] rounded-md text-xs font-lora outline-none focus:border-[var(--accent)]"
            />
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-secondary)] opacity-60 pointer-events-none" />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1.5 text-xs text-[var(--text-secondary)] hover:text-red-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />{' '}
              </button>
            )}
          </div>

          {onAutoClassifyAll && (
            <button
              onClick={onAutoClassifyAll}
              disabled={isGenerating || isRelacionando}
              className="px-2.5 sm:px-3 py-1.5 bg-amber-100/80 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/60 rounded-md font-cinzel text-xs font-bold hover:bg-amber-200/80 dark:hover:bg-amber-900/50 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1 shrink-0 shadow-2xs"
              title="Re-analizar y clasificar automáticamente todos los archivos por tipo y vincularlos con la memoria"
              aria-label="Auto-Clasificar"
            >
              <RefreshCw className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Auto-Clasificar</span>
            </button>
          )}

          {onToggleAllOnDemand && (
            <button
              onClick={() => onToggleAllOnDemand(true)}
              disabled={isGenerating || isRelacionando}
              className="px-2.5 sm:px-3 py-1.5 bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--user-border)] rounded-md font-cinzel text-xs font-bold hover:border-[var(--accent)] hover:text-[var(--accent)] transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              title="Pasar todos los documentos a «De consulta» para proteger los 15.000 TPM de Gemma 4"
              aria-label="Todo a consulta"
            >
              <BookOpen className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Todo a consulta</span>
            </button>
          )}


        </div>
      </div>

      {/* 📚 Compendios grandes que viajan enteros en cada turno */}
      {onPasarAConsulta && pesadosSiemprePresentes.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 text-xs text-amber-950 dark:text-amber-100">
          <span className="text-lg" aria-hidden>📚</span>
          <span className="flex-1 min-w-[12rem] leading-snug">
            <b>{pesadosSiemprePresentes.length}</b>{' '}
            {pesadosSiemprePresentes.length === 1 ? 'compendio grande viaja entero' : 'compendios grandes viajan enteros'} en cada turno
            {' '}(≈{Math.round(pesadosSiemprePresentes.reduce((a, f) => a + (f.content?.length || f.length || 0), 0) / 3800).toLocaleString('es-ES')}k tokens).
            De consulta, el Narrador recibe solo el trozo que pide la escena.
          </span>
          <button
            onClick={() => onPasarAConsulta(pesadosSiemprePresentes.map(f => f.id))}
            disabled={isGenerating || isRelacionando}
            title={pesadosSiemprePresentes.map(f => f.name).join('\n')}
            className="min-h-9 px-3 py-1.5 rounded-md bg-amber-600 text-white font-cinzel font-bold hover:bg-amber-700 disabled:opacity-50 cursor-pointer shrink-0"
          >
            📚 Pasar a consulta
          </button>
        </div>
      )}

      {/* Files List */}
      {filteredFiles.length === 0 ? (
        <div className="text-center py-8 px-6 text-[var(--text-secondary)] italic bg-[var(--surface-soft)] rounded-lg border border-[var(--user-border)] max-w-2xl mx-auto shadow-2xs leading-relaxed text-xs md:text-sm">
          {files.length === 0
            ? 'No hay archivos en la Base de Conocimiento. Sube fichas, mapas o lore arriba.'
            : 'No se encontraron archivos con los filtros seleccionados.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredFiles.map((f, i) => {
            const currentCat = getFileCategory(f);
            const fit = imageFits[f.id] || (currentCat === 'map' ? 'contain' : 'cover');

            // Cross-check if linked to an NPC, Location or Protagonist
            const isProtagonistPortrait = project.memory?.player_character?.portrait === f.content;
            const isProtagonistSheet = currentCat === 'sheet_pj' || f.name.toLowerCase().includes('ficha');
            const linkedNpc = project.memory?.npcs?.find(
              n =>
                n.portrait === f.content ||
                (n.name.length > 2 && f.name.toLowerCase().includes(n.name.toLowerCase()))
            );
            /*
             * Hay DOS motivos para que salga la chapa morada y solo uno era un
             * vínculo de verdad.
             *
             * El bueno: esta imagen es el retrato de ese PNJ. El otro: el
             * nombre del fichero contiene su nombre, que es lo que pasa con
             * «COMPENDIO Mundo Bregan Daerthe (Jax, PNJs, Jarlaxle, Luskan)» —
             * doscientos mil caracteres de texto que no son el retrato de
             * nadie—. Los dos enseñaban «Vinculado como retrato al PNJ», así
             * que la chapa afirmaba algo falso en el segundo caso y dejaba
             * pensando que había una vinculación que no existe.
             */
            const esRetratoDelNpc = Boolean(linkedNpc && linkedNpc.portrait === f.content);
            const linkedLoc = project.memory?.locations?.find(
              l =>
                l.portrait === f.content ||
                (l.name.length > 2 && f.name.toLowerCase().includes(l.name.toLowerCase()))
            );

            return (
              <div
                key={f.id || i}
                className="bg-[var(--surface-soft)] border border-[var(--user-border)] p-4 rounded-xl shadow-2xs flex flex-col justify-between relative group hover:shadow-md hover:border-[var(--accent)] transition-all"
              >
                <div>
                  {/* Top Bar: Icon + Name + Category selector */}
                  <div className="flex justify-between items-start gap-2">
                    <div
                      className="font-cinzel font-bold truncate text-sm text-[var(--text-primary)] flex-1"
                      title={f.name}
                    >
                      {currentCat === 'map'
                        ? ''
                        : currentCat === 'sheet_pj'
                          ? ''
                          : currentCat === 'portrait_pj'
                            ? ''
                            : currentCat === 'portrait_npc'
                              ? ''
                              : currentCat === 'scene'
                                ? ''
                                : currentCat === 'audio'
                                  ? ''
                                  : f.name.toLowerCase().endsWith('.pdf')
                                    ? ''
                                    : ''}{' '}
                      {f.name}
                    </div>

                    {/* Category Selector Dropdown */}
                    {onUpdateFileCategory && (
                      <select
                        value={currentCat}
                        onChange={e => onUpdateFileCategory(f.id, e.target.value as FileCategory)}
                        className="text-[10px] font-cinzel font-bold bg-[var(--surface)] border border-[var(--user-border)] text-[var(--accent)] rounded px-1.5 py-0.5 outline-none cursor-pointer hover:border-[var(--accent)] shrink-0"
                        title="Cambiar categoría de este archivo"
                      >
                        <option value="sheet_pj">Ficha PJ (OC)</option>
                        <option value="sheet_companion">Ficha Familiar / Compañero</option>
                        <option value="sheet_npc">Ficha PNJ / Monstruo</option>
                        <option value="portrait_pj">Retrato PJ</option>
                        <option value="portrait_npc">Retrato PNJ</option>
                        <option value="map">Mapa</option>
                        <option value="scene">Ilustración</option>
                        <option value="compendio">Compendio</option>
                        <option value="cantera">Cantera (lugares y escenarios)</option>
                        <option value="lore">Lore / ambientación</option>
                        <option value="mecanica">Mecánica / subsistema</option>
                        <option value="document">Documento</option>
                        <option value="style_sample">Muestra de estilo</option>
                        <option value="oracle">Oráculo / tablas</option>
                        <option value="roster">Elenco</option>
                        <option value="index">Índice de aventura</option>
                        <option value="audio">Audio</option>
                        <option value="other">Otro</option>
                      </select>
                    )}
                  </div>

                  {/* Metadata line & Link Badges */}
                  <div className="flex items-center justify-between mt-1 text-[11px] text-[var(--text-secondary)] italic flex-wrap gap-1">
                    <span>
                      {f.type || 'Documento'} • {f.length.toLocaleString('es-ES')}{' '}
                      {f.isImage || f.isAudio ? 'bytes' : 'caracteres'}
                      {f.category === 'style_sample' && (
                        <>
                          {' • '}
                          <strong
                            className="text-emerald-800 not-italic"
                            title="Solo se usó para aprender el estilo; su texto no se envía al modelo"
                          >
                            no ocupa contexto
                          </strong>
                        </>
                      )}
                      {f.category === 'oracle' && (
                        <>
                          {' • '}
                          <strong
                            className="text-[var(--accent)] not-italic"
                            title="Se envía entero en cada turno para que el Narrador pueda consultarlo en el momento"
                          >
                            tabla de oráculo
                          </strong>
                        </>
                      )}
                      {countsAsContext(f) && textChars > 0 && (
                        <>
                          {' • '}
                          <strong
                            className={
                              (f.length || 0) / textChars > 0.4
                                ? 'text-red-700 not-italic'
                                : 'text-[var(--text-secondary)] not-italic'
                            }
                            title="Parte del texto que se envía al modelo en cada turno que ocupa este archivo"
                          >
                            {Math.max(1, Math.round(((f.length || 0) / textChars) * 100))}% del contexto
                          </strong>
                        </>
                      )}
                      {f.onDemand && (
                        <>
                          {' • '}
                          <strong
                            className="text-emerald-800 dark:text-emerald-300 not-italic"
                            title="Su texto no se envía en cada turno; el Narrador solo recibe fragmentos cuando los disparadores lo activan"
                          >
                            de consulta
                          </strong>
                        </>
                      )}
                    </span>
                    <div className="flex gap-1 items-center flex-wrap">
                      {isProtagonistPortrait && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 px-1.5 py-0.2 rounded font-cinzel font-bold">
                          <Star className="w-3.5 h-3.5" />
                          Protagonista
                        </span>
                      )}
                      {isProtagonistSheet && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 rounded font-cinzel font-bold">
                          <Scroll className="w-3.5 h-3.5" />
                          Ficha OC
                        </span>
                      )}
                      {linkedNpc && (
                        <span
                          className="text-[10px] bg-purple-100 text-purple-900 border border-purple-300 px-1.5 py-0.2 rounded font-cinzel font-bold"
                          title={
                            esRetratoDelNpc
                              ? `Vinculado como retrato al PNJ: ${linkedNpc.name}`
                              : `El nombre de este archivo contiene a ${linkedNpc.name}, un PNJ de la campaña. Es solo una coincidencia de nombre, no una vinculación: el archivo no es su retrato ni su ficha.\n\n⚠️ Y tiene un efecto real en la búsqueda: el nombre del fichero se indexa con TODOS sus fragmentos, así que este documento puntúa por «${linkedNpc.name}» en cada uno de ellos y compite con ventaja contra los demás.`
                          }
                        >
                          {linkedNpc.name}
                        </span>
                      )}
                      {linkedLoc && (
                        <span
                          className="text-[10px] bg-blue-100 text-blue-900 border border-blue-300 px-1.5 py-0.2 rounded font-cinzel font-bold"
                          title={`Vinculado al lugar: ${linkedLoc.name}`}
                        >
                          {linkedLoc.name}
                        </span>
                      )}
                      {f.pinnedToScene && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-400 dark:border-amber-700 px-1.5 py-0.2 rounded font-cinzel font-bold shrink-0"
                          title="Fijado como escenario activo: sus fragmentos tienen máxima prioridad y cupo ampliado en los turnos"
                        >
                          <MapPin className="w-3 h-3" />
                          Escenario Activo
                        </span>
                      )}
                      {f.isImage && f.analysis && (
                        <span
                          className="inline-flex items-center gap-1.5 text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.2 rounded font-cinzel font-semibold shrink-0"
                          title="Análisis visual registrado en la memoria de la campaña"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          En Memoria
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Adaptive Image Container */}
                  {f.isImage && (f.content.startsWith('data:image') || f.content.startsWith('http')) && (
                    <div className="mt-3 flex flex-col gap-2">
                      <div
                        className="relative w-full aspect-[4/3] bg-[#1a1714] rounded-lg overflow-hidden border border-[var(--glass-border)] shadow-xs group/img flex items-center justify-center cursor-pointer"
                        onClick={() => setLightboxFile(f)}
                        title="Clic para ampliar imagen en alta resolución y ver opciones"
                      >
                        {/* Ambient blurred backdrop if contained */}
                        {fit === 'contain' && (
                          <div
                            className="absolute inset-0 bg-cover bg-center filter blur-md opacity-25 scale-110"
                            style={{ backgroundImage: `url(${f.content})` }}
                          />
                        )}

                        <img
                          src={f.content}
                          alt={f.name}
                          className={`relative z-10 w-full h-full transition-all duration-300 ${
                            fit === 'cover'
                              ? currentCat === 'portrait_pj' || currentCat === 'portrait_npc'
                                ? 'object-cover object-[center_15%]'
                                : 'object-cover object-center'
                              : 'object-contain object-center'
                          }`}
                          referrerPolicy="no-referrer"
                        />

                        {/* Top Fit Toggle Button */}
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            toggleImageFit(f.id, currentCat === 'map' ? 'contain' : 'cover');
                          }}
                          className="absolute top-2 right-2 z-20 px-2 py-1 bg-black/70 hover:bg-black text-white text-[10px] font-cinzel rounded shadow-md backdrop-blur-xs flex items-center gap-1 border border-white/20 transition-all opacity-0 group-hover/img:opacity-100 cursor-pointer"
                          title="Alternar entre encuadre centrado en rostro o vista completa"
                        >
                          {fit === 'cover' ? 'Rostro / Centro' : 'Completo'}
                        </button>

                        {/* Hover Overlay with Action hints */}
                        <div className="absolute inset-0 z-10 bg-black/45 opacity-0 group-hover/img:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-cinzel font-bold text-center px-2 pointer-events-none">
                          <span className="inline-flex items-center gap-1.5 bg-black/60 px-3 py-1.5 rounded-md border border-white/30 backdrop-blur-xs">
                            <Search className="w-3.5 h-3.5" />
                            Ampliar / Acciones
                          </span>
                        </div>
                      </div>

                      {f.analysis ? (
                        <div className="bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] border border-[var(--user-border)] p-2.5 rounded-md text-xs text-[var(--text-secondary)]">
                          <div className="font-cinzel font-bold text-[10px] text-[var(--accent)] mb-1 flex justify-between items-center">
                            <span className="inline-flex items-center gap-1.5">
                              <Search className="w-3.5 h-3.5" />
                              ANÁLISIS EN MEMORIA
                            </span>
                            <button
                              onClick={() => handleOpenAnalysisModal(f)}
                              className="text-[10px] text-[var(--accent)] hover:underline cursor-pointer font-normal"
                            >
                              Ver / Editar
                            </button>
                          </div>
                          <p className="line-clamp-2 italic m-0">{f.analysis}</p>
                        </div>
                      ) : (
                        onAnalyzeImageFile && (
                          <button
                            onClick={() => onAnalyzeImageFile(f)}
                            disabled={extractingFileIds.includes(f.id)}
                            className="w-full py-1.5 bg-amber-100/70 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-md text-xs font-cinzel font-bold transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
                          >
                            {extractingFileIds.includes(f.id) ? (
                              <>
                                <span className="inline-block w-3.5 h-3.5 border-2 border-amber-800 border-t-transparent rounded-full animate-spin" />
                                <span>Analizando en 2º plano...</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" /> Analizar para Memoria
                              </>
                            )}
                          </button>
                        )
                      )}
                    </div>
                  )}

                  {/* Audio Player */}
                  {f.isAudio && (
                    <audio controls className="w-full mt-3 h-8">
                      <source src={f.content} type={f.mime || 'audio/mpeg'} />
                      Tu navegador no soporta el elemento de audio.
                    </audio>
                  )}

                  {/* Document Text Snippet */}
                  {!f.isImage && !f.isAudio && (
                    <div className="mt-3">
                      <div
                        onClick={() => abrirLectorDocumento(f, false)}
                        className="text-xs text-[var(--text-secondary)] line-clamp-3 bg-black/5 hover:bg-black/10 p-2.5 rounded-md italic cursor-pointer transition-colors group/snip relative border border-transparent hover:border-[var(--glass-border)]"
                        title="Haz clic para abrir el documento completo en el lector Markdown"
                      >
                        {f.content.slice(0, 180)}...
                        <span className="block mt-1 text-[10px] font-cinzel font-bold text-[var(--accent)] not-italic opacity-75 group-hover/snip:opacity-100 flex items-center gap-1">
                          <Eye className="w-3 h-3" /> Leer documento completo...
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Actions toolbar */}
                <div className="mt-4 pt-2 border-t border-[var(--glass-border)] flex flex-wrap items-center justify-between gap-1.5 text-xs">
                  <div className="flex gap-1.5 flex-wrap items-center">
                    {!f.isImage && !f.isAudio && (
                      <>
                        {/* Igual que en las imágenes: la acción sigue a la categoría.
                            Una muestra de estilo o un documento de lore no ofrecen
                            extraer la ficha del protagonista. */}

                        {/*
                          ETIQUETAS DE BÚSQUEDA, LO QUE HACE ENCONTRABLE UN
                          DOCUMENTO DE CONSULTA.

                          Solo tiene sentido en los de consulta: los que viajan
                          enteros ya están delante del Narrador y no hace falta
                          buscarlos. Y se avisa en ámbar cuando faltan, porque
                          un documento de consulta sin etiquetas depende de que
                          las palabras exactas estén escritas dentro, que es
                          justo lo que falla con «Jarlaxle» y la cultura drow.
                        */}
                        {!f.isImage && !f.isAudio && f.onDemand && onGenerarEtiquetas && (
                          <button
                            onClick={() => (f.etiquetasBusqueda ? abrirEtiquetas(f) : onGenerarEtiquetas(f))}
                            disabled={extractingFileIds.includes(f.id)}
                            className={`px-2 py-1 rounded text-[10px] md:text-[11px] font-cinzel font-bold transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5 border ${
                              f.etiquetasBusqueda
                                ? 'bg-[var(--surface)] border-[var(--user-border)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                                : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                            }`}
                            title={
                              f.etiquetasBusqueda
                                ? 'Ver y editar los términos con los que el buscador encuentra este documento.'
                                : 'Sin etiquetas. El buscador solo lo encontrará si la escena usa las palabras exactas que hay escritas dentro. Púlsalo para que la IA lo lea una vez y escriba por qué términos debería salir, incluyendo a qué personajes de tu campaña les sirve aunque no los nombre.'
                            }
                          >
                            {extractingFileIds.includes(f.id) ? (
                              <>
                                <span className="inline-block w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                <span>Leyendo…</span>
                              </>
                            ) : (
                              <>
                                <Tags className="w-3.5 h-3.5" />
                                {f.etiquetasBusqueda
                                  ? `${f.etiquetasBusqueda.split(',').filter(t => t.trim()).length} etiquetas`
                                  : 'Sin etiquetas'}
                              </>
                            )}
                          </button>
                        )}
                        {currentCat === 'oracle' && onDistillOracle && (
                          <button
                            onClick={() => onDistillOracle(f)}
                            disabled={extractingFileIds.includes(f.id)}
                            className="px-2 py-1 bg-[var(--accent)] text-[var(--on-accent)] border border-[var(--accent)] rounded text-[10px] md:text-[11px] font-cinzel font-bold hover:bg-[var(--accent-hover)] transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                            title="Quedarse solo con las tablas y las reglas y tirar los ejemplos de partida y los créditos. Es lo que viajará al Narrador."
                          >
                            {extractingFileIds.includes(f.id) ? (
                              <>
                                <span className="inline-block w-3 h-3 border-2 border-[var(--on-accent)] border-t-transparent rounded-full animate-spin" />
                                <span>Destilando...</span>
                              </>
                            ) : (
                              <>
                                <Scissors className="w-3.5 h-3.5" />
                                {f.analysis && f.analysis.trim().length > 80
                                  ? 'Volver a destilar'
                                  : 'Destilar la tabla'}
                              </>
                            )}
                          </button>
                        )}
                        {/* Botón universal para leer en Markdown o editar cualquier archivo de texto */}
                        <button
                          onClick={() => abrirLectorDocumento(f, false)}
                          className="px-2 py-1 bg-[var(--surface)] border border-[var(--user-border)] rounded text-[10px] md:text-[11px] font-cinzel font-bold hover:bg-[var(--accent)] hover:text-[var(--on-accent)] transition-colors cursor-pointer flex items-center gap-1"
                          title="Abrir lector Markdown con formato enriquecido y editor del documento"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> Leer / Editar
                        </button>

                        {currentCat === 'oracle' && f.analysis && f.analysis.trim().length > 80 && (
                          <button
                            onClick={() => handleOpenAnalysisModal(f)}
                            className="px-2 py-1 bg-[var(--surface)] border border-[var(--user-border)] rounded text-[10px] md:text-[11px] font-cinzel hover:bg-[var(--accent)] hover:text-[var(--on-accent)] transition-colors cursor-pointer flex items-center gap-1"
                            title="Leer y corregir a mano lo que se le manda al Narrador"
                          >
                            <Search className="w-3.5 h-3.5" /> Ver el destilado
                          </button>
                        )}
                        {onToggleOnDemand &&
                          currentCat !== 'style_sample' &&
                          currentCat !== 'oracle' &&
                          currentCat !== 'roster' &&
                          currentCat !== 'index' && (
                          <button
                            onClick={() => onToggleOnDemand(f.id, !f.onDemand)}
                            className={`px-2 py-1 border rounded text-[10px] md:text-[11px] font-cinzel transition-colors cursor-pointer flex items-center gap-1 ${
                              f.onDemand
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                : 'bg-[var(--surface)] border-[var(--user-border)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)]'
                            }`}
                            title={
                              f.onDemand
                                ? 'Ahora es de consulta: su texto no se envía en cada turno. Pulsa para volver a incluirlo siempre.'
                                : 'Su texto se envía en cada turno. Pulsa para dejarlo solo como material de consulta y ahorrar contexto.'
                            }
                          >
                            {f.onDemand ? (
                              <>
                                <BookOpen className="w-3.5 h-3.5" /> De consulta
                              </>
                            ) : (
                              <>
                                <Pin className="w-3.5 h-3.5" /> Siempre presente
                              </>
                            )}
                          </button>
                        )}
                        {onTogglePinnedToScene && !f.isImage && !f.isAudio && (
                          <button
                            onClick={() => onTogglePinnedToScene(f.id, !f.pinnedToScene)}
                            className={`px-2 py-1 border rounded text-[10px] md:text-[11px] font-cinzel transition-colors cursor-pointer flex items-center gap-1 ${
                              f.pinnedToScene
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-700 font-bold shadow-xs'
                                : 'bg-[var(--surface)] border-[var(--user-border)] text-[var(--text-secondary)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)]'
                            }`}
                            title={
                              f.pinnedToScene
                                ? 'Este documento está fijado como escenario activo: sus fragmentos tienen máxima prioridad y cupo ampliado en los turnos. Pulsa para desmarcar.'
                                : 'Fijar como escenario activo: da máxima prioridad y cupo a las canteras de este lugar mientras dure la escena.'
                            }
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            {f.pinnedToScene ? '📍 Escenario Activo' : 'Fijar Escena'}
                          </button>
                        )}
                      </>
                    )}

                    {f.isImage && (
                      <>
                        <button
                          onClick={() => onOpenMap(f)}
                          className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--user-border)] rounded text-[10px] md:text-[11px] font-cinzel hover:bg-[var(--accent)] hover:text-[var(--on-accent)] transition-colors cursor-pointer flex items-center gap-1 font-bold"
                          title="Abrir como mapa interactivo con cuadrícula y marcadores"
                        >
                          <Map className="w-3.5 h-3.5" /> Mapa Táctico
                        </button>
                        {f.analysis && (
                          <button
                            onClick={() => handleOpenAnalysisModal(f)}
                            className="px-2 py-1 bg-[var(--surface)] border border-[var(--user-border)] rounded text-[10px] md:text-[11px] font-cinzel hover:bg-[var(--accent)] hover:text-[var(--on-accent)] transition-colors cursor-pointer flex items-center gap-1"
                            title="Ver y editar el análisis visual guardado en memoria"
                          >
                            <Search className="w-3.5 h-3.5" /> Análisis
                          </button>
                        )}
                        {/* La acción depende de dónde esté archivada la imagen: un
                            retrato del protagonista no debe ofrecer crear un PNJ. */}

                        {onUsePortraitAsPc && currentCat === 'portrait_pj' && (
                          <button
                            onClick={() => onUsePortraitAsPc(f)}
                            disabled={isGenerating}
                            className="px-2 py-1 bg-amber-50 text-amber-900 border border-amber-300 rounded text-[10px] md:text-[11px] font-cinzel hover:bg-[var(--accent)] hover:text-[var(--on-accent)] transition-colors cursor-pointer disabled:opacity-50 font-bold flex items-center gap-1"
                            title="Usar esta imagen como retrato del protagonista"
                          >
                            <Star className="w-3.5 h-3.5" /> Retrato del PJ
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  <button
                    onClick={() => onDeleteFile(f)}
                    className="text-red-700 hover:text-red-900 p-1 font-bold cursor-pointer transition-colors ml-auto"
                    title="Eliminar archivo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />{' '}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* High-Resolution Lightbox Modal */}
      {lightboxFile && (
        <div
          className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4 backdrop-blur-xs"
          onClick={() => setLightboxFile(null)}
        >
          <div
            className="bg-[#1c1917] border border-amber-900/40 rounded-xl overflow-hidden max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex justify-between items-center px-4 py-3 bg-[#141210] border-b border-amber-900/30 text-amber-100">
              <div className="font-cinzel font-bold text-sm truncate flex items-center gap-2">
                <Image className="w-3.5 h-3.5" /> {lightboxFile.name}
              </div>
              <button
                onClick={() => setLightboxFile(null)}
                className="text-amber-200/70 hover:text-white text-lg font-bold px-2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />{' '}
              </button>
            </div>

            {/* Image Canvas */}
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-black/40 min-h-[300px]">
              <img
                src={lightboxFile.content}
                alt={lightboxFile.name}
                className="max-h-[65vh] max-w-full object-contain rounded shadow-lg border border-white/10"
                referrerPolicy="no-referrer"
              />
            </div>

            {/* Lightbox Footer Actions */}
            <div className="p-4 bg-[#141210] border-t border-amber-900/30 flex flex-wrap items-center justify-between gap-3 text-xs font-cinzel">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const cat = getFileCategory(lightboxFile);
                    toggleImageFit(lightboxFile.id, cat === 'map' ? 'contain' : 'cover');
                  }}
                  className="px-3 py-1.5 bg-amber-950/60 hover:bg-amber-900 text-amber-200 border border-amber-700/50 rounded cursor-pointer transition-colors"
                >
                  {imageFits[lightboxFile.id] === 'cover' ? 'Encuadre Centrado' : 'Modo Completo'}
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => {
                    setLightboxFile(null);
                    onOpenMap(lightboxFile);
                  }}
                  className="px-3 py-1.5 bg-amber-900/40 hover:bg-amber-800 text-amber-100 border border-amber-700/50 rounded cursor-pointer transition-colors"
                >
                  <Map className="w-3.5 h-3.5" /> Abrir como Mapa
                </button>
                {onAnalyzeImageFile && (
                  <button
                    onClick={() => {
                      const file = lightboxFile;
                      setLightboxFile(null);
                      onAnalyzeImageFile(file);
                    }}
                    disabled={isGenerating}
                    className="px-3 py-1.5 bg-purple-900/50 hover:bg-purple-800 text-purple-200 border border-purple-700/50 rounded cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Analizar con IA
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Analysis View / Edit Modal */}
      {archivoDeEtiquetas && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--bg-color)] p-5 rounded-lg shadow-2xl border border-[var(--glass-border)] w-[580px] max-w-full font-lora flex flex-col max-h-[90vh]">
            <h4 className="font-cinzel text-lg text-[var(--accent)] mb-1 font-bold flex items-center gap-2">
              <Tags className="w-4 h-4" /> Etiquetas de búsqueda
            </h4>
            <p className="text-xs text-[var(--text-secondary)] mb-1 truncate" title={archivoDeEtiquetas.name}>
              {archivoDeEtiquetas.name}
            </p>
            <p className="text-xs text-[var(--text-secondary)] mb-3 leading-relaxed">
              Los términos por los que el buscador encuentra este documento. El buscador casa palabras,
              no significados: si sabes que este texto le sirve a alguien cuyo nombre no aparece dentro,
              añádelo aquí y lo encontrará. Separa por comas.
            </p>

            {/*
              Las etiquetas se enseñan también como píldoras, no solo como
              texto suelto. Ochenta términos separados por comas en una línea
              son ilegibles, y lo que se viene a hacer aquí es echarles un ojo
              para ver si falta alguno.
            */}
            {borradorEtiquetas.trim() && (
              <div className="flex flex-wrap gap-1 mb-3 max-h-28 overflow-y-auto">
                {borradorEtiquetas
                  .split(',')
                  .map(t => t.trim())
                  .filter(Boolean)
                  .map((t, i) => (
                    <span
                      key={`${t}-${i}`}
                      className="text-[10px] bg-[var(--surface)] border border-[var(--user-border)] px-1.5 py-0.5 rounded font-sans"
                    >
                      {t}
                    </span>
                  ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto mb-3">
              <textarea
                value={borradorEtiquetas}
                onChange={e => setBorradorEtiquetas(e.target.value)}
                placeholder="drow, Menzoberranzan, Lolth, matriarcado, Jarlaxle, Braelin…"
                className="w-full h-40 bg-[var(--surface)] border border-[var(--user-border)] p-3 rounded-lg text-sm font-lora outline-none focus:border-[var(--accent)] leading-relaxed shadow-inner"
              />
            </div>

            <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-[var(--glass-border)]">
              {onGenerarEtiquetas && (
                <button
                  onClick={() => {
                    const f = archivoDeEtiquetas;
                    setArchivoDeEtiquetas(null);
                    void onGenerarEtiquetas(f);
                  }}
                  disabled={extractingFileIds.includes(archivoDeEtiquetas.id)}
                  className="text-xs font-cinzel text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer disabled:opacity-50 flex items-center gap-1"
                  title="Volver a leer el documento y rehacer las etiquetas desde cero. Se pierde lo escrito a mano."
                >
                  <Tags className="w-3.5 h-3.5" /> Regenerar
                </button>
              )}
              <div className="flex gap-2 ml-auto">
                <button
                  onClick={() => setArchivoDeEtiquetas(null)}
                  className="px-3 py-1.5 rounded text-xs font-cinzel border border-[var(--user-border)] hover:bg-[var(--surface)] cursor-pointer"
                >
                  Cerrar
                </button>
                {onGuardarEtiquetas && (
                  <button
                    onClick={async () => {
                      await onGuardarEtiquetas(archivoDeEtiquetas.id, borradorEtiquetas.trim());
                      setArchivoDeEtiquetas(null);
                    }}
                    className="px-3 py-1.5 rounded text-xs font-cinzel font-bold bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    Guardar
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Lectura Markdown y Edición de Documento */}
      {documentoEnLectura && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-50 p-2 sm:p-4 md:p-6">
          <div className="bg-[var(--bg-color)] border border-[var(--glass-border)] rounded-xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col font-lora overflow-hidden">
            {/* Cabecera del Modal */}
            <div className="p-3 sm:p-4 border-b border-[var(--glass-border)] bg-[var(--surface-soft)] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center shrink-0 text-[var(--accent)]">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-cinzel text-sm sm:text-base font-bold text-[var(--text-primary)] truncate" title={documentoEnLectura.name}>
                      {documentoEnLectura.name}
                    </h3>
                    <span className="text-[10px] font-cinzel px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-900 border border-amber-500/30 uppercase font-bold shrink-0">
                      {documentoEnLectura.category || 'document'}
                    </span>
                    <span className={`text-[10px] font-cinzel px-2 py-0.5 rounded-full border font-bold shrink-0 ${
                      documentoEnLectura.onDemand
                        ? 'bg-blue-50 text-blue-900 border-blue-300'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    }`}>
                      {documentoEnLectura.onDemand ? 'De consulta' : 'Siempre presente'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    {borradorDoc.length.toLocaleString()} caracteres · ~{Math.round(borradorDoc.length / 4).toLocaleString()} tokens estimados
                  </p>
                </div>
              </div>

              {/* Botones de control y pestañas */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <div className="flex bg-[var(--surface)] p-0.5 rounded-lg border border-[var(--user-border)]">
                  <button
                    onClick={() => setModoEdicionDoc(false)}
                    className={`px-2.5 sm:px-3 py-1 text-xs font-cinzel font-bold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                      !modoEdicionDoc
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-2xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Vista Lectura</span>
                  </button>
                  <button
                    onClick={() => setModoEdicionDoc(true)}
                    className={`px-2.5 sm:px-3 py-1 text-xs font-cinzel font-bold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${
                      modoEdicionDoc
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] shadow-2xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Editar</span>
                  </button>
                </div>

                <button
                  onClick={handleCopiarDoc}
                  className="p-1.5 rounded-md border border-[var(--user-border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] transition-all cursor-pointer"
                  title="Copiar texto al portapapeles"
                >
                  {docCopiado ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>

                <button
                  onClick={() => setDocumentoEnLectura(null)}
                  className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                  title="Cerrar visor"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Cuerpo del Documento */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[var(--surface)] min-h-[300px] max-h-[65vh]">
              {!modoEdicionDoc ? (
                <div className="prose dark:prose-invert max-w-none font-lora text-[var(--text-primary)] leading-relaxed text-sm sm:text-base space-y-3">
                  {borradorDoc.trim() ? (
                    <ReactMarkdown>{borradorDoc}</ReactMarkdown>
                  ) : (
                    <p className="italic text-[var(--text-secondary)] text-center py-12">
                      Este documento no contiene texto todavía. Pulsa en «Editar» para añadir contenido.
                    </p>
                  )}
                </div>
              ) : (
                <div className="h-full flex flex-col min-h-[360px]">
                  <textarea
                    value={borradorDoc}
                    onChange={e => setBorradorDoc(e.target.value)}
                    placeholder="Escribe o pega aquí el contenido en Markdown..."
                    className="flex-1 w-full p-4 bg-[var(--bg-color)] border border-[var(--user-border)] rounded-lg text-xs sm:text-sm font-mono leading-relaxed outline-none focus:border-[var(--accent)] resize-none shadow-inner min-h-[340px]"
                  />
                </div>
              )}
            </div>

            {/* Pie del Modal */}
            <div className="p-3 sm:p-4 border-t border-[var(--glass-border)] bg-[var(--surface-soft)] flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
              <div className="flex items-center gap-2">
                {onToggleOnDemand &&
                  documentoEnLectura.category !== 'style_sample' &&
                  documentoEnLectura.category !== 'oracle' &&
                  documentoEnLectura.category !== 'roster' &&
                  documentoEnLectura.category !== 'index' && (
                  <button
                    onClick={async () => {
                      const nuevoOnDemand = !documentoEnLectura.onDemand;
                      await onToggleOnDemand(documentoEnLectura.id, nuevoOnDemand);
                      setDocumentoEnLectura(prev => (prev ? { ...prev, onDemand: nuevoOnDemand } : null));
                    }}
                    className={`px-2.5 py-1 border rounded text-[11px] font-cinzel font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                      documentoEnLectura.onDemand
                        ? 'bg-blue-50 text-blue-900 border-blue-300 hover:bg-blue-100'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                    }`}
                  >
                    {documentoEnLectura.onDemand ? <BookOpen className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                    {documentoEnLectura.onDemand ? 'Cambiar a: Siempre presente' : 'Cambiar a: De consulta'}
                  </button>
                )}
                {onTogglePinnedToScene && !documentoEnLectura.isImage && !documentoEnLectura.isAudio && (
                  <button
                    onClick={async () => {
                      const nuevoPin = !documentoEnLectura.pinnedToScene;
                      await onTogglePinnedToScene(documentoEnLectura.id, nuevoPin);
                      setDocumentoEnLectura(prev => (prev ? { ...prev, pinnedToScene: nuevoPin } : null));
                    }}
                    className={`px-2.5 py-1 border rounded text-[11px] font-cinzel font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                      documentoEnLectura.pinnedToScene
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-700 font-bold'
                        : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--user-border)] hover:bg-[var(--accent)] hover:text-[var(--on-accent)]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {documentoEnLectura.pinnedToScene ? '📍 Fijado como Escenario Activo' : '📍 Fijar como Escenario Activo'}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {modoEdicionDoc ? (
                  <>
                    <button
                      onClick={() => {
                        setBorradorDoc(documentoEnLectura.content || '');
                        setModoEdicionDoc(false);
                      }}
                      disabled={isGuardandoDoc}
                      className="px-3 py-1.5 text-xs font-cinzel border border-[var(--glass-border)] rounded-md hover:bg-[var(--surface)] cursor-pointer text-[var(--text-secondary)]"
                    >
                      Descartar
                    </button>
                    <button
                      onClick={handleGuardarContenidoDoc}
                      disabled={isGuardandoDoc}
                      className="px-4 py-1.5 text-xs font-cinzel bg-emerald-700 hover:bg-emerald-800 text-white rounded-md font-bold cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {isGuardandoDoc ? 'Guardando...' : 'Guardar Cambios'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setModoEdicionDoc(true)}
                      className="px-3 py-1.5 text-xs font-cinzel border border-[var(--user-border)] bg-[var(--surface)] hover:border-[var(--accent)] rounded-md font-bold cursor-pointer transition-colors flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editar Documento
                    </button>
                    <button
                      onClick={() => setDocumentoEnLectura(null)}
                      className="px-4 py-1.5 text-xs font-cinzel bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] rounded-md font-bold cursor-pointer transition-colors shadow-2xs"
                    >
                      Cerrar
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {isEditingModalOpen && selectedAnalysisFile && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--bg-color)] p-6 rounded-lg shadow-2xl border border-[var(--glass-border)] w-[580px] max-w-full font-lora flex flex-col max-h-[90vh]">
            <h4 className="font-cinzel text-lg text-[var(--accent)] mb-1 font-bold flex items-center gap-2">
              <Image className="w-3.5 h-3.5" /> Análisis en Memoria: {selectedAnalysisFile.name}
            </h4>
            <p className="text-xs text-[var(--text-secondary)] mb-3">
              Esta descripción visual es consultada por el Narrador IA para mantener coherencia en las
              escenas.
            </p>
            <div className="flex-1 overflow-y-auto mb-4">
              <textarea
                value={analysisDraft}
                onChange={e => setAnalysisDraft(e.target.value)}
                placeholder="Escribe o edita el análisis visual de esta imagen..."
                className="w-full h-64 bg-[var(--surface)] border border-[var(--user-border)] p-3 rounded-lg text-sm font-lora outline-none focus:border-[var(--accent)] leading-relaxed shadow-inner"
              />
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-[var(--glass-border)]">
              {onDeleteFileAnalysis && selectedAnalysisFile.analysis && (
                <button
                  onClick={async () => {
                    await onDeleteFileAnalysis(selectedAnalysisFile.id);
                    setIsEditingModalOpen(false);
                    setSelectedAnalysisFile(null);
                  }}
                  className="text-xs font-cinzel text-red-700 hover:text-red-900 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Borrar Análisis
                </button>
              )}
              <div className="flex gap-2 ml-auto">
                <button
                  onClick={() => setIsEditingModalOpen(false)}
                  className="px-4 py-1.5 text-xs font-cinzel border border-[var(--glass-border)] rounded hover:bg-[var(--surface)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSaveAnalysis}
                  className="px-4 py-1.5 text-xs font-cinzel bg-emerald-700 text-white rounded hover:bg-emerald-800 font-bold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Guardar en Memoria
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
