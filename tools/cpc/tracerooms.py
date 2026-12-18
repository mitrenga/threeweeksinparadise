#!/usr/bin/env python3
"""Stavba místností originálu CPC v simulátoru → `build/cpc/rooms/rooms.json`.

    ./tools/cpc/tracerooms.py

Rutiny originálu se volají po jedné nad stavem stroje po nahrání kazety
(`tools/cpc/simlib.py`, `call()`), kód se nezáplatuje – místnost a příznaky
se nastaví zápisem do dat:

- **start hry v místnosti n** (`$3344`, všech 31 místností): po startu
  `$3BF0` (zastávka na `$334E`) se přepíše `($0062)`; videopaměť po mazání
  `$5ED3`, po panelu (`$3357`), buffer herní plochy po stavbě místnosti
  (`$4BE6` – před přenosem na obrazovku), videopaměť po přenosu a všechno,
  co program zapsal. Pak vrchol hlavní smyčky `$307D`: `$6D09`, `$31BD`
- **varianty s příznakem**: seznam místnosti má podmínky `$FE n v` (bajt,
  na který ukazuje n-té slovo tabulky `$48DB`, se musí rovnat v) – každá
  taková místnost ve všech kombinacích „rovná se / o jednu víc / s bitem 7“;
  ★ místnost 21 je tmavá, dokud předmět 0 leží, kde ležel (`($0097)` =
  `$32`) – i s předmětem jinde
- **průchod scény**: z hlavní smyčky `$3087` to, co skládá obraz – `$3285`
  (fronta tisků), `$58F7` (předměty za Wallym), `$58CE` (Wally), `$58FE`
  (předměty před ním), `$6DC7` (fronta tisků do bufferu a špinavé obdélníky
  na obrazovku), `$3211` (zpoždění podle počtu spritů), `$6D09` (mazání
  spritů z bufferu), `$31BD`; videopaměť po `$6DC7` a zápisy po všem.
  V každé místnosti dvakrát: jak hra začíná a s Wallym otočeným (`$5880`)
- **přechod do další místnosti** (`$4B3B` z obrazovky místnosti n do
  n + 1) a průchod v ní

★ **Rutiny místností se nevolají**: tabulky `$5AF4` a `$5AB6` volá jen
hlavní smyčka (`$4468`, `$4478`) – zvířata a zařízení, kód CPC-M4 a CPC-M5.
Stavba místnosti `$4B3B` je nevolá (verze ZX ano). Místnosti CPC-M2 jsou
tedy kulisy, předměty, Wally a panel.

Vedle toho zapíše `build/cpc/rooms/reads.json`: adresy dat, která stavba
četla (vstup `tools/cpc/dumprooms.py`), a `pcs.json` (pokrytí kódu).
"""
import itertools, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rooms')
ROOMS = 31
ROOM = 0x0062
START, STARTED, PANEL_DONE = 0x3344, 0x334E, 0x3357
BUILD, BUILT = 0x4B3B, 0x4BE6
LISTS, WORDS = 0x47F1, 0x48DB
ERASE, ROWS, ROWS_FLAG = 0x6D09, 0x31BD, 0x0094
PASS = (0x3285, 0x58F7, 0x58CE, 0x58FE, 0x6DC7, 0x3211, 0x6D09, 0x31BD)
SHOW = 0x6DC7
MIRROR = 0x5880
DARK_ROOM, DARK_OBJECT, DARK_VALUE = 0x15, 0x0097, 0x32


def list_address(room):
    M = S.L.memory_image()
    return M[LISTS + 2 * room] | M[LISTS + 2 * room + 1] << 8


def conditions(room):
    """Podmínky `$FE n v` v seznamu místnosti: [(adresa příznaku, v)].

    ★ `$4B5F`: položka je trojice (sloupec, řádek, prvek); `$FE n v` bere
    další položky, jen když se bajt rovná v – jinak se přeskakuje **bajt po
    bajtu** do dalšího `$FE` nebo `$FF`. Tady se seznam čte s podmínkami
    splněnými (všechny položky)."""
    M = S.L.memory_image()
    p, out = list_address(room), []
    while M[p] != 0xFF:
        if M[p] == 0xFE:
            w = WORDS + 2 * M[p + 1]
            out.append((M[w] | M[w + 1] << 8, M[p + 2]))
        p += 3
    return out


def writes(m):
    return [[a, v] for a, v in S.game_writes(m).items()]


def build(m, address, stops, shots):
    def built(m):
        shots['buffer'] = S.b64(m.peek(S.BUFFER[0], S.BUFFER[1] - S.BUFFER[0]))

    stops = dict(stops)
    stops[BUILT] = built
    S.call(m, address, stops=stops)
    shots['screen'] = S.b64(m.video())


def top(m):
    """Vrchol hlavní smyčky `$307D`–`$3084` před prvním průchodem."""
    S.call(m, ERASE)
    S.call(m, ROWS)
    m.poke(ROWS_FLAG, 0)        # `XOR A` / `LD ($0094),A` na `$3083`


def one_pass(m, mirror):
    m.mem.recent.clear()
    if mirror:
        S.call(m, MIRROR)
    shown = None
    for address in PASS:
        S.call(m, address)
        if address == SHOW:
            shown = S.b64(m.video())
    return {'mirror': mirror, 'screen': shown, 'writes': writes(m)}


def main():
    os.makedirs(OUT, exist_ok=True)
    reads, cases, pcs = set(), [], set()
    for room in range(ROOMS):
        conds = conditions(room)
        variants = [()]
        if conds:
            variants += list(itertools.product(*[((a, v), (a, (v + 1) & 255), (a, (v ^ 0x80))) for a, v in conds]))
        if room == DARK_ROOM:
            variants += [((DARK_OBJECT, DARK_ROOM),), ((DARK_OBJECT, 0),)]
        for index, flags in enumerate(variants):
            m = S.machine('start')
            shots = {}

            def started(m):
                shots['cleared'] = S.b64(m.video())
                m.poke(ROOM, room)
                # první varianta je stav po startu, příznaky se nemění
                for a, v in flags:
                    m.poke(a, v)

            def panel(m):
                shots['panel'] = S.b64(m.video())

            build(m, START, {STARTED: started, PANEL_DONE: panel}, shots)
            top(m)
            case = {'kind': 'start', 'room': room, 'flags': [[a, v] for a, v in flags],
                    'writes': writes(m)}
            case.update(shots)
            case['passes'] = [one_pass(m, False), one_pass(m, True)]
            reads |= S.game_reads(m)
            cases.append(case)
            pcs |= m.pcs
            if index:
                continue
            # přechod do další místnosti z téhle obrazovky
            nxt = (room + 1) % ROOMS
            m.mem.recent.clear()
            m.poke(ROOM, nxt)
            shots = {}
            build(m, BUILD, {}, shots)
            case = {'kind': 'change', 'from': room, 'room': nxt, 'writes': writes(m)}
            case.update(shots)
            case['passes'] = [one_pass(m, False)]
            reads |= S.game_reads(m)
            cases.append(case)
            pcs |= m.pcs
        print('místnost %2d: seznam $%04X, %d variant' % (room, list_address(room), len(variants)))
    json.dump({'cases': cases}, open(os.path.join(OUT, 'rooms.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    print('%d případů -> build/cpc/rooms/rooms.json, %d čtených adres -> reads.json'
          % (len(cases), len(reads)))


if __name__ == '__main__':
    main()
