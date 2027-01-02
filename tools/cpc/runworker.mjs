#!/usr/bin/env node
/**
 * Akceptace CPC-M4 a CPC-M5, worker: `app/cpc/gameWorker.js` bezhlavě proti záznamům
 * originálu.
 *
 *   ./tools/cpc/tracerules.py && ./tools/cpc/traceentities.py && ./tools/cpc/dumpgame.py && ./tools/cpc/runworker.mjs
 *
 * Worker se spustí v atrapě prostředí workeru (`postMessage`, `onmessage`,
 * `setTimeout`, `importScripts`) přesně tak, jak ho načte prohlížeč –
 * klasický skript, žádný `import`. Paměť má z `data/cpc/*.json`, zbytek
 * nula. Kontroluje se (`app/cpc/WORKER-PROTOCOL.md`):
 *
 * - zdrojáky workeru a převodu: žádný `import` / `export`, žádný
 *   `Math.random`; worker si bere `roomRenderer.js`, `gameLogic.js`
 *   a `gameRules.js`
 * - `init`: bez dat, bez kteréhokoli souboru dat, s nesmyslným `passMs`,
 *   `blockingMs` a s místností mimo 0–30 zpráva `error`; jinak snímek
 *   průchodu 0
 * - **partie originálu zadané přes worker** (`build/cpc/rules/`,
 *   `tools/cpc/tracerules.py`, a od CPC-M5 `build/cpc/entities/`,
 *   `tools/cpc/traceentities.py` – zvířata po druzích a **celá dohraná hra
 *   od startu**; originál bez záplat kódu, s rutinami místností; ty bez
 *   zápisů do dat uprostřed a jen s klávesami ovládání):
 *   start, klávesy průchod po průchodu zprávou `controls`, **náhoda
 *   originálu** přes `test.random`, a po každém tiku snímek – **viditelná
 *   videopaměť bajt po bajtu** proti paměti originálu na konci průchodu,
 *   obrazy blokující sekvence (ztráta života) po jednom na tik s otiskem
 *   originálu, zápisy do zvukového čipu u svého obrazu, místnost, Wally,
 *   životy, kapsy, vyřešené části; konec hry: obrazovka konce originálu
 *   (`ending`) s otiskem originálu a `gameOver` s procenty originálu
 * - **zvuk** (CPC-M6; partie, které mají záznam `build/cpc/sound/`,
 *   `tools/cpc/tracesound.py`): zápisy do čipu snímku **s časem
 *   v mikrosekundách** od začátku zvuku snímku (`ay`), čas zvukových rutin
 *   originálu (`ayT`), `holdMs` = delší z tiku a zvuku a hodiny hry
 *   (`clock` = součet `holdMs` předchozích snímků)
 * - **závěr hry** `$32F2`: 123 obrazů s otisky záznamu `finished`, jejich
 *   časy, obrazovka konce, `gameOver` s `won`
 * - obrazovka konce stojí `endMs`, stisk ji ukončí nejdřív po sekundě
 * - ovládání: vlevo + vpravo = vpravo, stisk kratší než průchod se počítá,
 *   stisk během blokující sekvence se ztratí
 * - `pokes`, `immortal` (★ schovaná volba originálu), `room`
 * - determinismus: stejné ovládání → stejné snímky; snímek je vlastní kopie
 * - `tick` jen bezhlavě, `pause` / `continue`, `reset`, relace, neznámá
 *   zpráva
 * - **hodiny**: bez `headless` worker tiká sám po `passMs` (obraz blokující
 *   sekvence po `blockingMs`), jeden průchod na zavolání časovače, nic
 *   nedohání (R-046)
 *
 * Zkouška nástroje: `TWIP_WORKER=cesta/k/kopii.js` (worker),
 * `TWIP_RENDERER`, `TWIP_LOGIC`, `TWIP_RULES` (převod).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { ScreenLayout } = await import(path.join(ROOT, 'app/cpc/screenLayout.js'));
const FILE = path.resolve(ROOT, process.env.TWIP_WORKER || 'app/cpc/gameWorker.js');
const SCRIPTS = {'roomRenderer.js': path.resolve(ROOT, process.env.TWIP_RENDERER || 'app/cpc/roomRenderer.js'),
                 'gameLogic.js': path.resolve(ROOT, process.env.TWIP_LOGIC || 'app/cpc/gameLogic.js'),
                 'gameRules.js': path.resolve(ROOT, process.env.TWIP_RULES || 'app/cpc/gameRules.js')};
const SOURCE = fs.readFileSync(FILE, 'utf8');
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const SCREEN = json('data/cpc/screen.json');
const DATA = {'cpc/screen': SCREEN, 'cpc/rooms': json('data/cpc/rooms.json'),
              'cpc/sprites': json('data/cpc/sprites.json'), 'cpc/panel': json('data/cpc/panel.json'),
              'cpc/game': json('data/cpc/game.json'), 'cpc/sound': json('data/cpc/sound.json')};
const CONTROLS = ['left', 'right', 'jump', 'action', 'pick1', 'pick2', 'stow'];
const PASS_MS = ScreenLayout.PASS_MS, BLOCKING_MS = ScreenLayout.BLOCKING_MS;
// místnost = slovo tabulky seznamů místností
const ROOMS = bytes(DATA['cpc/rooms'].segments.find((segment) => segment.key === 'roomListTable').bytes).length/2, NOTHING = 0xFF;
const VIDEO = 0xC000;
const hidden = (offset) => (offset & 0x7FF) >= 0x600;
// ★ proměnné originálu
const ROOM = 0x0062, WALLY_X = 0x0040, WALLY_Y = 0x0041, LIVES = 0x2E7A, POCKETS = 0x2E7B, SOLVED = 0x003B;
// ★ obrazů ztráty života v jednom průchodu: 2 + 14 × 3 + 1 + 50 a obraz průchodu
const LIFE_PICTURES = 96;

let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (process.env.TWIP_FIRST) { console.log('  ROZDÍL (první)'); process.exit(1); }
    if (shown++ < (Number(process.env.TWIP_SHOWN) || 15)) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
  return ok;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function newWorker() {
  const messages = [];
  let early = null;
  const imported = [];
  const sandbox = {
    onmessage: null,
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
      const source = SCRIPTS[name] || path.join(path.dirname(FILE), name);
      vm.runInContext(fs.readFileSync(source, 'utf8'), sandbox, {filename: source});
    })
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, {filename: FILE});
  return {messages, imported, send(message) { sandbox.onmessage({data: message}); }, take() { return messages.splice(0); }};
}
const init = (extra) => Object.assign({headless: true, seed: 1, passMs: PASS_MS, data: DATA, writes: true}, extra || {});
function start(extra) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: init(extra)});
  const got = worker.take();
  check(got.length === 1 && got[0].id === 'frame' && got[0].pass === 0, 'init pošle snímek 0');
  return [worker, got[0]];
}
function tick(worker) {
  worker.send({id: 'tick'});
  const frames = worker.take();
  check(frames.length === 1 && frames[0].id === 'frame', 'tik dá právě jeden snímek');
  return frames[0] || {video: new Uint8Array(0x4000), pockets: [], ay: [], ayT: 0};
}
/** stisk a puštění mezi dvěma průchody, pak průchod */
function press(worker, ...keys) {
  worker.send(Object.assign({id: 'controls'}, Object.fromEntries(keys.map((key) => [key, true]))));
  worker.send(Object.assign({id: 'controls'}, Object.fromEntries(keys.map((key) => [key, false]))));
  return tick(worker);
}
const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
/** otisk FNV-1a viditelné části snímku, jako v tools/cpc/tracephysics.py */
function fnv(video) {
  let h = 0x811C9DC5;
  for (let i = 0; i < 0x4000; i++) {
    if (!hidden(i)) { h = Math.imul(h ^ video[i], 0x01000193) >>> 0; }
  }
  return h;
}
/** viditelná část snímku proti videopaměti originálu; skryté části snímku nulové */
function picture(frame, expected, what) {
  let wrong = 0, first = -1;
  for (let offset = 0; offset < 0x4000; offset++) {
    if (hidden(offset)) {
      check(frame.video[offset] === 0, () => what+': skrytá část snímku není nulová');
      continue;
    }
    checks++;
    if (frame.video[offset] !== expected[offset]) {
      wrong++;
      if (first < 0) { first = offset; }
    }
  }
  if (wrong) {
    diffs += wrong;
    if (process.env.TWIP_FIRST) { console.log('  ROZDÍL (první)'); process.exit(1); }
    if (shown++ < (Number(process.env.TWIP_SHOWN) || 15)) { console.log(`  ROZDÍL: ${what}: ${wrong} bajtů obrazu jinak, první řádek ${(first & 0x7FF) >> 6} linka ${first >> 11} bajt ${first & 63}`); }
  }
}

// --- zdrojáky
for (const [name, source] of [['worker', SOURCE], ...Object.entries(SCRIPTS).map(([name, file]) => [name, fs.readFileSync(file, 'utf8')])]) {
  check(!/^\s*(import|export)\b/m.test(source) && !/await import/.test(source), name+' je klasický skript');
  check(!/Math\.random/.test(source), name+': žádný Math.random');
}

// --- init
let worker = newWorker();
check(worker.imported.length === 3 && worker.imported[0].indexOf('roomRenderer.js') === 0 && worker.imported[1].indexOf('gameLogic.js') === 0
      && worker.imported[2].indexOf('gameRules.js') === 0,
      'worker si bere roomRenderer.js, gameLogic.js a gameRules.js');
worker.send({id: 'tick'});
worker.send({id: 'controls', left: true});
check(worker.take().length === 0, 'před init worker nic neposílá');
const without = (name) => Object.fromEntries(Object.entries(DATA).filter(([key]) => key !== name));
for (const [what, initData, word] of [
  ['bez dat', {headless: true, seed: 1}, /cpc\/screen/],
  ...Object.keys(DATA).map((name) => ['bez '+name, init({data: without(name)}), new RegExp(name)]),
  ['s nesmyslným passMs', init({passMs: -5}), /passMs/],
  ['s nulovým passMs', init({passMs: 0}), /passMs/],
  ['s nesmyslným blockingMs', init({blockingMs: -1}), /blockingMs/],
  ['s nesmyslným endMs', init({endMs: 0}), /endMs/],
  ['s místností 31', init({room: ROOMS}), /room/],
  ['s místností −1', init({room: -1}), /room/],
  ['s místností 1,5', init({room: 1.5}), /room/]]) {
  worker = newWorker();
  worker.send({id: 'init', session: 7, initData: initData});
  const got = worker.take();
  check(got.length === 1 && got[0].id === 'error' && got[0].session === 7 && word.test(got[0].message), 'init '+what+' hlásí chybu');
  worker.send({id: 'tick'});
  check(worker.take().length === 0, 'po chybě ('+what+') worker mlčí');
}

// --- snímek 0
worker = newWorker();
worker.send({id: 'init', session: 3, initData: init()});
let got = worker.take();
const first = got[0];
check(got.length === 1 && first.id === 'frame' && first.session === 3 && first.pass === 0, 'init pošle snímek 0');
check(first.video instanceof Uint8Array && first.video.length === ScreenLayout.VIDEO_SIZE, 'snímek nese 16 KB videopaměti');
check(first.mode === SCREEN.title.mode && first.border === SCREEN.title.border && same(first.inks, SCREEN.title.inks), 'režim, rámeček a pera z dat');
check(JSON.stringify(first.crtc) === JSON.stringify(SCREEN.title.crtc) && first.crtc.columns === ScreenLayout.COLS && first.crtc.rows === ScreenLayout.ROWS, 'tvar obrazu z dat');
check(first.mode === 0 && first.inks.length === 16, 'režim 0, 16 per');
check(same(first.pockets, [NOTHING, NOTHING]) && first.room === 0 && first.lives === 3 && first.x === 0xB8 && first.y === 0x58 && first.solved === 0,
      'start: místnost 0, Wally na $B8, $58, tři životy v záloze, kapsy prázdné');
check(first.blocking === false && first.ending === false, 'snímek 0 není blokující ani obrazovka konce');

// --- partie originálu přes worker
const percentOf = (solved) => { const a = solved*3 & 0xFF; return a >= 0x50 ? a+4 : a; };
{
  // CPC-M4: celé partie; CPC-M5: zvířata po druzích a celá hra od startu
  // (`tools/cpc/traceentities.py`), když jsou nahrané
  const records = json('build/cpc/rules/index.json').records.map((name) => ['build/cpc/rules/', name]);
  if (fs.existsSync(path.join(ROOT, 'build/cpc/entities/index.json'))) {
    for (const name of json('build/cpc/entities/index.json').records) { records.push(['build/cpc/entities/', name]); }
  }
  const KEYS = {L: 'left', R: 'right', U: 'action', J: 'jump', 1: 'pick1', 2: 'pick2'};
  let played = 0, playedEntities = 0, fullGame = null, passes = 0, pictures = 0, written = 0, drawn = 0;
  let timed = 0, timedWrites = 0, held = 0;
  /** volání zvuku jednoho obrazu, jak je worker pošle: zápisy za sebou, čas zvukových rutin */
  const heard = (calls) => {
    const out = {ay: [], t: 0};
    for (const [, , length, writes] of calls) {
      for (let i = 0; i < writes.length; i += 3) { out.ay.push(writes[i]+out.t, writes[i+1], writes[i+2]); }
      out.t += length;
    }
    return out;
  };
  const ends = {};
  const rooms = new Set();
  for (const [dir, name] of records) {
    const record = json(dir+name+'.json');
    if (record.passes.some((pass) => pass.pokes || [...pass.keys].some((key) => !(key in KEYS)))) { continue; }
    played++;
    playedEntities += dir === 'build/cpc/entities/' ? 1 : 0;
    if (dir === 'build/cpc/entities/' && name === 'fullgame') { fullGame = record.end+', '+record.passes.length+' průchodů'; }
    rooms.add(record.room);
    const pokes = record.pokes.slice();
    if (record.x !== null) { pokes.push([WALLY_X, record.x]); }
    if (record.y !== null) { pokes.push([WALLY_Y, record.y]); }
    // náhoda originálu: hodnoty registru R v pořadí, jak je hra četla
    const random = [];
    for (const pass of record.passes) {
      for (const event of pass.events) {
        if (event[0] === 'r') { random.push(event[2]); }
      }
    }
    drawn += random.length;
    const w = newWorker();
    w.send({id: 'init', session: 1, initData: init({room: record.room, pokes: pokes, test: {random: random}})});
    let frame = w.take()[0];
    // CPC-M6: druhý průchod záznamu se zvukem – volání s časy zápisů
    const soundFile = path.join(ROOT, 'build/cpc/sound', name+'.json');
    let sound = fs.existsSync(soundFile) ? JSON.parse(fs.readFileSync(soundFile, 'utf8')) : null;
    if (sound && dir !== 'build/cpc/'+(sound.dir || 'rules')+'/') { sound = null; }
    let clock = 0;
    const timing = (frame, calls, tickMs, what) => {
      const want = heard(calls);
      timedWrites += want.ay.length/3;
      check(same(frame.ay, want.ay), () => what+': zápisy do čipu s časy '+frame.ay+', originál '+want.ay);
      check(frame.ayT === want.t, () => what+': čas zvuku '+frame.ayT+' µs, originál '+want.t);
      const hold = Math.max(tickMs, want.t/1000);
      if (hold > tickMs) { held++; }
      check(frame.holdMs === hold, () => what+': holdMs '+frame.holdMs+', má být '+hold);
      check(Math.abs(frame.clock-clock) < 1e-6, () => what+': hodiny '+frame.clock+', mají být '+clock);
      clock += hold;
    };
    if (sound) {
      timed++;
      timing(frame, sound.start.sound, PASS_MS, name+', snímek 0');
    }
    // paměť originálu: videopaměť startu a pod ní, co originál zapsal
    const memory = new Uint8Array(0x10000);
    memory.set(bytes(record.start.screen), VIDEO);
    for (const [address, value] of pokes) { memory[address] = value; }
    memory[ROOM] = record.room;
    for (const [address, value] of record.start.writes) { memory[address] = value; }
    picture(frame, memory.subarray(VIDEO), name+', snímek 0');
    const state = (frame, what) => {
      check(frame.room === memory[ROOM] && frame.x === memory[WALLY_X] && frame.y === memory[WALLY_Y]
            && frame.lives === memory[LIVES] && frame.solved === memory[SOLVED]
            && same(frame.pockets, [memory[POCKETS], memory[POCKETS+1]]),
            () => what+': místnost '+frame.room+', Wally '+frame.x+','+frame.y+', životy '+frame.lives+', kapsy '+frame.pockets
                  +' – originál '+[memory[ROOM], memory[WALLY_X], memory[WALLY_Y], memory[LIVES], memory[POCKETS], memory[POCKETS+1]]);
    };
    state(frame, name+', snímek 0');
    let number = 0;
    record.passes.forEach((pass, at) => {
      const what = name+', průchod '+at;
      const held = Object.fromEntries(CONTROLS.map((key) => [key, false]));
      for (const key of pass.keys) { held[KEYS[key]] = true; }
      w.send(Object.assign({id: 'controls'}, held));
      // obrazy průchodu (obraz `f`, krok závěru `w`, obrazovka konce `k`)
      // a zápisy do čipu před každým z nich
      const shots = [];
      let ay = [];
      for (const event of pass.events) {
        if (event[0] === 'a') {
          ay.push(event[2], event[3]);
        } else if (event[0] === 'f' || event[0] === 'w' || event[0] === 'k') {
          shots.push({kind: event[0], hash: event[event.length-1], ay: ay, t: event[1], calls: [],
                      turns: event[0] === 'w' ? event[2] : 0});
          ay = [];
        }
      }
      for (let i = 0; i < pass.writes.length; i += 2) { memory[pass.writes[i]] = pass.writes[i+1]; }
      const last = at === record.passes.length-1 && record.end !== 'script';
      passes++;
      if (sound && shots.length) {
        // volání zvuku patří obrazu, před kterým začalo; po posledním obrazu k němu
        for (const call of sound.passes[at].sound) {
          (shots.find((shot) => call[1] <= shot.t) || shots[shots.length-1]).calls.push(call);
        }
      }
      shots.forEach((shot, i) => {
        frame = tick(w);
        number++;
        pictures++;
        written += shot.ay.length/2;
        const final = i === shots.length-1 && !last;
        check(frame.pass === number, () => what+', obraz '+i+': číslo průchodu '+frame.pass+', má být '+number);
        check(frame.blocking === !final, () => what+', obraz '+i+': blocking '+frame.blocking);
        check(frame.ending === (shot.kind === 'k' ? record.end : false), () => what+', obraz '+i+': ending '+frame.ending);
        const plain = frame.ay.filter((value, k) => k % 3 !== 0);
        check(frame.ay.length % 3 === 0 && same(plain, shot.ay), () => what+', obraz '+i+': zápisy do čipu '+plain+', originál '+shot.ay);
        if (sound) {
          const tickMs = shot.kind === 'k' ? ScreenLayout.END_MS : shot.kind === 'w' ? ScreenLayout.FINISHED_MS[shot.turns]
                         : final ? PASS_MS : BLOCKING_MS;
          timing(frame, shot.calls, tickMs, what+', obraz '+i);
        }
        if (final) {
          // ★ snímek konce průchodu: videopaměť po vrcholu smyčky `$307D`
          picture(frame, memory.subarray(VIDEO), what);
          state(frame, what);
        } else {
          check(fnv(frame.video) === shot.hash, () => what+', obraz '+i+' ('+shot.kind+') není obraz originálu');
        }
      });
      if (last) {
        ends[record.end] = (ends[record.end] || 0)+1;
        check(shots.length > 0 && shots[shots.length-1].kind === 'k', what+': záznam končí obrazovkou konce');
        picture(frame, memory.subarray(VIDEO), what+', obrazovka konce');
        w.send({id: 'tick'});
        const end = w.take();
        check(end.length === 1 && end[0].id === 'gameOver' && end[0].won === (record.end === 'solved')
              && end[0].percent === percentOf(memory[SOLVED]),
              () => what+': konec '+JSON.stringify(end)+', záznam končí '+record.end);
        w.send({id: 'tick'});
        check(w.take().length === 0, what+': po konci hry worker mlčí');
      }
    });
  }
  check(played >= 150 && rooms.size === ROOMS && ends.gameOver >= 5, 'přes worker '+played+' partií ve '+rooms.size+' místnostech, konce '+JSON.stringify(ends));
  if (fullGame) { console.log('  celá hra od startu originálu přes worker: '+fullGame); }
  console.log('  '+played+' partií originálu přes worker ('+playedEntities+' z CPC-M5): '+passes+' průchodů, '+pictures+' obrazů, '+written+' zápisů do čipu, '+drawn+' čtení náhody, konce '+JSON.stringify(ends));
  check(timed === 0 || (timed >= 100 && held > 0), 'zvuk s časy: '+timed+' partií, '+held+' snímků drží zvuk');
  console.log('  zvuk s časy (CPC-M6): '+timed+' partií, '+timedWrites+' zápisů do čipu, '+held+' snímků drží zvuk déle než tik');
}

// --- ovládání
{
  const [w, frame0] = start();
  let f = press(w, 'left', 'right');
  check(f.x === 0xBC, 'vlevo + vpravo = vpravo: Wally na $BC, je '+f.x.toString(16));
  f = tick(w);
  check(f.x === 0xBC, 'krátký stisk se počítá jen jednou');
  w.send({id: 'controls', left: true});
  f = tick(w); f = tick(w);
  check(f.x === 0xB4, 'držené vlevo: dva kroky');
  w.send({id: 'controls', left: false});
  f = tick(w);
  check(f.x === 0xB4, 'puštění nic nedělá');
  check(frame0.video !== f.video && !same(frame0.video, f.video), 'Wally se na obraze pohnul');

  // --- pauza, reset, relace, neznámá zpráva
  w.send({id: 'pause'});
  w.send({id: 'continue'});
  check(tick(w).pass === f.pass+1, 'pauza a pokračování bezhlavý tik nemění');
  w.send({id: 'nonsense'});
  check(w.take().length === 0, 'neznámá zpráva nic neudělá');
  w.send({id: 'reset'});
  w.send({id: 'tick'});
  w.send({id: 'controls', right: true});
  check(w.take().length === 0, 'po reset worker mlčí');
  w.send({id: 'init', session: 9, initData: init()});
  got = w.take();
  check(got.length === 1 && got[0].session === 9 && got[0].pass === 0 && same(got[0].video, frame0.video) && same(got[0].pockets, [NOTHING, NOTHING]), 'nová relace začíná znovu');
}

// --- připravené zvuky: šum místnosti 16 jménem, jeho zápisy v proudu čipu nejsou
{
  const run = (writes) => {
    const [w, first] = start({room: 16, immortal: true, writes: writes, pokes: [[WALLY_X, 0x60]]});
    const frames = [first];
    for (let i = 0; i < 200 && !frames.some((f) => f.ayT > 400000); i++) { frames.push(tick(w)); }
    return frames;
  };
  const all = run(true), app = run(false);
  const at = all.findIndex((f) => f.ayT > 400000);
  check(at >= 0 && app.length === all.length, 'místnost 16: šum $61AB přijde');
  if (at >= 0) {
    check(all[at].sounds.join() === 'noise' && app[at].sounds.join() === 'noise', 'snímek se šumem ho jmenuje: '+all[at].sounds);
    check(all[at].ay.length-app[at].ay.length === 18*3, 'bez writes jeho 18 zápisů v proudu čipu není: '+all[at].ay.length/3+' a '+app[at].ay.length/3);
    check(app[at].ayT === all[at].ayT && app[at].holdMs === all[at].holdMs, 'a snímek stojí stejně dlouho');
    check(all.every((f, i) => i === at || (same(f.ay, app[i].ay) && f.sounds.length === 0)), 'ostatní snímky jsou stejné a nic nejmenují');
  }
}

// --- room, pokes, immortal, blokující sekvence, konec hry
{
  let [w, f] = start({room: 5});
  check(f.room === 5, 'room z init');
  [w, f] = start({pokes: [[POCKETS, 0x0E], [WALLY_X, 0x60]]});
  check(f.pockets[0] === 0x0E && f.x === 0x60, 'pokes: luk v kapse, Wally na $60');

  // ztráta života: 96 obrazů, stisk během ní se ztratí
  [w, f] = start({pokes: [[0x005B, 1]]});
  const x = f.x;
  for (let i = 0; i < LIFE_PICTURES; i++) {
    f = i === 10 ? press(w, 'left') : tick(w);
    check(f.blocking === (i < LIFE_PICTURES-1), () => 'ztráta života, obraz '+i+': blocking '+f.blocking);
    check(f.pass === i+1, 'obrazy blokující sekvence mají čísla průchodů po jednom');
  }
  check(f.lives === 2 && f.x === x, 'po ztrátě života dva v záloze, stisk během ní se ztratil');
  f = tick(w);
  check(f.blocking === false && f.lives === 2, 'po sekvenci hra jde dál');

  // poslední život: gameOver s procenty originálu
  for (const [solved, percent] of [[0, 0], [5, 15], [26, 78], [27, 85], [32, 100]]) {
    [w, f] = start({pokes: [[0x005B, 1], [LIVES, 0], [SOLVED, solved]]});
    let count = 0;
    for (;;) {
      w.send({id: 'tick'});
      got = w.take();
      if (got.length !== 1 || got[0].id !== 'frame') { break; }
      count++;
    }
    check(count === LIFE_PICTURES && got.length === 1 && got[0].id === 'gameOver' && got[0].won === false && got[0].percent === percent,
          'poslední život s '+solved+' částmi: '+count+' obrazů a gameOver '+JSON.stringify(got[0]));
  }

  // závěr hry `$32F2`: místnost 19 s oběma příznaky – obrazy záznamu `finished`
  {
    const record = json('build/cpc/rules/finished.json');
    const events = record.passes[record.passes.length-1].events.filter((event) => event[0] === 'w' || event[0] === 'k');
    [w, f] = start({room: 19, pokes: [[0x0085, 0x64], [0x0086, 1], [SOLVED, 0x20]], blockingMs: 33});
    const times = [];
    events.forEach((event, i) => {
      f = tick(w);
      check(f.blocking === true && f.ending === (event[0] === 'k' ? 'solved' : false) && fnv(f.video) === event[event.length-1],
            () => 'závěr, obraz '+i+' není obraz originálu');
      if (event[0] === 'w') { times.push(event[2]); }
    });
    check(events.length === 124 && times.filter((turns) => turns === 0x05DC).length === 81 && times.filter((turns) => turns === 0x0DAC).length === 42,
          'závěr má 81 + 42 obrazů a obrazovku konce: '+events.length);
    w.send({id: 'tick'});
    got = w.take();
    check(got.length === 1 && got[0].id === 'gameOver' && got[0].won === true && got[0].percent === 100, 'závěr končí gameOver s won a 100 %: '+JSON.stringify(got));
  }
  // schovaná volba originálu
  [w, f] = start({immortal: true, pokes: [[0x005B, 1], [LIVES, 0]]});
  for (let i = 0; i < LIFE_PICTURES+3; i++) { f = tick(w); }
  check(f.id === 'frame' && f.lives === 0 && f.blocking === false, 'immortal: životy se neubírají');

  // determinismus
  const [w1] = start(), [w2] = start();
  let seed = 12345, equal = true;
  const rnd = (n) => { seed = (seed*1103515245+12345) & 0x7FFFFFFF; return (seed >> 8) % n; };
  for (let i = 0; i < 400; i++) {
    const keys = CONTROLS.filter(() => rnd(4) === 0);
    const a = press(w1, ...keys), b = press(w2, ...keys);
    equal = equal && same(a.video, b.video) && a.room === b.room && a.x === b.x;
    check(a.video !== b.video && a.video.buffer !== b.video.buffer, 'snímek je vlastní kopie');
  }
  check(equal, 'stejné ovládání, stejné snímky');
}

// --- hodiny: worker tiká sám, po passMs, pauza ho zastaví
worker = newWorker();
const t0 = Date.now();
worker.send({id: 'init', session: 2, initData: init({headless: false, passMs: 20})});
worker.send({id: 'tick'});
await sleep(330);
let frames = worker.take();
const elapsed = Date.now()-t0;
check(frames.length >= 8 && frames.length <= Math.floor(elapsed/20)+1, 'sám tiká po passMs: '+frames.length+' snímků za '+elapsed+' ms');
check(frames.every((f, i) => f.pass === i), 'průchody jdou po jednom, tick se bez headless nebere');
worker.send({id: 'pause'});
await sleep(100);
worker.take();
await sleep(120);
check(worker.take().length === 0, 'pauza časovač zastaví');
worker.send({id: 'continue'});
await sleep(120);
frames = worker.take();
check(frames.length >= 2 && frames.length <= 6, 'po pokračování tiká dál a nic nedohání: '+frames.length);
worker.send({id: 'reset'});
await sleep(60);
check(worker.take().length === 0, 'reset časovač zruší');
// výchozí tik
worker = newWorker();
worker.send({id: 'init', session: 2, initData: {headless: false, seed: 1, data: DATA}});
await sleep(PASS_MS*3+40);
frames = worker.take();
check(frames.length >= 3 && frames.length <= 4, 'výchozí tik '+PASS_MS+' ms: '+frames.length+' snímky');
worker.send({id: 'reset'});
check(PASS_MS === 80, 'tik 80 ms');
// obraz blokující sekvence stojí blockingMs
worker = newWorker();
worker.send({id: 'init', session: 2, initData: init({headless: false, passMs: 400, blockingMs: 10, pokes: [[0x005B, 1]]})});
await sleep(450);
worker.take();
await sleep(300);
frames = worker.take();
check(frames.length >= 10 && frames.every((f) => f.blocking), 'obrazy blokující sekvence jdou po blockingMs: '+frames.length+' za 300 ms');
worker.send({id: 'reset'});
check(BLOCKING_MS === 80, 'tik blokující sekvence 80 ms');
// obrazovka konce stojí endMs; stisk ji ukončí nejdřív po sekundě
{
  const over = {headless: false, passMs: 5, blockingMs: 1, pokes: [[0x005B, 1], [LIVES, 0]]};
  worker = newWorker();
  worker.send({id: 'init', session: 2, initData: init(Object.assign({endMs: 1500}, over))});
  await sleep(700);
  let all = worker.take();
  const at = all.findIndex((m) => m.id === 'frame' && m.ending === 'gameOver');
  check(at === LIFE_PICTURES && all.length === at+1, 'obrazovka konce přišla a stojí: '+at+' z '+all.length);
  await sleep(1400);
  all = worker.take();
  check(all.length === 1 && all[0].id === 'gameOver', 'po endMs gameOver: '+JSON.stringify(all.map((m) => m.id)));
  worker = newWorker();
  worker.send({id: 'init', session: 2, initData: init(Object.assign({endMs: 60000}, over))});
  await sleep(700);
  worker.take();
  worker.send({id: 'controls', jump: true});
  worker.send({id: 'controls', jump: false});
  check(worker.take().length === 0, 'stisk hned po obrazovce konce ji neukončí');
  await sleep(900);
  worker.send({id: 'controls', jump: true});
  all = worker.take();
  check(all.length === 1 && all[0].id === 'gameOver' && all[0].won === false, 'stisk po sekundě obrazovku konce ukončí');
  worker.send({id: 'reset'});
  // časy závěru: 81 obrazů po 88 ms a 42 po 40 ms
  worker = newWorker();
  const begun = Date.now();
  worker.send({id: 'init', session: 2, initData: init({headless: false, passMs: 5, endMs: 50, room: 19, pokes: [[0x0085, 0x64], [0x0086, 1]]})});
  await sleep(81*88+42*40+50+900);
  all = worker.take();
  check(all.length === 126 && all[125].id === 'gameOver' && all[124].ending === 'solved', 'závěr v časech originálu: '+all.length+' zpráv za '+(Date.now()-begun)+' ms');
  worker.send({id: 'reset'});
}

{
  // ? a frame carries the text a room's routine asks for (`text`: its number and the
  // bytes of the big font, eight a character). Held against the original's picture: the text the worker
  // moves in its video memory is a window of the strip made of those bytes the way `$2DD4` prints (a bit
  // a point of mode 0, a line twice; the lines 2-15 move)
  const lines = [0x1580, 0x1D80, 0x2580, 0x2D80, 0x3580, 0x3D80, 0x05C0, 0x0DC0, 0x15C0, 0x1DC0, 0x25C0, 0x2DC0, 0x35C0, 0x3DC0];
  // ★ a character is printed every other pass: the last four points of the 124 are empty in the pass between
  const WINDOW = 120, BLANKS = 15*8;
  const stripOf = (glyphs) => {
    // ★ the text twice, 15 blanks between: the window is as wide as the blanks, the next round comes in
    // as the last character of this one leaves
    const round = glyphs.length+BLANKS, width = 2*round+2*WINDOW, rows = lines.map(() => new Uint8Array(width));
    glyphs.forEach((bits, i) => {
      const row = i & 7;
      for (let bit = 0; bit < 8; bit++) {
        if (bits & (0x80 >> bit)) {
          for (const y of [row*2, row*2+1]) { if (y >= 2) { rows[y-2][WINDOW+(i >> 3)*8+bit] = 1; rows[y-2][WINDOW+round+(i >> 3)*8+bit] = 1; } }
        }
      }
    });
    return rows;
  };
  const windowOf = (frame) => lines.map((line) => { const row = new Uint8Array(WINDOW); for (let x = 0; x < WINDOW; x++) { row[x] = (frame.video[line+(x >> 1)] & ((x & 1) ? 0x55 : 0xAA)) ? 1 : 0; } return row; });
  const found = (strip, window) => { for (let d = 0; d+WINDOW <= strip[0].length; d++) { if (window.every((row, y) => row.every((value, x) => value === strip[y][d+x]))) { return true; } } return false; };
  let asking = 0, held = 0, shaped = 0, silent = 0, lit = 0, said = 0;
  const ids = new Set();
  for (let room = 0; room < 31; room++) {
    const [w, first] = start({room: room});
    const frames = [first];
    for (let i = 0; i < 60; i++) { frames.push(tick(w)); }
    w.send({id: 'reset'});
    said += frames.every((frame) => frame.text === null || (frame.text && typeof frame.text === 'object')) ? 1 : 0;
    const texts = frames.filter((frame) => frame.text);
    if (texts.length == 0) { silent++; continue; }
    asking++;
    const text = texts[0].text;
    ids.add(text.id);
    shaped += texts.every((frame) => frame.text.id === text.id && frame.text.glyphs.length === text.glyphs.length && text.glyphs.length % 8 === 0 && text.glyphs.length >= 32) ? 1 : 0;
    const strip = stripOf(text.glyphs);
    const windows = frames.slice(20).map(windowOf);
    lit += windows.some((window) => window.some((row) => row.some((value) => value))) ? 1 : 0;
    held += windows.every((window) => found(strip, window)) ? 1 : 0;
  }
  const texts = 'the running texts: '+asking+' rooms ask right after the start ('+ids.size+' texts), in '+held+' the original\'s text is a window of the strip of the frame\'s bytes, '+silent+' rooms do not ask; '+said+' say it in every frame';
  check(said == 31 && asking >= 5 && shaped == asking && held == asking && lit == asking && silent == 31-asking, texts);
  console.log('  '+texts);
}

console.log('runworker (CPC): '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
