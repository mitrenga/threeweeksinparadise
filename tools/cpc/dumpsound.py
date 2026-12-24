#!/usr/bin/env python3
"""Data přehrávače hudby z programu CPC → `data/cpc/sound.json` (CPC-M6).

    ./tools/cpc/dumpsound.py [--dir data/cpc]

Co potřebuje `app/cpc/titleTune.js` (hlavní vlákno: hudba titulky a ukázka
dialogu SOUNDS) – úseky paměti jako ostatní soubory hry:

- `$01AC`–`$01BB`: **paměť přehrávače `$01F4`** – ukazatele tří hlasů,
  zbývající kroky not, konec, ★ počitadla doznívání `$01B6`–`$01B8` a
  hlasitosti `$01B9`–`$01BB`, která start přehrávače nenuluje (na kazetě
  2, 4, 6 a `$0F`, `$0F`, `$0F`)
- `$0332`–`$0393`: periody not od `$17` (49 slov)
- `$0394`–`$03A2`: sedm not znělky vyřešené části
- `$03A3`–`$04D5`: tři hlasy hudby titulky (`$03A3`, `$040C`, `$0479`),
  dvojice délka v krocích a nota, `$FF` na konci

`tune` nese adresy hlasů z operandů startu přehrávače `$01D2`, `$01D8`,
`$01DE` a ze znělky `$6202` – nástroj jimi hlídá konstanty převodu.

Zvuky hry (`$30D7`, `$61AB`) data nemají – jsou to zápisy z kódu; worker
má znělku v `game.json` (čte ji hlavní smyčka).
"""
import argparse, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

PLAYER = (0x01AC, 0x01BC)
PERIODS = (0x0332, 0x0394)
JINGLE = 0x0394
END = 0x04D6


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'cpc'))
    args = ap.parse_args()
    M = S.L.memory_image()
    word = lambda a: M[a] | M[a + 1] << 8
    # operandy `LD HL,nn` startu přehrávače a znělky
    assert M[0x01D2] == 0x21 and M[0x01D8] == 0x21 and M[0x01DE] == 0x21 and M[0x6202] == 0x21
    voices = [word(0x01D3), word(0x01D9), word(0x01DF)]
    assert word(0x6203) == JINGLE and M[0x0249] == 0x21 and word(0x024A) == PERIODS[0]
    ends = []
    for start in [JINGLE] + sorted(voices):
        a = start
        while M[a] != 0xFF:
            assert 0x17 <= M[a + 1] and PERIODS[0] + 2 * (M[a + 1] - 0x17) < PERIODS[1], 'nota mimo tabulku na $%04X' % a
            a += 2
        ends.append(a + 1)
    assert ends[0] == min(voices) and ends[-1] == END, [hex(e) for e in ends]
    # hlasy z operandů originálu jsou konstanty přehrávače aplikace
    text = open(os.path.join(S.L.ROOT, 'app', 'cpc', 'titleTune.js')).read()
    for name, want in (('TITLE_VOICES', voices), ('JINGLE_VOICES', [JINGLE] * 3)):
        got = re.search(r'TitleTune\.%s = \[([^\]]*)\];' % name, text)
        if not got or [int(v, 16) for v in got.group(1).split(',')] != want:
            raise SystemExit('TitleTune.%s nejsou hlasy z operandů originálu: %s'
                             % (name, ', '.join('0x%04X' % v for v in want)))
    parts = [(PLAYER[0], PLAYER[1], 'playerMemory'),       # paměť přehrávače $01F4: ukazatele hlasů, kroky, počitadla doznívání, hlasitosti
             (PERIODS[0], PERIODS[1], 'notePeriods'),      # periody not od $17
             (JINGLE, voices[0], 'jingleNotes'),           # znělka vyřešené části $61F5: 7 not
             (min(voices), END, 'tuneVoices')]             # hudba titulky: tři hlasy
    # úseky klade do paměti přehrávač titulky (`TitleTune.MEMORY`) i worker hry (`RoomRenderer.MEMORY`)
    S.MEMORY.check([(key, start) for start, _, key in parts])
    S.data_file(os.path.join(args.dir, 'sound.json'), parts, table=S.TUNE_MEMORY)
    for voice in voices:
        a, steps, notes = voice, 0, 0
        while M[a] != 0xFF:
            steps += M[a]
            notes += 1
            a += 2
        print('hlas $%04X: %d not, %d kroku' % (voice, notes, steps))


if __name__ == '__main__':
    main()
