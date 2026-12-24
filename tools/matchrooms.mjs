#!/usr/bin/env node
/**
 * Akceptace M2, místnosti: stavba obrazu převodem proti originálu.
 *
 *   ./tools/tracerooms.py && ./tools/matchrooms.mjs
 *
 * `app/zx/roomRenderer.js` nad pamětí z `data/zx/*.json` proti záznamu
 * `build/rooms/rooms.json`:
 *
 * - **start hry v každé z 31 místností** a ve všech variantách příznaků
 *   seznamu: videopaměť po mazání a po panelu, buffer obrazu a oba buffery
 *   atributů po stavbě, videopaměť po každém ze čtyř kroků stírání, a každý
 *   bajt, který originál zapsal mimo ni (stav, operandy instrukcí) – a že
 *   převod nezměnil nic jiného
 * - **průchod scény** v každé místnosti s barvou Wallyho a bez ní:
 *   videopaměť po `$D50F` a zápisy
 * - **přechod do další místnosti** z obrazovky předchozí a průchod v ní
 * - **čtení jen z dat**: paměť mimo data je `$A5` (`matchlib.newRenderer`)
 * - **tisková rutina převodu sama** (`build/ref/print.json`,
 *   `tools/traceprint.py`): 400 umělých proudů ze všech 18 druhů řídicích
 *   kódů, obyčejně (`$A4E9`) i dvojitě (`$A612`) – registry na výstupu
 *   a každý změněný bajt. Táž rutina je i v `screenComposer.js` (M1,
 *   `matchscreen`); worker má vlastní převod, protože je klasický skript
 *
 * ★ Originál i převod běží bez rutin místností (tabulky `$E6D8` / `$E69A`
 * přepsané na `$D196` – `tools/tracerooms.py`); ty jsou M4 a M5.
 *
 * `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter, RoomRenderer, romFont, hex, segmentLength } from './matchlib.mjs';

const counter = new Counter('matchrooms');
const record = json('build/rooms/rooms.json');
const started = {};
const rooms = new Set(), changes = new Set();
let variants = 0;

function built(renderer, item, what, run) {
  const memory = renderer.memory;
  const steps = [];
  let buffers = null;
  renderer.onWipeStep = () => steps.push(renderer.screen());
  renderer.onBuilt = () => { buffers = [memory.slice(0x5B00, 0x6B00), memory.slice(0xF700, 0xFB00)]; };
  run();
  renderer.onWipeStep = renderer.onBuilt = null;
  counter.check(buffers !== null, what+': stavba nedošla ke stírání');
  if (buffers) {
    counter.block(buffers[0], 0, bytes(item.buffer), what+', buffer po stavbě (od $5B00)');
    counter.block(buffers[1], 0, bytes(item.attributes), what+', atributy po stavbě (od $F700)');
  }
  counter.check(steps.length === item.wipe.length, what+': kroků stírání '+steps.length);
  item.wipe.forEach((expected, index) => {
    counter.block(steps[index] || new Uint8Array(6912), 0, bytes(expected), what+', stírání '+index+' (videopaměť)');
  });
  counter.screen(memory, bytes(item.screen), what+', po stírání');
}

function passes(renderer, item, what) {
  const memory = renderer.memory;
  for (const pass of item.passes) {
    const label = what+', průchod'+(pass.colourOff ? ' bez barvy Wallyho' : '');
    memory[0xF6CF] = pass.colourOff;
    const before = memory.slice();
    let shown = null;
    const show = renderer.showD50F;
    renderer.showD50F = function() { show.call(this); shown = this.screen(); };
    renderer.scene();
    delete renderer.showD50F;
    counter.block(shown || new Uint8Array(6912), 0, bytes(pass.screen), label+' (videopaměť po $D50F)');
    counter.effects(before, memory, pass.writes, label);
  }
}

for (const item of record.cases) {
  if (item.kind === 'start') {
    const what = 'start v místnosti '+item.room+(item.flags.length ? ' s příznaky '+JSON.stringify(item.flags) : '');
    const renderer = newRenderer();
    const memory = renderer.memory;
    for (const [address, value] of item.pokes) { memory[address] = value; }
    const before = memory.slice();
    // `$BCCF` po částech: místnost a příznaky zápisem jako v záznamu
    renderer.clearA4C9();
    renderer.startC579();
    counter.screen(memory, bytes(item.cleared), what+', po mazání');
    memory[0xF6CD] = item.room;
    for (const [address, value] of item.flags) { memory[address] = value; }
    renderer.setWord(0xF6AB, 0x58B8);
    renderer.panelC2F9();
    counter.screen(memory, bytes(item.panel), what+', po panelu');
    built(renderer, item, what, () => renderer.roomD53F());
    // co nástroj zapsal sám, není zápis programu
    const tool = new Map([[0xF6CD, item.room]].concat(item.flags));
    for (const [address, value] of tool) { before[address] = value; }
    counter.effects(before, memory, item.writes.filter(([address]) => !tool.has(address)), what);
    for (const [address, value] of tool) {
      counter.check(memory[address] === value, what+': převod přepsal stav, který nastavil nástroj');
    }
    passes(renderer, item, what);
    rooms.add(item.room);
    if (item.flags.length) { variants++; } else { started[item.room] = renderer; }
  } else {
    const what = 'přechod '+item.from+' → '+item.room;
    const renderer = started[item.from];
    const memory = renderer.memory;
    memory[0xF6CD] = item.room;
    memory[0xF6CF] = 0;
    const before = memory.slice();
    built(renderer, item, what, () => renderer.roomD53F());
    counter.effects(before, memory, item.writes, what);
    passes(renderer, item, what);
    changes.add(item.room);
  }
}
counter.section('místnosti: start, stírání, průchod, přechod');

// --- the print routine alone, on the streams made up for it in M1
{
  const print = json('build/ref/print.json');
  const image = bytes(print.memory);
  const kinds = new Set();
  print.cases.forEach((item, index) => {
    const one = new RoomRenderer(image.slice());
    one.loadFont(romFont());
    item.pokes.forEach((poke) => { one.memory[poke[0]] = poke[1]; });
    const before = one.memory.slice();
    const label = `tisk ${index} (${item.double ? '$A612' : '$A4E9'}: ${item.kinds.join(' ')})`;
    const result = (item.double ? one.printA612 : one.printA4E9).call(one, item.regs.HL, item.regs.D, item.regs.E, item.regs.C);
    ['hl', 'd', 'e', 'c'].forEach((name) => {
      counter.check(result[name] === item.result[name], () => `${label}: registr ${name} mám ${hex(result[name])} originál ${hex(item.result[name])}`);
    });
    const want = new Map(item.changed);
    for (let a = 0x4000; a < 0xFF23; a++) {
      if (a === 0xA5EF || a === 0xA5F6) { continue; }
      const mine = one.memory[a];
      if (want.has(a)) {
        counter.check(mine === want.get(a), () => `${label}: ${hex(a, 4)} mám ${hex(mine)} originál ${hex(want.get(a))}`);
      } else if (mine !== before[a]) {
        counter.check(false, () => `${label}: ${hex(a, 4)} měním na ${hex(mine)}, originál nemění`);
      }
    }
    item.kinds.forEach((kind) => kinds.add(kind+(item.double ? '/16' : '/8')));
  });
  print.kinds.forEach((kind) => {
    counter.check(kinds.has(kind+'/8') && kinds.has(kind+'/16'), `druh kódu ${kind} v případech chybí`);
  });
  counter.section(`tisková rutina převodu na ${print.cases.length} umělých proudech`);
}

// místnost = bajt tabulky barev; příznaků, na které se seznamy místností ptají, je šest (tools/dumprooms.py je vypisuje)
const ROOMS = segmentLength('data/zx/rooms.json', 'roomColours'), FLAGS = 6;
counter.check(rooms.size === ROOMS, 'záznam nemá start ve všech místnostech z dat');
counter.check(changes.size === ROOMS, 'záznam nemá přechod do všech místností');
counter.check(variants >= 2*FLAGS, 'záznam nemá varianty všech příznaků');
console.log(`${rooms.size} místností, ${variants} variant příznaků, ${changes.size} přechodů`);
counter.done();
