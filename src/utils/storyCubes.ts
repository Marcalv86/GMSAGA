import { rollDie } from './rollRequests';

export interface StoryCubeFace {
  id: string;
  label: string;
  icon:
    | 'key'
    | 'crown'
    | 'eye'
    | 'scale'
    | 'moon'
    | 'hourglass'
    | 'map'
    | 'compass'
    | 'anchor'
    | 'flame'
    | 'zap'
    | 'cloud-rain'
    | 'trees'
    | 'flower'
    | 'feather'
    | 'footprints'
    | 'shield'
    | 'swords'
    | 'book'
    | 'mail'
    | 'lamp'
    | 'lock'
    | 'skull'
    | 'coins'
    | 'bell'
    | 'link'
    | 'mountain'
    | 'waves'
    | 'star'
    | 'sparkles'
    | 'droplet'
    | 'scroll'
    | 'door'
    | 'castle'
    | 'ship'
    | 'hand'
    | 'drama'
    | 'clock'
    | 'gift'
    | 'heart'
    | 'snowflake'
    | 'sun'
    | 'wind'
    | 'music'
    | 'gem'
    | 'bridge'
    | 'eye-off'
    | 'flag'
    | 'footprints-alt'
    | 'wine'
    | 'wand'
    | 'signpost'
    | 'tent'
    | 'bird';
}

/**
 * 54 caras clásicas (equivalente a 9 Story Cubes de 6 caras) pensadas para
 * improvisación narrativa en solitario, sin atarse a una única ambientación.
 */
export const STORY_CUBES_DECK: readonly StoryCubeFace[] = [
  { id: 'llave', label: 'Llave', icon: 'key' },
  { id: 'corona', label: 'Corona', icon: 'crown' },
  { id: 'ojo', label: 'Ojo', icon: 'eye' },
  { id: 'balanza', label: 'Balanza', icon: 'scale' },
  { id: 'luna', label: 'Luna creciente', icon: 'moon' },
  { id: 'reloj-arena', label: 'Reloj de arena', icon: 'hourglass' },
  { id: 'mapa', label: 'Mapa', icon: 'map' },
  { id: 'brujula', label: 'Brújula', icon: 'compass' },
  { id: 'ancla', label: 'Ancla', icon: 'anchor' },
  { id: 'llama', label: 'Llama', icon: 'flame' },
  { id: 'rayo', label: 'Rayo', icon: 'zap' },
  { id: 'tormenta', label: 'Tormenta', icon: 'cloud-rain' },
  { id: 'bosque', label: 'Bosque', icon: 'trees' },
  { id: 'flor', label: 'Rosa', icon: 'flower' },
  { id: 'pluma', label: 'Pluma', icon: 'feather' },
  { id: 'huellas', label: 'Huellas', icon: 'footprints' },
  { id: 'escudo', label: 'Escudo', icon: 'shield' },
  { id: 'espadas', label: 'Espadas cruzadas', icon: 'swords' },
  { id: 'libro', label: 'Libro', icon: 'book' },
  { id: 'carta', label: 'Carta sellada', icon: 'mail' },
  { id: 'linterna', label: 'Linterna', icon: 'lamp' },
  { id: 'candado', label: 'Candado', icon: 'lock' },
  { id: 'calavera', label: 'Calavera', icon: 'skull' },
  { id: 'monedas', label: 'Monedas', icon: 'coins' },
  { id: 'campana', label: 'Campana', icon: 'bell' },
  { id: 'cadena', label: 'Cadena', icon: 'link' },
  { id: 'montana', label: 'Montaña', icon: 'mountain' },
  { id: 'ola', label: 'Ola', icon: 'waves' },
  { id: 'estrella', label: 'Estrella', icon: 'star' },
  { id: 'chispa', label: 'Chispa', icon: 'sparkles' },
  { id: 'gota', label: 'Gota', icon: 'droplet' },
  { id: 'pergamino', label: 'Pergamino', icon: 'scroll' },
  { id: 'puerta', label: 'Puerta', icon: 'door' },
  { id: 'torre', label: 'Torre', icon: 'castle' },
  { id: 'barco', label: 'Barco', icon: 'ship' },
  { id: 'mano', label: 'Mano abierta', icon: 'hand' },
  { id: 'mascara', label: 'Máscara', icon: 'drama' },
  { id: 'reloj', label: 'Reloj', icon: 'clock' },
  { id: 'cofre', label: 'Ofrenda cerrada', icon: 'gift' },
  { id: 'corazon', label: 'Corazón', icon: 'heart' },
  { id: 'escarcha', label: 'Escarcha', icon: 'snowflake' },
  { id: 'sol', label: 'Sol', icon: 'sun' },
  { id: 'viento', label: 'Viento', icon: 'wind' },
  { id: 'melodia', label: 'Melodía', icon: 'music' },
  { id: 'gema', label: 'Gema', icon: 'gem' },
  { id: 'puente', label: 'Puente', icon: 'bridge' },
  { id: 'velo', label: 'Velo / Secreto', icon: 'eye-off' },
  { id: 'estandarte', label: 'Estandarte', icon: 'flag' },
  { id: 'rastro', label: 'Sendero', icon: 'footprints-alt' },
  { id: 'copa', label: 'Copa', icon: 'wine' },
  { id: 'relikia', label: 'Báculo / Foco', icon: 'wand' },
  { id: 'encrucijada', label: 'Encrucijada', icon: 'signpost' },
  { id: 'campamento', label: 'Refugio', icon: 'tent' },
  { id: 'cuervo', label: 'Pájaro / Mensajero', icon: 'bird' }
] as const;

/**
 * Tira entre 1 y 9 Story Cubes sin repetir símbolo dentro de la misma tirada,
 * usando azar criptográfico.
 */
export function rollStoryCubes(count: number = 3): StoryCubeFace[] {
  const safeCount = Math.max(1, Math.min(9, Math.floor(count) || 1));
  const pool = [...STORY_CUBES_DECK];
  const drawn: StoryCubeFace[] = [];

  for (let i = 0; i < safeCount && pool.length > 0; i++) {
    const idx = rollDie(pool.length) - 1;
    const [picked] = pool.splice(idx, 1);
    if (picked) drawn.push(picked);
  }
  return drawn;
}

/**
 * Formatea una tirada de Story Cubes para enviarla al Narrador y renderizarla
 * como tarjeta limpia en la crónica.
 */
export function formatStoryCubesResult(
  cubes: ReadonlyArray<StoryCubeFace | string>,
  context?: string
): string {
  const labels = cubes
    .map(c => (typeof c === 'string' ? c.trim() : c.label.trim()))
    .filter(Boolean);
  if (labels.length === 0) return '';
  const cleanCtx = (context || '').trim();
  if (cleanCtx) {
    return `[Story Cubes (${labels.length}) — ${cleanCtx}: ${labels.join(' · ')}]`;
  }
  return `[Story Cubes (${labels.length}): ${labels.join(' · ')}]`;
}

/**
 * Convierte texto escrito a mano (por si la jugadora tiró Story Cubes físicos
 * sobre la mesa, p. ej. "llave, cuervo, puente") en la misma etiqueta limpia.
 */
export function parseManualStoryCubes(raw: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[,·;|/\n]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => s.charAt(0).toUpperCase() + s.slice(1));
}
