#!/usr/bin/env node
/**
 * Akceptace CPC-M2, sprity: kreslicí rutiny převodu proti originálu.
 *
 *   ./tools/cpc/tracesprites.py && ./tools/cpc/matchsprites.mjs
 *
 * `app/cpc/roomRenderer.js` nad pamětí z `data/cpc/*.json` proti záznamu
 * `build/cpc/sprites/sprites.json` (`tools/cpc/tracesprites.py`): každé
 * volání nad bufferem herní plochy a viditelnou videopamětí plnými vzorku
 * – celá videopaměť, každý bajt, který originál zapsal (buffer, seznamy,
 * operandy), a že převod nezměnil nic jiného:
 *
 * - `$6021` (20 předmětů), `$62A8`, `$603F` a `$628A` (20 fází Wallyho),
 *   `$58CE` (Wally oběma směry) do bufferu, po každém špinavé obdélníky na
 *   obrazovku `$6DC7` a mazání `$6D09`; tři sprity přes sebe
 * - `$63A7` do videopaměti
 * - `$5880` zrcadlení Wallyho, start `$3BF0`, `$31BD`
 * - fronty tisků `$5E90` / `$6DCD` a `$326C` / `$3285`, zpoždění `$3211`,
 *   mazání `$5ED3`
 *
 * `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, Counter, hidden, SCREEN, segmentLength } from './matchlib.mjs';

const counter = new Counter('matchsprites');
const record = json('build/cpc/sprites/sprites.json');
const pattern = (a) => (a*37+11+(a >> 8)) & 0xFF;
const call = (method, ...names) => (r, regs) => r[method](...names.map((name) => regs[name]));
const METHODS = {
  '6021': ['sprite6021', call('sprite6021', 'A')],
  '62A8': ['sprite62A8', call('sprite62A8', 'A')],
  '603F': ['sprite603F', call('sprite603F', 'A')],
  '628A': ['sprite628A', call('sprite628A', 'A')],
  '63A7': ['sprite63A7', call('sprite63A7', 'A')],
  '58CE': ['wally58CE', call('wally58CE')],
  '6DC7': ['pass6DC7', call('pass6DC7')],
  '6D09': ['erase6D09', call('erase6D09')],
  '5880': ['mirror5880', call('mirror5880')],
  '3BF0': ['start3BF0', call('start3BF0')],
  '31BD': ['rows31BD', call('rows31BD')],
  '5E90': ['table5E90', call('table5E90', 'HL', 'B', 'C')],
  '6DCD': ['prints6DCD', call('prints6DCD')],
  '326C': ['queue326C', call('queue326C', 'HL', 'D', 'E', 'C')],
  '3285': ['flush3285', call('flush3285')],
  '3211': ['delay3211', call('delay3211')],
  '5ED3': ['clear5ED3', call('clear5ED3')]
};
const base = newRenderer().memory;
for (let a = record.buffer[0]; a < 0x10000; a++) {
  if (a < SCREEN || !hidden(a-SCREEN)) { base[a] = pattern(a); }
}
const renderer = newRenderer();
const memory = renderer.memory;
const seen = {};
let group = '';

for (const item of record.cases) {
  const names = item.steps.map((step) => step.routine);
  const first = names[0] === '5880' && names[1] === '628A' ? '$5880 a $628A: Wally otočený'
    : (names.length > 3 && names[0] !== '326C' ? 'více spritů přes sebe' : '$'+names[0]+' '+METHODS[names[0]][0]);
  if (first !== group) {
    if (group) { counter.section(group); }
    group = first;
  }
  memory.set(base);
  for (const [address, value] of item.pokes) { memory[address] = value; }
  for (const step of item.steps) {
    const what = '$'+step.routine+' '+JSON.stringify(step.regs)+' '+JSON.stringify(item.pokes.slice(-6));
    const before = memory.slice();
    METHODS[step.routine][1](renderer, step.regs);
    const expected = before.slice(SCREEN);
    for (const [offset, value] of step.screen) { expected[offset] = value; }
    counter.screen(memory, expected, what);
    counter.effects(before, memory, step.writes, what);
    seen[step.routine] = (seen[step.routine] || 0)+1;
  }
}
counter.section(group);
Object.keys(METHODS).forEach((routine) => {
  counter.check(seen[routine] > 0, 'rutina $'+routine+' v záznamu chybí');
});
// sada spritů = tabulka ukazatelů, slovo na sprite
const count = (key) => segmentLength('data/cpc/sprites.json', key)/2;
counter.check(seen['6021'] >= count('objectSpriteSet')*12 && seen['603F'] >= count('wallySpriteSet')*12
              && seen['63A7'] >= (count('objectSpriteSet')+count('panelSpriteSet'))*24, 'záznam nemá všechny sprity z dat');
console.log('obdélníky $6DC7: '+seen['6DC7']+' volání, mazání $6D09: '+seen['6D09']+' volání');
counter.done();
