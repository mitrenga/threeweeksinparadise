#!/usr/bin/env python3
"""Celá dohraná hra od startu originálu CPC: hledání kláves → `tools/cpc/fullgame.json`.

    ./tools/tracerules.py rzx && ./tools/cpc/mkfullgame.py [--resume]

Originál běží v simulátoru od startu hry `$3344` **bez jediného zápisu do
dat** a nástroj hledá klávesy, kterými se hra dohraje do `CONGRATULATIONS!`.

- **plán** = řešení verze ZX: z nahrávky RZX celé hry (`build/rules/rzx.json`,
  `tools/tracerules.py`) se vezme posloupnost stavů (místnost, levá kapsa,
  pravá kapsa, počet vyřešených částí) a ke každému kroku cesta Wallyho.
  ★ Klávesy nahrávky se na CPC přehrát nedají – Wally tu chodí po 4 bodech
  za průchod, na ZX po 2, a zvířata jdou jinak; skripty místností jsou ale
  až na souřadnice tytéž (`tools/cpc/dumpscripts.py --zx`)
- **hledání** dělá `tools/cpc/fullgameplan.mjs` nad převodem
  `app/cpc/gameRules.js` (A* po průchodech; popis tam) – převod je proti
  originálu doložený na bajt a je 850× rychlejší než simulátor
- **originál každý průchod potvrzuje**: tenhle nástroj nalezené klávesy
  průchod po průchodu provede v simulátoru a otisk celé paměti (mimo
  zásobník) porovná s tím, co hledač předpověděl. Liší se jen tam, kde hra
  čte náhodu (registr R hledač nezná) – pak dostane hledač paměť originálu
  a zbytek cesty ověří, nebo najde jinou
- **řízení** je taky v hledači (`Driver`): krok bez dotyku zvířete, pak
  předchozí krok znovu a déle (ať jde čas jinak), pak s dotyky a nakonec se
  ztrátou života; tenhle nástroj si pamatuje stav stroje na začátku každého
  kroku plánu a na pokyn se k němu vrátí

Běh je stejný jako v `tools/cpc/tracerules.py` (`record`), takže nalezené
klávesy dají v záznamu touž hru: výsledek je vstup
`tools/cpc/traceentities.py` (záznam `fullgame`).
"""
import argparse, base64, json, os, pickle, struct, subprocess, sys, time, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402

OUT = os.path.join(HERE, 'fullgame.json')
WORK = os.path.join(S.L.BUILD, 'fullgame')
PLAN = os.path.join(WORK, 'plan.json')
RESUME = os.path.join(WORK, 'resume.pkl')
FAILED = os.path.join(WORK, 'failed.bin')
RZX = os.path.join(S.L.ROOT, 'build', 'rules', 'rzx.json')
# verze ZX: místnost, Wally, kapsy, počet vyřešených částí
ZX_ROOM, ZX_X, ZX_Y, ZX_POCKETS, ZX_SOLVED = 0xF6CD, 0xF6AB, 0xF6AC, 0xB934, 0xF6A6
ZX_ANIMAL, ZX_ANIMAL_ROOMS = 0xB949, {0xDF09: 1, 0xDF0A: 29, 0xDF0B: 30}
LOSING = T.LIFE


def make_plan():
    """Plán z nahrávky RZX verze ZX: kroky {kind, goal, path, zx}."""
    if not os.path.exists(RZX):
        raise SystemExit('chybí build/rules/rzx.json – pusť tools/tracerules.py rzx')
    record = json.load(open(RZX))
    mem = {}
    for a, v in record['start']['writes']:
        mem[a] = v
    def look():
        # ★ kde je zvíře `$DE54` (CPC `$54B4`): ukazatel `$B949` do seznamu místností `$DF08`
        animal = ZX_ANIMAL_ROOMS[mem.get(ZX_ANIMAL, 0x0B) | mem.get(ZX_ANIMAL + 1, 0xDF) << 8]
        return [mem.get(ZX_ROOM, 0), mem.get(ZX_POCKETS, 0xFF), mem.get(ZX_POCKETS + 1, 0xFF),
                mem.get(ZX_SOLVED, 0), animal]

    state = look()
    first = list(state)
    steps, path = [], []
    for index, entry in enumerate(record['passes']):
        writes = entry['writes']
        for i in range(0, len(writes), 2):
            mem[writes[i]] = writes[i + 1]
        path.append([mem.get(ZX_X, 0), mem.get(ZX_Y, 0)])
        now = look()
        if now != state:
            steps.append({'kind': 'state', 'goal': now, 'path': path, 'zx': index})
            if now[0] == state[0] and now[3] == state[3] and now[4] == state[4]:
                # jen kapsy: předmět se bere nebo pokládá – kde, to říká cesta ZX
                steps[-1]['near'] = path[-1]
            state, path = now, []
    steps.append({'kind': 'end', 'path': path, 'zx': len(record['passes'])})
    steps[0]['from'] = first
    assert record['end'] == 'solved', 'nahrávka RZX nekončí závěrem'
    os.makedirs(WORK, exist_ok=True)
    json.dump(steps, open(PLAN, 'w'))
    return steps


class Original:
    """Originál v simulátoru, průchod po průchodu – start jako `tracerules.record`."""

    def __init__(self):
        self.m = m = S.machine('start', track=False)
        for a in P.SOUND_TIMERS:
            m.poke(a, 0)
        S.call(m, T.START, stops={T.PLACED: lambda m: None})
        m.r[S.SP] = S.STACK_TOP
        m.r[S.PC] = T.TOP
        m.run(stop={T.LOOP}, limit_us=10_000_000)
        m.pcs = None
        self.ram = m.mem.ram
        self.finished = False
        m.traps[T.FINISHED] = lambda m: setattr(self, 'finished', True)
        self.stops = {T.LOOP, T.MENU, T.KEY, T.PAUSE}

    def step(self, held):
        """Jeden průchod; vrací konec hry (`solved`, `gameOver`, `menu`) nebo None."""
        m = self.m
        m.release()
        m.press(*[T.KEY_NUMBERS[k] for key in held for k in T.KEYS[key]])
        m.step()
        m.run(stop=self.stops, limit_us=600_000_000)
        pc = m.r[S.PC]
        if pc == T.KEY:
            return 'solved' if self.finished else 'gameOver'
        if pc == T.MENU:
            return 'menu'
        if pc == T.PAUSE:
            return 'pause'
        return None

    def crc(self):
        """Otisk paměti mimo zásobník hry a ukazatel zásobníku znakových rutin
        (totéž počítá `fullgameplan.mjs`)."""
        ram = self.ram
        c = zlib.crc32(bytes(ram[0:0x0006]))
        c = zlib.crc32(bytes(ram[0x0038:0x61A9]), c)
        return zlib.crc32(bytes(ram[0x61AB:0x10000]), c)

    def b64(self):
        return base64.b64encode(bytes(self.ram)).decode('ascii')

    def abstract(self):
        ram = self.ram
        return [ram[T.ROOM], ram[T.POCKETS], ram[T.POCKETS + 1], ram[T.SOLVED], ram[ram[0x2E8F] | ram[0x2E90] << 8]]

    def info(self):
        ram = self.ram
        return ('místnost %2d x %02X y %02X životů %d kapsy %02X %02X vyřešeno %2d'
                % (ram[T.ROOM], ram[T.WALLY_X], ram[T.WALLY_Y], ram[T.LIVES], ram[T.POCKETS], ram[T.POCKETS + 1],
                   ram[T.SOLVED]))


def rle(keys):
    out = []
    for held in keys:
        if out and out[-1][1] == held:
            out[-1][0] += 1
        else:
            out.append([1, held])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--resume', action='store_true', help='pokračovat od posledního uloženého kroku plánu')
    args = ap.parse_args()
    plan = make_plan()
    print('plán verze ZX: %d kroků z %d průchodů nahrávky' % (len(plan), plan[-1]['zx']), flush=True)
    node = subprocess.Popen(['node', '--max-old-space-size=8192', os.path.join(HERE, 'fullgameplan.mjs')],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def ask(request):
        node.stdin.write(json.dumps(request) + '\n')
        node.stdin.flush()
        line = node.stdout.readline()
        if not line:
            raise SystemExit('hledač skončil')
        return json.loads(line)

    game = Original()
    keys, saved, furthest = [], {}, -1
    if args.resume and os.path.exists(RESUME):
        # stav stroje na začátku nejzazšího kroku plánu; kroky před ním už hledač zdržet nemůže
        resume = pickle.load(open(RESUME, 'rb'))
        game.m.restore(resume['state'])
        keys, furthest = resume['keys'], resume['step']
        saved[furthest] = (resume['state'], len(keys))
        ask({'cmd': 'init', 'plan': PLAN, 'step': furthest, 'total': len(keys)})
        print('pokračuji od kroku %d, %d průchodů' % (furthest, len(keys)), flush=True)
    else:
        ask({'cmd': 'init', 'plan': PLAN})
    stats = {'predicted': 0, 'differed': 0}
    report = {'ram': game.b64()}
    began, solved, reply = time.time(), False, {}
    while True:
        reply = ask(report)
        for text in reply.get('log', []):
            print('%s; %s, celkem %d, %.0f s' % (text, game.info(), len(keys), time.time() - began), flush=True)
        if 'error' in reply:
            print('NEZDAR: %s; %s, %d průchodů' % (reply['error'], game.info(), len(keys)), flush=True)
            # paměť originálu pro zkoušku hledače: TWIP_STATE=… fullgameplan.mjs --dry
            open(FAILED, 'wb').write(struct.pack('<I', len(keys)) + bytes(game.ram))
            break
        if reply.get('finished'):
            solved = True
            break
        if 'restore' in reply:
            # zpět na začátek kroku plánu
            state, count = saved[reply['restore']]
            game.m.restore(state)
            game.finished = False
            del keys[count:]
            report = {'ram': game.b64(), 'done': 0}
            continue
        if 'save' in reply:
            saved[reply['save']] = (game.m.state(), len(keys))
            if reply['save'] > furthest:
                furthest = reply['save']
                pickle.dump({'state': saved[furthest][0], 'keys': list(keys), 'step': furthest}, open(RESUME, 'wb'))
        lives = game.ram[T.LIVES]
        done, lost, end = 0, False, None
        for held, crc in zip(reply['keys'], reply['crcs'] + [None] * len(reply['keys'])):
            end = game.step(held)
            keys.append(held)
            done += 1
            if end:
                break
            if game.ram[T.LIVES] != lives:
                lost = True
                break
            if game.crc() != crc:
                # originál četl náhodu jinak, než hledač čekal: dál od jeho paměti
                stats['differed'] += 1
                break
            stats['predicted'] += 1
        report = {'ram': game.b64(), 'done': done, 'lost': lost, 'end': end}
    node.stdin.close()
    stats.update(reply.get('stats', {}))
    print('%d průchodů, %s; předpověď převodu potvrzená v %d průchodech, jiná v %d (náhoda); hledání %d, '
          'zdržení %d, opakování kroku %d, ztráty života %d; %.0f s'
          % (len(keys), game.info(), stats['predicted'], stats['differed'], stats.get('searches', 0),
             stats.get('delays', 0), stats.get('again', 0), stats.get('lost', 0), time.time() - began))
    if solved:
        json.dump({'note': 'Klávesy celé dohrané hry od startu originálu CPC ($3344): [průchodů, klávesy] – '
                           'tools/cpc/mkfullgame.py; vstup tools/cpc/traceentities.py (záznam fullgame).',
                   'passes': len(keys), 'lives': game.ram[T.LIVES], 'solved': game.ram[T.SOLVED],
                   'steps': len(plan), 'stats': stats, 'keys': rle(keys)}, open(OUT, 'w'))
        print('hra dohraná -> tools/cpc/fullgame.json')
    else:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
