#!/usr/bin/env python3
"""Kde originál drží stav: které bajty programu `$5B80`–`$FF22` se za běhu mění.

    ./tools/tracestate.py [běh ...]        # výchozí: rzx walk action special

Přehraje nahrávku RZX (`rzx` – celá hra do konce) a skriptované běhy
originálu (`RUNS` z `tools/mkasm.py`) a po každém snímku porovná program
s obrazem po rozpletení. Změněné adresy roztřídí podle mapy kódu
(`sources/asm/code.map`): bajt **uvnitř instrukce** je samomodifikující se
kód (stav v operandu, nebo přepsaný operační kód), ostatní jsou proměnné,
buffery a tabulky. Podklad pro rozhodnutí o stylu převodu
(`sources/docs/disasm_notes.md` §7).

★ Nahrávka je z kazety Erbe; ta se od předlohy liší jen v bufferu obrazu
`$5B00`–`$6AFF` (`tools/matchimage.py`), takže se porovnává s obrazem Erbe.
"""
import os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L      # noqa: E402
import mkasm             # noqa: E402
import playtrace         # noqa: E402
import playrzx           # noqa: E402

LO, HI = L.CODE, L.BLOCK_END


def instructions(mem):
    """Adresa → začátek instrukce, pro každý bajt instrukcí z mapy kódu."""
    inside = {}
    with open(os.path.join(HERE, '..', 'sources', 'asm', 'code.map')) as f:
        for line in f:
            a = int(line.strip()[1:], 16)
            n = len(L.disassemble(mem, a, a + 1)[0].split()[1]) // 2
            for i in range(n):
                inside[a + i] = a
    return inside


def groups(addresses, gap=1):
    out = []
    for a in sorted(addresses):
        if out and a <= out[-1][1] + gap:
            out[-1][1] = a
        else:
            out.append([a, a])
    return out


def main():
    names = sys.argv[1:] or ['rzx', 'walk', 'action', 'special']
    mem = L.memory_image()
    changed = set()
    frames = 0

    def collect(name, length, base_image, play):
        nonlocal frames
        base = int.from_bytes(base_image[LO:HI], 'big')
        mask = [0]

        def on_memory(memory):
            mask[0] |= int.from_bytes(bytes(memory[LO:HI]), 'big') ^ base

        play(on_memory)
        diff = mask[0].to_bytes(HI - LO, 'big')
        mine = set(LO + i for i, v in enumerate(diff) if v)
        print('%-10s %6d snímků, změněných adres %d' % (name, length, len(mine)))
        changed.update(mine)
        frames += length

    if 'rzx' in names:
        with tempfile.TemporaryDirectory() as tmp:
            collect('rzx', 75688, L.memory_image(L.TAPE_ERBE),
                    lambda f: playrzx.play(out=tmp, every=0,
                                           on_frame=lambda frame, scr, ctx: f(ctx.simulator.memory)))
    for name, script, length in mkasm.RUNS:
        if name not in names:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            collect(name, length, mem,
                    lambda f: playtrace.run(L.SNAPSHOT, length, tmp, None,
                                            playtrace.parse_script(script), (), None,
                                            lambda frame, memory: f(memory)))
    inside = instructions(mem)
    code = sorted(a for a in changed if a in inside)
    data = sorted(a for a in changed if a not in inside)
    print('\ncelkem %d snímků, změněných adres %d: v instrukcích %d, v datech %d'
          % (frames, len(changed), len(code), len(data)))
    print('\nSTAV V INSTRUKCÍCH (adresa bajtu ← instrukce); souvislý úsek od 16 B je')
    print('kód přepsaný celý (jednorázový kód pod bufferem) a vypíše se jen rozsahem:')
    for a, b in groups(code):
        if b - a + 1 >= 16:
            print('  $%04X–$%04X  %4d B  přepsaný kód' % (a, b, b - a + 1))
            continue
        for x in range(a, b + 1):
            s = inside[x]
            print('  $%04X  %s  %s' % (x, 'operační kód' if x == s else 'operand     ',
                                       L.disassemble(mem, s, s + 1)[0]))
    print('\nSTAV V DATECH (úseky s mezerami do 8 B; kolik bajtů se v nich mění):')
    for a, b in groups(data, 9):
        print('  $%04X–$%04X  %4d B, z toho se mění %d'
              % (a, b, b - a + 1, sum(1 for x in data if a <= x <= b)))


if __name__ == '__main__':
    main()
