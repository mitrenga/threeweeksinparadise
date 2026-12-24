/**
 * Společné pro nástroje `match*` od M2: převod rutin originálu
 * (`app/zx/roomRenderer.js`, klasický skript workeru) nad pamětí složenou
 * z `data/zx/*.json`, a porovnání s tím, co zaznamenal `trace*`.
 *
 * `TWIP_RENDERER` = jiný soubor převodu (zkouška nástroje záměrnou chybou).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const require = createRequire(import.meta.url);
export const loadClassicScript = require(path.join(ROOT, 'app/svision/tools/classicScript.cjs'));
const { ScreenComposer } = await import(path.join(ROOT, 'app/zx/screenComposer.js'));

export const RoomRenderer = loadClassicScript(
  path.resolve(ROOT, process.env.TWIP_RENDERER || 'app/zx/roomRenderer.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
export const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
/** délka úseku datového souboru v bajtech (počty místností, předmětů a spritů data jinak nenesou) */
export const segmentLength = (file, key) => bytes(json(file).segments.find((segment) => segment.key === key).bytes).length;
export const hex = (v, n = 2) => '$'+v.toString(16).toUpperCase().padStart(n, '0');

export const DATA_FILES = ['data/zx/rooms.json', 'data/zx/sprites.json', 'data/zx/panel.json'];
export const DATA = DATA_FILES.map(json);

/**
 * Font ROM, jak ho dostane worker: 768 bajtů ze svision (`matchscreen` ho
 * drží proti ROM).
 */
export function romFont() {
  const glyph = ScreenComposer.romGlyph();
  const font = new Uint8Array(768);
  for (let code = 0x20; code < 0x80; code++) { font.set(glyph(code), (code-0x20)*8); }
  return font;
}
const FONT = romFont();

let GameLogic = null;
let GAME = null;

/**
 * Nový převod hlavní smyčky (`app/zx/gameLogic.js`, M3) nad pamětí z dat
 * včetně `data/zx/game.json`, zbytek `$A5`. `TWIP_LOGIC` = kopie se
 * záměrnou chybou.
 * @returns {GameLogic}
 */
export function newLogic() {
  if (!GameLogic) {
    // klasický skript čeká RoomRenderer jako globální jméno (ve workeru ho
    // tam dá importScripts)
    globalThis.RoomRenderer = RoomRenderer;
    GameLogic = loadClassicScript(path.resolve(ROOT, process.env.TWIP_LOGIC || 'app/zx/gameLogic.js'));
    GAME = json('data/zx/game.json');
  }
  const logic = new GameLogic(new Uint8Array(0x10000).fill(0xA5));
  logic.loadFont(FONT);
  for (const file of DATA.concat([GAME])) { logic.loadFile(file); }
  return logic;
}

let GameRules = null;

/**
 * Nový převod celé hry (`app/zx/gameRules.js`, M4) nad pamětí z dat,
 * zbytek `$A5`. `TWIP_RULES` = kopie se záměrnou chybou.
 * @returns {GameRules}
 */
export function newRules() {
  if (!GameRules) {
    newLogic();
    globalThis.GameLogic = GameLogic;
    GameRules = loadClassicScript(path.resolve(ROOT, process.env.TWIP_RULES || 'app/zx/gameRules.js'));
  }
  const rules = new GameRules(new Uint8Array(0x10000).fill(0xA5));
  rules.loadFont(FONT);
  for (const file of DATA.concat([GAME])) { rules.loadFile(file); }
  return rules;
}

/**
 * Nový převod nad pamětí z dat: úseky tří souborů, stav v operandech
 * a font. **Zbytek paměti je `$A5`, ne nula** – co převod přečte a v datech
 * to není, nebo co originál vynuloval a převod ne, se tak projeví jako
 * rozdíl (worker má zbytek nulový).
 * @returns {RoomRenderer}
 */
export function newRenderer() {
  const renderer = new RoomRenderer(new Uint8Array(0x10000).fill(0xA5));
  renderer.loadFont(FONT);
  for (const file of DATA) { renderer.loadFile(file); }
  return renderer;
}

/**
 * ★ Kam si rutiny originálu ukládají SP (`$A624`, `$D50F`, `$E1D3`,
 * `$E3FD`); převod zásobník nemá.
 */
export const STACK_POINTER = [0xB94D, 0xB94E, 0xD525, 0xD526, 0xE23D, 0xE23E, 0xE48B, 0xE48C,
  // ★ `$FA` tiskové rutiny si konec bloku ukládá do operandů dvou `CP n`;
  // převod je drží v proměnných (M1, `tools/traceprint.py`)
  0xA5EF, 0xA5F6];
/** ★ zásobník nástroje `trace*` (`simlib.GAME_STACK`) */
export const STACK = 0xFFCE;

export class Counter {
  constructor(name) {
    this.name = name;
    this.checks = 0;
    this.diffs = 0;
    this.shown = 0;
    this.sections = [];
    this.mark = [0, 0];
  }

  check(ok, what) {
    this.checks++;
    if (!ok) {
      this.diffs++;
      if (this.shown++ < (Number(process.env.TWIP_SHOWN) || 12)) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
    }
    return ok;
  }

  /** řádek souhrnu za kontroly od posledního volání */
  section(title) {
    console.log(`${title.padEnd(66)} ${String(this.checks-this.mark[0]).padStart(10)} kontrol, ${this.diffs-this.mark[1]} rozdílů`);
    this.mark = [this.checks, this.diffs];
  }

  /** celá videopaměť bajt po bajtu */
  screen(memory, expected, what) {
    for (let i = 0; i < 6912; i++) {
      this.check(memory[0x4000+i] === expected[i],
                 () => what+': '+hex(0x4000+i, 4)+' je '+hex(memory[0x4000+i])+', originál '+hex(expected[i]));
    }
  }

  /** úsek paměti proti záznamu */
  block(memory, address, expected, what) {
    for (let i = 0; i < expected.length; i++) {
      this.check(memory[address+i] === expected[i],
                 () => what+': '+hex(address+i, 4)+' je '+hex(memory[address+i])+', originál '+hex(expected[i]));
    }
  }

  /**
   * Všechno, co originál zapsal mimo videopaměť: převod tam musí mít totéž –
   * **a nic dalšího změnit nesmí** (`before` = paměť před voláním). `skip`
   * = adresy, které převod nemá (uložený ukazatel zásobníku).
   */
  effects(before, memory, writes, what, skip = STACK_POINTER) {
    const want = new Map(writes);
    for (let address = 0x5B00; address < STACK; address++) {
      if (skip.includes(address)) { continue; }
      const mine = memory[address];
      if (want.has(address)) {
        this.check(mine === want.get(address),
                   () => what+': ('+hex(address, 4)+') je '+hex(mine)+', originál '+hex(want.get(address)));
      } else if (mine !== before[address]) {
        this.check(false, () => what+': ('+hex(address, 4)+') měním na '+hex(mine)+', originál nemění');
      }
    }
  }

  done() {
    console.log(this.name+': '+this.checks+' kontrol, **'+this.diffs+' rozdílů**');
    process.exit(this.diffs ? 1 : 0);
  }
}
