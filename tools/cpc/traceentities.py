#!/usr/bin/env python3
"""Zvířata a zařízení originálu CPC **po druzích** → `build/cpc/entities/*.json`.

    ./tools/cpc/traceentities.py [--list] [--keep] [--index] [záznam …]

`--keep` nahraje jen záznamy, které v `build/cpc/entities/` chybí nebo mají
jiný scénář; `--index` jen složí souhrn z hotových.

Nadstavba `tools/cpc/tracerules.py`: originál běží v simulátoru sám, **bez
záplat kódu**, záznam má stejný tvar (průchod po průchodu: klávesy, události
v pořadí, všechny zápisy) a přehrává ho `tools/cpc/matchentities.mjs`. Jiné
jsou scénáře – CPC-M5 dokládá každý druh zvlášť:

- **druh × místnost × vchod**: hráč `seeker` jde za zvířetem toho druhu
  (polohy bere z volání dotyku `$33ED` minulého průchodu – podle toho, která
  rutina dotyk volala) a nechá se dotýkat; totéž s posledním životem (konec
  hry tím druhem)
- **stavy, které druh čte** (zápisy do dat před startem nebo před prvním
  průchodem): předmět v levé i pravé kapse, příznaky hádanek, voda, proud,
  oheň, tma, kde zvíře `$54B4` a tulák právě jsou
- **každá místnost**: stání a dvě náhodné procházky, totéž s posledním
  životem, **ztráta života** (příznak `$005B` zápisem do dat)
- **místa mimo dosah běžné hry** (zápis do dat): zvíře `$54B4` vytlačené
  pravým okrajem do další místnosti (`$5503`), Wally přesně uprostřed pásu
  místnosti 16
- **celá dohraná hra od startu originálu** (`fullgame`), je-li
  `tools/cpc/fullgame.json` (`tools/cpc/mkfullgame.py`) – bez zápisu do dat

Vypíše **pokrytí instrukcí kódu zvířat a zařízení po druzích** – u každého
druhu z jeho vlastních záznamů – a kolik volání dotyku, dotyků a ztracených
životů každý druh měl. `build/cpc/entities/index.json` je vstup
`tools/cpc/matchentities.mjs`, `reads.json` vstup `tools/cpc/dumpgame.py`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402
from cpcemu import A                                              # noqa: E402

OUT = os.path.join(S.L.BUILD, 'entities')
FULL_GAME = os.path.join(HERE, 'fullgame.json')
POCKETS, LIVES, LOSING = T.POCKETS, T.LIVES, T.LIFE
WALLY_X, WALLY_Y, ROOM = T.WALLY_X, T.WALLY_Y, T.ROOM
SWIMS, WATER = 0x006B, 0x2E8C
TOUCH, TOUCHED, TOUCH_LIFE = 0x33ED, 0x340B, 0x3416
# ★ zvíře `$521A` a tulák `$56EA` na dotyk skáčou (`JP $33ED`): na zásobníku
# je ten, kdo volal je
TOUCH_JUMPS = (0x5243, 0x5764)
# kde hra bere život jinak než osmnáctým dotykem
LIFE = {0x337B: 'propadnutí v místnosti 26', 0x465A: 'pás místnosti 16', 0x46C1: 'místnost 17',
        0x47DF: 'místnost 28', 0x5146: 'zvíře místnosti 20', 0x5468: 'zvíře místnosti 6'}

# druh → začátky jeho rutin a místnosti, ve kterých ho rutina místnosti volá
# (tabulky `$5AF4` a `$5AB6`, `app/cpc/gameRules.js`); rutina sahá po začátek
# další rutiny kteréhokoli druhu. `life` = kde bere život jinak než dotykem
KINDS = {
    'roj $4FDA':              {'starts': [0x4FDA, 0x4614], 'rooms': [0, 15]},
    'místnost 1 a $52F4':     {'starts': [0x4515, 0x52F4], 'rooms': [1]},
    'zvíře $54B4':            {'starts': [0x54B4, 0x4509], 'rooms': [1, 29, 30]},
    'tulák $56EA':            {'starts': [0x56EA], 'rooms': [1, 29, 30]},
    'čtveřice $57EB':         {'starts': [0x57EB], 'rooms': [2]},
    'roj $50EC':              {'starts': [0x50EC], 'rooms': [3]},
    'místnost 4 a terč $50A9': {'starts': [0x4549, 0x50A9], 'rooms': [4]},
    'zvíře $5424':            {'starts': [0x5424], 'rooms': [6], 'life': [0x5468]},
    'šachta: lano a $4F27':   {'starts': [0x45E9, 0x4D1F, 0x4F27], 'rooms': [8, 9, 10, 11]},
    'dno šachty $53B2 $4EDB': {'starts': [0x45FC, 0x53B2, 0x4EDB], 'rooms': [12]},
    'zvíře $521A':            {'starts': [0x521A, 0x4883], 'rooms': [13, 28]},
    'proud $5767 $57C8':      {'starts': [0x460E, 0x4D64, 0x5767], 'rooms': [14, 20]},
    'místnost 16':            {'starts': [0x461C, 0x506B, 0x50D0, 0x61AB], 'rooms': [16], 'life': [0x465A]},
    'oheň $5008':             {'starts': [0x5008], 'rooms': [16, 27]},
    'místnost 17 a $5361':    {'starts': [0x4686, 0x5361, 0x53FF], 'rooms': [17], 'life': [0x46C1]},
    'roj $51E8 pod vodou':    {'starts': [0x46E7, 0x51E8], 'rooms': [18]},
    'bublina $52AF':          {'starts': [0x52AF], 'rooms': [18, 23]},
    'zvíře $510F':            {'starts': [0x46C5, 0x510F, 0x4888], 'rooms': [20], 'life': [0x5146]},
    'tma místnosti 21':       {'starts': [0x46D5, 0x4891], 'rooms': [21]},
    'voda místnosti 23':      {'starts': [0x46F6, 0x2EEF, 0x51B4], 'rooms': [23]},
    'padající $5268':         {'starts': [0x4714, 0x5268], 'rooms': [24]},
    'místnost 26 a $5321':    {'starts': [0x4732, 0x5321], 'rooms': [26], 'life': [0x337B]},
    'místnost 28':            {'starts': [0x47B6], 'rooms': [28], 'life': [0x47DF]},
    'figura $504E':           {'starts': [0x504E, 0x47E8], 'rooms': [30]},
    'tři sprity $517A':       {'starts': [0x5172], 'rooms': [24, 30]},
    'kulisy po Wallym':       {'starts': [0x45E8, 0x47E7, 0x482F, 0x48A6],
                               'rooms': [0, 4, 5, 6, 7, 25, 29]},
    'místnosti 19, 22 a 25':  {'starts': [0x457A, 0x46DF, 0x472D], 'rooms': [19, 22, 25]},
}
# společné kusy: z čeho jsou zvířata složená
SHARED = {
    'dotyk $33ED':         [0x33ED],
    'běžící text $4A3A':   [0x4A3A],
    'krok a seznam $4E36': [0x4E36],
    'náhoda $4F71':        [0x4F71],
    'fáze $4F89':          [0x4F89],
    'blízko $5825':        [0x5825],
}
# konce hry a procenta jsou pravidla CPC-M4, ne zvířata
ENDS = ((0x2E9F, 0x2EC9), (0x3035, 0x305A), (0x32F2, 0x3344))
# místa, která běžná hra nedosáhne a CPC-M5 je dokládá ze zápisu do dat
OUT_OF_REACH = {0x5503: 'zvíře $54B4 vytlačené pravým okrajem do další místnosti'}
# kde zvíře `$54B4` a tulák jsou: ukazatele do seznamu místností `$55BD`
SPOT = {1: 0x55BE, 29: 0x55BF, 30: 0x55C0}
ANIMAL, ANIMAL_SPOT = 0x2E8D, 0x2E8F
WANDERER_SPOT, WANDERER, WANDERER_STEP = 0x2E97, 0x2E99, 0x2E9B


def in_ranges(a, ranges):
    return any(lo <= a < hi for lo, hi in ranges)


def entity_instructions():
    """Adresy instrukcí kódu zvířat a zařízení: kód CPC-M4 bez konců hry."""
    return [a for a in T.instructions() if not in_ranges(a, ENDS)]


def ownership():
    """Každá instrukce kódu zvířat patří rutině s nejbližším začátkem pod
    ní: (druh → úseky kódu, společný kus → úseky kódu)."""
    owners = {}
    for kind, spec in KINDS.items():
        for a in spec['starts']:
            assert a not in owners, '$%04X' % a
            owners[a] = ('kind', kind)
    for what, starts in SHARED.items():
        for a in starts:
            assert a not in owners, '$%04X' % a
            owners[a] = ('shared', what)
    starts = sorted(owners)
    limits = [hi for lo, hi, what in T.M4_CODE]
    kinds = {kind: [] for kind in KINDS}
    shared = {what: [] for what in SHARED}
    for i, a in enumerate(starts):
        after = starts[i + 1] if i + 1 < len(starts) else 0x10000
        end = min([hi for hi in limits if hi > a] + [after])
        assert any(lo <= a < hi for lo, hi, what in T.M4_CODE), 'začátek $%04X není v kódu CPC-M4' % a
        where, name = owners[a]
        (kinds if where == 'kind' else shared)[name].append((a, min(end, after)))
    return kinds, shared


CODE, SHARED_CODE = ownership()


class Watch:
    """Počítá dotyky a ztracené životy podle toho, která rutina je způsobila,
    a hráči říká, kde zvířata minulý průchod byla."""

    def __init__(self, sc):
        self.sc = sc
        self.bot = BOTS[sc['bot']] if sc.get('bot') else None
        self.seen, self.caller, self.jumped = [], 0, 0
        self.calls, self.hits, self.lost = {}, {}, {}
        self.state = {}

    def install(self, m):
        ram = m.mem.ram

        def jump(pc):
            return lambda m: setattr(self, 'jumped', pc)

        def touch(m):
            sp = m.r[S.SP]
            self.caller = caller = self.jumped or ram[sp] | ram[(sp + 1) & 0xFFFF] << 8
            self.jumped = 0
            self.calls[caller] = self.calls.get(caller, 0) + 1
            self.seen.append((ram[0x0090], ram[0x0091], caller))

        def touched(m):
            self.hits[self.caller] = self.hits.get(self.caller, 0) + 1

        def life(m):
            self.lost[self.caller] = self.lost.get(self.caller, 0) + 1

        def taken(pc):
            def trap(m):
                if m.r[A] and not ram[LOSING]:
                    self.lost[pc] = self.lost.get(pc, 0) + 1
            return trap

        for pc in TOUCH_JUMPS:
            m.traps[pc] = jump(pc)
        m.traps[TOUCH] = touch
        m.traps[TOUCHED] = touched
        m.traps[TOUCH_LIFE] = life
        for pc in LIFE:
            m.traps[pc] = taken(pc)

    def __call__(self, m, index, held):
        if index == 0:
            self.install(m)
        if self.bot:
            held = self.bot(m.mem.ram, index, self.seen, self.state)
        self.seen = []
        return held


def seeker(ranges):
    """Hráč, který jde za nejbližším zvířetem z rutin `ranges` (bez nich za
    kterýmkoli) a nechá se dotýkat; bez zvířat přechází sem a tam."""
    def bot(ram, index, seen, state):
        wx, wy = ram[WALLY_X], ram[WALLY_Y]
        if ram[LOSING]:
            return ''
        mine = [(x, y) for x, y, caller in seen if in_ranges(caller, ranges)]
        if not mine:
            mine = [(x, y) for x, y, caller in seen]
        if not mine:
            return 'R' if (index // 48) % 2 == 0 else 'L'
        tx, ty = min(mine, key=lambda p: abs(p[0] - wx) + abs(p[1] - wy) // 2)
        up = ''
        if ram[SWIMS]:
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
    """Záznamy: jméno → scénář `tracerules.record` + `kinds` (čí jsou) a `bot`."""
    M = S.L.memory_image()
    out = {}
    ways = P.entries(M)
    rooms = kind_rooms()
    walk = P.walk

    def add(name, kinds, keys=None, room=0, x=None, y=None, pokes=None, at=None, bot=None, passes=None):
        assert name not in out, name
        if room in (18, 23):
            # ★ hladinu `$2E8C` nuluje jen vstup do místnosti (`tracerules.py`)
            pokes = [[WATER, 0]] + (pokes or [])
        if room == 12 and y is None:
            # ★ podlaha dna šachty je řádek `$50`
            y = 0x50
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [],
                     'keys': keys if keys is not None else [(passes, '')],
                     'at': {int(k): v for k, v in (at or {}).items()}, 'bot': bot, 'kinds': kinds}

    def here(room, x=None, wanderer=None, step=None):
        """Zápisy před prvním průchodem: zvíře `$54B4` (na bodě x) a tulák v místnosti."""
        w = []
        if x is not None:
            w += [[ANIMAL_SPOT, SPOT[room] & 255], [ANIMAL_SPOT + 1, SPOT[room] >> 8], [ANIMAL, x]]
        if wanderer is not None:
            w += [[WANDERER_SPOT, SPOT[room] & 255], [WANDERER_SPOT + 1, SPOT[room] >> 8], [WANDERER, wanderer]]
        if step is not None:
            w += [[WANDERER_STEP, step]]
        return w

    def first(room):
        x, y = ways.get(room, [(0x78, 0x58)])[0]
        return x, (0x50 if room == 12 else y)

    last = [[LIVES, 0]]
    number = 0
    for kind, spec in KINDS.items():
        number += 1
        tag = 'k%02d' % number
        BOTS[tag] = seeker(CODE[kind])
        for room in spec['rooms']:
            entries = ways.get(room, [(0x78, 0x58)])[:2]
            at = {}
            if kind == 'zvíře $54B4':
                at = {0: here(room, x=0x70)}
            elif kind == 'tulák $56EA':
                at = {0: here(room, wanderer=0x90)}
            for n, (x, y) in enumerate(entries):
                add('%s_%02d%s' % (tag, room, 'ab'[n]), [kind], room=room, x=x, y=y, bot=tag, passes=300, at=at)
            # konec hry tím druhem: poslední život
            x, y = entries[0]
            add('%s_%02dlast' % (tag, room), [kind], room=room, x=x, y=y, bot=tag, passes=600, pokes=last, at=at)
    # každá místnost: stání a dvě procházky – patří všem druhům místnosti
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x78, 0x58)])[-1]
        add('room%02didle' % room, rooms.get(room, []), [(300, '')], room=room, x=x, y=y)
        for seed in range(2):
            add('room%02dwalk%d' % (room, seed), rooms.get(room, []),
                walk(5000 + room * 4 + seed, 400, ['1', '2', 'U', 'U', 'RU', 'LU']), room=room, x=x, y=y)
        # totéž s posledním životem: konec hry tím, co v místnosti život bere
        add('room%02didlelast' % room, rooms.get(room, []), [(300, '')], room=room, x=x, y=y, pokes=last)
        add('room%02dwalklast' % room, rooms.get(room, []),
            walk(5200 + room * 4, 600, ['U']), room=room, x=x, y=y, pokes=last)

    # ztráta života v každé místnosti (příznak `$005B` zápisem do dat): 96
    # obrazů, ve kterých se zvířata hýbou dál, a návrat na podlahu místnosti.
    # ★ Místnosti bez podlahy (šachta 8–11, místnost 20): Wally nejdřív padá
    for room in range(D.ROOMS):
        for n, (x, y) in enumerate(ways.get(room, [(0x78, 0x58)])[:3]):
            add('life%02d%s' % (room, 'abc'[n]), rooms.get(room, []), [(40, ''), (30, 'R'), (30, 'L')],
                room=room, x=x, y=y, at={5: [[LOSING, 1]], 60: [[LOSING, 1]]})

    # ---- předměty, které zvířata a zařízení čtou z kapes: v levé i v pravé
    held = {6: (3, 'zvíře $5424'), 17: (0x13, 'místnost 17 a $5361'), 20: (2, 'zvíře $510F'),
            26: (9, 'místnost 26 a $5321'), 28: (0x10, 'místnost 28')}
    for room, (obj, kind) in held.items():
        x, y = first(room)
        for pocket in (0, 1):
            add('held%02d%s' % (room, 'ab'[pocket]), [kind], walk(6000 + room * 2 + pocket, 500, ['U']),
                room=room, x=x, y=y, pokes=[[POCKETS + pocket, obj]])
            add('held%02d%sidle' % (room, 'ab'[pocket]), [kind], [(150, ''), (120, 'L'), (250, 'R'), (80, 'L')],
                room=room, x=x, y=y, pokes=[[POCKETS + pocket, obj]])

    # ---- místnost 1: věc roste až do konce (předmět se objeví)
    one = ['místnost 1 a $52F4']
    add('grow01', one, [(60, ''), (30, 'R'), (30, '')], room=1, at={2: [[0x0089, 1]]})
    add('grow01late', one, [(60, '')], room=1, at={20: [[0x0089, 9]]})

    # ---- zvíře `$54B4` v každé své místnosti: s předmětem 7 couvá a přes
    # okraj odejde do sousední místnosti seznamu; na konci seznamu zůstane
    beast = ['zvíře $54B4']
    for room in (1, 29, 30):
        for pocket in (0, 1):
            # Wally vpravo od něj: tlačí ho doleva, přes okraj do místnosti před ní v seznamu
            add('push%02dl%s' % (room, 'ab'[pocket]), beast, [(3, ''), (40, ''), (20, 'L'), (20, '')],
                room=room, x=0xD0, pokes=[[POCKETS + pocket, 7]], at={0: here(room, x=0x14)})
            # Wally vlevo: tlačí ho doprava (★ z místnosti 1 a 29 mimo dosah
            # běžné hry – `$5503`)
            add('push%02dr%s' % (room, 'ab'[pocket]), beast, [(3, ''), (40, ''), (20, 'R'), (20, '')],
                room=room, x=0x10, pokes=[[POCKETS + pocket, 7]], at={0: here(room, x=0xD0)})
            # uprostřed: couvá před ním na obě strany
            add('push%02dm%s' % (room, 'ab'[pocket]), beast, [(3, ''), (60, 'L'), (30, ''), (90, 'R'), (30, '')],
                room=room, x=0x90, pokes=[[POCKETS + pocket, 7]], at={0: here(room, x=0x60)})
        # plivání (`$0082`): nad body `$26`–`$55` i mimo ně
        for n, x in enumerate((0x26, 0x40, 0x55, 0x56, 0x25, 0xA0)):
            add('spit%02d%s' % (room, 'abcdef'[n]), beast + (['figura $504E'] if room == 30 else []),
                [(200, ''), (50, 'L'), (50, 'R')], room=room, at={0: here(room, x=x) + [[0x0082, 1]]})
        # není tu: rutina se vrátí hned
        away = 1 if room != 1 else 30
        add('away%02d' % room, beast, [(40, ''), (40, 'R'), (40, 'L')], room=room,
            at={0: here(away, x=0x70)})

    # ---- tulák: v každé své místnosti v obou směrech, přes okraje do
    # sousední, šíp ho otočí (předmět `$0E` a nahoru)
    wanderer = ['tulák $56EA']
    for room in (1, 29, 30):
        for n, (x, step) in enumerate(((0x20, 0xFE), (0xD0, 0x02), (0x80, 0xFE), (0x80, 0x02))):
            add('tramp%02d%s' % (room, 'abcd'[n]), wanderer, [(160, ''), (50, 'R'), (50, 'L')], room=room,
                at={0: here(room, wanderer=x, step=step)})
        for pocket in (0, 1):
            # šíp doprava a doleva: Wally se nejdřív otočí chůzí
            add('arrow%02dr%s' % (room, 'ab'[pocket]), wanderer,
                [(4, 'R'), (2, ''), (2, 'U'), (40, ''), (2, 'U'), (60, ''), (2, 'U'), (60, '')], room=room, x=0x30,
                pokes=[[POCKETS + pocket, 0x0E]], at={0: here(room, wanderer=0xA0, step=0xFE)})
            add('arrow%02dl%s' % (room, 'ab'[pocket]), wanderer,
                [(4, 'L'), (2, ''), (2, 'U'), (40, ''), (2, 'U'), (60, ''), (2, 'U'), (60, '')], room=room, x=0xC0,
                pokes=[[POCKETS + pocket, 0x0E]], at={0: here(room, wanderer=0x40, step=0x02)})

    # ---- místnost 4: terč pryč, co sjíždí, šíp terč trefí
    four = ['místnost 4 a terč $50A9']
    x, y = first(4)
    add('room04gone', four, [(150, ''), (50, 'L'), (50, 'R')], room=4, x=x, y=y, at={0: [[0x007F, 1]]})
    add('room04down', four, [(160, '')], room=4, x=x, y=y, at={0: [[0x0085, 0x10], [0x007F, 1]]})
    add('room04low', four, [(60, '')], room=4, x=x, y=y, at={0: [[0x0085, 0x5C]]})
    add('room04done', four, [(60, '')], room=4, x=x, y=y, at={0: [[0x0085, 0x64], [0x007F, 1]]})
    for pocket in (0, 1):
        add('room04arrow%s' % 'ab'[pocket], four, [(4, 'R'), (2, ''), (2, 'U'), (80, ''), (2, 'U'), (80, '')],
            room=4, x=0x40, pokes=[[POCKETS + pocket, 0x0E]])

    # ---- šachta: po laně nahoru a dolů, mimo lano, se skokem
    for room in (8, 9, 10, 11, 12):
        # ★ podlaha dna šachty je řádek `$50` (`$33B3`), jinde `$58`
        floor = 0x50 if room == 12 else 0x58
        kind = ['šachta: lano a $4F27'] + (['dno šachty $53B2 $4EDB'] if room == 12 else [])
        add('rope%02d' % room, kind, [(3, ''), (40, 'U'), (6, ''), (30, 'U'), (10, 'L'), (60, 'R'), (40, 'U'),
                                     (20, '')], room=room, x=0xA4, y=floor)
        add('rope%02djump' % room, kind, [(3, ''), (10, 'U'), (5, 'J'), (10, 'UJ'), (20, 'L'), (12, 'RJ'),
                                         (30, 'R'), (30, 'U'), (6, ''), (40, 'L')], room=room, x=0xA4, y=floor)
        add('rope%02dleft' % room, kind, [(3, ''), (10, 'L'), (30, 'U'), (30, 'R'), (30, 'U'), (10, '')],
            room=room, x=0xA8, y=floor)
        # ztráta života na laně
        add('rope%02dlife' % room, kind, [(3, ''), (20, 'U'), (60, '')], room=room, x=0xA4, y=floor,
            at={12: [[LOSING, 1]]})
    # konec hry zvířaty šachty: Wally se drží lana a pouští, dokud se ho nedotknou osmnáctkrát
    # (★ bez podlahy pak padá až na dno šachty a teprve tam o život přijde)
    for room in (9, 10, 11):
        add('rope%02dlast' % room, ['šachta: lano a $4F27'], [(6, 'U'), (6, '')] * 50, room=room, x=0xA4, y=0x30,
            pokes=last)
    # dno šachty: Wally pod tím, co padá
    drop = ['dno šachty $53B2 $4EDB']
    for n, x in enumerate((0x50, 0x54, 0x48, 0x5C)):
        add('drop12%s' % 'abcd'[n], drop, [(250, '')], room=12, x=x, y=0x50)
        add('drop12%slast' % 'abcd'[n], drop, [(250, '')], room=12, x=x, y=0x50, pokes=last)

    # ---- proud místností 14 a 20: běží, neběží, nese Wallyho nahoru
    stream = ['proud $5767 $57C8']
    for room in (14, 20):
        add('stream%02d' % room, stream, [(3, ''), (120, ''), (20, 'L'), (40, 'R'), (60, '')], room=room, x=0x8C,
            at={2: [[0x006D, 0x60]]})
        add('stream%02drun' % room, stream, walk(6100 + room, 400, ['U']), room=room, at={2: [[0x006D, 0xF0]]})
        add('stream%02din' % room, stream, [(3, ''), (20, 'R'), (60, ''), (30, 'L'), (30, 'R'), (80, '')],
            room=room, x=0x78, at={2: [[0x006D, 0x40]]})
        add('stream%02doff' % room, stream, [(3, ''), (30, ''), (40, ''), (20, 'L')], room=room, x=0x8C,
            at={2: [[0x006D, 0x60]], 30: [[0x006D, 0x02]]})
        # ★ v místnosti 20 Wallyho nahoře čeká zvíře `$510F` – bez předmětu 2
        # a když předmět `$14` neleží, kde ležel (`$009F`)
        both = stream + (['zvíře $510F', 'tři sprity $517A'] if room == 20 else [])
        gone = [[0x009F, 0x00]] if room == 20 else []
        add('stream%02dup' % room, both, [(3, ''), (220, '')], room=room, x=0x8C, at={2: [[0x006D, 0xF0]] + gone})
        add('stream%02duplast' % room, both, [(3, ''), (300, '')], room=room, x=0x8C, pokes=last,
            at={2: [[0x006D, 0xF0]] + gone})
        for pocket in (0, 1):
            add('stream%02dup%s' % (room, 'ab'[pocket]), both, [(3, ''), (200, '')], room=room, x=0x8C,
                pokes=[[POCKETS + pocket, 2]], at={2: [[0x006D, 0xF0]] + gone})
        add('stream%02djump' % room, stream, [(3, ''), (10, 'RJ'), (60, ''), (10, 'LJ'), (80, '')],
            room=room, x=0x80, at={2: [[0x006D, 0x50]]})
    # zvíře místnosti 20: předmět `$14` leží (čeká), Wally blízko něj dole
    twenty = ['zvíře $510F', 'tři sprity $517A']
    add('room20lies', twenty, [(3, ''), (200, '')], room=20, x=0x8C, at={2: [[0x006D, 0xF0]]})
    for n, wx in enumerate((0x10, 0x40, 0x70, 0xB0)):
        add('room20near%s' % 'abcd'[n], twenty, [(3, ''), (80, ''), (40, 'R'), (40, 'L')], room=20, x=wx,
            at={2: [[0x2E9C, 0x70], [0x2E9D, 0x50]]})
        add('room20near%slast' % 'abcd'[n], twenty, [(3, ''), (120, '')], room=20, x=wx, pokes=last,
            at={2: [[0x2E9C, 0x70], [0x2E9D, 0x50]]})

    # ---- místnost 16: pás z obou stran, zařízení zneškodněné (`$00C0`),
    # oheň uhašený (`$0080`), konec (`$0086`)
    belt = ['místnost 16', 'oheň $5008']
    x, y = first(16)
    add('room16safe', belt, walk(6200, 400, ['U']), room=16, x=x, y=y, at={0: [[0x00C0, 0x0A]]})
    add('room16out', belt, walk(6201, 400, ['U']), room=16, x=x, y=y, at={0: [[0x0086, 1], [0x0080, 1]]})
    add('room16text', belt, [(250, '')], room=16, x=x, y=y, at={0: [[0x0086, 1]]})
    add('room16cold', belt, [(100, '')], room=16, x=x, y=y, at={0: [[0x0080, 1]]})
    for n, wx in enumerate((0x20, 0x38, 0x39, 0xAC, 0xAD, 0xD0)):
        add('room16%s' % 'abcdef'[n], belt, [(3, ''), (60, 'R'), (100, ''), (120, 'L'), (100, '')], room=16, x=wx)
        add('room16%slast' % 'abcdef'[n], belt, [(3, ''), (60, 'R'), (100, ''), (120, 'L'), (100, ''), (100, 'R')],
            room=16, x=wx, pokes=last)
    # ★ mimo dosah běžné hry: Wally přesně uprostřed pásu (život bere už okraj)
    for n, wx in enumerate((0x73, 0x74, 0x3A, 0xAB)):
        add('room16mid%d' % n, belt, [(3, ''), (110, ''), (20, 'L')], room=16, x=wx)

    # ---- oheň místnosti 27: hoří a nehoří
    fire = ['oheň $5008']
    x, y = first(27)
    add('room27burn', fire, walk(6300, 300, ['U']), room=27, x=x, y=y, at={2: [[0x0053, 1]]})
    add('room27late', fire, [(100, '')], room=27, x=x, y=y, at={40: [[0x0053, 1]]})

    # ---- místnost 17: figura se otáčí za Wallym po celé šířce
    seventeen = ['místnost 17 a $5361']
    for n, wx in enumerate((0x20, 0x51, 0x74, 0x8F, 0x90, 0xB7, 0xB8, 0xD8)):
        add('room17%s' % 'abcdefgh'[n], seventeen, [(3, ''), (40, 'L'), (120, ''), (200, 'R'), (60, '')],
            room=17, x=wx)
        add('room17%slast' % 'abcdefgh'[n], seventeen, [(3, ''), (40, 'L'), (120, ''), (200, 'R'), (200, 'L')],
            room=17, x=wx, pokes=last)

    # ---- zvíře místnosti 6: po celé šířce, s posledním životem
    six = ['zvíře $5424']
    for n, wx in enumerate((0x30, 0x80, 0xD0)):
        add('room06%s' % 'abc'[n], six, [(3, ''), (200, ''), (60, 'L')], room=6, x=wx)
        add('room06%slast' % 'abc'[n], six, [(3, ''), (300, 'L')], room=6, x=wx, pokes=last)

    # ---- tma místnosti 21
    dark = ['tma místnosti 21']
    x, y = first(21)
    add('room21light', dark, walk(6500, 300, ['U']), room=21, x=x, y=y, at={0: [[0x0078, 1], [T.OBJECTS + 2, 0]]})
    add('room21turn', dark, [(120, '')], room=21, x=x, y=y, at={40: [[0x0078, 1], [T.OBJECTS + 2, 0]]})

    # ---- voda místnosti 23: vypouští se a je pryč
    water = ['voda místnosti 23', 'bublina $52AF']
    x, y = first(23)
    add('room23out', water, walk(6600, 400, ['U']), room=23, x=x, y=y, at={2: [[WATER, 0x08]]})
    add('room23drain', water, [(200, ''), (50, 'L'), (50, 'R')], room=23, x=x, y=y, at={30: [[WATER, 0x08]]})
    # zátku vytáhne skript místnosti sám: Wally u bodu `$70`, `$58`
    add('room23plug', water, [(60, ''), (20, 'R'), (40, 'L')], room=23, x=0x70, y=0x58)
    add('room23swim', water, [(40, 'U'), (40, 'LU'), (40, 'RU'), (60, ''), (60, 'R'), (40, 'U')], room=23, x=x, y=y)
    add('room18swim', ['roj $51E8 pod vodou', 'bublina $52AF'],
        [(40, 'U'), (40, 'LU'), (40, 'RU'), (60, ''), (60, 'R'), (40, 'U'), (100, 'L')], room=18)

    # ---- místnost 26: po obou stranách bodu `$4A`, propadání, osvobozená figura
    swamp = ['místnost 26 a $5321']
    add('room26free', swamp, walk(6700, 400, ['U']), room=26, at={0: [[0x007B, 1]]})
    for n, wx in enumerate((0x10, 0x30, 0x49, 0x4A, 0x90, 0xD0)):
        add('room26%s' % 'abcdef'[n], swamp, [(3, ''), (80, 'R'), (80, ''), (150, 'L'), (60, '')], room=26, x=wx,
            y=0x58)
        add('room26%slast' % 'abcdef'[n], swamp, [(3, ''), (80, 'R'), (80, ''), (150, 'L'), (60, '')], room=26,
            x=wx, y=0x58, pokes=last)

    # ---- místnost 28: body vlevo od `$3A`
    for n, wx in enumerate((0x10, 0x39, 0x3A, 0x80)):
        add('room28%s' % 'abcd'[n], ['místnost 28', 'zvíře $521A'], [(3, ''), (60, ''), (120, 'L'), (60, 'R')],
            room=28, x=wx)
        add('room28%slast' % 'abcd'[n], ['místnost 28', 'zvíře $521A'], [(3, ''), (60, ''), (200, 'L')],
            room=28, x=wx, pokes=last)

    # ---- konec hry v místnosti 19 (rutina místnosti skočí na závěr)
    ends = ['místnosti 19, 22 a 25']
    add('finished', ends, [(10, ''), (5, 'R')], room=19, at={6: [[0x0085, 0x64], [0x0086, 1]]},
        pokes=[[T.SOLVED, 0x20]])
    add('half19a', ends, [(60, ''), (30, 'R')], room=19, at={0: [[0x0086, 1]]})
    add('half19b', ends, [(60, ''), (30, 'R')], room=19, at={0: [[0x0085, 0x64]]})

    # ---- celá dohraná hra od startu originálu: klávesy našel hledač
    if os.path.exists(FULL_GAME):
        full = json.load(open(FULL_GAME))
        add('fullgame', [], [(n, keys) for n, keys in full['keys']])
        out['fullgame']['random'] = full.get('random')
    return out


def sidecar(name):
    return os.path.join(OUT, name + '.meta')


def scenario_text(sc):
    return json.dumps({k: v for k, v in sc.items()}, sort_keys=True, default=str)


def record_named(name):
    sc = scenarios()[name]
    watch = Watch(sc)
    try:
        result, m = T.record(name, sc, watch)
    except RuntimeError as error:
        print('CHYBA %s' % error, flush=True)
        return None
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    as_text = lambda d: {str(k): v for k, v in d.items()}
    json.dump({'passes': len(result['passes']), 'end': result['end'], 'scenario': scenario_text(sc),
               'reads': sorted(S.game_reads(m)), 'pcs': sorted(m.pcs),
               'calls': as_text(watch.calls), 'hits': as_text(watch.hits), 'lost': as_text(watch.lost)},
              open(sidecar(name), 'w'))
    print('%-18s %5d pruchodu, konec %-8s mistnost %2d, dotyku %4d, zivotu %d'
          % (name, len(result['passes']), result['end'], m.peek(ROOM), sum(watch.hits.values()),
             sum(watch.lost.values())), flush=True)
    return name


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
    owners = [r for ranges in CODE.values() for r in ranges] + [r for ranges in SHARED_CODE.values() for r in ranges]
    for a in instr:
        n = sum(lo <= a < hi for lo, hi in owners)
        assert n == 1, 'instrukce $%04X patri %d druhum' % (a, n)
    if args.list:
        for name, sc in all_sc.items():
            print('%-18s mistnost %2d, %4d pruchodu  %s' % (name, sc['room'], len(P.expand(sc['keys'])),
                                                           ', '.join(sc['kinds'])))
        print(len(all_sc), 'zaznamu,', sum(len(P.expand(sc['keys'])) for sc in all_sc.values()), 'pruchodu nejvys')
        return
    os.makedirs(OUT, exist_ok=True)

    def done(name):
        if not (os.path.exists(sidecar(name)) and os.path.exists(os.path.join(OUT, name + '.json'))):
            return False
        return json.load(open(sidecar(name))).get('scenario') == scenario_text(all_sc[name])

    names = [] if args.index else args.names or list(all_sc)
    todo = [name for name in names if not (args.keep and done(name))]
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
        mine, missed = coverage(CODE[kind], own)
        mark = lambda key: in_ranges(int(key), CODE[kind]) or int(key) in spec.get('life', ())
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
        table.append({'kind': kind, 'code': CODE[kind], 'rooms': spec['rooms'], 'records': len(own),
                      'passes': count, 'calls': calls, 'hits': hits, 'lost': lost, 'ends': over,
                      'touches': touches, 'takes': touches or bool(spec.get('life')),
                      'instructions': len(mine), 'covered': len(mine) - len(missed), 'missed': missed})
        print('%-24s %7d %8d %8d %7d %6d %6d  %d z %d%s'
              % (kind, len(own), count, calls, hits, lost, over, len(mine) - len(missed), len(mine),
                 '  neprovedené: ' + text_runs(missed) if missed else ''))
    shared = []
    for what, ranges in SHARED_CODE.items():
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
    full = None
    if 'fullgame' in results:
        row = results['fullgame']
        full = {'passes': row['passes'], 'end': row['end'], 'lost': sum(row['lost'].values())}
        print('celá hra od startu: %d průchodů, konec %s, ztracených životů %d' % (full['passes'], full['end'],
                                                                              full['lost']))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(sorted(total_pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump({'records': have, 'passes': passes, 'ends': ends, 'kinds': table, 'shared': shared,
               'instructions': len(instr), 'covered': len(instr) - len(missed), 'missed': missed,
               'outOfReach': reach, 'recordKinds': {name: all_sc[name]['kinds'] for name in have},
               'pokes': {name: bool(all_sc[name]['pokes'] or all_sc[name]['at']) for name in have},
               'lifeRooms': sorted({all_sc[name]['room'] for name in have if name.startswith('life')}),
               'fullgame': full},
              open(os.path.join(OUT, 'index.json'), 'w'))
    if absent:
        print('chybi zaznamy: ' + ' '.join(absent[:20]) + (' …' if len(absent) > 20 else ''))
    print('%d zaznamu, %d pruchodu, konce %s -> build/cpc/entities/' % (len(have), passes, ends))


if __name__ == '__main__':
    main()
