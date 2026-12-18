#!/usr/bin/env python3
"""Běh originálu CPC v simulátoru se skriptem kláves.

    tools/cpc/playtrace.py [--script JMÉNO] [--seconds N] [--shots DIR] [--every S]

Skript je seznam `(čas v sekundách od startu programu, klávesy)`; od toho
času platí, dokud nepřijde další. Klávesy jsou jména z `KEYS` (číslo klávesy
= řada matice × 8 + bit). Hotové skripty jsou v `SCRIPTS`; nástroje
(`mkasm.py`, `tracecadence.py`) si je berou odsud.

Stroj startuje ze stavu po nahrání kazety (`build/cpc/state-start.pkl`), čas
je čas simulátoru v mikrosekundách stroje.

Klávesy hry (`sources/docs/cpc/hw_notes.md`): `O` vlevo, `P` vpravo, mezerník
skok, kterákoli z `A S D F G H J K L` akce, `1` a `2` kapsy, `ESC` pauza,
`CTRL` + `SHIFT` + `ESC` znovu od úvodu; joystick vlevo / vpravo / střelba.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

KEYS = {'UP': 0, 'RIGHT': 1, 'DOWN': 2, 'LEFT': 8, 'SPACE': 47, 'ESC': 66, 'RETURN': 18,
        'SHIFT': 21, 'CTRL': 23, 'O': 34, 'P': 27, 'A': 69, 'S': 60, 'D': 61, 'F': 53,
        'G': 52, 'H': 44, 'J': 45, 'K': 37, 'L': 36, 'T': 51, '1': 64, '2': 65,
        'JOY_UP': 72, 'JOY_DOWN': 73, 'JOY_LEFT': 74, 'JOY_RIGHT': 75, 'JOY_FIRE': 76}
LEFT, RIGHT, JUMP, ACTION = 'O', 'P', 'SPACE', 'A'


def walk(start, seconds, seed=1, left=LEFT, right=RIGHT, jump=JUMP, action=ACTION, pockets=True):
    """Chůze sem a tam se skoky, akcí a kapsami – vlastní LCG, ať je běh
    opakovatelný."""
    out, t, x = [], start, seed
    while t < start + seconds:
        x = (x * 1103515245 + 12345) & 0x7FFFFFFF
        keys = [right if (x >> 8) & 3 else left]
        if (x >> 12) % 5 == 0:
            keys.append(jump)
        if (x >> 20) % 7 == 0:
            keys.append(action)
        if pockets and (x >> 24) % 11 == 0:
            keys.append('1' if x & 0x10000 else '2')
        out.append((t, keys))
        t += 0.3 + ((x >> 16) % 20) / 10
    return out


START = [(2.0, ['SPACE']), (2.5, [])]       # klávesa na úvodní obrazovce → hra
SCRIPTS = {
    # bez kláves: úvodní obrazovka s hudbou dokola
    'title': [],
    'game': START + walk(5, 3600, 1),
    'game2': START + walk(5, 3600, 7),
    'game3': START + walk(5, 3600, 23, action='K'),
    'left': START + walk(5, 3600, 31, left=RIGHT, right=LEFT),
    'right': START + [(5, [RIGHT])],
    'idle': START,
    'joy': START + walk(5, 3600, 5, 'JOY_LEFT', 'JOY_RIGHT', 'JOY_FIRE'),
    # pauza a návrat na úvod
    'esc': START + walk(5, 20, 3) + [(25, ['ESC']), (25.5, []), (30, ['SPACE']), (30.5, [])]
           + walk(31, 20, 9) + [(51, ['CTRL', 'SHIFT', 'ESC']), (51.5, []), (60, ['SPACE']), (60.5, [])]
           + walk(63, 3600, 11),
    # schovaná volba: K + A + T + H
    'cheat': START + [(5, ['K', 'A', 'T', 'H']), (5.5, [])] + walk(6, 3600, 13),
}


def play(script, seconds, machine=None, on_time=None, every=1.0):
    """Přehraje skript; `on_time(machine, t)` se volá každých `every` sekund."""
    m = machine or S.machine(track=False)
    if m.pcs is None:
        m.pcs = set()
    m.log_ports = False
    t0 = m.us
    events = sorted(script, key=lambda e: e[0])
    marks = sorted({e[0] for e in events} | {k * every for k in range(1, int(seconds / every) + 1)} | {seconds})
    for t in marks:
        if t > seconds:
            break
        left = t0 + int(t * 1_000_000) - m.us
        if left > 0:
            m.run_us(left)
        for et, keys in events:
            if et == t:
                m.release()
                m.press(*[KEYS[k] for k in keys])
        if on_time and abs(t / every - round(t / every)) < 1e-9:
            on_time(m, t)
        del m.ga[:], m.psg_log[:], m.crtc_log[:]
    return m


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--script', default='game', choices=sorted(SCRIPTS))
    ap.add_argument('--seconds', type=float, default=60)
    ap.add_argument('--shots', help='adresář na snímky PNG')
    ap.add_argument('--every', type=float, default=5.0)
    a = ap.parse_args()
    import cpcscreen

    def shot(m, t):
        print('%6.1f s  PC $%04X  pokrytí %d' % (t, m.r[S.PC], len(m.pcs)))
        if a.shots:
            os.makedirs(a.shots, exist_ok=True)
            cpcscreen.machine_png(os.path.join(a.shots, '%s_%05.1f.png' % (a.script, t)), m)
    play(SCRIPTS[a.script], a.seconds, on_time=shot, every=a.every)


if __name__ == '__main__':
    main()
