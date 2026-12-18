#!/usr/bin/env python3
"""Obrazovky originálu CPC mimo hru v simulátoru → `build/cpc/screen/`.

    ./tools/cpc/mksnapshot.py && ./tools/cpc/tracescreen.py

Pustí předlohu od startu programu (`build/cpc/state-start.pkl`, PC `$0103`)
a zastaví ji tam, kde je obrazovka hotová:

- **`start`**: vstup programu – co na obrazovce nechal zavaděč kazety
  (úvodní obrázek, teď v režimu 0 a s pery hry)
- **`scenery`** (`$3071`): po mazání `$5ED3` a 17 proudech tabulky `$2EFE`
  – kulisa úvodní obrazovky bez nápisů (palma, cedule, lev, tráva)
- **`title`** (`$2FA2`): po `$2F86` – `PARADISE` znaky 16 × 16 a tři řádky
  textu; pak už program jen čeká na klávesu a hraje (`$0116`)

Ke každé: videopaměť, režim, pera, rámeček a registry CRTC. `reads.json`:
adresy, které tisk četl dřív, než je zapsal – data programu (bez instrukcí)
a ★ **skryté části videopaměti** (znakové sady z bloku obrázku); čtení
viditelné videopaměti nebo bufferu `$A000` by byla chyba. `writes`: co
program zapsal mimo videopaměť (ukazatele, operandy, proměnné zvuku).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'screen')
SCENERY, TITLE = 0x3071, 0x2FA2
BUFFER = (0xA000, 0xC000)


def main():
    os.makedirs(OUT, exist_ok=True)
    m = S.machine('start')
    out = {'start': m.shot()}
    t0 = m.us
    m.run(stop={SCENERY}, limit_us=10_000_000)
    out['scenery'] = dict(m.shot(), us=m.us - t0)
    m.run(stop={TITLE}, limit_us=10_000_000)
    out['title'] = dict(m.shot(), us=m.us - t0)
    reads = m.data_reads() | m.hidden_reads()
    other = sorted(a for a in m.mem.reads - reads - S.code_bytes()
                   if not (a < 0x0100 and a in m.mem.written))
    if other:
        raise SystemExit('úvodní obrazovka čte mimo program a znakové sady: %s'
                         % ' '.join('$%04X' % a for a in other[:12]))
    if any(BUFFER[0] <= a < BUFFER[1] for a in m.mem.written):
        raise SystemExit('úvodní obrazovka píše do bufferu $A000')
    # stav v operandech instrukcí, který tisk čte
    out['operands'] = sorted(a for a in m.mem.reads & S.code_bytes() if a not in m.pcs_bytes())\
        if hasattr(m, 'pcs_bytes') else []
    out['writes'] = [[a, m.mem.ram[a]] for a in sorted(m.mem.written) if a < S.SCREEN]
    out['psg'] = [[r, v] for us, r, v in m.psg_log]
    json.dump(out, open(os.path.join(OUT, 'screens.json'), 'w'))
    json.dump({'title': sorted(reads)}, open(os.path.join(OUT, 'reads.json'), 'w'))
    print('kulisa po %.1f ms, úvod po %.1f ms' % (out['scenery']['us'] / 1000, out['title']['us'] / 1000))
    print('režim %d, CRTC %s, rámeček %d, pera %s' % (out['title']['mode'], out['title']['crtc'],
                                                    out['title']['border'], out['title']['inks']))
    print('%d čtených adres: %s' % (len(reads), ' '.join('$%04X-$%04X' % (a, b - 1) for a, b in S.segments(reads))))
    print('zápisy mimo videopaměť: %s' % ' '.join('$%04X=%02X' % (a, v) for a, v in out['writes']))
    print('zápisy do AY: %s' % ' '.join('R%d=%02X' % (r, v) for r, v in out['psg']))


if __name__ == '__main__':
    main()
