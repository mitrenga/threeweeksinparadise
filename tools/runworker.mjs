#!/usr/bin/env node
/**
 * Worker verze ZX bez prohlížeče: nastartuje, tiká, drží protokol a ukazuje
 * totéž co originál.
 *
 *   ./tools/tracerules.py && ./tools/dumpgame.py && ./tools/runworker.mjs
 *
 * `app/zx/gameWorker.js` se spustí v atrapě prostředí workeru (`postMessage`,
 * `onmessage`, `setTimeout`, `importScripts`) přesně tak, jak ho načte
 * prohlížeč – je to klasický skript bez `import` / `export`. Kontroluje se
 * (`app/zx/WORKER-PROTOCOL.md`):
 *
 * - skripty workeru nemají `import` ani `export` a nevolají `Math.random()`
 * - `init`: bez dat, bez fontu, s nesmyslným `passMs` / `blockingMs` /
 *   `endMs` a s místností mimo 0–30 zpráva `error`; jinak snímek průchodu 0
 *   s číslem relace, videopaměť 6912 B jako vlastní kopie, místnost, životy,
 *   poloha a kapsy jako start originálu (`data/global.json`)
 * - **partie originálu bez záplat kódu** (`build/rules/*.json`,
 *   `tools/tracerules.py`) přehrané přes `controls` a `tick`: všechny
 *   záznamy, které worker umí zadat – bez zápisů do dat uprostřed, bez
 *   kláves, které remake nemá (`3`, `5`, schovaná volba, návrat do menu)
 *   a bez nahrávky RZX (mění klávesy uprostřed průchodu). Náhodu dostane
 *   worker ze záznamu (`test.random`). Start: snímek 0 = panel pod prázdnou
 *   plochou, čtyři kroky stírání po snímku na tik proti otiskům originálu.
 *   Každý průchod: obrazy blokující sekvence (kroky stírání, ztráta života)
 *   po jednom na tik proti otiskům originálu, poslední snímek průchodu
 *   proti videopaměti originálu na konci průchodu; místnost, poloha, kapsy
 *   a životy proti paměti originálu. Konec hry: obrazovka konce originálu
 *   jako poslední snímek (`ending`), po ní zpráva `gameOver` s procenty
 * - **závěr hry** `$BC6E`: 307 obrazů proti otiskům originálu ve změřených
 *   časech, `YOU SOLVED nn%`, `gameOver` s `won`
 * - obrazovka konce stojí `endMs`, stisk ji po vteřině ukončí
 * - `immortal` (`?devImmortal=1`): životy neubývají
 * - režim `headless`: každý `tick` je právě jeden snímek, hodiny hry jdou
 *   po `passMs` (v blokující sekvenci po `blockingMs`); krátký stisk se
 *   podrží do průchodu a platí jeden, neznámé klíče se zahodí
 * - stejné semínko = stejný běh, jiné semínko = jiný (místnost 24); `reset`
 *   zahodí stav
 * - **hodiny**: bez `headless` worker tiká sám rekurzivním `setTimeout` po
 *   80 ms (1 s skutečného času: 12 průchodů, tolerance −3 / +1), `pause` je
 *   zastaví a `continue` rozjede; po zdržení hlavního vlákna 400 ms přijde
 *   **jeden** průchod, ne pět (R-046), a hodiny hry se o zdržení posunou
 * - `passMs` z `initData` platí; výchozí je `ScreenLayout.PASS_MS`
 *
 * `TWIP_WORKER` = jiný soubor workeru, `TWIP_RULES` / `TWIP_LOGIC` /
 * `TWIP_RENDERER` = jiný převod (zkouška nástroje záměrnou chybou).
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, json, bytes, hex, romFont, newRules, DATA_FILES, Counter, segmentLength } from './matchlib.mjs';

const { ScreenLayout } = await import(path.join(ROOT, 'app/zx/screenLayout.js'));
const FILE = path.resolve(ROOT, process.env.TWIP_WORKER || 'app/zx/gameWorker.js');
const RENDERER = path.resolve(ROOT, process.env.TWIP_RENDERER || 'app/zx/roomRenderer.js');
const LOGIC = path.resolve(ROOT, process.env.TWIP_LOGIC || 'app/zx/gameLogic.js');
const RULES = path.resolve(ROOT, process.env.TWIP_RULES || 'app/zx/gameRules.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const PASS_MS = ScreenLayout.PASS_MS;
const BLOCKING_MS = ScreenLayout.BLOCKING_MS;
const END_MS = ScreenLayout.END_MS;
const GLOBAL = json('data/global.json');
const CONTROLS = ['left', 'right', 'jump', 'action', 'pick1', 'pick2', 'stow'];
const DATA = Object.fromEntries(DATA_FILES.concat(['data/zx/game.json', 'data/zx/sound.json', 'data/zx/colours.json']).map((file) => [file.replace(/^data\/|\.json$/g, ''), json(file)]));
const FONT = Array.from(romFont());
// místnost = bajt tabulky barev, předmět = tři bajty tabulky bod, řádek, místnost
const ROOMS = segmentLength('data/zx/rooms.json', 'roomColours');
const OBJECTS = segmentLength('data/zx/rooms.json', 'objectPlaces')/3;

const counter = new Counter('runworker');
const check = (ok, what) => counter.check(ok, what);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function newWorker() {
  const messages = [];
  let early = null;
  const imported = [];
  const sandbox = {
    // jako prohlížeč: co je v seznamu k předání, o to odesílatel přijde
    postMessage: (message, transfer) => {
      const copy = structuredClone(message, {transfer: transfer || []});
      // ? `result`: výsledek hned, jak hra pozná konec – právě jednou, před snímky konce, a týž, jaký pak nese `gameOver`
      if (early && early.session !== copy.session) { early = null; }
      if (copy.id === 'result') {
        check(early === null, 'result přijde jen jednou');
        early = Object.assign(copy, {frames: 0});
        return;
      }
      if (early && copy.id === 'frame') { early.frames++; }
      if (copy.id === 'gameOver') {
        check(early !== null && early.won === copy.won && early.percent === copy.percent && early.steps === copy.steps && early.frames >= 1,
              'result před obrazovkami konce a stejný jako gameOver: '+JSON.stringify(early)+' × '+JSON.stringify(copy));
        early = null;
      }
      messages.push(copy);
    },
    setTimeout, clearTimeout, Date, Math, console, Uint8Array, Number, atob,
    importScripts: (...files) => files.forEach((file) => {
      imported.push(file);
      const name = file.split('?')[0];
      const source = name === 'roomRenderer.js' ? RENDERER : name === 'gameLogic.js' ? LOGIC : name === 'gameRules.js' ? RULES : path.join(path.dirname(FILE), name);
      vm.runInContext(fs.readFileSync(source, 'utf8'), sandbox, {filename: source});
    })
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, {filename: FILE});
  return {
    imported,
    send(message) { sandbox.onmessage({data: message}); },
    take() { return messages.splice(0, messages.length); }
  };
}
const init = (extra) => Object.assign({headless: true, seed: 1, data: DATA, font: FONT, writes: true}, extra || {});
const none = () => Object.fromEntries(CONTROLS.map((key) => [key, false]));
const held = (...keys) => Object.assign(none(), Object.fromEntries(keys.map((key) => [key, true])));
function tick(worker) {
  worker.send({id: 'tick'});
  return worker.take()[0];
}
function press(worker, ...keys) {
  worker.send(Object.assign({id: 'controls'}, held(...keys)));
  const message = tick(worker);
  worker.send(Object.assign({id: 'controls'}, none()));
  return message;
}
/** stisk a průchod s puštěným ovládáním: další stisk je zase nový */
function tap(worker, ...keys) {
  const message = press(worker, ...keys);
  tick(worker);
  return message;
}
function screen(message, expected, what) {
  const mine = message && message.screen;
  check(mine instanceof Uint8Array && mine.length === 6912, what+': videopaměť 6912 B');
  if (mine instanceof Uint8Array && mine.length === 6912) {
    counter.block(mine, 0, typeof expected === 'string' ? bytes(expected) : expected, what+' (videopaměť)');
  }
}
/** otisk FNV-1a videopaměti */
function fnv(screen) {
  let h = 0x811C9DC5;
  for (let i = 0; i < 6912; i++) {
    h = Math.imul(h ^ screen[i], 0x01000193) >>> 0;
  }
  return h;
}

// ------------------------------------------------------------ zdroj
for (const file of [FILE, RENDERER, LOGIC, RULES]) {
  const source = fs.readFileSync(file, 'utf8');
  const name = path.basename(file);
  check(!/^\s*(import|export)\s/m.test(source), name+' je klasický skript bez import / export');
  // komentáře o něm mluvit smějí
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check(!/Math\.random/.test(code), name+' nevolá Math.random()');
}

// ------------------------------------------------------------ init
let w = newWorker();
check(w.imported.length === 3 && w.imported[0].indexOf('roomRenderer.js') === 0 && w.imported[1].indexOf('gameLogic.js') === 0 && w.imported[2].indexOf('gameRules.js') === 0, 'worker si bere roomRenderer.js, gameLogic.js a gameRules.js');
w.send({id: 'tick'});
w.send({id: 'controls', left: true});
check(w.take().length === 0, 'před init worker nic neposílá');
let out;
for (const [what, initData] of [['bez dat', {headless: true, seed: 1, font: FONT}],
                                ['bez jednoho souboru dat', init({data: {'zx/rooms': DATA['zx/rooms'], 'zx/panel': DATA['zx/panel']}})],
                                ['bez fontu', {headless: true, seed: 1, data: DATA}],
                                ['s nesmyslným passMs', init({passMs: -5})],
                                ['s nesmyslným blockingMs', init({blockingMs: 0})],
                                ['s nesmyslným endMs', init({endMs: -1})],
                                ['s nulovým passMs', init({passMs: 0})],
                                ['s nulovým endMs', init({endMs: 0})],
                                ['s finishedMs bez jednoho zpoždění', init({finishedMs: {0x02EE: 5}})],
                                ['se souborem dat bez úseků', init({data: Object.assign({}, DATA, {'zx/game': {}})})],
                                ['s místností 1,5', init({room: 1.5})],
                                ['s místností 31', init({room: ROOMS})],
                                ['s místností −1', init({room: -1})]]) {
  w.send({id: 'init', session: 5, initData: initData});
  out = w.take();
  check(out.length === 1 && out[0].id === 'error' && out[0].session === 5, 'init '+what+' ohlásí zpráva error');
  w.send({id: 'tick'});
  check(w.take().length === 0, 'po chybě ('+what+') worker stojí');
}

w.send({id: 'init', session: 7, initData: init({seed: 1234})});
out = w.take();
check(out.length === 1 && out[0].id === 'frame', 'init pošle právě jeden snímek');
const first = out[0];
check(first.session === 7, 'číslo relace se vrací');
check(first.pass === 0 && first.clock === 0, 'snímek startu je průchod 0 v čase 0');
check(first.passMs === PASS_MS, 'výchozí tik je ScreenLayout.PASS_MS = '+PASS_MS+' ms, je '+first.passMs);
check(first.border === GLOBAL.border, 'rámeček ze startu originálu');
check(first.room === GLOBAL.room && first.lives === GLOBAL.lives, 'místnost a životy jako data/global.json');
check(first.x === GLOBAL.x && first.y === GLOBAL.y, 'poloha jako data/global.json ($58B8)');
check(JSON.stringify(first.pockets) === JSON.stringify(GLOBAL.pockets), 'kapsy jako data/global.json');
check(first.colourOff === false && first.blocking === true, 'barva Wallyho zapnutá, snímek 0 je začátek stírání');
check(first.seed === 1234, 'semínko ve snímku');
check(JSON.stringify(Object.keys(first.controls)) === JSON.stringify(CONTROLS), 'šest ovládání originálu a stow remaku ve snímku');

// ------------------------------------------------------------ headless: tick = snímek
let previous = first;
for (let i = 1; i <= 12; i++) {
  w.send({id: 'tick'});
  out = w.take();
  check(out.length === 1 && out[0].id === 'frame' && out[0].pass === i, 'tick '+i+' = právě jeden snímek');
  check(out[0].clock === Math.min(i, 5)*BLOCKING_MS+Math.max(i-5, 0)*PASS_MS, 'hodiny hry po '+i+' průchodech');
  check(out[0].screen !== previous.screen && out[0].screen.buffer !== previous.screen.buffer, 'snímek nese vlastní kopii videopaměti');
  check(out[0].blocking === (i < 5), 'stírání jsou snímky 0–4, snímek '+i);
  check(out[0].session === 7, 'relace v každém snímku');
  previous = out[0];
}
check(fnv(first.screen) === fnv(first.screen.slice()) && fnv(first.screen) !== fnv(previous.screen), 'starší snímek se dalším průchodem nezměnil');
counter.section('zdroj, init, tick = snímek');

// ------------------------------------------------------------ partie originálu
const rules = json('build/rules/index.json');
const KEYS = {L: 'left', R: 'right', U: 'action', J: 'jump', 1: 'pick1', 2: 'pick2'};
const ENDING_TURNS = {0x02EE: true, 0x0DAC: true};
/** převod nad stejnými daty po startu záznamu: paměť, do které jdou změny originálu */
function twinOf(record, pokes) {
  const twin = newRules();
  const random = record.start.events.filter((event) => event[0] === 'r').map((event) => event[2]);
  twin.onRandom = () => random.shift();
  twin.gameBCCF(() => {
    twin.memory[0xF6CD] = record.room;
    for (const [address, value] of pokes) { twin.memory[address] = value; }
  });
  return twin;
}
let played = 0, playedPasses = 0, blockingFrames = 0, playedEnds = 0;
// ★ M6: zvuk snímků proti druhému průchodu záznamů (`tools/tracesound.py`)
const T_PER_MS = 3500;
let heardRecords = 0, heardCalls = 0, heardWrites = 0, heldFrames = 0;
/**
 * Zvuk snímků jednoho průchodu (nebo startu) proti voláním originálu: volání
 * patří obrazu, před kterým začalo (poslednímu snímku i ta po něm); ve
 * snímku jdou zvuky za sebou. Vrátí volání, která na snímky nevyšla.
 */
function heard(what, frames, calls, times, open) {
  const per = frames.map(() => []);
  const left = [];
  for (const call of calls) {
    let at = times.filter((t) => t <= call[2]).length;
    if (at >= frames.length) {
      if (open) { left.push(call); continue; }
      at = frames.length-1;
    }
    per[at].push(call);
  }
  frames.forEach((f, i) => {
    const writes = [];
    let total = 0;
    for (const call of per[i]) {
      for (let k = 0; k < call[4].length; k += 2) { writes.push(call[4][k]+total, call[4][k+1]); }
      total += call[3];
      heardCalls++;
      heardWrites += call[4].length/2;
    }
    check(f.beeperT === total, what+', snímek '+i+': zvuk '+f.beeperT+' T, originál '+total);
    check(Array.isArray(f.beeper) && f.beeper.length === writes.length, what+', snímek '+i+': zápisů '+(f.beeper || []).length/2+', originál '+writes.length/2);
    counter.checks += writes.length;
    for (let k = 0; k < writes.length; k++) {
      if (f.beeper[k] !== writes[k]) {
        counter.checks--;
        check(false, what+', snímek '+i+': '+(k % 2 ? 'bajt' : 'čas')+' zápisu '+(k >> 1)+' je '+f.beeper[k]+', originál '+writes[k]);
      }
    }
    const tick = f.ending ? END_MS : f.blocking ? BLOCKING_MS : PASS_MS;
    check(f.holdMs === Math.max(tick, total/T_PER_MS), what+', snímek '+i+': stojí '+f.holdMs+' ms, zvuk '+(total/T_PER_MS).toFixed(1)+' ms a tik '+tick);
    if (total/T_PER_MS > tick) { heldFrames++; }
  });
  return left;
}
const startRooms = new Set();
// M4: celé partie; M5: zvířata po druzích (`tools/traceentities.py`), když jsou nahraná
const records = rules.records.map((name) => ['build/rules/', name]);
let playedEntities = 0;
if (fs.existsSync(path.join(ROOT, 'build/entities/index.json'))) {
  for (const name of json('build/entities/index.json').records) { records.push(['build/entities/', name]); }
}
for (const [dir, name] of records) {
  if (name === 'rzx') { continue; }
  const record = json(dir+name+'.json');
  // co worker zadat neumí: zápisy do dat uprostřed záznamu, klávesy mimo šest ovládání
  if (record.passes.some((pass) => pass.pokes || [...pass.keys].some((key) => !(key in KEYS)))) { continue; }
  played++;
  playedEntities += dir === 'build/entities/' ? 1 : 0;
  const pokes = record.pokes.slice();
  if (record.x !== null) { pokes.push([0xF6AB, record.x]); }
  if (record.y !== null) { pokes.push([0xF6AC, record.y]); }
  const random = [];
  for (const events of [record.start.events].concat(record.passes.map((pass) => pass.events))) {
    for (const event of events) {
      if (event[0] === 'r') { random.push(event[2]); }
    }
  }
  w = newWorker();
  w.send({id: 'init', session: 1, initData: init({room: record.room, pokes: pokes, test: {random: random}})});
  let f = w.take()[0];
  // start: panel pod prázdnou plochou a čtyři kroky stírání
  const built = record.start.events.filter((event) => event[0] === 'b' || event[0] === 'w');
  check(built.length === 5, name+': start má pět obrazů, je '+built.length);
  const sound = dir === 'build/rules/' && fs.existsSync(path.join(ROOT, 'build/sound', name+'.json')) ? json('build/sound/'+name+'.json') : null;
  const started = [];
  built.forEach((event, i) => {
    if (i > 0) { f = tick(w); }
    started.push(f);
    check(f && f.id === 'frame' && f.blocking === true && fnv(f.screen) === event[2], name+', start: obraz '+i+' proti otisku originálu');
  });
  // zvuk startu, který už na obrazy startu nevyšel, jde s prvním obrazem hry
  let carried = [];
  if (sound) {
    heardRecords++;
    check(sound.passes.length === record.passes.length, name+': záznam zvuku má '+sound.passes.length+' průchodů, partie '+record.passes.length);
    carried = heard(name+', start', started, sound.start.sound, built.map((event) => event[1]), true);
  }
  screen(f, record.start.screen, name+', start');
  startRooms.add(record.room);
  const memory = twinOf(record, pokes).memory;
  let over = [];
  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    w.send(Object.assign({id: 'controls'}, held(...[...pass.keys].map((key) => KEYS[key]))));
    const last = number === record.passes.length-1;
    const ends = last && record.end !== 'script';
    // obrazy: `$D50F`, kroky stírání a kroky závěrečné sekvence; čekání na klávesu
    const pictures = pass.events.filter((event) => event[0] === 'f' || event[0] === 'w' || event[0] === 'k'
                                                   || (event[0] === 'd' && ENDING_TURNS[event[2]]))
      .map((event) => [event[0], event[0] === 'd' ? event[3] : event[2]]);
    const frames = [];
    for (let i = 0; i < pictures.length-1; i++) {
      f = tick(w);
      frames.push(f);
      blockingFrames++;
      check(f && f.id === 'frame' && f.blocking === true && f.ending === false && fnv(f.screen) === pictures[i][1],
            what+': obraz '+i+' blokující sekvence proti otisku originálu');
    }
    w.send({id: 'tick'});
    const out = w.take();
    f = out[0];
    over = over.concat(out.slice(1));
    frames.push(f);
    if (sound && sound.passes[number]) {
      // zvuk před obrazem jde s ním; co zbylo ze startu, s prvním
      const times = pass.events.filter((event) => event[0] === 'f' || event[0] === 'w' || event[0] === 'k'
                                                  || (event[0] === 'd' && ENDING_TURNS[event[2]])).map((event) => event[1]);
      const calls = carried.map((call) => [call[0], call[1], -1, call[3], call[4]]).concat(sound.passes[number].sound);
      carried = [];
      heard(what, frames, calls, times, false);
    }
    for (let i = 0; i < pass.writes.length; i += 2) { memory[pass.writes[i]] = pass.writes[i+1]; }
    if (ends) {
      check(f && f.id === 'frame' && f.ending === record.end && f.blocking === true, what+': obrazovka konce je poslední snímek, ending '+(f && f.ending));
    } else {
      check(f && f.id === 'frame' && f.blocking === false && f.ending === false, what+': poslední snímek průchodu není blokující');
    }
    counter.checks += 6912;
    for (let i = 0; i < 6912; i++) {
      if (f.screen[i] !== memory[0x4000+i]) {
        counter.checks--;
        check(false, what+': '+hex(0x4000+i, 4)+' je '+hex(f.screen[i])+', originál '+hex(memory[0x4000+i]));
      }
    }
    check(f.room === memory[0xF6CD] && f.x === memory[0xF6AB] && f.y === memory[0xF6AC], what+': místnost a poloha proti paměti originálu');
    check(f.lives === memory[0xB933] && f.pockets[0] === memory[0xB934] && f.pockets[1] === memory[0xB935] && f.solved === memory[0xF6A6],
          what+': životy, kapsy a počet vyřešeného proti paměti originálu');
    playedPasses++;
  });
  check(over.length === 0 && w.take().length === 0, name+': žádná zpráva navíc');
  if (record.end === 'gameOver' || record.end === 'solved') {
    playedEnds++;
    w.send({id: 'tick'});
    const rest = w.take();
    const solved = memory[0xF6A6]*3 & 0xFF;
    check(rest.length === 1 && rest[0].id === 'gameOver' && rest[0].won === (record.end === 'solved')
          && rest[0].percent === (solved >= 0x50 ? solved+4 : solved), name+': po obrazovce konce zpráva gameOver s procenty');
    w.send({id: 'tick'});
    check(w.take().length === 0, name+': po konci hry worker stojí');
  }
}
check(played >= 100, 'worker přehrál aspoň 100 partií originálu, je '+played);
check(startRooms.size === ROOMS, 'start ve všech '+ROOMS+' místnostech, je '+startRooms.size);
check(playedEnds >= 5, 'aspoň pět partií do konce hry, je '+playedEnds);
check(heardRecords >= 100 && heardCalls > 50000, 'zvuk aspoň 100 partií a 50 000 volání, je '+heardRecords+' a '+heardCalls);
check(heldFrames > 0, 'aspoň jeden snímek drží jeho zvuk déle než tik');
console.log('  zvuk: '+heardRecords+' partií, '+heardCalls+' volání, '+heardWrites+' zápisů na port; '+heldFrames+' snímků drží zvuk déle než tik');
counter.section(played+' partií originálu přes controls a tick ('+playedEntities+' z M5): '+playedPasses+' průchodů, '+blockingFrames+' blokujících snímků, '+playedEnds+' konců');

// ------------------------------------------------------------ vrstva Wallyho, konec hry, ztráta života
{
  // ztráta života záznamem dat (`?devPoke=`): 95 obrazů po tiku a o život méně
  w = newWorker();
  w.send({id: 'init', session: 1, initData: init({pokes: [[0xF6C6, 1]]})});
  w.take();
  let f;
  for (let i = 0; i < 4; i++) { f = tick(w); }
  let count = 0;
  // ★ M6: obraz stojí tik, nebo svůj zvuk, když je delší
  let clock = f.clock+f.holdMs, held95 = 0;
  w.send(Object.assign({id: 'controls'}, held('right', 'pick1')));
  do {
    f = tick(w);
    if (count < 95 && Math.abs(f.clock-clock) > 1e-6) { held95++; }
    clock = f.clock+f.holdMs;
    count++;
    if (count === 3) { w.send(Object.assign({id: 'controls'}, none())); }
  } while (f.blocking && count < 200);
  check(count === 96, 'ztráta života: 95 blokujících snímků a snímek průchodu, je '+count);
  check(f.lives === GLOBAL.lives-1, 'ztráta života: o život méně');
  check(held95 === 0 && f.clock >= 100*BLOCKING_MS && f.clock < 100*BLOCKING_MS+50, 'hodiny hry jdou v blokující sekvenci po blockingMs, nebo po zvuku obrazu: '+f.clock);
  const after = f.x;
  f = tick(w);
  check(f.x === after, 'stisk během blokující sekvence se zahodil: x '+f.x+', po ztrátě života '+after);
  // vrstva Wallyho: buňky a body proti převodu nad stejnou pamětí
  const twin = newRules();
  twin.loadColours(DATA['zx/colours']);
  twin.onRandom = () => 0;
  twin.gameBCCF();
  twin.passBBBA();
  w = newWorker();
  w.send({id: 'init', session: 1, initData: init({test: {random: new Array(64).fill(0)}})});
  w.take();
  for (let i = 0; i < 4; i++) { tick(w); }
  f = tick(w);
  const wally = twin.wallyShown();
  check(f.wally && JSON.stringify(f.wally) === JSON.stringify(JSON.parse(JSON.stringify(wally))), 'vrstva Wallyho ve snímku = GameLogic.wallyShown()');
  check(wally && wally.cells.length === 2*12 && wally.points.length > 2*40, 'vrstva Wallyho: 12 buněk a body');
  // barvy po bodech (data/zx/colours.json): každý bod Wallyho má právě jednu barvu
  {
    const all = new Map(), own = new Map();
    for (let i = 0; i < wally.points.length; i += 2) { all.set(wally.points[i], wally.points[i+1]); }
    let twice = 0;
    for (const part of wally.parts) {
      for (let i = 0; i < part.points.length; i += 2) {
        twice += (own.get(part.points[i]) || 0) & part.points[i+1] ? 1 : 0;
        own.set(part.points[i], (own.get(part.points[i]) || 0) | part.points[i+1]);
      }
    }
    check(wally.parts.length >= 2 && twice === 0 && all.size === own.size && [...all].every(([offset, bits]) => own.get(offset) === bits),
          'barvy Wallyho po bodech: '+wally.parts.length+' barev, každý jeho bod má právě jednu');
    const bare = newRules();
    bare.onRandom = () => 0;
    bare.gameBCCF();
    bare.passBBBA();
    const a = bare.wallyShown(), b = wally;
    check(a.parts.length === 0 && JSON.stringify(a.points) === JSON.stringify(b.points) && JSON.stringify(a.cells) === JSON.stringify(b.cells),
          'bez souboru barev: žádné barvy po bodech, buňky a body tytéž');
  }
  // vrstvy ostatních spritů proti převodu nad stejnou pamětí
  check(JSON.stringify(f.sprites) === JSON.stringify(JSON.parse(JSON.stringify(twin.spritesShown()))), 'vrstvy spritů ve snímku = GameLogic.spritesShown()');
  // poslední život: snímky a pak gameOver s procenty
  w = newWorker();
  w.send({id: 'init', session: 4, initData: init({pokes: [[0xF6C6, 1], [0xB933, 0], [0xF6A6, 28]]})});
  w.take();
  for (let i = 0; i < 4; i++) { tick(w); }
  let messages = [];
  for (let i = 0; i < 200 && !messages.some((message) => message.id === 'gameOver'); i++) {
    w.send({id: 'tick'});
    messages = messages.concat(w.take());
  }
  const over = messages[messages.length-1];
  check(over.id === 'gameOver' && over.session === 4 && over.won === false, 'poslední život: zpráva gameOver');
  // ★ `$B99B`: 28 × 3 = 84 ≥ 80 → + 4
  check(over.percent === 88, 'gameOver nese procenta originálu ($B99B): '+over.percent);
  check(messages.length === 97 && messages.slice(0, -1).every((message) => message.id === 'frame'), 'před gameOver 95 snímků ztráty života a obrazovka konce, je '+(messages.length-1));
  const end = messages[messages.length-2];
  check(end.ending === 'gameOver' && messages.slice(0, -2).every((message) => message.ending === false), 'obrazovka konce je jen poslední snímek');
  check(end.clock === messages.slice(0, -2).reduce((sum, message) => sum+message.holdMs, 5*BLOCKING_MS) && end.clock >= 100*BLOCKING_MS && end.clock < 100*BLOCKING_MS+50,
        'obrazovka konce přijde po posledním obrazu ztráty života: '+end.clock);
  // schovaná volba originálu (`?devImmortal=1`): životy neubývají
  w = newWorker();
  w.send({id: 'init', session: 4, initData: init({immortal: true, pokes: [[0xF6C6, 1], [0xB933, 0]]})});
  w.take();
  let alive = null;
  for (let i = 0; i < 110; i++) {
    w.send({id: 'tick'});
    const got = w.take();
    check(got.length === 1 && got[0].id === 'frame', 'immortal: tick '+i+' je snímek');
    alive = got[0];
  }
  check(alive.lives === 0 && alive.blocking === false && alive.ending === false, 'immortal: po ztrátě posledního života hra běží dál');
  // ★ `$B99B`: tři procenta za každou vyřešenou část, od `$50` čtyři navíc
  for (const [solved, percent] of [[0, 0], [1, 3], [26, 78], [27, 85], [32, 100]]) {
    w = newWorker();
    w.send({id: 'init', session: 4, initData: init({pokes: [[0xF6C6, 1], [0xB933, 0], [0xF6A6, solved]]})});
    w.take();
    let last = null;
    for (let i = 0; i < 200 && !(last && last.id === 'gameOver'); i++) {
      w.send({id: 'tick'});
      last = w.take().pop();
    }
    check(last && last.id === 'gameOver' && last.percent === percent, 'procenta při '+solved+' vyřešených: '+(last && last.percent)+', má být '+percent);
  }
  // barva Wallyho vypnutá v datech: snímek to hlásí a vrstvu nemá
  w = newWorker();
  w.send({id: 'init', session: 1, initData: init({pokes: [[0xF6CF, 1]]})});
  w.take();
  for (let i = 0; i < 4; i++) { tick(w); }
  f = tick(w);
  check(f.colourOff === true && f.wally === null, 'barva Wallyho vypnutá: colourOff a žádná vrstva');
}
counter.section('ztráta života, vrstva Wallyho, konec hry');

// ------------------------------------------------------------ závěr hry
{
  // ★ `$BC6E`: místnost 19 s oběma příznaky – originál skončí už při stavbě místnosti
  const record = json('build/rules/finished.json');
  const steps = record.passes[record.passes.length-1].events.filter((event) => event[0] === 'd' && ENDING_TURNS[event[2]]);
  const key = record.passes[record.passes.length-1].events.filter((event) => event[0] === 'k')[0];
  check(steps.length === 307 && key, 'záznam závěru má 307 kroků a čekání na klávesu');
  w = newWorker();
  w.send({id: 'init', session: 6, initData: init({room: 19, pokes: [[0xF6F0, 0x64], [0xF6F1, 1], [0xF6A6, 0x20]]})});
  let f = w.take()[0];
  let clock = 0;
  steps.forEach((event, i) => {
    if (i > 0) { f = tick(w); }
    check(f && f.id === 'frame' && f.blocking === true && f.ending === false && fnv(f.screen) === event[3], 'závěr: krok '+i+' proti otisku originálu');
    check(f.clock === clock, 'závěr: krok '+i+' v čase '+clock+', je '+f.clock);
    clock += ScreenLayout.FINISHED_MS[event[2]];
  });
  f = tick(w);
  check(f.ending === 'solved' && fnv(f.screen) === key[2], 'závěr: YOU SOLVED 100% proti otisku originálu');
  w.send({id: 'tick'});
  const rest = w.take();
  check(rest.length === 1 && rest[0].id === 'gameOver' && rest[0].won === true && rest[0].percent === 100, 'závěr: gameOver s won a 100 %');
  // obrazovka konce stojí endMs; stisk ji ukončí až po vteřině
  const last = {room: 19, pokes: [[0xF6F0, 0x64], [0xF6F1, 1]], headless: false, blockingMs: 1, passMs: 1};
  w = newWorker();
  w.send({id: 'init', session: 6, initData: init(Object.assign({endMs: 1500}, last, {finishedMs: {0x02EE: 1, 0x0DAC: 1}}))});
  await sleep(1000);
  let got = w.take();
  check(got.some((message) => message.ending === 'solved') && !got.some((message) => message.id === 'gameOver'), 'obrazovka konce přišla a stojí');
  await sleep(1600);
  got = w.take();
  check(got.length === 1 && got[0].id === 'gameOver', 'po endMs přijde gameOver sám');
  w = newWorker();
  w.send({id: 'init', session: 6, initData: init(Object.assign({endMs: 60000}, last, {finishedMs: {0x02EE: 1, 0x0DAC: 1}}))});
  await sleep(1200);
  check(w.take().some((message) => message.ending === 'solved'), 'obrazovka konce přišla');
  w.send(Object.assign({id: 'controls'}, held('jump')));
  w.send(Object.assign({id: 'controls'}, none()));
  check(w.take().length === 0, 'stisk hned po obrazovce konce ji neukončí');
  await sleep(1100);
  w.send(Object.assign({id: 'controls'}, held('jump')));
  got = w.take();
  check(got.length === 1 && got[0].id === 'gameOver' && got[0].won === true, 'stisk po vteřině obrazovku konce ukončí');
  w.send({id: 'reset'});
}
counter.section('závěr hry, obrazovka konce');

// ------------------------------------------------------------ ovládání
w = newWorker();
w.send({id: 'init', session: 1, initData: init()});
w.take();
for (let i = 0; i < 4; i++) { tick(w); }
w.send(Object.assign({id: 'controls', bogus: true}, held('pick2')));
let f = tick(w);
check(f.controls.pick2 === true && f.controls.left === false, 'stav ovládání ve snímku');
check(!('bogus' in f.controls), 'neznámý klíč ovládání se zahodí');
w.send(Object.assign({id: 'controls'}, none()));
tick(w);
// krátký stisk: dolů a nahoru dřív, než průchod vstupy přečte
w.send(Object.assign({id: 'controls'}, held('left')));
w.send(Object.assign({id: 'controls'}, none()));
f = tick(w);
check(f.x === GLOBAL.x-2, 'krátký stisk vlevo se do průchodu podrží: x '+f.x);
f = tick(w);
check(f.x === GLOBAL.x-2, 'krátký stisk platí jeden průchod');
// částečná zpráva nemění ostatní
w.send({id: 'controls', left: true});
w.send({id: 'controls', pick1: true});
f = tick(w);
check(f.controls.left === true && f.controls.pick1 === true && f.controls.pick2 === false && f.x === GLOBAL.x-4, 'chybějící pole zprávy controls se nemění');
w.send(Object.assign({id: 'controls'}, none()));
tick(w);
// ★ vlevo i vpravo naráz: vpravo má přednost (`$C41F`)
f = press(w, 'left', 'right');
check(f.x === GLOBAL.x-2, 'vlevo i vpravo naráz: vpravo, x '+f.x);
// akce = nahoru: s lukem v kapse vystřelí
w = newWorker();
w.send({id: 'init', session: 1, initData: init({pokes: [[0xB934, 0x0E]]})});
w.take();
for (let i = 0; i < 4; i++) { tick(w); }
f = press(w, 'action');
const quiet = tick(newWorkerAt5());
check(fnv(f.screen) !== fnv(quiet.screen), 'akce s lukem v kapse: šíp v obraze');
function newWorkerAt5() {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: init({pokes: [[0xB934, 0x0E]]})});
  worker.take();
  for (let i = 0; i < 4; i++) { tick(worker); }
  return worker;
}
counter.section('ovládání');

// ------------------------------------------------------------ zvuk (M6)
{
  // hudba hraje od startu: každý druhý průchod dvě noty
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: init({})});
  let frames = [worker.take()[0]];
  for (let i = 0; i < 24; i++) { frames.push(tick(worker)); }
  check(frames.every((f) => Array.isArray(f.beeper) && typeof f.beeperT === 'number' && f.holdMs >= (f.blocking ? BLOCKING_MS : PASS_MS)),
        'každý snímek nese beeper, beeperT a holdMs');
  check(frames.every((f) => f.music === true), 'hudba je od startu zapnutá');
  // zvuky snímku jménem: noty mezi nimi nejsou (hudbu hraje vlastní sběrnice)
  check(frames.every((f) => Array.isArray(f.sounds)) && frames.slice(5).every((f) => f.sounds.length === 0), 'sounds: noty hudby se nejmenují');
  {
    // bez writes (aplikace) snímek zápisy na port nenese, délku zvuku ano
    const plain = newWorker();
    plain.send({id: 'init', session: 1, initData: init({writes: false})});
    const got = [plain.take()[0]];
    for (let i = 0; i < 8; i++) { got.push(tick(plain)); }
    check(got.every((f) => f.beeper === undefined && f.beeperTune === undefined && typeof f.beeperT === 'number' && Array.isArray(f.sounds)),
          'bez writes snímek nese sounds a beeperT, zápisy na port ne');
    check(got.every((f, i) => f.beeperT === frames[i].beeperT && f.holdMs === frames[i].holdMs), 'a stojí stejně dlouho');
  }
  const withSound = frames.slice(5).filter((f) => f.beeperT > 0).length;
  // ★ dvojice not může být celá pomlka (`$FE $FE`)
  check(withSound >= 7 && withSound <= 10, 'hudba: noty nejvýš v každém druhém průchodu, z 20 jich má zvuk '+withSound);
  check(frames.slice(5).every((f, i, all) => !(f.beeperT > 0 && i > 0 && all[i-1].beeperT > 0)), 'hudba: dva průchody po sobě zvuk nemají');
  check(frames.every((f) => f.beeper.length % 2 === 0 && f.beeper.every((v, i) => i % 2 ? (v === 0x00 || v === 0x10) : (v >= 0 && v < f.beeperT))),
        'zápisy jsou dvojice čas v rámci zvuku a bajt $00 / $10');
  check(frames.every((f) => f.beeper.every((v, i) => i % 2 || i < 2 || v > f.beeper[i-2])), 'časy zápisů ve snímku rostou');
  // hudba má vlastní hlasitost: snímek říká, které zápisy jsou noty (místa v beeper)
  const tuned = (f) => { let n = 0; for (let k = 0; k < f.beeperTune.length; k += 2) { n += f.beeperTune[k+1]-f.beeperTune[k]; } return n; };
  check(frames.every((f) => Array.isArray(f.beeperTune) && f.beeperTune.length % 2 === 0
                            && f.beeperTune.every((v, k) => v % 2 === 0 && v <= f.beeper.length && (k === 0 || v >= f.beeperTune[k-1]))),
        'beeperTune jsou rostoucí dvojice od–do uvnitř beeper');
  check(frames.slice(5).every((f) => tuned(f) === f.beeper.length) && frames.slice(5).some((f) => f.beeperTune.length > 0),
        've stojící hře s hudbou jsou všechny zápisy noty');
  // snímek nese jen svůj zvuk: druhý worker se stejným semínkem dá totéž
  const twin = newWorker();
  twin.send({id: 'init', session: 1, initData: init({})});
  const again = [twin.take()[0]];
  for (let i = 0; i < 24; i++) { again.push(tick(twin)); }
  check(frames.every((f, i) => f.beeper.join() === again[i].beeper.join() && f.beeperT === again[i].beeperT), 'zvuk je se stejným semínkem stejný');

  // hudba vypnutá z init: klávesu 5 zmáčkne worker v prvním průchodu, pak jsou slyšet kroky
  const quiet = newWorker();
  quiet.send({id: 'init', session: 1, initData: init({music: false})});
  frames = [quiet.take()[0]];
  for (let i = 0; i < 5; i++) { frames.push(tick(quiet)); }
  check(frames[5].music === false, 'music: false – po prvním průchodu je hudba vypnutá');
  quiet.send(Object.assign({id: 'controls'}, held('right')));
  frames = [];
  for (let i = 0; i < 18; i++) { frames.push(tick(quiet)); }
  check(frames.every((f) => f.music === false), 'vypnutá hudba zůstává vypnutá');
  const steps = frames.filter((f) => f.beeperT > 0);
  check(steps.length >= 5 && steps.length <= 6, 'bez hudby kroky: efekt 5 každý třetí průchod chůze, z 18 jich má zvuk '+steps.length);
  check(steps.every((f) => f.beeperT === 38582 && f.beeper.length === 44), 'krok je efekt 5: 22 zápisů, 38 582 T');
  check(steps.every((f) => f.beeperTune.length === 0), 'krok není nota: beeperTune prázdné');
  check(frames.every((f) => f.sounds.join() === (f.beeperT > 0 ? 'effect5' : '')), 'krok se jmenuje effect5, jiný snímek zvuk nemá');
  // zpráva music: hudba zpátky, kroky zmizí
  quiet.send({id: 'music', on: true});
  frames = [];
  for (let i = 0; i < 12; i++) { frames.push(tick(quiet)); }
  check(frames[0].music === true && frames.every((f) => f.music === true), 'zpráva music on: hudba od dalšího průchodu hraje');
  check(frames.filter((f) => f.beeperT > 0).every((f) => f.beeperT > 50000), 's hudbou kroky slyšet nejsou');
  quiet.send({id: 'music', on: false});
  check(tick(quiet).music === false && tick(quiet).music === false, 'zpráva music off: hudba vypnutá a zůstává');

  // ★ zvuk delší než tik drží snímek: šum místnosti 16 (323 ms) a hodiny hry
  const noisy = newWorker();
  noisy.send({id: 'init', session: 1, initData: init({room: 16, music: false, immortal: true, pokes: [[0xF6AB, 0x60]]})});
  frames = [noisy.take()[0]];
  for (let i = 0; i < 160 && !frames.some((f) => f.beeperT > 1000000); i++) { frames.push(tick(noisy)); }
  const long = frames.findIndex((f) => f.beeperT > 1000000);
  check(long >= 0, 'místnost 16: šum $A8FF přijde (Wally v pásu, už při stavbě místnosti)');
  if (long >= 0) {
    const f = frames[long];
    check(f.sounds.includes('noise'), 'snímek se šumem ho jmenuje: '+f.sounds.join('+'));
    check(Math.abs(f.holdMs-f.beeperT/T_PER_MS) < 1e-9 && f.holdMs > 300, 'snímek se šumem stojí, dokud šum zní: '+f.holdMs.toFixed(1)+' ms');
    const next = tick(noisy);
    check(Math.abs(next.clock-f.clock-f.holdMs) < 1e-6, 'hodiny hry jdou po snímku se šumem o jeho délku dál: '+(next.clock-f.clock).toFixed(1)+' ms');
  }
}
counter.section('zvuk: hudba, kroky, vypínač, zvuk delší než tik');

// ------------------------------------------------------------ semínko
function run(seed) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: init({seed: seed})});
  const numbers = [fnv(worker.take()[0].screen)];
  for (let i = 0; i < 60; i++) {
    const message = i % 9 < 5 ? press(worker, i % 2 ? 'right' : 'jump') : tick(worker);
    numbers.push(fnv(message.screen), message.random, message.seed);
  }
  return numbers;
}
check(run(42).join() === run(42).join(), 'stejné semínko = stejný běh');
// ★ náhodu čtou rutiny místností: v místnosti 24 padají věci na náhodná místa
function fall(seed) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: init({seed: seed, room: 24})});
  const numbers = [];
  for (let i = 0; i < 80; i++) { numbers.push(fnv(tick(worker).screen)); }
  return numbers.join();
}
check(fall(42) === fall(42) && fall(42) !== fall(43), 'místnost 24: stejné semínko = stejný běh, jiné semínko = jiný');
check(new Set(run(42).filter((value, index) => index % 3 === 1)).size > 10, 'běh prochází různé obrazovky');

// ------------------------------------------------------------ reset, nová relace
w.send({id: 'init', session: 8, initData: init()});
out = w.take();
check(out.length === 1 && out[0].session === 8 && out[0].pass === 0 && out[0].x === GLOBAL.x && out[0].room === GLOBAL.room, 'nový init: nová relace od průchodu 0');
check(CONTROLS.every((key) => out[0].controls[key] === false), 'nový init: ovládání puštěné');
w.send({id: 'reset'});
w.send({id: 'tick'});
w.send({id: 'controls', left: true});
check(w.take().length === 0, 'reset: po něm worker nic neposílá');

// ------------------------------------------------------------ hodiny
w = newWorker();
w.send({id: 'init', session: 1, initData: init()});
w.take();
await sleep(250);
check(w.take().length === 0, 'headless: worker sám netiká');
w = newWorker();
w.send({id: 'init', session: 2, initData: init({headless: false})});
await sleep(1000);
out = w.take();
let passes = out.length-1;
const expected = Math.round(1000/PASS_MS);
check(passes >= expected-3 && passes <= expected+1, 'hodiny: za 1 s '+expected+' průchodů (−3 / +1), je '+passes);
check(out.every((message, index) => message.pass === index), 'hodiny: průchody jdou po jednom');
w.send({id: 'tick'});
check(w.take().length === 0, 'tick bez headless nic nedělá');

w.send({id: 'pause'});
w.take();
await sleep(300);
check(w.take().length === 0, 'pause: hodiny stojí');
w.send({id: 'continue'});
await sleep(400);
passes = w.take().length;
check(passes >= 3 && passes <= 5, 'continue: hodiny jdou dál (za 400 ms 3–5 průchodů), je '+passes);
w.send({id: 'continue'});
await sleep(400);
out = w.take();
passes = out.length;
check(passes >= 4 && passes <= 5, 'continue bez pause: hodiny nejdou dvakrát, je '+passes);

// zdržení hlavního vlákna: po něm jeden průchod, nic se nedohání (R-046)
const before = out.length ? out[out.length-1].clock : 0;
const until = Date.now()+400;
while (Date.now() < until) { /* vlákno stojí */ }
await sleep(5);
out = w.take();
passes = out.length;
check(passes === 1, 'po zdržení 400 ms přijde jeden průchod, ne dohánění; přišlo '+passes);
check(passes === 1 && out[0].clock-before >= 350, 'po zdržení jdou hodiny hry o zdržení dál: '+(passes ? out[0].clock-before : '–')+' ms');

// passMs z initData
w.send({id: 'init', session: 3, initData: init({headless: false, passMs: 20, blockingMs: 20})});
await sleep(1000);
out = w.take();
passes = out.length-1;
check(passes >= 40 && passes <= 51, 'passMs 20: za 1 s 40–51 průchodů, je '+passes);
check(out[1].passMs === 20, 'passMs ve snímku');
w.send({id: 'reset'});
await sleep(150);
check(w.take().length === 0, 'reset: hodiny stojí');

counter.section('reset a hodiny');

{
  // ? snímek nese text, o který rutina místnosti žádá (`text`: číslo a znaky).
  // Kontrola proti obrazu originálu: text, který worker sám posouvá ve videopaměti, je výřez
  // pruhu složeného z bajtů fontu těch znaků tak, jak tiskne `$A7F1` (tučně, bod i linka dvakrát; posouvají se linky 1–14)
  const glyphsOf = (text) => Array.from(text).flatMap((char) => { const code = char == '£' ? 0x60 : (char == '©' ? 0x7F : char.charCodeAt(0)); return Array.from(FONT.slice((code-32)*8, (code-32)*8+8)); });
  const lines = [0x11C0, 0x12C0, 0x13C0, 0x14C0, 0x15C0, 0x16C0, 0x17C0, 0x10E0, 0x11E0, 0x12E0, 0x13E0, 0x14E0, 0x15E0, 0x16E0];
  const WINDOW = 224;
  const stripOf = (glyphs) => {
    const width = glyphs.length*2+2*WINDOW, rows = lines.map(() => new Uint8Array(width));
    glyphs.forEach((bits, i) => {
      const bold = (bits | (bits << 1)) & 0xFF, row = i & 7;
      for (let bit = 0; bit < 8; bit++) {
        if (bold & (0x80 >> bit)) {
          for (const y of [row*2, row*2+1]) { if (y >= 1 && y <= 14) { rows[y-1].fill(1, WINDOW+(i >> 3)*16+bit*2, WINDOW+(i >> 3)*16+bit*2+2); } }
        }
      }
    });
    return rows;
  };
  // sloupce 2–29, které atributy ukazují
  const windowOf = (frame) => lines.map((line) => { const row = new Uint8Array(WINDOW); for (let x = 0; x < WINDOW; x++) { row[x] = (frame.screen[line+2+(x >> 3)] >> (7-(x & 7))) & 1; } return row; });
  const found = (strip, window) => { for (let d = 0; d+WINDOW <= strip[0].length; d++) { if (window.every((row, y) => row.every((value, x) => value === strip[y][d+x]))) { return true; } } return false; };
  let asking = 0, held = 0, shaped = 0, silent = 0, lit = 0;
  const ids = new Set();
  for (let room = 0; room < 31; room++) {
    const worker = newWorker();
    worker.send({id: 'init', session: 1, initData: init({room: room})});
    let frames = worker.take();
    for (let i = 0; i < 60; i++) { frames.push(tick(worker)); }
    const texts = frames.filter((frame) => frame.text);
    if (frames.some((frame) => frame.text === undefined || frame.text === false)) { check(false, 'místnost '+room+': snímek hry bez slova o textu'); }
    if (texts.length == 0) { silent++; continue; }
    asking++;
    const text = texts[0].text;
    ids.add(text.id);
    shaped += texts.every((frame) => frame.text.id === text.id && frame.text.text === text.text && typeof text.text == 'string' && text.text.length >= 4 && !('glyphs' in text)) ? 1 : 0;
    const strip = stripOf(glyphsOf(text.text));
    const windows = frames.slice(20).map(windowOf);
    lit += windows.some((window) => window.some((row) => row.some((value) => value))) ? 1 : 0;
    held += windows.every((window) => found(strip, window)) ? 1 : 0;
  }
  const texts = 'běžící texty: '+asking+' místností žádá hned po startu ('+ids.size+' různých textů), ve všech je text originálu výřez pruhu ze znaků snímku ('+held+'), '+silent+' místností nežádá';
  check(asking >= 5 && shaped == asking && held == asking && lit == asking && silent == 31-asking, texts);
  console.log('  '+texts);
}
counter.section('běžící text');
counter.done();
