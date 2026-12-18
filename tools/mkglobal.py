#!/usr/bin/env python3
"""Výchozí stav hry z programu → `data/global.json`.

    ./tools/mkglobal.py [data/global.json]

Vstupem je obraz paměti po rozpletení (`twiplib.memory_image()`), bez
simulace. Co se bere ze startu hry `$BCCF` / `$C579`
(`sources/docs/disasm_notes.md` §3):

- `border` – `XOR A` / `OUT ($FE),A` na `$BCCF`, rámeček hry
- `x`, `y` – operand `LD HL,$58B8` na `$BCD8` → `($F6AB)`, poloha Wallyho
- `room`   – operand `LD A,$00` na `$C5D8` → `($F6CD)`, startovní místnost
- `lives`  – operand `LD A,$03` na `$C5C7` → `($B933)`; ? že `$B933` jsou
  životy, je návrh – potvrdí M3
- `pockets` – operand `LD HL,$FFFF` na `$C5D2` → `($B934)`, dva nesené
  předměty (`$FF` = nic)

Nic se neopisuje z popisů. `global.json` je společný všem verzím hry
(R-065): je to stav verze ZX, podle které se dělá.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L                                               # noqa: E402

MEM = L.memory_image()
START, POSITION, LIVES, POCKETS, ROOM = 0xBCCF, 0xBCD8, 0xC5C7, 0xC5D2, 0xC5D8


def expect(a, *opcodes):
    got = tuple(MEM[a + i] for i in range(len(opcodes)))
    if got != opcodes:
        raise SystemExit('$%04X: cekam %s, je %s' % (a, opcodes, got))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('dst', nargs='?', default=os.path.join(L.ROOT, 'data', 'global.json'))
    args = ap.parse_args()
    expect(START, 0xAF, 0xD3, 0xFE)             # XOR A / OUT ($FE),A
    expect(POSITION, 0x21)                      # LD HL,nn
    expect(POSITION + 3, 0x22, 0xAB, 0xF6)      # LD ($F6AB),HL
    expect(LIVES, 0x3E)                         # LD A,n
    expect(LIVES + 2, 0x32, 0x33, 0xB9)         # LD ($B933),A
    expect(POCKETS, 0x21)
    expect(POCKETS + 3, 0x22, 0x34, 0xB9)       # LD ($B934),HL
    expect(ROOM, 0x3E)
    expect(ROOM + 2, 0x32, 0xCD, 0xF6)          # LD ($F6CD),A
    result = {
        'note': 'výchozí stav hry ze startu $BCCF / $C579 (tools/mkglobal.py)',
        'lives': MEM[LIVES + 1],
        'room': MEM[ROOM + 1],
        'x': MEM[POSITION + 1],
        'y': MEM[POSITION + 2],
        'pockets': [MEM[POCKETS + 1], MEM[POCKETS + 2]],
        'border': 0,
    }
    with open(args.dst, 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('lives %d, room %d, x $%02X, y $%02X -> %s'
          % (result['lives'], result['room'], result['x'], result['y'], args.dst))


if __name__ == '__main__':
    main()
