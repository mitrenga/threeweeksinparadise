#!/usr/bin/env node
/**
 * Akceptace CPC-M5: zvířata a zařízení místností **po druzích** a místa
 * mimo dosah běžné hry – převod proti originálu **bez záplat kódu**,
 * průchod po průchodu.
 *
 *   ./tools/cpc/traceentities.py && ./tools/cpc/dumpgame.py && ./tools/cpc/matchentities.mjs [záznam …]
 *
 * `app/cpc/gameRules.js` přehrává záznamy `build/cpc/entities/*.json`
 * (`tools/cpc/traceentities.py`) stejně jako `matchrules.mjs` záznamy
 * CPC-M4 (`tools/cpc/ruleslib.mjs`): start, po každém průchodu události
 * v pořadí (obrazy s otisky, zápisy do zvukového čipu, náhoda ze záznamu,
 * zpoždění) a celých 64 KB paměti, konec partie. Navíc drží, co má CPC-M5
 * doložit:
 *
 * - **každý druh zvlášť**: z vlastních záznamů druhu je provedená každá
 *   instrukce jeho rutin; druh, který volá dotyk `$33ED`, má dotyky; druh,
 *   který bere život (osmnáctým dotykem nebo sám), má ztracený život
 *   a konec hry, který způsobil
 * - **pokrytí instrukcí kódu zvířat a zařízení** vypsané po druzích
 * - **ztráta života v každé místnosti** (`life*`)
 * - **místa mimo dosah běžné hry** ze zápisů do dat jsou provedená a převod
 *   ty záznamy přehrál
 * - **celá hra od startu originálu** (`fullgame`), je-li nahraná: žádný
 *   zápis do dat, konec závěrem
 * - **náhoda zvířat jde z dosazeného zdroje**: táž hra se semínkem dá
 *   podruhé týž obraz, s jiným semínkem jiný; `Math.random()` převod za
 *   celý běh nezavolá
 *
 * `TWIP_RULES` / `TWIP_LOGIC` / `TWIP_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, Counter } from './matchlib.mjs';
import { matchRecords, fnv, controls } from './ruleslib.mjs';

const DIRECTORY = 'build/cpc/entities';
const ROOMS = 31;
const counter = new Counter('matchentities');
const all = process.argv.slice(2).length === 0;
const index = fs.existsSync(path.join(ROOT, DIRECTORY, 'index.json')) ? json(DIRECTORY+'/index.json') : {records: []};
const names = all ? index.records : process.argv.slice(2);
const hex = (n) => '$'+n.toString(16).toUpperCase().padStart(4, '0');

// převod si náhodu jinde než z dosazeného zdroje brát nesmí
let mathRandom = 0;
const realRandom = Math.random;
Math.random = () => { mathRandom++; return realRandom(); };

const { passes, ends, frames, writes, random, pokes } = matchRecords(DIRECTORY, names, counter);
counter.section('záznamy originálu po druzích');

/**
 * Hra záznamu se seedovaným zdrojem náhody místo bajtů originálu: otisk
 * obrazu po každém průchodu a kolikrát převod náhodu četl.
 */
function seeded(name, seed) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, DIRECTORY, name+'.json'), 'utf8'));
  const logic = newRules();
  const memory = logic.memory;
  let state = (Math.imul(seed+1, 0x9E3779B1) >>> 0) || 1, drawn = 0;
  logic.onRandom = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    drawn++;
    return (state >>> 8) & 0x7F;
  };
  logic.game3344(() => {
    memory[0x0062] = record.room;
    for (const [address, value] of record.pokes) { memory[address] = value; }
    if (record.x !== null) { memory[0x0040] = record.x; }
    if (record.y !== null) { memory[0x0041] = record.y; }
  });
  logic.top307D();
  let h = 0x811C9DC5;
  for (const pass of record.passes) {
    if (logic.ended) { break; }
    for (const [address, value] of pass.pokes || []) { memory[address] = value; }
    logic.controls = controls(logic, pass.keys);
    logic.pass3087();
    h = Math.imul(h ^ fnv(memory), 0x01000193) >>> 0;
  }
  return {h, drawn};
}

if (all) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
  counter.check(names.length >= 300, 'záznamů je jen '+names.length);

  // každý druh zvlášť
  console.log('\n'+'druh'.padEnd(24)+' záznamů průchodů   volání  dotyků životů  konců  instrukcí');
  for (const kind of index.kinds) {
    console.log(kind.kind.padEnd(24)+' '+String(kind.records).padStart(7)+' '+String(kind.passes).padStart(8)+' '
                +String(kind.calls).padStart(8)+' '+String(kind.hits).padStart(7)+' '+String(kind.lost).padStart(6)+' '
                +String(kind.ends).padStart(6)+'  '+kind.covered+' z '+kind.instructions
                +(kind.missed.length ? '  neprovedené: '+kind.missed.slice(0, 12).map(hex).join(' ') : ''));
    counter.check(kind.records > 0, kind.kind+': žádný vlastní záznam');
    counter.check(kind.instructions > 0, kind.kind+': žádná instrukce');
    counter.check(kind.covered === kind.instructions,
                  kind.kind+': z vlastních záznamů provedeno '+kind.covered+' z '+kind.instructions+' instrukcí');
    if (kind.touches) {
      counter.check(kind.calls > 0 && kind.hits > 0, kind.kind+': '+kind.calls+' volání dotyku, '+kind.hits+' dotyků');
    }
    if (kind.takes) {
      counter.check(kind.lost > 0, kind.kind+': žádný ztracený život');
      counter.check(kind.ends > 0, kind.kind+': žádný konec hry tímhle druhem');
    }
  }
  for (const part of index.shared) {
    console.log(part.kind.padEnd(24)+' '.repeat(48)+part.covered+' z '+part.instructions);
    counter.check(part.covered === part.instructions, part.kind+': provedeno '+part.covered+' z '+part.instructions);
  }
  console.log('kód zvířat a zařízení celkem: '+index.covered+' z '+index.instructions+' instrukcí');
  counter.check(index.covered === index.instructions, 'neprovedené instrukce: '+index.missed.map(hex).join(' '));
  counter.check(index.kinds.length >= 20, 'druhů je jen '+index.kinds.length);

  // ztráta života v každé místnosti
  counter.check(index.lifeRooms.length === ROOMS, 'ztráta života jen v '+index.lifeRooms.length+' místnostech');
  console.log('ztráta života zápisem do dat: '+index.lifeRooms.length+' místností z '+ROOMS);

  // místa mimo dosah běžné hry: provedená originálem a přehraná převodem
  for (const address of Object.keys(index.outOfReach)) {
    counter.check(index.outOfReach[address], 'místo mimo dosah $'+address+' originál v záznamech neprovedl');
  }
  counter.check(pokes.length > 0, 'žádný záznam se zápisem do dat uprostřed');
  const withPokes = index.records.filter((name) => index.pokes[name]).length;
  console.log('záznamů se zápisem do dat (stavy druhů, místa mimo dosah): '+withPokes+', uprostřed záznamu '+pokes.length);
  counter.check((ends.gameOver || 0) > 0, 'žádný záznam nekončí obrazovkou konce');

  // celá hra od startu originálu
  if (index.fullgame) {
    counter.check(index.fullgame.end === 'solved', 'celá hra od startu končí '+index.fullgame.end);
    counter.check(!index.pokes.fullgame, 'celá hra od startu má zápis do dat');
    console.log('celá hra od startu originálu: '+index.fullgame.passes+' průchodů, konec '+index.fullgame.end
                +', ztracených životů '+index.fullgame.lost);
  } else {
    console.log('celá hra od startu originálu: není nahraná (tools/cpc/mkfullgame.py)');
  }
  counter.section('každý druh z vlastních záznamů, pokrytí kódu');

  // náhoda ze seedovaného zdroje: stání a procházka v každé místnosti
  let reading = 0, differ = 0, draws = 0;
  for (const name of index.records.filter((record) => /^room\d\d(idle|walk0)$/.test(record))) {
    const first = seeded(name, 1), again = seeded(name, 1), other = seeded(name, 2);
    counter.check(first.h === again.h && first.drawn === again.drawn, name+': táž hra s týmž semínkem dala jiný obraz');
    if (first.drawn > 0) {
      reading++;
      draws += first.drawn;
      differ += first.h !== other.h ? 1 : 0;
    } else {
      counter.check(first.h === other.h, name+': hra bez náhody se semínkem mění');
    }
  }
  console.log('náhoda: '+reading+' záznamů ji čte ('+draws+' čtení), v '+differ+' dá jiné semínko jiný obraz');
  counter.check(reading >= 3 && differ >= 3, 'náhoda: záznamů s náhodou '+reading+', s jiným obrazem '+differ);
  counter.check(mathRandom === 0, 'převod volal Math.random() '+mathRandom+'×');
  counter.section('náhoda ze seedovaného zdroje');
}
console.log(names.length+' záznamů, '+passes+' průchodů, '+frames+' obrazů, '+writes+' zápisů do zvukového čipu, '+random+' čtení náhody, konce '+JSON.stringify(ends));
counter.done();
