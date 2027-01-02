#!/usr/bin/env node
/**
 * Kostra aplikace verze ZX bez prohlížeče: modely se postaví, dialogy se
 * otevřou a zavřou, úvod originálu a LOAD TAPE projdou celé.
 *
 *   ./tools/dumpscreen.py && ./tools/mktape.py && ./tools/mkglobal.py && ./tools/runapp.mjs
 *
 * `app/zx/*.js` se načtou v Node s atrapami prohlížeče (`localStorage`,
 * `document`, `Worker`, plátno) a aplikace se krokuje ručně. Kontroluje se:
 *
 * - start: `ZXResetModel`, bez dat chybový panel, s daty `MenuModel`
 * - menu: sedm položek (s jednou platformou bez `PLATFORM`, se dvěma osm),
 *   kulisa menu originálu bajt po bajtu jako `ScreenComposer.sceneryBBA5`,
 *   položky nad řádkem verze a mimo kulisu
 * - dialogy SOUNDS / SETTINGS / PLAYER NAME, okno gesta pro zvuk, ABOUT,
 *   HALL OF FAME, GAME OVER
 * - **START GAME**: úvod originálu (`mainModel.js`) – 36 obrazovek v časech
 *   `ScreenLayout` proti skladateli, klávesa → hra; Escape → panel OPTIONS → menu
 * - hra: `init` workeru (semínko, `passMs`, `global`), snímek do
 *   `GameAreaEntity`, rámeček, šest ovládání z kláves a gamepadu, R-037,
 *   pauza, EXIT GAME
 * - **LOAD TAPE** (`tapeLoadingModel.js`): psaný příkaz, kroky kazety
 *   v pořadí, zvuky a pruhy rámečku každého kroku, `Program: PARADISE! `,
 *   BASIC (černá obrazovka, `LOADING`), obrázek z událostí `tapeByte`,
 *   po posledním bajtu obrázku šum programu a úvod originálu jako
 *   `TapeTitleModel`, z něj menu klávesou i samo; BREAK
 * - zvuk: bloky kazety z `AudioManager` (hlavička, pilot, šum, turbo blok
 *   s obrázkem a nekonečným šumem), ukázka hlasitosti
 *
 * Nic se nekreslí na skutečné plátno – jak to vypadá, tenhle nástroj neví.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..')+'/';
await import(ROOT+'app/svision/tools/nodeEnv.mjs');
let checks = 0, diffs = 0;
const check = (ok, what) => { checks++; if (!ok) { diffs++; console.log('  ROZDÍL: '+what); } };
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

// --- atrapy prohlížeče
const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.document = {cookie: '', documentElement: {style: {setProperty() {}}}};
Object.defineProperty(globalThis, 'navigator', {value: {onLine: false, getGamepads: () => []}, configurable: true});
const posted = [];
globalThis.Worker = class { constructor(url) { this.url = url; } postMessage(m) { posted.push(m); } };
Object.assign(window, {appPrefix: 'tw', appPlatforms: ['zx'], appPlatformName: 'zx', appName: 'THREE WEEKS IN PARADISE', clientIP: '127.0.0.1', innerHeight: 600,
                       addEventListener() {}, location: {href: ''}});
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));

// TWIP_APP = jiný adresář verze (zkouška nástroje záměrnou chybou: kopie
// `app/zx/` se změněným souborem, vedle ní odkaz `svision` a `version.js`)
const dir = url.pathToFileURL(process.env.TWIP_APP ? path.resolve(process.env.TWIP_APP)+'/' : ROOT+'app/zx/');
const { appPlatform } = await import(new URL('appPlatform.js', dir));
const { GameApp } = await import(new URL('gameApp.js', dir));
const { MenuModel } = await import(new URL('menuModel.js', dir));
const { MainModel } = await import(new URL('mainModel.js', dir));
const { TapeLoadingModel } = await import(new URL('tapeLoadingModel.js', dir));
const { ScreenComposer } = await import(new URL('screenComposer.js', dir));
const { ScreenLayout } = await import(new URL('screenLayout.js', dir));
const { RomLoader } = await import(new URL('romLoader.js', dir));
const { TapeSounds } = await import(new URL('tapeSounds.js', dir));
const { BorderEntity } = await import(new URL('borderEntity.js', dir));
const { ZXColor } = await import(ROOT+'app/svision/js/platform/canvas2D/zx/zxColor.js');

// --- platforma bez plátna
const platform = appPlatform();
check(platform.desktop({}).width == 256 && platform.desktop({}).height == 192, 'plocha 256x192');
platform.initCanvasElement = function (app) { app.element = {clientWidth: 800, clientHeight: 600, width: 800, height: 600}; app.stack.ctx = null; };
const cacheStub = () => new Proxy({}, {get: (t, k) => (k in t ? t[k] : (t[k] = () => false))});
platform.newLayout = () => new Proxy({ratio: 2, paintRect() {}, newDrawingCache(entity, i) { entity.drawingCache = entity.drawingCache || []; entity.drawingCache[i] = cacheStub(); return entity.drawingCache[i]; }},
  {get: (t, k) => (k in t ? t[k] : (typeof k === 'string' ? (t[k] = () => false) : undefined))});

const app = new GameApp(platform, 'app', '', '{{}}DEV', false);
app.resizeApp = () => {};
check(app.model && app.model.id == 'ZXResetModel', 'první model je reset stroje: '+(app.model && app.model.id));
check(posted.length == 0, 'na startu workeru nic nejde');
check(app.worker.url.indexOf('app/zx/gameWorker.js') == 0, 'adresa workeru '+app.worker.url);
check(JSON.stringify(app.controls.keyboard) == JSON.stringify({left: 'ArrowLeft', right: 'ArrowRight', jump: ' ', action: 'ArrowUp', pick1: 'Enter', pick2: 'Shift', music: 'M', sounds: 'S'}), 'výchozí klávesy');
check(app.controlsOptions.touchscreen.halves.stick.zones[0].actions.down === 'stow' && app.controlsOptions.touchscreen.halves.buttons.zones.map((zone) => zone.action+':'+zone.rect.join()).join() == 'jump:0,0,1,1' && !app.controlsOptions.keyboard.keys.some((k) => k.action == 'stow'), 'páčka dotykového displeje dolů = obě kapsy jedním tahem (stow), klávesnice ho nemá');
check(app.controlsOptions.keyboard.keys.map((k) => k.action+'='+k.label).slice(6).join() == 'music=MUTE MUSIC,sounds=MUTE SOUNDS', 'SETTINGS → KEYBOARD: navíc MUTE MUSIC a MUTE SOUNDS');

// --- bez dat: chyba, žádné menu
const errors = console.error; let logged = [];
console.error = (...a) => logged.push(a.join(' '));
app.setModel('MenuModel');
console.error = errors;
check(app.model.id == 'ZXResetModel' && app.model.desktopEntity.modalEntity && app.model.desktopEntity.modalEntity.id == 'ZXErrorEntity', 'bez dat chybový panel přes reset');

// --- s daty: menu
const json = (file) => JSON.parse(fs.readFileSync(ROOT+file, 'utf8'));
const SCREEN = json('data/zx/screen.json'), TAPE = json('data/zx/tape.json'), LOADING = json('data/zx/loading.json'), GLOBAL = json('data/global.json');
store['tw.global'] = JSON.stringify(GLOBAL);
store['tw.zx/screen'] = JSON.stringify(SCREEN);
store['tw.zx/tape'] = JSON.stringify(TAPE);
store['tw.zx/loading'] = JSON.stringify(LOADING);
// zvuk (M6) potřebuje úvod i hra
const SOUND = json('data/zx/sound.json');
store['tw.zx/sound'] = JSON.stringify(SOUND);
// úvodní hudba varianty 128K (COLOURS: NO CLASH)
const TUNE128 = json('data/zx/tune128.json');
store['tw.zx/tune128'] = JSON.stringify(TUNE128);
const GAME_FILES = ['zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game', 'zx/colours'];
const WORKER_FILES = ['zx/sound'].concat(GAME_FILES);
app.fetchData = () => '';
app.setModel('MenuModel');
let menu = app.model;
check(menu.id == 'MenuModel', 'menu: '+menu.id);
check(same(Object.values(app.globalData), Object.values(GLOBAL)) || JSON.stringify(app.globalData) == JSON.stringify(GLOBAL), 'global z localStorage');
check(menu.menuItems.length == 8 && !menu.menuItems.some((item) => item.event.id == 'switchPlatform'), 'jedna platforma: osm položek bez PLATFORM');
check(menu.menuItems.map((item) => item.t1).join() == 'START GAME,PLAYER NAME,HALL OF FAME,SOUNDS,MUSIC,SETTINGS,SHOW TAPE LOADING,ABOUT GAME', 'položky menu');
check(menu.menuEntity && menu.menuEntity.menuEntities.length == 8, 'osm řádků menu');
const scenery = new ScreenComposer(SCREEN);
scenery.sceneryBBA5();
check(menu.sceneryEntity && same(menu.sceneryEntity.videoRAM.bytes, scenery.screen), 'kulisa menu je skladatelova (sceneryBBA5)');
const lastY = menu.menuEntity.y+menu.menuEntity.itemY(7)+menu.menuEntity.options.itemHeight;
check(lastY <= MenuModel.MENU_HEIGHT && MenuModel.MENU_HEIGHT <= menu.versionEntity.y, 'menu končí nad řádkem verze: '+lastY);
// pod položkami, verzí a řádkem remaku kulisa nic nemá
function empty(screen, x0, y0, x1, y1) {
  for (let y = y0; y < y1; y++) {
    for (let col = x0 >> 3; col < (x1+7) >> 3; col++) {
      if (screen[((y & 0xC0) << 5) | ((y & 0x07) << 8) | ((y & 0x38) << 2) | col]) { return false; }
    }
  }
  return true;
}
check(empty(scenery.screen, menu.menuEntity.x, menu.menuEntity.y, menu.menuEntity.x+menu.menuEntity.width, menu.menuEntity.y+menu.menuEntity.height), 'pod položkami je kulisa prázdná');
check(empty(scenery.screen, menu.versionEntity.x, menu.versionEntity.y, menu.versionEntity.x+menu.versionEntity.width, menu.versionEntity.y+8), 'pod verzí je kulisa prázdná');
check(empty(scenery.screen, menu.remakeEntity.x, menu.remakeEntity.y, menu.remakeEntity.x+menu.remakeEntity.width, menu.remakeEntity.y+menu.remakeEntity.height), 'pod řádkem remaku je kulisa prázdná');
// se dvěma platformami přibude PLATFORM
window.appPlatforms = ['zx', 'cpc'];
const two = new MenuModel(app, 'showAbout');
check(two.menuItems.length == 9 && two.menuItems[6].event.id == 'switchPlatform' && two.menuItems[6].t1 == 'SWITCH TO AMSTRAD CPC' && !two.getMenuData(two, 't2', 6), 'dvě platformy: SWITCH TO AMSTRAD CPC je sedmá z devíti: '+two.menuItems[6].t1);
check(two.menuItems[two.menuOptions.selection].event.id == 'showAbout', 'výběr podle události položky');
check(two.menuOptions.itemPitch*9 <= MenuModel.MENU_HEIGHT && menu.menuOptions.itemPitch*8 <= MenuModel.MENU_HEIGHT, 'osm i devět položek se vejde do menu');
check(menu.versionEntity.x == menu.menuEntity.x+menu.menuOptions.leftMargin+menu.menuOptions.t1LeftMargin && menu.versionEntity.fonts === menu.menuOptions.fonts, 'verze začíná, kde text položek, a má font menu');
check(menu.getMenuData(menu, 't2', 4) == menu.volumeText(app.audioManager.volume.music), 'MUSIC ukazuje hlasitost hudby');
window.appPlatforms = ['zx'];

const pump = (ms) => { app.now += ms || 10; app.model.loopModel(app.now); };
// --- PLAYER NAME je obrazovka jako SETTINGS: panel jména svision vyplní panel modelu
for (const [event, id, auto, back] of [['setPlayerName', 'PlayerNameModel', false, 'setPlayerName'], ['startGame', 'NewPlayerModel', true, 'startGame']]) {
  app.playerName = auto ? '' : 'TESTER';
  app.model.handleEvent({id: event});
  check(app.model.id == id, event+' -> '+app.model.id);
  for (let i = 0; i < 5; i++) { pump(); }
  const model = app.model, entity = model.playerNameEntity;
  check(entity && entity.id == 'ZXPlayerNameEntity' && entity.autoStartGame === auto && entity.x == 0 && entity.y == 32 && entity.width == model.panelWidth && entity.y+entity.height == model.panelHeight-8 && entity.bkColor === false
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
app.playerName = 'TESTER';
app.inputEventsManager.needEventForAudio = () => true;
menu.handleEvent({id: 'startGame'});
const wait = menu.desktopEntity.modalEntity;
check(wait && wait.contentEntity.id == 'ZXWaitForAudioEventEntity', 'START GAME bez gesta: okno gesta pro zvuk');
wait.close(); pump();
app.inputEventsManager.needEventForAudio = () => false;

// --- obrazovky z menu
// ukázka MUSIC je začátek hudby hry: její data má obrazovka MUSIC už tady (ostatní data hry až níž)
store['tw.zx/game'] = JSON.stringify(json('data/zx/game.json'));
for (const [event, id] of [['showAbout', 'AboutModel'], ['showHallOfFame', 'HallOfFameModel'], ['setSettings', 'SettingsModel'], ['setSounds', 'SoundsModel'], ['setMusic', 'MusicModel']]) {
  app.model.handleEvent({id: event});
  check(app.model.id == id, event+' -> '+app.model.id);
  pump();
  if (id == 'SettingsModel') {
    // ? SETTINGS je obrazovka: panel svision vyplní panel modelu (od 0, 0, celá šířka, výška až k trávě)
    const model = app.model, entity = model.settingsEntity;
    check(entity && entity.id == 'ZXSettingsEntity' && entity.x == 0 && entity.y == 32 && entity.width == model.panelWidth && entity.y+entity.height == model.panelHeight-8 && model.panelHeight == 23*8 && model.panelEntity.entities.some((e) => e.text == 'SETTINGS' && e.y == 16) && entity.parentEntity === model.panelEntity && model.sceneryEntity,
          'SETTINGS: nadpis na řádku 2, panel svision pod ním přes celou šířku až k trávě');
    entity.handleEvent({id: 'closeSettings'});
    for (let i = 0; i < 3 && app.model === model; i++) { pump(); }
  } else if (id == 'SoundsModel' || id == 'MusicModel') {
    // ? SOUNDS a MUSIC jsou obrazovky jako SETTINGS: panel hlasitosti svision vyplní panel modelu
    const model = app.model, entity = model.volumeEntity, title = id == 'SoundsModel' ? 'SOUNDS' : 'MUSIC', bus = title.toLowerCase();
    check(entity && entity.id == 'ZXVolumeEntity' && entity.bus == bus && entity.control.cookie == (bus == 'sounds' ? 'audioBusSoundsLevel' : 'audioBusMusicLevel') && entity.control.sampleSound == (bus == 'sounds' ? 'volumeSample' : 'musicSample')
          && entity.x == 0 && entity.y == 32 && entity.width == model.panelWidth && entity.y+entity.height == model.panelHeight-8 && entity.bkColor === false && model.panelEntity.entities.some((e) => e.text == title && e.y == 16) && entity.parentEntity === model.panelEntity && model.sceneryEntity,
          title+': nadpis na řádku 2, panel hlasitosti svision pod ním přes celou šířku až k trávě');
    const closed = [], closeBus = app.audioManager.closeBus;
    app.audioManager.closeBus = (b) => { closed.push(b); };
    entity.handleEvent({id: 'closeVolume'});
    app.audioManager.closeBus = closeBus;
    check(closed.join() == bus, title+': CLOSE zavře sběrnici ukázky');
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
  check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == event, id+' zpět do menu na svou položku');
}

// --- START GAME: úvod originálu; ? s COLOURS: ORIGINAL hraje hudbu 48K
posted.length = 0;
app.displayOptions.colours = 'original';
app.model.handleEvent({id: 'startGame'});
let main = app.model;
check(main.id == 'MainModel' && main.tape === false, 'START GAME -> úvod originálu: '+main.id);
check(posted.length == 0, 'úvod worker nestartuje');
const wanted = new ScreenComposer(SCREEN);
wanted.titleF6A6();
const shown = (model) => model.screenEntity.videoRAM.bytes;
check(same(shown(main), wanted.screen), 'úvod: smazaná obrazovka a tráva ($F6A6)');
check(main.borderEntity.bkColor == main.desktopEntity.bkColor && /^#0{6}/.test(main.borderEntity.bkColor), 'úvod: černý rámeček: '+main.borderEntity.bkColor);
// obrazovky v časech originálu; ? hudba od první, cvakání originálu není, gorila běží dál
const heardIntro = [];
{
  const send = main.sendEvent.bind(main);
  main.sendEvent = (delay, event) => {
    if (event.id == 'playSound') { heardIntro.push([app.now+delay, event.bus, event.sound, event.options && event.options.repeat]); }
    return send(delay, event);
  };
}
// ? SPECIAL KEYS originálu (řádky 19–23) v obraze nejsou – remake je píše vlastní entitami
const keyless = (screen) => { const copy = screen.slice(); for (let row = 19; row <= 23; row++) { for (let line = 0; line < 8; line++) { const at = (row >> 3)*0x800+(row & 7)*32+line*0x100; copy.fill(0, at, at+32); } } return copy; };
const start = app.now;
const times = [];
let last = Buffer.from(shown(main)).toString('hex'), phases = 0, okScreens = true;
for (let t = 0; t < 30000; t += 1) {
  app.now += 1; main.loopModel(app.now);
  const now = Buffer.from(shown(main)).toString('hex');
  if (main.round*2+main.phase-1 !== phases) {
    phases = main.round*2+main.phase-1;
    times.push(app.now-start);
    wanted.titlePhaseF7AF(main.phase);
    okScreens = okScreens && same(shown(main), keyless(wanted.screen)) && !same(shown(main), wanted.screen);
    last = now;
  }
}
check(times.length > 2*ScreenLayout.TITLE_ROUNDS+20, 'úvod: gorila běží i po 18 kolech originálu, fází je '+times.length);
check(okScreens, 'úvod: každá fáze je skladatelova obrazovka bez SPECIAL KEYS originálu');
{
  // texty remaku tučným fontem ROM v barvách a na místech originálu: dvojtečka ve sloupci 3, text od sloupce 5
  const texts = main.desktopEntity.entities.filter((entity) => entity.id == 'TextEntity' || entity.constructor.name == 'TextEntity');
  const at = (entity) => [entity.x/8, entity.y/8, entity.width/8, entity.text, entity.options.align].join('|');
  check(texts.length == 8 && texts.every((entity) => entity.fonts === app.fonts.zxFonts8x8Bold && entity.height == 8)
        && texts.map(at).join(' ') == '0|19|7|SPECIAL|left 1|20|5|KEYS:|left 0|21|6|ESC:|right 6.5|21|25.5|PAUSE THE GAME.|left 0|22|6|S:|right 6.5|22|25.5|TURN SOUND IN GAME ON/OFF.|left 0|23|6|M:|right 6.5|23|25.5|TURN MUSIC IN GAME ON/OFF.|left',
        'SPECIAL KEYS remaku: '+texts.map(at).join(' '));
  check(texts[0].penColor === ZXColor.color(15) && texts[1].penColor === texts[0].penColor && texts.slice(2).every((entity) => entity.penColor === ZXColor.color(13)) && main.keyEntities.length == 3
        && main.keyEntities.every((entity, i) => entity === texts[2+2*i]),
        'SPECIAL KEYS remaku: nadpis jasně bílý, řádky jasně azurové jako originál; klávesy mají své entity: '+texts.map((entity) => entity.penColor).join(' '));
  {
    // klávesy jsou z nastavení: přemapované se vypíšou, jak je ukazuje SETTINGS
    const kept = Object.assign({}, app.controls.keyboard);
    app.controls.keyboard.sounds = ' ';
    app.controls.keyboard.music = 'ArrowLeft';
    const again = new main.constructor(app);
    again.composer = main.composer; again.screenEntity = main.screenEntity; again.desktopEntity = main.desktopEntity; again.round = 1;
    const count = main.desktopEntity.entities.length;
    again.show();
    const added = main.desktopEntity.entities.slice(count).map((entity) => entity.text);
    check(added[4] == 'SPACE:' && added[6] == '←:' && again.keyEntities[1].width == 48, 'SPECIAL KEYS remaku: klávesy z nastavení: '+added.join(' | '));
    main.desktopEntity.entities.length = count;
    app.controls.keyboard = kept;
  }
}
check(Math.abs(times[0]-ScreenLayout.TITLE_FIRST_MS) <= 2, 'úvod: první fáze po '+ScreenLayout.TITLE_FIRST_MS+' ms, je '+times[0]);
let cadence = true;
for (let i = 1; i < times.length; i++) {
  cadence = cadence && Math.abs(times[i]-times[i-1]-ScreenLayout.TITLE_PHASE_MS[(i-1) & 1]) <= 2;
}
check(cadence, 'úvod: fáze se střídají po 419 a 520 ms');
check(Math.abs(times[35]-16550) < 60, 'úvod: 36. fáze po 16,5 s, je '+times[35]);
check(app.model === main, 'úvod čeká na klávesu');
{
  // zvuk úvodu: ? žádné cvakání, s první fází pomlka hudby a kolo hudby dokola
  const am = app.audioManager;
  check(heardIntro.every((item) => item[1] == 'music' && item[2] != 'introClick'), 'úvod: jen hudba sběrnicí music, cvakání není');
  const rest = heardIntro.find((item) => item[2] == 'titleRest'), tune = heardIntro.find((item) => item[2] == 'titleTune');
  check(rest && Math.abs(rest[0]-start-times[0]) <= 2, 'úvod: hudba začíná s první fází');
  check(tune && tune[3] === true && Math.abs(tune[0]-rest[0]-am.titleMs('titleRest')) <= 2, 'úvod: po pomlce kolo hudby dokola');
  check(heardIntro.length == 2, 'úvod: pomlka a hudba, nic dalšího: '+heardIntro.length);
  const rate = am.getSampleRate();
  const click = am.audioData('title', 'introClick', false), round = am.audioData('title', 'titleTune', false), pause = am.audioData('title', 'titleRest', false);
  check(click && click.sampleRate == rate && Math.abs(click.samples.length/rate-0.198) < 0.001, 'efekt 7 jako vzorky: 198 ms');
  check(round && Math.abs(round.samples.length/rate-17.983) < 0.001 && round === am.audioData('title', 'titleTune', false), 'kolo hudby jako vzorky: 17,98 s, vyrobené jednou');
  check(pause && Math.abs(am.titleMs('titleRest')-140.6) < 0.2, 'pomlka hudby: 140,6 ms, je '+am.titleMs('titleRest').toFixed(2));
  let peak = 0, mean = 0;
  for (const value of round.samples) { peak = Math.max(peak, Math.abs(value)); mean += value; }
  check(peak > 0.3 && peak <= 1 && Math.abs(mean/round.samples.length) < 0.01, 'vzorky hudby: výkmit '+peak.toFixed(2)+', střed '+(mean/round.samples.length).toFixed(4));
  check(am.audioData('title', 'cosi', false) === false, 'neznámý zvuk sběrnice title není');
  // hlasitost hudby: vlastní posuvník, sběrnice music / tune128 / gameMusic
  const sample = am.audioData('music', 'musicSample', false);
  check(sample && Math.abs(sample.samples.length/rate-5.76) < 0.001 && sample === am.audioData('music', 'musicSample', false)
        && sample.samples.some((value) => Math.abs(value) > 0.3),
        'ukázka MUSIC je začátek hudby hry, 36 kroků = 5,76 s: '+(sample ? (sample.samples.length/rate).toFixed(2) : '?')+' s');
  delete store['tw.zx/game'];
  const kept = [am.volume.sounds, am.volume.music];
  am.volume.sounds = 3; am.volume.music = 8;
  check(['music', 'tune128', 'gameMusic'].every((bus) => am.busVolume(bus) === am.volumeLevel(8)) && ['title', 'game', 'sounds'].every((bus) => am.busVolume(bus) === am.volumeLevel(3)),
        'hlasitost: music, tune128 a gameMusic podle MUSIC, ostatní podle SOUNDS');
  [am.volume.sounds, am.volume.music] = kept;
}
// Escape (i X v rámečku) otevře panel OPTIONS jako Manic Miner; úvod pod ním běží dál
const leaveTitle = (model) => {
  model.handleEvent({id: 'keyPress', key: 'Escape'});
  model.desktopEntity.modalEntity.handleEvent({id: 'exitGame'});
};
check(main.borderEntity.escapeEntity != null, 'úvod: X v rámečku');
{
  // klávesy MUTE MUSIC a MUTE SOUNDS z nastavení: tlumí a hru nespustí
  main.handleEvent({id: 'keyPress', key: 'm'});
  const music = app.muted.music;
  main.handleEvent({id: 'keyPress', key: 'S'});
  check(app.model === main && music === true && app.muted.sounds === true, 'úvod: M a S tlumí hudbu a zvuky, hra nezačne');
  main.handleEvent({id: 'keyPress', key: 'M'});
  main.handleEvent({id: 'keyPress', key: 's'});
  check(app.model === main && app.muted.music === false && app.muted.sounds === false, 'úvod: M a S podruhé hudbu a zvuky vrátí');
  check(app.muteAction('M') == 'music' && app.muteAction('s') == 'sounds' && app.muteAction('x') === false && app.muteAction('Escape') === false
        && JSON.stringify(app.constructor.MUTE_BUSES) == JSON.stringify({kinds: ['music', 'sounds'], music: ['gameMusic', 'music', 'tune128'], sounds: ['sounds']}), 'klávesy ztlumení a jejich sběrnice');
}
main.handleEvent({id: 'keyPress', key: 'Escape'});
{
  const panel = main.desktopEntity.modalEntity;
  check(app.model === main && panel && panel.id == 'PauseGameEntity' && panel.title == 'OPTIONS' && panel.exitModel == 'MenuModel', 'úvod: Escape otevře panel OPTIONS');
  main.handleEvent({id: 'keyPress', key: 'x'});
  main.handleEvent({id: 'keyPress', key: 'GamepadExit'});
  check(app.model === main && main.desktopEntity.modalEntity === panel, 'úvod: klávesa pod panelem hru nespustí');
  panel.handleEvent({id: 'changeMusicState'});
  check(app.muted.music === true, 'úvod: MUSIC panelu ztlumí hudbu');
  panel.handleEvent({id: 'changeMusicState'});
  panel.handleEvent({id: 'closePauseGame'});
  for (let t = 0; t < 3; t += 1) { app.now += 1; main.loopModel(app.now); }
  check(app.muted.music === false && app.model === main && !main.desktopEntity.modalEntity, 'úvod: RESUME panel zavře a úvod zůstává');
  leaveTitle(main);
}
check(app.model.id == 'MenuModel', 'úvod: EXIT GAME panelu zpět do menu');
app.displayOptions.colours = 'no clash';
{
  // ? COLOURS: NO CLASH: s první fází hudba varianty 128K – AY, bez pomlky, dokola
  app.model.handleEvent({id: 'startGame'});
  const model = app.model, from = app.now, heard = [], opened = [];
  const send = model.sendEvent.bind(model);
  model.sendEvent = (delay, event) => {
    if (event.id == 'playSound') { heard.push([app.now+delay, event.bus, event.sound, event.options && event.options.repeat]); }
    if (event.id == 'openAudioBus') { opened.push(event.bus); }
    return send(delay, event);
  };
  for (let t = 0; t < 30000; t += 1) { app.now += 1; model.loopModel(app.now); }
  const am = app.audioManager;
  const tune = heard.find((item) => item[2] == 'titleTune128');
  check(tune && tune[1] == 'tune128' && tune[3] === true && Math.abs(tune[0]-from-ScreenLayout.TITLE_FIRST_MS) <= 2,
        'COLOURS: NO CLASH – s první fází hudba 128K dokola sběrnicí tune128');
  check(heard.length == 1 && opened.includes('tune128') && !opened.includes('title'), 'COLOURS: NO CLASH – hudba 128K, nic dalšího: '+heard.length);
  check(model.round > ScreenLayout.TITLE_ROUNDS+10, 'COLOURS: NO CLASH – gorila běží dál: kolo '+model.round);
  const script = am.audioData('tune128', 'titleTune128', false);
  check(script && script.script.length == 2095 && Math.abs(am.tune128Ms()-20950) < 0.001 && script === am.audioData('tune128', 'titleTune128', false),
        'kolo hudby 128K jako skript čipu: 2095 snímků, 20,95 s, vyrobené jednou');
  check(script && script.script.reduce((sum, frame) => sum+frame.length, 0) == 899, 'skript hudby 128K má 899 zápisů');
  const options = am.constructor.TUNE128_OPTIONS;
  check(options.chip == 'AY' && options.clock == 1773450 && options.rate*options.lines == 3546900, 'sběrnice tune128: AY s hodinami stroje 128K, jednotka T-stav');
  check(am.audioData('tune128', 'cosi', false) === false, 'neznámý zvuk sběrnice tune128 není');
  check(app.model === model, 'úvod s hudbou 128K čeká na klávesu');
  leaveTitle(model);
}
{
  // ? COLOURS: NO CLASH bez AudioWorkletu: sběrnice čipu selže a hraje hudba 48K
  app.model.handleEvent({id: 'startGame'});
  const model = app.model, heard = [];
  const send = model.sendEvent.bind(model);
  model.sendEvent = (delay, event) => {
    if (event.id == 'playSound') { heard.push([event.bus, event.sound]); }
    return send(delay, event);
  };
  for (let t = 0; t < 500; t += 1) { app.now += 1; model.loopModel(app.now); }
  check(model.tune128 === true && heard.some((item) => item[0] == 'tune128'), 'COLOURS: NO CLASH – úvod hraje hudbu 128K');
  heard.length = 0;
  // (nástroj nemá AudioContext vůbec; tady ho na okamžik má a čip selže)
  const ctx = app.audioManager.ctx;
  app.audioManager.ctx = {sampleRate: app.audioManager.getSampleRate()};
  model.handleEvent({id: 'unsupportedAudioBus', bus: 'tune128'});
  app.audioManager.ctx = ctx;
  for (let t = 0; t < 30000; t += 1) { app.now += 1; model.loopModel(app.now); }
  const am = app.audioManager;
  check(am.chipless === true, 'bez AudioWorkletu: správce zvuku ví, že čip nehraje');
  check(!heard.some((item) => item[0] == 'tune128') && heard.some((item) => item[1] == 'titleRest') && heard.some((item) => item[1] == 'titleTune'),
        'bez AudioWorkletu: místo hudby 128K hraje hudba 48K');
  leaveTitle(model);
  // a příště už sběrnici čipu ani neotvírá
  app.model.handleEvent({id: 'startGame'});
  const next = app.model, opened = [];
  const send2 = next.sendEvent.bind(next);
  next.sendEvent = (delay, event) => { if (event.id == 'openAudioBus') { opened.push(event.bus); } return send2(delay, event); };
  for (let t = 0; t < 500; t += 1) { app.now += 1; next.loopModel(app.now); }
  check(next.tune128 === false && !opened.includes('tune128'), 'bez AudioWorkletu: další úvod jde rovnou s hudbou 48K');
  leaveTitle(next);
  check(am.chipFailed === true && am.unsupportedAudioBus === false, 'selhání čipu neříká nic o AudioWorkletu: ostatní sběrnice jím neřídí a cookie ho nenese');
  am.chipless = false;
  am.chipFailed = false;
  am.unsupportedAudioBus = false;
}
check(app.model.menuOptions.selection === 0, 'z úvodu zpět na START GAME');
app.model.handleEvent({id: 'startGame'});
main = app.model;
pump(300);

// --- hra bez dat hry: chyba, worker nestartuje
posted.length = 0;
console.error = (...a) => logged.push(a.join(' '));
main.handleEvent({id: 'keyPress', key: 'x'});
console.error = errors;
check(!posted.some((m) => m.id == 'init') && app.model.desktopEntity.modalEntity && app.model.desktopEntity.modalEntity.id == 'ZXErrorEntity', 'hra bez dat místností: chybový panel, worker nestartuje');
GAME_FILES.forEach((name) => { store['tw.'+name] = JSON.stringify(json('data/'+name+'.json')); });
app.setModel('MenuModel');
app.model.handleEvent({id: 'startGame'});
main = app.model;
pump(300);

// --- hra
posted.length = 0;
main.handleEvent({id: 'keyPress', key: 'x'});
const game = app.model;
check(game.id == 'GameModel', 'klávesa v úvodu -> hra: '+game.id);
const init = posted.find((m) => m.id == 'init');
check(init && init.session === app.workerSession && init.initData.passMs == ScreenLayout.PASS_MS && init.initData.headless === false
      && init.initData.seed >= 0 && init.initData.seed <= 0xFFFF && init.initData.room === null
      && init.initData.blockingMs == ScreenLayout.BLOCKING_MS && Array.isArray(init.initData.pokes) && init.initData.pokes.length == 0,
      'zpráva init: relace, tik, tik blokující sekvence, semínko, žádné zápisy do dat');
check(init && init.initData.endMs === ScreenLayout.END_MS && init.initData.immortal === false
      && JSON.stringify(init.initData.finishedMs) == JSON.stringify(ScreenLayout.FINISHED_MS) && ScreenLayout.FINISHED_MS[0x02EE] > 0 && ScreenLayout.FINISHED_MS[0x0DAC] > 0,
      'zpráva init: doba obrazovky konce, časy závěru, bez schované volby');
check(init && WORKER_FILES.every((name) => JSON.stringify(init.initData.data[name]) == JSON.stringify(json('data/'+name+'.json'))), 'zpráva init nese šest souborů dat hry (i zvuk a barvy)');
check(init && init.initData.music === true, 'zpráva init: hudba zapnutá (výchozí MUSIC: ON)');
{
  // font pro worker = font, který skladatel klade na místo fontu ROM
  const composer = new ScreenComposer(SCREEN);
  check(init && init.initData.font.length == 768 && init.initData.font.every((value, index) => value === composer.memory[0x3D00+index]), 'zpráva init nese font ROM (768 B)');
}
const CONTROLS = ['left', 'right', 'jump', 'action', 'pick1', 'pick2', 'stow'];
check(posted.some((m) => m.id == 'controls' && CONTROLS.every((key) => m[key] === false)), 'po init jde stav šesti ovládání a stow');
const screen = new Uint8Array(6912);
screen[0] = 0xAA; screen[0x1800] = 0x46;
let drawn = 0; game.drawModel = () => { drawn++; };
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, screen: screen, border: 5, room: 0}});
check(drawn == 1 && game.needDraw === false, 'snímek kreslí a shodí needDraw (R-037)');
check(same(game.gameAreaEntity.videoRAM.bytes, screen), 'videopaměť snímku v GameAreaEntity');
check(game.borderEntity.bkColor === ZXColor.color(5) && ZXColor.color(5) !== ZXColor.color(0) && game.borderEntity.bkColor == game.desktopEntity.bkColor, 'rámeček ze snímku (5): '+game.borderEntity.bkColor);
{
  // vrstva Wallyho (COLOURS: NO CLASH): jeho buňky dostanou atribut kulis, jeho body jdou barevnou rovinou
  const wally = {cells: [5, 0x44], points: [40, 0x18]};
  const picture = new Uint8Array(6912);
  picture[40] = 0x3C; picture[0x1800+5] = 0x46;
  const ram = game.gameAreaEntity.videoRAM;
  check(app.displayOptions.colours == 'no clash', 'výchozí COLOURS: NO CLASH');
  app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 1, screen: picture.slice(), border: 5, room: 0, wally: {cells: [0x1800+5, 0x44], points: wally.points}}});
  check(ram.bytes[0x1800+5] === 0x44 && ram.bytes[40] === 0x3C, 'COLOURS: NO CLASH – buňka Wallyho má atribut kulis');
  check(ram.inkPlane && ram.inkPlane.some((value) => value !== 0 && value !== undefined && value !== null), 'COLOURS: NO CLASH – body Wallyho v barevné rovině');
  app.displayOptions.colours = 'original';
  app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 2, screen: picture.slice(), border: 5, room: 0, wally: {cells: [0x1800+5, 0x44], points: wally.points}}});
  check(same(ram.bytes, picture), 'COLOURS: ORIGINAL – videopaměť snímku beze změny');
  app.displayOptions.colours = 'no clash';
  check(JSON.stringify(app.controlsOptions.display.rows) == JSON.stringify([{id: 'colours', label: 'COLOURS', values: ['no clash', 'original']}]), 'SETTINGS > DISPLAY má jen řádek COLOURS');
}
{
  // ? běžící text panelu je vlastní entita (ScrollTextEntity svision): text, o který
  // místnost žádá (`frame.text`), běží konstantní rychlostí sám, text originálu je z obrazu pryč
  const entity = game.textEntity, ram = game.gameAreaEntity.videoRAM;
  const line = 0x11C0, picture = new Uint8Array(6912);
  picture[line+1] = 0xFF; picture[line+15] = 0x3C; picture[line+30] = 0xFF; picture[line+31] = 0x81; picture[line] = 0x42;
  picture[0x1800+22*32+2] = 0x44;
  // ? worker posílá znaky; pruh je z připraveného tučného fontu ROM (GameApp.boldFont)
  const text = {id: 3, text: 'Ag ©'};
  const bold = app.fonts.zxFonts8x8Bold, rom = app.fonts.zxFonts8x8Mono;
  check(bold && !bold.proportional && app.fonts.zxFonts8x8Menu.proportional && bold.fontsData !== rom.fontsData
        && Array.from(' Ag£©~').every((char) => Array.from(bold.glyphBytes(char)).every((bits, i) => bits === ((rom.glyphBytes(char)[i] | (rom.glyphBytes(char)[i] << 1)) & 0xFF))),
        'tučný font ROM je připravený předem: `bits | bits << 1`, font běžícího textu');
  // ? font vlastních obrazovek remaku je sada Labyrinth Games: velká písmena a číslice jako tučný font ROM (o bod vpravo), malá písmena vlastní, grafika hry nahrazená tučným fontem ROM
  const menuFont = app.fonts.zxFonts8x8Menu;
  check(Array.from('AEGSZ0189').every((char) => Array.from(menuFont.glyphBytes(char)).every((bits, i) => bits === bold.glyphBytes(char)[i] >> 1))
        && Array.from('aegk').every((char) => Array.from(menuFont.glyphBytes(char)).some((bits, i) => bits !== bold.glyphBytes(char)[i] && bits !== bold.glyphBytes(char)[i] >> 1))
        && Array.from('!#$%&\'@\\_').every((char) => Array.from(menuFont.glyphBytes(char)).every((bits, i) => bits === bold.glyphBytes(char)[i])) && menuFont.charsSpacing == 1,
        'font menu: Labyrinth Games – velká a číslice tučný font ROM, malá vlastní, znaky s grafikou z tučného fontu ROM');
  let pass = 20;
  const send = (word) => app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: pass++, screen: picture.slice(), border: 5, room: 0, text: word}});
  const loop = (ms) => { for (let t = 0; t < ms; t += 20) { app.now += 20; game.loopModel(app.now); } };
  check(entity && entity.id == 'ScrollTextEntity' && entity.x == 16 && entity.y == 176 && entity.width == 224 && entity.height == 16 && entity.options.speed == 10
        && game.desktopEntity.entities.indexOf(entity) > game.desktopEntity.entities.indexOf(game.gameAreaEntity),
        'entita běžícího textu: okno sloupců 2–29 řádků 22–23 nad obrazem hry, 10 ms na bod');
  check(!('scrolling' in app.displayOptions) && game.textSmooth === true, 'běžící text jde vždy entitou, nastavení na to není');
  send(null);
  check(!entity.rolling && ram.bytes[line+1] === 0 && ram.bytes[line+15] === 0 && ram.bytes[line+30] === 0 && ram.bytes[line] === 0x42 && ram.bytes[line+31] === 0x81,
        'text originálu je z obrazu pryč (sloupce 1–30 jeho 14 linek), okolí zůstává');
  send(text);
  const strip = entity.strip;
  check(entity.rolling && strip && strip.width == 64 && strip.height == 16 && entity.penColor === ZXColor.color(12),
        'text, o který snímek žádá, se rozběhne: pruh 4 znaků, jasně zelený: '+(strip && strip.width)+' '+entity.penColor);
  {
    // pruh spočítaný tady z bajtů fontu ROM pravidlem originálu (★ tučnění jde doleva, linky 0 a 15 se neposouvají)
    const wanted = new Uint8Array(64*16);
    Array.from(text.text).forEach((char, at) => rom.glyphBytes(char).forEach((bits, line) => {
      const wide = (bits | (bits << 1)) & 0xFF;
      for (let bit = 0; bit < 8; bit++) {
        if (wide & (0x80 >> bit)) { for (const y of [line*2, line*2+1]) { if (y >= 1 && y <= 14) { wanted.fill(1, y*64+at*16+bit*2, y*64+at*16+bit*2+2); } } }
      }
    }));
    let lit = 0;
    for (const value of wanted) { lit += value; }
    check(strip && lit > 100 && same(strip.bits, wanted) && !strip.bits.subarray(0, 64).some((v) => v) && !strip.bits.some((v, i) => v && (i % 64) >= 32 && (i % 64) < 48),
          'pruh jako tisk originálu: tučně, každý bod dvakrát, linky 1–14 ze 16, mezera prázdná ('+lit+' bodů)');
  }
  drawn = 0;
  game.needDraw = false;
  loop(40);
  check(entity.rolling && Math.abs(entity.position-2) < 0.001 && drawn == 2, 'smyčka text posouvá (20 ms = 2 body) a kreslí: '+entity.position+' kresleno '+drawn);
  send({id: 4, text: 'B'});
  check(entity.strip === strip, 'jiný text za běhu se nebere');
  send(null);
  check(entity.rolling, 'bez žádosti běžící text dobíhá');
  loop((224+64)*10);
  check(!entity.rolling, 'po šířce okna a pruhu text doběhl a další sám nezačne');
  send(text);
  check(entity.rolling && entity.strip === strip && entity.position === 0, 'místnost žádá dál – text běží znovu od pravého okraje (pruh z mezipaměti)');
  game.desktopEntity.modalEntity = {loopEntity() {}};
  loop(60);
  check(entity.position === 0 && entity.frozen, 'pauza text drží');
  game.desktopEntity.modalEntity = null;
  loop(40);
  check(entity.position > 0, 'a po pauze běží dál');
  send(false);
  check(!entity.rolling && same(ram.bytes, picture), 'snímek, který není obrazem hry (konec), text zastaví a je vidět celý');
  send(text);
  game.textSmooth = false;
  send(text);
  check(!entity.rolling && same(ram.bytes, picture), '?devSmooth=0 – snímek jako originál, entita neběží');
  game.textSmooth = true;
}
{
  // zvuk snímku: worker zvuky jmenuje, model je spouští událostí a data
  // má AudioManager připravená (operátor 2026-12-25, jako Manic Miner)
  const am = app.audioManager;
  const game = app.model;
  const heard = [];
  const sendEvent = game.sendEvent;
  game.sendEvent = (delay, event) => {
    if (event.id == 'playSound' || event.id == 'stopAudioBus') { heard.push([event.id, event.bus, event.sound, event.options && event.options.repeat]); }
  };
  const frame = (extra) => app.worker.onmessage({data: Object.assign({id: 'frame', session: app.workerSession, screen: screen.slice(), border: 5, room: 0, music: true}, extra)});
  game.tunePlays = false;
  frame({pass: 3, clock: 240, sounds: [], beeperT: 0});
  check(heard.length == 1 && heard[0].join() == 'playSound,gameMusic,gameTune,true', 'první snímek hry pustí hudbu hry dokola na sběrnici gameMusic: '+heard.join(' | '));
  frame({pass: 4, clock: 320, sounds: ['effect3'], beeperT: 155295});
  check(heard.length == 2 && heard[1].slice(0, 3).join() == 'playSound,sounds,game:effect3', 'zvuk snímku je událost playSound na sběrnici sounds');
  frame({pass: 5, clock: 400, sounds: [], beeperT: 0});
  check(heard.length == 2, 'snímek bez zvuku nic nespouští a hudbu nepouští znovu');
  frame({pass: 6, clock: 480, sounds: ['effect8', 'effect8'], beeperT: 1});
  check(heard.length == 3 && heard[2][2] == 'game:effect8+effect8', 'víc zvuků jednoho průchodu jde jako jeden zvuk po sobě');
  frame({pass: 7, clock: 560, sounds: [], ending: 'gameOver'});
  check(heard.length == 4 && heard[3].slice(0, 2).join() == 'stopAudioBus,gameMusic', 'obrazovka konce hudbu hry zastaví');
  frame({pass: 8, clock: 640, sounds: []});
  check(heard.length == 5 && heard[4][2] == 'gameTune', 'a další snímek hry ji pustí znovu');
  game.sendEvent = sendEvent;
  // připravená data: seznamy pulzů z rutin originálu
  const ctx = am.ctx;
  am.ctx = {sampleRate: 48000};
  am.audioDataCache.sounds = {};
  am.audioDataCache.gameMusic = {};
  const samples = (data) => data.pulses.reduce((sum, pulse) => sum+data.fragments[pulse], 0);
  const title = am.getTitleSound();
  for (const name of ['effect0', 'effect5', 'effect12', 'pockets', 'solved', 'noise']) {
    const data = am.audioData('sounds', 'game:'+name, {});
    const run = title.gameSound(name);
    check(data && data.volume === am.busVolume('sounds') && Math.abs(samples(data)*3500000/48000-run.length) < run.length*0.2+7000,
          'připravený zvuk '+name+': pulzy v délce rutiny, hlasitost SOUNDS');
    check(am.audioData('sounds', 'game:'+name, {}) === data, 'zvuk '+name+' se připraví jednou');
  }
  const twice = am.audioData('sounds', 'game:effect8+effect8', {}), once = am.audioData('sounds', 'game:effect8', {});
  check(twice && once && twice.pulses.length >= 2*once.pulses.length && twice.pulses.length <= 2*once.pulses.length+1, 'dva zvuky po sobě = dvakrát tolik pulzů');
  check(am.audioData('sounds', 'game:nothing', {}) === false, 'neznámý zvuk hry nic nehraje');
  const tune = am.audioData('gameMusic', 'gameTune', {});
  const round = 198*am.constructor.TUNE_STEP_MS*48;
  check(tune && tune.volume === am.busVolume('gameMusic') && samples(tune) === round, 'hudba hry: kolo 198 kroků po '+am.constructor.TUNE_STEP_MS+' ms na vzorek přesně ('+(tune && samples(tune))+' / '+round+'), hlasitost MUSIC');
  check(am.audioData('gameMusic', 'gameTune', {}) === tune, 'hudba hry se připraví jednou');
  am.ctx = ctx;
  check(am.constructor.GAME_OPTIONS === undefined && typeof am.hearFrame == 'undefined', 'čip Beeper zvuk hry nehraje');
  // ? hudba ztlumená (pauza MUSIC: MUTE) nebo na nule – worker dostane
  // zprávu music, vypne hudbu originálu a jsou slyšet kroky (operátor 2026-12-25)
  posted.length = 0;
  game.musicSent = true;
  app.muted.music = true;
  frame({pass: 7, clock: 480});
  frame({pass: 8, clock: 560});
  check(posted.filter((m) => m.id == 'music').length == 1 && posted.find((m) => m.id == 'music').on === false, 'MUSIC: MUTE za hry pošle workeru zprávu music jednou');
  app.muted.music = false;
  frame({pass: 9, clock: 640});
  check(posted.filter((m) => m.id == 'music').length == 2 && posted.filter((m) => m.id == 'music')[1].on === true, 'MUSIC: ON zase zprávu music');
  const level = am.volume.music;
  am.volume.music = 0;
  check(game.musicWanted() === false, 'hudba na nule = hudba originálu vypnutá (kroky)');
  frame({pass: 10, clock: 720});
  am.volume.music = level;
  frame({pass: 11, clock: 800});
  check(posted.filter((m) => m.id == 'music').map((m) => m.on).join() == 'false,true,false,true', 'posuvník na nulu a zpět: zprávy music');
  {
    const heard2 = [];
    const send2 = game.sendEvent;
    game.sendEvent = (delay, event) => { if (event.id == 'playSound' || event.id == 'stopAudioBus') { heard2.push(event.id+' '+event.bus+' '+(event.sound || '')); } };
    game.tunePlays = true;
    frame({pass: 12, clock: 880, music: false, sounds: ['effect5']});
    check(heard2.join() == 'playSound sounds game:effect5,stopAudioBus gameMusic ', 'snímek bez hudby originálu: krok se spustí a hudba hry stojí: '+heard2.join());
    game.sendEvent = send2;
    game.tunePlays = false;
  }
  posted.length = 0;
}
drawn = 0;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession-1, pass: 9, screen: screen, border: 7}});
check(drawn == 0, 'snímek starší relace se zahodí');
// ovládání
for (const [key, action] of [['ArrowLeft', 'left'], ['ArrowRight', 'right'], [' ', 'jump'], ['ArrowUp', 'action'], ['Enter', 'pick1'], ['Shift', 'pick2'],
                             ['GamepadLeft', 'left'], ['GamepadRight', 'right'], ['GamepadJump', 'jump'], ['GamepadAction', 'action'], ['GamepadPick1', 'pick1'], ['GamepadPick2', 'pick2']]) {
  posted.length = 0;
  game.handleEvent({id: 'keyPress', key: key});
  check(posted.length == 1 && posted[0].id == 'controls' && CONTROLS.every((name) => posted[0][name] === (name == action)), 'klávesa '+JSON.stringify(key)+' -> '+action);
  game.handleEvent({id: 'keyRelease', key: key});
  check(posted.length == 2 && CONTROLS.every((name) => posted[1][name] === false), 'puštění '+JSON.stringify(key));
}
posted.length = 0;
game.handleEvent({id: 'keyPress', key: 'x'});
check(posted.length == 0, 'nenastavená klávesa nic neposílá');
game.needDraw = false; drawn = 0; game.loopModel(app.now += 20);
check(drawn == 0 && game.needDraw === true, 'smyčka po snímku nekreslí');
game.loopModel(app.now += 20);
check(drawn == 1, 'smyčka bez snímku kreslí');
// pauza a konec
posted.length = 0;
{
  // klávesy MUTE MUSIC a MUTE SOUNDS ve hře: ovládání workeru se nemění
  const before = posted.filter((message) => message.id == 'controls').length;
  game.handleEvent({id: 'keyPress', key: 'm'});
  game.handleEvent({id: 'keyPress', key: 's'});
  const muted = [app.muted.music, app.muted.sounds, game.musicWanted()].join();
  game.handleEvent({id: 'keyPress', key: 'm'});
  game.handleEvent({id: 'keyPress', key: 's'});
  check(muted == 'true,true,false' && app.muted.music === false && app.muted.sounds === false && game.musicWanted()
        && posted.filter((message) => message.id == 'controls').length == before, 'hra: M a S tlumí a vracejí hudbu a zvuky: '+muted);
}
game.handleEvent({id: 'keyPress', key: 'Escape'});
const pause = game.desktopEntity.modalEntity;
check(pause && pause.id == 'PauseGameEntity' && posted[0].id == 'pause', 'Escape: panel pauzy a worker stojí');
check(pause.menuItems.map((item) => item.t1).join() == 'RESUME GAME,SOUNDS,MUSIC,EXIT GAME' && pause.getMenuData(pause, 't2', 2) == 'ON', 'pauza má SOUNDS a MUSIC');
pause.handleEvent({id: 'changeMusicState'});
check(app.muted.music === true && app.muted.sounds === false && pause.getMenuData(pause, 't2', 2) == 'MUTE', 'MUSIC v pauze ztlumí jen hudbu');
pause.handleEvent({id: 'changeMusicState'});
check(app.muted.music === false, 'MUSIC v pauze hudbu zase pustí');
const left = [];
game.fetchData = (...args) => left.push(args);
game.standing = {percent: 12, steps: 345};
pause.handleEvent({id: 'exitGame'});
check(app.model.id == 'MenuModel' && posted.some((m) => m.id == 'reset'), 'EXIT GAME: menu a reset workeru: '+app.model.id);
check(left.length == 1 && left[0][0] == 'saveGame.db' && left[0][2].score === 12 && left[0][2].completed === 0, 'EXIT GAME: rozehraná hra uložená: '+JSON.stringify(left));
check(app.gameResult === null, 'EXIT GAME: hra bez výsledku');
{
  // konec hry z workeru: procenta originálu jsou výsledek
  app.model.handleEvent({id: 'startGame'});
  pump(300);
  app.model.handleEvent({id: 'keyPress', key: 'x'});
  check(app.model.id == 'GameModel', 'druhá hra: '+app.model.id);
  app.worker.onmessage({data: {id: 'gameOver', session: app.workerSession-1, won: false, percent: 99}});
  check(app.model.id == 'GameModel', 'gameOver starší relace se zahodí');
  // ? výsledek jde do síně slávy hned, jak hra pozná konec (zpráva result), ne až po obrazovkách konce
  const saved = [];
  app.model.fetchData = (...args) => saved.push(args);
  app.worker.onmessage({data: {id: 'result', session: app.workerSession-1, won: true, percent: 99}});
  check(saved.length == 0 && app.gameResult === null, 'result starší relace se zahodí');
  app.worker.onmessage({data: {id: 'result', session: app.workerSession, won: true, percent: 42}});
  app.worker.onmessage({data: {id: 'result', session: app.workerSession, won: true, percent: 43}});
  check(app.model.id == 'GameModel' && app.gameResult && app.gameResult.won === true && app.gameResult.percent === 42 && app.score === 42
        && saved.length == 1 && saved[0][0] == 'saveGame.db' && saved[0][2].score === 42 && saved[0][2].completed === 1 && saved[0][2].name == app.playerName,
        'zpráva result: výsledek uložený jednou a hra běží dál: '+JSON.stringify(saved));
  app.worker.onmessage({data: {id: 'gameOver', session: app.workerSession, won: true, percent: 42}});
  check(app.model.id == 'MainModel' && saved.length == 1, 'zpráva gameOver: úvod originálu, nic dalšího se neukládá: '+app.model.id);
  app.setModel('MenuModel');
  check(app.model.id == 'MenuModel', 'konec hry z workeru -> menu: '+app.model.id);
}

// --- pruhy rámečku: barvy zavaděče kazety (data/zx/loading.json)
const style = new BorderEntity(false, false).style;
const names = LOADING.border.stripes.map((colour) => ZXColor.colorsNames[colour]);
check(JSON.stringify(style.turboPilot.colors) == JSON.stringify(names) && JSON.stringify(style.turboTone.colors) == JSON.stringify(names), 'pruhy turbo bloku jsou barvy zavaděče: '+names);
check(style.turboPilot.stripeHeight > style.turboTone.stripeHeight, 'pruhy pilotu širší než pruhy dat');

// --- zvuk kazety
const am = app.audioManager;
am.getSampleRate = () => 48000;
const header = am.audioData('sounds', 'tapeBlock1', false);
check(header && header.pulses.length == TAPE.blocks[0].pilotPulses+2+19*16+1, 'hlavička: pilot, sync, 19 bajtů a konec');
const pilot = am.audioData('sounds', 'tapePilot2', false), noise = am.audioData('sounds', 'tapeNoise2', false);
check(pilot && pilot.pulses.length == 1 && noise && noise.infinityRndPulses && noise.pulses.length == 2, 'BASIC: pilot a šum');
const picture = am.audioData('sounds', 'tapeBlock3', false);
check(picture && picture.infinityRndPulses && picture.pulses.length == TAPE.blocks[2].pilotPulses+2+6913*16, 'turbo blok: pilot, sync, 6913 bajtů, pak šum');
const lastEvent = picture.events[picture.pulses.length];
check(lastEvent && lastEvent.id == 'tapeByte' && lastEvent.at == LOADING.picture-1 && lastEvent.block == 3, 'turbo blok: poslední událost je poslední bajt obrázku');
check(!Object.values(picture.events).some((event) => event.id == 'tapeBlockEnd'), 'turbo blok nekončí událostí konce');
check(am.audioData('sounds', 'tapeBlock2', false) === false, 'BASIC s bajty remake nemá');
check(am.audioData('sounds', 'volumeSample', false).pulses.length == 609 && am.audioData('sounds', 'keyboardSound', false).pulses.length > 0, 'ukázka hlasitosti (pět tónů $A91E, 609 pulzů) a klik klávesy');
check(Math.abs(am.tapeBlockMs(3)-(TAPE.blocks[2].pilotPulses*2168+667+735+6913*8*2*((595+1190)/2))/3500) < 4000, 'délka obrázku v turbo bloku '+am.tapeBlockMs(3)+' ms');

// --- LOAD TAPE
function tapeRun(act) {
  app.setModel('MenuModel');
  app.model.handleEvent({id: 'startTapeLoading'});
  const model = app.model;
  const sounds = [], borders = [];
  const send = model.sendEvent.bind(model);
  model.sendEvent = (delay, event) => {
    // události zvuku (v Node je posílá tichá sběrnice časovači) dodá zkouška sama
    if (['tapeByte', 'tapePilotEnd', 'tapeBlockEnd'].includes(event.id)) { return; }
    if (event.id == 'playSound') { sounds.push([app.now, event.sound]); }
    if (event.id == 'stopAudioBus') { sounds.push([app.now, 'stop']); }
    if (event.id == 'setBorderAnimation') { borders.push([app.now, event.value]); }
    return send(delay, event);
  };
  return act(model, sounds, borders);
}
tapeRun((tape, sounds, borders) => {
  check(tape.id == 'TapeLoadingModel' && tape.tape.length == 7, 'LOAD TAPE: skript má 7 kroků');
  check(tape.tape.map((step) => step.id+(step.block || '')).join() == 'pause,block1,pause,pilot2,noise2,pause,picture3', 'kroky kazety v pořadí');
  const t0 = app.now;
  const until = (condition, limit) => { const from = app.now; while (!condition() && app.now-from < limit) { pump(10); } return condition(); };
  check(until(() => tape.tapePhase === 0, 6000), 'příkaz LOAD "" dopsaný, kazeta jde');
  check(sounds.filter((s) => s[1] == 'keyboardSound').length == 5, 'pět kliků klávesnice');
  const screenOf = () => tape.screenEntity.videoRAM.bytes;
  const loader = new RomLoader(LOADING);
  loader.reset();
  check(same(screenOf(), loader.screen), 'před kazetou bílá obrazovka BASICu');
  check(until(() => tape.tapePhase === 1, 3000) && sounds[sounds.length-1][1] == 'tapeBlock1' && borders[borders.length-1][1] == 'pilotTone', 'blok 1: hlavička, pilot červeno-modrý');
  // zvuk hlásí konec pilotu, bajty a konec bloku
  tape.handleEvent({id: 'tapePilotEnd', data: {block: 1}});
  pump();
  check(borders[borders.length-1][1] == 'dataTone', 'blok 1: data modro-žlutá');
  tape.handleEvent({id: 'tapeByte', data: {block: 1, at: 0, value: 0}});
  check(same(screenOf(), loader.screen), 'bajty hlavičky obrazovku nemění');
  tape.handleEvent({id: 'tapeBlockEnd', data: {block: 1}});
  loader.programName('PARADISE! ');
  check(tape.tapePhase === 2 && same(screenOf(), loader.screen), 'po hlavičce Program: PARADISE! ');
  check(until(() => tape.tapePhase === 3, 3000) && sounds[sounds.length-1][1] == 'tapePilot2', 'pilot BASICu');
  check(until(() => tape.tapePhase === 4, 4000) && sounds[sounds.length-1][1] == 'tapeNoise2' && borders[borders.length-1][1] == 'dataTone', 'šum BASICu, data modro-žlutá');
  check(tape.breakable === true, 'při BASICu jde BREAK');
  check(until(() => tape.tapePhase === 5, 5000), 'BASIC načtený');
  loader.runBasic();
  check(same(screenOf(), loader.screen), 'BASIC: černá obrazovka a LOADING');
  check(tape.borderEntity.bkColor === ZXColor.color(0) && tape.desktopEntity.bkColor === ZXColor.color(0) && tape.breakable === false, 'BASIC: černý rámeček i plocha, BREAK už vede do menu');
  check(until(() => tape.tapePhase === 6, 3000) && sounds[sounds.length-1][1] == 'tapeBlock3' && borders[borders.length-1][1] == 'turboPilot', 'turbo blok: pilot černo-žlutý');
  tape.handleEvent({id: 'tapePilotEnd', data: {block: 3}});
  pump();
  check(borders[borders.length-1][1] == 'turboTone', 'turbo blok: data černo-žlutá');
  // bajty obrázku, jak je hlásí zvuk
  const bytes = TapeSounds.base64(LOADING.screen);
  let ok = true;
  for (let at = 0; at < LOADING.picture-1; at++) {
    tape.handleEvent({id: 'tapeByte', data: {block: 3, at: at, value: bytes[at+1]}});
    loader.byte(at, bytes[at+1]);
    if (at % 512 == 0) { ok = ok && same(screenOf(), loader.screen); }
  }
  check(ok && tape.tapePhase === 6, 'obrázek přibývá bajt po bajtu');
  const end = app.now;
  tape.handleEvent({id: 'tapeByte', data: {block: 3, at: LOADING.picture-1, value: bytes[LOADING.picture]}});
  check(same(screenOf(), bytes.slice(1, 6913)), 'po posledním bajtu je na obrazovce úvodní obrázek kazety');
  pump(TapeLoadingModel.PROGRAM_MS-100);
  check(app.model === tape, 'po obrázku zní program (šum) '+TapeLoadingModel.PROGRAM_MS+' ms');
  until(() => app.model !== tape, 500);
  check(app.model.id == 'MainModel' && app.model.tape === true, 'konec kazety: úvod originálu: '+app.model.id);
  const title = app.model;
  title.handleEvent({id: 'keyPress', key: 'x'});
  check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading', 'klávesa v úvodu po kazetě -> menu na LOAD TAPE');
});
// úvod po kazetě odejde do menu i sám
app.setModel('TapeTitleModel');
const tapeTitle = app.model, tapeStart = app.now;
while (app.model === tapeTitle && app.now-tapeStart < 40000) { pump(10); }
check(app.model.id == 'MenuModel', 'úvod po kazetě sám do menu');
{
  // ? po kazetě jedno kolo hudby, pak menu: s COLOURS: NO CLASH hudby 128K (20,95 s)
  const am = app.audioManager;
  const tuned = ScreenLayout.TITLE_FIRST_MS+am.tune128Ms();
  check(MainModel.TAPE_END_MS == 4000 && Math.abs(app.now-tapeStart-tuned) < 100, 'úvod po kazetě trvá jedno kolo hudby 128K: '+(app.now-tapeStart)+', má '+Math.round(tuned));
  // s COLOURS: ORIGINAL hudby 48K (pomlka 140 ms a 17,98 s)
  app.displayOptions.colours = 'original';
  app.setModel('TapeTitleModel');
  const original = app.model, since = app.now;
  while (app.model === original && app.now-since < 40000) { pump(10); }
  app.displayOptions.colours = 'no clash';
  const tuned48 = ScreenLayout.TITLE_FIRST_MS+am.titleMs('titleRest')+am.titleMs('titleTune');
  check(app.model.id == 'MenuModel' && Math.abs(app.now-since-tuned48) < 100, 'úvod po kazetě s COLOURS: ORIGINAL trvá jedno kolo hudby 48K: '+(app.now-since)+', má '+Math.round(tuned48));
  // s hudbou na nule stejně dlouho
  const level = am.volume.music;
  am.volume.music = 0;
  app.setModel('TapeTitleModel');
  const silent = app.model, from = app.now;
  while (app.model === silent && app.now-from < 40000) { pump(10); }
  am.volume.music = level;
  check(app.model.id == 'MenuModel' && Math.abs(app.now-from-tuned) < 100, 'úvod po kazetě s hudbou na nule: stejně dlouho jako s hudbou: '+(app.now-from));
}
// bez zvuku (sběrnice nic nehraje): záložní časovače kazetu dovedou do konce
tapeRun((tape) => {
  const from = app.now;
  while (app.model === tape && app.now-from < 120000) { pump(20); }
  check(app.model.id == 'MainModel' && app.model.tape === true, 'bez událostí zvuku dojde kazeta do konce záložními časovači: '+app.model.id+' po '+(app.now-from)+' ms');
  // příkaz 5 × 0,8 s + pauzy a piloty + hlavička + BASIC + obrázek 28 s + program
  check(app.now-from > 50000 && app.now-from < 70000, 'záložní časovače: celá kazeta za 50–70 s, je '+(app.now-from)+' ms');
});
// BREAK při hlavičce: hlášení a pak menu; od BASICu rovnou menu
tapeRun((tape) => {
  while (tape.tapePhase !== 1) { pump(10); }
  tape.handleEvent({id: 'keyPress', key: ' '});
  check(tape.tapeBreak === true && tape.inputLineEntity.hide === false, 'BREAK při hlavičce: hlášení D BREAK');
  tape.handleEvent({id: 'keyPress', key: ' '});
  check(app.model.id == 'MenuModel', 'druhý BREAK: menu');
});
tapeRun((tape) => {
  while (tape.tapePhase !== 6) { pump(10); }
  tape.handleEvent({id: 'keyPress', key: ' '});
  check(app.model.id == 'MenuModel', 'BREAK při turbo bloku: rovnou menu');
});
tapeRun((tape) => {
  tape.handleEvent({id: 'keyPress', key: 'Escape'});
  check(app.model.id == 'MenuModel', 'Escape při kazetě: menu');
});

console.log('runapp: '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
