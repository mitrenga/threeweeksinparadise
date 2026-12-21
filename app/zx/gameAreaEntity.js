const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
// begin code

/**
 * The game's 256x192 picture: a ZX Spectrum video memory, panel included.
 *
 * ★ The original composes the game's area in a buffer (`$5B00`, 32 x 128
 * bytes, the attributes from `$F700`) and copies all of it to the screen
 * every pass (`$D50F`); the panel it prints straight into the video
 * memory. Every `frame` of the worker brings the 6912 bytes of the video
 * memory and this entity shows them. The memory, the painting, the FLASH
 * and the off-screen cache are svision's {@link ZXVideoRAMEntity} (R-003,
 * R-022).
 *
 * The frames are the original's video memory, put together by its own
 * routines over its memory (gameLogic.js over roomRenderer.js in the
 * worker).
 *
 * ? **Wally as a layer of his own** (a proposal, ZADANI chap. 10; the
 * same choice as Pyjamarama's). ★ The original gives Wally no colour of
 * his own in the picture: every pass it makes the ink of the cells he is
 * in bright yellow (`$C217`), and the scenery in those cells goes yellow
 * with him; its key 3 turns that off and he takes the colours of the room.
 * With COLOURS: NO CLASH (SETTINGS > DISPLAY, the default) the display gives
 * his cells back the attributes they had (`frame.wally.cells`) — which is
 * the original's picture with key 3 — and lays his own points over it in
 * his yellow through svision's ink plane (R-036, `frame.wally.points`).
 * COLOURS: ORIGINAL shows the video memory as it is. The worker's memory
 * is the original's either way; only what is shown differs.
 *
 * ? **The objects, the animals and the devices likewise** (the operator,
 * 2026-12-19; `frame.sprites`, GameLogic.spritesShown). ★ An object
 * colours its four cells, scenery and all (`$A451`): with COLOURS: NO CLASH
 * the cells get back what they had and only the object's points have its
 * colours. ★ An animal has no colour in the original — its points take the
 * ink of the cells it crosses, cell by cell: here it has a colour of its
 * own, always the same (GameLogic.SPRITE_COLOURS).
 *
 * ? **The masks are black everywhere** (the operator, 2026-12-19). ★ The
 * mask of a sprite rubs out the points around it: a black edge on black
 * paper, nothing to be seen where the paper has a colour (the red trunk of
 * room 0). With COLOURS: NO CLASH those points are lit in black ink
 * (`frame.sprites.holes`); COLOURS: ORIGINAL is the original's picture.
 *
 * ? **Scenery in front does not rub out** (the operator, 2026-12-19).
 * ★ The signpost of room 0 is printed over the bats and Wally as whole
 * characters: the empty points of its cells rub them out too. With
 * COLOURS: NO CLASH what of them is past the signpost's shape is lit again
 * (`frame.sprites.behind`).
 *
 * ? **The running text moves by points** (the operator, 2026-12-21;
 * SCROLLING: SMOOTH in SETTINGS > DISPLAY, the default; `?devSmooth=0`).
 * ★ The original moves the text of the panel a byte — half a character — a
 * pass (`$D284`: 14 lines, the columns 1 to 30) and the attributes hide the
 * two columns at its ends. A frame whose text has moved (`frame.text`) is
 * shown seven points back and moves to its place by points while the frame
 * stays (`holdMs`): the game steps as the original, the display makes the
 * places in between ({@link GameAreaEntity#animate}, called by the model's
 * loop). SCROLLING: STEPS shows the frames as they are.
 */
export class GameAreaEntity extends ZXVideoRAMEntity {

  constructor(parentEntity, x, y) {
    super(parentEntity, x, y, {col: 0, row: 0, cols: ScreenLayout.COLS, rows: ScreenLayout.ROWS});
    this.id = 'GameAreaEntity';
    this.videoRAM.enableInkPlane(true);
    // ? the running text by points: true / false of `?devSmooth`, null
    // follows SCROLLING of SETTINGS > DISPLAY
    this.smooth = null;
    // the lines of the text in the last frame, and the move going on:
    // {strip, since, ms, step}
    this.before = null;
    this.text = null;
  } // constructor

  /**
   * A frame of the worker; the running text of a frame that has moved it
   * starts its way by points.
   * @param {Object} data - The `frame` message (WORKER-PROTOCOL.md).
   */
  setFrame(data) {
    if (!data.screen) {
      return;
    }
    var smooth = this.smooth === null ? !(this.app.displayOptions && this.app.displayOptions.scrolling == 'steps') : this.smooth;
    var strip = smooth ? GameAreaEntity.strip(data.screen) : null;
    this.show(data);
    this.text = null;
    if (strip && data.text && !data.ending && this.before && GameAreaEntity.moved(this.before, strip)) {
      this.text = {strip: strip, since: GameAreaEntity.now(), ms: data.holdMs || data.passMs || 80, step: 0};
      this.animate();
    }
    this.before = strip;
  } // setFrame

  /**
   * The running text where it is by now: a point for every eighth of the
   * time its frame stays.
   * @returns {boolean} True when the picture has changed.
   */
  animate() {
    var text = this.text;
    if (!text) {
      return false;
    }
    var steps = GameAreaEntity.TEXT_STEPS;
    var step = Math.max(1, Math.min(steps, 1+Math.floor((GameAreaEntity.now()-text.since)/text.ms*steps)));
    if (step === text.step) {
      return false;
    }
    text.step = step;
    this.videoRAM.setPen(null);
    for (var line = 0; line < GameAreaEntity.TEXT_LINES.length; line++) {
      var bytes = GameAreaEntity.textLine(text.strip, line, step);
      var offset = GameAreaEntity.TEXT_LINES[line]+GameAreaEntity.TEXT_COLUMN;
      for (var i = 0; i < bytes.length; i++) {
        this.videoRAM.pokeOffset(offset+i, bytes[i]);
      }
    }
    this.invalidate();
    if (step === steps) {
      this.text = null;
    }
    return true;
  } // animate

  /**
   * The lines of the running text out of a video memory.
   * @param {Uint8Array} screen - The video memory.
   * @returns {Uint8Array} 14 lines of 30 bytes.
   */
  static strip(screen) {
    var width = GameAreaEntity.TEXT_WIDTH;
    var strip = new Uint8Array(GameAreaEntity.TEXT_LINES.length*width);
    GameAreaEntity.TEXT_LINES.forEach(function(offset, line) {
      var from = offset+GameAreaEntity.TEXT_COLUMN;
      strip.set(screen.subarray(from, from+width), line*width);
    });
    return strip;
  } // strip

  /**
   * Whether a text is the text before it a byte to the left (the two
   * bytes at the right end are the new character's).
   * @param {Uint8Array} before - {@link GameAreaEntity.strip} of the last frame.
   * @param {Uint8Array} strip - And of this one.
   * @returns {boolean}
   */
  static moved(before, strip) {
    var width = GameAreaEntity.TEXT_WIDTH;
    for (var line = 0; line < GameAreaEntity.TEXT_LINES.length; line++) {
      for (var i = 0; i < width-2; i++) {
        if (strip[line*width+i] !== before[line*width+i+1]) {
          return false;
        }
      }
    }
    return true;
  } // moved

  /**
   * A line of the text on its way: `step` points out of eight to the left
   * of where the last frame had it — the frame's line 8 - `step` points to
   * the right. What comes in at the left is under the black attribute.
   * @param {Uint8Array} strip - {@link GameAreaEntity.strip} of the frame.
   * @param {number} line - 0 to 13.
   * @param {number} step - 1 to 8; 8 is the frame's line.
   * @returns {Uint8Array} Its 30 bytes.
   */
  static textLine(strip, line, step) {
    var width = GameAreaEntity.TEXT_WIDTH;
    var bytes = new Uint8Array(width);
    var before = 0;
    for (var i = 0; i < width; i++) {
      var value = strip[line*width+i];
      bytes[i] = ((before << step) | (value >> (8-step))) & 0xFF;
      before = value;
    }
    return bytes;
  } // textLine

  /**
   * The picture of a frame: its video memory, Wally's layer and the layers
   * of the other sprites.
   * @param {Object} data - The `frame` message (WORKER-PROTOCOL.md).
   */
  show(data) {
    var colours = this.app.displayOptions ? this.app.displayOptions.colours : 'no clash';
    if (colours == 'original' || (!data.wally && !data.sprites && !data.scenery)) {
      this.restore(data.screen);
      return;
    }
    var points = data.wally ? GameAreaEntity.trueColours(data.screen, data.wally) : [];
    var sprites = data.sprites ? GameAreaEntity.trueSprites(data.screen, data.sprites) : {under: [], over: []};
    // ? the scenery without the clash: its cells' attributes last
    var scenery = data.scenery || {cells: [], layers: []};
    for (var n = 0; n < scenery.cells.length; n += 2) {
      data.screen[scenery.cells[n]] = scenery.cells[n+1];
    }
    this.restore(data.screen);
    this.paint(scenery.layers);
    // ? what the masks rubbed out of a coloured paper: black, as on black
    this.paint([{pen: 0x00, points: sprites.holes || []}]);
    // ? the silhouettes of the sprites that have no mask: black as well
    this.paint([{pen: 0x00, points: sprites.silhouettes || []}]);
    // ? and those of the paper's colour (the fish in the water): put out
    var cleared = sprites.cleared || [];
    this.videoRAM.setPen(null);
    for (var i = 0; i < cleared.length; i += 2) {
      this.videoRAM.pokeOffset(cleared[i], ~cleared[i+1] & 0xFF, 'and');
    }
    // ? what of the sprites is seen past the scenery printed over them
    this.paint(sprites.behind || []);
    // in the original's order: what is behind Wally, he, what is in front
    this.paint(sprites.under);
    this.paint([{pen: ScreenLayout.WALLY_ATTRIBUTE, points: points}]);
    this.paint(sprites.over);
    this.videoRAM.setPen(null);
    this.invalidate();
  } // setFrame

  /**
   * Layers into the ink plane: the points are in the bitmap already (the
   * holes of the masks are lit here), here they get their own colour.
   * @param {Object[]} layers - {pen, points}: pairs of an offset into the
   *        bitmap and the bits.
   */
  paint(layers) {
    for (var k = 0; k < layers.length; k++) {
      var points = layers[k].points;
      this.videoRAM.setPen(layers[k].pen);
      for (var i = 0; i < points.length; i += 2) {
        this.videoRAM.pokeOffset(points[i], points[i+1], 'or');
      }
    }
  } // paint

  /**
   * The picture without the colours the objects and the wanderer gave
   * their cells: the cells get the attributes they had before. To be
   * called after {@link GameAreaEntity.trueColours}. tools/ruleslib.mjs
   * holds the result against the picture the original draws when nothing
   * colours a cell.
   * @param {Uint8Array} screen - The video memory of the frame; changed.
   * @param {Object} sprites - `frame.sprites`: {cells, under, over}.
   * @returns {Object} `sprites`: its layers {pen, points} under and over
   *          Wally's points.
   */
  static trueSprites(screen, sprites) {
    var cells = sprites.cells;
    for (var i = 0; i < cells.length; i += 2) {
      screen[cells[i]] = cells[i+1];
    }
    return sprites;
  } // trueSprites

  /**
   * The picture without Wally's yellow: his cells get the attributes they
   * had before the original coloured them. tools/matchphysics.mjs holds
   * the result against the picture the original draws with his colour
   * turned off (key 3).
   * @param {Uint8Array} screen - The video memory of the frame; changed.
   * @param {Object} wally - `frame.wally`: {cells, points}.
   * @returns {number[]} His points: pairs of an offset into the bitmap and
   *          the bits to be shown in his own colour.
   */
  static trueColours(screen, wally) {
    var cells = wally.cells;
    for (var i = 0; i < cells.length; i += 2) {
      screen[cells[i]] = cells[i+1];
    }
    return wally.points;
  } // trueColours

} // GameAreaEntity

/**
 * ★ The lines of the running text (the table `$A41F`): the lines 1 to 7 of
 * the row 22 and 0 to 6 of the row 23, as offsets into the video memory;
 * `$D284` moves the 30 bytes from the column 1.
 */
GameAreaEntity.TEXT_LINES = [0x11C0, 0x12C0, 0x13C0, 0x14C0, 0x15C0, 0x16C0, 0x17C0,
                             0x10E0, 0x11E0, 0x12E0, 0x13E0, 0x14E0, 0x15E0, 0x16E0];
GameAreaEntity.TEXT_COLUMN = 1;
GameAreaEntity.TEXT_WIDTH = 30;
/** the clock of the text's moves, in ms; a tool puts its own here */
GameAreaEntity.now = function() { return performance.now(); };
/** the points of a move of the text */
GameAreaEntity.TEXT_STEPS = 8;
