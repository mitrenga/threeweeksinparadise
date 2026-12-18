#!/usr/bin/env python3
"""Data zvuku z programu a z ROM → `data/zx/sound.json` (M6).

    ./tools/dumpsound.py [--dir data/zx]

- **úseky paměti pro worker** (`RoomRenderer.loadFile`, jako ostatní
  soubory hry):
  - `$A70B`–`$A740`: tabulka efektů `$A741` – 9 efektů po šesti bajtech
    (C, B, E, D, L, H pro `$A76C`)
  - ★ **`$0000`–`$00FF`: 256 bajtů ROM 48K**, které šum `$A8FF` (místnost
    16) čte jako délky pulzů – bez nich by šum nebyl šum originálu. Jediný
    kus ROM v datech (font nese svision)
- `tune` – **úvodní hudba `$F813`** pro `app/zx/titleSound.js`: tabulka
  půlvln `$F896` (54 B) a noty od `$F8CC` po notu délky 0 včetně (trojice
  délka, tón 1, tón 2); `loop` = odkud jde hudba dokola (operand `$F837`)

Hudba ve hře (`$F518`) je v `game.json` – čte ji hlavní smyčka.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

EFFECTS = (0xA70B, 0xA741)
ROM = (0x0000, 0x0100)
TABLE = (0xF896, 0xF8CC)
NOTES = 0xF8CC


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    # operandy: začátek not, návrat na začátek kola, tabulka půlvln
    assert M[0xF813] == 0x21 and M[0xF814] | M[0xF815] << 8 == NOTES
    assert M[0xF837] == 0x21
    loop = M[0xF838] | M[0xF839] << 8
    assert M[0xF843] == 0x11 and M[0xF844] | M[0xF845] << 8 == TABLE[0]
    end = NOTES
    while M[end]:
        assert max(M[end + 1], M[end + 2]) < TABLE[1] - TABLE[0], 'ton mimo tabulku na $%04X' % end
        end += 3
    end += 3
    assert (loop - NOTES) % 3 == 0 and NOTES < loop < end
    S.data_file(os.path.join(args.dir, 'sound.json'),
                'zvuk: tabulka efektu $A741, bajty ROM pro sum $A8FF a uvodni hudba $F813 (tools/dumpsound.py)',
                [(EFFECTS[0], EFFECTS[1], 'tabulka efektů $A741: 9 × (C, B, E, D, L, H)'),
                 (ROM[0], ROM[1], 'ROM 48K: délky pulzů šumu $A8FF')],
                {'tune': {'table': {'address': TABLE[0], 'bytes': S.b64(M[TABLE[0]:TABLE[1]])},
                          'notes': {'address': NOTES, 'loop': loop, 'count': (end - NOTES) // 3 - 1,
                                    'bytes': S.b64(M[NOTES:end])}}})
    print('uvodni hudba: %d not od $%04X, dokola od $%04X; tabulka pulvln %d B'
          % ((end - NOTES) // 3 - 1, NOTES, loop, TABLE[1] - TABLE[0]))


if __name__ == '__main__':
    main()
