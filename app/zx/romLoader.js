const { ZXFonts8x8 } = await import('../svision/js/platform/canvas2D/zx/zxFonts8x8.js?ver='+window.srcVersion);
// begin code

/**
 * What the screen goes through while the tape loads — the ROM, the line of
 * BASIC and the original's turbo loader, as writes into 6912 bytes of video
 * memory.
 *
 * ★ The tape (sources/docs/tape_layout.md): a header and a BASIC program the
 * ROM loads, whose line 10 clears the screen to black, prints `LOADING` on
 * the lower screen and jumps into machine code hidden in its variables;
 * that code is a modified copy of the ROM's LD-BYTES and reads **one block
 * over the whole RAM** from `$4000` on, at a faster speed — the picture is
 * its first 6912 bytes, the scrambled program the rest. So this is the list
 * of what happens to the screen, step by step, **measured** on a load
 * simulated pulse by pulse (tools/traceloading.py) and checked against it
 * frame by frame by tools/matchtape.mjs:
 *
 * 1. {@link RomLoader#reset}: the screen of BASIC — white, attributes `$38`
 * 2. {@link RomLoader#programName}: the ROM's `Program: PARADISE! ` on row 1
 * 3. {@link RomLoader#runBasic}: `BORDER 0: PAPER 0: INK 0: BRIGHT 0:
 *    FLASH 0: CLS: PRINT #1;TAB 12; INK 7; BRIGHT 1;"LOADING"` — the screen
 *    black on black, the two rows of the lower screen white on black and
 *    `LOADING` bright on the bottom one
 * 4. {@link RomLoader#byte}: the block, a byte at a time from `$4000` on —
 *    the first 6912 are the picture and write over `LOADING` on their way;
 *    what comes after them is the program and the screen does not change
 *    any more
 *
 * The numbers of the BASIC come from data/zx/loading.json, where
 * tools/mktape.py put them out of the BASIC's own line.
 *
 * `dirty` collects the offsets written since the caller last emptied it, so
 * a model copies only those into its screen entity. No DOM here (R-001).
 */
export class RomLoader {

  /**
   * @param {Object} loading - data/zx/loading.json.
   * @param {function(number): Uint8Array} [glyph] - The eight bytes of the
   *        ROM font's character with the given code; svision's by default.
   */
  constructor(loading, glyph) {
    this.basic = loading.basic;
    this.picture = loading.picture;
    this.glyph = glyph || RomLoader.romGlyph();
    this.screen = new Uint8Array(6912);
    this.dirty = [];
    // ★ ATTR-P of BASIC after NEW: black on white
    this.attribute = RomLoader.BASIC_ATTRIBUTE;
    this.border = RomLoader.BASIC_BORDER;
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

  /** writes a byte at its offset from `$4000` and notes it */
  write(offset, value) {
    if (this.screen[offset] !== value) {
      this.screen[offset] = value;
      this.dirty.push(offset);
    }
  } // write

  /** fills the bitmap with nought and rows `from`..`to` with an attribute */
  fill(from, to, attribute) {
    for (var offset = 0; offset < 0x1800; offset++) {
      this.write(offset, 0);
    }
    for (offset = 0x1800+from*32; offset < 0x1800+(to+1)*32; offset++) {
      this.write(offset, attribute);
    }
  } // fill

  /**
   * A text in the ROM font from a cell on, each cell getting the attribute.
   * @param {number} row - 0-23.
   * @param {number} col - 0-31.
   * @param {string} text - Codes 32-127.
   * @param {number} attribute - ATTR-T.
   */
  print(row, col, text, attribute) {
    for (var i = 0; i < text.length && col+i < 32; i++) {
      var bytes = this.glyph(text.charCodeAt(i));
      var cell = ((row >> 3) << 11) | ((row & 7) << 5) | (col+i);
      for (var line = 0; line < 8; line++) {
        this.write(cell | (line << 8), bytes[line]);
      }
      this.write(0x1800+row*32+col+i, attribute);
    }
  } // print

  /** 1. the screen `LOAD ""` starts on */
  reset() {
    this.attribute = RomLoader.BASIC_ATTRIBUTE;
    this.border = RomLoader.BASIC_BORDER;
    this.fill(0, 23, this.attribute);
  } // reset

  /**
   * 2. ★ the ROM has found the BASIC's header: `Program: ` and the name on
   * row 1 (a newline comes first).
   * @param {string} name - The ten characters of the header.
   */
  programName(name) {
    this.print(1, 0, 'Program: '+name, this.attribute);
  } // programName

  /**
   * 3. ★ line 10 of the BASIC: the colours, `CLS` and the text — the two
   * things the screen shows one after the other.
   */
  runBasic() {
    this.basicCls();
    this.basicPrint();
  } // runBasic

  /**
   * ★ `BORDER 0: PAPER 0: INK 0: BRIGHT 0: FLASH 0: CLS`. The main screen
   * takes ATTR-P; the two rows of the lower screen take the border's colour
   * as paper with the ink the ROM picks against it (BORDCR).
   */
  basicCls() {
    var b = this.basic;
    this.border = b.border;
    this.attribute = (b.flash << 7) | (b.bright << 6) | (b.paper << 3) | b.ink;
    this.fill(0, 21, this.attribute);
    var bordcr = this.bordcr();
    for (var offset = 0x1800+22*32; offset < 0x1B00; offset++) {
      this.write(offset, bordcr);
    }
  } // basicCls

  /** ★ BORDCR: the border's colour as paper, white ink on a dark one, black on a light one */
  bordcr() {
    var border = this.basic.border;
    return (border << 3) | (border < 4 ? 7 : 0);
  } // bordcr

  /**
   * ★ `PRINT #1;TAB 12; INK 7; BRIGHT 1;"LOADING"`: stream 1 is the lower
   * screen — ★ its bottom row after `CLS` — and the text has the colours
   * its `INK` and `BRIGHT` give it for that one print.
   */
  basicPrint() {
    var p = this.basic.print;
    this.print(RomLoader.LOWER_ROW, p.tab, p.text, (p.bright << 6) | (this.bordcr() & 0x38) | p.ink);
  } // basicPrint

  /**
   * 4. ★ a byte of the block, straight into the memory: the video memory
   * takes the first 6912.
   * @param {number} at - Its offset from `$4000`.
   * @param {number} value - The byte.
   */
  byte(at, value) {
    if (at >= 0 && at < this.picture) {
      this.write(at, value);
    }
  } // byte

} // RomLoader

/** ★ ATTR-P after NEW: black ink on white paper */
RomLoader.BASIC_ATTRIBUTE = 0x38;
/** ★ and the border white */
RomLoader.BASIC_BORDER = 7;
/** ★ where `PRINT #1` lands after `CLS`: the bottom row (tools/traceloading.py) */
RomLoader.LOWER_ROW = 23;
