#!/usr/bin/env node
/**
 * Akceptace CPC-M2, panel: panel převodem proti originálu.
 *
 *   ./tools/cpc/tracepanel.py && ./tools/cpc/matchpanel.mjs
 *
 * `app/cpc/roomRenderer.js` nad pamětí z `data/cpc/*.json` proti záznamu
 * `build/cpc/panel/panel.json` (`tools/cpc/tracepanel.py`):
 *
 * - **panel po startu hry** (`$5ED3`, `$3BF0`, `$393A`): celá videopaměť,
 *   každý bajt, který originál zapsal, a že převod nezměnil nic jiného
 * - **nesené předměty** (`$4AB6`): všech 441 dvojic z 20 předmětů a ničeho,
 *   jména s podmínkou (`$FC`) i s příznakem, a volání bez příznaku `$0076`
 *
 * `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter } from './matchlib.mjs';

const counter = new Counter('matchpanel');
const record = json('build/cpc/panel/panel.json');

function started() {
  const renderer = newRenderer();
  renderer.clear5ED3();
  renderer.start3BF0();
  renderer.panel393A();
  return renderer;
}

const first = newRenderer();
const fresh = first.memory.slice();
first.clear5ED3();
first.start3BF0();
first.panel393A();
counter.screen(first.memory, bytes(record.start.screen), 'panel po startu', fresh);
counter.effects(fresh, first.memory, record.start.writes, 'panel po startu');
counter.section('panel po startu hry');

const base = started().memory.slice();
const renderer = newRenderer();
const memory = renderer.memory;
const pairs = new Set();
for (const item of record.cases) {
  const what = 'nesené předměty '+JSON.stringify(item.pokes);
  memory.set(base);
  for (const [address, value] of item.pokes) { memory[address] = value; }
  const before = memory.slice();
  renderer.pockets4AB6(item.pen);
  counter.screen(memory, bytes(item.screen), what, before);
  counter.effects(before, memory, item.writes, what);
  pairs.add(item.pokes[0][1]+','+item.pokes[1][1]);
}
// ★ 20 předmětů (tabulka jmen `$5987`, tools/cpc/tracepanel.py `OBJECTS`)
const objects = 20;
counter.check(pairs.size === (objects+1)*(objects+1), 'záznam nemá všechny dvojice předmětů');
counter.section(`nesené předměty: ${record.cases.length} případů, ${pairs.size} dvojic`);
counter.done();
