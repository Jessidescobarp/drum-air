#!/usr/bin/env python3
"""Genera src/audio/bass/ a partir de las librerías CC0 de Karoryfer Samples
(clonadas desde github.com/sfzinstruments/karoryfer.*).
Uso: python3 tools/build_bass_samples.py <carpeta con los clones> <salida>
Cada muestra queda en mono, sin silencio inicial, recortada a DUR s con fade,
nivelada por tipo de bajo y comprimida a OGG Vorbis. Escribe manifest.json."""
import json, os, re, subprocess, sys
from multiprocessing import Pool
import numpy as np

SRC = sys.argv[1]; OUT = sys.argv[2]
DUR = 4.0; SR = 32000
NOTE = re.compile(r'^([a-g])(b?)(\d)$')
SEMI = {'c':0,'d':2,'e':4,'f':5,'g':7,'a':9,'b':11}
def midi(name):
    m = NOTE.match(name); l,f,o = m.groups()
    return 12*(int(o)+1) + SEMI[l] - (1 if f else 0)

def listing(folder, rx):
    out = {}
    for fn in os.listdir(folder):
        m = rx.match(fn)
        if m: out.setdefault(m.group('note'), {}).setdefault(m.group('layer'), {})[int(m.group('rr'))] = os.path.join(folder, fn)
    return out

# id, nombre, descripción, carpeta, regex, capas (de suave a fuerte), pasos de nota
TYPES = [
 dict(id='jazz-dedos', name='Jazz Bass · dedos', desc='Squier Jazz Bass tocado con los dedos (4 cuerdas, cálido y definido).',
      folder='karoryfer.growlybass/sustain', rx=r'(?P<note>[a-g]b?\d)_(?P<layer>p|f|ff)_rr(?P<rr>\d)\.wav', layers=['p','f','ff'], thin=1),
 dict(id='jazz-apagado', name='Jazz Bass · apagado', desc='El mismo Jazz Bass con la palma sobre las cuerdas (palm mute, notas cortas).',
      folder='karoryfer.growlybass/staccato', offfrom='jazz-dedos', rx=r'(?P<note>[a-g]b?\d)_(?P<layer>staccato)_rr(?P<rr>\d)\.wav', layers=['staccato'], thin=1),
 dict(id='darkblack', name='Dark Black · 5 cuerdas', desc='Bajo de 5 cuerdas con si grave, sonido oscuro y profundo.',
      folder='karoryfer.black-and-blue-basses/Samples/darkblack/reg', rx=r'darkblack_(?P<note>[a-g]b?\d)_(?P<layer>p|mf|f)_rr(?P<rr>\d)\.wav', layers=['p','mf','f'], thin=3),
 dict(id='babyblue', name='Baby Blue · 5 cuerdas', desc='Bajo de 5 cuerdas más brillante y con mordiente.',
      folder='karoryfer.black-and-blue-basses/Samples/babyblue/reg', rx=r'babyblue_(?P<note>[a-g]b?\d)_(?P<layer>f|ff)_rr(?P<rr>\d)\.wav', layers=['f','ff'], thin=3),
 dict(id='bass6-dedos', name='Bass VI · dedos', desc='Bass VI (6 cuerdas, cuerdas planas) con los dedos: redondo y vintage.',
      folder='karoryfer.pastabass/samples/fetuccine', rx=r'(?P<note>[a-g]b?\d)_(?P<layer>vl[123])_rr(?P<rr>\d)\.wav', layers=['vl1','vl2','vl3'], thin=1),
 dict(id='bass6-pua', name='Bass VI · púa', desc='Bass VI con púa: ataque marcado, ideal para rock y punk.',
      folder='karoryfer.pastabass/samples/linguine', rx=r'(?P<note>[a-g]b?\d)_(?P<layer>vl[123])_rr(?P<rr>\d)\.wav', layers=['vl1','vl2','vl3'], thin=1),
 dict(id='bass6-pua-apagada', name='Bass VI · púa apagada', desc='Bass VI con púa y palma apagando las cuerdas.',
      folder='karoryfer.pastabass/samples/tagliatelle', rx=r'(?P<note>[a-g]b?\d)_(?P<layer>vl[123])_rr(?P<rr>\d)\.wav', layers=['vl1','vl2','vl3'], thin=1),
 dict(id='contrabajo', name='Contrabajo · pizzicato', desc='Contrabajo de 1958 pellizcado con los dedos (jazz, bossa, rockabilly).',
      folder='karoryfer.meatbass/Samples/pizz', rx=r'(?P<note>[a-g]b?\d)_(?P<layer>vl[1-4])_rr(?P<rr>\d)\.wav', layers=['vl1','vl2','vl4'], thin=1),
]


RICK = 'rick'
def rick_types():
    out = []
    def add(id, name, desc, sub, pats):
        out.append(dict(id=id, name=name, desc=desc, rick=(sub, pats), layers=['1','3','5'], thin=1, folder=None, rx=None, offfrom='rick-dedos' if id != 'rick-dedos' else None))
    add('rick-dedos', 'Rickenbacker 4001 · dedos', 'Rickenbacker 4001 con los dedos (rock, punk, prog): ataque claro y mordiente.', 'Fingered and Picked', ('Fingered1#{n}_{l}', 'Fingered2#{n}_{l}'))
    add('rick-pua', 'Rickenbacker 4001 · púa', 'Rickenbacker 4001 con púa: el clásico sonido agresivo de los 70.', 'Fingered and Picked', ('Picked1#{n}_{l}', 'Picked2#{n}_{l}'))
    add('rick-apagado', 'Rickenbacker 4001 · apagado', 'Rickenbacker con la palma sobre las cuerdas (palm mute).', 'Muted', ('Fingered1#Muted-{n}_{l}', 'Fingered2#Muted-{n}_{l}'))
    add('rick-slap', 'Rickenbacker 4001 · slap', 'Slap con pulgar (notas cortas, golpe percusivo).', 'Slapped', ('Slap1#Short-{n}_{l}', 'Slap2#Short-{n}_{l}'))
    return out

def probe_offset(files):
    """Semitonos entre el nombre de la nota y el tono real (HPS sobre 1 s)."""
    offs = []
    for name, path in files:
        raw = subprocess.run(['ffmpeg','-v','quiet','-i',path,'-ss','0.15','-t','0.8','-ac','1','-ar','8000','-f','f32le','-'],capture_output=True).stdout
        x = np.frombuffer(raw, np.float32)
        if len(x) < 4000: continue
        x = x*np.hanning(len(x)); n = 1<<17
        s = np.abs(np.fft.rfft(x, n)); fr = np.fft.rfftfreq(n, 1/8000)
        hps = s.copy()
        for h in (2,3,4):
            d = s[::h]; hps[:len(d)] *= d
        m = (fr>22)&(fr<500); f0 = fr[m][np.argmax(hps[m])]
        offs.append(round(69 + 12*np.log2(f0/440)) - midi(name))
    return int(np.median(offs)), offs

def rms_db(path):
    raw = subprocess.run(['ffmpeg','-v','quiet','-i',path,'-t','1.5','-ac','1','-ar','16000','-f','f32le','-'],capture_output=True).stdout
    x = np.frombuffer(raw, np.float32)
    if len(x) == 0: return -90, -90
    return 20*np.log10(np.sqrt(np.mean(x**2))+1e-9), 20*np.log10(np.max(np.abs(x))+1e-9)

def encode(job):
    src, dst, gain = job
    af = f"silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.003,atrim=0:{DUR},afade=t=out:st={DUR-0.5}:d=0.5,volume={gain:.2f}dB"
    subprocess.run(['ffmpeg','-v','error','-y','-i',src,'-ac','1','-ar',str(SR),'-af',af,'-c:a','libvorbis','-q:a','4',dst], check=True)

def _add(pack, path):
    data = open(path, 'rb').read()
    ref = {'o': len(pack), 'n': len(data)}
    pack += data
    return ref

def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = {'sampleRate': SR, 'types': []}; jobs = []; offsets = {}
    for t in TYPES + rick_types():
        if t.get('rick'):
            sub, pats = t['rick']; base = os.path.join(SRC, 'rick', sub, 'Samples'); lst = {}
            for nn in 'ABCDEFG':
                for o in (1, 2, 3):
                    n = f"{nn}{o}"
                    lays = {}
                    for ly in t['layers']:
                        files = {i+1: os.path.join(base, pt.format(n=n, l=ly) + '.wav') for i, pt in enumerate(pats)}
                        files = {k: v for k, v in files.items() if os.path.exists(v)}
                        if files: lays[ly] = files
                    if len(lays) == len(t['layers']): lst[n.lower()] = lays
        else:
            lst = listing(os.path.join(SRC, t['folder']), re.compile(t['rx']))
        names = sorted(lst, key=midi)
        names = names[::t['thin']] if t['thin'] > 1 else names
        ref = [(n, lst[n][t['layers'][-1]][min(lst[n][t['layers'][-1]])]) for n in names[::max(1,len(names)//6)]]
        if t.get('offfrom'): off, offs = offsets[t['offfrom']], 'heredado'
        else: off, offs = probe_offset(ref)
        offsets[t['id']] = off
        # nivel: RMS mediano de la capa fuerte -> -18 dBFS, sin pasar de -1 dBFS de pico
        stats = [rms_db(lst[n][t['layers'][-1]][min(lst[n][t['layers'][-1]])]) for n in names]
        gain = -18 - float(np.median([s[0] for s in stats])); gain = min(gain, -1 - max(s[1] for s in stats))
        notes = []; os.makedirs(os.path.join(OUT, t['id']), exist_ok=True)
        for n in names:
            layers = []
            for li, ly in enumerate(t['layers']):
                rrs = sorted(lst[n][ly])[:2]
                files = []
                for r in rrs:
                    fn = f"{t['id']}/{n}_{li}_{r}.ogg"; jobs.append((lst[n][ly][r], os.path.join(OUT, fn), gain)); files.append(fn)
                layers.append(files)
            notes.append({'midi': midi(n)+off, 'layers': layers})
        print(f"{t['id']}: {len(notes)} notas, offset {off:+d} (sondeos {offs}), ganancia {gain:+.1f} dB, rango {notes[0]['midi']}..{notes[-1]['midi']}")
        manifest['types'].append({'id': t['id'], 'name': t['name'], 'desc': t['desc'], 'layers': len(t['layers']), 'notes': notes})
    with Pool(2) as p: p.map(encode, jobs, chunksize=4)
    # un solo archivo .pack por tipo (los OGG uno detrás de otro); el manifiesto guarda {o: desplazamiento, n: bytes}
    for t in manifest['types']:
        pack = bytearray()
        for note in t['notes']:
            note['layers'] = [[_add(pack, os.path.join(OUT, f)) for f in layer] for layer in note['layers']]
        open(os.path.join(OUT, t['id'] + '.pack'), 'wb').write(pack)
        for f in os.listdir(os.path.join(OUT, t['id'])): os.remove(os.path.join(OUT, t['id'], f))
        os.rmdir(os.path.join(OUT, t['id']))
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), separators=(',',':'))
    print('archivos:', len(jobs))
main()
