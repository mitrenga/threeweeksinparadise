"""Originál CPC v simulátoru – sdílené nástroji verze Amstrad CPC.

Stroj je `svision/tools/retro/cpc/cpcemu.py` (Z80 SkoolKitu s časováním
CPC, hradlové pole, CRTC, PPI, AY, klávesnice) ve stavu, do kterého ho
dovedlo skutečné nahrání kazety (`tools/cpc/mksnapshot.py` →
`build/cpc/state-*.pkl`). ★ Program **firmware nepoužívá**: přerušení má
celou dobu zakázaná, obě ROM odstránkované, klávesnici, barvy a zvuk dělá
přes porty – ROM je potřeba jen k nahrání kazety.

`machine()` vrátí stroj se sledovanou pamětí: `mem.reads` je, co se četlo
dřív, než se to zapsalo (z toho budou úseky dat pro `data/cpc/*.json`),
`mem.written`, co se zapsalo. Záznamy zápisů na porty (čas v µs stroje):
`m.ga` hradlové pole, `m.psg_log` registry AY, `m.crtc_log` registry CRTC,
`m.out_log` všechny zápisy na porty, `m.in_log` čtení klávesnice (řada).
"""
import base64, json, os, pickle, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twipcpclib as L                                            # noqa: E402
import cpcemu                                                     # noqa: E402
from cpcemu import PC, SP, IFF                                    # noqa: E402,F401

PROGRAM = L.PROGRAM
SCREEN, SCREEN_END = L.SCREEN
FRAME_US = 19968
# volání jedné rutiny (`call()`): ★ zásobník hry je `LD SP,$0038`, pod ním
# vektory RST, které program nepoužívá; návrat na adresu, kde hra nic nemá
# (výchozí `$BFFE` simulátoru leží v bufferu herní plochy)
RETURN = 0x0005
STACK_TOP = 0x0038
STACK = (0x0006, 0x0038)
BUFFER = (0xA000, 0xC000)

_STATES = {}
_ROM = None


def state(stage='start'):
    if stage not in _STATES:
        path = os.path.join(L.BUILD, 'state-%s.pkl' % stage)
        if not os.path.exists(path):
            raise SystemExit('chybí %s – pusť tools/cpc/mksnapshot.py' % os.path.relpath(path, L.ROOT))
        _STATES[stage] = pickle.load(open(path, 'rb'))
    return _STATES[stage]


class Watched(cpcemu.TrackedMemory):
    """Sledovaná paměť s druhou množinou zápisů: `recent` jsou zápisy od
    chvíle, kdy je nástroj naposled smazal (`recent.clear()`); `written` se
    tím nemaže – podle něj se pozná čtení před zápisem."""

    def __init__(self, rom):
        super().__init__(rom)
        self.recent = set()

    def __setitem__(self, i, v):
        if self.tracking:
            self.recent.add(i)
        cpcemu.TrackedMemory.__setitem__(self, i, v)

    def forget(self):
        super().forget()
        self.recent.clear()


class Game(cpcemu.Machine):
    """Stroj se záznamem zápisů na porty."""

    def __init__(self, track=True, tape=None):
        global _ROM
        if _ROM is None:
            _ROM = L.rom()
        super().__init__(_ROM, tape, memory=Watched if track else cpcemu.Memory)
        self.ga, self.psg_log, self.crtc_log, self.out_log, self.in_log = [], [], [], [], []
        self.log_ports = True
        self.on_ga = lambda m, v: m.ga.append((m.us, v))
        self.on_psg = lambda m, r, v: m.psg_log.append((m.us, r, v))
        self.on_out = self._out

    def _out(self, m, port, value):
        if self.log_ports:
            self.out_log.append((self.us, self.r[PC], port, value))
        if not port & 0x4000 and (port >> 8) & 3 == 1:
            self.crtc_log.append((self.us, self.crtc_sel, value))

    def read_port(self, registers, port):
        value = super().read_port(registers, port)
        if self.log_ports and not port & 0x0800 and (port >> 8) & 3 == 0 \
                and (self.ppi_c >> 6) == 1 and self.psg_sel == 14:
            self.in_log.append((self.us, self.r[PC], self.ppi_c & 15, value))
        return value

    def clear(self):
        """Zapomene záznamy (čtení, zápisy, porty)."""
        if hasattr(self.mem, 'forget'):
            self.mem.forget()
        del self.ga[:], self.psg_log[:], self.crtc_log[:], self.out_log[:], self.in_log[:]
        return self

    # --- paměť -----------------------------------------------------------
    def peek(self, a, n=None):
        return self.mem.ram[a] if n is None else bytes(self.mem.ram[a:a + n])

    def word(self, a):
        return self.mem.ram[a] | self.mem.ram[a + 1] << 8

    def poke(self, a, *values):
        """Zápis nástroje: nepočítá se mezi zápisy programu."""
        for i, v in enumerate(values):
            self.mem.poke(a + i, v)

    def video(self):
        """16 KB videopaměti `$C000`–`$FFFF`."""
        return self.peek(SCREEN, SCREEN_END - SCREEN)

    def data_reads(self):
        """Adresy programu čtené dřív, než je program zapsal – bez instrukcí."""
        code = code_bytes()
        return {a for a in self.mem.reads - code if PROGRAM[0] <= a < PROGRAM[1]}

    def hidden_reads(self):
        """Čtené adresy skrytých částí videopaměti (znakové sady z bloku
        obrázku); čtení viditelné části je chyba – tu program jen píše."""
        video = {a for a in self.mem.reads if a >= SCREEN}
        seen = sorted(a for a in video if not hidden(a))
        if seen:
            raise SystemExit('program čte viditelnou videopaměť: $%04X…' % seen[0])
        return video

    def shot(self):
        """Obraz: videopaměť, režim, pera a rámeček (čísla barev firmwaru),
        registry CRTC, které zavaděč nastavuje."""
        f = cpcemu.HARDWARE_TO_FIRMWARE
        return {'video': b64(self.video()), 'mode': self.mode,
                'inks': [f[i] for i in self.inks[:16]], 'border': f[self.inks[16]],
                'crtc': {'columns': self.crtc[1], 'hsync': self.crtc[2], 'rows': self.crtc[6],
                         'vsync': self.crtc[7]}}


# ★ obraz 32 × 24 znaků: z každých 2 048 B řádku rastru je vidět 1 536
VISIBLE = 0x600


def hidden(a):
    """Adresa videopaměti mimo viditelný obraz 32 × 24."""
    return a >= SCREEN and (a & 0x7FF) >= VISIBLE


def machine(stage='start', track=True, tape=None):
    """Stroj ve stavu po nahrání (`start` = vstup programu `$0103`)."""
    m = Game(track=track, tape=tape)
    m.restore(state(stage))
    m.clear()
    return m


def call(m, address, regs=None, stops=None, limit_us=60_000_000):
    """CALL address nad zásobníkem hry s návratem na `RETURN`.

    `regs` = {'A': n, 'HL': nn, …}; `stops` = {adresa: funkce(m)} – zavolá se,
    když tam program dojde, a běh pokračuje. Adresy instrukcí jdou do
    `m.pcs`."""
    if m.pcs is None:
        m.pcs = set()
    m.RETURN = RETURN
    pc = m.call(address, regs=regs, stop=set(stops or ()), limit_us=limit_us, sp=STACK_TOP)
    while pc != RETURN:
        stops[pc](m)
        m.step()
        m.run(stop=set(stops) | {RETURN}, limit_us=limit_us)
        pc = m.r[PC]
    return m


def game_writes(m):
    """Co program zapsal od posledního `m.mem.recent.clear()` mimo
    videopaměť a zásobník nástroje: {adresa: bajt}. Buffer herní plochy
    `$A000` mezi zápisy je."""
    ram = m.mem.ram
    return {a: ram[a] for a in sorted(m.mem.recent)
            if a < SCREEN and not STACK[0] <= a < STACK[1]}


def game_reads(m):
    """Adresy čtené dřív, než je program zapsal: data programu (bez
    instrukcí), ★ skryté části videopaměti (znakové sady) a paměť pod
    programem (proměnné, které hra čte dřív, než je nastaví). Čtení bufferu
    herní plochy a viditelné videopaměti sem nepatří."""
    code = code_bytes()
    return {a for a in m.mem.reads - code
            if (a < PROGRAM[1] and not STACK[0] <= a < STACK[1]) or hidden(a)}


def b64(b):
    return base64.b64encode(bytes(b)).decode('ascii')


def segments(addresses):
    """Množina adres → seznam souvislých úseků (začátek, konec)."""
    out, start, prev = [], None, None
    for a in sorted(addresses):
        if start is None:
            start = prev = a
        elif a == prev + 1:
            prev = a
        else:
            out.append((start, prev + 1))
            start = prev = a
    if start is not None:
        out.append((start, prev + 1))
    return out


def data_file(path, note, parts, extra=None):
    """Zapíše datový soubor z úseků paměti: `parts` = [(začátek, konec, co)].
    Úsek nesmí zasahovat do instrukcí ani do viditelné videopaměti."""
    image = L.memory_image()
    code = code_bytes()
    segs, total = [], 0
    for start, end, what in sorted(parts):
        bad = [a for a in range(start, end) if a in code or (a >= SCREEN and not hidden(a))]
        if bad:
            raise SystemExit('úsek $%04X-$%04X (%s) zasahuje do kódu nebo obrazu na $%04X'
                             % (start, end - 1, what, bad[0]))
        segs.append({'address': start, 'length': end - start, 'what': what,
                     'bytes': b64(image[start:end])})
        total += end - start
    result = {'note': note}
    result.update(extra or {})
    result['segments'] = segs
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('%d úseků, %d B -> %s' % (len(segs), total, os.path.relpath(path, L.ROOT)))
    return result


ASM = os.path.join(L.ROOT, 'sources', 'asm', 'cpc', 'threeweeks.asm')
_CODE = None


def code_bytes():
    """Adresy bajtů instrukcí podle disassembly (`tools/cpc/mkasm.py`)."""
    global _CODE
    if _CODE is None:
        out = set()
        if os.path.exists(ASM):
            for line in open(ASM):
                m = re.match(r'^\$([0-9A-F]{4})  ([0-9a-f]+) +(\S+)', line)
                if m and m.group(3) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
                    a = int(m.group(1), 16)
                    out.update(range(a, a + len(m.group(2)) // 2))
        _CODE = out
    return _CODE
