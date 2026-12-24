// begin code

/**
 * Composes the original's screen outside the game — its title — **by the
 * original's code over its memory** (data/cpc/screen.json,
 * tools/cpc/dumpscreen.py). tools/cpc/matchscreen.mjs holds the screen
 * against the video memory of the running original, byte by byte, and the
 * print routine alone on streams made up for it.
 *
 * ★ The original prints everything with one routine, `$5F11` (the ZX
 * version's `$A4E9`): a stream of character codes and control codes, each
 * character drawn through the vector `$04E7` — by `$6153` into a cell 8 x 8
 * out of the character set whose address is the operand at `$617C`, or by
 * `$2DD4` 16 x 16 out of the font at `$6DFA`. The methods here are those
 * routines; a method's name carries the routine's address and the memory is
 * the original's: 64 KB, the video memory at `$C000`, the streams, the
 * tables and the graphics at the addresses the tape puts them at.
 *
 * ★ The game runs in mode 0 on a picture of 32 x 24 characters: 64 bytes a
 * raster line, the line y at `$C000` + (y >> 3)·64 + (y & 7)·`$800`. A
 * character 8 x 8 is two bytes wide — four wide pixels — and its colour is
 * a mask over the bytes of the set (`$6199`, by the register C).
 *
 * ★ **Character sets lie in the hidden parts of the video memory** (the
 * picture shows 1 536 of every 2 048 bytes; the rest came with the tape's
 * picture block and is data): they are in the data file as segments at
 * their addresses, like everything else.
 *
 * No DOM here (R-001); the same file serves the browser and the tools.
 */
export class ScreenComposer {

  /**
   * @param {Object} data - data/cpc/screen.json.
   */
  constructor(data) {
    this.data = data;
    this.memory = new Uint8Array(0x10000);
    ScreenComposer.load(this.memory, data);
  } // constructor

  /**
   * Fills a memory out of a data file: its segments, then the state the
   * original keeps in the operands of its instructions. The data name
   * both by keys; where a key lies is in `ScreenComposer.MEMORY`.
   * @param {Uint8Array} memory - 64 KB.
   * @param {Object} data - A data file with `segments` and `operands`.
   */
  static load(memory, data) {
    data.segments.forEach((segment) => {
      memory.set(ScreenComposer.base64(segment.bytes), ScreenComposer.address(segment.key));
    });
    (data.operands || []).forEach((item) => {
      memory[ScreenComposer.address(item.key)] = item.value;
    });
  } // load

  /**
   * Where a key of the data lies in the original's memory.
   * @param {string} key
   * @returns {number}
   */
  static address(key) {
    var address = ScreenComposer.MEMORY[key];
    if (address === undefined) {
      throw new Error('ScreenComposer: no place in the memory for the key '+key);
    }
    return address;
  } // address

  /**
   * Bytes out of base64.
   * @param {string} text
   * @returns {Uint8Array}
   */
  static base64(text) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } // base64

  /**
   * @returns {Uint8Array} The 16 KB of the video memory, `$C000`-`$FFFF`: a
   *          copy with the hidden parts — the character sets — left out
   *          (nought), as a picture goes to the screen.
   */
  get screen() {
    var video = this.memory.slice(ScreenComposer.SCREEN);
    for (var at = ScreenComposer.VISIBLE; at < video.length; at += 0x800) {
      video.fill(0, at, at+0x800-ScreenComposer.VISIBLE);
    }
    return video;
  } // screen

  /** @returns {Uint8Array} The video memory as it is, a view. */
  get video() {
    return this.memory.subarray(ScreenComposer.SCREEN);
  } // video

  word(address) {
    return this.memory[address & 0xFFFF] | (this.memory[(address+1) & 0xFFFF] << 8);
  } // word

  setWord(address, value) {
    this.memory[address & 0xFFFF] = value & 0xFF;
    this.memory[(address+1) & 0xFFFF] = (value >> 8) & 0xFF;
  } // setWord

  /**
   * ★ `$5ED3`: the screen cleared — the 192 lines of the table `$5D10`, 64
   * bytes each — and three pointers of the game put back to their starts
   * (the list of the sprites to erase and two more). The routine silences
   * the chip first (`$2FAE`), which is the sound's (CPC-M6).
   */
  clear5ED3() {
    var clear = this.data.title.clear;
    clear.pointers.forEach((pointer) => this.setWord(ScreenComposer.address(pointer.key), pointer.value));
    for (var line = 0; line < clear.lines; line++) {
      var at = this.word(ScreenComposer.LINES+2*line);
      for (var b = 0; b < clear.bytes; b++) {
        this.memory[(at+b) & 0xFFFF] = 0;
      }
    }
  } // clear5ED3

  /**
   * ★ `$6153`: a character 8 x 8 into the cell D, E in the colour C — eight
   * lines of two bytes out of the set at the operand `$617C`, sixteen bytes
   * a character, each ANDed with the mask of the pen (`$6199`).
   * @param {number} a - The code.
   * @param {number} d - The row.
   * @param {number} e - The column.
   * @param {number} c - The pen.
   */
  char6153(a, d, e, c) {
    var memory = this.memory;
    var mask = memory[(ScreenComposer.MASKS+c) & 0xFFFF];
    // SRL H / RR L twice over D·256, SLA E, D ← `$C0`, ADD HL,DE
    var to = ((d << 6)+0xC000+((e << 1) & 0xFF)) & 0xFFFF;
    var from = (this.word(ScreenComposer.FONT)+a*16) & 0xFFFF;
    var high = to >> 8, low = to & 0xFF;
    do {
      // ★ INC E / DEC E: the second byte stays in the page of the first
      memory[(high << 8) | low] = memory[from] & mask;
      memory[(high << 8) | ((low+1) & 0xFF)] = memory[(from+1) & 0xFFFF] & mask;
      from = (from+2) & 0xFFFF;
      // ★ `ADD A,B` with B = 8: the next raster line, until the carry
      high += 8;
    } while (high <= 0xFF);
  } // char6153

  /**
   * ★ `$2DD4`: a character 16 x 16 out of the font at `$6DFA` (eight bytes
   * a character): every point a wide pixel, every line twice, four bytes a
   * line from the column E·4 of the line D·4 of the table `$5D10`.
   * @param {number} a - The code.
   * @param {number} d - The row, in fours of raster lines.
   * @param {number} e - The column, in fours of bytes.
   * @param {number} c - The pen.
   */
  char2DD4(a, d, e, c) {
    var memory = this.memory;
    var ix = (ScreenComposer.LINES+d*8) & 0xFFFF;
    var from = (ScreenComposer.BIG_FONT+a*8) & 0xFFFF;
    var mask = memory[(ScreenComposer.MASKS+c) & 0xFFFF];
    // ★ the counter `$008D`: the font's byte moves on with every other line
    var counter = 3;
    for (var line = 0; line < 16; line++) {
      var to = (this.word(ix)+((e << 2) & 0xFF)) & 0xFFFF;
      ix = (ix+2) & 0xFFFF;
      if (--counter == 0) {
        counter = 2;
        from = (from+1) & 0xFFFF;
      }
      var bits = memory[from];
      for (var b = 0; b < 4; b++) {
        // the two top bits are the two pixels of a byte, all four bits of each
        var pair = bits & 0xC0;
        pair |= pair >> 2;
        pair |= pair >> 4;
        memory[to] = pair & mask;
        to = (to+1) & 0xFFFF;
        bits = (bits << 2) & 0xFF;
      }
    }
    // ★ the routine's own variables `$008C`-`$008F` as it leaves them
    memory[0x008C] = 0;
    memory[0x008D] = counter;
    memory[0x008E] = 0;
    memory[0x008F] = 0;
  } // char2DD4

  /**
   * ★ `$04E7`: the vector of the character routine — `JP nn`, the operand
   * rewritten by the program.
   * @param {Object} r - The registers {d, e, c}.
   * @param {number} a - The code.
   */
  char04E7(r, a) {
    var vectors = this.data.vectors;
    var target = this.word(ScreenComposer.VECTOR+1);
    if (target === vectors.single) {
      this.char6153(a, r.d, r.e, r.c);
    } else if (target === vectors.double) {
      this.char2DD4(a, r.d, r.e, r.c);
    } else {
      throw new Error('ScreenComposer: the vector $04E7 points at $'+target.toString(16));
    }
  } // char04E7

  /**
   * ★ `$04EA`: the word of the table `$48DB` the next byte of the stream
   * chooses.
   * @param {number} hl - The stream.
   * @returns {number} The word.
   */
  word04EA(hl) {
    return this.word(ScreenComposer.WORDS+this.memory[hl]*2);
  } // word04EA

  /**
   * ★ `$5F11`: prints a stream from the cell D, E on.
   *
   * - below `$5C`: the character with that code, then a column to the right
   * - `$5C`-`$9D` n: moves — the column by the code less `$7D`, the row by n
   * - `$9E`-`$C0` c: the character c one under another, the code less `$A0` times
   * - `$C1`-`$F2`, `$FD` n c: the character c n times in a row
   * - `$F3`: a column back and a row down
   * - `$F4` c: the pen c
   * - `$F5`: a column to the right
   * - `$F6` lo hi: the stream goes on elsewhere
   * - `$F7` n a b: the characters a, b in a row, n times
   * - `$F8` n a b: the characters a, b one under another, n times
   * - `$F9` n c: the character c n times, each a row up and a column right
   * - `$FA` w h c: a block w x h of the character c
   * - `$FB` n: the character set n of the table `$2B5E` from now on (the
   *   operand at `$617C`)
   * - `$FC` n: when the byte the word n of `$48DB` points at is not nought,
   *   skips to past the next `$FE`
   * - `$FE`, `$FF`: the end
   *
   * ★ Against the ZX version's `$A4E9`: there are no attributes — the
   * codes `$C1`-`$D0`, `$F1` and `$F2` are plain repeats here — and `$FB`
   * takes the number of a set, not its address. A count of nought is 256
   * (DJNZ).
   * @param {number} hl - The stream.
   * @param {number} d - The row.
   * @param {number} e - The column.
   * @param {number} c - The pen on entry.
   * @returns {Object} The registers as the routine leaves them: {hl, d, e, c}.
   */
  print5F11(hl, d, e, c) {
    var memory = this.memory;
    var r = {d: d & 0xFF, e: e & 0xFF, c: c & 0xFF};
    var next = () => {
      var value = memory[hl];
      hl = (hl+1) & 0xFFFF;
      return value;
    };
    var count = (b) => (b & 0xFF) === 0 ? 256 : b & 0xFF;
    var a, b, n, first, second;
    for (;;) {
      a = next();
      if (a < 0x5C) {
        this.char04E7(r, a);
        r.e = (r.e+1) & 0xFF;
      } else if (a >= 0xFE) {
        break;
      } else if (a < 0x9E) {
        r.e = (r.e+a-0x7D) & 0xFF;
        r.d = (r.d+next()) & 0xFF;
      } else if (a == 0xFB) {
        // SLA L: the number doubled within a byte
        var set = this.word(ScreenComposer.FONTS+((memory[hl] << 1) & 0xFF));
        hl = (hl+1) & 0xFFFF;
        this.setWord(ScreenComposer.FONT, set);
      } else if (a < 0xC1) {
        b = count(a-0xA0);
        a = next();
        for (n = 0; n < b; n++) {
          this.char04E7(r, a);
          r.d = (r.d+1) & 0xFF;
        }
      } else if (a == 0xF3) {
        r.e = (r.e-1) & 0xFF;
        r.d = (r.d+1) & 0xFF;
      } else if (a == 0xF9) {
        b = count(next());
        a = next();
        for (n = 0; n < b; n++) {
          this.char04E7(r, a);
          r.d = (r.d-1) & 0xFF;
          r.e = (r.e+1) & 0xFF;
        }
      } else if (a == 0xF5) {
        r.e = (r.e+1) & 0xFF;
      } else if (a == 0xF8) {
        b = count(next());
        first = next();
        second = next();
        for (n = 0; n < b; n++) {
          this.char04E7(r, first);
          r.d = (r.d+1) & 0xFF;
          this.char04E7(r, second);
          r.d = (r.d+1) & 0xFF;
        }
      } else if (a == 0xF7) {
        b = count(next());
        first = next();
        second = next();
        for (n = 0; n < b; n++) {
          this.char04E7(r, first);
          r.e = (r.e+1) & 0xFF;
          this.char04E7(r, second);
          r.e = (r.e+1) & 0xFF;
        }
      } else if (a == 0xF6) {
        hl = this.word(hl);
      } else if (a == 0xF4) {
        r.c = next();
      } else if (a == 0xFC) {
        var flag = memory[this.word04EA(hl)];
        hl = (hl+1) & 0xFFFF;
        if (flag !== 0) {
          while (next() != 0xFE) {
            // skipped
          }
        }
      } else if (a == 0xFA) {
        // ★ the ends of the block go into the operands of two `CP n`
        var endE = (r.e+next()) & 0xFF;
        var endD = (r.d+next()) & 0xFF;
        memory[ScreenComposer.BLOCK_E] = endE;
        memory[ScreenComposer.BLOCK_D] = endD;
        var startD = r.d, startE = r.e;
        a = memory[hl];
        do {
          r.e = startE;
          do {
            this.char04E7(r, a);
            r.e = (r.e+1) & 0xFF;
          } while (r.e != endE);
          r.d = (r.d+1) & 0xFF;
        } while (r.d != endD);
        r.d = startD;
        r.e = startE;
        hl = (hl+1) & 0xFFFF;
      } else {
        b = count(next());
        a = next();
        for (n = 0; n < b; n++) {
          this.char04E7(r, a);
          r.e = (r.e+1) & 0xFF;
        }
      }
    }
    return {hl: hl, d: r.d, e: r.e, c: r.c};
  } // print5F11

  /**
   * ★ `$600F`: prints a stream 16 x 16 — the vector `$04E7` to `$2DD4`
   * for the time of the print.
   * @returns {Object} As {@link ScreenComposer#print5F11}.
   */
  print600F(hl, d, e, c) {
    this.setVector(this.data.vectors.double);
    var result = this.print5F11(hl, d, e, c);
    this.setVector(this.data.vectors.single);
    // ★ the routine leaves HL with the vector it has put back
    result.hl = this.data.vectors.single;
    return result;
  } // print600F

  /** writes the operand of `JP nn` at `$04E7` */
  setVector(address) {
    this.setWord(ScreenComposer.VECTOR+1, address);
  } // setVector

  /**
   * ★ `$5E90`: prints the streams of a table — four bytes an entry: the
   * column, the row, the stream. Every entry starts with the pen the
   * routine was entered with (PUSH BC / POP BC). The routine the streams
   * are printed by is an operand (`$5E9B`): `$5F11` for the title, the
   * print into the game's buffer otherwise (CPC-M2).
   * @param {number} hl - The table.
   * @param {number} b - How many entries.
   * @param {number} c - The pen on entry.
   */
  table5E90(hl, b, c) {
    var printer = this.data.title.printer;
    if (this.word(printer.operand) !== printer.title) {
      throw new Error('ScreenComposer: the table $5E90 prints by $'+this.word(printer.operand).toString(16));
    }
    for (var n = 0; n < b; n++) {
      this.print5F11(this.word(hl+2), this.memory[(hl+1) & 0xFFFF], this.memory[hl], c);
      hl = (hl+4) & 0xFFFF;
    }
  } // table5E90

  /**
   * ★ `$305A`, the start of the title: the screen cleared and the scenery
   * — the 17 streams of the table `$2EFE`: the palm, the sign, the lion,
   * the plants and the grass. ? This is the scenery of the remake's menu.
   */
  scenery305A() {
    var scenery = this.data.title.scenery, printer = this.data.title.printer;
    this.clear5ED3();
    // ★ the tables print straight to the screen for the title only
    this.setWord(printer.operand, printer.title);
    this.table5E90(scenery.table, scenery.entries, scenery.colour);
    this.setWord(printer.operand, printer.game);
  } // scenery305A

  /**
   * ? The remake's: some of the title's scenery only — the screen cleared
   * and the streams of the table `$2EFE` with the numbers given (the about
   * screen: {@link ScreenComposer.PALM_AND_GRASS}).
   * @param {number[]} numbers - The entries of the table, 0-16.
   */
  sceneryParts(numbers) {
    var scenery = this.data.title.scenery, printer = this.data.title.printer;
    this.clear5ED3();
    this.setWord(printer.operand, printer.title);
    numbers.forEach((number) => this.table5E90(scenery.table+4*number, 1, scenery.colour));
    this.setWord(printer.operand, printer.game);
  } // sceneryParts

  /**
   * ★ `$2F86`: the title's texts over the scenery — `PARADISE` 16 x 16 and
   * `THREE WEEKS`, `IN`, `PRESS A KEY TO START` in the small set.
   */
  texts2F86() {
    var title = this.data.title;
    this.print600F(title.heading.stream, title.heading.row, title.heading.col, title.heading.colour);
    this.setVector(this.data.vectors.single);
    this.print5F11(title.text.stream, title.text.row, title.text.col, title.text.colour);
  } // texts2F86

  /** the whole title: {@link ScreenComposer#scenery305A} and {@link ScreenComposer#texts2F86} */
  title() {
    this.scenery305A();
    this.texts2F86();
  } // title

  /**
   * What the screen is shown with — ★ the mode, the pens, the border and
   * the shape of the picture are the tape loader's, the program never sets
   * them.
   * @param {Uint8Array} [video] - The 16 KB to show; the composer's by default.
   * @returns {Object} `{video, mode, inks, border, crtc}`.
   */
  shown(video) {
    var title = this.data.title;
    return {video: video || this.screen, mode: title.mode, inks: title.inks, border: title.border, crtc: title.crtc};
  } // shown

} // ScreenComposer

/** ★ the video memory */
ScreenComposer.SCREEN = 0xC000;
/** ★ of every `$800` bytes of a raster line's block the picture 32 x 24 shows `$600` */
ScreenComposer.VISIBLE = 0x600;
/** ★ `JP nn`, the vector of the character routine */
ScreenComposer.VECTOR = 0x04E7;
/** ★ the table of the addresses of the picture's 192 lines */
ScreenComposer.LINES = 0x5D10;
/** ★ the masks of the 16 pens of mode 0 */
ScreenComposer.MASKS = 0x6199;
/** ★ the operand of `LD HL,nn` at `$617B`: the character set in force */
ScreenComposer.FONT = 0x617C;
/** ★ `LD DE,$2B5E` at `$5F34`: the table of the character sets of the code `$FB` */
ScreenComposer.FONTS = 0x2B5E;
/** ★ the table `$2EFE`: the palm's trunk in the columns 30-31 (the entries 7-14), its leaves in the columns 25-30 of the rows 0-2 (15) and the grass on the row 23 (16) */
ScreenComposer.PALM_AND_GRASS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

/** ★ `LD DE,$6DFA` at `$2DFA`: the font 16 x 16, less its codes that are no characters */
ScreenComposer.BIG_FONT = 0x6DFA;
/** ★ `LD HL,$48DB` at `$04F1`: the table of words of `$04EA` */
ScreenComposer.WORDS = 0x48DB;
/** ★ the operands of `CP n` at `$5FEB` and `$5FF2`: the ends of a block of `$FA` */
ScreenComposer.BLOCK_E = 0x5FEC;
ScreenComposer.BLOCK_D = 0x5FF3;

/**
 * Where the keys of data/cpc/screen.json lie in the original's memory. The
 * data carry keys only; tools/cpc/dumpscreen.py holds every key against
 * this table (svision/tools/retro/datakeys.py).
 */
ScreenComposer.MEMORY = {
  // data/cpc/screen.json (tools/cpc/dumpscreen.py)
  charRoutineLow: 0x04E8,
  charRoutineHigh: 0x04E9,
  titleStreams1: 0x05F4,
  titleStreams2: 0x0831,
  titleStreams3: 0x11FE,
  titleStreams4: 0x13BE,
  titleStreams5: 0x15FE,
  titleStreams6: 0x238E,
  titleStreams7: 0x295E,
  charsetTable: 0x2B5E,
  titleScenery: 0x2EFE,
  eraseListPointer: 0x3236,
  titleStreams8: 0x5B70,
  titleStreams9: 0x5BC0,
  titleStreams10: 0x5BF0,
  titleStreams11: 0x5C20,
  titleStreams12: 0x5C50,
  titleStreams13: 0x5C90,
  titleStreams14: 0x5CE0,
  titleStreams15: 0x5D00,
  screenRows: 0x5D10,
  streamPrinterLow: 0x5E9B,
  streamPrinterHigh: 0x5E9C,
  charsetLow: 0x617C,
  charsetHigh: 0x617D,
  penMasks: 0x6199,
  clearedPointer2: 0x6507,
  clearedPointer3: 0x6EFD,
  bigFont1: 0x7002,
  bigFont2: 0x701A,
  bigFont3: 0x7042,
  bigFont4: 0x707A,
  bigFont5: 0x708A,
  titleCharset1: 0xD600,
  titleCharset2: 0xF710,
  titleCharset3: 0xF740,
  titleCharset4: 0xFE10,
};

export default ScreenComposer;
