const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { PauseGameEntity } = await import('./pauseGameEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { GameAreaEntity } = await import('./gameAreaEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * The original's title, between the remake's menu and the game (as
 * manicminer's MainModel): START GAME of the menu comes here.
 *
 * ★ The original's title (`$0103` → `$305A`, `$2F86`): the screen cleared,
 * the scenery — the palm tree, the sign, the lion and the grass, 17 streams
 * of the table `$2EFE` — and over it `PARADISE` in characters 16 x 16 and
 * `THREE WEEKS`, `IN`, `PRESS A KEY TO START` in the small set.
 * ScreenComposer composes it out of data/cpc/screen.json by the original's
 * print routine `$5F11`, and tools/cpc/matchscreen.mjs holds the 16 KB
 * against the original's video memory. The original then waits for the
 * keys to be let go and plays its tune on the chip until a key comes
 * (`$0116`); the game starts on it. ★ There is no demo.
 *
 * ? Any key, click, touch or gamepad button starts the game; Escape and
 * GamepadExit (and the X in the border's corner) open the remake's panel
 * OPTIONS — RESUME, the sound, EXIT to the remake's menu — as manicminer's
 * MainModel; the title goes on under it.
 *
 * **CPC-M6: the tune** (the bus `sounds`, audioManager.js, titleTune.js).
 * ★ The original's player `$01BC` / `$01F4` plays three voices on the chip,
 * a step every 42.7 ms, and starts the tune again when it ends (21.896 s a
 * round); a key silences the chip. Here the round is a script of the chip
 * that repeats, and leaving the title closes the bus.
 *
 * **The end of LOAD TAPE** (`new MainModel(app, true)`, the application's
 * `TapeTitleModel`) is the same title — what the tape's program shows when
 * it starts —, but a key goes back to the menu, and so does the end of one
 * round of the tune (TAPE_END_MS with the sound off). No game from there.
 */
export class MainModel extends AbstractModel {

  /**
   * @param {Object} app
   * @param {boolean} [tape] - The end of LOAD TAPE: a key and the time both
   *        go back to the menu.
   */
  constructor(app, tape) {
    super(app);
    this.id = 'MainModel';
    // ? a key held since before the title came — Enter kept down through
    // the screen of the end — is not a new press: the title stays until a
    // key is pressed anew (the operator, 2027-01-01)
    this.autorepeatKeys = false;

    this.tape = !!tape;

    this.screenEntity = null;
    this.composer = null;
  } // constructor

  newBorderEntity() {
    // the X in the corner sends keyPress Escape → the OPTIONS panel, for the
    // mouse and the touchscreen, which have no Escape; a click or a touch
    // anywhere else starts the game
    return new BorderEntity(true, false);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the border is black, the tape's loader set it
    this.borderEntity.bkColor = CPCColor.black;
    this.desktopEntity.bkColor = CPCColor.black;

    this.screenEntity = new GameAreaEntity(this.desktopEntity, 0, 0);
    this.desktopEntity.addEntity(this.screenEntity);

    // the streams the title prints: at once from localStorage, or from the
    // server when they are missing there (R-062)
    this.loadDataFiles(['cpc/screen', 'cpc/sound'], (files, error) => this.initData(files, error));
  } // init

  /**
   * The part of init() that needs the data files.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files || !files['cpc/screen']) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    // ★ `$305A`, `$2F86`: the scenery and the texts
    this.composer = new ScreenComposer(files['cpc/screen']);
    this.composer.title();
    this.screenEntity.setFrame(this.composer.shown());

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});

    // ★ `$0116`: the tune, round after round (the menu has already had the
    // gesture the browser wants for audio); without the sound's data the
    // title is silent
    var audio = this.app.audioManager;
    // the bus `sounds`: ★ the CPC version has no tune in the game, so the
    // title's tune has the volume of the menu's SOUNDS (operator 2026-12-25)
    this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds', options: {muted: this.app.muted.sounds}});
    this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'titleTune', options: {repeat: true}});

    if (this.tape) {
      // ? the end of LOAD TAPE: one round of the tune, then the menu
      var heard = !this.app.muted.sounds && audio.volume.sounds > 0;
      var round = audio.tuneMs('titleTune');
      this.sendEvent(heard && round > 0 ? round : MainModel.TAPE_END_MS, {id: 'titleEnd'});
    }
  } // initData

  shutdown() {
    super.shutdown();
    // ★ a key silences the chip (`$0137`, `$2FAE`)
    this.sendEvent(0, {id: 'closeAllAudioBuses'});
  } // shutdown

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    var input = this.app.inputEventsManager;
    // the OPTIONS panel is open: the keys are the panel's
    if (this.desktopEntity.modalEntity && (event.id == 'keyPress' || event.id == 'keyRelease')) {
      return false;
    }
    switch (event.id) {

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;

      case 'titleEnd':
        // the end of LOAD TAPE: no key came, the menu
        this.app.setModel('MenuModel');
        return true;

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
            // the remake's panel, as manicminer's MainModel: RESUME, the
            // sound and EXIT to the menu. At the end of LOAD TAPE every key
            // is the menu
            if (this.tape) {
              this.app.setModel('MenuModel');
            } else {
              this.desktopEntity.addModalEntity(new PauseGameEntity(this.desktopEntity, 80, 64, 160, 72, 'OPTIONS', 'MenuModel'));
            }
            return true;
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            input.keysMap[event.key] = this.borderEntity;
            return true;
          case 'Touch':
            input.touchesMap[event.identifier] = this.borderEntity;
            return true;
        }
        // MUTE MUSIC and MUTE SOUNDS of SETTINGS → KEYBOARD: not a key
        // that starts the game
        var mute = this.app.muteAction(event.key);
        if (mute !== false) {
          this.app.toggleMuted(mute);
          return true;
        }
        // ★ any key (`$0116`)
        this.go();
        return true;

      case 'keyRelease':
        switch (event.key) {
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            if (input.keysMap[event.key] === this.borderEntity) {
              this.go();
            }
            return true;
          case 'Touch':
            if (input.touchesMap[event.identifier] === this.borderEntity) {
              this.go();
            }
            return true;
        }
        break;
    }

    return false;
  } // handleEvent

  /** a key came: the game — or, at the end of LOAD TAPE, the menu */
  go() {
    if (!this.composer) {
      return;
    }
    if (this.tape) {
      this.app.setModel('MenuModel');
    } else {
      this.app.startGame();
    }
  } // go

  loopModel(timestamp) {
    super.loopModel(timestamp);
    this.drawModel();
  } // loopModel

} // MainModel

/** ? how long the title stays at the end of LOAD TAPE with the sound off before the menu comes back by itself, in ms */
MainModel.TAPE_END_MS = 6000;
