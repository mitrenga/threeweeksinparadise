const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { CPCVolumeEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVolumeEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * SOUNDS — the volume — as a screen of its own
 * on the background of SceneryModel (the grass and the palm; operator
 * 2026-12-22), the way SETTINGS is one (settingsModel.js): the volume panel
 * of svision (CPCVolumeEntity) fills the model's panel under the heading —
 * all of its width (up to the palm's trunk) and all of its height (down to
 * the grass). The panel paints no background of its own, so the palm's
 * leaves stay behind it.
 *
 * The application makes it as `SoundsModel` (VolumeModel.KINDS; ★ the CPC
 * version has no MUSIC — no tune in the game, the title's tune has the
 * level of SOUNDS). CLOSE (Escape, GamepadExit) goes back to the menu.
 */
export class VolumeModel extends SceneryModel {

  /**
   * @param {GameApp} app
   * @param {string} id - `SoundsModel` (VolumeModel.KINDS).
   */
  constructor(app, id) {
    super(app);
    this.id = id;

    this.kind = VolumeModel.KINDS[id];
    this.volumeEntity = null;
  } // constructor

  initPanel(panel, w, h) {
    var font = SceneryModel.FONT;
    // the look of the menu's dialogs, in the menu's font
    var properties = DialogTheme.mergeDeep(this.app.dialogProperties, {
      // the window of the gesture for audio may reach over the heading
      clipsChildren: false,
      fonts: font,
      theme: {labelFont: font, buttonFont: font},
      waitForAudioEvent: {fonts: font, theme: {labelFont: font, buttonFont: font}}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle([this.kind.title], false, {penColor: SceneryModel.CHOICE_COLOR});
    var top = VolumeModel.TOP;
    this.volumeEntity = new CPCVolumeEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.kind.bus, this.kind.cookie, this.kind.sample, properties);
    // the scenery shows through
    this.volumeEntity.bkColor = false;
    panel.addEntity(this.volumeEntity);
  } // initPanel

  handleEvent(event) {
    // CLOSE: the panel closes its bus and destroys itself (its
    // 'contentClosed' goes to its parent entity only, not here) — the model
    // goes with it
    if (event.id == 'destroy' && event.entity === this.volumeEntity) {
      this.app.setModel('MenuModel');
      return true;
    }
    return super.handleEvent(event);
  } // handleEvent

} // VolumeModel

/** the panel begins under the heading and the empty row under it */
VolumeModel.TOP = SceneryModel.TOP;

/**
 * The two screens: the heading, the volume (`audioManager.volume`, also the
 * bus the sample plays on), its cookie, the sample (AudioManager) and the
 * menu's item to come back to.
 */
VolumeModel.KINDS = {
  SoundsModel: {title: 'SOUNDS', bus: 'sounds', cookie: 'audioBusSoundsLevel', sample: 'volumeSample', menuEvent: 'setSounds'}
};

export default VolumeModel;
