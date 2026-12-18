#!/usr/bin/env python3
"""Zvířata a zařízení originálu **po druzích** → `build/entities/*.json`.

    ./tools/traceentities.py [--list] [--keep] [--index] [záznam …]

`--keep` nahraje jen záznamy, které v `build/entities/` ještě nejsou;
`--index` jen složí souhrn z hotových.

Nadstavba `tools/tracerules.py`: originál běží v simulátoru sám, **bez
záplat kódu**, záznam má stejný tvar (průchod po průchodu: klávesy, čtení
ovládání, události v pořadí, všechny zápisy) a přehrává ho
`tools/matchentities.mjs`. Jiné jsou scénáře – M5 dokládá každý druh zvlášť:

- **druh × místnost × vchod**: hráč `seeker` jde za zvířetem toho druhu
  (polohy bere z volání dotyku `$BD62` minulého průchodu – podle toho, která
  rutina dotyk volala) a nechá se dotýkat; totéž s posledním životem (konec
  hry tím druhem)
- **stavy, které druh čte** (zápisy do dat před stavbou místnosti nebo po
  startu): předmět v levé i pravé kapse, příznaky hádanek, voda, proud,
  oheň, tma, kde zvíře `$DE54` a tulák právě jsou
- **každá místnost**: stání a dvě náhodné procházky, totéž s posledním
  životem, ztráta života (příznak zápisem do dat)
- **místa mimo dosah běžné hry** (zápis do dat): zvíře `$DE54` vytlačené
  pravým okrajem do další místnosti (`$DE8C`), Wally přesně uprostřed pásu
  místnosti 16

Celou hru od startu originálu do 100 % má M4 z nahrávky RZX
(`tools/tracerules.py rzx`) – tady se neopakuje.

Vypíše **pokrytí instrukcí kódu zvířat a zařízení po druzích** – u každého
druhu z jeho vlastních záznamů – a kolik volání dotyku, dotyků a ztracených
životů každý druh měl. `build/entities/index.json` je vstup
`tools/matchentities.mjs`, `reads.json` vstup `tools/dumpgame.py`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402
from skoolkit.simutils import A, SP                               # noqa: E402

OUT = os.path.join(S.L.BUILD, 'entities')
POCKETS = P.POCKETS
LIVES, LOSING, SWIMS = 0xB933, 0xF6C6, 0xF6D6
TOUCH, TOUCHED, TOUCH_LIFE = 0xBD62, 0xBD84, 0xBD90
# ★ zvíře `$DC20` na dotyk skáče (`JP $BD62`): na zásobníku je ten, kdo volal je
TOUCH_JUMPS = (0xDC3A,)
# kde hra bere život jinak než osmnáctým dotykem
LIFE = {0xBD05: 'propadnutí v místnosti 26', 0xD032: 'pás místnosti 16', 0xD06B: 'místnost 17',
        0xD15B: 'místnost 28', 0xDB4A: 'zvíře místnosti 20', 0xDE1D: 'zvíře místnosti 6'}

# druh → rutiny (od, do) a místnosti, ve kterých ho rutina místnosti volá
# (tabulky `$E6D8` a `$E69A`, `app/zx/gameRules.js`); `life` = kde bere život
# jinak než dotykem `$BD62`
KINDS = {
    'roj $D9F6':              {'code': [(0xD9F6, 0xDA28), (0xCFFE, 0xD006)], 'rooms': [0, 15]},
    'místnost 1 a $DCD8':     {'code': [(0xCF42, 0xCF79), (0xDCD8, 0xDCFA)], 'rooms': [1]},
    'zvíře $DE54':            {'code': [(0xDE54, 0xDF08), (0xCF34, 0xCF3A), (0xD164, 0xD167)], 'rooms': [1, 29, 30]},
    'tulák $DFEC':            {'code': [(0xDFEC, 0xE03C)], 'rooms': [1, 29, 30]},
    'čtveřice $E093':         {'code': [(0xE093, 0xE0CD), (0xCF79, 0xCF7F)], 'rooms': [2]},
    'roj $DAF6':              {'code': [(0xDAF6, 0xDB22), (0xCF7F, 0xCF82)], 'rooms': [3]},
    'místnost 4 a $DAC4':     {'code': [(0xCF82, 0xCFB6), (0xDAC4, 0xDAD9)], 'rooms': [4]},
    'zvíře $DDEF':            {'code': [(0xDDEF, 0xDE4B), (0xCFCA, 0xCFCD)], 'rooms': [6], 'life': [0xDE1D]},
    'šachta: lano a $D94C':   {'code': [(0xCFCD, 0xCFE0), (0xD744, 0xD790), (0xD94C, 0xD985)],
                               'rooms': [8, 9, 10, 11]},
    'dno šachty $DD84 $D907': {'code': [(0xCFE0, 0xCFF2), (0xDD84, 0xDDC8), (0xD907, 0xD92E)], 'rooms': [12]},
    'zvíře $DC20':            {'code': [(0xDC20, 0xDC3D), (0xCFF2, 0xCFF8)], 'rooms': [13, 28]},
    'proud $E03C':            {'code': [(0xE03C, 0xE083), (0xD790, 0xD7CC), (0xCFF8, 0xCFFE)], 'rooms': [14, 20]},
    'místnost 16':            {'code': [(0xD006, 0xD046), (0xDA9C, 0xDAB7), (0xDAD9, 0xDAEB)], 'rooms': [16],
                               'life': [0xD032]},
    'oheň $DA5A':             {'code': [(0xDA28, 0xDA74), (0xD139, 0xD13F)], 'rooms': [16, 27]},
    'místnost 17 a $DD33':    {'code': [(0xD046, 0xD06F), (0xDD33, 0xDD7B), (0xDDCA, 0xDDED)], 'rooms': [17],
                               'life': [0xD06B]},
    'roj $DBF1 pod vodou':    {'code': [(0xD0A8, 0xD0B7), (0xDBF1, 0xDC1E)], 'rooms': [18]},
    'bublina $DC9A':          {'code': [(0xDC9A, 0xDCC9)], 'rooms': [18, 23]},
    'zvíře $DB22':            {'code': [(0xD06F, 0xD07F), (0xDB22, 0xDB76)], 'rooms': [20], 'life': [0xDB4A]},
    'tma místnosti 21':       {'code': [(0xD07F, 0xD09E), (0xD1DF, 0xD1F4)], 'rooms': [21]},
    'voda místnosti 23':      {'code': [(0xD0B7, 0xD0D5), (0xDBA5, 0xDBD3), (0xB9FA, 0xBA4F)], 'rooms': [23]},
    'padající $DC65':         {'code': [(0xD0D5, 0xD0EE), (0xDC65, 0xDC9A)], 'rooms': [24]},
    'místnost 26 a $DD05':    {'code': [(0xD0F3, 0xD139), (0xDD05, 0xDD33)], 'rooms': [26], 'life': [0xBD05]},
    'místnost 28':            {'code': [(0xD13F, 0xD164)], 'rooms': [28], 'life': [0xD15B]},
    'figura $DA81':           {'code': [(0xDA81, 0xDA9C), (0xD167, 0xD170)], 'rooms': [30]},
    'tři sprity $DB7E':       {'code': [(0xDB76, 0xDB9B)], 'rooms': [20, 24, 30]},
    'kulisy před Wallym':     {'code': [(0xD191, 0xD1A0), (0xD1C0, 0xD1DF), (0xD1F4, 0xD21E), (0xD22E, 0xD23C),
                                        (0xA43D, 0xA451)],
                               'rooms': [0, 4, 5, 6, 13, 20, 25, 27, 29]},
    'místnosti 19, 22 a 25':  {'code': [(0xCFB6, 0xCFC3), (0xD09E, 0xD0A8), (0xD0EE, 0xD0F3)], 'rooms': [19, 22, 25]},
}
# společné kusy: z čeho jsou zvířata složená
SHARED = {
    'dotyk $BD62':      [(0xBD62, 0xBD96)],
    'běžící text $D39D': [(0xD39D, 0xD3C8)],
    'krok a seznam $D862': [(0xD862, 0xD8E9)],
    'náhoda $D985':     [(0xD985, 0xD99D)],
    'fáze $D99D':       [(0xD99D, 0xD9D3)],
    'blízko $E0CD':     [(0xE0CD, 0xE0E2)],
    'zpoždění $CFC3':   [(0xCFC3, 0xCFCA)],
}
# konce hry jsou pravidla M4, ne zvířata
ENDS = ((0xB99B, 0xB9C9), (0xBB90, 0xBBA5), (0xBC6E, 0xBCCF))
# místa, která běžná hra nedosáhne a M5 je dokládá ze zápisu do dat
OUT_OF_REACH = {0xDE8C: 'zvíře $DE54 vytlačené pravým okrajem do další místnosti'}
# kde zvíře `$DE54` a tulák jsou: ukazatele do seznamu místností `$DF08`
SPOT = {1: 0xDF09, 29: 0xDF0A, 30: 0xDF0B}


def in_ranges(a, ranges):
    return any(lo <= a < hi for lo, hi in ranges)


class Watch(T.Game):
    """Partie, která si navíc počítá dotyky a ztracené životy podle toho,
    která rutina je způsobila, a hráči říká, kde zvířata minulý průchod
    byla."""

    def __init__(self, *args):
        super().__init__(*args)
        self.special = self.special | frozenset((TOUCH, TOUCHED, TOUCH_LIFE) + TOUCH_JUMPS + tuple(LIFE))
        self.seen, self.caller, self.jumped = [], 0, 0
        self.mem.game = self
        self.calls, self.hits, self.lost = {}, {}, {}

    def begin(self):
        super().begin()
        self.seen = []

    def special_pc(self, pc):
        mem, r = self.mem, self.r
        if pc in TOUCH_JUMPS:
            self.jumped = pc
        elif pc == TOUCH:
            sp = r[SP]
            self.caller = caller = self.jumped or mem.peek(sp) | mem.peek(sp + 1) << 8
            self.jumped = 0
            self.calls[caller] = self.calls.get(caller, 0) + 1
            self.seen.append((mem.peek(0xF6F7), mem.peek(0xF6F8), caller))
        elif pc == TOUCHED:
            self.hits[self.caller] = self.hits.get(self.caller, 0) + 1
        elif pc == TOUCH_LIFE:
            self.lost[self.caller] = self.lost.get(self.caller, 0) + 1
        elif pc in LIFE:
            if r[A] and not mem.peek(LOSING):
                self.lost[pc] = self.lost.get(pc, 0) + 1
        else:
            return super().special_pc(pc)
        return False


class Bot(T.Script):
    """Klávesy od hráče, který se rozhoduje podle paměti hry."""

    def __init__(self, sc):
        self.sc = sc
        self.bot = BOTS[sc['bot']]
        self.count = sc['passes']
        self.index = -1
        self.keys = ''
        self.state = {}

    def next_pass(self, game):
        self.index += 1
        if self.index >= self.count:
            return False
        for a, v in self.sc['at'].get(self.index, []):
            game.poke(a, v)
        self.keys = self.bot(game.mem, self.index, game.seen, self.state)
        return True


def seeker(ranges):
    """Hráč, který jde za nejbližším zvířetem z rutin `ranges` (bez nich za
    kterýmkoli) a nechá se dotýkat; bez zvířat přechází sem a tam."""
    def bot(mem, index, seen, state):
        wx, wy = mem.peek(P.WALLY_X), mem.peek(P.WALLY_Y)
        if mem.peek(LOSING):
            return ''
        mine = [(x, y) for x, y, caller in seen if in_ranges(caller, ranges)]
        if not mine:
            mine = [(x, y) for x, y, caller in seen]
        if not mine:
            return 'R' if (index // 48) % 2 == 0 else 'L'
        tx, ty = min(mine, key=lambda p: abs(p[0] - wx) + abs(p[1] - wy) // 2)
        up = ''
        if mem.peek(SWIMS):
            up = 'U' if ty < wy else ''
        elif ty < wy - 0x14 and index % 24 == 0:
            up = 'J'
        if abs(tx - wx) <= 2:
            return up
        return ('R' if tx > wx else 'L') + up
    return bot


BOTS = {}


def kind_rooms():
    """místnost → druhy, které v ní jsou"""
    out = {}
    for kind, spec in KINDS.items():
        for room in spec['rooms']:
            out.setdefault(room, []).append(kind)
    return out


def scenarios():
    """Záznamy: jméno → scénář `tracerules.record_script` + `kinds` (čí jsou)."""
    M = S.L.memory_image()
    out = {}
    ways = P.entries(M)
    rooms = kind_rooms()
    walk = P.walk

    def add(name, kinds, keys=None, room=0, x=None, y=None, pokes=None, at=None, bot=None, passes=None):
        assert name not in out, name
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys,
                     'at': {int(k): v for k, v in (at or {}).items()}, 'bot': bot, 'passes': passes,
                     'kinds': kinds}

    def here(room, x=None, wanderer=None, step=None):
        """Zápisy po startu: zvíře `$DE54` (na bodě x) a tulák v místnosti."""
        w = []
        if x is not None:
            w += [[0xB949, SPOT[room] & 255], [0xB94A, SPOT[room] >> 8], [0xB947, x]]
        if wanderer is not None:
            w += [[0xB951, SPOT[room] & 255], [0xB952, SPOT[room] >> 8], [0xB953, wanderer]]
        if step is not None:
            w += [[0xB955, step]]
        return w

    last = [[LIVES, 0]]
    number = 0
    for kind, spec in KINDS.items():
        number += 1
        tag = 'k%02d' % number
        BOTS[tag] = seeker(spec['code'])
        for room in spec['rooms']:
            entries = ways.get(room, [(0x78, 0x58)])[:2]
            at = {}
            if kind == 'zvíře $DE54':
                at = {0: here(room, x=0x70)}
            elif kind == 'tulák $DFEC':
                at = {0: here(room, wanderer=0x90)}
            for n, (x, y) in enumerate(entries):
                add('%s_%02d%s' % (tag, room, 'ab'[n]), [kind], room=room, x=x, y=y, bot=tag, passes=400, at=at)
            # konec hry tím druhem: poslední život
            x, y = entries[0]
            add('%s_%02dlast' % (tag, room), [kind], room=room, x=x, y=y, bot=tag, passes=700, pokes=last, at=at)
    # každá místnost: stání a dvě procházky – patří všem druhům místnosti
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x78, 0x58)])[-1]
        add('room%02didle' % room, rooms.get(room, []), [(400, '')], room=room, x=x, y=y)
        for seed in range(2):
            add('room%02dwalk%d' % (room, seed), rooms.get(room, []),
                walk(5000 + room * 4 + seed, 500, ['1', '2', 'U', 'U', 'RU', 'LU']), room=room, x=x, y=y)
        # totéž s posledním životem: konec hry tím, co v místnosti život bere
        add('room%02didlelast' % room, rooms.get(room, []), [(400, '')], room=room, x=x, y=y, pokes=last)
        for seed in range(2):
            add('room%02dwalk%dlast' % (room, seed), rooms.get(room, []),
                walk(5200 + room * 4 + seed, 700, ['U']), room=room, x=x, y=y, pokes=last)

    # ztráta života v každé místnosti (příznak `$F6C6` zápisem do dat): 95
    # obrazů, ve kterých se zvířata hýbou dál, a návrat na podlahu místnosti
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x78, 0x58)])[-1]
        add('life%02d' % room, rooms.get(room, []), [(40, ''), (30, 'R'), (30, 'L')], room=room, x=x, y=y,
            at={5: [[LOSING, 1]], 60: [[LOSING, 1]]})

    def first(room):
        return ways.get(room, [(0x78, 0x58)])[0]

    # ---- předměty, které zvířata a zařízení čtou z kapes: v levé i v pravé
    held = {6: (3, 'zvíře $DDEF'), 17: (0x13, 'místnost 17 a $DD33'), 20: (2, 'zvíře $DB22'),
            26: (9, 'místnost 26 a $DD05'), 28: (0x10, 'místnost 28')}
    for room, (obj, kind) in held.items():
        x, y = first(room)
        for pocket in (0, 1):
            add('held%02d%s' % (room, 'ab'[pocket]), [kind], walk(6000 + room * 2 + pocket, 600, ['U']),
                room=room, x=x, y=y, pokes=[[POCKETS + pocket, obj]])
            add('held%02d%sidle' % (room, 'ab'[pocket]), [kind], [(200, ''), (150, 'L'), (300, 'R'), (100, 'L')],
                room=room, x=x, y=y, pokes=[[POCKETS + pocket, obj]])

    # ---- místnost 1: věc roste až do konce (předmět se objeví)
    one = ['místnost 1 a $DCD8']
    add('grow01', one, [(60, ''), (30, 'R'), (30, '')], room=1, at={2: [[0xF6F4, 1]]})
    add('grow01late', one, [(60, '')], room=1, at={20: [[0xF6F4, 9]]})

    # ---- zvíře `$DE54` v každé své místnosti: s předmětem 7 couvá a přes
    # okraj odejde do sousední místnosti seznamu; na konci seznamu zůstane
    beast = ['zvíře $DE54']
    for room in (1, 29, 30):
        for pocket in (0, 1):
            # Wally vpravo od něj: tlačí ho doleva
            add('push%02dl%s' % (room, 'ab'[pocket]), beast, [(3, ''), (90, 'L'), (30, ''), (40, 'R')],
                room=room, x=0x60, pokes=[[POCKETS + pocket, 7]], at={0: here(room, x=0x30)})
            # Wally vlevo: tlačí ho doprava (★ z místnosti 1 a 29 mimo dosah
            # běžné hry – `$DE8C`)
            add('push%02dr%s' % (room, 'ab'[pocket]), beast, [(3, ''), (90, 'R'), (30, ''), (40, 'L')],
                room=room, x=0x90, pokes=[[POCKETS + pocket, 7]], at={0: here(room, x=0xC0)})
        # plivání (`$F6ED`): nad body `$26`–`$55` i mimo ně
        for n, x in enumerate((0x26, 0x40, 0x55, 0x56, 0x25, 0xA0)):
            add('spit%02d%s' % (room, 'abcdef'[n]), beast + (['figura $DA81'] if room == 30 else []),
                [(300, ''), (60, 'L'), (60, 'R')], room=room, pokes=[[0xF6ED, 1]], at={0: here(room, x=x)})
        # není tu: rutina se vrátí hned
        away = 1 if room != 1 else 30
        add('away%02d' % room, beast, [(40, ''), (40, 'R'), (40, 'L')], room=room,
            at={0: here(away, x=0x70)})
    # původní záznam M4: vytlačené z místnosti 1 doprava
    add('push01', beast, [(3, ''), (30, ''), (20, 'R'), (20, '')], room=1, x=0x10, pokes=[[POCKETS, 7]],
        at={2: [[0xB949, 0x09], [0xB947, 0xD4]]})

    # ---- tulák: v každé své místnosti v obou směrech, přes okraje do
    # sousední, šíp ho otočí (předmět `$0E` a nahoru)
    wanderer = ['tulák $DFEC']
    for room in (1, 29, 30):
        for n, (x, step) in enumerate(((0x20, 0xFE), (0xD0, 0x02), (0x80, 0xFE), (0x80, 0x02))):
            add('tramp%02d%s' % (room, 'abcd'[n]), wanderer, [(200, ''), (60, 'R'), (60, 'L')], room=room,
                at={0: here(room, wanderer=x, step=step)})
        for pocket in (0, 1):
            # šíp doprava a doleva: Wally se nejdřív otočí chůzí
            add('arrow%02dr%s' % (room, 'ab'[pocket]), wanderer,
                [(4, 'R'), (2, ''), (2, 'U'), (40, ''), (2, 'U'), (60, ''), (2, 'U'), (60, '')], room=room, x=0x30,
                pokes=[[POCKETS + pocket, 0x0E]], at={0: here(room, wanderer=0xA0, step=0xFE)})
            add('arrow%02dl%s' % (room, 'ab'[pocket]), wanderer,
                [(4, 'L'), (2, ''), (2, 'U'), (40, ''), (2, 'U'), (60, ''), (2, 'U'), (60, '')], room=room, x=0xC0,
                pokes=[[POCKETS + pocket, 0x0E]], at={0: here(room, wanderer=0x40, step=0x02)})

    # ---- místnost 4: figura pryč, sprity sjíždějí, šíp figuru trefí
    four = ['místnost 4 a $DAC4']
    x, y = first(4)
    add('room04gone', four, [(200, ''), (60, 'L'), (60, 'R')], room=4, x=x, y=y, pokes=[[0xF6EA, 1]])
    add('room04down', four, [(200, '')], room=4, x=x, y=y, pokes=[[0xF6F0, 0x10], [0xF6EA, 1]])
    add('room04low', four, [(100, '')], room=4, x=x, y=y, pokes=[[0xF6F0, 0x5C]])
    add('room04done', four, [(100, '')], room=4, x=x, y=y, pokes=[[0xF6F0, 0x64], [0xF6EA, 1]])
    for pocket in (0, 1):
        add('room04arrow%s' % 'ab'[pocket], four, [(4, 'R'), (2, ''), (2, 'U'), (80, ''), (2, 'U'), (80, '')],
            room=4, x=0x40, pokes=[[POCKETS + pocket, 0x0E]])

    # ---- šachta: po laně nahoru a dolů, mimo lano, se skokem
    for room in (8, 9, 10, 11, 12):
        # ★ podlaha dna šachty je řádek `$50` (`$BD28`), jinde `$58`
        floor = 0x50 if room == 12 else 0x58
        kind = ['šachta: lano a $D94C'] + (['dno šachty $DD84 $D907'] if room == 12 else [])
        add('rope%02d' % room, kind, [(3, ''), (40, 'U'), (6, ''), (30, 'U'), (10, 'L'), (60, 'R'), (40, 'U'),
                                     (20, '')], room=room, x=0xA0, y=floor)
        add('rope%02djump' % room, kind, [(3, ''), (10, 'U'), (5, 'J'), (10, 'UJ'), (20, 'L'), (12, 'RJ'),
                                         (30, 'R'), (30, 'U'), (6, ''), (40, 'L')], room=room, x=0xA0, y=floor)
        add('rope%02dleft' % room, kind, [(3, ''), (10, 'L'), (30, 'U'), (30, 'R'), (30, 'U'), (10, '')],
            room=room, x=0xA4, y=floor)
    # dno šachty: Wally pod tím, co padá (★ na řádku `$58` tu po ztrátě života
    # propadne pod obraz a originál si přepisuje paměť za buffery – M3)
    drop = ['dno šachty $DD84 $D907']
    for n, x in enumerate((0x68, 0x60, 0x70, 0x58)):
        add('drop12%s' % 'abcd'[n], drop, [(300, '')], room=12, x=x, y=0x50)
        add('drop12%slast' % 'abcd'[n], drop, [(300, '')], room=12, x=x, y=0x50, pokes=last)

    # ---- proud místností 14 a 20: běží, neběží, nese Wallyho nahoru
    stream = ['proud $E03C']
    for room in (14, 20):
        add('stream%02d' % room, stream, [(3, ''), (120, ''), (20, 'L'), (40, 'R'), (60, '')], room=room, x=0x8C,
            at={2: [[0xF6D8, 0x60]]})
        add('stream%02drun' % room, stream, walk(6100 + room, 500, ['U']), room=room, at={2: [[0xF6D8, 0xF0]]})
        add('stream%02din' % room, stream, [(3, ''), (20, 'R'), (60, ''), (30, 'L'), (30, 'R'), (80, '')],
            room=room, x=0x78, at={2: [[0xF6D8, 0x40]]})
        # ★ v místnosti 20 Wallyho nahoře bez předmětu 2 čeká zvíře `$DB22`
        both = stream + (['zvíře $DB22'] if room == 20 else [])
        add('stream%02dup' % room, both, [(3, ''), (300, '')], room=room, x=0x8C, at={2: [[0xF6D8, 0xF0]]})
        add('stream%02duplast' % room, both, [(3, ''), (300, '')], room=room, x=0x8C, pokes=last,
            at={2: [[0xF6D8, 0xF0]]})
        for pocket in (0, 1):
            add('stream%02dup%s' % (room, 'ab'[pocket]), both, [(3, ''), (300, '')], room=room, x=0x8C,
                pokes=[[POCKETS + pocket, 2]], at={2: [[0xF6D8, 0xF0]]})
        add('stream%02djump' % room, stream, [(3, ''), (10, 'RJ'), (60, ''), (10, 'LJ'), (80, '')],
            room=room, x=0x80, at={2: [[0xF6D8, 0x50]]})

    # ---- místnost 16: pás z obou stran, použitý předmět 10, oheň, konec
    belt = ['místnost 16', 'oheň $DA5A']
    x, y = first(16)
    add('room16safe', belt, walk(6200, 500, ['U']), room=16, x=x, y=y, pokes=[[0xFFA9, 0x0A]])
    add('room16out', belt, walk(6201, 500, ['U']), room=16, x=x, y=y, pokes=[[0xF6EB, 1], [0xF6F1, 1]])
    add('room16text', belt, [(300, '')], room=16, x=x, y=y, pokes=[[0xF6F1, 1]])
    add('room16inv', belt, [(100, '')], room=16, x=x, y=y, pokes=[[0xB930, 1]])
    for n, wx in enumerate((0x20, 0x38, 0x39, 0xAC, 0xAD, 0xD0)):
        add('room16%s' % 'abcdef'[n], belt, [(3, ''), (60, 'R'), (100, ''), (120, 'L'), (100, '')], room=16, x=wx)
    # ★ mimo dosah běžné hry: Wally přesně uprostřed pásu (život bere už okraj)
    for n, wx in enumerate((0x73, 0x74, 0x3A, 0xAB)):
        add('room16mid%d' % n, belt, [(3, ''), (110, ''), (20, 'L')], room=16, x=wx)

    # ---- oheň místnosti 27: hoří a nehoří, sprity už převrácené
    fire = ['oheň $DA5A']
    x, y = first(27)
    add('room27burn', fire, walk(6300, 400, ['U']), room=27, x=x, y=y, at={2: [[0xF6BE, 1]]})
    add('room27inv', fire, [(100, '')], room=27, x=x, y=y, pokes=[[0xB930, 1]], at={2: [[0xF6BE, 1]]})

    # ---- místnost 17: zvíře se otáčí za Wallym po celé šířce
    seventeen = ['místnost 17 a $DD33']
    for n, wx in enumerate((0x20, 0x51, 0x74, 0x8F, 0x90, 0xB7, 0xB8, 0xD8)):
        add('room17%s' % 'abcdefgh'[n], seventeen, [(3, ''), (40, 'L'), (120, ''), (200, 'R'), (60, '')],
            room=17, x=wx)

    # ---- zvíře místnosti 20: předmět 2 leží v místnosti, Wally nahoře
    twenty = ['zvíře $DB22']
    x, y = first(20)
    add('room20lies', twenty, walk(6400, 500, ['U']), room=20, x=x, y=y, pokes=[[0xFF88, 0x14]])
    add('room20wait', twenty, [(300, '')], room=20, x=x, y=y)
    for n, wx in enumerate((0x10, 0x60, 0xB0, 0xD0)):
        add('room20%s' % 'abcd'[n], twenty, [(3, ''), (250, ''), (60, 'R'), (60, 'L')], room=20, x=wx)

    # ---- tma místnosti 21
    dark = ['tma místnosti 21']
    x, y = first(21)
    add('room21light', dark, walk(6500, 400, ['U']), room=21, x=x, y=y, pokes=[[0xF6E3, 1]])
    add('room21turn', dark, [(120, '')], room=21, x=x, y=y, at={40: [[0xF6E3, 1]]})

    # ---- voda místnosti 23: vypouští se a je pryč
    water = ['voda místnosti 23', 'bublina $DC9A']
    x, y = first(23)
    add('room23out', water, walk(6600, 500, ['U']), room=23, x=x, y=y, at={2: [[0xB946, 0x0F]]})
    # ★ vypouštění je odpočet `$0F` řádků atributů (skript místnosti); větší
    # hodnota vede ukazatel `$B944` přes data hry až do zásobníku
    add('room23drain', water, [(240, ''), (60, 'L'), (60, 'R')], room=23, x=x, y=y,
        at={30: [[0xB946, 0x0F]]})
    # zátku vytáhne skript místnosti sám: Wally u bodu `$70`, `$58`
    add('room23plug', water, [(60, ''), (20, 'R'), (40, 'L')], room=23, x=0x70, y=0x58)
    add('room23swim', water, [(40, 'U'), (40, 'LU'), (40, 'RU'), (60, ''), (60, 'R'), (40, 'U')], room=23, x=x, y=y)
    add('room18swim', ['roj $DBF1 pod vodou', 'bublina $DC9A'],
        [(40, 'U'), (40, 'LU'), (40, 'RU'), (60, ''), (60, 'R'), (40, 'U'), (100, 'L')], room=18)

    # ---- místnost 26: po obou stranách bodu `$4A`, propadání, osvobozené zvíře
    swamp = ['místnost 26 a $DD05']
    add('room26free', swamp, walk(6700, 500, ['U']), room=26, pokes=[[0xF6E6, 1]])
    for n, wx in enumerate((0x10, 0x49, 0x4A, 0x90, 0xD0)):
        add('room26%s' % 'abcde'[n], swamp, [(3, ''), (80, 'R'), (80, ''), (150, 'L'), (60, '')], room=26, x=wx)
        add('room26%slast' % 'abcde'[n], swamp, [(3, ''), (80, 'R'), (80, ''), (150, 'L'), (60, '')], room=26,
            x=wx, pokes=last)

    # ---- místnost 28: body vlevo od `$3A`
    for n, wx in enumerate((0x10, 0x39, 0x3A, 0x80)):
        add('room28%s' % 'abcd'[n], ['místnost 28', 'zvíře $DC20'], [(3, ''), (60, ''), (120, 'L'), (60, 'R')],
            room=28, x=wx)

    # ---- konec hry v místnosti 19 (rutina místnosti skočí na závěr)
    add('finished', ['místnosti 19, 22 a 25'], [(10, ''), (5, 'R')], room=19,
        at={6: [[0xF6F0, 0x64], [0xF6F1, 1]]}, pokes=[[0xF6A6, 0x20]])
    add('half19a', ['místnosti 19, 22 a 25'], [(60, ''), (30, 'R')], room=19, pokes=[[0xF6F1, 1]])
    add('half19b', ['místnosti 19, 22 a 25'], [(60, ''), (30, 'R')], room=19, pokes=[[0xF6F0, 0x64]])
    return out


def sidecar(name):
    return os.path.join(OUT, name + '.meta')


def record_named(name):
    sc = scenarios()[name]
    source = Bot(sc) if sc['bot'] else None
    result, mem = T.record_script(name, sc, Watch, source)
    game = mem.game
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    as_text = lambda d: {str(k): v for k, v in d.items()}
    json.dump({'passes': len(result['passes']), 'end': result['end'],
               'reads': sorted(S.game_reads(mem)), 'pcs': sorted(mem.pcs),
               'calls': as_text(game.calls), 'hits': as_text(game.hits), 'lost': as_text(game.lost)},
              open(sidecar(name), 'w'))
    print('%-16s %5d pruchodu, konec %-8s mistnost %2d, dotyku %4d, zivotu %d'
          % (name, len(result['passes']), result['end'], mem.peek(P.ROOM), sum(game.hits.values()),
             sum(game.lost.values())), flush=True)
    return name


def entity_instructions():
    """Adresy instrukcí kódu zvířat a zařízení: kód M4 bez konců hry."""
    return [a for a in T.instructions() if not in_ranges(a, ENDS)]


def text_runs(missed):
    return ' '.join('$%04X' % a for a in missed[:24]) + (' … (%d)' % len(missed) if len(missed) > 24 else '')


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--keep', action='store_true')
    ap.add_argument('--index', action='store_true')
    args = ap.parse_args()
    all_sc = scenarios()
    instr = entity_instructions()
    # každá instrukce kódu zvířat patří právě jednomu druhu nebo společnému kusu
    owners = [r for spec in KINDS.values() for r in spec['code']] + [r for ranges in SHARED.values() for r in ranges]
    for a in instr:
        n = sum(lo <= a < hi for lo, hi in owners)
        assert n == 1, 'instrukce $%04X patri %d druhum' % (a, n)
    if args.list:
        for name, sc in all_sc.items():
            print('%-18s mistnost %2d  %s' % (name, sc['room'], ', '.join(sc['kinds'])))
        print(len(all_sc), 'zaznamu')
        return
    os.makedirs(OUT, exist_ok=True)
    names = [] if args.index else args.names or list(all_sc)
    todo = [name for name in names
            if not (args.keep and os.path.exists(sidecar(name)) and os.path.exists(os.path.join(OUT, name + '.json')))]
    from multiprocessing import Pool
    if todo:
        with Pool(min(6, len(todo))) as pool:
            for name in pool.imap_unordered(record_named, todo, chunksize=1):
                pass
    have = [name for name in all_sc if os.path.exists(sidecar(name))]
    absent = [name for name in all_sc if name not in have]
    results = {name: json.load(open(sidecar(name))) for name in have}
    for row in results.values():
        row['pcs'] = set(row['pcs'])
    total_pcs, reads, passes, ends = set(), set(), 0, {}
    for row in results.values():
        total_pcs |= row['pcs']
        reads.update(row['reads'])
        passes += row['passes']
        ends[row['end']] = ends.get(row['end'], 0) + 1

    def coverage(ranges, record_names):
        mine = [a for a in instr if in_ranges(a, ranges)]
        pcs = set()
        for name in record_names:
            pcs |= results[name]['pcs']
        return mine, [a for a in mine if a not in pcs]

    table = []
    image = S.L.memory_image()
    print('\n%-24s %7s %8s %8s %7s %6s %6s  %s' % ('druh', 'záznamů', 'průchodů', 'volání', 'dotyků', 'životů',
                                                  'konců', 'instrukcí'))
    for kind, spec in KINDS.items():
        own = [name for name in have if kind in all_sc[name]['kinds']]
        mine, missed = coverage(spec['code'], own)
        mark = lambda key: in_ranges(int(key), spec['code']) or int(key) in spec.get('life', ())
        calls = hits = lost = over = count = 0
        for name in own:
            row = results[name]
            count += row['passes']
            calls += sum(n for key, n in row['calls'].items() if mark(key))
            hits += sum(n for key, n in row['hits'].items() if mark(key))
            mine_lost = sum(n for key, n in row['lost'].items() if mark(key))
            lost += mine_lost
            over += row['end'] == 'gameOver' and mine_lost > 0
        touches = any(image[a] in (0xCD, 0xC3) and image[a + 1] | image[a + 2] << 8 == TOUCH for a in mine)
        table.append({'kind': kind, 'code': spec['code'], 'rooms': spec['rooms'], 'records': len(own),
                      'passes': count, 'calls': calls, 'hits': hits, 'lost': lost, 'ends': over,
                      'touches': touches, 'takes': touches or bool(spec.get('life')),
                      'instructions': len(mine), 'covered': len(mine) - len(missed), 'missed': missed})
        print('%-24s %7d %8d %8d %7d %6d %6d  %d z %d%s'
              % (kind, len(own), count, calls, hits, lost, over, len(mine) - len(missed), len(mine),
                 '  neprovedené: ' + text_runs(missed) if missed else ''))
    shared = []
    for what, ranges in SHARED.items():
        mine, missed = coverage(ranges, have)
        shared.append({'kind': what, 'code': ranges, 'instructions': len(mine),
                       'covered': len(mine) - len(missed), 'missed': missed})
        print('%-24s %s %d z %d%s' % (what, ' ' * 46, len(mine) - len(missed), len(mine),
                                      '  neprovedené: ' + text_runs(missed) if missed else ''))
    missed = [a for a in instr if a not in total_pcs]
    print('kód zvířat a zařízení celkem: %d z %d instrukcí' % (len(instr) - len(missed), len(instr)))
    reach = {}
    for address, what in OUT_OF_REACH.items():
        reach['%04X' % address] = address in total_pcs
        print('mimo dosah běžné hry $%04X (%s): %s' % (address, what, 'provedeno' if address in total_pcs else 'NE'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(sorted(total_pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump({'records': have, 'passes': passes, 'ends': ends, 'kinds': table, 'shared': shared,
               'instructions': len(instr), 'covered': len(instr) - len(missed), 'missed': missed,
               'outOfReach': reach, 'recordKinds': {name: all_sc[name]['kinds'] for name in have},
               'pokes': {name: bool(all_sc[name]['pokes'] or all_sc[name]['at']) for name in have}},
              open(os.path.join(OUT, 'index.json'), 'w'))
    if absent:
        print('chybi zaznamy: ' + ' '.join(absent[:20]) + (' …' if len(absent) > 20 else ''))
    print('%d zaznamu, %d pruchodu, konce %s -> build/entities/' % (len(have), passes, ends))


if __name__ == '__main__':
    main()
