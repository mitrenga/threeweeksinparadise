#!/usr/bin/env python3
"""Společné čtení kazety a obrazu paměti hry Three Weeks in Paradise (ZX 48K).

Jedno místo, kde je napsané, co je na kazetě, jak se z ní skládá obraz paměti
a kde v paměti co leží. Nástroje `dump*`, `trace*` a `match*` to berou odsud,
aby se ta znalost nemusela opakovat (a rozcházet).

Kazetu a zavaděč popisuje `sources/docs/tape_layout.md`, původ souborů
`sources/docs/provenance.md`, mapu paměti `sources/docs/disasm_notes.md`.

Čtení TZX je převzaté z `pyjamarama/tools/pyjlib.py` (ten z `penetrator`,
`f.i.r.e.`, `bobbybearing` a `thunderbirds`) a rozšířené o čtení TAP; je to
šestý konzument téhož kódu, takže patří do `svision/tools/retro/` (R-008) –
přesun je bod pro operátora (`CHAT.md`), knihovna se teď commituje naráz.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAPES = os.path.join(ROOT, 'sources', 'tape')
# ★ předloha (návrh, potvrdí operátor): vydání Mikro-Gen 48K
TAPE = os.path.join(TAPES, 'Three Weeks In Paradise - 48k.tzx')
# ★ druhý převod téže kazety (TAP – jen bajty, bez časování): týž blok programu
TAPE_TAP = os.path.join(TAPES, 'Three Weeks In Paradise.tap')
# ★ vydání Erbe (Španělsko) – týž program, jiné texty; není svědek předlohy
TAPE_ERBE = os.path.join(TAPES, 'Three Weeks In Paradise (Erbe).tzx')
TAPE_ERBE_LEYENDA = os.path.join(TAPES, 'Three Weeks In Paradise (Erbe - Serie Leyenda).tzx')
# ★ nahrávka partie (SPIN 0.5), vložený snapshot Z80
RZX = os.path.join(ROOT, 'sources', 'rzx', 'threeweeks48k.rzx')
BUILD = os.path.join(ROOT, 'build')
# snapshoty z kazety (tools/mksnapshot.sh)
SNAPSHOT_LOADED = os.path.join(BUILD, 'threeweeks-loaded.z80')   # PC = ENTRY_LOADED
SNAPSHOT = os.path.join(BUILD, 'threeweeks.z80')                 # PC = ENTRY


def _skoolkit():
    """SkoolKit vendorovaný ve svision (R-008), přes symlink `app/svision`,
    nebo ze sdíleného checkoutu vedle."""
    for base in (os.path.join(ROOT, 'app', 'svision'),
                 os.path.join(ROOT, '..', 'svision')):
        p = os.path.join(base, 'sources', 'skoolkit')
        if os.path.isdir(p):
            return os.path.normpath(p)
    raise FileNotFoundError('SkoolKit ve svision/sources/skoolkit neni '
                            '(stahne ho svision/tools/retro/fetchsources.py)')


SKOOLKIT = _skoolkit()
# the shared offline tools of svision (scr2png, pngread …)
RETRO = os.path.normpath(os.path.join(SKOOLKIT, '..', '..', 'tools', 'retro'))
TAP2SNA = os.path.join(SKOOLKIT, 'skoolkit-10.1.data', 'scripts', 'tap2sna.py')

# --- kazeta -----------------------------------------------------------------

TYPES = {0: 'Program', 1: 'Number array', 2: 'Character array', 3: 'Bytes'}

ARCHIVE_INFO = {0x00: 'title', 0x01: 'publisher', 0x02: 'author', 0x03: 'year',
                0x04: 'language', 0x05: 'type', 0x06: 'price',
                0x07: 'loader', 0x08: 'origin', 0xFF: 'comment'}


def tzx_all_blocks(path=TAPE):
    """TZX → seznam **všech** bloků, i těch bez dat (archivní info, tóny,
    smyčky). Datové bloky (`$10`, `$11`, `$14`) mají `raw` = bajty na pásce
    včetně příznaku a parity."""
    raw = open(path, 'rb').read()
    if raw[:8] != b'ZXTape!\x1a':
        raise ValueError('%s neni TZX' % path)
    w = lambda k: raw[k] | (raw[k + 1] << 8)   # noqa: E731
    out, i = [], 10
    while i < len(raw):
        bid = raw[i]
        offset = i
        i += 1
        blk = {'id': bid, 'offset': offset}
        if bid == 0x32:
            length = w(i)
            body = raw[i + 2:i + 2 + length]
            info, k = {}, 1
            for _ in range(body[0]):
                tid, n = body[k], body[k + 1]
                info[ARCHIVE_INFO.get(tid, '%02X' % tid)] = body[k + 2:k + 2 + n].decode('latin1')
                k += 2 + n
            blk['info'] = info
            i += 2 + length
        elif bid in (0x30, 0x21):
            length = raw[i]
            blk['text'] = raw[i + 1:i + 1 + length].decode('latin1')
            i += 1 + length
        elif bid == 0x12:
            blk.update(pulse=w(i), count=w(i + 2))
            i += 4
        elif bid == 0x13:
            n = raw[i]
            blk['pulses'] = [w(i + 1 + 2 * k) for k in range(n)]
            i += 1 + 2 * n
        elif bid == 0x20:
            blk['pause'] = w(i)
            i += 2
        elif bid == 0x24:
            blk['count'] = w(i)
            i += 2
        elif bid in (0x22, 0x25):
            pass
        elif bid in (0x10, 0x11, 0x14):
            timing = None
            if bid == 0x10:
                pause, length = w(i), w(i + 2)
                i += 4
            elif bid == 0x11:
                timing = {'pilot': w(i), 'sync1': w(i + 2), 'sync2': w(i + 4),
                          'zero': w(i + 6), 'one': w(i + 8), 'pilotPulses': w(i + 10),
                          'lastBits': raw[i + 12]}
                pause = w(i + 13)
                length = raw[i + 15] | (raw[i + 16] << 8) | (raw[i + 17] << 16)
                i += 18
            else:
                timing = {'zero': w(i), 'one': w(i + 2), 'lastBits': raw[i + 4]}
                pause = w(i + 5)
                length = raw[i + 7] | (raw[i + 8] << 8) | (raw[i + 9] << 16)
                i += 10
            data = raw[i:i + length]
            i += length
            acc = 0
            for b in data[:-1]:
                acc ^= b
            flag, body = data[0], data[1:-1]
            header = None
            if flag == 0 and len(body) == 17:
                header = {
                    'type': body[0],
                    'typeName': TYPES.get(body[0], str(body[0])),
                    'name': body[1:11].decode('latin1'),
                    'length': body[11] | (body[12] << 8),
                    'param1': body[13] | (body[14] << 8),
                    'param2': body[15] | (body[16] << 8),
                }
            blk.update(flag=flag, data=body, raw=data, checksum=data[-1],
                       ok=acc == data[-1], header=header, pause=pause, timing=timing)
        else:
            # schválně spadne: blok, který se tiše přeskočí, je ztracený blok
            raise NotImplementedError('blok ID $%02X na offsetu %d' % (bid, offset))
        out.append(blk)
    return out


def tzx_blocks(path=TAPE):
    """Jen bloky s daty (`$10`, `$11`), v pořadí na kazetě."""
    return [b for b in tzx_all_blocks(path) if b['id'] in (0x10, 0x11)]


def tap_blocks(path=TAPE_TAP):
    """TAP → bloky ve tvaru `tzx_blocks()` (bez časování: TAP nese jen bajty)."""
    raw = open(path, 'rb').read()
    out, i = [], 0
    while i < len(raw):
        length = raw[i] | (raw[i + 1] << 8)
        data = raw[i + 2:i + 2 + length]
        assert len(data) == length, 'useknuty TAP'
        i += 2 + length
        acc = 0
        for b in data[:-1]:
            acc ^= b
        flag, body = data[0], data[1:-1]
        header = None
        if flag == 0 and len(body) == 17:
            header = {'type': body[0], 'typeName': TYPES.get(body[0], str(body[0])),
                      'name': body[1:11].decode('latin1'),
                      'length': body[11] | (body[12] << 8),
                      'param1': body[13] | (body[14] << 8),
                      'param2': body[15] | (body[16] << 8)}
        out.append({'id': 0x10, 'flag': flag, 'data': body, 'raw': data,
                    'checksum': data[-1], 'ok': acc == data[-1], 'header': header,
                    'pause': None, 'timing': None})
    return out


def tape_blocks(path=TAPE):
    """Bloky s daty kazety TZX i TAP, v pořadí na kazetě."""
    if path.lower().endswith('.tap'):
        return tap_blocks(path)
    return [b for b in tzx_all_blocks(path) if b['id'] in (0x10, 0x11)]


# ★ Kazeta 48K má tři datové bloky: hlavička a tělo BASICu `PARADISE! `
# (standardní, ROM) a **jeden** turbo blok bez hlavičky – videopaměť
# i program naráz. Vydání Erbe má před nimi program `LOGO ERBE`, proto se
# BASIC hledá podle jména.
BASIC_NAME = 'PARADISE! '

PROG = 23755            # začátek programu v BASICu (bez mikrodrivu)
FRAME_T = 69888
INT_T = 32


def _basic_index(blocks):
    for i, b in enumerate(blocks):
        if b['header'] and b['header']['type'] == 0 and b['header']['name'] == BASIC_NAME:
            return i
    raise ValueError('program %r na kazete neni' % BASIC_NAME)


def basic_header(path=TAPE):
    blocks = tape_blocks(path)
    return blocks[_basic_index(blocks)]['header']


def basic_block(path=TAPE):
    """★ Program `PARADISE!` tak, jak ho ROM nahraje na PROG (i s oblastí
    proměnných, ve které je strojový kód zavaděče)."""
    blocks = tape_blocks(path)
    i = _basic_index(blocks)
    h = blocks[i]['header']
    assert len(blocks[i + 1]['data']) == h['length']
    return blocks[i + 1]['data']


def code_block(path=TAPE):
    """Blok za BASICem tak, jak je na pásce (příznak, data, co je za nimi)."""
    blocks = tape_blocks(path)
    return blocks[_basic_index(blocks) + 2]


def basic_lines(prog, end):
    """[(číslo řádku, adresa, tělo bez čísla, délky a koncového ENTER,
    délka zapsaná v řádku)] – jen do offsetu `end` (začátek proměnných,
    `param2` hlavičky). Řádky se hledají po koncovém ENTER."""
    out, i = [], 0
    while i + 4 <= end:
        num = (prog[i] << 8) | prog[i + 1]
        length = prog[i + 2] | (prog[i + 3] << 8)
        k = i + 4
        while k < end and prog[k] != 0x0D:
            k += 6 if prog[k] == 0x0E else 1
        out.append((num, PROG + i, prog[i + 4:k], length))
        i = k + 1
    return out


# --- zavaděč (strojový kód v proměnných BASICu) -------------------------------
#
# ★ `RANDOMIZE USR (PEEK 23627+256*PEEK 23628+6)` = VARS+6:
#
#     DI : LD SP,$0000
#     LD HL,(VARS) : LD DE,$001C : ADD HL,DE      ; zbytek kódu = VARS+$1C
#     LD DE,$FE46 : LD BC,$00C4 : LDIR : JP $FE46 ; přesun na $FE46
#   $FE46:
#     LD IX,$4000 : LD DE,$BF23                   ; jeden blok přes celou RAM
#     … čtení pásky (kopie LD-BYTES z ROM s jinými konstantami a barvami) …
#     LD HL,$4000 : LD BC,$BF22 : součet bajtů = poslední bajt, jinak JP $0000
#   $FF0A:                                        ; první adresa za zavaděčem
#     = vstup do programu **z bloku** (blok přepíše i běžící zavaděč –
#       týmiž bajty)
#
# Čísla se čtou z operandů (s kontrolou operačních kódů), neopisují se.

LOADER_VARS_OFFSET = 6          # ★ `+6` v řádku BASICu
LOADER_BODY_OFFSET = 0x1C       # ★ `LD DE,$001C`


def _word(mem, a):
    return mem[a] | (mem[a + 1] << 8)


def _expect(mem, a, opcodes, what):
    got = bytes(mem[a:a + len(opcodes)])
    if got != bytes(opcodes):
        raise ValueError('%s: na $%04X je %s, cekam %s' % (what, a, got.hex(), bytes(opcodes).hex()))


# ★ Soubor TAP má zavaděč **záplatovaný** (45 bajtů): TAP neumí turbo blok,
# takže čtení pásky je nahrazené voláním LD-BYTES v ROM (`CALL $0562`) po
# přesunu 40 B na `$FF28`. Blok programu je bajt po bajtu týž a na místě
# zavaděče nese zavaděč původní – parametry se pro TAP berou z předlohy.
PATCHED_LOADER = (TAPE_TAP,)


def loader(path=TAPE):
    """Parametry zavaděče z jeho kódu: kam se přesouvá, co a kam nahrává,
    kde pokračuje."""
    if path in PATCHED_LOADER:
        path = TAPE
    prog = basic_block(path)
    vars_ = basic_header(path)['param2']
    c = vars_ + LOADER_VARS_OFFSET
    _expect(prog, c, [0xF3, 0x31, 0x00, 0x00, 0x2A, 0x4B, 0x5C, 0x11], 'zavadec: uvod')
    assert _word(prog, c + 8) == LOADER_BODY_OFFSET
    _expect(prog, c + 10, [0x19, 0x11], 'zavadec: presun')
    dest = _word(prog, c + 12)
    _expect(prog, c + 14, [0x01], 'zavadec: presun')
    size = _word(prog, c + 15)
    _expect(prog, c + 17, [0xED, 0xB0, 0xC3], 'zavadec: presun')
    assert _word(prog, c + 20) == dest
    b = vars_ + LOADER_BODY_OFFSET
    body = prog[b:b + size]
    assert len(body) == size, 'zavadec presahuje blok BASICu'
    _expect(body, 0, [0xDD, 0x21], 'zavadec: LD IX')
    _expect(body, 4, [0x11], 'zavadec: LD DE')
    addr, length = _word(body, 2), _word(body, 5)
    # konec: LD HL,addr : LD BC,length-1 : LD A,0 : ADD A,(HL) : LD E,A :
    # INC HL : DEC BC : LD A,B : OR C : LD A,E : JR NZ,-9 : CP (HL) : JP NZ,0
    k = size - 21
    _expect(body, k, [0x21], 'zavadec: soucet')
    _expect(body, k + 3, [0x01], 'zavadec: soucet')
    _expect(body, k + 6, [0x3E, 0x00, 0x86, 0x5F, 0x23, 0x0B, 0x78, 0xB1, 0x7B, 0x20, 0xF7,
                          0xBE, 0xC2, 0x00, 0x00], 'zavadec: soucet')
    assert _word(body, k + 1) == addr and _word(body, k + 4) == length - 1
    return {'usr': PROG + c, 'address': dest, 'size': size, 'code': bytes(body),
            'block': {'address': addr, 'length': length}, 'entry': dest + size}


def turbo_block(path=TAPE):
    """★ (adresa, data) turbo bloku tak, jak ho zavaděč uloží: příznak se
    načte a zahodí (zavaděč ho nekontroluje), `length` bajtů jde do paměti;
    bajt parity pásky už zavaděč nečte. Poslední uložený bajt je součet
    všech předchozích."""
    spec = loader(path)['block']
    raw = code_block(path)['raw']
    assert len(raw) >= spec['length'] + 1, (len(raw), spec)
    data = raw[1:1 + spec['length']]
    assert sum(data[:-1]) & 0xFF == data[-1], 'soucet bloku nesedi'
    return spec['address'], data


# --- rozpletení programu ------------------------------------------------------
#
# ★ Program na pásce je zamíchaný ve dvou vrstvách; rozplétá se sám:
#
#   entry ($FF0A, v bloku):
#       LD DE,a : LD HL,s
#       LD A,(DE) : XOR (HL) : RES 4,H : XOR (HL) : SET 4,H : LD (DE),A
#       DEC HL : INC DE : LD A,E : CP e : JR NZ,-15 : JP stage2
#     = e - lo(a) bajtů od `a` se XORuje **dvěma bajty úvodního obrázku**
#       (s a s-$1000, obrázkem se jde pozpátku)
#   stage2 (v právě rozpleteném úseku):  CALL dec : <zamíchané>
#   dec:  LD BC,n : LD HL,stage2+3 : XOR A : LD R,A
#         LD A,R : XOR (HL) : LD (HL),A : DEC BC : INC HL
#         LD A,B : OR C : JR NZ,-10 : RET            ; XOR registrem R
#   stage2+3 (po rozpletení):  JP start
#
# Smyčka `dec` je bajt po bajtu smyčka Pyjamaramy (`pyjlib.py`): registr R se
# po `LD R,A` počítá od nuly, první `LD A,R` čte 2, každý další průchod
# přidá 9 cyklů M1 (mod 128).

R_FIRST, R_STEP = 2, 9


def unscramble(mem, entry=None):
    """Provede nad 64K `mem` (bytearray) totéž co kód na vstupu z bloku
    (`entry`, výchozí je vstup předlohy). Vrátí popis vrstev a adresu, kam
    program skáče (start hry)."""
    a = loader()['entry'] if entry is None else entry
    _expect(mem, a, [0x11], 'vrstva 1')
    _expect(mem, a + 3, [0x21], 'vrstva 1')
    _expect(mem, a + 6, [0x1A, 0xAE, 0xCB, 0xA4, 0xAE, 0xCB, 0xE4, 0x12, 0x2B, 0x13, 0x7B, 0xFE],
            'vrstva 1')
    _expect(mem, a + 19, [0x20, 0xF1, 0xC3], 'vrstva 1')
    dst, src, end = _word(mem, a + 1), _word(mem, a + 4), mem[a + 18]
    stage2 = _word(mem, a + 22)
    n = (end - dst) & 0xFF
    assert src & 0x1000, 'vrstva 1: SET 4,H predpoklada bit 4 nastaveny'
    for i in range(n):
        mem[dst + i] ^= mem[src - i] ^ mem[(src - i) & ~0x1000]
    layers = [{'kind': 'screen', 'address': dst, 'length': n,
               'sources': (src, src & ~0x1000)}]
    _expect(mem, stage2, [0xCD], 'vrstva 2')
    dec = _word(mem, stage2 + 1)
    _expect(mem, dec, [0x01], 'vrstva 2: dec')
    _expect(mem, dec + 3, [0x21], 'vrstva 2: dec')
    _expect(mem, dec + 6, [0xAF, 0xED, 0x4F, 0xED, 0x5F, 0xAE, 0x77, 0x0B, 0x23, 0x78, 0xB1,
                           0x20, 0xF6, 0xC9], 'vrstva 2: smycka')
    n2, addr = _word(mem, dec + 1), _word(mem, dec + 4)
    assert addr == stage2 + 3, 'vrstva 2 nezacina za CALL'
    r = R_FIRST
    for i in range(n2):
        mem[addr + i] ^= r
        r = (r + R_STEP) & 0x7F
    layers.append({'kind': 'R', 'address': addr, 'length': n2})
    _expect(mem, addr, [0xC3], 'vrstva 2: JP start')
    return {'entry': a, 'stage2': stage2, 'decoder': dec, 'return': addr,
            'layers': layers, 'start': _word(mem, addr + 1)}


SCREEN_LENGTH = 6912


def loading_screen(path=TAPE):
    """★ 6912 B úvodního obrázku = začátek turbo bloku (blok jde od `$4000`)."""
    addr, data = turbo_block(path)
    assert addr == 0x4000
    return data[:SCREEN_LENGTH]


def memory_image(path=TAPE, stage='start'):
    """64K paměti složené z kazety **bez pulzů a bez CPU**.

    `stage='loaded'` – na vstupu z bloku (`loader()['entry']`): ROM a turbo
    blok od `$4000`. Zavaděč přesunutý na `$FE46` leží **uvnitř** bloku a blok
    na jeho místě nese tytéž bajty (kontroluje se tady).
    `stage='start'` – na startu programu (`unscramble()['start']`): totéž po
    rozpletení obou vrstev a s návratovou adresou `CALL dec` na `$FFFE`
    (zavaděč nechal SP = 0).

    Za blokem (`$FF23`–`$FFFD`) jsou nuly – co tam po nahrání opravdu je
    (zásobník zavaděče), mají snapshoty `build/*.z80`."""
    mem = bytearray(rom48()) + bytearray(0xC000)
    ld = loader(path)
    addr, data = turbo_block(path)
    mem[addr:addr + len(data)] = data
    assert bytes(mem[ld['address']:ld['address'] + ld['size']]) == ld['code'], \
        'blok na miste zavadece nenese zavadec'
    if stage == 'start':
        un = unscramble(mem, ld['entry'])
        mem[0xFFFE], mem[0xFFFF] = un['return'] & 255, un['return'] >> 8
    else:
        assert stage == 'loaded', stage
    return bytes(mem)


def layout(path=TAPE):
    """Adresy, které plynou z kazety: blok, vstupy, vrstvy."""
    ld = loader(path)
    mem = bytearray(memory_image(path, 'loaded'))
    un = unscramble(mem, ld['entry'])
    return {'loader': ld, 'unscramble': un,
            'block': ld['block']['address'],
            'blockEnd': ld['block']['address'] + ld['block']['length'],
            'code': un['layers'][0]['address'],
            'codeEnd': un['layers'][1]['address'] + un['layers'][1]['length'],
            'entryLoaded': ld['entry'], 'start': un['start']}


# ★ rozsah programu na předloze a jeho vstupy (kontroluje je `matchimage.py`
# proti `layout()`)
BLOCK = 0x4000
BLOCK_END = 0xFF23          # první adresa za blokem
CODE = 0x5B80               # začátek programu (první zamíchaný bajt)
CODE_END = 0xFE30           # první adresa za zamíchaným úsekem
LOADER = 0xFE46             # zavaděč, zůstává v paměti za programem
ENTRY_LOADED = 0xFF0A       # kde zavaděč po součtu pokračuje
ENTRY = 0xF6A6              # start programu po rozpletení


# --- kontrolní soubory ----------------------------------------------------------

def rzx_snapshot(path=RZX):
    """(přípona, bajty) snapshotu vloženého v nahrávce RZX (blok `$30`)."""
    import zlib
    raw = open(path, 'rb').read()
    if raw[:4] != b'RZX!':
        raise ValueError('%s neni RZX' % path)
    i = 10
    while i < len(raw):
        bid = raw[i]
        length = int.from_bytes(raw[i + 1:i + 5], 'little')
        if bid == 0x30:
            flags = int.from_bytes(raw[i + 5:i + 9], 'little')
            ext = raw[i + 9:i + 13].rstrip(b'\0').decode()
            data = raw[i + 17:i + length]
            if flags & 2:
                data = zlib.decompress(data)
            return ext, data
        i += length
    raise ValueError('v %s neni snapshot' % path)


def snapshot_from_bytes(data, ext):
    """(RAM `$4000`–`$FFFF`, info) ze snapshotu v paměti."""
    import tempfile
    with tempfile.NamedTemporaryFile(suffix='.' + ext.lower()) as f:
        f.write(data)
        f.flush()
        info = snapshot_info(f.name)
        return bytes(info.ram(-1)), info


# --- pomůcky ------------------------------------------------------------------

def rom48():
    return open(os.path.join(SKOOLKIT, 'skoolkit', 'resources', '48.rom'), 'rb').read()


def skoolkit_path():
    import sys
    if SKOOLKIT not in sys.path:
        sys.path.insert(0, SKOOLKIT)


def snapshot_info(path=SNAPSHOT):
    skoolkit_path()
    from skoolkit.snapshot import Snapshot
    return Snapshot.get(path)


def ram(path=SNAPSHOT):
    """RAM `$4000`–`$FFFF` snapshotu jako bytes (48 KB)."""
    return bytes(snapshot_info(path).ram(-1))


def memory64(path=SNAPSHOT):
    """64K: ROM 48K + RAM snapshotu."""
    return rom48() + ram(path)


def disassemble(mem, start, end):
    """Řádky `ADDR  bajty  instrukce` z 64K obrazu `mem` (SkoolKit)."""
    import types
    skoolkit_path()
    from skoolkit.disassembler import Disassembler

    class Instr:
        def __init__(self, address, operation, data):
            self.address, self.operation, self.bytes = address, operation, data
            self.variant = 0

    cfg = types.SimpleNamespace(asm_hex=True, asm_lower=False, defb_size=8,
                                defm_size=66, defw_size=1, handle_rst=False,
                                imaker=Instr, opcodes='', wrap=False)
    out = []
    for i in Disassembler(list(mem), cfg).disassemble(start, end, 'h'):
        out.append('$%04X  %-12s %s' % (i.address, bytes(i.bytes).hex(), i.operation))
    return out
