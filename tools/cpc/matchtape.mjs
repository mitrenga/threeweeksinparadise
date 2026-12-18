#!/usr/bin/env node
/**
 * Akceptace CPC-M1, LOAD TAPE: převod zavaděče originálu proti originálu.
 *
 *   ./tools/cpc/traceloading.py && ./tools/cpc/mktape.py && ./tools/cpc/matchtape.mjs
 *
 * `app/cpc/turboLoader.js` dostane tytéž pulzy pásky jako čtecí rutina
 * zavaděče originálu `$A034` v simulátoru (`build/cpc/loading/*.json`)
 * a musí udělat totéž:
 *
 * - zapnutí motoru: mikrosekunda od vstupu
 * - okamžiky fází (pilot `$A06A`, konec pilotu `$A079`, data `$A08B`, součet
 *   `$A0E1`, chyba `$A0FC`) a návrat (nebo smyčka `$A0FF`)
 * - **každý uložený bajt** a mikrosekunda, kdy ho zavaděč ukládá
 * - výsledek součtu, registr B na konci
 * - oba bloky kazety celé (16 385 a 40 705 bajtů) a chybové případy:
 *   obrácený bit (součet), chybějící hrany (přetečení B), krátký pulz
 *   v pilotu, hrany hustší než obrátka smyčky, umělá páska kolem prahů
 *
 * a čísla v `data/cpc/tape.json` (`loader`, `program`, `tape`) proti záznamu:
 * operandy zavaděče pro oba bloky, tvar pásky (pilot, synchronizace, šířky
 * bitů, počty) a časy.
 *
 * **Obrázek** (`data/cpc/loading.json`): bajty prvního bloku, jak je zavaděč
 * uložil, a obraz stroje během bloku – videopaměť po obrazovkách firmwaru
 * přepsaná prvními n bajty –, na jeho konci a při startu programu (režim,
 * pera, rámeček, CRTC).
 *
 * **Obrazovky firmwaru** (`app/cpc/firmwareScreens.js`) proti stroji
 * v simulátoru (`build/cpc/loading/screens.json`): po zapnutí, po `RUN"`,
 * po klávese, po hlavičce každého úseku souboru – 16 KB videopaměti, režim,
 * pera, rámeček a poloha kurzoru.
 *
 * Zkouška nástroje: `TWIP_LOADER=cesta/k/kopii.js` nebo `TWIP_SCREENS=…`
 * podstrčí kopii převodu se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { TurboLoader } = await import(path.resolve(ROOT, process.env.TWIP_LOADER || 'app/cpc/turboLoader.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const exists = (file) => fs.existsSync(path.join(ROOT, file));
const bytesOf = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < 12) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}
function section(name, from) {
  if (process.argv.includes('--verbose')) { console.log(name.padEnd(66)+String(checks-from).padStart(9)+' kontrol'); }
}

let from = checks;
const KINDS = fs.readdirSync(path.join(ROOT, 'build/cpc/loading')).filter((name) => name.endsWith('.json') && name !== 'screens.json').map((name) => name.slice(0, -5)).sort();
const records = {};
for (const kind of KINDS) {
  const record = records[kind] = json('build/cpc/loading/'+kind+'.json');
  let index = 0;
  const loader = new TurboLoader(record.params, () => (index < record.widths.length ? record.widths[index++] : Infinity));
  loader.reset(record.level);
  const failed = 'failed' in record.marks;
  if (record.endUs === null) {
    // umělá páska zavaděč do konce nedovedla: stav v okamžiku, kdy záznam skončil
    loader.run(record.limitUs);
    check(loader.endUs === false, kind+': zavaděč neskončil');
    loader.endUs = null;
    loader.phase = failed ? 'failed' : 'done';
    loader.motor = record.motorEnd;
    loader.b = record.registers.b;
  } else {
    loader.finish();
  }
  check(record.motor === false, kind+': motor při vstupu stojí');
  check(loader.motorUs === record.motorUs, kind+': motor v µs '+loader.motorUs+', originál '+record.motorUs);
  for (const name of ['pilot', 'sync', 'data', 'sum', 'failed']) {
    check(loader.marks[name] === record.marks[name], kind+': '+name+' v µs '+loader.marks[name]+', originál '+record.marks[name]);
  }
  check(loader.endUs === record.endUs, kind+': konec v µs '+loader.endUs+', originál '+record.endUs);
  check(loader.phase === (failed ? 'failed' : 'done'), kind+': konec '+loader.phase);
  // ★ chyba končí ve smyčce `$A0FF`, úspěch návratem
  check(record.endUs === null || (record.endPc === 0xA0FF) === failed, kind+': konec na $'+(record.endPc || 0).toString(16));
  check(loader.motor === record.motorEnd, kind+': motor na konci');
  check(loader.b === record.registers.b, kind+': B na konci '+loader.b+', originál '+record.registers.b);
  check(loader.stored === record.storeUs.length, kind+': uložených bajtů '+loader.stored+', originál '+record.storeUs.length);
  check(record.storeUs.length === 0 || record.firstAddress === record.params.target, kind+': první bajt jde na cíl z operandu');
  const bytes = bytesOf(record.stored);
  for (let i = 0; i < record.storeUs.length; i++) {
    check(loader.bytes[i] === bytes[i], () => kind+': bajt '+i+' je $'+loader.bytes[i].toString(16)+', originál $'+bytes[i].toString(16));
    check(loader.storeUs[i] === record.storeUs[i], () => kind+': bajt '+i+' v µs '+loader.storeUs[i]+', originál '+record.storeUs[i]);
  }
  check(loader.sumOk === ('sum' in record.marks && !failed), kind+': výsledek součtu');
  // převod po kouscích času dá totéž co naráz
  if (kind !== 'program' && record.endUs !== null) {
    index = 0;
    const stepped = new TurboLoader(record.params, () => (index < record.widths.length ? record.widths[index++] : Infinity));
    stepped.reset(record.level);
    for (let us = 0; stepped.endUs === false; us += 16683) { stepped.run(us); }
    check(stepped.endUs === loader.endUs && stepped.stored === loader.stored, kind+': po kouscích času totéž');
  }
}
check(KINDS.length >= 60, 'záznamů zavaděče je '+KINDS.length);
check(records.badsum.marks.sum !== undefined && records.badsum.marks.failed !== undefined, 'badsum došel na součet a ten neseděl');
check(records.timeout.marks.sum === undefined && records.shortpilot.marks.failed !== undefined, 'timeout skončil přetečením B');
section('zavaděč $A034 na '+KINDS.length+' páskách', from);

// data aplikace proti záznamu
from = checks;
const data = json('data/cpc/tape.json');
for (const [name, kind] of [['loader', 'screen'], ['program', 'program']]) {
  const record = records[kind], params = data[name];
  for (const key of Object.keys(record.params)) {
    check(params[key] === record.params[key], 'tape.json '+name+'.'+key+' = '+params[key]+', stroj '+record.params[key]);
  }
  check(params.level === record.level, 'tape.json '+name+': úroveň pásky při vstupu');
  check(params.sumFrom === params.target && params.count === params.sumCount+1, name+': součet je přes všechny uložené bajty kromě posledního');
  const tape = data.tape[kind], widths = record.widths;
  let at = 0;
  for (const [width, count] of tape.before) {
    check(widths.slice(at, at+count).every((w) => w === width), kind+': před mezerou '+count+' pulzů po '+width);
    at += count;
  }
  check(widths[at] === tape.gap && tape.gap === Math.max(...widths.slice(0, 200)), kind+': mezera před pilotem '+widths[at]+', data '+tape.gap);
  at++;
  const pilot = widths.slice(at, at+tape.pilotPulses);
  check(pilot.length === tape.pilotPulses && pilot.every((width) => width === tape.pilotWidth), kind+': pilot '+tape.pilotPulses+' pulzů po '+tape.pilotWidth);
  at += tape.pilotPulses;
  check(widths[at] === tape.sync1 && widths[at+1] === tape.sync2, kind+': synchronizace');
  at += 2;
  const bits = widths.slice(at, at+tape.dataPulses);
  check(bits.length === tape.dataPulses && tape.dataPulses === (params.count+2)*16, kind+': počet datových pulzů '+bits.length+', data '+tape.dataPulses);
  check(bits.every((width) => width === tape.zeroWidth || width === tape.oneWidth), kind+': data mají jen dvě šířky pulzu');
  check(bits.filter((width) => width === tape.oneWidth).length === tape.onePulses, kind+': počet pulzů jedniček');
  check(record.marks.data === tape.us.data && record.endUs === tape.us.end && record.marks.pilot === tape.us.pilot && record.motorUs === tape.us.motor, kind+': časy v datech');
}
section('data/cpc/tape.json: čísla zavaděče a tvar pásky', from);

// obrazovky firmwaru a zavaděče proti stroji v simulátoru
from = checks;
const { CPCVideoRAM } = await import(path.join(ROOT, 'app/svision/js/platform/canvas2D/cpc/cpcVideoRAM.js'));
const { CPCFonts8x8 } = await import(path.join(ROOT, 'app/svision/js/platform/canvas2D/cpc/cpcFonts8x8.js'));
const { FirmwareScreens } = await import(path.resolve(ROOT, process.env.TWIP_SCREENS || 'app/cpc/firmwareScreens.js'));
const { shots, times, keys } = json('build/cpc/loading/screens.json');
const firmwareShots = shots.filter((shot) => shot.name === null);
const named = (name) => shots.find((shot) => shot.name === name);
const press = keys.filter((key) => key[1] === 'press').map((key) => key[0]);
const video = new CPCVideoRAM();
const screens = new FirmwareScreens(video, new CPCFonts8x8({}, false), data);
const last = (test) => firmwareShots.filter(test).pop();
const defaults = {columns: 40, hsync: 46, rows: 25, vsync: 30};
// stav převodu proti jednomu obrazu stroje; kurzor má stroj nakreslený ve videopaměti
const stage = (name, shot, flashing) => {
  const memory = bytesOf(shot.video);
  const cursor = new Set();
  if (video.cursorVisible) {
    for (let line = 0; line < 8; line++) {
      for (let b = 0; b < 2; b++) {
        const at = video.address(video.cursorY, line, video.cursorX*2+b);
        cursor.add(at);
        check(memory[at] === 0xF0, () => name+': kurzor stroje je na sloupci '+video.cursorX+', řádku '+video.cursorY);
      }
    }
  }
  for (let at = 0; at < memory.length; at++) {
    if (!cursor.has(at)) {
      check(video.memory[at] === memory[at], () => name+': videopaměť $'+(0xC000+at).toString(16)+' je $'+video.memory[at].toString(16)+', stroj $'+memory[at].toString(16));
    }
  }
  check(video.mode === shot.mode, name+': režim '+video.mode+', stroj '+shot.mode);
  check(video.border === shot.border, name+': rámeček '+video.border+', stroj '+shot.border);
  for (const key of Object.keys(defaults)) {
    check(video[key] === shot.crtc[key], name+': CRTC '+key+' '+video[key]+', stroj '+shot.crtc[key]);
  }
  for (let pen = 0; pen < (flashing ? 14 : 16); pen++) {
    check(video.pens[pen] === shot.inks[pen], () => name+': pero '+pen+' má barvu '+video.pens[pen]+', stroj '+shot.inks[pen]);
  }
  if (flashing) {
    check(data.firmware.flashing.some((pair) => pair[0] === shot.inks[14] && pair[1] === shot.inks[15]), name+': blikající pera 14 a 15');
    check(data.firmware.flashing.some((pair) => pair[0] === video.pens[14] && pair[1] === video.pens[15]), name+': pera 14 a 15 převodu mají jednu z dvojic barev stroje');
  }
};
for (const key of Object.keys(defaults)) {
  check(video[key] === defaults[key] && firmwareShots.every((shot) => shot.crtc[key] === defaults[key]), 'CRTC firmwaru: '+key);
}
screens.boot();
stage('po zapnutí', last((shot) => shot.us <= press[0]), true);
for (const char of data.firmware.command) { screens.type(char); }
screens.enter();
stage('RUN"', last((shot) => shot.us <= press[1]), true);
screens.key();
stage('po klávese', last((shot) => shot.us < data.us.found-1000000), true);
screens.found();
stage('hlavička souboru', last((shot) => shot.us <= data.us.found), true);
stage('před koncem souboru', last((shot) => shot.us < data.us.cleared-1000000), true);
screens.run();
stage('soubor nahraný', last((shot) => shot.us >= data.us.cleared), true);
check(data.us.key < data.us.found && data.us.found < data.us.cleared && data.us.cleared < data.us.screenLoader, 'pořadí okamžiků v datech');
screens.display('picture');
stage('vstup čtecí rutiny', named('loader'));

// úvodní obrázek: bajty prvního bloku jdou do videopaměti, jak přicházejí
const loading = json('data/cpc/loading.json');
const picture = bytesOf(loading.picture);
const tapeBytes = bytesOf(records.screen.stored);
const hidden = (at) => (at & 0x7FF) >= loading.visible;
check(picture.length === 0x4000 && loading.address === 0xC000 && records.screen.firstAddress === loading.address, 'obrázek: 16 384 B od $C000');
for (let at = 0; at < picture.length; at++) {
  check(picture[at] === (hidden(at) ? 0 : tapeBytes[at]), () => 'obrázek: bajt '+at+' je $'+picture[at].toString(16)+', páska $'+tapeBytes[at].toString(16));
}
// obraz stroje po n uložených bajtech: videopaměť firmwaru přepsaná prvními n bajty bloku
let done = 0;
for (const shot of shots.filter((shot) => shot.name === 'part' || shot.name === 'screen')) {
  const count = Math.min(shot.stored, picture.length);
  video.memory.set(tapeBytes.subarray(done, count), done);
  done = count;
  stage('obrázek po '+shot.stored+' bajtech', shot);
  // totéž z dat aplikace: viditelná část obrazu je stejná
  const machine = bytesOf(shot.video);
  for (let at = 0; at < count; at++) {
    check(hidden(at) || picture[at] === machine[at], () => 'obrázek po '+shot.stored+' bajtech: viditelný bajt '+at);
  }
}
check(done === picture.length && named('screen').stored === data.loader.count, 'první blok je celý obrázek a bajt součtu');
stage('vstup čtecí rutiny podruhé', named('program'));
screens.display('game');
stage('start programu', named('start'));
check(times.loader === data.us.screenLoader && times.screen === data.us.screen && times.program === data.us.programLoader && times.start === data.us.start, 'okamžiky nahrání v datech');
section('obrazovky firmwaru, obraz zavaděče a úvodní obrázek', from);

console.log('matchtape (CPC): '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
