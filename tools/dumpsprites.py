#!/usr/bin/env python3
"""Sprity z programu → `data/zx/sprites.json`.

    ./tools/dumpsprites.py [--dir data/zx]

Celé tabulky, průchodem dat (`sources/docs/disasm_notes.md` §5):

- `$6B00`: 256 bajtů zrcadlově – tabulka, kterou `$E0FE` otáčí Wallyho
- `$9C6D`: barvy 20 předmětů, čtyři buňky na předmět (`$FF` = nechat)
- `$9CBD`: 24 spritů předmětů 16 × 16 s maskou (64 B: slovo masky a slovo
  obrazu na řádek)
- `$A2BD`: adresy 192 řádků obrazovky
- `$B790`: obličej života a postavy panelu (6 spritů 16 × 16 po 32 B)
- `$E71C`: Wally – 18 fází 24 × 32 s maskou (192 B: tři bajty masky a tři
  obrazu na řádek); ★ na kazetě jsou **zrcadlově** (`$B932` = 1) a start
  hry `$C579` je otočí; poslední fáze `$F3DC` je kopie první, kterou
  `$BD08` vrací po ztrátě života
- **stav v operandech instrukcí** (`operands`): sada spritů `$E409`,
  stránka atributů `$A46E`, sloupec a posun `$A65F`, `$A664` – výchozí
  hodnoty z programu

Sady spritů zvířat a zařízení (`$A930`–`$B78F`, `$9B8D`) přijdou s M4 / M5.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

PARTS = [
    (0x6B00, 0x6C00, 'mirroredBytes'),      # bajty zrcadlově ($E0FE)
    (0x9C6D, 0x9CBD, 'objectColours'),      # barvy 20 předmětů: čtyři buňky
    (0x9CBD, 0xA2BD, 'objectSprites'),      # 24 spritů předmětů 16 × 16 s maskou
    (0xA2BD, 0xA43D, 'screenRows'),         # adresy 192 řádků obrazovky
    (0xB790, 0xB850, 'panelSprites'),       # obličej života a postavy panelu: 6 × 32 B
    (0xE71C, 0xF49C, 'wallySprites'),       # Wally: 18 fází 24 × 32 s maskou, na kazetě zrcadlově
]
# stav v operandech instrukcí: sada spritů, stránka atributů, sloupec a posun
OPERANDS = [('spriteSetLow', 0xE409), ('spriteSetHigh', 0xE40A), ('attributePage', 0xA46E),
            ('spriteColumnLow', 0xA65F), ('spriteColumnHigh', 0xA660), ('spriteShift', 0xA664)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    S.data_file(os.path.join(args.dir, 'sprites.json'), PARTS, {'operands': S.values(OPERANDS)})


if __name__ == '__main__':
    main()
