const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { PauseGameEntity } = await import('./pauseGameEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { GameAreaEntity } = await import('./gameAreaEntity.js?ver='+window.srcVersion);
const { ScrollTextEntity } = await import('../svision/js/platform/canvas2D/scrollTextEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { SpriteTool } = await import('../svision/js/spriteTool.js?ver='+window.srcVersion);
// begin code

/**
 * The game screen of the ZX version.
 *
 * The worker (gameWorker.js, WORKER-PROTOCOL.md) keeps the state and ticks,
 * one pass of the main loop at a time; this model routes the controls into
 * it and draws what comes back (R-037: on the worker's message, the
 * model's loop being the fallback).
 *
 * **M4: the whole game.** The worker has the original's memory (the data
 * files of the game and the ROM's font, which this model gives it) and the
 * original's main loop with the rooms' own routines over it (gameRules.js
 * over gameLogic.js): Wally walks, jumps and falls, goes from room to room
 * by the rooms' scripts, takes the objects and puts them down, shoots the
 * bow; the animals and the devices of the rooms take his lives. Every pass
 * sends the 6912 bytes of the original's video memory, which
 * {@link GameAreaEntity} shows — Wally as a layer of his own unless
 * SETTINGS > DISPLAY says COLOURS: ORIGINAL.
 *
 * ★ The original ends with a screen of its own — `DEAD-E-POOS!` after the
 * last life, the sequence `CONGRATULATIONS!` after the last puzzle — and
 * `YOU SOLVED nn%` (no score). The worker shows it as its last frame
 * (`ending`), keeps it for `endMs` or until a control is pressed, and then
 * says `gameOver` — the original's title (MainModel) comes back. The
 * percentage comes earlier, with `result`, the moment the game finds its
 * end, and goes to the hall of fame at once (operator 2026-12-26).
 *
 * ★ The original has six controls: left, right, jump, the action (in, up,
 * swim, use) and the two pockets. The remake has the same six, on keys
 * chosen in SETTINGS; on a touchscreen one half is a stick (left, right
 * and up for the action) and the other the buttons — the two pockets and
 * the jump.
 */
export class GameModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'GameModel';

    this.gameOver = false;
    // ★ the six inputs of the original
    this.controlsState = {left: false, right: false, jump: false, action: false, pick1: false, pick2: false, stow: false};
    this.worker = null;
    this.gameAreaEntity = null;
    // ? the running text of the panel as an entity of its own (runText)
    this.textEntity = null;
    this.textStrips = {};
    this.textSmooth = true;
    this.fpsEnabled = false;
    this.fps = {loops: 0, ticks: 0, messageDraws: 0, loopDraws: 0, since: false, lastPass: false, room: false, rates: '0/0/0/0'};
    // ★ The screen is drawn by whichever of the two clocks got there first.
    // A frame from the worker draws straight away and clears this flag; the
    // model loop draws only when the flag survived, so if the worker stops
    // ticking (pause, a modal, a stalled thread) the application goes on
    // drawing at its own rate (R-037, manicminer's CaveModel).
    this.needDraw = true;
    // a touch that is shorter than one pass of the worker has to be held
    this.heldTaps = {};
    // the last control state sent to the worker (sendControls)
    this.sentControls = false;
  } // constructor

  /**
   * The game's own border: the X in its corner opens the pause menu, and on
   * a touchscreen the two halves of the screen are the controls, so the
   * border carries them and their icons.
   * @returns {BorderEntity}
   */
  newBorderEntity() {
    // the X sends keyPress Escape → pauseGame, for the mouse and the touchscreen
    return new BorderEntity(true, this.app.controls.touchscreen.supported);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the game's border is black (`$BCCF`: XOR A / OUT ($FE),A)
    this.borderEntity.bkColor = ZXColor.black;
    this.desktopEntity.bkColor = ZXColor.black;

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});

    // ? the game's sounds are prepared by the audio manager and only
    // started here, as the worker's frames name them (`sounds`); the tune
    // of the game plays over and over on a bus of its own, started with
    // the first frame (the operator, 2026-12-25, as Manic Miner)
    this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds',
                       options: {muted: this.app.muted.sounds}});
    this.sendEvent(0, {id: 'openAudioBus', bus: 'gameMusic',
                       options: {muted: this.app.muted.music}});
    this.tunePlays = false;

    this.gameAreaEntity = new GameAreaEntity(this.desktopEntity, 0, 0);
    this.desktopEntity.addEntity(this.gameAreaEntity);
    // ? the running text: the window of the original's text, over the
    // game's picture; `?devSmooth=0` shows the original's own text instead
    this.textEntity = new ScrollTextEntity(this.desktopEntity, 16, 176, 224, 16, false, false, {speed: GameModel.TEXT_MS});
    this.desktopEntity.addEntity(this.textEntity);
    this.textSmooth = String(Tool.devParam('devSmooth', 1)) !== '0';

    // R-045: the indicator is in the border, the picture stays the game's
    this.fpsEnabled = typeof this.app.devModeName === 'string';

    this.showTouchIcons();

    this.worker = this.app.worker;
    this.app.inputEventsManager.sendEventsActiveKeys('Press');
    // the data the worker fills its memory with: at once from localStorage,
    // or from the server when they are missing there (R-062)
    this.loadDataFiles(GameModel.DATA_FILES, (files, error) => this.initData(files, error));
  } // init

  /**
   * The part of init() that needs the data files: starts the worker on a
   * new game.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files || GameModel.DATA_FILES.some((name) => !files[name])) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    // where the remake's randomness starts: the seed of the game's own
    // generator (the original has only the register R, ZADANI chap. 10).
    // A fixed seed is what makes a run repeatable — `?devSeed=` in
    // developer mode (R-058)
    var seed = Number(Tool.devParam('devSeed', Date.now() & 0xFFFF)) & 0xFFFF;
    // ? `?devRoom=`: the room the game starts in, 0-30 (developer mode)
    var room = Tool.devParam('devRoom', null);
    // ? `?devPoke=B934:E,F6D6:1`: bytes written into the original's data
    // when Wally is placed, address:value in hex — the pockets (`$B934`,
    // `$B935`), the flags of the puzzles, what the rooms' routines set
    var pokes = String(Tool.devParam('devPoke', '') || '').split(',').map((item) => item.split(':').map((part) => parseInt(part, 16)))
      .filter((pair) => pair.length == 2 && pair[0] >= 0 && pair[1] >= 0);
    this.musicSent = this.musicWanted();
    // the test flight (testFlightPage.php): its script sets this.flight
    this.flight = null;
    SpriteTool.scriptedSprite(this, this.app.appIconSprite);
    this.app.startWorkerSession({headless: false, seed: seed, passMs: ScreenLayout.PASS_MS,
                                 blockingMs: ScreenLayout.BLOCKING_MS,
                                 endMs: ScreenLayout.END_MS, finishedMs: ScreenLayout.FINISHED_MS,
                                 // ? `?devImmortal=1`: ★ the original's hidden option
                                 // (`$F6F6`, the keys D, P and 1 in its menu)
                                 immortal: Tool.devParam('devImmortal', false) ? true : false,
                                 // ? SETTINGS > DISPLAY, MUSIC: the original's key 5
                                 music: this.musicWanted(),
                                 room: room === null ? null : Number(room), pokes: pokes,
                                 // a game of a recording played by itself
                                 // (tools/mkflight.mjs), or null
                                 flight: this.flight,
                                 font: GameModel.romFont(), data: files});
    this.sendControls();
  } // initData

  /**
   * ★ The ROM's font the original prints the panel with (`$3D00`-`$3FFF`):
   * the ROM is not in the repository, svision's ZX font is the same 96
   * characters (tools/matchscreen.mjs holds it against the ROM).
   * @returns {number[]} 768 bytes.
   */
  static romFont() {
    var glyph = ScreenComposer.romGlyph();
    var font = [];
    for (var code = 0x20; code < 0x80; code++) {
      var bytes = glyph(code);
      for (var line = 0; line < 8; line++) {
        font.push(bytes[line]);
      }
    }
    return font;
  } // romFont

  shutdown() {
    super.shutdown();
    this.sendWorkerMessage({id: 'reset'});
    this.sendEvent(0, {id: 'stopAllAudioBuses'});
  } // shutdown

  sendWorkerMessage(event) {
    if (this.worker) {
      this.worker.postMessage(event);
    }
  } // sendWorkerMessage

  /**
   * Sets one control and sends the whole state over when it changed.
   * @param {string} action - The control action.
   * @param {boolean} value - Pressed or released.
   */
  setControl(action, value) {
    if (!(action in this.controlsState)) {
      // loudly, not silently: an action that nobody knows is a dead control
      console.error('GameModel: neznámá akce ovládání "'+action+'"');
      return;
    }
    if (this.controlsState[action] === value) {
      return;
    }
    this.controlsState[action] = value;
    this.sendControls();
  } // setControl

  /**
   * Sends the whole control state to the worker, only when it changed since
   * the last message.
   */
  sendControls() {
    var key = JSON.stringify(this.controlsState);
    if (key === this.sentControls) {
      return;
    }
    this.sentControls = key;
    this.sendWorkerMessage(Object.assign({id: 'controls'}, this.controlsState));
  } // sendControls

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;

      case 'blurWindow':
        this.pauseGame();
        return true;

      case 'continueGame':
        this.sendWorkerMessage({id: 'continue'});
        this.sendEvent(0, {id: 'continueAllAudioBuses'});
        return true;

      case 'releaseTouchAction':
        if (this.heldTaps[event.action]) {
          this.heldTaps[event.action]--;
        }
        this.releaseTouchAction(event.action);
        return true;

      case 'keyPress':
        // ? a screen of the end: it goes on with more than the game's
        // controls (the operator, 2027-01-02)
        if (this.endShown && GameModel.END_KEYS.indexOf(event.key) >= 0) {
          this.sendWorkerMessage({id: 'anyKey'});
          return true;
        }
        var key = event.key;
        if (key.length == 1) {
          key = key.toUpperCase();
        }
        switch (key) {
          // ★ The original's CAPS SHIFT + SPACE goes back to its menu
          // (`$BE91`). The remake binds Escape to a pause panel instead, as
          // the sibling remakes do — a browser tab that loses focus has to
          // stop somewhere.
          case 'Escape':
          case 'GamepadExit':
            this.pauseGame();
            return true;
          case 'Touch':
            if (this.borderEntity.leftControlEntity && this.borderEntity.leftControlEntity.pointOnEntity(event)) {
              this.app.inputEventsManager.touchesMap[event.identifier] = this.borderEntity.leftControlEntity;
              this.touchStart(event, 'left', this.borderEntity.leftControlEntity);
              return true;
            }
            if (this.borderEntity.rightControlEntity && this.borderEntity.rightControlEntity.pointOnEntity(event)) {
              this.app.inputEventsManager.touchesMap[event.identifier] = this.borderEntity.rightControlEntity;
              this.touchStart(event, 'right', this.borderEntity.rightControlEntity);
              return true;
            }
            break;
          case 'RetryTouch':
            this.setControl(event.action, true);
            return true;
        }
        // MUTE MUSIC and MUTE SOUNDS of SETTINGS → KEYBOARD
        var mute = this.app.muteAction(key);
        if (mute !== false) {
          this.app.toggleMuted(mute);
          return true;
        }
        var action = this.controlAction(key);
        if (action !== false) {
          this.setControl(action, true);
          return true;
        }
        break;

      case 'keyRelease':
        var releasedKey = event.key;
        if (releasedKey.length == 1) {
          releasedKey = releasedKey.toUpperCase();
        }
        if (releasedKey == 'Touch') {
          this.touchEnd(event);
          return true;
        }
        var releasedAction = this.controlAction(releasedKey);
        if (releasedAction !== false) {
          this.setControl(releasedAction, false);
          return true;
        }
        break;

      case 'keyMove':
        if (event.key == 'Touch') {
          this.touchMove(event);
          return true;
        }
        break;

      case 'errorAudioBus':
        this.app.showErrorMessage(event.error, 'reopen');
        return true;
    }

    return false;
  } // handleEvent

  /**
   * ? Whether the tune of the game is wanted: not when the music is muted
   * (the pause's MUSIC: MUTE) or its slider is at nought. ★ The original's
   * key 5 turns the tune off and on, and with it off the steps are heard
   * (the effect 5) — so a player without the music hears Wally walk (the
   * operator, 2026-12-25); the worker presses the key.
   * @returns {boolean}
   */
  musicWanted() {
    return !this.app.muted.music && this.app.audioManager.volume.music > 0;
  } // musicWanted

  /**
   * ? What a frame sounds like: the sounds its pass has called, one
   * after another as one prepared sound, and the tune of the game — on
   * from the first frame of the game to the screen of its end.
   * @param {Object} data - The `frame` message.
   */
  hearFrame(data) {
    if (data.sounds && data.sounds.length > 0) {
      this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'game:'+data.sounds.join('+'), options: false});
    }
    var tune = !data.ending && data.music !== false;
    if (tune !== this.tunePlays) {
      this.tunePlays = tune;
      if (tune) {
        this.sendEvent(0, {id: 'playSound', bus: 'gameMusic', sound: 'gameTune', options: {repeat: true}});
      } else {
        this.sendEvent(0, {id: 'stopAudioBus', bus: 'gameMusic'});
      }
    }
  } // hearFrame

  /** pauses the worker and opens the pause menu */
  pauseGame() {
    if (this.desktopEntity.modalEntity || this.gameOver) {
      return;
    }
    this.sendWorkerMessage({id: 'pause'});
    this.sendEvent(0, {id: 'pauseAllAudioBuses'});
    this.desktopEntity.addModalEntity(new PauseGameEntity(this.desktopEntity, 48, 57, 160, 86, 'PAUSE GAME', 'MenuModel'));
  } // pauseGame

  handleWorkerMessage(event) {
    var data = event.data;
    switch (data.id) {
      case 'frame':
        // the frame is a screen of the end that waits for a key
        this.endShown = !!data.ending;
        if (this.fps.lastPass !== false && data.pass > this.fps.lastPass) {
          this.fps.ticks += data.pass-this.fps.lastPass;
        }
        this.fps.lastPass = data.pass;
        // how the game stands, for EXIT GAME of the pause
        if (typeof data.percent === 'number') {
          this.standing = {percent: data.percent};
        }
        // the room goes to the readout at once, not with the next second
        if (typeof data.room === 'number' && data.room !== this.fps.room) {
          this.fps.room = data.room;
          this.showFps();
        }
        this.hearFrame(data);
        // ? the music muted or back under the pause: the worker presses
        // the original's key 5
        if (this.musicSent !== this.musicWanted()) {
          this.musicSent = this.musicWanted();
          this.sendWorkerMessage({id: 'music', on: this.musicSent});
        }
        if (this.gameAreaEntity) {
          // ? the original's text out of the picture, the text entity
          // runs it
          var smoothText = this.runsText(data);
          this.gameAreaEntity.textOut = smoothText;
          this.gameAreaEntity.setFrame(data);
          this.runText(data, smoothText);
        }
        this.updateBorder(data.border);
        this.fps.messageDraws++;
        this.drawModel();
        this.needDraw = false;
        break;
      case 'result':
        // the game has just found its end — the last life lost, or the game
        // played to its end: the result goes to the hall of fame at once,
        // before the original's screens of the end (operator 2026-12-26);
        // a test flight stores its result too
        if (!this.resultStored) {
          this.resultStored = true;
          this.app.gameResult = {won: !!data.won, percent: data.percent};
          this.app.score = data.percent;
          if (data.percent) {
            this.fetchData('saveGame.db', false, {name: this.app.playerName, score: data.percent, completed: data.won ? 1 : 0});
          }
        }
        break;
      case 'gameOver':
        // the original's screens of the end are over: its title with the
        // tune, as the original goes (operator 2026-12-26; the remake has
        // no screen of its own here)
        if (!this.gameOver) {
          this.gameOver = true;
          this.app.setModel('MainModel');
        }
        break;
      case 'error':
        console.error(data.message);
        break;
    }
  } // handleWorkerMessage

  /**
   * EXIT GAME of the pause (PauseGameEntity calls it before it leaves for
   * the menu): the game left unfinished goes to the hall of fame as it
   * stands (operator 2026-12-26).
   */
  leaveGame() {
    if (!this.resultStored && this.standing && this.standing.percent) {
      this.resultStored = true;
      this.fetchData('saveGame.db', false, {name: this.app.playerName, score: this.standing.percent, completed: 0});
    }
  } // leaveGame

  /** saveGame.db has stored the result: the best score comes back */
  setData(data) {
    if (data.data && data.data.hiScore !== undefined) {
      this.app.hiScore = data.data.hiScore;
    }
  } // setData

  errorData(error) {
  } // errorData

  /**
   * The border as the worker's frame has it (the last write to port `$FE`).
   * @param {number} border - The colour, 0-7.
   */
  updateBorder(border) {
    var color = ZXColor[ZXColor.colorsNames[(border || 0) & 7]];
    if (this.borderEntity.bkColor !== color) {
      this.borderEntity.bkColor = color;
      this.desktopEntity.bkColor = color;
    }
  } // updateBorder

  /**
   * Maps a key or gamepad event onto a control action. The keyboard keys are
   * **only** the configured ones (`app.controls.keyboard` — the arrows,
   * SPACE to jump, ENTER and SHIFT for the pockets by default, remapped from
   * SETTINGS);
   * the gamepad keys are the fixed names the library gives its buttons.
   * @param {string} key - The event key.
   * @returns {string|false} The action, or false.
   */
  controlAction(key) {
    var kb = this.app.controls.keyboard;
    var is = (configured) => configured === key
      || (typeof configured === 'string' && configured.length == 1 && configured.toUpperCase() === key);
    if (is(kb.left) || key == 'GamepadLeft') { return 'left'; }
    if (is(kb.right) || key == 'GamepadRight') { return 'right'; }
    if (is(kb.jump) || key == 'GamepadJump' || key == 'GamepadFire') { return 'jump'; }
    if (is(kb.action) || key == 'GamepadAction') { return 'action'; }
    if (is(kb.pick1) || key == 'GamepadPick1') { return 'pick1'; }
    if (is(kb.pick2) || key == 'GamepadPick2') { return 'pick2'; }
    return false;
  } // controlAction

  /**
   * What this half of the screen does: the stick or the buttons
   * (controlsOptions.touchscreen.halves). Which half is which is the
   * left-handed / right-handed choice in SETTINGS.
   * @param {string} side - 'left' or 'right'.
   * @returns {Object} {icon, zones}
   */
  touchHalf(side) {
    var ts = this.app.controlsOptions.touchscreen;
    return ts.halves[ts.types[this.app.controls.touchscreen.type][side].half];
  } // touchHalf

  /**
   * Icons into the border: what each half of the screen does. The border draws
   * them only where there is room for them outside the play area.
   */
  showTouchIcons() {
    if (!this.app.controls.touchscreen.supported || !this.borderEntity) {
      return;
    }
    var icons = this.app.controlsOptions.touchscreen.icons;
    this.borderEntity.setGameControlIcons(icons[this.touchHalf('left').icon],
                                          icons[this.touchHalf('right').icon]);
  } // showTouchIcons

  /**
   * The zone of the layout under the finger. `rect` is a fraction of the half,
   * so it is worked out from where on that half the finger is, not from pixels.
   * @param {Object} event - The touch event (x, y).
   * @param {string} side - 'left' or 'right'.
   * @param {Object} entity - The half of the screen (borderEntity).
   * @returns {Object|false} The zone, or false.
   */
  touchZone(event, side, entity) {
    var half = this.touchHalf(side);
    var width = Math.max(entity.width, 1), height = Math.max(entity.height, 1);
    var rx = (event.x-(entity.parentX+entity.x))/width;
    var ry = (event.y-(entity.parentY+entity.y))/height;
    for (var z = 0; z < half.zones.length; z++) {
      var r = half.zones[z].rect;
      if (rx >= r[0] && rx <= r[0]+r[2] && ry >= r[1] && ry <= r[1]+r[3]) {
        return half.zones[z];
      }
    }
    return false;
  } // touchZone

  /**
   * A new touch on a half of the screen. There can be several at once: each
   * keeps its own record in `touchesGameControls` and the control state is
   * their sum, so walking and jumping go together.
   * @param {Object} event - The touch event.
   * @param {string} side - 'left' or 'right'.
   * @param {Object} entity - The half of the screen.
   */
  touchStart(event, side, entity) {
    var zone = this.touchZone(event, side, entity);
    var control = {side: side, entity: entity, action: false,
                   type: zone === false ? 'none' : zone.type,
                   control: zone === false ? false : zone.control,
                   actions: zone === false ? false : zone.actions,
                   tap: zone !== false && zone.type == 'button' && !!zone.tap,
                   since: this.app.now,
                   origin: {x: event.x, y: event.y},
                   at: {x: event.x, y: event.y}};
    this.app.inputEventsManager.touchesGameControls[event.identifier] = control;
    // A button holds its action from the moment the finger lands; the stick
    // does nothing until the finger moves, so a tap on it sends nothing.
    if (zone !== false && zone.type == 'button') {
      control.action = zone.action;
      this.setControl(zone.action, true);
    }
  } // touchStart

  /**
   * The finger came up. A short tap has to be **held**: the worker reads the
   * controls once per pass of the main loop (80 ms), so a tap shorter than
   * one pass would never be seen at all.
   * @param {Object} event - The touch event.
   */
  touchEnd(event) {
    var controls = this.app.inputEventsManager.touchesGameControls;
    var control = controls[event.identifier];
    if (control === undefined) {
      return;
    }
    delete controls[event.identifier];
    if (control.action === false) {
      return;
    }
    var rest = this.app.controlsOptions.touchscreen.tapHoldTime-(this.app.now-control.since);
    if (control.tap && rest > 0) {
      this.heldTaps[control.action] = (this.heldTaps[control.action] || 0)+1;
      this.sendEvent(rest, {id: 'releaseTouchAction', action: control.action});
      return;
    }
    [].concat(control.action).forEach((action) => this.releaseTouchAction(action));
  } // touchEnd

  /**
   * Releases an action, but only when no other finger is still holding it —
   * two fingers on the same action must not cancel each other.
   * @param {string} action - The control action.
   */
  releaseTouchAction(action) {
    if (this.heldTaps[action]) {
      return;
    }
    var controls = this.app.inputEventsManager.touchesGameControls;
    var held = Object.keys(controls).some((id) => controls[id].action !== false
                                                  && [].concat(controls[id].action).indexOf(action) !== -1);
    if (!held) {
      this.setControl(action, false);
    }
  } // releaseTouchAction

  /**
   * Writes the developer readout into the border: the room the worker is
   * in and the four rates of R-045, for instance `#00 FPS:60/12/12/48`.
   */
  showFps() {
    if (!this.fpsEnabled || !this.borderEntity) {
      return;
    }
    var room = this.fps.room === false ? '--' : (this.fps.room < 10 ? '0' : '')+this.fps.room;
    this.borderEntity.setFps('#'+room+' FPS:'+this.fps.rates);
  } // showFps

  /**
   * The finger moved. The stick is **absolute**: the direction is where the
   * finger has moved to from where it landed, with a dead zone of
   * `joystickStep` in the middle. It holds two directions at once, the
   * diagonals.
   * @param {Object} event - The touch event.
   */
  touchMove(event) {
    var controls = this.app.inputEventsManager.touchesGameControls;
    var control = controls[event.identifier];
    if (control === undefined || control.type != 'joystick') {
      return;
    }
    control.at = {x: event.x, y: event.y};
    var step = this.app.controlsOptions.touchscreen.joystickStep;
    var axis = {x: false, y: false};
    if (control.control == 'horizontal' || control.control == 'both') {
      if (event.x-control.origin.x < -step) { axis.x = control.actions.left; }
      if (event.x-control.origin.x > step) { axis.x = control.actions.right; }
    }
    if (control.control == 'vertical' || control.control == 'both') {
      if (event.y-control.origin.y < -step) { axis.y = control.actions.up; }
      if (event.y-control.origin.y > step) { axis.y = control.actions.down; }
    }
    var next = [axis.x, axis.y].filter((action) => action !== false);
    var previous = control.action === false ? [] : [].concat(control.action);
    if (previous.length == next.length && previous.every((action) => next.indexOf(action) !== -1)) {
      return;
    }
    control.action = next.length == 0 ? false : (next.length == 1 ? next[0] : next);
    previous.forEach((action) => {
      if (next.indexOf(action) === -1) {
        this.releaseTouchAction(action);
      }
    });
    next.forEach((action) => this.setControl(action, true));
  } // touchMove

  updateFps(timestamp) {
    if (!this.fpsEnabled) {
      return;
    }
    this.fps.loops++;
    if (this.fps.since === false) {
      this.fps.since = timestamp;
      return;
    }
    var elapsed = timestamp-this.fps.since;
    if (elapsed >= 1000) {
      this.fps.rates = Math.round(this.fps.loops*1000/elapsed)+'/'+Math.round(this.fps.ticks*1000/elapsed)+'/'+Math.round(this.fps.messageDraws*1000/elapsed)+'/'+Math.round(this.fps.loopDraws*1000/elapsed);
      this.showFps();
      this.fps.loops = 0;
      this.fps.ticks = 0;
      this.fps.messageDraws = 0;
      this.fps.loopDraws = 0;
      this.fps.since = timestamp;
    }
  } // updateFps

  /**
   * ? Whether the running text of a frame is the text entity's: always
   * (but `?devSmooth=0`) when the frame is a picture of the game.
   * @param {Object} data - The `frame` message.
   * @returns {boolean}
   */
  runsText(data) {
    return this.textSmooth && !!this.textEntity && data.text !== false && data.text !== undefined;
  } // runsText

  /**
   * ? The running text of the panel (the operator, 2026-12-21). ★ The
   * original moves it half a character a pass. Here the text runs by itself
   * at a constant speed: a text a room's routine asks for (`frame.text`)
   * starts when none is running, runs to its end and starts again as long
   * as the room goes on asking for it; in a room that does not ask the
   * running one runs out and no other starts. The original's own text is
   * out of the picture (GameAreaEntity.textOut); its memory is its own.
   * @param {Object} data - The `frame` message.
   * @param {boolean} smooth - {@link GameModel#runsText}.
   */
  runText(data, smooth) {
    var entity = this.textEntity;
    if (!entity) {
      return;
    }
    if (!smooth) {
      entity.stop();
      return;
    }
    // the colour of the text's cells in the frame (bright green)
    var attribute = data.screen[GameModel.TEXT_ATTRIBUTE];
    var colour = ZXColor.color((attribute & 0x07)+((attribute & 0x40) ? 8 : 0));
    if (entity.penColor !== colour) {
      entity.penColor = colour;
      entity.cleanCache();
    }
    if (data.text && !entity.rolling) {
      if (!this.textStrips[data.text.id]) {
        this.textStrips[data.text.id] = GameModel.textStrip(this.app.fonts.zxFonts8x8Bold, data.text.text);
      }
      entity.roll(this.textStrips[data.text.id]);
    }
  } // runText

  /**
   * ★ A text as the original prints it (`$A7F1`): the ROM's font made bold
   * (the application's font made for it, GameApp.boldFont), every point two
   * wide and every line twice. `$D284` moves the lines 1 to 14 of the 16
   * only — the first and the last stay where the character was printed,
   * out of sight.
   * @param {ZXFonts8x8} fonts - The bold font, not proportional.
   * @param {string} text - The text.
   * @returns {Object} {width, height, bits} of ScrollTextEntity.
   */
  static textStrip(fonts, text) {
    var strip = ScrollTextEntity.textStrip(fonts, text, 2, 16);
    strip.bits.fill(0, 0, strip.width);
    strip.bits.fill(0, 15*strip.width);
    return strip;
  } // textStrip

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    }

    // R-045: counted before the needDraw branch; R-037: the loop draws only
    // when no worker message has drawn since its last pass
    this.updateFps(timestamp);
    // ? the running text moves between the worker's frames; a pause holds it
    if (this.textEntity) {
      this.textEntity.frozen = !!this.desktopEntity.modalEntity;
      if (this.textEntity.loopEntity(timestamp) && !this.textEntity.frozen) {
        this.needDraw = true;
      }
    }
    if (this.needDraw) {
      this.fps.loopDraws++;
      this.drawModel();
    }
    this.needDraw = true;
  } // loopModel

} // GameModel

/** the data files the worker's memory is filled with (db/appData.php) */
GameModel.DATA_FILES = ['zx/sound', 'zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game', 'zx/colours'];

/** ? the running text: milliseconds a logical pixel — ★ the original's 8 points in a pass of 80 ms */
GameModel.TEXT_MS = 10;
/** the attribute of the text's cells: the row 22, the column 2 */
GameModel.TEXT_ATTRIBUTE = 0x1800+22*32+2;

/**
 * ? what ends a screen of the end besides the game's controls: Enter, the
 * space bar, a click of the mouse, a touch, OK and EXIT of the gamepad
 */
GameModel.END_KEYS = ['Enter', ' ', 'Mouse1', 'Mouse2', 'Mouse4', 'Touch', 'GamepadOK', 'GamepadExit'];

export default GameModel;
