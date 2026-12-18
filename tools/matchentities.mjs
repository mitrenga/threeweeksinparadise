#!/usr/bin/env node
/**
 * Akceptace M5: zvířata a zařízení místností **po druzích** a místa mimo
 * dosah běžné hry – převod proti originálu **bez záplat kódu**, průchod po
 * průchodu.
 *
 *   ./tools/traceentities.py && ./tools/dumpgame.py && ./tools/matchentities.mjs [záznam …]
 *
 * `app/zx/gameRules.js` přehrává záznamy `build/entities/*.json`
 * (`tools/traceentities.py`) stejně jako `matchrules.mjs` záznamy M4
 * (`tools/ruleslib.mjs`): start, po každém průchodu celá paměť
 * `$4000`–`$FFCD`, události v pořadí s otisky obrazů, čtení ovládání
 * a náhody ze záznamu, konec partie, vrstva Wallyho. Navíc drží, co má M5
 * doložit:
 *
 * - **každý druh zvlášť**: z vlastních záznamů druhu je provedená každá
 *   instrukce jeho rutin; druh, který volá dotyk `$BD62`, má dotyky; druh,
 *   který bere život (osmnáctým dotykem nebo sám), má ztracený život
 *   a konec hry, který způsobil
 * - **pokrytí instrukcí kódu zvířat a zařízení** vypsané po druzích
 * - **místa mimo dosah běžné hry** ze zápisů do dat jsou provedená a převod
 *   ty záznamy přehrál
 * - **náhoda zvířat jde z dosazeného zdroje**: táž hra se semínkem dá
 *   podruhé týž obraz, s jiným semínkem jiný; `Math.random()` převod za
 *   celý běh nezavolá
 *
 * `TWIP_RULES` / `TWIP_LOGIC` / `TWIP_RENDERER` = kopie převodu se záměrnou
 * chybou; `TWIP_LAYER=0` vynechá dvojčata vrstvy Wallyho.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, Counter } from './matchlib.mjs';
import { matchRecords, fnv } from './ruleslib.mjs';

const counter = new Counter('matchentities');
const all = process.argv.slice(2).length === 0;
const index = fs.existsSync(path.join(ROOT, 'build/entities/index.json')) ? json('build/entities/index.json') : {records: []};
const names = all ? index.records : process.argv.slice(2);
const hex = (n) => '$'+n.toString(16).toUpperCase().padStart(4, '0');

// převod si náhodu jinde než z dosazeného zdroje brát nesmí
let mathRandom = 0;
const realRandom = Math.random;
Math.random = () => { mathRandom++; return realRandom(); };

const { passes, ends, layers, pokes } = matchRecords('build/entities', names, counter);
counter.section('záznamy originálu po druzích');

const KEYS = {L: 'left', R: 'right', U: 'up', J: 'jump', 1: 'pick1', 2: 'pick2', 3: 'colour', 5: 'music'};

/**
 * Hra záznamu se seedovaným zdrojem náhody místo bajtů originálu: otisk
 * obrazu po každém průchodu a kolikrát převod náhodu četl.
 */
function seeded(name, seed) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/entities', name+'.json'), 'utf8'));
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
  logic.gameBCCF(() => {
    memory[0xF6CD] = record.room;
    for (const [address, value] of record.pokes) { memory[address] = value; }
    if (record.x !== null) { memory[0xF6AB] = record.x; }
    if (record.y !== null) { memory[0xF6AC] = record.y; }
  });
  let h = 0x811C9DC5;
  for (const pass of record.passes) {
    if (logic.ended) { break; }
    for (const [address, value] of pass.pokes || []) { memory[address] = value; }
    const controls = {};
    for (const key of Object.keys(KEYS)) { controls[KEYS[key]] = pass.keys.includes(key); }
    logic.controls = controls;
    logic.passBBBA();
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

  // místa mimo dosah běžné hry: provedená originálem a přehraná převodem
  for (const address of Object.keys(index.outOfReach)) {
    counter.check(index.outOfReach[address], 'místo mimo dosah $'+address+' originál v záznamech neprovedl');
  }
  counter.check(pokes.length > 0, 'žádný záznam se zápisem do dat uprostřed');
  const withPokes = index.records.filter((name) => index.pokes[name]).length;
  console.log('záznamů se zápisem do dat (stavy druhů, místa mimo dosah): '+withPokes+', uprostřed záznamu '+pokes.length);
  counter.check((ends.gameOver || 0) > 0, 'žádný záznam nekončí GAME OVER');
  counter.section('každý druh z vlastních záznamů, pokrytí kódu');

  // náhoda ze seedovaného zdroje: stání a procházka v každé místnosti
  let random = 0, differ = 0, draws = 0;
  for (const name of index.records.filter((record) => /^room\d\d(idle|walk0)$/.test(record))) {
    const first = seeded(name, 1), again = seeded(name, 1), other = seeded(name, 2);
    counter.check(first.h === again.h && first.drawn === again.drawn, name+': táž hra s týmž semínkem dala jiný obraz');
    if (first.drawn > 0) {
      random++;
      draws += first.drawn;
      differ += first.h !== other.h ? 1 : 0;
    } else {
      counter.check(first.h === other.h, name+': hra bez náhody se semínkem mění');
    }
  }
  console.log('náhoda: '+random+' záznamů ji čte ('+draws+' čtení), v '+differ+' dá jiné semínko jiný obraz');
  counter.check(random >= 3 && differ >= 3, 'náhoda: záznamů s náhodou '+random+', s jiným obrazem '+differ);
  counter.check(mathRandom === 0, 'převod volal Math.random() '+mathRandom+'×');
  counter.section('náhoda ze seedovaného zdroje');
}
console.log(names.length+' záznamů, '+passes+' průchodů, konce '+JSON.stringify(ends)+', '+layers+' obrazů s vrstvou Wallyho');
counter.done();
