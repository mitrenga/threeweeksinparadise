#!/usr/bin/env python3
"""Obrazovky originálu mimo hru z běhu → `build/ref/` pro `matchscreen`.

    ./tools/mksnapshot.sh && ./tools/tracescreen.py

Pustí předlohu od startu programu (`build/threeweeks.z80`, PC `$F6A6`) se
spornou pamětí (SkoolKit CCMIOSimulator) a zastavuje ji na adresách, kde je
obrazovka hotová:

- **úvod** (`$F6A6` → `$F7AF`): 18 opakování, v každém dvě fáze gorily –
  `$F7D6` (fáze A vytištěná) a `$F7ED` (fáze B). Videopaměť na každé
  zastávce → `title_a.scr`, `title_b.scr` (všech 18 musí být stejných)
  a čas zastávek v T-stavech → `title.json` (z toho jsou délky fází)
- konec animace `$F7FE` a začátek hudby `$F813`; klávesa hudbu ukončí
- **menu ovládání** (`$BBA5`): `$BAE5` je čekání na klávesu po vytištění –
  výchozí volba → `menu_keyboard.scr`, po `1` → `menu_sinclair.scr`, po `2`
  → `menu_kempston.scr`, po `3` zase klávesnice (musí být stejná jako první)

Klávesy se drží, dokud program nedojde na další zastávku.
"""
import contextlib, io, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import playtrace as P    # noqa: E402
import twiplib as L       # noqa: E402

PHASE_A, PHASE_B = 0xF7D6, 0xF7ED       # `LD A,$07` před cvaknutím po tisku fáze
ANIMATION_END, TUNE = 0xF7FE, 0xF813
MENU, MENU_WAIT, MENU_CHOICE = 0xBBA5, 0xBAE5, 0xBB0D
ITERATIONS = 18
CONTROL = 0xB958                        # ★ zvolené ovládání


def main():
    from skoolkit.ccmiosimulator import CCMIOSimulator
    snapshot = P.Snapshot.get(L.SNAPSHOT)
    if snapshot is None:
        raise SystemExit('chybi %s (tools/mksnapshot.sh)' % L.SNAPSHOT)
    sim = P.from_snapshot(CCMIOSimulator, snapshot, {}, {'ay': [None] * 16},
                          {'fast_djnz': False, 'fast_ldir': False}, None)
    tracer = P.Tracer(sim, snapshot.border, snapshot.out7ffd, snapshot.outfffd,
                      list(snapshot.ay), snapshot.outfe, True)
    sim.set_tracer(tracer)
    r = sim.registers
    held = [None]
    frames = [0]

    def draw(scr, frame, border, keyboard):
        frames[0] = frame
        for i in range(8):
            keyboard[i] = 0
        if held[0]:
            row, bit = P.KEYS[held[0]]
            keyboard[P.ROWS[row]] |= 1 << bit
        return frame < 20000

    pc = [snapshot.pc]

    def run_to(address, key=None):
        held[0] = key
        with contextlib.redirect_stdout(io.StringIO()):
            tracer.run(pc[0], address, 0, 0, False, draw, None, None, None, '$', '04X', '04X')
        if r[24] != address:
            raise SystemExit('program nedosel na $%04X (PC $%04X, snimek %d)' % (address, r[24], frames[0]))
        pc[0] = r[24]
        held[0] = None
        return r[25]

    def screen():
        return bytes(sim.memory[0x4000:0x5B00])

    ref = os.path.join(L.BUILD, 'ref')
    os.makedirs(ref, exist_ok=True)

    def save(name, scr):
        with open(os.path.join(ref, name + '.scr'), 'wb') as f:
            f.write(scr)

    start = r[25]
    stops = []
    shots = {}
    for n in range(ITERATIONS):
        for name, address in (('a', PHASE_A), ('b', PHASE_B)):
            t = run_to(address)
            stops.append(t - start)
            scr = screen()
            if name in shots and shots[name] != scr:
                raise SystemExit('faze %s v opakovani %d je jina nez v prvnim' % (name, n + 1))
            shots[name] = scr
    end = run_to(ANIMATION_END) - start
    tune = run_to(TUNE) - start
    save('title_a', shots['a'])
    save('title_b', shots['b'])
    title = {'note': 'zastávky úvodu v T-stavech od startu $F6A6 (tools/tracescreen.py, CMIO)',
             'stops': stops, 'end': end, 'tune': tune}
    with open(os.path.join(ref, 'title.json'), 'w') as f:
        json.dump(title, f, indent=1, ensure_ascii=False)
        f.write('\n')
    a = [stops[i + 1] - stops[i] for i in range(0, len(stops) - 1, 2)]
    b = [stops[i + 1] - stops[i] for i in range(1, len(stops) - 1, 2)]
    print('uvod: prvni faze A po %d T; A trva %d-%d T (%.1f ms), B %d-%d T (%.1f ms); konec animace %d T = %.2f s'
          % (stops[0], min(a), max(a), sum(a) / len(a) / 3500, min(b), max(b), sum(b) / len(b) / 3500,
             end, end / 3500000))

    # klávesa ukončí hudbu (čte se mezi notami) → menu
    run_to(MENU, 'SPACE')
    run_to(MENU_WAIT)
    first = screen()
    control = {sim.memory[CONTROL]: 'keyboard'}
    save('menu_keyboard', first)
    names = {'1': 'sinclair', '2': 'kempston', '3': 'keyboard'}
    for key in '123':
        run_to(MENU_CHOICE, key)
        run_to(MENU_WAIT)
        scr = screen()
        print('menu po %s: ovladani ($B958) = %d' % (key, sim.memory[CONTROL]))
        if key == '3':
            if scr != first:
                raise SystemExit('menu po 3 neni stejne jako vychozi')
        else:
            save('menu_' + names[key], scr)
    print('-> %s (title_a, title_b, title.json, menu_keyboard, menu_sinclair, menu_kempston)' % ref)


if __name__ == '__main__':
    main()
