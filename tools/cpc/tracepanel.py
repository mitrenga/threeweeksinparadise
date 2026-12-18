#!/usr/bin/env python3
"""Panel originálu CPC v simulátoru → `build/cpc/panel/panel.json`.

    ./tools/cpc/tracepanel.py

Rutiny originálu se volají nad stavem stroje po nahrání kazety
(`tools/cpc/simlib.py`), kód se nezáplatuje, nesené předměty se nastaví
zápisem do dat:

- **panel po startu hry**: mazání `$5ED3`, start `$3BF0`, panel `$393A`
  (rám, dvě postavy po dvou spritech, čtyři lebky životů, okno s hladinou
  `$3905`, dvakrát `NOTHING`) – celá videopaměť a zápisy
- **nesené předměty** `$4AB6` (příznak `$0076`): všech 21 × 21 dvojic
  `($2E7B)`, `($2E7C)` z 20 předmětů a `$FF` (nic), každá z panelu po
  startu – videopaměť a zápisy; a bez příznaku (nic se nestane)
- **jména s podmínkou**: jména předmětů `$5987` mají kód `$FC n` (bajt, na
  který ukazuje n-té slovo tabulky `$48DB`) – `BLUNT` / `SHARP AXE`,
  `EMPTY` / `FULL` …; každý takový předmět i s příznakem 1 a `$80`

★ Mazání řádků jmen (`$4AA5`) tiskne perem, které zbylo v registru C;
tiskne prázdný znak, takže na peru nesejde. Nástroj dává C = `$0F`.

Vedle toho `build/cpc/panel/reads.json`: adresy dat, která panel četl
(vstup `tools/cpc/dumppanel.py`).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'panel')
CLEAR, START, PANEL, POCKETS = 0x5ED3, 0x3BF0, 0x393A, 0x4AB6
POCKET, ASK = 0x2E7B, 0x0076
NAMES, WORDS, OBJECTS, NOTHING = 0x5987, 0x48DB, 20, 0xFF
PEN = 0x0F


def names():
    """Jména předmětů: [(začátek, konec za `$FF`)]."""
    M = S.L.memory_image()
    out, p = [], NAMES
    for item in range(OBJECTS):
        start = p
        while M[p] != 0xFF:
            p += 1
        p += 1
        out.append((start, p))
    return out


def name_flags():
    """Příznaky `$FC n` ve jménech předmětů: {předmět: [adresa]}."""
    M = S.L.memory_image()
    out = {}
    for item, (start, end) in enumerate(names()):
        p = start
        while p < end:
            if M[p] == 0xFC:
                w = WORDS + 2 * M[p + 1]
                out.setdefault(item, []).append(M[w] | M[w + 1] << 8)
                p += 1
            p += 1
    return out


def started():
    m = S.machine('start')
    for routine in (CLEAR, START, PANEL):
        S.call(m, routine)
    return m


def main():
    os.makedirs(OUT, exist_ok=True)
    m = started()
    reads = S.game_reads(m)
    start = {'screen': S.b64(m.video()), 'writes': [[a, v] for a, v in S.game_writes(m).items()]}
    flags = name_flags()
    ids = list(range(OBJECTS)) + [NOTHING]
    combos = [(a, b, []) for a in ids for b in ids]
    for item, addresses in sorted(flags.items()):
        for address in addresses:
            for value in (1, 0x80):
                combos.append((item, NOTHING, [[address, value]]))
                combos.append((NOTHING, item, [[address, value]]))
    cases, pcs = [], set(m.pcs)
    base = m.state()
    for first, second, pokes in combos:
        for ask in ((1, 0) if (first, second) == (3, 7) else (1,)):
            m.restore(base)
            all_pokes = [[POCKET, first], [POCKET + 1, second], [ASK, ask]] + pokes
            for a, v in all_pokes:
                m.poke(a, v)
            m.mem.recent.clear()
            S.call(m, POCKETS, regs={'C': PEN})
            cases.append({'pokes': all_pokes, 'pen': PEN, 'screen': S.b64(m.video()),
                          'writes': [[a, v] for a, v in S.game_writes(m).items()]})
            reads |= S.game_reads(m)
            pcs |= m.pcs
    json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump({'start': start, 'cases': cases}, open(os.path.join(OUT, 'panel.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    print('%d případů (%d jmen s podmínkou) -> build/cpc/panel/panel.json, %d čtených adres'
          % (len(cases), len(flags), len(reads)))


if __name__ == '__main__':
    main()
