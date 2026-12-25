#!/usr/bin/env node
/**
 * Akceptace CPC-M6: zvuk převodu proti originálu **zápis po zápisu do čipu
 * AY v mikrosekundách stroje**.
 *
 *   ./tools/cpc/tracesound.py && ./tools/cpc/dumpsound.py && ./tools/cpc/matchsound.mjs [záznam …]
 *
 * 1. **Rutiny volané samy** (`build/cpc/sound/routines.json`): zvuky hry
 *    `$30D7` se všemi stavy časovačů, ztišení `$2FAE`, šum `$61AB`
 *    a znělka `$61F5` s různým stavem přehrávače – převod workeru
 *    (`app/cpc/gameRules.js` nad `gameLogic.js`): každý zápis (čas,
 *    registr, hodnota), délka, časovače a paměť přehrávače po návratu.
 *    Znělka ze stavu kazety i převodem hlavního vlákna
 *    (`app/cpc/titleTune.js`).
 * 2. **Hudba titulky `$0116`** (`build/cpc/sound/tune.json`): kola
 *    `TitleTune.round()` zápis po zápisu, délka, počet kroků a stav
 *    přehrávače na začátku kola; skript pro `ChipStream`
 *    (`TitleTune.script`) nese každý zápis na jeho místě.
 * 3. **Partie** (`build/cpc/sound/*.json` – druhý průchod záznamů
 *    `build/cpc/rules/` a celé dohrané hry `build/cpc/entities/fullgame`,
 *    originál bez záplat kódu): `app/cpc/gameRules.js`
 *    přehrává partii jako `matchrules` a po startu a po každém průchodu se
 *    drží, **kolik volání zvuku** bylo a které každé je, **každý zápis**
 *    volání a jeho **délka**; součet délek je čas zvuku průchodu, jak ho
 *    worker pošle ve snímku.
 *
 * Vypíše přehled zvuků (kolikrát, délka) a kolik průchodů má zvuk delší
 * než tik remaku.
 *
 * `TWIP_LOGIC` / `TWIP_RULES` / `TWIP_TUNE` = kopie se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, hex, Counter } from './matchlib.mjs';
import { controls } from './ruleslib.mjs';

const { TitleTune } = await import(process.env.TWIP_TUNE ? path.resolve(process.env.TWIP_TUNE) : path.join(ROOT, 'app/cpc/titleTune.js'));
const { ScreenLayout } = await import(path.join(ROOT, 'app/cpc/screenLayout.js'));

const counter = new Counter('matchsound');
const SOUND = json('data/cpc/sound.json');
const ROOM = 0x0062, WALLY_X = 0x0040, WALLY_Y = 0x0041;
const EFFECTS = 0x30D7, SILENCE = 0x2FAE, NOISE = 0x61AB, JINGLE = 0x61F5;
const PLAYER = [0x01AC, 0x01BC];
const NAMES = {[EFFECTS]: 'sound30D7', [SILENCE]: 'silence2FAE', [NOISE]: 'noise61AB', [JINGLE]: 'jingle61F5'};
const ms = (us) => (us/1000).toFixed(2);

function newSound() {
  const logic = newRules();
  logic.loadFile(SOUND);
  logic.ay = {t: 0, writes: []};
  return logic;
}

/** jedno volání: zápisy a délka proti originálu */
function compare(what, mine, writes, length) {
  counter.check(mine.length === length, () => what+': délka '+mine.length+' µs, originál '+length);
  counter.check(mine.writes.length === writes.length,
                () => what+': zápisů '+mine.writes.length/3+', originál '+writes.length/3);
  counter.checks += writes.length;
  for (let i = 0; i < writes.length; i += 3) {
    if (mine.writes[i] !== writes[i]) {
      counter.checks--;
      counter.check(false, what+', zápis '+i/3+': čas '+mine.writes[i]+', originál '+writes[i]);
    }
    if (mine.writes[i+1] !== writes[i+1] || mine.writes[i+2] !== writes[i+2]) {
      counter.checks -= 2;
      counter.check(false, what+', zápis '+i/3+': registr '+mine.writes[i+1]+' ← '+hex(mine.writes[i+2] || 0)
                           +', originál '+writes[i+1]+' ← '+hex(writes[i+2]));
    }
  }
}

// ------------------------------------------------------ 1. rutiny samy
const routines = json('build/cpc/sound/routines.json');
const alone = {};
for (const item of routines) {
  const logic = newSound();
  const memory = logic.memory;
  for (let a = 0; a < 4; a++) { memory[a] = 0; }
  for (const [address, value] of item.pokes) { memory[address] = value; }
  const what = 'rutina '+hex(item.address, 4)+(item.pokes.length ? ' '+JSON.stringify(item.pokes) : '');
  const called = [];
  logic.onSound = (address) => called.push(address);
  counter.check(NAMES[item.address] !== undefined, what+': neznámá rutina');
  logic[NAMES[item.address]]();
  alone[item.address] = (alone[item.address] || 0)+1;
  counter.check(called.length === 1 && called[0] === item.address, () => what+': převod hlásí volání '+called.map((a) => hex(a, 4)).join(' '));
  compare(what, {writes: logic.ay.writes, length: logic.ay.t}, item.writes, item.length);
  item.timers.forEach((value, a) => {
    counter.check(memory[a] === value, () => what+': časovač '+hex(a, 4)+' je '+hex(memory[a])+', originál '+hex(value));
  });
  item.player.forEach((value, i) => {
    counter.check(memory[PLAYER[0]+i] === value,
                  () => what+': paměť přehrávače '+hex(PLAYER[0]+i, 4)+' je '+hex(memory[PLAYER[0]+i])+', originál '+hex(value));
  });
  if (item.address === NOISE) {
    // připravený šum (AudioManager): tatáž rutina podruhé
    compare(what+' (titleTune.js)', TitleTune.noise(), item.writes, item.length);
  }
  if (item.address === JINGLE && item.pokes.length === 0) {
    compare(what+' (titleTune.js)', new TitleTune(SOUND).jingle(), item.writes, item.length);
  }
}
counter.check(alone[EFFECTS] > 20 && alone[SILENCE] === 1 && alone[NOISE] >= 1 && alone[JINGLE] > 20,
              'rutiny samy: '+JSON.stringify(alone));
counter.section('rutiny samy: '+routines.length+' volání ('+alone[EFFECTS]+' × $30D7, '+alone[JINGLE]+' × znělka)');

// --------------------------------------------------------- 2. hudba titulky
const tune = json('build/cpc/sound/tune.json');
const title = new TitleTune(SOUND);
// hlasy z operandů originálu drží proti konstantám přehrávače tools/cpc/dumpsound.py; tady jen, že leží v datech
counter.check(Math.min(...TitleTune.TITLE_VOICES) === TitleTune.MEMORY.tuneVoices
              && TitleTune.JINGLE_VOICES[0] === TitleTune.MEMORY.jingleNotes, 'hlasy převodu nejsou hlasy z operandů originálu');
counter.check(tune.rounds.length >= 2 && tune.loop !== null, 'hudba titulky: kol '+tune.rounds.length+', opakování od '+tune.loop);
let tuneWrites = 0;
const heard = [];
tune.rounds.forEach((round, n) => {
  const what = 'hudba titulky, kolo '+n;
  round.player.forEach((value, i) => {
    counter.check(title.memory[PLAYER[0]+i] === value,
                  () => what+': paměť přehrávače '+hex(PLAYER[0]+i, 4)+' na začátku '+hex(title.memory[PLAYER[0]+i])+', originál '+hex(value));
  });
  const mine = title.round();
  heard.push(mine);
  counter.check(mine.steps === round.steps, () => what+': kroků '+mine.steps+', originál '+round.steps);
  compare(what, mine, round.writes, round.length);
  tuneWrites += round.writes.length/3;
});
// skript pro ChipStream: každý zápis na svém místě, poslední snímek je ten, ve kterém kolo končí
for (const frameUs of [10000, 1000]) {
  const run = heard[heard.length-1];
  const frames = TitleTune.script(run, frameUs);
  counter.check(frames.length === Math.ceil(run.length/frameUs), 'skript po '+frameUs+' µs: snímků '+frames.length);
  let k = 0;
  frames.forEach((frame, f) => {
    for (const [unit, register, value] of frame) {
      counter.check(unit >= 0 && unit < frameUs && f*frameUs+unit === run.writes[k] && register === run.writes[k+1] && value === run.writes[k+2],
                    () => 'skript po '+frameUs+' µs, snímek '+f+': zápis '+JSON.stringify([unit, register, value])+' není zápis '+k/3+' kola');
      k += 3;
    }
  });
  counter.check(k === run.writes.length, 'skript po '+frameUs+' µs: zápisů '+k/3+' z '+run.writes.length/3);
}
counter.section('hudba titulky $0116: '+tune.rounds.length+' kola, '+tuneWrites+' zápisů, kolo '
                +(tune.rounds[tune.rounds.length-1].length/1e6).toFixed(3)+' s');

// ------------------------------------------------------------- 3. partie
const index = fs.existsSync(path.join(ROOT, 'build/cpc/sound/index.json')) ? json('build/cpc/sound/index.json') : {records: [], passes: 0};
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const PASS_US = ScreenLayout.PASS_MS*1000;
let passes = 0, called = 0, written = 0, soundT = 0, passT = 0, long = 0, longest = 0;
const kinds = new Map();

function compareCalls(what, calls, run, heardCalls) {
  counter.check(calls.length === heardCalls.length, () => what+': volání zvuku '+calls.length+', originál '+heardCalls.length);
  let total = 0;
  heardCalls.forEach(([address, , length, writes], i) => {
    const label = what+', zvuk '+i+' ('+hex(address, 4)+')';
    total += length;
    called++;
    written += writes.length/3;
    const key = hex(address, 4)+(address === EFFECTS ? (writes.length ? ' se zápisy' : ' bez zápisu') : '');
    const kind = kinds.get(key) || {count: 0, min: Infinity, max: 0};
    kind.count++;
    kind.min = Math.min(kind.min, length);
    kind.max = Math.max(kind.max, length);
    kinds.set(key, kind);
    const call = calls[i];
    if (!call) { return; }
    counter.check(call.address === address, () => label+': převod volá '+hex(call.address, 4));
    const next = calls[i+1];
    const end = next ? next.t : run.t;
    const mine = run.writes.slice(call.at, next ? next.at : run.writes.length);
    for (let k = 0; k < mine.length; k += 3) { mine[k] -= call.t; }
    compare(label, {writes: mine, length: end-call.t}, writes, length);
  });
  // zvuky jdou ve snímku workeru za sebou: jejich čas je součet délek
  counter.check(run.t === total, () => what+': zvuk '+run.t+' µs, originál '+total);
  return total;
}

for (const name of names) {
  const sound = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/cpc/sound', name+'.json'), 'utf8'));
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/cpc', sound.dir || 'rules', name+'.json'), 'utf8'));
  counter.check(sound.passes.length === record.passes.length && sound.end === record.end,
                name+': záznam zvuku má '+sound.passes.length+' průchodů a konec '+sound.end+', záznam partie '+record.passes.length+' a '+record.end);
  let number = -1;
  try {
    const logic = newSound();
    const memory = logic.memory;
    const run = logic.ay;
    let calls = [];
    let drawn = [];
    let problems = 0;
    logic.onSound = (address) => calls.push({address, t: run.t, at: run.writes.length});
    logic.onRandom = () => {
      if (drawn.length === 0) { problems++; return 0; }
      return drawn.shift();
    };
    logic.game3344(() => {
      memory[ROOM] = record.room;
      for (const [address, value] of record.pokes) { memory[address] = value; }
      if (record.x !== null) { memory[WALLY_X] = record.x; }
      if (record.y !== null) { memory[WALLY_Y] = record.y; }
    });
    logic.top307D();
    compareCalls(name+', start', calls, run, sound.start.sound);
    for (number = 0; number < record.passes.length; number++) {
      const pass = record.passes[number];
      const what = name+', průchod '+number;
      for (const [address, value] of pass.pokes || []) { memory[address] = value; }
      logic.controls = controls(logic, pass.keys);
      drawn = pass.events.filter((event) => event[0] === 'r').map((event) => event[2]);
      problems = 0;
      calls = [];
      run.t = 0;
      run.writes = [];
      logic.pass3087();
      passes++;
      counter.check(problems === 0 && drawn.length === 0, what+': náhodu čtu jinak než originál');
      const heardPass = sound.passes[number] || {t: -1, sound: []};
      counter.check(heardPass.t === pass.t, () => what+': záznam zvuku má průchod '+heardPass.t+' µs, záznam partie '+pass.t);
      const total = compareCalls(what, calls, run, heardPass.sound);
      // zápisy záznamu zvuku jsou zápisy záznamu partie
      const inPass = pass.events.filter((event) => event[0] === 'a').length;
      const inSound = heardPass.sound.reduce((sum, call) => sum+call[3].length/3, 0);
      counter.check(inPass === inSound, () => what+': záznam partie má '+inPass+' zápisů do čipu, záznam zvuku '+inSound);
      soundT += total;
      passT += pass.t;
      if (total > PASS_US) { long++; }
      longest = Math.max(longest, total);
      if (logic.ended) { break; }
    }
  } catch (error) {
    counter.check(false, name+', průchod '+number+': převod skončil chybou – '+error.message);
    if (process.env.TWIP_STACK) { console.log(error.stack); }
  }
}
if (names.length === index.records.length && names.length) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
  counter.check(called === index.calls && written === index.writes,
                'volání '+called+' a zápisů '+written+', záznamy mají '+index.calls+' a '+index.writes);
}
counter.section('partie: '+names.length+' záznamů, '+passes+' průchodů');

console.log('zvuky partií (kolikrát, délka v ms):');
[...kinds.entries()].sort((a, b) => b[1].count-a[1].count).forEach(([key, kind]) => {
  console.log('  '+key.padEnd(20)+String(kind.count).padStart(7)+'×  '
              +(kind.min === kind.max ? ms(kind.min) : ms(kind.min)+'–'+ms(kind.max))+' ms');
});
console.log(called+' volání zvuku, '+written+' zápisů do čipu; zvuk je '+(passT ? (100*soundT/passT).toFixed(2) : '–')
            +' % času průchodů; delší než tik remaku ('+ScreenLayout.PASS_MS+' ms) ho má '+long
            +' průchodů, nejdelší '+ms(longest)+' ms');
counter.done();
