#!/usr/bin/env python3
"""Úvodní obrázek: kazeta × uložený soubor × videopaměť po nahrání × další
kazety.

    ./tools/matchloading.py [--write]

Obrázek je na kazetě **prvních 6912 B jediného turbo bloku** – blok jde od
`$4000` přes videopaměť rovnou do programu (`sources/docs/tape_layout.md`).
`--write` ho uloží jako `sources/media/screens/loading_screen.scr` + `.png`.
Kontroly:

1. uložený `.scr` proti bloku z kazety (6912 B),
2. blok proti videopaměti **simulovaného nahrání** pulz po pulzu na vstupu
   `$FF0A` (`build/threeweeks-loaded.z80`) – celá videopaměť, po textu
   `LOADING` z BASICu v ní nic nezbude,
3. blok proti videopaměti na startu programu `$F6A6`
   (`build/threeweeks.z80`) – rozpletení obrázek jen čte (26 dvojic bajtů),
4. blok ze souboru TAP proti bloku předlohy,
5. bloky obou kazet Erbe proti bloku předlohy – ★ obrázek je týž,
6. videopaměť simulovaného nahrání kazet Erbe (`build/erbe-loaded.z80`,
   `build/leyenda-loaded.z80`) proti bloku předlohy.

★ Program si obrázek **neschovává**: start `$F6A6` obrazovku hned maže
(`$A4C9`) a k obrázku se už nevrací – ve hře ani v menu není
(`sources/docs/disasm_notes.md`).
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L   # noqa: E402
sys.path.insert(0, L.RETRO)
from scr2png import scr_to_rgb, write_png   # noqa: E402

SCR = os.path.join(L.ROOT, 'sources', 'media', 'screens', 'loading_screen.scr')
N = L.SCREEN_LENGTH


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--write', action='store_true')
    args = ap.parse_args()
    pic = L.loading_screen()
    if args.write:
        os.makedirs(os.path.dirname(SCR), exist_ok=True)
        open(SCR, 'wb').write(pic)
        write_png(SCR[:-4] + '.png', scr_to_rgb(pic), 256, 2)
        print('zapsano %s + .png' % SCR)
    checks = fails = 0

    def report(name, a, b):
        nonlocal checks, fails
        d = [i for i in range(N) if a[i] != b[i]]
        checks += N
        fails += len(d)
        print('%-70s %5d kontrol, %d rozdilu' % (name, N, len(d)))

    if os.path.exists(SCR):
        report('1. loading_screen.scr x blok kazety', open(SCR, 'rb').read(), pic)
    else:
        print('1. chybi %s (--write)' % SCR)
    for p in (L.SNAPSHOT_LOADED, L.SNAPSHOT):
        if not os.path.exists(p):
            sys.exit('chybi %s - spust tools/mksnapshot.sh' % p)
    report('2. blok x videopamet po nahrani (vstup $%04X)' % L.ENTRY_LOADED,
           pic, L.ram(L.SNAPSHOT_LOADED))
    report('3. blok x videopamet na startu programu $%04X' % L.ENTRY, pic, L.ram(L.SNAPSHOT))
    for n, name, path in ((4, 'TAP', L.TAPE_TAP), (5, 'Erbe', L.TAPE_ERBE),
                          (5, 'Erbe Serie Leyenda', L.TAPE_ERBE_LEYENDA)):
        if os.path.exists(path):
            report('%d. blok kazety %s x blok predlohy' % (n, name), L.loading_screen(path), pic)
        else:
            print('%d. chybi %s' % (n, path))
    for prefix in ('erbe', 'leyenda'):
        p = os.path.join(L.BUILD, prefix + '-loaded.z80')
        if os.path.exists(p):
            report('6. videopamet po nahrani kazety %s x blok predlohy' % prefix, L.ram(p), pic)
        else:
            print('6. chybi %s – tools/mksnapshot.sh <kazeta> %s' % (p, prefix))
    print('\nmatchloading: %d kontrol, %d rozdilu' % (checks, fails))
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
