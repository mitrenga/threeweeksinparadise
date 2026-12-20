"""Kazeta varianty ZX 128K – jediné místo, které říká, co na ní je.

Remake je verze 48K; z varianty 128K si bere **jen úvodní hudbu AY**
(operátor 2026-12-20: hraje při `COLOURS: TRUE`, hudba 48K při `COLOURS:
ORIGINAL`). Místnosti a předměty navíc tahle knihovna neřeší.

Kazeta `Three Weeks In Paradise - 128k.tzx`:

1. BASIC `PARADISE!` (163 B) – `LOAD "WAIT!" CODE`, `RANDOMIZE USR 33559`
2. `WAIT!` – 310 B na `$830B`: stránkování `$830B` (port `$7FFD`, bit 4
   vždy = ROM 1), zavaděč `$8317` a čtecí rutina `$8392`
3. šest turbo bloků bez hlaviček; kam jdou, říkají operandy zavaděče
   (`LD IX`, `LD DE`, stránka v A před `CALL $830B`): každý má `DE` + 1
   bajtů – poslední je součet předchozích (`$8382`)

   - `$4000`, `$1B00` B – úvodní obrázek
   - `$6B00`, `$E040` B se stránkou 0 – program; ★ **blok jde přes konec
     paměti**: `$6B00`–`$FFFF`, pak `$0000`–`$3FFF` (ROM – nezapíše se)
     a `$4000`–`$4B3F` (přes úvodní obrázek). Součet zavaděč počítá
     z paměti, tedy i z ROM: sedí na ROM 1 původního stroje 128K
     (`128-1.rom` SkoolKitu)
   - stránky 1, 3, 4, 6 na `$C000` (`$155F`, `$0D87`, `$0561`, `$3129` B)

   start `JP $6C00`

★ Program není zamíchaný. Přehrávač úvodní hudby je ve stránce 0
(`$C0E8`–`$C43F`), která je při něm nahoře.
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L                                                # noqa: E402

TAPE = os.path.join(L.TAPES, 'Three Weeks In Paradise - 128k.tzx')
LOADER = 0x830B             # blok `WAIT!`
PAGING = 0x830B
READER = 0x8372             # čtení bloku se součtem
ENTRY = 0x6C00
CLOCK = 3546900             # Z80 stroje 128K, Hz; AY má polovinu


def tape_blocks(path=TAPE):
    """Datové bloky kazety v pořadí: bajty bez příznaku a parity."""
    return [bytes(b['raw'])[1:-1] for b in L.tzx_all_blocks(path) if b['id'] in (0x10, 0x11)]


def loader(path=TAPE):
    """Blok `WAIT!` a co z něj plyne: [(adresa, délka, stránka)] šesti bloků."""
    blocks = tape_blocks(path)
    header, code = blocks[2], blocks[3]
    assert header[0] == 3 and header[1:11] == b'WAIT!     '
    assert header[13] | header[14] << 8 == LOADER and len(code) == 310
    plan, page, ix = [], 0, None
    i = 0x8317 - LOADER
    while True:
        op = code[i]
        if op == 0xF3:                              # DI
            i += 1
        elif op == 0x31:                            # LD SP,nn
            i += 3
        elif op == 0xAF:                            # XOR A
            page, i = 0, i + 1
        elif op == 0x3E:                            # LD A,n
            page, i = code[i + 1], i + 2
        elif op == 0xCD:                            # CALL
            target = code[i + 1] | code[i + 2] << 8
            if target == READER:
                plan.append((ix, de, page))
            else:
                assert target == PAGING
            i += 3
        elif op == 0xDD and code[i + 1] == 0x21:    # LD IX,nn
            ix, i = code[i + 2] | code[i + 3] << 8, i + 4
        elif op == 0x11:                            # LD DE,nn
            de, i = code[i + 1] | code[i + 2] << 8, i + 3
        elif op == 0xC3:                            # JP start
            assert code[i + 1] | code[i + 2] << 8 == ENTRY
            break
        else:
            raise AssertionError('zavadec: necekana instrukce $%02X na $%04X' % (op, LOADER + i))
    assert len(plan) == 6
    return code, plan


def rom1():
    """ROM 1 původního stroje 128K (BASIC 48) – zavaděč ji má zapnutou."""
    return open(os.path.join(L.SKOOLKIT, 'skoolkit', 'resources', '128-1.rom'), 'rb').read()


def pages(path=TAPE, check=True):
    """Osm stránek RAM po nahrání kazety (před `JP $6C00`).

    S `check` ověří součet každého bloku tak, jak ho počítá zavaděč."""
    code, plan = loader(path)
    data = tape_blocks(path)[4:]
    ram = [bytearray(0x4000) for _ in range(8)]
    rom = rom1()

    def place(address, top):
        slot = address >> 14
        return None if slot == 0 else (ram[(5, 2, top)[slot - 1]], address & 0x3FFF)

    def peek(address, top):
        where = place(address, top)
        return rom[address] if where is None else where[0][where[1]]

    # zavaděč sám leží v paměti, kam program teprve přijde
    for k, v in enumerate(code):
        ram[2][LOADER - 0x8000 + k] = v
    for (address, length, page), block in zip(plan, data):
        assert len(block) == length + 1, 'blok na $%04X: %d B, zavadec ceka %d' % (address, len(block), length + 1)
        for k, v in enumerate(block):
            where = place((address + k) & 0xFFFF, page)
            if where is not None:
                where[0][where[1]] = v
        if check:
            total = sum(peek((address + k) & 0xFFFF, page) for k in range(length)) & 0xFF
            stored = peek((address + length) & 0xFFFF, page)
            assert total == stored, 'blok na $%04X: soucet $%02X, na kazete $%02X' % (address, total, stored)
    return ram


def memory_image(path=TAPE, top=0):
    """64K: ROM 1, stránky 5 a 2 a nahoře stránka `top`."""
    ram = pages(path)
    return bytearray(rom1()) + ram[5] + ram[2] + ram[top]


def layout(path=TAPE):
    return [{'address': a, 'length': n, 'page': p} for a, n, p in loader(path)[1]]


if __name__ == '__main__':
    for row in layout():
        print('$%04X  %5d B  stranka %d' % (row['address'], row['length'], row['page']))
    pages()
    print('soucty vsech sesti bloku sedi (druhy pres ROM 1 stroje 128K)')
