// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The original's screen routines of the game over the original's memory:
 * the print routine, the building of a room, the sprites, Wally, the
 * objects, the panel.
 *
 * **The style is the original's code over its memory, its buffers and the
 * video memory included** (? a proposal, ZADANI chap. 10; CHECKLIST H1).
 * Every method is one routine of the original, named by its address, and
 * reads and writes the 64 KB at the original's addresses — the tables, the
 * streams and the graphics (put there out of data/zx/rooms.json,
 * sprites.json and panel.json), the buffer of the game's area `$5B00`, the
 * buffers of the attributes `$F700` and `$F900`, the video memory `$4000`
 * and the original's own variables.
 *
 * ★ The game's area (16 character rows) is put together in the buffer
 * `$5B00`, 32 x 128 bytes line after line, and `$D50F` copies it to the
 * screen whole every pass; the panel is drawn straight into the video
 * memory. A sprite drawn into the buffer saves what was under it into a
 * list from `$FB00` on (the pointer `($B94F)`, the count `$F6C7`) and
 * `$E17E` puts it all back.
 *
 * ★ The original keeps some of its state **in the operands of its
 * instructions**; the routines here read and write those bytes at the same
 * addresses:
 *
 * - `$6C01`: the vector of the character routine (`JP nn`) — `$A795` on
 *   the screen 8 x 8, `$A7F1` 16 x 16, `$E13A` into the buffer
 * - `$E15D`: the character set (`LD BC,nn` of `$E13A`, read by `$A795` too)
 * - `$E409`: the set of sprites (`LD DE,nn` of `$E3FD`), read by every
 *   sprite routine
 * - `$A46E`: the page of the attributes the objects are coloured in
 *   (`LD A,n`: `$58` the screen, `$F9` the buffer)
 * - `$A65F`, `$A664`, `$E20E`, `$E2C2`, `$E302`, `$E39F`, `$E440`,
 *   `$E46C`, `$C25B`: the column, the shifts and the counts of the sprite
 *   being drawn
 * - `$CE9C`: the room's routine being called (`CALL nn`)
 *
 * ? The stack pointer the routines save (`$B94D`, `$D525`, `$E23D`,
 * `$E48B`) is the only thing left out: there is no stack here.
 *
 * ★ **The rooms' own routines** (the tables `$E6D8` and `$E69A`: the
 * animals and the devices) are in gameRules.js: {@link RoomRenderer#routines} is
 * where they come; a routine that is not there is not called.
 *
 * tools/matchrooms.mjs, tools/matchsprites.mjs and tools/matchpanel.mjs
 * hold every routine against the original run in a simulator: the whole
 * video memory, every byte the original wrote and that nothing else was
 * written.
 */
class RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    this.memory = memory;
    // ★ the register C between the prints: the attribute
    this.c = 0;
    // ★ the last write to port `$FE`, bits 0-2
    this.border = 0;
    // the rooms' routines that are converted, by address (M4, M5); the
    // empty one `$D196` is a plain RET
    this.routines = {};
    // called after each of the four steps of the wipe `$D4BE`, or null
    this.onWipeStep = null;
    // called when the room is in the buffer, before the wipe, or null
    this.onBuilt = null;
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
   * operands.
   * @param {Object} file - A file of data/zx/.
   */
  loadFile(file) {
    this.load(file.segments);
    this.preset(file.operands);
  } // loadFile

  /**
   * ★ The ROM's font where the ROM has it: 96 characters from `$3D00`
   * (the original reads it through `$3C00`).
   * @param {ArrayLike<number>} font - 768 bytes.
   */
  loadFont(font) {
    for (var i = 0; i < 768; i++) {
      this.memory[RoomRenderer.ROM_FONT+0x100+i] = font[i];
    }
  } // loadFont

  /** @returns {Uint8Array} A copy of the video memory, 6912 bytes. */
  screen() {
    return this.memory.slice(0x4000, 0x5B00);
  } // screen

  /**
   * ★ `$A68A`: a block copied forwards byte by byte (a row of LDIs, the
   * count a multiple of their number) — an overlapping copy fills.
   */
  copyA68A(hl, de, bc) {
    var memory = this.memory;
    for (var i = 0; i < bc; i++) {
      memory[(de+i) & 0xFFFF] = memory[(hl+i) & 0xFFFF];
    }
  } // copyA68A

  // ------------------------------------------------------------ characters

  /**
   * ★ `$A4C9`: the border black, the bitmap nought, the attributes `$46`.
   * The last LDI runs a byte over: `$5B00` gets `$46` too.
   */
  clearA4C9() {
    this.border = 0;
    this.memory[0x4000] = 0x00;
    this.copyA68A(0x4000, 0x4001, 0x1800);
    this.memory[0x5800] = 0x46;
    this.copyA68A(0x5800, 0x5801, 0x0300);
    this.c = 0;
  } // clearA4C9

  /**
   * ★ `$A795`: a character 8 x 8 into the cell D, E of the screen with the
   * attribute C. The codes below `$21` are drawn as they are, the others
   * bold.
   */
  charA795(a, d, e, c) {
    var memory = this.memory;
    var cell = (d << 5) & 0xFFFF;
    memory[(0x5800+cell+e) & 0xFFFF] = c;
    var to = (this.word(RoomRenderer.ROWS+(cell >> 1))+e) & 0xFFFF;
    var from = (this.word(RoomRenderer.FONT)+a*8) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      var bits = memory[(from+line) & 0xFFFF];
      memory[to] = a >= 0x21 ? ((bits << 1) | bits) & 0xFF : bits;
      to = (to+0x100) & 0xFFFF;
    }
  } // charA795

  /**
   * ★ `$A7F1`: a character 16 x 16 out of the ROM's font, bold and every
   * point doubled, into the four cells from D, E+1 on.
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
    var to = (this.word(RoomRenderer.ROWS+(cell >> 1))+e) & 0xFFFF;
    var from = (RoomRenderer.ROM_FONT+a*8) & 0xFFFF;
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
   * ★ `$E13A`: a character 8 x 8 into the cell D, E **of the buffer**
   * `$5B00`; its attribute C into both buffers of the attributes, `$F700`
   * and `$F900`. The bytes are copied as they are.
   */
  charE13A(a, d, e, c) {
    var memory = this.memory;
    var cell = ((d << 5)+(0xF700 | e)) & 0xFFFF;
    memory[cell] = c;
    memory[(cell+0x200) & 0xFFFF] = c;
    var to = (0x5B00+((d << 8) | e)) & 0xFFFF;
    // ADD A,A is of eight bits
    var from = (this.word(RoomRenderer.FONT)+((a << 1) & 0xFF)*4) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      memory[to] = memory[(from+line) & 0xFFFF];
      // LDI moves DE on, then E alone gets `$1F` more
      to = (to+1) & 0xFFFF;
      to = (to & 0xFF00) | ((to+0x1F) & 0xFF);
    }
  } // charE13A

  /**
   * ★ `$A85D`: the address a line below in the ZX Spectrum's bitmap.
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
    var target = this.word(RoomRenderer.VECTOR+1);
    if (target === RoomRenderer.CHAR_BUFFER) {
      this.charE13A(a, r.d, r.e, r.c);
    } else if (target === RoomRenderer.CHAR_SCREEN) {
      this.charA795(a, r.d, r.e, r.c);
    } else if (target === RoomRenderer.CHAR_DOUBLE) {
      r.e = this.charA7F1(a, r.d, r.e, r.c);
    } else {
      throw new Error('RoomRenderer: the vector $6C00 points at $'+target.toString(16));
    }
  } // char6C00

  /**
   * ★ `$6C03`: the word of the table `$D23C` the byte at HL chooses.
   */
  word6C03(hl) {
    return this.word(RoomRenderer.WORDS+this.memory[hl & 0xFFFF]*2);
  } // word6C03

  /**
   * ★ `$A4E9`: prints a stream from the cell D, E on, each character
   * through the vector `$6C00`. The codes are described at
   * ScreenComposer.printA4E9 (the same routine, converted there for the
   * screens outside the game).
   * @param {number} hl - The stream.
   * @param {number} d - The row.
   * @param {number} e - The column.
   * @param {number} c - The attribute on entry.
   * @returns {Object} The registers as the routine leaves them: {hl, d, e, c}.
   */
  printA4E9(hl, d, e, c) {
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
        this.char6C00(r, a);
        r.e = (r.e+1) & 0xFF;
      } else if (a >= 0xFE) {
        break;
      } else if (a < 0x9E) {
        r.e = (r.e+a-0x7D) & 0xFF;
        r.d = (r.d+next()) & 0xFF;
      } else if (a == 0xFB) {
        memory[RoomRenderer.FONT] = next();
        memory[RoomRenderer.FONT+1] = next();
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
        var set = this.word(RoomRenderer.FONT);
        this.setWord(RoomRenderer.FONT, RoomRenderer.SET_F2);
        this.char6C00(r, 0);
        r.e = (r.e+1) & 0xFF;
        this.setWord(RoomRenderer.FONT, set);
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
   */
  printA612(hl, d, e, c) {
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_DOUBLE);
    var result = this.printA4E9(hl, d, e, c);
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
    result.hl = RoomRenderer.CHAR_SCREEN;
    return result;
  } // printA612

  /** prints a stream and keeps the attribute it leaves in `this.c` */
  print(hl, d, e, c) {
    this.c = this.printA4E9(hl, d, e, c).c;
  } // print

  /**
   * ★ `$D4B1`: skips A strings ended by `$FF` (CPIR).
   * @returns {number} The address of the string A.
   */
  skipD4B1(hl, a) {
    var memory = this.memory;
    for (; a > 0; a--) {
      while (memory[hl] != 0xFF) {
        hl = (hl+1) & 0xFFFF;
      }
      hl = (hl+1) & 0xFFFF;
    }
    return hl;
  } // skipD4B1

  // --------------------------------------------------------------- sprites

  /**
   * ★ `$E170`: a sprite more in the list of what `$E17E` puts back.
   * @returns {number} IY: where the sprite saves what is under it.
   */
  listE170() {
    this.memory[0xF6C7] = (this.memory[0xF6C7]+1) & 0xFF;
    return this.word(0xB94F);
  } // listE170

  /**
   * ★ `$E17E`: puts back what the sprites drawn into the buffer covered,
   * the last one first, and empties the list. An entry ends with the
   * address of the sprite's last line and its kind: 1 is 32 lines of four
   * bytes, 0 is 16 lines of three.
   */
  eraseE17E() {
    var memory = this.memory;
    var count = memory[0xF6C7];
    if (count === 0) {
      return;
    }
    var from = (this.word(0xB94F)-1) & 0xFFFF;
    for (; count > 0; count--) {
      var kind = memory[from];
      var to = this.word(from-2);
      from = (from-3) & 0xFFFF;
      var lines = kind !== 0 ? 0x20 : 0x10;
      var bytes = kind !== 0 ? 4 : 3;
      for (var line = 0; line < lines; line++) {
        for (var i = 0; i < bytes; i++) {
          memory[to] = memory[from];
          from = (from-1) & 0xFFFF;
          to = (to+1) & 0xFFFF;
        }
        // BC = `$FFDC` / `$FFDD`: a line up
        to = (to-0x20-bytes) & 0xFFFF;
      }
    }
    memory[0xF6C7] = 0;
    this.setWord(0xB94F, 0xFB00);
  } // eraseE17E

  /** the end of a sprite routine: the entry of the list `$E17E` reads */
  listEnd(iy, hl, kind) {
    var memory = this.memory;
    memory[iy] = hl & 0xFF;
    memory[(iy+1) & 0xFFFF] = hl >> 8;
    memory[(iy+2) & 0xFFFF] = kind;
    this.setWord(0xB94F, iy+3);
  } // listEnd

  /**
   * ★ `$A624`: a sprite 16 x 16 of the set `($E409)` XORed **into the
   * screen** at the point `($F6F7)`, the line `($F6F8)` — the panel's.
   * The third byte of a line is left alone when the sprite stands on a
   * byte's edge.
   * @param {number} a - The sprite.
   */
  spriteA624(a) {
    var memory = this.memory;
    var sp = (this.word(RoomRenderer.SPRITES)+((a & 0xFF) << 5)) & 0xFFFF;
    var x = memory[0xF6F7];
    memory[0xA664] = (x & 0x07)+1;
    memory[0xA65F] = (x & 0xF8) >> 3;
    var rows = (this.word(0xF6F8)*2+RoomRenderer.ROWS) & 0xFFFF;
    for (var line = 0; line < 0x10; line++) {
      var hl = (this.word(rows)+2+this.word(0xA65F)) & 0xFFFF;
      rows = (rows+2) & 0xFFFF;
      this.setWord(0xF6B1, rows);
      var e = memory[sp];
      var d = memory[(sp+1) & 0xFFFF];
      sp = (sp+2) & 0xFFFF;
      var b = (memory[0xA664]-1) & 0xFF;
      if (b !== 0) {
        var right = 0;
        for (; b > 0; b--) {
          right = (right >> 1) | ((d & 1) << 7);
          d = (d >> 1) | ((e & 1) << 7);
          e >>= 1;
        }
        memory[hl] ^= right;
      }
      hl = (hl-1) & 0xFFFF;
      memory[hl] ^= d;
      hl = (hl-1) & 0xFFFF;
      memory[hl] ^= e;
    }
  } // spriteA624

  /**
   * ★ `$E1D3`: a sprite 16 x 16 of the set `($E409)`, 32 bytes, ORed into
   * the buffer at `($F6F7)`, `($F6F8)`.
   * @param {number} a - The sprite.
   */
  spriteE1D3(a) {
    var memory = this.memory;
    var iy = this.listE170();
    var sp = (this.word(RoomRenderer.SPRITES)+((a & 0xFF) << 5)) & 0xFFFF;
    var x = memory[0xF6F7];
    memory[0xE20E] = (x & 0x07)+1;
    var hl = (((this.word(0xF6F8) << 5) & 0xFFFF)+(0x5B00 | (((x & 0xF8) >> 3)+2))) & 0xFFFF;
    for (var line = 0; line < 0x10; line++) {
      var e = memory[sp];
      var d = memory[(sp+1) & 0xFFFF];
      sp = (sp+2) & 0xFFFF;
      var right = 0;
      for (var b = (memory[0xE20E]-1) & 0xFF; b > 0; b--) {
        right = (right >> 1) | ((d & 1) << 7);
        d = (d >> 1) | ((e & 1) << 7);
        e >>= 1;
      }
      memory[iy] = memory[hl];
      iy = (iy+1) & 0xFFFF;
      memory[hl] |= right;
      hl = (hl-1) & 0xFFFF;
      memory[iy] = memory[hl];
      iy = (iy+1) & 0xFFFF;
      memory[hl] |= d;
      hl = (hl-1) & 0xFFFF;
      memory[iy] = memory[hl];
      iy = (iy+1) & 0xFFFF;
      memory[hl] |= e;
      hl = (hl+0x22) & 0xFFFF;
    }
    this.listEnd(iy, (hl-0x22) & 0xFFFF, 0);
  } // spriteE1D3

  /**
   * ★ `$E269`: Wally — the phase `($F6B6)` of the table `$E71C` at his
   * place `($F6AB)`, which the routine copies to `($F6B4)`.
   */
  wallyE269() {
    this.setWord(0xF6B4, this.word(0xF6AB));
    this.maskedE27E(0xE71C, this.memory[0xF6B6]);
  } // wallyE269

  /**
   * ★ `$E25B`: a sprite with a mask of the set `($E409)` at `($F6B4)`,
   * `($F6B5)`.
   * @param {number} a - The sprite.
   */
  spriteE25B(a) {
    this.maskedE27E(this.word(RoomRenderer.SPRITES), a);
  } // spriteE25B

  /**
   * ★ `$E27E`: a sprite 24 x 32 with a mask into the buffer — 192 bytes:
   * a line is three bytes of the mask and three of the picture. Four bytes
   * of the buffer a line are saved and masked; the mask is shifted in with
   * ones.
   * @param {number} ix - The set.
   * @param {number} a - The sprite.
   */
  maskedE27E(ix, a) {
    var memory = this.memory;
    var iy = this.listE170();
    ix = (ix+(a & 0xFF)*192) & 0xFFFF;
    var x = memory[0xF6B4];
    memory[0xE2C2] = (x & 0x07)+1;
    memory[0xE302] = (x & 0x07)+1;
    memory[0xF6BA] = 0x20;
    var hl = ((memory[0xF6B5] << 5)+(0x5B00 | (((x & 0xF8) >> 3)+3))) & 0xFFFF;
    var e, d, c, b, right, carry, out;
    var left = function() { hl = (hl & 0xFF00) | ((hl-1) & 0xFF); };
    do {
      e = memory[ix];
      d = memory[(ix+1) & 0xFFFF];
      c = memory[(ix+2) & 0xFFFF];
      right = 0xFF;
      b = (memory[0xE2C2]-1) & 0xFF;
      if (b !== 0) {
        // SCF, then RR E / RR D / RR C / RRA: the carry out of A comes back
        carry = 1;
        for (; b > 0; b--) {
          out = e & 1; e = (e >> 1) | (carry << 7); carry = out;
          out = d & 1; d = (d >> 1) | (carry << 7); carry = out;
          out = c & 1; c = (c >> 1) | (carry << 7); carry = out;
          out = right & 1; right = (right >> 1) | (carry << 7); carry = out;
        }
      }
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= right;
      left();
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= c;
      left();
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= d;
      left();
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= e;
      hl = (hl & 0xFF00) | ((hl+3) & 0xFF);
      e = memory[(ix+3) & 0xFFFF];
      d = memory[(ix+4) & 0xFFFF];
      c = memory[(ix+5) & 0xFFFF];
      b = (memory[0xE302]-1) & 0xFF;
      if (b !== 0) {
        right = 0;
        for (; b > 0; b--) {
          right = (right >> 1) | ((c & 1) << 7);
          c = (c >> 1) | ((d & 1) << 7);
          d = (d >> 1) | ((e & 1) << 7);
          e >>= 1;
        }
        memory[hl] |= right;
      }
      left();
      memory[hl] |= c;
      left();
      memory[hl] |= d;
      left();
      memory[hl] |= e;
      ix = (ix+6) & 0xFFFF;
      hl = (hl+0x23) & 0xFFFF;
      memory[0xF6BA] = (memory[0xF6BA]-1) & 0xFF;
    } while (memory[0xF6BA] !== 0);
    this.listEnd(iy, (hl-0x23) & 0xFFFF, 1);
  } // maskedE27E

  /**
   * ★ `$E34E`: a sprite 24 x 32 of the set `($E409)`, 96 bytes, ORed into
   * the buffer at `($F6B4)`, `($F6B5)`.
   * @param {number} a - The sprite.
   */
  spriteE34E(a) {
    var memory = this.memory;
    var iy = this.listE170();
    var ix = (this.word(RoomRenderer.SPRITES)+(a & 0xFF)*96) & 0xFFFF;
    var x = memory[0xF6B4];
    memory[0xE39F] = (x & 0x07)+1;
    var hl = ((memory[0xF6B5] << 5)+(0x5B00 | (((x & 0xF8) >> 3)+3))) & 0xFFFF;
    var left = function() { hl = (hl & 0xFF00) | ((hl-1) & 0xFF); };
    var lines = 0x20;
    do {
      memory[0xF6BA] = lines;
      var e = memory[ix];
      var d = memory[(ix+1) & 0xFFFF];
      var c = memory[(ix+2) & 0xFFFF];
      var right = 0;
      for (var b = (memory[0xE39F]-1) & 0xFF; b > 0; b--) {
        right = (right >> 1) | ((c & 1) << 7);
        c = (c >> 1) | ((d & 1) << 7);
        d = (d >> 1) | ((e & 1) << 7);
        e >>= 1;
      }
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] |= right;
      left();
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] |= c;
      left();
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] |= d;
      left();
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] |= e;
      ix = (ix+3) & 0xFFFF;
      hl = (hl+0x23) & 0xFFFF;
      lines = (memory[0xF6BA]-1) & 0xFF;
    } while (lines !== 0);
    this.listEnd(iy, (hl-0x23) & 0xFFFF, 1);
  } // spriteE34E

  /**
   * ★ `$E3FD`: a sprite 16 x 16 with a mask of the set `($E409)`, 64
   * bytes — a line is a word of the mask and a word of the picture — into
   * the buffer at `($F6F7)`, `($F6F8)`. The objects.
   * @param {number} a - The sprite.
   */
  spriteE3FD(a) {
    var memory = this.memory;
    var iy = this.listE170();
    var sp = (this.word(RoomRenderer.SPRITES)+((a & 0xFF) << 6)) & 0xFFFF;
    var x = memory[0xF6F7];
    memory[0xE440] = (x & 0x07)+1;
    memory[0xE46C] = (x & 0x07)+1;
    var hl = ((memory[0xF6F8] << 5)+(0x5B00 | (((x & 0xF8) >> 3)+2))) & 0xFFFF;
    var e, d, b, right, carry, out;
    for (var line = 0; line < 0x10; line++) {
      e = memory[sp];
      d = memory[(sp+1) & 0xFFFF];
      sp = (sp+2) & 0xFFFF;
      right = 0xFF;
      b = (memory[0xE440]-1) & 0xFF;
      if (b !== 0) {
        carry = 1;
        for (; b > 0; b--) {
          out = e & 1; e = (e >> 1) | (carry << 7); carry = out;
          out = d & 1; d = (d >> 1) | (carry << 7); carry = out;
          out = right & 1; right = (right >> 1) | (carry << 7); carry = out;
        }
      }
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= right;
      hl = (hl-1) & 0xFFFF;
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= d;
      hl = (hl-1) & 0xFFFF;
      memory[iy] = memory[hl]; iy = (iy+1) & 0xFFFF;
      memory[hl] &= e;
      hl = (hl+2) & 0xFFFF;
      e = memory[sp];
      d = memory[(sp+1) & 0xFFFF];
      sp = (sp+2) & 0xFFFF;
      b = (memory[0xE46C]-1) & 0xFF;
      if (b !== 0) {
        right = 0;
        for (; b > 0; b--) {
          right = (right >> 1) | ((d & 1) << 7);
          d = (d >> 1) | ((e & 1) << 7);
          e >>= 1;
        }
        memory[hl] |= right;
      }
      hl = (hl-1) & 0xFFFF;
      memory[hl] |= d;
      hl = (hl-1) & 0xFFFF;
      memory[hl] |= e;
      hl = (hl+0x22) & 0xFFFF;
    }
    this.listEnd(iy, (hl-0x22) & 0xFFFF, 0);
  } // spriteE3FD

  /**
   * ★ `$E0FE`: turns Wally the other way — every line of the table
   * `$E71C` (`$0D80` bytes in threes) mirrored through the table of
   * mirrored bytes `$6B00`; the flag `$B932` and the direction `$F6B0`
   * turned with it.
   * @param {number} a - A on entry: the callers give `($B932)`.
   */
  mirrorE0FE(a) {
    var memory = this.memory;
    memory[0xB932] = (a ^ 0x01) & 0xFF;
    var direction = memory[0xF6B0];
    if (direction !== 0) {
      memory[0xF6B0] = direction == 0xFF ? 0x01 : 0xFF;
    }
    for (var de = 0xE71C; de < 0xE71C+0x0D80; de += 3) {
      var first = memory[de];
      memory[de+1] = memory[0x6B00 | memory[de+1]];
      memory[de] = memory[0x6B00 | memory[de+2]];
      memory[de+2] = memory[0x6B00 | first];
    }
  } // mirrorE0FE

  /**
   * ★ `$A451`: the colours of the object A (four bytes of the table
   * `$9C6D`: two cells and two cells) into the attributes of the page
   * `($A46E)` at `($F6F7)`, `($F6F8)`. `$FF` leaves a cell alone; the
   * paper stays the cell's own, and an ink that equals it becomes black.
   * @param {number} a - The object.
   */
  colourA451(a) {
    var memory = this.memory;
    var hl = ((memory[0xF6F8]+0x08) & 0xF8) << 2;
    hl = (hl+((memory[0xA46E] << 8) | (memory[0xF6F7] >> 3))) & 0xFFFF;
    var from = (0x9C6D+((a << 2) & 0xFF)) & 0xFFFF;
    var cells = [(hl-0x20) & 0xFFFF, (hl-0x1F) & 0xFFFF, hl, (hl+1) & 0xFFFF];
    for (var i = 0; i < 4; i++) {
      var value = memory[(from+i) & 0xFFFF];
      if (value != 0xFF) {
        var c = (memory[cells[i]] & 0x38) | value;
        memory[cells[i]] = ((c & 0x07) << 3) == (c & 0x38) ? c & 0xF8 : c;
      }
    }
  } // colourA451

  /**
   * ★ `$E500`: the picture of the object A without its mask (the set
   * `$9CBD`) to `$FF3E`, where `$A624` takes it for the panel.
   * @param {number} a - The object.
   */
  pictureE500(a) {
    var memory = this.memory;
    var hl = (0x9CBF+((a & 0xFF) << 6)) & 0xFFFF;
    for (var line = 0; line < 0x10; line++) {
      memory[0xFF3E+line*2] = memory[hl];
      memory[0xFF3F+line*2] = memory[(hl+1) & 0xFFFF];
      hl = (hl+4) & 0xFFFF;
    }
  } // pictureE500

  // ------------------------------------------------------------- the start

  /**
   * ★ `$C579`: the start of a game. The 20 objects out of `$E526` (three
   * bytes: the point, the line, the room with bit 7 as a flag) into the
   * table `$FF7E` (four bytes: the point, the line, the room, the number
   * with the flag), the variables `$F6A6`-`$F6FB` nought, Wally turned
   * back when the last game left him mirrored, three lives, nothing
   * carried, room 0.
   */
  startC579() {
    var memory = this.memory;
    var hl = 0xE526, de = 0xFF7E;
    for (var object = 0; object < 0x14; object++) {
      memory[de] = memory[hl];
      memory[de+1] = memory[hl+1];
      memory[de+2] = memory[hl+2] & 0x7F;
      memory[de+3] = object | (memory[hl+2] & 0x80);
      hl += 3;
      de += 4;
    }
    memory.fill(0x00, 0xF6A6, 0xF6A6+0x56);
    this.setWord(0xC294, 0x5032);
    this.setWord(0xC292, 0xAA90);
    this.setWord(0xB94F, 0xFB00);
    if (memory[0xB932] !== 0) {
      this.mirrorE0FE(memory[0xB932]);
    }
    memory[0xB933] = 0x03;
    this.setWord(0x9C9F, 0x0747);
    this.setWord(0xB934, 0xFFFF);
    memory[0xF6CD] = 0x00;
    this.setWord(0xB93A, 0xFB00);
    this.setWord(0xB93F, 0xE702);
    memory[0xF6D7] = 0x00;
    this.setWord(0xB947, 0x20AF);
    this.setWord(0xB949, 0xDF0B);
    this.setWord(0xB951, 0xDF0B);
    memory[0xB953] = 0x80;
    this.firstPhaseBD08();
    this.setWord(0xF4CE, 0xF518);
    this.c = 0;
  } // startC579

  /**
   * ★ `$BD08`: Wally's first phase back out of its copy at `$F3DC`.
   */
  firstPhaseBD08() {
    this.memory.copyWithin(0xE71C, 0xF3DC, 0xF3DC+0xC0);
  } // firstPhaseBD08

  /**
   * ★ `$BCCF`: a new game — the border black, the screen cleared, the
   * start, Wally at `$58B8`, the panel and the first room.
   */
  gameBCCF() {
    this.clearA4C9();
    this.startC579();
    this.setWord(0xF6AB, 0x58B8);
    this.panelC2F9();
    this.roomD53F();
  } // gameBCCF

  // ------------------------------------------------------------- the panel

  /**
   * ★ `$C2F9`: the panel — its frame and its texts (two streams), the two
   * figures on the right (two sprites each, one under the other), the four
   * faces of the lives, the window of the running text, the water and the
   * carried objects.
   */
  panelC2F9() {
    var memory = this.memory;
    this.print(0x7093, 0x16, 0x00, this.c);
    this.print(0x70AA, 0x10, 0x00, this.c);
    this.setWord(RoomRenderer.SPRITES, 0xB7D0);
    var hl = 0xC2F3;
    var c = this.c;
    for (var figure = 0; figure < 2; figure++) {
      memory[0xF6F7] = memory[hl];
      memory[0xF6F8] = memory[hl+1];
      c = (memory[hl+1]+0x10) & 0xFF;
      var sprite = memory[hl+2];
      hl += 3;
      this.spriteA624(sprite);
      memory[0xF6F8] = c;
      this.spriteA624((sprite+1) & 0xFF);
    }
    this.setWord(RoomRenderer.SPRITES, 0xB790);
    hl = 0xC35F;
    for (var life = 0; life < 4; life++) {
      memory[0xF6F7] = memory[hl];
      memory[0xF6F8] = memory[hl+1];
      hl += 2;
      this.spriteA624(0x01);
    }
    this.print(0xC26A, 0x11, 0x13, c);
    this.waterC2C4();
    this.pocketsD436();
  } // panelC2F9

  /**
   * ★ `$C2C4`: the water in the panel's window — 16 lines of eight bytes
   * out of `$AA90`, every other line of the screen from `$5032` down,
   * masked `$55` and `$AA` in turn.
   */
  waterC2C4() {
    var memory = this.memory;
    var hl = 0xAA90, de = 0x5032;
    for (var line = 0; line < 0x10; line++) {
      var mask = line & 1 ? 0xAA : 0x55;
      for (var i = 0; i < 8; i++) {
        memory[(de+i) & 0xFFFF] = memory[(hl+i) & 0xFFFF] & mask;
      }
      hl = (hl+0x10) & 0xFFFF;
      de = this.downA85D(this.downA85D(de));
    }
    this.c = 0xAA;
  } // waterC2C4

  /**
   * ★ `$D42D`: the carried objects again when the flag `$F6E1` asks.
   */
  pocketsD42D() {
    if (this.memory[0xF6E1] === 0) {
      return;
    }
    this.memory[0xF6E1] = 0x00;
    this.pocketsD436();
  } // pocketsD42D

  /**
   * ★ `$D436`: the two carried objects `($B934)`, `($B935)` in the panel —
   * the two lines cleared (`$D407`), the names out of `$E562` (`NOTHING.`
   * for `$FF`) and the pictures, coloured in the screen's attributes.
   */
  pocketsD436() {
    var memory = this.memory;
    memory[0xA46E] = 0x58;
    this.print(0xD407, 0x11, 0x00, this.c);
    var first = memory[0xB934] == 0xFF ? 0xD423 : this.skipD4B1(0xE562, memory[0xB934]);
    var second = memory[0xB935] == 0xFF ? 0xD41F : this.skipD4B1(0xE562, memory[0xB935]);
    this.print(first, 0x11, 0x03, 0x44);
    this.print(second, 0x13, 0x03, 0x45);
    this.setWord(RoomRenderer.SPRITES, 0xFF3E);
    this.setWord(0xF6F7, 0x8800);
    var a = memory[0xB934];
    if (a != 0xFF) {
      this.colourA451(a);
      this.pictureE500(a);
      this.spriteA624(0x00);
    }
    a = memory[0xB935];
    if (a != 0xFF) {
      this.setWord(0xF6F7, 0x9800);
      this.colourA451(a);
      this.pictureE500(a);
      this.spriteA624(0x00);
    }
    memory[0xA46E] = 0xF9;
  } // pocketsD436

  // -------------------------------------------------------------- the room

  /**
   * ★ `$D53F`: builds the room `($F6CD)` in the buffer and wipes it onto
   * the screen. The buffer nought, both buffers of the attributes the
   * room's colour (`$D170`), then the room's list (`$C977`; rooms 9-11
   * have the list 8, room 21 the list 2): threes of column, row and piece
   * — the piece's stream (`$7C87`) is printed into the buffer with twice
   * its number as the attribute on entry. `$FE n v` in a list: what
   * follows is built only while the byte the word n of `$D23C` points at
   * equals v; the next `$FE` asks again.
   */
  roomD53F() {
    var memory = this.memory;
    this.eraseE17E();
    memory.fill(0x00, 0x5B00, 0x6B00);
    var room = memory[0xF6CD];
    var colour = memory[(0xD170+room) & 0xFFFF];
    memory.fill(colour, 0xF700, 0xF900);
    memory.fill(colour, 0xF900, 0xFB00);
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_BUFFER);
    var a = room;
    if (a >= 0x09) {
      if (a < 0x0C) {
        a = 0x08;
      }
      if (a == 0x15) {
        a = 0x02;
      }
    }
    var hl = this.skipD4B1(0xC977, a);
    list:
    for (;;) {
      a = memory[hl];
      if (a == 0xFF) {
        break;
      }
      if (a == 0xFE) {
        hl = (hl+1) & 0xFFFF;
        for (;;) {
          var flag = memory[this.word6C03(hl)];
          hl = (hl+1) & 0xFFFF;
          var value = memory[hl];
          hl = (hl+1) & 0xFFFF;
          if (flag == value) {
            continue list;
          }
          do {
            a = memory[hl];
            hl = (hl+1) & 0xFFFF;
            if (a == 0xFF) {
              break list;
            }
          } while (a != 0xFE);
        }
      }
      var e = a;
      var d = memory[(hl+1) & 0xFFFF];
      var piece = memory[(hl+2) & 0xFFFF];
      hl = (hl+3) & 0xFFFF;
      this.print(this.word(0x7C87+piece*2), d, e, (piece << 1) & 0xFF);
    }
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
    this.routineCE73();
    this.routineCE83();
    if (this.onBuilt) {
      this.onBuilt();
    }
    this.wipeD4BE();
    this.eraseE17E();
  } // roomD53F

  /** calls a room's routine when it is converted; `$D196` is a RET */
  routine(address) {
    if (this.routines[address]) {
      this.routines[address].call(this);
    }
  } // routine

  /**
   * ★ `$CE73`: the room's routine of the table `$E6D8` — before Wally.
   */
  routineCE73() {
    this.routine(this.word(0xE6D8+this.memory[0xF6CD]*2));
  } // routineCE73

  /**
   * ★ `$CE83`: the room's routine of the table `$E69A` — after Wally; the
   * characters it prints go into the buffer.
   */
  routineCE83() {
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_BUFFER);
    var address = this.word(0xE69A+this.memory[0xF6CD]*2);
    this.setWord(0xCE9C, address);
    this.routine(address);
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
  } // routineCE83

  /**
   * ★ `$D4BE`: the wipe — the attributes of the room onto the screen at
   * once (not in room 21), then the buffer in four steps: every step lets
   * two more points of each byte through (`$44`, `$22`, `$11`, `$88`).
   */
  wipeD4BE() {
    var memory = this.memory;
    if (memory[0xF6CD] != 0x15) {
      this.copyA68A(0xF700, 0x5800, 0x0200);
    }
    var d = 0xBB, e = 0x44;
    for (var step = 0; step < 4; step++) {
      var hl = 0x5B00;
      for (var line = 0; line < 0x80; line++) {
        var to = this.word(RoomRenderer.ROWS+line*2);
        for (var i = 0; i < 0x20; i++) {
          memory[to] = (memory[to] & d) | (memory[hl] & e);
          to = (to+1) & 0xFFFF;
          hl++;
        }
      }
      d = ((d << 3) | (d >> 5)) & 0xFF;
      e = ~d & 0xFF;
      if (this.onWipeStep) {
        this.onWipeStep(step);
      }
    }
  } // wipeD4BE

  // -------------------------------------------------------------- the pass

  /**
   * ★ `$D52F`: the attributes of the room's background `$F700` into the
   * working ones `$F900`.
   */
  attributesD52F() {
    this.copyA68A(0xF700, 0xF900, 0x0200);
  } // attributesD52F

  /**
   * ★ `$D50F`: the buffer onto the screen — 128 lines of 32 bytes by the
   * table `$A2BD` — and the working attributes `$F900` to `$5800`.
   */
  showD50F() {
    var memory = this.memory;
    for (var line = 0; line < 0x80; line++) {
      var to = this.word(RoomRenderer.ROWS+line*2);
      for (var i = 0; i < 0x20; i++) {
        memory[(to+i) & 0xFFFF] = memory[0x5B00+line*0x20+i];
      }
    }
    this.copyA68A(0xF900, 0x5800, 0x0200);
  } // showD50F

  /**
   * ★ `$E4A9`: the objects lying in the room that are behind Wally — the
   * count of the objects in the room `$F6F5` nought first.
   */
  objectsE4A9() {
    this.memory[0xF6F5] = 0x00;
    this.objectsE4B2(0);
  } // objectsE4A9

  /**
   * ★ `$E4B0`: the objects lying in the room that are in front of Wally.
   */
  objectsE4B0() {
    this.objectsE4B2(1);
  } // objectsE4B0

  /**
   * ★ `$E4B2`: the objects of the table `$FF7E` whose room is this one.
   * An object on a line below `$68` belongs to the layer 0, the others to
   * the layer 1.
   * @param {number} c - The layer.
   */
  objectsE4B2(c) {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0x9CBD);
    var room = memory[0xF6CD];
    for (var hl = 0xFF80; hl < 0xFF80+0x14*4; hl += 4) {
      if (memory[hl] == room) {
        this.objectE4CB(hl, c);
      }
    }
  } // objectsE4B2

  /**
   * ★ `$E4CB`: an object drawn into the buffer and coloured.
   * @param {number} hl - The object's entry, at its room.
   * @param {number} c - The layer.
   */
  objectE4CB(hl, c) {
    var memory = this.memory;
    var y = memory[hl-1];
    if (y >= 0x68 ? c === 0 : c !== 0) {
      return;
    }
    memory[0xF6F8] = y;
    memory[0xF6F7] = memory[hl-2];
    var a = memory[hl+1] & 0x7F;
    this.spriteE3FD(a);
    this.colourA451(a);
    memory[0xF6F5] = (memory[0xF6F5]+1) & 0xFF;
  } // objectE4CB

  /**
   * ★ `$C217`: Wally's own colour — the ink `$46` (bright yellow) into the
   * working attributes of his cells, the paper kept; not when the flag
   * `$F6CF` (the original's key 3) or `$F6D9` is set.
   */
  wallyColourC217() {
    var memory = this.memory;
    if (memory[0xF6CF] !== 0 || memory[0xF6D9] !== 0) {
      return;
    }
    this.colourC224(this.word(0xF6AB));
  } // wallyColourC217

  /**
   * ★ `$C224`: the ink `$46` into the cells of a figure 24 x 32 at HL
   * (the point, the line): three columns and four rows, one more of each
   * when the figure does not stand on a cell's edge.
   */
  colourC224(place) {
    var memory = this.memory;
    this.setWord(0xF6F7, place);
    var y = memory[0xF6F8];
    var x = memory[0xF6F7];
    var rows = y & 0x07 ? 5 : 4;
    var cols = x & 0x07 ? 4 : 3;
    memory[0xC25B] = cols;
    var hl = (((y & 0xF8) << 2)+(0xF900 | (x >> 3))) & 0xFFFF;
    for (; rows > 0; rows--) {
      var cell = hl;
      for (var i = 0; i < cols; i++) {
        memory[cell] = (memory[cell] & 0x78) | 0x46;
        cell = (cell & 0xFF00) | ((cell+1) & 0xFF);
      }
      hl = (hl+0x20) & 0xFFFF;
    }
  } // colourC224

  /**
   * What of a pass of the main loop `$BBBA` puts the picture together, in
   * the original's order: `$D52F`, `$E4A9`, the room's routine `$CE73`,
   * Wally `$E269` and his colour `$C217`, `$E4B0`, the room's routine
   * `$CE83`, the buffer onto the screen `$D50F` and the sprites out of the
   * buffer again `$E17E`. ? The rest of the loop — the scripts, the
   * movement, the rules — is M3 and M4.
   */
  scene() {
    this.attributesD52F();
    this.objectsE4A9();
    this.routineCE73();
    this.wallyE269();
    this.wallyColourC217();
    this.objectsE4B0();
    this.routineCE83();
    this.showD50F();
    this.eraseE17E();
  } // scene

} // RoomRenderer

/** ★ `LD HL,$3C00`: the ROM's font less its 32 codes that are no characters */
RoomRenderer.ROM_FONT = 0x3C00;
/** ★ `JP nn`, the vector of the character routine, and its three targets */
RoomRenderer.VECTOR = 0x6C00;
RoomRenderer.CHAR_SCREEN = 0xA795;
RoomRenderer.CHAR_DOUBLE = 0xA7F1;
RoomRenderer.CHAR_BUFFER = 0xE13A;
/** ★ the table of the addresses of the screen's 192 lines */
RoomRenderer.ROWS = 0xA2BD;
/** ★ the operand of `LD BC,nn` at `$E15C`: the character set in force */
RoomRenderer.FONT = 0xE15D;
/** ★ `LD HL,$8335` at `$A533`: the set of the code `$F2` */
RoomRenderer.SET_F2 = 0x8335;
/** ★ `LD HL,$D23C` at `$6C0A`: the table of words of `$6C03` */
RoomRenderer.WORDS = 0xD23C;
/** ★ the operand of `LD DE,nn` at `$E408`: the set of sprites in force */
RoomRenderer.SPRITES = 0xE409;

/**
 * Where the keys of the data files lie in the original's memory. The data
 * (data/zx/*.json) carry keys only; the tools that write them hold every
 * key against this table (svision/tools/retro/datakeys.py).
 */
RoomRenderer.MEMORY = {
  // data/zx/sprites.json (tools/dumpsprites.py)
  mirroredBytes: 0x6B00,
  objectColours: 0x9C6D,
  objectSprites: 0x9CBD,
  screenRows: 0xA2BD,
  attributePage: 0xA46E,
  spriteColumnLow: 0xA65F,
  spriteColumnHigh: 0xA660,
  spriteShift: 0xA664,
  panelSprites: 0xB790,
  spriteSetLow: 0xE409,
  spriteSetHigh: 0xE40A,
  wallySprites: 0xE71C,
  // data/zx/panel.json (tools/dumppanel.py)
  panelStreams1: 0x7093,
  panelStreams2: 0x7EFD,
  panelStreams3: 0x7F55,
  panelLevel: 0xAA90,
  scrollWindowStream: 0xC26A,
  panelFigures: 0xC2F3,
  lifeFaces: 0xC35F,
  wordTable: 0xD23C,
  nameEraseStream: 0xD407,
  nothingText: 0xD41F,
  objectNames: 0xE562,
  // data/zx/rooms.json (tools/dumprooms.py)
  charRoutineLow: 0x6C01,
  charRoutineHigh: 0x6C02,
  roomStreams1: 0x6C5C,
  roomStreams2: 0x6EC7,
  roomStreams3: 0x6F08,
  roomStreams4: 0x70F6,
  roomStreams5: 0x723A,
  roomStreams6: 0x7659,
  roomStreams7: 0x7A13,
  roomStreams8: 0x7B90,
  roomPieces: 0x7C87,
  roomStreams9: 0x7DA5,
  roomStreams10: 0x7F2D,
  roomStreams11: 0x7F65,
  roomStreams12: 0x8B6D,
  roomStreams13: 0x8FF5,
  roomStreams14: 0x9035,
  roomStreams15: 0x93BD,
  roomStreams16: 0x9555,
  roomStreams17: 0x96BD,
  wallyMirrored: 0xB932,
  roomStreams18: 0xC08C,
  roomLists: 0xC977,
  roomColours: 0xD170,
  charsetLow: 0xE15D,
  charsetHigh: 0xE15E,
  objectPlaces: 0xE526,
  roomRoutinesAfter: 0xE69A,
  roomRoutinesBefore: 0xE6D8,
  // data/zx/game.json (tools/dumpgame.py)
  gameData1: 0x6C13,
  gameData2: 0x6ED3,
  gameData3: 0x764B,
  gameData4: 0x7B7B,
  gameData5: 0x8AED,
  gameData6: 0x9B15,
  scrollTextRows: 0xA41F,
  gameData7: 0xA6CB,
  gameData8: 0xA930,
  gameData9: 0xAB90,
  gameData10: 0xB850,
  gameVariables: 0xB930,
  gameData11: 0xBA4F,
  endTexts: 0xBB20,
  finaleText: 0xBC3D,
  roomFloors: 0xBD28,
  gameData12: 0xBE94,
  gameData13: 0xBEA2,
  gameData14: 0xC084,
  jumpSteps: 0xC46B,
  roomScripts: 0xC60C,
  room1Stream: 0xCF3A,
  room5Streams: 0xD1A0,
  room29Streams: 0xD21E,
  scrollTexts: 0xD2A7,
  roomPlatforms: 0xD7CC,
  room12Animals: 0xD8E9,
  shaftAnimals: 0xD92E,
  animalsAndPhases: 0xD9D3,
  room30FigurePhases: 0xDA74,
  room16Phases: 0xDAB7,
  room3AnimalPhases: 0xDAEB,
  room23Bounds: 0xDB9B,
  room18Animals: 0xDBD3,
  room13AnimalPlace: 0xDC1E,
  room24FallingThings: 0xDC3D,
  room1AnimalPhases: 0xDCC9,
  room26AnimalPhases: 0xDCFA,
  room17AnimalPhases: 0xDD7B,
  room17Sprite: 0xDDC8,
  room6AnimalPlace: 0xDDED,
  sharedAnimalPhases: 0xDE4B,
  wandererRooms: 0xDF08,
  room2Things: 0xE083,
  gameData15: 0xE716,
  gameData16: 0xF4CC,
  gameTune: 0xF518,
  // data/zx/sound.json (tools/dumpsound.py)
  romNoise: 0x0000,
  effectTable: 0xA70B,
};

if (typeof self !== 'undefined') { self.RoomRenderer = RoomRenderer; }
if (typeof module !== 'undefined' && module.exports) { module.exports = RoomRenderer; }
