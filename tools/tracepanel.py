#!/usr/bin/env python3
"""Panel originálu v simulátoru → `build/panel/panel.json`.

    ./tools/tracepanel.py

Rutiny originálu se volají nad obrazem paměti (`tools/simlib.py`), kód se
nezáplatuje, nesené předměty se nastaví zápisem do dat:

- **panel po startu hry**: mazání `$A4C9`, start `$C579`, panel `$C2F9`
  (rám, dvě postavy, čtyři obličeje životů, okno s hladinou, `NOTHING.`) –
  celá videopaměť a zápisy
- **nesené předměty** `$D42D` (příznak `$F6E1`): všech 21 × 21 dvojic
  `($B934)`, `($B935)` z 20 předmětů a `$FF` (nic), každá z panelu po
  startu – videopaměť a zápisy; a bez příznaku (nic se nestane)
- **jména s podmínkou**: jména předmětů `$E562` mají kód `$FC n` (bajt, na
  který ukazuje n-té slovo tabulky `$D23C`) – `BLUNT` / `SHARP AXE`,
  `EMPTY` / `FULL` …; každý takový předmět i s příznakem 1

Vedle toho `build/panel/reads.json`: adresy dat, která panel četl (vstup
`tools/dumppanel.py`).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'panel')
CLEAR, START, PANEL, POCKETS = 0xA4C9, 0xC579, 0xC2F9, 0xD42D
POCKET, ASK = 0xB934, 0xF6E1
NAMES, NAMES_END, WORDS, OBJECTS, NOTHING = 0xE562, 0xE69A, 0xD23C, 20, 0xFF


def name_flags():
    """Příznaky `$FC n` ve jménech předmětů: {předmět: [adresa]}."""
    M = S.L.memory_image()
    out, p = {}, NAMES
    for item in range(OBJECTS):
        while M[p] != 0xFF:
            if M[p] == 0xFC:
                w = WORDS + 2 * M[p + 1]
                out.setdefault(item, []).append(M[w] | M[w + 1] << 8)
                p += 1
            p += 1
        p += 1
    return out


def started():
    sim, mem = S.machine()
    for routine in (CLEAR, START, PANEL):
        S.call(sim, mem, routine)
    return sim, mem


def main():
    os.makedirs(OUT, exist_ok=True)
    sim, mem = started()
    reads = S.game_reads(mem)
    start = {'screen': S.b64(mem.screen()), 'writes': [[a, v] for a, v in S.game_writes(mem).items()]}
    flags = name_flags()
    ids = list(range(OBJECTS)) + [NOTHING]
    combos = [(a, b, []) for a in ids for b in ids]
    for item, addresses in sorted(flags.items()):
        for address in addresses:
            for value in (1, 0x80):
                combos.append((item, NOTHING, [[address, value]]))
                combos.append((NOTHING, item, [[address, value]]))
    cases, pcs = [], set(mem.pcs)
    for first, second, pokes in combos:
        for ask in ((1, 0) if (first, second) == (3, 7) else (1,)):
            sim, mem = started()
            all_pokes = [[POCKET, first], [POCKET + 1, second], [ASK, ask]] + pokes
            for a, v in all_pokes:
                mem.poke(a, v)
            mem.recent.clear()
            S.call(sim, mem, POCKETS)
            cases.append({'pokes': all_pokes, 'screen': S.b64(mem.screen()),
                          'writes': [[a, v] for a, v in S.game_writes(mem).items()]})
            reads |= S.game_reads(mem)
            pcs |= mem.pcs
    json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump({'start': start, 'cases': cases}, open(os.path.join(OUT, 'panel.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    print('%d pripadu (%d jmen s podminkou) -> build/panel/panel.json, %d ctenych adres'
          % (len(cases), len(flags), len(reads)))


if __name__ == '__main__':
    main()
