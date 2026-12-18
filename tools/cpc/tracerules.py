#!/usr/bin/env python3
"""Celé partie originálu CPC průchod po průchodu → `build/cpc/rules/*.json`.

    ./tools/cpc/tracerules.py [--list] [--index] [záznam …]

**Originál běží celý a bez záplat kódu** – i s rutinami místností (zvířata,
zařízení; tabulky `$5AF4`, `$5AB6`), které `tools/cpc/tracephysics.py`
v datech vypíná. Záznam = jedna partie od startu hry `$3344` se skriptem
kláves: start jako originál, hry náhodnou procházkou až do konce, každá
místnost ze všech vstupů, stání v každé místnosti, předměty, které zvířata
a zařízení čtou z kapes, stavy hádanek zápisem do dat před startem
a uprostřed záznamu (`pokes`, `at` – **data, ne kód**), ztráta života v každé
místnosti, konec hry `CONGRATULATIONS!` a konce s různými procenty.

Průchod (příchod na `$3087`) nese totéž co u `tracephysics.py` a navíc
události:

- `r` – **náhoda**: hodnota registru R na `$4F82` (`LD A,R`); převodu ji
  dodá nástroj (`MILNIKY.md`: náhoda remaku je vlastní)
- `d` – zpoždění `$6233` (počet otáček HL): šum zařízení místnosti 16
  `$61AB` a znělka vyřešené části `$61F5`
- `w` – zpoždění `$32D7` (počet otáček BC a otisk videopaměti): kroky
  závěrečné sekvence `$32F2`
- `k` – originál čeká na klávesu na obrazovce konce (`$5EA4` z `$3057`):
  otisk videopaměti; tím záznam končí – `gameOver` (`$3035`), nebo `solved`
  (`$32F2`)

Časy událostí jsou v mikrosekundách stroje od začátku průchodu – z nich
jsou změřené časy závěrečné sekvence a obrazovek konce (`MILNIKY.md`).

Vedle každého záznamu `*.meta` (co četl a provedl); `index.json`,
`reads.json` (adresy dat, která hra četla → `dumpgame.py`), `pcs.json`
a pokrytí instrukcí kódu CPC-M4 se skládají ze všech hotových záznamů při
každém běhu – vyjmenované záznamy se tak k hotovým přidají.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import coverage as C                                              # noqa: E402
import tracephysics as P                                          # noqa: E402
from cpcemu import A, B, C as RC, H, L                            # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rules')
START, PLACED, TOP, LOOP, GAME_OVER, MENU = P.START, P.PLACED, P.TOP, P.LOOP, P.GAME_OVER, P.MENU
SHOWN = P.SHOWN
FINISHED = 0x32F2
RANDOM = 0x4F84               # instrukce za `LD A,R`
DELAYS = (0x61D2, 0x61E5, 0x6217)   # `CALL $6233`
WAITS = (0x3315, 0x332F)      # `CALL $32D7`
KEY = 0x3057                  # `CALL $5EA4` na obrazovce konce
PAUSE = 0x3519                # `JP $5EA4` – pauza originálu
ROOM, WALLY_X, WALLY_Y, POCKETS = P.ROOM, P.WALLY_X, P.WALLY_Y, P.POCKETS
OBJECTS = P.OBJECTS
LIVES, SOLVED, LIFE = 0x2E7A, 0x003B, 0x005B

# kód CPC-M4: rutiny místností a konce hry, které převádí `app/cpc/gameRules.js`
M4_CODE = (
    (0x2E9F, 0x2EC9, 'procenta $2E9F'),
    (0x2EEF, 0x2EFE, 'hladina místnosti 23 $2EEF'),
    (0x3035, 0x305A, 'konec hry $3035'),
    (0x32F2, 0x3344, 'závěr $32F2'),
    (0x33ED, 0x3421, 'dotyk $33ED'),
    (0x4509, 0x47F1, 'rutiny místností před Wallym $4509–$47E8'),
    (0x482F, 0x48DB, 'rutiny místností po Wallym $482F–$48C6'),
    (0x4A3A, 0x4A65, 'start běžícího textu $4A3A'),
    (0x4D1F, 0x4DA0, 'lano $4D1F, proud $4D64'),
    (0x4E36, 0x4EBD, 'krok zvířete $4E36, seznam zvířat $4E92'),
    (0x4EDB, 0x4F09, 'zvířata $4EDB'),
    (0x4F27, 0x4FBF, 'zvířata $4F27, náhoda $4F71, fáze $4F89'),
    (0x4FDA, 0x5041, 'zvířata $4FDA, oheň $5008, $5012'),
    (0x504E, 0x50E1, 'postava $504E, zařízení $506B, terč $50A9, sprite $50D0'),
    (0x50EC, 0x51AA, 'zvířata $50EC, tvor $510F, tři sprity $5172–$517A'),
    (0x51B4, 0x51CE, 'zvířata $51B4'),
    (0x51E8, 0x5218, 'zvířata $51E8'),
    (0x521A, 0x5246, 'tvor $521A'),
    (0x5268, 0x52E5, 'padající $5268, bublina $52AF'),
    (0x52F4, 0x53A9, 'postavy $52F4, $5321, $5361'),
    (0x53B2, 0x53FD, 'kapka $53B2'),
    (0x53FF, 0x5422, 'sprite $53FF'),
    (0x5424, 0x54AB, 'tvor $5424'),
    (0x54B4, 0x55BD, 'zvíře $54B4, $558F, $55B2'),
    (0x56EA, 0x57DA, 'tulák $56EA, proudy $5767, $57C8'),
    (0x57EB, 0x5858, 'čtveřice $57EB, blízkost $5825, zrcadlení $583A'),
    (0x61AB, 0x61F5, 'šum zařízení $61AB'),
)
# zpoždění `$32D7` (převod jen hlásí počet otáček)
# a volání čekání na klávesu, kterým záznam končí
NOT_CONVERTED = ((0x32D7, 0x32DF), (0x3057, 0x305A))

KEYS = P.KEYS
KEY_NUMBERS = P.KEY_NUMBERS
fnv = P.fnv


def record(name, sc, watch=None, setup=None):
    """Jedna partie; `watch(m, index)` (CPC-M5) se volá před každým
    průchodem a smí vrátit klávesy místo skriptu; `setup(m)` (CPC-M6) dostane
    stroj dřív, než hra začne."""
    m = S.machine('start')
    if setup:
        setup(m)
    # ★ start programu `$0103` nuluje časovače zvuku; záznam začíná až na `$3344`
    for a in P.SOUND_TIMERS:
        m.poke(a, 0)
    events = []
    clock = [0]
    flags = {'finished': False}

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
              'start': {'screen': S.b64(m.video()),
                        'writes': [[a, v] for a, v in S.game_writes(m).items()]}}
    shadow = bytearray(ram)
    told = set(m.mem.recent)
    r = m.r
    t = lambda: m.us - clock[0]
    m.traps[SHOWN] = lambda m: events.append(['f', t(), fnv(m.video())])
    m.traps[RANDOM] = lambda m: events.append(['r', t(), r[A]])
    for pc in DELAYS:
        m.traps[pc] = lambda m: events.append(['d', t(), r[H] << 8 | r[L]])
    for pc in WAITS:
        m.traps[pc] = lambda m: events.append(['w', t(), r[B] << 8 | r[RC], fnv(m.video())])
    m.traps[FINISHED] = lambda m: flags.__setitem__('finished', True)
    m.on_psg = lambda m, reg, v: events.append(['a', t(), reg, v])
    keys = P.expand(sc['keys'])
    passes = []
    end = 'script'
    stops = {LOOP, MENU, KEY, PAUSE}
    for index, held in enumerate(keys):
        if watch:
            held = watch(m, index, held)
            if held is None:
                break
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
            m.run(stop=stops, limit_us=600_000_000)
        except Exception as error:
            raise RuntimeError('%s: pruchod %d: %s' % (name, index, error))
        pc = r[S.PC]
        if pc == KEY:
            events.append(['k', t(), fnv(m.video())])
            end = 'solved' if flags['finished'] else 'gameOver'
        elif pc == MENU:
            end = 'menu'
        elif pc == PAUSE:
            raise RuntimeError('%s: pauza originalu v pruchodu %d' % (name, index))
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
    return result, m


# --------------------------------------------------------------- záznamy

def scenarios():
    """Skriptované partie: jméno → {room, x, y, pokes, keys, at}."""
    M = S.L.memory_image()
    out = {}

    def add(name, keys, room=0, x=None, y=None, pokes=None, at=None):
        if room in (18, 23):
            # ★ vodu místnosti 23 (`$2E8C`) nuluje jen vstup do místnosti
            # `$44BF`; hra postavená rovnou do místnosti má hodnotu
            # z kazety (`$FF`). V místnosti 23 si s ní originál přepíše
            # paměť i zásobník (`$2EEF` → `$0094` = 7 → `$31BD`) a zastaví
            # se na `HALT`, v místnosti 18 chybí bublina (`$52AF`)
            pokes = [[0x2E8C, 0]] + (pokes or [])
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys,
                     'at': {int(k): v for k, v in (at or {}).items()}}

    walk = P.walk
    # start hry jako originál: stání a chůze se zvířaty místnosti 0
    add('start', [(40, ''), (60, 'L'), (10, ''), (30, 'R'), (5, ''), (14, 'J'), (20, ''),
                  (14, 'RJ'), (30, ''), (14, 'LJ'), (30, ''), (20, 'L'), (200, 'L'), (40, 'LJ'),
                  (250, 'R'), (60, 'RJ'), (40, '')])
    add('stand', [(900, '')])
    # celé partie náhodnou procházkou od startu: až do konce hry
    for seed in range(6):
        add('game%d' % seed, walk(1000 + seed, 6000, ['1', '2', 'R1', 'L2', 'U', 'RJ', 'LJ']))
    # každá místnost ze všech vstupů
    ways = P.entries(M)
    first = lambda room: ways.get(room, [(0x78, 0x58)])[0]
    for room in range(D.ROOMS):
        for n, (x, y) in enumerate(ways.get(room, [(0x78, 0x58)])):
            add('room%02d%s' % (room, 'abcdefgh'[n]),
                walk(2000 + room * 8 + n, 700, ['1', '2', 'U', 'U', 'RU', 'LU']), room=room, x=x, y=y)
    # stání v každé místnosti: zvířata přijdou sama
    for room in range(D.ROOMS):
        x, y = first(room)
        add('wait%02d' % room, [(400, '')], room=room, x=x, y=y)
    # ztráta života zápisem do dat v každé místnosti s podlahou: obrazy
    # sekvence volají rutiny místností
    for room in range(D.ROOMS):
        if M[P.FLOORS + room] == 0xFF:
            continue
        x, y = first(room)
        add('life%02d' % room, [(6, 'R'), (4, ''), (30, 'L'), (20, 'RJ')], room=room, x=x, y=y,
            at={6: [[LIFE, 1]]})
    # předměty, které zvířata a zařízení čtou z kapes, v obou kapsách
    held = {6: 3, 1: 7, 29: 7, 30: 7, 17: 0x13, 20: 2, 26: 9, 28: 0x10}
    for room, obj in held.items():
        x, y = first(room)
        for pocket in (0, 1):
            add('held%02d%s' % (room, 'ab'[pocket]), walk(3000 + room * 2 + pocket, 600, ['U', '1', '2']),
                room=room, x=x, y=y, pokes=[[POCKETS + pocket, obj]])
    # stavy hádanek, které čtou rutiny místností (zápis až po startu: vstup
    # do místnosti část z nich nuluje)
    flags = {'room01grow': (1, [[0x0089, 1]]), 'room04down': (4, [[0x0085, 0x10], [0x007F, 1]]),
             'room04low': (4, [[0x0085, 0x5C]]), 'room04hit': (4, [[0x007F, 1]]),
             'room14run': (14, [[0x006D, 0xF0]]), 'room16safe': (16, [[0x00C0, 0x0A]]),
             'room16out': (16, [[0x0086, 1], [0x0080, 1]]), 'room16cold': (16, [[0x0080, 1]]),
             'room20run': (20, [[0x006D, 0xF0]]), 'room20gone': (20, [[0x009F, 0x00]]),
             'room21light': (21, [[0x0078, 1], [OBJECTS + 2, 0x00]]), 'room23out': (23, [[0x2E8C, 0x08]]),
             'room26free': (26, [[0x007B, 1]]), 'room27burn': (27, [[0x0053, 1]]),
             'room30spit': (30, [[0x0082, 1]]), 'room29spit': (29, [[0x0082, 1], [0x2E8F, 0xBF]]),
             'room01spit': (1, [[0x0082, 1], [0x2E8F, 0xBE]]),
             'room19one': (19, [[0x0085, 0x64]]), 'room19two': (19, [[0x0086, 1]])}
    for n, (name, (room, pokes)) in enumerate(flags.items()):
        x, y = first(room)
        add(name, walk(4000 + n, 600, ['U', '1', '2']), room=room, x=x, y=y, at={2: pokes})
    # lano šachty (místnosti 8–12) na bodu `$A4`: příchod zleva i zprava,
    # nahoru, pustit se, ztráta života na laně
    for room in (8, 9, 10, 11, 12):
        for k, x in enumerate((0xA4, 0x94, 0xA8)):
            add('rope%02d%s' % (room, 'abc'[k]),
                [(3, ''), (40, 'U'), (6, ''), (8, 'R'), (30, 'U'), (10, 'L'), (60, 'R'), (40, 'U'), (20, ''),
                 (30, 'L'), (8, 'R'), (60, 'U'), (10, '')] + walk(4500 + room * 4 + k, 300, ['U', 'U', 'U', 'RU', 'LU']),
                room=room, x=x, y=0x58)
    add('ropelife', [(3, ''), (20, 'U'), (60, '')], room=10, x=0xA4, y=0x58, at={12: [[LIFE, 1]]})
    # proud místností 14 a 20 nese Wallyho nahoru; v místnosti 20 nahoře
    # čeká tvor `$510F` (bez předmětu 2 a s předmětem `$14` jinde)
    for room in (14, 20):
        add('stream%02d' % room, [(3, ''), (120, ''), (20, 'L'), (40, 'R'), (60, '')], room=room, x=0x8C,
            at={2: [[0x006D, 0x60]]})
        add('streamoff%02d' % room, [(3, ''), (30, ''), (40, ''), (20, 'L')], room=room, x=0x8C,
            at={2: [[0x006D, 0x60]], 30: [[0x006D, 0x02]]})
    add('room20come', [(3, ''), (150, ''), (40, 'L'), (60, '')], room=20, x=0x8C,
        at={2: [[0x006D, 0xF0], [0x009F, 0x00]]})
    add('room20held', [(3, ''), (150, ''), (40, 'L')], room=20, x=0x8C, pokes=[[POCKETS + 1, 2]],
        at={2: [[0x006D, 0xF0], [0x009F, 0x00]]})
    add('room20near', [(3, ''), (60, ''), (40, 'R')], room=20, x=0x40,
        at={2: [[0x2E9C, 0x70], [0x2E9D, 0x50]]})
    # zvíře místností 1, 29 a 30 vytlačované předmětem 7 přes oba okraje do
    # dalších místností svého seznamu (`$55BD`), i přes konce seznamu
    for k, (room, where) in enumerate(((1, 0xBE), (29, 0xBF), (30, 0xC0))):
        add('pushr%02d' % room, [(3, ''), (40, ''), (20, 'R'), (20, '')], room=room, x=0x10,
            pokes=[[POCKETS, 7]], at={2: [[0x2E8F, where], [0x2E8D, 0xD0]]})
        add('pushl%02d' % room, [(3, ''), (40, ''), (20, 'L'), (20, '')], room=room, x=0xD0,
            pokes=[[POCKETS + 1, 7]], at={2: [[0x2E8F, where], [0x2E8D, 0x14]]})
    # tulák a šíp: luk v kapse, výstřel na tuláka zleva i zprava
    for k, (x, keys) in enumerate(((0x30, 'R'), (0xD0, 'L'))):
        add('arrowwander%d' % k, [(3, ''), (2, keys), (2, 'U'), (40, ''), (2, 'U'), (60, ''), (2, 'U'), (80, '')],
            room=30, x=x, pokes=[[POCKETS, 0x0E]])
    # místnost 16: Wally přesně uprostřed nebezpečného pásu a na obou jeho
    # okrajích
    for k, x in enumerate((0x74, 0x72, 0x3A, 0x38, 0xAA, 0xAC)):
        add('room16mid%d' % k, [(3, ''), (110, ''), (20, 'L')], room=16, x=x)
    # místnost 17: nebezpečný pás bez předmětu `$13`
    for k, x in enumerate((0x52, 0x50, 0x72, 0x74)):
        add('room17mid%d' % k, [(3, ''), (110, ''), (20, 'R')], room=17, x=x)
    # místnost 26: bez předmětu 9 na obou stranách bodu `$4A` (vlevo se topí)
    for k, x in enumerate((0x30, 0x48, 0x4A, 0x90)):
        add('room26side%d' % k, [(3, ''), (60, ''), (30, 'L'), (40, 'R')], room=26, x=x, y=0x58)
    # místnost 28: bez předmětu `$10` vlevo od bodu `$3A`
    for k, x in enumerate((0x30, 0x38, 0x3A)):
        add('room28side%d' % k, [(3, ''), (110, ''), (20, 'L')], room=28, x=x)
    # místnost 23: voda vypuštěná skriptem až na dno
    add('room23dry', [(3, ''), (40, ''), (30, 'L'), (30, 'R'), (20, 'J')], room=23, x=0x70,
        at={2: [[0x2E8C, 0x08]]})
    # místnost 12: kapka padá na Wallyho
    for k, x in enumerate((0x50, 0x54, 0x48)):
        # ★ podlaha místnosti 12 je řádek `$50`: z `$58` Wally po ztrátě
        # života propadne pod obraz a originál si přepíše paměť
        add('drop%d' % k, [(3, ''), (300, '')], room=12, x=x, y=0x50)
    # místnost 1: rostoucí věc (`$0089`) až do konce – Wally stojí
    for k, value in enumerate((1, 7)):
        add('grow%d' % k, [(60, '')], room=1, x=first(1)[0], y=first(1)[1], at={2: [[0x0089, value]]})
    # plivnutí (`$0082`) zvířete uprostřed místnosti
    for k, x in enumerate((0x28, 0x40, 0x54)):
        add('spit%d' % k, [(3, ''), (60, '')], room=30, x=first(30)[0], y=first(30)[1],
            at={2: [[0x0082, 1], [0x2E8D, x]]})
    # konec hry: místnost 19 s oběma příznaky
    for name, solved in (('finished', 0x20), ('finished97', 0x1F), ('finished18', 0x06)):
        add(name, [(10, ''), (5, 'R')], room=19, at={6: [[0x0085, 0x64], [0x0086, 1]]},
            pokes=[[SOLVED, solved]])
    # konec hry: poslední život, různá procenta
    for k, solved in enumerate((0, 5, 26, 27, 32)):
        add('over%d' % k, [(4, ''), (10, '')], pokes=[[LIVES, 0], [SOLVED, solved]], at={2: [[LIFE, 1]]})
    # schovaná volba a návrat na úvod se zvířaty
    add('cheat', [(2, ''), (1, 'X'), (4, ''), (1, 'X'), (4, ''), (1, ''), (10, 'R')], pokes=[[LIVES, 0]],
        at={2: [[LIFE, 1]], 7: [[LIFE, 1]], 12: [[LIFE, 1]]})
    add('quit', [(10, 'R'), (3, 'Q'), (5, '')])
    return out


def record_named(name):
    try:
        result, m = record(name, scenarios()[name])
    except RuntimeError as error:
        # jeden zbloudilý záznam nezastaví ostatní
        print('CHYBA %s' % error, flush=True)
        return None
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    passes = result['passes']
    plain = [p['t'] for p in passes if sum(1 for e in p['events'] if e[0] == 'f') == 1
             and not any(e[0] in 'dwk' for e in p['events'])]
    # vedle záznamu: co četl a provedl – index se z toho skládá při každém běhu
    json.dump({'passes': len(passes), 'end': result['end'],
               'reads': sorted(S.game_reads(m)), 'pcs': sorted(m.pcs),
               'plain': [len(plain), sum(plain)]},
              open(os.path.join(OUT, name + '.meta'), 'w'))
    print('%-14s %5d pruchodu, konec %-8s mistnost %2d, zivotu %d, prumer pruchodu %.1f ms'
          % (name, len(passes), result['end'], m.peek(ROOM), m.peek(LIVES),
             sum(plain) / max(len(plain), 1) / 1000), flush=True)
    return name


def instructions():
    """Adresy instrukcí kódu CPC-M4 podle disassembly."""
    inside = lambda a, ranges: any(r[0] <= a < r[1] for r in ranges)
    return sorted(a for a, text in C.instructions() if inside(a, M4_CODE) and not inside(a, NOT_CONVERTED))


def coverage(pcs):
    instr = instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu CPC-M4: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X' % a for a in missed[:80])
              + (' … (%d)' % len(missed) if len(missed) > 80 else ''))
    return len(instr) - len(missed), len(instr), missed


def index(all_names):
    """Index ze všech záznamů, které jsou hotové."""
    reads, pcs, total, ends, have, plain, plain_t = set(), set(), 0, {}, [], 0, 0
    for name in all_names:
        path = os.path.join(OUT, name + '.meta')
        if not os.path.exists(path):
            continue
        meta = json.load(open(path))
        have.append(name)
        total += meta['passes']
        reads.update(meta['reads'])
        pcs.update(meta['pcs'])
        ends[meta['end']] = ends.get(meta['end'], 0) + 1
        plain += meta['plain'][0]
        plain_t += meta['plain'][1]
    done, of, missed = coverage(pcs)
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump({'records': have, 'passes': total, 'covered': done, 'instructions': of,
               'missed': missed, 'ends': ends},
              open(os.path.join(OUT, 'index.json'), 'w'))
    absent = [name for name in all_names if name not in have]
    if absent:
        print('chybi zaznamy: ' + ' '.join(absent[:20]) + (' …' if len(absent) > 20 else ''))
    print('pruchod s jednim obrazem: %d pruchodu, prumer %.2f ms' % (plain, plain_t / max(plain, 1) / 1000))
    print('%d zaznamu, %d pruchodu, konce %s -> build/cpc/rules/' % (len(have), total, ends))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--index', action='store_true', help='jen složit index z hotových záznamů')
    ap.add_argument('--keep', action='store_true', help='nahrát jen záznamy, které chybí')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name, sc in all_sc.items():
            print('%-14s mistnost %2d, %5d pruchodu' % (name, sc['room'], len(P.expand(sc['keys']))))
        print('%d zaznamu, %d pruchodu' % (len(all_sc), sum(len(P.expand(sc['keys'])) for sc in all_sc.values())))
        return
    os.makedirs(OUT, exist_ok=True)
    names = [] if args.index else args.names or list(all_sc)
    if args.keep:
        names = [n for n in names if not os.path.exists(os.path.join(OUT, n + '.meta'))]
    from multiprocessing import Pool
    if names:
        with Pool(min(6, len(names))) as pool:
            for name in pool.imap_unordered(record_named, names, chunksize=1):
                pass
    index(list(all_sc))


if __name__ == '__main__':
    main()
