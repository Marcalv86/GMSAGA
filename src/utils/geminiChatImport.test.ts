import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseExternalChat,
  htmlFragmentToText,
  invertChatRoles,
  mergeTurnWithPrevious,
  splitTurnAt,
  hasStructuredChatHtml,
  stripExportedModelThoughts,
} from './geminiChatImport';
import { reconstructPdfPageLines } from './pdfText';

test('parsea texto copiado de gemini.google.com en español y limpia botones de interfaz', () => {
  const raw = `
Has dicho
Me acerco despacio a la barra y pido una jarra de sidra caliente.
Editar

Gemini ha dicho
Mostrar pensamiento
📍 Posada del Ancla Rota · Luskan — 12 de Alturiak, anochecer
🌤 Frío húmedo · Luz de chimenea · 👥 Posadero y dos marineros

El posadero limpia un vaso con un trapo gris y te mira de reojo.
—Poca gente entra hoy sin escarcha en las botas —murmura.
Escuchar
Copiar
Compartir y exportar
Modificar respuesta
Comprobar respuesta

Tú dijiste
Saco dos piezas de plata y pregunto si ha visto pasar a un elfo con sombrero de ala ancha.

Gemini dijo
El hombre deja caer las monedas en su delantal.
—Aquí nadie pregunta por sombreros —responde bajando la voz.
Me gusta
No me gusta
Gemini puede cometer errores, así que verifica sus respuestas.
`;

  const res = parseExternalChat(raw);
  assert.equal(res.format, 'gemini_text');
  assert.equal(res.messages.length, 4);
  assert.equal(res.messages[0].role, 'user');
  assert.match(res.messages[0].content, /jarra de sidra caliente/);
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /Posada del Ancla Rota/);
  assert.doesNotMatch(res.messages[1].content, /Mostrar pensamiento|Escuchar|Comprobar respuesta/);
  assert.equal(res.messages[2].role, 'user');
  assert.equal(res.messages[3].role, 'model');
  assert.doesNotMatch(res.messages[3].content, /Gemini puede cometer errores|Me gusta/);
  assert.ok(res.cleanedNoiseLines >= 5);
});

test('no mezcla el primer mensaje del usuario sin cabecera dentro de la respuesta de Gemini', () => {
  const raw = `Me acerco a la taberna bajo la lluvia y empujo la puerta de roble.

Gemini dijo
El humo de pipa te golpea el rostro nada más cruzar el umbral.`;

  const res = parseExternalChat(raw);
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, 'Me acerco a la taberna bajo la lluvia y empujo la puerta de roble.');
  assert.equal(res.messages[1].role, 'model');
  assert.equal(res.messages[1].content, 'El humo de pipa te golpea el rostro nada más cruzar el umbral.');
});

test('detecta cambio a turno del Narrador con «Mostrar pensamiento» aunque falte «Gemini dijo»', () => {
  const raw = `Tú dijiste
Inspecciono el sello de lacre del sobre antes de romperlo.

Mostrar pensamiento
El lacre es rojo oscuro, con el emblema de una torre partida.
Escuchar
Copiar

Tú dijiste
Lo guardo sin abrir y bajo a cubierta.

Show thinking
La brisa marina huele a salitre y brea fresca.`;

  const res = parseExternalChat(raw);
  assert.equal(res.format, 'gemini_text');
  assert.equal(res.messages.length, 4);
  assert.equal(res.messages[0].role, 'user');
  assert.match(res.messages[0].content, /sello de lacre/);
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /torre partida/);
  assert.equal(res.messages[2].role, 'user');
  assert.equal(res.messages[3].role, 'model');
  assert.match(res.messages[3].content, /salitre y brea/);
});

test('no divide falsamente prosa literaria por cursivas como *Tú* o _Yo_', () => {
  const raw = `**Tú:** Le miro fijamente.
**Gemini:** El capitán sonríe con ironía.

*Tú*

—Solo tú te atreverías a entrar aquí sin escolta —murmura.`;

  const res = parseExternalChat(raw);
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /\*Tú\*/);
});

test('parsea etiquetas Markdown e inline sin romper diálogos literarios', () => {
  const raw = `
**Tú:** Le digo con calma: —Tú no sabes quién me envía.
**Gemini:** El guardia se tensa y baja la mano hacia la empuñadura.
—Yo solo sigo órdenes —replica.

### Jugadora
Retrocedo un paso hacia el callejón.

### Narrador
Una lluvia fina empieza a caer sobre los adoquines.
`;

  const res = parseExternalChat(raw, { fileName: 'sesion_04_luskan.md' });
  assert.equal(res.format, 'gemini_text');
  assert.equal(res.suggestedTitle, 'sesion 04 luskan');
  assert.equal(res.messages.length, 4);
  assert.equal(res.messages[0].role, 'user');
  assert.match(res.messages[0].content, /—Tú no sabes quién me envía/);
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /—Yo solo sigo órdenes/);
  assert.equal(res.messages[2].role, 'user');
  assert.equal(res.messages[3].role, 'model');
});

test('parsea Google Takeout MyActivity.json cronológicamente e ignora registros sin conversación', () => {
  const takeoutJson = JSON.stringify([
    {
      header: 'Gemini Apps',
      title: 'Has usado Aplicaciones de Gemini',
      time: '2026-03-14T21:25:00.000Z',
      products: ['Gemini Apps'],
    },
    {
      header: 'Gemini Apps',
      title: 'Has introducido la petición Abro el cofre con cuidado.',
      time: '2026-03-14T21:20:00.000Z',
      products: ['Gemini Apps'],
      safeHtmlItem: [{ html: '<p>Dentro brilla una <em>llave de bronce</em> con inscripci&oacute;n &ntilde;.</p>' }],
    },
    {
      header: 'Gemini Apps',
      title: 'Prompted Entro en la biblioteca abandonada.',
      time: '2026-03-14T21:10:00.000Z',
      products: ['Gemini Apps'],
      safeHtmlItem: [{ html: '<p>El polvo cubre las estanter&iacute;as.</p><p>&iquest;Qu&eacute; buscas?</p>' }],
    },
    {
      header: 'YouTube',
      title: 'Watched some video',
      time: '2026-03-14T21:00:00.000Z',
      products: ['YouTube'],
    },
  ]);

  const res = parseExternalChat(takeoutJson, { fileName: 'MyActivity.json' });
  assert.equal(res.format, 'takeout_json');
  assert.equal(res.suggestedTitle, undefined);
  assert.equal(res.messages.length, 4);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, 'Entro en la biblioteca abandonada.');
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /estanterías/);
  assert.match(res.messages[1].content, /¿Qué buscas\?/);
  assert.equal(res.messages[2].role, 'user');
  assert.equal(res.messages[2].content, 'Abro el cofre con cuidado.');
  assert.equal(res.messages[3].role, 'model');
  assert.match(res.messages[3].content, /inscripción ñ/);
});

test('parsea HTML de Gemini eliminando <model-thoughts>, <button> y <mat-icon>', () => {
  const html = `<!doctype html>
<html>
<head><title>Emboscada en el muelle - Gemini</title></head>
<body>
  <user-query>
    <span class="cdk-visually-hidden">Tú dijiste</span>
    <p>Lanzo <strong>Fuego fe&eacute;rico</strong> sobre las sombras.</p>
  </user-query>
  <model-response>
    <model-thoughts><div>Pensamiento interno secreto del modelo que NO debe aparecer</div></model-thoughts>
    <div class="response-text"><p>Un halo violeta perfila a tres figuras agazapadas tras los barriles.</p></div>
    <message-actions><button><mat-icon>thumb_up</mat-icon>Me gusta</button><button>Copiar</button></message-actions>
  </model-response>
</body>
</html>`;

  assert.equal(hasStructuredChatHtml(html), true);
  const res = parseExternalChat(html, { fileName: 'gemini.html' });
  assert.equal(res.format, 'gemini_html');
  assert.equal(res.suggestedTitle, 'Emboscada en el muelle');
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, 'Lanzo **Fuego feérico** sobre las sombras.');
  assert.equal(res.messages[1].role, 'model');
  assert.equal(res.messages[1].content, 'Un halo violeta perfila a tres figuras agazapadas tras los barriles.');
  assert.doesNotMatch(res.messages[1].content, /Pensamiento interno|thumb_up|Copiar/);
});

test('parsea Google Takeout MyActivity.html con <div> anidados y prompts multilínea sin truncar', () => {
  const html = `<!doctype html>
<html><body>
  <div class="outer-cell">
    <div class="content-cell mdl-cell--6-col">
      Has preguntado Salgo a cubierta.<br>Miro hacia la proa con cautela.<br>14 mar 2026, 22:05:00 CET<br>
      <div class="inner-box"><p>El viento del norte golpea las velas.</p></div>
      <p>Una sombra cruza el palo mayor.</p>
    </div>
  </div>
  <div class="outer-cell">
    <div class="content-cell mdl-cell--6-col">
      Prompted Subo al barco antes del alba.<br>14 mar 2026, 21:50:00 CET<br><p>La pasarela cruje bajo tus botas.</p>
    </div>
  </div>
</body></html>`;

  const res = parseExternalChat(html, { fileName: 'MyActivity.html' });
  assert.equal(res.format, 'takeout_html');
  assert.equal(res.messages.length, 4);
  assert.equal(res.messages[0].content, 'Subo al barco antes del alba.');
  assert.equal(res.messages[1].content, 'La pasarela cruje bajo tus botas.');
  assert.match(res.messages[2].content, /Salgo a cubierta\.\n\nMiro hacia la proa con cautela\./);
  assert.match(res.messages[3].content, /El viento del norte golpea las velas\./);
  assert.match(res.messages[3].content, /Una sombra cruza el palo mayor\./);
});

test('reconstruye saltos de línea y párrafos desde ítems de PDF para detectar turnos correctamente', () => {
  const pdfItems = [
    { str: 'Tú dijiste', height: 12, transform: [12, 0, 0, 12, 72, 700] },
    { str: 'Empujo la puerta', height: 12, transform: [12, 0, 0, 12, 72, 684] },
    { str: 'de la cripta.', height: 12, transform: [12, 0, 0, 12, 165, 684] },
    { str: 'Gemini dijo', height: 12, transform: [12, 0, 0, 12, 72, 650] },
    { str: 'Un aire helado escapa del interior.', height: 12, transform: [12, 0, 0, 12, 72, 634] },
  ];

  const reconstructed = reconstructPdfPageLines(pdfItems);
  const res = parseExternalChat(reconstructed, { fileName: 'Sesion_Cripta.pdf' });
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, 'Empujo la puerta de la cripta.');
  assert.equal(res.messages[1].role, 'model');
  assert.equal(res.messages[1].content, 'Un aire helado escapa del interior.');
});

test('parsea Google AI Studio JSON omitiendo bloques de pensamiento (isThought)', () => {
  const json = JSON.stringify({
    chunkedPrompt: {
      chunks: [
        { role: 'user', text: 'Inspecciono la cerradura.' },
        { role: 'model', text: 'Pensamiento interno secreto del modelo...', isThought: true },
        { role: 'model', text: 'La cerradura es de hierro enano, sin marcas recientes.' },
      ],
    },
  });

  const res = parseExternalChat(json, { fileName: 'Capitulo_3_Ruinas.json' });
  assert.equal(res.format, 'aistudio_json');
  assert.equal(res.suggestedTitle, 'Capitulo 3 Ruinas');
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[1].role, 'model');
  assert.doesNotMatch(res.messages[1].content, /Pensamiento interno/);
});

test('soporta separadores --- y utilidades de edición (invertir, unir y dividir)', () => {
  const sepRes = parseExternalChat('Me agacho tras el muro.\n\n---\n\nLos pasos se detienen a dos metros.');
  assert.equal(sepRes.format, 'separator_text');
  assert.equal(sepRes.messages.length, 2);
  assert.equal(sepRes.messages[0].role, 'user');
  assert.equal(sepRes.messages[1].role, 'model');

  const inverted = invertChatRoles(sepRes.messages);
  assert.equal(inverted[0].role, 'model');
  assert.equal(inverted[1].role, 'user');

  const merged = mergeTurnWithPrevious(inverted, 1);
  assert.equal(merged.length, 1);
  assert.match(merged[0].content, /Me agacho tras el muro\.\n\nLos pasos se detienen/);

  const splitBack = splitTurnAt(merged, 0);
  assert.equal(splitBack.length, 2);
  assert.equal(splitBack[0].role, 'model');
  assert.equal(splitBack[0].content, 'Me agacho tras el muro.');
  assert.equal(splitBack[1].role, 'user');
  assert.equal(splitBack[1].content, 'Los pasos se detienen a dos metros.');

  assert.equal(
    htmlFragmentToText('<p>Hola &mdash; <em>mundo</em> &iquest;c&oacute;mo est&aacute;s?</p>'),
    'Hola — *mundo* ¿cómo estás?'
  );
});

test('elimina pensamientos del modelo en citas Markdown (> Thinking steps, fecha · Neon High) sin tocar citas narrativas', () => {
  const exportedMd = `### User
> 12/28/2026 21:56:40

Elimina los archivos duplicados del cuaderno.

### Model
> 12/28/2026 21:57:13 · Neon High

> **Thinking steps**

>

> **Renamed session files**

>

> *Restored the original canonical file designations by removing the session suffix, maintaining alignment with the core naming instructions and preventing duplicate records.*

[OOC] Eliminados los cuatro archivos duplicados (las plantillas iniciales sin rellenar) del cuaderno Aryendell.

> «No confíes en nadie que lleve sombrero de ala ancha en Luskan.»

El capitán dobla la carta con calma.`;

  const res = parseExternalChat(exportedMd, { fileName: 'export_gemini.md' });
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, 'Elimina los archivos duplicados del cuaderno.');
  assert.equal(res.messages[1].role, 'model');
  assert.doesNotMatch(res.messages[1].content, /12\/28\/2026|Neon High|Thinking steps|Renamed session files|Restored the original/);
  assert.match(res.messages[1].content, /\[OOC\] Eliminados los cuatro archivos duplicados/);
  // La cita narrativa normal (la carta) debe permanecer intacta
  assert.match(res.messages[1].content, /> «No confíes en nadie/);
  assert.match(res.messages[1].content, /El capitán dobla la carta/);

  // También limpia contenido ya guardado en capítulos previos
  const directClean = stripExportedModelThoughts(`> 12/28/2026 21:57:13 · Neon High

> **Thinking steps**

>

> **Renamed session files**

>

> *Restored the original canonical file designations...*

<details><summary>Thought for 8 seconds</summary>Internal draft</details>
<thinking>Secret scratchpad</thinking>

[OOC] Eliminados los cuatro archivos duplicados.`);
  assert.equal(directClean.text, '[OOC] Eliminados los cuatro archivos duplicados.');
  assert.equal(directClean.hadThinkingBlock, true);
});

test('parsea archivo completo de Gemini Exporter (.md) extrayendo título y limpiando cabecera, pensamientos, componentes y pie', () => {
  const exporterMd = `# Sesión 1

**Created:** 12/27/2026 21:56:00  
**Updated:** 12/28/2026 21:57:13  
**Exported:** 12/30/2026 21:22:30  
**Link:** [https://gemini.google.com/app/17a23ce2cfb47603](https://gemini.google.com/app/17a23ce2cfb47603)  

## User:

> 12/27/2026 21:56:00

Ok, vamos a empezar. Desde la perspectiva de Jarlaxle y Bregan D'aerthe.

## Gemini:

> 12/27/2026 21:56:00 · Neon High

> **Thinking steps**
>
> **Configurado el rol narrativo**
>
> Estableció el tono y la dinámica inicial sin revelar directrices internas.

📍 Luskan, sótano junto a los muelles · ⌛ Noche

El otoño en Luskan no olía a hojas secas, sino a madera podrida y salmuera.

## User:

> 12/28/2026 9:00:55

Todo ok. Borra los archivos duplicados.

## Gemini:

> 12/28/2026 9:00:55 · Helium High

> **Thinking steps**
>
> **Reviewed duplicate notebook sources**
>
> Identified four original pre-session template files for removal.

¿Seguro que quieres eliminar estas fuentes?

> **Unsupported component** · action\\_card\\_content

## User:

> 12/28/2026 21:57:13

Confirmar

## Gemini:

> 12/28/2026 21:57:13 · Neon High

> **Thinking steps**
>
> **Renamed session files**
>
> Restored the original canonical file designations.

[OOC] Eliminados los cuatro archivos duplicados.

Powered by Gemini Exporter (https://www.ai-chat-exporter.com)
`;

  const res = parseExternalChat(exporterMd, { fileName: 'Gemini-Sesión 1.md' });
  assert.equal(res.format, 'gemini_text');
  assert.equal(res.suggestedTitle, 'Sesión 1');
  // Exactamente 6 turnos: la cabecera Created/Updated/Exported/Link NO debe colarse como falso turno 1
  assert.equal(res.messages.length, 6);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, "Ok, vamos a empezar. Desde la perspectiva de Jarlaxle y Bregan D'aerthe.");
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /📍 Luskan, sótano junto a los muelles/);
  assert.doesNotMatch(res.messages[1].content, /Neon High|Thinking steps|Configurado el rol/);
  assert.equal(res.messages[2].role, 'user');
  assert.equal(res.messages[2].content, 'Todo ok. Borra los archivos duplicados.');
  assert.equal(res.messages[3].role, 'model');
  assert.equal(res.messages[3].content, '¿Seguro que quieres eliminar estas fuentes?');
  assert.doesNotMatch(res.messages[3].content, /Helium High|Unsupported component|action_card/);
  assert.equal(res.messages[4].role, 'user');
  assert.equal(res.messages[4].content, 'Confirmar');
  assert.equal(res.messages[5].role, 'model');
  assert.equal(res.messages[5].content, '[OOC] Eliminados los cuatro archivos duplicados.');
  assert.doesNotMatch(res.messages[5].content, /Powered by Gemini Exporter|ai-chat-exporter|Renamed session files/);

  // También limpia Unsupported component y pie de Gemini Exporter en mensajes ya guardados
  const existingCleaned = stripExportedModelThoughts(`> 12/28/2026 9:00:55 · Helium High

> **Thinking steps**
>
> **Internal step**

Texto narrativo limpio.

> **Unsupported component** · action\\_card\\_content

Powered by Gemini Exporter (https://www.ai-chat-exporter.com)`);
  assert.equal(existingCleaned.text, 'Texto narrativo limpio.');
});


