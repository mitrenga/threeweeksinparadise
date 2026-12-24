// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The original's screen routines of the game (the Amstrad CPC version)
 * over the original's memory: the print routine, the building of a room,
 * the sprites, Wally, the objects, the panel.
 *
 * **The style is the original's code over its memory, its buffer and the
 * video memory included** (? a proposal, ZADANI chap. 12). Every method is
 * one routine of the original, named by its address, and reads and writes
 * the 64 KB at the original's addresses — the tables, the streams and the
 * graphics (put there out of data/cpc/rooms.json, sprites.json and
 * panel.json), the buffer of the game's area `$A000`, the video memory
 * `$C000` and the original's own variables (`$003B`-`$00F0` and in the
 * program).
 *
 * ★ The game runs in mode 0 on a picture of 32 x 24 characters: 64 bytes a
 * raster line, the line y at `$C000` + (y >> 3)·64 + (y & 7)·`$800` (the
 * table `$5D10`). The game's area (16 character rows, 128 lines) is put
 * together in the buffer `$A000`, 64 bytes a line, one line after another.
 * A new room goes to the screen whole (`$4BE6`); after that only **the
 * dirty rectangles** do (`$6E0C`): every sprite drawn into the buffer puts
 * its place on a list (`$6EFF`) and the rectangle, 7 bytes by 18 or 34
 * lines, is copied to the screen at the end of the pass. A sprite saves
 * what it covers into a list from `$6509` on (the pointer `($6507)`) and
 * `$6D09` puts it all back at the top of the next pass.
 *
 * ★ **A sprite is a stream of runs**, not a bitmap with a mask: a byte of
 * the column's shift, then for every line the runs — a count, that many
 * bytes and a skip whose bit 0 ends the line. The first and the last byte
 * of a run that carry the transparent pen 15 in their outer pixel are
 * mixed with what is under them. A sprite facing the other way is drawn by
 * a routine of its own from right to left (`$62DC`) over data whose pixels
 * `$5880` has swapped in place.
 *
 * ★ The original keeps some of its state **in the operands of its
 * instructions**; the routines here read and write those bytes at the same
 * addresses (their starting values are `operands` of sprites.json):
 *
 * - `$04E8`: the vector of the character routine (`JP nn`) — `$6153` on
 *   the screen 8 x 8, `$2DD4` 16 x 16, `$6D43` into the buffer
 * - `$617C`: the character set (`LD HL,nn` of `$6153`, read by `$6D43`)
 * - `$5E9B`: what the table of prints `$5E90` calls — `$6DAB` (the queue
 *   of the prints into the buffer) or `$5F11`
 * - `$6256`, `$6308`, `$6483`: the lines of the sprite being saved and
 *   drawn (16 or 32); `$62DD`: the routine `$62DC` saves by
 * - `$58A4`, `$58A6`: the sprites and the lines `$589F` swaps
 * - `$6E41`: the column of the dirty rectangle (`LD BC,nn`)
 * - `$5EED`: the lines `$5ED3` clears; `$5FEC`, `$5FF3`: the ends of a
 *   block of the print's code `$FA`
 *
 * ? The stack pointer the character routines save (`$61A9`) is the only
 * thing left out: there is no stack here.
 *
 * ★ **The rooms' own routines** (the tables `$5AF4` and `$5AB6`: the
 * animals and the devices) are called by the main loop only — CPC-M4;
 * the building of a room does not call them (the ZX version's does).
 *
 * ★ The sound: `$5ED3` silences the chip (`$2FAE`) — CPC-M6.
 *
 * tools/cpc/matchrooms.mjs, matchsprites.mjs and matchpanel.mjs hold every
 * routine against the original run in a simulator: the whole video memory,
 * every byte the original wrote and that nothing else was written.
 */
class RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    this.memory = memory;
    // the rooms' routines that are converted, by address (CPC-M4, CPC-M5);
    // the empty one `$47E7` is a plain RET
    this.routines = {};
    // called when the room is in the buffer, before it goes to the screen, or null
    this.onBuilt = null;
    // called when the pass's picture is on the screen (`$6DC7` done), or null
    this.onShow = null;
  } // constructor

  word(address) {
    return this.memory[address & 0xFFFF] | (this.memory[(address+1) & 0xFFFF] << 8);
  } // word

  setWord(address, value) {
    this.memory[address & 0xFFFF] = value & 0xFF;
    this.memory[(address+1) & 0xFFFF] = (value >> 8) & 0xFF;
  } // setWord

  /**
   * Puts segments of the original's memory in their places. The data name
   * a segment by its key; where the key lies is in `RoomRenderer.MEMORY`.
   * @param {Object[]} segments - `{key, bytes}`, the bytes in base64.
   */
  load(segments) {
    for (var s = 0; s < segments.length; s++) {
      var binary = atob(segments[s].bytes);
      var address = RoomRenderer.address(segments[s].key);
      for (var i = 0; i < binary.length; i++) {
        this.memory[address+i] = binary.charCodeAt(i);
      }
    }
  } // load

  /**
   * Single bytes of the original's memory: the state it keeps in the
   * operands of its instructions and in its variables.
   * @param {Object[]} [values] - `{key, value}`.
   */
  preset(values) {
    for (var i = 0; values && i < values.length; i++) {
      this.memory[RoomRenderer.address(values[i].key)] = values[i].value;
    }
  } // preset

  /**
   * Where a key of the data lies in the original's memory.
   * @param {string} key
   * @returns {number}
   */
  static address(key) {
    var address = RoomRenderer.MEMORY[key];
    if (address === undefined) {
      throw new Error('RoomRenderer: no place in the memory for the key '+key);
    }
    return address;
  } // address

  /**
   * Puts a data file in the memory: its segments and the state in the
   * operands and ★ the variables under the program the game reads before
   * it writes them.
   * @param {Object} file - A file of data/cpc/.
   */
  loadFile(file) {
    this.load(file.segments);
    this.preset(file.operands);
    this.preset(file.variables);
  } // loadFile

  /**
   * @returns {Uint8Array} The 16 KB of the video memory, `$C000`-`$FFFF`: a
   *          copy with the hidden parts — the character sets — left out
   *          (nought), as a picture goes to the screen.
   */
  screen() {
    var video = this.memory.slice(RoomRenderer.SCREEN);
    for (var at = RoomRenderer.VISIBLE; at < video.length; at += 0x800) {
      video.fill(0, at, at+0x800-RoomRenderer.VISIBLE);
    }
    return video;
  } // screen

  // ------------------------------------------------------------ characters

  /**
   * ★ `$04D6`: the address a raster line below in the video memory — the
   * next block of `$800`, or the next row of characters in the first one.
   */
  down04D6(de) {
    de += 0x0800;
    if (de > 0xFFFF) {
      de += 0xC040;
    }
    return de & 0xFFFF;
  } // down04D6

  /**
   * ★ `$5ED3`: the screen cleared — the lines of the table `$5D10` (192 of
   * them, the operand `$5EED`), 64 bytes each — and the three lists of the
   * game put back to their starts: the queue of the prints `$3236`, the
   * list of the saved backgrounds `$6507` and the dirty rectangles `$6EFD`.
   */
  clear5ED3() {
    var memory = this.memory;
    this.setWord(0x3236, 0x3238);
    this.setWord(0x6507, 0x6509);
    this.setWord(0x6EFD, 0x6EFF);
    var lines = memory[0x5EED] === 0 ? 256 : memory[0x5EED];
    for (var line = 0; line < lines; line++) {
      var at = this.word(RoomRenderer.LINES+2*line);
      for (var b = 0; b < 0x40; b++) {
        memory[(at+b) & 0xFFFF] = 0;
      }
    }
  } // clear5ED3

  /**
   * ★ `$6153`: a character 8 x 8 into the cell D, E of the screen in the
   * pen C — eight lines of two bytes out of the set at the operand
   * `$617C`, sixteen bytes a character, each ANDed with the mask of the
   * pen (`$6199`).
   */
  char6153(a, d, e, c) {
    var memory = this.memory;
    var mask = memory[(RoomRenderer.MASKS+c) & 0xFFFF];
    // SRL H / RR L twice over D·256, SLA E, D ← `$C0`, ADD HL,DE
    var to = ((d << 6)+0xC000+((e << 1) & 0xFF)) & 0xFFFF;
    var from = (this.word(RoomRenderer.FONT)+a*16) & 0xFFFF;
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
   * ★ `$6D43`: a character 8 x 8 into the cell D, E **of the buffer**
   * `$A000` in the pen C: eight lines of two bytes, 64 bytes a line.
   */
  char6D43(a, d, e, c) {
    var memory = this.memory;
    var mask = memory[(RoomRenderer.MASKS+c) & 0xFFFF];
    // SLA H over D·256, SLA E, D ← `$A0`, ADD HL,DE
    var to = ((((d << 1) & 0xFF) << 8)+(0xA000 | ((e << 1) & 0xFF))) & 0xFFFF;
    var from = (this.word(RoomRenderer.FONT)+a*16) & 0xFFFF;
    var high = to >> 8, low = to & 0xFF;
    for (var line = 0; line < 8; line++) {
      memory[(high << 8) | low] = memory[from] & mask;
      // ★ INC E: the second byte stays in the page of the first
      low = (low+1) & 0xFF;
      memory[(high << 8) | low] = memory[(from+1) & 0xFFFF] & mask;
      from = (from+2) & 0xFFFF;
      // ADD A,`$3F` over E, the carry into D
      low += 0x3F;
      if (low > 0xFF) {
        low &= 0xFF;
        high = (high+1) & 0xFF;
      }
    }
  } // char6D43

  /**
   * ★ `$2DD4`: a character 16 x 16 out of the font at `$6DFA` (eight bytes
   * a character): every point a wide pixel, every line twice, four bytes a
   * line from the column E·4 of the line D·4 of the table `$5D10`.
   */
  char2DD4(a, d, e, c) {
    var memory = this.memory;
    var ix = (RoomRenderer.LINES+d*8) & 0xFFFF;
    var from = (RoomRenderer.BIG_FONT+a*8) & 0xFFFF;
    var mask = memory[(RoomRenderer.MASKS+c) & 0xFFFF];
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
    var target = this.word(RoomRenderer.VECTOR+1);
    if (target === RoomRenderer.CHAR_BUFFER) {
      this.char6D43(a, r.d, r.e, r.c);
    } else if (target === RoomRenderer.CHAR_SCREEN) {
      this.char6153(a, r.d, r.e, r.c);
    } else if (target === RoomRenderer.CHAR_DOUBLE) {
      this.char2DD4(a, r.d, r.e, r.c);
    } else {
      throw new Error('RoomRenderer: the vector $04E7 points at $'+target.toString(16));
    }
  } // char04E7

  /** writes the operand of `JP nn` at `$04E7` */
  setVector(address) {
    this.setWord(RoomRenderer.VECTOR+1, address);
  } // setVector

  /**
   * ★ `$04EA`: the word of the table `$48DB` the byte at HL chooses.
   */
  word04EA(hl) {
    return this.word(RoomRenderer.WORDS+((this.memory[hl & 0xFFFF] << 1) & 0xFF));
  } // word04EA

  /**
   * ★ `$5F11`: prints a stream from the cell D, E on, each character
   * through the vector `$04E7`. The codes are described at
   * ScreenComposer.print5F11 (the same routine, converted there for the
   * screens outside the game).
   * @param {number} hl - The stream.
   * @param {number} d - The row.
   * @param {number} e - The column.
   * @param {number} c - The pen on entry.
   * @returns {Object} The registers as the routine leaves them: {hl, d, e, c}.
   */
  print5F11(hl, d, e, c) {
    var memory = this.memory;
    var r = {d: d & 0xFF, e: e & 0xFF, c: c & 0xFF};
    var next = function() {
      var value = memory[hl];
      hl = (hl+1) & 0xFFFF;
      return value;
    };
    var count = function(b) { return (b & 0xFF) === 0 ? 256 : b & 0xFF; };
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
        var set = this.word(RoomRenderer.FONTS+((memory[hl] << 1) & 0xFF));
        hl = (hl+1) & 0xFFFF;
        this.setWord(RoomRenderer.FONT, set);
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
        memory[RoomRenderer.BLOCK_E] = endE;
        memory[RoomRenderer.BLOCK_D] = endD;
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
   * @returns {Object} As {@link RoomRenderer#print5F11}.
   */
  print600F(hl, d, e, c) {
    this.setVector(RoomRenderer.CHAR_DOUBLE);
    var result = this.print5F11(hl, d, e, c);
    this.setVector(RoomRenderer.CHAR_SCREEN);
    // ★ the routine leaves HL with the vector it has put back
    result.hl = RoomRenderer.CHAR_SCREEN;
    return result;
  } // print600F

  /**
   * ★ `$3258`: prints a stream into the buffer — the vector `$04E7` to
   * `$6D43` for the time of the print.
   * @returns {Object} As {@link RoomRenderer#print5F11}.
   */
  print3258(hl, d, e, c) {
    this.setVector(RoomRenderer.CHAR_BUFFER);
    var result = this.print5F11(hl, d, e, c);
    this.setVector(RoomRenderer.CHAR_SCREEN);
    return result;
  } // print3258

  // ---------------------------------------------------- the queues of prints

  /**
   * ★ `$326C`: puts a print on the queue `$3238` (the pointer `($3236)`),
   * five bytes: the pen, the column, the row and the stream.
   */
  queue326C(hl, d, e, c) {
    var memory = this.memory;
    var at = this.word(0x3236);
    memory[at] = c & 0xFF;
    memory[(at+1) & 0xFFFF] = e & 0xFF;
    memory[(at+2) & 0xFFFF] = d & 0xFF;
    memory[(at+3) & 0xFFFF] = hl & 0xFF;
    memory[(at+4) & 0xFFFF] = (hl >> 8) & 0xFF;
    this.setWord(0x3236, at+5);
  } // queue326C

  /**
   * ★ `$3285`: prints the queue `$3238` — every stream twice: on the
   * screen and into the buffer — and empties it.
   */
  flush3285() {
    var memory = this.memory;
    var hl = 0x3238;
    while (hl !== this.word(0x3236)) {
      var c = memory[hl];
      var e = memory[(hl+1) & 0xFFFF];
      var d = memory[(hl+2) & 0xFFFF];
      var stream = this.word(hl+3);
      this.print5F11(stream, d, e, c);
      this.print3258(stream, d, e, c);
      hl = (hl+5) & 0xFFFF;
    }
    this.setWord(0x3236, 0x3238);
  } // flush3285

  /**
   * ★ `$6DAB`: puts a print into the buffer on the queue `$6D8A` (the count
   * `$6DAA`), four bytes: the column, the row and the stream.
   */
  queue6DAB(hl, d, e) {
    var memory = this.memory;
    var count = memory[0x6DAA];
    memory[0x6DAA] = (count+1) & 0xFF;
    var at = 0x6D8A+count*4;
    memory[at] = e & 0xFF;
    memory[(at+1) & 0xFFFF] = d & 0xFF;
    memory[(at+2) & 0xFFFF] = hl & 0xFF;
    memory[(at+3) & 0xFFFF] = (hl >> 8) & 0xFF;
  } // queue6DAB

  /**
   * ★ `$5E90`: the streams of a table — four bytes an entry: the column,
   * the row, the stream — handed to the routine at the operand `$5E9B`:
   * the queue `$6DAB` in the game, the print `$5F11` for the title. Every
   * entry starts with the pen the routine was entered with.
   * @param {number} hl - The table.
   * @param {number} b - How many entries.
   * @param {number} c - The pen on entry.
   */
  table5E90(hl, b, c) {
    var memory = this.memory;
    var entries = (b & 0xFF) === 0 ? 256 : b & 0xFF;
    for (var n = 0; n < entries; n++) {
      var e = memory[hl], d = memory[(hl+1) & 0xFFFF];
      var stream = this.word(hl+2);
      var target = this.word(0x5E9B);
      if (target === 0x6DAB) {
        this.queue6DAB(stream, d, e);
      } else if (target === 0x5F11) {
        this.print5F11(stream, d, e, c);
      } else {
        throw new Error('RoomRenderer: the table $5E90 prints by $'+target.toString(16));
      }
      hl = (hl+4) & 0xFFFF;
    }
  } // table5E90

  /**
   * ★ `$6DCD`: prints the queue `$6D8A` into the buffer in the pen 15 and
   * empties it.
   */
  prints6DCD() {
    var memory = this.memory;
    var count = memory[0x6DAA];
    if (count === 0) {
      return;
    }
    memory[0x6DAA] = (count+1) & 0xFF;
    var index = 0;
    for (;;) {
      count = (memory[0x6DAA]-1) & 0xFF;
      memory[0x6DAA] = count;
      if (count === 0) {
        return;
      }
      var at = 0x6D8A+index*4;
      index = (index+1) & 0xFF;
      this.setVector(RoomRenderer.CHAR_BUFFER);
      this.print5F11(this.word(at+2), memory[(at+1) & 0xFFFF], memory[at], 0x0F);
      this.setVector(RoomRenderer.CHAR_SCREEN);
    }
  } // prints6DCD

  // ---------------------------------------------------------------- sprites

  /**
   * ★ `$6F4F` / `$6F67`: the place of a sprite on the list of the dirty
   * rectangles `$6EFF` (the pointer `($6EFD)`): the column, the line and
   * the lines to copy — `$12` for a sprite of 16 lines, `$22` for 32.
   */
  mark(lines) {
    var memory = this.memory;
    var at = this.word(0x6EFD);
    memory[at] = memory[0x0090];
    memory[(at+1) & 0xFFFF] = memory[0x0091];
    memory[(at+2) & 0xFFFF] = lines;
    this.setWord(0x6EFD, at+3);
  } // mark

  /** ★ `$6F4F`: the place of a sprite of 16 lines on the list of the dirty rectangles. */
  mark6F4F() {
    this.mark(0x12);
  } // mark6F4F

  /** ★ `$6F67`: the place of a sprite of 32 lines on the list of the dirty rectangles. */
  mark6F67() {
    this.mark(0x22);
  } // mark6F67

  /**
   * ★ `$6239`: saves what the sprite at `($0090)`, `($0091)` is going to
   * cover — five bytes of every line of the buffer, 16 lines (the operand
   * `$6256`) — at the end of the list `($6507)`, followed by the count of
   * the lines and the address in the buffer.
   */
  save6239() {
    var memory = this.memory;
    var start = ((memory[0x0091] << 6)+(0xA000 | memory[0x0090])) & 0xFFFF;
    var from = start;
    var to = this.word(0x6507);
    var lines = memory[0x6256];
    var n = lines === 0 ? 256 : lines;
    for (var line = 0; line < n; line++) {
      for (var b = 0; b < 5; b++) {
        memory[to] = memory[from];
        to = (to+1) & 0xFFFF;
        from = (from+1) & 0xFFFF;
      }
      from = (from+0x3B) & 0xFFFF;
    }
    memory[to] = lines;
    this.setWord(to+1, start);
    this.setWord(0x6507, to+3);
  } // save6239

  /** ★ `$627A`: {@link RoomRenderer#save6239} for a sprite of 32 lines. */
  save627A() {
    this.memory[0x6256] = 0x20;
    this.save6239();
    this.memory[0x6256] = 0x10;
  } // save627A

  /**
   * ★ `$6D09`: puts back everything the sprites have covered, the last
   * saved first, until the list `($6507)` is empty.
   */
  erase6D09() {
    var memory = this.memory;
    for (;;) {
      var hl = this.word(0x6507);
      if (hl === 0x6509) {
        return;
      }
      var to = this.word(hl-2);
      var lines = memory[(hl-3) & 0xFFFF];
      hl = (hl-3-(lines === 0x10 ? 0x50 : 0xA0)) & 0xFFFF;
      this.setWord(0x6507, hl);
      var n = lines === 0 ? 256 : lines;
      for (var line = 0; line < n; line++) {
        for (var b = 0; b < 5; b++) {
          memory[to] = memory[hl];
          to = (to+1) & 0xFFFF;
          hl = (hl+1) & 0xFFFF;
        }
        to = (to+0x3B) & 0xFFFF;
      }
    }
  } // erase6D09

  /**
   * The runs of a sprite drawn from left to right (the body of `$6457` and
   * of `$63A7`): the first byte of the stream shifts the column, then for
   * every line come the runs — a count (bit 7: none), the bytes and a skip
   * (halved with its sign; bit 0 ends the line).
   *
   * ★ The first byte of a run of two and more whose left pixel is the pen
   * 15 keeps the left pixel of what is under it, the last byte whose right
   * pixel is the pen 15 keeps the right one. ★ The shifts add to the low
   * byte of the address only.
   * @param {number} hl - The stream.
   * @param {number} de - Where the sprite's first line starts.
   * @param {number} lines - How many lines.
   * @param {boolean} video - The lines are raster lines of the video
   *        memory (`$63A7`), not of the buffer.
   */
  runs(hl, de, lines, video) {
    var memory = this.memory;
    var value, skip;
    var first = function() {
      value = memory[hl];
      memory[de] = (value & 0xAA) === 0xAA ? (memory[de] & 0xAA) | (value & 0x55) : value;
      hl = (hl+1) & 0xFFFF;
      de = (de+1) & 0xFFFF;
    };
    var last = function() {
      value = memory[hl];
      memory[de] = (value & 0x55) === 0x55 ? (memory[de] & 0x55) | (value & 0xAA) : value;
      hl = (hl+1) & 0xFFFF;
      de = (de+1) & 0xFFFF;
    };
    var plain = function() {
      memory[de] = memory[hl];
      hl = (hl+1) & 0xFFFF;
      de = (de+1) & 0xFFFF;
    };
    de = (de & 0xFF00) | ((de+memory[hl]) & 0xFF);
    hl = (hl+1) & 0xFFFF;
    var c = lines === 0 ? 256 : lines;
    while (c > 0) {
      var a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if ((a & 0x80) === 0) {
        if (a === 1) {
          plain();
        } else if (a === 2) {
          first();
          last();
        } else {
          first();
          // DJNZ over the count less two: nought counts 256
          var b = (a-2) & 0xFF;
          b = b === 0 ? 256 : b;
          for (var n = 0; n < b; n++) {
            plain();
          }
          last();
        }
      }
      skip = memory[hl];
      hl = (hl+1) & 0xFFFF;
      // SRA A / ADD A,E
      de = (de & 0xFF00) | ((de+((skip >> 1) | (skip & 0x80))) & 0xFF);
      if ((skip & 1) !== 0) {
        de = video ? this.down04D6(de) : (de+0x40) & 0xFFFF;
        c--;
      }
    }
  } // runs

  /** the stream of the sprite A of the set `($58CC)` */
  stream(a) {
    return this.word(this.word(0x58CC)+2*a);
  } // stream

  /** where the buffer has the column `($0090)` of the line `($0091)` */
  place() {
    return ((this.memory[0x0091] << 6)+(0xA000 | this.memory[0x0090])) & 0xFFFF;
  } // place

  /**
   * ★ `$6457`: the sprite A of the set `($58CC)` into the buffer at the
   * column `($0090)` (in bytes) of the line `($0091)`, 16 lines (the
   * operand `$6483`); what it covers is saved first (`$6239`).
   */
  sprite6457(a) {
    this.save6239();
    this.runs(this.stream(a), this.place(), this.memory[0x6483], false);
    this.memory[0x6EFC] = (this.memory[0x6EFC]+1) & 0xFF;
  } // sprite6457

  /**
   * ★ `$6392`: {@link RoomRenderer#sprite6457} for a sprite of 32 lines.
   * ★ What it covers is saved twice: 32 lines, then the first 16 again.
   */
  sprite6392(a) {
    this.save627A();
    this.memory[0x6483] = 0x20;
    this.sprite6457(a);
    this.memory[0x6483] = 0x10;
  } // sprite6392

  /**
   * ★ `$62DC`: the sprite A of the set `($58CC)` into the buffer **from
   * right to left** — the mirrored drawing, over data whose pixels are
   * swapped — 32 lines (the operand `$6308`); what it covers is saved
   * first by the routine at the operand `$62DD`.
   */
  sprite62DC(a) {
    var memory = this.memory;
    var saver = this.word(0x62DD);
    if (saver === 0x627A) {
      this.save627A();
    } else if (saver === 0x6239) {
      this.save6239();
    } else {
      throw new Error('RoomRenderer: $62DC saves by $'+saver.toString(16));
    }
    var de = this.place();
    var hl = this.stream(a);
    var c = memory[0x6308] === 0 ? 256 : memory[0x6308];
    var value;
    var first = function() {
      value = memory[hl];
      memory[de] = (value & 0x55) === 0x55 ? (memory[de] & 0x55) | (value & 0xAA) : value;
      hl = (hl+1) & 0xFFFF;
      de = (de-1) & 0xFFFF;
    };
    var last = function() {
      value = memory[hl];
      memory[de] = (value & 0xAA) === 0xAA ? (memory[de] & 0xAA) | (value & 0x55) : value;
      hl = (hl+1) & 0xFFFF;
      de = (de-1) & 0xFFFF;
    };
    var plain = function() {
      memory[de] = memory[hl];
      hl = (hl+1) & 0xFFFF;
      de = (de-1) & 0xFFFF;
    };
    // ADD A,4 / SUB (HL) over E
    de = (de & 0xFF00) | ((de+4-memory[hl]) & 0xFF);
    hl = (hl+1) & 0xFFFF;
    while (c > 0) {
      var a2 = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if ((a2 & 0x80) === 0) {
        if (a2 === 1) {
          plain();
        } else if (a2 === 2) {
          first();
          last();
        } else {
          first();
          var b = (a2-2) & 0xFF;
          b = b === 0 ? 256 : b;
          for (var n = 0; n < b; n++) {
            plain();
          }
          last();
        }
      }
      var skip = memory[hl];
      hl = (hl+1) & 0xFFFF;
      // SRA A / SUB over E
      de = (de & 0xFF00) | ((de-((skip >> 1) | (skip & 0x80))) & 0xFF);
      if ((skip & 1) !== 0) {
        de = (de+0x40) & 0xFFFF;
        c--;
      }
    }
    memory[0x6EFC] = (memory[0x6EFC]+1) & 0xFF;
  } // sprite62DC

  /**
   * The frame of the four sprite routines of the game: the count of the
   * sprites `$6EFC` one up, the point `($0090)` turned into a column of
   * bytes for the time of the drawing (a quarter), the place put on the
   * list of the dirty rectangles.
   */
  framed(mark, draw) {
    var memory = this.memory;
    memory[0x6EFC] = (memory[0x6EFC]+1) & 0xFF;
    var x = memory[0x0090];
    memory[0x0090] = x >> 2;
    mark.call(this);
    draw.call(this);
    memory[0x0090] = x;
  } // framed

  /**
   * ★ `$6021`: the sprite A, 16 lines, into the buffer at the point
   * `($0090)` of the line `($0091)` — the objects and the animals.
   */
  sprite6021(a) {
    this.framed(this.mark6F4F, function() { this.sprite6457(a); });
  } // sprite6021

  /** ★ `$603F`: the sprite A, 32 lines, into the buffer — Wally. */
  sprite603F(a) {
    this.framed(this.mark6F67, function() { this.sprite6392(a); });
  } // sprite603F

  /** ★ `$628A`: the sprite A, 32 lines, mirrored, into the buffer — Wally facing the other way. */
  sprite628A(a) {
    this.framed(this.mark6F67, function() { this.sprite62DC(a); });
  } // sprite628A

  /**
   * ★ `$62A8`: the sprite A, 16 lines, mirrored, into the buffer: `$62DC`
   * with its count and its saving routine changed for the time of the
   * drawing. ★ The operands go back only after the point `($0090)` does.
   */
  sprite62A8(a) {
    var memory = this.memory;
    memory[0x6EFC] = (memory[0x6EFC]+1) & 0xFF;
    var x = memory[0x0090];
    memory[0x0090] = x >> 2;
    memory[0x6308] = 0x10;
    this.setWord(0x62DD, 0x6239);
    this.mark6F4F();
    this.sprite62DC(a);
    memory[0x0090] = x;
    memory[0x6308] = 0x20;
    this.setWord(0x62DD, 0x627A);
  } // sprite62A8

  /**
   * ★ `$63A7`: the sprite A of the set `($58CC)`, 16 lines, **straight
   * into the video memory** at the point `($0090)` of the line `($0091)`
   * — the panel.
   */
  sprite63A7(a) {
    var memory = this.memory;
    var de = (this.word(RoomRenderer.LINES+2*memory[0x0091])+(memory[0x0090] >> 2)) & 0xFFFF;
    this.runs(this.stream(a), de, 0x10, true);
  } // sprite63A7

  /**
   * ★ `$6E0C`: the dirty rectangles of the list `$6EFF` out of the buffer
   * onto the screen — seven bytes of a line from a column and a line
   * before the sprite's place, 18 or 34 lines — and the list emptied.
   * ★ The routine leaves the place of the last rectangle in `($0090)` and
   * the column in the operand `$6E41`. ★ It takes the first entry before
   * it looks whether the list has any: the game always has Wally on it.
   */
  show6E0C() {
    var memory = this.memory;
    var hl = 0x6EFF;
    do {
      var e = (memory[hl]-1) & 0xFF;
      var d = (memory[(hl+1) & 0xFFFF]-1) & 0xFF;
      var lines = memory[(hl+2) & 0xFFFF];
      hl = (hl+3) & 0xFFFF;
      memory[0x0090] = e;
      memory[0x0091] = d;
      memory[0x6E41] = e;
      var from = ((d << 6)+(0xA000 | e)) & 0xFFFF;
      var to = (this.word(RoomRenderer.LINES+2*d)+this.word(0x6E41)) & 0xFFFF;
      var n = lines === 0 ? 256 : lines;
      for (var line = 0; line < n; line++) {
        for (var b = 0; b < 7; b++) {
          memory[to] = memory[from];
          to = (to+1) & 0xFFFF;
          from = (from+1) & 0xFFFF;
        }
        from = (from+0x39) & 0xFFFF;
        // ADD HL,`$07F9`; on the carry SBC HL,`$3FBF` with the carry set
        to += 0x07F9;
        if (to > 0xFFFF) {
          to -= 0x3FC0;
        }
        to &= 0xFFFF;
      }
    } while (hl !== this.word(0x6EFD));
    this.setWord(0x6EFD, 0x6EFF);
  } // show6E0C

  /**
   * ★ `$6DC7`: the end of the pass's drawing — the queue of the prints
   * into the buffer (`$6DCD`), then the dirty rectangles onto the screen
   * (`$6E0C`).
   */
  pass6DC7() {
    this.prints6DCD();
    this.show6E0C();
    if (this.onShow) {
      this.onShow();
    }
  } // pass6DC7

  /**
   * ★ `$3211`: the delay that evens the passes out — the fewer sprites
   * the pass has drawn (`$6EFC`, under 12), the longer — and the count
   * back to nought. The time is the worker's tick here.
   */
  delay3211() {
    this.memory[0x6EFC] = 0;
  } // delay3211

  /**
   * ★ `$31BD`: when `($0094)` is not nought, the eight lines of the buffer
   * from the line `($0094)` − 9 on with two pens taken out — a byte whose
   * right pixel is the pen 2 loses it, then a byte whose left pixel is the
   * pen 2 loses that — written back and onto the screen (the rising water,
   * CPC-M4).
   */
  rows31BD() {
    var memory = this.memory;
    var a = memory[0x0094];
    if (a === 0) {
      return;
    }
    a = (a-9) & 0xFF;
    var ix = RoomRenderer.LINES+2*a;
    var de = (0xA000+(a << 6)) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      var hl = this.word(ix);
      ix = (ix+2) & 0xFFFF;
      for (var b = 0; b < 0x40; b++) {
        var c = memory[de];
        if ((c & 0x55) === 0x44) {
          c &= 0xAA;
        }
        if ((c & 0xAA) === 0x88) {
          c &= 0x55;
        }
        memory[de] = c;
        memory[hl] = c;
        hl = (hl+1) & 0xFFFF;
        de = (de+1) & 0xFFFF;
      }
    }
  } // rows31BD

  /**
   * ★ `$589F`: swaps the two pixels of every byte of the sprites from the
   * one the word at HL points at on — `$0E` sprites (the operand `$58A4`)
   * of `$20` lines (the operand `$58A6`), one after another in the memory.
   * ★ A run without bytes ends its line here whatever its skip says.
   */
  swap589F(hl) {
    var memory = this.memory;
    hl = this.word(hl);
    var d = memory[0x58A4];
    do {
      var e = memory[0x58A6];
      hl = (hl+1) & 0xFFFF;
      for (;;) {
        var b = memory[hl];
        hl = (hl+1) & 0xFFFF;
        if ((b & 0x80) === 0) {
          var n = b === 0 ? 256 : b;
          for (var i = 0; i < n; i++) {
            var value = memory[hl];
            memory[hl] = ((value >> 1) & 0x55) | ((value << 1) & 0xAA);
            hl = (hl+1) & 0xFFFF;
          }
          if ((memory[hl] & 1) === 0) {
            hl = (hl+1) & 0xFFFF;
            continue;
          }
        }
        hl = (hl+1) & 0xFFFF;
        e = (e-1) & 0xFF;
        if (e === 0) {
          break;
        }
      }
      d = (d-1) & 0xFF;
    } while (d !== 0);
  } // swap589F

  /**
   * ★ `$5880`: turns Wally round — the flag `$2E79` over, the side he
   * faces (`$0045`: 1 or `$FF`) too, and the pixels of his 14 sprites
   * swapped in place (`$589F`). With the flag at nought `$58CE` draws him
   * from right to left.
   */
  mirror5880() {
    var memory = this.memory;
    memory[0x2E79] ^= 0x01;
    var a = memory[0x0045];
    if (a !== 0) {
      memory[0x0045] = a === 0xFF ? 0x01 : 0xFF;
    }
    this.swap589F(0x934B);
  } // mirror5880

  // ----------------------------------------------------- objects and Wally

  /**
   * ★ `$58F7`: the objects of the room that lie above the floor (the line
   * under `$68`) — behind Wally. Counts the objects of the room drawn in
   * `$008A`.
   */
  objects58F7() {
    this.memory[0x008A] = 0;
    this.objects(0);
  } // objects58F7

  /** ★ `$58FE`: the objects of the room that lie on the floor — in front of Wally. */
  objects58FE() {
    this.objects(1);
  } // objects58FE

  /** `$5900`: the 20 objects of the table `$0095`, those of the room `($0062)` */
  objects(layer) {
    var memory = this.memory;
    this.setWord(0x58CC, 0x7172);
    var room = memory[0x0062];
    for (var index = 0; index < 20; index++) {
      var hl = 0x0097+4*index;
      if (memory[hl] === room) {
        this.object5919(hl, layer);
      }
    }
  } // objects

  /**
   * ★ `$5919`: an object of the table `$0095` — the point, the line, the
   * room, the sprite (bit 7 a flag) — drawn when its line belongs to the
   * layer.
   * @param {number} hl - The object's byte of the room.
   * @param {number} layer - 0 behind Wally, 1 in front of him.
   */
  object5919(hl, layer) {
    var memory = this.memory;
    var onFloor = memory[hl-1] >= 0x68;
    if (onFloor !== (layer !== 0)) {
      return;
    }
    memory[0x0091] = memory[hl-1];
    memory[0x0090] = memory[hl-2];
    this.sprite6021(memory[hl+1] & 0x7F);
    memory[0x008A] = (memory[0x008A]+1) & 0xFF;
  } // object5919

  /**
   * ★ `$58CE`: Wally at `($0040)`, `($0041)` in the phase `($004B)` —
   * `$603F`, or `$628A` when he is turned round (`$2E79` nought). With
   * `($0079)` set the phase is `$11`, the sprite the game draws into
   * itself (CPC-M3).
   */
  wally58CE() {
    var memory = this.memory;
    this.setWord(0x0090, this.word(0x0040));
    this.setWord(0x58CC, 0x934B);
    if (memory[0x0079] !== 0) {
      memory[0x004B] = 0x11;
    }
    if (memory[0x2E79] === 0) {
      this.sprite628A(memory[0x004B]);
    } else {
      this.sprite603F(memory[0x004B]);
    }
  } // wally58CE

  // ------------------------------------------------------------- the panel

  /**
   * ★ `$3905`: the water in the panel's window — 16 lines of 16 bytes out
   * of `$2BD4` (every other 16 bytes of the data) onto every other raster
   * line from `$C464` on, masked in turns to the right and to the left
   * pixel.
   */
  water3905() {
    var memory = this.memory;
    var hl = 0x2BD4, de = 0xC464;
    for (var line = 0; line < 16; line++) {
      var mask = (line & 1) === 0 ? 0x55 : 0xAA;
      for (var b = 0; b < 0x10; b++) {
        memory[(de+b) & 0xFFFF] = memory[(hl+b) & 0xFFFF] & mask;
      }
      hl = (hl+0x20) & 0xFFFF;
      de = this.down04D6(this.down04D6(de));
    }
  } // water3905

  /**
   * ★ `$4B20`: the A-th stream after HL — past A bytes `$FF`.
   */
  skip4B20(hl, a) {
    var memory = this.memory;
    for (var n = 0; n < a; n++) {
      while (memory[hl] !== 0xFF) {
        hl = (hl+1) & 0xFFFF;
      }
      hl = (hl+1) & 0xFFFF;
    }
    return hl;
  } // skip4B20

  /**
   * ★ `$4ABF`: the two carried objects in the panel — the rows of the
   * names cleared (`$4AA5`), the names (`NOTHING` for `$FF`) in the pens 3
   * and 4 and the objects' sprites straight on the screen.
   * @param {number} c - ★ The pen the rows are cleared in is whatever the
   *        register C holds; the character they are cleared with is empty.
   */
  pockets4ABF(c) {
    var memory = this.memory;
    this.print5F11(0x4A9E, 0x11, 0x00, c);
    this.setWord(0x58CC, 0x7172);
    var first = memory[0x2E7B], second = memory[0x2E7C];
    this.print5F11(first === 0xFF ? 0x4AAE : this.skip4B20(0x5987, first), 0x11, 0x03, 0x03);
    this.print5F11(second === 0xFF ? 0x4AAE : this.skip4B20(0x5987, second), 0x13, 0x03, 0x04);
    this.setWord(0x0090, 0x8800);
    if (first !== 0xFF) {
      this.sprite63A7(first);
    }
    if (second === 0xFF) {
      return;
    }
    memory[0x0091] = 0x98;
    this.sprite63A7(second);
  } // pockets4ABF

  /**
   * ★ `$4AB6`: {@link RoomRenderer#pockets4ABF} when the flag `($0076)`
   * asks for it.
   */
  pockets4AB6(c) {
    if (this.memory[0x0076] === 0) {
      return;
    }
    this.memory[0x0076] = 0;
    this.pockets4ABF(c);
  } // pockets4AB6

  /**
   * ★ `$393A`: the panel — the two bottom rows cleared, the frame and the
   * texts, the two figures (two sprites each, one under the other), the
   * four skulls of the lives, the water in the window and the pockets.
   */
  panel393A() {
    var memory = this.memory;
    // ★ the stream sets its pen itself before it prints anything
    this.print5F11(0x07F1, 0x16, 0x00, 0x00);
    this.print5F11(0x07F8, 0x10, 0x00, 0x0F);
    this.setWord(0x58CC, 0x7106);
    var hl = 0x3934, n;
    for (n = 0; n < 2; n++) {
      memory[0x0090] = memory[hl];
      memory[0x0091] = memory[hl+1];
      var sprite = memory[hl+2];
      hl += 3;
      this.sprite63A7(sprite);
      memory[0x0091] = (memory[0x0091]+0x10) & 0xFF;
      this.sprite63A7((sprite+1) & 0xFF);
    }
    hl = 0x3993;
    for (n = 0; n < 4; n++) {
      memory[0x0090] = memory[hl];
      memory[0x0091] = memory[hl+1];
      hl += 2;
      this.sprite63A7(0x04);
    }
    this.water3905();
    // ★ the register C still holds the line of the second figure's lower half
    this.pockets4ABF(memory[0x3938]+0x10);
  } // panel393A

  // -------------------------------------------------------------- the game

  /**
   * ★ `$3BF0`: the start of a game — the table of the 20 objects `$0095`
   * (the point, the line, the room, the number with the flag) built out of
   * `$594B`, the game's variables `$003B`-`$008B` cleared, Wally turned
   * back when the last game left him mirrored, three lives in reserve,
   * both pockets empty, the room 0.
   */
  start3BF0() {
    var memory = this.memory;
    var hl = 0x594B, de = 0x0095;
    for (var index = 0; index < 0x14; index++) {
      memory[de] = memory[hl];
      memory[de+1] = memory[hl+1];
      var room = memory[hl+2];
      memory[de+2] = room & 0x7F;
      memory[de+3] = (room & 0x80) | index;
      hl += 3;
      de += 4;
    }
    for (var at = 0x003B; at < 0x003B+0x51; at++) {
      memory[at] = 0;
    }
    this.setWord(0x38CA, 0xC464);
    this.setWord(0x38C8, 0x2BD4);
    if (memory[0x2E79] === 0) {
      this.mirror5880();
    }
    memory[0x2E7A] = 0x03;
    this.setWord(0x2E7B, 0xFFFF);
    memory[0x0062] = 0x00;
    this.setWord(0x2E86, 0xE404);
    memory[0x006C] = 0x00;
    this.setWord(0x2E8D, 0x20AF);
    this.setWord(0x2E8F, 0x55C0);
    this.setWord(0x2E97, 0x55C0);
    memory[0x2E99] = 0x80;
  } // start3BF0

  /** ★ `$4B2D`: the buffer of the game's area cleared. */
  clear4B2D() {
    this.memory.fill(0, 0xA000, 0xC000);
  } // clear4B2D

  /**
   * ★ `$4BE6`: the whole buffer onto the screen — 128 lines of 64 bytes by
   * the table `$5D10`.
   */
  show4BE6() {
    var memory = this.memory;
    for (var line = 0; line < 0x80; line++) {
      var to = this.word(RoomRenderer.LINES+2*line);
      var from = 0xA000+line*0x40;
      for (var b = 0; b < 0x40; b++) {
        memory[(to+b) & 0xFFFF] = memory[from+b];
      }
    }
  } // show4BE6

  /**
   * ★ `$4B3B`: builds the room `($0062)` — the buffer cleared, the lists of
   * the saved backgrounds and of the dirty rectangles emptied, the pieces
   * of the room's list (the table `$47F1`) printed into the buffer in the
   * pen 15, and the buffer shown.
   *
   * ★ The list is triples — the column, the row, the piece (a stream of
   * the table `$10D8`) — and conditions `$FE n v`: when the byte the word
   * n of `$48DB` points at is not v, the list is skipped **byte by byte**
   * to the next `$FE` (another condition) or `$FF` (the end).
   *
   * ★ The room `$15` is dark while the object 0 lies where it lay at the
   * start (`($0097)` = `$32`): every pixel of the buffer becomes the pen
   * 0, 1 or 2.
   */
  room4B3B() {
    var memory = this.memory;
    this.clear4B2D();
    this.setWord(0x6507, 0x6509);
    this.setWord(0x6EFD, 0x6EFF);
    this.setVector(RoomRenderer.CHAR_BUFFER);
    var hl = this.word(0x47F1+((memory[0x0062] << 1) & 0xFF));
    list: for (;;) {
      var a = memory[hl];
      if (a === 0xFF) {
        break;
      }
      if (a === 0xFE) {
        hl = (hl+1) & 0xFFFF;
        for (;;) {
          var flag = memory[this.word04EA(hl)];
          hl = (hl+1) & 0xFFFF;
          var wanted = memory[hl];
          hl = (hl+1) & 0xFFFF;
          if (flag === wanted) {
            continue list;
          }
          do {
            a = memory[hl];
            hl = (hl+1) & 0xFFFF;
            if (a === 0xFF) {
              break list;
            }
          } while (a !== 0xFE);
        }
      }
      var e = a;
      var d = memory[(hl+1) & 0xFFFF];
      var piece = memory[(hl+2) & 0xFFFF];
      hl = (hl+3) & 0xFFFF;
      this.setVector(RoomRenderer.CHAR_BUFFER);
      this.print5F11(this.word(0x10D8+2*piece), d, e, 0x0F);
    }
    this.setVector(RoomRenderer.CHAR_SCREEN);
    if (memory[0x0062] === 0x15 && memory[0x0097] === 0x32) {
      for (var at = 0xA000; at < 0xC000; at++) {
        var left = memory[at] & 0xAA, right = memory[at] & 0x55;
        left = left === 0 ? 0 : (left === 0x80 ? 0x80 : 0x08);
        right = right === 0 ? 0 : (right === 0x40 ? 0x40 : 0x04);
        memory[at] = left | right;
      }
    }
    if (this.onBuilt) {
      this.onBuilt();
    }
    this.show4BE6();
  } // room4B3B

  /**
   * ★ `$3344`: the start of a game on the screen — the screen cleared, the
   * queue of the prints into the buffer emptied, `$3BF0`, Wally at the
   * point `$B8` of the line `$58`, the panel and the first room.
   */
  game3344() {
    this.clear5ED3();
    this.memory[0x6DAA] = 0;
    this.start3BF0();
    this.setWord(0x0040, 0x58B8);
    this.panel393A();
    this.room4B3B();
  } // game3344

  /**
   * The top of the main loop before its first pass (`$307D`-`$3084`): the
   * sprites erased (none yet), `$31BD`, and its flag `($0094)` cleared.
   */
  top307D() {
    this.erase6D09();
    this.rows31BD();
    this.memory[0x0094] = 0;
  } // top307D

  /**
   * What of a pass of the main loop `$3087` puts the picture together, in
   * the loop's order: the queue of the prints, the objects behind Wally,
   * Wally, the objects in front of him, the buffer's prints and the dirty
   * rectangles onto the screen, the delay — and, at the top of the next
   * pass, the sprites out of the buffer again and `$31BD`.
   *
   * ★ The rooms' routines, which the loop calls before and after Wally
   * (`$4468`, `$4478`), are CPC-M4.
   */
  scene() {
    this.flush3285();
    this.objects58F7();
    this.wally58CE();
    this.objects58FE();
    this.pass6DC7();
    this.delay3211();
    this.erase6D09();
    this.rows31BD();
  } // scene

} // RoomRenderer

/** ★ the video memory */
RoomRenderer.SCREEN = 0xC000;
/** ★ of every `$800` bytes of a raster line's block the picture 32 x 24 shows `$600` */
RoomRenderer.VISIBLE = 0x600;
/** ★ `JP nn`, the vector of the character routine, and what it points at */
RoomRenderer.VECTOR = 0x04E7;
RoomRenderer.CHAR_SCREEN = 0x6153;
RoomRenderer.CHAR_BUFFER = 0x6D43;
RoomRenderer.CHAR_DOUBLE = 0x2DD4;
/** ★ the table of the addresses of the picture's 192 lines */
RoomRenderer.LINES = 0x5D10;
/** ★ the masks of the 16 pens of mode 0 */
RoomRenderer.MASKS = 0x6199;
/** ★ the operand of `LD HL,nn` at `$617B`: the character set in force */
RoomRenderer.FONT = 0x617C;
/** ★ the table of the character sets of the code `$FB` */
RoomRenderer.FONTS = 0x2B5E;
/** ★ the font 16 x 16, less its codes that are no characters */
RoomRenderer.BIG_FONT = 0x6DFA;
/** ★ the table of words of `$04EA` */
RoomRenderer.WORDS = 0x48DB;
/** ★ the operands of `CP n` at `$5FEB` and `$5FF2`: the ends of a block of `$FA` */
RoomRenderer.BLOCK_E = 0x5FEC;
RoomRenderer.BLOCK_D = 0x5FF3;

/**
 * Where the keys of the data files lie in the original's memory. The data
 * (data/cpc/*.json) carry keys only; the tools that write them hold every
 * key against this table (svision/tools/retro/datakeys.py).
 */
RoomRenderer.MEMORY = {
  // data/cpc/sprites.json (tools/cpc/dumpsprites.py)
  charRoutineLow: 0x04E8,
  charRoutineHigh: 0x04E9,
  swappedSprites: 0x58A4,
  swappedLines: 0x58A6,
  screenRows: 0x5D10,
  streamPrinterLow: 0x5E9B,
  streamPrinterHigh: 0x5E9C,
  clearedLines: 0x5EED,
  blockEndE: 0x5FEC,
  blockEndD: 0x5FF3,
  charsetLow: 0x617C,
  charsetHigh: 0x617D,
  penMasks: 0x6199,
  spriteLines1: 0x6256,
  saveRoutineLow: 0x62DD,
  saveRoutineHigh: 0x62DE,
  spriteLines2: 0x6308,
  spriteLines3: 0x6483,
  dirtyColumnLow: 0x6E41,
  dirtyColumnHigh: 0x6E42,
  panelSpriteSet: 0x7106,
  objectSpriteSet: 0x7172,
  spriteStreams1: 0x836E,
  spriteStreams2: 0x8B96,
  wallySpriteSet: 0x934B,
  spriteStreams3: 0x9373,
  // data/cpc/panel.json (tools/cpc/dumppanel.py)
  panelStreams1: 0x07F1,
  charsetTable: 0x2B5E,
  panelStreams2: 0x2BD4,
  panelStreams3: 0x2BF4,
  panelStreams4: 0x2C14,
  panelStreams5: 0x2C34,
  panelStreams6: 0x2C54,
  panelStreams7: 0x2C74,
  panelStreams8: 0x2C94,
  panelStreams9: 0x2CB4,
  panelStreams10: 0x2CD4,
  panelStreams11: 0x2CF4,
  panelStreams12: 0x2D14,
  panelStreams13: 0x2D34,
  panelStreams14: 0x2D54,
  panelStreams15: 0x2D74,
  panelStreams16: 0x2D94,
  panelStreams17: 0x2DB4,
  panelFigures: 0x3934,
  lifeSkulls: 0x3993,
  wordTable: 0x48DB,
  nameEraseStream: 0x4A9E,
  nothingText: 0x4AAE,
  panelStreams18: 0x594B,
  objectNames: 0x5987,
  panelStreams19: 0x5B70,
  panelStreams20: 0x5C20,
  panelStreams21: 0x5C90,
  panelStreams22: 0x5CE0,
  panelCharset: 0xFF20,
  // data/cpc/rooms.json (tools/cpc/dumprooms.py)
  variable92: 0x0092,
  stripeLine: 0x0094,
  roomStreams1: 0x052D,
  roomStreams2: 0x06C4,
  roomStreams3: 0x06F9,
  roomStreams4: 0x0831,
  roomStreams5: 0x0939,
  roomStreams6: 0x0BF8,
  roomStreams7: 0x0C00,
  roomStreams8: 0x0E58,
  roomStreams9: 0x0F19,
  roomStreams10: 0x0FEA,
  roomStreams11: 0x1032,
  roomPieces: 0x10D8,
  roomStreams12: 0x11FE,
  roomStreams13: 0x187E,
  roomStreams14: 0x1B1E,
  roomStreams15: 0x258E,
  roomStreams16: 0x294E,
  roomStreams17: 0x2E79,
  roomStreams18: 0x3236,
  roomStreams19: 0x370F,
  roomLists: 0x3FCD,
  roomListTable: 0x47F1,
  roomStreams20: 0x58CC,
  roomRoutinesAfter: 0x5AB6,
  roomRoutinesBefore: 0x5AF4,
  roomStreams21: 0x6507,
  roomStreams22: 0x6DAA,
  roomStreams23: 0x6EFC,
  roomCharset1: 0xC600,
  roomCharset2: 0xCE00,
  roomCharset3: 0xD600,
  roomCharset4: 0xD6F0,
  roomCharset5: 0xDE00,
  roomCharset6: 0xE600,
  roomCharset7: 0xEE00,
  roomCharset8: 0xF600,
  roomCharset9: 0xFE00,
  roomCharset10: 0xFF60,
  // data/cpc/game.json (tools/cpc/dumpgame.py)
  soundTimer1: 0x0000,
  soundTimer2: 0x0001,
  soundTimer3: 0x0002,
  soundTimer4: 0x0003,
  darkRoomBuilt: 0x0093,
  gameData1: 0x01B6,
  gameData2: 0x0364,
  gameData3: 0x036C,
  gameData4: 0x0372,
  gameData5: 0x0376,
  gameData6: 0x037A,
  gameData7: 0x0394,
  gameData8: 0x04FA,
  gameData9: 0x0BEE,
  gameData10: 0x101B,
  gameData11: 0x251E,
  gameData12: 0x2BE4,
  gameData13: 0x2C04,
  gameData14: 0x2C24,
  gameData15: 0x2C44,
  gameData16: 0x2C64,
  gameData17: 0x2C84,
  gameData18: 0x2CA4,
  gameData19: 0x2CC4,
  gameData20: 0x2CE4,
  gameData21: 0x2D04,
  gameData22: 0x2D24,
  gameData23: 0x2D44,
  gameData24: 0x2D64,
  gameData25: 0x2D84,
  gameData26: 0x2DA4,
  gameData27: 0x2DC4,
  gameVariables: 0x2E77,
  gameData28: 0x2FC3,
  gameData29: 0x32DF,
  roomFloors: 0x33B3,
  scriptTables: 0x3531,
  gameData30: 0x3702,
  gameData31: 0x374E,
  gameData32: 0x3904,
  gameData33: 0x399B,
  jumpSteps: 0x3AD3,
  roomScripts: 0x3C68,
  gameData34: 0x450F,
  gameData35: 0x4847,
  gameData36: 0x48B6,
  scrollTexts: 0x4945,
  roomPlatforms: 0x4DA0,
  gameData37: 0x4EBD,
  gameData38: 0x4F09,
  gameData39: 0x4FBF,
  gameData40: 0x5041,
  gameData41: 0x50A8,
  gameData42: 0x50E1,
  gameData43: 0x51AA,
  gameData44: 0x51CE,
  gameData45: 0x5218,
  gameData46: 0x5246,
  gameData47: 0x52E5,
  gameData48: 0x5320,
  gameData49: 0x53A9,
  gameData50: 0x53FD,
  gameData51: 0x5422,
  gameData52: 0x54AB,
  wandererRooms: 0x55BD,
  gameData53: 0x57DA,
  scrollTextRows: 0x5E74,
  gameData54: 0x5F0E,
  gameData55: 0x6F7A,
  gameData56: 0x6FA2,
  gameData57: 0x6FB2,
  gameData58: 0x7052,
  gameData59: 0x708A,
  gameData60: 0x70C2,
  gameData61: 0x70E4,
  gameData62: 0x7110,
  gameData63: 0x7136,
  gameData64: 0x713E,
  gameData65: 0x7164,
  gameData66: 0x719A,
  gameData67: 0x8524,
  // data/cpc/sound.json (tools/cpc/dumpsound.py)
  playerMemory: 0x01AC,
  notePeriods: 0x0332,
  jingleNotes: 0x0394,
  tuneVoices: 0x03A3,
};

if (typeof self !== 'undefined') { self.RoomRenderer = RoomRenderer; }
if (typeof module !== 'undefined' && module.exports) { module.exports = RoomRenderer; }
