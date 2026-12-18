#!/usr/bin/env python3
"""Společné čtení kazety a obrazu paměti hry Three Weeks in Paradise pro
Amstrad CPC.

Jedno místo, kde je napsané, co je na kazetě verze CPC, jak se z ní skládá
obraz paměti a kde v paměti co leží (obdoba `tools/twiplib.py` verze ZX
a `../pyjamarama/tools/cpc/pyjcpclib.py`).

Kazeta (`sources/docs/cpc/tape_layout.md`):

1. **soubor firmwaru `PARADISE`** (binární, 770 B na `$2000`, vstup
   `$2000`): hlavička a data zavaděčem ROM, 1000 baud, synchronizace `$2C`
   / `$16`, úseky po 256 B se součtem CRC. BASIC na kazetě není – soubor
   pustí `RUN"`,
2. **dva bloky vlastním zavaděčem** (ten se přesune na `$A000`): bajt
   příznaku (nekontroluje se), data, bajt součtu (prostý součet dat modulo
   256). První (`$D0`) je úvodní obrázek `$C000`–`$FFFF`, druhý (`$FF`)
   program `$0100`–`$9FFF`.

★ Bajt součtu se ukládá za data: u obrázku na `$0000`, u programu na
`$A000` – přes první bajt zavaděče.

Program se **nerozplétá** – na pásce je tak, jak běží. Všechna čísla se čtou
z operandů zavaděče s kontrolou operačních kódů, ne z konstant tady: jiná
kazeta s jiným zavaděčem neprojde potichu.
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.dirname(HERE)
ROOT = os.path.dirname(TOOLS)
# na konec cesty: `tools/` má stejnojmenné moduly verze ZX (`simlib`, `playtrace`)
sys.path.append(TOOLS)
import twiplib as ZX                                             # noqa: E402

RETRO = ZX.RETRO
sys.path.append(RETRO)
sys.path.append(os.path.join(RETRO, 'cpc'))

TAPES = os.path.join(ROOT, 'sources', 'tape')
# ★ předloha CPC (návrh, potvrdí operátor): záznam originální kazety
TAPE = os.path.join(TAPES, 'Three Weeks In Paradise (UK) (1986) [Original] [TAPE].cdt')
# svědek: obraz disku (původ neznámý)
DISK = os.path.join(TAPES, 'Three Weeks In Paradise (UK) (1986).dsk')
ROM = os.path.join(ROOT, 'sources', 'rom', 'cpc464.rom')
BUILD = os.path.join(ROOT, 'build', 'cpc')
DATA = os.path.join(ROOT, 'data', 'cpc')

NAME = 'PARADISE'               # jméno souboru firmwaru
LOADER_LOAD = 0x2000            # sem firmware nahraje zavaděč
LOADER = 0xA000                 # sem se zavaděč přesune
SCREEN = (0xC000, 0x10000)      # úvodní obrázek = celá videopaměť
PROGRAM = (0x0100, 0xA000)      # program
ENTRY = 0x0103                  # start programu


class TapeError(Exception):
    pass


def rom():
    return open(ROM, 'rb').read()


def _expect(mem, addr, pattern, what):
    """Bajty na adrese musí být `pattern` (None = operand, vrátí se)."""
    out = []
    for i, p in enumerate(pattern):
        b = mem[addr + i]
        if p is None:
            out.append(b)
        elif b != p:
            raise TapeError('%s: na $%04X je $%02X, čekal jsem $%02X'
                            % (what, addr + i, b, p))
    return out


def _word(pair):
    return pair[0] | pair[1] << 8


# --- páska ----------------------------------------------------------------------

def all_blocks(path=TAPE):
    """Všechny bloky záznamu kazety (i mezery)."""
    return ZX.tzx_all_blocks(path)


def tape_blocks(path=TAPE):
    """Datové bloky kazety v pořadí."""
    return [b for b in all_blocks(path) if b['id'] == 0x11]


def crc16(data):
    """Součet úseku firmwaru: CRC-CCITT (polynom `$1021`, start `$FFFF`),
    na pásce doplněk."""
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc ^ 0xFFFF


def firmware_record(block):
    """Záznam zavaděče firmwaru: synchronizační bajt, úseky po 256 B, za
    každým dva bajty CRC, na konci čtyři bajty `$FF`. Vrátí (sync, data)."""
    raw = block['raw']
    sync, body = raw[0], raw[1:]
    data = bytearray()
    k = 0
    while k + 258 <= len(body) - 4:
        seg = body[k:k + 256]
        crc = body[k + 256] << 8 | body[k + 257]
        if crc16(seg) != crc:
            raise TapeError('CRC úseku %d nesedí' % (k // 258))
        data += seg
        k += 258
    if body[k:] != b'\xff\xff\xff\xff':
        raise TapeError('za záznamem nejsou čtyři bajty $FF')
    return sync, bytes(data)


def firmware_header(data):
    """Hlavička souboru firmwaru (64 B, zbytek úseku jsou nuly)."""
    return {'name': data[0:16].rstrip(b'\x00').decode('latin-1'),
            'block': data[16], 'last': data[17], 'type': data[18],
            'length': _word(data[19:21]), 'address': _word(data[21:23]),
            'first': data[23], 'total': _word(data[24:26]), 'entry': _word(data[26:28])}


def firmware_files(path=TAPE):
    """Soubory nahrané zavaděčem ROM: [(hlavička, data)]."""
    out, header = [], None
    for b in tape_blocks(path):
        if b['raw'][0] not in (0x2C, 0x16):
            continue
        sync, data = firmware_record(b)
        if sync == 0x2C:
            header = firmware_header(data)
        else:
            if header is None:
                raise TapeError('data bez hlavičky')
            out.append((header, data[:header['length']]))
            header = None
    return out


def turbo_blocks(path=TAPE):
    """Bloky vlastního zavaděče (všechny, které nezačínají synchronizací
    firmwaru), jak jsou na pásce."""
    return [b for b in tape_blocks(path) if b['raw'][0] not in (0x2C, 0x16)]


# --- zavaděč ----------------------------------------------------------------------

def loader_file(path=TAPE):
    files = firmware_files(path)
    if len(files) != 1:
        raise TapeError('čekal jsem jeden soubor firmwaru, je jich %d' % len(files))
    h, code = files[0]
    if (h['name'], h['type'] & 0x0E, h['address'], h['entry']) != (NAME, 2, LOADER_LOAD, LOADER_LOAD):
        raise TapeError('soubor firmwaru není binární %s na $%04X' % (NAME, LOADER_LOAD))
    return h, code


def loader_params(code=None, path=TAPE):
    """Parametry zavaděče z jeho operandů (nahraný na `$2000`, přesouvá se).
    Adresy ve výsledku jsou po přesunu.

    Zavaděč čte dva bloky touž rutinou `read`; druhému přepíše cíl, počet
    a rozsah součtu v operandech (`second`)."""
    if code is None:
        code = loader_file(path)[1]
    m = bytearray(65536)
    m[LOADER_LOAD:LOADER_LOAD + len(code)] = code
    a = LOADER_LOAD
    _expect(m, a, [0xF3, 0x31], 'DI / LD SP')
    stack = _word(m[a + 2:a + 4])
    src = _word(_expect(m, a + 4, [0x21, None, None], 'LD HL,zdroj'))
    dst = _word(_expect(m, a + 7, [0x11, None, None], 'LD DE,cíl'))
    size = _word(_expect(m, a + 10, [0x01, None, None], 'LD BC,délka'))
    _expect(m, a + 13, [0xED, 0xB0], 'LDIR')
    go = _word(_expect(m, a + 15, [0xC3, None, None], 'JP zavaděč'))
    if src != LOADER_LOAD or go != dst + 0x12:
        raise TapeError('zavaděč se nepřesouvá, jak čekám')
    m[dst:dst + size] = m[src:src + size]
    q = {'load': src, 'address': dst, 'size': size, 'start': go, 'stack': stack,
         'code': bytes(code[:size])}
    # $A012: obraz, první blok, přepsání operandů, druhý blok, obraz, start
    q['screenMode1'] = _word(_expect(m, go, [0xCD, None, None], 'CALL režim 1'))
    q['read'] = _word(_expect(m, go + 3, [0xCD, None, None], 'CALL čtení'))
    target2 = _word(_expect(m, go + 6, [0x21, None, None], 'LD HL,cíl 2'))
    op_target = _word(_expect(m, go + 9, [0x22, None, None], 'LD (cíl),HL'))
    op_sum_from = _word(_expect(m, go + 12, [0x22, None, None], 'LD (součet od),HL'))
    sum2 = _word(_expect(m, go + 15, [0x21, None, None], 'LD HL,součet 2'))
    op_sum_count = _word(_expect(m, go + 18, [0x22, None, None], 'LD (součet),HL'))
    _expect(m, go + 21, [0x23], 'INC HL')
    op_count = _word(_expect(m, go + 22, [0x22, None, None], 'LD (počet),HL'))
    if _word(_expect(m, go + 25, [0xCD, None, None], 'CALL čtení')) != q['read']:
        raise TapeError('druhý blok čte jiná rutina')
    q['screenMode0'] = _word(_expect(m, go + 28, [0xCD, None, None], 'CALL režim 0'))
    q['entry'] = _word(_expect(m, go + 31, [0xC3, None, None], 'JP start'))
    r = q['read']
    q['motor'] = _expect(m, r, [0x3E, None, 0x06, 0xF6, 0xED, 0x79], 'motor')[0]
    q['target'] = _word(_expect(m, r + 6, [0xDD, 0x21, None, None], 'LD IX,cíl'))
    q['count'] = _word(_expect(m, r + 10, [0x11, None, None], 'LD DE,počet'))
    q['pilotDelay'] = _expect(m, r + 13, [0x3E, None, 0x32], 'prodleva pilotu')[0]
    q['delayOperand'] = _word(_expect(m, r + 15, [0x32, None, None], 'LD (prodleva),A'))
    q['edge2'] = r + 0x62
    q['edge1'] = r + 0x66
    _expect(m, q['edge1'], [0x3E, None, 0x3D, 0x20, 0xFD, 0xA7, 0x04, 0xC8], 'LD-EDGE-1')
    if q['delayOperand'] != q['edge1'] + 1:
        raise TapeError('prodleva není operand LD-EDGE-1')
    q['settle'] = _word(_expect(m, r + 0x27, [0x21, None, None, 0x10, 0xFE], 'ustálení'))
    q['pilotB'] = _expect(m, r + 0x36, [0x06, None, 0xCD], 'B pilotu')[0]
    q['pilotLimit'] = _expect(m, r + 0x3D, [0x3E, None, 0xB8], 'mez pilotu')[0]
    q['syncB'] = _expect(m, r + 0x45, [0x06, None, 0xCD], 'B synchronizace')[0]
    q['syncLimit'] = _expect(m, r + 0x4C, [0x78, 0xFE, None], 'mez synchronizace')[0]
    q['dataDelay'] = _expect(m, r + 0x57, [0x3E, None, 0x32], 'prodleva dat')[0]
    q['firstB'] = _expect(m, r + 0x5E, [0x06, None, 0x18], 'B prvního bitu')[0]
    q['bitB'] = _expect(m, r + 0x92, [0x06, None, 0x2E, 0x01], 'B bajtu')[0]
    q['bitLimit'] = _expect(m, r + 0x9C, [0x3E, None, 0xB8, 0xCB, 0x15, 0x06, None], 'mez bitu')[0]
    q['nextB'] = m[r + 0xA2]
    q['sumFrom'] = _word(_expect(m, r + 0xAD, [0x21, None, None], 'LD HL,součet od'))
    q['sumCount'] = _word(_expect(m, r + 0xB0, [0x01, None, None], 'LD BC,součet'))
    _expect(m, r + 0xB3, [0x3E, 0x00, 0x86], 'součet = prostý součet')
    q['error'] = r + 0xC8
    q['operands'] = {'target': r + 8, 'count': r + 11, 'sumFrom': r + 0xAE, 'sumCount': r + 0xB1}
    if (op_target, op_count, op_sum_from, op_sum_count) != tuple(
            q['operands'][k] for k in ('target', 'count', 'sumFrom', 'sumCount')):
        raise TapeError('zavaděč přepisuje jiné operandy, než čekám')
    q['afterFirst'] = go + 6                 # sem se vrátí čtení prvního bloku
    q['second'] = {'target': target2, 'count': sum2 + 1, 'sumFrom': target2, 'sumCount': sum2}
    # barvy: 16 per režimu 0 (obrázek a program) a 16 per režimu 1 (čtení obrázku)
    for name in ('screenMode0', 'screenMode1'):
        s = q[name]
        _expect(m, s, [0xF3, 0x01, 0x01, 0xBC, 0xED, 0x49, 0x01, None, 0xBD], 'CRTC R1')
        table = _word(_expect(m, s + 0x29, [0x21, None, None, 0x0E, 0x00, 0x16, 0x10], 'tabulka per'))
        q[name + 'Inks'] = bytes(m[table:table + 16])
        q[name + 'Crtc'] = {1: m[s + 7], 2: m[s + 0x11], 6: m[s + 0x1B]}
        q[name + 'Border'] = _expect(m, s + 0x21, [0x0E, 0x10, 0xED, 0x49, 0x0E, None, 0xED, 0x49], 'rámeček')[0]
        q[name + 'Rmr'] = _expect(m, s + 0x3C, [0x01, None, 0x7F, 0xED, 0x49, 0xC9], 'režim')[0]
    return q


LOADER_NUMBERS = ('target', 'count', 'pilotDelay', 'settle', 'pilotB', 'pilotLimit', 'syncB',
                  'syncLimit', 'dataDelay', 'firstB', 'bitB', 'bitLimit', 'nextB', 'sumFrom',
                  'sumCount', 'entry')


def turbo_data(block, count):
    """Blok vlastního zavaděče → (příznak, `count` bajtů včetně součtu, zbytek)."""
    raw = block['raw']
    return raw[0], raw[1:1 + count], raw[1 + count:]


def _store(m, target, data):
    """Uloží bajty od `target` s přetečením přes `$FFFF` (jako IX zavaděče)."""
    for k, b in enumerate(data):
        m[(target + k) & 0xFFFF] = b


def memory_image(stage='start', path=TAPE, fill=0):
    """64 KB bez pulzů a bez CPU.

    'loader'  po nahrání souboru `PARADISE`: zavaděč na `$2000`
    'screen'  po prvním bloku: zavaděč i na `$A000`, obrázek `$C000`–`$FFFF`,
              bajt součtu na `$0000`
    'start'   po druhém bloku: program `$0100`–`$9FFF` (vstup `$0103`), bajt
              součtu na `$A000`, operandy zavaděče přepsané

    Všude jinde je `fill` – co tam má stroj po zapnutí, není věc kazety (to
    ví jen simulátor s ROM, `simlib.py`)."""
    h, loader = loader_file(path)
    m = bytearray([fill]) * 65536
    m[h['address']:h['address'] + len(loader)] = loader
    if stage == 'loader':
        return m
    q = loader_params(loader)
    m[q['address']:q['address'] + q['size']] = loader[:q['size']]
    t = turbo_blocks(path)
    if len(t) != 2:
        raise TapeError('čekal jsem dva bloky vlastního zavaděče, je jich %d' % len(t))
    flag, data, rest = turbo_data(t[0], q['count'])
    if q['sumFrom'] != q['target'] or sum(data[:q['sumCount']]) & 255 != data[q['sumCount']]:
        raise TapeError('součet prvního bloku nesedí')
    _store(m, q['target'], data)
    if (q['target'], q['target'] + q['sumCount']) != SCREEN:
        raise TapeError('první blok není obrázek $C000–$FFFF')
    if stage == 'screen':
        return m
    if stage != 'start':
        raise ValueError(stage)
    s = q['second']
    for name, a in q['operands'].items():
        m[a], m[a + 1] = s[name] & 255, s[name] >> 8
    flag, data, rest = turbo_data(t[1], s['count'])
    if sum(data[:s['sumCount']]) & 255 != data[s['sumCount']]:
        raise TapeError('součet druhého bloku nesedí')
    _store(m, s['target'], data)
    if (s['target'], s['target'] + s['sumCount']) != PROGRAM or q['entry'] != ENTRY:
        raise TapeError('program není $%04X–$%04X' % (PROGRAM[0], PROGRAM[1] - 1))
    return m


def program(path=TAPE):
    """Bajty programu `$0100`–`$9FFF`."""
    return bytes(memory_image('start', path)[PROGRAM[0]:PROGRAM[1]])


def loading_screen(path=TAPE):
    """Úvodní obrázek: 16 384 B videopaměti `$C000`–`$FFFF`."""
    return bytes(memory_image('screen', path)[SCREEN[0]:SCREEN[1]])


# --- svědek: disk -------------------------------------------------------------------

def dsk_sectors(path=DISK):
    """Obraz disku (rozšířený formát DSK) → {(stopa, strana, id sektoru): data}."""
    d = open(path, 'rb').read()
    if not d.startswith(b'EXTENDED CPC DSK File'):
        raise TapeError('%s není rozšířený obraz DSK' % os.path.basename(path))
    tracks, sides = d[0x30], d[0x31]
    out, pos = {}, 0x100
    for n in range(tracks * sides):
        size = d[0x34 + n] * 256
        if not size:
            continue
        t = d[pos:pos + size]
        if not t.startswith(b'Track-Info'):
            raise TapeError('stopa %d nezačíná Track-Info' % n)
        k = 0x100
        for s in range(t[0x15]):
            info = t[0x18 + 8 * s:0x20 + 8 * s]
            length = info[6] | info[7] << 8
            out[(info[0], info[1], info[2])] = t[k:k + length]
            k += length
        pos += size
    return out


def dsk_files(path=DISK):
    """Soubory z disku ve formátu DATA (sektory `$C1`–`$C9`, bez systémových
    stop, adresář 64 položek, bloky po 1 KB): {jméno: bajty včetně hlavičky}."""
    sectors = dsk_sectors(path)

    def sector(n):                              # logický sektor disku
        return sectors[(n // 9, 0, 0xC1 + n % 9)]

    directory = b''.join(sector(k) for k in range(4))
    extents = {}
    for k in range(64):
        e = directory[32 * k:32 * k + 32]
        if e[0] != 0:
            continue                            # smazaná položka nebo jiný uživatel
        name = bytes(c & 0x7F for c in e[1:9]).decode('ascii').rstrip()
        ext = bytes(c & 0x7F for c in e[9:12]).decode('ascii').rstrip()
        extents.setdefault(name + '.' + ext, []).append((e[12], e[15], [b for b in e[16:32] if b]))
    out = {}
    for name, items in extents.items():
        data = bytearray()
        for number, records, blocks in sorted(items):
            part = b''.join(sector(2 * b) + sector(2 * b + 1) for b in blocks)
            data += part[:records * 128]
        out[name] = bytes(data)
    return out


def amsdos_files(path=DISK):
    """Soubory s hlavičkou AMSDOS z disku: {jméno: (hlavička, data)}."""
    out = {}
    for name, d in dsk_files(path).items():
        if len(d) < 128 or sum(d[:67]) & 0xFFFF != _word(d[67:69]):
            continue
        h = {'type': d[18], 'address': _word(d[21:23]), 'length': _word(d[24:26]),
             'entry': _word(d[26:28])}
        out[name] = (h, d[128:128 + h['length']])
    return out


# --- pomůcky ----------------------------------------------------------------------

def disassemble(mem, start, end):
    return ZX.disassemble(mem, start, end)


if __name__ == '__main__':
    for h, d in firmware_files():
        print('soubor firmwaru "%s": typ $%02X, %d B na $%04X, vstup $%04X'
              % (h['name'], h['type'], h['length'], h['address'], h['entry']))
    q = loader_params()
    print('zavaděč: $%04X -> $%04X (%d B), start $%04X, zásobník $%04X, čtení $%04X'
          % (q['load'], q['address'], q['size'], q['start'], q['stack'], q['read']))
    print('1. blok: cíl $%04X, %d B, součet %d B od $%04X' % (q['target'], q['count'], q['sumCount'], q['sumFrom']))
    s = q['second']
    print('2. blok: cíl $%04X, %d B, součet %d B od $%04X, vstup $%04X'
          % (s['target'], s['count'], s['sumCount'], s['sumFrom'], q['entry']))
    for name in ('screenMode1', 'screenMode0'):
        print('%s $%04X: CRTC %s, rámeček $%02X, režim $%02X, pera %s'
              % (name, q[name], q[name + 'Crtc'], q[name + 'Border'], q[name + 'Rmr'],
                 q[name + 'Inks'].hex(' ')))
    for b in turbo_blocks():
        t = b['timing']
        print('blok $%02X: %d B, pilot %d × %d, sync %d + %d, bit %d / %d (T 3,5 MHz), za ním %d B'
              % (b['raw'][0], len(b['raw']), t['pilotPulses'], t['pilot'], t['sync1'],
                 t['sync2'], t['zero'], t['one'], len(b['raw']) - 1 - (q['count'] if b['raw'][0] == 0xD0 else s['count'])))
    print('program $%04X-$%04X, %d B' % (PROGRAM[0], PROGRAM[1] - 1, len(program())))
    for name, d in sorted(dsk_files().items()):
        a = amsdos_files().get(name)
        print('disk %-12s %5d B%s' % (name, len(d), '' if a is None else
              ', AMSDOS typ %d, %d B na $%04X, vstup $%04X' % (a[0]['type'], len(a[1]), a[0]['address'], a[0]['entry'])))
