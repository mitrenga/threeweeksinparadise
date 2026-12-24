#!/usr/bin/env node
/**
 * Akceptace M2, sprity: kreslicí rutiny převodu proti originálu.
 *
 *   ./tools/tracesprites.py && ./tools/matchsprites.mjs
 *
 * `app/zx/roomRenderer.js` nad pamětí z `data/zx/*.json` proti záznamu
 * `build/sprites/sprites.json` (`tools/tracesprites.py`): každé volání nad
 * bufferem obrazu, buffery atributů a videopamětí plnými vzorku – celá
 * videopaměť, každý bajt, který originál zapsal, a že převod nezměnil nic
 * jiného:
 *
 * - `$E3FD` (24 předmětů), `$E1D3`, `$E25B`, `$E34E`, `$E269` (18 fází
 *   Wallyho) do bufferu, v osmi posunech a na okrajích, po každém mazání
 *   `$E17E`; tři sprity přes sebe
 * - `$A624` do videopaměti
 * - `$E0FE` zrcadlení Wallyho, `$C217` jeho barva, `$A451` barvy předmětu,
 *   `$E500` obraz předmětu
 *
 * `TWIP_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, Counter, hex, segmentLength } from './matchlib.mjs';

const counter = new Counter('matchsprites');
const record = json('build/sprites/sprites.json');
const pattern = (a) => (a*37+11+(a >> 8)) & 0xFF;
const METHODS = {
  'E3FD': 'spriteE3FD', 'E1D3': 'spriteE1D3', 'E25B': 'spriteE25B', 'E34E': 'spriteE34E',
  'E269': 'wallyE269', 'A624': 'spriteA624', 'E17E': 'eraseE17E', 'E0FE': 'mirrorE0FE',
  'C217': 'wallyColourC217', 'A451': 'colourA451', 'E500': 'pictureE500'
};
const base = newRenderer().memory;
for (const [lo, hi] of record.fills) {
  for (let a = lo; a < hi; a++) { base[a] = pattern(a); }
}
const renderer = newRenderer();
const memory = renderer.memory;
const seen = {};
let group = '';

for (const item of record.cases) {
  const first = item.steps.length > 2 ? 'více spritů přes sebe' : '$'+item.steps[0].routine+' '+METHODS[item.steps[0].routine];
  if (first !== group) {
    if (group) { counter.section(group); }
    group = first;
  }
  memory.set(base);
  for (const [address, value] of item.pokes) { memory[address] = value; }
  for (const step of item.steps) {
    const what = '$'+step.routine+(step.a === null ? '' : ' A='+step.a)+' '+JSON.stringify(item.pokes.slice(-6));
    const before = memory.slice();
    renderer[METHODS[step.routine]](step.a);
    const expected = before.slice(0x4000, 0x5B00);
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
// sprite předmětu má 64 B, fáze Wallyho 192 B
const objects = segmentLength('data/zx/sprites.json', 'objectSprites')/64, wally = segmentLength('data/zx/sprites.json', 'wallySprites')/192;
counter.check(seen['E3FD'] >= objects*16 && seen['E269'] >= wally*8, 'záznam nemá všechny sprity z dat');
console.log('mazání $E17E: '+seen['E17E']+' volání');
counter.done();
