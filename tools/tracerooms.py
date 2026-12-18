#!/usr/bin/env python3
"""Stavba místností originálu v simulátoru → `build/rooms/rooms.json`.

    ./tools/tracerooms.py

Rutiny originálu se volají po jedné nad obrazem paměti (`tools/simlib.py`),
kód se nezáplatuje – místnost a příznaky se nastaví zápisem do dat:

- **start hry v místnosti n** (`$BCCF`, všech 31 místností): po startu
  `$C579` (zastávka na `$BCD8`) se přepíše `($F6CD)`; videopaměť po mazání,
  po panelu (`$BCE1`), buffery po stavbě místnosti (`$D5D7`), videopaměť po
  každém ze čtyř kroků stírání `$D4BE` (`$D50B`) a všechno, co program
  zapsal
- **varianty s příznakem**: seznam místnosti má podmínky `$FE n v` (bajt,
  na který ukazuje n-té slovo tabulky `$D23C`, se musí rovnat v) – každá
  taková místnost ve všech kombinacích „rovná se / nerovná se“
- **průchod scény**: z hlavní smyčky `$BBBA` to, co skládá obraz –
  `$D52F`, `$E4A9`, `$E269`, `$C217`, `$E4B0`, `$D50F`, `$E17E`;
  videopaměť po `$D50F` a zápisy po všem. V každé místnosti dvakrát:
  s barvou Wallyho a bez ní (`$F6CF`)
- **přechod do další místnosti** (`$D53F` z obrazovky místnosti n do
  n + 1) a průchod v ní

★ **Rutiny místností se nevolají**: stavba `$D53F` i hlavní smyčka volají
rutiny místnosti z tabulek `$E6D8` a `$E69A` – zvířata a zařízení, kód M4
a M5. Tabulky jsou data; nástroj je před voláním přepíše na prázdnou
rutinu `$D196` (`pokes` v záznamu). Místnosti M2 jsou tedy kulisy,
předměty, Wally a panel.

Vedle toho zapíše `build/rooms/reads.json`: adresy dat, která stavba četla
(vstup `tools/dumprooms.py`).
"""
import itertools, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rooms')
ROOMS = 31
ROOM, COLOUR_OFF = 0xF6CD, 0xF6CF
START, STARTED, PANEL_DONE = 0xBCCF, 0xBCD8, 0xBCE1
BUILD, BUILT, WIPE_STEP = 0xD53F, 0xD5D7, 0xD50B
LISTS, WORDS = 0xC977, 0xD23C
ROUTINES, EMPTY = (0xE6D8, 0xE69A), 0xD196
PASS = (0xD52F, 0xE4A9, 0xE269, 0xC217, 0xE4B0, 0xD50F, 0xE17E)
SHOW = 0xD50F
BUFFER, ATTRIBUTES = (0x5B00, 0x6B00), (0xF700, 0xFB00)


def list_of(room):
    """★ `$D577`: který seznam místnost staví."""
    a = room
    if a >= 9:
        if a < 12:
            a = 8
        if a == 0x15:
            a = 2
    return a


def list_address(index):
    M = S.L.memory_image()
    p = LISTS
    for _ in range(index):
        while M[p] != 0xFF:
            p += 1
        p += 1
    return p


def conditions(room):
    """Podmínky `$FE n v` v seznamu místnosti: [(adresa příznaku, v)]."""
    M = S.L.memory_image()
    p = list_address(list_of(room))
    out = []
    while M[p] != 0xFF:
        if M[p] == 0xFE:
            w = WORDS + 2 * M[p + 1]
            out.append((M[w] | M[w + 1] << 8, M[p + 2]))
        p += 3
    return out


def quiet(mem):
    """Tabulky rutin místností na prázdnou rutinu; vrátí zápisy."""
    pokes = []
    for table in ROUTINES:
        for i in range(ROOMS):
            pokes += [[table + 2 * i, EMPTY & 255], [table + 2 * i + 1, EMPTY >> 8]]
    for a, v in pokes:
        mem.poke(a, v)
    return pokes


def writes(mem):
    return [[a, v] for a, v in S.game_writes(mem).items()]


def build(sim, mem, address, stops, shots):
    shots['wipe'] = []

    def built(sim, mem):
        shots['buffer'] = S.b64(mem.peek(BUFFER[0], BUFFER[1] - BUFFER[0]))
        shots['attributes'] = S.b64(mem.peek(ATTRIBUTES[0], ATTRIBUTES[1] - ATTRIBUTES[0]))

    stops = dict(stops)
    stops[BUILT] = built
    stops[WIPE_STEP] = lambda s, m: shots['wipe'].append(S.b64(m.screen()))
    S.call(sim, mem, address, stops=stops)
    shots['screen'] = S.b64(mem.screen())


def one_pass(sim, mem, colour_off):
    mem.recent.clear()
    mem.poke(COLOUR_OFF, colour_off)
    shown = None
    for address in PASS:
        S.call(sim, mem, address)
        if address == SHOW:
            shown = S.b64(mem.screen())
    return {'colourOff': colour_off, 'screen': shown, 'writes': writes(mem)}


def main():
    os.makedirs(OUT, exist_ok=True)
    reads, cases, pcs = set(), [], set()
    for room in range(ROOMS):
        conds = conditions(room)
        variants = [()]
        if conds:
            variants += list(itertools.product(*[((a, v), (a, (v + 1) & 255), (a, (v ^ 0x80))) for a, v in conds]))
        for index, flags in enumerate(variants):
            sim, mem = S.machine()
            pokes = quiet(mem)
            shots = {}

            def started(sim, mem):
                shots['cleared'] = S.b64(mem.screen())
                mem.poke(ROOM, room)
                # první varianta je stav po startu, příznaky se nemění
                for a, v in flags:
                    mem.poke(a, v)

            def panel(sim, mem):
                shots['panel'] = S.b64(mem.screen())

            build(sim, mem, START, {STARTED: started, PANEL_DONE: panel}, shots)
            case = {'kind': 'start', 'room': room, 'pokes': pokes,
                    'flags': [[a, v] for a, v in flags],
                    'writes': writes(mem)}
            case.update(shots)
            reads |= S.game_reads(mem)
            case['passes'] = [one_pass(sim, mem, 0), one_pass(sim, mem, 1)]
            reads |= S.game_reads(mem)
            cases.append(case)
            pcs |= mem.pcs
            if index:
                continue
            # přechod do další místnosti z téhle obrazovky
            nxt = (room + 1) % ROOMS
            mem.recent.clear()
            mem.poke(ROOM, nxt)
            mem.poke(COLOUR_OFF, 0)
            shots = {}
            build(sim, mem, BUILD, {}, shots)
            case = {'kind': 'change', 'from': room, 'room': nxt, 'writes': writes(mem)}
            case.update(shots)
            case['passes'] = [one_pass(sim, mem, 0)]
            reads |= S.game_reads(mem)
            cases.append(case)
            pcs |= mem.pcs
        print('mistnost %2d: seznam %2d, %d variant' % (room, list_of(room), len(variants)))
    json.dump({'cases': cases}, open(os.path.join(OUT, 'rooms.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    print('%d pripadu -> build/rooms/rooms.json, %d ctenych adres -> reads.json'
          % (len(cases), len(reads)))


if __name__ == '__main__':
    main()
