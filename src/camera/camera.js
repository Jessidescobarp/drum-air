/**
 * Abre la cámara con la resolución y los fps pedidos. Una resolución menor suele dejar
 * a la webcam entregar más fps. Devuelve el track, lo que el driver realmente aplicó y
 * las capacidades (exposición, ISO...) que la cámara permite ajustar.
 */
export async function openCamera(video, { width = 640, height = 480, fps = 60 } = {}) {
  stopCamera(video);
  // Se pide un mínimo de 30 fps para no caer en modos lentos, pero si la cámara no lo puede dar
  // (poca luz, o webcams de 15-25 fps) se reintenta sin mínimo en vez de fallar.
  const attempts = [
    { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, min: Math.min(30, fps) } },
    { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps } },
    true,
  ];
  let stream = null;
  let lastErr = null;
  for (const constraints of attempts) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      break;
    } catch (e) {
      lastErr = e;
      if (e?.name !== 'OverconstrainedError' && e?.name !== 'ConstraintNotSatisfiedError') throw e; // permiso denegado, sin cámara...
    }
  }
  if (!stream) throw lastErr;

  const track = stream.getVideoTracks()[0];
  try {
    await track.applyConstraints({ frameRate: { ideal: fps } });
  } catch {
    /* la cámara no lo admite: seguimos con lo que haya */
  }

  video.srcObject = stream;
  await video.play();
  if (!video.videoWidth) {
    await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  }
  const settings = track.getSettings();
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  return { track, width: video.videoWidth, height: video.videoHeight, fps: settings.frameRate, caps };
}

export function stopCamera(video) {
  const stream = video.srcObject;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

/**
 * Exposición manual (si la cámara la ofrece). Con poca luz, la exposición automática alarga
 * el tiempo de captura de cada frame y la cámara baja de 60 a 30 fps: una exposición corta
 * fija permite mantener los fps (la imagen se oscurece; el ISO/ganancia la compensa).
 * Devuelve true si el navegador aceptó los valores.
 */
export async function applyCameraControls(track, { expMode, expTime, iso }) {
  if (!track) return false;
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  const adv = {};
  if (caps.exposureMode) adv.exposureMode = expMode === 'manual' ? 'manual' : 'continuous';
  if (expMode === 'manual') {
    if (caps.exposureTime && expTime != null) adv.exposureTime = expTime;
    if (caps.iso && iso != null) adv.iso = iso;
  }
  if (!Object.keys(adv).length) return false;
  try {
    await track.applyConstraints({ advanced: [adv] });
    return true;
  } catch {
    return false;
  }
}

/** Llama a cb(now, metadata) una vez por cada frame nuevo de video (sin pasadas en vacío). */
export function onFrame(video, cb) {
  let stopped = false;
  if ('requestVideoFrameCallback' in video) {
    const loop = (now, meta) => {
      if (stopped) return;
      cb(now, meta);
      video.requestVideoFrameCallback(loop);
    };
    video.requestVideoFrameCallback(loop);
  } else {
    const loop = (now) => {
      if (stopped) return;
      cb(now, null);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  return () => { stopped = true; };
}

// ------------------------------------------------------------------ buscador del modo más rápido

/** Mide los fps reales que entrega un <video> ya reproduciendo, contando frames durante `ms`. */
export function measureFps(video, ms = 1400, warmupMs = 350) {
  return new Promise((resolve) => {
    if (!('requestVideoFrameCallback' in video)) return resolve(null);
    let first = null;
    let last = null;
    const t0 = performance.now();
    const loop = (now, meta) => {
      if (now - t0 >= warmupMs) {
        if (!first) first = { now, n: meta.presentedFrames };
        last = { now, n: meta.presentedFrames };
      }
      if (now - t0 < ms) video.requestVideoFrameCallback(loop);
      else finish();
    };
    const finish = () => {
      if (!first || !last || last.now <= first.now) return resolve(null);
      resolve(((last.n - first.n) * 1000) / (last.now - first.now));
    };
    video.requestVideoFrameCallback(loop);
    setTimeout(finish, ms + 1500); // por si la cámara deja de enviar frames
  });
}

async function openTemp(constraints) {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  const stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
  v.srcObject = stream;
  await v.play();
  if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
  return { v, stream, track: stream.getVideoTracks()[0] };
}

/** Elige el mejor modo: el que más fps da; entre los que están a ≤10 % del máximo, el más cercano a 640×480. */
export function pickBestMode(results) {
  const ok = results.filter((r) => r.fps);
  if (!ok.length) return null;
  const max = Math.max(...ok.map((r) => r.fps));
  const near = ok.filter((r) => r.fps >= max * 0.9);
  const target = 640 * 480;
  near.sort((a, b) => Math.abs(a.width * a.height - target) - Math.abs(b.width * b.height - target));
  return near[0];
}

/**
 * Prueba varios modos (resolución × fps pedidos), mide los fps reales de cada uno y, si el mejor
 * sigue por debajo de ~45 fps y la cámara admite exposición manual, prueba una exposición corta
 * (la exposición automática con poca luz es la causa habitual de quedarse en 30 fps).
 * Debe llamarse con la cámara principal ya detenida (en Windows una cámara no se comparte).
 * @returns {{results:object[], best:object|null, exposure:object|null}}
 */
export async function probeCameraModes({ onProgress = () => {}, resolutions = [[640, 480], [320, 240], [1280, 720]] } = {}) {
  const results = [];
  for (const [w, h] of resolutions) {
    onProgress(`Probando ${w}×${h}…`);
    try {
      // fps "ideal" muy alto: el navegador elige el modo más rápido que la cámara ofrezca en esa resolución
      const { v, stream, track } = await openTemp({ width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 120 } });
      const fps = await measureFps(v);
      results.push({ width: v.videoWidth, height: v.videoHeight, fps, driverFps: track.getSettings().frameRate ?? null });
      stream.getTracks().forEach((t) => t.stop());
    } catch (e) {
      results.push({ width: w, height: h, fps: null, error: e?.name || String(e) });
    }
  }
  const best = pickBestMode(results);
  let exposure = null;
  if (best && best.fps < 45) {
    try {
      onProgress('Probando exposición manual corta…');
      const { v, stream, track } = await openTemp({ width: { ideal: best.width }, height: { ideal: best.height }, frameRate: { ideal: 120 } });
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.exposureTime) {
        const expTime = Math.min(caps.exposureTime.max, Math.max(caps.exposureTime.min, 80)); // ≈ 8 ms
        const ok = await applyCameraControls(track, { expMode: 'manual', expTime, iso: null });
        const fps = ok ? await measureFps(v) : null;
        exposure = { expTime, fps, applied: !!ok, improved: !!(fps && fps >= best.fps * 1.2) };
      }
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      /* sin exposición manual: se queda el resultado anterior */
    }
  }
  return { results, best, exposure };
}
