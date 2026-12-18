#!/usr/bin/env python3
"""Nahrávání kazety CPC v simulátoru → `build/cpc/loading/*.json`.

    ./tools/cpc/traceloading.py [případ …]

Dvě věci:

**Obrazovky** (`screens.json`): stroj po zapnutí, `RUN"` (CTRL + malý
ENTER), klávesa po výzvě, soubor `PARADISE` čtený firmwarem a oba bloky
zavaděče originálu – celé jako `mksnapshot.py`. Dokud čte firmware, bere se
obraz každých 20 ms a do záznamu jde každá **změna** s časem (videopaměť,
režim, pera, rámeček, CRTC). Pak už jen zastávky: vstup čtecí rutiny
`$A034` (obraz zúžený na 32 × 24, pera obrázku), deset obrazů během prvního
bloku s počtem uložených bajtů, návrat prvního bloku `$A018`, druhý vstup
`$A034` a start programu `$0103` (režim 0, pera hry).

**Čtecí rutina zavaděče `$A034`** (`<případ>.json`): běží v simulátoru
a páska jí chodí pulz po pulzu. Čas je v mikrosekundách stroje od vstupu
`$A034`, páska v jednotkách 1/7 µs od zapnutí motoru (`OUT` na `$A038`).
Zaznamená se každý uložený bajt s časem (`LD (IX+0),L` na `$A0B4`) a adresou,
okamžiky fází a konec:

- `screen`: první blok kazety (úvodní obrázek, 16 385 B od `$C000`)
- `program`: druhý blok (program, 40 705 B od `$0100`) – operandy přepsané
  zavaděčem na `$A018`
- `badsum`: první blok s jedním bitem obráceným → součet nesedí
- `timeout`: v datech chybí hrany → počitadlo B přeteče
- `shortpilot`: krátký pulz v pilotu → hledání pilotu znovu
- `glitch`: dvojice hran hustších než obrátka čtecí smyčky v pilotu i datech
- `edges`: bity se šířkami kolem prahu jedničky
- `pilot<µs>`, `sync<µs>`: dvojice pulzů pilotu a první krátký pulz se
  šířkou kolem prahu smyčky (umělé pásky mají mezeru před pilotem 3 ms)

★ Chyba (špatný součet, hrana nepřišla): zavaděč vypne motor a zůstane
v nekonečné smyčce `JP $A0FF` – do programu neskočí (Pyjamarama skočila).

★ Pilot kazety má 3 221 pulzů (2,1 s) a vteřinu z něj spolkne ustálení:
druhé hledání pilotu už by na něj nestačilo. Umělé pásky `shortpilot`
a `pilot<µs>` mají proto pilot o 3 000 pulzů delší.

? Simulátor čte pásku (`IN` portu B) v mikrosekundě, kdy instrukce začíná;
stroj o necelé tři později.
"""
import json, multiprocessing, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twipcpclib as L                                            # noqa: E402
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

OUT = os.path.join(L.BUILD, 'loading')
Q = L.loader_params()
READ = Q['read']
MOTOR_ON, STORE, FAIL, HANG = READ + 4, READ + 0x80, Q['error'], Q['error'] + 3
RETURNS = (Q['afterFirst'], Q['afterFirst'] + 0x16)
MARKS = {READ + 0x36: 'pilot', READ + 0x45: 'sync', READ + 0x57: 'data', READ + 0xAD: 'sum', FAIL: 'failed'}
KINDS = (['screen', 'program', 'badsum', 'timeout', 'shortpilot', 'glitch', 'edges']
         + ['pilot%d' % w for w in [380, 470] + list(range(396, 446, 2))]
         + ['sync%d' % w for w in [200, 300] + list(range(230, 282, 2))])
REAL = ('screen', 'program', 'badsum', 'timeout')
LONGER = 3000
KEY_CTRL, KEY_ENTER, KEY_SPACE = 23, 6, 47


def tape():
    return cpcemu.cdt_pulses(L.all_blocks())[0]


def numbers(m):
    """Čísla čtecí rutiny z operandů jejího kódu, jak je má stroj teď."""
    ram = m.mem.ram
    byte = lambda a: ram[a]                                           # noqa: E731
    word = lambda a: ram[a] | ram[a + 1] << 8                         # noqa: E731
    return {'target': word(READ + 8), 'count': word(READ + 11), 'pilotDelay': byte(READ + 14),
            'settle': word(READ + 0x28), 'pilotB': byte(READ + 0x37), 'pilotLimit': byte(READ + 0x3E),
            'syncB': byte(READ + 0x46), 'syncLimit': byte(READ + 0x4E), 'dataDelay': byte(READ + 0x58),
            'firstB': byte(READ + 0x5F), 'bitB': byte(READ + 0x93), 'bitLimit': byte(READ + 0x9D),
            'nextB': byte(READ + 0xA2), 'sumFrom': word(READ + 0xAE), 'sumCount': word(READ + 0xB1)}


def widths(kind, m, pulses):
    """Pulzy pásky od polohy stroje `m` – pro případ `kind` upravené."""
    m._tape_sync()
    i = m.tape_index
    p = [m.tape_left] + list(pulses[i + 1:])
    if kind in ('screen', 'program'):
        return p
    t = L.turbo_blocks()[0]['timing']
    zero, one, pilot = t['zero'] * 2, t['one'] * 2, t['pilot'] * 2
    # mezera a zbytek pásky před blokem, pilot, dva pulzy synchronizace
    lead = p.index(t['sync1'] * 2, 1) + 2
    p = p[:lead + 2 * 8 * (Q['count'] + 2) + 1]
    gap = p.index(max(p[:lead]))
    if kind == 'badsum':
        k = lead + 2 * (8 * 700 + 3)
        p[k] = p[k + 1] = one if p[k] == zero else zero
    elif kind == 'timeout':
        k = lead + 2 * (8 * 300 + 5)
        p[k:k + 3] = [sum(p[k:k + 3]) + 9000 * 7]
    elif kind == 'shortpilot':
        # krátký pulz mezi 256 dvojicemi pilotu (po vteřině ustálení)
        p[gap + 1:gap + 1] = [pilot] * LONGER
        lead += LONGER
        p[gap + 1700] = zero
        del p[lead + 2 * 8 * 200:]
        p += [9000 * 7] * 3
    elif kind == 'glitch':
        # dvě hrany 3 µs od sebe: čtecí smyčka (15 µs na obrátku) je nevidí
        for k in (lead + 2 * 8 * 130 + 7, lead + 2 * 8 * 90 + 1, lead + 2 * 8 * 50, gap + 1901, gap + 1900):
            w = p[k]
            p[k:k + 1] = [w // 2, 21, w - w // 2 - 21]
        del p[lead + 6 + 2 * 8 * 260:]
        p += [9000 * 7] * 3
    else:
        # umělé pásky: mezera před pilotem jen 3 ms
        p[gap] = 3000 * 7
        if kind == 'edges':
            # bity kolem prahu jedničky
            del p[lead:]
            for n in range(96):
                for b in range(8):
                    w = (300 + (n * 11 + b * 29) % 260) * 7
                    p += [w, w]
        elif kind.startswith('pilot'):
            # dvojice pulzů pilotu kolem prahu: kratší začne hledání znovu
            p[gap + 1:gap + 1] = [pilot] * LONGER
            lead += LONGER
            p[gap + 1800] = p[gap + 1801] = int(kind[5:]) * 7
            del p[lead + 2 * 8 * 40:]
        elif kind.startswith('sync'):
            # první krátký pulz kolem prahu konce pilotu
            p[lead - 2] = int(kind[4:]) * 7
            del p[lead + 2 * 8 * 40:]
        else:
            raise ValueError(kind)
        p += [9000 * 7] * 3
    return p


def one(kind):
    pulses = tape()
    m = S.machine('screen' if kind == 'program' else 'loader', track=False)
    m.log_ports = False
    m.run(stop={READ}, limit_us=5_000_000)
    p = widths(kind, m, pulses)
    m.tape = [0] * m.tape_index + p
    m.tape_left = p[0]
    t0 = m.us
    out = {'kind': kind, 'level': m.tape_level, 'motor': m.motor,
           'params': numbers(m), 'marks': {}, 'storeUs': [], 'stored': [], 'firstAddress': None}

    def mark(mm, pc):
        name = MARKS[pc]
        if name not in out['marks']:
            out['marks'][name] = mm.us - t0

    def store(mm):
        ix = mm.get('IX')
        if out['firstAddress'] is None:
            out['firstAddress'] = ix
        elif ix != (out['firstAddress'] + len(out['stored'])) & 0xFFFF:
            raise SystemExit('%s: bajt %d jde na $%04X' % (kind, len(out['stored']), ix))
        out['storeUs'].append(mm.us - t0)
        out['stored'].append(mm.r[cpcemu.L])

    for pc in MARKS:
        m.traps[pc] = lambda mm, pc=pc: mark(mm, pc)
    m.traps[MOTOR_ON] = lambda mm: out.__setitem__('motorUs', mm.us - t0)
    m.traps[STORE] = store
    m.step()
    try:
        # umělá páska nemusí zavaděč dovést do konce: ten pak hledá pilot napořád
        m.run(stop=set(RETURNS) | {HANG}, limit_us=400_000_000 if kind in REAL else sum(p) // 7 + 3_000_000)
        out['endUs'] = m.us - t0
        out['endPc'] = m.r[cpcemu.PC]
    except cpcemu.Limit:
        out['endUs'] = None
        out['limitUs'] = m.us - t0
    used = m.tape_index - (len(m.tape) - len(p)) + 2
    out.update(widths=p[:used], motorEnd=m.motor,
               registers={'b': m.r[cpcemu.B], 'c': m.r[cpcemu.C], 'h': m.r[cpcemu.H], 'l': m.r[cpcemu.L],
                          'de': m.r[cpcemu.D] << 8 | m.r[cpcemu.E]})
    out['stored'] = S.b64(out['stored'])
    json.dump(out, open(os.path.join(OUT, kind + '.json'), 'w'))
    return kind, len(out['storeUs']), out['marks'], out['endUs']


def screens():
    """Celé nahrání: každá změna obrazu firmwaru s časem, pak zastávky."""
    pulses = tape()
    m = S.Game(track=False, tape=pulses)
    m.log_ports = False
    shots, last = [], None
    events = [(1_500_000, 'press', (KEY_CTRL, KEY_ENTER)), (1_600_000, 'release', ()),
              (2_000_000, 'press', (KEY_SPACE,)), (2_100_000, 'release', ())]
    entered = [False]

    def shot(name=None, **more):
        s = m.shot()
        s.update(us=m.us, motor=m.motor, name=name, **more)
        shots.append(s)

    step = 20_000
    while not entered[0]:
        for at, what, keys in events:
            if m.us <= at < m.us + step:
                m.run_us(at - m.us)
                m.press(*keys) if what == 'press' else m.release()
        try:
            m.run(stop={Q['load']}, limit_us=step - m.us % step)
            entered[0] = True
        except cpcemu.Limit:
            pass
        now = (bytes(m.video()), m.mode, tuple(m.inks), m.crtc[1], m.crtc[6])
        if now != last and not entered[0]:
            last = now
            shot()
    # ★ od vstupu `$2000` jen zastávky
    stored = [0]
    m.traps[STORE] = lambda mm: stored.__setitem__(0, stored[0] + 1)
    m.run(stop={READ}, limit_us=5_000_000)
    shot('loader')
    times = {'loader': m.us}
    m.step()
    part = Q['count'] // 10
    for n in range(1, 10):
        m.run(until=lambda mm: stored[0] >= n * part, limit_us=400_000_000)
        # po uložení bajtu: zarážka je před instrukcí, která ho ukládá
        m.step()
        shot('part', stored=stored[0])
    m.run(stop={RETURNS[0]}, limit_us=400_000_000)
    shot('screen', stored=stored[0])
    times['screen'] = m.us
    m.run(stop={READ}, limit_us=5_000_000)
    shot('program')
    times['program'] = m.us
    m.step()
    m.run(stop={Q['entry']}, limit_us=400_000_000)
    shot('start')
    times['start'] = m.us
    json.dump({'shots': shots, 'times': times, 'keys': [[a, w, list(k)] for a, w, k in events]},
              open(os.path.join(OUT, 'screens.json'), 'w'))
    return 'screens', len(shots), times


def run(kind):
    return screens() if kind == 'screens' else one(kind)


def main():
    os.makedirs(OUT, exist_ok=True)
    kinds = sys.argv[1:] or KINDS + ['screens']
    with multiprocessing.Pool(6) as pool:
        for r in pool.imap_unordered(run, kinds):
            print(*r, flush=True)


if __name__ == '__main__':
    main()
