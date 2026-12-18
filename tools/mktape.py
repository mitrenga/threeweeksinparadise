#!/usr/bin/env python3
"""Z kazety udělá podklady pro LOAD TAPE verze ZX: `data/zx/tape.json`
a `data/zx/loading.json`.

    ./tools/mktape.py [--dir data/zx]

**`tape.json`** – tři znějící bloky v pořadí kazety
(`sources/docs/tape_layout.md`) a u každého, **jak zní**: hlavička a BASIC
jsou standardní (TZX `$10`, časování ROM: pilot 2168 T, synchronizace
667 / 735 T, bity 855 / 1710 T), třetí je **jeden turbo blok přes celou RAM**
(TZX `$11`, časování z bloku: bity 595 / 1190 T). Bajty nese jen
**hlavička** (19 B s příznakem a paritou). BASIC v datech není – hraje se
jako šum v časování ROM. Z turbo bloku má remake jen začátek – příznak
a 6912 B úvodního obrázku (`pictureBytes`, bajty v `loading.json`); zbytek
je program a ten v repozitáři není: hraje se jako šum v časování bloku.
`durationMs` je přitom z bajtů kazety, jak zní. Za turbo blokem má kazeta
32 „dummy“ pulzů (`after`); remake je nehraje.

**`loading.json`** – co LOAD TAPE kreslí:

- `screen`: začátek turbo bloku tak, jak leží na pásce (příznak a 6912 B
  obrázku), base64 – zvuk začátku bloku jsou právě tyhle bajty a obrázek
  z nich přibývá ve videopaměti bajt po bajtu
- `address`, `length`: kam a kolik zavaděč čte (z operandů jeho kódu);
  `picture`: kolik z toho je videopaměť
- `basic`: co řádek 10 udělá s obrazovkou, **odečtené z něj**: `BORDER` /
  `PAPER` / `INK` / `BRIGHT` / `FLASH`, `CLS`, `PRINT #1;TAB n; INK i;
  BRIGHT b;"text"`
- `border`: barvy pruhů zavaděče, z jeho kódu
"""
import argparse, base64, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L                                               # noqa: E402
import tapinfo                                                    # noqa: E402

ROM = {'pilot': 2168, 'sync': [667, 735], 'zero': 855, 'one': 1710}
ROM_PILOT_PULSES = {0x00: 8063, 0xFF: 3223}   # podle příznaku: hlavička / data
END_PULSE = 945


def sounding():
    """Znějící bloky kazety (`$10`, `$11`) a co za každým následuje do dalšího
    (pulzy `$13` ve smyčce `$24`, pauza `$20`)."""
    out = []
    loop = 1
    for blk in L.tzx_all_blocks():
        if blk['id'] in (0x10, 0x11):
            out.append({'blk': blk, 'pulses': [], 'pause': blk['pause']})
        elif blk['id'] == 0x24:
            loop = blk['count']
        elif blk['id'] == 0x13 and out:
            out[-1]['pulses'] += list(blk['pulses']) * loop
        elif blk['id'] == 0x25:
            loop = 1
        elif blk['id'] == 0x20 and out:
            out[-1]['pause'] += blk['pause']
    return out


def tape():
    blocks = []
    for n, item in enumerate(sounding(), 1):
        blk = item['blk']
        data = bytes(blk['raw'])
        if not blk['ok']:
            raise SystemExit('blok %d: nesedi parita' % n)
        if blk['id'] == 0x10:
            t = dict(ROM, pilotPulses=ROM_PILOT_PULSES[blk['flag']])
        else:
            tm = blk['timing']
            if tm['lastBits'] != 8:
                raise SystemExit('blok %d: posledni bajt neni cely' % n)
            t = {'pilot': tm['pilot'], 'pilotPulses': tm['pilotPulses'],
                 'sync': [tm['sync1'], tm['sync2']], 'zero': tm['zero'], 'one': tm['one']}
        out = {'block': n, 'turbo': blk['id'] == 0x11, 'flag': blk['flag'], 'length': len(data),
               'pauseMs': item['pause'], 'pilot': t['pilot'], 'pilotPulses': t['pilotPulses'],
               'sync': t['sync'], 'zero': t['zero'], 'one': t['one']}
        if item['pulses']:
            out['after'] = item['pulses']
        if blk['header']:
            h = blk['header']
            # ★ the only bytes of the tape in this file: the header
            out.update({'header': True, 'type': h['typeName'], 'name': h['name'],
                        'dataLength': h['length'], 'param1': h['param1'], 'bytes': data.hex()})
        if out['turbo']:
            # ★ what the remake has of the block: the flag and the picture
            out['pictureBytes'] = 1 + L.SCREEN_LENGTH
        ones = sum(bin(b).count('1') for b in data)
        tstates = (out['pilot'] * out['pilotPulses'] + sum(out['sync'])
                   + 2 * (ones * out['one'] + (8 * len(data) - ones) * out['zero']) + END_PULSE)
        out['durationMs'] = round(tstates / 3500)
        blocks.append(out)
    if [b['turbo'] for b in blocks] != [False, False, True]:
        raise SystemExit('cekam hlavicku, BASIC a jeden turbo blok')
    return {'blocks': blocks}


def basic():
    """Co řádek 10 dělá s obrazovkou – z jeho textu, ne z hlavy."""
    lines = {num: tapinfo.listing(body)
             for num, _, body, _ in L.basic_lines(L.basic_block(), L.basic_header()['param2'])}
    text = lines[10]
    value = lambda m: int(m.group(1))                              # noqa: E731

    def one(pattern):
        m = re.search(pattern, text)
        if not m:
            raise SystemExit('BASIC: nenasel jsem %r v %r' % (pattern, text))
        return m

    num = r'[\d.]*\{=(\d+)\}'
    out = {'border': value(one(r'BORDER\s+' + num)),
           'paper': value(one(r'PAPER\s+' + num)),
           'ink': value(one(r'INK\s+' + num + r':\s*BRIGHT')),
           'bright': value(one(r'BRIGHT\s+' + num + r':\s*FLASH')),
           'flash': value(one(r'FLASH\s+' + num))}
    one(r'FLASH[^:]*:\s*CLS\s*:\s*PRINT')
    # {AD} = TAB
    m = one(r'PRINT\s+#' + num + r';\{AD\}' + num + r';\s*INK\s+' + num + r';\s*BRIGHT\s+' + num
            + r';"([^"]*)":\s*RANDOMIZE\s+USR')
    out['print'] = {'stream': int(m.group(1)), 'tab': int(m.group(2)), 'ink': int(m.group(3)),
                    'bright': int(m.group(4)), 'text': m.group(5)}
    return out


def border(code):
    """★ Barvy pruhů zavaděče z jeho kódu. Hledání pilotu začíná `LD A,$0F` /
    `OUT ($FE),A`; hledání hrany dává na port `C AND 7 OR 8` a `C` po každé
    hraně překlopí `XOR $FE` – spodní tři bity `C` jsou na začátku nula
    (`RRA` / `AND $20` / `LD C,A`), takže pruhy jsou barva 0 a `$FE AND 7`.
    Mezi pilotem a daty se barva nemění (žádné další `XOR` nad `C`)."""
    code = bytes(code)
    i = code.find(bytes([0x3E, 0x0F, 0xD3, 0xFE, 0xDB, 0xFE, 0x1F, 0xE6, 0x20, 0x4F]))
    if i < 0:
        raise SystemExit('zavadec: nenasel jsem zacatek hledani pilotu')
    j = code.find(bytes([0x79, 0xEE]))                  # LD A,C : XOR n : LD C,A : AND 7 : OR 8 : OUT
    if j < 0 or code[j + 3:j + 10] != bytes([0x4F, 0xE6, 0x07, 0xF6, 0x08, 0xD3, 0xFE]):
        raise SystemExit('zavadec: nenasel jsem barvu pruhu')
    if code.count(bytes([0x79, 0xEE])) != 1:
        raise SystemExit('zavadec: C se preklapi na vic mistech')
    return {'search': code[i + 1] & 7, 'stripes': [0, code[j + 2] & 7]}


def loading():
    ld = L.loader()
    raw = bytes(L.code_block()['raw'])
    picture = L.loading_screen()
    address, data = L.turbo_block()
    if raw[1:1 + L.SCREEN_LENGTH] != bytes(picture) or address != ld['block']['address']:
        raise SystemExit('zacatek turbo bloku neni uvodni obrazek')
    return {'screen': base64.b64encode(raw[:1 + L.SCREEN_LENGTH]).decode('ascii'),
            'address': ld['block']['address'], 'length': ld['block']['length'],
            'picture': L.SCREEN_LENGTH,
            'basic': basic(), 'border': border(ld['code'])}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    os.makedirs(args.dir, exist_ok=True)

    result = tape()
    dst = os.path.join(args.dir, 'tape.json')
    with open(dst, 'w') as f:
        json.dump(result, f, indent=1)
        f.write('\n')
    for b in result['blocks']:
        print('%d  %-10s %6d B  pilot %4d×%d T  bity %d/%d T  %6d ms  pauza %d ms%s'
              % (b['block'], (b.get('name') or '').strip() or '-', b['length'],
                 b['pilotPulses'], b['pilot'], b['zero'], b['one'], b['durationMs'], b['pauseMs'],
                 '  (bajty v datech)' if 'bytes' in b else
                 '  (v datech prvnich %d B)' % b['pictureBytes'] if 'pictureBytes' in b else ''))
    print('-> %s' % dst)

    result = loading()
    dst = os.path.join(args.dir, 'loading.json')
    with open(dst, 'w') as f:
        json.dump(result, f, indent=1)
        f.write('\n')
    print('obrazek %d B na $%04X (blok %d B), BASIC %r, border %r'
          % (result['picture'], result['address'], result['length'], result['basic'], result['border']))
    print('-> %s' % dst)


if __name__ == '__main__':
    main()
