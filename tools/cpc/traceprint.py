#!/usr/bin/env python3
"""Tisková rutina originálu CPC `$5F11` na umělých proudech →
`build/cpc/screen/print.json`.

    ./tools/cpc/traceprint.py [--cases 400] [--seed 1]

Úvodní obrazovka (`tracescreen.py`) projde jen část řídicích kódů tiskové
rutiny – zbytek potřebují až místnosti. Tady se rutina volá sama
(`Machine.call` nad stavem po nahrání kazety): do volné paměti (buffer herní
plochy `$A100`, `$A300`) se zapíše náhodný proud ze všech druhů kódů
a originál ho vytiskne – obyčejně (`$5F11`, znak 8 × 8 `$6153`) i dvojitě
(`$600F`, znak 16 × 16 `$2DD4`). Ke každému případu se uloží zápisy nástroje
(proud, příznaky pro `$FC`), registry na vstupu a na výstupu a **všechno, co
rutina v paměti změnila**. `matchscreen` totéž udělá skladatelem a porovná.

Náhodný proud může tisknout mimo obraz; případ, který zapsal jinam než do
viditelné videopaměti, do operandů rutiny (znaková sada `$617C`, vektor
`$04E8`, konce bloku `$5FEC` / `$5FF3`), do proměnných znaku 16 × 16
(`$008C`–`$008F`) a na zásobník, se zahodí a losuje se další. Generátor má
pevné semínko – stejný běh dá stejný soubor.

V souboru je i celá paměť stroje před voláním – `build/` do repozitáře
nepatří.
"""
import argparse, json, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

L = S.L
PRINT, PRINT_DOUBLE = 0x5F11, 0x600F
STREAM, ELSEWHERE = 0xA100, 0xA300       # volná paměť (buffer herní plochy)
FONT, VECTOR, BLOCK = (0x617C, 0x617D), (0x04E8, 0x04E9), (0x5FEC, 0x5FF3)
SAVED_SP = (0x61A9, 0x61AA)              # `LD ($61A9),SP` – převod SP nemá
VARS = (0x008C, 0x008D, 0x008E, 0x008F)
STACK = (0x0010, 0x0038)
WORDS = 0x48DB
SETS = list(range(49)) + [58]            # čísla sad tabulky `$2B5E`, která někam vedou
FLAGS = [0, 1, 2, 4, 5, 6, 7]            # slova tabulky `$48DB` mířící do proměnných hry
KINDS = ['char', 'move', 'column', 'row', 'back', 'pen', 'right', 'jump',
         'pairrow', 'paircol', 'diag', 'block', 'font', 'cond']


def piece(rnd, kind, image, pokes):
    """Bajty jednoho kódu proudu."""
    ch = lambda: rnd.randrange(0x00, 0x5C)
    n = lambda: rnd.randrange(1, 4)
    if kind == 'char':
        return [ch() for _ in range(rnd.randrange(1, 4))]
    if kind == 'move':
        return [rnd.randrange(0x7B, 0x81), rnd.choice([0, 1, 2, 0xFF])]
    if kind == 'column':
        return [0xA0 + n(), ch()]
    if kind == 'row':
        # ★ `$C1`–`$F2` jsou na CPC obyčejné opakování (ZX tam má atributy)
        return [rnd.choice([0xC1, 0xC9, 0xD0, 0xE0, 0xF1, 0xF2, 0xFD]), n(), ch()]
    if kind == 'back':
        return [0xF3]
    if kind == 'pen':
        return [0xF4, rnd.randrange(16)]
    if kind == 'right':
        return [0xF5]
    if kind == 'pairrow':
        return [0xF7, n(), ch(), ch()]
    if kind == 'paircol':
        return [0xF8, n(), ch(), ch()]
    if kind == 'diag':
        return [0xF9, n(), ch()]
    if kind == 'block':
        return [0xFA, n(), n(), ch()]
    if kind == 'font':
        return [0xFB, rnd.choice(SETS)]
    if kind == 'cond':
        # `$FC n`: příznak, na který ukazuje n-té slovo tabulky `$48DB`
        index = rnd.choice(FLAGS)
        flag = image[WORDS + 2 * index] | (image[WORDS + 2 * index + 1] << 8)
        pokes.append([flag, rnd.choice([0, 0, 1, 0x80])])
        inner = sum((piece(rnd, k, image, pokes) for k in rnd.sample(['char', 'pen', 'right'], 2)), [])
        return [0xFC, index] + inner + [0xFE]
    raise ValueError(kind)


def stream(rnd, image, must):
    """Náhodný proud: (zápisy, druhy). `must` je druh, který v něm být musí."""
    pokes, kinds = [], [must] + [rnd.choice(KINDS) for _ in range(rnd.randrange(1, 6))]
    rnd.shuffle(kinds)
    out, tail = [], None
    for kind in kinds:
        if kind == 'jump':
            if tail is None:
                # `$F6`: proud pokračuje jinde, tam i skončí
                tail = []
                out += [0xF6, ELSEWHERE & 255, ELSEWHERE >> 8]
            continue
        (out if tail is None else tail).extend(piece(rnd, kind, image, pokes))
    end = rnd.choice([0xFE, 0xFF])
    if tail is None:
        out.append(end)
    else:
        tail.append(end)
        pokes += [[ELSEWHERE + i, b] for i, b in enumerate(tail)]
    pokes += [[STREAM + i, b] for i, b in enumerate(out)]
    return pokes, kinds


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--cases', type=int, default=400)
    ap.add_argument('--seed', type=int, default=1)
    args = ap.parse_args()
    rnd = random.Random(args.seed)
    base = S.machine('start')
    image = bytes(base.mem.ram)
    allowed = set(FONT + VECTOR + BLOCK + SAVED_SP + VARS) | set(range(*STACK))
    cases, dropped, coverage = [], 0, {}
    while len(cases) < args.cases:
        must = KINDS[len(cases) % len(KINDS)]
        double = len(cases) % 3 == 2
        pokes, kinds = stream(rnd, image, must)
        regs = {'HL': STREAM, 'D': rnd.randrange(2, 14), 'E': rnd.randrange(2, 12), 'C': rnd.randrange(16)}
        m = S.machine('start')
        for a, v in pokes:
            m.poke(a, v)
        before = bytes(m.mem.ram)
        try:
            m.call(PRINT_DOUBLE if double else PRINT, regs=regs, sp=STACK[1], limit_us=3_000_000)
        except cpcemu.Limit:
            dropped += 1
            continue
        wild = [a for a in m.mem.written
                if not (a in allowed or (a >= S.SCREEN and not S.hidden(a)))]
        if wild:
            dropped += 1
            continue
        after = m.mem.ram
        changed = [[a, after[a]] for a in range(STACK[1], 0x10000)
                   if after[a] != before[a] and a not in SAVED_SP]
        cases.append({'double': double, 'kinds': kinds, 'pokes': pokes, 'regs': regs,
                      'result': {'hl': m.get('HL'), 'd': m.get('D'), 'e': m.get('E'), 'c': m.get('C')},
                      'changed': changed})
        for kind in set(kinds):
            key = kind + ('/16' if double else '/8')
            coverage[key] = coverage.get(key, 0) + 1
    out = os.path.join(L.BUILD, 'screen')
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, 'print.json')
    with open(path, 'w') as f:
        json.dump({'note': 'tisková rutina $5F11 / $600F na umělých proudech (tools/cpc/traceprint.py)',
                   'seed': args.seed, 'kinds': KINDS, 'coverage': coverage,
                   'memory': S.b64(image), 'cases': cases}, f)
    missing = [k + s for k in KINDS for s in ('/8', '/16') if k + s not in coverage]
    print('%d případů (%d zahozeno), změněných bajtů %d, druhů kódu %d × 2%s -> %s'
          % (len(cases), dropped, sum(len(c['changed']) for c in cases), len(KINDS),
             ', CHYBÍ ' + ' '.join(missing) if missing else '', os.path.relpath(path, L.ROOT)))
    if missing:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
