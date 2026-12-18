const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
const { RomLoader } = await import('./romLoader.js?ver='+window.srcVersion);
const { TapeSounds } = await import('./tapeSounds.js?ver='+window.srcVersion);
// begin code

/**
 * Loading from tape, the way the original does it: `LOAD ""` typed on the ZX
 * keyboard, then the three blocks of the Three Weeks in Paradise tape in
 * its own order and timing, and what the ROM, the tape's BASIC and its
 * loader put on the screen meanwhile.
 *
 * ★ The tape (sources/docs/tape_layout.md): a header and a BASIC program at
 * the ROM's speed, then **one block** without a header read by the tape's
 * own loader — a modified copy of the ROM's LD-BYTES hidden in the BASIC —
 * at a faster speed (bits of 595 / 1190 T instead of 855 / 1710 T):
 * `$4000`-`$FF22`, the picture, the scrambled program and the loader's own
 * end in one. What the screen shows is measured on a load simulated pulse
 * by pulse (tools/traceloading.py) and is the work of romLoader.js, checked
 * against it frame by frame (tools/matchtape.mjs):
 *
 * - `Program: PARADISE! ` on row 1, black on white
 * - the BASIC runs: the border and the screen black, `LOADING` bright white
 *   on the bottom row
 * - the block's pilot tone and its data stripe the border ★ **black and
 *   yellow** (the ROM's are red and cyan, blue and yellow)
 * - the picture arrives byte by byte from the top and writes over `LOADING`
 * - the program loads under the finished picture, for three minutes
 *
 * The header and the start of the turbo block are played **with their
 * bytes** (audioManager.tapeBlockSound): the sound sends an event after
 * every byte and the picture is put into the video memory out of the very
 * bytes that were heard. The BASIC and the program are not in the remake's
 * data — not a byte of the program is in the repository: the BASIC is a
 * pilot tone and noise in the block's timing, the program noise that
 * follows the picture's last byte without a gap, as on the tape.
 *
 * The remake shortens the waits (as its siblings do): the pilot tones to
 * PILOT_MS, the pauses to PAUSE_MS, the BASIC to BASIC_MS and the program's
 * three minutes to PROGRAM_MS; data/zx/tape.json keeps the tape's own
 * numbers. The picture is whole: it takes the time its bytes take.
 *
 * ★ The original then shows its intro — the gorilla, with a tune after it —
 * and its own menu. Here the end of the tape is the same intro
 * (mainModel.js, `TapeTitleModel` of the application), which goes back to
 * the remake's menu.
 */
export class TapeLoadingModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'TapeLoadingModel';

    this.inputLineEntity = null;
    this.commandPhase = 0;
    // the K cursor, the keyword, the quotes; the L cursor flashes at the end
    this.command = ['K', 'LOAD L', 'LOAD "L', 'LOAD ""L', ''];
    this.screenEntity = null;
    this.app.stack.flashState = false;
    this.tapeBreak = false;
    // ★ the line BREAK reports while the ROM loads the BASIC: the command
    // typed directly, 0:1
    this.tapeBreakLine = '0:1';
    // whether BREAK gets its report. While the ROM loads the BASIC it does.
    // ★ Once the BASIC has started the loader, the interrupts are off and
    // the loader answers BREAK with a jump to address 0 — a reset; the
    // remake goes straight back to the menu
    this.breakable = true;
    this.tapePhase = false;
    this.tape = null;
    this.blocks = null;
    this.loading = null;
    this.loader = null;
  } // constructor

  /**
   * The tape as a script: the blocks in the order of the tape, the pauses
   * between them and what happens on the screen in between.
   * @returns {Object[]} The steps.
   */
  script() {
    var pause = (n, extra) => Object.assign({id: 'pause', duration: TapeLoadingModel.PAUSE_MS[n-1]}, extra || {});
    var pilot = (n) => ({id: 'pilot', block: n, duration: TapeLoadingModel.PILOT_MS[n-1]});
    return [
      {id: 'pause', duration: 1000},
      // the ROM loads the BASIC: header, then the program
      {id: 'block', block: 1, end: {id: 'programName', header: 1}},
      pause(1),
      pilot(2),
      {id: 'noise', block: 2, duration: TapeLoadingModel.BASIC_MS, end: {id: 'runBasic'}},
      pause(2),
      // ★ the loader in the BASIC: the one turbo block — the picture with
      // its bytes, then the program as noise, cut short. After it the
      // program has started (`$F6A6`): its intro — mainModel.js (endStep)
      {id: 'picture', block: 3, duration: TapeLoadingModel.PROGRAM_MS}
    ];
  } // script

  init() {
    super.init();

    this.borderEntity.bkColor = ZXColor.white;
    this.desktopEntity.bkColor = ZXColor.white;

    // the machine's screen, written by the loader (romLoader.js)
    this.screenEntity = new ZXVideoRAMEntity(this.desktopEntity, 0, 0);
    this.screenEntity.clear(0, RomLoader.BASIC_ATTRIBUTE);
    this.desktopEntity.addEntity(this.screenEntity);

    // the bottom line: the command being typed, then the reports
    this.inputLineEntity = new TextEntity(this.desktopEntity, this.app.fonts.zxFonts8x8Mono, 0, 23*8, 32*8, 8, '© 1982 Sinclair Research Ltd', ZXColor.black, false, {align: 'left'});
    this.desktopEntity.addEntity(this.inputLineEntity);

    // the tape and the picture: at once from localStorage, or from the
    // server when they are missing there (R-062)
    this.loadDataFiles(['zx/tape', 'zx/loading'], (files) => this.initData(files));
  } // init

  /**
   * The part of init() that needs the data files.
   * @param {Object|null} files - tape and loading, or null.
   */
  initData(files) {
    if (this.app.model !== this) {
      return;
    }
    files = files || {};
    this.loading = files['zx/loading'];
    var tape = files['zx/tape'];
    if (!tape || !tape.blocks || !this.loading) {
      this.inputLineEntity.setText('TAPE DATA MISSING (tools/mktape.py)');
      this.sendEvent(3000, {id: 'setMenuModel'});
      return;
    }
    // the pilots cut to PILOT_MS for the sound; the tape's own numbers stay
    // in the data
    this.blocks = tape.blocks.map((block, i) => Object.assign({}, block,
      {pilotPulses: Math.round(TapeLoadingModel.PILOT_MS[i]*3500/block.pilot)}));
    this.app.audioManager.tapeData = {blocks: this.blocks};
    this.app.audioManager.tapeScreen = TapeSounds.base64(this.loading.screen);
    this.tape = this.script();

    this.loader = new RomLoader(this.loading);
    this.loader.reset();
    this.loader.dirty.length = 0;
    this.screenEntity.restore(this.loader.screen);

    this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds', options: {}});
    this.sendEvent(1000, {id: 'updateCommand'});

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData

  newBorderEntity() {
    // no X in the border, like the other screens: a click or a touch anywhere
    // in the border is BREAK (handleEvent) while the ROM loads the BASIC, a
    // second one goes back to the menu; from the BASIC on it goes back at
    // once, and Escape or GamepadExit go back straight away always
    return new BorderEntity(false, false);
  } // newBorderEntity

  shutdown() {
    super.shutdown();
    this.sendEvent(0, {id: 'closeAllAudioBuses'});
  } // shutdown

  /**
   * The next step of the tape.
   */
  nextStep() {
    if (this.tapeBreak) {
      return;
    }
    var step = this.tape[this.tapePhase];
    if (step.start) {
      this.handleEvent(step.start);
    }
    switch (step.id) {
      case 'block':
        this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'tapeBlock'+step.block, options: false});
        this.sendEvent(0, {id: 'setBorderAnimation', value: this.pilotTone(step.block)});
        // the block ends itself with `tapeBlockEnd`; this only catches a bus
        // that never got to play it. The length is the sound's own
        // (audioManager.tapeBlockMs)
        this.sendEvent(this.app.audioManager.tapeBlockMs(step.block)+2000, {id: 'updateTape'});
        return;
      case 'picture':
        // ★ the turbo block: the sound goes on with noise after the
        // picture's last byte, whose `tapeByte` starts the step's own time
        // (handleEvent); this timer only catches a bus that plays nothing
        this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'tapeBlock'+step.block, options: false});
        this.sendEvent(0, {id: 'setBorderAnimation', value: this.pilotTone(step.block)});
        this.sendEvent(this.app.audioManager.tapeBlockMs(step.block)+2000+step.duration, {id: 'updateTape'});
        return;
      case 'pilot':
        this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'tapePilot'+step.block, options: {repeat: true}});
        this.sendEvent(0, {id: 'setBorderAnimation', value: this.pilotTone(step.block)});
        this.sendEvent(step.duration, {id: 'updateTape'});
        return;
      case 'noise':
        this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'tapeNoise'+step.block, options: false});
        this.sendEvent(0, {id: 'setBorderAnimation', value: this.dataTone(step.block)});
        this.sendEvent(step.duration, {id: 'updateTape'});
        return;
      case 'pause':
        this.sendEvent(0, {id: 'stopAudioBus', bus: 'sounds'});
        this.sendEvent(0, {id: 'setBorderAnimation', value: false});
        this.sendEvent(step.duration, {id: 'updateTape'});
        return;
    }
  } // nextStep

  /**
   * The stripes of a block's pilot tone: the ROM's red and cyan, or ★ the
   * black and yellow of the tape's own loader for the turbo block.
   * @param {number} number - The block, 1-3.
   * @returns {string} The border animation.
   */
  pilotTone(number) {
    return this.blocks[number-1].turbo ? 'turboPilot' : 'pilotTone';
  } // pilotTone

  /**
   * The stripes of a block's data: the ROM's blue and yellow, or ★ the
   * black and yellow of the tape's own loader for the turbo block.
   * @param {number} number - The block, 1-3.
   * @returns {string} The border animation.
   */
  dataTone(number) {
    return this.blocks[number-1].turbo ? 'turboTone' : 'dataTone';
  } // dataTone

  /**
   * The step is over: what it leaves behind, and the step after it.
   */
  endStep() {
    this.cancelEvent('updateTape');
    var step = this.tape[this.tapePhase];
    if (step.end) {
      this.handleEvent(step.end);
    }
    this.tapePhase++;
    if (this.tapePhase < this.tape.length) {
      this.nextStep();
    } else {
      this.sendEvent(0, {id: 'setTitleModel'});
    }
  } // endStep

  /**
   * Copies what the loader wrote into its screen to the entity.
   */
  flushLoader() {
    var dirty = this.loader.dirty;
    for (var i = 0; i < dirty.length; i++) {
      this.screenEntity.pokeOffset(dirty[i], this.loader.screen[dirty[i]]);
    }
    dirty.length = 0;
  } // flushLoader

  /**
   * The ten characters of a header's name (data/tape.json: the header's
   * bytes in hex, the flag and the type first).
   * @param {number} number - The block, 1-3.
   * @returns {string}
   */
  headerName(number) {
    var bytes = this.blocks[number-1].bytes;
    var name = '';
    for (var i = 2; i < 12; i++) {
      name += String.fromCharCode(parseInt(bytes.substr(i*2, 2), 16));
    }
    return name;
  } // headerName

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;

      case 'updateCommand':
        this.inputLineEntity.options.animationMode = 'flashReverseColors';
        this.inputLineEntity.setText(this.command[this.commandPhase]);
        this.inputLineEntity.options.flashMask = '';
        if (this.command[this.commandPhase].length > 0) {
          this.inputLineEntity.options.flashMask = this.inputLineEntity.options.flashMask.padStart(this.command[this.commandPhase].length-1, ' ')+'#';
        }
        this.commandPhase++;
        this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'keyboardSound', options: false});
        if (this.commandPhase < this.command.length) {
          this.sendEvent(TapeLoadingModel.KEY_TYPE_MS, {id: 'updateCommand'});
        } else {
          this.inputLineEntity.hide = true;
          this.inputLineEntity.options.animationMode = false;
          this.inputLineEntity.options.flashMask = '';
          this.tapePhase = 0;
          this.nextStep();
        }
        return true;

      case 'updateTape':
        if (!this.tapeBreak && this.tapePhase !== false) {
          this.endStep();
        }
        return true;

      case 'tapePilotEnd':
        if (!this.tapeBreak) {
          this.sendEvent(0, {id: 'setBorderAnimation', value: this.dataTone(event.data.block)});
        }
        return true;

      case 'tapeByte':
        // ★ a byte of the turbo block has gone down the tape: the loader
        // puts it where its code says, from `$4000` on
        if (!this.tapeBreak && event.data.block == TapeLoadingModel.SCREEN_BLOCK) {
          this.loader.byte(event.data.at, event.data.value);
          this.flushLoader();
          var pictureStep = this.tapePhase === false ? null : this.tape[this.tapePhase];
          if (event.data.at == this.loading.picture-1 && pictureStep && pictureStep.id == 'picture') {
            // the picture is whole; the program — noise — for the step's time
            this.cancelEvent('updateTape');
            this.sendEvent(pictureStep.duration, {id: 'updateTape'});
          }
        }
        return true;

      case 'tapeBlockEnd':
        var step = this.tapePhase === false ? null : this.tape[this.tapePhase];
        if (!this.tapeBreak && step && step.id == 'block' && step.block == event.data.block) {
          this.endStep();
        }
        return true;

      case 'programName':
        this.loader.programName(this.headerName(event.header));
        this.flushLoader();
        return true;

      case 'runBasic':
        // ★ line 10: BORDER 0: PAPER 0: INK 0: BRIGHT 0: FLASH 0: CLS:
        // PRINT #1;TAB 12; INK 7; BRIGHT 1;"LOADING", then the loader
        this.breakable = false;
        this.loader.runBasic();
        this.flushLoader();
        this.borderEntity.bkColor = ZXColor.color(this.loader.border);
        this.desktopEntity.bkColor = this.borderEntity.bkColor;
        return true;

      case 'setTitleModel':
        // ★ the program has started (`$F6A6`): its intro — the title's
        // model, which leaves for the menu
        this.app.setModel('TapeTitleModel');
        return true;

      case 'setMenuModel':
        this.app.setModel('MenuModel');
        return true;

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
            this.app.setModel('MenuModel');
            return true;
          case ' ':
          case 'Enter':
          case 'GamepadOK':
            if (this.break()) {
              return true;
            }
            break;
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            this.app.inputEventsManager.keysMap[event.key] = this.borderEntity;
            return true;
          case 'Touch':
            this.app.inputEventsManager.touchesMap[event.identifier] = this.borderEntity;
            return true;
        }
        break;

      case 'keyRelease':
        switch (event.key) {
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            if (this.app.inputEventsManager.keysMap[event.key] === this.borderEntity) {
              this.break();
            }
            return true;
          case 'Touch':
            if (this.app.inputEventsManager.touchesMap[event.identifier] === this.borderEntity) {
              this.break();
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

  /**
   * Stops the load the way BREAK does on the real machine, or leaves when
   * the tape is already stopped. From the BASIC on the remake goes straight
   * back to the menu (`breakable`) — and that is also the key the original
   * waits for at the end of the tape.
   * @returns {boolean} True when the event was consumed.
   */
  break() {
    if (this.tapeBreak) {
      this.app.setModel('MenuModel');
      return true;
    }

    if (this.tapePhase !== false) {
      if (!this.breakable) {
        this.app.setModel('MenuModel');
        return true;
      }
      this.cancelEvent('updateTape');
      this.cancelEvent('setMenuModel');
      this.sendEvent(0, {id: 'stopAudioBus', bus: 'sounds'});
      this.tapeBreak = true;
      this.inputLineEntity.setText('D BREAK - CONT repeats, '+this.tapeBreakLine);
      this.inputLineEntity.hide = false;
      this.sendEvent(0, {id: 'setBorderAnimation', value: false});
      this.sendEvent(5000, {id: 'setMenuModel'});
      return true;
    }
    return false;
  } // break

  loopModel(timestamp) {
    super.loopModel(timestamp);
    this.drawModel();
  } // loopModel

} // TapeLoadingModel

/** the block of the tape that carries the picture */
TapeLoadingModel.SCREEN_BLOCK = 3;
/** the pilot tones of the three blocks as the remake plays them, in ms (the tape's: 5.0, 2.0 and 2.0 s) */
TapeLoadingModel.PILOT_MS = [3000, 2000, 2000];
/** the pauses after the first two blocks as the remake plays them, in ms (the tape's: 1005 and 1737) */
TapeLoadingModel.PAUSE_MS = [1000, 1700, 0];
/** the noise for the BASIC, in ms (the tape's 616 bytes: 3.3 s) */
TapeLoadingModel.BASIC_MS = 3000;
/** the noise for the program after the picture, in ms (the tape's 42 019 bytes: 2 min 47 s) */
TapeLoadingModel.PROGRAM_MS = 6000;
/** between the keys of the command typed, in ms */
TapeLoadingModel.KEY_TYPE_MS = 800;
