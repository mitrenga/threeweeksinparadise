#!/usr/bin/env python3
"""Hlavní smyčka originálu CPC průchod po průchodu → `build/cpc/physics/*.json`.

    ./tools/cpc/tracephysics.py [--list] [--add] [záznam …]

Originál běží v simulátoru (`tools/cpc/simlib.py`) od startu hry `$3344`
a hlavní smyčkou `$3087` se skriptem kláves. Záznam = jeden běh; po každém
průchodu (příchod na `$3087`, tedy i s vrcholem smyčky `$307D` po něm) se
zapíše:

- klávesy průchodu: `L` vlevo (O), `R` vpravo (P), `U` akce (A), `J` skok
  (mezerník), `1` `2` kapsy, `X` = K + A + T + H (★ schovaná volba `$32B5`:
  při ztrátě života vypne ubírání životů), `Q` = CTRL + SHIFT + ESC (návrat
  na úvod), `l` `r` `j` joystick vlevo, vpravo a střelba
- **události v pořadí**: `f` obraz hotový (`$6DC7` přenesla špinavé
  obdélníky na obrazovku) s otiskem videopaměti, `a` zápis do zvukového čipu
  (registr, hodnota); každá s časem v mikrosekundách stroje od začátku
  průchodu
- **každý bajt paměti, který se průchodem změnil** (mimo zásobník hry
  `$0006`–`$0037`)
- délka průchodu v mikrosekundách

**CPC-M3 je hlavní smyčka bez rutin místností** (`MILNIKY.md`): tabulky
`$5AF4` a `$5AB6` (31 + 31 slov – zvířata a zařízení, kód CPC-M4 / CPC-M5)
jsou přepsané na prázdnou rutinu `$47E7`. Je to zápis do dat; **kód se
nezáplatuje nikde**. Všechno ostatní se nastavuje zápisem do dat po startu
`$3BF0` (`pokes`: místnost, kapsy, příznaky) a uprostřed záznamu před
průchodem (`at`: co v celé hře dělají rutiny místností – ztráta života
`$005B`, šplhání `$006B`, potápění `$0079`, běžící text, meze pohybu
`$2E86`).

Běh končí po posledním průchodu skriptu, příchodem na konec hry `$3035`
(životy došly), nebo na úvod `$305A`. Vedle záznamů zapíše
`build/cpc/physics/reads.json` (adresy dat, která hra četla – vstup
`tools/cpc/dumpgame.py`), `pcs.json` a vypíše pokrytí instrukcí kódu CPC-M3.
"""
import argparse, json, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import coverage as C                                              # noqa: E402
from playtrace import KEYS as KEY_NUMBERS                         # noqa: E402

OUT = os.path.join(S.L.BUILD, 'physics')
START, PLACED, TOP, LOOP, GAME_OVER, MENU = 0x3344, 0x3354, 0x307D, 0x3087, 0x3035, 0x305A
# konec `$6E0C` (volá ji jen `$6DC7`): obraz průchodu je na obrazovce
SHOWN = 0x6E7A
ROOM, WALLY_X, WALLY_Y = 0x0062, 0x0040, 0x0041
POCKETS = 0x2E7B
ROUTINES = ((0x5AF4, 31), (0x5AB6, 31))
EMPTY = 0x47E7
OBJECTS_START, OBJECTS = 0x594B, 0x0095
FLOORS, TEXTS = 0x33B3, 0x4945

# kód CPC-M3 (pro výpis pokrytí): rutiny, které převod `app/cpc/gameLogic.js` má
M3_CODE = (
    (0x01BC, 0x0332, 'přehrávač znělky $01BC, $01F4'),
    (0x2EC9, 0x2EEF, 'kroky $2EC9'),
    (0x2FAE, 0x2FC3, 'ticho $2FAE'),
    (0x3087, 0x31BD, 'hlavní smyčka $3087, časovače zvuku $30D7, tmavá místnost $31A5'),
    (0x32B5, 0x32D7, 'schovaná volba $32B5'),
    (0x335A, 0x33B3, 'potápění $335A'),
    (0x33D4, 0x33ED, 'podlaha místnosti $33D4'),
    (0x3421, 0x3531, 'ztráta života $3421, obraz $34DD, pauza $3510, návrat $351C'),
    (0x3562, 0x3905, 'interpret skriptů $3562, podmínky, akce, kapsy $3791, přechod $3890, vyřešeno $38D5'),
    (0x39A4, 0x3A27, 'život méně $39A4, oči $39D8'),
    (0x3A27, 0x3BF0, 'Wally $3A27: pád, skok, chůze'),
    (0x4468, 0x4509, 'rutiny místnosti $4468, $4478, otočení $4488, vstup do místnosti $44BF'),
    (0x4924, 0x4945, 'posun řádku textu $4924'),
    (0x4A65, 0x4A9E, 'běžící text $4A65'),
    (0x4C02, 0x4D1F, 'vstupy $4C02–$4C9B, šplhání $4CBA'),
    (0x4DF5, 0x4E36, 'podlaha $4DF5'),
    (0x55C2, 0x56EA, 'poutník $55C2, šíp $5628'),
    (0x5858, 0x5880, 'zrcadlení šípu $5858'),
    (0x6061, 0x60DE, '62 × LDI $6061'),
    (0x61F5, 0x6239, 'znělka $61F5, zpoždění $6233'),
)
# pauza `ESC` (remake má vlastní) a akce 2 skriptů (volání adresy z tabulky –
# není v žádném skriptu)
NOT_CONVERTED = ((0x3516, 0x351C), (0x3635, 0x363A))

KEYS = {'L': ['O'], 'R': ['P'], 'U': ['A'], 'J': ['SPACE'], '1': ['1'], '2': ['2'],
        'X': ['K', 'A', 'T', 'H'], 'Q': ['CTRL', 'SHIFT', 'ESC'],
        'l': ['JOY_LEFT'], 'r': ['JOY_RIGHT'], 'j': ['JOY_FIRE'], 'K': ['K'], 'S': ['S']}


def fnv(video):
    """Otisk FNV-1a, 32 bitů, **viditelné části** videopaměti – z každých
    `$800` B prvních `$600` (totéž počítá `tools/cpc/matchphysics.mjs`;
    skryté části snímek workeru nenese, drží je porovnání paměti)."""
    h = 0x811C9DC5
    for block in range(0, 0x4000, 0x800):
        for b in video[block:block + S.VISIBLE]:
            h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


# ★ časovače zvuku `$0000`–`$0003`: start `$0103` je nuluje, hra je čte dřív, než je zapíše
SOUND_TIMERS = (0x0000, 0x0001, 0x0002, 0x0003)


def quiet(m):
    """Tabulky rutin místností na prázdnou rutinu: [[adresa, bajt]]."""
    out = []
    for table, count in ROUTINES:
        for i in range(count):
            out += [[table + 2 * i, EMPTY & 0xFF], [table + 2 * i + 1, EMPTY >> 8]]
    for a, v in out:
        m.poke(a, v)
    return out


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

    # start hry jako originál: stání, chůze, skoky do stran
    add('start', [(40, ''), (60, 'L'), (10, ''), (30, 'R'), (5, ''), (14, 'J'), (20, ''),
                  (14, 'RJ'), (30, ''), (14, 'LJ'), (30, ''), (20, 'L'), (200, 'L'), (40, 'LJ'),
                  (250, 'R'), (60, 'RJ'), (40, '')])
    # dlouhé stání: mrkání postavy v panelu, poutník všemi svými místnostmi
    add('stand', [(1700, '')])
    # poutník, když je Wally v jeho místnostech
    for room in (1, 0x1D, 0x1E):
        add('wander%02d' % room, [(800, '')], room=room)
    # joystick místo kláves
    add('joystick', [(5, ''), (30, 'l'), (5, ''), (30, 'r'), (5, ''), (14, 'j'), (5, ''), (14, 'lj'),
                     (20, 'rj'), (10, '')])
    # akce kteroukoli z kláves A až L
    add('actionkeys', [(3, ''), (6, 'K'), (4, ''), (6, 'S'), (4, ''), (6, 'U'), (10, '')],
        pokes=[[0x006B, 1]])
    # náhodné procházky od startu
    for seed in range(4):
        add('walk%d' % seed, walk(seed, 2500, ['1', '2', 'R1', 'L2']))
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
                        # ★ vedle, ale nad podlahou: kde podlaha není, Wally padá pod obraz
                        x, y = p[0] + (0 if not wrong else 0x18 if p[0] < 0x80 else -0x18), p[1]
                    elif name == 'at':
                        x = (p[0] + (8 if wrong else 0)) & 0xFF if p[0] != 0xFC else x
                        y = p[1] if p[1] != 0xFC else y
                    elif name == 'carrying':
                        if not wrong:
                            pockets.append(p[0])
                    elif p[0] == 0x007D:
                        up = not wrong
                    else:
                        pokes.append([p[0], p[1] ^ (0x01 if wrong else 0)])
                pokes += [[POCKETS + i, obj] for i, obj in enumerate(pockets)]
                keys = [(3, ''), (6, 'U' if up else ''), (8, ''), (4, 'U' if up else '')]
                add('rule%02d_%d%s' % (room, index, '' if broken < 0 else 'abcdefgh'[broken]),
                    keys + walk(300 + n, 80), room=room, x=x, y=y, pokes=pokes)
                n += 1
    # akce 10 (`$3667`, druhá kopie akce 9) není v žádném skriptu: pravidlo
    # s akcí 9 a kódem akce přepsaným v datech
    for room in range(D.ROOMS):
        for index, (conds, acts) in enumerate(D.script(M, room)[0]):
            if any(name == 'res7' for name, p in acts):
                base = out['rule%02d_%d' % (room, index)]
                lo, hi = D.script_address(M, room), D.script_address(M, room + 1)
                spots = [a for a in range(lo, hi) if M[a] == 0x09 and D.word(M, M[a + 1]) == dict(acts)['res7'][0]]
                assert len(spots) == 1, spots
                out['action10'] = dict(base, pokes=base['pokes'] + [[spots[0], 0x0A]])
    # akce 4, 12 a 13 a tisky 7 a 17 a kresba 18, které pravidla s podmínkami
    # nemají všechny: kód akce `solved` prvního pravidla místnosti 12 přepsaný v datech
    base = out['rule12_1']
    lo, hi = D.script_address(M, 12), D.script_address(M, 13)
    spots = [a for a in range(lo, hi) if M[a] == 0x10]
    assert len(spots) == 1, spots
    for action in (4, 5, 6, 7, 8, 11, 12, 13, 15, 17, 18):
        out['action%02d' % action] = dict(base, pokes=base['pokes'] + [[spots[0], action]])
    # znělka vyřešené části má noty po dvou krocích: doznívání druhého
    # a třetího hlasu přehrávače `$01F4` (po čtyřech a šesti krocích) jen
    # s notami prodlouženými v datech
    out['jingle'] = dict(base, pokes=base['pokes'] + [[0x0394, 0x07], [0x0396, 0x05], [0x0398, 0x09]])
    for obj in range(20):
        ox, oy, oroom = M[OBJECTS_START + 3 * obj], M[OBJECTS_START + 1 + 3 * obj], M[OBJECTS_START + 2 + 3 * obj] & 0x7F
        pokes = []
        if oroom == 0x32:
            # předmět, který na začátku nikde neleží: do místnosti 0
            oroom = 0
            pokes = [[OBJECTS + 2 + 4 * obj, 0]]
        wy = 0x58 if oy >= 0x60 else (oy - 0x10) & 0xFC
        add('object%02d' % obj, [(3, ''), (2, '1'), (6, 'R'), (2, '2'), (4, 'R'), (2, '1'), (3, ''),
                                 (2, '2'), (2, ''), (3, '12'), (8, 'L'), (1, '1'), (1, ''), (1, '2'),
                                 (10, 'LJ'), (3, '1'), (20, '')],
            room=oroom, x=(ox + 4) & 0xFF, y=wy, pokes=pokes)
    # meze braní (`$3827`: Wally 14 vlevo až 13 vpravo od předmětu) a výměna za
    # nesený předmět
    ox, oy, oroom = M[OBJECTS_START + 9], M[OBJECTS_START + 10], M[OBJECTS_START + 11] & 0x7F
    for k, dx in enumerate((-15, -14, 13, 14)):
        add('take%d' % k, [(3, ''), (2, '1'), (5, ''), (2, '2'), (5, '')], room=oroom, x=(ox + dx) & 0xFF,
            y=0x58 if oy >= 0x60 else (oy - 0x10) & 0xFC)
    for held in (4, 5, 13, 18):
        add('swap%02d' % held, [(3, ''), (2, '1'), (5, 'R'), (2, '1'), (5, ''), (2, '2'), (5, '')], room=oroom,
            x=(ox + 4) & 0xFF, y=0x58 if oy >= 0x60 else (oy - 0x10) & 0xFC, pokes=[[POCKETS, held]])
    # meze podmínky „poblíž“ (`$35E1`): pravidlo místnosti 3, Wally o 8 a o 9 vedle
    for k, dx in enumerate((-9, -8, 8, 9)):
        add('near%d' % k, [(3, ''), (4, 'U'), (10, '')], room=3, x=0x48 + dx)
    # pokládání: v místnosti smí ležet nejvýš čtyři předměty
    add('full', [(3, ''), (2, '1'), (3, 'R'), (2, '2'), (20, 'R'), (2, '1'), (2, ''), (2, '2'), (20, '')],
        pokes=[[OBJECTS + 2, 0], [OBJECTS + 6, 0], [OBJECTS + 10, 0], [POCKETS, 8], [POCKETS + 1, 9]])
    # kapsy za skoku, při šplhání nahoře (`$0077`) a nad podlahou se nečtou
    add('pockethigh', [(3, ''), (14, 'RJ1'), (4, '2'), (5, ''), (3, '1'), (4, ''), (6, 'U1'), (4, '2')],
        x=0xC0, pokes=[[POCKETS, 5]], at={26: [[0x006B, 1]]})
    # šíp: luk v jedné a ve druhé kapse, vpravo i vlevo, místnost 4 (cíl `$007F`),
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
        pokes=[[POCKETS, 0x0E]], at={4: [[0x005B, 1]]})
    add('arrowswim', [(3, ''), (6, 'U'), (10, ''), (6, 'U')], x=0x60,
        pokes=[[POCKETS, 0x0E]], at={0: [[0x006B, 1]], 12: [[0x006B, 0]]})
    add('arrowhit4', [(3, ''), (2, 'U'), (40, ''), (2, 'U'), (40, '')], room=4, x=0x70,
        pokes=[[POCKETS, 0x0E], [0x007F, 1]])
    # ztráta života (`$005B` dělají rutiny místností): v každé místnosti s podlahou
    for room in range(D.ROOMS):
        if M[FLOORS + room] == 0xFF:
            continue
        x, y = ways.get(room, [(0x78, 0x58)])[0]
        add('life%02d' % room, [(6, 'R'), (4, ''), (30, 'L'), (20, 'RJ')], room=room, x=x, y=y,
            at={6: [[0x005B, 1]]})
    # nad podlahou: nejdřív pád; za skoku; při šplhání; šachta místností 8–11 až do 12
    add('lifehigh', [(5, ''), (40, ''), (20, 'L')], y=0x20, at={2: [[0x005B, 1]]})
    add('lifejump', [(3, ''), (6, 'RJ'), (60, '')], at={7: [[0x005B, 1]]})
    add('lifeclimb', [(3, ''), (12, 'U'), (60, '')], at={2: [[0x006B, 1]], 9: [[0x005B, 1]]})
    add('lifeshaft', [(5, ''), (80, ''), (20, 'L')], room=8, x=0x78, y=0x08, at={2: [[0x005B, 1]]})
    # tři životy za sebou a konec hry; poslední život; schovaná volba
    add('lives', [(4, ''), (3, 'R'), (4, ''), (3, 'L'), (4, ''), (3, ''), (4, ''), (10, '')],
        at={2: [[0x005B, 1]], 8: [[0x005B, 1]], 14: [[0x005B, 1]], 20: [[0x005B, 1]]})
    add('lastlife', [(4, ''), (10, '')], pokes=[[0x2E7A, 0]], at={2: [[0x005B, 1]]})
    add('cheat', [(2, ''), (1, 'X'), (4, ''), (1, 'X'), (4, ''), (1, ''), (10, 'R')], pokes=[[0x2E7A, 0]],
        at={2: [[0x005B, 1]], 7: [[0x005B, 1]], 12: [[0x005B, 1]]})
    # návrat na úvod uprostřed ztráty života a běžící text přes ni
    add('lifequit', [(2, ''), (1, 'Q'), (5, '')], at={2: [[0x005B, 1]]})
    # časovače zvuku, které v CPC-M3 nikdo nenastaví (`$0003` rutiny místností)
    add('sound3', [(60, 'R'), (20, '')], at={3: [[0x0003, 0x20]], 50: [[0x0003, 1]]})
    add('sound2', [(60, 'L'), (20, '')], at={3: [[0x0002, 0x30]], 50: [[0x0002, 1]], 60: [[0x0001, 1], [0x0000, 1]]})
    # potápění (`$0079`, rutina místnosti 25): Wally mizí a pak ztráta života
    add('sink', [(5, 'R'), (60, ''), (10, 'J'), (30, 'L')], room=25, x=0x40, at={5: [[0x0079, 1]]})
    add('sinkjump', [(3, ''), (4, 'J'), (50, 'R')], at={3: [[0x0079, 1]]})
    # šplhání a plavání (`$006B`): nahoru, dolů, do stran, nahoře se kapsy nečtou
    for room, x in ((18, 0x60), (23, 0x70), (0, 0x80)):
        add('climb%02d' % room, [(3, ''), (30, 'U'), (5, ''), (10, 'RU'), (8, 'L'), (20, ''), (20, 'U'),
                                 (10, 'LU'), (4, '1'), (30, ''), (10, 'R'), (10, 'J')],
            room=room, x=x, pokes=[[POCKETS, 3]], at={3: [[0x006B, 1]], 110: [[0x006B, 0], [0x0059, 0]]})
    add('climbwalk', walk(77, 600), room=18, x=0x60, pokes=[[0x006B, 1], [0x006C, 1]])
    # šachta místností 8–11: přesun bez stavby místnosti (akce 3)
    add('shaft', [(3, ''), (50, 'U'), (10, ''), (60, 'U'), (30, ''), (120, 'U')], room=11, x=0x78,
        pokes=[[0x006B, 1]])
    # vytahování nahoru (`$0059` = 3), pád (2) a chůze vpravo sama (5)
    add('pulled', [(3, ''), (8, 'R'), (10, ''), (30, 'L')], at={3: [[0x0059, 3]], 11: [[0x0059, 0]]})
    add('falling', [(3, ''), (20, 'R'), (30, 'L')], y=0x28)
    add('fallpoke', [(3, ''), (6, 'R'), (30, 'L')], y=0x20, at={3: [[0x0059, 2]], 4: [[0x0059, 0]]})
    add('forced', [(3, ''), (10, ''), (6, 'L'), (10, 'L')], x=0x60, at={3: [[0x0059, 5]], 19: [[0x0059, 0]]})
    # meze pohybu, jak je nastavují rutiny místností (`$2E86`)
    for k, (lo, hi) in enumerate(((0x52, 0xA1), (0x50, 0xE7), (0x04, 0x71), (0x06, 0xDD), (0x04, 0x4A))):
        add('bounds%d' % k, [(60, 'R'), (60, 'L'), (30, 'RJ'), (40, 'LJ'), (20, 'RJ'), (60, 'R')],
            x=0x60 if lo <= 0x60 < hi else 0x30, pokes=[[0x2E86, lo], [0x2E87, hi]])
    # otočení Wallyho při vstupu `$4488` – ne v šachtě (místnosti 8–12),
    # `$0E` a `$14`: horní východ místnosti 2 (`at $FC $04` → `goto`, x
    # zůstává) s cílovou místností přepsanou v datech, Wally vlevo i vpravo,
    # i ve skoku
    lo, hi = D.script_address(M, 2), D.script_address(M, 3)
    spots = [a for a in range(lo, hi - 4) if [M[a + k] for k in range(4)] == [0x00, 0x02, 0xFC, 0x58]]
    assert len(spots) == 1, spots
    for room in (0x07, 0x08, 0x0A, 0x0C, 0x0D, 0x0E, 0x0F, 0x13, 0x14, 0x15):
        for k, x in enumerate((0x40, 0xC0)):
            add('turn%02d%s' % (room, 'ab'[k]), [(4, ''), (12, 'L'), (12, 'R'), (4, '')], room=2, x=x, y=0x04,
                pokes=[[spots[0] + 1, room]])
        add('turn%02dc' % room, [(4, ''), (12, 'R'), (12, 'L'), (4, '')], room=2, x=0x40, y=0x04,
            pokes=[[spots[0] + 1, room]], at={0: [[0x003D, 0x01], [0x0045, 0x01]]})
    # skok u okrajů: do stěny, z lichého x
    add('edges', [(120, 'LJ'), (10, ''), (160, 'RJ'), (10, ''), (30, 'L'), (14, 'LJ')], room=6, x=0x21)
    # skok se zakázaným skákáním (`$006C`)
    add('nojump', [(3, ''), (10, 'J'), (10, 'RJ'), (10, 'R')], at={0: [[0x006C, 1]]})
    # běžící text: všech devět textů, jak je spouští `$4A3A`
    for text in range(9):
        address = M[TEXTS + 2 * text] | M[TEXTS + 1 + 2 * text] << 8
        add('text%d' % text, [(2 * M[address] + 30, ''), (20, 'R')],
            at={3: [[0x005A, M[address]], [0x2E7E, (address + 1) & 255], [0x2E7F, (address + 1) >> 8],
                    [0x2E7D, 0]]})
    # běžící text přes ztrátu života
    address = M[TEXTS + 8] | M[TEXTS + 9] << 8
    add('textlife', [(4, ''), (40, '')],
        at={1: [[0x005A, M[address]], [0x2E7E, (address + 1) & 255], [0x2E7F, (address + 1) >> 8], [0x2E7D, 0]],
            3: [[0x005B, 1]]})
    # tmavá místnost 21: světlo přijde (předmět 0 jinde než na startu)
    add('dark', [(5, ''), (10, 'R'), (10, 'L')], room=0x15, at={5: [[OBJECTS + 2, 0x15]]})
    add('darklit', [(5, ''), (10, 'R')], room=0x15, pokes=[[OBJECTS + 2, 0x00]])
    # stoupající voda (`$0094`, rutina místnosti 23): osm řádků bufferu bez dvou per
    add('water', [(30, '')], room=23, at=dict((4 + k, [[0x0094, 0x10 + 8 * k]]) for k in range(12)))
    # mrkání v panelu: stání po chůzi, se zakrytým ukazatelem (`$0085`, `$0086`)
    add('blink', [(10, 'R'), (200, ''), (5, 'L'), (300, '')])
    add('blinkoff', [(200, ''), (5, 'L'), (200, '')], pokes=[[0x0085, 0x10]], at={150: [[0x0085, 0], [0x0086, 1]]})
    # návrat na úvod
    add('quit', [(10, 'R'), (3, 'Q'), (5, '')])
    return out


def record(name, sc):
    m = S.machine('start')
    still = quiet(m)
    # ★ start programu `$0103` nuluje časovače zvuku; záznam začíná až na `$3344`
    for a in SOUND_TIMERS:
        m.poke(a, 0)
    events = []
    clock = [0]

    def placed(m):
        m.poke(ROOM, sc['room'])
        for a, v in sc['pokes']:
            m.poke(a, v)
        if sc['x'] is not None:
            m.poke(WALLY_X, sc['x'])
        if sc['y'] is not None:
            m.poke(WALLY_Y, sc['y'])

    m.mem.recent.clear()
    S.call(m, START, stops={PLACED: placed})
    # vrchol hlavní smyčky `$307D` až k prvnímu průchodu
    m.r[S.SP] = S.STACK_TOP
    m.r[S.PC] = TOP
    m.run(stop={LOOP}, limit_us=10_000_000)
    ram = m.mem.ram
    result = {'name': name, 'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes'],
              'quiet': still,
              'start': {'screen': S.b64(m.video()),
                        'writes': [[a, v] for a, v in S.game_writes(m).items()]}}
    # paměť, jak ji zná záznam: změna proti ní se zapisuje. Adresa, kterou
    # originál zapsal poprvé, se zapíše i s hodnotou, která tam už byla –
    # převod ji v paměti mít nemusí
    shadow = bytearray(ram)
    told = set(m.mem.recent)
    m.traps[SHOWN] = lambda m: events.append(['f', m.us - clock[0], fnv(m.video())])
    m.on_psg = lambda m, r, v: events.append(['a', m.us - clock[0], r, v])
    keys = expand(sc['keys'])
    passes = []
    end = 'script'
    stops = {LOOP, GAME_OVER, MENU}
    for index, held in enumerate(keys):
        m.release()
        m.press(*[KEY_NUMBERS[k] for key in held for k in KEYS[key]])
        pokes = sc['at'].get(index, [])
        for a, v in pokes:
            m.poke(a, v)
            shadow[a] = v
        m.mem.recent.clear()
        del events[:]
        clock[0] = m.us
        m.step()
        try:
            m.run(stop=stops, limit_us=120_000_000)
        except Exception as error:
            raise RuntimeError('%s: pruchod %d: %s' % (name, index, error))
        pc = m.r[S.PC]
        if pc == GAME_OVER:
            end = 'gameOver'
        elif pc == MENU:
            end = 'menu'
        writes = []
        for a in m.mem.recent:
            if not S.STACK[0] <= a < S.STACK[1]:
                v = ram[a]
                if v != shadow[a] or a not in told:
                    told.add(a)
                    shadow[a] = v
                    writes += [a, v]
        entry = {'keys': held, 'events': list(events), 't': m.us - clock[0], 'writes': writes}
        if pokes:
            entry['pokes'] = pokes
        passes.append(entry)
        if end != 'script':
            break
        del m.ga[:], m.psg_log[:], m.crtc_log[:], m.out_log[:], m.in_log[:]
    result['end'] = end
    result['passes'] = passes
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    plain = [p['t'] for p in passes if sum(1 for e in p['events'] if e[0] == 'f') == 1]
    print('%-14s %5d pruchodu, konec %-8s mistnost %2d, prumer pruchodu %.1f ms'
          % (name, len(passes), end, m.peek(ROOM), sum(plain) / max(len(plain), 1) / 1000), flush=True)
    return len(passes), S.game_reads(m), set(m.pcs), len(plain), sum(plain)


def record_named(name):
    return record(name, scenarios()[name])


def instructions():
    """Adresy instrukcí kódu CPC-M3 podle disassembly."""
    inside = lambda a, ranges: any(r[0] <= a < r[1] for r in ranges)
    return sorted(a for a, text in C.instructions() if inside(a, M3_CODE) and not inside(a, NOT_CONVERTED))


def coverage(pcs):
    instr = instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu CPC-M3: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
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
    print('pruchod s jednim obrazem: %d pruchodu, prumer %.2f ms'
          % (plain, plain_t / max(plain, 1) / 1000))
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
    print('%d zaznamu, %d pruchodu -> build/cpc/physics/' % (len(names), total))


if __name__ == '__main__':
    main()
