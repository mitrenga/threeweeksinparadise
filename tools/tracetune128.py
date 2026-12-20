#!/usr/bin/env python3
"""Úvodní hudba varianty ZX 128K zápis po zápisu do AY → `build/tune128/tune.json`.

    ./tools/tracetune128.py

Originál (`tools/tw128lib.py`, stránka 0 nahoře, kód bez záplat) běží
v simulátoru od `$C0E8` – smyčka hudby, kterou varianta 128K volá před
menu (`$8DC0`): start přehrávače `$C135`, pak krok `$C16D`, zpoždění 6000
otáček a klávesnice, dokud nepřijde klávesa; když první hlas dojde na
`$FF`, začne hudba znovu.

- `rounds` – tři kola za sebou bez klávesy: každý zápis do čipu (čas
  v T-stavech od začátku kola = T-stav, ve kterém začíná `OUT` s hodnotou;
  registr; hodnota), délka kola, počet kroků a **paměť přehrávače
  `$C125`–`$C134` po každém kroku**
- `keys` – klávesa přijde po daném počtu kroků: hudba skončí zápisem
  `$3F` do registru 7 a rutina se vrátí
- `coverage` – kolik instrukcí `$C0E8`–`$C2AA` záznamy provedly

★ Časy jsou T-stavy instrukcí. Čtení portu `$FE` (jednou za krok) může na
skutečném stroji zdržet ULA až o 6 T podle polohy paprsku – simulátor to
nemodeluje (krok má ≈ 144 300 T). Kód ani data hudby v pomalé paměti
neleží (stránka 0).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tw128lib as W                                               # noqa: E402

W.L.skoolkit_path()
from skoolkit.simulator import Simulator                           # noqa: E402
from skoolkit.simutils import PC, SP, T                            # noqa: E402

OUT = os.path.join(W.L.BUILD, 'tune128')
TUNE = 0xC0E8               # smyčka hudby
STEP = 0xC0EB               # CALL $C16D
AFTER = 0xC0EE              # po kroku
CODE = (0xC0E8, 0xC2AB)
STATE = (0xC125, 0xC135)
RETURN = 0x0000
STACK = 0x6CAE              # zásobník, se kterým hudbu volá originál (`$6C28`)
ROUNDS = 3
KEYS = (1, 100, 512)


class Memory(bytearray):
    """Paměť se seznamem zápisů programu."""

    def __init__(self, data):
        super().__init__(data)
        self.written = set()

    def __setitem__(self, i, v):
        if isinstance(i, int):
            self.written.add(i)
        bytearray.__setitem__(self, i, v)


class Chip:
    """Zápisy do AY (`$FFFD` registr, `$BFFD` hodnota) s časem od `t0`."""

    def __init__(self, registers):
        self.r = registers
        self.t0 = registers[T]
        self.register = 0
        self.writes = []
        self.key = False
        self.reads = 0

    def read_port(self, registers, port, *rest):
        assert port & 0xFF == 0xFE, 'cteni portu $%04X' % port
        self.reads += 1
        return 0xFE if self.key else 0xFF

    def write_port(self, registers, port, value, *rest):
        if port & 0xC002 == 0xC000:
            self.register = value
        elif port & 0xC002 == 0x8000:
            self.writes.extend((registers[T] - self.t0, self.register, value))
        else:
            raise AssertionError('zapis na port $%04X' % port)


def machine():
    mem = Memory(W.memory_image())
    sim = Simulator(mem, {'PC': TUNE, 'SP': STACK - 2})
    bytearray.__setitem__(mem, STACK - 2, RETURN & 255)
    bytearray.__setitem__(mem, STACK - 1, RETURN >> 8)
    chip = Chip(sim.registers)
    sim.set_tracer(chip)
    return sim, mem, chip


def rounds(pcs):
    sim, mem, chip = machine()
    r = sim.registers
    out, states, started = [], [], False
    while True:
        pc = r[PC]
        pcs.add(pc)
        if pc == TUNE:
            if started:
                out.append({'length': r[T] - chip.t0, 'steps': len(states), 'writes': chip.writes,
                            'states': states})
                if len(out) == ROUNDS:
                    break
                chip.writes, chip.t0, states = [], r[T], []
            started = True
        elif pc == AFTER:
            states.append(bytes(bytearray.__getitem__(mem, slice(*STATE))).hex())
        sim.run()
    stray = sorted(a for a in mem.written if not (STATE[0] <= a < STATE[1] or STACK - 32 <= a < STACK))
    assert not stray, 'zapis mimo pamet prehravace: $%04X' % stray[0]
    return out


def keyed(steps, pcs):
    """Klávesa drží od chvíle, kdy hudba udělala `steps` kroků."""
    sim, mem, chip = machine()
    r = sim.registers
    done = 0
    while r[PC] != RETURN:
        pcs.add(r[PC])
        if r[PC] == AFTER:
            done += 1
        chip.key = done >= steps
        sim.run()
    return {'after': steps, 'steps': done, 'length': r[T] - chip.t0, 'writes': chip.writes,
            'state': bytes(bytearray.__getitem__(mem, slice(*STATE))).hex()}


def instructions():
    image = W.memory_image()
    return {int(line[1:5], 16) for line in W.L.disassemble(image, *CODE)
            if not (STATE[0] <= int(line[1:5], 16) < STATE[1])}


def main():
    os.makedirs(OUT, exist_ok=True)
    pcs = set()
    result = {'address': TUNE, 'clock': W.CLOCK, 'rounds': rounds(pcs),
              'keys': [keyed(n, pcs) for n in KEYS]}
    code = instructions()
    hit = {pc for pc in pcs if CODE[0] <= pc < CODE[1]}
    assert hit <= code
    result['coverage'] = {'run': len(hit), 'of': len(code),
                          'missed': ['$%04X' % a for a in sorted(code - hit)]}
    json.dump(result, open(os.path.join(OUT, 'tune.json'), 'w'), separators=(',', ':'))
    for n, part in enumerate(result['rounds']):
        print('kolo %d: %d kroku, %d zapisu, %d T = %.3f s'
              % (n + 1, part['steps'], len(part['writes']) // 3, part['length'], part['length'] / W.CLOCK))
    for part in result['keys']:
        print('klavesa po %3d krocich: %d kroku, %d zapisu, %d T'
              % (part['after'], part['steps'], len(part['writes']) // 3, part['length']))
    print('pokryti kodu $%04X-$%04X: %d z %d instrukci%s'
          % (CODE[0], CODE[1] - 1, len(hit), len(code),
             '' if hit == code else ' (chybi ' + ', '.join(result['coverage']['missed']) + ')'))


if __name__ == '__main__':
    main()
