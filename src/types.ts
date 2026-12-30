export interface Project {
  id: string;
  name: string;
  instructions: string;
  memory: Memory;
  files: ProjectFile[];
  chats: Chat[];
  lastMemoryUpdate?: number;
  /** Conteo acumulado de mensajes en la última síntesis de memoria persistente para disparar hitos narrativos */
  lastMemoryMessageCount?: number;
  combatStatus?: CombatStatus;
  /** Definición del calendario de la campaña. Sin ella, el tiempo no se lleva. */
  calendar?: CalendarConfig;
  /** Momento en el que está la campaña ahora mismo. */
  currentDate?: CampaignDate;
  /** Qué pasó cada día, ordenado por fecha en lugar de por capítulo. */
  timeline?: TimelineEntry[];
  /** Consecuencias con fecha de vencimiento: el mundo actuando por su cuenta. */
  threads?: ScheduledThread[];
  /** Configuración de gestión de enfermedades, agotamiento y penalizadores de salud. */
  diseaseConfig?: DiseaseConfig;
  /** Si es true, la IA no resuelve tiradas de PNJs/DM automáticamente, sino que pide al usuario que las tire. */
  manualDmRolls?: boolean;
}

export type DiseaseRuleSystem = 'dnd5e' | 'dnd5e_2024' | 'custom' | 'narrative_only';

export interface DiseaseConfig {
  system: DiseaseRuleSystem;
  autoPenalties: boolean;
  exhaustionRules?: string;
  customRules?: string;
}

export interface CalendarConfig {
  name: string;
  months: { name: string; days: number }[];
  /** Días intercalares que no pertenecen a ningún mes; van tras el mes indicado. */
  festivals?: { name: string; afterMonth: number }[];
  weekdays?: string[];
  /** Cómo se nombra el año: «DR», «ABY», «d. C.»… */
  yearSuffix?: string;
  /**
   * En qué estación cae el primer día del año.
   *
   * No todos los calendarios arrancan en primavera. Harptos empieza en Martillo
   * —«Deepwinter», y su primer festival es Pleno Invierno—, y el gregoriano en
   * enero. Dar por hecho que el año abre en primavera desplazaba la estación un
   * cuarto de año entero: la aplicación decía «primavera» mientras enseñaba
   * «Pleno Invierno» ocho líneas más abajo.
   */
  estacionInicial?: 'primavera' | 'verano' | 'otoño' | 'invierno';
}

export interface CampaignDate {
  year: number;
  /** Día del año, 1-based, contando los festivales intercalares. */
  dayOfYear: number;
  /** Minutos desde medianoche. */
  minute: number;
}

export interface TimelineEntry {
  id: string;
  /** Día absoluto, para ordenar sin recalcular meses. */
  absDay: number;
  /** La fecha ya escrita, para no depender de la configuración al mostrarla. */
  date: string;
  /** Título o encabezado temático de la entrada (ej. "Mi fiesta de cumpleaños", "Llegada a Luskan") */
  title?: string;
  summary: string;
  /** Emoticono o ánimo/mood temático asociado al acontecimiento (ej. 🌸, 😊, ⚔️, 🍷, 👑) */
  mood?: string;
  /** URLs o imágenes asociadas a este acontecimiento/escena */
  images?: string[];
  /** Duración o etiqueta de nota de voz/audio (ej. "00:49") */
  audioDuration?: string;
  /** Si es un borrador o apunte provisional */
  isDraft?: boolean;
  /** Etiquetas adicionales o de contexto */
  tags?: string[];
  chatId?: string;
  /** ID del mensaje de chat que originó esta entrada (para sincronización precisa al borrar). */
  msgId?: string;
  /** Índice del mensaje en la lista de mensajes del chat. */
  msgIndex?: number;
  /** Dónde transcurrió el día, tal como lo escribió el Narrador. */
  lugar?: string;
  /** El tiempo que hacía: «lluvia fina», «sol de justicia», «niebla». */
  clima?: string;
  /**
   * Algo digno de recordarse de ese día, con su tipo delante para poder
   * ilustrarlo: «relación — Kieron te confía su secreto».
   */
  hito?: string;
  /** Minutos desde medianoche, para saber a qué hora ocurrió. */
  minute?: number;
  /** Categoría especial de la entrada (noticia del mundo, rumor, inconsciencia, etc.) */
  tipo?: 'acontecimiento' | 'hito' | 'descubrimiento' | 'secreto' | 'descanso' | 'noticia' | 'rumor' | 'inconsciencia' | 'salto_temporal' | 'diario' | 'personal' | 'escena';
  /** Si representa o abarca un salto temporal de múltiples días */
  timeSkipDays?: number;
  /**
   * Quién escribió la entrada.
   *
   * No es lo mismo lo que narró la partida que lo que apuntó la jugadora por su
   * cuenta, y el diario debería distinguirlo de un vistazo: lo suyo son notas.
   * Las entradas anteriores a este campo se reconocen por el prefijo `manual_`
   * del identificador, que es como se venían creando a mano.
   */
  autoria?: 'narrador' | 'jugadora';
}

export interface ScheduledThread {
  id: string;
  title: string;
  /** Qué ocurre cuando vence. Es lo que se le inyecta al Narrador. */
  effect: string;
  dueAbsDay: number;
  /** La fecha de vencimiento ya escrita, para mostrarla sin recalcular. */
  dueDate: string;
  /** Si es secreto, la jugadora ve que hay algo en marcha pero no el qué. */
  hidden: boolean;
  status: 'pending' | 'fired' | 'cancelled';
  /** De dónde salió: el Narrador o la jugadora. */
  origin?: 'narrador' | 'jugadora';
}

export interface CombatStatus {
  isActive: boolean;
  round: number;
  turnIndex: number;
  combatants: Combatant[];
}

export interface Combatant {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  initiative: number;
  status: string;
  isPlayer: boolean;
}

export interface VisualMemoryItem {
  id: string;
  fileId: string;
  fileName: string;
  thumbnail?: string;
  analysis: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category?: 'weapon' | 'armor' | 'potion' | 'scroll' | 'magic' | 'equipment' | 'treasure' | 'gem' | 'jewelry' | 'other' | string;
  slot?: 'main_hand' | 'off_hand' | 'two_hands' | 'armor' | 'shield' | 'head' | 'ring' | 'amulet' | 'cloak' | 'boots' | 'gloves' | 'belt' | 'bag' | 'other' | string;
  quantity: number;
  weight?: number; // lbs
  equipped?: boolean;
  attuned?: boolean;
  description?: string;
  damageOrAc?: string; // e.g. "1d8+3 cortante" or "+2 CA"
  rarity?: 'common' | 'uncommon' | 'rare' | 'very_rare' | 'legendary' | 'artifact' | string;
  cost?: string;
  expiresInMinutes?: number;
  durationNote?: string;

  /*
   * Lo que separa el violín de un pergamino que hay que traducir.
   *
   * Su equipo es suyo y no hace nada: está ahí. Un objeto de misión, en
   * cambio, es una tarea con forma de objeto —una carta que entregar, un
   * colgante robado que quema, unas runas que alguien tiene que leer— y
   * mezclarlo con las pociones es perder de vista el hilo que arrastra.
   */
  /** Si es un objeto que arrastra trama, y no equipo de uso. */
  deMision?: boolean;
  /** Qué hay que hacer con él: «entregar a Beniago», «traducir», «devolver a su dueño». */
  encargo?: string;
  /** De dónde salió: quién se lo dio, a quién se lo quitó, dónde apareció. */
  origen?: string;
  /** La misión de la que cuelga, para poder agruparlo con lo demás de ese encargo. */
  mision?: string;
  /** Día absoluto de campaña en que entró en su mochila. */
  diaAbs?: number;
  /**
   * Ya entregado, traducido o devuelto.
   *
   * No se borra: un objeto de misión resuelto sigue contando lo que pasó, y
   * borrarlo deja la trama sin rastro. Se aparta a un lado y deja de pesar.
   */
  resuelto?: boolean;

  /*
   * SUYO, PERO NO EN SUS MANOS.
   *
   * Cuando la requisan, la detienen o la roban, sus cosas no dejan de existir:
   * cambian de sitio. Y eso es lo contrario de un hueco en la lista — es una
   * escena esperando: alguien las está mirando ahora mismo, alguien puede
   * reconocer lo que son, y ella puede recuperarlas, rescatarlas o negociarlas.
   *
   * Sin este campo, un registro de equipaje borraba el personaje entero: el
   * cuaderno, las varas, la capa y el escudo desaparecían de la mochila, el
   * Narrador dejaba de verlos, y la siguiente vez que alguien abría el petate
   * solo encontraba lo que recordaba de memoria —el violín y las hierbas—.
   */
  /** Quién lo tiene ahora, si no lo tiene ella: «los drow del Sombra», «Jarlaxle», «la aduana». */
  enPoderDe?: string;
  /** Dónde está, si se sabe: «en la bodega», «en el cofre del capitán». */
  dondeEsta?: string;
  /** Día absoluto de campaña en que se lo quitaron. */
  incautadoDiaAbs?: number;
  /** Si fue eliminado o consumido del inventario activo */
  eliminado?: boolean;
  /** Razón de la baja: «consumido», «destruido», «perdido», «eliminado a mano». */
  motivoBaja?: string;
  /** Día absoluto de campaña en que se dio de baja. */
  eliminadoDiaAbs?: number;
}

/** Un cambio de inventario leído de la etiqueta `[INVENTARIO: ...]` de un turno. */
export interface CambioDeInventario {
  /** Objetos que entran, con su cantidad. */
  altas: { nombre: string; cantidad: number; detalles?: string; encargo?: string; origen?: string; deMision?: boolean; equipped?: boolean }[];
  /** Objetos que salen, con su cantidad. */
  bajas: { nombre: string; cantidad: number; motivo?: string }[];
  /** Objetos que siguen siendo suyos pero los tiene otro: requisados, robados, empeñados. */
  incautadas: { nombre: string; cantidad: number; enPoderDe?: string; dondeEsta?: string }[];
  /** Monedas que entran o salen, en su propia denominación. */
  monedas: Partial<Record<'cp' | 'sp' | 'ep' | 'gp' | 'pp', number>>;
}

/** Qué clase de cosa se ha aprendido. */
export type TipoDeAprendizaje = 'conjuro' | 'rasgo' | 'competencia' | 'mejora' | 'otro';

/**
 * Algo que el personaje ha ganado jugando y que la ficha subida no recoge.
 *
 * La ficha se sube una vez y se queda congelada en el nivel que tuviera ese
 * día. La aplicación llevaba la cuenta del NÚMERO de nivel y de nada más, así
 * que todo lo que se gana al subir —conjuros, espacios, rasgos de clase,
 * competencias, mejoras de característica— no constaba en ningún sitio.
 */
export interface Aprendizaje {
  id: string;
  name: string;
  tipo: TipoDeAprendizaje;
  /** Detalle corto: escuela, nivel del conjuro, para qué sirve. */
  notas?: string;
  /** Nivel de personaje al que lo ganó, si se sabe. */
  nivel?: string;
  /** Día absoluto de campaña en que lo aprendió. */
  diaAbs?: number;
}

export interface PlayerAttributes {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
}

/**
 * Una dolencia con su reloj, no una palabra suelta en «condiciones».
 *
 * Una enfermedad en esta mesa no es una etiqueta: es una salvación de CON cada
 * 24 h, y dos éxitos seguidos la curan. Eso es una cuenta, y una cuenta no cabe
 * en una lista de texto libre — se pierde en cuanto pasa un día.
 */
export interface Dolencia {
  nombre: string;
  /** CD de la salvación (de Constitución, salvo que las notas digan otra cosa). */
  cd?: number;
  /** Éxitos SEGUIDOS acumulados. Al llegar a 2 se cura y desaparece. */
  exitos?: number;
  notas?: string;
}

export interface PlayerCurrencies {
  cp: number; // Cobre
  sp: number; // Plata
  ep: number; // Electro
  gp: number; // Oro
  pp: number; // Platino
}

export interface PlayerDeathSaves {
  successes: number; // 0-3
  failures: number;  // 0-3
}

export interface CharacterSpell {
  name: string;
  level: number; // 0 = truco/cantrip, 1, 2, 3...
  school?: string; // Evocación, Adivinación, etc.
  castingTime?: string; // 1 acción, 1 acción adicional, etc.
  range?: string; // Toque, 30 pies, 60 pies, etc.
  components?: string; // V, S, M
  duration?: string; // Instantáneo, 1 minuto (Concentración), etc.
  description?: string;
  damageOrEffect?: string;
  isRitual?: boolean;
  isPrepared?: boolean;
}

export interface CharacterAction {
  name: string;
  type?: 'attack' | 'action' | 'bonus' | 'reaction' | 'legendary' | 'special';
  damageOrEffect?: string;
  description: string;
}

export interface CharacterTrait {
  name: string;
  type?: 'feature' | 'feat' | 'race' | 'class' | 'background' | 'other';
  source?: string; // ej: "Dote: Afortunado", "Druida: Forma Salvaje"
  description: string;
  uses?: {
    max: number;
    current: number;
    recovery?: 'short_rest' | 'long_rest' | 'dawn';
  };
}

export interface PlayerEvent {
  id: string;
  title: string;
  description: string;
  dateOrTime?: string;
  createdAt?: number;
}

export interface PlayerCharacter {
  id?: string;
  name: string;
  title?: string; // e.g. "Maga Elfa de la Luna"
  summary?: string; // Resumen narrativo de lo que le va sucediendo al OC
  events?: PlayerEvent[]; // Acontecimientos importantes del OC (añadibles a mano o por IA)
  characterType?: 'pc' | 'companion' | 'familiar' | 'mount' | 'sidekick' | 'npc';
  companionType?: string; // 'Familiar' | 'Montura' | 'Compañero Animal' | 'Invocación' | 'Aliado'
  ownerName?: string;
  race?: string;
  class?: string;
  gender?: string;
  subclass?: string;
  level?: string;
  cr?: string | number; // Valor de Desafío / Challenge Rating para monstruos o PNJs (ej. "CR 5", "CR 15", 5)
  challengeRating?: string;
  levelProgress?: number; // 0-100 percentage towards next level
  /**
   * Hitos anotados hacia el siguiente nivel, tal como los lleva el Narrador.
   *
   * El avance por hitos se llevaba solo en la cabeza del modelo: las
   * instrucciones exigían una línea `[Avance: 2/3]` que nadie leía, así que la
   * cuenta se perdía al cambiar de capítulo y el HUD se inventaba un
   * porcentaje a partir de eventos y misiones. Guardarlo aquí es lo que
   * convierte esa cuenta en algo que sobrevive a la sesión.
   */
  hitosActuales?: number;
  hitosParaSubir?: number;
  background?: string;
  alignment?: string;
  experience?: string;
  hp?: number;
  maxHp?: number;
  tempHp?: number;
  hitDice?: string;
  deathSaves?: PlayerDeathSaves;
  ac?: number;
  speed?: string;
  initiative?: string;
  proficiencyBonus?: number;
  attributes?: PlayerAttributes;
  savingThrowProficiencies?: string[];
  skillProficiencies?: string[];
  conditions?: string[];
  /**
   * Agotamiento como NÚMERO, del 0 al 10.
   *
   * Vivía —cuando vivía— como texto dentro de `conditions`, y el agotamiento de
   * esta mesa es aritmética: −1 acumulativo a TODAS las tiradas de d20 por
   * nivel, −5 pies de velocidad, muerte al 10, y un nivel menos por descanso
   * largo con comida y agua. Con texto libre no se suma nada y no se descuenta
   * nada: el nivel se escribía una vez y no volvía a tocarse.
   */
  agotamiento?: number;
  /** Enfermedades activas, cada una con su salvación y sus éxitos seguidos. */
  dolencias?: Dolencia[];
  /**
   * Competencias entrenadas con su bonificador, tal como las nombra su ficha.
   *
   * ⚠️ Son las INICIALES: la ficha se sube congelada en el nivel que tuviera
   * ese día. Lo que gane subiendo de nivel se añade con `[FICHA: ...]` desde la
   * Mesa, igual que el inventario y lo aprendido.
   */
  skillProficienciesDetalle?: { nombre: string; bono?: number }[];
  /** Percepción pasiva, para las tiradas ocultas del Narrador contra ella. */
  passivePerception?: number;
  inventory?: InventoryItem[];
  currencies?: PlayerCurrencies;
  maxCarryWeight?: number;
  appearance?: string;
  backstory?: string;
  personality?: string;
  ideals?: string;
  bonds?: string;
  flaws?: string;
  featuresAndTraits?: string;
  traits?: CharacterTrait[];
  actions?: CharacterAction[];
  spells?: CharacterSpell[];
  languages?: string[];
  proficienciesAndLanguages?: string;
  spellcasting?: {
    ability?: string;
    saveDc?: number;
    attackBonus?: number;
    slots?: Record<number, { total: number; used: number }>;
  };
  notes?: string;
  /** Lo ganado jugando que la ficha subida no recoge (conjuros, rasgos, competencias). */
  aprendido?: Aprendizaje[];
  sheetText?: string;
  portrait?: string;
}

export interface ProjectMemoryEdit {
  id: string;
  text: string;
  createdAt: number;
  source?: 'user' | 'ai';
}

/**
 * Un secreto de la campaña que no cuelga de nadie.
 *
 * Los secretos vivían en dos sitios y ninguno servía para esto: `NPC.oculta`
 * exige una persona, y `ScheduledThread` exige una fecha de vencimiento. Una
 * idea como «los dueños del barco son agentes Zhentarim disfrazados» no es de
 * nadie en concreto y no vence ningún día: es una verdad del mundo esperando a
 * que alguien la descubra. Sin sitio donde vivir, se quedaba en la cabeza de la
 * jugadora, se contaba de pasada en la prosa, o se perdía.
 */
/**
 * Algo que ha pasado FUERA DE CÁMARA y que ella todavía no sabe.
 *
 * El cuaderno del Director existía a medias: guardaba los giros —lo que se va
 * a revelar— pero no lo que la gente HACE mientras tanto. Y un mundo vivo no
 * es una lista de sorpresas guardadas, es gente con planes que avanza aunque
 * la protagonista esté durmiendo en otra ciudad.
 *
 * Sin esto, un aliado al que se le encarga averiguar algo desaparece del mapa
 * hasta que vuelve a entrar en escena, y entonces el Narrador improvisa qué ha
 * estado haciendo esos cuatro días. Con esto, lo hizo de verdad: fue, habló con
 * alguien, sacó algo o se topó con una pared, y todo eso quedó escrito el día
 * en que ocurrió.
 */
export interface MovimientoOculto {
  id: string;
  /** Día absoluto de campaña en que ocurrió. */
  diaAbs: number;
  /** La fecha legible, para la pantalla. */
  fecha?: string;
  /** Quién lo hizo: un PNJ, una facción, un grupo. */
  quien: string;
  /** Qué hizo, en una o dos frases. */
  que: string;
  /** Dónde, si importa. */
  donde?: string;
  /** Con quién habló o a quién se enfrentó. */
  conQuien?: string;
  /** Qué sacó en claro, o con qué se topó. */
  resultado?: string;
  /** De qué trama o giro cuelga esto. */
  hilo?: string;
  /** Si la protagonista ya se ha enterado, y por qué vía. */
  loSupo?: { diaAbs?: number; como?: string };
}

/**
 * Un reloj: cuánto le queda a un plan que corre por detrás.
 *
 * Lo que convierte una amenaza en una amenaza de verdad es que avance sola. Un
 * enemigo que solo actúa cuando la protagonista le da pie no es un enemigo, es
 * un decorado que reacciona. Aquí se lleva la cuenta en segmentos, y cuando se
 * llena, pasa lo que tenga que pasar, esté ella delante o no.
 */
export interface RelojOculto {
  id: string;
  /** De qué va: «Bregan D'aerthe localiza el violín». */
  nombre: string;
  /** De cuántos segmentos es. */
  segmentos: number;
  /** Cuántos van llenos. */
  llenos: number;
  /** Qué ocurre cuando se llena del todo. */
  alLlenarse: string;
  /** Quién lo mueve. */
  deQuien?: string;
  /** Si ella puede intuir que algo se está cociendo. */
  loIntuye?: boolean;
  /**
   * El nombre del PNJ de quien va este reloj, si va de una persona.
   *
   * Una relación era un REGISTRO: dos barras y unas notas que decían cómo
   * están las cosas. Nada decía que fueran a pasar. El mundo sí tenía cuenta
   * atrás —los planes, las amenazas, las búsquedas ajenas— y la gente no, así
   * que las amenazas avanzaban solas y los vínculos esperaban sentados a que
   * la jugadora los empujara.
   *
   * Con esto un vínculo puede tener lo mismo que tiene un peligro: segmentos,
   * algo que ocurre al llenarse y un dueño que lo mueve aunque ella no mire.
   * Y al llevar nombre, el reloj se le enseña al Narrador DENTRO de la ficha
   * de esa persona, que es donde está mirando cuando la escribe.
   */
  sobre?: string;
  /** Día absoluto en que se llenó, si ya se llenó. */
  cumplidoDiaAbs?: number;
}

/**
 * Una facción: quién quiere qué, contra quién, y cómo van entre ellas.
 *
 * Esto vivía disperso entre las fichas de PNJ —cada uno con su lealtad escrita
 * en un renglón— y no había dónde mirar para saber qué se traen dos bandos
 * entre sí. Una facción no es la suma de su gente: tiene un objetivo propio que
 * avanza aunque muera quien lo llevaba, y una postura hacia las demás que
 * cambia con lo que pasa.
 */
export interface Faccion {
  id: string;
  name: string;
  /** Qué es, en una frase: una banda de mercenarios, una casa noble, un culto. */
  queEs?: string;
  /** Qué persigue AHORA, que es lo que la hace moverse. */
  objetivo?: string;
  /** Con qué cuenta: gente, dinero, barcos, informadores, un favor que cobrar. */
  recursos?: string;
  /** Quién manda o da la cara. */
  cabeza?: string;
  /** Cómo se lleva con el protagonista. */
  conElla?: 'aliada' | 'neutral' | 'recelosa' | 'enemiga' | 'no la conoce';
  /** Cómo se lleva con las demás, por nombre. */
  relaciones?: { faccion: string; postura: 'aliada' | 'neutral' | 'rival' | 'guerra'; nota?: string }[];
  /** Lo que la jugadora NO sabe de ella. Va con candado. */
  oculto?: string;
  /** Si la protagonista sabe siquiera que existe. */
  conocida?: boolean;
  /** Leída de los documentos al arrancar, no descubierta jugando. */
  sugerida?: boolean;
  notas?: string;
}

/**
 * Algo preparado para usar cuando toque.
 *
 * Es lo que un director apunta antes de sentarse a la mesa: una escena lista,
 * un encuentro montado, una complicación guardada en la manga. Sin esto, todo
 * lo que no estaba previsto se improvisa en caliente, que es cuando salen las
 * cosas genéricas.
 */
export interface CartaPreparada {
  id: string;
  titulo: string;
  /** Qué es: una escena, un encuentro, una complicación, una revelación, un PNJ. */
  tipo?: 'escena' | 'encuentro' | 'complicacion' | 'revelacion' | 'pnj' | 'otro';
  /** El contenido: qué pasa, quién sale, qué hace falta. */
  detalle?: string;
  /** Cuándo encaja: «cuando lleguen a puerto», «la próxima vez que descansen». */
  cuando?: string;
  /** De qué trama o giro cuelga. */
  hilo?: string;
  /** Ya se ha usado: se queda como registro, no se borra. */
  usada?: boolean;
  /**
   * Qué pasa en el mundo si esto NO llega a usarse nunca.
   *
   * Lo preparado solía ser una promesa que o se cumplía o no existía: si la
   * protagonista nunca va al faro, la emboscada del faro no pasa y ya está.
   * Pero no ir también es una decisión, y una decisión sin consecuencia no es
   * una decisión: es que daba igual. Si nadie fue al faro, el farero sigue
   * muerto, la señal sigue apagada y algún barco encalla —y de eso se entera
   * el mundo, no la cámara—.
   *
   * Esto es el hermano de `siLoImpiden` de los secretos: aquel dice qué pasa
   * cuando ella FRUSTRA un plan, y este qué pasa cuando ni se presenta.
   */
  siNadieVa?: string;
  /**
   * El día de campaña en que se guardó.
   *
   * Sin esto no había forma de saber que una carta lleva media campaña
   * esperando. Una trampa preparada para el faro al que la protagonista no
   * piensa ir se queda ahí para siempre, ocupando sitio en el prompt y sin
   * pasar nunca: no es que esté pendiente, es que está muerta, y nadie se lo
   * decía al Director. Con la fecha se le puede avisar de que lo mueva a
   * donde ella SÍ va a estar.
   */
  creadaDiaAbs?: number;
  /**
   * La escribió la jugadora, no el Narrador ni una lectura de documentos.
   *
   * El Narrador tenía dónde guardar sus ideas y la jugadora no: si se le
   * ocurría algo, su única salida era contárselo al Director en la Mesa y
   * confiar en que emitiera la etiqueta. Y es SU campaña.
   *
   * Se marca porque cambia el peso: una idea suya no es una sugerencia que el
   * Narrador pueda dejar en el cajón, es lo que quiere que pase.
   */
  deLaJugadora?: boolean;
  /**
   * No me la recuerdes: quiérola olvidar hasta que ocurra.
   *
   * Apuntar una idea y luego verla en su pestaña cada vez que la abre le
   * arruina la sorpresa a quien juega sola. Con esto la carta sigue viajando
   * al Narrador entera, pero en la pantalla de la jugadora se muestra tapada
   * hasta que ella decida mirarla.
   */
  aSorpresa?: boolean;
  /**
   * La propuso la aplicación al arrancar leyendo los documentos, no salió jugando.
   *
   * Se marca a propósito: en dos semanas hay que poder distinguir lo que el
   * Narrador guardó porque se le ocurrió en una escena de lo que se sugirió
   * solo el primer día a partir de un compendio.
   */
  sugerida?: boolean;
  /** Día absoluto en que se usó. */
  usadaDiaAbs?: number;
}

export interface SecretoDeCampana {
  id: string;
  /** De qué va, en pocas palabras. Es lo único que se ve sin destapar. */
  titulo: string;
  /** La verdad. Va tapado en la interfaz y con candado para el Narrador. */
  secreto: string;
  /** Por dónde puede salir: registrar el camarote, emborrachar al contramaestre… */
  comoSeDescubre?: string;
  /**
   * De quién es este hilo, si es de alguien en concreto.
   *
   * No todo secreto es de la trama grande: muchos son de UN PNJ, y esos son los
   * que hacen que el mundo tenga gente dentro. Sin este campo el hilo vivía en
   * el cuaderno y no llegaba a la ficha de su dueño, así que el PNJ entraba en
   * escena sin que nada recordara que lleva eso encima.
   */
  deQuien?: string;
  /**
   * A qué capa de la cebolla pertenece.
   *
   * 1 = lo que PARECE que pasa · 2 = lo que pasa de verdad · 3 = quién está
   * detrás y por qué · 4 = el fondo del asunto. Es lo que separa una trama de
   * una lista de sorpresas: sin capas no hay orden de revelación, y el Narrador
   * o lo suelta todo de golpe o no lo saca nunca.
   */
  capa?: number;
  /**
   * Títulos de otros secretos con los que engancha.
   *
   * Una capa que no engancha con otra no es una capa: es un giro suelto. Aquí
   * se guarda de qué tira cada hilo cuando alguien lo estira.
   */
  conecta?: string[];
  /**
   * Qué se puede ir sembrando AHORA, mucho antes de que se descubra.
   *
   * Es la mitad del oficio: un giro sin siembra previa se lee como un truco;
   * con ella, como algo que estaba delante todo el rato.
   */
  sembrar?: string;
  /**
   * Qué SABE ELLA que abre esta capa.
   *
   * Una revelación no se destapa tirando Investigación: se destapa porque
   * alguien reconoce algo que solo él sabe reconocer. En una partida que
   * funcionó, una jugadora que sabía de plantas vio una flor en la mano de una
   * dama de la corte, supo que era abortiva, y con eso se cayó el último velo
   * de una campaña entera. Ese es el momento por el que se juega un personaje
   * con oficio: aquí se declara cuál es el suyo para cada capa.
   */
  abreCon?: string;
  /**
   * Qué hace quien está detrás si le frustran ESTO.
   *
   * Una trama no es una verdad quieta esperando a que la descubran: es alguien
   * con un plan. Si el plan se va al traste, esa persona no se queda parada,
   * improvisa algo peor —y eso suele ser mejor escena que el plan original—.
   * Sin esto, impedir un giro lo mata; con esto, lo convierte en el siguiente.
   */
  siLoImpiden?: string;
  /**
   * Cuándo se puede DISPARAR, con condiciones que la aplicación sabe comprobar.
   *
   * «Puede salir al alcanzar un hito de nivel» estaba escrito en prosa, así que
   * nadie lo verificaba: el Narrador podía sacar hoy un giro que solo tiene
   * sentido dentro de tres niveles, o no sacarlo nunca por no acordarse. Con
   * esto, la aplicación mira el estado real de la campaña en cada turno y le
   * dice si ese giro está abierto o todavía cerrado.
   *
   * ⚠️ Cerrado NO significa invisible: la siembra sigue haciéndose desde el
   * primer día. Lo que no se puede es destapar la revelación antes de tiempo.
   */
  condicion?: {
    /** Nivel del protagonista a partir del cual se puede destapar. */
    nivelMinimo?: number;
    /** Título de otro secreto que tiene que haberse revelado antes. */
    trasSecreto?: string;
    /** Día absoluto de campaña antes del cual no toca. */
    diaAbsMinimo?: number;
    /** Título de una trama que tiene que estar COMPLETADA. */
    misionCompletada?: string;
    /** Nombre de un PNJ al que hay que haber conocido en escena. */
    conPnj?: string;
    /**
     * Un umbral de relación con alguien.
     *
     * Es lo que permite atar un hilo al ritmo de OTRO: que la carta de casa no
     * llegue hasta que la relación con cierta persona haya avanzado de verdad.
     * No mide el hecho concreto —eso va en `nota`—, mide que la relación esté
     * donde tiene que estar para que ese hecho haya podido pasar.
     */
    afinidadMinima?: {
      pnj: string;
      /** atr = atracción · vin = vínculo · con = confianza. */
      eje: 'atr' | 'vin' | 'con';
      valor: number;
    };
    /** Lo que no se puede comprobar con un número, dicho en una frase. */
    nota?: string;
  };
  /**
   * Quién puede traer esto a la mesa, y qué lo pondría en marcha.
   *
   * Es la pieza que faltaba entre la trama y el reparto. Una capa sabía qué
   * era y qué sembrar, pero no QUIÉN la mueve, así que el Narrador tenía por
   * un lado una historia y por otro una lista de personajes, sin nada que los
   * uniera. Y sin eso, un personaje solo puede volver «porque toca» —que es un
   * cameo— en vez de volver porque algo ha pasado y él es quien lo sabe:
   * Entreri no aparece por variedad, aparece porque algo se ha movido en el
   * sur y viene a decírselo a Jarlaxle en persona.
   *
   * Ejemplo: «Entreri, si se mueve algo en Calimport. Viene en persona porque
   * no se fía de un mensajero, y le molesta tener que venir.»
   */
  quienLoTrae?: string;
  /** Quién lo plantó: la jugadora al preparar, el Narrador, o el trazado inicial. */
  origen?: 'jugadora' | 'narrador' | 'trama';
  /** Cuándo y cómo salió a la luz EN JUEGO, si ya ha salido. */
  revelado?: {
    diaAbs?: number;
    fecha?: string;
    como?: string;
  };
}

/**
 * 📚 LOS DOCUMENTOS VIVOS: el Cuaderno del GM, la Ficha viva y la Bitácora.
 *
 * El estado de la partida vivía repartido en listas (relojes, bambalinas,
 * facciones, mochila…) que se rellenaban leyendo etiquetas turno a turno, y
 * varias vías escribían a la vez sobre lo mismo. Aquí vive en documentos de
 * texto que el Director reescribe de una sentada al cerrar el capítulo (o
 * cuando la jugadora pulsa «Volcar ahora»), que se pueden leer y corregir a
 * mano, y que guardan su versión anterior para poder deshacer.
 */
export interface VersionDeDocumento {
  texto: string;
  fecha: number;
  motivo: string;
}

export interface EntradaDeBitacora {
  id: string;
  chatId: string;
  capitulo: string;
  /** Si el capítulo se volcó en varias veces, qué parte es esta. */
  parte?: number;
  texto: string;
  fecha: number;
}

export interface IlustracionCandidata {
  tipo: 'accion' | 'intimo' | 'atmosfera';
  titulo: string;
  descripcion: string;
  prompt: string;
  paleta?: string;
  encuadre?: string;
  capitulo?: string;
}

export interface DocumentosVivos {
  /** 🕯️ Cuaderno del GM, en Markdown. Oculto para la jugadora. */
  cuaderno: string;
  /** 🎭 Reparto: estado de campaña de PNJs clave, Estrés, Afinidad, Atracción, qué sabe cada uno y diarios de vínculo. */
  reparto?: string;
  /** 🗺️ Mapa de la biblioteca: índice de documentos de consulta, secciones, palabras clave, imágenes y escalas. */
  mapa_biblioteca?: string;
  /** 📘 Guía del módulo: resumen del módulo activo, villanos, secretos y adaptación al PJ. */
  guia_modulo?: string;
  /** 🎒 Ficha viva: presente del PJ, salud, contadores, dinero, inventario por ubicación, objetivos y pendientes. Visible y editable. */
  ficha: string;
  /** 📖 Bitácora: una entrada por capítulo (o por parte), que se añade y no se reescribe. */
  bitacora: EntradaDeBitacora[];
  /** 📜 Crónica viva: relato literario consolidado y candidatos a ilustración. */
  cronica?: string;
  /** Candidatos a ilustración organizados por el volcado de cierre */
  ilustracionesCandidatas?: IlustracionCandidata[];
  /** Versiones anteriores de cada documento, la más reciente al final. */
  versiones?: {
    cuaderno: VersionDeDocumento[];
    reparto?: VersionDeDocumento[];
    mapa_biblioteca?: VersionDeDocumento[];
    guia_modulo?: VersionDeDocumento[];
    ficha: VersionDeDocumento[];
    cronica?: VersionDeDocumento[];
  };
  /** Hasta qué mensaje de cada capítulo se ha volcado ya, para no leerlo dos veces. */
  volcadoHasta?: Record<string, number>;
  creadoEl: number;
  actualizadoEl?: number;
}

export interface Memory {
  story: string;
  quests: Quest[];
  npcs: NPC[];
  companions?: PlayerCharacter[];
  locations: Location[];
  current_status: string;
  purpose_and_context?: string;
  tools_and_resources?: string;
  raw_project_memory?: string;
  /** Resumen breve de preferencias de narración, tono y lore de la campaña. */
  preferencesSummary?: string;
  /** Marca temporal de la última actualización de Preferencias. */
  preferencesUpdatedAt?: number;
  memory_edits?: ProjectMemoryEdit[];
  player_character?: PlayerCharacter;
  visual_memory?: VisualMemoryItem[];
  /**
   * Los giros que aún no han pasado.
   *
   * Viajan al Narrador con candado y no aparecen en la crónica, el HUD ni los
   * resúmenes. Es lo que separa «una campaña con sorpresas» de «una campaña
   * cuyas sorpresas se cuentan solas».
   */
  /**
   * Nombres que NUNCA vuelven a la lista de PNJs.
   *
   * El protagonista sale nombrado en todos los documentos de la campaña, así
   * que los extractores automáticos le hacen ficha como a uno más y el filtro
   * por nombre no siempre acierta (una ficha sin nombre no se puede comparar
   * con nada). Cuando la jugadora dice «esto no es un PNJ», se apunta aquí y
   * ninguna vía automática lo vuelve a crear.
   */
  /**
   * El trayecto largo que está en marcha, si lo hay.
   *
   * Sin esto, «de las Moonshae a Luskan hay 8-12 días» era una frase en las
   * directivas que nadie comprobaba: la travesía entera cabía en una noche.
   */
  /**
   * 🎬 Frentes paralelos: cuando el grupo está partido (Jarlaxle en la costa,
   * Auron y Aryendell en el camino), dónde está la cámara y qué frentes
   * esperan su turno. `desdeMensaje` es cuántos mensajes tenía el capítulo
   * cuando la cámara llegó al frente activo: con eso se cuenta cuánto lleva ahí.
   */
  frentes?: {
    activo: string;
    otros: string[];
    chatId: string;
    desdeMensaje: number;
  };
  viaje?: {
    destino: string;
    /** Jornadas que cuesta el trayecto entero. */
    jornadas: number;
    /** Día absoluto de la campaña en que se zarpó. */
    iniciadoAbs: number;
    /**
     * El Narrador dio el trayecto por terminado antes de tiempo.
     *
     * No se le hace caso —el viaje sigue abierto—, pero queda anotado para
     * poder decírselo al turno siguiente con el número delante, que es lo
     * único que no puede discutir.
     */
    llegadaPrematura?: boolean;
  };
  /**
   * 🗺️ LOS PUENTES DE BÚSQUEDA — el comodín que refuerza al buscador.
   *
   * El buscador local es léxico: encuentra lo que se escribe, y nada más. Por
   * eso una escena con Braelin no rescataba el compendio de la banda si en la
   * frase no salía «Bregan D'aerthe», y una conversación con Jarlaxle no traía
   * nada de Menzoberranzan aunque él sea de allí.
   *
   * Esto es el trabajo semántico hecho UNA VEZ, fuera del turno, por el árbol
   * de vinculación: qué términos arrastran a qué otros. En cada turno se usa
   * para ampliar la consulta con lo que nadie ha dicho en voz alta pero está
   * implicado. Barato —corre en el navegador, no gasta petición— y es justo lo
   * que le faltaba a un motor que solo sabe contar palabras.
   */
  /**
   * Los retratos de quien ya no está en la lista, esperando a que vuelva.
   *
   * Vaciar la memoria para que la IA relea la crónica entera es una forma
   * legítima de trabajar, y casi todo lo que se borra vuelve: los PNJs, los
   * lugares, las tramas y el diario están contados en el chat. Los retratos no.
   * Nadie los ha escrito en ninguna parte, así que la reconstrucción no podía
   * devolverlos y se perdían para siempre en cada reinicio.
   *
   * Se guardan por nombre al vaciar y se vuelven a pegar cuando la
   * sincronización ficha otra vez a esa persona.
   */
  /**
   * Qué documentos ya se han mirado para el tablero del Director, y en qué
   * estado estaban.
   *
   * Sin esto, montar la mesa solo podía hacerse con el cuaderno vacío —la
   * única señal de «esto no se ha leído todavía» que había—, y eso da por
   * supuesto que la biblioteca se sube de una sentada. No se sube así: la
   * gente tiene el material repartido en carpetas y lo va subiendo en tandas,
   * y luego corrige un compendio y lo vuelve a subir. Con la regla vieja, la
   * primera tanda montaba el tablero y **todo lo demás no se miraba nunca**.
   *
   * La huella incluye el tamaño y un hash del contenido, así que un documento
   * corregido vuelve a contar como «por mirar».
   */
  /**
   * Cuánta gente y cuántos sitios había la última vez que se tejó la red.
   *
   * Los puentes de búsqueda se construyen de los DOCUMENTOS, al subirlos. Pero
   * Serena, Braelin o el Azote de las Olas aparecen JUGANDO, y nunca entraban
   * en la red: el buscador se iba quedando ciego justo con lo más reciente,
   * que es lo que más se consulta.
   *
   * Con esto se sabe cuánto ha crecido el elenco desde el último tejido y se
   * rehace cuando de verdad compensa, en vez de por calendario.
   */
  elenco_al_tejer?: { npcs: number; lugares: number };
  documentos_del_tablero?: { id: string; huella: string }[];
  retratos_guardados?: { nombre: string; portrait: string }[];
  puentes_de_busqueda?: { termino: string; relacionados: string[] }[];
  no_son_pnj?: string[];
  gm_secrets?: SecretoDeCampana[];
  /**
   * Los documentos vivos. Cuando existen, mandan sobre las listas de etiquetas
   * (mochila, relojes, bambalinas, facciones, preparado), que dejan de leerse.
   */
  documentos_vivos?: DocumentosVivos;
  /** Lo que pasa fuera de cámara, día a día, aunque nadie lo vea. */
  gm_bambalinas?: MovimientoOculto[];
  /** Los planes que corren por detrás, con su cuenta atrás. */
  gm_relojes?: RelojOculto[];
  /** Quién quiere qué, contra quién. */
  gm_facciones?: Faccion[];
  /** Lo que está preparado para usar cuando toque. */
  gm_preparado?: CartaPreparada[];
  /**
   * La forma de la historia, decidida de antemano.
   *
   * No es un secreto más: es el mapa de cómo encajan todos. La premisa, hacia
   * dónde va, y qué hay que ir sembrando. El Narrador lo lleva encima para
   * dirigir hacia allí en vez de improvisar cada escena y descubrir tarde que
   * lo de hace tres capítulos no lleva a ninguna parte.
   */
  plan_de_campana?: {
    /** De qué va la historia, en dos o tres frases. Con candado. */
    premisa: string;
    /** Dónde acaba esto si nadie lo tuerce. */
    destino?: string;
    /**
     * El día de campaña de la última corrección a mano.
     *
     * El plan se trazaba una vez y se quedaba fosilizado, pero una historia
     * jugada no va donde se dijo el primer día: la protagonista tuerce el
     * rumbo y el destino escrito deja de ser el destino. Poder corregirlo es
     * la diferencia entre un plan y una profecía.
     */
    retocadoDiaAbs?: number;
    /** Cuándo se trazó, para saber si se ha quedado viejo. */
    trazadoEl?: string;
  };
}

export interface Quest {
  id: string;
  title: string;
  origin: string;
  objective: string;
  progress: string;
  status: string;
  type: string;
  portrait?: string;
}

export interface NPC {
  id: string;
  name: string;
  relation: string;
  status: string;
  portrait?: string;
  notes: string;
  description?: string;
  appearance?: string; // Descripción física detallada (rostro, ojos, vestimenta, estatura, rasgos distintivos)
  alias?: string; // Alias, apodo o disfraz bajo el que se dio a conocer (ej: "Oficial Corsario...", "J.B.")
  trueIdentity?: string; // Verdadera identidad descubierta (ej: "Jarlaxle Baenre")
  disguise?: string; // Notas del disfraz o apariencia falsa si aún no ha sido desenmascarado
  idiomas?: string; // Idioma lógico racial de base (con señas si aplica) y común u otro secundario, indicando nivel de dominio (chapurreado, medio, avanzado)
  cr?: string | number; // Valor de Desafío / Challenge Rating canónico o asignado (ej: "CR 5", "CR 15")
  characterSheet?: PlayerCharacter;

  /**
   * En qué días de campaña ha estado en escena, sin repetir.
   *
   * Es lo que separa al tabernero de turno de alguien con quien te tomas una copa
   * cada tarde: no cuántas frases ha dicho, sino cuántas veces ha vuelto.
   */
  diasVistos?: number[];
  /** Deja de ser figurante y se le abre ficha de vínculo. */
  recurrente?: boolean;
  /**
   * Va CON ella ahora mismo: viaja, entra en las escenas y actúa.
   *
   * Es una marca sobre el PNJ, no una ficha aparte, y eso es deliberado. Quien
   * viaja con ella ya existe en PNJs con su atracción, su vínculo, su confianza
   * y su reloj de relación; duplicarlo en una lista de «compañeros» partiría su
   * ficha en dos y una de las dos mitades se quedaría desactualizada — que es
   * el mismo fallo que un objeto apuntado con dos nombres distintos.
   *
   * Lo que «va conmigo» cambia de verdad es CONDUCTA: está presente salvo que
   * la escena diga lo contrario, opina de las decisiones, actúa en combate y no
   * se le puede narrar como ausente. Eso es una bandera, no una entidad.
   */
  enElGrupo?: boolean;
  /**
   * Quién está por encima de quién, que aquí no es un detalle.
   *
   * ⛔ Y OJO CON EL PUNTO MEDIO, que es donde se cuela el fallo. La primera
   * versión de esto tenía tres rangos —manda / iguales / acompaña— y eso deja
   * fuera el caso NORMAL: una novata que entra en una organización no va con
   * iguales ni con escoltas a su servicio. Va con agentes que la vigilan, la
   * enseñan y la ponen a prueba, y que responden ante otro, no ante ella.
   *
   * Sin ese rango, el modelo cae en lo de siempre: hacer que la protagonista
   * mande porque es la protagonista. De ahí `supervisa`, que es el que más se
   * va a usar al principio de una campaña — y `acompana` pasa a ser lo que
   * debió ser desde el principio: un peldaño que se GANA, no el punto de
   * partida.
   */
  rangoEnElGrupo?: 'manda' | 'supervisa' | 'iguales' | 'acompana';
  /*
   * ⚠️ Y UNA COSA QUE EL RANGO NO DICE: ninguno de estos obedece a nadie.
   *
   * Ir en grupo significa que cada PNJ es OTRO JUGADOR llevado por la IA, con
   * su criterio, su turno y su derecho a negarse. El rango dice quién decide la
   * operación, no quién manda sobre quién: ni siquiera `acompana` —que solo
   * significa que ella tiene más antigüedad— convierte a nadie en su secuaz.
   *
   * Los secuaces, aprendices y gente a sueldo son otra cosa y llegan mucho más
   * adelante, con rango y plaza propia donde tenerlos. Confundir las dos cosas
   * es exactamente la deriva que hace que el modelo trate a una cuadrilla de
   * veteranos como el séquito de una novata.
   */
  /** Lo que deja ver: cómo trata al protagonista. Se muestra siempre. */
  aparenta?: string;
  /** Lo que calla. Va tapado: leerlo es destriparse la traición. */
  oculta?: string;
  /**
   * Cuándo y cómo se supo lo que callaba, si ya se ha sabido EN JUEGO.
   *
   * Es la diferencia entre un secreto y un dato. Mientras esto no exista, el
   * Narrador tiene prohibido narrarlo, insinuarlo o dejar que otro PNJ lo
   * suelte; en cuanto existe, es algo que el protagonista sabe y con lo que se
   * puede contar. Destapar la ficha para leerla no lo rellena: eso es la
   * jugadora mirando el guion, no el personaje averiguando nada.
   */
  secretoRevelado?: {
    /** Día absoluto de campaña en que salió. */
    diaAbs?: number;
    /** La fecha escrita, para enseñarla sin recalcular. */
    fecha?: string;
    /** Cómo se supo: «lo contó Dab'nay», «lo dedujo por el anillo». */
    como?: string;
  };
  /** En qué punto está la relación, en dos o tres palabras. */
  vinculo?: string;
  /**
   * Hacia quién siente atracción este personaje, si consta.
   *
   * No es adorno de ficha: es el dato que evita que TODO el elenco reaccione
   * igual ante la misma persona. Sale de sus documentos cuando lo dicen, o de
   * lo que se haya establecido jugando, y viaja al Narrador en cada turno
   * junto a las barras. Vacío significa «no consta», que NO es lo mismo que
   * «disponible»: sin que conste, la atracción no sube.
   */
  orientacion?: string;
  /**
   * Candado duro: este personaje no desarrolla atracción hacia la protagonista.
   *
   * Existe porque pedirlo en el prompt no bastaba. Con esto puesto, el código
   * descarta cualquier subida de ATR que llegue del Narrador, venga como venga
   * y por muy bien que la haya justificado la escena.
   */
  /**
   * ⚠️ LEGADO. La atracción ya no es una puntuación: ver `atraccion`.
   *
   * Se conserva solo para poder migrar las campañas que ya existían. Nada
   * nuevo debería escribir aquí.
   */
  atrBloqueada?: boolean;
  /**
   * Qué siente este personaje por la protagonista, si es que siente algo.
   *
   * Era un 0-20 y no servía: NADA en el código miraba su magnitud —solo se
   * pintaban corazones y se le devolvía el número al modelo escrito—, y los
   * seis tramos de la escala no eran seis conductas sino tres. Peor: el número
   * empujaba al Narrador a promediar hacia un flirteo genérico en vez de
   * interpretar a quien tenía delante. La intensidad no la da una cifra, la da
   * la ficha: uno corteja de frente y bromea en el filo; otro no sabe dónde
   * poner las manos. Mismo valor, dos escenas que no se parecen en nada.
   *
   * - `'desea'`    la desea. Cómo se le nota es cosa de quién es él.
   * - `'interes'`  hay algo, y todavía no es deseo. Alguien que la mira más de
   *                lo que haría falta, que busca su conversación, que se
   *                interesa por su cabeza antes que por su cara. Hay quien
   *                llega al deseo por aquí —por el vínculo y la confianza— y
   *                no al revés.
   * - ausente      **el estado normal de casi todo el reparto, y NO SE ESCRIBE
   *                EN NINGÚN SITIO.** Cubre por igual al que no está
   *                interesado y a aquel con quien no va a pasar nunca. No
   *                hace falta decirle al Narrador que alguien no la desea:
   *                es lo que se da por hecho, y decirlo solo invita a
   *                detenerse en ello. Cuando una puerta está cerrada de
   *                verdad —un compromiso, una orientación— eso ya viaja por
   *                `orientacion`, que lo dice mejor y dice por qué.
   */
  atraccion?: 'desea' | 'interes';
  /**
   * Ya se decidió, aunque la respuesta fuera «no siente nada».
   *
   * Sin esto, «no la desea» y «nadie se lo ha preguntado todavía» se ven
   * exactamente igual desde el prompt: un campo vacío. Y como el dosier del
   * turno callaba en los dos casos, el Narrador no tenía forma de saber que le
   * quedaba una decisión pendiente, así que nunca la tomaba. El deseo no
   * aparecía porque el turno no lo pedía nunca.
   *
   * Se marca con CUALQUIER valor explícito —`desea`, `interés` y también
   * `ninguna`—, porque decir «aquí no hay nada» es haberlo decidido.
   */
  atrEvaluada?: boolean;
  /** ⚠️ LEGADO — la atracción ya no se puntúa. Solo para migrar. Ver `atraccion`. */
  atr?: number;
  /** Eje de Vínculo afectivo / Camaradería y lealtad (escala 0 - 20) */
  vin?: number;
  /** Eje de Confianza táctica / Secretos compartidos (escala 0 - 20) */
  con?: number;
  /** Registro del último día de campaña/marca en que subió cada eje para aplicar el límite diario */
  ultimoDiaSubida?: {
    atr?: number;
    vin?: number;
    con?: number;
  };
  /**
   * MEMORIA VIVA Y VÍNCULO CON LA PROTAGONISTA:
   * Lo que han vivido, prometido o aprendido juntos y que no debe perderse de un capítulo a otro.
   */
  promesas?: string[];
  confidencias?: string[];
  habilidadesAprendidas?: string[];
  impresionActual?: string;
  recuerdosEpisodicos?: RecuerdoEpisodicoNPC[];
}

export interface RecuerdoEpisodicoNPC {
  id: string;
  fecha?: string;
  capitulo?: string;
  tipo: 'promesa' | 'confidencia' | 'aprendizaje' | 'evolucion';
  texto: string;
}

export interface Location {
  id: string;
  name: string;
  desc: string;
  notes: string;
  portrait?: string;
  markers?: MapMarker[];
}

export interface MapMarker {
  id: string;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  label: string;
  description: string;
  linkToId?: string; // ID of NPC or Location
}

export type FileCategory =
  | 'map'
  | 'portrait_pj'
  | 'sheet_pj'
  | 'sheet_companion'
  | 'sheet_npc'
  | 'portrait_companion'
  | 'portrait_npc'
  | 'scene'
  | 'document'
  /**
   * Material de fondo, separado por PARA QUÉ SIRVE.
   *
   * «Documento» lo englobaba todo y no decía nada, así que un compendio de
   * novelas acababa etiquetado como ficha de PNJ por no tener sitio mejor. La
   * categoría no es decoración: pesa en la búsqueda local, y saber que un
   * archivo es una cantera de lugares ayuda a que suba cuando la escena
   * necesita un lugar.
   */
  | 'compendio'
  | 'cantera'
  | 'lore'
  /**
   * Subsistemas de juego: persecuciones, frío extremo, intriga urbana, asedios.
   *
   * Van aparte del lore porque son PORTÁTILES: las reglas de persecución por
   * los tejados de un módulo urbano sirven igual en otra ciudad, y las de frío
   * de una campaña ártica sirven en cualquier invierno. Atarlas a su módulo de
   * origen es perderlas para el resto de la campaña.
   */
  | 'mecanica'
  | 'style_sample'
  | 'oracle'
  | 'roster'
  | 'index'
  | 'audio'
  | 'other';

export interface ProjectFile {
  id: string;
  name: string;
  type: string;
  content: string; // base64 for images, text for others
  mime: string;
  category?: FileCategory;
  isImage?: boolean;
  isAudio?: boolean;
  length: number;
  markers?: MapMarker[];
  analysis?: string;
  /**
   * Si es `true`, el texto del archivo NO viaja en cada turno: solo se le anuncia
   * al Narrador que existe y de qué trata. Sirve para manuales y libros de lore
   * de los que hacen falta dos párrafos por escena, no las trescientas páginas.
   * Por defecto (undefined) el archivo va entero, como hasta ahora.
   */
  onDemand?: boolean;
  /**
   * Términos de búsqueda que la IA saca leyendo el documento, una sola vez.
   *
   * El buscador local es BM25: casa palabras, no significados. No sabe que
   * Jarlaxle es drow, así que en una conversación con él la cantera de cultura
   * drow no subía —su nombre no está escrita en ella— y el Narrador se
   * quedaba en vaguedades. Estas etiquetas son el puente: se generan en
   * segundo plano dándole a la IA el elenco de la campaña, y ella escribe los
   * nombres que el documento informa aunque no los mencione.
   *
   * Se indexan con cada fragmento, así que el trabajo semántico se paga una
   * vez y lo cobra la búsqueda barata en todos los turnos siguientes.
   */
  etiquetasBusqueda?: string;
  /**
   * Si es `true`, este documento o cantera está fijado a la escena activa.
   * Sus fragmentos reciben prioridad máxima y mayor cupo de recuperación durante el turno.
   */
  pinnedToScene?: boolean;
}

export interface Chat {
  id: string;
  name: string;
  messages: Message[];
  autoTitled?: boolean;
  /** Si se ha desmarcado como archivado/cerrado para volver a él y seguir jugando */
  reabierto?: boolean;
  /** Marco temporal o época del capítulo (ej. "Año 1495 CV (+5 años)", "Año 1492 CV (Flashback)") */
  epoca?: string;
  /** Si este capítulo transcurre en el pasado (analepsis / flashback) respecto al presente de la campaña */
  esFlashback?: boolean;
  /** Año de cómputo de la campaña asignado al capítulo */
  anoCampana?: number;
  /** Fecha textual de referencia de la época */
  fechaTexto?: string;
}

export interface Message {
  role: 'user' | 'model';
  content: string;
  timestamp?: string;
  /** Versión novelada y literaria de la respuesta del jugador para lectura y maquetación de novela */
  novelContent?: string;
  /**
   * El turno se cortó porque la app pasó a segundo plano, no porque fallara.
   *
   * Un relato truncado se ve igual lo haya cortado un 503 de Google o haberse
   * ido a otra aplicación a mitad de turno: en el móvil el navegador congela
   * la pestaña oculta y mata la petición en curso, y eso no hay API web que lo
   * evite. Pero saber CUÁL de las dos cosas pasó cambia qué hace uno después
   * —y evita cabrearse con Gemini por algo que no ha hecho—.
   */
  cortadoEnSegundoPlano?: boolean;
}

export interface GlobalGrimorio {
  name: string;
  behavior: string;
}

export interface GlobalStyle {
  name: string;
  inst: string;
}

export interface AppState {
  projects: Project[];
  globalGrimorios: GlobalGrimorio[];
  globalStyles: GlobalStyle[];
}


/**
 * Las ÚNICAS categorías que siguen viajando enteras aunque estén de consulta.
 *
 * Había tres copias de esta lista y dos decían cosas distintas: la pantalla de
 * Archivos contaba tres excepciones y el motor aplicaba seis —añadía canteras,
 * mecánicas y fichas de PNJ—. Así que se marcaba media biblioteca de consulta,
 * la pantalla daba el visto bueno, y el motor las seguía mandando enteras en
 * cada turno. Doscientos mil caracteres por turno que la interfaz juraba que
 * no se estaban enviando.
 *
 * Se quedan solo estas tres, y por un motivo cada una:
 * - `oracle`: un oráculo que hay que pedir no sirve de nada, se tira sobre él.
 * - `roster` e `index`: son listas de nombres, y son justo lo que permite al
 *   buscador saber a quién buscar. Pesan poco y sin ellas el resto no se
 *   encuentra.
 *
 * Canteras, mecánicas y fichas de PNJ salen de la lista: son lo más grande de
 * una biblioteca y lo que mejor se recupera por búsqueda —un subsistema de
 * persecución solo importa durante una persecución—. Si la jugadora las manda
 * a consulta, van a consulta.
 */
export const CATEGORIAS_QUE_VIAJAN_SIEMPRE = ['oracle', 'roster', 'index'] as const;

/** ¿Esta categoría ignora el «de consulta»? */
export const viajaSiemprePorCategoria = (categoria?: string): boolean =>
  (CATEGORIAS_QUE_VIAJAN_SIEMPRE as readonly string[]).includes(categoria || '');

/*
 * 📚 El material de fondo grande entra DE CONSULTA por defecto.
 *
 * Probado con una campaña real: diecisiete compendios siempre presentes eran
 * 242.000 tokens por turno, y con ellos delante el Narrador perdía de vista
 * sus propias reglas (movía a la protagonista por su cuenta, sentaba en la
 * escena a quien no estaba). De consulta, la misma escena bajó a 115.000 y
 * salió limpia. Lo corto sigue viajando entero: ahí buscar no ahorra nada.
 */
export const CATEGORIAS_DE_CONSULTA_POR_DEFECTO = ['compendio', 'cantera', 'lore', 'document', 'mecanica', 'other', 'sheet_npc'] as const;
export const UMBRAL_DE_CONSULTA_POR_DEFECTO = 15000;

/**
 * Detecta archivos de instrucciones, reglas de mesa, campaña base o manual del GM
 * subidos como archivo al proyecto (p. ej. "00 - Instrucciones GENÉRICAS",
 * "00b - Campaña", "PEGAR_EN_LAS_INSTRUCCIONES_DEL_PROYECTO", "2_Manual_del_GM").
 * Deben viajar enteros y con prioridad alta salvo que la jugadora los marque
 * manualmente «De consulta» o sean compendios desmesurados (>45.000 car.).
 */
export const esArchivoDeInstrucciones = (f: { name?: string; category?: string }): boolean => {
  const nombre = (f.name || '').toLowerCase();
  if (!nombre) return false;
  return (
    /(?:^|[\s_-])(?:00b?|0?0)\s*[-_.]/.test(nombre) ||
    /(?:^|[\s_.-])(?:instrucciones|directivas|manual[\s_-]*del[\s_-]*gm|reglas[\s_-]*de[\s_-]*mesa)(?:$|[\s_.-])/i.test(nombre)
  );
};

/**
 * ¿Este archivo debería ir de consulta si nadie ha dicho otra cosa?
 * Los compendios y documentos extensos (>15.000 caracteres) van «De consulta»
 * por defecto para rescatarse por disparadores en cada turno y mantener el
 * foco narrativo limpio y rápido dentro de los 250.000 TPM de Gemini.
 */
export const vaDeConsultaPorDefecto = (f: { isImage?: boolean; isAudio?: boolean; category?: string; content?: string; length?: number; name?: string }): boolean => {
  if (f.isImage || f.isAudio) return false;
  if (viajaSiemprePorCategoria(f.category)) return false;
  if (f.category === 'portrait_pj' || f.category === 'portrait_companion' || f.category === 'style_sample') {
    return false;
  }
  const len = f.content?.length ?? f.length ?? 0;
  // Los documentos de instrucciones o reglas base del proyecto viajan enteros salvo que sean enormes (>45k car.)
  if (esArchivoDeInstrucciones(f)) {
    return len > 45000;
  }
  // Las fichas del protagonista y compañeros viajan enteras salvo que sean desmesuradas (>35k car.)
  if (f.category === 'sheet_pj' || f.category === 'sheet_companion') {
    return len > 35000;
  }
  return len > UMBRAL_DE_CONSULTA_POR_DEFECTO;
};


/**
 * Qué siente este personaje por ella.
 *
 * ⛔ NO se deduce del viejo 0-20, y es a propósito. Esa escala la repartía un
 * detector por subcadena que daba 6 a cualquiera cuya descripción dijera
 * «atractiva» —o que llevara en las notas el nombre de alguien coqueto—, y por
 * encima de eso aceptaba tal cual el número que escribiera el Narrador, sin
 * tope ni progresión. Era basura: por eso se sustituyó.
 *
 * Arrastrarla habría propagado exactamente el error que se quería quitar. De
 * hecho lo hizo durante unas horas, y dejó al padre adoptivo de la
 * protagonista marcado como que la desea.
 *
 * Así que las campañas viejas empiezan limpias y el Narrador vuelve a
 * establecerlo jugando, con las reglas nuevas: la personalidad si el personaje
 * está en los documentos, un d20 si se lo acaba de inventar.
 */
export function interesPorLaProtagonista(npc: {
  atraccion?: 'desea' | 'interes' | 'ninguna';
}): 'desea' | 'interes' | undefined {
  return npc.atraccion === 'desea' || npc.atraccion === 'interes' ? npc.atraccion : undefined;
}
