#!/usr/bin/env node
/**
 * Akceptace CPC-M4: celá hra převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/cpc/tracerules.py && ./tools/cpc/dumpgame.py && ./tools/cpc/matchrules.mjs [záznam …]
 *
 * `app/cpc/gameRules.js` (nad `gameLogic.js`) nad pamětí z `data/cpc/*.json`
 * (zbytek `$A5`) přehrává záznamy `build/cpc/rules/*.json` – **originál bez
 * záplat kódu** v simulátoru, i s rutinami místností
 * (`tools/cpc/tracerules.py`): skriptované partie až do obrazovek konce.
 *
 * - **start**: celá videopaměť, každý bajt, který originál do příchodu na
 *   `$3087` zapsal, a že převod nezměnil nic jiného
 * - **každý průchod**: události v pořadí – obraz (`$6DC7`) s otiskem
 *   viditelné videopaměti, zápisy do zvukového čipu, **náhoda** (hodnotu
 *   registru R převodu dodá záznam), zpoždění `$6233` (šum zařízení,
 *   znělka) s počtem otáček, zpoždění `$32D7` s počtem otáček a otiskem
 *   videopaměti (kroky závěrečné sekvence), čekání na klávesu na obrazovce
 *   konce s otiskem videopaměti – a potom **celá paměť `$0000`–`$FFFF`**
 *   (mimo zásobník hry) bajt po bajtu
 * - **konec**: `gameOver` (`$3035`), `solved` (`$32F2`) nebo `menu`
 *   (`$305A`) ve stejném průchodu
 *
 * `TWIP_RULES` / `TWIP_LOGIC` / `TWIP_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, json, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const counter = new Counter('matchrules');
const file = 'build/cpc/rules/index.json';
const index = fs.existsSync(path.join(ROOT, file)) ? json(file) : {records: [], passes: 0};
const args = process.argv.slice(2);
const names = args.length ? args : index.records;

const { passes, ends, frames, writes, random } = matchRecords('build/cpc/rules', names, counter);
counter.check(args.length > 0 || passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů, '+frames+' obrazů, '+writes+' zápisů do zvukového čipu, '+random+' čtení náhody, konce '+JSON.stringify(ends)+'; pokrytí kódu CPC-M4 originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
