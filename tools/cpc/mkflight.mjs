#!/usr/bin/env node
/**
 * Data pro test flight verze CPC: celá dohraná hra od startu originálu jako
 * vstupy workeru.
 *
 *   ./tools/cpc/mkflight.mjs [--out testFlightPage.php]
 *
 * Bere záznam `fullgame` (`build/cpc/entities/fullgame.json` –
 * `tools/cpc/mkfullgame.py` našel klávesy, `tools/cpc/traceentities.py` je
 * nahrál na originálu): klávesy každého průchodu hlavní smyčkou `$3087`
 * a bajty registru R (události `r`).
 *
 * Než data zapíše, **přehraje je workerem** (`app/cpc/gameWorker.js`
 * v atrapě workeru, `initData.flight`): po každém průchodu musí poslední
 * snímek nést viditelnou videopaměť originálu bajt po bajtu, partie musí
 * skončit závěrem a `gameOver` se 100 %.
 *
 * Data jdou rovnou do stránky `testFlightPage.php` (konstanta `FLIGHTS`,
 * `tools/flightPage.mjs`), jiný soubor let nemá.
 *
 * Tvar (`testFlightPage.php` ho schová do `appIconSprite`,
 * `app/cpc/WORKER-PROTOCOL.md`, `flight`):
 *
 * - `keys` – průchody jako běhy `[počet, klávesy, …]`, klávesy jsou znaky
 *   `L`, `R`, `J`, `U` (akce), `1`, `2` (kapsy)
 * - `random` – bajty registru R v pořadí, jak je originál četl
 * - `source`, `passes`, `outcome` – jméno záznamu, počet průchodů a konec
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';
import {writeFlight} from '../flightPage.mjs';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const APP = path.join(ROOT, 'app/cpc');
const RECORD = 'build/cpc/entities/fullgame.json';
const VIDEO = 0xC000;
const hidden = (offset) => (offset & 0x7FF) >= 0x600;

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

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

function main() {
  const args = process.argv.slice(2);
  const arg = (name, value) => (args.includes(name) ? args[args.indexOf(name)+1] : value);
  const out = path.resolve(ROOT, arg('--out', 'testFlightPage.php'));
  const fail = (what) => { console.error('mkflight: '+what); process.exit(1); };
  if (!fs.existsSync(path.join(ROOT, RECORD))) {
    fail(`chybí ${RECORD} – spusť ./tools/cpc/traceentities.py fullgame`);
  }
  const record = json(RECORD);
  if (record.pokes.length || record.room !== 0 || record.x !== null || record.y !== null
      || record.passes.some((pass) => pass.pokes || /[^LRJU12]/.test(pass.keys))) {
    fail('záznam není hra od startu originálu bez zápisů do dat a jen s klávesami L, R, J, U, 1, 2');
  }

  const keys = [];
  const random = [];
  for (const pass of record.passes) {
    if (keys.length && keys[keys.length-1] === pass.keys) {
      keys[keys.length-2]++;
    } else {
      keys.push(1, pass.keys);
    }
    for (const event of pass.events) {
      if (event[0] === 'r') { random.push(event[2]); }
    }
  }
  const flight = {source: record.name, passes: record.passes.length, outcome: record.end, keys: keys, random: random};

  // přehrát workerem, jak to udělá aplikace
  const data = Object.fromEntries(['screen', 'rooms', 'sprites', 'panel', 'game', 'sound']
    .map((key) => ['cpc/'+key, json('data/cpc/'+key+'.json')]));
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: data, flight: JSON.parse(JSON.stringify(flight))}});
  // paměť originálu: videopaměť startu a pod ní, co originál zapsal
  const memory = new Uint8Array(0x10000);
  memory.set(Uint8Array.from(Buffer.from(record.start.screen, 'base64')), VIDEO);
  for (const [address, value] of record.start.writes) { memory[address] = value; }
  const same = (frame, what) => {
    for (let offset = 0; offset < 0x4000; offset++) {
      if (!hidden(offset) && frame.video[offset] !== memory[VIDEO+offset]) {
        fail(`${what}: videopaměť $${(VIDEO+offset).toString(16)} je ${frame.video[offset]}, originál ${memory[VIDEO+offset]}`);
      }
    }
  };
  let messages = worker.take();
  if (!messages[0] || messages[0].id !== 'frame') { fail('worker nezačal: '+JSON.stringify(messages[0])); }
  same(messages[0], 'start');
  let played = 0, over = null, ending = false, compared = 0, fresh = false;
  for (let ticks = 0; over === null && ticks < 10*record.passes.length; ticks++) {
    worker.send({id: 'tick'});
    for (const message of worker.take()) {
      if (message.id === 'gameOver') { over = message; continue; }
      if (message.id !== 'frame') { fail('zpráva '+message.id+': '+message.message); }
      ending = ending || message.ending;
      if (message.flight > played) {
        if (message.flight !== played+1) { fail('snímek přeskočil průchod '+played); }
        const pass = record.passes[played];
        for (let i = 0; i < pass.writes.length; i += 2) { memory[pass.writes[i]] = pass.writes[i+1]; }
        played++;
        fresh = true;
      }
      // poslední obraz průchodu (obrazy blokující sekvence jdou před ním)
      if (fresh && !message.blocking && !message.ending) {
        fresh = false;
        same(message, 'průchod '+(played-1));
        compared++;
      }
    }
  }
  if (played !== record.passes.length) { fail(`přehráno ${played} průchodů z ${record.passes.length}`); }
  if (!over || ending !== record.end || over.won !== (record.end === 'solved')) {
    fail(`konec ${ending} / ${JSON.stringify(over)}, záznam končí ${record.end}`);
  }

  writeFlight(out, 'cpc', flight);
  console.log(`mkflight: ${record.name}, ${played} průchodů → ${record.end} ${over.percent} %, videopaměť po ${compared} průchodech / 0 rozdílů, `
              +`${keys.length/2} běhů kláves, ${random.length} bajtů náhody → ${path.relative(ROOT, out)}`);
}

main();
