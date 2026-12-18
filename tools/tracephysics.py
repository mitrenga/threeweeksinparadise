#!/usr/bin/env python3
"""Hlavní smyčka originálu průchod po průchodu → `build/physics/*.json`.

    ./tools/tracephysics.py [--list] [záznam …]

Originál běží v simulátoru od startu hry `$BCCF` a hlavní smyčkou `$BBBA`
se skriptem kláves (`tools/simlib.py`). Záznam = jeden běh; po každém
průchodu (příchod na `$BBBA`) se zapíše:

- klávesy průchodu: `L` vlevo (O), `R` vpravo (P), `U` nahoru (A), `J` skok
  (M), `1` `2` kapsy, `3` barva Wallyho, `5` hudba, `X` = D + P + SYMBOL
  SHIFT (★ schovaná volba `$BC0D`: při ztrátě života vypne ubírání životů),
  `Q` = CAPS SHIFT + SPACE (návrat do menu)
- **události v pořadí**: `f` obraz hotový (`$D50F` zkopírovala buffer) a `w`
  krok stírání `$D4BE` – oboje s otiskem videopaměti; `s` zvuk (adresa
  rutiny a A: efekt `$A741`, kapsy `$A8EE`, `$A91E`, nota hudby `$F49C`);
  každá s časem v T-stavech od začátku průchodu
- **každý bajt paměti `$4000`–`$FFCD`, který se průchodem změnil**
- délka průchodu v T-stavech

**M3 je hlavní smyčka bez rutin místností** (`MILNIKY.md`): tabulky
`$E6D8` a `$E69A` (31 + 31 slov – zvířata a zařízení, kód M4 / M5) jsou
přepsané na prázdnou rutinu `$D196`. Je to zápis do dat; **kód se
nezáplatuje nikde**. Všechno ostatní se nastavuje zápisem do dat po startu
`$C579` (`pokes`: místnost, kapsy, příznaky) a uprostřed záznamu před
průchodem (`at`: co v celé hře dělají rutiny místností – ztráta života
`$F6C6`, šplhání `$F6D6`, běžící text, meze pohybu `$B93F`).

Běh končí po posledním průchodu skriptu, příchodem na konec hry `$BB90`
(životy došly), nebo na menu `$BBA5`. Vedle záznamů zapíše
`build/physics/reads.json` (adresy dat, která hra četla – vstup
`tools/dumpgame.py`), `pcs.json` a vypíše pokrytí instrukcí kódu M3.
"""
import argparse, json, os, random, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracerooms                                                 # noqa: E402
from skoolkit.simutils import A, PC, SP, T                        # noqa: E402

OUT = os.path.join(S.L.BUILD, 'physics')
START, PLACED, LOOP, GAME_OVER, MENU = 0xBCCF, 0xBCDE, 0xBBBA, 0xBB90, 0xBBA5
# návrat z `$D50F` (hlavní smyčka a sekvence ztráty života)
SHOWN = (0xBBE7, 0xBE5E)
WIPE_STEP = 0xD50B
# zvukové rutiny: adresa → co se zapíše jako parametr
SOUNDS = (0xA741, 0xA8EE, 0xA91E, 0xF49C)
NOTE = 0xF4CA
PAUSE = 0xA4B0
ROOM, WALLY_X, WALLY_Y = 0xF6CD, 0xF6AB, 0xF6AC
POCKETS = 0xB934
# co se porovnává: videopaměť, buffery, program a data hry až po zásobník
RANGE = (0x4000, S.GAME_STACK[0])

# kód M3 (pro výpis pokrytí): rutiny, které převod `app/zx/gameLogic.js` má.
# Bez větví joysticků (ovládání je remaku) a bez pauzy `$A4B0`
M3_CODE = ((0xB959, 0xB99B), (0xB9C9, 0xB9FA), (0xBBBA, 0xBC0D), (0xBC0D, 0xBC35),
           (0xBCE4, 0xBD28), (0xBD49, 0xBD62), (0xBD96, 0xBE94), (0xBEC5, 0xC084),
           (0xC095, 0xC217), (0xC296, 0xC2C4), (0xC367, 0xC46B), (0xC48F, 0xC579),
           (0xCEA5, 0xCF34), (0xD284, 0xD2A7), (0xD3C8, 0xD407),
           (0xD5DD, 0xD744), (0xD821, 0xD862), (0xDF0D, 0xDFEC), (0xE11D, 0xE13A),
           (0xF4D1, 0xF518))
# větve ovládání joystickem, klávesa `4` (pauza) a akce 2 skriptů (skok na
# adresu z tabulky `$D23C` – není v žádném skriptu a tabulka má jen adresy dat)
NOT_CONVERTED = ((0xD5EA, 0xD601), (0xD61B, 0xD632), (0xD687, 0xD69E), (0xD6C4, 0xD6DB),
                 (0xBE80, 0xBE83), (0xBF98, 0xBF9D))

KEYS = {'L': [(0xDF, 1)], 'R': [(0xDF, 0)], 'U': [(0xFD, 0)], 'J': [(0x7F, 2)],
        '1': [(0xF7, 0)], '2': [(0xF7, 1)], '3': [(0xF7, 2)], '5': [(0xF7, 4)],
        'X': [(0xFD, 2), (0xDF, 0), (0x7F, 1)], 'Q': [(0xFE, 0), (0x7F, 0)]}


def fnv(data):
    """Otisk FNV-1a, 32 bitů (totéž počítá `tools/matchphysics.mjs`)."""
    h = 0x811C9DC5
    for b in data:
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


class PassMemory(S.Watched):
    """`Watched`, která si navíc pamatuje zápisy jednoho průchodu."""

    def __setitem__(self, i, v):
        if isinstance(i, int):
            self.written.add(i)
            self.passed.add(i)
        bytearray.__setitem__(self, i, v)


class Ports:
    """Klávesnice podle kláves průchodu; zápisy na port se zahodí."""

    def __init__(self):
        self.keys = ''

    def read_port(self, registers, port, *rest):
        if port & 0xFF != 0xFE:
            # ★ Kempston `$1F`: nic nedrží
            return 0x00
        value = 0xFF
        for key in self.keys:
            for row, bit in KEYS[key]:
                if not (port >> 8) & (~row & 0xFF):
                    value &= ~(1 << bit) & 0xFF
        return value

    def write_port(self, registers, port, value, *rest):
        pass


def expand(keys):
    """Skript kláves [(průchodů, 'LJ'), …] → klávesy každého průchodu."""
    out = []
    for count, held in keys:
        out.extend([held] * count)
    return out


def walk(seed, passes, extra=()):
    """Náhodná procházka ze semínka: úseky chůze, skoků a stání."""
    rnd = random.Random(seed)
    choices = ['R', 'R', 'R', 'L', 'L', 'L', 'RJ', 'LJ', 'J', '', 'R', 'L', 'U', 'RU', 'LU'] + list(extra)
    out, total = [], 0
    while total < passes:
        held = rnd.choice(choices)
        count = rnd.randint(1, 60) if held in ('R', 'L') else rnd.randint(1, 12)
        out.append((count, held))
        total += count
    return out


def entries(M):
    """Kam vedou východy: místnost → [(x, y)] z akcí `goto` / `move` všech skriptů."""
    out = {}
    for room in range(D.ROOMS):
        for conds, acts in D.script(M, room)[0]:
            for name, p in acts:
                if name in ('goto', 'move'):
                    x = p[1] if p[1] != 0xFC else 0x78
                    y = p[2] if p[2] != 0xFC else 0x58
                    if (x, y) not in out.setdefault(p[0], []):
                        out[p[0]].append((x, y))
    return out


def scenarios():
    """Záznamy: jméno → {room, x, y, pokes, keys, at}."""
    M = S.L.memory_image()
    out = {}

    def add(name, keys, room=0, x=None, y=None, pokes=None, at=None):
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys,
                     'at': {int(k): v for k, v in (at or {}).items()}}

    # start hry jako originál: stání, chůze, skoky do stran, klávesy 3 a 5
    add('start', [(40, ''), (60, 'L'), (10, ''), (30, 'R'), (5, ''), (14, 'J'), (20, ''),
                  (14, 'RJ'), (30, ''), (14, 'LJ'), (30, ''), (3, '3'), (5, ''), (2, '3'), (4, ''),
                  (3, '5'), (20, 'L'), (3, '5'), (200, 'L'), (40, 'LJ'), (250, 'R'), (60, 'RJ'),
                  (40, '')])
    # dlouhé stání: mrkání postavy v panelu, hudba dokola, poutník všemi svými místnostmi
    add('stand', [(1700, '')])
    add('standquiet', [(2, '5'), (700, '')])
    # náhodné procházky od startu
    for seed in range(4):
        add('walk%d' % seed, walk(seed, 2500, ['1', '2', '3', '5', 'R1', 'L2']))
    # každá místnost: Wally na každém místě, kam do ní vede východ
    ways = entries(M)
    for room in range(D.ROOMS):
        for n, (x, y) in enumerate(ways.get(room, [(0x78, 0x58)])):
            add('room%02d%s' % (room, 'abcdefgh'[n]), walk(100 + room * 8 + n, 500, ['1', '2']),
                room=room, x=x, y=y)
    # pravidla skriptů s podmínkami: všechny splněné, a každá zvlášť nesplněná
    n = 0
    for room in range(D.ROOMS):
        for index, (conds, acts) in enumerate(D.script(M, room)[0]):
            if all(name == 'at' for name, p in conds):
                continue
            for broken in range(-1, len(conds)):
                x, y, pockets, pokes, up = 0x78, 0x58, [], [], False
                for k, (name, p) in enumerate(conds):
                    wrong = k == broken
                    if name == 'near':
                        # ★ vedle, ale nad podlahou: kde podlaha není, Wally padá pod
                        # obraz a originál si přepisuje paměť za buffery
                        x, y = p[0] + (0 if not wrong else 0x18 if p[0] < 0x80 else -0x18), p[1]
                    elif name == 'at':
                        x = (p[0] + (8 if wrong else 0)) & 0xFF if p[0] != 0xFC else x
                        y = p[1] if p[1] != 0xFC else y
                    elif name == 'carrying':
                        if not wrong:
                            pockets.append(p[0])
                    elif p[0] == 0xF6E8:
                        up = not wrong
                    else:
                        pokes.append([p[0], p[1] ^ (0x01 if wrong else 0)])
                pokes += [[POCKETS + i, obj] for i, obj in enumerate(pockets)]
                keys = [(3, ''), (6, 'U' if up else ''), (8, ''), (4, 'U' if up else '')]
                add('rule%02d_%d%s' % (room, index, '' if broken < 0 else 'abcdefgh'[broken]),
                    keys + walk(300 + n, 80), room=room, x=x, y=y, pokes=pokes)
                n += 1
    # akce 10 (`$BFCA`, druhá kopie akce 9) není v žádném skriptu: pravidlo
    # s akcí 9 a kódem akce přepsaným v datech
    for room in range(D.ROOMS):
        for index, (conds, acts) in enumerate(D.script(M, room)[0]):
            if any(name == 'res7' for name, p in acts):
                base = out['rule%02d_%d' % (room, index)]
                lo, hi = D.script_address(M, room), D.script_address(M, room + 1)
                spots = [a for a in range(lo, hi) if M[a] == 0x09 and D.word(M, M[a + 1]) == dict(acts)['res7'][0]]
                assert len(spots) == 1, spots
                out['action10'] = dict(base, pokes=base['pokes'] + [[spots[0], 0x0A]])
    for obj in range(20):
        ox, oy, oroom = M[0xE526 + 3 * obj], M[0xE527 + 3 * obj], M[0xE528 + 3 * obj] & 0x7F
        pokes = []
        if oroom == 0x32:
            # předmět, který na začátku nikde neleží: do místnosti 0
            oroom = 0
            pokes = [[0xFF80 + 4 * obj, 0]]
        wy = 0x58 if oy >= 0x60 else (oy - 0x10) & 0xFC
        add('object%02d' % obj, [(3, ''), (2, '1'), (6, 'R'), (2, '2'), (4, 'R'), (2, '1'), (3, ''),
                                 (2, '2'), (2, ''), (3, '12'), (8, 'L'), (1, '1'), (1, ''), (1, '2'),
                                 (10, 'LJ'), (3, '1'), (20, '')],
            room=oroom, x=(ox + 4) & 0xFF, y=wy, pokes=pokes)
    # meze braní (`$C192`: Wally 14 vlevo až 13 vpravo od předmětu) a výměna za
    # nesený předmět s číslem od 4 výš
    ox, oy, oroom = M[0xE526 + 3 * 3], M[0xE527 + 3 * 3], M[0xE528 + 3 * 3] & 0x7F
    for k, dx in enumerate((-15, -14, 13, 14)):
        add('take%d' % k, [(3, ''), (2, '1'), (5, ''), (2, '2'), (5, '')], room=oroom, x=(ox + dx) & 0xFF,
            y=0x58 if oy >= 0x60 else (oy - 0x10) & 0xFC)
    for held in (4, 5, 13, 18):
        add('swap%02d' % held, [(3, ''), (2, '1'), (5, 'R'), (2, '1'), (5, ''), (2, '2'), (5, '')], room=oroom,
            x=(ox + 4) & 0xFF, y=0x58 if oy >= 0x60 else (oy - 0x10) & 0xFC, pokes=[[POCKETS, held]])
    # meze podmínky „poblíž“ (`$BEE1`): pravidlo místnosti 3, Wally o 8 a o 9 vedle
    for k, dx in enumerate((-9, -8, 8, 9)):
        add('near%d' % k, [(3, ''), (4, 'U'), (10, '')], room=3, x=0x48 + dx)
    # pokládání: v místnosti smí ležet nejvýš čtyři předměty
    add('full', [(3, ''), (2, '1'), (3, 'R'), (2, '2'), (20, 'R'), (2, '1'), (2, ''), (2, '2'), (20, '')],
        pokes=[[0xFF80 + 4 * 0, 0], [0xFF80 + 4 * 1, 0], [0xFF80 + 4 * 2, 0], [POCKETS, 8], [POCKETS + 1, 9]])
    # kapsy za skoku, při šplhání nahoře (`$F6E2`) a nad podlahou se nečtou
    add('pockethigh', [(3, ''), (14, 'RJ1'), (4, '2'), (5, ''), (3, '1'), (4, ''), (6, 'U1'), (4, '2')],
        x=0xC0, pokes=[[POCKETS, 5]], at={26: [[0xF6D6, 1]]})
    # šíp: luk v jedné a ve druhé kapse, vpravo i vlevo, místnost 4 (cíl `$F6EA`),
    # místnosti, kde se nestřílí
    for room, pocket in ((0, 0), (0, 1), (4, 0), (4, 1), (9, 0), (13, 0), (18, 0), (23, 1), (7, 0), (8, 1)):
        add('arrow%02d%s' % (room, 'ab'[pocket]),
            [(3, ''), (3, 'U'), (40, ''), (5, 'L'), (2, 'U'), (60, ''), (30, 'U'), (10, 'RU'), (40, '')],
            room=room, x=0x60, pokes=[[POCKETS + pocket, 0x0E]])
    # šíp až k oběma okrajům ze všech čtyř poloh v buňce
    for k, x in enumerate((0x70, 0x72, 0x74, 0x76)):
        add('arrowedge%d' % k, [(3, ''), (2, 'U'), (40, ''), (5, 'L'), (2, 'U'), (60, '')], x=x,
            pokes=[[POCKETS, 0x0E]])
    for k, x in enumerate((0x70, 0x72, 0x74, 0x76)):
        add('arrowright%d' % k, [(3, ''), (2, 'R'), (2, 'U'), (40, '')], x=x, pokes=[[POCKETS, 0x0E]])
    add('arrowdead', [(3, ''), (2, 'U'), (5, ''), (3, 'U'), (150, '')], x=0x60,
        pokes=[[POCKETS, 0x0E]], at={4: [[0xF6C6, 1]]})
    add('arrowswim', [(3, ''), (6, 'U'), (10, ''), (6, 'U')], x=0x60,
        pokes=[[POCKETS, 0x0E]], at={0: [[0xF6D6, 1]], 12: [[0xF6D6, 0]]})
    add('arrowhit4', [(3, ''), (2, 'U'), (40, ''), (2, 'U'), (40, '')], room=4, x=0x70,
        pokes=[[POCKETS, 0x0E], [0xF6EA, 1]])
    # ztráta života (`$F6C6` dělají rutiny místností): v každé místnosti s podlahou
    for room in range(D.ROOMS):
        if M[0xBD28 + room] == 0xFF:
            continue
        x, y = ways.get(room, [(0x78, 0x58)])[0]
        add('life%02d' % room, [(6, 'R'), (4, ''), (30, 'L'), (20, 'RJ')], room=room, x=x, y=y,
            at={6: [[0xF6C6, 1]]})
    # nad podlahou: nejdřív pád; za skoku; při šplhání; šachta místností 8–11 až do 12
    add('lifehigh', [(5, ''), (40, ''), (20, 'L')], y=0x20, at={2: [[0xF6C6, 1]]})
    add('lifejump', [(3, ''), (6, 'RJ'), (60, '')], at={7: [[0xF6C6, 1]]})
    add('lifeclimb', [(3, ''), (12, 'U'), (60, '')], at={2: [[0xF6D6, 1]], 9: [[0xF6C6, 1]]})
    add('lifeshaft', [(5, ''), (80, ''), (20, 'L')], room=8, x=0x78, y=0x08, at={2: [[0xF6C6, 1]]})
    # tři životy za sebou a konec hry; poslední život; schovaná volba
    add('lives', [(4, ''), (3, 'R'), (4, ''), (3, 'L'), (4, ''), (3, ''), (4, ''), (10, '')],
        at={2: [[0xF6C6, 1]], 8: [[0xF6C6, 1]], 14: [[0xF6C6, 1]], 20: [[0xF6C6, 1]]})
    add('lastlife', [(4, ''), (10, '')], pokes=[[0xB933, 0]], at={2: [[0xF6C6, 1]]})
    add('cheat', [(2, ''), (1, 'X'), (4, ''), (1, 'X'), (4, ''), (1, ''), (10, 'R')], pokes=[[0xB933, 0]],
        at={2: [[0xF6C6, 1]], 7: [[0xF6C6, 1]], 12: [[0xF6C6, 1]]})
    # hudba vypnutá: kroky jsou slyšet; ztráta života potichu
    add('steps', [(2, '5'), (40, 'R'), (5, ''), (40, 'L'), (14, 'LJ'), (30, 'R'), (20, '')],
        at={100: [[0xF6C6, 1]]})
    # potápění (`$F6E4`, rutina místnosti 25): Wally mizí a pak ztráta života
    add('sink', [(5, 'R'), (60, ''), (10, 'J'), (30, 'L')], room=25, x=0x40, at={5: [[0xF6E4, 1]]})
    add('sinkjump', [(3, ''), (4, 'J'), (50, 'R')], at={3: [[0xF6E4, 1]]})
    # šplhání a plavání (`$F6D6`): nahoru, dolů, do stran, nahoře se kapsy nečtou
    for room, x in ((18, 0x60), (23, 0x70), (0, 0x80)):
        add('climb%02d' % room, [(3, ''), (30, 'U'), (5, ''), (10, 'RU'), (8, 'L'), (20, ''), (20, 'U'),
                                 (10, 'LU'), (4, '1'), (30, ''), (10, 'R'), (10, 'J')],
            room=room, x=x, pokes=[[POCKETS, 3]], at={3: [[0xF6D6, 1]], 110: [[0xF6D6, 0], [0xF6C4, 0]]})
    add('climbwalk', walk(77, 600), room=18, x=0x60, pokes=[[0xF6D6, 1], [0xF6D7, 1]])
    # vytahování nahoru (`$F6C4` = 3) a pád (2)
    add('pulled', [(3, ''), (8, 'R'), (10, ''), (30, 'L')], at={3: [[0xF6C4, 3]], 11: [[0xF6C4, 0]]})
    add('falling', [(3, ''), (20, 'R'), (30, 'L')], y=0x28)
    add('fallpoke', [(3, ''), (6, 'R'), (30, 'L')], y=0x20, at={3: [[0xF6C4, 2]], 4: [[0xF6C4, 0]]})
    # meze pohybu, jak je nastavují rutiny místností (`$B93F`)
    for k, (lo, hi) in enumerate(((0x50, 0xA1), (0x50, 0xE7), (0x02, 0x71), (0x02, 0xDD), (0x02, 0x4A))):
        add('bounds%d' % k, [(60, 'R'), (60, 'L'), (30, 'RJ'), (40, 'LJ'), (20, 'RJ'), (60, 'R')],
            x=0x60 if lo <= 0x60 < hi else 0x30, pokes=[[0xB93F, lo], [0xB940, hi]])
    # skok u okrajů: do stěny, z lichého x
    add('edges', [(120, 'LJ'), (10, ''), (160, 'RJ'), (10, ''), (30, 'L'), (14, 'LJ')], room=6, x=0x21)
    # skok se zakázaným skákáním (`$F6D7`)
    add('nojump', [(3, ''), (10, 'J'), (10, 'RJ'), (10, 'R')], at={0: [[0xF6D7, 1]]})
    # běžící text: všech devět textů, jak je spouští `$D39D`
    for text in range(9):
        address = M[0xD2A7 + 2 * text] | M[0xD2A8 + 2 * text] << 8
        add('text%d' % text, [(2 * M[address] + 30, ''), (20, 'R')],
            at={3: [[0xF6C5, M[address]], [0xB937, (address + 1) & 255], [0xB938, (address + 1) >> 8],
                    [0xB936, 0]]})
    # poutník mezi místnostmi: od obou konců seznamu
    add('wander', [(400, '')], pokes=[[0xB951, 0x09], [0xB953, 0x10]])
    add('wanderback', [(400, '')], pokes=[[0xB951, 0x0B], [0xB953, 0xD8], [0xB955, 0x02]])
    # mrkání v panelu: stání po chůzi, se zakrytým ukazatelem (`$F6F0`, `$F6F1`)
    add('blink', [(10, 'R'), (200, ''), (5, 'L'), (300, '')])
    add('blinkoff', [(200, ''), (5, 'L'), (200, '')], pokes=[[0xF6F0, 0x10]], at={150: [[0xF6F0, 0], [0xF6F1, 1]]})
    # návrat do menu
    add('quit', [(10, 'R'), (3, 'Q'), (5, '')])
    return out


def record(name, sc):
    sim, mem = S.machine()
    mem.__class__ = PassMemory
    mem.passed = set()
    ports = Ports()
    sim.set_tracer(ports)
    r = sim.registers
    # M3: bez rutin místností – zápis do dat, ne záplata kódu
    quiet = tracerooms.quiet(mem)

    def placed(sim, mem):
        mem.poke(ROOM, sc['room'])
        for a, v in sc['pokes']:
            mem.poke(a, v)
        if sc['x'] is not None:
            mem.poke(WALLY_X, sc['x'])
        if sc['y'] is not None:
            mem.poke(WALLY_Y, sc['y'])

    mem.recent = mem.passed
    S.call(sim, mem, START, stops={PLACED: placed})
    # ★ `$BBA5`: LD SP,$0000 a hlavní smyčka
    r[SP] = 0
    r[PC] = LOOP
    keys = expand(sc['keys'])
    result = {'name': name, 'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes'],
              'quiet': quiet,
              'start': {'screen': S.b64(mem.screen()),
                        'writes': [[a, v] for a, v in S.game_writes(mem).items()]}}
    # paměť, jak ji zná záznam: změna proti ní se zapisuje. Adresa, kterou
    # originál zapsal poprvé, se zapíše i s hodnotou, která tam už byla –
    # převod ji v paměti mít nemusí
    shadow = bytearray(mem.peek(0, 0x10000))
    told = set(mem.passed)
    passes = []
    step = sim.run
    pcs = mem.pcs
    end = 'script'
    # ★ kód ROM hra nevolá: kromě tabulky restartů (kam by spadla chyba) se nehlídá
    special = frozenset((LOOP, WIPE_STEP, GAME_OVER, MENU, PAUSE, 0x0008, 0x0010, 0x0018, 0x0020, 0x0028,
                         0x0030, 0x0038) + SHOWN + SOUNDS)
    for index, held in enumerate(keys):
        ports.keys = held
        pokes = sc['at'].get(index, [])
        for a, v in pokes:
            mem.poke(a, v)
            shadow[a] = v
        mem.passed.clear()
        events = []
        t0 = r[T]
        first = True
        while True:
            pc = r[PC]
            if pc in special:
                if pc == LOOP:
                    if not first:
                        break
                    first = False
                elif pc in SHOWN:
                    events.append(['f', r[T] - t0, fnv(mem.screen())])
                elif pc == WIPE_STEP:
                    events.append(['w', r[T] - t0, fnv(mem.screen())])
                elif pc in SOUNDS:
                    events.append(['s', r[T] - t0, pc,
                                   mem.peek(NOTE) if pc == 0xF49C else r[A] if pc == 0xA741 else 0])
                elif pc == GAME_OVER:
                    end = 'gameOver'
                    break
                elif pc == MENU:
                    end = 'menu'
                    break
                else:
                    raise RuntimeError('%s: pruchod %d utekl na $%04X' % (name, index, pc))
            pcs.add(pc)
            step()
        writes = []
        for a in mem.passed:
            if RANGE[0] <= a < RANGE[1]:
                v = mem.peek(a)
                if v != shadow[a] or a not in told:
                    told.add(a)
                    shadow[a] = v
                    writes += [a, v]
        entry = {'keys': held, 'events': events, 't': r[T] - t0, 'writes': writes}
        if pokes:
            entry['pokes'] = pokes
        passes.append(entry)
        if end != 'script':
            break
    result['end'] = end
    result['passes'] = passes
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    plain = [p['t'] for p in passes if len(p['events']) == 1]
    print('%-14s %5d pruchodu, konec %-8s mistnost %2d, prumer tichého pruchodu %d T'
          % (name, len(passes), end, mem.peek(ROOM), sum(plain) / max(len(plain), 1)), flush=True)
    return len(passes), S.game_reads(mem), set(pcs), len(plain), sum(plain)


def record_named(name):
    return record(name, scenarios()[name])


def instructions():
    """Adresy instrukcí kódu M3 podle disassembly."""
    starts = set()
    for line in open(os.path.join(S.L.ROOT, 'sources', 'asm', 'threeweeks.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) (\S+)', line)
        if m and m.group(2) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
            starts.add(int(m.group(1), 16))
    inside = lambda a, ranges: any(lo <= a < hi for lo, hi in ranges)
    return sorted(a for a in starts if inside(a, M3_CODE) and not inside(a, NOT_CONVERTED))


def coverage(pcs):
    instr = instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu M3: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X' % a for a in missed))
    return len(instr) - len(missed), len(instr), missed


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--add', action='store_true',
                    help='vyjmenované záznamy přidat k hotovým (index, čtené adresy, pokrytí)')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name, sc in all_sc.items():
            print('%-14s mistnost %2d, %5d pruchodu' % (name, sc['room'], len(expand(sc['keys']))))
        print('%d zaznamu, %d pruchodu' % (len(all_sc), sum(len(expand(sc['keys'])) for sc in all_sc.values())))
        return
    os.makedirs(OUT, exist_ok=True)
    names = args.names or list(all_sc)
    reads, pcs, total, plain, plain_t = set(), set(), 0, 0, 0
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for count, r, p, n, t in pool.imap(record_named, names):
            total += count
            reads |= r
            pcs |= p
            plain += n
            plain_t += t
    print('tichy pruchod (jen obraz, bez zvuku): %d pruchodu, prumer %d T = %.2f ms'
          % (plain, plain_t / max(plain, 1), plain_t / max(plain, 1) / 3500))
    if args.add:
        index = json.load(open(os.path.join(OUT, 'index.json')))
        reads |= set(json.load(open(os.path.join(OUT, 'reads.json'))))
        pcs |= set(json.load(open(os.path.join(OUT, 'pcs.json'))))
        kept = [name for name in index['records'] if name not in names]
        total += sum(len(json.load(open(os.path.join(OUT, name + '.json')))['passes']) for name in kept)
        names = [name for name in all_sc if name in kept or name in names]
    done, of, missed = coverage(pcs)
    if not args.names or args.add:
        json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'covered': done, 'instructions': of,
                   'missed': missed},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/physics/' % (len(names), total))


if __name__ == '__main__':
    main()
