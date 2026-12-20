/**
 * Společné pro `matchrules.mjs` (M4) a `matchentities.mjs` (M5): záznam
 * originálu bez záplat kódu (`tools/tracerules.py`, `tools/traceentities.py`)
 * přehraný proti `app/zx/gameRules.js`, průchod po průchodu – start, události
 * v pořadí, celá paměť `$4000`–`$FFCD`, čtení ovládání a náhody ze záznamu,
 * konec partie, vrstva Wallyho dvěma dvojčaty průchodu.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, bytes, hex, STACK_POINTER, STACK } from './matchlib.mjs';

window.srcVersion = window.srcVersion || '';
const { GameAreaEntity } = await import(path.join(ROOT, 'app/zx/gameAreaEntity.js'));

const LAYER = process.env.TWIP_LAYER !== '0';
const FROM = 0x4000;
const ROOM = 0xF6CD, WALLY_X = 0xF6AB, WALLY_Y = 0xF6AC, COLOUR_OFF = 0xF6CF;
const CONTROLS = ['left', 'right', 'up', 'jump', 'pick1', 'pick2', 'colour', 'music', 'quit', 'cheat'];

/** otisk FNV-1a videopaměti, jako v tools/tracephysics.py */
export function fnv(memory) {
  let h = 0x811C9DC5;
  for (let a = 0x4000; a < 0x5B00; a++) {
    h = Math.imul(h ^ memory[a], 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Vstupy průchodu ze záznamu: ovládání, které při každém čtení vydá další
 * hodnotu, jak ji četl originál, a náhoda v pořadí událostí `r`.
 * `problems` dostane, co převod četl navíc.
 */
export function inputs(events, reads, problems) {
  const queues = {};
  const controls = {};
  for (const name of CONTROLS) {
    queues[name] = (reads[name] || []).slice();
    Object.defineProperty(controls, name, {
      enumerable: true,
      get() {
        if (queues[name].length === 0) {
          problems.push('ovládání '+name+' čtu víckrát než originál');
          return false;
        }
        return queues[name].shift() !== 0;
      }
    });
  }
  const random = events.filter((event) => event[0] === 'r').map((event) => event[2]);
  return {
    controls,
    random() {
      if (random.length === 0) {
        problems.push('náhodu čtu víckrát než originál');
        return 0;
      }
      return random.shift();
    },
    left() {
      for (const name of CONTROLS) {
        if (queues[name].length) { problems.push('ovládání '+name+' čtu méněkrát než originál (zbývá '+queues[name].length+')'); }
      }
    }
  };
}

/** háčky převodu → seznam událostí */
function hook(logic, memory, sink, random) {
  logic.onShow = () => sink().push(['f', fnv(memory)]);
  logic.onWipeStep = () => sink().push(['w', fnv(memory)]);
  logic.onSound = (address, a) => sink().push(['s', address, a]);
  logic.onDelay = (turns) => sink().push(['d', turns, fnv(memory)]);
  logic.onEnd = () => sink().push(['k', fnv(memory)]);
  logic.onRandom = () => {
    const value = random();
    sink().push(['r', value]);
    return value;
  };
}

function compareEvents(counter, mine, theirs, what) {
  counter.check(mine.length === theirs.length, () => what+': událostí '+mine.length+', originál '+theirs.length);
  theirs.forEach((event, i) => {
    const got = mine[i] || [];
    // v záznamu je za druhem události čas v T-stavech
    const want = [event[0]].concat(event.slice(2));
    for (let k = 0; k < want.length; k++) {
      counter.check(got[k] === want[k], () => what+', událost '+i+': '+JSON.stringify(got)+', originál '+JSON.stringify(want));
    }
  });
}

/** vrstva Wallyho – viz tools/matchphysics.mjs */
function layer(counter, logic, twin, bare, what) {
  if (logic.ended || twin.ended) { return 0; }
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
  if (wally && !bare.ended) {
    const mine = new Map();
    for (let i = 0; i < points.length; i += 2) { mine.set(points[i], (mine.get(points[i]) || 0) | points[i+1]); }
    const cells = new Set();
    for (let i = 0; i < wally.cells.length; i += 2) { cells.add(wally.cells[i]-0x1800); }
    counter.checks += 6144;
    for (let i = 0; i < 6144; i++) {
      const cell = ((i >> 11) << 8) | (((i >> 5) & 0x07) << 5) | (i & 0x1F);
      const expected = cells.has(cell) ? logic.memory[0x4000+i] & ~bare.memory[0x4000+i] & 0xFF : 0;
      const got = mine.get(i) || 0;
      if ((got & expected) !== expected || (got & ~expected & ~bare.memory[0x4000+i]) !== 0) {
        counter.checks--;
        counter.check(false, what+', vrstva Wallyho: body na '+hex(0x4000+i, 4)+' jsou '+hex(got)+', v obraze originálu je jeho '+hex(expected));
      }
    }
  }
  for (let i = 0; i < points.length; i += 2) {
    counter.check(points[i] < 6144 && (screen[points[i]] & points[i+1]) === points[i+1],
                  () => what+', vrstva Wallyho: body '+hex(points[i+1])+' na '+hex(0x4000+points[i], 4)+' v obraze nejsou');
  }
  return wally ? 1 : 0;
}

/**
 * Vrstvy věcí, zvířat a zařízení (`GameLogic.spritesShown()` →
 * `GameAreaEntity.trueSprites()`): obraz, jak ho ukáže `COLOURS: NO CLASH`,
 * musí být obraz, který ve stejném stavu nakreslí průchod, ve kterém
 * buňky neobarví nic – Wally, věci ani tulák (dvojče `plain`); a každý bod
 * vrstev v obraze je.
 */
function spriteLayers(counter, logic, plain, what) {
  if (logic.ended || plain.ended) { return 0; }
  const screen = logic.screen();
  const wally = logic.wallyShown();
  if (wally) { GameAreaEntity.trueColours(screen, wally); }
  const shown = logic.spritesShown();
  if (shown) { GameAreaEntity.trueSprites(screen, shown); }
  counter.checks += 6912;
  for (let i = 0; i < 6912; i++) {
    if (screen[i] !== plain.memory[0x4000+i]) {
      counter.checks--;
      counter.check(false, what+', vrstvy spritů: '+hex(0x4000+i, 4)+' je '+hex(screen[i])+', bez barvení '+hex(plain.memory[0x4000+i]));
    }
  }
  if (!shown) { return 0; }
  for (const item of shown.under.concat(shown.over)) {
    counter.check((item.pen & ~0x47) === 0, () => what+', vrstvy spritů: pero '+hex(item.pen));
    for (let i = 0; i < item.points.length; i += 2) {
      counter.check(item.points[i] < 6144 && (screen[item.points[i]] & item.points[i+1]) === item.points[i+1],
                    () => what+', vrstvy spritů: body '+hex(item.points[i+1])+' na '+hex(0x4000+item.points[i], 4)+' v obraze nejsou');
    }
  }
  // díry masek: body v obraze zhasnuté, v buňce s barevným papírem
  for (let i = 0; i < shown.holes.length; i += 2) {
    const at = shown.holes[i];
    const cell = 0x1800+((at >> 11) << 8)+(((at >> 5) & 0x07) << 5)+(at & 0x1F);
    counter.check(at < 6144 && (screen[at] & shown.holes[i+1]) === 0 && (screen[cell] & 0x38) !== 0,
                  () => what+', díry masek: body '+hex(shown.holes[i+1])+' na '+hex(0x4000+at, 4)+' v obraze svítí nebo je papír černý');
  }
  return shown.under.length+shown.over.length;
}

/** dvojče, ve kterém buňky neobarví nic: Wally, věci ani tulák */
function uncoloured(twin) {
  twin.colourC224 = function() {};
  twin.tintC224 = function() {};
  const colourA451 = twin.colourA451;
  twin.colourA451 = function(a) {
    // ★ kapsy panelu se barví v jiné stránce (`$A46E`) – ty zůstávají
    if (this.memory[0xA46E] !== 0xF9) { colourA451.call(this, a); }
  };
  return twin;
}

const WALLY_PICTURES = [0xE71C, 0xE71C+18*192];

/**
 * Přehraje záznamy adresáře `dir` (`build/rules`, `build/entities`) proti
 * převodu a každý rozdíl ohlásí počítadlu.
 * @param {string} dir - Adresář záznamů od kořene projektu.
 * @param {string[]} names - Jména záznamů.
 * @param {Counter} counter
 * @returns {Object} {passes, ends, layers, pokes: záznamy se zápisem do dat
 *   uprostřed, které převod přehrál}
 */
export function matchRecords(dir, names, counter) {
  let layers = 0;
  let spriteLayerCount = 0;
  let passes = 0;
  const ends = {};
  const pokes = [];

  for (const name of names) {
    const record = JSON.parse(fs.readFileSync(path.join(ROOT, dir, name+'.json'), 'utf8'));
    let number = -1;
    try {
      const logic = newRules();
      const memory = logic.memory;
      let events = [];
      let problems = [];
      let source = inputs(record.start.events || [], {}, problems);
      hook(logic, memory, () => events, () => source.random());
      logic.onBuilt = () => events.push(['b', fnv(memory)]);
      // nahrávka RZX: stav, se kterým do hry vstupuje (semínko, ovládání,
      // zbytky za blokem kazety) – před startem jako v originálu
      for (const [address, value] of record.entry || []) {
        memory[address] = value;
      }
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
      logic.onBuilt = null;
      // události startu: panel pod prázdnou plochou, kroky stírání, náhoda
      compareEvents(counter, events, record.start.events, name+', start');

      const expected = memory.slice();
      for (number = 0; number < record.passes.length; number++) {
        const pass = record.passes[number];
        const what = name+', průchod '+number;
        for (const [address, value] of pass.pokes || []) {
          memory[address] = value;
          expected[address] = value;
        }
        problems = [];
        source = inputs(pass.events, pass.reads || {}, problems);
        logic.controls = source.controls;
        let twin = null, bare = null, plain = null;
        const coloured = memory[COLOUR_OFF] === 0;
        if (LAYER && coloured) {
          const quiet = [];
          const make = () => {
            const other = new logic.constructor(memory.slice());
            const feed = inputs(pass.events, pass.reads || {}, quiet);
            other.c = logic.c;
            other.ending = logic.ending;
            other.controls = feed.controls;
            other.onRandom = () => feed.random();
            return other;
          };
          twin = make();
          twin.memory[COLOUR_OFF] = 0x01;
          plain = uncoloured(make());
          bare = make();
          for (let a = WALLY_PICTURES[0]; a < WALLY_PICTURES[1]; a += 6) { bare.memory.fill(0, a+3, a+6); }
        }
        events = [];
        logic.passBBBA();
        passes++;
        source.left();
        for (const problem of problems) { counter.check(false, what+': '+problem); }
        counter.check(true);
        compareEvents(counter, events, pass.events, what);
        for (let i = 0; i < pass.writes.length; i += 2) { expected[pass.writes[i]] = pass.writes[i+1]; }
        for (const address of STACK_POINTER) { expected[address] = memory[address]; }
        counter.checks += STACK-FROM;
        for (let a = FROM; a < STACK; a++) {
          if (memory[a] !== expected[a]) {
            counter.checks--;
            counter.check(false, what+' (místnost '+memory[ROOM]+'): ('+hex(a, 4)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
            memory[a] = expected[a];
          }
        }
        const last = number === record.passes.length-1;
        const end = last && record.end !== 'script' ? record.end : false;
        counter.check(logic.ended === end, () => what+': konec '+logic.ended+', záznam končí '+record.end);
        if (twin && memory[COLOUR_OFF] === 0) {
          twin.passBBBA();
          bare.passBBBA();
          plain.passBBBA();
          layers += layer(counter, logic, twin, bare, what);
          spriteLayerCount += spriteLayers(counter, logic, plain, what);
        }
        if (logic.ended) { break; }
      }
      ends[record.end] = (ends[record.end] || 0)+1;
      if (record.passes.some((pass) => pass.pokes)) { pokes.push(name); }
    } catch (error) {
      // převod, který se nad pamětí ztratí, je rozdíl, ne konec nástroje
      counter.check(false, name+', průchod '+number+': převod skončil chybou – '+error.message);
    }
  }
  return {passes, ends, layers, spriteLayers: spriteLayerCount, pokes};
}
