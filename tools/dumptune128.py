#!/usr/bin/env python3
"""Úvodní hudba varianty ZX 128K z kazety → `data/zx/tune128.json`.

    ./tools/dumptune128.py [--dir data/zx]

Úseky paměti přehrávače `$C135` / `$C16D` pro `app/zx/titleTune128.js`
(stránka 0 varianty 128K, `tools/tw128lib.py`):

- `$C125`–`$C134`: paměť přehrávače, jak je na kazetě – ukazatele hlasů,
  kroky do další noty, příznak konce a ★ počitadla doznívání a hlasitosti,
  která start přehrávače nenuluje
- `$C2AB`–`$C30C`: periody 49 not od `$17` (slova)
- `$C30D`–`$C43F`: tři hlasy – dvojice délka v krocích a nota, `$FF` konec

`tune` = co je v operandech: začátky hlasů (`$C14B`, `$C151`, `$C157`),
otáčky zpoždění mezi kroky (`$C0EE`) a hodiny stroje.
"""
import argparse, base64, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tw128lib as W                                               # noqa: E402

STATE = (0xC125, 0xC135)
PERIODS = (0xC2AB, 0xC30D)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(W.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = W.memory_image()
    word = lambda a: M[a] | M[a + 1] << 8                           # noqa: E731
    voices = []
    for a in (0xC14B, 0xC151, 0xC157):
        assert M[a] == 0x21 and M[a + 3] == 0x22, 'start prehravace na $%04X' % a
        voices.append(word(a + 1))
    assert M[0xC0EE] == 0x21 and M[0xC1C2] == 0x21 and word(0xC1C3) == PERIODS[0]
    turns = word(0xC0EF)
    ends = []
    for start in voices:
        a, steps = start, 0
        while M[a] != 0xFF:
            index = ((M[a + 1] - 0x17) << 1) & 0xFF
            assert PERIODS[0] + index + 1 < PERIODS[1], 'nota mimo tabulku na $%04X' % a
            steps += M[a]
            a += 2
        ends.append((a + 1, (a - start) // 2, steps))
    low, high = min(voices), max(e[0] for e in ends)
    assert low == PERIODS[1]
    parts = [(STATE[0], STATE[1], 'paměť přehrávače, jak je na kazetě'),
             (PERIODS[0], PERIODS[1], 'periody 49 not od $17'),
             (low, high, 'tři hlasy: (délka v krocích, nota), $FF konec')]
    segments = [{'address': a, 'length': b - a, 'what': what,
                 'bytes': base64.b64encode(bytes(M[a:b])).decode('ascii')} for a, b, what in parts]
    result = {'note': 'uvodni hudba varianty ZX 128K: pamet prehravace $C135 / $C16D, periody not a tri hlasy (tools/dumptune128.py)',
              'tune': {'voices': voices, 'turns': turns, 'clock': W.CLOCK},
              'segments': segments}
    path = os.path.join(args.dir, 'tune128.json')
    with open(path, 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    for start, (end, notes, steps) in zip(voices, ends):
        print('hlas $%04X-$%04X: %d not, %d kroku' % (start, end - 1, notes, steps))
    print('%s: %d useky, %d B' % (os.path.relpath(path, W.L.ROOT), len(segments),
                                  sum(s['length'] for s in segments)))


if __name__ == '__main__':
    main()
