#!/usr/bin/env python3
"""Skripty místností čitelně (interpret `$BEC5`).

    ./tools/dumpscripts.py [místnost …]

★ Skript místnosti (`$C620`, 31 záznamů ukončených `$FF`) je řada pravidel:
podmínky (bajt < `$FA` = číslo rutiny tabulky `$BE94`), `$FD`, akce (číslo
rutiny tabulky `$BE9C`), `$FE`. `$FB n` / `$FA n` vloží šablonu `$C60C` /
`$C616` s parametrem (zapíše se do `$C611` / `$C61B`).

Podmínky (4): 0 `near x y` – Wally v okně kolem bodu; 1 `at x y` – Wally
přesně u bodu (`$FC` = na té souřadnici nezáleží); 2 `carrying n`; 3
`equals slovo hodnota` – bajt, na který ukazuje slovo tabulky `$D23C`.

Akce (19): 0 `goto místnost x y` (`$FC` = souřadnice zůstává), 1 `set slovo
hodnota`, 2 `call slovo`, 3 `move místnost x y` (jako 0, místnost se
nestaví znovu), 4 `stand`, 5–7, 13, 15, 17 `print` proudu do bufferu i na
obrazovku, 8 a 18 kresba v panelu, 9 a 10 `res7 slovo`, 11 `sound`, 12
`printbuffer`, 14 `lose n` (předmět z kapsy), 16 `solved` (procenta
a hladina v okně panelu).

Modul dává `script(M, room)` = [(podmínky, akce)] se jmény a parametry –
berou si ho `tracephysics.py` (kam vedou východy, které předměty a příznaky
pravidla chtějí).
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L                                               # noqa: E402

SCRIPTS, ROOMS, WORDS = 0xC620, 31, 0xD23C
TEMPLATES = {0xFB: (0xC60C, 0xC611), 0xFA: (0xC616, 0xC61B)}
CONDITIONS = [('near', 2), ('at', 2), ('carrying', 1), ('equals', 2)]
ACTIONS = [('goto', 3), ('set', 2), ('call', 1), ('move', 3), ('stand', 0), ('print5', 0),
           ('print6', 0), ('print7', 0), ('panel8', 0), ('res7', 1), ('res7b', 1),
           ('sound', 0), ('printbuffer', 0), ('print13', 0), ('lose', 1), ('print15', 0),
           ('solved', 0), ('print17', 0), ('panel18', 0)]


def script_address(M, room):
    p = SCRIPTS
    for _ in range(room):
        while M[p] != 0xFF:
            p += 1
        p += 1
    return p


def word(M, index):
    return M[WORDS + 2 * index] | M[WORDS + 2 * index + 1] << 8


def rules(M, p, parameter=None, template=None):
    """Pravidla od adresy `p` po `$FF`: [(podmínky, akce)], adresa za `$FF`."""
    out, conds = [], []
    get = lambda a: parameter if a == template else M[a]
    while get(p) != 0xFF:
        code = get(p)
        p += 1
        if code in TEMPLATES:
            address, slot = TEMPLATES[code]
            inner, _ = rules(M, address, M[p], slot)
            out += inner
            p += 1
        elif code == 0xFD:
            acts = []
            while get(p) != 0xFE:
                name, n = ACTIONS[get(p)]
                args = [get(p + 1 + i) for i in range(n)]
                if name in ('set', 'call', 'res7', 'res7b'):
                    args[0] = word(M, args[0])
                acts.append((name, args))
                p += 1 + n
            p += 1
            out.append((conds, acts))
            conds = []
        elif code == 0xFE:
            # pravidlo bez akcí
            out.append((conds, []))
            conds = []
        else:
            name, n = CONDITIONS[code]
            args = [get(p + i) for i in range(n)]
            if name == 'equals':
                args[0] = word(M, args[0])
            conds.append((name, args))
            p += n
    return out, p + 1


def script(M, room):
    return rules(M, script_address(M, room))


def text(name, args):
    if name in ('set', 'equals'):
        return '%s ($%04X) $%02X' % (name, args[0], args[1])
    if name in ('call', 'res7', 'res7b'):
        return '%s ($%04X)' % (name, args[0])
    return ' '.join([name] + ['$%02X' % a for a in args])


def main():
    M = L.memory_image()
    wanted = [int(a, 0) for a in sys.argv[1:]] or range(ROOMS)
    total = 0
    for room in wanted:
        found, end = script(M, room)
        total += len(found)
        print('místnost %d ($%04X, %d pravidel)' % (room, script_address(M, room), len(found)))
        for conds, acts in found:
            print('  ' + ', '.join(text(*c) for c in conds) + '  →  ' + ', '.join(text(*a) for a in acts))
    if len(wanted) == ROOMS:
        print('%d pravidel ve %d místnostech' % (total, ROOMS))


if __name__ == '__main__':
    main()
