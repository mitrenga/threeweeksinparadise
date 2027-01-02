#!/usr/bin/env node
/**
 * Akceptace CPC-M1 a CPC-M2, aplikace verze CPC bez prohlížeče: modely se postaví
 * a projdou – start → menu → titulka originálu → hra → konec, LOAD TAPE,
 * PLATFORM tam i zpátky.
 *
 *   ./tools/cpc/runapp.mjs
 *
 * `app/cpc/*.js` se načtou v Node s atrapami prohlížeče (`localStorage`,
 * `document`, plátno) a aplikace se krokuje ručně. **Metody svision se
 * nenahrazují** – běží knihovna, jak je; worker je skutečný
 * `app/cpc/gameWorker.js` v atrapě prostředí workeru. Kontroluje se:
 *
 * - start: `CPCBootModel`, bez dat chybový panel, s daty `MenuModel`
 * - menu: osm položek na kulise titulky originálu – **pod položkami,
 *   verzí a řádkem remaku je kulisa prázdná**; `PLATFORM` s textem
 *   `AMSTRAD CPC`; položka otevírá obrazovku `SWITCH TO` (nadpis, sprite
 *   druhého stroje mezi nadpisem a tlačítky, CANCEL a OK, bez výběru;
 *   Escape a CANCEL nic nepřepnou) a OK / Enter přepne – cookie
 *   `twPlatform` a restart stránky; totéž z druhé strany z menu verze ZX
 * - `START GAME`: bez jména dialog, se jménem titulka originálu
 *   (`MainModel`) – videopaměť proti originálu (`build/cpc/screen/`),
 *   režim 0, pera, obraz 32 × 24; Escape → panel OPTIONS → menu, klávesa → hra
 * - hra: worker dostane `init` s pěti soubory dat a semínkem, snímky
 *   jdou na obrazovku (R-037) – **snímek 0 a průchod jsou obrazovky
 *   originálu** (`build/cpc/physics/stand.json`), vpravo Wally jde; šest
 *   ovládání z kláves, pauza a pokračování, EXIT GAME → `GameOverModel` →
 *   menu; snímek cizí relace se zahodí; `gameOver` workeru → `GameOverModel`
 *   s procenty
 * - `LOAD TAPE`: obrazovky firmwaru, zavaděč nad páskou remaku – **obrázek
 *   přichází po bajtech** a na konci bloku je to obrázek z dat, režim 1,
 *   pera obrázku, obraz 32 × 24; pak program (šum), titulka (režim 0)
 *   a po čase menu na položce LOAD TAPE; klávesa nahrávání přeruší
 * - dialogy SOUNDS / SETTINGS (šest ovládání) / PLAYER NAME, ABOUT,
 *   HALL OF FAME; ukázka hlasitosti je skript čipu
 * - konfigurace: `index.php`, `config/compile.json`, `db/appData.php`
 *
 * Nic se nekreslí na skutečné plátno – jak to vypadá, tenhle nástroj neví
 * (`tools/cpc/browse.mjs`).
 *
 * Zkouška nástroje: `TWIP_APP=adresář` = kopie `app/cpc/` se záměrnou
 * chybou (vedle ní odkaz `svision` a `version.js`).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';
const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../..')+'/';
await import(ROOT+'app/svision/tools/nodeEnv.mjs');
let checks = 0, diffs = 0;
const check = (ok, what) => { checks++; if (!ok) { diffs++; console.log('  DIFF: '+what); } };

// --- browser stand-ins
const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.document = {cookie: '', documentElement: {style: {setProperty() {}}}};
Object.defineProperty(globalThis, 'navigator', {value: {onLine: false, getGamepads: () => []}, configurable: true});
const workers = [];
// the worker of the CPC version is the real one, in a stand-in of a
// worker's environment; what it posts comes to `onmessage` at once
globalThis.Worker = class {
  constructor(address) {
    this.url = address;
    this.posted = [];
    this.sandbox = null;
    workers.push(this);
    if (/cpc\/gameWorker\.js/.test(address)) {
      const file = (process.env.TWIP_APP ? path.resolve(process.env.TWIP_APP)+'/' : ROOT+'app/cpc/')+'gameWorker.js';
      this.imported = [];
      this.sandbox = {onmessage: null, setTimeout, clearTimeout, Date, Math, console, Uint8Array, Number,
                      atob: (text) => Buffer.from(text, 'base64').toString('binary'),
                      // the worker's own scripts, from the directory it is in
                      importScripts: (...names) => names.forEach((name) => {
                        this.imported.push(name);
                        const script = path.join(path.dirname(file), name.split('?')[0]);
                        vm.runInContext(fs.readFileSync(script, 'utf8'), this.sandbox, {filename: script});
                      }),
                      postMessage: (message, transfer) => { if (this.onmessage) { this.onmessage({data: structuredClone(message, {transfer: transfer || []})}); } }};
      this.sandbox.self = this.sandbox;
      vm.createContext(this.sandbox);
      vm.runInContext(fs.readFileSync(file, 'utf8'), this.sandbox, {filename: file});
    }
  }
  postMessage(message) {
    this.posted.push(message);
    if (this.sandbox) { this.sandbox.onmessage({data: structuredClone(message)}); }
  }
};
Object.assign(window, {appPrefix: 'tw', appPlatforms: ['zx', 'cpc'], appPlatformName: 'cpc', appName: 'THREE WEEKS IN PARADISE', clientIP: '127.0.0.1', innerHeight: 600,
                       addEventListener() {}, location: {href: ''}});
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));

const dir = url.pathToFileURL(process.env.TWIP_APP ? path.resolve(process.env.TWIP_APP)+'/' : ROOT+'app/cpc/');
const { appPlatform } = await import(new URL('appPlatform.js', dir));
const { GameApp } = await import(new URL('gameApp.js', dir));
const { MenuModel } = await import(new URL('menuModel.js', dir));
const { AudioManager } = await import(new URL('audioManager.js', dir));
const { MainModel } = await import(new URL('mainModel.js', dir));
const { TapeLoadingModel } = await import(new URL('tapeLoadingModel.js', dir));
const { ScreenLayout } = await import(new URL('screenLayout.js', dir));
const { CPCColor } = await import(ROOT+'app/svision/js/platform/canvas2D/cpc/cpcColor.js');
const json = (file) => JSON.parse(fs.readFileSync(ROOT+file, 'utf8'));
const bytesOf = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
const SCREEN = json('data/cpc/screen.json'), TAPE = json('data/cpc/tape.json'), LOADING = json('data/cpc/loading.json');
const ORIGINAL = json('build/cpc/screen/screens.json');
/** the data the worker fills its memory with (CPC-M2) and the original's record of the rooms */
const GAME_DATA = ['cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game', 'cpc/sound'];
const { TitleTune } = await import(new URL('titleTune.js', dir));
// ★ CPC-M3: the original standing in the room 0 (tools/cpc/tracephysics.py)
// ★ CPC-M4: the whole game, so the record of the whole original (tracerules.py)
const STAND = json('build/cpc/rules/stand.json');
/** the visible part of a video memory: the hidden parts are not the picture's */
const visible = (video) => video.map((value, at) => ((at & 0x7FF) < 0x600 ? value : 0));

// --- the platform without a canvas
const platform = appPlatform();
check(platform.desktop({}).width == 320 && platform.desktop({}).height == 200, 'desktop 320x200');
const noCanvas = (p) => {
  p.initCanvasElement = function (app) { app.element = {clientWidth: 800, clientHeight: 600, width: 800, height: 600}; app.stack.ctx = null; };
  const cacheStub = () => new Proxy({}, {get: (t, k) => (k in t ? t[k] : (t[k] = () => false))});
  p.newLayout = () => new Proxy({ratio: 2, paintRect() {}, newDrawingCache(entity, i) { entity.drawingCache = entity.drawingCache || []; entity.drawingCache[i] = cacheStub(); return entity.drawingCache[i]; }},
    {get: (t, k) => (k in t ? t[k] : (typeof k === 'string' ? (t[k] = () => false) : undefined))});
  return p;
};
noCanvas(platform);

const app = new GameApp(platform, 'app', '', '{{}}DEV', false);
app.resizeApp = () => {};
check(app.model && app.model.id == 'CPCBootModel', 'boot model first: '+(app.model && app.model.id));
check(workers.length == 1 && app.worker === workers[0] && app.worker.url.indexOf('app/cpc/gameWorker.js') == 0 && app.worker.posted.length == 0, 'the worker of this version, nothing sent at the start');

// --- the boot without data: an error, no menu
const errors = console.error; let logged = [];
console.error = (...a) => logged.push(a.join(' '));
app.bootDone();
console.error = errors;
check(app.model.id == 'CPCBootModel' && app.model.desktopEntity.modalEntity && app.model.desktopEntity.modalEntity.id == 'ZXErrorEntity', 'error panel over the boot without data');
check(logged.some((l) => /could not be loaded/.test(l)), 'the error is logged');

// --- with data: the menu
store['tw.global'] = fs.readFileSync(ROOT+'data/global.json', 'utf8');
store['tw.cpc/screen'] = JSON.stringify(SCREEN);
store['tw.cpc/tape'] = JSON.stringify(TAPE);
store['tw.cpc/loading'] = JSON.stringify(LOADING);
for (const name of GAME_DATA) { store['tw.'+name] = fs.readFileSync(ROOT+'data/'+name+'.json', 'utf8'); }
app.fetchData = () => '';
app.bootDone();
let menu = app.model;
check(menu.id == 'MenuModel', 'menu after the boot: '+menu.id);
const events = menu.menuItems.map((item) => item.event.id);
check(events.join() == 'startGame,setPlayerName,showHallOfFame,setSounds,setSettings,switchPlatform,startTapeLoading,showAbout', 'the items: '+events.join());
check(menu.getMenuData(menu, 't1', 5) == 'SWITCH TO ZX SPECTRUM' && !menu.getMenuData(menu, 't2', 5), 'the item of the other version: '+menu.getMenuData(menu, 't1', 5));
check(menu.getMenuData(menu, 'numberOfItems') == 8, 'numberOfItems');
check(menu.menuEntity.menuEntities.length == 8, 'eight rows built');
// ★ the scenery of the original's title under the menu, and nothing of it
// under the items, the version and the remake's line
const scenery = menu.sceneryEntity && menu.sceneryEntity.videoRAM;
check(scenery && same(scenery.memory, visible(bytesOf(ORIGINAL.scenery.video))), 'the scenery is the original\'s, without the texts');
check(scenery && scenery.mode === 0 && scenery.columns === 32 && scenery.rows === 24 && scenery.hsync === 42 && same(scenery.pens, SCREEN.title.inks), 'the scenery in mode 0, 32 x 24, the game\'s pens');
const lastY = menu.menuEntity.y+menu.menuEntity.itemY(7)+menu.menuEntity.options.itemHeight;
check(lastY <= MenuModel.MENU_HEIGHT && MenuModel.MENU_HEIGHT <= menu.versionEntity.y, 'the menu ends above the version line: '+lastY);
check(menu.versionEntity.x == menu.menuEntity.x+menu.menuOptions.t1LeftMargin && menu.versionEntity.fonts === menu.menuOptions.fonts && menu.menuEntity.x == ScreenLayout.PICTURE_X && menu.menuEntity.y == 0, 'the menu from the picture\'s corner, the version where the items\' text begins, in the menu\'s font');
const texts = [menu.menuEntity, menu.versionEntity, menu.remakeEntity];
check(texts.every((entity) => entity && entity.x >= ScreenLayout.PICTURE_X && entity.x+entity.width <= ScreenLayout.PICTURE_X+ScreenLayout.PICTURE_WIDTH), 'the menu is inside the picture');
let covered = 0;
if (scenery) {
  for (const entity of texts) {
    for (let y = entity.y; y < entity.y+entity.height; y++) {
      for (let x = entity.x; x < entity.x+entity.width; x += 2) {
        // 4 logical pixels a byte, 64 bytes a line; a pixel of mode 0 is
        // 2 logical pixels — the left one of a byte the bits 7, 5, 3, 1
        const at = x-ScreenLayout.PICTURE_X;
        if (scenery.memory[(y & 7)*0x800+(y >> 3)*64+(at >> 2)] & (at & 2 ? 0x55 : 0xAA)) { covered++; }
      }
    }
  }
}
check(covered === 0 && menu.remakeEntity.options.rotation == 90 && menu.versionEntity.y+8 <= 160, 'nothing of the scenery under the menu, the version and the remake\'s line: '+covered);
check(MenuModel.platformLabel('zx') == 'ZX SPECTRUM' && MenuModel.platformLabel('cpc') == 'AMSTRAD CPC' && MenuModel.platformLabel('msx') == 'MSX', 'labels');

const pump = () => { app.now += 10; app.model.loopModel(app.now); };
// --- PLAYER NAME je obrazovka jako SETTINGS: panel jména svision vyplní panel modelu
for (const [event, id, auto, back] of [['setPlayerName', 'PlayerNameModel', false, 'setPlayerName'], ['startGame', 'NewPlayerModel', true, 'startGame']]) {
  app.playerName = auto ? '' : 'TESTER';
  app.model.handleEvent({id: event});
  check(app.model.id == id, event+' -> '+app.model.id);
  for (let i = 0; i < 5; i++) { pump(); }
  const model = app.model, entity = model.playerNameEntity;
  check(entity && entity.id == 'CPCPlayerNameEntity' && entity.autoStartGame === auto && entity.x == 0 && entity.y == 32 && entity.width == model.panelWidth && entity.y+entity.height == model.panelHeight-8 && entity.bkColor === false
        && model.panelEntity.entities.some((e) => e.text == 'PLAYER NAME' && e.y == 16) && entity.parentEntity === model.panelEntity && model.sceneryEntity, id+': heading on the row 2, the name panel under it down to the grass');
  entity.handleEvent({id: 'closePlayerName'});
  for (let i = 0; i < 3 && app.model === model; i++) { pump(); }
  check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == back, id+': CANCEL back to the menu on its item');
}
// OK: the menu's item keeps the name and goes back, START GAME goes on to the original's title
app.playerName = 'TESTER';
app.inputEventsManager.needEventForAudio = () => false;
app.model.handleEvent({id: 'setPlayerName'});
for (let i = 0; i < 5; i++) { pump(); }
app.model.playerNameEntity.inputEntity.value = 'WALLY';
app.model.playerNameEntity.handleEvent({id: 'savePlayerName'});
for (let i = 0; i < 3 && app.model.id != 'MenuModel'; i++) { pump(); }
check(app.model.id == 'MenuModel' && app.playerName == 'WALLY' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'setPlayerName', 'PLAYER NAME: OK keeps the name');
app.playerName = '';
app.model.handleEvent({id: 'startGame'});
for (let i = 0; i < 5; i++) { pump(); }
app.model.playerNameEntity.inputEntity.value = 'TESTER';
app.model.playerNameEntity.handleEvent({id: 'savePlayerName'});
for (let i = 0; i < 5 && app.model.id != 'MainModel'; i++) { pump(); }
check(app.model.id == 'MainModel' && app.playerName == 'TESTER', 'START GAME without a name: OK starts the game: '+app.model.id);
app.setModel('MenuModel');
menu = app.model;
// the controls SETTINGS offers are the six of the game
const keys = app.controlsOptions.keyboard.keys.map((k) => k.action);
check(app.controlsOptions.touchscreen.halves.stick.zones[0].actions.down === 'stow' && app.controlsOptions.touchscreen.halves.buttons.zones.map((zone) => zone.action+':'+zone.rect.join()).join() == 'jump:0,0,1,1' && keys.indexOf('stow') < 0, 'the touch screen\'s stick down = both pockets in one move (stow), not on the keyboard');
check(keys.join() == 'left,right,jump,action,pick1,pick2,sounds' && app.controlsOptions.keyboard.keys[6].label == 'MUTE SOUNDS', 'six controls and MUTE SOUNDS: '+keys.join());
check(JSON.stringify(app.controls.keyboard) == JSON.stringify({left: 'ArrowLeft', right: 'ArrowRight', jump: ' ', action: 'ArrowUp', pick1: 'Enter', pick2: 'Shift', sounds: 'S'}), 'default keys as the ZX version (no music, no MUTE MUSIC)');

// --- PLATFORM: the next one in the server's order. svision's own
// switchPlatform runs: the cookie is written and the page restarts without
// ?devPlatform=
const realDocument = globalThis.document, realLocation = window.location;
const switchFrom = async (model, application, from, to) => {
  let cookie = null, replaced = null;
  globalThis.document = new Proxy(realDocument || {}, {set: (target, key, value) => { if (key == 'cookie') { cookie = value; } else { target[key] = value; } return true; }});
  window.location = {href: 'https://example.test/threeweeksinparadise/?devPlatform='+from, replace: (url) => { replaced = url; }};
  // the item opens the screen SWITCH TO: the heading, the picture of the
  // other machine between it and the buttons, CANCEL and OK on the row of
  // buttons; no menu
  const loop = () => { application.now = (application.now || 0)+10; application.model.loopModel(application.now); };
  model.handleEvent({id: 'switchPlatform'});
  for (let i = 0; i < 5; i++) { loop(); }
  let m = application.model;
  const picture = to == 'zx' ? '125x72' : '232x86';
  check(m.id == 'SwitchModel' && m.sceneryEntity && m.panelEntity.entities.some((e) => e.text == 'SWITCH TO' && e.y == 16), from+': the item opens the screen SWITCH TO: '+m.id);
  check(!m.menuEntity && m.platform == to, from+': no menu on the screen, the version it goes to: '+m.platform);
  const buttons = m.panelEntity.entities.filter((e) => e.text == 'CANCEL' || e.text == 'OK');
  check(buttons.length == 2 && buttons[0].text == 'CANCEL' && buttons[0].y == buttons[1].y && buttons[0].width == buttons[1].width && buttons[1].x+buttons[1].width == m.panelWidth-3 && buttons[0].x+buttons[0].width+2 == buttons[1].x
        && buttons[0].y+buttons[0].height == m.panelHeight-2-8, from+': CANCEL and OK on the row of buttons: '+buttons.map((b) => [b.text, b.x, b.y, b.width, b.height]).join(' / '));
  const icon = m.iconEntity;
  check(icon && icon.hide !== true && icon.spriteWidth+'x'+icon.spriteHeight == picture, from+': the picture of the other machine shows: '+(icon && icon.spriteWidth+'x'+icon.spriteHeight));
  const over = icon ? icon.y-(16+8) : -1, under = icon ? buttons[0].y-(icon.y+icon.spriteHeight) : -1;
  check(icon && icon.x == Math.floor((m.panelWidth-icon.spriteWidth)/2) && icon.x >= 0 && over >= 0 && under >= 0 && Math.abs(over-under) <= 1, from+': the picture centred between the heading and the buttons: '+(icon && [icon.x, icon.y, over, under]));
  check(icon && Object.values(icon.sharedPalette).every((colour) => typeof colour == 'string' && colour[0] == '#'), from+': the drawing in the colours of the version');
  // Escape and CANCEL switch nothing; they go back to the menu on its item
  for (const leave of [{id: 'keyPress', key: 'Escape'}, {id: 'closeSwitch'}]) {
    application.model.handleEvent(leave);
    for (let i = 0; i < 3; i++) { loop(); }
    const back = application.model;
    check(back.id == 'MenuModel' && back.menuItems[back.menuOptions.selection].event.id == 'switchPlatform' && cookie === null && replaced === null, from+': '+(leave.key || 'CANCEL')+' back to the menu on its item, nothing switched');
    back.handleEvent({id: 'switchPlatform'});
    for (let i = 0; i < 5; i++) { loop(); }
  }
  // Enter is OK
  application.model.handleEvent({id: 'keyPress', key: 'Enter'});
  await new Promise((resolve) => setTimeout(resolve, 20));
  check(cookie !== null && cookie.startsWith('twPlatform='+to+';') && cookie.includes('path=/'), 'PLATFORM from '+from+' writes the cookie twPlatform='+to+': '+cookie);
  check(replaced == 'https://example.test/threeweeksinparadise/', 'PLATFORM restarts the page without devPlatform: '+replaced);
  check(application.switchPlatform(from) === false && application.switchPlatform('msx') === false, 'the running and an unknown platform are refused');
  globalThis.document = realDocument; window.location = realLocation;
};
await switchFrom(menu, app, 'cpc', 'zx');
app.setModel('MenuModel');
for (let i = 0; i < 3; i++) { pump(); }
menu = app.model;

// --- the screens off the menu
for (const [event, id] of [['showAbout', 'AboutModel'], ['showHallOfFame', 'HallOfFameModel'], ['setSettings', 'SettingsModel'], ['setSounds', 'SoundsModel']]) {
  app.model.handleEvent({id: event});
  check(app.model.id == id, event+' -> '+app.model.id);
  for (let i = 0; i < 5; i++) { pump(); }
  if (id == 'SettingsModel') {
    // ? SETTINGS je obrazovka: panel svision vyplní panel modelu (od 0, 0, celá šířka, výška až k trávě)
    const model = app.model, entity = model.settingsEntity;
    check(entity && entity.id == 'CPCSettingsEntity' && entity.x == 0 && entity.y == 32 && entity.width == model.panelWidth && entity.y+entity.height == model.panelHeight-8 && model.panelHeight == 23*8 && model.panelEntity.entities.some((e) => e.text == 'SETTINGS' && e.y == 16) && entity.parentEntity === model.panelEntity && model.sceneryEntity,
          'SETTINGS: the heading on the row 2, the panel of svision under it, all the width, down to the grass');
    entity.handleEvent({id: 'closeSettings'});
    for (let i = 0; i < 3 && app.model === model; i++) { pump(); }
  } else if (id == 'SoundsModel' || id == 'MusicModel') {
    // ? SOUNDS a MUSIC jsou obrazovky jako SETTINGS: panel hlasitosti svision vyplní panel modelu
    const model = app.model, entity = model.volumeEntity, title = id == 'SoundsModel' ? 'SOUNDS' : 'MUSIC', bus = title.toLowerCase();
    check(entity && entity.id == 'CPCVolumeEntity' && entity.bus == bus && entity.control.cookie == (bus == 'sounds' ? 'audioBusSoundsLevel' : 'audioBusMusicLevel') && entity.control.sampleSound == (bus == 'sounds' ? 'volumeSample' : 'musicSample')
          && entity.x == 0 && entity.y == 32 && entity.width == model.panelWidth && entity.y+entity.height == model.panelHeight-8 && entity.bkColor === false && model.panelEntity.entities.some((e) => e.text == title && e.y == 16) && entity.parentEntity === model.panelEntity && model.sceneryEntity,
          title+': the heading on the row 2, the volume panel of svision under it, all the width, down to the grass');
    const closed = [], closeBus = app.audioManager.closeBus;
    app.audioManager.closeBus = (b) => { closed.push(b); };
    entity.handleEvent({id: 'closeVolume'});
    app.audioManager.closeBus = closeBus;
    check(closed.join() == bus, title+': CLOSE closes the bus of the sample');
    for (let i = 0; i < 3 && app.model === model; i++) { pump(); }
  } else if (id == 'HallOfFameModel') {
    // ? HALL OF FAME je obrazovka nad kulisou: nadpis na řádku 2, deset míst od řádku 4 na panelu, CLOSE na řádku tlačítek
    const model = app.model, panel = model.panelEntity;
    model.setData({data: {a: {name: 'Wally', score: 100, completed: 1}, b: {name: 'Wilma', score: 42, completed: 0}}});
    const texts = panel.entities.map((e) => e.text+'@'+e.y);
    check(model.sceneryEntity && panel.entities.some((e) => e.text == 'HALL OF FAME' && e.y == 16) && ['1ST@32', 'COMPLETED@32', 'Wally@32', '2ND@44', '42 %@44', 'Wilma@44', '10TH@140', 'CLOSE@158'].every((t) => texts.includes(t))
          && model.nameEntities.length == 10 && model.nameEntities.every((e) => e.x+e.width == model.panelWidth) && app.hiScore == 100, 'HALL OF FAME: '+texts.join(' '));
    model.handleEvent({id: 'closeHallOfFame'});
  } else {
  app.model.handleEvent({id: id == 'AboutModel' ? 'closeAbout' : 'closeHallOfFame'});
  }
  check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == event, id+' back to the menu on its item');
}
app.setModel('AboutModel');
check(/Amstrad.CPC/.test(app.model.aboutText) && app.model.aboutText !== app.model.aboutText.toUpperCase() && /Nick Jones/.test(app.model.aboutText) && /1986/.test(app.model.aboutText), 'about text of this version');
for (let i = 0; i < 10; i++) { app.model.handleEvent({id: 'clickLabel'}); }
check(app.model.clickCounter == 10, 'about: system info after ten clicks');
app.setModel('MenuModel');

// --- the sound: the sample of the SOUNDS dialog is a script of the chip
// ★ CPC-M6: the jingle of a puzzle solved (`$61F5`, 638.6 ms, 77 writes)
const sample = app.audioManager.audioData('sounds', 'volumeSample', {});
const scriptWrites = (script) => script.reduce((sum, frame) => sum+frame.length, 0);
check(sample && Array.isArray(sample.script) && sample.script.length == 64 && scriptWrites(sample.script) == 77 && sample === app.audioManager.audioData('sounds', 'volumeSample', {}), 'volume sample: the jingle of a puzzle solved, made once');
// ★ a round of the title's tune (`$0116`, 21.896 s, 899 writes)
const round = app.audioManager.audioData('sounds', 'titleTune', {});
check(round && round.script.length == 2190 && scriptWrites(round.script) == 899 && app.audioManager.tuneMs('titleTune') == 21900, 'the title\'s tune: a round as a script of the chip');
check(round && round.script.every((frame) => frame.every((write) => write.length == 3 && write[0] >= 0 && write[0] < AudioManager.SCRIPT_FRAME_US && write[1] <= 13)), 'the script: microseconds of a frame, registers of the AY');
check(app.audioManager.audioData('sounds', 'nothing', {}) === false && app.audioManager.audioData('game', 'titleTune', {}) === false, 'no other sound');
// ★ no slider MUSIC: the title's tune has the level of SOUNDS
check(!('music' in app.audioManager.volume) && app.audioManager.audioData('music', 'titleTune', {}) === false && !menu.menuItems.some((item) => item.t1 == 'MUSIC'), 'no MUSIC: the tune on the bus sounds');
check(AudioManager.CHIP_OPTIONS.chip == 'AY' && AudioManager.CHIP_OPTIONS.clock == 1000000, 'the chip is the AY at 1 MHz');
check(AudioManager.GAME_OPTIONS.chip == 'AY' && AudioManager.GAME_OPTIONS.clock == 1000000 && AudioManager.GAME_OPTIONS.rate*AudioManager.GAME_OPTIONS.lines == 1000000, 'the game\'s bus: the AY, a frame a millisecond, a unit a microsecond');
const played = [], chipWrites = [];
app.audioManager.playSound = (bus, sound, options) => played.push([bus, sound, !!(options && options.repeat)]);
app.audioManager.writeChip = (bus, batch) => chipWrites.push([bus, batch]);
check(app.audioManager.volumeLevel(0) === 0 && app.audioManager.volumeLevel(10) > 0, 'volume levels');


// --- START GAME: the player's name first, then the original's title
app.playerName = 'TESTER';
app.inputEventsManager.needEventForAudio = () => false;
app.model.handleEvent({id: 'startGame'});
check(app.model.id == 'MainModel' && app.model.tape === false, 'START GAME -> the title: '+app.model.id);
let video = app.model.screenEntity.videoRAM;
check(same(video.memory, visible(bytesOf(ORIGINAL.title.video))), 'the title is the original\'s video memory');
check(video.mode === ORIGINAL.title.mode && video.border === ORIGINAL.title.border && same(video.pens, ORIGINAL.title.inks), 'the title: mode, border, pens of the machine');
check(video.columns === ORIGINAL.title.crtc.columns && video.rows === ORIGINAL.title.crtc.rows && video.hsync === ORIGINAL.title.crtc.hsync && video.vsync === ORIGINAL.title.crtc.vsync, 'the title: the picture 32 x 24 where the machine has it');
check(app.model.borderEntity.bkColor === CPCColor.black, 'the title on black');
check(app.worker.posted.length == 0, 'the title does not touch the worker');
for (let i = 0; i < 3; i++) { pump(); }
check(played.length == 1 && played[0].join() == 'sounds,titleTune,true', 'the title plays its tune round after round: '+JSON.stringify(played));
// Escape (and the X of the border) opens the panel OPTIONS, as manicminer; the title goes on under it
{
  const title = app.model;
  check(title.borderEntity.escapeEntity != null, 'the title has the X in its border');
  // the key MUTE SOUNDS of the settings: mutes and does not start the game
  title.handleEvent({id: 'keyPress', key: 's'});
  const muted = app.muted.sounds;
  title.handleEvent({id: 'keyPress', key: 'S'});
  check(app.model === title && muted === true && app.muted.sounds === false && app.muteAction('m') === false
        && JSON.stringify(app.constructor.MUTE_BUSES) == JSON.stringify({kinds: ['sounds'], sounds: ['game', 'sounds']}), 'S on the title mutes the sounds and brings them back, no game');
  title.handleEvent({id: 'keyPress', key: 'Escape'});
  const panel = title.desktopEntity.modalEntity;
  check(app.model === title && panel && panel.id == 'PauseGameEntity' && panel.title == 'OPTIONS' && panel.exitModel == 'MenuModel', 'Escape on the title -> the panel OPTIONS');
  title.handleEvent({id: 'keyPress', key: 'x'});
  check(app.model === title && title.desktopEntity.modalEntity === panel, 'a key under the panel does not start the game');
  panel.handleEvent({id: 'closePauseGame'});
  for (let i = 0; i < 3; i++) { pump(); }
  check(app.model === title && !title.desktopEntity.modalEntity, 'RESUME closes the panel, the title stays');
  title.handleEvent({id: 'keyPress', key: 'Escape'});
  title.desktopEntity.modalEntity.handleEvent({id: 'exitGame'});
}
check(app.model.id == 'MenuModel' && app.model.menuOptions.selection == 0, 'EXIT GAME of the panel -> the menu');

// --- the game: the worker's frames on the screen
app.model.handleEvent({id: 'startGame'});
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'GameModel', 'a key on the title -> the game: '+app.model.id);
const game = app.model;
const initMessage = app.worker.posted.find((message) => message.id == 'init');
check(initMessage && initMessage.session === app.workerSession && initMessage.initData.headless === false && initMessage.initData.passMs === ScreenLayout.PASS_MS && ['cpc/screen'].concat(GAME_DATA).every((name) => initMessage.initData.data[name] !== undefined), 'init of the worker: session, tick, the six data files');
check(initMessage && initMessage.initData.blockingMs === ScreenLayout.BLOCKING_MS && initMessage.initData.immortal === false && initMessage.initData.pokes.length === 0, 'init: the tick of a blocking sequence, no hidden option, no pokes');
check(initMessage && initMessage.initData.room === null, 'init: no room without ?devRoom=');
check(app.worker.imported.length === 3 && app.worker.imported[0].indexOf('roomRenderer.js') === 0 && app.worker.imported[1].indexOf('gameLogic.js') === 0 && app.worker.imported[2].indexOf('gameRules.js') === 0, 'the worker takes roomRenderer.js, gameLogic.js and gameRules.js');
check(initMessage && initMessage.initData.endMs === ScreenLayout.END_MS && JSON.stringify(initMessage.initData.finishedMs) === JSON.stringify(ScreenLayout.FINISHED_MS), 'init: the times of the screens of the end');
check(initMessage && initMessage.initData.seed >= 0 && initMessage.initData.seed <= 0xFFFF, 'init: a seed of 16 bits');
check(game.fps.lastPass === 0 && game.needDraw === false, 'the frame 0 came with init and was drawn on the message');
// ★ CPC-M6: the start silences the chip (`$2FAE`) — four writes at the game's clock 0
check(chipWrites.length == 1 && chipWrites[0][0] == 'game' && chipWrites[0][1].frame === 0 && chipWrites[0][1].writes.length == 4
      && chipWrites[0][1].writes[0].join() == [52, 7, 0xB8].join(), 'the frame 0 silences the chip: '+JSON.stringify(chipWrites[0]));
{
  // ? the prepared sounds: a frame that names one starts it on the bus
  // `sounds` and cuts the game's chip; its writes are not in the stream
  const am = app.audioManager;
  const before = [played.length, chipWrites.length];
  am.hearFrame({clock: 5000, ay: [], ayT: 638610, sounds: ['jingle']});
  check(chipWrites.length == before[1]+1 && chipWrites[before[1]][0] == 'game' && JSON.stringify(chipWrites[before[1]][1].writes) == '[[0,8,0]]',
        'a prepared sound cuts the voice of the game\'s chip');
  am.hearFrame({clock: 5100, ay: [10, 6, 0x0F], ayT: 60, sounds: []});
  check(chipWrites[before[1]+1][1].writes[0][0] > 500000, 'the next frame\'s writes come after the prepared sound');
  am.busy = 0;
  // ? the short sounds of a frame are a prepared sound: made once, kept under its name, mixed into the stream
  const short = [43, 8, 0x00, 120, 0, 0x5F, 197, 1, 0x01, 274, 8, 0x0F];
  const preparedShort = am.frameSound(short);
  check(preparedShort.name == '2b:0800+78:005f+c5:0101+112:080f' && am.effects[preparedShort.name] === preparedShort && am.frameSound(short.slice()) === preparedShort
        && JSON.stringify(preparedShort.writes) == '[[43,8,0],[120,0,95],[197,1,1],[274,8,15]]', 'the short sounds of a frame are prepared once: '+preparedShort.name);
  am.hearFrame({clock: 9000, ay: short, ayT: 300, sounds: []});
  check(chipWrites[chipWrites.length-1][1].frame === 9000 && chipWrites[chipWrites.length-1][1].writes === preparedShort.writes, 'a frame of those sounds is given the prepared writes');
  am.hearFrame({clock: 9000.1, ay: short, ayT: 300, sounds: []});
  check(JSON.stringify(chipWrites[chipWrites.length-1][1].writes) == '[[243,8,0],[320,0,95],[397,1,1],[474,8,15]]', 'after a sound that still runs: the prepared writes later by what is left of it');
  am.busy = 0;
  for (const name of ['jingle', 'noise']) {
    const data = am.audioData('sounds', name, {});
    const want = name == 'jingle' ? 638.61 : 421.59;
    check(data && Array.isArray(data.script) && Math.abs(data.ms-want) < 10 && am.audioData('sounds', name, {}) === data,
          'the prepared '+name+': a script of the chip '+(data && data.ms)+' ms long, made once');
  }
  check(am.audioData('sounds', 'noise', {}).script.reduce((sum, frame) => sum+frame.length, 0) == 18, 'the noise is 18 writes');
  check(played.length == before[0], 'the manager itself starts nothing');
}
const area = game.gameAreaEntity.videoRAM;
check(area.mode === 0 && area.columns === 32 && area.rows === 24 && area.hsync === 42 && same(area.pens, SCREEN.title.inks) && area.border === 0, 'the game: mode 0, 32 x 24, the game\'s pens');
// ★ CPC-M3: the frame 0 is the original's screen after the start, a pass its screen at the end of the pass
const startRoom = game.fps.room;
const original = new Uint8Array(0x4000);
original.set(bytesOf(STAND.start.screen));
const originalWrites = (writes) => { for (let i = 0; i < writes.length; i += 2) { if (writes[i] >= 0xC000) { original[writes[i]-0xC000] = writes[i+1]; } } };
STAND.start.writes.forEach(([address, value]) => originalWrites([address, value]));
check(startRoom === STAND.room && same(area.memory, visible(original)), 'the frame 0 is the original\'s start in the room '+startRoom);
await sleep(ScreenLayout.PASS_MS*3+40);
check(game.fps.lastPass >= 2 && game.fps.lastPass <= 4, 'the worker ticks by itself: pass '+game.fps.lastPass);
for (let i = 0; i < game.fps.lastPass; i++) { originalWrites(STAND.passes[i].writes); }
check(same(area.memory, visible(original)), 'a pass is the original\'s pass: Wally standing in the room');
{
  // ? the running text of the panel is an entity of its own (svision's ScrollTextEntity):
  // the text a room asks for (`frame.text`) runs by itself, the original's is out of the picture
  check(!app.controlsOptions.display && !app.displayOptions && game.textSmooth === true, 'the running text is always the entity\'s: no setting for it');
  const entity = game.textEntity, keptMemory = area.memory;
  check(entity && entity.id == 'ScrollTextEntity' && entity.x == 32 && entity.y == 176 && entity.width == 248 && entity.height == 16 && entity.options.speed == 10
        && game.desktopEntity.entities.indexOf(entity) > game.desktopEntity.entities.indexOf(game.gameAreaEntity),
        'the entity of the running text: the window of the original\'s line over the game\'s picture, 10 ms a pixel');
  const line = 0x1580, picture = new Uint8Array(0x4000);
  picture[line] = 0xC0; picture[line+61] = 0x40; picture[line+62] = 0x80; picture[line-1] = 0x04;
  const text = {id: 3, glyphs: [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]};
  const show = (word) => { const data = {id: 'frame', video: picture.slice(), mode: 0, inks: SCREEN.title.inks, text: word}; const smooth = game.runsText(data); game.gameAreaEntity.textOut = smooth; game.gameAreaEntity.setFrame(data); game.runText(data, smooth); };
  const loop = (ms) => { for (let t = 0; t < ms; t += 20) { app.now += 20; game.loopModel(app.now); } };
  show(null);
  check(!entity.rolling && area.memory[line] === 0 && area.memory[line+61] === 0 && area.memory[line+62] === 0x80 && area.memory[line-1] === 0x04,
        'the original\'s text is out of the picture (62 bytes of its 14 lines), the rest stays');
  show(text);
  const strip = entity.strip;
  check(entity.rolling && strip && strip.width == 32 && strip.height == 16 && entity.penColor === CPCColor.color(SCREEN.title.inks[1]),
        'the text a frame asks for starts: a strip of 2 characters in the colour of the pen 1: '+(strip && strip.width)+' '+entity.penColor);
  const row = (y) => Array.from(strip.bits.subarray(y*32, y*32+32)).join('');
  check(strip && row(0) == '0'.repeat(32) && row(1) == row(0) && row(2) == '1'.repeat(16)+'11'+'0'.repeat(14) && row(3) == row(2)
        && row(4) == '1'.repeat(16)+'0'.repeat(16) && row(15) == row(4),
        'the strip as the original prints it: every bit a point of mode 0, every line twice, the lines 2-15 of 16');
  loop(40);
  check(entity.rolling && Math.abs(entity.position-2) < 0.001, 'the loop moves the text (20 ms = 2 pixels): '+entity.position);
  show({id: 4, glyphs: text.glyphs.slice(0, 8)});
  check(entity.strip === strip, 'another text is refused while one runs');
  show(null);
  loop((248+32)*10);
  check(!entity.rolling, 'the text has run out and no other starts by itself');
  show(text);
  check(entity.rolling && entity.strip === strip && entity.position === 0, 'the room goes on asking: the text runs again');
  show(false);
  check(!entity.rolling && same(area.memory, picture), 'a frame that is not a picture of the game stops the text and is shown whole');
  show(text);
  game.textSmooth = false;
  show(text);
  check(!entity.rolling && same(area.memory, picture), '?devSmooth=0: the frame as the original has it, the entity stands');
  game.textSmooth = true;
  entity.stop();
  area.setMemory(keptMemory);
}
// the controls: only the configured keys, the whole state on a change
const controlsSent = () => app.worker.posted.filter((message) => message.id == 'controls');
let before = controlsSent().length;
game.handleEvent({id: 'keyPress', key: 'ArrowRight'});
check(controlsSent().length == before+1 && controlsSent().pop().right === true && controlsSent().pop().left === false, 'ArrowRight -> right');
game.handleEvent({id: 'keyPress', key: 'ArrowRight'});
check(controlsSent().length == before+1, 'no message without a change');
game.handleEvent({id: 'keyRelease', key: 'ArrowRight'});
// ★ CPC-M3: the game is played — a short press is one step of Wally
const standing = area.memory.slice();
await sleep(ScreenLayout.PASS_MS*2+40);
check(game.fps.room === startRoom && !same(area.memory, standing), 'right -> Wally walks, the room stays');
for (const [key, action] of [['ArrowLeft', 'left'], [' ', 'jump'], ['ArrowUp', 'action'], ['Enter', 'pick1'], ['Shift', 'pick2'], ['GamepadJump', 'jump'], ['GamepadPick2', 'pick2']]) {
  game.handleEvent({id: 'keyPress', key: key});
  check(controlsSent().pop()[action] === true, key+' -> '+action);
  game.handleEvent({id: 'keyRelease', key: key});
  check(controlsSent().pop()[action] === false, key+' released');
}
before = controlsSent().length;
check(game.handleEvent({id: 'keyPress', key: 'q'}) === false && controlsSent().length == before, 'a key that is not configured does nothing');
// a frame of another session does not reach the model
app.worker.onmessage({data: {id: 'frame', session: app.workerSession-1, pass: 999, video: new Uint8Array(0x4000)}});
check(game.fps.lastPass < 999, 'a frame of another session is dropped');
// the key MUTE SOUNDS in the game: no control goes to the worker
{
  const before = app.worker.posted.length;
  game.handleEvent({id: 'keyPress', key: 's'});
  const muted = app.muted.sounds;
  game.handleEvent({id: 'keyPress', key: 's'});
  check(muted === true && app.muted.sounds === false && app.worker.posted.length == before, 'S in the game mutes the sounds and brings them back');
}
// the pause
game.handleEvent({id: 'keyPress', key: 'Escape'});
check(game.desktopEntity.modalEntity && game.desktopEntity.modalEntity.id == 'PauseGameEntity' && app.worker.posted.some((message) => message.id == 'pause'), 'Escape pauses');
const pausedAt = game.fps.lastPass;
await sleep(ScreenLayout.PASS_MS*2+30);
check(game.fps.lastPass === pausedAt, 'the worker stands while paused');
// R-037: the loop draws when the worker does not
game.needDraw = true;
const loopDraws = game.fps.loopDraws;
pump();
check(game.fps.loopDraws == loopDraws+1, 'the model\'s loop draws while the worker is silent');
game.desktopEntity.modalEntity.handleEvent({id: 'closePauseGame'});
for (let i = 0; i < 3; i++) { pump(); }
check(!game.desktopEntity.modalEntity && app.worker.posted.some((message) => message.id == 'continue'), 'RESUME continues');
await sleep(ScreenLayout.PASS_MS*2+30);
check(game.fps.lastPass > pausedAt, 'the worker ticks again');
game.handleEvent({id: 'keyPress', key: 'Escape'});
const left = [];
game.fetchData = (...args) => left.push(args);
game.standing = {percent: 12, steps: 345};
game.desktopEntity.modalEntity.handleEvent({id: 'exitGame'});
check(left.length == 1 && left[0][0] == 'saveGame.db' && left[0][2].score === 12 && left[0][2].completed === 0, 'EXIT GAME: the game left is stored: '+JSON.stringify(left));
check(app.model.id == 'MenuModel' && app.worker.posted[app.worker.posted.length-1].id == 'reset', 'EXIT GAME -> the menu, the worker reset: '+app.model.id);
check(app.gameResult === null && app.score === 0, 'a game left has no result');
const passAfter = game.fps.lastPass;
await sleep(ScreenLayout.PASS_MS*2+30);
check(game.fps.lastPass === passAfter, 'the worker is silent after reset');
// ★ CPC-M3: the last life lost -> the worker's gameOver with the percentage
app.model.handleEvent({id: 'startGame'});
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'GameModel', 'the second game');
app.worker.onmessage({data: {id: 'gameOver', session: app.workerSession-1, won: false, percent: 99}});
check(app.model.id == 'GameModel', 'gameOver of another session is dropped');
// ? the result goes to the hall of fame the moment the game finds its end (`result`), not after the screens of the end
const saved = [];
app.model.fetchData = (...args) => saved.push(args);
app.worker.onmessage({data: {id: 'result', session: app.workerSession, won: false, percent: 15}});
app.worker.onmessage({data: {id: 'result', session: app.workerSession, won: false, percent: 16}});
check(app.model.id == 'GameModel' && app.gameResult && app.gameResult.won === false && app.gameResult.percent === 15 && app.score === 15
      && saved.length == 1 && saved[0][0] == 'saveGame.db' && saved[0][2].score === 15 && saved[0][2].completed === 0, 'result -> stored once, the game goes on: '+JSON.stringify(saved));
app.worker.onmessage({data: {id: 'gameOver', session: app.workerSession, won: false, percent: 15}});
check(app.model.id == 'MainModel' && saved.length == 1, 'gameOver -> the original\'s title: '+app.model.id);
app.setModel('MenuModel');
check(app.model.id == 'MenuModel', 'the title -> the menu');

// --- LOAD TAPE
app.model.handleEvent({id: 'startTapeLoading'});
check(app.model.id == 'TapeLoadingModel', 'LOAD TAPE -> '+app.model.id);
const tape = app.model;
video = tape.screenEntity.videoRAM;
const run = (ms, step) => { for (let t = 0; t < ms && app.model === tape; t += step) { app.now += step; tape.loopModel(app.now); } };
run(100, 10);
check(video.mode === 1 && video.columns === 40 && video.rows === 25 && video.border === TAPE.firmware.border && video.cursorVisible, 'the machine switched on: mode 1, 40 x 25, the cursor');
check(video.rowText(8, app.fonts.cpcFonts8x8, 0).trim() == 'Ready', 'Ready on the screen');
check(tape.borderEntity.bkColor === CPCColor.color(TAPE.firmware.border), 'the border takes the screen\'s border');
run(TapeLoadingModel.PROMPT_MS+5*TapeLoadingModel.KEY_TYPE_MS+100, 10);
check(video.rowText(9, app.fonts.cpcFonts8x8, 0).trim() == 'RUN"' && video.rowText(10, app.fonts.cpcFonts8x8, 0).trim() == TAPE.firmware.pressPlay, 'RUN" and the firmware\'s prompt');
run(TapeLoadingModel.PLAY_MS+TapeLoadingModel.FOUND_MS, 10);
check(video.rowText(11, app.fonts.cpcFonts8x8, 0).trim() == 'Loading PARADISE block 1' && !video.cursorVisible, 'the header of the file');
check(tape.loader === null, 'the loader has not started yet');
run(TapeLoadingModel.FILE_MS, 10);
check(tape.loader !== null && tape.loaderShows === true, 'the tape\'s loader runs');
check(video.mode === 1 && video.columns === 32 && video.rows === 24 && video.hsync === 42 && video.border === 0 && same(video.pens, TAPE.display.picture.inks), 'the loader\'s picture: mode 1, 32 x 24, its pens');
check(video.memory.every((value) => value === 0) && tape.borderEntity.bkColor === CPCColor.black, 'an empty screen and a black border before the picture');
// ★ the picture comes byte by byte: after the pilot and a part of the data
const picture = bytesOf(LOADING.picture);
run(20000, 50);
const part = tape.shown;
check(part > 100 && part < picture.length && tape.loader !== null && tape.loader.phase == 'data', 'a part of the picture after 20 s: '+part+' bytes');
check(same(video.memory.subarray(0, part), picture.subarray(0, part)) && video.memory.subarray(part).every((value) => value === 0), 'the bytes that came are on the screen, the rest is empty');
// the picture's own time: the whole block as on the tape, but for the silence before it
const blockStart = tape.loaderStart;
let finished = false;
for (let t = 0; t < 80000 && app.model === tape && !finished; t += 50) {
  app.now += 50; tape.loopModel(app.now);
  finished = tape.loaderShows === false;
}
const blockMs = app.now-blockStart;
// ★ the tape's block but for the silence before it, and for the bits of the
// hidden parts of the video memory, which are noughts here (a nought is
// the shorter bit)
const shape = TAPE.tape.screen;
const onesOf = (bytes) => bytes.reduce((sum, value) => { for (; value; value >>= 1) { sum += value & 1; } return sum; }, 0);
const tapeData = (shape.onePulses*shape.oneWidth+(shape.dataPulses-shape.onePulses)*shape.zeroWidth)/7000;
const ones = onesOf(picture);
const remakeData = 2*(ones*shape.oneWidth+(picture.length*8-ones)*shape.zeroWidth)/7000;
// … and for what runs out on the tape before that silence
const tail = shape.before.reduce((sum, pair) => sum+pair[0]*pair[1], 0)/7000;
const expected = (shape.us.end-(shape.gap/7-TapeLoadingModel.GAP_US))/1000-tail-(tapeData-remakeData);
check(finished && Math.abs(blockMs-expected) < 200, 'the picture takes as long as on the tape: '+Math.round(blockMs)+' ms, the tape without its hidden bits '+Math.round(expected));
check(blockMs > 55000, 'the picture is whole: '+Math.round(blockMs/1000)+' s');
check(same(video.memory, picture), 'the whole picture is on the screen');
check(video.mode === 1 && same(video.pens, TAPE.display.picture.inks), 'the picture stands while the program loads');
check(tape.loader !== null && tape.loader.params.count === TapeLoadingModel.PROGRAM_BYTES && tape.loader.params.target === TAPE.program.target, 'the second block: the program, shortened');
run(30000, 50);
check(app.model.id == 'MainModel' && app.model.tape === true, 'the program starts: the title: '+app.model.id);
check(same(video.memory, picture), 'the program\'s bytes did not go to the screen');
video = app.model.screenEntity.videoRAM;
check(video.mode === 0 && same(video.memory, visible(bytesOf(ORIGINAL.title.video))) && same(video.pens, TAPE.display.game.inks), 'the title after the tape: mode 0, the game\'s pens');
check(same(TAPE.display.game.inks, SCREEN.title.inks) && JSON.stringify(TAPE.display.game.crtc) == JSON.stringify(SCREEN.title.crtc), 'the display of the tape\'s data is the display of the screen\'s data');
const title = app.model;
// ? one round of the tune, then the menu
const titleFrom = app.now;
while (app.model === title && app.now-titleFrom < 40000) { app.now += 40; pump(); }
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading', 'the title after the tape goes back to the menu, on LOAD TAPE');
check(Math.abs(app.now-titleFrom-app.audioManager.tuneMs('titleTune')) < 200, 'the title after the tape stays a round of the tune: '+(app.now-titleFrom));
{
  // with the sound at nought it stays TAPE_END_MS
  const level = app.audioManager.volume.sounds;
  app.audioManager.volume.sounds = 0;
  app.setModel('TapeTitleModel');
  const silent = app.model, from = app.now;
  while (app.model === silent && app.now-from < 40000) { app.now += 40; pump(); }
  app.audioManager.volume.sounds = level;
  check(app.model.id == 'MenuModel' && Math.abs(app.now-from-MainModel.TAPE_END_MS) < 200, 'the title after the tape without sound: '+(app.now-from));
}
// a key on the title after the tape: the menu, not the game
app.setModel('TapeTitleModel');
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'MenuModel', 'a key on the title after the tape -> the menu');
// a key stops the loading
app.model.handleEvent({id: 'startTapeLoading'});
app.now += 10; app.model.loopModel(app.now);
app.model.handleEvent({id: 'keyPress', key: 'Escape'});
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading', 'Escape stops the loading');
check(app.worker.posted.filter((message) => message.id == 'init').length == 2, 'the tape does not touch the worker: init only for the two games');

// --- the other side: the ZX version's menu offers PLATFORM and goes to CPC
window.appPlatformName = 'zx';
const zxDir = url.pathToFileURL(ROOT+'app/zx/');
const zxPlatform = noCanvas((await import(new URL('appPlatform.js', zxDir))).appPlatform());
const ZX = await import(new URL('gameApp.js', zxDir));
const zxApp = new ZX.GameApp(zxPlatform, 'app', '', '{{}}DEV', false);
zxApp.resizeApp = () => {};
zxApp.fetchData = () => '';
for (const key of ['screen', 'tape', 'loading', 'rooms', 'sprites', 'panel', 'game', 'sound']) {
  store['tw.zx/'+key] = fs.readFileSync(ROOT+'data/zx/'+key+'.json', 'utf8');
}
zxApp.setModel('MenuModel');
const zxMenu = zxApp.model;
const at = zxMenu.menuItems.findIndex((item) => item.event.id == 'switchPlatform');
check(zxMenu.id == 'MenuModel' && at >= 0, 'the ZX menu has PLATFORM: '+at);
check(at >= 0 && zxMenu.menuItems[at].t1 == 'SWITCH TO AMSTRAD CPC', 'the ZX menu names the version it goes to');
const zxLast = zxMenu.menuEntity ? zxMenu.menuEntity.y+zxMenu.menuEntity.itemY(zxMenu.menuItems.length-1)+zxMenu.menuEntity.options.itemHeight : -1;
check(zxMenu.menuEntity && zxMenu.menuEntity.menuEntities.length == zxMenu.menuItems.length && zxLast <= 22*8, 'the ZX menu with PLATFORM fits: '+zxMenu.menuItems.length+' items, to row '+zxLast);
await switchFrom(zxMenu, zxApp, 'zx', 'cpc');

// --- the configuration the server and the build read
const index = fs.readFileSync(ROOT+'index.php', 'utf8');
check(/\$appPlatforms = \['zx', 'cpc'\];/.test(index) && /\$appPrefix = 'tw';/.test(index), 'index.php: $appPlatforms');
const compile = JSON.parse(fs.readFileSync(ROOT+'config/compile.json', 'utf8'));
check(compile.platforms.join() == 'zx,cpc', 'compile.json: platforms');
check(compile.standalone.every((f) => fs.existsSync(ROOT+'app/'+f)), 'compile.json: every standalone file exists');
const appData = fs.readFileSync(ROOT+'db/appData.php', 'utf8');
check(/'cpc' => \['cpc\/screen', 'cpc\/tape', 'cpc\/loading', 'cpc\/rooms', 'cpc\/sprites', 'cpc\/panel', 'cpc\/game', 'cpc\/sound'\]/.test(appData), 'appData.php: the data files of the platform cpc');
check(compile.standalone.includes('cpc/gameWorker.js') && compile.standalone.includes('cpc/roomRenderer.js') && compile.standalone.includes('cpc/gameLogic.js') && compile.standalone.includes('cpc/gameRules.js'), 'compile.json: the worker and its scripts are standalone');
for (const file of fs.readdirSync(ROOT+'app/cpc').filter((name) => name.endsWith('.js'))) {
  const text = fs.readFileSync(ROOT+'app/cpc/'+file, 'utf8');
  for (const match of text.matchAll(/loadDataFiles\(\[([^\]]*)\]/g)) {
    for (const name of match[1].split(',').map((item) => item.trim().replace(/'/g, '')).filter(Boolean)) {
      check(appData.includes("'"+name+"'") && fs.existsSync(ROOT+'data/'+name+'.json'), file+': the data file '+name+' is sent at the start');
    }
  }
  // the stripes of the border are decoration outside the simulation
  check(file == 'borderEntity.js' || !/Math\.random/.test(text), file+': no Math.random');
}
check(fs.existsSync(ROOT+'app/cpc/main.js'), 'the entry point app/cpc/main.js');

console.log('runapp (cpc): '+checks+' kontrol / '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
