// Ajustes del usuario. Se guardan en localStorage para no tener que recalibrar cada vez.

export const DEFAULTS = {
  // Instrumento
  instrument: 'drums',   // 'drums' | 'bass'
  // Bajo
  bassModel: 'jazz',     // ver MODELS en bass/bass.js
  bassTech: 'dedos',     // dedos | pua | apagado | slap
  bassStrings: 4,        // 4 | 5 | 6
  bassTuning: 'standard',
  bassHand: 'right',     // 'right' = diestro (mástil con la izquierda) | 'left' = zurdo
  bassFrets: 12,         // trastes visibles/tocables
  bassPress: 'curl',     // 'curl' = pisa el dedo doblado sobre el mástil | 'over' = basta con ponerlo encima
  bassFingers: 'imrp',   // dedos que puntean: 'im' | 'imr' | 'imrp' (cuatro, sin pulgar) | 'all' los cinco
  bassSens: 1.2,
  bassPalmComp: 0.7,     // 0..1: cuánto se descuenta el movimiento de toda la mano al medir la pulsación (1 = solo cuentan los dedos)
  bassFollow: 'body',    // 'body' = el bajo sigue tu cuerpo (hombros) | 'fixed' = queda fijo en pantalla
  bassPosX: 0.82,        // posición del puente (0..1 del ancho)
  bassPosY: 0.68,        // posición del puente (0..1 del alto)
  bassAngle: 28,         // inclinación del mástil en grados
  bassSize: 0.62,        // largo del mástil (en alturas de imagen)
  bassGap: 0.055,        // separación entre cuerdas en la cejuela (en alturas de imagen)
  bassShowHands: true,   // dibujar el esqueleto de las manos
  // Qué se detecta
  source: 'pose',        // 'pose' (muñecas) | 'stick' (baquetas por color)
  // Baquetas (color)
  stickPicked: false,    // true cuando el usuario ya eligió el color con un clic
  stickHue: 120,         // 0..360
  stickHueTol: 22,       // tolerancia de tono
  stickSatMin: 0.45,     // saturación mínima 0..1
  stickValMin: 0.35,     // brillo mínimo 0..1
  stickMinArea: 3,       // píxeles mínimos (en la imagen reducida de 320x240)
  stickPoint: 'tip',     // 'tip' (extremo más fino) | 'bottom' (punto más bajo) | 'center'
  showMask: true,        // dibuja en amarillo lo que se detecta como color de baqueta
  // Detección del golpe
  sensitivity: 1,        // multiplica la sensibilidad (más alto = dispara con golpes más suaves)
  decel: 0.35,           // fracción del pico de velocidad a la que se dispara (más alto = más temprano)
  lookaheadMs: 0,        // anticipación: dispara antes de que la mano termine de frenar
  refractoryMs: 90,      // tiempo mínimo entre golpes del mismo punto
  displayDelayMs: 0,     // retrasa la IMAGEN (no el sonido) para que coincida con el sonido
  // Suavizado (One Euro)
  smoothMin: 1.2,        // más bajo = más suave en reposo
  smoothBeta: 8,         // más alto = menos retraso al moverse rápido
  // Audio
  volume: 0.9,
  audioDelayMs: 0,
  // Diagnóstico
  showStats: true,       // fps y retraso en vivo sobre el video
  // Batería (piezas)
  kitOn: true,           // false = todo suena como caja
  kitShow: true,         // dibuja las piezas sobre el video
  kitEdit: false,        // arrastrar las piezas con el mouse
  kitStrict: false,      // solo suenan los golpes dentro de una pieza
  kitZones: null,        // posiciones guardadas (null = las de fábrica)
  // Pies
  useFeet: false,        // tobillos: derecho = bombo, izquierdo = pedal de hi-hat
  footSensitivity: 1,
  // Pantalla
  panelHidden: false,
  // Calibración con micrófono
  calAutoApply: true,    // aplicar el resultado de la calibración a la anticipación
  // Cámara
  camRes: '640x480',
  camFps: 60,
  expMode: 'auto',       // 'auto' | 'manual' (si la cámara lo permite)
  expTime: null,         // en unidades de 100 µs (como lo reporta el navegador)
  iso: null,
};

const KEY = 'drum-air-settings-v3';

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* sin almacenamiento disponible: no pasa nada */
  }
}
