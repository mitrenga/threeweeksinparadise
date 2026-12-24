/**
 * Společné pro nástroje `match*` verze CPC od CPC-M2: převod rutin
 * originálu (`app/cpc/roomRenderer.js`, klasický skript workeru) nad pamětí
 * složenou z `data/cpc/*.json`, a porovnání s tím, co zaznamenal `trace*`.
 *
 * `TWIP_RENDERER` = jiný soubor převodu (zkouška nástroje záměrnou chybou).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));
const require = createRequire(import.meta.url);
export const loadClassicScript = require(path.join(ROOT, 'app/svision/tools/classicScript.cjs'));

export const RoomRenderer = loadClassicScript(
  path.resolve(ROOT, process.env.TWIP_RENDERER || 'app/cpc/roomRenderer.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
export const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
/** délka úseku datového souboru v bajtech (počty místností, předmětů a spritů data jinak nenesou) */
export const segmentLength = (file, key) => bytes(json(file).segments.find((segment) => segment.key === key).bytes).length;
export const hex = (v, n = 2) => '$'+v.toString(16).toUpperCase().padStart(n, '0');

export const DATA_FILES = ['data/cpc/rooms.json', 'data/cpc/sprites.json', 'data/cpc/panel.json'];
export const DATA = DATA_FILES.map(json);

/** ★ videopaměť `$C000`–`$FFFF`; z každých `$800` B je vidět `$600` */
export const SCREEN = 0xC000;
export const hidden = (offset) => (offset & 0x7FF) >= 0x600;
/** ★ buffer herní plochy */
export const BUFFER = [0xA000, 0xC000];
/** ★ zásobník nástroje `trace*` (`simlib.STACK`) – zásobník hry `$0038` */
export const STACK = [0x0006, 0x0038];
/**
 * ★ Kam si znakové rutiny ukládají SP (`$6153`, `$6D43`); převod zásobník
 * nemá.
 */
export const STACK_POINTER = [0x61A9, 0x61AA];

/**
 * Nový převod nad pamětí z dat: úseky tří souborů, stav v operandech
 * a proměnné pod programem. **Zbytek paměti je `$A5`, ne nula** – co převod
 * přečte a v datech to není, nebo co originál vynuloval a převod ne, se tak
 * projeví jako rozdíl (worker má zbytek nulový).
 * @returns {RoomRenderer}
 */
export function newRenderer() {
  const renderer = new RoomRenderer(new Uint8Array(0x10000).fill(process.env.TWIP_FILL ? Number(process.env.TWIP_FILL) : 0xA5));
  for (const file of DATA) { renderer.loadFile(file); }
  return renderer;
}

let GameLogic = null;
/** data hlavní smyčky (od CPC-M3) */
export const GAME_FILE = 'data/cpc/game.json';

/**
 * Nový převod hlavní smyčky (`app/cpc/gameLogic.js`, od CPC-M3) nad pamětí
 * z dat – čtyři soubory, zbytek `$A5`. `TWIP_LOGIC` = jiný soubor převodu.
 * @returns {GameLogic}
 */
export function newLogic() {
  if (!GameLogic) {
    // klasický skript workeru: `RoomRenderer` bere z globálu, jako po importScripts
    globalThis.RoomRenderer = RoomRenderer;
    GameLogic = loadClassicScript(path.resolve(ROOT, process.env.TWIP_LOGIC || 'app/cpc/gameLogic.js'));
    DATA.push(json(GAME_FILE));
  }
  const logic = new GameLogic(new Uint8Array(0x10000).fill(process.env.TWIP_FILL ? Number(process.env.TWIP_FILL) : 0xA5));
  for (const file of DATA) { logic.loadFile(file); }
  return logic;
}

let GameRules = null;

/**
 * Nový převod celé hry (`app/cpc/gameRules.js` nad `gameLogic.js`, od
 * CPC-M4) nad pamětí z dat, zbytek `$A5`. `TWIP_RULES` = jiný soubor převodu.
 * @returns {GameRules}
 */
export function newRules() {
  if (!GameRules) {
    newLogic();
    globalThis.GameLogic = GameLogic;
    GameRules = loadClassicScript(path.resolve(ROOT, process.env.TWIP_RULES || 'app/cpc/gameRules.js'));
  }
  const rules = new GameRules(new Uint8Array(0x10000).fill(process.env.TWIP_FILL ? Number(process.env.TWIP_FILL) : 0xA5));
  for (const file of DATA) { rules.loadFile(file); }
  return rules;
}

/** kde je bajt videopaměti na obraze */
export function where(offset) {
  const line = offset >> 11, at = offset & 0x7FF;
  return `řádek ${at >> 6} linka ${line} bajt ${at & 63}${hidden(offset) ? ' (skrytá část)' : ''}`;
}

export class Counter {
  constructor(name) {
    this.name = name;
    this.checks = 0;
    this.diffs = 0;
    this.shown = 0;
    this.mark = [0, 0];
  }

  check(ok, what) {
    this.checks++;
    if (!ok) {
      this.diffs++;
      // zkouška záměrnou chybou: první rozdíl stačí
      if (process.env.TWIP_FIRST) { console.log('  ROZDÍL (první): '+(typeof what === 'function' ? what() : what)); process.exit(1); }
      if (this.shown++ < (Number(process.env.TWIP_SHOWN) || 12)) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
    }
    return ok;
  }

  /** řádek souhrnu za kontroly od posledního volání */
  section(title) {
    console.log(`${title.padEnd(66)} ${String(this.checks-this.mark[0]).padStart(10)} kontrol, ${this.diffs-this.mark[1]} rozdílů`);
    this.mark = [this.checks, this.diffs];
  }

  /**
   * Viditelná videopaměť bajt po bajtu proti snímku originálu (16 KB);
   * skryté části (znakové sady) se nesmějí změnit proti `before`. Bez
   * `before` se porovná všech 16 KB (záznam nese i změny skrytých částí).
   */
  screen(memory, expected, what, before) {
    for (let i = 0; i < 0x4000; i++) {
      if (before && hidden(i)) {
        this.check(memory[SCREEN+i] === before[SCREEN+i],
                   () => what+': měním skrytou část videopaměti, '+where(i));
        continue;
      }
      this.check(memory[SCREEN+i] === expected[i],
                 () => what+': '+where(i)+' je '+hex(memory[SCREEN+i])+', originál '+hex(expected[i]));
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
   * Všechno, co originál zapsal pod videopamětí (proměnné, stav v programu,
   * operandy, buffer herní plochy): převod tam musí mít totéž – **a nic
   * dalšího změnit nesmí** (`before` = paměť před voláním). `skip` = adresy,
   * které převod nemá (uložený ukazatel zásobníku).
   */
  effects(before, memory, writes, what, skip = STACK_POINTER) {
    const want = new Map(writes);
    for (let address = 0; address < SCREEN; address++) {
      if (skip.includes(address) || (address >= STACK[0] && address < STACK[1])) { continue; }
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
