#!/usr/bin/env python3
"""Skripty místností verze CPC čitelně (interpret `$3562`) a proti verzi ZX.

    ./tools/cpc/dumpscripts.py [místnost …]
    ./tools/cpc/dumpscripts.py --zx

★ Interpret `$3562` je interpret verze ZX `$BEC5`: skript místnosti
(`$3C7C`, 31 záznamů ukončených `$FF`) je řada pravidel – podmínky (bajt
< `$FA` = číslo rutiny tabulky `$3531`), `$FD`, akce (číslo rutiny tabulky
`$3539`), `$FE`. `$FB n` / `$FA n` vloží šablonu `$3C68` / `$3C72`
s parametrem (zapíše se do `$3C6D` / `$3C77`).

Podmínky (4): 0 `near x y` – Wally v okně kolem bodu; 1 `at x y` – Wally
přesně u bodu (`$FC` = na té souřadnici nezáleží); 2 `carrying n`; 3
`equals slovo hodnota` – bajt, na který ukazuje slovo tabulky `$48DB`.

Akce (19): 0 `goto místnost x y` (`$FC` = souřadnice zůstává), 1 `set slovo
hodnota`, 2 `call slovo`, 3 `move místnost x y` (jako 0, místnost se
nestaví znovu), 4 `stand`, 5–7, 15, 17 `print` proudu frontou `$326C` (na
obrazovku i do bufferu), 8 a 18 kresba v panelu, 9 a 10 `res7 slovo`, 11
`sound` (★ na CPC prázdná: dvakrát `$60DE` = `RET`), 12 a 13 nic, 14 `lose n`
(předmět z kapsy), 16 `solved` (procenta, hladina v okně panelu a ★ znělka
`$61F5`).

`--zx` porovná pravidla s verzí ZX (`tools/dumpscripts.py`): slova tabulek
se porovnávají číslem (adresy proměnných jsou jiné), souřadnice hodnotou.

Modul dává `script(M, room)` = [(podmínky, akce)] se jmény a parametry –
bere si ho `tracephysics.py`.
"""
import importlib.util, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twipcpclib as L                                            # noqa: E402

SCRIPTS, ROOMS, WORDS = 0x3C7C, 31, 0x48DB
TEMPLATES = {0xFB: (0x3C68, 0x3C6D), 0xFA: (0x3C72, 0x3C77)}
CONDITIONS = [('near', 2), ('at', 2), ('carrying', 1), ('equals', 2)]
ACTIONS = [('goto', 3), ('set', 2), ('call', 1), ('move', 3), ('stand', 0), ('print5', 0),
           ('print6', 0), ('print7', 0), ('panel8', 0), ('res7', 1), ('res7b', 1),
           ('sound', 0), ('printbuffer', 0), ('print13', 0), ('lose', 1), ('print15', 0),
           ('solved', 0), ('print17', 0), ('panel18', 0)]
WORD_ARGS = ('set', 'call', 'res7', 'res7b', 'equals')


def script_address(M, room):
    p = SCRIPTS
    for _ in range(room):
        while M[p] != 0xFF:
            p += 1
        p += 1
    return p


def word(M, index, words=None):
    words = WORDS if words is None else words
    return M[words + 2 * index] | M[words + 2 * index + 1] << 8


def rules(M, p, parameter=None, template=None, raw=False, templates=None, words=None):
    """Pravidla od adresy `p` po `$FF`: [(podmínky, akce)], adresa za `$FF`.
    `raw` nechá slova tabulky jako čísla."""
    templates = TEMPLATES if templates is None else templates
    out, conds = [], []
    get = lambda a: parameter if a == template else M[a]
    while get(p) != 0xFF:
        code = get(p)
        p += 1
        if code in templates:
            address, slot = templates[code]
            inner, _ = rules(M, address, M[p], slot, raw, templates, words)
            out += inner
            p += 1
        elif code == 0xFD:
            acts = []
            while get(p) != 0xFE:
                name, n = ACTIONS[get(p)]
                args = [get(p + 1 + i) for i in range(n)]
                if name in WORD_ARGS and not raw:
                    args[0] = word(M, args[0], words)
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
            if name == 'equals' and not raw:
                args[0] = word(M, args[0], words)
            conds.append((name, args))
            p += n
    return out, p + 1


def script(M, room, raw=False):
    return rules(M, script_address(M, room), raw=raw)


def text(name, args, raw=False):
    if name in WORD_ARGS:
        first = 'slovo %d' % args[0] if raw else '($%04X)' % args[0]
        return ' '.join([name, first] + ['$%02X' % a for a in args[1:]])
    return ' '.join([name] + ['$%02X' % a for a in args])


def line(conds, acts, raw=False):
    return ', '.join(text(*c, raw=raw) for c in conds) + '  →  ' + ', '.join(text(*a, raw=raw) for a in acts)


def zx_scripts():
    """Pravidla verze ZX se slovy jako čísly: [místnost → [(podmínky, akce)]]."""
    sys.path.insert(0, os.path.join(HERE, '..'))
    spec = importlib.util.spec_from_file_location('zxdumpscripts', os.path.join(HERE, '..', 'dumpscripts.py'))
    zx = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(zx)
    M = zx.L.memory_image()
    out = []
    for room in range(zx.ROOMS):
        found, _ = rules(M, zx.script_address(M, room), raw=True, templates=zx.TEMPLATES, words=zx.WORDS)
        out.append(found)
    return out


def shape(rule):
    """Pravidlo bez souřadnic: jména a parametry, které nejsou polohou."""
    conds, acts = rule
    place = lambda name, args: (name, tuple(args[:1]) if name in ('goto', 'move') else
                                () if name in ('near', 'at') else tuple(args))
    return [place(*c) for c in conds], [place(*a) for a in acts]


def compare():
    M = L.memory_image()
    zx = zx_scripts()
    same = coords = different = total_cpc = total_zx = 0
    for room in range(ROOMS):
        cpc, _ = script(M, room, raw=True)
        total_cpc += len(cpc)
        total_zx += len(zx[room])
        if cpc == zx[room]:
            same += 1
            continue
        if [shape(r) for r in cpc] == [shape(r) for r in zx[room]]:
            coords += 1
            print('místnost %d: jen souřadnice' % room)
            for a, b in zip(cpc, zx[room]):
                if a != b:
                    print('    CPC  ' + line(*a, raw=True))
                    print('    ZX   ' + line(*b, raw=True))
            continue
        different += 1
        print('místnost %d: ★ jiná pravidla (CPC %d, ZX %d)' % (room, len(cpc), len(zx[room])))
        mine, theirs = [line(*r, raw=True) for r in cpc], [line(*r, raw=True) for r in zx[room]]
        import difflib
        for d in difflib.unified_diff(theirs, mine, 'ZX', 'CPC', lineterm='', n=0):
            if not d.startswith(('---', '+++', '@@')):
                print('    ' + d)
    print('%d místností stejných, %d jen s jinými souřadnicemi, %d s jinými pravidly; pravidel CPC %d, ZX %d'
          % (same, coords, different, total_cpc, total_zx))


def main():
    if '--zx' in sys.argv:
        return compare()
    M = L.memory_image()
    wanted = [int(a, 0) for a in sys.argv[1:]] or range(ROOMS)
    total = 0
    for room in wanted:
        found, end = script(M, room)
        total += len(found)
        print('místnost %d ($%04X, %d pravidel)' % (room, script_address(M, room), len(found)))
        for conds, acts in found:
            print('  ' + line(conds, acts))
    if len(wanted) == ROOMS:
        print('%d pravidel ve %d místnostech' % (total, ROOMS))


if __name__ == '__main__':
    main()
