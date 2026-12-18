#!/usr/bin/env node
/**
 * Obrazovky originálu mimo hru složené **kódem, který jde do prohlížeče**,
 * proti videopaměti běžícího originálu, bajt po bajtu.
 *
 *   ./tools/mksnapshot.sh && ./tools/dumpscreen.py && ./tools/tracescreen.py && ./tools/traceprint.py && ./tools/matchscreen.mjs [--verbose]
 *
 * `app/zx/screenComposer.js` – převod tiskové rutiny `$A4E9` a kreslení
 * znaku `$A795` / `$A7F1` nad pamětí z `data/zx/screen.json` – složí:
 *
 * - **úvod** (`$F6A6`, `$F7AF`): všech 18 opakování, po každé půlce celá
 *   videopaměť proti `build/ref/title_a.scr` / `title_b.scr`
 *   (`tools/tracescreen.py`: zastávky originálu na `$F7D6` a `$F7ED`)
 * - **menu ovládání** (`$BBA5`, `$BAD1`): výchozí volba a po klávesách
 *   `1`, `2`, `3` proti `menu_*.scr`
 *
 * a k tomu:
 *
 * - **font**: 96 znaků, které skladatel položí na místo fontu ROM
 *   (svision), proti ROM 48K
 * - **čtení jen z dat**: totéž znovu nad pamětí, která má mimo úseky dat
 *   `$AA` místo nul – obrazovky musí vyjít stejně
 * - **zápisy jen do videopaměti**: po všem se paměť mimo `$4000`–`$5B00`,
 *   vektor `$6C01` a základ písma `$E15D` nesmí lišit
 * - **časy úvodu** v `app/zx/screenLayout.js` proti `build/ref/title.json`
 * - **tisková rutina sama** (`build/ref/print.json`, `tools/traceprint.py`):
 *   400 umělých proudů ze všech druhů řídicích kódů, které originál
 *   vytiskl obyčejně (`$A4E9`) i dvojitě (`$A612`) – registry na výstupu
 *   a každý bajt paměti, který rutina změnila; obrazovky úvodu a menu
 *   projdou jen část kódů, zbytek potřebují až místnosti
 *
 * Zkouška nástroje: `TWIP_COMPOSER=cesta/k/kopii.mjs` podstrčí kopii
 * skladatele se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { ScreenComposer } = await import(path.resolve(ROOT, process.env.TWIP_COMPOSER || 'app/zx/screenComposer.js'));
const { ScreenLayout } = await import(path.join(ROOT, 'app/zx/screenLayout.js'));

const verbose = process.argv.includes('--verbose');
const hex = (v, n = 2) => '$'+v.toString(16).toUpperCase().padStart(n, '0');

let checks = 0, diffs = 0, shown = 0;
function count(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (verbose && shown++ < 40) { console.log('  '+(typeof what === 'function' ? what() : what)); }
  }
  return ok;
}
function section(title, c0, d0) {
  console.log(`${title.padEnd(62)} ${String(checks-c0).padStart(7)} kontrol, ${diffs-d0} rozdílů`);
}
function where(offset) {
  if (offset >= 0x1800) {
    const cell = offset-0x1800;
    return `atribut řádek ${cell >> 5} sloupec ${cell & 31}`;
  }
  const row = ((offset >> 11) << 3) | ((offset >> 5) & 7);
  return `bitmapa řádek ${row} linka ${(offset >> 8) & 7} sloupec ${offset & 31}`;
}
const refs = {};
function ref(name) {
  if (!refs[name]) { refs[name] = fs.readFileSync(path.join(ROOT, 'build/ref', name+'.scr')); }
  return refs[name];
}
function compare(composer, name, label) {
  const want = ref(name), mine = composer.screen;
  for (let i = 0; i < 6912; i++) {
    count(mine[i] === want[i], () => `${label || name}: ${where(i)}  mám ${hex(mine[i])} originál ${hex(want[i])}`);
  }
}

/** every screen the two routines make, in the original's order */
function all(composer, data, each) {
  composer.titleF6A6();
  for (let round = 1; round <= data.title.iterations; round++) {
    composer.titlePhaseF7AF(0);
    each('title_a', `úvod, kolo ${round}, fáze A`);
    composer.titlePhaseF7AF(1);
    each('title_b', `úvod, kolo ${round}, fáze B`);
  }
  composer.sceneryBBA5();
  composer.itemsBAD1();
  each('menu_'+data.menu.default, 'menu, výchozí volba');
  data.menu.choices.forEach((choice) => {
    composer.itemsBAD1(choice.name);
    each('menu_'+choice.name, 'menu po klávese '+choice.key);
  });
}

function main() {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/zx/screen.json'), 'utf8'));
  const composer = new ScreenComposer(data);

  // --- the font laid in the ROM's place
  let c0 = checks, d0 = diffs;
  const rom = Buffer.from(execFileSync('python3', ['-c',
    'import sys; sys.path.insert(0, "'+HERE+'"); import twiplib as L; sys.stdout.write(L.rom48()[0x3D00:0x4000].hex())']).toString(), 'hex');
  for (let i = 0; i < rom.length; i++) {
    count(composer.memory[0x3D00+i] === rom[i], () => `font: znak ${hex(0x20+(i >> 3))} linka ${i & 7}`);
  }
  count(data.romFont.address >= 0x3D00 && data.romFont.end <= 0x4000, 'originál čte ROM mimo font');
  section('font svision na místě fontu ROM (96 znaků)', c0, d0);

  // --- the screens
  c0 = checks; d0 = diffs;
  const before = composer.memory.slice();
  let screens = 0;
  all(composer, data, (name, label) => { compare(composer, name, label); screens++; });
  count(composer.border === 0, 'okraj není černý');
  section(`obrazovky: ${screens} × 6912 B proti originálu`, c0, d0);

  // --- nothing written but the video memory
  c0 = checks; d0 = diffs;
  const mayChange = new Set([0x5B00, 0x6C01, 0x6C02, 0xE15D, 0xE15E].concat(data.menu.choices.map((c) => c.colour)));
  let changed = 0;
  for (let a = 0; a < 0x10000; a++) {
    if (a >= 0x4000 && a < 0x5B00) { continue; }
    if (composer.memory[a] !== before[a]) {
      changed++;
      count(mayChange.has(a), () => `zápis mimo videopaměť na ${hex(a, 4)}`);
    }
  }
  count(composer.memory[0x6C01] === (data.vectors.single & 0xFF) && composer.memory[0x6C02] === (data.vectors.single >> 8), 'vektor $6C00 nezůstal na $A795');
  count(composer.memory[0x5B00] === data.clear.attribute, '$5B00 nedostalo atribut mazání');
  section(`zápisy mimo videopaměť (${changed} bajtů, všechny známé)`, c0, d0);

  // --- nothing read but the data: the same over a memory poisoned outside them
  c0 = checks; d0 = diffs;
  const poisoned = new ScreenComposer(data);
  poisoned.memory.fill(0xAA);
  ScreenComposer.loadFont(poisoned.memory, ScreenComposer.romGlyph());
  ScreenComposer.load(poisoned.memory, data);
  all(poisoned, data, (name, label) => compare(poisoned, name, label+' (paměť mimo data $AA)'));
  section('čtení jen z dat: totéž nad pamětí s $AA mimo úseky', c0, d0);

  // --- the timing of the intro
  c0 = checks; d0 = diffs;
  const title = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/ref/title.json'), 'utf8'));
  const ms = (t) => t/(ScreenLayout.CLOCK/1000);
  const stops = title.stops;
  count(stops.length === 2*data.title.iterations && ScreenLayout.TITLE_ROUNDS === data.title.iterations, 'počet kol úvodu');
  count(Math.abs(ms(stops[0])-ScreenLayout.TITLE_FIRST_MS) <= 0.5, `první fáze po ${ms(stops[0]).toFixed(1)} ms`);
  for (let i = 0; i+1 < stops.length; i++) {
    const length = ms(stops[i+1]-stops[i]);
    count(Math.abs(length-ScreenLayout.TITLE_PHASE_MS[i & 1]) <= 1, () => `fáze ${i} trvá ${length.toFixed(1)} ms`);
  }
  const last = ms(title.end-stops[stops.length-1]);
  count(Math.abs(last-ScreenLayout.TITLE_LAST_MS) <= 0.5, `poslední fáze trvá ${last.toFixed(1)} ms`);
  section('časy úvodu (screenLayout.js) proti zastávkám originálu', c0, d0);

  // --- the print routine alone, on streams made up for it
  c0 = checks; d0 = diffs;
  const print = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/ref/print.json'), 'utf8'));
  const image = Uint8Array.from(Buffer.from(print.memory, 'base64'));
  const STACK = 0xFF23, OPERANDS = [0xA5EF, 0xA5F6];
  const kinds = new Set();
  print.cases.forEach((item, index) => {
    const one = new ScreenComposer(data);
    one.memory.set(image);
    item.pokes.forEach((poke) => { one.memory[poke[0]] = poke[1]; });
    const before = one.memory.slice();
    const label = `tisk ${index} (${item.double ? '$A612' : '$A4E9'}: ${item.kinds.join(' ')})`;
    let result;
    try {
      result = (item.double ? one.printA612 : one.printA4E9).call(one, item.regs.HL, item.regs.D, item.regs.E, item.regs.C);
    } catch (error) {
      count(false, `${label}: ${error.message}`);
      return;
    }
    ['hl', 'd', 'e', 'c'].forEach((name) => {
      count(result[name] === item.result[name], () => `${label}: registr ${name} mám ${hex(result[name])} originál ${hex(item.result[name])}`);
    });
    // everything the routine changed in the memory, and nothing else
    const want = new Map(item.changed);
    for (let a = 0x4000; a < STACK; a++) {
      if (OPERANDS.includes(a)) { continue; }
      const mine = one.memory[a];
      if (want.has(a)) {
        count(mine === want.get(a), () => `${label}: ${hex(a, 4)} mám ${hex(mine)} originál ${hex(want.get(a))}`);
      } else if (mine !== before[a]) {
        count(false, () => `${label}: ${hex(a, 4)} měním na ${hex(mine)}, originál nemění`);
      }
    }
    item.kinds.forEach((kind) => kinds.add(kind+(item.double ? '/16' : '/8')));
  });
  print.kinds.forEach((kind) => {
    count(kinds.has(kind+'/8') && kinds.has(kind+'/16'), `druh kódu ${kind} v případech chybí`);
  });
  section(`tisková rutina na ${print.cases.length} umělých proudech (${print.kinds.length} druhů kódů × 2 velikosti)`, c0, d0);

  console.log(`matchscreen: ${checks} kontrol, **${diffs} rozdílů**`);
  process.exit(diffs ? 1 : 0);
}

main();
