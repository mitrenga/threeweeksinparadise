#!/usr/bin/env python3
"""Z programu na kazetě vytáhne obrazovky mimo hru verze ZX → `data/zx/screen.json`.

    ./tools/dumpscreen.py [--dir data/zx]

★ Originál má mimo hru dvě obrazovky (`sources/docs/screen_layout.md` §2–§3)
a obě tiskne **jedna rutina `$A4E9`** – proud znaků a řídicích kódů – přes
vektor `$6C00`, který míří na kreslení znaku 8 × 8 (`$A795`) nebo 16 × 16
fontem ROM (`$A7F1`):

- **úvod** (`$F6A6`, `$F7AF`): mazání, tráva, a 18× nápis, `SPECIAL KEYS`,
  cedule a dvě fáze gorily
- **menu ovládání** (`$BBA5`, `$BAD1`): tabulka 15 proudů kulis a 4 položky

Co v souboru je:

- `clear`, `vectors`, `title`, `menu` – **čísla z operandů instrukcí**
  (adresy proudů, polohy, počty, barvy), čtená s kontrolou operačních kódů
- `operands` – stav, který program drží v operandech instrukcí (vektor
  `$6C01`, základ písma `$E15D`), jak je na kazetě
- `segments` – úseky paměti, které ty rutiny **čtou** (proudy, tabulky,
  grafika znaků, tabulka adres řádků `$A2BD`): rutiny se pustí v simulátoru
  (`tools/simlib.py`) a zapíše se, co četly dřív, než to zapsaly. Bajty
  instrukcí mezi nimi být nesmějí (`simlib.data_file`)

Font ROM (`$3C00`–`$3FFF`, nápisy 16 × 16) v souboru **není** – ROM
v repozitáři není, dodá ho svision (`app/zx/screenComposer.js`).
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L                                                # noqa: E402
import simlib as S                                                 # noqa: E402

MEM = L.memory_image()

START = 0xF6A6          # start programu = úvodní obrazovka
ANIMATION = 0xF7AF      # animace gorily
MENU = 0xBBA5           # menu ovládání
ITEMS = 0xBAD1          # jeho čtyři položky a čekání na klávesu
CHOICE = 0xBB0D         # zápis volby
CLEAR = 0xA4C9          # mazání obrazovky
PRINT = 0xA4E9          # tisk proudu
PRINT_DOUBLE = 0xA612   # tisk proudu znaky 16 × 16
TABLE = 0xA43D          # tisk tabulky proudů
VECTOR = 0x6C00         # JP na kreslení znaku
CLICK = 0xA741          # cvaknutí
DELAY = 0xBC35          # zpoždění
KEY = 0xF7FF            # klávesa přeskočí animaci
FONT = 0xE15D           # základ písma (operand)
ROWS, ROWS_END = 0xA2BD, 0xA43D     # tabulka adres 192 řádků obrazovky


def word(a):
    return MEM[a] | (MEM[a + 1] << 8)


def expect(a, *opcodes):
    got = tuple(MEM[a + i] for i in range(len(opcodes)))
    if got != opcodes:
        raise SystemExit('$%04X: cekam %s, je %s' % (a, ' '.join('%02X' % b for b in opcodes),
                                                      ' '.join('%02X' % b for b in got)))


def call_op(a, target):
    expect(a, 0xCD, target & 0xFF, target >> 8)


def printed(a, routine=PRINT):
    """`LD HL,proud` / `LD DE,poloha` / `CALL routine` na adrese `a`."""
    expect(a, 0x21)
    expect(a + 3, 0x11)
    call_op(a + 6, routine)
    pos = word(a + 4)
    return {'stream': word(a + 1), 'row': pos >> 8, 'col': pos & 0xFF}


def numbers():
    # $A4C9: XOR A / OUT ($FE),A / LD HL,$4000 / LD (HL),$00 / … / LD (HL),$46
    expect(CLEAR, 0xAF, 0xD3, 0xFE, 0x21, 0x00, 0x40, 0x36)
    expect(CLEAR + 20, 0x36)
    clear = {'border': 0, 'bitmap': MEM[CLEAR + 7], 'attribute': MEM[CLEAR + 21]}

    # $A612: PUSH HL / LD HL,$A7F1 / LD ($6C01),HL / POP HL / CALL $A4E9 /
    # LD HL,$A795 / LD ($6C01),HL / RET
    expect(PRINT_DOUBLE, 0xE5, 0x21)
    expect(PRINT_DOUBLE + 4, 0x22, 0x01, 0x6C, 0xE1)
    call_op(PRINT_DOUBLE + 8, PRINT)
    expect(PRINT_DOUBLE + 11, 0x21)
    expect(PRINT_DOUBLE + 14, 0x22, 0x01, 0x6C, 0xC9)
    expect(VECTOR, 0xC3)
    vectors = {'double': word(PRINT_DOUBLE + 2), 'single': word(PRINT_DOUBLE + 12)}
    if word(VECTOR + 1) != vectors['single']:
        raise SystemExit('vektor $6C00 na kazete nemiri na $%04X' % vectors['single'])

    # $F6A6: DI / LD SP,0 / CALL $A4C9 / LD HL,proud / LD DE,poloha /
    # CALL $A4E9 / CALL $F7AF / CALL $F813 / JP $BBA5
    expect(START, 0xF3, 0x31, 0x00, 0x00)
    call_op(START + 4, CLEAR)
    background = printed(START + 7)
    call_op(START + 16, ANIMATION)
    expect(START + 22, 0xC3, MENU & 0xFF, MENU >> 8)

    # $F7AF: LD B,n / PUSH BC / nápis 16 × 16 / SPECIAL KEYS / cedule /
    # gorila A / LD A,zvuk / CALL $A741 / LD BC,zpoždění / CALL $BC35 /
    # CALL $F7FF / gorila B / totéž / POP BC / DJNZ / RET
    a = ANIMATION
    expect(a, 0x06)
    expect(a + 2, 0xC5)
    heading = printed(a + 3, PRINT_DOUBLE)
    keys = printed(a + 12)
    sign = printed(a + 21)
    phases = []
    at = a + 30
    for _ in range(2):
        phase = printed(at)
        expect(at + 9, 0x3E)
        call_op(at + 11, CLICK)
        expect(at + 14, 0x01)
        call_op(at + 17, DELAY)
        call_op(at + 20, KEY)
        phase.update(sound=MEM[at + 10], delay=word(at + 15))
        phases.append(phase)
        at += 23
    expect(at, 0xC1, 0x10, (a + 2 - (at + 3)) & 0xFF, 0xC9)
    title = {'iterations': MEM[a + 1], 'background': background, 'heading': heading,
             'keys': keys, 'sign': sign, 'phases': phases}

    # $BBA5: DI / LD SP,0 / CALL $A4C9 / LD HL,tabulka / LD B,n / CALL $A43D /
    # CALL $BAD1
    expect(MENU, 0xF3, 0x31, 0x00, 0x00)
    call_op(MENU + 4, CLEAR)
    expect(MENU + 7, 0x21)
    expect(MENU + 10, 0x06)
    call_op(MENU + 12, TABLE)
    call_op(MENU + 15, ITEMS)
    # $BAD1: LD HL,$A7F1 / LD ($6C01),HL / LD HL,tabulka / LD B,n /
    # CALL $A43D / LD HL,$A795 / LD ($6C01),HL
    expect(ITEMS, 0x21, vectors['double'] & 0xFF, vectors['double'] >> 8, 0x22, 0x01, 0x6C, 0x21)
    expect(ITEMS + 9, 0x06)
    call_op(ITEMS + 11, TABLE)
    expect(ITEMS + 14, 0x21, vectors['single'] & 0xFF, vectors['single'] >> 8, 0x22, 0x01, 0x6C)
    # volby: BIT 0 → LD HL,barva / LD A,2; BIT 1 → LD HL / LD A,1;
    # BIT 2 → LD HL / XOR A; pak LD ($B958),A / LD A,ostatní / LD (a),A ×3 /
    # LD (HL),zvolená / JP $BAD1
    expect(0xBAF3, 0x21)
    expect(0xBAF6, 0x3E)
    expect(0xBAFE, 0x21)
    expect(0xBB01, 0x3E)
    expect(0xBB09, 0x21)
    expect(0xBB0C, 0xAF)
    expect(CHOICE, 0x32, 0x58, 0xB9, 0x3E)
    expect(CHOICE + 5, 0x32)
    expect(CHOICE + 8, 0x32)
    expect(CHOICE + 11, 0x32)
    expect(CHOICE + 14, 0x36)
    expect(CHOICE + 16, 0xC3, ITEMS & 0xFF, ITEMS >> 8)
    choices = [{'key': '1', 'name': 'sinclair', 'colour': word(0xBAF4), 'control': MEM[0xBAF7]},
               {'key': '2', 'name': 'kempston', 'colour': word(0xBAFF), 'control': MEM[0xBB02]},
               {'key': '3', 'name': 'keyboard', 'colour': word(0xBB0A), 'control': 0}]
    colours = sorted(word(CHOICE + k) for k in (6, 9, 12))
    if colours != sorted(c['colour'] for c in choices):
        raise SystemExit('menu: adresy barev polozek nesedi')
    other, selected = MEM[CHOICE + 4], MEM[CHOICE + 15]
    default = [c['name'] for c in choices if MEM[c['colour']] == selected]
    if len(default) != 1 or any(MEM[c['colour']] not in (other, selected) for c in choices):
        raise SystemExit('menu: vychozi volba na kazete neni jedna')
    menu = {'scenery': {'table': word(MENU + 8), 'entries': MEM[MENU + 11]},
            'items': {'table': word(ITEMS + 7), 'entries': MEM[ITEMS + 10]},
            'choices': choices, 'selected': selected, 'other': other, 'default': default[0]}
    return clear, vectors, title, menu


def reads(title, menu, vectors):
    """Co rutiny obou obrazovek čtou – v simulátoru, po kouscích mezi zvukem
    a zpožděním (ty se netisknou)."""
    sim, mem = S.machine()

    def stream(p, routine=PRINT, c=0):
        S.call(sim, mem, routine, {'HL': p['stream'], 'D': p['row'], 'E': p['col'], 'C': c})

    S.call(sim, mem, CLEAR)
    stream(title['background'])
    stream(title['heading'], PRINT_DOUBLE)
    stream(title['keys'])
    stream(title['sign'])
    for phase in title['phases']:
        stream(phase)
    for choice in menu['choices']:
        for other in menu['choices']:
            mem.poke(other['colour'], menu['other'])
        mem.poke(choice['colour'], menu['selected'])
        S.call(sim, mem, CLEAR)
        S.call(sim, mem, TABLE, {'HL': menu['scenery']['table'], 'B': menu['scenery']['entries'], 'C': 0})
        mem.poke(VECTOR + 1, vectors['double'] & 0xFF)
        mem.poke(VECTOR + 2, vectors['double'] >> 8)
        S.call(sim, mem, TABLE, {'HL': menu['items']['table'], 'B': menu['items']['entries'], 'C': 0})
        mem.poke(VECTOR + 1, vectors['single'] & 0xFF)
        mem.poke(VECTOR + 2, vectors['single'] >> 8)
    return mem


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    os.makedirs(args.dir, exist_ok=True)

    clear, vectors, title, menu = numbers()
    mem = reads(title, menu, vectors)
    data = mem.data_reads()
    rom = sorted(mem.rom_reads)
    if rom and not (0x3C00 <= rom[0] and rom[-1] < 0x4000):
        raise SystemExit('rutiny ctou ROM mimo font: $%04X-$%04X' % (rom[0], rom[-1]))
    # stav v operandech, který rutiny čtou: vektor a základ písma
    operands = [[a, MEM[a]] for a in (VECTOR + 1, VECTOR + 2, FONT, FONT + 1)]
    known = set(a for a, _ in operands)
    code_reads = sorted(a for a in (mem.reads & mem.code()) - known - set(mem.pcs)
                        if not any(p < a <= p + 3 for p in mem.pcs if a - p <= 3))
    # tabulka adres řádků obrazovky celá (192 slov), ne jen 24 čtených
    data = {a for a in data if not ROWS <= a < ROWS_END} | set(range(ROWS, ROWS_END))
    parts = [(a, b, 'grafika znaků a proudy') for a, b in S.segments(data)]
    names = {title['background']['stream']: 'proud trávy', title['heading']['stream']: 'nápis úvodu',
             title['keys']['stream']: 'SPECIAL KEYS', title['sign']['stream']: 'cedule',
             title['phases'][0]['stream']: 'gorila, fáze A', title['phases'][1]['stream']: 'gorila, fáze B',
             menu['scenery']['table']: 'tabulka kulis menu', menu['items']['table']: 'tabulka položek menu',
             ROWS: 'tabulka adres řádků obrazovky'}
    parts = [(a, b, next((names[k] for k in sorted(names) if a <= k < b), what)) for a, b, what in parts]
    S.data_file(os.path.join(args.dir, 'screen.json'),
                'obrazovky originálu mimo hru: čísla z operandů a úseky paměti, které jejich '
                'rutiny čtou (tools/dumpscreen.py)', parts,
                {'clear': clear, 'vectors': vectors, 'title': title, 'menu': menu,
                 'romFont': {'address': rom[0] if rom else None, 'end': rom[-1] + 1 if rom else None},
                 'operands': operands})
    print('uvod: %d opakovani, napis $%04X, gorila $%04X / $%04X; menu: %d kulis, %d polozky, vychozi %s'
          % (title['iterations'], title['heading']['stream'], title['phases'][0]['stream'],
             title['phases'][1]['stream'], menu['scenery']['entries'], menu['items']['entries'],
             menu['default']))
    print('font ROM: cte $%04X-$%04X (v datech neni)' % (rom[0], rom[-1]) if rom else 'font ROM se necte')
    if code_reads:
        print('POZOR: cteni bajtu instrukci mimo zname operandy: %s'
              % ', '.join('$%04X' % a for a in code_reads[:20]))


if __name__ == '__main__':
    main()
