#!/usr/bin/env node
/**
 * Akceptace CPC-M1, obrazovky: úvodní obrazovka originálu složená **kódem,
 * který jde do prohlížeče**, proti videopaměti běžícího originálu, bajt po
 * bajtu.
 *
 *   ./tools/cpc/tracescreen.py && ./tools/cpc/dumpscreen.py && ./tools/cpc/traceprint.py && ./tools/cpc/matchscreen.mjs [--verbose]
 *
 * `app/cpc/screenComposer.js` – převod tiskové rutiny `$5F11` a kreslení
 * znaku `$6153` / `$2DD4` nad pamětí z `data/cpc/screen.json` – složí:
 *
 * - **kulisu** (`$305A`: mazání `$5ED3` a 17 proudů tabulky `$2EFE`) proti
 *   zastávce originálu na `$3071` – nad videopamětí, jak ji nechal zavaděč
 *   kazety (úvodní obrázek), i nad prázdnou
 * - **úvodní obrazovku** (`$2F86`: `PARADISE` 16 × 16 a tři řádky textu)
 *   proti zastávce na `$2FA2`
 *
 * a k tomu:
 *
 * - **obraz**: režim, 16 per, rámeček a registry CRTC v datech proti stroji
 * - **čtení jen z dat**: totéž znovu nad pamětí, která má mimo úseky dat
 *   `$AA` místo nul – obrazovky musí vyjít stejně
 * - **zápisy**: co skladatel změní mimo viditelnou videopaměť, musí být
 *   zápis originálu se stejnou hodnotou (ukazatele `$5ED3`, operandy,
 *   proměnné znaku 16 × 16); skryté části videopaměti se nemění
 * - **tisková rutina sama** (`build/cpc/screen/print.json`,
 *   `tools/cpc/traceprint.py`): 400 umělých proudů ze všech druhů řídicích
 *   kódů, které originál vytiskl obyčejně (`$5F11`) i dvojitě (`$600F`) –
 *   registry na výstupu a každý bajt paměti, který rutina změnila
 *
 * Zkouška nástroje: `TWIP_COMPOSER=cesta/k/kopii.js` podstrčí kopii
 * skladatele se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));
const { ScreenComposer } = await import(path.resolve(ROOT, process.env.TWIP_COMPOSER || 'app/cpc/screenComposer.js'));

const verbose = process.argv.includes('--verbose');
const hex = (v, n = 2) => '$'+v.toString(16).toUpperCase().padStart(n, '0');
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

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
  console.log(`${title.padEnd(64)} ${String(checks-c0).padStart(7)} kontrol, ${diffs-d0} rozdílů`);
}
const hidden = (offset) => (offset & 0x7FF) >= 0x600;
function where(offset) {
  const line = offset >> 11, at = offset & 0x7FF;
  return `řádek ${at >> 6} linka ${line} bajt ${at & 63}`;
}
/** the composer's video memory against a shot of the original: all 16 KB */
function compare(composer, shot, label) {
  const want = bytes(shot.video), mine = composer.video;
  for (let i = 0; i < 0x4000; i++) {
    count(mine[i] === want[i], () => `${label}: ${where(i)}${hidden(i) ? ' (skrytá část)' : ''}  mám ${hex(mine[i])} originál ${hex(want[i])}`);
  }
}

function main() {
  const data = json('data/cpc/screen.json');
  const ref = json('build/cpc/screen/screens.json');
  const title = data.title;

  // --- what the screen is shown with
  let c0 = checks, d0 = diffs;
  count(title.mode === ref.title.mode, 'režim');
  count(title.border === ref.title.border, 'rámeček');
  for (let pen = 0; pen < 16; pen++) {
    count(title.inks[pen] === ref.title.inks[pen], () => `pero ${pen}: data ${title.inks[pen]}, stroj ${ref.title.inks[pen]}`);
  }
  for (const key of ['columns', 'rows', 'hsync', 'vsync']) {
    count(title.crtc[key] === ref.title.crtc[key], () => `CRTC ${key}: data ${title.crtc[key]}, stroj ${ref.title.crtc[key]}`);
  }
  for (const name of ['start', 'scenery']) {
    count(JSON.stringify([ref[name].mode, ref[name].inks, ref[name].border, ref[name].crtc]) === JSON.stringify([ref.title.mode, ref.title.inks, ref.title.border, ref.title.crtc]), `${name}: obraz se od startu programu nemění`);
  }
  section('obraz: režim, pera, rámeček, CRTC proti stroji', c0, d0);

  // --- the screens, over the video memory the tape's loader left
  c0 = checks; d0 = diffs;
  const composer = new ScreenComposer(data);
  // the hidden parts of the start are the tape's; the composer has of them what the title reads
  const start = bytes(ref.start.video);
  for (let i = 0; i < 0x4000; i++) {
    if (hidden(i)) {
      const mine = composer.video[i];
      if (mine !== 0) { count(mine === start[i], () => `data: skrytá část ${where(i)} není z kazety`); }
    }
  }
  // lay the loader's picture under it: the visible part and the rest of the hidden one
  composer.video.set(start);
  const before = composer.memory.slice();
  composer.scenery305A();
  compare(composer, ref.scenery, 'kulisa');
  composer.texts2F86();
  compare(composer, ref.title, 'úvodní obrazovka');
  section('obrazovky nad obrázkem kazety: 2 × 16 384 B proti originálu', c0, d0);

  // --- the writes outside the visible video memory are the original's
  c0 = checks; d0 = diffs;
  const writes = new Map(ref.writes);
  let changed = 0;
  for (let a = 0x0038; a < 0x10000; a++) {
    if (a >= 0xC000 && !hidden(a-0xC000)) { continue; }
    if (composer.memory[a] !== before[a]) {
      changed++;
      count(writes.has(a) && writes.get(a) === composer.memory[a], () => `zápis na ${hex(a, 4)} = ${hex(composer.memory[a])}, originál ${writes.has(a) ? hex(writes.get(a)) : 'nepíše'}`);
    }
  }
  // and every write of the original the composer makes too — but the stack, the saved SP and the sound's variables
  for (const [a, value] of writes) {
    if (a < 0x0038 || a === 0x61A9 || a === 0x61AA) { continue; }
    count(composer.memory[a] === value, () => `originál píše ${hex(a, 4)} = ${hex(value)}, skladatel má ${hex(composer.memory[a])}`);
  }
  count(composer.word(ScreenComposer.VECTOR+1) === data.vectors.single, 'vektor $04E7 nezůstal na $6153');
  section(`zápisy mimo viditelnou videopaměť (${changed} změněných bajtů)`, c0, d0);

  // --- from nothing: the screen the application shows
  c0 = checks; d0 = diffs;
  const plain = new ScreenComposer(data);
  plain.title();
  const want = bytes(ref.title.video), mine = plain.screen;
  for (let i = 0; i < 0x4000; i++) {
    count(mine[i] === (hidden(i) ? 0 : want[i]), () => `úvod z prázdné paměti: ${where(i)}  mám ${hex(mine[i])} originál ${hex(want[i])}`);
  }
  const shownTitle = plain.shown();
  count(shownTitle.mode === ref.title.mode && shownTitle.border === ref.title.border && shownTitle.inks.join() === ref.title.inks.join(), 'shown(): režim, pera, rámeček');
  section('úvodní obrazovka z prázdné paměti, skryté části nulové', c0, d0);

  // --- nothing read but the data: the same over a memory poisoned outside them
  c0 = checks; d0 = diffs;
  const poisoned = new ScreenComposer(data);
  poisoned.memory.fill(0xAA);
  ScreenComposer.load(poisoned.memory, data);
  poisoned.scenery305A();
  const scenery = bytes(ref.scenery.video);
  for (let i = 0; i < 0x4000; i++) {
    if (!hidden(i)) { count(poisoned.video[i] === scenery[i], () => `kulisa (paměť mimo data $AA): ${where(i)}`); }
  }
  poisoned.texts2F86();
  for (let i = 0; i < 0x4000; i++) {
    if (!hidden(i)) { count(poisoned.video[i] === want[i], () => `úvod (paměť mimo data $AA): ${where(i)}`); }
  }
  section('čtení jen z dat: totéž nad pamětí s $AA mimo úseky', c0, d0);

  // --- the print routine alone, on streams made up for it
  c0 = checks; d0 = diffs;
  const print = json('build/cpc/screen/print.json');
  const image = bytes(print.memory);
  const SKIP = new Set([0x61A9, 0x61AA]);
  const kinds = new Set();
  print.cases.forEach((item, index) => {
    const one = new ScreenComposer(data);
    one.memory.set(image);
    item.pokes.forEach((poke) => { one.memory[poke[0]] = poke[1]; });
    const old = one.memory.slice();
    const label = `tisk ${index} (${item.double ? '$600F' : '$5F11'}: ${item.kinds.join(' ')})`;
    let result;
    try {
      result = (item.double ? one.print600F : one.print5F11).call(one, item.regs.HL, item.regs.D, item.regs.E, item.regs.C);
    } catch (error) {
      count(false, `${label}: ${error.message}`);
      return;
    }
    ['hl', 'd', 'e', 'c'].forEach((name) => {
      count(result[name] === item.result[name], () => `${label}: registr ${name} mám ${hex(result[name])} originál ${hex(item.result[name])}`);
    });
    // everything the routine changed in the memory, and nothing else
    const wanted = new Map(item.changed);
    for (let a = 0x0038; a < 0x10000; a++) {
      if (SKIP.has(a)) { continue; }
      const got = one.memory[a];
      if (wanted.has(a)) {
        count(got === wanted.get(a), () => `${label}: ${hex(a, 4)} mám ${hex(got)} originál ${hex(wanted.get(a))}`);
      } else if (got !== old[a]) {
        count(false, () => `${label}: ${hex(a, 4)} měním na ${hex(got)}, originál nemění`);
      }
    }
    item.kinds.forEach((kind) => kinds.add(kind+(item.double ? '/16' : '/8')));
  });
  print.kinds.forEach((kind) => {
    count(kinds.has(kind+'/8') && kinds.has(kind+'/16'), `druh kódu ${kind} v případech chybí`);
  });
  section(`tisková rutina na ${print.cases.length} umělých proudech (${print.kinds.length} druhů kódů × 2 velikosti)`, c0, d0);

  console.log(`matchscreen (CPC): ${checks} kontrol, **${diffs} rozdílů**`);
  process.exit(diffs ? 1 : 0);
}

main();
