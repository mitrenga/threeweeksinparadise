const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { CPCVideoRAMEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVideoRAMEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
const { TurboLoader } = await import('./turboLoader.js?ver='+window.srcVersion);
const { FirmwareScreens } = await import('./firmwareScreens.js?ver='+window.srcVersion);
// begin code

/**
 * Loading from tape, the way the Amstrad CPC 464 original does it: `RUN"`
 * typed at the BASIC, the file `PARADISE` the firmware loads and starts,
 * and then that file's own loader — twice, for the loading picture and for
 * the program.
 *
 * ★ The tape (sources/docs/cpc/tape_layout.md): one file of machine code
 * for the firmware, then two blocks that code reads itself (turboLoader.js).
 * What the firmware puts on the screen is firmwareScreens.js. The loader
 * narrows the picture to 32 x 24 characters, turns the border black and
 * reads **the first block straight into the video memory**: the loading
 * picture comes on the screen byte by byte as the tape runs — a raster
 * line of every character row first, then the next line of each — in
 * mode 1. It stands while the second block, the program, loads; then the
 * loader changes to mode 0 with the game's pens and the program starts.
 *
 * ★ **The load is silent and still**: the CPC does not play the tape
 * through its speaker and the original's loader draws nothing into the
 * border.
 *
 * The loader here is the original's, microsecond by microsecond
 * (tools/cpc/matchtape.mjs), over a tape made here. The first block is
 * **the picture's own bytes** (data/cpc/loading.json — ★ without the
 * character sets of the program the tape keeps in the hidden parts of the
 * video memory) with their sum; the second is not in the remake's data at
 * all: bytes drawn by a seeded generator with the tape's share of ones and
 * their sum at the end, so that the loader's check passes as it does on
 * the tape.
 *
 * ? The remake shortens the waits (as its siblings do): the firmware's
 * search for the file to FOUND_MS, the file to FILE_MS, the silence before
 * each pilot to GAP_US and the program to PROGRAM_BYTES bytes;
 * data/cpc/tape.json keeps the tape's own numbers (`us`: 4 min 14 s from
 * the switch to the title). The pilots, the loader's second of settling and
 * **the picture are whole** — 61 s on the tape, 58 s here, because the
 * hidden bytes are noughts and a nought is the shorter bit.
 *
 * The program then starts: its title is the application's `TapeTitleModel`
 * (mainModel.js), which goes back to the remake's menu.
 */
export class TapeLoadingModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'TapeLoadingModel';

    this.screenEntity = null;
    this.screens = null;
    this.tape = null;
    this.picture = null;
    this.steps = [];
    this.stepIndex = 0;
    this.startTime = false;
    // the tape's loader while it runs, its clock (the timestamp of its
    // microsecond 0), where its bytes go on the screen and how many of
    // them are there, and what to do when it returns
    this.loader = null;
    this.loaderStart = false;
    this.loaderDone = null;
    this.loaderShows = false;
    this.shown = 0;
    // the state of the generator of the tape's bytes, 32 bits, never nought
    this.noise = 0x9E3779B1;
  } // constructor

  init() {
    super.init();

    this.screenEntity = new CPCVideoRAMEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight);
    this.desktopEntity.addEntity(this.screenEntity);
    this.showColors();

    // the tape and the picture: at once from localStorage, or from the
    // server when they are missing there (R-062)
    this.loadDataFiles(['cpc/tape', 'cpc/loading'], (files) => this.initData(files));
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
    this.tape = files['cpc/tape'];
    var video = this.screenEntity.videoRAM;
    if (!this.tape || !this.tape.loader || !files['cpc/loading']) {
      video.setTextPens(1, 0).clear(0).print('\nTape data missing (tools/cpc/mktape.py)\n', this.app.fonts.cpcFonts8x8);
      this.sendEvent(3000, {id: 'setMenuModel'});
      return;
    }
    this.picture = TapeLoadingModel.bytes(files['cpc/loading'].picture);
    this.screens = new FirmwareScreens(video, this.app.fonts.cpcFonts8x8, this.tape);
    this.buildSteps();
  } // initData

  /**
   * @param {string} text - Bytes in base64.
   * @returns {Uint8Array}
   */
  static bytes(text) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } // bytes

  newBorderEntity() {
    // no X in the border, like the other screens: a click or a touch
    // anywhere, or a key, goes back to the menu
    return new BorderEntity(false, false);
  } // newBorderEntity

  /**
   * The border and the paper around the picture take the colour of the
   * screen's border.
   */
  showColors() {
    var color = CPCColor.color(this.screenEntity.videoRAM.border);
    this.borderEntity.bkColor = color;
    this.desktopEntity.bkColor = color;
  } // showColors

  /**
   * The load as a script: what comes on the screen and when, in
   * milliseconds from the start. The script stops at each of the tape's
   * two blocks and goes on when the loader is through.
   */
  buildSteps() {
    var screens = this.screens;
    var steps = [];
    var now = 0;
    var add = (delay, run) => {
      now += delay;
      steps.push({at: now, run: run});
    };

    add(0, () => {
      screens.boot();
      this.showColors();
    });
    add(TapeLoadingModel.PROMPT_MS, () => {});
    var command = this.tape.firmware.command;
    for (var c = 0; c < command.length; c++) {
      let ch = command.charAt(c);
      add(TapeLoadingModel.KEY_TYPE_MS, () => screens.type(ch));
    }
    // ★ the firmware: Press PLAY then any key, the motor, the header
    add(TapeLoadingModel.KEY_TYPE_MS, () => screens.enter());
    add(TapeLoadingModel.PLAY_MS, () => screens.key());
    add(TapeLoadingModel.FOUND_MS, () => screens.found());
    // ★ the file is in: the screen cleared, and the file's code — the
    // loader — sets the picture up and reads the first block into it
    add(TapeLoadingModel.FILE_MS, () => {
      screens.run();
      screens.display('picture');
      this.showColors();
      var picture = this.picture;
      this.startLoader('loader', 'screen', picture.length+1, (index) => picture[index], true, () => {
        // ★ `$A018`: the same routine with new numbers, for the program
        this.startLoader('program', 'program', TapeLoadingModel.PROGRAM_BYTES, null, false, () => {
          // ★ `$A10B`, `JP $0103`: mode 0, the game's pens and the program's
          // title (mainModel.js)
          this.steps.push({at: this.elapsed, run: () => this.app.setModel('TapeTitleModel')});
        });
      });
    });

    this.steps = steps;
    this.stepIndex = 0;
  } // buildSteps

  /**
   * ★ `$A034`: the tape's read routine starts over a tape made for it.
   * @param {string} params - The routine's numbers in the data: `loader` or `program`.
   * @param {string} block - The block's shape in the data: `screen` or `program`.
   * @param {number} bytes - How many bytes the remake's block has, its sum included.
   * @param {Function|null} source - Gives the byte at an index; null for the generator's.
   * @param {boolean} shows - Whether the bytes go to the video memory.
   * @param {Function} done - Called when the routine returns.
   */
  startLoader(params, block, bytes, source, shows, done) {
    var numbers = Object.assign({}, this.tape[params], {count: bytes, sumCount: bytes-1});
    this.loader = new TurboLoader(numbers, TapeLoadingModel.pulses(this.tape.tape[block], bytes, this, source));
    this.loader.reset(numbers.level);
    this.loaderStart = this.app.now;
    this.loaderDone = done;
    this.loaderShows = shows;
    this.shown = 0;
  } // startLoader

  /**
   * A block of the tape as the loader takes it: the silence, the pilot, the
   * two short pulses, then the flag, the bytes, their sum and one byte more
   * — two pulses a bit, the high bit first — and silence.
   * @param {Object} shape - data/cpc/tape.json `tape.screen` or `tape.program`.
   * @param {number} bytes - How many bytes the loader stores.
   * @param {Object} generator - Holds `noise`, the state of the generator of the bytes.
   * @param {Function|null} [source] - Gives the byte at an index, instead of the generator.
   * @returns {Function} Gives the width of the next pulse in 1/7 µs.
   */
  static pulses(shape, bytes, generator, source) {
    var pilot = shape.pilotPulses, sync = 0, gap = true;
    // the flag, bytes−1 bytes, their sum, the byte that is not stored
    var left = bytes+2, sum = 0, byte = 0, pulse = 16, index = 0;
    return () => {
      if (gap) {
        gap = false;
        return TapeLoadingModel.GAP_US*7;
      }
      if (pilot > 0) {
        pilot--;
        return shape.pilotWidth;
      }
      if (sync < 2) {
        return sync++ == 0 ? shape.sync1 : shape.sync2;
      }
      if (pulse == 16) {
        if (left == 0) {
          return Infinity;
        }
        if (left == 2) {
          byte = sum;
        } else if (source && left <= bytes+1) {
          byte = source(index++) & 0xFF;
          sum = (sum+byte) & 0xFF;
        } else {
          // the bits are ones as often as on the tape
          byte = 0;
          for (var bit = 0; bit < 8; bit++) {
            var x = generator.noise;
            x ^= x << 13;
            x >>>= 0;
            x ^= x >>> 17;
            x ^= x << 5;
            x >>>= 0;
            generator.noise = x;
            byte = (byte << 1) | ((x % shape.dataPulses) < shape.onePulses ? 1 : 0);
          }
          // ★ the flag is not in the sum, and the last byte is not either
          if (left <= bytes+1) {
            sum = (sum+byte) & 0xFF;
          }
        }
        left--;
        pulse = 0;
      }
      var one = byte & (0x80 >> (pulse >> 1));
      pulse++;
      return one ? shape.oneWidth : shape.zeroWidth;
    };
  } // pulses

  /**
   * Runs the tape's loader up to a time and puts what it has stored on the
   * screen; when it is through, the script goes on.
   * @param {number} us - The loader's microsecond now.
   */
  runLoader(us) {
    var loader = this.loader;
    loader.run(us);
    if (this.loaderShows) {
      // ★ the bytes go to `$C000` on, as they come (the last one, the sum,
      // goes round to `$0000`)
      var video = this.screenEntity.videoRAM;
      var count = Math.min(loader.stored, video.memory.length);
      if (count > this.shown) {
        video.memory.set(loader.bytes.subarray(this.shown, count), this.shown);
        video.version++;
        this.shown = count;
      }
    }
    if (loader.endUs !== false) {
      var done = this.loaderDone;
      var failed = loader.phase != 'done';
      this.loader = null;
      this.loaderStart = false;
      this.loaderDone = null;
      if (failed) {
        // ★ the original stays in a loop for ever; the remake's own tape
        // cannot fail, so this is a fault of the remake
        console.error('TapeLoadingModel: the loader failed');
        this.app.setModel('MenuModel');
        return;
      }
      done();
    }
  } // runLoader

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {

      case 'setMenuModel':
        this.app.setModel('MenuModel');
        return true;

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
          case ' ':
          case 'Enter':
          case 'GamepadOK':
            this.app.setModel('MenuModel');
            return true;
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
              this.app.setModel('MenuModel');
            }
            return true;
          case 'Touch':
            if (this.app.inputEventsManager.touchesMap[event.identifier] === this.borderEntity) {
              this.app.setModel('MenuModel');
            }
            return true;
        }
        break;
    }

    return false;
  } // handleEvent

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.steps.length != 0) {
      if (this.startTime === false) {
        this.startTime = timestamp;
      }
      var elapsed = this.elapsed = timestamp-this.startTime;
      while (this.app.model === this && this.stepIndex < this.steps.length && elapsed >= this.steps[this.stepIndex].at) {
        this.steps[this.stepIndex].run();
        this.stepIndex++;
      }
      if (this.app.model !== this) {
        return;
      }
      if (this.loader !== null && this.loaderStart !== false) {
        this.runLoader((timestamp-this.loaderStart)*1000);
      }
    }
    this.drawModel();
  } // loopModel

} // TapeLoadingModel

/** before the command is typed, in ms */
TapeLoadingModel.PROMPT_MS = 1000;
/** between the keys of the command typed, in ms */
TapeLoadingModel.KEY_TYPE_MS = 200;
/** Press PLAY then any key until the key, in ms */
TapeLoadingModel.PLAY_MS = 1500;
/** the firmware searches for the file, in ms (the tape's: 9.2 s) */
TapeLoadingModel.FOUND_MS = 3000;
/** the firmware loads the file, in ms (the tape's: 10.5 s) */
TapeLoadingModel.FILE_MS = 3000;
/** the silence before a pilot, in µs (the tape's: 6.0 s and 0.5 s) */
TapeLoadingModel.GAP_US = 500000;
/** the bytes of the second block (the tape's: 40 705, 2 min 40 s) */
TapeLoadingModel.PROGRAM_BYTES = 1800;
