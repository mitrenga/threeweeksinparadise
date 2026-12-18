#!/usr/bin/env node
/**
 * Akceptace CPC-M3: hlavní smyčka převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/cpc/tracephysics.py && ./tools/cpc/dumpgame.py && ./tools/cpc/matchphysics.mjs [záznam …]
 *
 * `app/cpc/gameLogic.js` nad pamětí z `data/cpc/*.json` (zbytek `$A5`)
 * přehrává záznamy `build/cpc/physics/*.json` – originál v simulátoru se
 * skriptem kláves, hlavní smyčka `$3087` bez rutin místností
 * (`tools/cpc/tracephysics.py`):
 *
 * - **start**: celá videopaměť, každý bajt, který originál do příchodu na
 *   `$3087` zapsal, a že převod nezměnil nic jiného
 * - **každý průchod**: události v pořadí – obraz hotový (`$6DC7`) s otiskem
 *   viditelné videopaměti a zápisy do zvukového čipu (registr, hodnota) – a potom
 *   **celá paměť `$0000`–`$FFFF`** (mimo zásobník hry) bajt po bajtu proti
 *   paměti, do které se zapisuje to, co změnil originál
 * - **konec**: konec hry (`$3035`) a návrat na úvod (`$305A`) ve stejném
 *   průchodu
 *
 * `TWIP_LOGIC` / `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newLogic, json, bytes, hex, Counter, STACK, STACK_POINTER, SCREEN, hidden } from './matchlib.mjs';

const counter = new Counter('matchphysics');
const index = json('build/cpc/physics/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const ROOM = 0x0062, WALLY_X = 0x0040, WALLY_Y = 0x0041;

/** otisk FNV-1a viditelné videopaměti, jako v tools/cpc/tracephysics.py */
function fnv(memory) {
  let h = 0x811C9DC5;
  for (let a = SCREEN; a < 0x10000; a++) {
    if (!hidden(a-SCREEN)) { h = Math.imul(h ^ memory[a], 0x01000193) >>> 0; }
  }
  return h;
}

/** klávesy záznamu → ovládání převodu; co ovládání nemá (joystick, jiné klávesy akce), jde rovnou do matice */
function controls(logic, keys) {
  const has = (key) => keys.includes(key);
  const result = logic.constructor.newControls();
  result.left = has('L');
  result.right = has('R');
  result.action = has('U');
  result.jump = has('J');
  result.pick1 = has('1');
  result.pick2 = has('2');
  result.cheat = has('X');
  result.quit = has('Q');
  return result;
}

/** ★ řada 9 matice je joystick; K je řada 4 bit 5, S řada 7 bit 4 */
const EXTRA = {l: [9, 0x04], r: [9, 0x08], j: [9, 0x10], K: [4, 0x20], S: [7, 0x10]};

let passes = 0, frames = 0, writes = 0;

for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/cpc/physics', name+'.json'), 'utf8'));
  try {
  const logic = newLogic();
  const memory = logic.memory;
  for (const [address, value] of record.quiet) { memory[address] = value; }
  const before = memory.slice();
  logic.game3344(() => {
    memory[ROOM] = record.room;
    for (const [address, value] of record.pokes) {
      memory[address] = value;
      before[address] = value;
    }
    if (record.x !== null) { memory[WALLY_X] = record.x; }
    if (record.y !== null) { memory[WALLY_Y] = record.y; }
  });
  logic.top307D();
  counter.screen(memory, bytes(record.start.screen), name+', start', before);
  counter.effects(before, memory, record.start.writes, name+', start');

  // paměť originálu: začíná pamětí převodu a dostává změny originálu
  const expected = memory.slice();
  let events;
  logic.onShow = () => events.push(['f', fnv(memory)]);
  logic.onAY = (register, value) => events.push(['a', register, value]);
  // klávesy, které ovládání nemá: matice se doplní po `$0174`
  let extra = [];
  const keyboard = logic.keyboard0174;
  logic.keyboard0174 = function() {
    keyboard.call(this);
    for (const [row, bit] of extra) { this.memory[0x016A+row] &= ~bit & 0xFF; }
  };

  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    for (const [address, value] of pass.pokes || []) {
      memory[address] = value;
      expected[address] = value;
    }
    logic.controls = controls(logic, pass.keys);
    extra = [...pass.keys].filter((key) => EXTRA[key]).map((key) => EXTRA[key]);
    events = [];
    logic.pass3087();
    passes++;
    counter.check(events.length === pass.events.length,
                  () => what+': událostí '+events.length+', originál '+pass.events.length);
    pass.events.forEach((event, i) => {
      const mine = events[i] || [];
      // v záznamu je za druhem události čas v mikrosekundách
      const want = [event[0]].concat(event.slice(2));
      frames += event[0] === 'f' ? 1 : 0;
      writes += event[0] === 'a' ? 1 : 0;
      for (let k = 0; k < want.length; k++) {
        counter.check(mine[k] === want[k],
                      () => what+', událost '+i+': '+JSON.stringify(mine)+', originál '+JSON.stringify(want));
      }
    });
    for (let i = 0; i < pass.writes.length; i += 2) { expected[pass.writes[i]] = pass.writes[i+1]; }
    // ukazatel zásobníku znakových rutin převod nemá
    for (const address of STACK_POINTER) { expected[address] = memory[address]; }
    counter.checks += 0x10000-(STACK[1]-STACK[0]);
    for (let a = 0; a < 0x10000; a++) {
      if (memory[a] !== expected[a] && !(a >= STACK[0] && a < STACK[1])) {
        counter.checks--;
        counter.check(false, what+' ('+pass.keys+'): ('+hex(a, 4)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
        // dál s hodnotou originálu, ať se chyba nehlásí v každém průchodu
        memory[a] = expected[a];
      }
    }
    const last = number === record.passes.length-1;
    const end = last && record.end !== 'script' ? record.end : false;
    counter.check(logic.ended === end, () => what+': konec '+logic.ended+', záznam končí '+record.end);
  });
  } catch (error) {
    // převod, který se nad pamětí ztratí, je rozdíl, ne konec nástroje
    counter.check(false, name+': převod skončil chybou – '+error.message);
    if (process.env.TWIP_STACK) { console.log(error.stack); }
  }
}
counter.check(names.length < index.records.length || passes === index.passes,
              'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů, '+frames+' obrazů, '+writes+' zápisů do zvukového čipu; pokrytí kódu CPC-M3 originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
