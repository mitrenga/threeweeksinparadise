#!/usr/bin/env python3
"""Obraz paměti z kazety bez pulzů a bez CPU proti simulovanému nahrání
a proti druhým svědkům programu.

    ./tools/matchimage.py

Akceptace M0 (`MILNIKY.md`). Kontroly, které musí dát **nulu**:

1. `twiplib.memory_image(stage='loaded')` (turbo blok od `$4000`) proti
   simulovanému nahrání pulz po pulzu kódem ROM a zavaděče
   (`build/threeweeks-loaded.z80`, tools/mksnapshot.sh) na vstupu `$FF0A` –
   celý blok `$4000`–`$FF22` (videopaměť, program, zavaděč, bajt součtu).
2. `twiplib.memory_image(stage='start')` (rozpletení obou vrstev výpočtem)
   proti simulaci dovedené na start programu `$F6A6`
   (`build/threeweeks.z80`) – rozpletení tam provedl simulovaný procesor
   včetně registru R. Týž blok a návratová adresa na `$FFFE`.
3. **Druhý svědek – soubor TAP** (jiný převod téže kazety, zavaděč
   záplatovaný na ROM): jeho blok bez pulzů proti obrazu předlohy, zamíchaný
   i rozpletený.
4. **Třetí svědek – vydání Erbe** (dva soubory TZX, dva převody): obraz bez
   pulzů jednoho proti druhému a simulované nahrání obou
   (`tools/mksnapshot.sh <kazeta> erbe|leyenda`) proti obrazu Erbe.
5. **Čtvrtý svědek – snapshot vložený v nahrávce RZX** proti obrazu vydání
   Erbe: ★ nahrávka je z kazety Erbe (sedí i zbytky ze stroje, na kterém se
   kazeta ukládala). Snapshot stojí v úvodní hudbě; program do té doby
   zapsal v celém rozsahu `$5B00`–`$FF22` jediný bajt (`RZX_WRITTEN`).

A porovnání, které nulu dát nemůže a do kontrol se nepočítá:

6. vydání Erbe proti předloze (Mikro-Gen) – vypíše úseky, kde se liší. ★ Liší
   se jen v **zbytcích systémových proměnných a BASICu** stroje, na kterém
   se obraz paměti ukládal (`$5C00`–`$5FBF`, `$677A`–`$67B7`), a v bajtu
   součtu; kód a data hry jsou tytéž (`sources/docs/tape_layout.md` §5).
   Že hra ty úseky nečte dřív, než je zapíše, dokládá `tools/playrzx.py
   --image` (nahrávka z Erbe přehraná nad předlohou).
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L   # noqa: E402

# ★ jediný bajt za videopamětí, který se od startu po místo snapshotu nahrávky
# změnil: `$5B00` = `$46` – mazání obrazovky `$A4C9` plní atributy po osmi
# `LDI` a poslední zápis přeteče o bajt za `$5AFF` (disasm_notes.md §2)
RZX_WRITTEN = (0x5B00,)


def diff(a, b, lo, hi, skip=()):
    """Adresy z `lo`..`hi`-1, kde se 64K obrazy liší."""
    return [x for x in range(lo, hi) if a[x] != b[x] and x not in skip]


def spans(addrs, gap=1):
    out = []
    for a in addrs:
        if out and a - out[-1][1] <= gap:
            out[-1][1] = a
        else:
            out.append([a, a])
    return out


def main():
    checks = fails = 0

    def report(name, a, b, areas, skip=()):
        nonlocal checks, fails
        for what, lo, hi in areas:
            d = diff(a, b, lo, hi, skip)
            n = hi - lo - sum(1 for x in skip if lo <= x < hi)
            checks += n
            fails += len(d)
            print('%-62s %-22s %6d kontrol, %d rozdilu'
                  % (name, '%s $%04X-$%04X' % (what, lo, hi - 1), n, len(d)))
            for s, e in spans(d)[:12]:
                print('    $%04X-$%04X' % (s, e))

    for p in (L.SNAPSHOT, L.SNAPSHOT_LOADED):
        if not os.path.exists(p):
            sys.exit('chybi %s - spust tools/mksnapshot.sh' % p)
    y = L.layout()
    assert (y['block'], y['blockEnd'], y['code'], y['codeEnd'], y['entryLoaded'], y['start'],
            y['loader']['address']) == \
        (L.BLOCK, L.BLOCK_END, L.CODE, L.CODE_END, L.ENTRY_LOADED, L.ENTRY, L.LOADER), \
        'konstanty twiplib nesedi s kazetou'
    block = [('blok', L.BLOCK, L.BLOCK_END)]
    stack = [('navrat', 0xFFFE, 0x10000)]

    loaded = L.memory_image(stage='loaded')
    start = L.memory_image(stage='start')
    for path, pc in ((L.SNAPSHOT_LOADED, L.ENTRY_LOADED), (L.SNAPSHOT, L.ENTRY)):
        if L.snapshot_info(path).pc != pc:
            sys.exit('%s neni na $%04X' % (path, pc))
    report('1. bez pulzu x simulovane nahrani, vstup $%04X' % L.ENTRY_LOADED,
           loaded, L.memory64(L.SNAPSHOT_LOADED), block)
    report('2. rozpleteni vypoctem x simulovany procesor, start $%04X' % L.ENTRY,
           start, L.memory64(L.SNAPSHOT), block + stack)

    if os.path.exists(L.TAPE_TAP):
        report('3. TAP bez pulzu x predloha, zamichane',
               L.memory_image(L.TAPE_TAP, 'loaded'), loaded, block)
        report('3. TAP bez pulzu x predloha, rozpletene',
               L.memory_image(L.TAPE_TAP, 'start'), start, block)
    else:
        print('3. chybi %s' % L.TAPE_TAP)

    erbe = None
    if os.path.exists(L.TAPE_ERBE) and os.path.exists(L.TAPE_ERBE_LEYENDA):
        erbe_loaded = L.memory_image(L.TAPE_ERBE, 'loaded')
        erbe = L.memory_image(L.TAPE_ERBE, 'start')
        report('4. Erbe Serie Leyenda bez pulzu x Erbe, zamichane',
               L.memory_image(L.TAPE_ERBE_LEYENDA, 'loaded'), erbe_loaded, block)
        for prefix in ('erbe', 'leyenda'):
            a, b = (os.path.join(L.BUILD, prefix + s) for s in ('-loaded.z80', '.z80'))
            if os.path.exists(a) and os.path.exists(b):
                report('4. %s simulovane nahrani x Erbe bez pulzu, zamichane' % prefix,
                       L.memory64(a), erbe_loaded, block)
                report('4. %s simulovane nahrani x Erbe bez pulzu, rozpletene' % prefix,
                       L.memory64(b), erbe, block + stack)
            else:
                print('4. chybi %s – tools/mksnapshot.sh <kazeta> %s' % (b, prefix))
    else:
        print('4. chybi kazety Erbe')

    if os.path.exists(L.RZX) and erbe:
        ext, data = L.rzx_snapshot()
        ram, info = L.snapshot_from_bytes(data, ext)
        report('5. snapshot nahravky RZX (PC $%04X) x Erbe rozpletene' % info.pc,
               L.rom48() + ram, erbe, [('program', 0x5B00, L.BLOCK_END)], RZX_WRITTEN)
    else:
        print('5. chybi %s' % L.RZX)

    if erbe:
        d = diff(erbe, start, L.BLOCK, L.BLOCK_END)
        print('\n6. vydani Erbe x predloha (nepocita se): jinak %d B z %d'
              % (len(d), L.BLOCK_END - L.BLOCK))
        for s, e in spans(d, 8):
            print('    $%04X-$%04X  %4d B jinak' % (s, e, sum(1 for x in d if s <= x <= e)))

    print('\nmatchimage: %d kontrol, %d rozdilu' % (checks, fails))
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
