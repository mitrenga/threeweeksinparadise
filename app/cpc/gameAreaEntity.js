const { CPCVideoRAMEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVideoRAMEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
// begin code

/**
 * The game's picture: the video memory of the Amstrad CPC in mode 0, panel
 * included.
 *
 * ★ The original shows 32 by 24 characters of mode 0 in the middle of the
 * machine's lines (screenLayout.js). Every `frame` of the worker brings the
 * 16 KB of the video memory with the mode, the pens, the border and the
 * shape of the picture (the registers of the CRTC the tape's loader set),
 * and this entity shows them. The decoding of the memory, the place of the
 * picture in the border and the off-screen cache are svision's {@link
 * CPCVideoRAMEntity}.
 *
 * ? **The running text moves by points** (the operator, 2026-12-21;
 * SCROLLING: SMOOTH in SETTINGS > DISPLAY, the default; `?devSmooth=0`).
 * ★ The original moves the text of the panel two bytes — four points of
 * mode 0, half a character — a pass (`$4924`: 14 lines, 62 bytes from the
 * left edge), and a new character is there whole at once. A frame whose
 * text has moved (`frame.text`) and is not empty is shown three points back and moves to
 * its place by points while the frame stays (`holdMs`) — {@link
 * GameAreaEntity#animate}, called by the model's loop. ? So that a
 * character comes in from the edge by points as well, the window is a
 * character narrower and in the middle of the line: 116 points from the
 * point 6 (the original's 124 from 0) — {@link GameAreaEntity.textLine}.
 * SCROLLING: STEPS shows the frames as they are.
 */
export class GameAreaEntity extends CPCVideoRAMEntity {

  constructor(parentEntity, x, y) {
    super(parentEntity, x, y, ScreenLayout.WIDTH, ScreenLayout.HEIGHT);
    this.id = 'GameAreaEntity';
    // ? the running text by points: true / false of `?devSmooth`, null
    // follows SCROLLING of SETTINGS > DISPLAY
    this.smooth = null;
    // the lines of the text in the last frame, and the move going on:
    // {video, strip, before, since, ms, step}
    this.before = null;
    this.text = null;
  } // constructor

  /**
   * A frame of the worker, or a screen of ScreenComposer.shown().
   * @param {Object} data - `{video, mode, inks, border, crtc}`.
   */
  setFrame(data) {
    if (!data.video) {
      return;
    }
    var smooth = this.smooth === null ? !(this.app.displayOptions && this.app.displayOptions.scrolling == 'steps') : this.smooth;
    var strip = smooth ? GameAreaEntity.strip(data.video) : null;
    this.text = null;
    // ★ the original moves the line every pass, a text or none
    var some = function(value) { return value !== 0; };
    if (strip && data.text && !data.ending && this.before && (strip.some(some) || this.before.some(some))
        && GameAreaEntity.moved(this.before, strip)) {
      this.text = {video: data.video, strip: strip, before: this.before, since: GameAreaEntity.now(),
                   ms: data.holdMs || 80, step: 0};
    }
    this.before = strip;
    var video = this.videoRAM;
    video.setMemory(data.video);
    if (data.crtc) {
      video.setCRTC(data.crtc);
    }
    video.setMode(data.mode || 0);
    if (data.inks) {
      video.setPens(data.inks);
    }
    video.setBorder(data.border || 0);
    this.animate();
  } // setFrame

  /**
   * The running text where it is by now: a point of mode 0 for every
   * quarter of the time its frame stays.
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
    for (var line = 0; line < GameAreaEntity.TEXT_LINES.length; line++) {
      text.video.set(GameAreaEntity.textLine(text.strip, text.before, line, step), GameAreaEntity.TEXT_LINES[line]);
    }
    this.videoRAM.setMemory(text.video);
    if (step === steps) {
      this.text = null;
    }
    return true;
  } // animate

  /**
   * The lines of the running text out of a video memory.
   * @param {Uint8Array} video - The video memory.
   * @returns {Uint8Array} 14 lines of 62 bytes.
   */
  static strip(video) {
    var width = GameAreaEntity.TEXT_WIDTH;
    var strip = new Uint8Array(GameAreaEntity.TEXT_LINES.length*width);
    GameAreaEntity.TEXT_LINES.forEach(function(offset, line) {
      strip.set(video.subarray(offset, offset+width), line*width);
    });
    return strip;
  } // strip

  /**
   * Whether a text is the text before it two bytes to the left (the four
   * bytes at the right end are the new character's).
   * @param {Uint8Array} before - {@link GameAreaEntity.strip} of the last frame.
   * @param {Uint8Array} strip - And of this one.
   * @returns {boolean}
   */
  static moved(before, strip) {
    var width = GameAreaEntity.TEXT_WIDTH;
    for (var line = 0; line < GameAreaEntity.TEXT_LINES.length; line++) {
      for (var i = 0; i < width-4; i++) {
        if (strip[line*width+i] !== before[line*width+i+2]) {
          return false;
        }
      }
    }
    return true;
  } // moved

  /**
   * A line of the text on its way: `step` points of mode 0 out of four to
   * the left of where the last frame had it. ? Only the points 0 to 115
   * of the text are shown — the place the newest character is printed at
   * is past the window, so it comes in by points — and they are shown from
   * the point 6, in the middle of the line.
   * @param {Uint8Array} strip - {@link GameAreaEntity.strip} of the frame.
   * @param {Uint8Array} before - And of the frame before it.
   * @param {number} line - 0 to 13.
   * @param {number} step - 1 to 4; 4 is the frame's line.
   * @returns {Uint8Array} Its 62 bytes.
   */
  static textLine(strip, before, line, step) {
    var width = GameAreaEntity.TEXT_WIDTH;
    var back = GameAreaEntity.TEXT_STEPS-step;
    // a point of mode 0 as the left point of a byte: bits 7, 5, 3 and 1
    var point = function(from, x) {
      var value = from[line*width+(x >> 1)];
      return (x & 1) ? (value & 0x55) << 1 : value & 0xAA;
    };
    var bytes = new Uint8Array(width);
    for (var x = 0; x < GameAreaEntity.TEXT_SHOWN; x++) {
      var value = x >= back ? point(strip, x-back) : point(before, x-back+GameAreaEntity.TEXT_STEPS);
      var at = x+GameAreaEntity.TEXT_FROM;
      bytes[at >> 1] |= (at & 1) ? value >> 1 : value;
    }
    return bytes;
  } // textLine

} // GameAreaEntity

/**
 * ★ The lines of the running text (the table `$5E74`): the lines 2 to 7 of
 * the row 22 and all the eight of the row 23, as offsets into the video
 * memory; `$4924` moves the 62 bytes from the left edge.
 */
GameAreaEntity.TEXT_LINES = [0x1580, 0x1D80, 0x2580, 0x2D80, 0x3580, 0x3D80,
                             0x05C0, 0x0DC0, 0x15C0, 0x1DC0, 0x25C0, 0x2DC0, 0x35C0, 0x3DC0];
GameAreaEntity.TEXT_WIDTH = 62;
/** the clock of the text's moves, in ms; a tool puts its own here */
GameAreaEntity.now = function() { return performance.now(); };
/** the points of mode 0 of a move of the text */
GameAreaEntity.TEXT_STEPS = 4;
/** ? how many points of the text are shown, and from which point of the line */
GameAreaEntity.TEXT_SHOWN = 116;
GameAreaEntity.TEXT_FROM = 6;
