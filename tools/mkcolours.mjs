#!/usr/bin/env node
/**
 * `data/zx/colours.json` – barvy spritů po bodech pro `COLOURS: NO CLASH`
 * verze ZX (Wally), ve formátu editoru spritů svision (`/spriteEditor`,
 * R-068): paleta znak → barva a obrazy jako řádky znaků. Soubor upravuje
 * editor; tenhle nástroj hlídá, že **tvar je originál**:
 *
 *   ./tools/mkcolours.mjs            # zkontroluje a soubor srovná s originálem
 *   ./tools/mkcolours.mjs --check    # jen zkontroluje, nic nepíše
 *
 * Bod kresby originálu, který v souboru barvu nemá, dostane barvu těla
 * (`y`); bod, který v kresbě není, je mezera. Barvy, které v souboru jsou,
 * zůstávají. Když soubor není, vznikne celý v barvě těla. Obrazy jsou tak,
 * jak je má kazeta – Wally hledí vpravo; hra je zrcadlí podle `$B932`.
 *
 * Paleta je pevná (15 barev ZX Spectra) a znaky jsou klíče tabulky
 * `GameLogic.COLOUR_PENS`; barvy v ní jsou jen pro editor.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newLogic } from './matchlib.mjs';

const FILE = path.join(ROOT, 'data/zx/colours.json');
const CHECK = process.argv.includes('--check');
const BODY = 'y';
export const COLORS = {
  ' ': false, 'y': '#dcb533', 'Y': '#ffe15a', 'w': '#b8b8b8', 'W': '#ffffff', 'r': '#b6391e', 'R': '#fc3b34',
  'm': '#b442b4', 'M': '#fb6ee9', 'g': '#41a329', 'G': '#53d734', 'c': '#4cb7a7', 'C': '#4ddcfc',
  'b': '#1435b2', 'B': '#1e48f7', 'k': '#000000'
};
// ★ Wally: 18 obrazů po 192 bajtech (6 na linku: 3 maska, 3 kresba)
// ★ první obraz hra při startu přepíše posledním (`$BD08`: kopie z `$F3DC`
// = obraz 17) – kresbu, kterou má kazeta na místě prvního, hra neukáže
const WALLY = {address: 0xE71C, first: 17, frames: 18, width: 24, height: 32};

const memory = newLogic().memory;
const GameLogic = newLogic().constructor;
let wrong = 0;
const problem = (text) => { wrong++; console.log('  '+text); };

for (const ch of Object.keys(COLORS)) {
  if (ch !== ' ' && GameLogic.COLOUR_PENS[ch] === undefined) { problem(`znak palety '${ch}' není v GameLogic.COLOUR_PENS`); }
}
const old = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
const oldFrames = old && old.sprites && old.sprites.wally && old.sprites.wally.clips.right.sprites || [];
if (old && JSON.stringify(old.colors) !== JSON.stringify(COLORS)) { problem('paleta souboru není paleta nástroje'); }

const frames = [];
let points = 0, kept = 0;
for (let f = 0; f < WALLY.frames; f++) {
  const rows = [];
  for (let y = 0; y < WALLY.height; y++) {
    const a = WALLY.address+(f === 0 ? WALLY.first : f)*192+y*6;
    const bits = (memory[a+3] << 16) | (memory[a+4] << 8) | memory[a+5];
    let row = '';
    for (let x = 0; x < WALLY.width; x++) {
      const was = ((oldFrames[f] || [])[y] || '')[x] || ' ';
      if ((bits >> (23-x)) & 1) {
        points++;
        if (was !== ' ' && COLORS[was] !== undefined) { kept++; row += was; }
        else {
          if (old) { problem(`obraz ${f}, linka ${y}, bod ${x}: bod kresby bez barvy`); }
          row += BODY;
        }
      } else {
        if (was !== ' ') { problem(`obraz ${f}, linka ${y}, bod ${x}: barva mimo kresbu`); }
        row += ' ';
      }
    }
    rows.push(row);
  }
  frames.push(rows);
}
const data = {
  colors: COLORS,
  sprites: {wally: {width: WALLY.width, height: WALLY.height, colourOnly: true,
                    timelines: old && old.sprites.wally.timelines || {all: [{duration: 2000, clip: 'right'}]},
                    clips: {right: {type: 'sprite', sprites: frames}}}}
};
// stejný zápis jako PHP (JSON_PRETTY_PRINT), ať editor nedělá rozdíly v gitu
const text = JSON.stringify(data, null, 4)+'\n';
if (!CHECK && (!old || wrong > 0 || fs.readFileSync(FILE, 'utf8') !== text)) {
  fs.writeFileSync(FILE, text);
  console.log('zapsáno '+path.relative(ROOT, FILE));
}
console.log(`mkcolours: ${WALLY.frames} obrazů, ${points} bodů kresby (${kept} s barvou ze souboru), ${wrong} rozdílů`);
process.exit(CHECK && wrong > 0 ? 1 : 0);
