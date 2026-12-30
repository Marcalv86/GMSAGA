import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseExternalChat,
  htmlFragmentToText,
  invertChatRoles,
  mergeTurnWithPrevious,
} from './geminiChatImport';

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

test('parsea Google Takeout MyActivity.json en orden cronológico (más antiguo primero)', () => {
  const takeoutJson = JSON.stringify([
    {
      header: 'Gemini Apps',
      title: 'Has introducido la petición Abro el cofre con cuidado.',
      time: '2026-03-14T21:20:00.000Z',
      products: ['Gemini Apps'],
      safeHtmlItem: [{ html: '<p>Dentro brilla una <em>llave de bronce</em>.</p>' }],
    },
    {
      header: 'Gemini Apps',
      title: 'Prompted Entro en la biblioteca abandonada.',
      time: '2026-03-14T21:10:00.000Z',
      products: ['Gemini Apps'],
      safeHtmlItem: [{ html: '<p>El polvo cubre las estanterías.</p><p>Al fondo hay un cofre.</p>' }],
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
  assert.equal(res.suggestedTitle, undefined); // ignora nombre genérico MyActivity
  assert.equal(res.messages.length, 4);
  assert.equal(res.messages[0].role, 'user');
  assert.equal(res.messages[0].content, 'Entro en la biblioteca abandonada.');
  assert.equal(res.messages[1].role, 'model');
  assert.match(res.messages[1].content, /polvo cubre/);
  assert.equal(res.messages[2].role, 'user');
  assert.equal(res.messages[2].content, 'Abro el cofre con cuidado.');
  assert.equal(res.messages[3].role, 'model');
  assert.match(res.messages[3].content, /\*llave de bronce\*/);
});

test('parsea página HTML guardada de Gemini (<user-query> / <model-response>)', () => {
  const html = `<!doctype html>
<html>
<head><title>Emboscada en el muelle - Gemini</title></head>
<body>
  <user-query><p>Lanzo <strong>Fuego feérico</strong> sobre las sombras.</p></user-query>
  <model-response>
    <p>Un halo violeta perfila a tres figuras agazapadas tras los barriles.</p>
    <button>Escuchar</button>
    <button>Copiar</button>
  </model-response>
</body>
</html>`;

  const res = parseExternalChat(html, { fileName: 'gemini.html' });
  assert.equal(res.format, 'gemini_html');
  assert.equal(res.suggestedTitle, 'Emboscada en el muelle');
  assert.equal(res.messages.length, 2);
  assert.equal(res.messages[0].role, 'user');
  assert.match(res.messages[0].content, /\*\*Fuego feérico\*\*/);
  assert.equal(res.messages[1].role, 'model');
  assert.doesNotMatch(res.messages[1].content, /Escuchar|Copiar/);
});

test('parsea Google Takeout MyActivity.html en orden cronológico', () => {
  const html = `<!doctype html>
<html><body>
  <div class="outer-cell">
    <div class="content-cell mdl-cell--6-col">
      Has preguntado Salgo a cubierta.<br>14 mar 2026, 22:05:00 CET<br><p>El viento del norte golpea las velas.</p>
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
  assert.equal(res.messages[2].content, 'Salgo a cubierta.');
  assert.equal(res.messages[3].content, 'El viento del norte golpea las velas.');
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

test('soporta separadores --- y fallback de bloque único + utilidades de edición', () => {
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

  const single = parseExternalChat('📍 Muelle Norte · Luskan\n\nLa niebla cubre el agua.');
  assert.equal(single.format, 'single_block');
  assert.equal(single.messages.length, 1);
  assert.equal(single.messages[0].role, 'model');
  assert.ok(single.warnings.length > 0);

  assert.equal(htmlFragmentToText('<p>Hola &mdash; <em>mundo</em></p>'), 'Hola — *mundo*');
});
