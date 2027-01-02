// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) loaded before it
// begin code

/**
 * The original's game over the original's memory: the main loop `$BBBA` —
 * Wally, the scripts of the rooms, the pockets, the loss of a life.
 *
 * **The style is the original's code over its memory, its buffers and the
 * video memory included** (? a proposal, ZADANI chap. 10; CHECKLIST H1).
 * Every method is one routine of the original, named by its address; the
 * variables are the original's bytes at the original's addresses.
 *
 * **M3: the main loop without the rooms' own routines.** A pass is the 27
 * calls of `$BBBA` in the original's order:
 *
 * | `$BD96` | the loss of a life: the fall to the floor, the stars, the ghost |
 * | `$D52F` | the attributes of the background into the working ones |
 * | `$BEC5` | the script of the room: 4 conditions, 19 actions |
 * | `$E4A9` | the objects lying behind Wally |
 * | `$CE73` | the room's routine before Wally — gameRules.js, empty here |
 * | `$DF4B` | the arrow of the bow |
 * | `$C3E8` | Wally: the floor under him, walking, a jump, a fall |
 * | `$BCE4` | Wally sinking |
 * | `$D6EE` | climbing and swimming |
 * | `$E269`, `$C217` | Wally drawn and coloured |
 * | `$E4B0` | the objects lying in front of him |
 * | `$C0FF` | the pockets: an object taken, put down, exchanged |
 * | `$CE83` | the room's routine after Wally — gameRules.js, empty here |
 * | `$D50F`, `$E17E` | the buffer onto the screen, the sprites out of it |
 * | `$BE83` | CAPS SHIFT and SPACE: back to the menu |
 * | `$C39C` | the eyes of the figure in the panel |
 * | `$D3C8`, `$D284` | the running text |
 * | `$B9C9` | the sound of the steps |
 * | `$B97C`, `$F4D1` | key 5 and the tune |
 * | `$B959` | key 3: Wally's colour |
 * | `$D42D` | the names of the carried objects |
 * | `$BE79` | key 4, the pause — the remake's own pause panel instead |
 * | `$DF0D` | the wanderer going through his rooms |
 *
 * ★ The rooms' own routines (the tables `$E6D8` and `$E69A`: the animals,
 * the devices, the ladders and the water) are in gameRules.js (GameRules):
 * {@link RoomRenderer#routines} is where they come, and what is not there
 * is not called — which is the original with both tables pointing at the
 * empty routine `$D196`, what tools/matchphysics.mjs measures. They are
 * also what in the whole game takes a life (`$F6C6`), lets Wally climb
 * (`$F6D6`) and starts the running text (`$F6C5`).
 *
 * What the original does with the machine is handed out:
 *
 * - **the controls** — `controls` in the place of the keyboard (the
 *   joysticks' branches are not converted): left, right, up, jump, the two
 *   pockets, `colour` (key 3), `music` (key 5), `quit` (CAPS SHIFT and
 *   SPACE) and `cheat` (★ `$BC0D`: D, P and SYMBOL SHIFT held while a life
 *   is being lost turn the losing of lives off)
 * - **time** — `onShow()` is called when `$D50F` has put a picture on the
 *   screen, `onWipeStep()` after a step of a room's wipe; a blocking
 *   sequence calls them many times in one pass
 * - **sound** — `onSound(address, a)` where the original calls a sound
 *   routine: the effect `$A741` (a = its number), the pockets `$A8EE`, the
 *   puzzle solved `$A91E`, a note of the tune `$F49C` (a = the note).
 *   ★ M6: with `beeper` there (`{t, writes}`) the routines are converted
 *   too — every write of port `$FE` with the T state its `OUT` starts at,
 *   counted from the first instruction of the first routine, one routine
 *   after another (tools/matchsound.mjs holds each write and the length of
 *   each call against the original)
 * - **the ends** — `ended` is 'gameOver' (`$BB90`, the last life) or
 *   'menu' (`$BBA5`); the pass stops where the original jumps away
 *
 * tools/matchphysics.mjs holds every pass against the original run in a
 * simulator: every byte of the memory from `$4000` up, and the pictures
 * and the sounds in their order.
 */
class GameLogic extends RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    this.controls = GameLogic.newControls();
    this.onShow = null;
    this.onSound = null;
    // ★ M6: `{t, writes}` — the writes of port `$FE` the sound routines
    // make, `t, byte` each, and the T states they have taken so far; null
    // for a game that only says which sounds it calls
    this.beeper = null;
    // false, 'gameOver' or 'menu'
    this.ended = false;
    // ? Wally's cells the original has just made yellow, for the display
    // that shows him as a layer of his own (ZADANI chap. 10): the address
    // in the working attributes -> the attribute the cell had before
    this.yellow = new Map();
    // ? where Wally was drawn in this picture: {x, y, phase}, or null
    this.drawn = null;
    // ? the sprites of this picture in the order they were drawn, for the
    // display that shows them as layers of their own ({@link
    // GameLogic#spritesShown}): {x, y, width, lines, data} — the picture's
    // bytes, `width` a line — and `wally: true` where Wally was drawn
    this.layers = [];
    // ? the cells the objects and the wanderer coloured: the address in
    // the working attributes -> {before, written}
    this.tinted = new Map();
    // ? all the cells Wally made yellow, the ones taken from him as well
    this.wallyCells = new Set();
    // ? the cells a room's routine printed scenery into in this picture:
    // the address in the working attributes -> how many sprites had been
    // drawn by then — those are behind that scenery
    this.printed = new Map();
    // ? a room is being built (`$D53F`): its pictures have no layers
    this.building = false;
    // ? the running text a room's routine has asked for (`$D39D`, one
    // running or none) since the worker last looked, or null: the display
    // runs the text by itself (gameWorker.js)
    this.textAsked = null;
  } // constructor

  static newControls() {
    return {left: false, right: false, up: false, jump: false, pick1: false, pick2: false, stow: false,
            colour: false, music: false, quit: false, cheat: false};
  } // newControls

  /**
   * A sound routine of the original is called. ★ M6: with `beeper` there
   * the routine's writes of port `$FE` are added to it, each with its T
   * state, and the routine's length.
   */
  sound(address, a) {
    if (this.onSound) {
      this.onSound(address, a);
    }
    var run = this.beeper;
    if (!run) {
      return;
    }
    switch (address) {
      case 0xA741:
        this.effectA741(run, a);
        break;
      case 0xA8EE:
        this.pocketsA8EE(run);
        break;
      case 0xA91E:
        this.solvedA91E(run);
        break;
      case 0xA8FF:
        this.noiseA8FF(run);
        break;
    }
  } // sound

  /** the original jumps out of the main loop */
  exit(reason) {
    this.ended = reason;
    throw GameLogic.EXIT;
  } // exit

  // ------------------------------------------------------------- the start

  /**
   * ★ `$BCCF`: a new game — the screen cleared, the start `$C579`, Wally
   * at `$58B8`, the panel and the first room.
   * @param {Function} [placed] - Called when Wally is placed, before the
   *        panel and the room: the place a tool or a developer's parameter
   *        starts the game at.
   */
  gameBCCF(placed) {
    this.ended = false;
    this.clearA4C9();
    this.startC579();
    this.setWord(0xF6AB, 0x58B8);
    if (placed) {
      placed();
    }
    this.panelC2F9();
    this.roomD53F();
  } // gameBCCF

  // -------------------------------------------------------------- the pass

  /**
   * ★ `$BBBA`: one pass of the main loop. It stops early where the
   * original leaves the loop ({@link GameLogic#ended}).
   */
  passBBBA() {
    try {
      this.lifeBD96();
      this.attributesD52F();
      this.scriptBEC5();
      this.objectsE4A9();
      this.routineCE73();
      this.arrowDF4B();
      this.wallyC3E8();
      this.sinkBCE4();
      this.climbD6EE();
      this.wallyE269();
      this.wallyColourC217();
      this.objectsE4B0();
      this.pocketsC0FF();
      this.routineCE83();
      this.shownD50F();
      this.eraseE17E();
      this.quitBE83();
      this.eyesC39C();
      this.textD3C8();
      this.scrollD284();
      this.stepsB9C9();
      this.musicKeyB97C();
      this.musicF4D1();
      this.colourKeyB959();
      this.pocketsD42D();
      // `$BE79`, key 4: the pause is the remake's own
      this.wandererDF0D();
    } catch (error) {
      if (error !== GameLogic.EXIT) {
        throw error;
      }
    }
  } // passBBBA

  /** `$D50F` and the word that a picture is on the screen */
  shownD50F() {
    this.showD50F();
    if (this.onShow) {
      this.onShow();
    }
  } // shownD50F

  /**
   * ★ `$E269`: Wally. ? What was drawn is kept for the display.
   */
  wallyE269() {
    super.wallyE269();
    var memory = this.memory;
    var from = (0xE71C+memory[0xF6B6]*192) & 0xFFFF;
    // ★ the pictures are mirrored where they lie; `$B932` says which way
    this.drawn = {x: memory[0xF6AB], y: memory[0xF6AC], data: memory.slice(from, from+192),
                  phase: memory[0xF6B6], mirrored: memory[0xB932] === 0};
    this.layers.push({wally: true});
  } // wallyE269

  // ------------------------------------------------ the sprites' layers

  /**
   * ? A sprite drawn into the buffer is kept for the display: its place
   * and the bytes of its picture.
   * @param {number} place - Where its point and line are (`$F6F7`, `$F6B4`).
   * @param {number} from - The sprite's first byte.
   * @param {number} step - The bytes of a line in the set.
   * @param {number} skip - Where in a line the picture starts (behind a mask).
   * @param {number} width - The bytes of the picture a line.
   * @param {number} lines
   * @param {number} number - The sprite's number in the set in force.
   */
  layer(place, from, step, skip, width, lines, number) {
    var memory = this.memory;
    var data = new Uint8Array(width*lines);
    for (var line = 0; line < lines; line++) {
      for (var i = 0; i < width; i++) {
        data[line*width+i] = memory[(from+line*step+skip+i) & 0xFFFF];
      }
    }
    // ? a mask is the first `width` bytes of a line: kept for the holes
    var mask = null;
    if (skip > 0) {
      mask = new Uint8Array(width*lines);
      for (line = 0; line < lines; line++) {
        for (i = 0; i < width; i++) {
          mask[line*width+i] = memory[(from+line*step+i) & 0xFFFF];
        }
      }
    }
    this.layers.push({x: memory[place], y: memory[place+1], width: width, lines: lines, data: data, mask: mask,
                      set: this.word(RoomRenderer.SPRITES), number: number});
  } // layer

  /** ★ `$E1D3`. ? Kept for the display. */
  spriteE1D3(a) {
    this.layer(0xF6F7, this.word(RoomRenderer.SPRITES)+((a & 0xFF) << 5), 2, 0, 2, 0x10, a & 0xFF);
    super.spriteE1D3(a);
  } // spriteE1D3

  /** ★ `$E34E`. ? Kept for the display. */
  spriteE34E(a) {
    this.layer(0xF6B4, this.word(RoomRenderer.SPRITES)+(a & 0xFF)*96, 3, 0, 3, 0x20, a & 0xFF);
    super.spriteE34E(a);
  } // spriteE34E

  /** ★ `$E3FD`. ? Kept for the display. */
  spriteE3FD(a) {
    this.layer(0xF6F7, this.word(RoomRenderer.SPRITES)+((a & 0xFF) << 6), 4, 2, 2, 0x10, a & 0xFF);
    super.spriteE3FD(a);
  } // spriteE3FD

  /** ★ `$E25B`. ? Kept for the display. */
  spriteE25B(a) {
    this.layer(0xF6B4, this.word(RoomRenderer.SPRITES)+(a & 0xFF)*192, 6, 3, 3, 0x20, a & 0xFF);
    super.spriteE25B(a);
  } // spriteE25B

  /**
   * ? A cell a sprite has just coloured: what it had before the first of
   * them and what the last of them wrote.
   * @param {number} cell - Its address in the working attributes.
   * @param {number} before - What it had before this sprite.
   */
  tint(cell, before) {
    var entry = this.tinted.get(cell);
    if (entry) {
      entry.written = this.memory[cell];
    } else {
      this.tinted.set(cell, {before: before, written: this.memory[cell]});
    }
  } // tint

  /**
   * ★ `$D53F`. ? A room being built and wiped onto the screen has no
   * layers: the sprites its routines draw come with the wipe. ★ The cells
   * its routines colour meanwhile (the wanderer) stay coloured for the
   * rest of the pass — what they had before is kept.
   */
  roomD53F() {
    this.building = true;
    this.tinted.clear();
    try {
      super.roomD53F();
    } finally {
      this.building = false;
      this.layers = [];
      this.printed.clear();
    }
  } // roomD53F

  /**
   * ★ `$C224` for a figure that is not Wally (the wanderer): the cells
   * are its own, Wally's layer is not told. ? They are kept for the
   * display, and the sprite drawn last is the figure — yellow as a whole.
   */
  tintC224(place) {
    var memory = this.memory;
    var x = place & 0xFF, y = place >> 8;
    var rows = y & 0x07 ? 5 : 4;
    var cols = x & 0x07 ? 4 : 3;
    var hl = (((y & 0xF8) << 2)+(0xF900 | (x >> 3))) & 0xFFFF;
    var cells = [];
    for (; rows > 0; rows--) {
      var cell = hl;
      for (var i = 0; i < cols; i++) {
        cells.push(cell);
        cell = (cell & 0xFF00) | ((cell+1) & 0xFF);
      }
      hl = (hl+0x20) & 0xFFFF;
    }
    // the cells as they were, before the yellow
    var before = cells.map(function(cell) { return memory[cell]; });
    RoomRenderer.prototype.colourC224.call(this, place);
    var last = this.layers[this.layers.length-1];
    if (last && !last.wally) {
      last.pens = {};
    }
    for (i = 0; i < cells.length; i++) {
      cell = cells[i];
      if (cell >= 0xF900 && cell < 0xFB00) {
        this.tint(cell, this.yellow.has(cell) ? this.yellow.get(cell) : before[i]);
        if (last && last.pens) {
          last.pens[cell] = 0x46;
        }
      }
    }
  } // tintC224

  /**
   * ? The sprites of the picture on the screen right now, for the display
   * that shows them as layers of their own (COLOURS: NO CLASH, the operator
   * 2026-12-19) — the objects, the animals and the devices of the rooms,
   * as Wally ({@link GameLogic#wallyShown}):
   *
   * - ★ **an object** colours its four cells (`$A451`), scenery in them
   *   and all. The layer gives the cells back what they had and makes only
   *   the object's own points of its colours. The wanderer likewise (his
   *   cells are yellow as Wally's, `$C224`).
   * - ★ **an animal or a device** has no colour in the original: its points
   *   take the ink of the cells it crosses, cell by cell. Here it has **a
   *   colour of its own**, always the same (GameLogic.SPRITE_COLOURS: the
   *   ink and BRIGHT the original shows that sprite in most often); a
   *   sprite the table does not know has the one most of its points lie
   *   on right now.
   *
   * The result: `cells` — pairs of an offset into the video memory and
   * the attribute to be shown there, to be put in after Wally's cells —
   * and the layers `under` and `over` Wally's points, in the order they
   * are to be painted: {pen, points}, `points` pairs of an offset into
   * the bitmap and the bits. `over` begins with Wally's points in the cells
   * an object in front of him took from him.
   *
   * ? **The masks** (the operator, 2026-12-19): ★ a sprite with a mask —
   * Wally, the objects, the bats — rubs out the points around it, which is
   * a black edge on black paper and nothing at all where the paper has a
   * colour (the red trunk of room 0). `holes` — pairs of an offset into
   * the bitmap and the bits — are those points in the cells with a paper
   * of a colour: the display shows them black, as everywhere else.
   *
   * ? **Scenery in front** (the operator, 2026-12-19): ★ what a room's
   * routine prints after the sprites (the signpost of room 0) is whole
   * characters, copied as they are — the empty points of their cells rub
   * the sprites behind them out as well. `behind` — layers {pen, points}
   * — is what of those sprites is seen past the scenery: their points
   * where the printed cells are empty right to their edge
   * ({@link GameLogic#gapsShown}). They are not in the bitmap; the display
   * lights them.
   * @returns {Object|null} {cells, under, over, holes, behind,
   *          silhouettes, cleared}, or null when there is none.
   */
  spritesShown() {
    if (this.building) {
      return null;
    }
    var memory = this.memory;
    var yellow = this.yellow;
    // what a cell shows once Wally's cells are given back
    var restored = function(cell) {
      var value = memory[cell];
      if (yellow.has(cell) && value === ((yellow.get(cell) & 0x78) | 0x46)) {
        return yellow.get(cell);
      }
      return value;
    };
    var cells = [];
    var given = {};
    this.tinted.forEach(function(entry, cell) {
      // ★ a cell something else coloured since is not the sprite's any more
      if (restored(cell) === entry.written) {
        cells.push(0x1800+cell-0xF900, entry.before);
        given[cell] = entry.before;
      }
    });
    var shown = function(cell) {
      return given[cell] !== undefined ? given[cell] : restored(cell);
    };
    var under = [], over = [];
    // ? where the masks of the sprites rub out a cell's coloured paper:
    // pairs of an offset into the bitmap and the bits, to be shown black
    var holes = [];
    var logic = this;
    // ? not in the rooms where the masks keep the paper's colour
    var paper = GameLogic.PAPER_MASK_ROOMS.indexOf(memory[0xF6CD]) >= 0;
    var rubbed = function(found, index) {
      for (var n = 0; !paper && n < found.length; n += 3) {
        if ((shown(found[n+2]) & 0x38) !== 0 && !(logic.printed.get(found[n+2]) > index)) {
          holes.push(found[n], found[n+1]);
        }
      }
    };
    // ? what of the sprites is seen past the scenery printed over them
    var behind = [];
    var gaps = null;
    var seen = GameLogic.COVERED_ROOMS.indexOf(memory[0xF6CD]) < 0;
    var past = function(found, index, pen, split) {
      var points = [];
      if (!seen) {
        return;
      }
      for (var n = 0; n < found.length; n += 4) {
        if (found[n+1] !== 0 && logic.printed.get(found[n+2]) > index) {
          gaps = gaps || logic.gapsShown();
          var bits = found[n+1] & (gaps[found[n]] || 0);
          if (bits !== 0) {
            points.push(found[n], bits);
          }
        }
      }
      if (points.length > 0 && split) {
        Array.prototype.push.apply(behind, logic.wallyColoured(points));
      } else if (points.length > 0) {
        behind.push({pen: pen, points: points});
      }
    };
    var target = under;
    for (var k = 0; k < this.layers.length; k++) {
      var layer = this.layers[k];
      if (layer.wally) {
        target = over;
        if (this.drawn) {
          rubbed(this.holeBytes(this.drawn.x, this.drawn.y, 3, 0x20, this.drawn.data, 6, 0, this.drawn.data, 6, 3), k);
        }
        if (this.drawn && this.printed.size > 0 && this.wallyCells.size > 0) {
          past(this.layerBytes(this.drawn.x, this.drawn.y, 3, 0x20, this.drawn.data, 3, true), k, GameLogic.WALLY_BODY, true);
        }
        var lost = this.wallyLost(given);
        if (lost.length > 0) {
          Array.prototype.push.apply(over, this.wallyColoured(lost));
        }
        continue;
      }
      // the bytes of the sprite that are in the picture: [offset, bits, cell]
      var bytes = this.layerBytes(layer.x, layer.y, layer.width, layer.lines, layer.data, 0);
      if (layer.mask) {
        rubbed(this.holeBytes(layer.x, layer.y, layer.width, layer.lines, layer.mask, layer.width, 0,
                              layer.data, layer.width, 0), k);
      }
      // what scenery was printed over since is not the sprite's
      var printed = this.printed;
      if (printed.size > 0) {
        var kept = [];
        for (var n = 0; n < bytes.length; n += 3) {
          if (!(printed.get(bytes[n+2]) > k)) {
            kept.push(bytes[n], bytes[n+1], bytes[n+2]);
          }
        }
        bytes = kept;
      }
      var i, pen;
      if (layer.pens) {
        // the sprite's own colours, cell by cell
        var groups = {};
        for (i = 0; i < bytes.length; i += 3) {
          pen = layer.pens[bytes[i+2]];
          if (pen !== undefined && given[bytes[i+2]] !== undefined) {
            (groups[pen] = groups[pen] || []).push(bytes[i], bytes[i+1]);
          }
        }
        for (pen in groups) {
          target.push({pen: Number(pen), points: groups[pen]});
        }
        // ? seen past the scenery in front as well (the wanderer in the
        // grass of room 29), in the colours of its cells
        if (this.printed.size > 0) {
          var whole = this.layerBytes(layer.x, layer.y, layer.width, layer.lines, layer.data, 0, true);
          var parts = {};
          for (i = 0; i < whole.length; i += 4) {
            pen = layer.pens[whole[i+2]];
            if (pen !== undefined) {
              (parts[pen] = parts[pen] || []).push(whole[i], whole[i+1], whole[i+2], 0);
            }
          }
          for (pen in parts) {
            past(parts[pen], k, Number(pen));
          }
        }
        continue;
      }
      // ? one colour, its own (GameLogic.SPRITE_COLOURS); a sprite the
      // table does not know has the one most of its points lie on
      var counts = {}, most = 0, best = 0x47;
      var points = [];
      for (i = 0; i < bytes.length; i += 3) {
        points.push(bytes[i], bytes[i+1]);
        var colour = shown(bytes[i+2]) & 0x47;
        var count = (counts[colour] || 0)+GameLogic.BITS[bytes[i+1]];
        counts[colour] = count;
        if (count > most) {
          most = count;
          best = colour;
        }
      }
      // what the original shows it in right now (tools/spritecolours.mjs)
      layer.cellsPen = points.length > 0 ? best : null;
      var own = GameLogic.ownColour(memory[0xF6CD], layer.set, layer.number);
      if (points.length > 0) {
        target.push({pen: own !== undefined ? own : best, points: points});
      }
      if (this.printed.size > 0) {
        past(this.layerBytes(layer.x, layer.y, layer.width, layer.lines, layer.data, 0, true), k,
             own !== undefined ? own : best);
      }
    }
    var silhouettes = this.silhouettesShown('black');
    var cleared = this.silhouettesShown('paper');
    if (cells.length === 0 && under.length === 0 && over.length === 0 && holes.length === 0 && behind.length === 0 &&
        silhouettes.length === 0 && cleared.length === 0) {
      return null;
    }
    return {cells: cells, under: under, over: over, holes: holes, behind: behind, silhouettes: silhouettes,
            cleared: cleared};
  } // spritesShown

  /**
   * ? **The silhouettes** (the operator, 2026-12-20): ★ most of the animals
   * have no mask — `$E1D3` and `$E34E` only add their points to the
   * scenery, which shows through them. The sprites of
   * GameLogic.SILHOUETTES get a mask here, made of their shape: the shape
   * a point wider all round, with what it encloses filled. Sprites that
   * touch (the two halves of an insect of room 3) make one shape.
   * ★ A silhouette is black, or — the fish in the water of room 18 — of
   * the paper of its cells: its points are put out.
   * @param {string} kind - 'black' or 'paper'.
   * @returns {number[]} Pairs of an offset into the bitmap and the bits:
   *          the points of the silhouettes outside the sprites' own points,
   *          to be shown black whatever the picture has there.
   */
  silhouettesShown(kind) {
    var room = this.memory[0xF6CD];
    var W = 0x100, H = 0x80;
    var shape = null;
    var first = 0;
    var x, y, at, i;
    for (var k = 0; k < this.layers.length; k++) {
      var layer = this.layers[k];
      if (layer.wally || layer.mask || layer.pens || GameLogic.silhouette(room, layer.set, layer.number) !== kind) {
        continue;
      }
      if (!shape) {
        shape = new Uint8Array(W*H);
        first = k;
      }
      for (var line = 0; line < layer.lines; line++) {
        y = layer.y+line;
        if (y >= H) {
          break;
        }
        for (var bit = 0; bit < layer.width*8; bit++) {
          x = layer.x+bit;
          if (x < W && (layer.data[line*layer.width+(bit >> 3)] & (0x80 >> (bit & 0x07))) !== 0) {
            shape[y*W+x] = 1;
          }
        }
      }
    }
    if (!shape) {
      return [];
    }
    // 1 the sprites' points, 2 a point beside one, 3 outside
    var state = new Uint8Array(W*H);
    for (at = 0; at < W*H; at++) {
      if (shape[at] === 0) {
        continue;
      }
      state[at] = 1;
      x = at & 0xFF;
      y = at >> 8;
      for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
          var px = x+dx, py = y+dy;
          if (px >= 0 && px < W && py >= 0 && py < H && shape[py*W+px] === 0) {
            state[py*W+px] = 2;
          }
        }
      }
    }
    // what is reached from the edge of the picture over empty points is
    // outside; the rest is enclosed
    var queue = [];
    var reach = function(next) {
      if (state[next] === 0) {
        state[next] = 3;
        queue.push(next);
      }
    };
    for (x = 0; x < W; x++) {
      reach(x);
      reach((H-1)*W+x);
    }
    for (y = 0; y < H; y++) {
      reach(y*W);
      reach(y*W+W-1);
    }
    while (queue.length > 0) {
      at = queue.pop();
      if ((at & 0xFF) > 0) { reach(at-1); }
      if ((at & 0xFF) < W-1) { reach(at+1); }
      if (at >= W) { reach(at-W); }
      if (at < (H-1)*W) { reach(at+W); }
    }
    var result = [];
    for (y = 0; y < H; y++) {
      var base = this.word(RoomRenderer.ROWS+y*2)-0x4000;
      for (var column = 0; column < 0x20; column++) {
        var bits = 0;
        for (i = 0; i < 8; i++) {
          var value = state[y*W+column*8+i];
          if (value === 0 || value === 2) {
            bits |= 0x80 >> i;
          }
        }
        // what scenery was printed over since is the scenery's
        if (bits !== 0 && !(this.printed.get(0xF900+(y >> 3)*0x20+column) > first)) {
          result.push(base+column, bits);
        }
      }
    }
    return result;
  } // silhouettesShown

  /**
   * The bytes of a sprite that are in the picture on the screen.
   * @param {number} skip - Where in a line of `data` the picture starts.
   * @param {boolean} [whole] - All the bytes of the sprite, whatever the
   *        picture on the screen has there, in fours.
   * @returns {number[]} Threes: the offset into the bitmap, the bits, the
   *          cell's address in the working attributes.
   */
  layerBytes(x, y, width, lines, data, skip, whole) {
    var memory = this.memory;
    var result = [];
    var shift = x & 0x07, column = x >> 3;
    var step = skip+width;
    for (var line = 0; line < lines; line++) {
      var row = y+line;
      if (row >= 0x80) {
        continue;
      }
      var bits = 0;
      for (var n = 0; n < width; n++) {
        bits |= data[line*step+skip+n] << (24-8*n);
      }
      bits >>>= shift;
      var base = this.word(RoomRenderer.ROWS+row*2)-0x4000;
      for (var i = 0; i <= width && column+i < 0x20; i++) {
        var byte = (bits >>> (24-8*i)) & 0xFF;
        if (whole) {
          result.push(base+column+i, byte, 0xF900+(row >> 3)*0x20+column+i, 0);
          continue;
        }
        byte &= memory[0x4000+base+column+i];
        if (byte !== 0) {
          result.push(base+column+i, byte, 0xF900+(row >> 3)*0x20+column+i);
        }
      }
    }
    return result;
  } // layerBytes

  /**
   * ? The gaps of the scenery a room's routine printed in this picture:
   * the empty points of its cells from which the edge of the printed
   * cells is reached over empty points (up, down, left, right). What is
   * enclosed by the scenery's own points is the scenery's inside.
   * @returns {Object} The offset into the bitmap -> the bits.
   */
  gapsShown() {
    var memory = this.memory;
    var printed = this.printed;
    // 0 not of a printed cell or lit, 1 an empty point, 2 a gap
    var state = new Uint8Array(0x100*0x80);
    var bases = [];
    var row, x;
    for (row = 0; row < 0x80; row++) {
      bases.push(this.word(RoomRenderer.ROWS+row*2));
    }
    // ? the cells of this room that cover whole: none of their points is a gap
    var covered = GameLogic.COVERED_CELLS[memory[0xF6CD]] || [];
    printed.forEach(function(count, cell) {
      var top = ((cell-0xF900) >> 5) << 3, column = (cell-0xF900) & 0x1F;
      if (cell < 0xF900 || cell >= 0xFB00) {
        return;
      }
      for (var n = 0; n < covered.length; n++) {
        if ((top >> 3) === covered[n][0] && column >= covered[n][1] && column <= covered[n][2]) {
          return;
        }
      }
      for (var line = 0; line < 8; line++) {
        var byte = memory[bases[top+line]+column];
        for (var bit = 0; bit < 8; bit++) {
          if ((byte & (0x80 >> bit)) === 0) {
            state[(top+line)*0x100+column*8+bit] = 1;
          }
        }
      }
    });
    var inside = function(px, py) {
      return px >= 0 && px < 0x100 && py >= 0 && py < 0x80 && printed.has(0xF900+(py >> 3)*0x20+(px >> 3));
    };
    var queue = [];
    var at;
    for (at = 0; at < state.length; at++) {
      if (state[at] === 1) {
        x = at & 0xFF;
        row = at >> 8;
        if (!inside(x-1, row) || !inside(x+1, row) || !inside(x, row-1) || !inside(x, row+1)) {
          state[at] = 2;
          queue.push(at);
        }
      }
    }
    var steps = [-1, 1, -0x100, 0x100];
    while (queue.length > 0) {
      at = queue.pop();
      for (var i = 0; i < 4; i++) {
        var next = at+steps[i];
        // a step left or right stays in the line
        if (next >= 0 && next < state.length && state[next] === 1 && (i > 1 || (next >> 8) === (at >> 8))) {
          state[next] = 2;
          queue.push(next);
        }
      }
    }
    var gaps = {};
    for (at = 0; at < state.length; at++) {
      if (state[at] === 2) {
        var offset = bases[at >> 8]-0x4000+((at & 0xFF) >> 3);
        gaps[offset] = (gaps[offset] || 0) | (0x80 >> (at & 0x07));
      }
    }
    return gaps;
  } // gapsShown

  /**
   * The points a sprite's mask rubbed out that are still out in the
   * picture on the screen: outside its picture, inside its mask.
   * @param {Uint8Array} mask - `width` bytes of the mask a line, at
   *        `maskAt` of every `maskStep` bytes.
   * @param {Uint8Array} picture - Likewise the picture.
   * @returns {number[]} Threes: the offset into the bitmap, the bits, the
   *          cell's address in the working attributes.
   */
  holeBytes(x, y, width, lines, mask, maskStep, maskAt, picture, pictureStep, pictureAt) {
    var memory = this.memory;
    var result = [];
    var shift = x & 0x07, column = x >> 3;
    for (var line = 0; line < lines; line++) {
      var row = y+line;
      if (row >= 0x80) {
        continue;
      }
      // the mask is shifted in with ones and ones follow it
      var kept = 0xFFFFFFFF, bits = 0;
      for (var n = 0; n < width; n++) {
        kept = (kept & ~(0xFF << (24-8*n))) | (mask[line*maskStep+maskAt+n] << (24-8*n));
        bits |= picture[line*pictureStep+pictureAt+n] << (24-8*n);
      }
      kept = ((kept >>> shift) | (shift ? 0xFFFFFFFF << (32-shift) : 0)) >>> 0;
      bits >>>= shift;
      var out = ~kept & ~bits;
      var base = this.word(RoomRenderer.ROWS+row*2)-0x4000;
      for (var i = 0; i <= width && column+i < 0x20; i++) {
        var byte = (out >>> (24-8*i)) & 0xFF & ~memory[0x4000+base+column+i];
        if (byte !== 0) {
          result.push(base+column+i, byte, 0xF900+(row >> 3)*0x20+column+i);
        }
      }
    }
    return result;
  } // holeBytes

  /**
   * ? **Scenery without the clash** (the operator, 2026-12-20): ★ a cell
   * whose attribute differs from its neighbours' in the paper or in BRIGHT
   * shows as a square (the right sides of the mounds in the water of
   * room 18: magenta on blue, not bright, in bright blue water). The cells
   * of GameLogic.RECOLOURED are shown with another attribute and their
   * points keep the colour they had. With `fill` the empty points inside
   * the shape — in a line between its first and its last point — are shown
   * in that ink: the mound keeps its darker blue, without the square.
   * @returns {Object|null} {cells, layers}: `cells` pairs of an offset
   *          into the video memory and the attribute to be shown there,
   *          `layers` {pen, points} — pairs of an offset into the bitmap
   *          and the bits; null when the room has none.
   */
  sceneryShown() {
    var memory = this.memory;
    var rules = GameLogic.RECOLOURED[memory[0xF6CD]];
    if (!rules) {
      return null;
    }
    // the points of the sprites are not the scenery's: offset -> bits
    var sprites = {};
    var k, n, found;
    for (k = 0; k < this.layers.length; k++) {
      var layer = this.layers[k];
      if (layer.wally) {
        found = this.drawn ? this.layerBytes(this.drawn.x, this.drawn.y, 3, 0x20, this.drawn.data, 3, true) : [];
      } else {
        found = this.layerBytes(layer.x, layer.y, layer.width, layer.lines, layer.data, 0, true);
      }
      for (n = 0; n < found.length; n += 4) {
        sprites[found[n]] = (sprites[found[n]] || 0) | found[n+1];
      }
    }
    var cells = [], layers = [];
    for (k = 0; k < rules.length; k++) {
      var rule = rules[k];
      var points = [], inside = [];
      for (var row = rule.rows[0]; row <= rule.rows[1]; row++) {
        for (var column = 0; column < 0x20; column++) {
          var index = row*0x20+column;
          // the attribute the room gave the cell, whatever colours it now
          if (memory[0xF700+index] !== rule.from) {
            continue;
          }
          cells.push(0x1800+index, rule.to);
          // the shape the cell is a part of: the cells beside it, left
          // and right, that are of it as well
          var first = column, last = column;
          while (first > 0 && rule.shape.indexOf(memory[0xF700+row*0x20+first-1]) >= 0) {
            first--;
          }
          while (last < 0x1F && rule.shape.indexOf(memory[0xF700+row*0x20+last+1]) >= 0) {
            last++;
          }
          for (var line = 0; line < 8; line++) {
            var base = this.word(RoomRenderer.ROWS+(row*8+line)*2)-0x4000;
            var offset = base+column;
            if (memory[0x4000+offset] !== 0) {
              points.push(offset, memory[0x4000+offset]);
            }
            if (rule.fill === undefined) {
              continue;
            }
            // ? what is inside the shape: between its first and its last
            // point of the line
            var left = -1, right = -1;
            for (var x = first*8; x <= last*8+7; x++) {
              var at = base+(x >> 3);
              if ((memory[0x4000+at] & ~(sprites[at] || 0) & (0x80 >> (x & 0x07))) !== 0) {
                left = left < 0 ? x : left;
                right = x;
              }
            }
            var bits = 0;
            for (x = Math.max(left, column*8); left >= 0 && x <= Math.min(right, column*8+7); x++) {
              bits |= 0x80 >> (x & 0x07);
            }
            bits &= ~memory[0x4000+offset];
            if (bits !== 0) {
              inside.push(offset, bits);
            }
          }
        }
      }
      if (inside.length > 0) {
        layers.push({pen: rule.fill, points: inside});
      }
      if (points.length > 0) {
        layers.push({pen: rule.pen, points: points});
      }
    }
    return cells.length > 0 ? {cells: cells, layers: layers} : null;
  } // sceneryShown

  /**
   * Wally's points in the cells that were his and are shown without any
   * sprite's colour now — an object in front of him took them.
   * @param {Object} given - The cells given back: address -> attribute.
   * @returns {number[]} Pairs of an offset into the bitmap and the bits.
   */
  wallyLost(given) {
    var drawn = this.drawn;
    var result = [];
    if (!drawn) {
      return result;
    }
    var memory = this.memory;
    var bytes = this.layerBytes(drawn.x, drawn.y, 3, 0x20, drawn.data, 3);
    for (var i = 0; i < bytes.length; i += 3) {
      var cell = bytes[i+2];
      var his = this.yellow.has(cell) && memory[cell] === ((this.yellow.get(cell) & 0x78) | 0x46);
      if (this.wallyCells.has(cell) && !his && given[cell] !== undefined) {
        result.push(bytes[i], bytes[i+1]);
      }
    }
    return result;
  } // wallyLost

  /**
   * ? Wally's points by his colours (loadColours) — for his points that
   * are not in his own layer: seen past the scenery in front of him, taken
   * by an object in front of him.
   * @param {number[]} points - Pairs of an offset into the bitmap and the
   *        bits, of the Wally drawn last.
   * @returns {Object[]} Layers {pen, points}: the points without a colour
   *          of their own in GameLogic.WALLY_BODY, then a layer a colour.
   */
  wallyColoured(points) {
    var drawn = this.drawn;
    var colours = this.wallyColours || [];
    var masks = {};
    if (drawn) {
      var shift = drawn.x & 0x07, column = drawn.x >> 3;
      for (var line = 0; line < 0x20 && drawn.y+line < 0x80; line++) {
        var base = this.word(RoomRenderer.ROWS+(drawn.y+line)*2)-0x4000;
        for (var n = 0; n < colours.length; n++) {
          var mask = colours[n].lines[drawn.phase*0x20+line] || 0;
          mask = ((drawn.mirrored ? GameLogic.mirrored24(mask) : mask) << 8) >>> shift;
          for (var i = 0; i < 4 && column+i < 0x20; i++) {
            var byte = (mask >>> (24-8*i)) & 0xFF;
            if (byte !== 0) {
              masks[n+','+(base+column+i)] = byte;
            }
          }
        }
      }
    }
    var body = {pen: GameLogic.WALLY_BODY, points: []};
    var parts = colours.map(function(colour) {
      return {pen: colour.pen, points: []};
    });
    for (var p = 0; p < points.length; p += 2) {
      var rest = points[p+1];
      for (var k = 0; k < parts.length; k++) {
        var own = points[p+1] & (masks[k+','+points[p]] || 0);
        if (own !== 0) {
          parts[k].points.push(points[p], own);
          rest &= ~own;
        }
      }
      if (rest !== 0) {
        body.points.push(points[p], rest);
      }
    }
    return [body].concat(parts).filter(function(layer) {
      return layer.points.length > 0;
    });
  } // wallyColoured

  /**
   * ? Wally of the picture on the screen right now, for the display that
   * shows him as a layer of his own (COLOURS: NO CLASH, ZADANI chap. 10).
   * ★ The original makes his cells bright yellow (`$C217`), scenery in
   * them and all. The layer gives the cells back what they had and makes
   * only his own points yellow:
   *
   * - `cells`: pairs of an offset into the video memory and the attribute
   *   the cell had before `$C217` — the cells that are still his (an
   *   object in front of him colours its cells after him)
   * - `points`: pairs of an offset into the bitmap and the bits of his
   *   picture there that are in the picture on the screen, in those cells
   *
   * It is to be asked for when the picture is on the screen (onShow) or
   * at the end of the pass.
   * @returns {Object|null} {cells, points}, or null when no cell is his.
   */
  wallyShown() {
    var memory = this.memory;
    var cells = [];
    var mine = {};
    var printed = this.printed;
    var layer = this.layers.findIndex(function(one) {
      return one.wally;
    });
    this.yellow.forEach(function(under, cell) {
      var index = cell-0xF900;
      // ★ low in the room his cells run out of the 16 rows of the attributes
      // ★ a cell something coloured after him is not his any more (the
      // rooms' routines write the attributes on their own as well)
      // ★ nor is a cell the room printed its scenery into after him, even
      // in his own attribute (the columns of room 5): its points there are
      // the scenery's; his points in its gaps are the layers `behind`
      // (the cell gets back what it had all the same)
      if (index >= 0 && index < 0x200 && memory[cell] === ((under & 0x78) | 0x46)) {
        cells.push(0x1800+index, under);
        mine[index] = !(layer >= 0 && printed.get(cell) > layer);
      }
    });
    if (cells.length === 0) {
      return null;
    }
    var points = [];
    // ? his colours point by point (the operator, 2026-12-25; loadColours):
    // a layer for every colour, to be painted over his points
    var colours = this.wallyColours || [];
    var parts = colours.map(function(colour) {
      return {pen: colour.pen, points: []};
    });
    var drawn = this.drawn;
    if (drawn) {
      var shift = drawn.x & 0x07, column = drawn.x >> 3;
      for (var line = 0; line < 0x20; line++) {
        var row = drawn.y+line;
        if (row >= 0x80) {
          break;
        }
        // the three bytes of the picture (behind the three of the mask)
        var bits = ((drawn.data[line*6+3] << 24) | (drawn.data[line*6+4] << 16) | (drawn.data[line*6+5] << 8)) >>> shift;
        var base = this.word(RoomRenderer.ROWS+row*2)-0x4000;
        // the colours of the line, shifted as the picture is
        var masks = [];
        for (var n = 0; n < colours.length; n++) {
          var mask = colours[n].lines[drawn.phase*0x20+line] || 0;
          masks.push(((drawn.mirrored ? GameLogic.mirrored24(mask) : mask) << 8) >>> shift);
        }
        for (var i = 0; i < 4 && column+i < 0x20; i++) {
          var byte = (bits >>> (24-8*i)) & 0xFF & memory[0x4000+base+column+i];
          if (byte !== 0 && mine[(row >> 3)*0x20+column+i]) {
            points.push(base+column+i, byte);
            for (var k = 0; k < parts.length; k++) {
              var own = (masks[k] >>> (24-8*i)) & byte;
              if (own !== 0) {
                parts[k].points.push(base+column+i, own);
              }
            }
          }
        }
      }
    }
    return {cells: cells, points: points, parts: parts};
  } // wallyShown

  /**
   * ? The colours of the sprites point by point (`data/zx/colours.json`,
   * GameLogic.COLOUR_PENS): Wally's 18 pictures, as the cassette has them
   * — he looks to the right. Kept as masks: for every attribute, 24 bits
   * a line of a picture, the left point the highest.
   * @param {Object} file - The file: {colors, sprites}.
   */
  loadColours(file) {
    var frames = file.sprites.wally.clips.right.sprites;
    var pens = {};
    for (var f = 0; f < frames.length; f++) {
      for (var y = 0; y < frames[f].length; y++) {
        var row = frames[f][y];
        for (var x = 0; x < row.length; x++) {
          var pen = GameLogic.COLOUR_PENS[row[x]];
          if (pen !== undefined) {
            if (!pens[pen]) {
              pens[pen] = [];
            }
            var index = f*0x20+y;
            pens[pen][index] = (pens[pen][index] || 0) | (1 << (23-x));
          }
        }
      }
    }
    this.wallyColours = Object.keys(pens).map(function(pen) {
      return {pen: Number(pen), lines: pens[pen]};
    });
  } // loadColours

  /**
   * ? 24 bits the other way round: a line of a picture mirrored.
   * @param {number} bits
   * @returns {number}
   */
  static mirrored24(bits) {
    var result = 0;
    for (var x = 0; x < 24; x++) {
      if ((bits >> x) & 1) {
        result |= 1 << (23-x);
      }
    }
    return result;
  } // mirrored24

  /**
   * ★ `$D52F`. ? A new picture begins: nothing of Wally is in it yet.
   */
  attributesD52F() {
    super.attributesD52F();
    this.yellow.clear();
    this.drawn = null;
    this.layers = [];
    this.tinted.clear();
    this.wallyCells.clear();
    this.printed.clear();
  } // attributesD52F

  /**
   * ★ `$E13A`. ? Scenery a room's routine prints into the buffer covers
   * the sprites drawn before it (the trunk and the signpost of room 0 over
   * the bats, as over Wally): their points in that cell are the scenery's.
   */
  charE13A(a, d, e, c) {
    super.charE13A(a, d, e, c);
    this.printed.set(((d << 5)+(0xF900 | e)) & 0xFFFF, this.layers.length);
  } // charE13A

  /**
   * ★ `$C224`. ? The cells and what they had before are kept for the
   * display ({@link GameLogic#yellow}).
   */
  colourC224(place) {
    var memory = this.memory;
    var x = place & 0xFF, y = place >> 8;
    var rows = y & 0x07 ? 5 : 4;
    var cols = x & 0x07 ? 4 : 3;
    var hl = (((y & 0xF8) << 2)+(0xF900 | (x >> 3))) & 0xFFFF;
    for (; rows > 0; rows--) {
      var cell = hl;
      for (var i = 0; i < cols; i++) {
        if (!this.yellow.has(cell)) {
          this.yellow.set(cell, memory[cell]);
        }
        this.wallyCells.add(cell);
        cell = (cell & 0xFF00) | ((cell+1) & 0xFF);
      }
      hl = (hl+0x20) & 0xFFFF;
    }
    super.colourC224(place);
  } // colourC224

  /**
   * ★ `$A451`. ? A cell an object colours after Wally is the object's;
   * the cells and what they had before are kept for the display.
   */
  colourA451(a) {
    var memory = this.memory;
    var hl = ((memory[0xF6F8]+0x08) & 0xF8) << 2;
    hl = (hl+((memory[0xA46E] << 8) | (memory[0xF6F7] >> 3))) & 0xFFFF;
    var from = (0x9C6D+((a << 2) & 0xFF)) & 0xFFFF;
    var cells = [(hl-0x20) & 0xFFFF, (hl-0x1F) & 0xFFFF, hl, (hl+1) & 0xFFFF];
    var mine = [];
    var i;
    for (i = 0; i < 4; i++) {
      // ★ `$FF` leaves the cell alone: it stays Wally's
      if (memory[(from+i) & 0xFFFF] != 0xFF && cells[i] >= 0xF900 && cells[i] < 0xFB00) {
        mine.push(cells[i]);
      }
    }
    // ? what the cells had, before Wally's yellow is forgotten
    var before = {};
    for (i = 0; i < mine.length; i++) {
      before[mine[i]] = this.yellow.has(mine[i]) ? this.yellow.get(mine[i]) : memory[mine[i]];
      this.yellow.delete(mine[i]);
    }
    super.colourA451(a);
    // ? the sprite drawn last is the object: its points have its colours
    // (★ the pockets of the panel are coloured in another page, `$A46E`)
    var last = memory[0xA46E] == 0xF9 ? this.layers[this.layers.length-1] : null;
    if (last && !last.wally) {
      last.pens = {};
    }
    for (i = 0; i < mine.length; i++) {
      this.tint(mine[i], before[mine[i]]);
      if (last && last.pens) {
        last.pens[mine[i]] = memory[mine[i]] & 0x47;
      }
    }
  } // colourA451

  // ------------------------------------------------------------ the inputs

  /** ★ `$D5DD`: right — not while Wally falls or is pulled up */
  rightD5DD() {
    return this.memory[0xF6C4] < 0x02 && this.controls.right ? 1 : 0;
  } // rightD5DD

  /** ★ `$D67A`: left — not while Wally falls or is pulled up */
  leftD67A() {
    return this.memory[0xF6C4] < 0x02 && this.controls.left ? 1 : 0;
  } // leftD67A

  /** ★ `$D615`: up (in, climb, swim, shoot) */
  upD615() {
    return this.controls.up ? 1 : 0;
  } // upD615

  /** ★ `$D6B2`: jump — not when the room forbids it or Wally climbs */
  jumpD6B2() {
    var memory = this.memory;
    return memory[0xF6D7] === 0 && memory[0xF6C4] === 0 && this.controls.jump ? 1 : 0;
  } // jumpD6B2

  /** ★ `$D644` / `$D65F`: a pocket's key newly pressed (the flag at `flag`) */
  pocketKey(pressed, flag) {
    var memory = this.memory;
    if (!pressed) {
      memory[flag] = 0x00;
      return 0;
    }
    if (memory[flag] !== 0) {
      return 0;
    }
    memory[flag] = 0x01;
    return 1;
  } // pocketKey

  /**
   * ★ `$BE83`: CAPS SHIFT and SPACE — `JP $BBA5`, the menu.
   */
  quitBE83() {
    if (this.controls.quit) {
      this.exit('menu');
    }
  } // quitBE83

  /**
   * ★ `$B959`: key 3 newly pressed turns Wally's own colour off and on
   * (`$F6CF`), with the effect 3.
   */
  colourKeyB959() {
    var memory = this.memory;
    if (!this.controls.colour) {
      memory[0xF6D0] = 0x00;
      return;
    }
    if (memory[0xF6D0] !== 0) {
      return;
    }
    memory[0xF6D0] = 0x01;
    memory[0xF6CF] ^= 0x01;
    this.sound(0xA741, 0x03);
  } // colourKeyB959

  /**
   * ★ `$B97C`: key 5 newly pressed turns the tune off and on (bit 7 of
   * `$F6FA`).
   */
  musicKeyB97C() {
    var memory = this.memory;
    if (!this.controls.music) {
      memory[0xF6FB] = 0x00;
      return;
    }
    if (memory[0xF6FB] !== 0) {
      return;
    }
    memory[0xF6FB] = 0x01;
    memory[0xF6FA] ^= 0x80;
  } // musicKeyB97C

  /**
   * ★ `$BC0D`: D, P and SYMBOL SHIFT held while a life is being lost —
   * the lives are not taken any more (`$F6F6`), seven effects say so.
   */
  cheatBC0D() {
    var memory = this.memory;
    if (memory[0xF6F6] !== 0 || !this.controls.cheat) {
      return;
    }
    memory[0xF6F6] = 0x01;
    for (var b = 0x07; b > 0; b--) {
      this.sound(0xA741, b);
    }
  } // cheatBC0D

  // -------------------------------------------------------- the loss of a life

  /**
   * ★ `$BD49`: Wally falls (the state 2) until he is on the line of the
   * room's floor (`$BD28`).
   */
  fallBD49() {
    var memory = this.memory;
    memory[0xF6C4] = 0x00;
    if (memory[0xF6AC] != memory[(0xBD28+memory[0xF6CD]) & 0xFFFF]) {
      memory[0xF6C4] = 0x02;
    }
  } // fallBD49

  /**
   * ★ `$BD96`: the loss of a life, when `$F6C6` says so. Wally falls to
   * the floor first, a pass after a pass; then the whole sequence in one
   * pass — two phases of him, 14 times three stars above his head, 50
   * pictures of his ghost rising — each picture a turn of the loop's
   * drawing half (`$BE46`). Then a life less (`$C367`).
   */
  lifeBD96() {
    var memory = this.memory;
    if (memory[0xF6C6] === 0) {
      return;
    }
    this.fallBD49();
    if (memory[0xF6C4] == 0x02) {
      return;
    }
    memory[0xF6AF] = 0x00;
    this.frameBE40(0x08);
    this.frameBE40(0x09);
    for (var count = 0x0E; count > 0; count--) {
      memory[0xF6C1] = count;
      for (var star = 0x02; star >= 0; star--) {
        memory[0xF6C2] = star;
        this.eraseE17E();
        this.attributesD52F();
        this.setWord(RoomRenderer.SPRITES, 0xB730);
        memory[0xF6F7] = (memory[0xF6AB]+0x04) & 0xFF;
        memory[0xF6F8] = (memory[0xF6AC]-0x0C) & 0xFF;
        this.spriteE1D3(star);
        this.frameBE46();
      }
      this.sound(0xA741, 0x02);
    }
    this.frameBE40(0x00);
    for (var i = 0x32; i > 0; i--) {
      this.eraseE17E();
      this.attributesD52F();
      memory[0xF6B6] = memory[0xF6B6] !== 0 ? 0x00 : 0x0A;
      this.setWord(RoomRenderer.SPRITES, 0xB5B0);
      memory[0xF6B4] = memory[0xF6AB];
      memory[0xF6B5] = (memory[0xF6AC]-0x20) & 0xFF;
      memory[0xF6C3] ^= 0x01;
      this.spriteE25B(memory[0xF6C3]);
      this.frameBE46();
    }
    memory[0xF6B6] = 0x00;
    memory[0xF6C6] = 0x00;
    memory[0xF6A8] = 0x00;
    memory[0xF6D1] = 0x00;
    this.livesC367();
  } // lifeBD96

  /** ★ `$BE40`: Wally's phase A and a picture */
  frameBE40(a) {
    this.memory[0xF6B6] = a;
    this.attributesD52F();
    this.frameBE46();
  } // frameBE40

  /**
   * ★ `$BE46`: a picture inside the sequence — the drawing half of the
   * main loop, the running text, the wanderer, the tune.
   */
  frameBE46() {
    this.objectsE4A9();
    this.routineCE73();
    this.arrowDF4B();
    this.wallyE269();
    this.wallyColourC217();
    this.objectsE4B0();
    this.routineCE83();
    this.shownD50F();
    this.eraseE17E();
    this.quitBE83();
    this.eyesC39C();
    this.textD3C8();
    this.scrollD284();
    this.wandererDF0D();
    this.cheatBC0D();
    this.musicF4D1();
    this.musicKeyB97C();
    // `$BE79`, key 4: the pause is the remake's own
  } // frameBE46

  /**
   * ★ `$C367`: a life less — its face in the panel XORed out (the sprite
   * 1 and the sprite 0 over it). With no life left `JP $BB90`: the end of
   * the game. Not with the hidden option `$F6F6`.
   */
  livesC367() {
    var memory = this.memory;
    if (memory[0xF6F6] !== 0) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0xB790);
    var hl = (0xC35F+memory[0xB933]*2) & 0xFFFF;
    memory[0xF6F7] = memory[hl];
    memory[0xF6F8] = memory[(hl+1) & 0xFFFF];
    this.spriteA624(0x01);
    this.spriteA624(0x00);
    var lives = (memory[0xB933]-1) & 0xFF;
    if (lives == 0xFF) {
      this.overBB90();
    }
    memory[0xB933] = lives;
  } // livesC367

  /**
   * ★ `$BB90`: the end of the game — here the pass just stops; the
   * original's screen of the end is in gameRules.js (M4).
   */
  overBB90() {
    this.exit('gameOver');
  } // overBB90

  /**
   * ★ `$BCE4`: Wally sinking (`$F6E4`, set by a room's routine): 33 passes
   * his first phase moves a line down in its own data, then he is put at
   * the point `$30`, loses a life and gets the phase back (`$BD08`).
   */
  sinkBCE4() {
    var memory = this.memory;
    if (memory[0xF6E4] === 0) {
      return;
    }
    if (memory[0xF6E4] == 0x01) {
      memory[0xF6DB] = 0x21;
      memory[0xF6E4] = 0x21;
    }
    if (memory[0xF6DB] === 0) {
      memory[0xF6E4] = 0x00;
      memory[0xF6AB] = 0x30;
      memory[0xF6C6] = 0x01;
      this.firstPhaseBD08();
      return;
    }
    memory[0xF6DB]--;
    // LDDR: `$C0` bytes six bytes up, the last one first
    memory.copyWithin(0xE71C, 0xE716, 0xE7D6);
    memory[0xF6B6] = 0x00;
  } // sinkBCE4

  // ------------------------------------------------------------ the script

  /**
   * ★ `$BEC5`: the script of the room `($F6CD)` out of `$C620`. A rule is
   * conditions (a byte below `$FA` is the number of one, the table
   * `$BE94`), `$FD`, actions (the table `$BE9C`) and `$FE`; a condition
   * that fails skips to the `$FE`. `$FB n` and `$FA n` put the template
   * `$C60C` / `$C616` in with n as its parameter; `$FF` ends the room.
   * `$F6E8` is the key up, which the rules ask for through condition 3.
   *
   * ★ An action that changes the room goes on with the rules of the room
   * it came from.
   */
  scriptBEC5() {
    var memory = this.memory;
    memory[0xBEC4] = 0x00;
    memory[0xF6E8] = this.upD615();
    var hl = this.skipD4B1(0xC620, memory[0xF6CD]);
    for (;;) {
      var a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (a == 0xFF) {
        if (memory[0xBEC4] === 0) {
          return;
        }
        memory[0xBEC4] = 0x00;
        hl = this.word(0xBEC2);
      } else if (a == 0xFD) {
        hl = this.actionsBF2E(hl);
      } else if (a == 0xFB || a == 0xFA) {
        memory[a == 0xFB ? 0xC611 : 0xC61B] = memory[hl];
        hl = (hl+1) & 0xFFFF;
        this.setWord(0xBEC2, hl);
        hl = a == 0xFB ? 0xC60C : 0xC616;
        memory[0xBEC4] = 0x01;
      } else {
        hl = this.conditionBF17(a, hl);
      }
    }
  } // scriptBEC5

  /** ★ `$BF26`: to the end of the rule */
  skipBF26(hl) {
    var memory = this.memory;
    while (memory[hl] != 0xFE) {
      hl = (hl+1) & 0xFFFF;
    }
    return (hl+1) & 0xFFFF;
  } // skipBF26

  /**
   * ★ `$BF17`: a condition of the table `$BE94`.
   *
   * | 0 `$BF44` | Wally near a point: 16 points to the left of it to 8 to the right, 5 lines above it to the line itself |
   * | 1 `$BF61` | Wally at a point: 2 points to the left of it to 1 to the right, likewise the lines; `$FC` is any |
   * | 2 `$BF87` | an object is in one of the pockets |
   * | 3 `$BF9D` | the byte a word of the table `$D23C` points at equals a value |
   * @returns {number} HL: the next byte of the rule, or of the next rule.
   */
  conditionBF17(number, hl) {
    var memory = this.memory;
    var x = memory[0xF6AB], y = memory[0xF6AC];
    var a;
    switch (number) {
      case 0x00:
        a = memory[hl];
        hl = (hl+1) & 0xFFFF;
        if (((a-x-0x09) & 0xFF) < 0xEF) {
          return this.skipBF26((hl+1) & 0xFFFF);
        }
        a = memory[hl];
        hl = (hl+1) & 0xFFFF;
        return ((a-y-0x03) & 0xFF) < 0xFA ? this.skipBF26(hl) : hl;
      case 0x01:
        a = memory[hl];
        hl = (hl+1) & 0xFFFF;
        if (a != 0xFC && ((a-x-0x02) & 0xFF) < 0xFC) {
          return this.skipBF26((hl+1) & 0xFFFF);
        }
        a = memory[hl];
        hl = (hl+1) & 0xFFFF;
        return a != 0xFC && ((a-y-0x02) & 0xFF) < 0xFC ? this.skipBF26(hl) : hl;
      case 0x02:
        a = memory[hl];
        hl = (hl+1) & 0xFFFF;
        return a == memory[0xB934] || a == memory[0xB935] ? hl : this.skipBF26(hl);
      case 0x03:
        var de = this.word6C03(hl);
        a = memory[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
        return memory[de] == a ? hl : this.skipBF26(hl);
    }
    throw new Error('GameLogic: the condition '+number+' at $'+hl.toString(16));
  } // conditionBF17

  /**
   * ★ `$BF2E`: the actions of a rule, to its `$FE` (the table `$BE9C`).
   *
   * | 0 `$C1EA` | to a room and a place (`$FC`: the coordinate stays) |
   * | 1 `$BFB7` | a value into the byte a word of `$D23C` points at |
   * | 3 `$C210` | as 0, the room is not built again (`$F6CC`) |
   * | 4 `$BFAA` | Wally stands: no jump, no fall, the phase 0 |
   * | 5, 6, 7, 13, 15, 17 | a stream printed into the buffer and onto the screen |
   * | 8 `$C0CD`, 18 `$C095` | a picture in the panel |
   * | 9 `$BFC0`, 10 `$BFCA` | bit 7 of such a byte off |
   * | 11 `$BFFE` | the effect 8 twice |
   * | 12 `$BFD4` | a stream printed into the buffer only |
   * | 14 `$BFDC` | an object out of the pocket it is in |
   * | 16 `$C296` | a puzzle solved: the water in the panel two lines up |
   *
   * ? The action 2 (`$BF98`: a jump to the address such a word holds) is
   * in no script, and every word of the table is an address of data.
   * @returns {number} HL: behind the `$FE`.
   */
  actionsBF2E(hl) {
    var memory = this.memory;
    for (;;) {
      var a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      var de;
      switch (a) {
        case 0xFE:
          return hl;
        case 0x03:
          memory[0xF6CC] = 0x01;
          // falls through
        case 0x00:
          hl = this.gotoC1EA(hl);
          break;
        case 0x01:
          de = this.word6C03(hl);
          memory[de] = memory[(hl+1) & 0xFFFF];
          hl = (hl+2) & 0xFFFF;
          break;
        case 0x04:
          memory[0xF6A8] = 0x00;
          memory[0xF6B6] = 0x00;
          memory[0xF6A7] = 0x00;
          break;
        case 0x05:
          this.printC015(0x764F, 0x0E, 0x0E);
          break;
        case 0x06:
          this.printC015(0x7B7B, 0x09, 0x0F);
          break;
        case 0x07:
          memory[0xF6F4] = 0x07;
          this.printC015(0x7858, 0x06, 0x05);
          break;
        case 0x08:
          this.panelC0CD();
          break;
        case 0x09:
        case 0x0A:
          de = this.word6C03(hl);
          hl = (hl+1) & 0xFFFF;
          memory[de] &= 0x7F;
          break;
        case 0x0B:
          this.sound(0xA741, 0x08);
          this.sound(0xA741, 0x08);
          break;
        case 0x0C:
          // `$C03B`: into the buffer only
          this.setWord(0xC036, 0x708A);
          this.setWord(0xC033, 0x0B17);
          this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_BUFFER);
          this.print(0x708A, 0x0B, 0x17, 0x17);
          this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
          break;
        case 0x0D:
          this.printC015(0x7659, 0x0D, 0x10);
          break;
        case 0x0E:
          a = memory[hl];
          hl = (hl+1) & 0xFFFF;
          if (memory[0xB934] == a) {
            memory[0xB934] = 0xFF;
            memory[0xF6E1] = 0x01;
          } else if (memory[0xB935] == a) {
            memory[0xB935] = 0xFF;
            memory[0xF6E1] = 0x01;
          }
          break;
        case 0x0F:
          this.printC015(0x7666, 0x0C, 0x0F);
          break;
        case 0x10:
          this.solvedC29F();
          this.solvedC29F();
          break;
        case 0x11:
          this.printC015(0x6C5C, 0x0B, 0x00);
          break;
        case 0x12:
          this.panelC095();
          break;
        default:
          throw new Error('GameLogic: the action '+a+' at $'+hl.toString(16));
      }
    }
  } // actionsBF2E

  /**
   * ★ `$C1EA`: Wally into another room. The room he leaves is kept in
   * `$F6BC`.
   * @returns {number} HL behind the three bytes.
   */
  gotoC1EA(hl) {
    var memory = this.memory;
    memory[0xF6BC] = memory[0xF6CD];
    memory[0xF6CD] = memory[hl];
    var a = memory[(hl+1) & 0xFFFF];
    if (a != 0xFC) {
      memory[0xF6AB] = a;
    }
    a = memory[(hl+2) & 0xFFFF];
    if (a != 0xFC) {
      memory[0xF6AC] = a;
    }
    this.turnCEA5();
    this.enterCEDC();
    return (hl+3) & 0xFFFF;
  } // gotoC1EA

  /**
   * ★ `$CEA5`: Wally turned towards the middle of the room he enters —
   * not in rooms 8-12, 14 and 20. A jump goes on in the direction he had.
   */
  turnCEA5() {
    var memory = this.memory;
    memory[0xF6B6] = 0x00;
    var room = memory[0xF6CD];
    if ((room >= 0x08 && room < 0x0D) || room == 0x0E || room == 0x14) {
      return;
    }
    if (memory[0xF6A8] !== 0) {
      memory[0xF6AF] = memory[0xF6B0];
    }
    if (memory[0xF6AB] < 0x87) {
      if (memory[0xB932] === 0) {
        this.mirrorE0FE(0x00);
      }
    } else if (memory[0xB932] !== 0) {
      this.mirrorE0FE(memory[0xB932]);
    }
  } // turnCEA5

  /**
   * ★ `$CEDC`: the state of a room entered — the flags of the room nought,
   * the limits of walking `$02`-`$E7`, and the room built and wiped in
   * (`$D53F`) unless the action says not to (`$F6CC`).
   */
  enterCEDC() {
    var memory = this.memory;
    memory[0xF6AA] = 0x00;
    memory[0xF6DA] = 0x00;
    memory[0xF6A7] = 0x00;
    memory[0xF6D7] = 0x00;
    memory[0xF6D5] = 0x00;
    memory[0xF6D9] = 0x00;
    memory[0xF6DC] = 0x00;
    this.setWord(0xB93F, 0xE702);
    if (memory[0xF6CC] === 0) {
      memory[0xF6C4] = 0x00;
      this.roomD53F();
    }
    memory[0xF6CC] = 0x00;
    memory[0xF6E5] = 0x00;
    this.setWord(0xB944, 0xF700);
    memory[0xB946] = 0x96;
    this.setWord(0xDDED, 0x6832);
    this.setWord(0xB956, 0x1CC0);
    memory[0xF6C7] = 0x00;
    this.setWord(0xB94F, 0xFB00);
  } // enterCEDC

  /**
   * ★ `$C015`: a stream printed at a cell twice — into the buffer and
   * onto the screen. The stream and the cell are kept in the operands of
   * `$C032`.
   */
  printC015(stream, row, column) {
    this.setWord(0xC036, stream);
    this.setWord(0xC033, (row << 8) | column);
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_BUFFER);
    this.print(stream, row, column, column);
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
    this.print(stream, row, column, this.c);
  } // printC015

  /**
   * ★ `$C0CD` (the action 8): a frame and two sprites of the set `$B850`
   * in the panel, at `$F0`, `$88`.
   */
  panelC0CD() {
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
    this.print(0xC084, 0x11, 0x1E, 0x06);
    this.setWord(RoomRenderer.SPRITES, 0xB850);
    this.setWord(0xF6F7, 0x88F0);
    this.spriteA624(0x03);
    this.memory[0xF6F8] = 0x98;
    this.spriteA624(0x04);
  } // panelC0CD

  /**
   * ★ `$C095` (the action 18): likewise at `$D8`, `$88`, and the stream
   * `$C08C` at the cell 0, `$1A`.
   */
  panelC095() {
    this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
    this.print(0xC084, 0x11, 0x1B, 0x45);
    this.setWord(RoomRenderer.SPRITES, 0xB850);
    this.setWord(0xF6F7, 0x88D8);
    this.spriteA624(0x05);
    this.memory[0xF6F8] = 0x98;
    this.spriteA624(0x06);
    this.printC015(0xC08C, 0x00, 0x1A);
  } // panelC095

  /**
   * ★ `$C29F`: a part of the game solved — the count `$F6A6` one up (the
   * percentage of the end), the next line of the water in the panel's
   * window (eight bytes from `($C292)` to `($C294)`, a line of the screen
   * down), and the sound `$A91E`.
   */
  solvedC29F() {
    var memory = this.memory;
    memory[0xF6A6] = (memory[0xF6A6]+1) & 0xFF;
    var hl = this.word(0xC292);
    var de = this.word(0xC294);
    for (var i = 0; i < 8; i++) {
      memory[(de+i) & 0xFFFF] = memory[(hl+i) & 0xFFFF];
    }
    this.setWord(0xC292, hl+8);
    this.setWord(0xC294, this.downA85D(de));
    this.sound(0xA91E, 0x00);
  } // solvedC29F

  // ----------------------------------------------------------------- Wally

  /**
   * ★ `$D821`: is there a floor under Wally? The room's list of platforms
   * (`$D7ED`, chosen by `$D7CC`): the line of his feet, and from which
   * point to which. `$F6A7` is 1 when there is none. Climbing (the state
   * 1) needs none.
   */
  floorD821() {
    var memory = this.memory;
    if (memory[0xF6C4] == 0x01) {
      memory[0xF6A7] = 0x00;
      return;
    }
    memory[0xF6A7] = 0x01;
    var hl = this.skipD4B1(0xD7ED, memory[(0xD7CC+memory[0xF6CD]) & 0xFFFF]);
    var line = (memory[0xF6AC]+0x20) & 0xFF;
    var x = (memory[0xF6AB]+0x0A) & 0xFF;
    for (;;) {
      var a = memory[hl];
      if (a == 0xFF) {
        return;
      }
      if (a == line && x >= memory[(hl+1) & 0xFFFF] && x < memory[(hl+2) & 0xFFFF]) {
        memory[0xF6A7] = 0x00;
        return;
      }
      hl = (hl+3) & 0xFFFF;
    }
  } // floorD821

  /**
   * ★ `$C3E8`: Wally moves. Falling (the state 2) he goes down to the
   * next line divisible by four, pulled up (3) four lines up. Otherwise:
   * the floor under him, a jump that goes on, a fall where there is no
   * floor, a new jump, and walking — right has the say over left; he is
   * turned (`$E0FE` mirrors his 18 phases) when he changes direction.
   */
  wallyC3E8() {
    var memory = this.memory;
    if (memory[0xF6C4] == 0x02) {
      memory[0xF6AC] = ((memory[0xF6AC] & 0xFC)+0x04) & 0xFF;
      return;
    }
    if (memory[0xF6C6] !== 0) {
      return;
    }
    if (memory[0xF6C4] == 0x03) {
      memory[0xF6AC] = (memory[0xF6AC]-0x04) & 0xFF;
      return;
    }
    this.floorD821();
    if (memory[0xF6A8] !== 0) {
      this.jumpC4A4();
      return;
    }
    if (memory[0xF6A7] !== 0) {
      if (memory[0xF6D6] === 0) {
        memory[0xF6AC] = ((memory[0xF6AC] & 0xFC)+0x04) & 0xFF;
        return;
      }
      memory[0xF6AC] = (memory[0xF6AC]+0x02) & 0xFF;
    } else if (memory[0xF6E4] === 0 && this.jumpD6B2() !== 0) {
      // `$C48F`: a new jump, in the direction he walks or walked last
      if (memory[0xF6AF] === 0) {
        memory[0xF6AF] = memory[0xF6B0];
      }
      memory[0xF6A8] = 0x01;
      memory[0xF6AE] = 0x00;
      this.jumpC4A4();
      return;
    }
    memory[0xF6AF] = 0x00;
    var direction;
    if (this.rightD5DD() !== 0) {
      if (memory[0xB932] === 0) {
        this.mirrorE0FE(0x00);
      }
      direction = 0x01;
    } else {
      if (this.leftD67A() === 0) {
        return;
      }
      if (memory[0xB932] !== 0) {
        this.mirrorE0FE(memory[0xB932]);
      }
      direction = 0xFF;
    }
    memory[0xF6AF] = direction;
    memory[0xF6B0] = direction;
    this.walkC54A();
  } // wallyC3E8

  /**
   * ★ `$C4A4`: a step of a jump — 12 steps out of the table `$C46B`: the
   * points sideways, the lines (four up six times, then four down) and the
   * phase. A jump on its way down ends where there is a floor.
   */
  jumpC4A4() {
    var memory = this.memory;
    var right = memory[0xF6AF] == 0x01;
    if (right ? memory[0xB932] === 0 : memory[0xB932] !== 0) {
      this.mirrorE0FE(memory[0xB932]);
    }
    var hl = (0xC46B+memory[0xF6AE]*3) & 0xFFFF;
    var e = memory[hl], d = memory[(hl+1) & 0xFFFF], b = memory[(hl+2) & 0xFFFF];
    if (d == 0x04 && memory[0xF6A7] === 0) {
      memory[0xF6A8] = 0x00;
      memory[0xF6B6] = 0x00;
      return;
    }
    memory[0xF6AC] = (memory[0xF6AC]+d) & 0xFF;
    var x;
    if (right) {
      x = (memory[0xF6AB]+e) & 0xFF;
      if (x >= memory[0xB940]) {
        x = (memory[0xB940]-1) & 0xFF;
      }
    } else {
      x = (memory[0xF6AB]-e) & 0xFF;
      if (x < memory[0xB93F]) {
        x = memory[0xB93F];
      }
    }
    memory[0xF6AB] = x;
    memory[0xF6B6] = b;
    memory[0xF6AE] = (memory[0xF6AE]+1) & 0xFF;
    if (memory[0xF6AE] == 0x0C) {
      memory[0xF6A8] = 0x00;
    }
  } // jumpC4A4

  /**
   * ★ `$C54A`: a step of two points in the direction `$F6AF`, within the
   * limits `($B93F)`; the six phases of walking in turn.
   */
  walkC54A() {
    var memory = this.memory;
    var phase = (memory[0xF6B6]+1) & 0xFF;
    memory[0xF6B6] = phase < 0x06 ? phase : 0x00;
    var x;
    if (memory[0xF6AF] == 0xFF) {
      x = (memory[0xF6AB]-0x02) & 0xFF;
      if (x < memory[0xB93F]) {
        x = memory[0xB93F];
      }
    } else {
      x = (memory[0xF6AB]+0x02) & 0xFF;
      if (x >= memory[0xB940]) {
        x = (memory[0xB940]-1) & 0xFF;
      }
    }
    memory[0xF6AB] = x;
  } // walkC54A

  /**
   * ★ `$D6EE`: climbing and swimming, where the room's routine allows it
   * (`$F6D6`). Up takes him two lines up (the state 1, the phases 13-16);
   * without it he keeps the phase, and above the line `$58` the pockets
   * are not read (`$F6E2`).
   */
  climbD6EE() {
    var memory = this.memory;
    memory[0xF6E2] = 0x00;
    if (memory[0xF6D6] === 0 || memory[0xF6C6] !== 0) {
      return;
    }
    memory[0xF6A8] = 0x00;
    if (this.upD615() === 0) {
      memory[0xF6B6] = memory[0xB931];
      memory[0xF6C4] = 0x00;
      if (memory[0xF6AC] < 0x58) {
        memory[0xF6E2] = 0x01;
      }
      if (memory[0xF6AF] === 0) {
        return;
      }
    } else {
      memory[0xF6C4] = 0x01;
      memory[0xF6AC] = (memory[0xF6AC]-0x02) & 0xFF;
      memory[0xF6A8] = 0x00;
    }
    var phase = (memory[0xB931]+1) & 0xFF;
    if (phase == 0x11) {
      phase = 0x0D;
    }
    memory[0xB931] = phase;
    memory[0xF6B6] = phase;
  } // climbD6EE

  // ------------------------------------------------------------- the arrow

  /**
   * ★ `$DF4B`: the arrow of the bow (the object 14 in a pocket, the key
   * up). It flies eight points a pass in the direction Wally faced, from
   * the point `$0A` to `$E8`; 20 passes go by before the next one. Not in
   * rooms 8-12, 18 and 23, not while Wally loses a life or climbs. In
   * room 4 an arrow that gets to the point `$B4` sets `$F6EA`.
   */
  arrowDF4B() {
    var memory = this.memory;
    if (memory[0xF6E5] === 0) {
      var room = memory[0xF6CD];
      if ((room < 0x0D && room >= 0x08) || room == 0x12 || room == 0x17) {
        return;
      }
      if (memory[0xF6E7] !== 0) {
        memory[0xF6E7]--;
        return;
      }
      if ((memory[0xF6C6] | memory[0xF6D6]) !== 0) {
        return;
      }
      if (memory[0xB935] != 0x0E && memory[0xB934] != 0x0E) {
        return;
      }
      if (this.upD615() === 0) {
        return;
      }
      memory[0xF6B9] = memory[0xB932];
      memory[0xF6EE] = (memory[0xF6AB]+0x04) & 0xFF;
      memory[0xF6EF] = (memory[0xF6AC]+0x06) & 0xFF;
      memory[0xF6E5] = 0x01;
    }
    var x = (memory[0xF6EE]+(memory[0xF6B9] !== 0 ? 0x08 : 0xF8)) & 0xFF;
    if (x < 0xE8 && x >= 0x0A) {
      memory[0xF6EE] = x;
      this.setWord(0xF6F7, this.word(0xF6EE));
      this.setWord(RoomRenderer.SPRITES, 0xAA10);
      this.spriteE3FD(memory[0xF6B9]);
      if (memory[0xF6CD] != 0x04 || memory[0xF6EA] !== 0 || memory[0xF6EE] < 0xB4) {
        return;
      }
      memory[0xF6EA] = 0x01;
    }
    memory[0xF6E5] = 0x00;
    memory[0xF6E7] = 0x14;
  } // arrowDF4B

  // ----------------------------------------------------------- the pockets

  /**
   * ★ `$C0FF`: the pockets, and the sound `$A8EE` when one of them
   * changed.
   */
  pocketsC0FF() {
    var memory = this.memory;
    var first = memory[0xB934], second = memory[0xB935];
    this.pocketsC116();
    if (memory[0xB935] != second || memory[0xB934] != first) {
      this.sound(0xA8EE, 0x00);
    }
  } // pocketsC0FF

  /**
   * ★ `$C116`: keys 1 and 2, each newly pressed — only when Wally stands
   * on a floor (no jump, no fall, no climbing, no loss of a life).
   */
  pocketsC116() {
    var memory = this.memory;
    if (memory[0xF6E2] !== 0) {
      return;
    }
    if ((memory[0xF6C6] | memory[0xF6A7] | memory[0xF6A8] | memory[0xF6C4]) !== 0) {
      return;
    }
    if (this.pocketKey(this.controls.pick1, 0xF6BB) !== 0) {
      this.pocketC140(0xB934);
    }
    if (this.pocketKey(this.controls.pick2, 0xF6BD) !== 0) {
      this.pocketC140(0xB935);
    }
    this.stowPockets();
  } // pocketsC116

  /**
   * ? The remake's own control, not the original's (the operator,
   * 2027-01-02; the stick of the touch screen pulled down): one move for
   * both pockets. What the second pocket holds goes out — into the place
   * of the object Wally stands at, or down at his feet —, what the first
   * holds moves into the second and the object Wally stood at comes into
   * the first. It is the original's key of the second pocket (`$C140`)
   * and the two pockets changed over: the object put down is not looked
   * at again, so it cannot be taken in the same move. ★ Nothing moves when
   * the second pocket could not be emptied (four objects lie in the room).
   * A new press only, as the original's keys; the flag is the remake's.
   */
  stowPockets() {
    var memory = this.memory;
    if (!this.controls.stow) {
      this.stowHeld = false;
      return;
    }
    if (this.stowHeld) {
      return;
    }
    this.stowHeld = true;
    var second = memory[0xB935];
    this.pocketC140(0xB935);
    if (second !== 0xFF && memory[0xB935] === second) {
      return;
    }
    var taken = memory[0xB935];
    memory[0xB935] = memory[0xB934];
    memory[0xB934] = taken;
    this.pocketsD436();
  } // stowPockets

  /**
   * ★ `$C140`: a pocket's key. The first object of the room Wally stands
   * at is taken (`$C192`); with none, what the pocket holds is put down at
   * his feet — on the side he faces — unless four objects lie in the room
   * already (`$F6F5`).
   * @param {number} ix - The pocket: `$B934` or `$B935`.
   */
  pocketC140(ix) {
    var memory = this.memory;
    for (var hl = 0xFF80; hl < 0xFF80+0x14*4; hl += 4) {
      if ((memory[hl+1] & 0x80) === 0 && memory[hl] == memory[0xF6CD] && this.takeC192(hl, ix)) {
        return;
      }
    }
    if (memory[0xF6F5] >= 0x04) {
      return;
    }
    var object = memory[ix];
    if (object == 0xFF) {
      return;
    }
    var entry = (0xFF7E+((object << 2) & 0xFF)) & 0xFFFF;
    memory[entry] = ((memory[0xF6AB] & 0xF8)+((memory[0xB932] << 3) & 0xFF)) & 0xFF;
    memory[(entry+1) & 0xFFFF] = ((memory[0xF6AC] & 0xF8)+0x10) & 0xFF;
    memory[(entry+2) & 0xFFFF] = memory[0xF6CD];
    memory[ix] = 0xFF;
    this.pocketsD436();
  } // pocketC140

  /**
   * ★ `$C192`: the object at HL (its room in the table `$FF7E`) is taken
   * when Wally stands at it: his point from 14 to the left of the object's
   * to 13 to the right, the object's line 1 to 32 below his. What the
   * pocket held is left in its place.
   * @returns {boolean} Taken — ★ the routine then returns past its caller.
   */
  takeC192(hl, ix) {
    var memory = this.memory;
    if (((memory[0xF6AB]-memory[hl-2]-0x0E) & 0xFF) < 0xE4) {
      return false;
    }
    if (((memory[0xF6AC]-memory[hl-1]) & 0xFF) < 0xE0) {
      return false;
    }
    var held = memory[ix];
    if (held != 0xFF) {
      var entry = (0xFF7E+((held << 2) & 0xFF)) & 0xFFFF;
      memory[entry] = memory[hl-2];
      memory[(entry+1) & 0xFFFF] = memory[hl-1];
      memory[(entry+2) & 0xFFFF] = memory[0xF6CD];
    }
    memory[hl] = 0xFF;
    memory[ix] = memory[hl+1];
    this.pocketsD436();
    return true;
  } // takeC192

  // ------------------------------------------------------------- the panel

  /**
   * ★ `$C39C`: the eyes of the figure in the panel (two bytes at `$559C`
   * and `$559F`, and two lines below them). While Wally walks they are
   * open; when he has stood for 150 passes they close for three passes in
   * every six. Not with `$F6F0` or `$F6F1` set.
   */
  eyesC39C() {
    var memory = this.memory;
    if ((memory[0xF6F0] | memory[0xF6F1]) !== 0) {
      return;
    }
    var d = 0x00, e = 0x63;
    if (memory[0xF6AF] !== 0) {
      memory[0xF6C0] = 0x00;
      memory[0xF6BF] = 0x00;
    } else {
      if (memory[0xF6C0] < 0x96) {
        memory[0xF6C0]++;
        return;
      }
      var a = (memory[0xF6BF]+1) & 0xFF;
      memory[0xF6BF] = a;
      if (a >= 0x06) {
        memory[0xF6BF] = 0x00;
      } else if (a == 0x03) {
        d = 0x03;
        e = 0x60;
      } else {
        return;
      }
    }
    memory[0x559C] = d;
    memory[0x579C] = e;
    memory[0x559F] = d;
    memory[0x579F] = e;
  } // eyesC39C

  /**
   * ★ `$D3C8`: the running text — every other pass the next character of
   * the text `($B937)` at the right end of the panel's window (16 x 16 out
   * of the ROM's font; a space is left to the scroll). 15 characters
   * before the count `$F6C5` runs out the text goes on with 15 spaces
   * (`$D38E`), which roll it out of the window.
   */
  textD3C8() {
    var memory = this.memory;
    if (memory[0xF6C5] === 0) {
      return;
    }
    var a = (memory[0xB936]+1) & 0xFF;
    if (a != 0x02) {
      memory[0xB936] = a;
      return;
    }
    var hl = this.word(0xB937);
    a = memory[hl];
    this.setWord(0xB937, hl+1);
    if (a != 0x20) {
      this.setWord(RoomRenderer.FONT, RoomRenderer.ROM_FONT);
      // `$A7F2`: `$A7F1` without its INC E
      this.charA7F1(a, 0x16, 0x1D, 0x00);
    }
    memory[0xF6C5]--;
    if (memory[0xF6C5] == 0x0F) {
      this.setWord(0xB937, 0xD38E);
    }
    memory[0xB936] = 0x00;
  } // textD3C8

  /**
   * ★ `$D284`: the running text a character to the left — 14 lines of the
   * screen (the table `$A41F`), 30 bytes each, and a nought at the end.
   */
  scrollD284() {
    var memory = this.memory;
    if (memory[0xF6C5] === 0) {
      return;
    }
    for (var ix = 0xA41F; ix < 0xA41F+0x0E*2; ix += 2) {
      var line = this.word(ix);
      var to = (line & 0xFF00) | ((line+1) & 0xFF);
      var from = (to & 0xFF00) | ((to+1) & 0xFF);
      for (var i = 0; i < 30; i++) {
        memory[(to+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
      }
      memory[(from+29) & 0xFFFF] = 0x00;
    }
  } // scrollD284

  // ------------------------------------------------------------- the sound

  /**
   * ★ `$B9C9`: the sound of the steps — the effect 5 every third pass
   * Wally walks on a floor; only with the tune off.
   */
  stepsB9C9() {
    var memory = this.memory;
    if ((memory[0xF6FA] & 0x80) === 0) {
      return;
    }
    if ((memory[0xF6D6] | memory[0xF6C4] | memory[0xF6A8] | memory[0xF6A7]) !== 0) {
      return;
    }
    if (memory[0xF6AF] === 0) {
      return;
    }
    var a = (memory[0xF6A9]+1) & 0xFF;
    memory[0xF6A9] = a;
    if (a != 0x03) {
      return;
    }
    memory[0xF6A9] = 0x00;
    this.sound(0xA741, 0x05);
  } // stepsB9C9

  /**
   * ★ `$F4D1`: the tune of the game — every other pass two notes out of
   * `($F4CE)` (`$FE` is a rest, `$FF` the end: from `$F518` again). Bit 7
   * of `$F6FA` turns it off.
   */
  musicF4D1() {
    var memory = this.memory;
    var a = memory[0xF6FA];
    if ((a & 0x80) !== 0) {
      return;
    }
    a = (a+1) & 0xFF;
    memory[0xF6FA] = a;
    if (a != 0x02) {
      return;
    }
    memory[0xF6FA] = 0x00;
    var hl = this.word(0xF4CE);
    if (memory[hl] == 0xFF) {
      hl = 0xF518;
      this.setWord(0xF4CE, hl);
    }
    for (var voice = 0; voice < 2; voice++) {
      a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      this.setWord(0xF4CE, hl);
      if (a != 0xFE) {
        memory[0xF4CA] = a;
        memory[0xF4B2] = a;
        this.toneF49C();
      }
    }
  } // musicF4D1

  /**
   * ★ `$F49C`: a note — 1024 turns of a loop that counts `$F4CA` down and
   * flips the speaker (bit 4 of `$F4CC`) when it gets to nought, starting
   * it again from the note (the operand `$F4B2`). The two bytes go on
   * where the last note left them. ★ M6: with `beeper` there, the writes
   * of port `$FE` and the T states — a turn that flips the speaker takes
   * 46 T, any other 55, and the game stands for those 56 or so thousand.
   */
  toneF49C() {
    var memory = this.memory;
    this.sound(0xF49C, memory[0xF4CA]);
    var run = this.beeper;
    var writes = run ? run.writes : null;
    var from = writes ? writes.length : 0;
    // PUSH AF / PUSH BC / PUSH HL / LD A,($F4CA) / LD L,A / LD A,($F4CC) /
    // LD BC,$0004 / LD H,$10
    var t = run ? run.t+80 : 0;
    var l = memory[0xF4CA];
    var a = memory[0xF4CC];
    for (var i = 0; i < 0x400; i++) {
      l = (l-1) & 0xFF;
      if (l === 0) {
        a ^= 0x10;
        l = memory[0xF4B2];
        if (writes) {
          // DEC L / JR NZ / XOR H / OUT ($FE),A / LD L,n
          writes.push(t+15, a);
        }
        t += 33;
      } else {
        // DEC L / JR NZ,$F4C3 / four NOPs / JP $F4B3
        t += 42;
      }
      // DJNZ, and after every 256th DEC C / JR NZ
      t += (i & 0xFF) != 0xFF ? 13 : i != 0x3FF ? 24 : 19;
    }
    memory[0xF4CC] = a;
    memory[0xF4CA] = l;
    if (run) {
      // LD ($F4CC),A / LD A,L / LD ($F4CA),A / POP HL / POP BC / POP AF / RET
      run.t = t+70;
      // ? which of the writes are the tune's (`tune`, when the caller keeps
      // it: from, to — places in `writes`): the remake has a volume of its
      // own for the music (the worker, audioManager.js hearFrame)
      if (run.tune) {
        run.tune.push(from, writes.length);
      }
    }
  } // toneF49C

  // ------------------------------------------------------------ the beeper

  /**
   * ★ `$A741`: the effect A — six bytes of the table `$A70B` (C, B, E, D,
   * L, H) and `$A76C` over them: C pulses whose half-wave is B less H
   * after each, D pulses of the half-wave as it is, E pulses of B more L
   * after each (the bytes wrap, and a count of nought is 256).
   * ★ The routine is a loop the program times itself, with the interrupts
   * off: the game stands for as long as the sound lasts.
   * @param {Object} run - `{t, writes}`.
   * @param {number} a - The effect, 0-8.
   */
  effectA741(run, a) {
    var memory = this.memory;
    var ix = 0xA70B+((a*6) & 0xFF);
    var c = memory[ix], b = memory[ix+1], e = memory[ix+2], d = memory[ix+3], l = memory[ix+4], h = memory[ix+5];
    // EXX / PUSH IX / PUSH AF / A times six / LD IX,$A70B / ADD IX,DE / six
    // LD r,(IX+d) / CALL $A76C
    run.t += 217;
    do {
      // LD A,B / SUB H / LD B,A / CALL $A785
      b = (b-h) & 0xFF;
      run.t += 29;
      this.pulseA785(run, b);
      // DEC C / JR NZ
      c = (c-1) & 0xFF;
      run.t += c ? 16 : 11;
    } while (c);
    do {
      run.t += 17;
      this.pulseA785(run, b);
      d = (d-1) & 0xFF;
      run.t += d ? 16 : 11;
    } while (d);
    do {
      // LD A,B / ADD A,L / LD B,A / CALL $A785
      b = (b+l) & 0xFF;
      run.t += 29;
      this.pulseA785(run, b);
      e = (e-1) & 0xFF;
      run.t += e ? 16 : 11;
    } while (e);
    // RET / POP AF / POP IX / EXX / RET
    run.t += 48;
  } // effectA741

  /**
   * ★ `$A785`: one pulse — `$10` and `$00` to port `$FE`, a `DJNZ` over B
   * after each (nought is 256 turns).
   */
  pulseA785(run, b) {
    var wait = ((b || 0x100)-1)*13+8;
    // LD A,$10
    run.t += 7;
    run.writes.push(run.t, 0x10);
    // OUT / PUSH BC / DJNZ / POP BC / XOR A
    run.t += 36+wait;
    run.writes.push(run.t, 0x00);
    // OUT / PUSH BC / DJNZ / POP BC / RET
    run.t += 42+wait;
  } // pulseA785

  /**
   * ★ `$A886`: a tone — the ROM's BEEPER copied into the program, with its
   * `JP (IX)` into a row of three NOPs: the half-wave is H rounds of 1024
   * T and L of four more each, DE + 1 waves. The speaker starts on.
   * @param {Object} run - `{t, writes}`.
   * @param {number} hl - The half-wave.
   * @param {number} de - The waves, less one.
   */
  beepA886(run, hl, de) {
    var h = hl >> 8;
    var fine = hl & 0x03;
    var l = (hl & 0xFF) >> 2;
    var t = run.t;
    var writes = run.writes;
    // the wait of `$A8A3`: C turns of 16 T, then B - 1 rounds of 63 turns
    var wait = function(b, c) {
      return (c || 0x100)*16+16+((b || 0x100)-1)*1024;
    };
    // PUSH HL / PUSH DE / LD IY,$0000 / LD A,L / SRL L / SRL L / CPL /
    // AND $03 / LD C,A / LD B,$00 / LD IX,$A89E / ADD IX,BC / XOR A, the
    // three NOPs, INC B / INC C
    t += 131+wait(1, 4-fine);
    var a = 0x00;
    // JP (IX) comes back over 3 - (~L & 3) of the NOPs, INC B / INC C
    var back = 4*fine+8;
    for (;;) {
      // XOR $10
      a ^= 0x10;
      t += 7;
      writes.push(t, a);
      // OUT ($FE),A / LD B,H / LD C,A / BIT 4,A
      t += 27;
      if (a) {
        // JR NZ / LD C,L / INC C / JP (IX)
        t += 28+back+wait((h+1) & 0xFF, (l+2) & 0xFF);
        continue;
      }
      // JR NZ / LD A,D / OR E
      t += 15;
      if (de === 0) {
        // JR Z
        t += 12;
        break;
      }
      // JR Z / LD A,C / LD C,L / DEC DE / JP (IX)
      de--;
      t += 29+back+wait((h+1) & 0xFF, (l+1) & 0xFF);
    }
    // POP DE / POP HL / RET
    run.t = t+30;
  } // beepA886

  /**
   * ★ `$A8EE`: a pocket has changed — 32 tones of two waves (the tone
   * leaves A at nought, so every one is HL = `$0100`).
   */
  pocketsA8EE(run) {
    // XOR A / LD B,$20
    run.t += 11;
    for (var b = 0x20; b > 0; b--) {
      // LD DE,$0001 / PUSH BC / LD L,A / LD H,$01 / CALL $A886
      run.t += 49;
      this.beepA886(run, 0x0100, 0x0001);
      // POP BC / DJNZ
      run.t += b > 1 ? 23 : 18;
    }
    run.t += 10;
  } // pocketsA8EE

  /**
   * ★ `$A91E`: a puzzle solved — tones of 61 waves going up, the half-wave
   * from `$01F4` down by 50 while its high byte is not nought (five of
   * them).
   */
  solvedA91E(run) {
    // LD HL,$01F4 / LD DE,$003C
    run.t += 20;
    var hl = 0x01F4;
    do {
      // CALL $A886
      run.t += 17;
      this.beepA886(run, hl, 0x003C);
      // LD BC,$FFCE / ADD HL,BC / XOR A / OR H / JR NZ
      hl = (hl+0xFFCE) & 0xFFFF;
      run.t += 29+((hl >> 8) ? 12 : 7);
    } while (hl >> 8);
    run.t += 10;
  } // solvedA91E

  /**
   * ★ `$A8FF`: the noise of room 16 — 256 pulses, and the two halves of
   * each are as long as **the bytes of the ROM** `$0000`-`$00FF` say (16 T
   * a turn of `DEC C / JR NZ`, nought is 256 turns). The bytes come with
   * the sound's data (data/zx/sound.json).
   */
  noiseA8FF(run) {
    var memory = this.memory;
    // LD HL,$0000 / LD B,$00
    run.t += 17;
    for (var hl = 0x0000; hl < 0x0100; hl++) {
      var wait = (memory[hl] || 0x100)*16-5;
      // PUSH BC / XOR A / three RRCA / SET 4,A
      run.t += 35;
      run.writes.push(run.t, 0x10);
      // OUT / LD C,(HL) / the wait / RES 4,A
      run.t += 26+wait;
      run.writes.push(run.t, 0x00);
      // OUT / LD C,(HL) / the wait / INC HL / POP BC / DJNZ
      run.t += 34+wait+(hl < 0xFF ? 13 : 8);
    }
    run.t += 10;
  } // noiseA8FF

  // ---------------------------------------------------------- the wanderer

  /**
   * ★ `$DF0D`: the wanderer (★ M5: who he is) goes on by `($B955)` points
   * a pass whether he is in Wally's room or not. Over an edge he comes
   * into the next room of his list (`$DF08`: rooms 1, 29 and 30, `$FF` at
   * both ends) at the other edge; at an end of the list he turns round —
   * his sprites `$AF70` (`$180` bytes) are mirrored.
   */
  wandererDF0D() {
    var memory = this.memory;
    var b = memory[0xB955];
    var a = (memory[0xB953]+b) & 0xFF;
    var c;
    if (a >= 0xE6) {
      c = 0x06;
    } else if (a < 0x02) {
      c = 0xE4;
    } else {
      memory[0xB953] = a;
      return;
    }
    var hl = (this.word(0xB951)+((b & 0x80) !== 0 ? 0xFFFF : 0x0001)) & 0xFFFF;
    if (memory[hl] != 0xFF) {
      this.setWord(0xB951, hl);
      memory[0xB953] = c;
      return;
    }
    memory[0xB955] = (-b) & 0xFF;
    this.mirrorE11D(0xAF70, 0x0180);
  } // wandererDF0D

  /**
   * ★ `$E11D`: sprites three bytes wide mirrored through the table of
   * mirrored bytes `$6B00`.
   * @param {number} de - The first byte.
   * @param {number} bc - The count of bytes, a multiple of three.
   */
  mirrorE11D(de, bc) {
    var memory = this.memory;
    for (; bc > 0; bc -= 3) {
      var first = memory[de];
      memory[(de+1) & 0xFFFF] = memory[0x6B00 | memory[(de+1) & 0xFFFF]];
      memory[de] = memory[0x6B00 | memory[(de+2) & 0xFFFF]];
      memory[(de+2) & 0xFFFF] = memory[0x6B00 | first];
      de = (de+3) & 0xFFFF;
    }
  } // mirrorE11D

} // GameLogic

/** what {@link GameLogic#exit} throws */
GameLogic.EXIT = {exit: true};
/**
 * ? Wally's colours point by point (COLOURS: NO CLASH; the operator,
 * 2026-12-25) are data: `data/zx/colours.json`, in the format of svision's
 * sprite editor (`/spriteEditor`) — the pictures as rows of characters of
 * its palette. Here the characters of that palette and the attribute each
 * of them is: the ink and BRIGHT. tools/mkcolours.mjs holds the palette
 * and the shape of the pictures.
 */
GameLogic.COLOUR_PENS = {
  'k': 0x00, 'b': 0x01, 'r': 0x02, 'm': 0x03, 'g': 0x04, 'c': 0x05, 'y': 0x06, 'w': 0x07,
  'B': 0x41, 'R': 0x42, 'M': 0x43, 'G': 0x44, 'C': 0x45, 'Y': 0x46, 'W': 0x47
};

// his colour where the display has none of the file's (his points seen
// past an object or scenery in front of him)
GameLogic.WALLY_BODY = 0x06;

/**
 * ? The sprites' own colours for COLOURS: NO CLASH (the operator, 2026-12-19):
 * the set `($E409)` in hex and the sprite's number -> the attribute, ink
 * and BRIGHT. ★ The original gives the animals and the devices no colour.
 * The table is the remake's: tools/spritecolours.mjs fills it with the
 * colour each sprite is in most often in the original's pictures, and it
 * may be changed by hand.
 *
 * The keys, the first one found counts (the room in decimal, as the
 * readout in the border shows it): `'room:SET:number'`, `'room:SET'`,
 * `'SET:number'`, `'SET'` — so a sprite may have another colour in one
 * room: `'24:A990': 0x44`.
 */
GameLogic.SPRITE_COLOURS = {
  '9B8D:0': 0x46, '9B8D:1': 0x46, '9B8D:2': 0x46, '9B8D:3': 0x46, '9B8D:4': 0x43, '9C2D:0': 0x47,
  'A1BD:0': 0x06, 'A1BD:1': 0x06, 'A6CB:0': 0x46, 'A6CB:1': 0x46, 'A930:0': 0x47, 'A950:0': 0x46,
  'A950:1': 0x46, 'A990:0': 0x06, 'A990:1': 0x06, 'A990:2': 0x06, 'A990:3': 0x46, 'AA10:0': 0x46,
  'AA10:1': 0x46, 'AB90:0': 0x46, 'ABB0:0': 0x46, 'ABB0:1': 0x46, 'ABF0:0': 0x46, 'ABF0:1': 0x46,
  'AC30:0': 0x47, 'AC30:1': 0x47, 'AC30:4': 0x47, 'AC30:5': 0x47, 'ACF0:0': 0x46, 'AD50:0': 0x47,
  'AD50:1': 0x47, 'AD50:2': 0x47, 'AE70:0': 0x46, 'AE70:1': 0x46, 'AEB0:0': 0x04, 'AEB0:1': 0x04,
  'AEB0:2': 0x04, 'AEB0:3': 0x04, 'AEB0:4': 0x04, 'AEB0:5': 0x04, 'B0F0:0': 0x47, 'B0F0:1': 0x47,
  'B0F0:2': 0x47, 'B150:0': 0x45, 'B150:1': 0x45, 'B150:2': 0x45, 'B150:3': 0x45, 'B1D0:0': 0x46,
  'B1D0:1': 0x46, 'B1D0:2': 0x46, 'B230:0': 0x46, 'B230:1': 0x46, 'B230:2': 0x46, 'B230:3': 0x46,
  'B230:4': 0x46, 'B230:5': 0x46, 'B3B0:0': 0x44, 'B3B0:1': 0x44, 'B3B0:2': 0x44, 'B3B0:3': 0x44,
  'B3B0:4': 0x44, 'B3B0:5': 0x44, 'B470:0': 0x45, 'B470:1': 0x45, 'B470:2': 0x45, 'B4D0:0': 0x47,
  'B4D0:1': 0x47, 'B4D0:2': 0x47, 'B4D0:3': 0x47, 'B550:0': 0x45, 'B550:1': 0x45, 'B550:2': 0x45,
  'B5B0:0': 0x46, 'B5B0:1': 0x46, 'B730:0': 0x46, 'B730:1': 0x46, 'B730:2': 0x46, 'B850:0': 0x45,
  'B850:1': 0x45, 'B850:2': 0x45, 'B850:3': 0x46
};
/**
 * ? The own colour of a sprite ({@link GameLogic.SPRITE_COLOURS}).
 * @param {number} room
 * @param {number} set - The set `($E409)`.
 * @param {number} number - The sprite in it.
 * @returns {number|undefined} The attribute, or undefined when it has none.
 */
GameLogic.ownColour = function(room, set, number) {
  var table = GameLogic.SPRITE_COLOURS;
  var name = set.toString(16).toUpperCase();
  var keys = [room+':'+name+':'+number, room+':'+name, name+':'+number, name];
  for (var i = 0; i < keys.length; i++) {
    if (table[keys[i]] !== undefined) {
      return table[keys[i]];
    }
  }
  return undefined;
};
/**
 * ? The rooms in which the scenery printed over the sprites covers them
 * whole, as in the original ({@link GameLogic#spritesShown}, `behind`): in
 * decimal, as the readout in the border shows them. Everywhere else the
 * sprites are seen past it (the operator, 2026-12-20) — ★ room 0: the
 * signpost; room 29: the signpost and the grass Wally wades through.
 */
GameLogic.COVERED_ROOMS = [];
/**
 * ? The rooms in which the masks of the sprites are not shown black where
 * the paper has a colour ({@link GameLogic#spritesShown}, `holes`): in
 * decimal. ★ Rooms 18 and 23: Wally in the water has an edge of the water's blue.
 */
GameLogic.PAPER_MASK_ROOMS = [18, 23];
/**
 * ? The scenery shown without the clash of its attributes
 * ({@link GameLogic#sceneryShown}): the room (decimal) -> rules — the
 * cells of the character rows `rows` (first, last) the room gave the
 * attribute `from` are shown with `to`, their points in the ink `pen`;
 * `shape` are the attributes of the cells one shape is made of and `fill`
 * (optional) the ink of the empty points inside it.
 * ★ Rooms 18 and 23: the right sides of the mounds, magenta with blue inside, in
 * the bright blue of the water.
 */
GameLogic.RECOLOURED = {
  18: [{rows: [13, 14], from: 0x0B, to: 0x4B, pen: 0x03, shape: [0x4B, 0x0B], fill: 0x01}],
  23: [{rows: [13, 14], from: 0x0B, to: 0x4B, pen: 0x03, shape: [0x4B, 0x0B], fill: 0x01}]
};
/**
 * ? The cells of a room's scenery in front that cover the sprites whole
 * all the same: the room (decimal) -> [row, first column, last column] of
 * the cells. ★ Room 5: the two columns whole (heads, shafts, feet); rooms 6 and 13:
 * the chest; room 25: the board TRADING POST and its post;
 * room 29: the post of the signpost.
 */
GameLogic.COVERED_CELLS = {
  5: [[1, 5, 10], [1, 21, 26], [14, 5, 10], [14, 21, 26],
      [2, 6, 9], [2, 22, 25], [3, 6, 9], [3, 22, 25], [4, 6, 9], [4, 22, 25], [5, 6, 9], [5,
      22, 25], [6, 6, 9], [6, 22, 25], [7, 6, 9], [7, 22, 25], [8, 6, 9], [8, 22, 25], [9, 6,
      9], [9, 22, 25], [10, 6, 9], [10, 22, 25], [11, 6, 9], [11, 22, 25], [12, 6, 9], [12,
      22, 25], [13, 6, 9], [13, 22, 25]],
  6: [[12, 10, 14], [13, 10, 14], [14, 10, 14]],
  13: [[12, 9, 13], [13, 9, 13], [14, 9, 13]],
  25: [[5, 7, 12], [6, 7, 12], [7, 7, 12], [8, 7, 12],
       [10, 9, 10], [11, 9, 10], [12, 9, 10], [13, 9, 10], [14, 9, 10]],
  29: [[9, 12, 12], [10, 12, 12], [11, 12, 12], [12, 12, 12]]
};
/**
 * ? The sprites without a mask that get a silhouette with COLOURS: NO CLASH
 * ({@link GameLogic#silhouettesShown}): the keys as those of
 * GameLogic.SPRITE_COLOURS — 'room:SET:number', 'room:SET', 'SET:number',
 * 'SET' — and the kind: 'black', or 'paper' (the points are put out, so
 * they show the paper of their cells). ★ Room 3: the insects; the snail of
 * rooms 13 and 28; the fish of rooms 18 and 23 in the blue of the water;
 * the falling stones of room 24.
 */
GameLogic.SILHOUETTES = {'3:B1D0': 'black', 'A950': 'black', '18:ABB0': 'paper', '23:ABB0': 'paper',
                         '23:AE70': 'paper', '24:ABF0': 'black'};
GameLogic.silhouette = function(room, set, number) {
  var name = set.toString(16).toUpperCase();
  var keys = [room+':'+name+':'+number, room+':'+name, name+':'+number, name];
  for (var i = 0; i < keys.length; i++) {
    if (GameLogic.SILHOUETTES[keys[i]] !== undefined) {
      return GameLogic.SILHOUETTES[keys[i]];
    }
  }
  return undefined;
};
/** the count of the bits of a byte */
GameLogic.BITS = (function() {
  var bits = new Uint8Array(256);
  for (var i = 1; i < 256; i++) {
    bits[i] = bits[i >> 1]+(i & 1);
  }
  return bits;
})();

if (typeof self !== 'undefined') { self.GameLogic = GameLogic; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameLogic; }
