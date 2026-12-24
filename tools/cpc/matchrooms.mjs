#!/usr/bin/env node
/**
 * Akceptace CPC-M2, místnosti: stavba obrazu převodem proti originálu.
 *
 *   ./tools/cpc/tracerooms.py && ./tools/cpc/matchrooms.mjs
 *
 * `app/cpc/roomRenderer.js` nad pamětí z `data/cpc/*.json` proti záznamu
 * `build/cpc/rooms/rooms.json`:
 *
 * - **start hry v každé z 31 místností** a ve všech variantách příznaků
 *   seznamu (a místnost 21 tmavá i světlá): videopaměť po mazání a po
 *   panelu, buffer herní plochy po stavbě, videopaměť po přenosu, a každý
 *   bajt, který originál zapsal mimo ni (stav, operandy instrukcí, buffer)
 *   – a že převod nezměnil nic jiného
 * - **průchod scény** v každé místnosti, jak hra začíná a s Wallym
 *   otočeným (`$5880`): videopaměť po `$6DC7` a zápisy
 * - **přechod do další místnosti** z obrazovky předchozí a průchod v ní
 * - **čtení jen z dat**: paměť mimo data je `$A5` (`matchlib.newRenderer`)
 * - **tisková rutina převodu sama** (`build/cpc/screen/print.json`,
 *   `tools/cpc/traceprint.py`): 400 umělých proudů ze všech druhů řídicích
 *   kódů, obyčejně (`$5F11`) i dvojitě (`$600F`) – registry na výstupu
 *   a každý změněný bajt. Táž rutina je i v `screenComposer.js` (CPC-M1,
 *   `matchscreen`); worker má vlastní převod, protože je klasický skript
 *
 * ★ Rutiny místností (tabulky `$5AF4` / `$5AB6`) volá jen hlavní smyčka;
 * jsou CPC-M4 a CPC-M5 a průchod scény je nevolá.
 *
 * `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter, RoomRenderer, hex, SCREEN, BUFFER, segmentLength } from './matchlib.mjs';

const counter = new Counter('matchrooms');
const record = json('build/cpc/rooms/rooms.json');
const started = {};
const rooms = new Set(), changes = new Set();
let variants = 0;

function built(renderer, item, what, run) {
  const memory = renderer.memory;
  const before = memory.slice();
  let buffer = null;
  renderer.onBuilt = () => { buffer = memory.slice(BUFFER[0], BUFFER[1]); };
  run();
  renderer.onBuilt = null;
  counter.check(buffer !== null, what+': stavba nedošla k přenosu na obrazovku');
  if (buffer) { counter.block(buffer, 0, bytes(item.buffer), what+', buffer po stavbě (od $A000)'); }
  counter.screen(memory, bytes(item.screen), what+', po přenosu', before);
}

function passes(renderer, item, what) {
  const memory = renderer.memory;
  for (const pass of item.passes) {
    const label = what+', průchod'+(pass.mirror ? ' s Wallym otočeným' : '');
    const before = memory.slice();
    let shown = null;
    renderer.onShow = () => { shown = memory.slice(SCREEN); };
    if (pass.mirror) { renderer.mirror5880(); }
    renderer.scene();
    renderer.onShow = null;
    const video = new Uint8Array(0x10000);
    video.set(shown || new Uint8Array(0x4000), SCREEN);
    counter.screen(video, bytes(pass.screen), label+' (videopaměť po $6DC7)', before);
    counter.effects(before, memory, pass.writes, label);
  }
}

for (const item of record.cases) {
  if (item.kind === 'start') {
    const what = 'start v místnosti '+item.room+(item.flags.length ? ' s příznaky '+JSON.stringify(item.flags) : '');
    const renderer = newRenderer();
    const memory = renderer.memory;
    const before = memory.slice();
    // `$3344` po částech: místnost a příznaky zápisem jako v záznamu
    renderer.clear5ED3();
    memory[0x6DAA] = 0;
    renderer.start3BF0();
    counter.screen(memory, bytes(item.cleared), what+', po mazání', before);
    memory[0x0062] = item.room;
    for (const [address, value] of item.flags) { memory[address] = value; }
    renderer.setWord(0x0040, 0x58B8);
    renderer.panel393A();
    counter.screen(memory, bytes(item.panel), what+', po panelu', before);
    built(renderer, item, what, () => renderer.room4B3B());
    renderer.top307D();
    // co nástroj zapsal sám, není zápis programu
    const tool = new Map([[0x0062, item.room], [0x0094, 0]].concat(item.flags));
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
    memory[0x0062] = item.room;
    const before = memory.slice();
    built(renderer, item, what, () => renderer.room4B3B());
    counter.effects(before, memory, item.writes, what);
    passes(renderer, item, what);
    changes.add(item.room);
  }
}
counter.section('místnosti: start, stavba, průchod, přechod');

// --- the print routine alone, on the streams made up for it in CPC-M1
{
  const print = json('build/cpc/screen/print.json');
  const image = bytes(print.memory);
  const kinds = new Set();
  const skip = [0x61A9, 0x61AA];
  print.cases.forEach((item, index) => {
    const one = new RoomRenderer(image.slice());
    item.pokes.forEach((poke) => { one.memory[poke[0]] = poke[1]; });
    const before = one.memory.slice();
    const label = `tisk ${index} (${item.double ? '$600F' : '$5F11'}: ${item.kinds.join(' ')})`;
    const result = (item.double ? one.print600F : one.print5F11).call(one, item.regs.HL, item.regs.D, item.regs.E, item.regs.C);
    ['hl', 'd', 'e', 'c'].forEach((name) => {
      counter.check(result[name] === item.result[name], () => `${label}: registr ${name} mám ${hex(result[name])} originál ${hex(item.result[name])}`);
    });
    const want = new Map(item.changed);
    for (let a = 0x0038; a < 0x10000; a++) {
      if (skip.includes(a)) { continue; }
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

// místnost = slovo tabulky seznamů; příznaků, na které se seznamy místností ptají, je pět (tools/cpc/dumprooms.py je vypisuje)
const ROOMS = segmentLength('data/cpc/rooms.json', 'roomListTable')/2, FLAGS = 5;
counter.check(rooms.size === ROOMS, 'záznam nemá start ve všech místnostech z dat');
counter.check(changes.size === ROOMS, 'záznam nemá přechod do všech místností');
counter.check(variants >= 2*FLAGS, 'záznam nemá varianty všech příznaků');
console.log(`${rooms.size} místností, ${variants} variant příznaků, ${changes.size} přechodů`);
counter.done();
