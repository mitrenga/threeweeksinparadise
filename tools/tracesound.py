#!/usr/bin/env python3
"""Zvuk originálu zápis po zápisu na port `$FE` → `build/sound/*.json` (M6).

    ./tools/tracesound.py [--list] [--only-routines] [záznam …]

★ Zvuk originálu je beeper ve smyčkách, které si program časuje sám
(přerušení jsou zakázaná):

- **efekt `$A741`** (A = číslo 0–8, tabulka `$A70B` po šesti bajtech) –
  tři části `$A76C`: C pulzů s půlvlnou B − H po každém, D pulzů beze
  změny, E pulzů s půlvlnou B + L po každém; pulz `$A785` = `$10` a `$00`
  na port, po každém `DJNZ` přes B
- **tón `$A886`** (HL, DE; kopie BEEPER z ROM s `JP (IX)`) v sériích
  `$A8EE` (kapsy: 32 tónů) a `$A91E` (hádanka vyřešená: 5 tónů dolů)
- **šum `$A8FF`** (místnost 16): 256 pulzů, délky jsou **bajty ROM
  `$0000`–`$00FF`**
- **nota hudby ve hře `$F49C`**: 1024 otáček smyčky, stav mezi notami
  v `$F4CA` (počitadlo) a `$F4CC` (úroveň), tón v operandu `$F4B2`
- mimo hru **úvodní hudba `$F813` / `$F85A`** (dva hlasy střídáním) a efekt
  7 úvodu s gorilou; zvuk menu ovládání originálu `$A86C` / `$A8C6` se
  nepřevádí (menu originálu remake nemá)

**Druhý průchod partií `tools/tracerules.py`** (všechny jeho záznamy –
nahrávka RZX celé hry a skriptované partie): originál běží sám, kód bez
záplat, a ke každému průchodu (a ke startu) se zapíše **každé volání
zvuku** – `[adresa, A, kdy v průchodu začalo, délka, zápisy]`, zápisy =
T-stavy od první instrukce rutiny a bajt; čas zápisu je začátek jeho
`OUT ($FE),A`. Volání končí návratem na adresu, kterou mělo na zásobníku.
Zápisy do paměti tu nejsou – ty drží `matchrules`; záznam nese jen zvuk
a délky průchodů (musí sedět na `build/rules/`).

**Rutiny volané samy** (`routines.json`): každý efekt 0–8, obě série,
šum, a nota `$F49C` se všemi tóny hudby a s různým stavem `$F4CA` /
`$F4CC`.

**Úvodní hudba** (`tune.json`): `$F813` bez klávesy – `first` od vstupu po
první příchod na `$F837` (konec not: první nota a celé kolo), `round` od
`$F837` po další (kolo, jak jde dokola od `$F8CF`).

`index.json`: záznamy, průchody, počty volání a zápisů.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as R                                            # noqa: E402
from skoolkit.simutils import A, PC, SP, T                        # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sound')
EFFECT, POCKETS, SOLVED, NOISE, NOTE = 0xA741, 0xA8EE, 0xA91E, 0xA8FF, 0xF49C
TUNE, TUNE_WRAP = 0xF813, 0xF837
NOTES = (0xF518, 0xF6A6)


class Sound:
    """Přimíchá se k partii `tracerules.py`: volání zvuku se zápisy na port."""

    def __init__(self, *args):
        super().__init__(*args)
        self.base = self.special
        self.special = set(self.base)
        self.call = None
        self.calls = []

    def write_port(self, registers, port, value, *rest):
        call = self.call
        if call is not None:
            call[4].extend((registers[T] - self.call_t0, value))

    def begin(self):
        super().begin()
        self.calls = []

    def close(self):
        if self.call is not None:
            raise RuntimeError('%s: pruchod %d skoncil uvnitr zvuku' % (self.name, len(self.passes)))
        super().close()
        entry = self.passes[-1]
        self.passes[-1] = {'t': entry['t'], 'sound': self.calls}

    def returned(self, pc):
        """Návrat z rutiny zvuku: uzavře volání."""
        call = self.call
        if call is None or pc != self.call_ret or self.r[SP] != self.call_sp:
            return False
        call[3] = self.r[T] - self.call_t0
        self.call = None
        if pc not in self.base:
            self.special.discard(pc)
        return True

    def special_pc(self, pc):
        r, mem = self.r, self.mem
        if self.returned(pc) and pc not in self.base:
            return False
        if pc in R.SOUNDS and self.stage != 'before':
            if self.call is not None:
                raise RuntimeError('%s: zvuk $%04X uvnitr zvuku' % (self.name, pc))
            sp = r[SP]
            self.call_ret = mem.peek(sp) | mem.peek(sp + 1) << 8
            self.call_sp = (sp + 2) & 0xFFFF
            self.call_t0 = r[T]
            a = mem.peek(P.NOTE) if pc == NOTE else r[A] if pc == EFFECT else 0
            self.call = [pc, a, r[T] - self.t0, 0, []]
            self.calls.append(self.call)
            self.special.add(self.call_ret)
        starting = self.stage == 'start'
        calls = self.calls
        done = super().special_pc(pc)
        if starting and self.stage == 'passes':
            self.start = {'sound': calls}
        return done

    def stops(self, base):
        """Zastávky startu hry (`simlib.call`): navíc návrat ze zvuku."""
        game = self

        class Stops(dict):
            def __len__(self):
                return 1

            def __contains__(self, key):
                return key in base or (game.call is not None and key == game.call_ret)

            def __getitem__(self, key):
                if key in base:
                    return base[key]
                return lambda sim, mem: game.returned(key)

        return Stops()

    def result(self, extra):
        return {'name': self.name, 'start': self.start, 'end': self.end, 'passes': self.passes}


class ScriptGame(Sound, R.Game):
    pass


class RzxGame(Sound, R.RzxGame):
    pass


def record_named(name):
    if name == 'rzx':
        result, mem = R.record_rzx(game_class=RzxGame)
    else:
        result, mem = R.record_script(name, R.scenarios()[name], game_class=ScriptGame)
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'), separators=(',', ':'))
    calls = sum(len(p['sound']) for p in result['passes']) + len(result['start']['sound'])
    writes = (sum(len(c[4]) for p in result['passes'] for c in p['sound'])
              + sum(len(c[4]) for c in result['start']['sound'])) // 2
    json.dump({'passes': len(result['passes']), 'calls': calls, 'writes': writes},
              open(os.path.join(OUT, name + '.meta'), 'w'))
    print('%-14s %5d pruchodu, %6d volani zvuku, %8d zapisu' % (name, len(result['passes']), calls, writes),
          flush=True)
    return name


class Collector:
    """Zápisy na port s časem od `t0`; klávesnice nic nedrží."""

    def __init__(self, registers):
        self.r = registers
        self.t0 = registers[T]
        self.writes = []

    def read_port(self, registers, port, *rest):
        return 0xFF if port & 0xFF == 0xFE else 0x00

    def write_port(self, registers, port, value, *rest):
        self.writes.extend((registers[T] - self.t0, value))


def routine(address, a=0, pokes=()):
    """Rutina zavolaná sama: zápisy na port a délka od vstupu po návrat."""
    sim, mem = S.machine()
    for address_, value in pokes:
        mem.poke(address_, value)
    r = sim.registers
    tracer = Collector(r)
    sim.set_tracer(tracer)
    S.call(sim, mem, address, regs={'A': a}, limit=200_000_000)
    out = {'address': address, 'a': a, 'pokes': [list(p) for p in pokes],
           'length': r[T] - tracer.t0, 'writes': tracer.writes}
    if address == NOTE:
        out['state'] = [mem.peek(P.NOTE), mem.peek(0xF4CC)]
    return out


def routines():
    image = S.L.memory_image()
    out = [routine(EFFECT, a) for a in range(9)]
    out += [routine(POCKETS), routine(SOLVED), routine(NOISE)]
    notes = sorted(set(image[NOTES[0]:NOTES[1]]) - {0xFE, 0xFF})
    for n, note in enumerate(notes):
        # stav, ve kterém notu nechala minulá: počitadlo a úroveň
        for left, level in ((note, 0x00), (1, 0x10), ((n * 37) % 255 + 1, 0x10 * (n & 1)), (0, 0x00)):
            out.append(routine(NOTE, pokes=((P.NOTE, left), (0xF4B2, note), (0xF4CC, level))))
    return out


def tune():
    """Úvodní hudba bez klávesy: první průchod notami a kolo dokola."""
    sim, mem = S.machine()
    r = sim.registers
    tracer = Collector(r)
    sim.set_tracer(tracer)
    r[SP] = S.STACK_TOP - 2
    r[PC] = TUNE
    parts = []
    while True:
        if r[PC] == TUNE_WRAP:
            parts.append({'length': r[T] - tracer.t0, 'writes': tracer.writes})
            if len(parts) == 2:
                break
            tracer.writes = []
            tracer.t0 = r[T]
        sim.run()
    return {'address': TUNE, 'first': parts[0], 'round': parts[1]}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--only-routines', action='store_true', help='jen rutiny volané samy a úvodní hudba')
    args = ap.parse_args()
    all_names = ['rzx'] + list(R.scenarios())
    if args.list:
        print('\n'.join(all_names))
        print(len(all_names), 'zaznamu')
        return
    os.makedirs(OUT, exist_ok=True)

    if not args.names:
        alone = routines()
        json.dump(alone, open(os.path.join(OUT, 'routines.json'), 'w'), separators=(',', ':'))
        for item in alone[:12]:
            print('$%04X A=%d: %5d zapisu, %8d T = %7.2f ms'
                  % (item['address'], item['a'], len(item['writes']) // 2, item['length'], item['length'] / 3500),
                  flush=True)
        print('%d rutin volanych samostatne (z toho %d not $F49C)' % (len(alone), len(alone) - 12), flush=True)
        heard = tune()
        json.dump(heard, open(os.path.join(OUT, 'tune.json'), 'w'), separators=(',', ':'))
        for key in ('first', 'round'):
            print('uvodni hudba, %-5s: %7d zapisu, %9d T = %.2f s'
                  % (key, len(heard[key]['writes']) // 2, heard[key]['length'], heard[key]['length'] / 3.5e6),
                  flush=True)
    if args.only_routines:
        return

    names = args.names or all_names
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for name in pool.imap_unordered(record_named, names, chunksize=1):
            pass
    have, passes, calls, writes = [], 0, 0, 0
    for name in all_names:
        path = os.path.join(OUT, name + '.meta')
        if not os.path.exists(path):
            continue
        meta = json.load(open(path))
        have.append(name)
        passes += meta['passes']
        calls += meta['calls']
        writes += meta['writes']
    json.dump({'records': have, 'passes': passes, 'calls': calls, 'writes': writes},
              open(os.path.join(OUT, 'index.json'), 'w'))
    absent = [name for name in all_names if name not in have]
    if absent:
        print('chybi zaznamy: ' + ' '.join(absent[:20]) + (' …' if len(absent) > 20 else ''))
    print('%d zaznamu, %d pruchodu, %d volani zvuku, %d zapisu -> build/sound/' % (len(have), passes, calls, writes))


if __name__ == '__main__':
    main()
