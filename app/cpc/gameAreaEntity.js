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
  } // constructor

  /**
   * A frame of the worker, or a screen of ScreenComposer.shown().
   * @param {Object} data - `{video, mode, inks, border, crtc}`.
   */
  setFrame(data) {
    if (!data.video) {
      return;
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
