#!/usr/bin/env node
/**
 * Data pro test flight verze ZX: celá hra originálu do 100 % z nahrávky RZX
 * jako vstupy workeru.
 *
 *   ./tools/mkflight.mjs [--name rzx] [--out testFlightPage.php]
 *
 * Bere záznam `tools/tracerules.py` (`build/rules/<name>.json`): stav, se
 * kterým nahrávka do hry vstupuje (`entry`), logická čtení ovládání každého
 * průchodu hlavní smyčkou `$BBBA` v pořadí (`reads` – nahrávka mění klávesy
 * i uvnitř průchodu) a bajty registru R (události `r`).
 *
 * Než data zapíše, **přehraje je workerem** (`app/zx/gameWorker.js`
 * v atrapě workeru, `initData.flight`): po každém průchodu musí poslední
 * snímek nést videopaměť originálu bajt po bajtu, partie musí skončit
 * závěrem a `gameOver` se 100 %.
 *
 * Data jdou rovnou do stránky `testFlightPage.php` (konstanta `FLIGHTS`,
 * `tools/flightPage.mjs`), jiný soubor let nemá.
 *
 * Tvar (`testFlightPage.php` ho schová do `appIconSprite`,
 * `app/zx/WORKER-PROTOCOL.md`, `flight`):
 *
 * - `entry` – `[adresa, hodnota, …]`, zapíše se před startem `$BCCF`
 * - `table` – různé sady čtení průchodu, každá `{ovládání: [0 / 1, …]}`
 * - `runs` – průchody jako běhy: znak `ALPHABET` = index do `table`,
 *   za ním počet průchodů desítkově (bez čísla 1)
 * - `random` – bajty registru R v pořadí, jak je originál četl
 * - `source`, `passes`, `outcome` – jméno záznamu, počet průchodů a konec
 */
import '../app/svision/tools/nodeEnv.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {writeFlight} from './flightPage.mjs';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const APP = path.join(ROOT, 'app/zx');
// tisknutelné ASCII bez číslic (za znakem běhu jde jeho délka), mezery,
// `"` a `\` (82 hodnot) – app/zx/gameWorker.js FLIGHT_ALPHABET
export const ALPHABET = Array.from({length: 94}, (_, i) => String.fromCharCode(33+i))
  .filter((c) => !/[0-9"\\]/.test(c)).join('');

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

function encodeRuns(values) {
  let out = '';
  for (let i = 0; i < values.length;) {
    let n = 1;
    while (i+n < values.length && values[i+n] === values[i]) { n++; }
    if (values[i] < 0 || values[i] >= ALPHABET.length) { return null; }
    out += ALPHABET[values[i]]+(n > 1 ? String(n) : '');
    i += n;
  }
  return out;
}

function newWorker() {
  const messages = [];
  const file = path.join(APP, 'gameWorker.js');
  const sandbox = {
    postMessage: (message) => messages.push(message),
    setTimeout, clearTimeout, Date, Math, console, Uint8Array, Number, atob,
    importScripts: (...files) => files.forEach((name) => {
      const source = path.join(APP, name.split('?')[0]);
      vm.runInContext(fs.readFileSync(source, 'utf8'), sandbox, {filename: source});
    })
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, {filename: file});
  return {
    send(message) { sandbox.onmessage({data: message}); },
    take() { return messages.splice(0, messages.length); }
  };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, value) => (args.includes(name) ? args[args.indexOf(name)+1] : value);
  const name = arg('--name', 'rzx');
  const out = path.resolve(ROOT, arg('--out', 'testFlightPage.php'));
  const file = 'build/rules/'+name+'.json';
  if (!fs.existsSync(path.join(ROOT, file))) {
    console.error(`chybí ${file} – spusť ./tools/tracerules.py ${name}`);
    process.exit(1);
  }
  const record = json(file);
  if (record.pokes.length || record.passes.some((pass) => pass.pokes) || record.room !== 0 || record.x !== null) {
    console.error('záznam není hra od startu originálu bez zápisů do dat');
    process.exit(1);
  }

  const table = [], index = new Map();
  const runs = encodeRuns(record.passes.map((pass) => {
    const reads = pass.reads || {};
    const key = JSON.stringify(reads);
    if (!index.has(key)) {
      index.set(key, table.length);
      table.push(reads);
    }
    return index.get(key);
  }));
  if (runs === null) {
    console.error(`sad čtení je ${table.length}, abeceda jich unese ${ALPHABET.length}`);
    process.exit(1);
  }
  const random = [];
  for (const events of [record.start.events || []].concat(record.passes.map((pass) => pass.events))) {
    for (const event of events) {
      if (event[0] === 'r') { random.push(event[2]); }
    }
  }
  const flight = {source: name, passes: record.passes.length, outcome: record.end,
                  entry: record.entry.flat(), table: table, runs: runs, random: random};

  // přehrát workerem, jak to udělá aplikace
  window.srcVersion = window.srcVersion || '';
  const { GameModel } = await import(path.join(APP, 'gameModel.js'));
  const data = Object.fromEntries(['sound', 'rooms', 'sprites', 'panel', 'game'].map((key) => ['zx/'+key, json('data/zx/'+key+'.json')]));
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: data, font: GameModel.romFont(),
                                                 flight: JSON.parse(JSON.stringify(flight))}});
  const screen = Uint8Array.from(Buffer.from(record.start.screen, 'base64'));
  let messages = worker.take();
  let played = 0, over = null, ending = false, compared = 0, fresh = false;
  const fail = (what) => { console.error('mkflight: '+what); process.exit(1); };
  if (!messages[0] || messages[0].id !== 'frame') { fail('worker nezačal: '+JSON.stringify(messages[0])); }
  for (let ticks = 0; over === null && ticks < 10*record.passes.length; ticks++) {
    worker.send({id: 'tick'});
    messages = worker.take();
    for (const message of messages) {
      if (message.id === 'gameOver') { over = message; continue; }
      if (message.id !== 'frame') { fail('zpráva '+message.id+': '+message.message); }
      ending = ending || message.ending;
      if (message.flight > played) {
        if (message.flight !== played+1) { fail('snímek přeskočil průchod '+played); }
        const pass = record.passes[played];
        for (let i = 0; i < pass.writes.length; i += 2) {
          if (pass.writes[i] < 0x5B00) { screen[pass.writes[i]-0x4000] = pass.writes[i+1]; }
        }
        played++;
        fresh = true;
      }
      // poslední obraz průchodu (obrazy blokující sekvence jdou před ním)
      if (fresh && !message.blocking && !message.ending) {
        fresh = false;
        for (let i = 0; i < 6912; i++) {
          if (message.screen[i] !== screen[i]) {
            fail(`průchod ${played-1}: videopaměť $${(0x4000+i).toString(16)} je ${message.screen[i]}, originál ${screen[i]}`);
          }
        }
        compared++;
      }
    }
  }
  if (played !== record.passes.length) { fail(`přehráno ${played} průchodů z ${record.passes.length}`); }
  if (!over || ending !== record.end || over.won !== (record.end === 'solved')) {
    fail(`konec ${ending} / ${JSON.stringify(over)}, záznam končí ${record.end}`);
  }

  writeFlight(out, 'zx', flight);
  console.log(`mkflight: ${name}, ${played} průchodů → ${record.end} ${over.percent} %, videopaměť po ${compared} průchodech / 0 rozdílů, `
              +`${table.length} sad čtení, ${runs.length} znaků běhů, ${random.length} bajtů náhody, ${flight.entry.length/2} bajtů vstupu `
              +`→ ${path.relative(ROOT, out)}`);
}

main();
