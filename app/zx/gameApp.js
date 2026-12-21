const { Version } = await import('../version.js?ver='+window.srcVersion);
const { AbstractApp } = await import('../svision/js/abstractApp.js?ver='+window.srcVersion);
const { AudioManager } = await import('./audioManager.js?ver='+window.srcVersion);
const { ZXFonts8x8 } = await import('../svision/js/platform/canvas2D/zx/zxFonts8x8.js?ver='+window.srcVersion);
const { Fonts5x5 } = await import('../svision/js/platform/canvas2D/fonts5x5.js?ver='+window.srcVersion);
const { Fonts3x3 } = await import('../svision/js/platform/canvas2D/fonts3x3.js?ver='+window.srcVersion);
const { ZXResetModel } = await import('../svision/js/platform/canvas2D/zx/zxResetModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { MainModel } = await import('./mainModel.js?ver='+window.srcVersion);
const { AboutModel } = await import('./aboutModel.js?ver='+window.srcVersion);
const { HallOfFameModel } = await import('./hallOfFameModel.js?ver='+window.srcVersion);
const { GameModel } = await import('./gameModel.js?ver='+window.srcVersion);
const { GameOverModel } = await import('./gameOverModel.js?ver='+window.srcVersion);
const { TapeLoadingModel } = await import('./tapeLoadingModel.js?ver='+window.srcVersion);
const { ZXErrorEntity } = await import('../svision/js/platform/canvas2D/zx/zxErrorEntity.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
// begin code

/**
 * Three Weeks in Paradise application shell of the ZX version, a ZX game on
 * ZXPlatform. LoadingModel -> MenuModel -> MainModel (the original's title)
 * -> GameModel (the game) -> GameOverModel, plus TapeLoadingModel,
 * HallOfFameModel and AboutModel off the menu.
 *
 * **One game, two versions** (R-065): the server picks the platform from
 * the player's cookie and loads the entry point of its directory
 * (app/zx/main.js, later app/cpc/). The versions share nothing but
 * version.js and svision; the menu offers the switch only when the server
 * says there is more than one (`window.appPlatforms`), and the switch is a
 * restart of the page (AbstractApp.switchPlatform).
 *
 * ★ **LOAD TAPE is one of the ways to see the game start**, not a
 * decoration: the tape's blocks sound in their own timing and the loading
 * picture comes into the video memory byte by byte out of the bytes that
 * are heard (tapeLoadingModel.js, romLoader.js, ZADANI chap. 1).
 *
 * ★ The original has **six controls**: left, right, jump, the action (in,
 * up, swim, use) and the two pockets (pick up / drop) — on the keyboard, a
 * Sinclair or a Kempston joystick (its menu `$BBA5`). The remake has the
 * same six.
 */
export class GameApp extends AbstractApp {

  constructor(platform, importPath, wsURL, devModeName, appIconSprite) {
    super(platform, 'bodyApp', importPath, wsURL);

    // the worker of this version lies in the version's directory
    this.worker = new Worker(this.importPath+'/zx/gameWorker.js?ver='+window.srcVersion);
    // the number of the worker's session: the worker returns it in every
    // message and only the messages of the last one reach the model, so a
    // frame of the game before cannot arrive in a new GameModel
    this.workerSession = 0;
    this.worker.onmessage = (event) => {
      if (this.model && event.data.session === this.workerSession) {
        this.model.handleWorkerMessage(event);
      }
    };
    // A worker that dies (a syntax error on an old engine) is otherwise
    // silent: the game just never ticks.
    this.worker.onerror = (event) => {
      console.error('gameWorker: '+event.message+' ('+event.filename+':'+event.lineno+')');
    };

    this.version = Version;
    this.copyright = 'Remake by L. Mitrenga';
    this.devModeName = devModeName;
    this.appIconSprite = appIconSprite;

    this.audioManager = new AudioManager(this);
    // two switches, SOUNDS and MUSIC in the pause menu (pauseGameEntity.js);
    // there are no keys for them
    this.muted = {sounds: false, music: false};

    // ★ The game prints with a character set of its own (`$8335`) and, in
    // double height, with the ROM's (screenComposer.js draws with them out
    // of data/zx/screen.json and of svision's copy of the ROM font). These
    // are the fonts of the remake's own screens: the ZX Spectrum ROM font
    // of svision.
    this.fonts = {
      zxFonts8x8Mono: new ZXFonts8x8(this, false),
      zxFonts8x8: new ZXFonts8x8(this, true),
      // the font of the menu's items (operator 2026-12-21): the game has no
      // letters of its own, so one of the zx-fonts vault, set below;
      // proportional. ★ It has no lower case — the capitals are there
      // twice, so a player's name shows in capitals
      zxFonts8x8Menu: new ZXFonts8x8(this, true),
      fonts5x5: new Fonts5x5(this),
      fonts3x3: new Fonts3x3(this)
    };
    // ../zxfonts/upstream/ch8/Short's Fuse (1985)(Firebird Software)#53500.ch8
    this.fonts.zxFonts8x8Menu.setFontsData(GameApp.MENU_FONT);
    // the font has capitals in place of the lower case; the remake draws a
    // small `v` of its own in its style for the version line (operator
    // 2026-12-21): five lines high, on the base line
    this.fonts.zxFonts8x8Menu.addGlyphs('v', '000000D8D8707020');
    // Hard/short spaces live in the game (svision core fonts have the normal space only).
    this.fonts.fonts5x5.addSpace('␣', {width: 2, breaking: false, stretch: true});

    this.fonts.zxFonts8x8.addSpace('␣', {width: 3, breaking: false, stretch: false});
    this.fonts.zxFonts8x8.addSpace('▭', {width: 4, breaking: false, stretch: false});

    // The remake's defaults are the arrow keys, SPACE to jump and the keys
    // 1 and 2 for the pockets (getControls()), and **every key comes from SETTINGS** — nothing is
    // accepted beside the configured keys, so the remap dialog always tells
    // the truth. The mouse is not offered for the game: it serves the
    // buttons and the menu.
    this.controlsOptions = {
      keyboard: {
        device: 'keyboard',
        keys: [
          {action: 'left', label: 'LEFT'},
          {action: 'right', label: 'RIGHT'},
          {action: 'jump', label: 'JUMP'},
          {action: 'action', label: 'ENTER / USE'},
          {action: 'pick1', label: 'POCKET 1'},
          {action: 'pick2', label: 'POCKET 2'}
        ]
      },
      gamepads: {
        device: 'gamepads',
        keys: [
          {action: 'left', label: 'LEFT', eventKey: 'GamepadLeft'},
          {action: 'right', label: 'RIGHT', eventKey: 'GamepadRight'},
          {action: 'jump', label: 'JUMP', eventKey: 'GamepadJump'},
          {action: 'action', label: 'ENTER / USE', eventKey: 'GamepadUp'},
          {action: 'pick1', label: 'POCKET 1', eventKey: 'GamepadPick1'},
          {action: 'pick2', label: 'POCKET 2', eventKey: 'GamepadPick2'},
          // the buttons of the menu, the dialogs and the tape loading listen
          // to GamepadOK (like manicminer, jetsetwilly)
          {action: 'ok', label: 'OK', eventKey: 'GamepadOK'},
          {action: 'exit', label: 'EXIT', eventKey: 'GamepadExit'}
        ]
      },
      // Touch controls are part of M1 (MILNIKY.md): one half of the screen
      // is a **stick** — left, right and up for the action — the other the
      // buttons: the two pockets side by side along its top and JUMP on the
      // rest. Which half is which is the left-handed / right-handed choice
      // in SETTINGS.
      touchscreen: {
        device: 'touchscreen',
        types: {
          // the default is the button on the left and the stick on the
          // right, as the sibling remakes have it; the first key is also the
          // fallback for a broken cookie
          keys: [
            'leftJump',
            'rightJump'
          ],
          leftJump: {
            left: {half: 'buttons', sprite: 'buttons'},
            right: {half: 'stick', sprite: 'stick'}
          },
          rightJump: {
            left: {half: 'stick', sprite: 'stick'},
            right: {half: 'buttons', sprite: 'buttons'}
          }
        },
        // What each half does. `rect` is a fraction of that half
        // ([x, y, width, height]), so the layout does not depend on how big
        // the half happens to be.
        halves: {
          stick: {
            icon: 'stick',
            zones: [
              // down does nothing in the game
              {rect: [0, 0, 1, 1], type: 'joystick', control: 'both',
               actions: {left: 'left', right: 'right', up: 'action', down: false}}
            ]
          },
          buttons: {
            icon: 'buttons',
            zones: [
              // held for as long as the finger is down; a short tap is held
              // long enough for the worker to see it
              {rect: [0, 0, 0.5, 0.3], type: 'button', action: 'pick1', tap: true},
              {rect: [0.5, 0, 0.5, 0.3], type: 'button', action: 'pick2', tap: true},
              {rect: [0, 0.3, 1, 0.7], type: 'button', action: 'jump', tap: true}
            ]
          }
        },
        // A short tap has to be seen by the game, which reads its controls
        // once per pass of its main loop (80 ms).
        tapHoldTime: 130,
        // how far the finger has to move before the stick changes direction
        joystickStep: 10,
        icons: {
          // the four arrows for the stick are a control glyph of the svision
          // family (the same one the sibling remakes use)
          stick: {
            compressedSpriteData: 'lP101300N0E2P0111030Z051012320B0P020N0601234561718191AB9BCDB1BDCB9BA19181716543210'
          },
          // the fire button of the sibling remakes: a ring with a ring
          // inside, 39x23
          buttons: {
            compressedSpriteData: 'lP101300N0G2M070U0B0R04050P03090N0M020L0K01012345657898A838BC686CD88188EC5F6F5CEC8C6C8CEC8C6C8CEC8C6C8CEC5F6F5CE88188DC686CB838A898756543210'
          }
        }
      },
      // ? SETTINGS > DISPLAY, COLOURS: NO CLASH shows Wally as a layer of his
      // own over the scenery — the default; ORIGINAL shows the video memory
      // as the original has it, the cells Wally is in yellow (a proposal as
      // Pyjamarama's; ZADANI chap. 10, gameAreaEntity.js). ? The row
      // chooses the intro's tune too: NO CLASH the AY tune of the 128K
      // variant, ORIGINAL the beeper's of the 48K (mainModel.js)
      // ? SCROLLING: SMOOTH moves the running text of the panel by points —
      // the default; STEPS by half a character a pass, as the original
      // does (the operator, 2026-12-21; gameAreaEntity.js)
      display: {
        rows: [
          {id: 'colours', label: 'COLOURS', values: ['no clash', 'original']},
          {id: 'scrolling', label: 'SCROLLING', values: ['smooth', 'steps']}
        ]
      }
    };

    // the player's display options: kept in cookies (R-062), changed in SETTINGS > DISPLAY
    this.displayOptions = {
      colours: Tool.readCookie('colours', 'no clash') == 'original' ? 'original' : 'no clash',
      scrolling: Tool.readCookie('scrolling', 'smooth') == 'steps' ? 'steps' : 'smooth',
      // ? the tune of the game (the original's key 5): always on — it is
      // not a setting of the display (the operator, 2026-12-20); the worker
      // still takes it (`initData.music`, the message `music`)
      music: 'on'
    };

    this.controls = {
      keyboard: this.getControls('keyboard'),
      touchscreen: this.getControls('touchscreen'),
      gamepads: this.getControls('gamepads')
    };

    // ★ the original has no score, it shows a percentage at its end; ? the
    // percentage is the score the hall of fame keeps (ZADANI chap. 10).
    // `gameResult` is {won, percent} of the last game, or null when it was
    // left through EXIT GAME
    this.score = 0;
    this.gameResult = null;
    this.hiScore = 0;
    this.playerName = Tool.readCookie('playerName', '');
    this.globalData = false;
    this.id = 'GameApp';
    this.fetchDataId = '';
    this.setModel('LoadingModel');
    this.loadAppData();
  } // constructor

  getControls(device) {
    var result = {};

    switch (device) {
      case 'keyboard':
        // ? the defaults of the remake: the arrows (up is the action),
        // SPACE to jump and the keys 1 and 2 for the pockets
        result = {left: 'ArrowLeft', right: 'ArrowRight', jump: ' ', action: 'ArrowUp', pick1: '1', pick2: '2'};
        break;
      case 'touchscreen':
        result = {supported: false, type: 'leftJump'};
        break;
      case 'gamepads':
        result = {supported: false, devices: {}};
        break;
    }

    switch (device) {
      case 'keyboard':
      case 'touchscreen':
        var cfgString = Tool.readCookie(device, false);
        if (cfgString !== false) {
          try {
            var cfg = JSON.parse(cfgString);
            Object.keys(cfg).forEach((item) => {
              result[item] = cfg[item];
              if (device == 'touchscreen' && !(result[item] in this.controlsOptions.touchscreen.types)) {
                result[item] = this.controlsOptions.touchscreen.types.keys[0];
              }
            });
          } catch (error) {
            console.error(error.message);
          }
        }
        break;
      case 'gamepads':
        var devicesString = Tool.readCookie('gamepads', false);
        if (devicesString !== false) {
          try {
            var devices = JSON.parse(devicesString);
          } catch (error) {
            console.error(error.message);
          } finally {
            if (Array.isArray(devices)) {
              devices.forEach((id) => {
                var deviceString = Tool.readCookie(id, false);
                if (deviceString !== false) {
                  try {
                    var device = JSON.parse(deviceString);
                  } catch (error) {
                    console.error(error.message);
                  } finally {
                    result.devices[id] = device;
                  }
                }
              });
            }
          }
        }
        break;
    }
    return result;
  } // getControls

  setModel(model) {
    if (model == 'MenuModel' && this.globalData === false) {
      // the fetch may still be pending or has failed: as a last resort try the
      // data cached in localStorage before bothering the user
      if (!this.loadGlobalDataFromStorage()) {
        this.showErrorMessage('Game data could not be loaded.', 'retry');
        return;
      }
    }
    var needResizeApp = false;
    var selectionItem = 0;
    if (this.model) {
      // where to put the menu cursor on the way back: the event of the menu's
      // item (menuModel.menuItems; the item's index depends on PLATFORM)
      if (this.model.id == 'TapeLoadingModel' || (this.model.id == 'MainModel' && this.model.tape)) {
        selectionItem = 'startTapeLoading';
      } else if (this.model.id == 'AboutModel') {
        selectionItem = 'showAbout';
      } else if (this.model.id == 'HallOfFameModel') {
        selectionItem = 'showHallOfFame';
      }
      this.model.shutdown();
      needResizeApp = true;
    }
    // whatever the worker still has on the way belongs to the model that is
    // leaving
    this.workerSession++;
    switch (model) {
      case 'LoadingModel':
        this.model = new ZXResetModel(this);
        break;
      case 'MenuModel':
        this.model = new MenuModel(this, selectionItem);
        break;
      case 'AboutModel':
        this.model = new AboutModel(this);
        break;
      case 'HallOfFameModel':
        this.model = new HallOfFameModel(this);
        break;
      case 'MainModel':
        this.model = new MainModel(this);
        break;
      case 'TapeTitleModel':
        // the end of LOAD TAPE: the original's title, then the menu
        this.model = new MainModel(this, true);
        break;
      case 'GameModel':
        this.model = new GameModel(this);
        break;
      case 'GameOverModel':
        // the game is over either way: lost, or left through EXIT GAME; the
        // score is stored in both cases (R-049, as manicminer / booty)
        this.model = new GameOverModel(this, 'MenuModel');
        break;
      case 'TapeLoadingModel':
        this.model = new TapeLoadingModel(this);
        break;
    } // switch
    this.model.init();
    if (needResizeApp) {
      this.resizeApp();
    }
  } // setModel

  /**
   * Starts the worker on a new game. The session number goes with `init` and
   * comes back in every message; the application hands the model only the
   * messages of this session.
   * @param {Object} initData - What the worker's `init` takes (WORKER-PROTOCOL.md).
   */
  startWorkerSession(initData) {
    this.workerSession++;
    this.worker.postMessage({id: 'init', session: this.workerSession, initData: initData});
  } // startWorkerSession

  /**
   * Starts a new game.
   */
  startGame() {
    this.score = 0;
    this.gameResult = null;
    this.setModel('GameModel');
  } // startGame

  applyGlobalData(global) {
    this.globalData = global;
  } // applyGlobalData

  setGlobalData(data) {
    this.applyGlobalData(data.data.global);

    var files = {};
    Object.keys(data.data).forEach((key) => {
      if (key == 'hiScore') {
        this.hiScore = Math.max(this.hiScore || 0, data.data[key] || 0);
      } else if (key != 'global') {
        files[key] = data.data[key];
      }
    });
    // global goes last; a full localStorage is cleared and tried once more
    // (R-062)
    this.saveAppDataToStorage(files, data.data.global);
  } // setGlobalData

  // Load the application data: from the server when online (which also refreshes
  // localStorage), or rehydrate the global data from localStorage when offline.
  loadAppData() {
    if (navigator.onLine) {
      // the data files of this version only (db/appData.php, R-065)
      this.fetchDataId = this.fetchData('appData.db', false, {platform: window.appPlatformName}, this, 2000);
    } else {
      this.loadGlobalDataFromStorage();
    }
  } // loadAppData

  loadGlobalDataFromStorage() {
    var stored = localStorage.getItem(window.appPrefix+'.global');
    if (stored !== null) {
      try {
        this.applyGlobalData(JSON.parse(stored));
        return true;
      } catch (error) {
        console.error(error.message);
      }
    }
    return false;
  } // loadGlobalDataFromStorage

  setData(data) {
    this.setGlobalData(data);
  } // setData

  errorData(error) {
    // The network request failed (offline, unreachable server, or the fetch
    // timeout). Fall back to the data cached in localStorage; if none exists,
    // log it and let the MenuModel guard surface the error to the user.
    if (!this.loadGlobalDataFromStorage()) {
      console.error(error.message ? error.message : error);
      return;
    }
    if (this.model && this.model.id == 'ZXResetModel'
        && !this.model.events.some((queued) => queued.id == 'setMenuModel')
        && !this.model.desktopEntity.modalEntity) {
      this.setModel('MenuModel');
    }
  } // errorData

  showErrorMessage(message, action) {
    var topModalEntity = this.model.desktopEntity.topModalEntity();
    topModalEntity.addModalEntity(
      new ZXErrorEntity(
        topModalEntity,
        -topModalEntity.absoluteX(),
        -topModalEntity.absoluteY(),
        this.fonts.zxFonts8x8,
        message,
        action,
        ZXColor.white,
        ZXColor.red
      )
    );
  } // showErrorMessage

} // GameApp

/**
 * The font of the menu's items: Short's Fuse (Firebird Software 1985) out of
 * the ZX Spectrum font vault (github.com/ZXSpectrumVault/zx-fonts) — 96
 * glyphs of 8 bytes, codes 32-127, as svision's ZXFonts8x8 keeps them.
 */
GameApp.MENU_FONT = '00000000000000001818181800181800363636000000000066FFFF6666FFFF66083C483C0A4A3C080062640810264600001028102A443A00000810000000000008101010101010081008080808080810000014083E0814000808087F080808000000000000080810000000007E00000000000000000018180002060C18306000007CFEC6C6C6FE7C001838581818183C007CFE067CC0FEFE00FEFC081C06FEFC000C1C3C6CFE0C0C00FEFEC0FC06FE7C007CFEC0FCC6FE7C00FEFC0C18183030007CFEC67CC6FE7C007CFEC67E06FE7C000030300000303000E616161616E700000000FCFC000000FFFFFFC3C3FFFFFF000000F0F0000000000000C0C000000000000000000000000038386C7CEEEEC600FCFEE6FCE6FEFC003C7EF8E0F87E3C00F8FCFEC6FEFCF800F8F8E0FCE0FEFE00FEFEE0FCE0E0E0003C7EF8E0FE7E3A00EEEEFEFEFEEEEE007C7C3838387C7C000E0E0E0EEE7C3800EEECF8F8F8ECEE00E0E0E0E0FEFEFE0082EEFEFED6D6D6008ECEEEFEEEE6E200387CFEEEFE7C3800FCFEE6FEFCE0E000387CFEEEFE7C3E00FCFEE6FEFCECEE007CFEF07C1EFE7C00FEFEFE3838383800EEEEEEEEFEFE7C00EEEE6C7C38381000D6D6D6FEFEEE8200EEEE6C386CEEEE00EE6C7C3838383800FEFCF8103E7EFE003EB1B1BEB2B1003C4047443705040002060A9E22804F207D81492F49890000000C0C0C0C0CEF00000F18188818D8000038386C7CEEEEC600FCFEE6FCE6FEFC003C7EF8E0F87E3C00F8FCFEC6FEFCF800F8F8E0FCE0FEFE00FEFEE0FCE0E0E0003C7EF8E0FE7E3A00EEEEFEFEFEEEEE007C7C3838387C7C000E0E0E0EEE7C3800EEECF8F8F8ECEE00E0E0E0E0FEFEFE0082EEFEFED6D6D6008ECEEEFEEEE6E200387CFEEEFE7C3800FCFEE6FEFCE0E000387CFEEEFE7C3E00FCFEE6FEFCECEE007CFEF07C1EFE7C00FEFEFE3838383800EEEEEEEEFEFE7C00EEEE6C7C38381000D6D6D6FEFEEE8200EEEE6C386CEEEE00EE6C7C3838383800FEFCF8103E7EFE181CFEFFFE1C180018387FFF7F381800081C3E7F7F1C1C1C1C1C1C7F7F3E1C087F417112244F417F';
