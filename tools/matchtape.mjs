#!/usr/bin/env node
/**
 * LOAD TAPE verze ZX: co remake zahraje a nakreslí, proti kazetě a nahrání
 * originálu.
 *
 *   ./tools/mktape.py && ./tools/traceloading.py && ./tools/matchtape.mjs [--verbose]
 *
 * - `data/zx/tape.json` (`tools/mktape.py`): délky tří bloků, hlavička
 *   a časování jsou z TZX (`twiplib.tzx_blocks()` přes `python3`) – hlavička
 *   a BASIC v časování ROM, turbo blok v časování svého bloku
 * - `data/zx/loading.json`: začátek turbo bloku (příznak a obrázek) = bajty
 *   pásky; adresa a délka proti zavaděči (`twiplib.loader()`); barvy pruhů
 *   proti bajtům zavaděče
 * - ★ **pulzy**: zvuk hlavičky a začátku turbo bloku (`app/zx/tapeSounds.js`)
 *   **pulz po pulzu v T-stavech** proti pulzům spočteným z bajtů kazety;
 *   k tomu události: konec pilotu, bajt po bajtu (pořadí i hodnota), konec
 *   bloku; po obrázku šum v časování bloku
 * - ★ **videopaměť po krocích nahrávání**: `app/zx/romLoader.js` prochází
 *   kroky (obrazovka BASICu, `Program: PARADISE!`, `CLS` a `PRINT` řádku 10,
 *   blok bajt po bajtu) a **každý snímek** simulovaného nahrání pulz po pulzu
 *   (`build/loading/`, `tools/traceloading.py`, 6912 B) musí být stav,
 *   kterým převod prochází, ve stejném pořadí – nebo stav uprostřed jednoho
 *   kroku (ROM zrovna maže nebo tiskne). Poslední snímek = úvodní obrázek.
 *   Okraj po řádku 10 proti snímkům (`borders.txt`).
 *
 * Zkouška nástroje: `TWIP_LOADER=cesta/k/kopii.mjs` podstrčí kopii
 * `romLoader.js`, `TWIP_SOUNDS=…` kopii `tapeSounds.js` se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { RomLoader } = await import(path.resolve(ROOT, process.env.TWIP_LOADER || 'app/zx/romLoader.js'));
const { TapeSounds } = await import(path.resolve(ROOT, process.env.TWIP_SOUNDS || 'app/zx/tapeSounds.js'));

const verbose = process.argv.includes('--verbose');
const ROM = {pilot: 2168, pulses: {0: 8063, 255: 3223}, sync: [667, 735], zero: 855, one: 1710};
const END = 945;      // the pulse that closes a block (svision ZXMachineSounds)
// at this sample rate a sample is a T state, so the pulse data are in T states
const T_RATE = 3500000;

let checks = 0, diffs = 0, shown = 0;
function count(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (verbose && what && shown++ < 40) { console.log('  '+(typeof what === 'function' ? what() : what)); }
  }
  return ok;
}
const hex = (bytes) => Buffer.from(bytes).toString('hex');
function section(title, c0, d0) {
  console.log(`${title.padEnd(66)} ${String(checks-c0).padStart(8)} kontrol, ${diffs-d0} rozdílů`);
}
function python(code) {
  return execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "'+HERE+'"); import twiplib as L; '+code],
    {maxBuffer: 1 << 28}).toString();
}

function main() {
  const tape = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/zx/tape.json'), 'utf8'));
  const loading = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/zx/loading.json'), 'utf8'));
  // the tape itself: the three blocks with their bytes and, for the turbo
  // block, the timing the TZX gives it
  const blocks = JSON.parse(python(
    'print(json.dumps([{"raw": bytes(b["raw"]).hex(), "timing": b["timing"]} for b in L.tzx_blocks()]))'));
  const raw = blocks.map((b) => Buffer.from(b.raw, 'hex'));
  const timing = blocks.map((b, i) => b.timing
    ? {pilot: b.timing.pilot, pulses: b.timing.pilotPulses, sync: [b.timing.sync1, b.timing.sync2], zero: b.timing.zero, one: b.timing.one}
    : {pilot: ROM.pilot, pulses: ROM.pulses[raw[i][0]], sync: ROM.sync, zero: ROM.zero, one: ROM.one});
  const loaderInfo = JSON.parse(python('ld = L.loader(); print(json.dumps({"block": ld["block"], "code": ld["code"].hex()}))'));

  // --- data/zx/tape.json
  let c0 = checks, d0 = diffs;
  count(tape.blocks.length === raw.length && raw.length === 3, 'počet bloků');
  tape.blocks.forEach((block, i) => {
    const t = timing[i];
    count(block.length === raw[i].length, `blok ${i+1}: délka`);
    count(block.flag === raw[i][0], `blok ${i+1}: flag`);
    count(block.turbo === (blocks[i].timing !== null), `blok ${i+1}: turbo`);
    count(block.pilot === t.pilot && block.pilotPulses === t.pulses, `blok ${i+1}: pilot`);
    count(block.sync[0] === t.sync[0] && block.sync[1] === t.sync[1], `blok ${i+1}: sync`);
    count(block.zero === t.zero && block.one === t.one, `blok ${i+1}: bity`);
    if (block.header) {
      count(block.bytes === hex(raw[i]), `blok ${i+1}: bajty hlavičky`);
    } else {
      count(block.bytes === undefined, `blok ${i+1}: bajty v datech být nemají`);
    }
    // what the block takes on the tape, out of its bytes
    let t0 = t.pilot*t.pulses+t.sync[0]+t.sync[1]+END;
    for (let k = 0; k < raw[i].length; k++) {
      for (let b = 0; b < 8; b++) { t0 += 2*((raw[i][k] >> b) & 1 ? t.one : t.zero); }
    }
    count(block.durationMs === Math.round(t0/3500), `blok ${i+1}: durationMs`);
  });
  count(timing[2].zero < ROM.zero, 'turbo blok není rychlejší než ROM');
  count(tape.blocks[2].pictureBytes === 6913, 'turbo blok: kolik bajtů má remake');
  section('data/zx/tape.json proti kazetě (délky, časování, hlavička)', c0, d0);

  // --- data/zx/loading.json
  c0 = checks; d0 = diffs;
  const screenBlock = TapeSounds.base64(loading.screen);
  count(screenBlock.length === tape.blocks[2].pictureBytes, 'začátek bloku: délka');
  for (let i = 0; i < screenBlock.length; i++) { count(screenBlock[i] === raw[2][i], `začátek bloku: bajt ${i}`); }
  count(loading.address === loaderInfo.block.address && loading.address === 0x4000, 'blok: adresa');
  count(loading.length === loaderInfo.block.length && loading.length === raw[2].length-2, 'blok: délka čtení');
  count(loading.picture === 6912, 'blok: délka obrázku');
  // the stripes: `LD A,$0F / OUT ($FE),A` and `LD A,C / XOR n / LD C,A / AND 7 / OR 8 / OUT ($FE),A`
  const code = Buffer.from(loaderInfo.code, 'hex');
  const out = code.indexOf(Buffer.from([0x79, 0xEE]));
  count(out >= 0 && loading.border.stripes[0] === 0 && loading.border.stripes[1] === (code[out+2] & 7), 'barvy pruhů zavaděče');
  count(code.indexOf(Buffer.from([0x3E, 0x08 | loading.border.search, 0xD3, 0xFE])) >= 0, 'barva hledání pilotu');
  section('data/zx/loading.json = začátek turbo bloku kazety a zavaděč', c0, d0);

  // --- the pulses of the blocks with bytes
  const sounds = {
    1: {sound: TapeSounds.block(T_RATE, 1, tape.blocks[0], tape.blocks[0].bytes), bytes: raw[0], whole: true},
    3: {sound: TapeSounds.picture(T_RATE, 1, tape.blocks[2], screenBlock), bytes: raw[2].subarray(0, screenBlock.length), whole: false}
  };
  Object.keys(sounds).map(Number).forEach((n) => {
    c0 = checks; d0 = diffs;
    const sound = sounds[n].sound, bytes = sounds[n].bytes, whole = sounds[n].whole;
    const t = timing[n-1];
    // what the tape is, straight from its bytes
    const want = new Array(t.pulses).fill(t.pilot);
    const pilotEnd = want.length;
    want.push(t.sync[0], t.sync[1]);
    const byteEnds = [];
    for (let i = 0; i < bytes.length; i++) {
      for (let b = 7; b >= 0; b--) {
        const p = (bytes[i] >> b) & 1 ? t.one : t.zero;
        want.push(p, p);
      }
      byteEnds.push(want.length);
    }
    if (whole) { want.push(END); }
    count(sound.pulses.length === want.length, `blok ${n}: počet pulzů ${sound.pulses.length} / ${want.length}`);
    for (let i = 0; i < want.length; i++) {
      count(sound.fragments[sound.pulses[i]] === want[i], () => `blok ${n}: pulz ${i}`);
    }
    // the events: the end of the pilot, the content byte by byte, the end
    const events = sound.events || {};
    count(events[pilotEnd] && events[pilotEnd].id === 'tapePilotEnd' && events[pilotEnd].block === n, `blok ${n}: konec pilotu`);
    let seen = 0;
    // the header: its 17 bytes between the flag and the parity; the turbo
    // block: every byte of the picture after the flag
    const lastByte = whole ? bytes.length-2 : bytes.length-1;
    for (let i = 1; i <= lastByte; i++) {
      const e = events[byteEnds[i]];
      count(e && e.id === 'tapeByte' && e.at === i-1 && e.value === bytes[i] && e.block === n, () => `blok ${n}: událost bajtu ${i-1}`);
      seen++;
    }
    const all = Object.keys(events).length;
    if (whole) {
      count(all === seen+2, `blok ${n}: ${all} událostí, čekám ${seen+2}`);
      const end = events[want.length];
      count(end && end.id === 'tapeBlockEnd' && end.block === n, `blok ${n}: konec bloku`);
      count(sound.infinityRndPulses === undefined, `blok ${n}: po bloku šum být nemá`);
    } else {
      count(all === seen+1, `blok ${n}: ${all} událostí, čekám ${seen+1}`);
      // ★ the block goes on: random bits in its own timing
      const noise = sound.infinityRndPulses;
      count(noise && noise.quantity === 2 && noise.fragments.map((p) => sound.fragments[p]).join() === [t.zero, t.one].join(),
        `blok ${n}: šum po obrázku v časování bloku`);
    }
    section(`blok ${n}: ${want.length} pulzů v T-stavech + ${all} událostí`, c0, d0);
  });

  // --- the noise and the pilot of the block without bytes
  c0 = checks; d0 = diffs;
  [2].forEach((n) => {
    const t = timing[n-1];
    const pilot = TapeSounds.pilot(T_RATE, 1, tape.blocks[n-1]);
    count(pilot.fragments[pilot.pulses[0]] === t.pilot && pilot.pulses.length === 1, `blok ${n}: pilot`);
    const noise = TapeSounds.noise(T_RATE, 1, tape.blocks[n-1]);
    count(noise.pulses.map((p) => noise.fragments[p]).join() === t.sync.join(), `blok ${n}: sync šumu`);
    count(noise.infinityRndPulses.fragments.map((p) => noise.fragments[p]).join() === [t.zero, t.one].join()
          && noise.infinityRndPulses.quantity === 2, `blok ${n}: bity šumu`);
  });
  section('blok 2 bez bajtů: pilot a šum v časování ROM', c0, d0);

  // --- the screen, step by step, against the frames of the simulated load
  const dir = path.join(ROOT, 'build/loading');
  if (!fs.existsSync(dir)) {
    console.log('build/loading/ není (tools/traceloading.py) – videopaměť po krocích neporovnána');
    diffs++;
  } else {
    c0 = checks; d0 = diffs;
    const loader = new RomLoader(loading);
    // the steps in the order of the tape; the bytes after the picture are
    // the program's — the remake does not have them, and the loader has to
    // leave the screen alone whatever they are
    const steps = [() => loader.reset(), () => loader.programName(tape.blocks[0].name),
                   () => loader.basicCls(), () => loader.basicPrint()];
    for (let i = 0; i < loading.picture; i++) { steps.push(() => loader.byte(i, screenBlock[i+1])); }
    for (let i = loading.picture; i < loading.picture+64; i++) { steps.push(() => loader.byte(i, 0xFF)); }
    steps.push(() => loader.byte(loading.length-1, 0xFF));

    let at = 0;
    let before = new Uint8Array(6912);
    const step = () => { before = loader.screen.slice(); steps[at++](); };
    step();
    const equal = (scr) => { for (let i = 0; i < 6912; i++) { if (scr[i] !== loader.screen[i]) { return false; } } return true; };
    // a frame caught inside a step: every byte is the old state's or the new one's
    const between = (scr) => { for (let i = 0; i < 6912; i++) { if (scr[i] !== loader.screen[i] && scr[i] !== before[i]) { return false; } } return true; };
    const frames = fs.readdirSync(dir).filter((n) => /^load\d+\.scr$/.test(n)).sort();
    const borders = {};
    fs.readFileSync(path.join(dir, 'borders.txt'), 'utf8').split('\n').forEach((line) => {
      const m = /^(\d+)\s+(\d+)/.exec(line);
      if (m) { borders[Number(m[1])] = Number(m[2]); }
    });
    let exact = 0, inside = 0, lost = 0, last = null, basicFrame = null, borderChecks = 0, earlyBorder = 0;
    frames.forEach((name) => {
      const scr = fs.readFileSync(path.join(dir, name));
      const from = at, saved = loader.screen.slice(), savedBefore = before, savedBorder = loader.border;
      // the state the loader is in, or still inside the step it took last
      // (the ROM's CLS takes several frames)
      let found = equal(scr) ? 'exact' : (between(scr) ? 'inside' : false);
      while (!found && at < steps.length) {
        step();
        found = equal(scr) ? 'exact' : (between(scr) ? 'inside' : false);
      }
      if (found === 'exact') { exact++; } else if (found === 'inside') { inside++; } else {
        // not a state of the loader: back to where the search began
        lost++;
        at = from; loader.screen.set(saved); before = savedBefore; loader.border = savedBorder;
        if (verbose && shown++ < 40) { console.log(`  snímek ${name}: není stav převodu (od kroku ${from})`); }
      }
      checks += 6912;
      if (!found) { diffs += 6912; }
      // ★ the border: the ROM's white until line 10 has run, then the
      // BASIC's — or a stripe of the loader
      const frame = Number(/\d+/.exec(name)[0]);
      if (found && frame in borders) {
        borderChecks++;
        if (at <= 2) {
          // ★ `BORDER 0` comes before `CLS`: the frames in which the BASIC
          // has started and the screen is still the ROM's
          const started = at === 2 && borders[frame] === loading.basic.border;
          if (started) { earlyBorder++; }
          count(borders[frame] === RomLoader.BASIC_BORDER || started || frame < 10, () => `snímek ${frame}: okraj ${borders[frame]} před BASICem`);
        } else {
          if (basicFrame === null) { basicFrame = frame; }
          count(borders[frame] === loader.border || loading.border.stripes.includes(borders[frame]) || borders[frame] === loading.border.search,
            () => `snímek ${frame}: okraj ${borders[frame]} není BASICu ani zavaděče`);
        }
      }
      last = scr;
    });
    // the steps left write what is there already, or past the picture: the
    // screen must not change any more
    const left = steps.length-at;
    while (at < steps.length) { step(); }
    count(left < 768+65, `převod má po posledním snímku ještě ${left} kroků`);
    count(last && equal(last), 'poslední snímek není konečný stav převodu');
    count(lost === 0, `${lost} snímků není stav převodu`);
    count(earlyBorder <= 3, `okraj BASICu ${earlyBorder} snímků před jeho obrazovkou`);
    section(`videopaměť: ${frames.length} snímků nahrání × 6912 B (${exact} stav, ${inside} uprostřed kroku), okraj ${borderChecks}×`, c0, d0);

    // --- the end: the loading picture (twiplib.loading_screen)
    c0 = checks; d0 = diffs;
    const picture = Buffer.from(python('sys.stdout.write(bytes(L.loading_screen()).hex())'), 'hex');
    for (let i = 0; i < 6912; i++) { count(loader.screen[i] === picture[i], () => `konec: offset ${i}`); }
    count(loader.border === loading.basic.border, 'border BASICu');
    section('konec nahrávání = úvodní obrázek (twiplib)', c0, d0);

    // --- runBasic() is the two steps the frames were checked by
    c0 = checks; d0 = diffs;
    const whole = new RomLoader(loading), parts = new RomLoader(loading);
    [whole, parts].forEach((one) => { one.reset(); one.programName(tape.blocks[0].name); });
    whole.runBasic();
    parts.basicCls();
    parts.basicPrint();
    for (let i = 0; i < 6912; i++) { count(whole.screen[i] === parts.screen[i], () => `runBasic: offset ${i}`); }
    count(whole.border === parts.border && whole.attribute === parts.attribute, 'runBasic: rámeček a atribut');
    section('runBasic() = basicCls() + basicPrint()', c0, d0);
  }

  console.log(`matchtape: ${checks} kontrol, **${diffs} rozdílů**`);
  process.exit(diffs ? 1 : 0);
}

main();
