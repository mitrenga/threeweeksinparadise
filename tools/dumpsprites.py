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
    (0x6B00, 0x6C00, 'bajty zrcadlově ($E0FE)'),
    (0x9C6D, 0x9CBD, 'barvy 20 předmětů: čtyři buňky'),
    (0x9CBD, 0xA2BD, '24 spritů předmětů 16 × 16 s maskou'),
    (0xA2BD, 0xA43D, 'adresy 192 řádků obrazovky'),
    (0xB790, 0xB850, 'obličej života a postavy panelu: 6 × 32 B'),
    (0xE71C, 0xF49C, 'Wally: 18 fází 24 × 32 s maskou, na kazetě zrcadlově'),
]
OPERANDS = (0xE409, 0xE40A, 0xA46E, 0xA65F, 0xA660, 0xA664)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    S.data_file(os.path.join(args.dir, 'sprites.json'),
                'sprity: předměty, Wally, panel, tabulka řádků (tools/dumpsprites.py)',
                PARTS,
                {'objects': {'address': 0x9CBD, 'count': 24, 'size': 64, 'colours': 0x9C6D},
                 'wally': {'address': 0xE71C, 'count': 18, 'size': 192, 'mirrored': M[0xB932]},
                 'panel': {'address': 0xB790, 'count': 6, 'size': 32},
                 'operands': [[a, M[a]] for a in OPERANDS]})


if __name__ == '__main__':
    main()
