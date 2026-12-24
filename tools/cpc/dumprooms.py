#!/usr/bin/env python3
"""Místnosti z programu CPC → `data/cpc/rooms.json`.

    ./tools/cpc/tracerooms.py && ./tools/cpc/tracesprites.py && ./tools/cpc/tracepanel.py && ./tools/cpc/dumprooms.py [--dir data/cpc]

Co stavba místnosti `$4B3B` a průchod scény potřebují
(`sources/docs/cpc/disasm_notes.md`):

- `$47F1`: ukazatele na seznamy 31 místností (místnosti 8–11 mají týž
  seznam, místnost 21 seznam místnosti 2)
- `$3FCD`–`$4467`: seznamy, každý končí `$FF`; seznam = trojice (sloupec,
  řádek, prvek) a podmínky `$FE n v`
- `$10D8`: ukazatele na prvky – proudy tiskové rutiny `$5F11`, tištěné do
  bufferu znakem `$6D43`
- znakové sady, na které proudy přepínají kódem `$FB` – ★ většina leží ve
  **skrytých částech videopaměti** (přišly s blokem obrázku)
- `$594B`: 20 předmětů – bod, řádek, místnost (bit 7 příznak); start hry
  z nich staví tabulku `$0095`
- `$5AB6`, `$5AF4`: tabulky rutin místností (31 + 31 slov). ★ Rutiny samy
  jsou kód CPC-M4 / CPC-M5; převod CPC-M2 je nevolá
- **stav v programu**: příznak zrcadlení Wallyho `$2E79` (na kazetě 1),
  ukazatele front a seznamů `$3236`, `$6507`, `$6DAA`, `$6EFC`–`$6EFE`
- `variables`: ★ paměť pod programem, kterou hra čte dřív, než ji zapíše
  (`$0092`, `$0094`) – po nahrání z kazety nula

Tabulky a seznamy se berou celé, průchodem dat. Proudy prvků a **znaky,
které se z každé sady opravdu tisknou**, jsou to, co originál při stavbě
všech 31 místností (ve všech variantách příznaků a při přechodech) a při
tisku z front četl – `build/cpc/{rooms,sprites}/reads.json`; průchod seznamů
tu kontroluje, že v přečteném nic nechybí. Sprity a tabulka řádků jsou
v `sprites.json`, panel v `panel.json`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpsprites, dumppanel, tracerooms                         # noqa: E402

L = S.L
ROOMS, TABLE, PIECES, OBJECTS, WORDS = 31, 0x47F1, 0x10D8, 0x594B, 0x48DB
ROUTINES_AFTER, ROUTINES_BEFORE, EMPTY = 0x5AB6, 0x5AF4, 0x47E7
# proměnné hry pod programem: stav, ne data
LOW = (0x0000, 0x0100)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    M = L.memory_image()
    word = lambda a: M[a] | M[a + 1] << 8
    load = lambda name: set(json.load(open(os.path.join(L.BUILD, name, 'reads.json'))))
    game = load('rooms') | load('panel')
    reads = game | load('sprites')
    elsewhere = dumpsprites.parts() + dumppanel.parts()
    inside = dumppanel.inside
    # ★ co hra čte pod programem dřív, než to zapíše; záznam spritů tam čte
    # polohy, které mu zapsal nástroj – ty sem nepatří
    start = S.machine('start')
    variables = [[a, start.peek(a)] for a in sorted(game) if LOW[0] <= a < LOW[1]]
    reads = {a for a in reads if not inside(a, elsewhere) and not LOW[0] <= a < LOW[1]
             and not dumpsprites.AREA[0] <= a < dumpsprites.AREA[1]}

    # průchod seznamů: co musí být přečtené
    lists, used, flags = {}, set(), {}
    for room in range(ROOMS):
        start_at = word(TABLE + 2 * room)
        if start_at in lists:
            continue
        p, items, conds = start_at, 0, []
        while M[p] != 0xFF:
            if M[p] == 0xFE:
                address = word(WORDS + 2 * M[p + 1])
                conds.append([address, M[p + 2]])
                flags.setdefault(address, []).append(room)
            else:
                used.add(M[p + 2])
                items += 1
            p += 3
        lists[start_at] = {'list': start_at, 'end': p + 1, 'items': items, 'conditions': conds}
    lo, hi = min(lists), max(e['end'] for e in lists.values())
    rooms = []
    for room in range(ROOMS):
        entry = {k: v for k, v in lists[word(TABLE + 2 * room)].items() if k != 'end'}
        entry.update({'room': room, 'before': word(ROUTINES_BEFORE + 2 * room),
                      'after': word(ROUTINES_AFTER + 2 * room)})
        rooms.append(entry)
    need = set()
    for piece in used:
        need.update((PIECES + 2 * piece, PIECES + 2 * piece + 1))
    whole = [(TABLE, TABLE + 2 * ROOMS, 'roomListTable'),                       # ukazatele na seznamy 31 místností
             (lo, hi, 'roomLists'),                                             # seznamy místností
             (PIECES, PIECES + 2 * (max(used) + 1), 'roomPieces'),              # ukazatele na prvky místností
             (OBJECTS, OBJECTS + 60, 'objectPlaces'),                           # 20 předmětů: bod, řádek, místnost
             (ROUTINES_AFTER, ROUTINES_AFTER + 2 * ROOMS, 'roomRoutinesAfter'),     # rutiny místností po Wallym
             (ROUTINES_BEFORE, ROUTINES_BEFORE + 2 * ROOMS, 'roomRoutinesBefore')]  # rutiny místností před Wallym
    missing = need - (reads | {a for a in range(PIECES, PIECES + 2 * (max(used) + 1))} & load('rooms'))
    if missing:
        raise SystemExit('stavba nečetla %d bajtů ukazatelů na prvky, např. $%04X'
                         % (len(missing), min(missing)))
    whole = [part for part in whole if not inside(part[0], elsewhere)]
    parts = list(whole)
    hidden = 0
    for a, b in S.segments({a for a in reads if not inside(a, whole)}):
        if a >= S.SCREEN:
            hidden += b - a
            parts.append((a, b, 'roomCharset'))             # znaková sada ve skryté části videopaměti
        else:
            parts.append((a, b, 'roomStreams'))             # proudy prvků, znaky, které tisknou, a stav v programu
    S.MEMORY.check([(S.variable_key(a), a) for a, _ in variables])
    S.data_file(os.path.join(args.dir, 'rooms.json'), parts,
                {'variables': [{'key': S.variable_key(a), 'value': v} for a, v in variables]})
    print('%d místností, %d seznamů, %d prvků, příznaky %s, ze skryté videopaměti %d B, pod programem %s'
          % (ROOMS, len(lists), len(used), ['$%04X' % a for a in sorted(flags)], hidden,
             ['$%04X=%d' % (a, v) for a, v in variables]))


if __name__ == '__main__':
    main()
