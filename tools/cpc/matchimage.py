#!/usr/bin/env python3
"""Obraz paměti z kazety CPC bez pulzů a bez CPU proti nahrání pulz po pulzu
a proti druhému svědkovi (disk).

    tools/cpc/matchimage.py [--errors]

Akceptace CPC-M0 (`MILNIKY.md`). Kontroly, které musí dát **nulu**:

1. `twipcpclib.memory_image()` ve třech okamžicích (`loader`, `screen`,
   `start`) proti **simulátoru** – ROM firmwaru čte hlavičku a data 1000
   baud, zavaděč originálu oba své bloky, pulz po pulzu
   (`build/cpc/sim-*.bin`, `tools/cpc/mksnapshot.py`): zavaděč na obou
   adresách (i s přepsanými operandy), obrázek, program, oba bajty součtu.
2. Totéž proti **MAME** `cpc464` (`build/cpc/mame-*.bin`,
   `mksnapshot.py --mame`) – jiný emulátor, jiný procesor, jiný model pásky.
3. **Disk**: `PARADISE.BIN` proti programu z kazety; obrázek z `PARAISO.SCN`
   proti obrázku z kazety (souboru chybí poslední bajt); pera obou režimů
   v kódu disku proti tabulkám zavaděče kazety.

`--errors`: zkouška záměrnou chybou – každá z chyb vnesených do čtení
kazety musí dát aspoň jeden rozdíl.
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twipcpclib as L                                            # noqa: E402

SCN_PICTURE = 0x5D              # obrázek v `PARAISO.SCN` (za kódem a pery)
SCN_INKS = 0x4D                 # pera režimu 1 v `PARAISO.SCN`
BIN_INKS = 0x55                 # pera režimu 0 v `PARAISO.BIN`


def regions(stage, q):
    if stage == 'loader':
        return [(q['load'], q['load'] + 770, 'zavaděč')]
    out = [(q['address'] + (1 if stage == 'start' else 0), q['address'] + q['size'],
            'zavaděč po přesunu' + (' a přepsání' if stage == 'start' else '')),
           (L.SCREEN[0], L.SCREEN[1], 'úvodní obrázek'),
           (0x0000, 0x0001, 'bajt součtu obrázku')]
    if stage == 'start':
        out.append((L.PROGRAM[0], L.PROGRAM[1], 'program'))
        out.append((L.PROGRAM[1], L.PROGRAM[1] + 1, 'bajt součtu programu'))
    return out


def compare(image_of=L.memory_image, quiet=False, params=L.loader_params):
    q = params()
    checks = diffs = 0
    for witness in ('sim', 'mame'):
        for stage in ('loader', 'screen', 'start'):
            path = os.path.join(L.BUILD, '%s-%s.bin' % (witness, stage))
            if not os.path.exists(path):
                raise SystemExit('chybí %s – pusť tools/cpc/mksnapshot.py%s'
                                 % (os.path.relpath(path, L.ROOT), ' --mame' if witness == 'mame' else ''))
            ram = open(path, 'rb').read()
            image = image_of(stage)
            for lo, hi, what in regions(stage, q):
                bad = [a for a in range(lo, hi) if ram[a] != image[a]]
                checks += hi - lo
                diffs += len(bad)
                if not quiet:
                    print('%-4s %-6s $%04X-$%04X %-28s %6d B  %d rozdílů%s'
                          % (witness, stage, lo, hi - 1, what, hi - lo, len(bad),
                             '  od $%04X' % bad[0] if bad else ''))
    disk = L.amsdos_files()
    image = image_of('start')
    h, data = disk['PARADISE.BIN']
    pairs = [('disk PARADISE.BIN proti programu', data, image[h['address']:h['address'] + len(data)])]
    if (h['address'], h['address'] + len(data), h['entry']) != (L.PROGRAM[0], L.PROGRAM[1], q['entry']):
        diffs += 1
    checks += 1
    h, scn = disk['PARAISO.SCN']
    picture = scn[SCN_PICTURE:]
    pairs.append(('disk PARAISO.SCN proti obrázku', picture, image[L.SCREEN[0]:L.SCREEN[0] + len(picture)]))
    pairs.append(('pera režimu 1: disk proti zavaděči', scn[SCN_INKS:SCN_INKS + 16], q['screenMode1Inks']))
    h, code = disk['PARAISO.BIN']
    pairs.append(('pera režimu 0: disk proti zavaděči', code[BIN_INKS:BIN_INKS + 16], q['screenMode0Inks']))
    for what, a, b in pairs:
        bad = [k for k in range(len(a)) if a[k] != b[k]]
        checks += len(a)
        diffs += len(bad)
        if not quiet:
            print('%-40s %6d B  %d rozdílů' % (what, len(a), len(bad)))
    return checks, diffs


def informative():
    h, scn = L.amsdos_files()['PARAISO.SCN']
    print('\nPARAISO.SCN: obrázek má %d B z %d (chybí poslední bajt $FFFF)'
          % (len(scn) - SCN_PICTURE, L.SCREEN[1] - L.SCREEN[0]))


def errors():
    """Chyby vnesené do obrazu bez pulzů; každá musí být vidět."""
    def flip(stage, addr):
        def image(s):
            m = L.memory_image(s)
            if s == stage:
                m[addr] ^= 1
            return m
        return image

    def shifted(s):
        m = L.memory_image(s)
        if s == 'start':
            m[L.PROGRAM[0] + 1:L.PROGRAM[1]] = m[L.PROGRAM[0]:L.PROGRAM[1] - 1]
        return m

    def no_move(s):
        m = L.memory_image(s)
        if s != 'loader':
            m[L.LOADER:L.LOADER + 0x1AF] = bytes(0x1AF)
        return m

    def no_patch(s):
        m = L.memory_image(s)
        if s == 'start':
            q = L.loader_params()
            a = q['operands']['count']
            m[a], m[a + 1] = q['count'] & 255, q['count'] >> 8
        return m

    def no_wrap(s):
        m = L.memory_image(s)
        if s != 'loader':
            m[0] = 0 if m[0] else 1
        return m

    def inks():
        q = L.loader_params()
        q['screenMode0Inks'] = bytes([q['screenMode0Inks'][0] ^ 1]) + q['screenMode0Inks'][1:]
        return q

    cases = [('bit v zavaděči na $2000', flip('loader', 0x2040), None),
             ('bit na konci souboru zavaděče', flip('loader', 0x2301), None),
             ('bit v zavaděči na $A000', flip('screen', 0xA040), None),
             ('bit na začátku obrázku', flip('screen', 0xC000), None),
             ('bit na konci obrázku', flip('screen', 0xFFFF), None),
             ('bajt součtu obrázku jinde než na $0000', no_wrap, None),
             ('bit na začátku programu', flip('start', L.PROGRAM[0]), None),
             ('bit na konci programu', flip('start', L.PROGRAM[1] - 1), None),
             ('bit součtu programu na $A000', flip('start', 0xA000), None),
             ('program o bajt posunutý', shifted, None),
             ('zavaděč nepřesunutý', no_move, None),
             ('zavaděč bez přepsaného počtu', no_patch, None),
             ('jiné pero režimu 0', L.memory_image, inks)]
    found = 0
    for name, image, params in cases:
        checks, diffs = compare(image, quiet=True, params=params or L.loader_params)
        print('%-40s %s (%d rozdílů)' % (name, 'nalezeno' if diffs else 'NENALEZENO', diffs))
        found += 1 if diffs else 0
    print('zkouška chybami: %d z %d' % (found, len(cases)))
    return found == len(cases)


if __name__ == '__main__':
    if '--errors' in sys.argv:
        sys.exit(0 if errors() else 1)
    checks, diffs = compare()
    informative()
    print('\nmatchimage: %d kontrol / %d rozdílů' % (checks, diffs))
    sys.exit(1 if diffs else 0)
