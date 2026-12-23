const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { ZXPlayerNameEntity } = await import('../svision/js/platform/canvas2D/zx/zxPlayerNameEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * PLAYER NAME as a screen of its own on the background of SceneryModel (the
 * grass and the palm; operator 2026-12-22), the way SETTINGS, SOUNDS and
 * MUSIC are: the name panel of svision (ZXPlayerNameEntity) fills the
 * model's panel under the heading — all of its width (up to the palm's
 * trunk) and all of its height (down to the grass). The panel paints no
 * background of its own, so the palm's leaves stay behind it.
 *
 * One class for both ways in (PlayerNameModel.KINDS): the application makes
 * it as `PlayerNameModel` (the menu's item — OK and CANCEL go back to the
 * menu) and as `NewPlayerModel` (START GAME without a name — OK starts the
 * game, CANCEL goes back to the menu on START GAME).
 */
export class PlayerNameModel extends SceneryModel {

  /**
   * @param {GameApp} app
   * @param {string} id - `PlayerNameModel` or `NewPlayerModel` (PlayerNameModel.KINDS).
   */
  constructor(app, id) {
    super(app);
    this.id = id;

    this.kind = PlayerNameModel.KINDS[id];
    this.playerNameEntity = null;
  } // constructor

  initPanel(panel, w, h) {
    // the look of the menu's dialogs, all of it in the menu's font — the
    // prompt, the input and the buttons; the caps of the keys stay in the
    // keys' own font (operator 2026-12-22). The block of the prompt, the
    // input and the keyboard is centred over the buttons
    var properties = DialogTheme.mergeDeep(MenuModel.dialogs().playerNameProperties, {
      fonts: 'zxFonts8x8Menu',
      theme: {labelFont: 'zxFonts8x8Menu', buttonFont: 'zxFonts8x8Menu', inputFont: 'zxFonts8x8Menu', inputBlockShift: 0}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle(['PLAYER NAME'], false, {penColor: SceneryModel.GAME_COLOR});
    var top = PlayerNameModel.TOP;
    this.playerNameEntity = new ZXPlayerNameEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.kind.autoStart, properties);
    // the scenery shows through
    this.playerNameEntity.bkColor = false;
    panel.addEntity(this.playerNameEntity);
  } // initPanel

  handleEvent(event) {
    // CANCEL, and OK of the menu's item: the panel destroys itself (its
    // 'contentClosed' goes to its parent entity only, not here) — the model
    // goes with it
    if (event.id == 'destroy' && event.entity === this.playerNameEntity) {
      this.app.setModel('MenuModel');
      return true;
    }
    // OK after START GAME without a name: the menu starts the game (it asks
    // for the browser's gesture for audio when that is still missing)
    if (event.id == 'startGame') {
      this.app.setModel('MenuModel');
      this.app.model.sendEvent(1, {id: 'startGame'});
      return true;
    }
    return super.handleEvent(event);
  } // handleEvent

} // PlayerNameModel

/** the panel begins under the heading and the empty row under it */
PlayerNameModel.TOP = SceneryModel.TOP;

/**
 * The two ways in: whether OK starts the game, and the menu's item to come
 * back to.
 */
PlayerNameModel.KINDS = {
  PlayerNameModel: {autoStart: false, menuEvent: 'setPlayerName'},
  NewPlayerModel: {autoStart: true, menuEvent: 'startGame'}
};

export default PlayerNameModel;
