#!/usr/bin/env node
/**
 * Akceptace M2, panel: panel převodem proti originálu.
 *
 *   ./tools/tracepanel.py && ./tools/matchpanel.mjs
 *
 * `app/zx/roomRenderer.js` nad pamětí z `data/zx/*.json` proti záznamu
 * `build/panel/panel.json` (`tools/tracepanel.py`):
 *
 * - **panel po startu hry** (`$A4C9`, `$C579`, `$C2F9`): celá videopaměť,
 *   každý bajt, který originál zapsal, a že převod nezměnil nic jiného
 * - **nesené předměty** (`$D42D`): všech 441 dvojic z 20 předmětů a ničeho,
 *   jména s podmínkou (`$FC`) i s příznakem, a volání bez příznaku `$F6E1`
 *
 * `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter, segmentLength } from './matchlib.mjs';

const counter = new Counter('matchpanel');
const record = json('build/panel/panel.json');

function started() {
  const renderer = newRenderer();
  renderer.clearA4C9();
  renderer.startC579();
  renderer.panelC2F9();
  return renderer;
}

const first = newRenderer();
const fresh = first.memory.slice();
first.clearA4C9();
first.startC579();
first.panelC2F9();
counter.screen(first.memory, bytes(record.start.screen), 'panel po startu');
counter.effects(fresh, first.memory, record.start.writes, 'panel po startu');
counter.section('panel po startu hry');

const base = started().memory.slice();
const renderer = newRenderer();
const memory = renderer.memory;
const pairs = new Set();
for (const item of record.cases) {
  const what = 'nesené předměty '+JSON.stringify(item.pokes);
  memory.set(base);
  // ★ registr C po panelu: `$D436` jím začíná tisk
  renderer.c = 0;
  for (const [address, value] of item.pokes) { memory[address] = value; }
  const before = memory.slice();
  renderer.pocketsD42D();
  counter.screen(memory, bytes(item.screen), what);
  counter.effects(before, memory, item.writes, what);
  pairs.add(item.pokes[0][1]+','+item.pokes[1][1]);
}
// předmět = tři bajty tabulky bod, řádek, místnost
const objects = segmentLength('data/zx/rooms.json', 'objectPlaces')/3;
counter.check(pairs.size === (objects+1)*(objects+1), 'záznam nemá všechny dvojice předmětů');
counter.section(`nesené předměty: ${record.cases.length} případů, ${pairs.size} dvojic`);
counter.done();
