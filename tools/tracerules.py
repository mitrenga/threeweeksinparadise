#!/usr/bin/env python3
"""Celé partie originálu průchod po průchodu → `build/rules/*.json`.

    ./tools/tracerules.py [--list] [--index] [záznam …]

**Originál běží celý a bez záplat kódu** – i s rutinami místností (zvířata,
zařízení; tabulky `$E6D8`, `$E69A`), které `tools/tracephysics.py` v datech
vypíná. Záznam = jedna partie:

- `rzx` – **nahrávka RZX celé hry do 100 %** (`sources/rzx/`, z kazety Erbe
  přehraná nad předlohou jako `playrzx.py --image`): snímek po snímku přesně
  tolik instrukcí, kolik nahrávka říká, čtení portů z nahrávky. Hraje se od
  úvodní hudby; záznam začíná startem hry `$BCCF`
- skriptované partie od startu `$BCCF` se skriptem kláves: každá místnost
  ze všech vstupů náhodnou procházkou, stavy hádanek zápisem do dat před
  startem a uprostřed záznamu (`pokes`, `at` – **data, ne kód**), hry až do
  GAME OVER, konec hry `CONGRATULATIONS!`

Průchod (příchod na `$BBBA`) nese totéž co u `tracephysics.py` a navíc:

- **čtení ovládání v pořadí** (`reads`): originál čte klávesnici na více
  místech průchodu a nahrávka mezi nimi klávesy mění. Pro každé ovládání
  převodu (`left`, `right`, `up`, `jump`, `pick1`, `pick2`, `colour`,
  `music`, `quit`, `cheat`) seznam hodnot tak, jak je originál po sobě četl
  (rutiny `$D5DD`, `$D67A`, `$D615`, `$D6B2`: výsledek rutiny, když četla
  port – platí i pro joystick; ostatní: bit klávesy)
- při startu události `b` (místnost postavená – panel pod prázdnou plochou)
  a `w` (kroky stírání) s otiskem videopaměti
- události `r` – **náhoda**: hodnota registru R na `$D996` (`LD A,R`);
  převodu ji dodá nástroj (`MILNIKY.md`: náhoda remaku je vlastní)
- události `d` – zpoždění `$BC35` (počet otáček a otisk videopaměti):
  místnost bez zvířat `$CFC3` a kroky závěrečné sekvence `$BC6E`
- událost `k` – originál čeká na klávesu na obrazovce konce (`$A4B0`
  z `$BBA2`): otisk videopaměti; tím záznam končí – `gameOver` (`$BB90`),
  nebo `solved` (`$BC6E`)
- zvuk navíc `$A8FF` (šum místnosti 16)

Vedle každého záznamu `*.meta` (co četl a provedl); `index.json`,
`reads.json` (adresy dat, která hra četla → `dumpgame.py`), `pcs.json`
a pokrytí instrukcí kódu M4 se skládají ze všech hotových záznamů při
každém běhu – vyjmenované záznamy se tak k hotovým přidají.
"""
import argparse, json, os, random, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
from skoolkit.simulator import Simulator                          # noqa: E402
from skoolkit.simutils import A, B, C, PC, SP, T, from_memory     # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rules')
START, PLACED, LOOP, GAME_OVER, MENU = P.START, P.PLACED, P.LOOP, P.GAME_OVER, P.MENU
FINISHED = 0xBC6E
BUILT = 0xD4BE                # stírání: místnost je postavená v bufferu
SHOWN, WIPE_STEP = P.SHOWN, P.WIPE_STEP
SOUNDS = P.SOUNDS + (0xA8FF,)
RANDOM = 0xD998               # instrukce za `LD A,R`
DELAYS = (0xBC91, 0xBCB7, 0xCFC6)   # `CALL $BC35`
PAUSE = 0xA4B0
RANGE = P.RANGE
POCKETS = P.POCKETS

# kód M4: rutiny místností a konce hry, které převádí `app/zx/gameRules.js`
M4_CODE = ((0xB99B, 0xB9C9), (0xB9FA, 0xBA4F), (0xBB90, 0xBBA5), (0xBC6E, 0xBCCF),
           (0xBD62, 0xBD96), (0xCF34, 0xD170), (0xD191, 0xD1A0), (0xD1C0, 0xD21E),
           (0xD22E, 0xD23C), (0xD39D, 0xD3C8), (0xD744, 0xD7CC), (0xD862, 0xD8E9),
           (0xD907, 0xD92E), (0xD94C, 0xD9D3), (0xD9F6, 0xDA74), (0xDA81, 0xDAB7),
           (0xDAC4, 0xDAEB), (0xDAF6, 0xDB9B), (0xDBA5, 0xDBD3), (0xDBF1, 0xDC1E),
           (0xDC20, 0xDC3D), (0xDC65, 0xDCC9), (0xDCD8, 0xDCFA), (0xDD05, 0xDD7B),
           (0xDD84, 0xDDC8), (0xDDCA, 0xDDED), (0xDDEF, 0xDE4B), (0xDE54, 0xDF08),
           (0xDFEC, 0xE083), (0xE093, 0xE0E2), (0xA43D, 0xA451))
# zpoždění `$BC35` (převod jen hlásí počet otáček) a čekání na klávesu
NOT_CONVERTED = ((0xBC37, 0xBC3D), (0xBBA2, 0xBBA5))

# rutiny ovládání: návrat → (ovládání, výsledek)
RESULTS = {0xD600: ('right', 1), 0xD614: ('right', 0), 0xD69D: ('left', 1), 0xD6B1: ('left', 0),
           0xD631: ('up', 1), 0xD643: ('up', 0), 0xD6D0: ('jump', 1), 0xD6ED: ('jump', 0)}
ENTRIES = (0xD5DD, 0xD67A, 0xD615, 0xD6B2)
CONTROLS = ('left', 'right', 'up', 'jump', 'pick1', 'pick2', 'colour', 'music', 'quit', 'cheat')


class Game:
    """Jedna partie: paměť, simulátor a záznam průchodů."""

    def __init__(self, name, mem, sim, source):
        self.name, self.mem, self.sim, self.source = name, mem, sim, source
        self.r = sim.registers
        mem.passed = set()
        mem.recent = mem.passed
        self.stage = 'before'
        self.finished = False
        self.end = 'script'
        self.passes = []
        self.pokes_now = []
        self.read_in = False
        self.special = frozenset((START, LOOP, WIPE_STEP, BUILT, GAME_OVER, MENU, FINISHED, PAUSE, RANDOM,
                                  0x0008, 0x0010, 0x0018, 0x0020, 0x0028, 0x0030, 0x0038)
                                 + SHOWN + SOUNDS + DELAYS + ENTRIES + tuple(RESULTS))
        sim.set_tracer(self)

    # ------------------------------------------------------------- porty

    def read_port(self, registers, port, *rest):
        value = self.source.read(port)
        if self.stage != 'passes':
            return value
        pc = registers[PC]
        self.read_in = True
        reads = self.reads
        if pc == 0xD646:
            reads['pick1'].append(0 if value & 1 else 1)
        elif pc == 0xD661:
            reads['pick2'].append(0 if value & 2 else 1)
        elif pc == 0xB95B:
            reads['colour'].append(0 if value & 4 else 1)
        elif pc == 0xB97E:
            reads['music'].append(0 if value & 16 else 1)
        elif pc == 0xBE7B:
            if not value & 8:
                raise RuntimeError('%s: klavesa 4 (pauza originalu) v pruchodu %d'
                                   % (self.name, len(self.passes)))
        elif pc == 0xBE85:
            if value & 1:
                reads['quit'].append(0)
        elif pc == 0xBE8C:
            reads['quit'].append(0 if value & 1 else 1)
        elif pc == 0xBC14:
            if value & 4:
                reads['cheat'].append(0)
        elif pc == 0xBC1B:
            if value & 1:
                reads['cheat'].append(0)
        elif pc == 0xBC22:
            reads['cheat'].append(0 if value & 2 else 1)
        elif not (0xD5DD <= pc < 0xD6EE):
            raise RuntimeError('%s: cteni portu na $%04X' % (self.name, pc))
        return value

    def write_port(self, registers, port, value, *rest):
        pass

    # ---------------------------------------------------------- průchody

    def begin(self):
        self.mem.passed.clear()
        self.events = []
        self.reads = {name: [] for name in CONTROLS}
        self.t0 = self.r[T]

    def close(self):
        """Konec průchodu: co se změnilo."""
        mem, shadow, told = self.mem, self.shadow, self.told
        writes = []
        for a in mem.passed:
            if RANGE[0] <= a < RANGE[1]:
                v = mem.peek(a)
                if v != shadow[a] or a not in told:
                    told.add(a)
                    shadow[a] = v
                    writes += [a, v]
        entry = {'keys': self.source.keys, 'events': self.events, 't': self.r[T] - self.t0,
                 'writes': writes, 'reads': {k: v for k, v in self.reads.items() if v}}
        if self.pokes_now:
            entry['pokes'] = self.pokes_now
            self.pokes_now = []
        self.passes.append(entry)

    def special_pc(self, pc):
        """Adresa ze `special`: vrátí True, když partie skončila."""
        r, mem = self.r, self.mem
        if self.stage == 'before':
            if pc == START:
                self.stage = 'start'
                self.before_start()
                self.begin()
            return False
        t = r[T] - self.t0
        if pc == LOOP:
            if self.stage == 'start':
                self.start = {'screen': S.b64(mem.screen()), 'events': self.events,
                              'writes': [[a, v] for a, v in S.game_writes(mem).items()]}
                self.shadow = bytearray(mem.peek(0, 0x10000))
                self.told = set(mem.passed)
                self.stage = 'passes'
            else:
                self.close()
            if not self.source.next_pass(self):
                return True
            self.begin()
        elif pc in SHOWN:
            self.events.append(['f', t, P.fnv(mem.screen())])
        elif pc == WIPE_STEP:
            self.events.append(['w', t, P.fnv(mem.screen())])
        elif pc == BUILT:
            # jen při startu: první obraz hry je panel pod prázdnou plochou
            if self.stage == 'start':
                self.events.append(['b', t, P.fnv(mem.screen())])
        elif pc in SOUNDS:
            self.events.append(['s', t, pc, mem.peek(P.NOTE) if pc == 0xF49C else r[A] if pc == 0xA741 else 0])
        elif pc == RANDOM:
            self.events.append(['r', t, r[A]])
        elif pc in DELAYS:
            self.events.append(['d', t, r[B] << 8 | r[C], P.fnv(mem.screen())])
        elif pc in ENTRIES:
            self.read_in = False
        elif pc in RESULTS:
            if self.read_in and self.stage == 'passes':
                name, value = RESULTS[pc]
                self.reads[name].append(value)
            self.read_in = False
        elif pc == FINISHED:
            self.finished = True
        elif pc == GAME_OVER:
            pass
        elif pc == PAUSE:
            sp = r[SP]
            if mem.peek(sp) | mem.peek(sp + 1) << 8 != MENU:
                raise RuntimeError('%s: pauza originalu v pruchodu %d' % (self.name, len(self.passes)))
            self.events.append(['k', t, P.fnv(mem.screen())])
            self.end = 'solved' if self.finished else 'gameOver'
            self.close()
            return True
        elif pc == MENU:
            self.end = 'menu'
            self.close()
            return True
        elif pc == START:
            raise RuntimeError('%s: druhy start hry' % self.name)
        else:
            raise RuntimeError('%s: pruchod %d utekl na $%04X' % (self.name, len(self.passes), pc))
        return False

    def before_start(self):
        pass

    def poke(self, a, v):
        self.mem.poke(a, v)
        self.shadow[a] = v
        self.pokes_now.append([a, v])

    def result(self, extra):
        out = {'name': self.name, 'start': self.start, 'end': self.end, 'passes': self.passes}
        out.update(extra)
        return out


class Script:
    """Klávesy ze skriptu průchodů; zápisy do dat před průchodem."""

    def __init__(self, sc):
        self.sc = sc
        self.all = P.expand(sc['keys'])
        self.index = -1
        self.keys = ''

    def read(self, port):
        if port & 0xFF != 0xFE:
            return 0x00
        value = 0xFF
        for key in self.keys:
            for row, bit in P.KEYS[key]:
                if not (port >> 8) & (~row & 0xFF):
                    value &= ~(1 << bit) & 0xFF
        return value

    def next_pass(self, game):
        self.index += 1
        if self.index >= len(self.all):
            return False
        self.keys = self.all[self.index]
        for a, v in self.sc['at'].get(self.index, []):
            game.poke(a, v)
        return True


def record_script(name, sc, game_class=None, source=None):
    """Skriptovaná partie; `tools/traceentities.py` dosazuje vlastní třídu
    partie (počítá dotyky) a vlastní zdroj kláves (hráč, který se rozhoduje
    podle paměti)."""
    sim, mem = S.machine()
    mem.__class__ = P.PassMemory
    game = (game_class or Game)(name, mem, sim, source or Script(sc))
    r = sim.registers
    game.stage = 'start'
    game.begin()

    def placed(sim, mem):
        mem.poke(P.ROOM, sc['room'])
        for a, v in sc['pokes']:
            mem.poke(a, v)
        if sc['x'] is not None:
            mem.poke(P.WALLY_X, sc['x'])
        if sc['y'] is not None:
            mem.poke(P.WALLY_Y, sc['y'])

    def event(sim, mem):
        game.special_pc(sim.registers[PC])

    stops = dict([(PLACED, placed), (RANDOM, event), (BUILT, event), (WIPE_STEP, event)]
                 + [(pc, event) for pc in DELAYS + tuple(SOUNDS)])
    if hasattr(game, 'stops'):
        # `tools/tracesound.py`: i návrat ze zvukové rutiny
        stops = game.stops(stops)
    S.call(sim, mem, START, stops=stops)
    r[SP] = 0
    r[PC] = LOOP
    step, pcs, special = sim.run, mem.pcs, game.special
    while True:
        pc = r[PC]
        if pc in special and game.special_pc(pc):
            break
        pcs.add(pc)
        step()
    return game.result({'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes']}), mem


class Rzx:
    """Porty z nahrávky RZX; klávesy průchodu nemá."""

    keys = ''

    def __init__(self, frames, data):
        self.frames, self.data = frames, data
        self.index = self.end = 0

    def read(self, port):
        if self.index < self.end:
            self.index += 1
            return self.data[self.index - 1]
        raise RuntimeError('rzx: cteni portu v nahravce doslo')

    def next_pass(self, game):
        return True


class RzxGame(Game):

    def before_start(self):
        # stav, se kterým nahrávka do hry vstupuje a obraz paměti ne (semínko
        # náhody po zvuku menu, volba ovládání …): zápisy do dat pro převod
        image = S.L.memory_image()
        self.entry = [[a, self.mem.peek(a)] for a in range(0x5B00, RANGE[1])
                      if self.mem.peek(a) != image[a] and a not in S.code_bytes()]


def record_rzx(name='rzx', stop=None, game_class=None):
    S.L.skoolkit_path()
    from skoolkit import rzxplay
    blocks = [b.obj for b in rzxplay.parse_rzx(S.L.RZX)]
    snapshot = blocks[0]
    ram = list(snapshot.ram(-1))
    # ★ nahrávka je z kazety Erbe: bajty, ve kterých se liší od předlohy, z předlohy
    erbe, ref = S.L.memory_image(S.L.TAPE_ERBE), S.L.memory_image(S.L.TAPE)
    for a in range(S.L.BLOCK, S.L.BLOCK_END):
        if erbe[a] != ref[a]:
            assert ram[a - 0x4000] == erbe[a], 'snapshot uz bajt $%04X prepsal' % a
            ram[a - 0x4000] = ref[a]
    mem = P.PassMemory(bytes(ref[:0x4000]) + bytes(ram))
    regs = {'A': snapshot.a, 'F': snapshot.f, 'BC': snapshot.bc, 'DE': snapshot.de, 'HL': snapshot.hl,
            'IX': snapshot.ix, 'IY': snapshot.iy, 'SP': snapshot.sp, 'I': snapshot.i, 'R': snapshot.r,
            '^A': snapshot.a2, '^F': snapshot.f2, '^BC': snapshot.bc2, '^DE': snapshot.de2,
            '^HL': snapshot.hl2, 'PC': snapshot.pc, 'MEMPTR': snapshot.memptr}
    state = {'im': snapshot.im, 'iff': snapshot.iff1, 'tstates': snapshot.tstates}
    sim = from_memory(Simulator, mem, regs, state, {'int_active': 0})
    recording = [b for b in blocks[1:] if isinstance(b, rzxplay.InputRecording)]
    assert len(recording) == 1, 'nahravka ma %d bloku vstupu' % len(recording)
    source = Rzx(recording[0].frames, recording[0].data)
    game = (game_class or RzxGame)(name, mem, sim, source)
    r = sim.registers
    opcodes, pcs, special = sim.opcodes, mem.pcs, game.special
    done = False
    for number, frame in enumerate(source.frames):
        if stop and number >= stop:
            break
        if source.index < source.end:
            raise RuntimeError('rzx: snimek %d necetl %d portu' % (number, source.end - source.index))
        source.index, source.end = frame.start, frame.end
        count = frame.fetch_counter
        while count > 0:
            pc = r[PC]
            if pc in special and game.special_pc(pc):
                done = True
                break
            pcs.add(pc)
            opcode = mem[pc]
            if opcode in (0xDD, 0xFD):
                r0 = r[15]
                opcodes[opcode]()
                count -= 2 - ((r[15] ^ r0) % 2)
            else:
                opcodes[opcode]()
                count -= 2 if opcode in (0xCB, 0xED) else 1
        if done:
            break
        # ★ přerušení má hra zakázané celou dobu: na hranici snímku se nic neděje
        assert not r[26], 'rzx: preruseni povolene ve snimku %d' % number
        if number % 5000 == 0:
            print('  rzx: snimek %d, pruchodu %d' % (number, len(game.passes)), flush=True)
    if game.stage == 'passes' and not done:
        game.close()
    return game.result({'room': 0, 'x': None, 'y': None, 'pokes': [], 'entry': game.entry, 'frames': number}), mem


# --------------------------------------------------------------- záznamy

def scenarios():
    """Skriptované partie: jméno → {room, x, y, pokes, keys, at}."""
    M = S.L.memory_image()
    out = {}

    def add(name, keys, room=0, x=None, y=None, pokes=None, at=None):
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys,
                     'at': {int(k): v for k, v in (at or {}).items()}}

    walk = P.walk
    # start hry jako originál: stání a chůze se zvířaty místnosti 0
    add('start', [(40, ''), (60, 'L'), (10, ''), (30, 'R'), (5, ''), (14, 'J'), (20, ''),
                  (14, 'RJ'), (30, ''), (14, 'LJ'), (30, ''), (3, '3'), (5, ''), (2, '3'), (4, ''),
                  (3, '5'), (20, 'L'), (3, '5'), (200, 'L'), (40, 'LJ'), (250, 'R'), (60, 'RJ'),
                  (40, '')])
    add('stand', [(900, '')])
    # celé partie náhodnou procházkou od startu: až do GAME OVER
    for seed in range(6):
        add('game%d' % seed, walk(1000 + seed, 6000, ['1', '2', 'R1', 'L2', 'U', 'RJ', 'LJ']))
    # každá místnost ze všech vstupů
    ways = P.entries(M)
    for room in range(D.ROOMS):
        for n, (x, y) in enumerate(ways.get(room, [(0x78, 0x58)])):
            add('room%02d%s' % (room, 'abcdefgh'[n]),
                walk(2000 + room * 8 + n, 700, ['1', '2', 'U', 'U', 'RU', 'LU']), room=room, x=x, y=y)
    # stání v každé místnosti: zvířata přijdou sama
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x78, 0x58)])[0]
        add('wait%02d' % room, [(400, '')], room=room, x=x, y=y)
    # předměty, které zvířata a zařízení čtou z kapes, v obou kapsách
    held = {6: 3, 1: 7, 29: 7, 30: 7, 17: 0x13, 20: 2, 26: 9, 28: 0x10}
    for room, obj in held.items():
        x, y = ways.get(room, [(0x78, 0x58)])[0]
        for pocket in (0, 1):
            add('held%02d%s' % (room, 'ab'[pocket]), walk(3000 + room * 2 + pocket, 600, ['U', '1', '2']),
                room=room, x=x, y=y, pokes=[[POCKETS + pocket, obj]])
    # stavy hádanek, které čtou rutiny místností
    flags = {'room01grow': (1, [[0xF6F4, 1]]), 'room04down': (4, [[0xF6F0, 0x10], [0xF6EA, 1]]),
             'room04low': (4, [[0xF6F0, 0x5C]]),
             'room14run': (14, [[0xF6D8, 0xF0]]), 'room16safe': (16, [[0xFFA9, 0x0A]]),
             'room16out': (16, [[0xF6EB, 1], [0xF6F1, 1]]), 'room20run': (20, [[0xF6D8, 0xF0]]),
             'room20lies': (20, [[0xFF88, 0x14]]),
             'room21light': (21, [[0xF6E3, 1]]), 'room23out': (23, [[0xB946, 0x95]]),
             'room26free': (26, [[0xF6E6, 1]]), 'room27burn': (27, [[0xF6BE, 1]]),
             'room30spit': (30, [[0xF6ED, 1]]), 'room29spit': (29, [[0xF6ED, 1]]),
             'room01spit': (1, [[0xF6ED, 1]])}
    for n, (name, (room, pokes)) in enumerate(flags.items()):
        x, y = ways.get(room, [(0x78, 0x58)])[0]
        at = {}
        early = [p for p in pokes if p[0] in (0xF6F4, 0xF6D8, 0xB946)]
        if early:
            # ★ vstup do místnosti tyhle stavy nuluje: zápis až po startu
            pokes = [p for p in pokes if p not in early]
            at = {2: early}
        add(name, walk(4000 + n, 600, ['U', '1', '2']), room=room, x=x, y=y, pokes=pokes, at=at)
    # lano šachty (místnosti 8–12): nahoru a dolů
    for room in (8, 9, 10, 11, 12):
        add('rope%02d' % room, [(3, ''), (40, 'U'), (6, ''), (30, 'U'), (10, 'L'), (60, 'R'), (40, 'U'),
                                (20, '')], room=room, x=0xA0, y=0x58)
    # proud místností 14 a 20 nese Wallyho nahoru
    for room in (14, 20):
        add('stream%02d' % room, [(3, ''), (120, ''), (20, 'L'), (40, 'R'), (60, '')], room=room, x=0x8C,
            at={2: [[0xF6D8, 0x60]]})
    # zvíře místností 1, 29 a 30 vytlačené předmětem 7 přes pravý okraj do
    # další místnosti svého seznamu ($DE8C)
    add('push01', [(3, ''), (30, ''), (20, 'R'), (20, '')], room=1, x=0x10, pokes=[[POCKETS, 7]],
        at={2: [[0xB949, 0x09], [0xB947, 0xD4]]})
    # místnost 16: Wally přesně uprostřed nebezpečného pásu (ve hře se tam
    # nedostane – život bere už okraj pásu) jde na pravou stranu
    add('room16mid', [(3, ''), (110, ''), (20, 'L')], room=16, x=0x74)
    # konec hry: místnost 19 s oběma příznaky
    add('finished', [(10, ''), (5, 'R')], room=19, at={6: [[0xF6F0, 0x64], [0xF6F1, 1]]},
        pokes=[[0xF6A6, 0x20]])
    add('finished97', [(10, '')], room=19, at={4: [[0xF6F0, 0x64], [0xF6F1, 1]]}, pokes=[[0xF6A6, 0x1F]])
    add('finished18', [(10, '')], room=19, at={4: [[0xF6F0, 0x64], [0xF6F1, 1]]}, pokes=[[0xF6A6, 0x06]])
    # GAME OVER: poslední život, různá procenta
    for k, solved in enumerate((0, 5, 26, 27, 32)):
        add('over%d' % k, [(4, ''), (10, '')], pokes=[[0xB933, 0], [0xF6A6, solved]], at={2: [[0xF6C6, 1]]})
    # schovaná volba a návrat do menu se zvířaty
    add('cheat', [(2, ''), (1, 'X'), (4, ''), (1, 'X'), (4, ''), (1, ''), (10, 'R')], pokes=[[0xB933, 0]],
        at={2: [[0xF6C6, 1]], 7: [[0xF6C6, 1]], 12: [[0xF6C6, 1]]})
    add('quit', [(10, 'R'), (3, 'Q'), (5, '')])
    return out


def record_named(name):
    if name == 'rzx':
        result, mem = record_rzx()
    else:
        result, mem = record_script(name, scenarios()[name])
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    # vedle záznamu: co četl a provedl – index se z toho skládá při každém běhu
    json.dump({'passes': len(result['passes']), 'end': result['end'],
               'reads': sorted(S.game_reads(mem)), 'pcs': sorted(mem.pcs)},
              open(os.path.join(OUT, name + '.meta'), 'w'))
    print('%-14s %5d pruchodu, konec %-8s mistnost %2d'
          % (name, len(result['passes']), result['end'], mem.peek(P.ROOM)), flush=True)
    return name


def instructions():
    """Adresy instrukcí kódu M4 podle disassembly."""
    starts = set()
    for line in open(os.path.join(S.L.ROOT, 'sources', 'asm', 'threeweeks.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) (\S+)', line)
        if m and m.group(2) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
            starts.add(int(m.group(1), 16))
    inside = lambda a, ranges: any(lo <= a < hi for lo, hi in ranges)
    return sorted(a for a in starts if inside(a, M4_CODE) and not inside(a, NOT_CONVERTED))


def coverage(pcs):
    instr = instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu M4: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X' % a for a in missed[:60])
              + (' … (%d)' % len(missed) if len(missed) > 60 else ''))
    return len(instr) - len(missed), len(instr), missed


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--index', action='store_true', help='jen složit index z hotových záznamů')
    args = ap.parse_args()
    all_names = ['rzx'] + list(scenarios())
    if args.list:
        for name, sc in scenarios().items():
            print('%-14s mistnost %2d, %5d pruchodu' % (name, sc['room'], len(P.expand(sc['keys']))))
        print('%d zaznamu a nahravka rzx' % len(scenarios()))
        return
    os.makedirs(OUT, exist_ok=True)
    names = [] if args.index else args.names or all_names
    from multiprocessing import Pool
    if names:
        with Pool(min(6, len(names))) as pool:
            for name in pool.imap_unordered(record_named, names, chunksize=1):
                pass
    # index ze všech záznamů, které jsou hotové
    reads, pcs, total, ends, have = set(), set(), 0, {}, []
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
    done, of, missed = coverage(pcs)
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(sorted(pcs), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump({'records': have, 'passes': total, 'covered': done, 'instructions': of,
               'missed': missed, 'ends': ends},
              open(os.path.join(OUT, 'index.json'), 'w'))
    absent = [name for name in all_names if name not in have]
    if absent:
        print('chybi zaznamy: ' + ' '.join(absent[:20]) + (' …' if len(absent) > 20 else ''))
    print('%d zaznamu, %d pruchodu, konce %s -> build/rules/' % (len(have), total, ends))


if __name__ == '__main__':
    main()
