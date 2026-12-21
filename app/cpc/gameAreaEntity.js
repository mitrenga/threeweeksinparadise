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
 */
export class GameAreaEntity extends CPCVideoRAMEntity {

  constructor(parentEntity, x, y) {
    super(parentEntity, x, y, ScreenLayout.WIDTH, ScreenLayout.HEIGHT);
    this.id = 'GameAreaEntity';
    // ? the running text of the panel is an entity of
    // its own over this one (GameModel.runText): the original's text is
    // taken out of the frames
    this.textOut = false;
  } // constructor

  /**
   * A frame of the worker, or a screen of ScreenComposer.shown().
   * @param {Object} data - `{video, mode, inks, border, crtc}`.
   */
  setFrame(data) {
    if (!data.video) {
      return;
    }
    if (this.textOut) {
      GameAreaEntity.TEXT_LINES.forEach(function(offset) {
        data.video.fill(0x00, offset, offset+GameAreaEntity.TEXT_WIDTH);
      });
    }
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
  } // setFrame

} // GameAreaEntity

/**
 * ★ The lines of the running text (the table `$5E74`): the lines 2 to 7 of
 * the row 22 and all the eight of the row 23, as offsets into the video
 * memory; `$4924` moves the 62 bytes from the left edge two bytes to the
 * left every pass.
 */
GameAreaEntity.TEXT_LINES = [0x1580, 0x1D80, 0x2580, 0x2D80, 0x3580, 0x3D80,
                             0x05C0, 0x0DC0, 0x15C0, 0x1DC0, 0x25C0, 0x2DC0, 0x35C0, 0x3DC0];
GameAreaEntity.TEXT_WIDTH = 62;
