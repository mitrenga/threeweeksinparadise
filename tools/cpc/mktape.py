#!/usr/bin/env python3
"""Z kazety CPC a ze záznamů nahrávání udělá podklady pro LOAD TAPE:
`data/cpc/tape.json` a `data/cpc/loading.json`.

    ./tools/cpc/traceloading.py && ./tools/cpc/mktape.py [--dir data/cpc]

Co LOAD TAPE verze CPC potřebuje (`sources/docs/cpc/tape_layout.md`):

- `loader`, `program`: čísla čtecí rutiny zavaděče `$A034` **z operandů
  jejího kódu**, jak je má stroj při čtení prvního bloku (úvodní obrázek)
  a druhého bloku (program – operandy přepsal zavaděč na `$A018`), a úroveň
  linky kazety při vstupu
- `tape.screen`, `tape.program`: jak blok vypadá na pásce – co na ní dobíhá
  před mezerou (`before`: šířka a počet; první je zbytek pulzu, ve kterém
  zavaděč zapnul motor), mezera, počet a šířka pulzů pilotu, dva pulzy
  synchronizace, šířka pulzu nuly a jedničky, počet datových pulzů a kolik
  z nich patří jedničkám; šířky jsou v 1/7 µs. `us` jsou okamžiky čtecí
  rutiny od vstupu
- `firmware`: co stroj píše po zapnutí a co firmware při čtení kazety –
  **přečtené z obrazovky stroje v simulátoru** znakovou sadou z ROM (zprávy
  kazety jsou v ROM složené ze slov, v jednom kuse tam nejsou); barvy per
  a rámečku po zapnutí
- `file`: jméno a číslo úseku souboru firmwaru (BASIC na kazetě není)
- `display`: obraz, jak ho nastaví zavaděč – `picture` pro čtení bloků
  (režim 1, pera `$A19F`), `game` před startem programu (režim 0, pera
  `$A18F`); obojí z obrazu stroje, proti operandům a tabulkám zavaděče
- `us`: okamžiky celého nahrání v simulátoru od zapnutí stroje

`loading.json` – **úvodní obrázek**: 16 384 bajtů prvního bloku, jak jdou do
videopaměti `$C000`. ★ Blok nese ve skrytých částech videopaměti i znakové
sady programu – ty v souboru **nejsou** (nuly; co z nich aplikace potřebuje,
má `screen.json`). Bajty programu v datech nejsou vůbec: remake místo nich
hraje šum se stejným podílem jedniček.

CPC kazetu do reproduktoru nepřehrává a zavaděč originálu do rámečku nic
nekreslí: nahrávání je němé a bez pruhů.
"""
import argparse, base64, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twipcpclib as L                                            # noqa: E402
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

LOADING = os.path.join(L.BUILD, 'loading')
FONT = 0x3800                   # znaková sada v dolní ROM, 256 znaků po 8 bajtech
# znaky sady CPC mimo ASCII, které se na obrazovce objeví
CHARS = {0xA4: '©'}


def glyphs():
    rom = L.rom()
    return {bytes(rom[FONT + 8 * c:FONT + 8 * c + 8]): c for c in range(255, 31, -1)}


def rows(shot, font):
    """Text obrazovky režimu 1 (40 × 25) podle znakové sady ROM; kurzor je `None`.
    Obraz, na kterém je něco jiného než celé znaky (firmware právě píše nebo
    maže), vrátí `(None, None)`."""
    video = base64.b64decode(shot['video'])
    out, cursor = [], None
    for row in range(25):
        text = ''
        for column in range(40):
            glyph = bytearray(8)
            for line in range(8):
                at = line * 0x800 + row * 80 + column * 2
                for k in range(2):
                    b = video[at + k]
                    # režim 1: čtyři body v bajtu, pero 1 má jen horní půlbajt
                    if b & 0x0F:
                        return None, None
                    glyph[line] |= (b >> 4) << (4 - 4 * k)
            glyph = bytes(glyph)
            if glyph == b'\xff' * 8:
                cursor = [column, row]
                text += ' '
            elif glyph not in font:
                return None, None
            else:
                c = font[glyph]
                text += CHARS.get(c, chr(c))
        out.append(text.rstrip())
    return out, cursor


def shape(record, count):
    """Tvar bloku na pásce ze šířek pulzů, které zavaděč dostal."""
    p = record['widths']
    # mezera před blokem je nejdelší pulz začátku; před ní dobíhá předchozí soubor
    gap = p.index(max(p[:200]))
    before, pilot = [], p[gap + 1]
    for w in p[:gap]:
        if before and before[-1][0] == w:
            before[-1][1] += 1
        else:
            before.append([w, 1])
    n = gap + 1
    while p[n] == pilot:
        n += 1
    data = p[n + 2:n + 2 + 16 * (count + 2)]
    widths = sorted(set(data))
    if len(widths) != 2 or len(data) != 16 * (count + 2):
        raise SystemExit('data bloku: %d šířek pulzu, %d pulzů' % (len(widths), len(data)))
    return {'before': before, 'gap': p[gap], 'pilotPulses': n - gap - 1, 'pilotWidth': pilot,
            'sync1': p[n], 'sync2': p[n + 1],
            'dataPulses': len(data), 'zeroWidth': widths[0], 'oneWidth': widths[1],
            'onePulses': sum(1 for w in data if w == widths[1]),
            'us': {'motor': record['motorUs'], 'pilot': record['marks']['pilot'],
                   'data': record['marks']['data'], 'end': record['endUs']}}


def display(shot, q, name):
    """Obraz ze stroje, proti operandům a tabulce per zavaděče."""
    f = cpcemu.HARDWARE_TO_FIRMWARE
    inks = [f[b & 0x1F] for b in q[name + 'Inks']]
    crtc = q[name + 'Crtc']
    if (shot['inks'] != inks or shot['border'] != f[q[name + 'Border'] & 0x1F]
            or shot['mode'] != q[name + 'Rmr'] & 3
            or (shot['crtc']['columns'], shot['crtc']['hsync'], shot['crtc']['rows']) != (crtc[1], crtc[2], crtc[6])):
        raise SystemExit('%s: obraz stroje není ten, který nastavuje zavaděč' % name)
    return {'mode': shot['mode'], 'inks': shot['inks'], 'border': shot['border'], 'crtc': shot['crtc']}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    record = {k: json.load(open(os.path.join(LOADING, k + '.json'))) for k in ('screen', 'program')}
    out = {'note': 'kazeta CPC: zavaděč originálu, tvar bloků, firmware a obraz (tools/cpc/mktape.py)'}
    tape = {}
    for name, kind in (('loader', 'screen'), ('program', 'program')):
        out[name] = dict(record[kind]['params'], level=record[kind]['level'])
        tape[kind] = shape(record[kind], record[kind]['params']['count'])
    out['tape'] = tape

    header, code = L.loader_file()
    out['file'] = {'name': header['name'], 'block': header['block']}

    screens = json.load(open(os.path.join(LOADING, 'screens.json')))
    shots = [s for s in screens['shots'] if s['name'] is None]
    named = {s['name']: s for s in screens['shots'] if s['name'] not in (None, 'part')}
    font = glyphs()
    keys = [k[0] for k in screens['keys'] if k[1] == 'press']
    # stroj po zapnutí: poslední obraz před `RUN"`
    ready = [s for s in shots if s['us'] <= keys[0]][-1]
    text, cursor = rows(ready, font)
    banner = text[:cursor[1]]
    # po `RUN"`: výzva; po klávese a hlavičce souboru: `Loading PARADISE block 1`
    prompt = [s for s in shots if s['us'] <= keys[1]][-1]
    text, cursor = rows(prompt, font)
    command, press = text[len(banner)], text[len(banner) + 1]
    name = '%s block %d' % (header['name'], header['block'])
    whole = [s for s in shots if s['motor'] and (rows(s, font)[0] or [''] * 25)[len(banner) + 2].endswith(' ' + name)]
    found = whole[0]
    text, none = rows(whole[-1], font)
    loading = text[len(banner) + 2]
    if none is not None or text != rows(found, font)[0]:
        raise SystemExit('firmware po hlavičce souboru píše ještě něco: %r' % text)
    # ★ před startem binárního souboru firmware obraz smaže a vrátí pera
    cleared = [s for s in shots if s['us'] > found['us'] and not any(base64.b64decode(s['video']))]
    if not cleared or cleared[-1] is not shots[-1] or cleared[-1]['inks'][:14] != ready['inks'][:14]:
        raise SystemExit('firmware před startem souboru obraz nesmazal')
    if any(base64.b64decode(named['loader']['video'])):
        raise SystemExit('zavaděč nezačíná nad prázdným obrazem')
    out['firmware'] = {'mode': ready['mode'], 'border': ready['border'], 'inks': ready['inks'][:14],
                       # pera 14 a 15 po zapnutí blikají: dvojice barev
                       'flashing': sorted({(s['inks'][14], s['inks'][15]) for s in shots
                                           if s['us'] <= keys[0] and s['inks'][1] != s['inks'][0]}),
                       'banner': banner, 'command': command, 'pressPlay': press,
                       'loading': loading[:-len(name)]}
    q = L.loader_params()
    out['display'] = {'picture': display(named['loader'], q, 'screenMode1'),
                      'game': display(named['start'], q, 'screenMode0')}
    if display(named['screen'], q, 'screenMode1') != out['display']['picture']:
        raise SystemExit('obraz se během prvního bloku změnil')
    first = lambda test: next(s['us'] for s in shots if test(s))                 # noqa: E731
    times = screens['times']
    out['us'] = {'ready': first(lambda s: s['us'] > 500000 and rows(s, font)[1] is not None),
                 'command': keys[0], 'key': keys[1], 'found': found['us'], 'cleared': cleared[0]['us'],
                 'screenLoader': times['loader'], 'screen': times['screen'],
                 'programLoader': times['program'], 'start': times['start'], 'frame': S.FRAME_US}
    os.makedirs(args.dir, exist_ok=True)
    path = os.path.join(args.dir, 'tape.json')
    with open(path, 'w') as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    for kind in ('screen', 'program'):
        t = tape[kind]
        print('%s: pilot %d × %d, synchronizace %d + %d, data %d pulzů (%d jedniček), konec %.2f s'
              % (kind, t['pilotPulses'], t['pilotWidth'], t['sync1'], t['sync2'], t['dataPulses'],
                 t['onePulses'], t['us']['end'] / 1e6))
    print('firmware: %r' % out['firmware'])
    print('obraz: %r' % out['display'])
    print('-> %s' % os.path.relpath(path, L.ROOT))

    # úvodní obrázek: bajty prvního bloku bez skrytých částí videopaměti
    stored = base64.b64decode(record['screen']['stored'])
    size = S.SCREEN_END - S.SCREEN
    if record['screen']['firstAddress'] != S.SCREEN or stored[:size] != L.loading_screen():
        raise SystemExit('první blok není úvodní obrázek z kazety')
    picture = bytes(0 if S.hidden(S.SCREEN + i) else b for i, b in enumerate(stored[:size]))
    path = os.path.join(args.dir, 'loading.json')
    with open(path, 'w') as fh:
        json.dump({'note': 'úvodní obrázek kazety CPC: bajty prvního bloku pro videopaměť $C000, '
                           'skryté části nulové (tools/cpc/mktape.py)',
                   'address': S.SCREEN, 'visible': S.VISIBLE, 'picture': S.b64(picture)}, fh, indent=1)
        fh.write('\n')
    print('obrázek: %d B, z toho %d viditelných, nenulových %d -> %s'
          % (size, sum(1 for i in range(size) if not S.hidden(S.SCREEN + i)),
             sum(1 for b in picture if b), os.path.relpath(path, L.ROOT)))


if __name__ == '__main__':
    main()
