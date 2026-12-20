#!/usr/bin/env node
/**
 * Akceptace M3: hlavní smyčka převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/tracephysics.py && ./tools/dumpgame.py && ./tools/matchphysics.mjs [záznam …]
 *
 * `app/zx/gameLogic.js` nad pamětí z `data/zx/*.json` (zbytek `$A5`)
 * přehrává záznamy `build/physics/*.json` – originál v simulátoru se
 * skriptem kláves, hlavní smyčka `$BBBA` bez rutin místností
 * (`tools/tracephysics.py`):
 *
 * - **start**: celá videopaměť, každý bajt, který originál do příchodu na
 *   `$BBBA` zapsal, a že převod nezměnil nic jiného
 * - **každý průchod**: události v pořadí – obraz hotový (`$D50F`) a kroky
 *   stírání s otiskem videopaměti, zvuky s adresou rutiny a parametrem –
 *   a potom **celá paměť `$4000`–`$FFCD`** bajt po bajtu proti paměti, do
 *   které se zapisuje to, co změnil originál
 * - **konec**: konec hry (`$BB90`) a návrat do menu (`$BBA5`) ve stejném
 *   průchodu
 * - **vrstva Wallyho** (`ZADANI.md` §10): obraz, který zobrazení ukáže
 *   s `COLOURS: NO CLASH` – atributy pod Wallym bez jeho žluté – proti obrazu,
 *   který originál ve stejném stavu nakreslí s vypnutou barvou (`$F6CF`,
 *   klávesa `3`); body vrstvy jsou jen body Wallyho, které jsou v obraze
 *
 * `TWIP_LOGIC` / `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newLogic, json, bytes, hex, Counter, STACK_POINTER, STACK } from './matchlib.mjs';

window.srcVersion = window.srcVersion || '';
const { GameAreaEntity } = await import(path.join(ROOT, 'app/zx/gameAreaEntity.js'));

const counter = new Counter('matchphysics');
const index = json('build/physics/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const FROM = 0x4000;
const ROOM = 0xF6CD, WALLY_X = 0xF6AB, WALLY_Y = 0xF6AC, COLOUR_OFF = 0xF6CF;

/** otisk FNV-1a videopaměti, jako v tools/tracephysics.py */
function fnv(memory) {
  let h = 0x811C9DC5;
  for (let a = 0x4000; a < 0x5B00; a++) {
    h = Math.imul(h ^ memory[a], 0x01000193) >>> 0;
  }
  return h;
}

/** klávesy záznamu → ovládání převodu */
function controls(logic, keys) {
  const has = (key) => keys.includes(key);
  const result = logic.constructor.newControls();
  result.left = has('L');
  // ★ `X` = D + P + SYMBOL SHIFT: P je i vpravo, D nahoru, SYMBOL SHIFT skok
  result.right = has('R') || has('X');
  result.up = has('U') || has('X');
  // ★ `Q` = CAPS SHIFT + SPACE: obě jsou i skok
  result.jump = has('J') || has('X') || has('Q');
  result.pick1 = has('1');
  result.pick2 = has('2');
  result.colour = has('3');
  result.music = has('5');
  result.cheat = has('X');
  result.quit = has('Q');
  return result;
}

/**
 * Vrstva Wallyho: obraz snímku, jak ho ukáže `COLOURS: NO CLASH`
 * (`GameLogic.wallyShown()` → `GameAreaEntity.trueColours()`), musí být
 * obraz, který ve stejném stavu nakreslí průchod s vypnutou barvou Wallyho
 * – dvojče: kopie paměti před průchodem s `($F6CF)` = 1 a tentýž průchod.
 */
function layer(logic, twin, bare, what) {
  if (logic.ended || twin.ended) { return; }
  const screen = logic.screen();
  const wally = logic.wallyShown();
  const points = wally ? GameAreaEntity.trueColours(screen, wally) : [];
  counter.checks += 6912;
  for (let i = 0; i < 6912; i++) {
    if (screen[i] !== twin.memory[0x4000+i]) {
      counter.checks--;
      counter.check(false, what+', vrstva Wallyho: '+hex(0x4000+i, 4)+' je '+hex(screen[i])+', s vypnutou barvou '+hex(twin.memory[0x4000+i]));
    }
  }
  // body vrstvy = co v jeho buňkách z obrazu zmizí, když jeho obrázky nemají žádný bod
  if (wally && !bare.ended) {
    const mine = new Map();
    for (let i = 0; i < points.length; i += 2) { mine.set(points[i], (mine.get(points[i]) || 0) | points[i+1]); }
    const cells = new Set();
    for (let i = 0; i < wally.cells.length; i += 2) { cells.add(wally.cells[i]-0x1800); }
    counter.checks += 6144;
    for (let i = 0; i < 6144; i++) {
      // adresa bitmapy → buňka: třetina, řádek v ní, sloupec
      const cell = ((i >> 11) << 8) | (((i >> 5) & 0x07) << 5) | (i & 0x1F);
      const expected = cells.has(cell) ? logic.memory[0x4000+i] & ~bare.memory[0x4000+i] & 0xFF : 0;
      // ★ předmět před ním, který buňku nepřebarví, kreslí přes jeho body: takový
      // bod je v obraze i bez Wallyho a vrstva ho smí mít za jeho
      const got = mine.get(i) || 0;
      if ((got & expected) !== expected || (got & ~expected & ~bare.memory[0x4000+i]) !== 0) {
        counter.checks--;
        counter.check(false, what+', vrstva Wallyho: body na '+hex(0x4000+i, 4)+' jsou '+hex(got)+', v obraze originálu je jeho '+hex(expected));
      }
    }
  }
  // body vrstvy leží v obraze
  for (let i = 0; i < points.length; i += 2) {
    counter.check(points[i] < 6144 && (screen[points[i]] & points[i+1]) === points[i+1],
                  () => what+', vrstva Wallyho: body '+hex(points[i+1])+' na '+hex(0x4000+points[i], 4)+' v obraze nejsou');
  }
  layers += wally ? 1 : 0;
}

let layers = 0;
// ★ 18 fází Wallyho po 32 řádcích: tři bajty masky a tři obrázku (`$E71C`)
const WALLY_PICTURES = [0xE71C, 0xE71C+18*192];
let passes = 0;

for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/physics', name+'.json'), 'utf8'));
  try {
  const logic = newLogic();
  const memory = logic.memory;
  for (const [address, value] of record.quiet) { memory[address] = value; }
  const before = memory.slice();
  logic.gameBCCF(() => {
    memory[ROOM] = record.room;
    for (const [address, value] of record.pokes) {
      memory[address] = value;
      before[address] = value;
    }
    if (record.x !== null) { memory[WALLY_X] = record.x; }
    if (record.y !== null) { memory[WALLY_Y] = record.y; }
  });
  counter.screen(memory, bytes(record.start.screen), name+', start');
  counter.effects(before, memory, record.start.writes, name+', start');

  // paměť originálu: začíná pamětí převodu a dostává změny originálu
  const expected = memory.slice();
  let events;
  logic.onShow = () => events.push(['f', fnv(memory)]);
  logic.onWipeStep = () => events.push(['w', fnv(memory)]);
  logic.onSound = (address, a) => events.push(['s', address, a]);

  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    for (const [address, value] of pass.pokes || []) {
      memory[address] = value;
      expected[address] = value;
    }
    logic.controls = controls(logic, pass.keys);
    // dvojče pro vrstvu Wallyho: tentýž průchod s vypnutou barvou
    const twin = new logic.constructor(memory.slice());
    twin.c = logic.c;
    twin.controls = logic.controls;
    twin.memory[COLOUR_OFF] = 0x01;
    // a druhé dvojče: tentýž průchod, obrázky Wallyho bez jediného bodu
    const bare = new logic.constructor(memory.slice());
    bare.c = logic.c;
    bare.controls = logic.controls;
    for (let a = WALLY_PICTURES[0]; a < WALLY_PICTURES[1]; a += 6) { bare.memory.fill(0, a+3, a+6); }
    const coloured = memory[COLOUR_OFF] === 0;
    events = [];
    logic.passBBBA();
    passes++;
    counter.check(events.length === pass.events.length,
                  () => what+': událostí '+events.length+', originál '+pass.events.length);
    pass.events.forEach((event, i) => {
      const mine = events[i] || [];
      // v záznamu je za druhem události čas v T-stavech
      const want = [event[0]].concat(event.slice(2));
      for (let k = 0; k < want.length; k++) {
        counter.check(mine[k] === want[k],
                      () => what+', událost '+i+': '+JSON.stringify(mine)+', originál '+JSON.stringify(want));
      }
    });
    for (let i = 0; i < pass.writes.length; i += 2) { expected[pass.writes[i]] = pass.writes[i+1]; }
    // ukazatel zásobníku rutin kreslení převod nemá
    for (const address of STACK_POINTER) { expected[address] = memory[address]; }
    counter.checks += STACK-FROM;
    for (let a = FROM; a < STACK; a++) {
      if (memory[a] !== expected[a]) {
        counter.checks--;
        counter.check(false, what+' ('+pass.keys+'): ('+hex(a, 4)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
        // dál s hodnotou originálu, ať se chyba nehlásí v každém průchodu
        memory[a] = expected[a];
      }
    }
    const last = number === record.passes.length-1;
    const end = last && record.end !== 'script' ? record.end : false;
    counter.check(logic.ended === end, () => what+': konec '+logic.ended+', záznam končí '+record.end);
    if (coloured && memory[COLOUR_OFF] === 0) {
      twin.passBBBA();
      bare.passBBBA();
      layer(logic, twin, bare, what);
    }
  });
  } catch (error) {
    // převod, který se nad pamětí ztratí, je rozdíl, ne konec nástroje
    counter.check(false, name+': převod skončil chybou – '+error.message);
  }
}
counter.check(names.length < index.records.length || passes === index.passes,
              'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů, '+layers+' obrazů s vrstvou Wallyho; pokrytí kódu M3 originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
