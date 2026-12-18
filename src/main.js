import { openCamera, stopCamera, applyCameraControls, onFrame, probeCameraModes } from './camera/camera.js';
import { PoseSource } from './tracking/PoseSource.js';
import { ColorStickSource } from './tracking/ColorStickSource.js';
import { HitDetector, DEFAULTS as DET } from './detection/HitDetector.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { Overlay } from './ui/Overlay.js';
import { Panel } from './ui/Panel.js';
import { FrameQueue } from './ui/FrameQueue.js';
import { RollingStats } from './ui/RollingStats.js';
import { Recorder } from './audio/Recorder.js';
import { PIECE_INFO, R_MIN, R_MAX, sanitizeZones, zoneAt, routeHit, footOverrides, pieceVelocity } from './kit/kit.js';
import { MicMeter } from './calibration/MicMeter.js';
import { OnsetDetector, matchOnsets, summarize, recommend } from './calibration/calibration.js';
import { DEFAULTS, loadSettings, saveSettings } from './config/settings.js';
import { HandSource } from './tracking/HandSource.js';
import { BassEngine } from './audio/BassEngine.js';
import { BassTracker } from './bass/BassTracker.js';
import { BodyFollow } from './bass/BodyFollow.js';
import { BassOverlay } from './ui/BassOverlay.js';
import { resolveType, noteName, stringNotes } from './bass/bass.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const stage = $('stage');
const canvas = $('overlay');
const msg = $('msg');
const startBtn = $('start');
const setMsg = (t) => { msg.textContent = t; };

const settings = loadSettings();
const pose = new PoseSource({ ids: ['wristL', 'wristR'] });
const stick = new ColorStickSource();
const sources = { pose, stick };
const ready = new Set();       // fuentes ya inicializadas
let active = sources[settings.source] || pose;

const detector = new HitDetector();
const audio = new AudioEngine();
const overlay = new Overlay(canvas);
const hands = new HandSource();            // manos y dedos (instrumento bajo)
const bassEngine = new BassEngine(audio);
const bassTracker = new BassTracker();
const bassView = new BassOverlay();
const bodyFollow = new BodyFollow();
let lastBodyT = -1e9;
const followBody = () => isBass() && settings.bassFollow === 'body' && ready.has('pose');
const isBass = () => settings.instrument === 'bass';
const view = $('view');             // imagen retrasada (solo se ve si "Retardo de la imagen" > 0)
const viewCtx = view.getContext('2d');
const queue = new FrameQueue();     // frames procesados esperando a mostrarse
const pool = [];                    // lienzos reciclables para los frames retrasados
let current = null;                 // frame que se está mostrando ahora
const release = (slot) => {
  if (slot.canvas && pool.length < 80) pool.push(slot.canvas);
  slot.canvas = null;
};

// Mediciones en vivo y registro de diagnóstico
const statsInterval = new RollingStats(120); // ms entre frames procesados (= entre frames de la cámara)
const statsProc = new RollingStats(120);     // ms de proceso por frame
const statsLag = new RollingStats(120);      // ms desde la captura hasta que la app tiene el frame
let camInfo = {};
const rec = { on: false, t0: 0, frames: [], hits: [] };
const cal = { on: false, detections: [], last: null }; // calibración con micrófono
let zones = sanitizeZones(settings.kitZones); // piezas de la batería (se comparten con el overlay)
let zonesSrc = settings.kitZones;

let started = false;
let track = null;
let stopLoop = null;

// ---------------------------------------------------------------- ajustes -> componentes
function applyAll() {
  const s = settings;
  const c = detector.config;
  c.minSpeed = DET.minSpeed / s.sensitivity;
  c.maxSpeed = DET.maxSpeed / s.sensitivity;
  c.decelRatio = s.decel;
  c.lookaheadMs = s.lookaheadMs;
  c.refractoryMs = s.refractoryMs;

  const smoothing = { minCutoff: s.smoothMin, beta: s.smoothBeta };
  pose.setSmoothing(smoothing);
  stick.setSmoothing(smoothing);
  stick.setParams({
    hue: s.stickHue, hueTol: s.stickHueTol, satMin: s.stickSatMin,
    valMin: s.stickValMin, minArea: s.stickMinArea, point: s.stickPoint,
  });

  // Pies: los tobillos se piden a MediaPipe aunque la fuente de golpes sean las baquetas.
  const feet = ['ankleL', 'ankleR'];
  const hands = ['wristL', 'wristR'];
  pose.setIds(active === pose ? (s.useFeet ? [...hands, ...feet] : hands) : (s.useFeet ? feet : []));
  detector.overrides = s.useFeet ? footOverrides(s.footSensitivity) : {};

  if (s.kitZones !== zonesSrc) {
    zones = sanitizeZones(s.kitZones);
    zonesSrc = s.kitZones;
  }
  const isEditing = s.instrument === 'drums' && s.kitOn && s.kitEdit;
  overlay.setKit({ zones, show: s.instrument === 'drums' && s.kitOn && s.kitShow, edit: isEditing });
  stage.classList.toggle('edit', isEditing);

  overlay.setMaskHue(s.stickHue);
  view.hidden = !(s.displayDelayMs > 0);
  audio.setVolume(s.volume);
  audio.delayMs = s.audioDelayMs;
}

function hint() {
  if (isBass()) {
    setMsg('Bajo: apoya los dedos de la mano del mástil (' + (settings.bassHand === 'left' ? 'derecha' : 'izquierda') + ') sobre una cuerda y un traste para pisarla; con la otra mueve los dedos a través de las cuerdas para tocarlas.');
    stage.classList.remove('pick');
    return;
  }
  if (settings.source === 'stick') {
    setMsg(settings.stickPicked
      ? 'Baquetas: golpea hacia abajo. Si no las ve, ajusta el color en el panel o vuelve a hacer clic sobre la punta.'
      : 'Haz clic sobre la punta de tu baqueta en el video para elegir su color.');
  } else {
    setMsg(settings.kitOn
      ? 'Golpea el aire hacia abajo: la pieza que suena depende de dónde golpees (arrastra las piezas desde el panel si quedan incómodas).'
      : 'Golpea el aire hacia abajo con cualquiera de las dos manos.');
  }
  stage.classList.toggle('pick', settings.source === 'stick');
}

async function ensureAudio() {
  if (!audio.ctx) {
    await audio.start();
    applyAll();
  }
  $('lat').textContent = audio.latencyMs.toFixed(0) + ' ms';
  $('snd').textContent = audio.samplesSummary;
}

function bassNoteText() {
  const r = resolveType(settings.bassModel, settings.bassTech);
  let t = r.model.real
    ? `Muestras reales: ${r.model.nearest}.`
    : `No hay muestras libres de este modelo: suena como ${r.model.nearest} (tono aproximado, no es ese bajo).`;
  if (!r.exact) t += ` Esa técnica no existe para este bajo: uso "${r.tech}".`;
  return t;
}

async function ensureHands() {
  if (ready.has('hands')) return;
  setMsg('Cargando el modelo de manos (la primera vez tarda unos segundos)…');
  await hands.init();
  ready.add('hands');
}

async function ensureBass() {
  await ensureAudio();
  const r = resolveType(settings.bassModel, settings.bassTech);
  setMsg(`Cargando el sonido del bajo (${r.model.name})…`);
  const ok = await bassEngine.use(r.typeId, (p) => setMsg(`Cargando el sonido del bajo… ${Math.round(p * 100)} %`));
  $('snd').textContent = ok ? `bajo: muestras reales (${r.typeId})` : 'bajo: sintetizado (no cargaron las muestras)';
  panel.setNote('bassModelNote', bassNoteText());
  hint();
}

async function switchInstrument() {
  bassTracker.reset();
  detector.tracks.clear();
  applyAll();
  panel.refresh(settings);
  if (!started) {
    hint();
    return;
  }
  try {
    if (isBass()) {
      await ensureHands();
      await ensureBass();
      if (settings.bassFollow === 'body') await ensurePose().catch((e) => setMsg('No pude cargar el seguimiento del cuerpo; el bajo queda fijo: ' + (e.message || e)));
    } else if (!ready.has(settings.source)) {
      setMsg('Cargando…');
      await active.init();
      ready.add(settings.source);
    }
    hint();
  } catch (e) {
    console.error(e);
    setMsg('Error al cambiar de instrumento: ' + (e.message || e));
  }
}

function bassCfg() {
  const aspect = overlay.canvas.width / overlay.canvas.height;
  const cfg = {
    count: settings.bassStrings, tuning: settings.bassTuning, frets: settings.bassFrets,
    lefty: settings.bassHand === 'left', press: settings.bassPress, fingers: settings.bassFingers,
    sens: settings.bassSens, palmComp: settings.bassPalmComp,
    gap: settings.bassGap, size: settings.bassSize, angle: settings.bassAngle, bx: settings.bassPosX, by: settings.bassPosY,
    aspect,
    smoothing: { minCutoff: settings.smoothMin, beta: settings.smoothBeta },
  };
  if (followBody()) {
    const o = bodyFollow.layout({ bx: cfg.bx, by: cfg.by, size: cfg.size, angle: cfg.angle }, aspect, cfg.lefty);
    if (o) Object.assign(cfg, o);
  }
  return cfg;
}

// Un frame del bajo: detecta las manos, las convierte en notas y las toca.
function bassStep(t) {
  // el cuerpo se mueve despacio: basta mirarlo unas 8 veces por segundo
  if (followBody() && t - lastBodyT > 120) {
    lastBodyT = t;
    try { bodyFollow.update(pose.landmarks(video, t), t, overlay.canvas.width / overlay.canvas.height); } catch { /* sin cuerpo este frame */ }
  }
  const seen = hands.detect(video, t);
  const out = bassTracker.update(seen, t, bassCfg());
  out.handsN = seen.length;
  for (const e of out.events) {
    bassEngine.play(e);
    const text = `${noteName(e.midi)}  ·  cuerda ${e.string + 1}, ${e.fret ? 'traste ' + e.fret : 'al aire'}`;
    bassView.pluck(e.string, e.velocity, text, t + settings.displayDelayMs);
    $('piece').textContent = text;
    $('hits').textContent = ++hitCount;
    $('vel').textContent = Math.round(e.velocity * 127);
    if (rec.on) rec.hits.push([+(t - rec.t0).toFixed(1), +e.velocity.toFixed(3), e.id, noteName(e.midi)]);
  }
  return out;
}

async function switchSource(name) {
  const next = sources[name];
  if (!next) return;
  if (!started) {
    active = next;
    applyAll();
    hint();
    return;
  }
  try {
    if (!ready.has(name)) {
      setMsg('Cargando…');
      await next.init();
      ready.add(name);
    }
    active = next;
    detector.tracks.clear();
    applyAll();
    hint();
  } catch (e) {
    console.error(e);
    setMsg('Error al cambiar de fuente: ' + (e.message || e));
  }
}

// ---------------------------------------------------------------- cámara
let lastPresented = null;
let presented = null;

async function startCamera() {
  stopLoop?.();
  stopLoop = null;
  const [w, h] = settings.camRes.split('x').map(Number);
  const cam = await openCamera(video, { width: w, height: h, fps: settings.camFps });
  track = cam.track;
  camInfo = {
    label: track.label,
    width: cam.width,
    height: cam.height,
    requestedFps: settings.camFps,
    driverFps: cam.fps ?? null,
    manualExposureAvailable: !!cam.caps.exposureTime,
  };
  stage.style.aspectRatio = `${cam.width} / ${cam.height}`;
  document.documentElement.style.setProperty('--ar', String(cam.width / cam.height));
  overlay.resize(cam.width, cam.height);
  view.width = cam.width;
  view.height = cam.height;
  queue.clear();
  pool.length = 0;
  current = null;
  panel.setCaps(cam.caps);
  if (settings.expMode === 'manual') await applyCameraControls(track, settings);
  panel.setNote(
    'camNote',
    `El driver entrega ${cam.width}×${cam.height} a ${cam.fps ? Math.round(cam.fps) : '?'} fps. ` +
      (cam.caps.exposureTime
        ? 'Esta cámara admite exposición manual.'
        : 'Esta cámara no expone controles de exposición al navegador.'),
  );
  presented = lastPresented = null;
  stopLoop = onFrame(video, tick);
}

// ---------------------------------------------------------------- bucle por frame
let lastT = 0;
let frames = 0;
let fpsT0 = performance.now();
let hudT = 0;
let procMs = 0;
let camLag = null;
let hitCount = 0;

function tick(_now, meta) {
  if (!started) return;
  const t = performance.now();
  if (t <= lastT) return; // MediaPipe exige timestamps estrictamente crecientes
  const interval = lastT ? t - lastT : 0;
  lastT = t;

  let points = [];
  let bassFrame = null;
  if (isBass()) {
    if (ready.has('hands')) bassFrame = bassStep(t);
  } else if (ready.has(settings.source)) { // al volver de otro instrumento, el modelo puede estar aún cargando
    points = active.detect(video, t);
    if (settings.useFeet && active !== pose && ready.has('pose')) points = points.concat(pose.detect(video, t));
  }
  const procNow = performance.now() - t;
  procMs = procMs * 0.9 + procNow * 0.1;
  if (interval > 0 && interval < 500) statsInterval.push(interval);
  statsProc.push(procNow);

  let lagNow = null;
  if (meta) {
    if (meta.presentedFrames != null) presented = meta.presentedFrames;
    if (meta.captureTime) {
      const lag = performance.now() - meta.captureTime;
      if (lag >= 0 && lag < 1000) {
        camLag = camLag == null ? lag : camLag * 0.9 + lag * 0.1;
        lagNow = lag;
        statsLag.push(lag);
      }
    }
  }

  const hits = isBass() ? [] : detector.update(points);
  for (const h of hits) {
    const route = routeHit(h, {
      kitOn: settings.kitOn, zones, strict: settings.kitStrict,
      aspect: overlay.canvas.width / overlay.canvas.height,
    });
    if (route) {
      audio.play(route.piece, pieceVelocity(route.piece, h.velocity));
      $('piece').textContent = PIECE_INFO[route.piece].label;
      if (route.zoneId) overlay.lightZone(route.zoneId, h.t + settings.displayDelayMs);
    }
    overlay.flash(h, h.t + settings.displayDelayMs); // el destello sigue a la imagen, no al sonido
    hitCount++;
    if (cal.on) cal.detections.push(performance.now());
    if (rec.on) rec.hits.push([+(t - rec.t0).toFixed(1), +h.velocity.toFixed(3), h.id, route ? route.piece : null]);
    $('hits').textContent = hitCount;
    $('vel').textContent = Math.round(h.velocity * 127);
    if (lagNow != null) {
      $('total').textContent = `${Math.round(lagNow + audio.latencyMs + settings.audioDelayMs)} ms`;
    }
  }

  // El dibujo ya no ocurre aquí: cada frame se guarda y render() lo muestra a su hora
  // (ahora mismo, o con el retardo de imagen elegido).
  const showMask = active === stick && settings.showMask;
  const mi = showMask ? stick.maskInfo : null;
  const slot = {
    t,
    points,
    bass: bassFrame,
    maskInfo: mi ? { mask: mi.mask.slice(), w: mi.w, h: mi.h } : null,
    canvas: null,
  };
  if (settings.displayDelayMs > 0) {
    slot.canvas = pool.pop() || document.createElement('canvas');
    if (slot.canvas.width !== view.width) slot.canvas.width = view.width;
    if (slot.canvas.height !== view.height) slot.canvas.height = view.height;
    slot.canvas.getContext('2d').drawImage(video, 0, 0, view.width, view.height);
  }
  for (const dropped of queue.push(slot)) release(dropped);

  if (rec.on) {
    rec.frames.push([
      +(t - rec.t0).toFixed(1),
      +interval.toFixed(2),
      +procNow.toFixed(2),
      lagNow != null ? +lagNow.toFixed(1) : null,
    ]);
  }

  frames++;
  const now = performance.now();
  if (now - hudT >= 250) {
    hudT = now;
    $('proc').textContent = procMs.toFixed(1) + ' ms';
    $('camlag').textContent = camLag != null ? Math.round(camLag) + ' ms' : 'n/d';
    const feetN = points.filter((q) => q.id.startsWith('ankle')).length;
    const handsN = points.length - feetN;
    const feetTxt = settings.useFeet ? ` · ${feetN} de 2 pies` : '';
    if (isBass()) {
      $('pts').textContent = bassFrame
        ? `${bassFrame.handsN} de 2 manos · trastes ${bassFrame.stringFrets.join('/')}${bassFrame.fretVisible ? '' : ' (mano del mástil no visible)'}`
        : 'cargando…';
    } else $('pts').textContent = (active === stick ? `${handsN} de 2 baquetas · ${stick.maskCount} px de color` : `${handsN} de 2 manos`) + feetTxt;
  }
  if (now - fpsT0 >= 1000) {
    const dt = now - fpsT0;
    $('fps').textContent = Math.round((frames * 1000) / dt);
    if (presented != null && lastPresented != null) {
      $('camfps').textContent = Math.round(((presented - lastPresented) * 1000) / dt);
    } else if (presented == null) {
      $('camfps').textContent = 'n/d';
    }
    lastPresented = presented;
    frames = 0;
    fpsT0 = now;
  }
}

// ---------------------------------------------------------------- dibujo (con retardo opcional)
function render() {
  requestAnimationFrame(render);
  const picked = queue.pick(performance.now() - settings.displayDelayMs);
  if (picked) {
    for (const dropped of picked.dropped) release(dropped);
    current = picked.item;
  }
  if (!current) return;
  if (settings.displayDelayMs > 0 && current.canvas) {
    viewCtx.drawImage(current.canvas, 0, 0, view.width, view.height);
  }
  overlay.draw(current.points, current.maskInfo);
  if (isBass() && current.bass) {
    bassView.draw(overlay.g, overlay.canvas.width, overlay.canvas.height, {
      ...current.bass, frets: settings.bassFrets, showHands: settings.bassShowHands,
    });
  }
  drawLiveStats();
}

function drawLiveStats() {
  if (!settings.showStats || clean || statsInterval.count < 3) return;
  overlay.drawStats({
    fps: 1000 / statsInterval.mean(12),
    procMs: statsProc.mean(12),
    lagMs: statsLag.count ? statsLag.mean(12) : null,
    intervals: statsInterval.values(),
  });
}

// ---------------------------------------------------------------- registro de latencia (10 s)
function startRecording() {
  if (!started) {
    setMsg('Pulsa "Iniciar cámara y audio" primero.');
    return;
  }
  if (rec.on) return;
  rec.on = true;
  rec.t0 = performance.now();
  rec.frames = [];
  rec.hits = [];
  setMsg('Grabando 10 s… toca como lo harías normalmente.');
  setTimeout(finishRecording, 10000);
}

function finishRecording() {
  rec.on = false;
  const iv = rec.frames.map((f) => f[1]).filter((v) => v > 0).sort((a, b) => a - b);
  const q = (p) => (iv.length ? iv[Math.min(iv.length - 1, Math.floor(p * iv.length))] : null);
  const lags = rec.frames.map((f) => f[3]).filter((v) => v != null).sort((a, b) => a - b);
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const data = {
    app: 'drum-air',
    savedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    settings,
    camera: camInfo,
    audio: { outputLatencyMs: audio.latencyMs, usingSamples: audio.usingSamples },
    lastMicCalibration: cal.last,
    summary: {
      frames: rec.frames.length,
      hits: rec.hits.length,
      fpsMean: iv.length ? 1000 / mean(iv) : null,
      intervalMs: { mean: mean(iv), p50: q(0.5), p95: q(0.95), max: iv.length ? iv[iv.length - 1] : null },
      procMsMean: mean(rec.frames.map((f) => f[2])),
      cameraToAppLagMs: { mean: mean(lags), p95: lags.length ? lags[Math.floor(0.95 * lags.length)] : null },
    },
    framesFormat: '[tMs, intervalMs, procMs, cameraToAppLagMs]',
    frames: rec.frames,
    hitsFormat: '[tMs, velocity0to1, id, piece]',
    hits: rec.hits,
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'drum-air-latencia.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  setMsg('Registro guardado como drum-air-latencia.json (en tu carpeta de Descargas). Adjúntalo en el chat para analizarlo.');
}


// ---------------------------------------------------------------- calibración con micrófono
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CAL_TARGET = 10;      // golpes emparejados que se buscan
const CAL_MAX_MS = 30000;   // tiempo máximo de la prueba

async function calibrate() {
  if (!started) {
    setMsg('Pulsa "Iniciar cámara y audio" primero.');
    return;
  }
  if (cal.on) return;
  cal.on = true;
  cal.detections = [];
  const onsets = [];
  const od = new OnsetDetector();
  const mic = new MicMeter(audio.ctx);
  const note = (t) => panel.setNote('calNote', t);
  audio.muted = true; // que el micrófono no oiga el sonido de la propia app
  try {
    note('Pidiendo permiso del micrófono…');
    await mic.start((t, peak) => {
      const o = od.push(t, peak);
      if (o != null) onsets.push(o);
    });
    setMsg('Calibrando: silencio un momento…');
    note('Midiendo el ruido de fondo (1 s). No golpees todavía.');

    const t0 = performance.now();
    let tFloorEnd = null;
    while (performance.now() - t0 < CAL_MAX_MS) {
      await sleep(150);
      if (od.inFloor) continue;
      tFloorEnd ??= performance.now();
      const matched = matchOnsets(cal.detections, onsets).length;
      let extra = '';
      if (performance.now() - tFloorEnd > 8000) {
        if (onsets.length === 0) extra = ' · No oigo golpes: golpea más fuerte, más cerca del micrófono o sobre algo duro.';
        else if (cal.detections.length === 0) extra = ' · Oigo golpes pero la app no detecta ninguno: revisa que vea tus baquetas/manos.';
      }
      const msgTxt = `Golpea la mesa con la baqueta, un golpe por segundo: ${Math.min(matched, CAL_TARGET)}/${CAL_TARGET}`;
      setMsg(msgTxt);
      note(`${msgTxt} (oídos ${onsets.length}, detectados ${cal.detections.length})${extra}`);
      if (matched >= CAL_TARGET) break;
    }

    const offsets = matchOnsets(cal.detections, onsets);
    const sum = summarize(offsets);
    if (!sum || sum.n < 5) {
      const why = `Solo pude emparejar ${sum ? sum.n : 0} golpes (oídos ${onsets.length}, detectados ${cal.detections.length}). Necesito al menos 5. Inténtalo de nuevo golpeando algo duro, con pausas de ~1 s.`;
      setMsg(why);
      note(why);
      return;
    }

    const rec2 = recommend({ medianMs: sum.median, stdMs: sum.std, lookaheadMs: settings.lookaheadMs });
    const before = settings.lookaheadMs;
    const apply = settings.calAutoApply && rec2.changed;
    if (apply) {
      settings.lookaheadMs = rec2.lookaheadMs;
      saveSettings(settings);
      applyAll();
      panel.refresh(settings);
    }
    cal.last = {
      at: new Date().toISOString(),
      micInputLatencyMs: mic.inputLatencyMs,
      mic: mic.deviceLabel,
      pairs: sum.n,
      dropped: sum.dropped,
      medianMs: +sum.median.toFixed(1),
      stdMs: +sum.std.toFixed(1),
      minMs: +sum.min.toFixed(1),
      maxMs: +sum.max.toFixed(1),
      lookaheadBefore: before,
      lookaheadAfter: settings.lookaheadMs,
      status: rec2.status,
      applied: apply,
    };

    const lat = `${Math.round(sum.median)} ms (±${Math.round(sum.std)}, con ${sum.n} golpes)`;
    let verdict;
    if (rec2.status === 'ok' && !rec2.changed) {
      verdict = Math.abs(sum.median) <= 15
        ? 'Ya está dentro de ±15 ms: no cambio nada.'
        : 'La anticipación no puede bajar más ese retraso sin disparar golpes falsos.';
    } else if (!rec2.changed && rec2.status === 'limit') {
      verdict = `La anticipación ya está en su máximo (${before} ms). El resto es latencia física de la cámara: más luz, exposición manual o 60 fps reales ayudan.`;
    } else if (apply) {
      verdict = `Anticipación: ${before} → ${rec2.lookaheadMs} ms. Vuelve a calibrar para comprobar cuánto bajó.`;
    } else {
      verdict = `Sugerencia: anticipación ${before} → ${rec2.lookaheadMs} ms (no aplicada porque la casilla está desmarcada).`;
    }
    if (rec2.noisy) verdict += ' Las medidas salieron muy dispersas: repite con golpes más parejos.';
    const full = `Latencia entre el golpe real y la detección: ${lat}. ${verdict} (Precisión aprox. ±20 ms: el micrófono también tiene su propio retraso.)`;
    setMsg(full);
    note(full);
  } catch (e) {
    console.error(e);
    const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
    const m = denied
      ? 'No tengo permiso para usar el micrófono. Permítelo en el candado de la barra de direcciones y vuelve a intentarlo.'
      : e?.name === 'NotFoundError' ? 'No encuentro ningún micrófono.' : 'Error en la calibración: ' + (e.message || e);
    setMsg(m);
    note(m);
  } finally {
    mic.stop();
    audio.muted = false;
    cal.on = false;
  }
}

// ---------------------------------------------------------------- panel
const panel = new Panel($('panel'), {
  settings,
  onChange(key, value) {
    settings[key] = value;
    saveSettings(settings);
    applyAll();
    if (key === 'source') switchSource(value);
    if (key === 'instrument') switchInstrument();
    if (['bassModel', 'bassTech'].includes(key)) {
      panel.setNote('bassModelNote', bassNoteText());
      if (started) ensureBass().catch((e) => setMsg('No pude cargar el sonido del bajo: ' + (e.message || e)));
    }
    if (['bassHand', 'bassStrings', 'bassTuning'].includes(key)) bassTracker.reset();
    if (key === 'bassFollow') {
      bassTracker.reset();
      if (value === 'body' && started) ensurePose().catch((e) => setMsg('No pude cargar el seguimiento del cuerpo: ' + (e.message || e)));
    }
    if (key === 'useFeet' && value && started) {
      ensurePose().catch((e) => setMsg('No pude cargar el modelo de pose para los pies: ' + (e.message || e)));
    }
    if (['source', 'expMode', 'kitOn', 'useFeet', 'instrument'].includes(key)) panel.refresh(settings);
    if (key === 'kitOn') hint();
    if (key === 'showStats') syncBar();
    if (['expMode', 'expTime', 'iso'].includes(key) && track) {
      applyCameraControls(track, settings).then((ok) => {
        panel.setNote('camNote', ok ? '' : 'Tu cámara no aceptó ese valor de exposición.');
      });
    }
  },
  actions: {
    async testSound() {
      await ensureAudio();
      if (isBass()) await testBass();
      else audio.snare(0.8);
    },
    pickCountdown() {
      pickWithCountdown();
    },
    recordLog() {
      startRecording();
    },
    calibrate() {
      calibrate();
    },
    recToggle() {
      toggleRecording();
    },
    probeCamera() {
      probeCamera();
    },
    kitReset() {
      settings.kitZones = null;
      saveSettings(settings);
      applyAll();
      setMsg('Piezas en su posición de fábrica.');
    },
    async applyCamera() {
      if (!started) {
        setMsg('Pulsa "Iniciar cámara y audio" primero; luego puedes reiniciar la cámara con estos valores.');
        return;
      }
      try {
        setMsg('Reiniciando cámara…');
        await startCamera();
        hint();
      } catch (e) {
        console.error(e);
        setMsg('Error de cámara: ' + (e.message || e));
      }
    },
    reset() {
      Object.assign(settings, DEFAULTS);
      saveSettings(settings);
      applyAll();
      applyPanelVisibility();
      syncBar();
      panel.refresh(settings);
      switchSource(settings.source);
      if (track) applyCameraControls(track, { expMode: 'auto' });
    },
  },
});

applyAll();
hint();
panel.setNote('bassModelNote', bassNoteText());
window.__drumAir = { settings, bassEngine, bassTracker, bodyFollow, hands, audio }; // para las pruebas automáticas

// ---------------------------------------------------------------- arranque y eventos
startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  try {
    setMsg('Iniciando audio…');
    await ensureAudio();

    setMsg('Abriendo cámara…');
    await startCamera();

    if (isBass()) {
      await ensureHands();
      await ensureBass();
      if (settings.bassFollow === 'body') await ensurePose().catch((e) => setMsg('No pude cargar el seguimiento del cuerpo; el bajo queda fijo: ' + (e.message || e)));
    } else if (!ready.has(settings.source)) {
      setMsg(settings.source === 'pose'
        ? 'Cargando modelo de pose (la primera vez tarda unos segundos)…'
        : 'Preparando…');
      await active.init();
      ready.add(settings.source);
    }
    if (!isBass() && settings.useFeet && !ready.has('pose')) await ensurePose();
    started = true;
    requestAnimationFrame(render);
    hint();
  } catch (e) {
    console.error(e);
    setMsg('Error: ' + (e.message || e));
    startBtn.disabled = false;
  }
});

// Aplica un color elegido (de un clic o de la cuenta atrás) a los ajustes de las baquetas.
async function testBass() {
  if (!bassEngine.ready) await ensureBass();
  const notes = stringNotes(settings.bassStrings, settings.bassTuning);
  notes.forEach((m, i) => setTimeout(() => bassEngine.play({ string: i, midi: m, velocity: 0.8 }), i * 380));
}

function applyPick(c) {
  if (!c) return;
  settings.stickPicked = true;
  settings.stickHue = Math.round(c.hue);
  settings.stickSatMin = Math.round(Math.min(0.75, Math.max(0.2, c.sat * 0.6)) * 20) / 20;
  settings.stickValMin = Math.round(Math.min(0.7, Math.max(0.15, c.val * 0.55)) * 20) / 20;
  saveSettings(settings);
  applyAll();
  panel.refresh(settings);
  detector.tracks.clear();
  setMsg(c.sat < 0.25
    ? 'Ese punto casi no tiene color (gris/blanco/madera clara). Ponle cinta o un sticker fluorescente a la punta y vuelve a elegir.'
    : `Color elegido (tono ${settings.stickHue}°). Si no detecta bien, ajusta la tolerancia en el panel.`);
}

// Clic sobre el video = elegir el color de la punta de la baqueta.
stage.addEventListener('click', (e) => {
  if (!started || settings.source !== 'stick' || picking || (settings.kitOn && settings.kitEdit)) return;
  const r = canvas.getBoundingClientRect();
  const xScreen = (e.clientX - r.left) / r.width;
  const yScreen = (e.clientY - r.top) / r.height;
  applyPick(stick.pickColor(video, 1 - xScreen, yScreen, 5)); // el video se ve en espejo
});

// Cuenta atrás: así puedes sostener las baquetas con las dos manos en vez de usar el mouse.
let picking = false;
async function pickWithCountdown() {
  if (!started) {
    setMsg('Pulsa "Iniciar cámara y audio" primero.');
    return;
  }
  if (settings.source !== 'stick') {
    setMsg('Cambia la fuente a "Baquetas (por color)".');
    return;
  }
  if (picking) return;
  picking = true;
  for (let n = 3; n > 0; n--) {
    overlay.setGuide({ half: 0.07, label: String(n) });
    setMsg(`Pon la punta de la baqueta dentro del recuadro y no la muevas… ${n}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  overlay.setGuide(null);
  applyPick(stick.pickColor(video, 0.5, 0.5, 14));
  picking = false;
}


// Los pies necesitan el modelo de pose aunque se golpee con baquetas.
async function ensurePose() {
  if (ready.has('pose')) return;
  setMsg('Cargando el modelo de pose (la primera vez tarda unos segundos)…');
  await pose.init();
  ready.add('pose');
  applyAll();
  hint();
}

// ---------------------------------------------------------------- mover las piezas del kit con el mouse
let drag = null;
const pointerPos = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, aspect: r.width / r.height };
};
const editing = () => settings.kitOn && settings.kitEdit;
const saveZones = () => {
  settings.kitZones = zones;
  zonesSrc = zones;
  saveSettings(settings);
};

canvas.addEventListener('pointerdown', (e) => {
  if (!editing()) return;
  const { x, y, aspect } = pointerPos(e);
  const z = zoneAt(zones, x, y, aspect, 1);
  if (!z) return;
  drag = { z, dx: z.x - x, dy: z.y - y };
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
  ensureAudio().then(() => audio.play(z.piece, 0.7)); // clic = oír cómo suena esa pieza
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const { x, y } = pointerPos(e);
  drag.z.x = Math.min(1, Math.max(0, x + drag.dx));
  drag.z.y = Math.min(1, Math.max(0, y + drag.dy));
});
const endDrag = () => {
  if (!drag) return;
  drag = null;
  saveZones();
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  if (!editing()) return;
  const { x, y, aspect } = pointerPos(e);
  const z = zoneAt(zones, x, y, aspect, 1.3);
  if (!z) return;
  e.preventDefault();
  z.r = Math.min(R_MAX, Math.max(R_MIN, z.r * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
  saveZones();
}, { passive: false });


// ---------------------------------------------------------------- buscar el máximo de FPS de la cámara
let probing = false;

async function probeCamera() {
  if (probing) return;
  probing = true;
  const wasStarted = started;
  const note = (t) => {
    setMsg(t);
    panel.setNote('camNote', t);
  };
  try {
    // La cámara principal se libera: en Windows una cámara no se puede abrir dos veces a la vez.
    stopLoop?.();
    stopLoop = null;
    stopCamera(video);
    track = null;
    note('Buscando el modo de cámara más rápido… (≈ 8 s, no cierres la pestaña)');
    const { results, best, exposure } = await probeCameraModes({ onProgress: note });

    const lines = results.map((r) => `${r.width}×${r.height}: ${r.fps ? Math.round(r.fps) + ' fps' : 'no disponible'}`);
    if (!best) {
      note('No pude medir fps en ninguna resolución (' + lines.join(' · ') + '). Revisa que la cámara no la use otra app.');
      return;
    }

    const resKey = `${best.width}x${best.height}`;
    settings.camRes = ['320x240', '640x480', '1280x720'].includes(resKey) ? resKey : '640x480';
    let fps = best.fps;
    const usedExposure = !!(exposure && exposure.improved);
    if (usedExposure) {
      settings.expMode = 'manual';
      settings.expTime = exposure.expTime;
      fps = exposure.fps;
    }
    settings.camFps = fps >= 100 ? 120 : fps >= 75 ? 90 : fps >= 45 ? 60 : 30;
    saveSettings(settings);
    panel.refresh(settings);

    let text = `Medido: ${lines.join(' · ')}. Elegido: ${best.width}×${best.height} a ~${Math.round(fps)} fps.`;
    if (usedExposure) {
      text += ` Con exposición manual de ${(exposure.expTime / 10).toFixed(1)} ms subió de ${Math.round(best.fps)} a ${Math.round(exposure.fps)} fps (la imagen queda más oscura; si te molesta, vuelve a "Exposición: Automática").`;
    } else if (best.fps < 45) {
      text += exposure
        ? ` La exposición manual no cambió nada: esta cámara/driver está limitada a ~${Math.round(best.fps)} fps en el navegador.`
        : ' Esta cámara no ofrece exposición manual al navegador; con más luz en la habitación a veces sube a 60.';
    }
    if (wasStarted) {
      await startCamera();
      hint();
    }
    note(text + (wasStarted ? '' : ' Pulsa "Iniciar cámara y audio" para usarlo.'));
  } catch (e) {
    console.error(e);
    note('No pude probar la cámara: ' + (e.message || e));
    if (wasStarted) startCamera().then(hint).catch(() => {});
  } finally {
    probing = false;
  }
}

// ---------------------------------------------------------------- grabar el audio
const recBtn = $('rec');
let recorder = null;
let recTimer = null;
let recUrl = null;
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function setRecUi(on) {
  recBtn.classList.toggle('on', on);
  if (!on) recBtn.textContent = '● Grabar audio';
  panel.setLabel('recToggle', on ? '■ Detener y guardar' : '● Grabar audio');
}

async function toggleRecording() {
  try {
    if (recorder?.active) {
      stopRecording();
      return;
    }
    await ensureAudio();
    recorder ??= new Recorder(audio.ctx, audio.master);
    recorder.onLimit = () => stopRecording();
    await recorder.start();
    setRecUi(true);
    clearInterval(recTimer);
    recTimer = setInterval(() => {
      const t = mmss(recorder.seconds);
      recBtn.textContent = `■ Detener ${t}`;
      panel.setNote('recNote', `Grabando… ${t}`);
    }, 250);
    setMsg('Grabando el audio de la batería… pulsa de nuevo (o la tecla R) para detener y guardar.');
  } catch (e) {
    console.error(e);
    setRecUi(false);
    setMsg('No pude grabar el audio: ' + (e.message || e));
  }
}

function stopRecording() {
  clearInterval(recTimer);
  const res = recorder.stop();
  setRecUi(false);
  if (!res) {
    setMsg('No se grabó nada.');
    panel.setNote('recNote', 'No se grabó nada.');
    return;
  }
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const name = `drum-air-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.wav`;
  if (recUrl) URL.revokeObjectURL(recUrl);
  recUrl = URL.createObjectURL(res.blob);
  const a = document.createElement('a');
  a.href = recUrl;
  a.download = name;
  a.click();
  panel.setPreview('recPreview', recUrl);
  let note = `${name} · ${mmss(res.seconds)} · ${(res.blob.size / 1e6).toFixed(1)} MB (en tu carpeta de Descargas).`;
  if (res.peak >= 0.99) note += ' Se saturó en algún momento: baja el volumen.';
  else if (res.peak < 0.01) note += ' Quedó casi en silencio: ¿sonó algo mientras grababa?';
  setMsg(note);
  panel.setNote('recNote', note);
}

recBtn.addEventListener('click', toggleRecording);

// ---------------------------------------------------------------- mostrar / ocultar el panel
function applyPanelVisibility() {
  $('layout').classList.toggle('nopanel', !!settings.panelHidden);
  $('togglePanel').textContent = settings.panelHidden ? 'Mostrar panel' : 'Ocultar panel';
}
function togglePanel() {
  settings.panelHidden = !settings.panelHidden;
  saveSettings(settings);
  applyPanelVisibility();
}
$('togglePanel').addEventListener('click', togglePanel);
applyPanelVisibility();


// ---------------------------------------------------------------- FPS visibles y pantalla limpia
let clean = false;
function syncBar() {
  $('toggleStats').textContent = settings.showStats ? 'Ocultar FPS' : 'Mostrar FPS';
}
function toggleStats() {
  settings.showStats = !settings.showStats;
  saveSettings(settings);
  syncBar();
  panel.refresh(settings);
}
function setClean(on) {
  clean = on;
  document.body.classList.toggle('clean', on);
}
$('toggleStats').addEventListener('click', toggleStats);
$('clean').addEventListener('click', () => setClean(true));
$('cleanExit').addEventListener('click', () => setClean(false));
syncBar();

// Atajos: P = panel, R = grabar, F = FPS, H = pantalla limpia
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.matches?.('input[type=text],input[type=number],textarea')) return;
  if (e.code === 'KeyP') togglePanel();
  else if (e.code === 'KeyR') toggleRecording();
  else if (e.code === 'KeyF') toggleStats();
  else if (e.code === 'KeyH') setClean(!clean);
  else if (e.code === 'KeyB') {
    settings.instrument = isBass() ? 'drums' : 'bass';
    saveSettings(settings);
    switchInstrument();
  }
  else if (e.code === 'Escape' && clean) setClean(false);
});

// Prueba de audio sin cámara
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && audio.ctx) {
    e.preventDefault();
    if (isBass()) testBass(); else audio.snare(0.8);
  }
});
