#!/usr/bin/env python3
"""Disassembly hry Three Weeks in Paradise: obraz paměti → mapa kódu → SkoolKit `.ctl` → `.skool`.

    ./tools/mkasm.py                 # sources/asm/threeweeks.skool z .ctl
    ./tools/mkasm.py --coverage      # sources/asm/coverage.map z nahrávky RZX a běhů RUNS
    ./tools/mkasm.py --code-map      # sources/asm/code.map: pokrytí + statický průchod
    ./tools/mkasm.py --ctl-from-map [--force]

Vstupem je RAM na startu programu `$F6A6` po rozpletení
(`build/threeweeks.z80`, tools/mksnapshot.sh); program je `$5B80`–`$FE2F`,
za ním zavaděč `$FE46`–`$FF09` a vstup z bloku `$FF0A`
(`sources/docs/tape_layout.md`).

`--coverage` sestaví mapu provedených adres z **nahrávky RZX** (celá hra do
konce, `tools/playrzx.py`; je z kazety Erbe, kód je týž – `matchimage`)
a ze skriptovaných běhů `RUNS` (tools/playtrace.py: menu, volby ovládání,
klávesy, které nahrávka nepoužila). `--code-map` k pokrytí přidá **statický
průchod**: od každé provedené instrukce a od vstupů `ENTRIES` jde po `CALL`
/ `JP` / `JR` / `DJNZ` dál, takže zachytí i větve, které běhy neprovedly.
Nepřímé skoky (`JP (HL)`, tabulky) statický průchod nevidí – ty dodává
pokrytí a `TABLES`.

`sources/asm/threeweeks.ctl` je ručně udržovaný podklad: první podobu vyrobí
`--ctl-from-map` ze SkoolKit `sna2ctl.py`, co je ručně, se dopisuje a **znovu
se negeneruje** (bez `--force` to nástroj odmítne). `threeweeks.skool` se
z `.ctl` dělá vždycky znovu.
"""
import argparse, os, re, subprocess, sys, types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L   # noqa: E402

ORG = L.CODE
SNAPSHOT = L.SNAPSHOT
ASM = os.path.join(L.ROOT, 'sources', 'asm')
CTL = os.path.join(ASM, 'threeweeks.ctl')
SKOOL = os.path.join(ASM, 'threeweeks.skool')
COVERAGE = os.path.join(ASM, 'coverage.map')
CODEMAP = os.path.join(ASM, 'code.map')
BIN = os.path.join(L.BUILD, 'threeweeks_code.bin')
SCRIPTS = os.path.join(L.SKOOLKIT, 'skoolkit-10.1.data', 'scripts')

END = L.BLOCK_END           # program, zavaděč a vstup z bloku

# ★ klávesy (sources/docs/hw_notes.md): úvodní obrazovku s gorilou přeskočí
# libovolná klávesa (čeká se na její puštění), druhá klávesa ukončí hudbu;
# v menu `1` Sinclair, `2` Kempston, `3` klávesnice, `4` start. Ve hře:
# horní řada písmen střídavě vlevo / vpravo, spodní řada skok, `A`–`ENTER`
# akce, `1` `2` předměty, `3` barva, `4` pauza, `5` hudba, CAPS + SPACE menu.
# (jméno, skript kláves, snímků)
TITLE = '300:320:SPACE,500:900:SPACE,'
START = TITLE + '1000:1020:4,'
T0 = 1300                    # první snímek, kdy hra jistě běží


def _walk(pattern, start=T0, step=60, hold=45, count=400):
    return ','.join('%d:%d:%s' % (start + step * i, start + step * i + hold,
                                  pattern[i % len(pattern)]) for i in range(count))


def _taps(key, start=T0, end=24000, every=37, hold=5):
    return ','.join('%d:%d:%s' % (a, a + hold, key) for a in range(start, end, every))


RUNS = [
    ('title', '', 12000),
    ('idle', START, 30000),
    ('right', START + '%d:30000:P' % T0, 30000),
    ('left', START + '%d:30000:O' % T0, 30000),
    ('rightjump', START + '%d:24000:P,' % T0 + _taps('M'), 24000),
    ('leftjump', START + '%d:24000:O,' % T0 + _taps('M'), 24000),
    ('walk', START + _walk('PPOPPPOOPO') + ',' + _taps('M', every=91), 24000),
    ('walk2', START + _walk('OOPOOOPPOP', step=140, hold=120) + ',' + _taps('SPACE', every=53), 24000),
    ('action', START + _walk('PPOPPPOOPO') + ',' + _taps('ENTER', every=71)
     + ',' + _taps('1', every=211) + ',' + _taps('2', every=307), 24000),
    ('special', START + _walk('OPPO') + ',' + _taps('3', every=401, hold=20)
     + ',' + _taps('5', every=997, hold=20) + ',' + _taps('4', every=1499, hold=20)
     + ',' + _taps('A', every=1777, hold=20), 24000),
    ('break', START + '%d:%d:P,3000:3040:CAPS,3000:3040:SPACE,3600:3620:4' % (T0, 2900), 6000),
    ('sinclair', TITLE + '1000:1020:1,1100:1120:4,' + _walk('768', step=50, hold=30, count=200)
     + ',' + _taps('0', end=12000, every=97), 12000),
    ('kempston', TITLE + '1000:1020:2,1100:1120:4', 6000),
    ('keyboard', TITLE + '1000:1020:1,1100:1120:3,1200:1220:4,' + _walk('QWERTYUIOP', count=150), 12000),
]

# vstupy, které nejsou cílem přímého skoku: start programu, vstup z bloku,
# zavaděč a rozplétací rutina se svým voláním
ENTRIES = (L.ENTRY, L.ENTRY_LOADED, L.LOADER, 0x5B80, 0x5B94)

# ★ tabulky adres rutin, na které se skáče nepřímo (disasm_notes.md)
# (adresa tabulky, počet slov)
TABLES = ((0xBE94, 4), (0xBE9C, 19), (0xE69A, 31), (0xE6D8, 31))


def table_entries(mem):
    out = []
    for addr, count in TABLES:
        out += [mem[addr + 2 * i] | (mem[addr + 2 * i + 1] << 8) for i in range(count)]
    return out


# ★ doložené rutiny (sources/docs/disasm_notes.md); doplňují se ručně do .ctl
NAMES = {
    0x5B80: ('UNSCRAMBLE', 'Rozpletení programu registrem R (tape_layout.md §4)'),
    0xF6A6: ('START', 'Start po rozpletení: úvodní obrazovka s gorilou, hudba, JP $BBA5'),
    0xBBA5: ('MENU', 'SP = 0, menu ovládání, start hry'),
    0xBBBA: ('MAINLOOP', 'Hlavní smyčka hry – na snímek nečeká'),
    0xFE46: ('LOADER', 'Zavaděč turbo bloku (kopie z BASICu; tape_layout.md §3)'),
    0xFF0A: ('ENTRY', 'Vstup z bloku: XOR úvodním obrázkem (tape_layout.md §4)'),
}


def run(script, *args, out=None):
    env = dict(os.environ, PYTHONPATH=L.SKOOLKIT)
    res = subprocess.run([sys.executable, os.path.join(SCRIPTS, script), *args],
                         env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         check=True)
    if out:
        open(out, 'wb').write(res.stdout)
    return res.stdout


def read_map(path):
    return {int(l[1:5], 16) for l in open(path) if l.startswith('$')}


def coverage():
    """Provedené adresy ze všech běhů RUNS."""
    import contextlib, io
    import playtrace, playrzx
    addrs = set()
    path = os.path.join(L.BUILD, 'coverage', 'rzx.map')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with contextlib.redirect_stdout(io.StringIO()):
        playrzx.play(out=os.path.join(L.BUILD, 'coverage'), every=0, map_path=path)
    addrs = read_map(path)
    print('  %-9s %5d snimku, %5d adres' % ('RZX', 75688, len(addrs)))
    for name, script, frames in RUNS:
        path = os.path.join(L.BUILD, 'coverage', name + '.map')
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with contextlib.redirect_stdout(io.StringIO()):
            playtrace.run(SNAPSHOT, frames, os.path.dirname(path), path,
                          playtrace.parse_script(script), (), None)
        got = read_map(path)
        print('  %-9s %5d snimku, %5d adres, novych %d' % (name, frames, len(got), len(got - addrs)))
        addrs |= got
    open(COVERAGE, 'w').write(''.join('$%04X\n' % a for a in sorted(addrs)))
    print('zapsano %s (%d adres, ROM %d)' % (
        COVERAGE, len(addrs), sum(1 for a in addrs if a < 0x4000)))


def static_closure(mem, starts, cut=()):
    """{adresa instrukce: délka} — statický průchod od `starts`; do adres
    `cut` se nevstupuje."""
    L.skoolkit_path()
    from skoolkit.disassembler import Disassembler

    class Instr:
        def __init__(self, address, operation, data):
            self.address, self.operation, self.bytes = address, operation, data
            self.variant = 0

    cfg = types.SimpleNamespace(asm_hex=True, asm_lower=False, defb_size=8, defm_size=66,
                                defw_size=1, handle_rst=False, imaker=Instr, opcodes='',
                                wrap=False)
    dis = Disassembler(list(mem), cfg)
    seen, todo = {}, list(starts)
    while todo:
        a = todo.pop()
        while a not in seen and a not in cut and ORG <= a < END:
            i = dis.disassemble(a, min(a + 4, 0x10000), 'h')[0]
            op = i.operation
            seen[a] = len(i.bytes)
            m = re.search(r'\$([0-9A-F]{4})$', op)
            if m and op.startswith(('CALL', 'JP ', 'JR ', 'DJNZ')):
                todo.append(int(m.group(1), 16))
            if op in ('RET', 'RETI', 'RETN') or op.startswith('JP (') \
                    or (op.startswith(('JP ', 'JR ')) and ',' not in op):
                break
            a += len(i.bytes)
    return seen


def code_map():
    mem = L.memory64(SNAPSHOT)
    cov = {a for a in read_map(COVERAGE) if ORG <= a < END}
    seen = static_closure(mem, sorted(cov) + list(ENTRIES) + table_entries(mem))
    code = bytearray(0x10000)
    for a, n in seen.items():
        for k in range(n):
            code[a + k] = 1
    open(CODEMAP, 'w').write(''.join('$%04X\n' % a for a in sorted(seen)))
    covered = sum(seen[a] for a in cov if a in seen)
    total = END - ORG
    print('zapsano %s: %d instrukci, %d B kodu z %d B programu ($%04X-$%04X) = %.1f %%'
          % (CODEMAP, len(seen), sum(code), total, ORG, END - 1, 100.0 * sum(code) / total))
    print('  z toho provedeno v bezich: %d instrukci, %d B' % (len(cov), covered))
    # souvislé úseky kódu a dat
    spans, a = [], ORG
    while a < END:
        b = a
        while b < END and code[b] == code[a]:
            b += 1
        spans.append((a, b - 1, code[a]))
        a = b
    big = [(s, e, c) for s, e, c in spans if e - s + 1 >= 256]
    print('  useky >= 256 B:')
    for s, e, c in big:
        print('    $%04X-$%04X %6d B  %s' % (s, e, e - s + 1, 'kod' if c else 'data / neprovedeno'))
    return seen


def ctl_from_map(force):
    if os.path.exists(CTL) and not force:
        raise SystemExit('%s uz existuje a je rucne udrzovany – --force ho prepise' % CTL)
    raw = run('sna2ctl.py', '-h', '-o', '0x%04X' % ORG, '-m', CODEMAP, BIN).decode()
    head = ['; Three Weeks in Paradise (Mikro-Gen 1986) – disassembly $5B80-$FF22 na startu programu',
            '; (build/threeweeks.z80, tools/mksnapshot.sh). Prvni podoba z mapy kodu',
            '; (tools/mkasm.py --ctl-from-map), dal rucne.']
    out, named = [], set()
    for l in raw.splitlines():
        if not l.strip():
            continue
        p = l.split()
        if len(p) >= 2 and p[0] in 'bcgistuw' and p[1].startswith('$'):
            a = int(p[1][1:], 16)
            if a in NAMES and a not in named:
                name, text = NAMES[a]
                out.append('@ $%04X label=%s' % (a, name))
                l = '%s $%04X %s' % (p[0], a, text)
                named.add(a)
        out.append(l)
    for a in sorted(set(NAMES) - named):      # jména uvnitř bloků: jen štítek
        out.append('@ $%04X label=%s' % (a, NAMES[a][0]))
    open(CTL, 'w').write('\n'.join(head + out) + '\n')
    print('zapsano %s (%d radku)' % (CTL, len(head + out)))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--coverage', action='store_true')
    ap.add_argument('--code-map', action='store_true')
    ap.add_argument('--ctl-from-map', action='store_true')
    ap.add_argument('--force', action='store_true')
    args = ap.parse_args()
    if not os.path.isfile(SNAPSHOT):
        sys.exit('chybi build/threeweeks.z80 - spust tools/mksnapshot.sh')
    os.makedirs(ASM, exist_ok=True)
    if args.coverage:
        coverage()
        return
    if args.code_map:
        code_map()
        return
    # obraz od ORG, aby sna2skool znal adresy (soubor .bin se čte od -o)
    open(BIN, 'wb').write(L.ram(SNAPSHOT)[ORG - 0x4000:END - 0x4000])
    if args.ctl_from_map:
        ctl_from_map(args.force)
    run('sna2skool.py', '-H', '-o', '0x%04X' % ORG, '-c', CTL, BIN, out=SKOOL)
    n = sum(1 for _ in open(SKOOL))
    print('zapsano %s (%d radku)' % (SKOOL, n))


if __name__ == '__main__':
    main()
