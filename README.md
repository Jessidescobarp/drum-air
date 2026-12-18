# Drum Air

Batería virtual en el navegador: la cámara sigue tus muñecas (MediaPipe Pose) o la punta de tus baquetas (color) y cada golpe hacia abajo dispara una caja con muestras reales.

## Probar

Desde esta carpeta, con Node (no necesita Python):

```bash
npx --yes serve -l 5190 .
```

o con Python: `python -m http.server 5190`.

En Windows basta con **doble clic en `iniciar.bat`**: arranca el servidor (necesita Node.js) y abre el navegador en `http://localhost:5190`.

Abre http://localhost:5190 en Chrome o Edge, pulsa **Iniciar cámara y audio** y permite la cámara.
(La cámara solo funciona en `localhost` o HTTPS, no abriendo el archivo con doble clic.)
Necesita internet la primera vez para bajar MediaPipe y su modelo desde CDN.

## Baquetas

1. En el panel: **Fuente de golpes → Baquetas (por color)**.
2. Elige el color: haz clic sobre la baqueta en el video, o pulsa **Elegir color con cuenta atrás** y pon la baqueta en el recuadro central (así usas las dos manos). Sirve cualquier color vivo que destaque del fondo (amarillo, naranja, verde, rosa, azul...). Lo detectado se pinta de un color opuesto al de tus baquetas.
3. **Punto de golpe → Punta**: busca el extremo más fino de la baqueta cónica. Si tus baquetas son parejas o solo tienen cinta en la punta, usa "Punto más bajo" o "Centro".
4. Si pierde la baqueta o detecta de más, ajusta tolerancia, saturación y brillo en el panel.

Si las baquetas son de madera, blancas o grises (sin color propio), ponles cinta o un sticker fluorescente en la punta.

## Sincronizar el golpe con el sonido

El retraso que se siente es: cámara (captura + envío) + procesamiento + audio. El HUD muestra cada parte:

- **FPS reales de la cámara** vs **FPS procesados**: si el primero es 30, el límite es la webcam.
- **Retraso cámara → app** y **Latencia estimada hasta el sonido**: lo que pasa desde que la cámara captura el frame hasta que suena.

Una webcam no llega a la sensación de una batería real (hacen falta menos de ~20 ms); lo que se puede hacer es compensar. En el panel, grupo **Sincronía golpe ↔ sonido**, en este orden:

1. **Anticipación**: el programa estima cuándo vas a frenar y suena antes. Sube hasta que el sonido coincida con el golpe real de tu mano.
2. **Punto de disparo**: más alto = suena antes.
3. **Retardo de la imagen**: si miras la pantalla mientras tocas, retrasa lo que ves (no el sonido) hasta que el golpe en pantalla coincida con lo que oyes.

Además, para bajar el retraso de base: exposición manual de la cámara con menos de 16 ms (si tu cámara la permite) para mantener 60 fps, buena luz, y audio por cable o parlantes (los audífonos Bluetooth suman 150-300 ms).

**Diagnóstico**: sobre el video se ven en vivo los fps de la cámara, el tiempo de proceso, el retraso cámara → app y una gráfica de los últimos 120 intervalos entre frames (líneas guía en 60 y 30 fps). El botón **Guardar registro de latencia (10 s)** descarga un archivo `drum-air-latencia.json` con las mediciones y tus ajustes, para analizarlo.

Los ajustes se guardan en el navegador; **Restablecer todo** vuelve a los valores iniciales.

## Batería completa

Con "Batería completa" activada (panel → **Batería (piezas)**), la pieza que suena depende de **dónde** golpeas en el cuadro de la cámara: caja, hi-hat (cerrado y abierto), tom, tom de piso, crash y ride. Se ven como círculos sobre el video, tal como te ves en el espejo (hi-hat y crash a tu izquierda, ride y tom de piso a tu derecha).

- **Mover las piezas**: marca "Mover las piezas" y arrástralas sobre el video; la rueda del mouse cambia el tamaño y un clic te deja oír su sonido. Las posiciones se guardan solas ("Restablecer posición de las piezas" las devuelve a las de fábrica).
- **Solo suena dentro de una pieza**: por defecto un golpe fuera de todas suena como la pieza más cercana; esta casilla lo silencia.
- El hi-hat abierto se corta al golpear el cerrado o al pisar el pedal.
- Desmarcada la batería, todo suena como caja (como antes).

## Pies (bombo y pedal de hi-hat)

Panel → **Pies**: pie derecho = bombo, pie izquierdo = pedal de hi-hat. Se detectan con los **tobillos** (MediaPipe Pose), así que tienen que verse en el cuadro: aléjate a ~2.5-3 m o inclina la cámara hacia abajo. Funciona también con baquetas (corre el modelo de pose a la vez, con algo más de carga). Los pies usan umbrales de velocidad propios (más bajos) y una sensibilidad aparte; pisa con el pie en el sitio, sin dar pasos.

## Grabar el audio

Botón **● Grabar audio** (arriba, o la tecla **R**, o en el panel): graba lo que suena de la batería (no el micrófono) como PCM exacto y, al detener, descarga `drum-air-AAAAMMDD-HHMMSS.wav` (estéreo, 16 bits) y deja un reproductor en el panel para oírlo. Avisa si se saturó. Tope de seguridad: 15 minutos.

## Ocultar el panel

Botón **Ocultar panel** o la tecla **P**. El video crece al ancho completo y la preferencia se recuerda.

## Más fps, y ver u ocultar los indicadores

- **Buscar el máximo de FPS de mi cámara** (panel → Cámara): prueba 640×480, 320×240 y 1280×720 (≈ 8 s), mide los fps reales de cada una y deja puesta la mejor. Si queda por debajo de ~45 fps y la cámara admite exposición manual, prueba una exposición corta (con poca luz la exposición automática baja la cámara a 30 fps) y la usa solo si sube los fps al menos un 20 %. Cuántos fps entrega la cámara lo decide su driver; la app solo puede elegir el mejor modo.
- **Ocultar FPS** (botón o tecla **F**): quita el cuadro "Cámara xx fps" del video.
- **Ocultar panel** (botón o tecla **P**).
- **Pantalla limpia** (botón o tecla **H**, **Esc** para salir): solo el video con las piezas, sin panel, barra, mensajes ni indicadores; un botón discreto arriba a la derecha vuelve a mostrar los controles.

## Calibración automática con micrófono

En el panel: **Calibración automática (micrófono)** → "Calibrar con micrófono".

1. Inicia la cámara y el audio, y deja que la app vea tus baquetas (o tus manos).
2. Pulsa el botón y permite el micrófono. Durante 1 s mide el ruido de fondo: no golpees todavía.
3. Golpea una mesa dura con la baqueta, un golpe por segundo, hasta completar 10. La app **no suena** durante la prueba (así el micrófono no oye su propio sonido).
4. Compara el instante real del golpe (micrófono) con el instante en que la app lo detectó y muestra la latencia mediana. Si la casilla "Aplicar el resultado automáticamente" está marcada, ajusta la **Anticipación** (pasos de hasta 60 ms, tope 200 ms).
5. Repite la calibración: el número debe bajar. Si deja de bajar, el resto es latencia física de la cámara.

Precisión aproximada: ±20 ms (el micrófono también tiene su retraso). El resultado queda en el registro de latencia (`lastMicCalibration`).

## Bajo

Cambia a **Bajo** en el panel (grupo *Instrumento*) o con la tecla **B**. La app ve **las dos manos y los dedos** (MediaPipe HandLandmarker) y dibuja un bajo virtual sobre el video:

- El bajo se dibuja **en diagonal, como se sostiene de verdad** (cabeza arriba, cuerpo con pastillas y puente abajo). **Sigue tu cuerpo**: con los hombros (MediaPipe Pose) el bajo se coloca sobre tu barriga, se adapta a tu tamaño y se inclina con tus hombros; se puede dejar fijo en pantalla desde el panel. Además puedes ajustarlo a mano: posición, inclinación, tamaño y separación de las cuerdas.
- **Mano del mástil** (la izquierda si eres diestro): **cada dedo** (1 índice … 4 meñique) pisa la cuerda y el traste que tiene debajo. Un dedo doblado sobre el mástil pisa (hay una opción para que baste con ponerlo encima); las cuerdas sin dedo suenan al aire, y si dos dedos están en la misma cuerda manda el más cercano al puente.
- **Mano que puntea** (la derecha): mueve los dedos **a través de las cuerdas** sobre las pastillas (zona rosa); cada cuerda que cruza un dedo suena, más fuerte cuanto más rápido, en el mismo frame del cruce. Eliges con cuántos dedos puntear: índice y medio, tres, cuatro o los cinco. La cuerda se dobla bajo el dedo que la toca.
- **Diestro / zurdo**, **4, 5 o 6 cuerdas** (E A D G · B E A D G · B E A D G C) y afinación (estándar, drop D, medio tono o un tono abajo).
- **Bajos y técnicas**: Fender Precision, Fender Jazz Bass, Music Man StingRay, Rickenbacker 4003, Höfner 500/1 y un Dark Black de 5 cuerdas; con dedos, púa, apagado (palm mute) y slap según el bajo. Todo es sonido de bajos reales muestreados, pero **solo el Jazz Bass (Squier Jazz) y el Rickenbacker (el 4001, antecesor del 4003) son del instrumento en sí**; para los demás no hay muestras libres, así que suena el bajo real más parecido en timbre y el panel lo avisa.
- Muestras CC0 de Karoryfer Samples y el Rickenbacker 4001 de Project 16 (**CC BY-NC-SA, solo uso no comercial**); ver `src/audio/bass/LICENSE.txt`. Se regeneran con `python3 tools/build_bass_samples.py <clones> src/audio/bass`.

Ajustes útiles: *Dedos que puntean*, *Cómo pisan los dedos*, *Ignorar el movimiento de toda la mano* (si suenan cuerdas sin querer al mover la mano), sensibilidad, y posición, inclinación, tamaño y separación de cuerdas del bajo.

## Estructura

```
src/
  main.js                       orquesta todo
  config/settings.js            ajustes y persistencia
  camera/camera.js              cámara (resolución, fps, exposición) + callback por frame
  tracking/HitPointSource.js    contrato: HitPoint {id, x, y, t}
  tracking/PoseSource.js        MediaPipe: muñecas
  tracking/ColorStickSource.js  baquetas por color (2 manchas -> stickL / stickR)
  tracking/colorBlobs.js        máscara de color y manchas (funciones puras)
  tracking/oneEuroFilter.js     suavizado
  detection/HitDetector.js      velocidad -> desaceleración -> golpe (+ anticipación)
  audio/AudioEngine.js          caja con muestras reales CC0 (6 intensidades x 2 variaciones)
  ui/Overlay.js                 puntos, máscara y destellos sobre el video
  ui/Panel.js                   panel de configuración
  ui/FrameQueue.js              cola de frames para el retardo de la imagen
  ui/RollingStats.js            ventana deslizante para fps en vivo y diagnóstico
test/                           npm test
```

Para añadir otra fuente (por ejemplo tobillos o un modelo propio) basta una clase que cumpla `HitPointSource`; el detector y el audio no cambian.
- `src/calibration/` — `calibration.js` (detección de golpe en el micrófono, emparejamiento y recomendación; con tests) y `MicMeter.js` (captura del micrófono con AudioWorklet).
- `src/kit/kit.js` — piezas, zonas, ruteo golpe → pieza y umbrales de los pies (lógica pura, con tests).
- `src/audio/` — `AudioEngine.js` (9 piezas con muestras CC0, capas de intensidad, corte del hi-hat), `Recorder.js` + `wav.js` (grabación a WAV), `samples/` (ver `LICENSE.txt`).
- `src/bass/` — `bass.js` (modelos, afinaciones, trastes, roles de las manos y pulsación de cuerdas; lógica pura con tests) y `BassTracker.js` (de manos a notas).
- `src/tracking/HandSource.js` (MediaPipe HandLandmarker), `src/audio/BassEngine.js` (muestras por nota, capas y cuerda monofónica), `src/ui/BassOverlay.js` (mástil, cuerdas, manos), `src/audio/bass/` (muestras empaquetadas por bajo) y `tools/build_bass_samples.py` (las regenera).
