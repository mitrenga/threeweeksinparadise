#!/usr/bin/env python3
"""Tisková rutina originálu `$A4E9` na umělých proudech → `build/ref/print.json`.

    ./tools/traceprint.py [--cases 400] [--seed 1]

Obrazovky úvodu a menu (`tracescreen.py`) projdou jen část řídicích kódů
tiskové rutiny – zbytek potřebují až místnosti. Tady se rutina volá sama
(`simlib.call`, obraz paměti po rozpletení): do volné paměti (`$5C00`,
`$5E00`) se zapíše náhodný proud ze všech druhů kódů a originál ho vytiskne –
obyčejně (`$A4E9`, znak 8 × 8 `$A795`) i dvojitě (`$A612`, znak 16 × 16
`$A7F1`). Ke každému případu se uloží zápisy nástroje (proud, příznaky pro
`$FC`), registry na vstupu a na výstupu a **všechno, co rutina v paměti
změnila**. `matchscreen` totéž udělá skladatelem a porovná.

Náhodný proud může tisknout mimo obrazovku (tabulka řádků `$A2BD` má 24
řádků); případ, který zapsal mimo videopaměť, `$5B00` a operand písma
`$E15D` (a dva operandy, kam si `$FA` ukládá konec bloku), se zahodí a
losuje se další. Generátor má pevné semínko – stejný
běh dá stejný soubor.

V souboru je i celá paměť stroje před voláním (ROM kvůli fontu `$3C00`) –
`build/` do repozitáře nepatří.
"""
import argparse, json, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                 # noqa: E402
from simlib import L, H, RL, D, E, C                               # noqa: E402

PRINT, PRINT_DOUBLE = 0xA4E9, 0xA612
STREAM, ELSEWHERE = 0x5C00, 0x5E00       # volná paměť (buffer obrazu hry)
FONT_OPERAND = 0xE15D
# ★ `$FA` si konec bloku ukládá do operandů dvou `CP n` – stav rutiny, který
# převod drží v proměnných; do porovnání nejde
BLOCK_OPERANDS = (0xA5EF, 0xA5F6)
WORDS = 0xD23C
SETS = [0x8335, 0x6E6B, 0x9000]          # kam `$FB` přepne písmo (jakákoli data)
KINDS = ['char', 'move', 'column', 'attr', 'attr2', 'row', 'bright', 'set0', 'back',
         'attrn', 'right', 'jump', 'pairrow', 'paircol', 'diag', 'block', 'font', 'cond']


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
    if kind == 'attr':
        return [rnd.randrange(0xC1, 0xCA)]
    if kind == 'attr2':
        return [rnd.randrange(0xCA, 0xD1)]
    if kind == 'row':
        return [rnd.choice([0xD1, 0xE0, 0xF0, 0xFD]), n(), ch()]
    if kind == 'bright':
        return [0xF1]
    if kind == 'set0':
        return [0xF2]
    if kind == 'back':
        return [0xF3]
    if kind == 'attrn':
        return [0xF4, rnd.randrange(256)]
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
        a = rnd.choice(SETS)
        return [0xFB, a & 255, a >> 8]
    if kind == 'cond':
        # `$FC n`: příznak, na který ukazuje n-té slovo tabulky `$D23C`
        index = rnd.randrange(0, 4)
        flag = image[WORDS + 2 * index] | (image[WORDS + 2 * index + 1] << 8)
        pokes.append([flag, rnd.choice([0, 0, 1, 0x80])])
        inner = sum((piece(rnd, k, image, pokes) for k in rnd.sample(['char', 'attr', 'right'], 2)), [])
        return [0xFC, index] + inner + [0xFE]
    raise ValueError(kind)


def stream(rnd, image, must):
    """Náhodný proud: {pokes, kinds}. `must` je druh, který v něm být musí."""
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
    sim, mem = S.machine()
    image = bytes(mem.peek(0, 0x10000))
    cases, dropped, coverage = [], 0, {}
    while len(cases) < args.cases:
        must = KINDS[len(cases) % len(KINDS)]
        double = len(cases) % 3 == 2
        pokes, kinds = stream(rnd, image, must)
        regs = {'HL': STREAM, 'D': rnd.randrange(2, 14), 'E': rnd.randrange(2, 16), 'C': rnd.randrange(256)}
        sim, mem = S.machine()
        for a, v in pokes:
            mem.poke(a, v)
        before = bytes(mem.peek(0, 0x10000))
        try:
            S.call(sim, mem, PRINT_DOUBLE if double else PRINT, regs, limit=400_000)
        except RuntimeError:
            dropped += 1
            continue
        wild = [a for a in mem.written
                if not (S.SCREEN <= a <= S.SCREEN_END or a in (FONT_OPERAND, FONT_OPERAND + 1, 0x6C01, 0x6C02) + BLOCK_OPERANDS
                        or S.STACK[0] <= a < S.STACK[1])]
        if wild:
            dropped += 1
            continue
        after = mem.peek(0, 0x10000)
        changed = [[a, after[a]] for a in range(0x4000, S.STACK[0])
                   if after[a] != before[a] and a not in BLOCK_OPERANDS]
        r = sim.registers
        cases.append({'double': double, 'kinds': kinds, 'pokes': pokes, 'regs': regs,
                      'result': {'hl': (r[H] << 8) | r[RL], 'd': r[D], 'e': r[E], 'c': r[C]},
                      'changed': changed})
        for kind in set(kinds):
            key = kind + ('/16' if double else '/8')
            coverage[key] = coverage.get(key, 0) + 1
    os.makedirs(os.path.join(L.BUILD, 'ref'), exist_ok=True)
    path = os.path.join(L.BUILD, 'ref', 'print.json')
    with open(path, 'w') as f:
        json.dump({'note': 'tisková rutina $A4E9 / $A612 na umělých proudech (tools/traceprint.py)',
                   'seed': args.seed, 'kinds': KINDS, 'coverage': coverage,
                   'memory': S.b64(image), 'cases': cases}, f)
    missing = [k + s for k in KINDS for s in ('/8', '/16') if k + s not in coverage]
    print('%d pripadu (%d zahozeno), zmenenych bajtu %d, druhu kodu %d x 2%s -> %s'
          % (len(cases), dropped, sum(len(c['changed']) for c in cases), len(KINDS),
             ', CHYBI ' + ' '.join(missing) if missing else '', os.path.relpath(path, L.ROOT)))
    if missing:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
