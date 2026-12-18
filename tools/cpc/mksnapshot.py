#!/usr/bin/env python3
"""Kazeta CPC nahraná pulz po pulzu → stavy stroje v `build/cpc/`.

    tools/cpc/mksnapshot.py            # simulátor (ROM firmwaru + zavaděč originálu)
    tools/cpc/mksnapshot.py --mame     # druhý svědek: MAME `cpc464`

Není to build aplikace: je to svědek pro `matchimage.py` a výchozí stav
stroje pro všechny `trace*` (`simlib.machine()`).

Simulátor (`svision/tools/retro/cpc/cpcemu.py`): zapne stroj, po 1,5 s
stiskne CTRL + malý ENTER (`RUN"`), po výzvě `Press PLAY then any key:`
mezerník a čeká na tři zastávky. Na každé uloží celý stav stroje
(`state-<jméno>.pkl`) a 64 KB RAM (`sim-<jméno>.bin`):

| zastávka | jméno | co je v paměti |
|---|---|---|
| výzva `Ready` po zapnutí | `ready` | nic z kazety |
| `$2000` | `loader` | zavaděč na `$2000` |
| `$A018` (návrat čtení prvního bloku) | `screen` | zavaděč na `$A000`, obrázek |
| `$0103` | `start` | program |

Časy zastávek (µs od zapnutí) a polohu pásky zapíše do `sim-load.json`.

MAME dělá totéž skriptem Lua (klávesy přes `natkeyboard`, zastávky čtecí
zarážkou) → `mame-<jméno>.bin`, `mame-load.json`. ★ Kazetu dostane jako
WAV z týchž pulzů (`wave()`), záznam `.cdt` sám nenahraje. Chce sadu `cpc464` –
udělá si ji v `build/cpc/mame/roms/` z `sources/rom/cpc464.rom`.
"""
import argparse, json, os, pickle, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twipcpclib as L                                            # noqa: E402
import cpcemu                                                     # noqa: E402

STAGES = ('loader', 'screen', 'start')
KEY_CTRL, KEY_ENTER, KEY_SPACE = 23, 6, 47


def stops():
    q = L.loader_params()
    return {'loader': q['load'], 'screen': q['afterFirst'], 'start': q['entry']}


def save(m, name, info):
    state = m.state()
    pickle.dump(state, open(os.path.join(L.BUILD, 'state-%s.pkl' % name), 'wb'))
    open(os.path.join(L.BUILD, 'sim-%s.bin' % name), 'wb').write(state['ram'])
    info.append({'name': name, 'us': m.us, 'pc': m.r[cpcemu.PC], 'tapePulse': m.tape_index,
                 'tapeUnits': m.tape_pos, 'instructions': m.instructions})
    print('%-7s %11d us  PC $%04X  pulz %d' % (name, m.us, m.r[cpcemu.PC], m.tape_index))


def simulate():
    os.makedirs(L.BUILD, exist_ok=True)
    pulses, marks = cpcemu.cdt_pulses(L.all_blocks())
    m = cpcemu.Machine(L.rom(), pulses)
    info = []
    t = time.time()
    m.run_us(1_500_000)
    save(m, 'ready', info)
    m.press(KEY_CTRL, KEY_ENTER)
    m.run_us(100_000)
    m.release()
    m.run_us(400_000)
    m.press(KEY_SPACE)
    m.run_us(100_000)
    m.release()
    at = stops()
    for name in STAGES:
        m.run(until=lambda m: m.r[cpcemu.PC] == at[name] and not m.mem.lower_on,
              limit_us=400_000_000)
        save(m, name, info)
    json.dump({'tape': os.path.basename(L.TAPE), 'pulses': len(pulses), 'stops': info},
              open(os.path.join(L.BUILD, 'sim-load.json'), 'w'), indent=1)
    print('%d instrukcí, %.0f s' % (m.instructions, time.time() - t))


LUA = r'''
local m = manager.machine
local cpu = m.devices[':maincpu']
local mem = cpu.spaces['program']
local cass = m.cassettes[':cassette']
local out = os.getenv('TWIP_OUT')
local frame, n, busy = 0, 0, false
local names = {'loader', 'screen', 'start'}
local stops = {%d, %d, %d}
local logf = assert(io.open(out .. '/mame-load.txt', 'w'))
local function hit(address)
  if n < 3 and address == stops[n + 1] and cpu.state['PC'].value == address and not busy then
    busy = true
    n = n + 1
    local parts = {}
    for a = 0, 0xFFFF do parts[#parts + 1] = string.char(mem:read_u8(a)) end
    local h = assert(io.open(out .. '/mame-' .. names[n] .. '.bin', 'wb'))
    h:write(table.concat(parts))
    h:close()
    logf:write(string.format('%%s %%.6f %%.6f\n', names[n], m.time:as_double(), cass.position))
    logf:flush()
    busy = false
    if n == 3 then m:exit() end
  end
end
taps = {}
for i = 1, 3 do
  local address = stops[i]
  taps[i] = mem:install_read_tap(address, address, 'stop' .. i, function(offset, data, mask) hit(address) end)
end
emu.register_frame_done(function()
  frame = frame + 1
  if frame == 100 then m.natkeyboard:post('run"\n') end
  if frame == 200 then cass:play() ; m.natkeyboard:post(' ') end
end)
'''


WAV_RATE = 250_000


def wave(path):
    """Pulzy kazety (tytéž, co čte simulátor) jako WAV pro MAME.

    ★ Záznam `.cdt` MAME sám nenahraje: převádí ho na 44,1 kHz a první
    synchronizační pulz bloku programu (266 µs) mu po zaokrouhlení přeleze
    mez zavaděče (≈ 290 µs) – zavaděč se chytí o půl bitu vedle a součet
    nesedí. Vzorek po 4 µs pulz nechá, jak je."""
    import struct
    pulses, marks = cpcemu.cdt_pulses(L.all_blocks())
    unit = 7_000_000 / WAV_RATE                 # jednotek pásky (1/7 µs) na vzorek
    out, t, done, level = bytearray(), 0, 0, 0
    for p in pulses:
        t += p
        n = int(t / unit) - done
        out += (b'\xE0' if level else b'\x20') * n
        done += n
        level ^= 1
    out += b'\x80' * WAV_RATE
    with open(path, 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', 36 + len(out)) + b'WAVEfmt '
                + struct.pack('<IHHIIHH', 16, 1, 1, WAV_RATE, WAV_RATE, 1, 8)
                + b'data' + struct.pack('<I', len(out)))
        f.write(out)


def mame():
    work = os.path.join(L.BUILD, 'mame')
    roms = os.path.join(work, 'roms', 'cpc464')
    os.makedirs(roms, exist_ok=True)
    tape = os.path.join(work, 'tape.wav')
    wave(tape)
    shutil.copy(L.ROM, os.path.join(roms, 'cpc464.rom'))
    script = os.path.join(work, 'load.lua')
    at = stops()
    open(script, 'w').write(LUA % tuple(at[name] for name in STAGES))
    env = dict(os.environ, TWIP_OUT=L.BUILD, SDL_VIDEODRIVER='dummy')
    r = subprocess.run(['/usr/games/mame', 'cpc464', '-rompath', os.path.join(work, 'roms'),
                        '-cass', tape, '-video', 'none', '-sound', 'none', '-nothrottle',
                        '-seconds_to_run', '900', '-autoboot_script', script, '-skip_gameinfo'],
                       cwd=work, env=env, capture_output=True, text=True)
    found = []
    for line in open(os.path.join(L.BUILD, 'mame-load.txt')):
        name, t, pos = line.split()
        found.append({'name': name, 'seconds': float(t), 'tapeSeconds': float(pos)})
        print('%-7s %10.6f s  páska %.3f s' % (name, float(t), float(pos)))
    if [s['name'] for s in found] != list(STAGES):
        raise SystemExit('MAME nedošel na všechny zastávky\n' + r.stderr[-2000:])
    version = subprocess.run(['/usr/games/mame', '-version'], capture_output=True, text=True).stdout.strip()
    json.dump({'emulator': 'MAME ' + version, 'tape': 'WAV %d Hz z pulzů záznamu' % WAV_RATE, 'stops': found},
              open(os.path.join(L.BUILD, 'mame-load.json'), 'w'), indent=1)
    os.remove(os.path.join(L.BUILD, 'mame-load.txt'))
    os.remove(tape)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--mame', action='store_true')
    a = ap.parse_args()
    mame() if a.mame else simulate()
