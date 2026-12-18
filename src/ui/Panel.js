import { MODELS, TECHNIQUES, TUNINGS } from '../bass/bass.js';

// Panel de configuración. Se construye a partir de SCHEMA: cada control lee y escribe una clave
// de `settings` y avisa con onChange(key, value). Los controles de cámara que dependen del
// hardware (exposición, ISO) solo aparecen si la cámara los ofrece (setCaps).

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  kids.forEach((c) => e.append(c));
  return e;
};

const isStick = (s) => s.source === 'stick';
const isDrums = (s) => s.instrument === 'drums';
const isBass = (s) => s.instrument === 'bass';
const ms = (v) => `${v} ms`;

export const SCHEMA = [
  {
    title: 'Instrumento',
    controls: [
      {
        key: 'instrument', type: 'select', label: 'Instrumento',
        options: [['drums', 'Batería'], ['bass', 'Bajo']],
        hint: 'También con la tecla B.',
      },
    ],
  },
  {
    title: 'Bajo',
    showWhen: isBass,
    controls: [
      {
        key: 'bassModel', type: 'select', label: 'Bajo',
        options: MODELS.map((m) => [m.id, m.name]),
      },
      { id: 'bassModelNote', type: 'note', text: '' },
      { key: 'bassTech', type: 'select', label: 'Técnica', options: TECHNIQUES },
      { key: 'bassStrings', type: 'select', label: 'Cuerdas', number: true, options: [[4, '4 cuerdas (E A D G)'], [5, '5 cuerdas (B E A D G)'], [6, '6 cuerdas (B E A D G C)']] },
      { key: 'bassTuning', type: 'select', label: 'Afinación', options: TUNINGS },
      {
        key: 'bassHand', type: 'select', label: 'Soy',
        options: [['right', 'Diestro (mástil con la izquierda, pulso con la derecha)'], ['left', 'Zurdo (mástil con la derecha, pulso con la izquierda)']],
      },
      { id: 'bassHelp', type: 'note', text: 'El bajo está inclinado como se sostiene de verdad: la cabeza arriba y el cuerpo abajo. Con la mano del mástil, dobla cada dedo (1 índice … 4 meñique) sobre una cuerda y un traste: ese dedo pisa esa cuerda (si hay varios en la misma, manda el más cercano al puente). Los dedos estirados no pisan; si no te detecta el doblez, cambia a \"basta con poner el dedo encima\". Una cuerda sin dedo suena al aire. Con la otra mano, mueve los dedos a través de las cuerdas sobre las pastillas (zona rosa): cada cuerda que cruces suena, más fuerte cuanto más rápido.' },
      {
        key: 'bassPress', type: 'select', label: 'Cómo pisan los dedos',
        options: [['curl', 'Dedo doblado sobre la cuerda (como al tocar)'], ['over', 'Basta con poner el dedo encima del mástil']],
      },
      {
        key: 'bassFingers', type: 'select', label: 'Dedos que puntean',
        options: [['im', 'Índice y medio'], ['imr', 'Índice, medio y anular'], ['imrp', 'Cuatro dedos (sin pulgar)'], ['all', 'Los cinco (con pulgar)']],
      },
      { key: 'bassSens', type: 'range', label: 'Sensibilidad de la pulsación', min: 0.3, max: 3, step: 0.05, fmt: (v) => v.toFixed(2), hint: 'Más alto = suenan pulsaciones más suaves. Si suenan cuerdas sin querer al mover la mano, súbelo "Ignorar el movimiento de toda la mano".' },
      { key: 'bassPalmComp', type: 'range', label: 'Ignorar el movimiento de toda la mano', min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + ' %', hint: 'Más alto = suenan solo los dedos al moverse, no la mano entera (menos notas sin querer). Si no suena al puntear, bájalo.' },
      {
        key: 'bassFollow', type: 'select', label: 'Posición del bajo',
        options: [['body', 'Sigue mi cuerpo (hombros)'], ['fixed', 'Fijo en la pantalla']],
      },
      { key: 'bassFrets', type: 'range', label: 'Trastes', min: 5, max: 24, step: 1, hint: 'Menos trastes = casillas más anchas y más fáciles de acertar.' },
      { key: 'bassPosX', type: 'range', label: 'Ajuste horizontal', min: 0.4, max: 0.95, step: 0.01, fmt: (v) => v.toFixed(2) },
      { key: 'bassPosY', type: 'range', label: 'Ajuste vertical', min: 0.45, max: 0.95, step: 0.01, fmt: (v) => v.toFixed(2) },
      { key: 'bassAngle', type: 'range', label: 'Inclinación del mástil (°)', min: 0, max: 55, step: 1 },
      { key: 'bassSize', type: 'range', label: 'Tamaño (largo del mástil)', min: 0.4, max: 1.2, step: 0.01, fmt: (v) => v.toFixed(2) },
      { key: 'bassGap', type: 'range', label: 'Separación de las cuerdas', min: 0.03, max: 0.1, step: 0.002, fmt: (v) => v.toFixed(3), hint: 'Más separación = más fácil acertar la cuerda con cada dedo.' },
      { key: 'bassShowHands', type: 'checkbox', label: 'Dibujar el esqueleto de las manos' },
    ],
  },
  {
    title: 'Qué detectar',
    showWhen: isDrums,
    controls: [
      {
        key: 'source', type: 'select', label: 'Fuente de golpes',
        options: [['pose', 'Mis manos (muñecas)'], ['stick', 'Baquetas (por color)']],
      },
      {
        id: 'stickHelp', type: 'note', showWhen: isStick,
        text: 'Funciona con cualquier color vivo que destaque del fondo. Elígelo haciendo clic sobre la baqueta en el video, o con la cuenta atrás: pon la baqueta en el recuadro central. Lo detectado se pinta de un color opuesto al de tus baquetas.',
      },
      { id: 'pickCountdown', type: 'button', label: 'Elegir color con cuenta atrás (3 s)', action: 'pickCountdown', showWhen: isStick },
      { key: 'stickPicked', type: 'swatch', label: 'Color elegido', showWhen: isStick },
      { key: 'showMask', type: 'checkbox', label: 'Ver lo que detecta (máscara)', showWhen: isStick },
      {
        key: 'stickPoint', type: 'select', label: 'Punto de golpe', showWhen: isStick,
        options: [
          ['tip', 'Punta (extremo más fino)'],
          ['bottom', 'Punto más bajo de la mancha'],
          ['center', 'Centro de la mancha'],
        ],
        hint: 'Punta: busca el extremo más fino de la baqueta. Si tus baquetas son parejas o solo tienen cinta en la punta, usa el punto más bajo o el centro.',
      },
      {
        key: 'stickHueTol', type: 'range', label: 'Tolerancia de color', min: 4, max: 60, step: 1,
        showWhen: isStick, hint: 'Sube si pierde la baqueta; baja si detecta cosas que no son.',
      },
      {
        key: 'stickSatMin', type: 'range', label: 'Saturación mínima', min: 0.05, max: 0.95, step: 0.05,
        showWhen: isStick, hint: 'Sube para ignorar zonas grisáceas o lavadas.',
      },
      {
        key: 'stickValMin', type: 'range', label: 'Brillo mínimo', min: 0.05, max: 0.9, step: 0.05,
        showWhen: isStick, hint: 'Baja si la baqueta queda en sombra.',
      },
      {
        key: 'stickMinArea', type: 'range', label: 'Tamaño mínimo (px)', min: 1, max: 60, step: 1,
        showWhen: isStick, hint: 'Ignora manchitas pequeñas.',
      },
    ],
  },
  {
    title: 'Batería (piezas)',
    showWhen: isDrums,
    controls: [
      { key: 'kitOn', type: 'checkbox', label: 'Batería completa (si la desmarcas, todo suena como caja)' },
      { key: 'kitShow', type: 'checkbox', label: 'Mostrar las piezas sobre el video', showWhen: (s) => s.kitOn },
      {
        key: 'kitEdit', type: 'checkbox', label: 'Mover las piezas', showWhen: (s) => s.kitOn,
        hint: 'Arrastra cada pieza sobre el video hasta donde te quede cómodo; la rueda del mouse cambia su tamaño y un clic te deja oír su sonido. Se guarda solo.',
      },
      {
        key: 'kitStrict', type: 'checkbox', label: 'Solo suena si golpeas dentro de una pieza', showWhen: (s) => s.kitOn,
        hint: 'Desmarcado, un golpe fuera de las piezas suena como la pieza más cercana.',
      },
      { id: 'kitReset', type: 'button', label: 'Restablecer posición de las piezas', action: 'kitReset', showWhen: (s) => s.kitOn },
      {
        id: 'kitHelp', type: 'note', showWhen: (s) => s.kitOn,
        text: 'Verás las piezas como te ves en el espejo: hi-hat y crash a tu izquierda, ride y tom de piso a tu derecha. El hi-hat abierto se corta al golpear el cerrado.',
      },
    ],
  },
  {
    title: 'Pies (bombo y pedal)',
    showWhen: isDrums,
    controls: [
      {
        key: 'useFeet', type: 'checkbox', label: 'Usar los pies',
        hint: 'Pie derecho = bombo, pie izquierdo = pedal del hi-hat. Se detectan con los tobillos, así que tienen que verse en el cuadro: aléjate (≈ 2.5-3 m) o inclina la cámara hacia abajo. Funciona también con baquetas (usa el modelo de pose a la vez, con algo más de carga).',
      },
      {
        key: 'footSensitivity', type: 'range', label: 'Sensibilidad de los pies', min: 0.3, max: 3, step: 0.05,
        fmt: (v) => v.toFixed(2), showWhen: (s) => s.useFeet,
        hint: 'Más alto = suena con pisadas más suaves. Si suena el bombo al caminar o mover las piernas, bájalo. Pisa con el pie en el sitio, sin pasos.',
      },
    ],
  },
  {
    title: 'Sincronía golpe ↔ sonido',
    controls: [
      {
        id: 'syncHelp', type: 'note', showWhen: isDrums,
        text: 'La cámara tarda en mandar cada imagen y el audio tarda en salir, así que el sonido llega después de tu golpe real. Prueba en este orden:',
      },
      {
        key: 'lookaheadMs', type: 'range', label: '1. Anticipación', showWhen: isDrums, min: 0, max: 250, step: 5, fmt: ms,
        hint: 'El programa adivina cuándo vas a frenar y suena antes. Sube hasta que el sonido coincida con el golpe real de tu mano; si empieza a sonar antes de golpear o a doblar golpes, bájalo.',
      },
      {
        key: 'decel', type: 'range', label: '2. Punto de disparo', showWhen: isDrums, min: 0.1, max: 0.9, step: 0.05,
        fmt: (v) => v.toFixed(2),
        hint: 'Más alto = suena antes (a mitad del frenado). Más bajo = espera a que la baqueta se detenga.',
      },
      {
        key: 'displayDelayMs', type: 'range', label: '3. Retardo de la imagen', min: 0, max: 300, step: 5, fmt: ms,
        hint: 'Retrasa lo que VES (no el sonido) para que el golpe en pantalla coincida con lo que OYES. Úsalo si miras la pantalla mientras tocas. No cambia cuándo suena.',
      },
      {
        key: 'audioDelayMs', type: 'range', label: 'Retardo del sonido', min: 0, max: 200, step: 5, fmt: ms,
        hint: 'Solo si el sonido suena ANTES de ver el golpe en pantalla. Normalmente déjalo en 0.',
      },
    ],
  },
  {
    title: 'Detección del golpe',
    controls: [
      {
        key: 'sensitivity', type: 'range', label: 'Sensibilidad', showWhen: isDrums, min: 0.3, max: 3, step: 0.05,
        fmt: (v) => v.toFixed(2), hint: 'Más alto = dispara con golpes más suaves.',
      },
      {
        key: 'refractoryMs', type: 'range', label: 'Tiempo entre golpes', showWhen: isDrums, min: 40, max: 250, step: 5, fmt: ms,
        hint: 'Evita dobles disparos. Bájalo para redobles rápidos.',
      },
      {
        key: 'smoothMin', type: 'range', label: 'Suavizado en reposo', min: 0.3, max: 5, step: 0.1,
        fmt: (v) => v.toFixed(1), hint: 'Más bajo = menos temblor cuando está quieto.',
      },
      {
        key: 'smoothBeta', type: 'range', label: 'Reacción al moverse', min: 0, max: 30, step: 0.5,
        fmt: (v) => v.toFixed(1), hint: 'Más alto = menos retraso en golpes rápidos (con algo más de temblor).',
      },
    ],
  },
  {
    title: 'Audio',
    controls: [
      { key: 'volume', type: 'range', label: 'Volumen', min: 0, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2) },
      { id: 'testSound', type: 'button', label: 'Probar sonido', action: 'testSound' },
      {
        id: 'btNote', type: 'note',
        text: 'Con audífonos Bluetooth el sonido llega 150-300 ms tarde y no se puede compensar: usa cable o los parlantes.',
      },
    ],
  },
  {
    title: 'Grabación de audio',
    controls: [
      {
        id: 'recToggle', type: 'button', label: '● Grabar audio', action: 'recToggle',
        hint: 'Graba lo que suena (no el micrófono) y al detener descarga un archivo .wav sin compresión. También con el botón de arriba o la tecla R.',
      },
      { id: 'recNote', type: 'note', text: '' },
      { id: 'recPreview', type: 'audio' },
    ],
  },
  {
    title: 'Calibración automática (micrófono)',
    showWhen: isDrums,
    controls: [
      {
        id: 'calHelp', type: 'note',
        text: 'Mide tu latencia real: golpea una mesa con la baqueta (o la mano) y el micrófono oye el golpe de verdad, mientras la app mide cuánto tarda en reaccionar. Durante la prueba la app NO suena. Hazlo en un sitio sin música ni ruido.',
      },
      { id: 'calibrate', type: 'button', label: 'Calibrar con micrófono', action: 'calibrate' },
      { key: 'calAutoApply', type: 'checkbox', label: 'Aplicar el resultado automáticamente (ajusta "Anticipación")' },
      { id: 'calNote', type: 'note', text: '' },
    ],
  },
  {
    title: 'Diagnóstico',
    controls: [
      { key: 'showStats', type: 'checkbox', label: 'Mostrar fps y retraso en vivo sobre el video' },
      {
        id: 'recordLog', type: 'button', label: 'Guardar registro de latencia (10 s)', action: 'recordLog',
        hint: 'Graba 10 s de mediciones (fps, tiempos y golpes) en un archivo .json que puedes adjuntar en el chat para analizarlo.',
      },
    ],
  },
  {
    title: 'Cámara',
    controls: [
      {
        key: 'camRes', type: 'select', label: 'Resolución',
        options: [['320x240', '320×240'], ['640x480', '640×480'], ['1280x720', '1280×720']],
      },
      {
        key: 'camFps', type: 'select', label: 'FPS pedidos', number: true,
        options: [[30, '30'], [60, '60'], [90, '90'], [120, '120']],
      },
      {
        key: 'expMode', type: 'select', label: 'Exposición', cap: 'exposureMode',
        options: [['auto', 'Automática'], ['manual', 'Manual (más fps)']],
        hint: 'Con poca luz la automática baja la cámara a 30 fps. En manual, baja el tiempo de exposición.',
      },
      {
        key: 'expTime', type: 'range', label: 'Tiempo de exposición', cap: 'exposureTime',
        fmt: (v) => `${(v / 10).toFixed(1)} ms`, showWhen: (s) => s.expMode === 'manual',
        hint: 'Para 60 fps usa menos de 16 ms. Más corto = imagen más oscura.',
      },
      {
        key: 'iso', type: 'range', label: 'Ganancia / ISO', cap: 'iso', showWhen: (s) => s.expMode === 'manual',
        hint: 'Sube para compensar una exposición corta.',
      },
      { id: 'applyCamera', type: 'button', label: 'Aplicar y reiniciar cámara', action: 'applyCamera' },
      {
        id: 'probeCamera', type: 'button', label: 'Buscar el máximo de FPS de mi cámara', action: 'probeCamera',
        hint: 'Prueba varias resoluciones (≈ 8 s), mide los fps que entrega de verdad cada una y deja puesta la mejor. Si se queda en ~30, prueba también una exposición manual corta.',
      },
      { id: 'camNote', type: 'note', text: '' },
    ],
  },
];

export class Panel {
  /**
   * @param {HTMLElement} root
   * @param {{settings:object, onChange:(key:string,value:any)=>void, actions:Record<string,()=>void>}} opts
   */
  constructor(root, { settings, onChange, actions }) {
    this.root = root;
    this.settings = settings;
    this.onChange = onChange;
    this.actions = actions;
    this.controls = new Map();
    this.caps = {};
    this.#build();
    this.refresh(settings);
  }

  #build() {
    this.groups = [];
    for (const g of SCHEMA) {
      const box = el('details', { class: 'grp', open: '' }, el('summary', { text: g.title }));
      this.groups.push({ box, def: g });
      for (const def of g.controls) box.append(this.#control(def));
      this.root.append(box);
    }
    this.root.append(el('button', { class: 'ghost', text: 'Restablecer todo', onclick: () => this.actions.reset() }));
  }

  #control(def) {
    const wrap = el('div', { class: 'row' });
    let input = null;
    let out = null;

    if (def.type === 'range') {
      out = el('output');
      input = el('input', { type: 'range', min: def.min ?? 0, max: def.max ?? 100, step: def.step ?? 1 });
      wrap.append(el('label', {}, el('span', { text: def.label }), out), input);
      input.addEventListener('input', () => {
        const v = Number(input.value);
        out.textContent = def.fmt ? def.fmt(v) : String(v);
        this.onChange(def.key, v);
      });
    } else if (def.type === 'select') {
      input = el('select');
      for (const [value, text] of def.options) input.append(el('option', { value: String(value), text }));
      wrap.append(el('label', {}, el('span', { text: def.label })), input);
      input.addEventListener('change', () => {
        this.onChange(def.key, def.number ? Number(input.value) : input.value);
      });
    } else if (def.type === 'checkbox') {
      input = el('input', { type: 'checkbox' });
      wrap.append(el('label', { class: 'check' }, input, el('span', { text: def.label })));
      input.addEventListener('change', () => this.onChange(def.key, input.checked));
    } else if (def.type === 'button') {
      input = el('button', { text: def.label, onclick: () => this.actions[def.action]?.() });
      wrap.append(input);
    } else if (def.type === 'note') {
      out = el('small', { class: 'note', text: def.text || '' });
      wrap.append(out);
    } else if (def.type === 'audio') {
      out = el('audio', { controls: '' });
      out.style.width = '100%';
      wrap.append(out);
    } else if (def.type === 'swatch') {
      out = el('span', { class: 'swatch' });
      wrap.append(el('label', {}, el('span', { text: def.label }), out));
    }

    if (def.hint) wrap.append(el('small', { text: def.hint }));
    this.controls.set(def.key || def.id, { def, wrap, input, out });
    return wrap;
  }

  /** Vuelca `settings` en los controles y muestra/oculta lo que corresponda. */
  refresh(settings = this.settings) {
    this.settings = settings;
    for (const { box, def } of this.groups) box.hidden = !!(def.showWhen && !def.showWhen(settings));
    for (const { def, wrap, input, out } of this.controls.values()) {
      if (def.key && input && def.type !== 'button') {
        const v = settings[def.key];
        if (def.type === 'checkbox') input.checked = !!v;
        else if (v != null) input.value = String(v);
        if (def.type === 'range' && out) {
          const shown = v != null ? v : Number(input.value);
          out.textContent = def.fmt ? def.fmt(shown) : String(shown);
        }
      }
      if (def.type === 'audio') {
        wrap.hidden = !out.getAttribute('src');
        continue;
      }
      if (def.type === 'swatch') {
        out.style.background = settings.stickPicked ? `hsl(${settings.stickHue} 90% 50%)` : 'transparent';
        out.textContent = settings.stickPicked ? '' : 'sin elegir';
      }
      const hiddenByRule = def.showWhen && !def.showWhen(settings);
      const hiddenByCap = def.cap && !this.caps[def.cap];
      wrap.hidden = !!(hiddenByRule || hiddenByCap);
    }
  }

  /** Capacidades reales de la cámara (track.getCapabilities()). */
  setCaps(caps) {
    this.caps = caps || {};
    for (const { def, input, out } of this.controls.values()) {
      if (!def.cap || def.type !== 'range') continue;
      const c = this.caps[def.cap];
      if (!c || c.min == null || c.max == null) continue;
      input.min = c.min;
      input.max = c.max;
      input.step = c.step || 1;
      if (this.settings[def.key] == null) {
        input.value = Math.round((c.min + c.max) / 2 / (c.step || 1)) * (c.step || 1);
      }
      out.textContent = def.fmt ? def.fmt(Number(input.value)) : input.value;
    }
    this.refresh(this.settings);
  }

  /** Cambia el texto de un botón (p. ej. "Grabar" / "Detener"). */
  setLabel(id, text) {
    const c = this.controls.get(id);
    if (c?.input) c.input.textContent = text;
  }

  /** Reproductor de la última grabación. `url` null lo oculta. */
  setPreview(id, url) {
    const c = this.controls.get(id);
    if (!c?.out) return;
    if (url) c.out.setAttribute('src', url);
    else { c.out.removeAttribute('src'); c.out.load?.(); }
    this.refresh(this.settings);
  }

  setNote(id, text) {
    const c = this.controls.get(id);
    if (c?.out) c.out.textContent = text;
  }
}
