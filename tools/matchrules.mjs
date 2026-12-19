#!/usr/bin/env node
/**
 * Akceptace M4: celá hra převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/tracerules.py && ./tools/dumpgame.py && ./tools/matchrules.mjs [záznam …]
 *
 * `app/zx/gameRules.js` (nad `gameLogic.js`) nad pamětí z `data/zx/*.json`
 * (zbytek `$A5`) přehrává záznamy `build/rules/*.json` – **originál bez
 * záplat kódu** v simulátoru, i s rutinami místností (`tools/tracerules.py`):
 * nahrávka RZX celé hry do 100 % a skriptované partie.
 *
 * - **start**: celá videopaměť, každý bajt, který originál do příchodu na
 *   `$BBBA` zapsal, a že převod nezměnil nic jiného; panel pod prázdnou
 *   plochou a čtyři kroky stírání s otiskem videopaměti, náhoda při stavbě
 *   první místnosti
 * - **každý průchod**: události v pořadí – obraz (`$D50F`) a kroky stírání
 *   s otiskem videopaměti, zvuky, **náhoda** (hodnotu registru R převodu
 *   dodá záznam), zpoždění `$BC35` s počtem otáček a otiskem videopaměti
 *   (kroky závěrečné sekvence), čekání na klávesu na obrazovce konce –
 *   a potom **celá paměť `$4000`–`$FFCD`** bajt po bajtu
 * - **ovládání** tak, jak ho originál v průchodu po sobě četl (`reads`):
 *   převod musí každé přečíst stejněkrát
 * - **konec**: `gameOver` (`$BB90`), `solved` (`$BC6E`) nebo `menu`
 *   (`$BBA5`) ve stejném průchodu
 * - **vrstva Wallyho** jako `matchphysics.mjs`: dvě dvojčata průchodu
 *
 * `TWIP_RULES` / `TWIP_LOGIC` / `TWIP_RENDERER` = kopie převodu se záměrnou
 * chybou; `TWIP_LAYER=0` vynechá dvojčata (třikrát rychlejší).
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, json, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const counter = new Counter('matchrules');
const index = fs.existsSync(path.join(ROOT, 'build/rules/index.json')) ? json('build/rules/index.json') : {records: [], passes: 0};
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;

const { passes, ends, layers, spriteLayers } = matchRecords('build/rules', names, counter);
counter.check(process.argv.length > 2 || passes === index.passes,
              'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů, konce '+JSON.stringify(ends)+', '+layers+' obrazů s vrstvou Wallyho, '+spriteLayers+' vrstev spritů; pokrytí kódu M4 originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
