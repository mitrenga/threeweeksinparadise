const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { AbstractEntity } = await import('../svision/js/abstractEntity.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
const { GameAreaEntity } = await import('./gameAreaEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { MenuFont } = await import('../menuFont.js?ver='+window.srcVersion);
// begin code

/**
 * The parent of the remake's own screens: the menu, ABOUT GAME, and in
 * time PLAYER NAME, HALL OF FAME, SOUNDS, SETTINGS: the background they
 * share — the grass and the palm of the original's scenery, nothing else of
 * it — and the panel left of the palm for whatever the screen shows.
 *
 * ? The scenery (operator 2026-12-21):
 * the grass on the picture's row 23, the palm's leaves from its column 25,
 * the trunk in the columns 30-31 (items 7-16 of the table `$2EFE`); the
 * picture of 32 x 24 cells begins at x 32 of the 320 points.
 *
 * A screen that inherits this does not care for the background. It fills
 * the panel in initPanel(panel, w, h) — called once the scenery is drawn —
 * with entities whose parent is the panel, and keeps inside it: the panel
 * is SceneryModel.PANEL_WIDTH x SceneryModel.PANEL_HEIGHT, from the top
 * edge down to the grass and from the left edge up to the trunk, 4 px
 * short of it. Under the leaves (the top three or four rows from the
 * column 25) only what does not paint a background may reach — addTitle()
 * keeps a heading clear of them.
 *
 * The menu is laid out on its own: it asks for the rest of the scenery
 * (moreScenery()) and replaces initScreen() and loopScreen().
 *
 * More data files than the scenery's: moreDataFiles(); all of them are then
 * in this.dataFiles. The flashing state and
 * the drawing loop are here too.
 */
export class SceneryModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'SceneryModel';

    // the menu's font is made with the first screen: the dialog
    // properties name it by its key (SceneryModel.FONT)
    MenuFont.of(this.app);

    this.sceneryEntity = null;
    this.panelEntity = null;
    this.panelX = 4*8;
    this.panelY = 0;
    this.panelWidth = SceneryModel.PANEL_WIDTH;
    this.panelHeight = SceneryModel.PANEL_HEIGHT;
  } // constructor

  newBorderEntity() {
    // no X in the border: the screen's own button and ESC go back to the menu
    return new BorderEntity(false, false);
  } // newBorderEntity

  /**
   * The data files the screen needs besides the scenery's.
   * @returns {string[]} Their names.
   */
  moreDataFiles() {
    return [];
  } // moreDataFiles

  /**
   * The font of the screen: the menu's font: the firmware's, proportional.
   * @returns {Object} The font.
   */
  panelFonts() {
    return MenuFont.of(this.app);
  } // panelFonts

  init() {
    super.init();

    this.borderEntity.bkColor = CPCColor.black;
    this.desktopEntity.bkColor = CPCColor.black;

    this.loadDataFiles(['cpc/screen'].concat(this.moreDataFiles()), (files, error) => this.initData(files, error));
  } // init

  /**
   * The part of init() that needs the data files. Runs inside init() when
   * they are in localStorage, later when they had to come from the server.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
    }
    if (files && files[SceneryModel.SCREEN_FILE]) {
      var composer = new ScreenComposer(files[SceneryModel.SCREEN_FILE]);
      // in the order of the table, as the original prints them
      composer.sceneryParts(ScreenComposer.PALM_AND_GRASS.concat(this.moreScenery()).sort((a, b) => a-b));
      this.sceneryEntity = new GameAreaEntity(this.desktopEntity, 0, 0);
      this.sceneryEntity.setFrame(composer.shown());
      this.desktopEntity.addEntity(this.sceneryEntity);
    }

    this.initScreen();

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData

  /**
   * The rest of the scenery's table that the screen wants behind it besides
   * the palm and the grass (the menu: all of it).
   * @returns {number[]} The entries of the table.
   */
  moreScenery() {
    return [];
  } // moreScenery

  /**
   * Everything of the screen over the scenery: the panel and what
   * initPanel() puts in it. A screen laid out on its own (the menu)
   * replaces this and adds its entities to the desktop.
   */
  initScreen() {
    this.panelEntity = new AbstractEntity(this.desktopEntity, this.panelX, this.panelY, this.panelWidth, this.panelHeight, false, false);
    this.desktopEntity.addEntity(this.panelEntity);
    this.initPanel(this.panelEntity, this.panelWidth, this.panelHeight);
  } // initScreen

  /**
   * What the screen shows: entities added to the panel. The scenery is
   * drawn by now.
   * @param {AbstractEntity} panel - The panel, parent of the entities.
   * @param {number} w - Its width.
   * @param {number} h - Its height.
   */
  initPanel(panel, w, h) {
  } // initPanel

  /**
   * The heading on the panel's row 2, centred on the panel. Its widget is
   * only as wide as the longest of its texts, so its background (when the
   * mouse is over it) stays off the palm's leaves.
   * @param {string[]} texts - The texts it will show, the first one now.
   * @param {Object|false} event - The event of a click on it, or false.
   * @param {Object} [options] - More options of the entity (member, …), and
   *        the screen's own `y` (SceneryModel.HEADING_Y without it) and
   *        `penColor` (SceneryModel.HEADING_COLOR without it).
   * @returns {ButtonEntity} The heading.
   */
  addTitle(texts, event, options) {
    var more = Object.assign({}, options || {});
    var y = 'y' in more ? more.y : SceneryModel.HEADING_Y;
    var penColor = more.penColor || SceneryModel.HEADING_COLOR;
    delete more.y;
    delete more.penColor;
    var title = new ButtonEntity(this.panelEntity, this.panelFonts(), 0, y, this.panelWidth, 8, texts[0], event, [], penColor, false, Object.assign({align: 'center', hoverColor: CPCColor.black, clickColor: CPCColor.black}, more));
    title.width = Math.max(...texts.map((text) => title.lineWidth(text)));
    title.x = Math.floor((this.panelWidth-title.width)/2);
    this.panelEntity.addEntity(title);
    return title;
  } // addTitle

  /**
   * A button on the panel's row of buttons — a row over the grass, the
   * font's height plus 8 high, the text in the middle of it.
   * @param {number|string} x - Its left edge; negative = so far from the right edge of the panel, 'right' = on it.
   * @param {number} width - Its width.
   * @param {string} text - Its text.
   * @param {Object} event - Its event.
   * @param {string[]} keys - Its keys.
   * @param {string} bkColor - Its colour.
   * @param {string} [penColor] - The colour of its text; bright white when left out.
   * @returns {ButtonEntity} The button.
   */
  addButton(x, width, text, event, keys, bkColor, penColor) {
    var fonts = this.panelFonts();
    var height = fonts.charsHeight+8;
    var y = this.panelHeight-height-2-SceneryModel.FOOT;
    if (x === 'right') {
      x = this.panelWidth-width;
    } else if (x < 0) {
      x = this.panelWidth+x-width;
    }
    var button = new ButtonEntity(this.panelEntity, fonts, x, y, width, height, text, event, keys, penColor || CPCColor.brightWhite, bkColor, {align: 'center', topMargin: Math.floor((height-fonts.charsHeight)/2)});
    this.panelEntity.addEntity(button);
    return button;
  } // addButton

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;
    }

    return false;
  } // handleEvent

  /**
   * What of the screen moves by itself, while no dialog is over it.
   * @param {number} timestamp - The time of the loop.
   */
  loopScreen(timestamp) {
  } // loopScreen

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    } else {
      this.loopScreen(timestamp);
    }

    this.drawModel();
  } // loopModel

} // SceneryModel

/** the data file of the scenery */
SceneryModel.SCREEN_FILE = 'cpc/screen';

/** the panel: from the left edge under the palm's leaves up to the trunk, 4 px short of it */
SceneryModel.PANEL_WIDTH = 30*8-4;

/** … and from the top edge down to the grass */
SceneryModel.PANEL_HEIGHT = 23*8;

/**
 * the gap under the panel's row of buttons, over the grass: the buttons end
 * at 174 (2 px over it). The panels of svision (SETTINGS, SOUNDS, MUSIC,
 * PLAYER NAME) end that much over the grass too, so their bottom buttons
 * are on the same row (operator 2026-12-22)
 */
SceneryModel.FOOT = 8;

/**
 * the colours of the screens' headings: those of their items in the menu
 * (menuModel.js; the operator, 2026-12-23, as in Pyjamarama) — PLAYER NAME
 * and HALL OF FAME as the game's items, SOUNDS, MUSIC and SETTINGS as the
 * choices, ABOUT GAME as the menu's last item
 */
SceneryModel.GAME_COLOR = CPCColor.brightCyan;
SceneryModel.CHOICE_COLOR = CPCColor.brightYellow;
SceneryModel.ABOUT_COLOR = CPCColor.brightMagenta;

/** the colour of a heading that names none */
SceneryModel.HEADING_COLOR = SceneryModel.ABOUT_COLOR;

/** the panel's row of the heading: two empty rows over it, one under it */
SceneryModel.HEADING_Y = 2*8;

/** where a screen's contents begin under the heading: the panel's row 4 */
SceneryModel.TOP = 4*8;
/** the key of the menu's font in `app.fonts` (MenuFont.of), as the dialog properties name it */
SceneryModel.FONT = 'menuFont';

export default SceneryModel;
