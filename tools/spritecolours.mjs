/**
 * Vlastní barvy spritů pro `COLOURS: NO CLASH` (`GameLogic.SPRITE_COLOURS`
 * v `app/zx/gameLogic.js`): originál zvířatům a zařízením barvu nedává,
 * berou inkoust buněk, přes které jdou. Nástroj přehraje záznamy
 * `build/rules` a `build/entities` nad převodem a každému spritu (sada
 * `($E409)` a číslo) spočítá, v jaké barvě je v obrazech originálu nejčastěji
 * – tu vypíše jako tabulku k vložení. Tabulka je pravidlo remaku a smí se
 * upravit ručně.
 *
 *   node tools/spritecolours.mjs            # tabulka
 *   node tools/spritecolours.mjs --stats    # i rozložení barev a místnosti
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules } from './matchlib.mjs';
import { inputs } from './ruleslib.mjs';

const STATS = process.argv.includes('--stats');
const seen = {};

for (const dir of ['build/rules', 'build/entities']) {
  const names = fs.readdirSync(path.join(ROOT, dir)).filter((name) => name.endsWith('.json') && name !== 'index.json');
  for (const file of names) {
    const record = JSON.parse(fs.readFileSync(path.join(ROOT, dir, file), 'utf8'));
    if (!record.passes) { continue; }
    const logic = newRules();
    const memory = logic.memory;
    let source = inputs(record.start.events || [], {}, []);
    logic.onRandom = () => source.random();
    for (const [address, value] of record.entry || []) { memory[address] = value; }
    logic.onShow = () => {
      logic.spritesShown();
      for (const layer of logic.layers) {
        if (layer.wally || layer.pens || layer.cellsPen === null || layer.cellsPen === undefined) { continue; }
        const key = layer.set.toString(16).toUpperCase()+':'+layer.number;
        const item = seen[key] || (seen[key] = {colours: {}, rooms: new Set()});
        item.colours[layer.cellsPen] = (item.colours[layer.cellsPen] || 0)+1;
        item.rooms.add(memory[0xF6CD]);
      }
    };
    try {
      logic.gameBCCF(() => {
        memory[0xF6CD] = record.room;
        for (const [address, value] of record.pokes) { memory[address] = value; }
        if (record.x !== null) { memory[0xF6AB] = record.x; }
        if (record.y !== null) { memory[0xF6AC] = record.y; }
      });
      for (const pass of record.passes) {
        for (const [address, value] of pass.pokes || []) { memory[address] = value; }
        source = inputs(pass.events, pass.reads || {}, []);
        logic.controls = source.controls;
        logic.passBBBA();
        if (logic.ended) { break; }
      }
    } catch (error) {
      console.error(dir+'/'+file+': '+error.message);
    }
  }
}

const hex = (value) => '0x'+value.toString(16).toUpperCase().padStart(2, '0');
const lines = [];
for (const key of Object.keys(seen).sort((a, b) => parseInt(a, 16)-parseInt(b, 16) || a.split(':')[1]-b.split(':')[1])) {
  const item = seen[key];
  // černý inkoust není barva spritu, pokud je v obrazech i jinak
  const order = Object.keys(item.colours).map(Number).sort((a, b) => item.colours[b]-item.colours[a]);
  const best = order.find((colour) => (colour & 0x07) !== 0) ?? order[0];
  let line = "  '"+key+"': "+hex(best)+',';
  if (STATS) {
    line += '  // místnosti '+[...item.rooms].sort((a, b) => a-b).join(' ')+'; '+order.map((colour) => hex(colour)+' '+item.colours[colour]+'×').join(', ');
  }
  lines.push(line);
}
console.log(lines.join('\n'));
