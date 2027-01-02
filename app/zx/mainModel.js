const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { PauseGameEntity } = await import('./pauseGameEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
// begin code

/**
 * The original's intro, between the remake's menu and the game (as
 * manicminer's MainModel): START GAME of the menu comes here.
 *
 * ★ The original's intro (`$F6A6`, `$F7AF`): the screen cleared to black,
 * the grass, and 18 rounds of two phases — the first prints the heading
 * 16 x 16, `SPECIAL KEYS`, the sign and the gorilla, the second the
 * gorilla's other phase — each followed by a click and a delay; a key
 * skips the rest. ScreenComposer composes both phases out of
 * data/zx/screen.json by the original's print routine, and
 * tools/matchscreen.mjs holds all 36 screens against the original's video
 * memory and the times of ScreenLayout against the original's (a first
 * phase after 159 ms, then 419 and 520 ms in turn; 17 s in all). Then the
 * original plays its tune over the last screen (`$F813`) until a key comes
 * and goes on to its menu of the controls, which the remake does not have.
 *
 * ★ The original shows all this **once after loading**: the game's buffers
 * lie over this code. ? The remake shows it before every game (a proposal,
 * CHECKLIST H4).
 *
 * ? Any key, click, touch or gamepad button starts the game, at any time;
 * Escape and GamepadExit (and the X in the border's corner) open the
 * remake's panel OPTIONS — RESUME, the sound, the music, EXIT to the
 * remake's menu — as manicminer's MainModel; the intro goes on under it.
 *
 * ? **The remake plays the tune from the first picture** (the operator,
 * 2026-12-21): the original's clicks after the pictures (its effect 7) are
 * left out, the tune starts with the first phase and goes round and round,
 * and the gorilla keeps changing its two phases in the original's times
 * for as long as the intro stays — not just for the original's 18 rounds.
 *
 * ? **SPECIAL KEYS are the remake's** (the operator, 2026-12-21): the
 * original lists its keys 3, 4 and 5 there, which the remake does not
 * have. The original's lines are taken out of the picture and the remake's
 * own are written over it with text entities (MainModel.SPECIAL_KEYS) — in
 * the original's letters (the ROM's made bold, GameApp.boldFont), colours
 * and places: the colon in the column 3, the text from the column 5.
 *
 * **The end of LOAD TAPE** (`new MainModel(app, true)`, the application's
 * `TapeTitleModel`) is the same intro, but a key goes back to the menu, and
 * so does the end of the tune's first round — no game from there.
 *
 * **M6: the sound** (the bus `music`, audioManager.js, titleSound.js).
 * ★ After each picture the original plays its effect 7 (198 ms, counted in
 * the times above), and over the last one its tune `$F813` — a rest of
 * 140 ms and then the notes round and round until a key comes. ? The
 * remake has the tune only, from the first picture (above). ? At the
 * end of LOAD TAPE the tune plays one round and the menu comes back
 * (without the tune's data, after TAPE_END_MS).
 *
 * ? **The tune goes by COLOURS** of SETTINGS > DISPLAY (the operator,
 * 2026-12-20): with COLOURS: ORIGINAL it is the beeper's tune of the 48K,
 * as above; with COLOURS: NO CLASH (the default) it is the tune the **128K
 * variant** of the original plays before its menu — three voices of the
 * AY (`$C0E8`; the bus `tune128`, titleTune128.js), from its first note,
 * round and round. The pictures are the same either way.
 * Without the tune's data it is the 48K's.
 */
export class MainModel extends AbstractModel {

  /**
   * @param {Object} app
   * @param {boolean} [tape] - The end of LOAD TAPE: a key and the end of
   *        the tune both go back to the menu.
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
    // ★ the round of the intro, 1-18, and the phase shown, 0 or 1
    this.round = 0;
    this.phase = 1;
    // ? the tune is the 128K variant's (COLOURS: NO CLASH and its data there)
    this.tune128 = false;
    // ? the remake's SPECIAL KEYS: the keys' entities, a line each (the
    // keys of the settings will go there one day)
    this.keyEntities = [];
    // the tune has started; the end of LOAD TAPE is on its way
    this.tuned = false;
    this.ending = false;
  } // constructor

  newBorderEntity() {
    // the X in the corner sends keyPress Escape → the OPTIONS panel, for the
    // mouse and the touchscreen, which have no Escape; a click or a touch
    // anywhere else starts the game
    return new BorderEntity(true, false);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the intro is on black, border and paper (`$A4C9`)
    this.borderEntity.bkColor = ZXColor.black;
    this.desktopEntity.bkColor = ZXColor.black;

    this.screenEntity = new ZXVideoRAMEntity(this.desktopEntity, 0, 0);
    this.desktopEntity.addEntity(this.screenEntity);

    // the streams the intro prints: at once from localStorage, or from the
    // server when they are missing there (R-062)
    this.loadDataFiles(['zx/screen', 'zx/sound', 'zx/tune128'], (files, error) => this.initData(files, error));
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
    if (!files || !files['zx/screen']) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    // ★ `$F6A6`: the screen cleared and the grass
    this.composer = new ScreenComposer(files['zx/screen']);
    this.composer.titleF6A6();
    this.show();

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});

    // the tune (the menu has already had the gesture the browser wants for
    // audio); without the sound's data the intro is silent. It has the
    // volume of the music (the menu's MUSIC): a bus of its own. ? The
    // original's clicks after the pictures are left out (operator 2026-12-21)
    this.sendEvent(0, {id: 'openAudioBus', bus: 'music', options: {muted: this.app.muted.music}});
    // ? COLOURS: NO CLASH — the tune is the 128K variant's, on the chip's bus,
    // opened now so that it is ready for the first picture. A browser
    // without AudioWorklet says so: the chip's bus fails
    // (`unsupportedAudioBus`) and the tune is the 48K one (operator
    // 2026-12-20)
    this.tune128 = this.app.displayOptions.colours != 'original' && !this.app.audioManager.chipless && this.app.audioManager.tune128Ms() > 0;
    if (this.tune128) {
      this.sendEvent(0, {id: 'openAudioBus', bus: 'tune128', options: {muted: this.app.muted.music}});
      // ★ the manager may know only now that there is no chip (the cookie
      // `unsupportedAudioBus` is read when the first bus is made): the bus
      // is a silent one then and reports nothing — the 48K tune
      if (this.app.audioManager.chipless) {
        this.tune128 = false;
      }
    }

    // ★ `$F7AF`: the first phase comes after the heading is printed
    this.sendEvent(ScreenLayout.TITLE_FIRST_MS, {id: 'titlePhase'});
  } // initData

  /**
   * ★ The next half of a round of `$F7AF`, and the time it stays.
   */
  nextPhase() {
    this.phase ^= 1;
    if (this.phase == 0) {
      this.round++;
    }
    this.composer.titlePhaseF7AF(this.phase);
    this.show();
    // ? the tune from the first picture (★ the original: `$F7D6`, `$F7ED`
    // the effect 7 after each picture, `$F813` the tune over the last one)
    if (!this.tuned) {
      this.playTune(0);
    }
    // ? the gorilla goes on for as long as the intro stays (★ 18 rounds)
    this.sendEvent(ScreenLayout.TITLE_PHASE_MS[this.phase], {id: 'titlePhase'});
  } // nextPhase

  /**
   * The composer's picture on the screen — ? less the original's SPECIAL
   * KEYS (the rows 19 to 23, which hold nothing else), over which the
   * remake's own are written once the original has printed its (the first
   * phase), in the colours the original gave the cells.
   */
  show() {
    var screen = this.composer.screen.slice();
    var rows = MainModel.KEYS_ROWS;
    for (var row = rows[0]; row <= rows[1]; row++) {
      // a third of the screen 2048 bytes, a row of cells 32 bytes in each of its 8 lines
      var at = (row >> 3)*0x800+(row & 7)*32;
      for (var line = 0; line < 8; line++) {
        screen.fill(0, at+line*0x100, at+line*0x100+32);
      }
    }
    this.screenEntity.restore(screen);
    if (this.round > 0 && this.keyEntities.length == 0) {
      var colour = (row, column) => {
        var attribute = screen[0x1800+row*32+column];
        return ZXColor.color((attribute & 0x07)+((attribute & 0x40) ? 8 : 0));
      };
      var fonts = this.app.fonts.zxFonts8x8Bold;
      var text = (column, row, width, words, align, shift = 0) => {
        var entity = new TextEntity(this.desktopEntity, fonts, column*8+shift, row*8, width*8-shift, 8, words, colour(row, align == 'right' ? column+width-1 : column), false, {align: align});
        this.desktopEntity.addEntity(entity);
        return entity;
      };
      var keys = MainModel.SPECIAL_KEYS;
      keys.heading.forEach((line, index) => text(index, rows[0]+index, line.length, line, 'left'));
      keys.lines.forEach((line, index) => {
        // ★ the key ends at the colon in the column 5, the text begins 4 points before the column 7;
        // the key is the settings' (SETTINGS → KEYBOARD) and has the row from its left edge: SPACE, ENTER
        this.keyEntities.push(text(0, rows[0]+keys.heading.length+index, 6, (line.action ? Tool.prettyKey(this.app.controls.keyboard[line.action]) : line.key)+':', 'right'));
        text(7, rows[0]+keys.heading.length+index, 25, line.text, 'left', -4);
      });
    }
  } // show

  /**
   * ★ `$F813`: the tune — its first note, a rest, and then the round of
   * its notes for ever. ? At the end of LOAD TAPE one round, then the menu.
   * @param {number} part - 0 the rest, 1 the round.
   */
  playTune(part) {
    var audio = this.app.audioManager;
    this.tuned = true;
    if (this.tune128) {
      // ? COLOURS: NO CLASH — the tune of the 128K variant (`$C0E8`), which
      // has no rest before it
      this.sendEvent(0, {id: 'playSound', bus: 'tune128', sound: 'titleTune128', options: {repeat: true}});
      this.tapeEnd(audio.tune128Ms());
      return;
    }
    if (part == 0) {
      this.sendEvent(0, {id: 'playSound', bus: 'music', sound: 'titleRest', options: false});
      this.sendEvent(audio.titleMs('titleRest'), {id: 'titleTune', part: 1});
      return;
    }
    this.sendEvent(0, {id: 'playSound', bus: 'music', sound: 'titleTune', options: {repeat: true}});
    this.tapeEnd(audio.titleMs('titleTune'));
  } // playTune

  /**
   * ? The end of LOAD TAPE: the menu comes back after one round of the tune.
   * @param {number} round - The round of the tune, in ms.
   */
  tapeEnd(round) {
    if (this.tape && !this.ending) {
      // heard or not, the gorilla is there for the round's time
      this.ending = true;
      this.sendEvent(round > 0 ? round : MainModel.TAPE_END_MS, {id: 'titleEnd'});
    }
  } // tapeEnd

  shutdown() {
    super.shutdown();
    this.sendEvent(0, {id: 'closeAllAudioBuses'});
  } // shutdown

  handleEvent(event) {
    if (event.id == 'unsupportedAudioBus' && event.bus == 'tune128' && this.app.audioManager.ctx != null) {
      // ? no AudioWorklet: the 48K tune, which plays from samples anywhere
      // (with no AudioContext at all nothing plays, whichever tune)
      var playing = this.tune128 && this.tuned;
      this.tune128 = false;
      this.app.audioManager.chipless = true;
      if (playing) {
        // the tune was already sent to the bus that failed
        this.playTune(0);
      }
    }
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

      case 'titlePhase':
        this.nextPhase();
        return true;

      case 'titleTune':
        this.playTune(event.part);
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
              this.desktopEntity.addModalEntity(new PauseGameEntity(this.desktopEntity, 48, 57, 160, 86, 'OPTIONS', 'MenuModel'));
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
        // ★ any key (`$F7D6`, `$F813`)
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

      case 'errorAudioBus':
        this.app.showErrorMessage(event.error, 'reopen');
        return true;
    }

    return false;
  } // handleEvent

  /** a key came: the game — or, at the end of LOAD TAPE, the menu */
  go() {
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

/** how long the intro stays at the end of LOAD TAPE before the menu comes back by itself when the tune's data are missing, in ms */
MainModel.TAPE_END_MS = 4000;

/** ★ the rows of the original's SPECIAL KEYS: two of the heading and a line a key */
MainModel.KEYS_ROWS = [19, 23];

/**
 * ? The remake's SPECIAL KEYS in place of the original's (`3: TURN WALLY'S
 * COLOUR ON/OFF.`, `4: PAUSE THE GAME.`, `5: TURN TUNE IN GAME ON/OFF.`).
 * The keys of the sound and of the music are the settings' (SETTINGS →
 * KEYBOARD, MUTE SOUNDS and MUTE MUSIC).
 */
MainModel.SPECIAL_KEYS = {
  heading: ['SPECIAL', 'KEYS:'],
  lines: [
    {key: 'ESC', text: 'PAUSE THE GAME.'},
    {action: 'sounds', text: 'TURN SOUND IN GAME ON/OFF.'},
    {action: 'music', text: 'TURN MUSIC IN GAME ON/OFF.'}
  ]
};

export default MainModel;
