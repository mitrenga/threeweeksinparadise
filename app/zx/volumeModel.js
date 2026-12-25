const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { ZXVolumeEntity } = await import('../svision/js/platform/canvas2D/zx/zxVolumeEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * SOUNDS and MUSIC — the volume of one of the two — as a screen of its own
 * on the background of SceneryModel (the grass and the palm; operator
 * 2026-12-22), the way SETTINGS is one (settingsModel.js): the volume panel
 * of svision (ZXVolumeEntity) fills the model's panel under the heading —
 * all of its width (up to the palm's trunk) and all of its height (down to
 * the grass). The panel paints no background of its own, so the palm's
 * leaves stay behind it.
 *
 * One class for both: the application makes it as `SoundsModel` (the
 * volume `sounds`) and as `MusicModel` (the volume `music`), see
 * VolumeModel.KINDS. CLOSE (Escape, GamepadExit) goes back to the menu.
 */
export class VolumeModel extends SceneryModel {

  /**
   * @param {GameApp} app
   * @param {string} id - `SoundsModel` or `MusicModel` (VolumeModel.KINDS).
   */
  constructor(app, id) {
    super(app);
    this.id = id;

    this.kind = VolumeModel.KINDS[id];
    this.volumeEntity = null;
  } // constructor

  moreDataFiles() {
    // the sample of MUSIC is the beginning of the game's tune
    return this.id == 'MusicModel' ? ['zx/game'] : [];
  } // moreDataFiles

  initPanel(panel, w, h) {
    // the look of the menu's dialogs, in the menu's font — the game's bold
    // letters, proportional, as ABOUT GAME and SETTINGS have them
    var properties = DialogTheme.mergeDeep(MenuModel.dialogs().soundsProperties, {
      // the window of the gesture for audio may reach over the heading
      clipsChildren: false,
      fonts: 'zxFonts8x8Menu',
      theme: {labelFont: 'zxFonts8x8Menu', buttonFont: 'zxFonts8x8Menu'},
      waitForAudioEvent: {fonts: 'zxFonts8x8Menu', theme: {labelFont: 'zxFonts8x8Menu', buttonFont: 'zxFonts8x8Menu'}}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle([this.kind.title], false, {penColor: SceneryModel.CHOICE_COLOR});
    var top = VolumeModel.TOP;
    this.volumeEntity = new ZXVolumeEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.kind.bus, this.kind.cookie, this.kind.sample, properties);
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
  SoundsModel: {title: 'SOUNDS', bus: 'sounds', cookie: 'audioBusSoundsLevel', sample: 'volumeSample', menuEvent: 'setSounds'},
  MusicModel: {title: 'MUSIC', bus: 'music', cookie: 'audioBusMusicLevel', sample: 'musicSample', menuEvent: 'setMusic'}
};

export default VolumeModel;
