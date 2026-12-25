#!/usr/bin/env node
/**
 * Akceptace M6: zvuk převodu proti originálu **zápis po zápisu na port
 * `$FE` v T-stavech**.
 *
 *   ./tools/tracesound.py && ./tools/dumpsound.py && ./tools/matchsound.mjs [záznam …]
 *
 * 1. **Rutiny volané samy** (`build/sound/routines.json`): efekty `$A741`
 *    0–8, série `$A8EE` a `$A91E`, šum `$A8FF` a nota `$F49C` se všemi tóny
 *    hudby a různým stavem – převod workeru (`app/zx/gameLogic.js` nad
 *    `data/zx/sound.json`) i převod hlavního vlákna (`app/zx/titleSound.js`:
 *    efekty a série `$A91E`): každý zápis (čas, bajt), délka, stav noty.
 * 2. **Úvodní hudba `$F813`** (`build/sound/tune.json`): první průchod
 *    notami a kolo dokola, každý z 2,6 mil. zápisů; zkrácený tvar (jen
 *    zápisy, které pohnou reproduktorem) proti plnému; vzorky
 *    `TitleSound.levels` – doba, po kterou je reproduktor zapnutý, sedí na
 *    zápisy.
 * 3. **Partie** (`build/sound/*.json` – druhý průchod záznamů
 *    `build/rules/`, originál bez záplat kódu): `app/zx/gameRules.js`
 *    přehrává partii jako `matchrules` a po startu a po každém průchodu se
 *    drží, **kolik volání zvuku** bylo a které každé je (adresa, A), **každý
 *    zápis** volání a jeho **délka** (o tolik originál stojí); součet délek
 *    je čas zvuku průchodu, jak ho worker pošle ve snímku.
 *
 * Vypíše přehled zvuků (kolikrát, délka) a kolik průchodů má zvuk delší
 * než tik remaku.
 *
 * `TWIP_LOGIC` / `TWIP_RULES` / `TWIP_SOUND` = kopie se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, hex, Counter } from './matchlib.mjs';
import { inputs } from './ruleslib.mjs';

const { TitleSound } = await import(process.env.TWIP_SOUND ? path.resolve(process.env.TWIP_SOUND) : path.join(ROOT, 'app/zx/titleSound.js'));
const { ScreenLayout } = await import(path.join(ROOT, 'app/zx/screenLayout.js'));

const counter = new Counter('matchsound');
const SOUND = json('data/zx/sound.json');
const ROOM = 0xF6CD, WALLY_X = 0xF6AB, WALLY_Y = 0xF6AC;
const EFFECT = 0xA741, POCKETS = 0xA8EE, SOLVED = 0xA91E, NOISE = 0xA8FF, NOTE = 0xF49C;
const T_PER_MS = 3500;
const ms = (t) => (t/T_PER_MS).toFixed(2);

function newSound() {
  const logic = newRules();
  logic.loadFile(SOUND);
  logic.beeper = {t: 0, writes: []};
  return logic;
}

/** jedno volání: zápisy a délka proti originálu */
function compare(what, mine, writes, length) {
  counter.check(mine.length === length, () => what+': délka '+mine.length+' T, originál '+length);
  counter.check(mine.writes.length === writes.length,
                () => what+': zápisů '+mine.writes.length/2+', originál '+writes.length/2);
  counter.checks += writes.length;
  for (let i = 0; i < writes.length; i += 2) {
    if (mine.writes[i] !== writes[i]) {
      counter.checks--;
      counter.check(false, what+', zápis '+i/2+': čas '+mine.writes[i]+', originál '+writes[i]);
    }
    if (mine.writes[i+1] !== writes[i+1]) {
      counter.checks--;
      counter.check(false, what+', zápis '+i/2+': bajt '+hex(mine.writes[i+1] || 0)+', originál '+hex(writes[i+1]));
    }
  }
}

// ------------------------------------------------------ 1. rutiny samy
const title = new TitleSound(SOUND);
const routines = json('build/sound/routines.json');
let notes = 0, fromStart = 0;
for (const item of routines) {
  const logic = newSound();
  const memory = logic.memory;
  const run = logic.beeper;
  for (const [address, value] of item.pokes) { memory[address] = value; }
  const what = 'rutina '+hex(item.address, 4)+(item.address === EFFECT ? ' A='+item.a : '')
               +(item.pokes.length ? ' '+JSON.stringify(item.pokes) : '');
  if (item.address === NOTE) {
    logic.toneF49C();
    notes++;
    counter.check(memory[0xF4CA] === item.state[0] && memory[0xF4CC] === item.state[1],
                  () => what+': stav '+hex(memory[0xF4CA])+' '+hex(memory[0xF4CC])+', originál '+item.state.map((v) => hex(v)).join(' '));
  } else {
    logic.sound(item.address, item.a);
  }
  compare(what, {writes: run.writes, length: run.t}, item.writes, item.length);
  if (item.address === EFFECT) {
    compare(what+' (titleSound.js)', title.effect(item.a), item.writes, item.length);
  }
  if (item.address === SOLVED) {
    compare(what+' (titleSound.js)', TitleSound.solved(), item.writes, item.length);
  }
  // připravené zvuky hry (AudioManager): tytéž rutiny podruhé
  if (item.address === POCKETS) {
    compare(what+' (titleSound.js)', TitleSound.pockets(), item.writes, item.length);
  }
  if (item.address === NOISE && item.pokes.length === 0) {
    compare(what+' (titleSound.js)', title.noise(), item.writes, item.length);
  }
  if (item.address === NOTE) {
    // nota hudby hry: stav čítače je na začátku noty nota sama (tak ji volá $F4D1)
    const fresh = {t: 0, writes: []};
    const twin = newSound();
    for (const [address, value] of item.pokes) { twin.memory[address] = value; }
    const note = twin.memory[0xF4B2];
    if (twin.memory[0xF4CA] === note) {
      const level = TitleSound.note(fresh, note, twin.memory[0xF4CC]);
      compare(what+' (titleSound.js)', {writes: fresh.writes, length: fresh.t}, item.writes, item.length);
      counter.check(level === item.state[1], () => what+' (titleSound.js): úroveň '+hex(level));
      fromStart++;
    }
  }
}
counter.check(routines.length === 12+notes && notes > 0, 'rutin '+routines.length+', not '+notes);
counter.section('rutiny samy: '+(routines.length-notes)+' efektů a sérií, '+notes+' not $F49C');

// --------------------------------------------------------- 2. úvodní hudba
const tune = json('build/sound/tune.json');
const first = title.tuneFirst(true);
compare('úvodní hudba, první průchod', first, tune.first.writes, tune.first.length);
const round = title.tuneRound(true, first.level);
compare('úvodní hudba, kolo', round, tune.round.writes, tune.round.length);
/** zkrácený tvar: jen zápisy, které reproduktorem pohnou */
function changes(run, level) {
  const out = [];
  for (let i = 0; i < run.writes.length; i += 2) {
    if (run.writes[i+1] !== level) {
      out.push(run.writes[i], run.writes[i+1]);
      level = run.writes[i+1];
    }
  }
  return out;
}
const firstShort = title.tuneFirst(false);
const roundShort = title.tuneRound(false, firstShort.level);
compare('úvodní hudba, první průchod zkráceně', firstShort, changes(tune.first, 0x00), tune.first.length);
compare('úvodní hudba, kolo zkráceně', roundShort, changes(tune.round, first.level), tune.round.length);
counter.check(firstShort.level === first.level && roundShort.level === round.level, 'úvodní hudba: úroveň na konci');
/** vzorky: doba se zapnutým reproduktorem sedí na zápisy */
function levels(what, run, rate, level) {
  let on = 0, at = 0, now = level ? 1 : 0;
  for (let i = 0; i <= run.writes.length; i += 2) {
    const to = i < run.writes.length ? run.writes[i] : run.length;
    if (now) { on += to-at; }
    at = to;
    if (i < run.writes.length) { now = run.writes[i+1] & 0x10; }
  }
  const state = {level: level ? 1 : 0, x: 0, y: 0};
  const out = TitleSound.levels(run, rate, state);
  let sum = 0, bad = 0;
  for (let i = 0; i < out.length; i++) {
    sum += out[i];
    if (!(out[i] >= 0 && out[i] <= 1.000001)) { bad++; }
  }
  const perSample = TitleSound.CLOCK/rate;
  counter.check(bad === 0, what+' při '+rate+' Hz: '+bad+' vzorků mimo 0–1');
  counter.check(Math.abs(out.length-run.length/perSample) <= 0.5, what+' při '+rate+' Hz: vzorků '+out.length);
  // poslední vzorek může být uříznutý zaokrouhlením délky
  counter.check(Math.abs(sum*perSample-on) <= perSample, () => what+' při '+rate+' Hz: zapnuto '+(sum*perSample).toFixed(1)+' T, zápisy dávají '+on);
  counter.check(state.level === (now ? 1 : 0), what+': úroveň na konci');
  const filtered = TitleSound.pcm(run, rate);
  let peak = 0;
  for (let i = 0; i < filtered.length; i++) { peak = Math.max(peak, Math.abs(filtered[i])); }
  counter.check(filtered.length === out.length && peak > 0.2 && peak <= 1.0, what+' při '+rate+' Hz: výkmit '+peak.toFixed(3));
}
for (const rate of [44100, 48000]) {
  levels('vzorky kola hudby', roundShort, rate, firstShort.level);
  levels('vzorky efektu 7', title.effect(7), rate, 0);
}
const sample = TitleSound.pulses(TitleSound.solved(), 48000, 1);
counter.check(sample && sample.pulses.length === 609, 'ukázka SOUNDS: pulzů '+(sample ? sample.pulses.length : 0));
counter.section('úvodní hudba $F813: '+(first.writes.length+round.writes.length)/2+' zápisů, kolo '
                +(round.length/3.5e6).toFixed(2)+' s');

// ------------------------------------------------------------- 3. partie
const index = fs.existsSync(path.join(ROOT, 'build/sound/index.json')) ? json('build/sound/index.json') : {records: [], passes: 0};
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const PASS_T = ScreenLayout.PASS_MS*T_PER_MS;
let passes = 0, called = 0, written = 0, soundT = 0, passT = 0, long = 0, longest = 0;
const kinds = new Map();

function compareCalls(what, calls, run, heard) {
  counter.check(calls.length === heard.length, () => what+': volání zvuku '+calls.length+', originál '+heard.length);
  let total = 0;
  heard.forEach(([address, a, , length, writes], i) => {
    const label = what+', zvuk '+i+' ('+hex(address, 4)+' '+hex(a)+')';
    total += length;
    called++;
    written += writes.length/2;
    const key = hex(address, 4)+(address === EFFECT ? ' efekt '+a : address === NOTE ? ' nota' : '');
    const kind = kinds.get(key) || {count: 0, min: Infinity, max: 0};
    kind.count++;
    kind.min = Math.min(kind.min, length);
    kind.max = Math.max(kind.max, length);
    kinds.set(key, kind);
    const call = calls[i];
    if (!call) { return; }
    counter.check(call.address === address && call.a === a, () => label+': převod volá '+hex(call.address, 4)+' '+hex(call.a));
    const next = calls[i+1];
    const end = next ? next.t : run.t;
    const mine = run.writes.slice(call.at, next ? next.at : run.writes.length);
    for (let k = 0; k < mine.length; k += 2) { mine[k] -= call.t; }
    compare(label, {writes: mine, length: end-call.t}, writes, length);
  });
  // zvuky jdou ve snímku workeru za sebou: jejich čas je součet délek
  counter.check(run.t === total, () => what+': zvuk '+run.t+' T, originál '+total);
  return total;
}

for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/rules', name+'.json'), 'utf8'));
  const sound = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/sound', name+'.json'), 'utf8'));
  counter.check(sound.passes.length === record.passes.length && sound.end === record.end,
                name+': záznam zvuku má '+sound.passes.length+' průchodů a konec '+sound.end+', záznam partie '+record.passes.length+' a '+record.end);
  let number = -1;
  try {
    const logic = newSound();
    const memory = logic.memory;
    const run = logic.beeper;
    let calls = [];
    let problems = [];
    let source = inputs(record.start.events || [], {}, problems);
    logic.onSound = (address, a) => calls.push({address, a, t: run.t, at: run.writes.length});
    logic.onRandom = () => source.random();
    for (const [address, value] of record.entry || []) { memory[address] = value; }
    logic.gameBCCF(() => {
      memory[ROOM] = record.room;
      for (const [address, value] of record.pokes) { memory[address] = value; }
      if (record.x !== null) { memory[WALLY_X] = record.x; }
      if (record.y !== null) { memory[WALLY_Y] = record.y; }
    });
    compareCalls(name+', start', calls, run, sound.start.sound);
    for (number = 0; number < record.passes.length; number++) {
      const pass = record.passes[number];
      const what = name+', průchod '+number;
      for (const [address, value] of pass.pokes || []) { memory[address] = value; }
      problems = [];
      source = inputs(pass.events, pass.reads || {}, problems);
      logic.controls = source.controls;
      calls = [];
      run.t = 0;
      run.writes = [];
      logic.passBBBA();
      passes++;
      counter.check(problems.length === 0, () => what+': '+problems[0]);
      const heard = sound.passes[number] || {t: -1, sound: []};
      counter.check(heard.t === pass.t, () => what+': záznam zvuku má průchod '+heard.t+' T, záznam partie '+pass.t);
      const total = compareCalls(what, calls, run, heard.sound);
      soundT += total;
      passT += pass.t;
      if (total > PASS_T) { long++; }
      longest = Math.max(longest, total);
      if (logic.ended) { break; }
    }
  } catch (error) {
    counter.check(false, name+', průchod '+number+': převod skončil chybou – '+error.message);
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
  console.log('  '+key.padEnd(16)+String(kind.count).padStart(7)+'×  '
              +(kind.min === kind.max ? ms(kind.min) : ms(kind.min)+'–'+ms(kind.max))+' ms');
});
console.log(called+' volání zvuku, '+written+' zápisů na port; zvuk je '+(passT ? (100*soundT/passT).toFixed(2) : '–')
            +' % času průchodů; delší než tik remaku ('+ScreenLayout.PASS_MS+' ms) ho má '+long
            +' průchodů, nejdelší '+ms(longest)+' ms');
counter.done();
