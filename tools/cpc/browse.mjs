#!/usr/bin/env node
/**
 * Verze CPC v bezhlavém Chromiu na vývojovém serveru (CPC-M1 až CPC-M3): boot → menu
 * → PLATFORM dokola (CPC → ZX → CPC) → LOAD TAPE (obrazovky firmwaru,
 * obrázek přicházející po bajtech, program, titulka) → START GAME: titulka
 * originálu, klávesa → hra (CPC-M3: chůze, skok, kapsa, přechod do
 * další místnosti) → pauza; pak `?devPoke=5B:1` – ztráta života.
 *
 *   ./tools/cpc/browse.mjs            # všechno (≈ 2,5 min – obrázek kazety je celý)
 *   ./tools/cpc/browse.mjs game       # bez PLATFORM a LOAD TAPE
 *
 * Playwright si bere z mezipaměti npx, Chromium jde na tento stroj
 * (`--host-resolver-rules`), certifikát se nekontroluje. Platforma se
 * nastaví cookie `twPlatform`, jméno hráče cookie `playerName`. Vývojový
 * server podává zdrojáky – build k tomu není potřeba. Vypíše se každý
 * `pageerror`, každá odpověď se stavem ≥ 400 a každá chyba konzole; snímky
 * jdou do `build/cpc/shots/browser/`. Co je na snímcích, nástroj neposuzuje
 * – to je na člověku (aplikace se do `window` nevystavuje, nástroj vidí jen
 * platformu stránky).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const require = createRequire('/home/libmit/.npm/_npx/360550e4913b8759/node_modules/');
const { chromium } = require('playwright-core');
const OUT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../../build/cpc/shots/browser/');
fs.mkdirSync(OUT, {recursive: true});
const URL = 'https://willy2.shipard.pro:34444/threeweeksinparadise/';
const browser = await chromium.launch({headless: true, args: ['--host-resolver-rules=MAP willy2.shipard.pro 127.0.0.1', '--autoplay-policy=no-user-gesture-required']});
const context = await browser.newContext({ignoreHTTPSErrors: true, viewport: {width: 1024, height: 768}});
const page = await context.newPage();
const log = [];
let wrong = 0;
page.on('pageerror', (e) => log.push('PAGEERROR '+e.message+' '+(e.stack || '').split('\n').slice(0, 3).join(' | ')));
page.on('console', (m) => { if (m.type() == 'error' || m.type() == 'warning') { log.push('CONSOLE '+m.type()+' '+m.text()); } });
page.on('response', (r) => { if (r.status() >= 400) { log.push('HTTP '+r.status()+' '+r.url()); } });
// ★ aplikace se do `window` nevystavuje: nástroj vidí jen platformu stránky
const info = () => page.evaluate(() => ({platform: window.appPlatformName, src: window.srcVersion}));
const shot = async (name) => {
  await page.screenshot({path: OUT+name+'.png'});
  console.log(name, JSON.stringify(await info()));
};
const key = async (k, wait = 150) => { await page.keyboard.press(k); await page.waitForTimeout(wait); };
/** kurzor menu z položky `from` na položku `to` a Enter */
const choose = async (from, to, wait = 500) => {
  for (let i = from; i < to; i++) { await key('ArrowDown'); }
  for (let i = from; i > to; i--) { await key('ArrowUp'); }
  await key('Enter', wait);
};
// položky menu obou verzí: START GAME, PLAYER NAME, HALL OF FAME, SOUNDS,
// SETTINGS, PLATFORM, LOAD TAPE, ABOUT GAME
const START = 0, PLATFORM = 5, TAPE = 6;
const only = process.argv[2];
await context.addCookies([{name: 'twPlatform', value: 'cpc', domain: 'willy2.shipard.pro', path: '/'}, {name: 'playerName', value: 'TESTER', domain: 'willy2.shipard.pro', path: '/'}]);
await page.goto(URL, {waitUntil: 'load'});
await page.waitForTimeout(1500);
await shot('01-boot');
await page.waitForTimeout(9000);
await shot('02-menu');

if (only !== 'game') {
  // PLATFORM dokola
  const order = [];
  for (let n = 0; n < 2; n++) {
    const before = (await info()).platform;
    order.push(before);
    await Promise.all([page.waitForNavigation({waitUntil: 'load', timeout: 20000}).catch((e) => log.push('NAV '+e.message)), choose(START, PLATFORM, 0)]);
    await page.waitForTimeout(11000);
    await shot('03-after-switch-from-'+before);
  }
  order.push((await info()).platform);
  console.log('pořadí platforem: '+order.join(' → '));
  if (order.join() !== 'cpc,zx,cpc') { wrong++; }

  // LOAD TAPE: firmware (≈ 9 s), obrázek (≈ 61 s), program (≈ 12 s), titulka
  await choose(START, TAPE, 300);
  let at = 0;
  for (const t of [1, 3, 5, 8, 10, 13, 20, 30, 45, 60, 71, 76, 84]) {
    await page.waitForTimeout((t-at)*1000);
    at = t;
    await shot('05-tape-'+String(t).padStart(2, '0'));
  }
  await key('x', 800);
  await shot('06-menu-after-tape');
  // menu po kazetě stojí na LOAD TAPE
  await choose(TAPE, START, 2000);
} else {
  await choose(START, START, 2000);
}

// START GAME: titulka originálu, klávesa → hra
await shot('07-title');
await key('x', 1500);
await shot('08-game');
// CPC-M3: hra se hraje – chůze vlevo do další místnosti, skok, kapsa
const hold = async (k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); await page.waitForTimeout(200); };
await hold('ArrowLeft', 1500);
await shot('09-game-walk-left');
await key('Space', 400);
await shot('10-game-jump');
await page.waitForTimeout(1500);
await hold('ArrowRight', 3000);
await shot('11-game-walk-right');
await key('1', 500);
await shot('11-game-pocket');
await hold('ArrowLeft', 14000);
await shot('11-game-next-room');
await key('Escape', 500);
await shot('12-pause');
// ztráta života zápisem do dat (rutiny místností jsou CPC-M4): 96 obrazů, pak hra dál
await page.goto(URL+'?devRoom=5&devPoke=5B:1', {waitUntil: 'load'});
await page.waitForTimeout(10500);
await choose(START, START, 2000);
await key('x', 2500);
await shot('13-life-lost');
await page.waitForTimeout(7000);
await shot('14-after-life');
console.log(log.length ? log.join('\n') : 'bez chyb: žádný pageerror, žádná odpověď >= 400, žádná chyba konzole');
console.log('browse (CPC): '+(wrong+log.length)+' chyb');
await browser.close();
process.exit(wrong+log.length ? 1 : 0);
