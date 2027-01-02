const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { ZXSettingsEntity } = await import('../svision/js/platform/canvas2D/zx/zxSettingsEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * SETTINGS as a screen of its own on the background of SceneryModel (the
 * grass and the palm; operator 2026-12-22): the settings panel of svision
 * (ZXSettingsEntity) fills the model's panel under the heading — all of
 * its width (up to the palm's trunk) and all of its height (down to the
 * grass). The panel paints no background of its own, so the palm's leaves
 * stay behind it.
 *
 * The dialogs the panel opens over itself (the keys' remap, DISPLAY) cover
 * exactly the panel. CLOSE (Escape, GamepadExit) goes back to the menu.
 */
export class SettingsModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'SettingsModel';

    this.settingsEntity = null;
  } // constructor

  initPanel(panel, w, h) {
    // the look of the menu's dialogs; the nested window over all of the panel
    var properties = DialogTheme.mergeDeep(MenuModel.dialogs().settingsProperties, {
      // the nested window covers the heading too
      clipsChildren: false,
      // the menu's font — the game's bold letters, proportional, as ABOUT
      // GAME has them — in the panel and in its nested windows (operator
      // 2026-12-22)
      fonts: 'zxFonts8x8Menu',
      // no margins: the panel is the screen, not a window
      theme: {labelFont: 'zxFonts8x8Menu', buttonFont: 'zxFonts8x8Menu', settingsMargin: 0},
      remapKeys: {x: 0, y: -SettingsModel.TOP, width: w, height: h-SceneryModel.FOOT, fonts: 'zxFonts8x8Menu', theme: {labelFont: 'zxFonts8x8Menu', buttonFont: 'zxFonts8x8Menu'}},
      selectingGamepad: {fonts: 'zxFonts8x8Menu', theme: {labelFont: 'zxFonts8x8Menu'}}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle(['SETTINGS'], false, {penColor: SceneryModel.CHOICE_COLOR});
    var top = SettingsModel.TOP;
    this.settingsEntity = new ZXSettingsEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.app.controlsOptions, properties);
    // the scenery shows through
    this.settingsEntity.bkColor = false;
    panel.addEntity(this.settingsEntity);
  } // initPanel

  handleEvent(event) {
    // CLOSE: the panel destroys itself (its 'contentClosed' goes to its
    // parent entity only, not here) — the model goes with it
    if (event.id == 'destroy' && event.entity === this.settingsEntity) {
      this.app.setModel('MenuModel');
      return true;
    }
    return super.handleEvent(event);
  } // handleEvent

  /**
   * ★ The panel's tick: it finds the gamepad (one just connected, the one a
   * button is pressed on) and runs the windows it opens over itself — the
   * press of a button to map among them. A model's loop ticks only its
   * modal entity, and the panel is not one here.
   */
  loopScreen(timestamp) {
    if (this.settingsEntity) {
      this.settingsEntity.loopEntity(timestamp);
    }
  } // loopScreen

} // SettingsModel

/** the panel begins under the heading and the empty row under it */
SettingsModel.TOP = SceneryModel.TOP;

export default SettingsModel;
