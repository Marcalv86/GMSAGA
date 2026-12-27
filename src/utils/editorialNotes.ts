/**
 * Extracción limpia de notas editoriales de mesa ([OOC: ...], [Nota de Mesa: ...])
 * y líneas de recordatorio («Pendiente: ...») para renderizarlas con tipografía
 * editorial cálida integrada junto al HUD, en lugar de bloques monoespaciados crudos.
 */

export interface EditorialMetaResult {
  oocNotes: string[];
  pendingNotes: string[];
  cleanedText: string;
  hadSceneDividerAfterMeta: boolean;
}

/**
 * Extrae notas [OOC: ...] / [Nota de Mesa: ...] / [Nota del GM: ...] y líneas
 * sueltas de «Pendiente: ...» que aparezcan en el encabezado del mensaje.
 * Mantiene intacta toda la prosa narrativa y diálogos.
 */
export function extractEditorialMeta(raw: string | undefined | null): EditorialMetaResult {
  if (!raw || typeof raw !== 'string') {
    return {
      oocNotes: [],
      pendingNotes: [],
      cleanedText: raw || '',
      hadSceneDividerAfterMeta: false
    };
  }

  const oocNotes: string[] = [];
  const pendingNotes: string[] = [];
  let text = raw.replace(/\r\n/g, '\n');

  // 1. Extraer bloques [OOC: ...], [Nota de Mesa: ...], [Nota del GM: ...]
  //    Tanto si vienen solos como envueltos en backticks (`[OOC: ...]`), bloques ``` o cursiva (*[OOC: ...]*).
  const oocRegex =
    /(?:^|\n)[ \t]*(?:```(?:text|md|markdown)?[ \t]*\n?[ \t]*|`|[*_]+)?\[\s*(?:OOC|Nota\s+de\s+Mesa|Nota\s+del\s+GM|Nota\s+GM)\s*:\s*([\s\S]*?)\](?:[*_]+|`|[ \t]*\n?```)?[ \t]*(?=\n|$)/gi;

  text = text.replace(oocRegex, (_match, body: string) => {
    const clean = (body || '').replace(/\s+/g, ' ').trim();
    if (clean) oocNotes.push(clean);
    return '\n';
  });

  // 2. Extraer líneas de «Pendiente: ...» (solo si aparecen como línea independiente al principio
  //    antes del grueso narrativo o antes de un separador ---).
  const lines = text.split('\n');
  const keptLines: string[] = [];
  let seenProse = false;
  let hadSceneDividerAfterMeta = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    if (!trimmed) {
      keptLines.push(lines[i]);
      continue;
    }

    // Separador markdown horizontal (---, ***, ___) justo después de notas/HUD antes de la prosa
    if (!seenProse && /^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      hadSceneDividerAfterMeta = true;
      continue;
    }

    // Línea de «Pendiente: ...» (con o sin cursiva/negrita markdown)
    const pendingMatch = !seenProse
      ? trimmed.match(/^(?:[*_]{1,3})?\s*Pendientes?\s*:\s*([\s\S]+?)(?:[*_]{1,3})?$/i)
      : null;

    if (pendingMatch && pendingMatch[1]) {
      const cleanPending = pendingMatch[1].replace(/^[*_\s]+|[*_\s]+$/g, '').trim();
      if (cleanPending) {
        pendingNotes.push(cleanPending);
        continue;
      }
    }

    seenProse = true;
    keptLines.push(lines[i]);
  }

  const cleanedText = keptLines
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    oocNotes,
    pendingNotes,
    cleanedText,
    hadSceneDividerAfterMeta
  };
}
