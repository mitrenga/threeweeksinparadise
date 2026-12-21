#!/usr/bin/env python3
"""Data úvodní obrazovky z kazety CPC → `data/cpc/screen.json`.

    ./tools/cpc/tracescreen.py && ./tools/cpc/dumpscreen.py [--dir data/cpc]

★ Originál má mimo hru jednu obrazovku – úvodní (`$305A`): mazání `$5ED3`,
17 proudů kulisy z tabulky `$2EFE` (`$5E90`), `PARADISE` znaky 16 × 16
(`$600F`) a tři řádky textu. Všechno tiskne **jedna rutina `$5F11`** – proud
znaků a řídicích kódů, obdoba `$A4E9` verze ZX – přes vektor `$04E7`, který
míří na znak 8 × 8 (`$6153`) nebo 16 × 16 (`$2DD4`).

Co v souboru je:

- `title` – **čísla z operandů instrukcí** (tabulka kulisy, proudy, polohy,
  barvy, mazání), čtená s kontrolou operačních kódů; `letters` – malá
  znaková sada nápisů (adresa, prázdný znak, první a poslední písmeno) –
  celá abeceda je v úsecích kvůli fontu menu remaku; `mode`, `inks`,
  `border`, `crtc` – režim, 16 per, rámeček a obraz, jak je nastavil zavaděč
  kazety (program je nenastavuje nikdy), čísla barev firmwaru
- `vectors`, `operands` – stav v operandech instrukcí (vektor znaku `$04E8`,
  znaková sada `$617C`), jak je na kazetě
- `segments` – úseky paměti, které tisk **čte** (`build/cpc/screen/reads.json`):
  proudy, tabulka znakových sad `$2B5E`, znaky, tabulka adres 192 řádků
  `$5D10`, masky per `$6199`, font 16 × 16 `$6DFA` – a ★ **znakové sady ve
  skrytých částech videopaměti** (`$D600`, `$F710`, `$FE10`: přišly s blokem
  obrázku). Bajty instrukcí ani viditelná videopaměť mezi nimi být nesmějí
  (`simlib.data_file`)
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

L = S.L
MEM = L.memory_image()

TITLE = 0x305A          # úvodní obrazovka
CLEAR = 0x5ED3          # mazání obrazovky
TABLE = 0x5E90          # tisk tabulky proudů
PRINT = 0x5F11          # tisk proudu
PRINT_DOUBLE = 0x600F   # tisk proudu znaky 16 × 16
TEXTS = 0x2F86          # nápisy úvodní obrazovky
VECTOR = 0x04E7         # JP na kreslení znaku
CHAR, CHAR_DOUBLE = 0x6153, 0x2DD4
FONT = 0x617C           # znaková sada (operand `LD HL,nn`)
FONTS = (0x2B5E, 59)    # tabulka znakových sad pro kód `$FB n`
LINES = (0x5D10, 192)   # tabulka adres řádků obrazu
MASKS = (0x6199, 16)    # masky per režimu 0
BIG_FONT = 0x6DFA       # font 16 × 16: 8 B na znak


def word(a):
    return MEM[a] | (MEM[a + 1] << 8)


def expect(a, *pattern):
    return L._expect(MEM, a, list(pattern), '$%04X' % a)


def numbers():
    # $305A: DI / LD SP / CALL $5ED3 / LD HL,$5F11 / LD ($5E9B),HL /
    # LD HL,tabulka / LD B,n / LD C,barva / CALL $5E90 / … / CALL $2F86
    expect(TITLE, 0xF3, 0x31, 0x38, 0x00, 0xCD, CLEAR & 255, CLEAR >> 8,
           0x21, PRINT & 255, PRINT >> 8, 0x22, 0x9B, 0x5E)
    t0, t1, n, c = expect(TITLE + 13, 0x21, None, None, 0x06, None, 0x0E, None, 0xCD, TABLE & 255, TABLE >> 8)
    # … / LD HL,$6DAB / LD ($5E9B),HL / CALL $2F86: tisk tabulek zpátky do bufferu hry
    g0, g1 = expect(TITLE + 23, 0x21, None, None, 0x22, 0x9B, 0x5E)
    expect(TITLE + 29, 0xCD, TEXTS & 255, TEXTS >> 8)
    # $5E90: CALL nn s operandem na $5E9B – rutina, kterou se proudy tisknou
    expect(TABLE + 10, 0xCD, None, None)
    # $5ED3: CALL $2FAE / tři ukazatele / LD IX,tabulka / LD C,řádků / XOR A /
    # … / LD B,bajtů
    expect(CLEAR, 0xCD, 0xAE, 0x2F)
    pointers = []
    for k in range(3):
        v0, v1, a0, a1 = expect(CLEAR + 3 + 6 * k, 0x21, None, None, 0x22, None, None)
        pointers.append([a0 | a1 << 8, v0 | v1 << 8])
    i0, i1, lines = expect(CLEAR + 21, 0xDD, 0x21, None, None, 0x0E, None, 0xAF)
    width = expect(CLEAR + 38, 0x06, None, 0x77)[0]
    if (i0 | i1 << 8, lines) != LINES:
        raise SystemExit('mazání nejde přes tabulku řádků $%04X' % LINES[0])
    # $2F86: LD DE / LD HL / LD C / CALL $600F / LD HL,$6153 / LD ($04E8),HL /
    # LD DE / LD HL / LD C / CALL $5F11
    e1, d1, s0, s1, c1 = expect(TEXTS, 0x11, None, None, 0x21, None, None, 0x0E, None,
                                0xCD, PRINT_DOUBLE & 255, PRINT_DOUBLE >> 8)
    expect(TEXTS + 11, 0x21, CHAR & 255, CHAR >> 8, 0x22, 0xE8, 0x04)
    e2, d2, r0, r1, c2 = expect(TEXTS + 17, 0x11, None, None, 0x21, None, None, 0x0E, None,
                                0xCD, PRINT & 255, PRINT >> 8)
    # $600F: PUSH HL / LD HL,$2DD4 / LD ($04E8),HL / POP HL / CALL $5F11 /
    # LD HL,$6153 / LD ($04E8),HL / RET
    expect(PRINT_DOUBLE, 0xE5, 0x21, CHAR_DOUBLE & 255, CHAR_DOUBLE >> 8, 0x22, 0xE8, 0x04, 0xE1,
           0xCD, PRINT & 255, PRINT >> 8, 0x21, CHAR & 255, CHAR >> 8, 0x22, 0xE8, 0x04, 0xC9)
    expect(VECTOR, 0xC3, CHAR & 255, CHAR >> 8)
    # znak 8 × 8: LD HL,maska / … / LD HL,sada; znak 16 × 16: LD DE,řádky /
    # … / LD DE,font / … / LD HL,masky
    expect(CHAR + 8, 0x21, MASKS[0] & 255, MASKS[0] >> 8)
    expect(FONT - 1, 0x21)
    expect(CHAR_DOUBLE + 0x19, 0x11, LINES[0] & 255, LINES[0] >> 8)
    expect(CHAR_DOUBLE + 0x26, 0x11, BIG_FONT & 255, BIG_FONT >> 8)
    expect(CHAR_DOUBLE + 0x2D, 0x21, MASKS[0] & 255, MASKS[0] >> 8)
    # kód `$FB n`: LD DE,tabulka sad
    expect(0x5F34, 0x11, FONTS[0] & 255, FONTS[0] >> 8)
    return {'clear': {'lines': lines, 'bytes': width, 'pointers': pointers},
            # operand `CALL nn` v `$5E90`: čím se proudy tabulky tisknou
            'printer': {'operand': TABLE + 11, 'title': PRINT, 'game': g0 | g1 << 8},
            'scenery': {'table': t0 | t1 << 8, 'entries': n, 'colour': c},
            'heading': {'stream': s0 | s1 << 8, 'row': d1, 'col': e1, 'colour': c1},
            'text': {'stream': r0 | r1 << 8, 'row': d2, 'col': e2, 'colour': c2}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    reads = set(json.load(open(os.path.join(L.BUILD, 'screen', 'reads.json')))['title'])
    shots = json.load(open(os.path.join(L.BUILD, 'screen', 'screens.json')))
    title = numbers()

    # obraz, jak ho nastavil zavaděč kazety – z jeho operandů, proti stroji
    q = L.loader_params()
    f = cpcemu.HARDWARE_TO_FIRMWARE
    shown = {'mode': q['screenMode0Rmr'] & 3, 'inks': [f[i] for i in q['screenMode0Inks']],
             'border': f[q['screenMode0Border'] & 31],
             'crtc': {'columns': q['screenMode0Crtc'][1], 'hsync': q['screenMode0Crtc'][2],
                      'rows': q['screenMode0Crtc'][6], 'vsync': 30}}
    for key in ('mode', 'inks', 'border', 'crtc'):
        if shots['title'][key] != shown[key]:
            raise SystemExit('obraz zavaděče (%s) nesedí se strojem: %r × %r' % (key, shown[key], shots['title'][key]))
    title.update(shown)

    # celé tabulky místo čtených kousků
    whole = [(LINES[0], LINES[0] + 2 * LINES[1], 'adresy 192 řádků obrazu'),
             (MASKS[0], MASKS[0] + MASKS[1], 'masky 16 per režimu 0'),
             (FONTS[0], FONTS[0] + 2 * FONTS[1], 'tabulka znakových sad kódu $FB')]
    # ? všechna písmena malé sady nápisů (`$FB n` na začátku proudu textu): úvodní
    # obrazovka z ní čte 13 písmen, remake z ní dělá font menu (GameApp.letterFont)
    stream = title['text']['stream']
    if MEM[stream] != 0xFB:
        raise SystemExit('proud textu $%04X nezačíná volbou znakové sady' % stream)
    letters = word(FONTS[0] + ((MEM[stream + 1] << 1) & 0xFF))
    # ★ sada končí písmenem Y: na místě Z už leží tabulka adres řádků `$5D10`
    if letters + 0x5A * 16 != LINES[0]:
        raise SystemExit('malá znaková sada nekončí před tabulkou řádků')
    title['letters'] = {'set': letters, 'blank': 0x40, 'first': 0x41, 'last': 0x59}
    whole.append((letters + 0x40 * 16, letters + 0x5A * 16, 'malá znaková sada: prázdný znak a písmena A–Y'))
    for lo, hi, what in whole:
        reads -= set(range(lo, hi))
    for y in range(LINES[1]):
        if word(LINES[0] + 2 * y) != 0xC000 + (y >> 3) * 64 + (y & 7) * 0x800:
            raise SystemExit('tabulka řádků: řádek %d nesedí na vzorec' % y)
    operands = [[a, MEM[a]] for a in (VECTOR + 1, VECTOR + 2, FONT, FONT + 1, TABLE + 11, TABLE + 12)]
    reads -= {a for a, v in operands}
    names = {title['scenery']['table']: 'tabulka kulisy a proudy nápisů'}
    parts = list(whole)
    for lo, hi in S.segments(reads):
        if lo >= S.SCREEN:
            what = 'znaková sada ve skryté části videopaměti'
        elif lo >= BIG_FONT:
            what = 'font 16 × 16: znaky nápisu'
        else:
            what = next((names[k] for k in names if lo <= k < hi), 'proudy kulisy a znaky')
        parts.append((lo, hi, what))
    S.data_file(os.path.join(args.dir, 'screen.json'),
                'Three Weeks in Paradise (CPC): úvodní obrazovka – čísla z operandů a úseky paměti, '
                'které její tisk čte (tools/cpc/dumpscreen.py)',
                parts, {'title': title, 'vectors': {'single': CHAR, 'double': CHAR_DOUBLE},
                        'operands': operands})
    hid = sum(hi - lo for lo, hi, what in parts if lo >= S.SCREEN)
    print('kulisa: %d proudů z $%04X; nápis $%04X, text $%04X; ze skryté videopaměti %d B'
          % (title['scenery']['entries'], title['scenery']['table'], title['heading']['stream'],
             title['text']['stream'], hid))


if __name__ == '__main__':
    main()
