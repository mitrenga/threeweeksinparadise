/**
 * Společné pro `matchrules.mjs` (CPC-M4) a `matchentities.mjs` (CPC-M5):
 * záznam originálu bez záplat kódu (`tools/cpc/tracerules.py`) přehraný
 * proti `app/cpc/gameRules.js`, průchod po průchodu – start, události
 * v pořadí, celá paměť `$0000`–`$FFFF`, náhoda ze záznamu, konec partie.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, bytes, hex, STACK, STACK_POINTER, SCREEN, hidden } from './matchlib.mjs';

const ROOM = 0x0062, WALLY_X = 0x0040, WALLY_Y = 0x0041;

/** otisk FNV-1a viditelné videopaměti, jako v tools/cpc/tracephysics.py */
export function fnv(memory) {
  let h = 0x811C9DC5;
  for (let a = SCREEN; a < 0x10000; a++) {
    if (!hidden(a-SCREEN)) { h = Math.imul(h ^ memory[a], 0x01000193) >>> 0; }
  }
  return h;
}

/** klávesy záznamu → ovládání převodu */
export function controls(logic, keys) {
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

/**
 * Přehraje záznamy adresáře `dir` proti převodu a každý rozdíl ohlásí
 * počítadlu.
 * @returns {Object} {passes, ends, frames, writes, random, pokes}
 */
export function matchRecords(dir, names, counter) {
  let passes = 0, frames = 0, writes = 0, random = 0;
  const ends = {};
  const pokes = [];

  for (const name of names) {
    const record = JSON.parse(fs.readFileSync(path.join(ROOT, dir, name+'.json'), 'utf8'));
    let number = -1;
    try {
      const logic = newRules();
      const memory = logic.memory;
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
      let events = [], drawn = [], problems = [];
      logic.onShow = () => events.push(['f', fnv(memory)]);
      logic.onAY = (register, value) => events.push(['a', register, value]);
      logic.onDelay = (count) => events.push(['d', count]);
      logic.onWait = (turns) => events.push(['w', turns, fnv(memory)]);
      logic.onEnd = () => events.push(['k', fnv(memory)]);
      logic.onRandom = () => {
        // hodnotu registru R dodá záznam, v pořadí událostí `r`
        if (drawn.length === 0) {
          problems.push('náhodu čtu víckrát než originál');
          events.push(['r', 0]);
          return 0;
        }
        const value = drawn.shift();
        events.push(['r', value]);
        return value;
      };

      for (number = 0; number < record.passes.length; number++) {
        const pass = record.passes[number];
        const what = name+', průchod '+number;
        for (const [address, value] of pass.pokes || []) {
          memory[address] = value;
          expected[address] = value;
        }
        logic.controls = controls(logic, pass.keys);
        events = [];
        problems = [];
        drawn = pass.events.filter((event) => event[0] === 'r').map((event) => event[2]);
        logic.pass3087();
        passes++;
        for (const problem of problems) { counter.check(false, what+': '+problem); }
        counter.check(events.length === pass.events.length,
                      () => what+': událostí '+events.length+', originál '+pass.events.length);
        pass.events.forEach((event, i) => {
          const mine = events[i] || [];
          // v záznamu je za druhem události čas v mikrosekundách
          const want = [event[0]].concat(event.slice(2));
          frames += event[0] === 'f' ? 1 : 0;
          writes += event[0] === 'a' ? 1 : 0;
          random += event[0] === 'r' ? 1 : 0;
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
            counter.check(false, what+' (místnost '+memory[ROOM]+', '+pass.keys+'): ('+hex(a, 4)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
            // dál s hodnotou originálu, ať se chyba nehlásí v každém průchodu
            memory[a] = expected[a];
          }
        }
        const last = number === record.passes.length-1;
        const end = last && record.end !== 'script' ? record.end : false;
        counter.check(logic.ended === end, () => what+': konec '+logic.ended+', záznam končí '+record.end);
        if (logic.ended) { break; }
      }
      ends[record.end] = (ends[record.end] || 0)+1;
      if (record.passes.some((pass) => pass.pokes)) { pokes.push(name); }
    } catch (error) {
      // převod, který se nad pamětí ztratí, je rozdíl, ne konec nástroje
      counter.check(false, name+', průchod '+number+': převod skončil chybou – '+error.message);
      if (process.env.TWIP_STACK) { console.log(error.stack); }
    }
  }
  return {passes, ends, frames, writes, random, pokes};
}
