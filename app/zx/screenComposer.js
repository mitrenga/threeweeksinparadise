const { ZXFonts8x8 } = await import('../svision/js/platform/canvas2D/zx/zxFonts8x8.js?ver='+window.srcVersion);
// begin code

/**
 * Composes the original's screens outside the game — its intro and its menu
 * of the controls — **by the original's code over its memory**
 * (data/zx/screen.json, tools/dumpscreen.py). tools/matchscreen.mjs holds
 * every screen against the video memory of the running original, byte by
 * byte.
 *
 * ★ The original prints everything with one routine, `$A4E9`: a stream of
 * character codes and control codes, each character drawn through the
 * vector `$6C00` — by `$A795` into a cell 8 x 8 out of the character set
 * whose address is the operand at `$E15D`, or by `$A7F1` 16 x 16 out of
 * the ROM's font. The methods here are those routines; a method's name
 * carries the routine's address and the memory is the original's: 64 KB,
 * the video memory at `$4000`, the streams, the tables and the graphics at
 * the addresses the tape puts them at.
 *
 * ★ The ROM's font (`$3D00`-`$3FFF`) is not in the data — the ROM is not in
 * the repository. svision's ZX font is laid into the memory in its place
 * (tools/matchscreen.mjs holds it against the ROM too).
 *
 * No DOM here (R-001); the same file serves the browser and the tools.
 */
export class ScreenComposer {

  /**
   * @param {Object} data - data/zx/screen.json.
   * @param {function(number): Uint8Array} [glyph] - The eight bytes of the
   *        ROM font's character with the given code (32-127); svision's by
   *        default.
   */
  constructor(data, glyph) {
    this.data = data;
    this.memory = new Uint8Array(0x10000);
    ScreenComposer.loadFont(this.memory, glyph || ScreenComposer.romGlyph());
    ScreenComposer.load(this.memory, data);
    // ★ the register C between the prints of a screen: the attribute
    this.c = 0;
    // ★ the last write to port `$FE`, bits 0-2
    this.border = 0;
  } // constructor

  /**
   * The ROM's font out of svision's ZXFonts8x8, by character code (the
   * table is in the ROM's order: 96 is £, 127 is ©).
   * @returns {function(number): Uint8Array}
   */
  static romGlyph() {
    var fonts = new ZXFonts8x8({}, false);
    return (code) => fonts.glyphBytes(code == 0x60 ? '£' : (code == 0x7F ? '©' : String.fromCharCode(code)));
  } // romGlyph

  /**
   * Lays the ROM's font where the ROM has it: 96 characters from `$3D00`.
   * @param {Uint8Array} memory - 64 KB.
   * @param {function(number): Uint8Array} glyph
   */
  static loadFont(memory, glyph) {
    for (var code = 0x20; code < 0x80; code++) {
      memory.set(glyph(code), ScreenComposer.ROM_FONT+code*8);
    }
  } // loadFont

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

  /** @returns {Uint8Array} The video memory, `$4000`-`$5AFF`: a view, not a copy. */
  get screen() {
    return this.memory.subarray(ScreenComposer.SCREEN, ScreenComposer.SCREEN+6912);
  } // screen

  word(address) {
    return this.memory[address & 0xFFFF] | (this.memory[(address+1) & 0xFFFF] << 8);
  } // word

  /**
   * ★ `$A4C9`: the border black, the bitmap nought, the attributes `$46`.
   * The fill is 32 LDIs a call and the last one runs a byte over: `$5B00`
   * gets `$46` too.
   */
  clearA4C9() {
    var clear = this.data.clear;
    this.border = clear.border;
    this.memory.fill(clear.bitmap, 0x4000, 0x5800);
    this.memory.fill(clear.attribute, 0x5800, 0x5B01);
    // BC is nought after the LDIs
    this.c = 0;
  } // clearA4C9

  /**
   * ★ `$A795`: a character 8 x 8 into the cell D, E with the attribute C.
   * The codes below `$21` are drawn as they are, the others bold (each
   * byte ORed with itself shifted left).
   * @param {number} a - The code.
   * @param {number} d - The row.
   * @param {number} e - The column.
   * @param {number} c - The attribute.
   */
  charA795(a, d, e, c) {
    var memory = this.memory;
    var cell = (d << 5) & 0xFFFF;
    memory[(0x5800+cell+e) & 0xFFFF] = c;
    // ★ the table of the screen's lines `$A2BD`, a word a line
    var to = (this.word(ScreenComposer.ROWS+(cell >> 1))+e) & 0xFFFF;
    var from = (this.word(ScreenComposer.FONT)+a*8) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      var bits = memory[(from+line) & 0xFFFF];
      memory[to] = a >= 0x21 ? ((bits << 1) | bits) & 0xFF : bits;
      to = (to+0x100) & 0xFFFF;
    }
  } // charA795

  /**
   * ★ `$A7F1`: a character 16 x 16 out of the ROM's font, bold and every
   * point doubled, into the four cells from D, E+1 on, all four with the
   * attribute C. The routine moves a column on before it draws.
   * @param {number} a - The code.
   * @param {number} d - The row.
   * @param {number} e - The column before the character's.
   * @param {number} c - The attribute.
   * @returns {number} E as the routine leaves it.
   */
  charA7F1(a, d, e, c) {
    var memory = this.memory;
    e = (e+1) & 0xFF;
    var cell = (d << 5) & 0xFFFF;
    var attribute = (0x5800+cell+e) & 0xFFFF;
    memory[attribute] = c;
    memory[(attribute+1) & 0xFFFF] = c;
    memory[(attribute+0x20) & 0xFFFF] = c;
    memory[(attribute+0x21) & 0xFFFF] = c;
    var to = (this.word(ScreenComposer.ROWS+(cell >> 1))+e) & 0xFFFF;
    var from = (ScreenComposer.ROM_FONT+a*8) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      var bits = memory[(from+line) & 0xFFFF];
      bits = ((bits << 1) | bits) & 0xFF;
      var wide = 0;
      for (var bit = 7; bit >= 0; bit--) {
        wide = (wide << 2) | (((bits >> bit) & 1) * 3);
      }
      for (var twice = 0; twice < 2; twice++) {
        memory[to] = wide >> 8;
        memory[(to+1) & 0xFFFF] = wide & 0xFF;
        to = this.downA85D(to);
      }
    }
    return e;
  } // charA7F1

  /**
   * ★ `$A85D`: the address a line below in the ZX Spectrum's bitmap.
   * @param {number} de
   * @returns {number}
   */
  downA85D(de) {
    var d = ((de >> 8)+1) & 0xFF;
    var e = de & 0xFF;
    if ((d & 7) === 0) {
      e += 0x20;
      if (e > 0xFF) {
        e &= 0xFF;
      } else {
        d = (d-8) & 0xFF;
      }
    }
    return (d << 8) | e;
  } // downA85D

  /**
   * ★ `$6C00`: the vector of the character routine — `JP nn`, the operand
   * rewritten by the program.
   * @param {Object} r - The registers {d, e, c}; `e` may change.
   * @param {number} a - The code.
   */
  char6C00(r, a) {
    var vectors = this.data.vectors;
    var target = this.word(ScreenComposer.VECTOR+1);
    if (target === vectors.single) {
      this.charA795(a, r.d, r.e, r.c);
    } else if (target === vectors.double) {
      r.e = this.charA7F1(a, r.d, r.e, r.c);
    } else {
      throw new Error('ScreenComposer: the vector $6C00 points at $'+target.toString(16));
    }
  } // char6C00

  /**
   * ★ `$6C03`: the word of the table `$D23C` the next byte of the stream
   * chooses.
   * @param {number} hl - The stream.
   * @returns {number} The word.
   */
  word6C03(hl) {
    return this.word(ScreenComposer.WORDS+this.memory[hl]*2);
  } // word6C03

  /**
   * ★ `$A4E9`: prints a stream from the cell D, E on.
   *
   * - below `$5C`: the character with that code, then a column to the right
   * - `$5C`-`$9D` n: moves — the column by the code less `$7D`, the row by n
   * - `$9E`-`$C0` c: the character c one under another, the code less `$A0` times
   * - `$C1`-`$C9`: the attribute is the code less `$C2`; `$CA`-`$D0`: less `$89`
   * - `$D1`-`$F0`, `$FD` n c: the character c n times in a row
   * - `$F1`: BRIGHT of the attribute the other way
   * - `$F2`: character 0 of the set `$8335`, the set in force kept
   * - `$F3`: a column back and a row down
   * - `$F4` a: the attribute a
   * - `$F5`: a column to the right
   * - `$F6` lo hi: the stream goes on elsewhere
   * - `$F7` n a b: the characters a, b in a row, n times
   * - `$F8` n a b: the characters a, b one under another, n times
   * - `$F9` n c: the character c n times, each a row up and a column right
   * - `$FA` w h c: a block w x h of the character c
   * - `$FB` lo hi: the character set from now on (the operand at `$E15D`)
   * - `$FC` n: when the byte the word n of `$D23C` points at is not nought,
   *   skips to past the next `$FE`
   * - `$FE`, `$FF`: the end
   *
   * A count of nought is 256 (DJNZ).
   * @param {number} hl - The stream.
   * @param {number} d - The row.
   * @param {number} e - The column.
   * @param {number} c - The attribute on entry.
   * @returns {Object} The registers as the routine leaves them: {hl, d, e, c}.
   */
  printA4E9(hl, d, e, c) {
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
        this.char6C00(r, a);
        r.e = (r.e+1) & 0xFF;
      } else if (a >= 0xFE) {
        break;
      } else if (a < 0x9E) {
        r.e = (r.e+a-0x7D) & 0xFF;
        r.d = (r.d+next()) & 0xFF;
      } else if (a == 0xFB) {
        memory[ScreenComposer.FONT] = next();
        memory[ScreenComposer.FONT+1] = next();
      } else if (a < 0xC1) {
        b = count(a-0xA0);
        a = next();
        for (n = 0; n < b; n++) {
          this.char6C00(r, a);
          r.d = (r.d+1) & 0xFF;
        }
      } else if (a == 0xF3) {
        r.e = (r.e-1) & 0xFF;
        r.d = (r.d+1) & 0xFF;
      } else if (a == 0xF2) {
        var set = this.word(ScreenComposer.FONT);
        memory[ScreenComposer.FONT] = ScreenComposer.SET_F2 & 0xFF;
        memory[ScreenComposer.FONT+1] = ScreenComposer.SET_F2 >> 8;
        this.char6C00(r, 0);
        r.e = (r.e+1) & 0xFF;
        memory[ScreenComposer.FONT] = set & 0xFF;
        memory[ScreenComposer.FONT+1] = set >> 8;
      } else if (a == 0xF9) {
        b = count(next());
        a = next();
        for (n = 0; n < b; n++) {
          this.char6C00(r, a);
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
          this.char6C00(r, first);
          r.d = (r.d+1) & 0xFF;
          this.char6C00(r, second);
          r.d = (r.d+1) & 0xFF;
        }
      } else if (a == 0xF1) {
        r.c ^= 0x40;
      } else if (a == 0xF7) {
        b = count(next());
        first = next();
        second = next();
        for (n = 0; n < b; n++) {
          this.char6C00(r, first);
          r.e = (r.e+1) & 0xFF;
          this.char6C00(r, second);
          r.e = (r.e+1) & 0xFF;
        }
      } else if (a < 0xCA) {
        r.c = (a-0xC2) & 0xFF;
      } else if (a < 0xD1) {
        r.c = (a-0x89) & 0xFF;
      } else if (a == 0xF6) {
        hl = this.word(hl);
      } else if (a == 0xF4) {
        r.c = next();
      } else if (a == 0xFC) {
        var flag = memory[this.word6C03(hl)];
        hl = (hl+1) & 0xFFFF;
        if (flag !== 0) {
          while (next() != 0xFE) {
            // skipped
          }
        }
      } else if (a == 0xFA) {
        var endE = (r.e+next()) & 0xFF;
        var endD = (r.d+next()) & 0xFF;
        var startD = r.d, startE = r.e;
        a = memory[hl];
        do {
          r.e = startE;
          do {
            this.char6C00(r, a);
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
          this.char6C00(r, a);
          r.e = (r.e+1) & 0xFF;
        }
      }
    }
    return {hl: hl, d: r.d, e: r.e, c: r.c};
  } // printA4E9

  /**
   * ★ `$A612`: prints a stream 16 x 16 — the vector `$6C00` to `$A7F1`
   * for the time of the print.
   * @returns {Object} As {@link ScreenComposer#printA4E9}.
   */
  printA612(hl, d, e, c) {
    this.setVector(this.data.vectors.double);
    var result = this.printA4E9(hl, d, e, c);
    this.setVector(this.data.vectors.single);
    // ★ the routine leaves HL with the vector it has put back
    result.hl = this.data.vectors.single;
    return result;
  } // printA612

  /** writes the operand of `JP nn` at `$6C00` */
  setVector(address) {
    this.memory[ScreenComposer.VECTOR+1] = address & 0xFF;
    this.memory[ScreenComposer.VECTOR+2] = address >> 8;
  } // setVector

  /**
   * ★ `$A43D`: prints the streams of a table — four bytes an entry: the
   * column, the row, the stream. Every entry starts with the attribute the
   * routine was entered with (PUSH BC / POP BC).
   * @param {number} hl - The table.
   * @param {number} b - How many entries.
   * @param {number} c - The attribute on entry.
   */
  tableA43D(hl, b, c) {
    for (var n = 0; n < b; n++) {
      this.printA4E9(this.word(hl+2), this.memory[(hl+1) & 0xFFFF], this.memory[hl], c);
      hl = (hl+4) & 0xFFFF;
    }
  } // tableA43D

  /** prints one of the title's streams and keeps the attribute it leaves */
  stream(part, double) {
    var result = double ? this.printA612(part.stream, part.row, part.col, this.c)
                        : this.printA4E9(part.stream, part.row, part.col, this.c);
    this.c = result.c;
  } // stream

  /**
   * ★ `$F6A6`, the start of the program: the screen cleared and the grass.
   */
  titleF6A6() {
    this.clearA4C9();
    this.stream(this.data.title.background);
  } // titleF6A6

  /**
   * ★ `$F7AF`, a half of one of its 18 rounds. The first half prints the
   * heading 16 x 16, `SPECIAL KEYS`, the sign and the gorilla's first
   * phase; the second only the gorilla's other phase. Each is followed by a
   * click and a delay (`$BC35`), which leave BC nought.
   * @param {number} phase - 0 or 1.
   */
  titlePhaseF7AF(phase) {
    var title = this.data.title;
    if (phase === 0) {
      this.stream(title.heading, true);
      this.stream(title.keys);
      this.stream(title.sign);
    }
    this.stream(title.phases[phase]);
    this.c = 0;
  } // titlePhaseF7AF

  /**
   * ★ `$BBA5`, the original's menu of the controls: the screen cleared and
   * the scenery — 15 streams of the table `$BA4F`. BC is nought after the
   * clearing.
   */
  sceneryBBA5() {
    var menu = this.data.menu;
    this.clearA4C9();
    this.tableA43D(menu.scenery.table, menu.scenery.entries, 0);
    this.c = 0;
  } // sceneryBBA5

  /**
   * ? The remake's: some of the scenery of the original's menu only — the
   * screen cleared and the streams of the table `$BA4F` with the numbers
   * given (the about screen: {@link ScreenComposer.PALM_AND_GRASS}).
   * @param {number[]} numbers - The entries of the table, 0-14.
   */
  sceneryParts(numbers) {
    var table = this.data.menu.scenery.table;
    this.clearA4C9();
    numbers.forEach((number) => this.tableA43D(table+4*number, 1, 0));
    this.c = 0;
  } // sceneryParts

  /**
   * ★ `$BAD1`: the four items of the menu, 16 x 16. The colour of an item
   * is the byte before its text; `$BB0D` writes them when a key chooses.
   * @param {string} [choice] - 'sinclair', 'kempston' or 'keyboard'; the
   *        tape's own when left out.
   */
  itemsBAD1(choice) {
    var menu = this.data.menu;
    if (choice !== undefined) {
      menu.choices.forEach((item) => {
        this.memory[item.colour] = item.name === choice ? menu.selected : menu.other;
      });
    }
    this.setVector(this.data.vectors.double);
    this.tableA43D(menu.items.table, menu.items.entries, this.c);
    this.setVector(this.data.vectors.single);
  } // itemsBAD1

} // ScreenComposer

/** ★ the table `$BA4F`: the palm's trunk in the columns 30-31 (the entries 8-12), its leaves in the columns 25-29 of the rows 0-3 (13) and the grass on the row 23 (14) */
ScreenComposer.PALM_AND_GRASS = [8, 9, 10, 11, 12, 13, 14];

/** ★ the video memory */
ScreenComposer.SCREEN = 0x4000;
/** ★ `LD HL,$3C00`: the ROM's font less its 32 codes that are no characters */
ScreenComposer.ROM_FONT = 0x3C00;
/** ★ `JP nn`, the vector of the character routine */
ScreenComposer.VECTOR = 0x6C00;
/** ★ the table of the addresses of the screen's 192 lines */
ScreenComposer.ROWS = 0xA2BD;
/** ★ the operand of `LD BC,($E15D)`: the character set in force */
ScreenComposer.FONT = 0xE15D;
/** ★ `LD HL,$8335` at `$A533`: the set of the code `$F2` */
ScreenComposer.SET_F2 = 0x8335;
/** ★ `LD HL,$D23C` at `$6C0A`: the table of words of `$6C03` */
ScreenComposer.WORDS = 0xD23C;

/**
 * Where the keys of data/zx/screen.json lie in the original's memory. The
 * data carry keys only; tools/dumpscreen.py holds every key against this
 * table (svision/tools/retro/datakeys.py).
 */
ScreenComposer.MEMORY = {
  // data/zx/screen.json (tools/dumpscreen.py)
  specialKeys: 0x67CA,
  screenData1: 0x68C8,
  screenData2: 0x69D8,
  charRoutineLow: 0x6C01,
  charRoutineHigh: 0x6C02,
  screenData3: 0x6CBE,
  grassStream: 0x6DA8,
  screenData4: 0x7DA5,
  screenData5: 0x7F45,
  screenData6: 0x818D,
  screenData7: 0x81A5,
  screenData8: 0x84B5,
  screenData9: 0x8C15,
  screenData10: 0x9245,
  screenData11: 0x95DD,
  screenData12: 0x982D,
  screenRows: 0xA2BD,
  menuScenery: 0xBA4F,
  charsetLow: 0xE15D,
  charsetHigh: 0xE15E,
  titleSign: 0xF6BF,
};

export default ScreenComposer;
