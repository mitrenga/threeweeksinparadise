#!/usr/bin/env python3
"""Zvuk originálu CPC zápis po zápisu do čipu AY → `build/cpc/sound/*.json` (CPC-M6).

    ./tools/cpc/tracesound.py [--list] [--only-routines] [--keep] [--index] [záznam …]

★ Zvuk originálu jsou **zápisy rovnou do registrů AY-3-8912** jedinou
rutinou `$0148` (A = registr, C = hodnota; firmware program nevolá). Čip
pak hraje sám – čas zvuku je čas zápisů. Kdo píše:

- **zvuky hry `$30D7`** (jednou za průchod a v každém obrazu ztráty
  života): čtyři časovače `$0003`–`$0000`, první nenulový vyhrává – tři až
  sedm zápisů těsně za sebou, smyčku nedrží
- **ztišení `$2FAE`** (mazání obrazovky `$5ED3`): čtyři zápisy
- **šum zařízení místnosti 16 `$61AB`**: 18 zápisů se zpožděním `$6233`
  po každém – **smyčku drží** (421,6 ms)
- **znělka vyřešené části `$61F5`**: přehrávač titulky `$01BC` / `$01F4`
  nad proudem `$0394`, zpoždění `$6233` po každém kroku – **smyčku drží**
  (638,6 ms)
- mimo hru **hudba titulky `$0116`**: týž přehrávač nad třemi hlasy
  `$03A3`, `$0479`, `$040C`, krok po ≈ 42,7 ms, dokola

**Rutiny volané samy** (`routines.json`): `$30D7` se všemi stavy časovačů,
`$2FAE`, `$61AB`, `$61F5` s různým stavem přehrávače (★ počitadla doznívání
`$01B6`–`$01BB` start přehrávače nenuluje) a s notami prodlouženými
v datech. Položka: adresa, zápisy do dat před voláním, délka
v mikrosekundách od první instrukce po návrat, zápisy `[čas, registr,
hodnota, …]` a stav po návratu (časovače a paměť přehrávače
`$01AC`–`$01BB`). ★ Čas zápisu je začátek `OUT`, kterým rutina `$0148`
hodnotu do čipu zapíše (`$0163`).

**Hudba titulky** (`tune.json`): `$0116` bez klávesy – kola od vstupu na
`$0116` po další příchod tam, dokud se stav přehrávače na začátku kola
neopakuje.

**Druhý průchod partií `tools/cpc/tracerules.py`** (všechny jeho záznamy)
**a celé dohrané hry `fullgame`** z `tools/cpc/traceentities.py` (jediná
partie, která řeší hádanky – 16 znělek): originál běží sám, kód bez záplat,
a ke startu a ke každému průchodu se zapíše **každé volání zvuku** –
`[adresa, kdy v průchodu začalo, délka, zápisy]`. Volání končí návratem na
adresu, kterou mělo na zásobníku. Záznam nese jen zvuk a délky průchodů
(musí sedět na `build/cpc/rules/`, resp. `build/cpc/entities/` – `dir`).

`index.json`: záznamy, průchody, počty volání a zápisů.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as R                                            # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sound')
EFFECTS, SILENCE, NOISE, JINGLE, TUNE = 0x30D7, 0x2FAE, 0x61AB, 0x61F5, 0x0116
UNITS = (EFFECTS, SILENCE, NOISE, JINGLE)
PLAYER = (0x01AC, 0x01BC)     # paměť přehrávače `$01F4`
TIMERS = P.SOUND_TIMERS
# záznamy `traceentities.py`, které mají druhý průchod se zvukem
ENTITIES = ('fullgame',)


class Sound:
    """Přidá se k partii `tracerules.record`: volání zvuku se zápisy do čipu."""

    def __init__(self, name):
        self.name = name
        self.call = None
        self.calls = []
        self.parts = []       # start, průchod 0, průchod 1, …
        self.t0 = 0

    def setup(self, m):
        self.m = m
        m.on_psg = self.psg
        for address in UNITS:
            self.chain(address, self.enter)

    def chain(self, address, fn):
        m = self.m
        before = m.traps.get(address)
        if before is None:
            m.traps[address] = fn
        else:
            m.traps[address] = lambda m: (before(m), fn(m))

    def psg(self, m, register, value):
        call = self.call
        if call is None:
            raise RuntimeError('%s: zapis do cipu mimo volani zvuku na $%04X' % (self.name, m.r[S.PC]))
        call[3].extend((m.us - self.call_us, register, value))

    def enter(self, m):
        r = m.r
        pc, sp = r[S.PC], r[S.SP]
        if self.call is not None:
            raise RuntimeError('%s: zvuk $%04X uvnitr zvuku' % (self.name, pc))
        ret = m.mem.ram[sp] | m.mem.ram[(sp + 1) & 0xFFFF] << 8
        self.call = [pc, m.us - self.t0, 0, []]
        self.call_us = m.us
        self.call_sp = (sp + 2) & 0xFFFF
        self.call_ret = ret
        self.calls.append(self.call)
        if ret not in self.returns:
            self.returns.add(ret)
            self.chain(ret, self.leave)

    returns = None

    def leave(self, m):
        call = self.call
        if call is None or m.r[S.PC] != self.call_ret or m.r[S.SP] != self.call_sp:
            return
        call[2] = m.us - self.call_us
        self.call = None

    def cut(self):
        if self.call is not None:
            raise RuntimeError('%s: pruchod skoncil uvnitr zvuku $%04X' % (self.name, self.call[0]))
        self.parts.append(self.calls)
        self.calls = []

    def watch(self, m, index, held):
        self.cut()
        if index == 0:
            # `record` si po startu bere zápisy do čipu sám
            rules = m.on_psg
            m.on_psg = lambda m, register, value: (rules(m, register, value), self.psg(m, register, value))
        self.t0 = m.us
        return held


def record_named(name):
    sound = Sound(name)
    sound.returns = set()
    try:
        if name in ENTITIES:
            import traceentities as E
            sc = E.scenarios()[name]
            follow = E.Watch(sc)

            def watch(m, index, held):
                held = follow(m, index, held)
                return None if held is None else sound.watch(m, index, held)
        else:
            sc = R.scenarios()[name]
            watch = sound.watch
        result, m = R.record(name, sc, watch=watch, setup=sound.setup)
        sound.cut()
    except RuntimeError as error:
        print('CHYBA %s' % error, flush=True)
        return None
    parts = sound.parts
    if len(parts) != len(result['passes']) + 1:
        print('CHYBA %s: %d casti zvuku na %d pruchodu' % (name, len(parts), len(result['passes'])), flush=True)
        return None
    out = {'name': name, 'dir': 'entities' if name in ENTITIES else 'rules',
           'start': {'sound': parts[0]}, 'end': result['end'],
           'passes': [{'t': p['t'], 'sound': calls} for p, calls in zip(result['passes'], parts[1:])]}
    json.dump(out, open(os.path.join(OUT, name + '.json'), 'w'), separators=(',', ':'))
    calls = sum(len(part) for part in parts)
    writes = sum(len(c[3]) for part in parts for c in part) // 3
    json.dump({'passes': len(result['passes']), 'calls': calls, 'writes': writes},
              open(os.path.join(OUT, name + '.meta'), 'w'))
    print('%-14s %5d pruchodu, %6d volani zvuku, %7d zapisu' % (name, len(result['passes']), calls, writes),
          flush=True)
    return name


def routine(address, pokes=()):
    """Rutina zavolaná sama: zápisy do čipu a délka od vstupu po návrat."""
    m = S.machine('start')
    for a in TIMERS:
        m.poke(a, 0)
    for a, v in pokes:
        m.poke(a, v)
    writes = []
    t0 = m.us
    m.on_psg = lambda m, register, value: writes.extend((m.us - t0, register, value))
    S.call(m, address, stops={})
    return {'address': address, 'pokes': [list(p) for p in pokes], 'length': m.us - t0, 'writes': writes,
            'timers': [m.peek(a) for a in TIMERS], 'player': list(m.peek(PLAYER[0], PLAYER[1] - PLAYER[0]))}


def routines():
    out = [routine(EFFECTS)]
    # každý časovač sám, na svých mezích
    for value in (1, 2, 3, 5, 0x1F, 0x20, 0x80, 0xFF):
        out.append(routine(EFFECTS, [(0x0003, value)]))
        out.append(routine(EFFECTS, [(0x0002, value)]))
    for value in (1, 0xFF):
        out.append(routine(EFFECTS, [(0x0001, value)]))
        out.append(routine(EFFECTS, [(0x0000, value)]))
    # víc časovačů naráz: první nenulový vyhrává a nižší nuluje
    for timers in ((1, 1, 1, 1), (0xFF, 0xFF, 0xFF, 5), (0xFF, 0xFF, 4, 0), (0xFF, 1, 0, 0), (0xFF, 1, 1, 0),
                   (1, 0, 0, 1), (1, 0, 1, 0), (0, 1, 0, 1), (0xFF, 0, 3, 1), (1, 1, 2, 2)):
        out.append(routine(EFFECTS, list(zip(TIMERS, timers))))
    out.append(routine(SILENCE))
    out.append(routine(NOISE))
    out.append(routine(NOISE, list(zip(TIMERS, (1, 2, 3, 4)))))
    # znělka: stav přehrávače z kazety, po hudbě titulky, s počitadly
    # doznívání na všech mezích a s notami prodlouženými v datech
    out.append(routine(JINGLE))
    out.append(routine(JINGLE, list(zip(TIMERS, (1, 2, 3, 4)))))
    for n in range(24):
        state = [(0x01B6, 1 + n % 2), (0x01B7, 1 + n % 4), (0x01B8, 1 + n % 6),
                 (0x01B9, (n * 5) % 16), (0x01BA, (n * 7) % 14), (0x01BB, (n * 3) % 13)]
        out.append(routine(JINGLE, state))
    long = [(0x0394, 0x07), (0x0396, 0x05), (0x0398, 0x09)]
    out.append(routine(JINGLE, long))
    for n in range(8):
        out.append(routine(JINGLE, long + [(0x01B6, 1 + n % 2), (0x01B7, 1 + n % 4), (0x01B8, 1 + n % 6),
                                           (0x01B9, n), (0x01BA, 2 * n), (0x01BB, 12 - n)]))
    # noty tak dlouhé, že hlasy doznějí až do ticha (ve hře nenastane)
    out.append(routine(JINGLE, [(0x0394, 0x40)]))
    out.append(routine(JINGLE, [(0x0394, 0x30), (0x0396, 0x50)]))
    return out


def tune():
    """Hudba titulky bez klávesy: kola od `$0116`, dokud se stav přehrávače
    na začátku kola neopakuje."""
    m = S.machine('start')
    for a in TIMERS:
        m.poke(a, 0)
    r = m.r
    r[S.SP] = S.STACK_TOP - 2
    r[S.PC] = TUNE
    rounds, states = [], []
    writes = []
    t0 = [m.us]
    m.on_psg = lambda m, register, value: writes.extend((m.us - t0[0], register, value))
    while True:
        state = list(m.peek(PLAYER[0], PLAYER[1] - PLAYER[0]))
        if state in states or len(rounds) == 6:
            break
        states.append(state)
        steps = [0]
        m.traps[0x0119] = lambda m: steps.__setitem__(0, steps[0] + 1)
        m.step()
        m.run(stop={TUNE}, limit_us=120_000_000)
        rounds.append({'player': state, 'length': m.us - t0[0], 'steps': steps[0], 'writes': list(writes)})
        del writes[:]
        t0[0] = m.us
    return {'address': TUNE, 'rounds': rounds, 'loop': states.index(state) if state in states else None}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--only-routines', action='store_true', help='jen rutiny volané samy a hudba titulky')
    ap.add_argument('--keep', action='store_true', help='nahrát jen záznamy, které chybí')
    ap.add_argument('--index', action='store_true', help='jen složit index z hotových záznamů')
    args = ap.parse_args()
    all_names = list(R.scenarios())
    if os.path.exists(os.path.join(HERE, 'fullgame.json')):
        all_names += list(ENTITIES)
    if args.list:
        print('\n'.join(all_names))
        print(len(all_names), 'zaznamu')
        return
    os.makedirs(OUT, exist_ok=True)

    if not args.names and not args.index:
        alone = routines()
        json.dump(alone, open(os.path.join(OUT, 'routines.json'), 'w'), separators=(',', ':'))
        for item in alone:
            if item['address'] != EFFECTS and not item['pokes']:
                print('$%04X: %3d zapisu, %7d us = %7.2f ms'
                      % (item['address'], len(item['writes']) // 3, item['length'], item['length'] / 1000), flush=True)
        print('%d rutin volanych samostatne' % len(alone), flush=True)
        heard = tune()
        json.dump(heard, open(os.path.join(OUT, 'tune.json'), 'w'), separators=(',', ':'))
        for n, part in enumerate(heard['rounds']):
            print('hudba titulky, kolo %d: %4d kroku, %5d zapisu, %9d us = %.3f s'
                  % (n, part['steps'], len(part['writes']) // 3, part['length'], part['length'] / 1e6), flush=True)
        print('stav prehravace se opakuje od kola %s' % heard['loop'], flush=True)
    if args.only_routines:
        return

    names = [] if args.index else args.names or all_names
    if args.keep:
        names = [n for n in names if not os.path.exists(os.path.join(OUT, n + '.meta'))]
    if names:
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
    print('%d zaznamu, %d pruchodu, %d volani zvuku, %d zapisu -> build/cpc/sound/' % (len(have), passes, calls, writes))


if __name__ == '__main__':
    main()
