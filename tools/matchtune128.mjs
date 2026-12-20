#!/usr/bin/env node
/**
 * Úvodní hudba varianty ZX 128K: převod `app/zx/titleTune128.js` proti
 * originálu **zápis po zápisu do AY v T-stavech**.
 *
 *   ./tools/tracetune128.py && ./tools/dumptune128.py && ./tools/matchtune128.mjs
 *
 * 1. **Tři kola za sebou** (`build/tune128/tune.json`, originál bez záplat
 *    kódu): každý zápis (čas, registr, hodnota), délka kola, počet kroků
 *    a paměť přehrávače `$C125`–`$C134` po každém kroku.
 * 2. **Klávesa** po 1, 100 a 512 krocích: zápisy až po ticho (`$3F` do
 *    registru 7), délka, paměť přehrávače.
 * 3. **Skript čipu**, jak ho aplikace hraje (`TitleTune128.script`, snímek
 *    setina sekundy = 35 469 T): každý zápis je ve skriptu, ve svém snímku
 *    a ve svém T-stavu; kolo po `reset()` je první kolo originálu.
 *
 * `TWIP_TUNE128` = kopie `titleTune128.js` se záměrnou chybou.
 */
import path from 'node:path';
import { ROOT, json, hex, Counter } from './matchlib.mjs';

const { TitleTune128 } = await import(process.env.TWIP_TUNE128 ? path.resolve(process.env.TWIP_TUNE128) : path.join(ROOT, 'app/zx/titleTune128.js'));

const counter = new Counter('matchtune128');
const DATA = json('data/zx/tune128.json');
const TRACE = json('build/tune128/tune.json');
const FRAME_T = TitleTune128.CLOCK/100;

/** zápisy a délka proti originálu */
function compare(what, mine, theirs) {
  counter.check(mine.length === theirs.length, () => what+': délka '+mine.length+' T, originál '+theirs.length);
  counter.check(mine.steps === theirs.steps, () => what+': kroků '+mine.steps+', originál '+theirs.steps);
  counter.check(mine.writes.length === theirs.writes.length,
                () => what+': zápisů '+mine.writes.length/3+', originál '+theirs.writes.length/3);
  for (let i = 0; i < theirs.writes.length; i += 3) {
    counter.check(mine.writes[i] === theirs.writes[i],
                  () => what+', zápis '+i/3+': čas '+mine.writes[i]+' T, originál '+theirs.writes[i]);
    counter.check(mine.writes[i+1] === theirs.writes[i+1] && mine.writes[i+2] === theirs.writes[i+2],
                  () => what+', zápis '+i/3+': registr '+hex(mine.writes[i+1] ?? 0)+' ← '+hex(mine.writes[i+2] ?? 0)
                        +', originál '+hex(theirs.writes[i+1])+' ← '+hex(theirs.writes[i+2]));
  }
}

counter.check(DATA.tune.clock === TitleTune128.CLOCK && TRACE.clock === TitleTune128.CLOCK, 'hodiny stroje');

// 1. kola za sebou
let tune = new TitleTune128(DATA);
TRACE.rounds.forEach((round, n) => {
  const what = 'kolo '+(n+1);
  try {
    const mine = tune.round(undefined, (step) => {
      counter.check(tune.state() === round.states[step-1],
                    () => what+', krok '+step+': paměť '+tune.state()+', originál '+round.states[step-1]);
    });
    compare(what, mine, round);
  } catch (error) {
    counter.check(false, what+': převod skončil chybou – '+error.message);
  }
});
counter.section('kola hudby: '+TRACE.rounds.length+' × '+TRACE.rounds[0].steps+' kroků, '
                +TRACE.rounds[0].writes.length/3+' zápisů, '+(TRACE.rounds[0].length/TitleTune128.CLOCK).toFixed(3)+' s');

// 2. klávesa
TRACE.keys.forEach((run) => {
  const what = 'klávesa po '+run.after+' krocích';
  tune = new TitleTune128(DATA);
  try {
    compare(what, tune.round(run.after), run);
    counter.check(tune.state() === run.state, () => what+': paměť '+tune.state()+', originál '+run.state);
  } catch (error) {
    counter.check(false, what+': převod skončil chybou – '+error.message);
  }
});
counter.section('klávesa: '+TRACE.keys.length+' případy');

// 3. skript čipu, jak ho aplikace hraje
tune = new TitleTune128(DATA);
tune.round();
tune.reset();
const run = tune.round();
compare('kolo po reset()', run, TRACE.rounds[0]);
const frames = TitleTune128.script(run, FRAME_T);
counter.check(frames.length === Math.ceil(TRACE.rounds[0].length/FRAME_T),
              () => 'skript má '+frames.length+' snímků');
let at = 0;
frames.forEach((frame, f) => {
  let last = -1;
  frame.forEach(([unit, register, value]) => {
    const w = TRACE.rounds[0].writes;
    counter.check(unit >= last && unit >= 0 && (unit < FRAME_T || f === frames.length-1),
                  () => 'skript, snímek '+f+': jednotka '+unit);
    counter.check(f*FRAME_T+unit === w[at] && register === w[at+1] && value === w[at+2],
                  () => 'skript, snímek '+f+': zápis '+at/3+' je '+(f*FRAME_T+unit)+' T '+hex(register)+' ← '+hex(value)
                        +', originál '+w[at]+' T '+hex(w[at+1])+' ← '+hex(w[at+2]));
    last = unit;
    at += 3;
  });
});
counter.check(at === TRACE.rounds[0].writes.length, () => 'skript má '+at/3+' zápisů');
counter.section('skript čipu: '+frames.length+' snímků po '+FRAME_T+' T');

console.log('pokrytí kódu originálu '+hex(0xC0E8, 4)+'–'+hex(0xC2AA, 4)+': '+TRACE.coverage.run+' z '+TRACE.coverage.of+' instrukcí');
counter.done();
