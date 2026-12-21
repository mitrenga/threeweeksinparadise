const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { AbstractEntity } = await import('../svision/js/abstractEntity.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { GameAreaEntity } = await import('./gameAreaEntity.js?ver='+window.srcVersion);
// begin code

/**
 * ABOUT GAME of the CPC version as a screen of its own, the shape the
 * Spectrum version has, on the 40 x 25 cells of this machine: the title on
 * row 1 and the copyright line on row 24, and the about text and its
 * buttons between them, 256 px wide in the middle, in the proportional ROM
 * font (its second set, lower case included). Silent like the menu.
 *
 * The title bar keeps the dialog's counter: five clicks on it show the game
 * statistics from the server, five more the system information, five more the
 * text again. CLOSE (Escape, GamepadExit) goes back to the menu, MORE INFO
 * (Enter, GamepadOK) opens the about page.
 */
export class AboutModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'AboutModel';

    this.gameInfoEntity = null;
    this.titleEntity = null;
    this.subtitleEntity = null;
    this.copyrightEntity = null;
    this.aboutEntity = null;


    // ? the grass and the palm of the title's scenery are behind the
    // screen (operator 2026-12-21): the grass on the picture's row 23, the
    // palm's leaves from its column 25, the trunk in the columns 30-31. The
    // panel keeps clear of them: the 25 columns left of the leaves, from
    // the top edge down to the grass
    this.sceneryEntity = null;
    this.panelX = 4*8;
    this.panelY = 0;
    // as wide as the text: under the leaves up to the trunk
    this.panelWidth = AboutModel.TEXT_WIDTH;
    this.panelHeight = 23*8;
    this.panelBkColor = CPCColor.black;

    // in capitals only (operator 2026-12-21)
    this.aboutText = AboutModel.ABOUT_TEXT.toUpperCase();
    this.statsText = 'error:\nstatistics data not available!';
    this.clickCounter = 0;
  } // constructor

  newBorderEntity() {
    // no X in the border: CLOSE and the ESC of the panel go back to the menu
    return new BorderEntity(false, false);
  } // newBorderEntity

  init() {
    super.init();

    this.borderEntity.bkColor = CPCColor.black;
    this.desktopEntity.bkColor = CPCColor.black;

    this.loadDataFiles(['cpc/screen'], (files, error) => this.initData(files, error));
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
    // the head of the remake's screens: the title on row 1 and the
    // copyright line on row 24
    if (files && files['cpc/screen']) {
      var composer = new ScreenComposer(files['cpc/screen']);
      composer.sceneryParts(ScreenComposer.PALM_AND_GRASS);
      this.sceneryEntity = new GameAreaEntity(this.desktopEntity, 0, 0);
      this.sceneryEntity.setFrame(composer.shown());
      this.desktopEntity.addEntity(this.sceneryEntity);
    }

    // the about text and the buttons, over the middle of the frame
    this.aboutEntity = new AbstractEntity(this.desktopEntity, this.panelX, this.panelY, this.panelWidth, this.panelHeight, false, false);
    this.desktopEntity.addEntity(this.aboutEntity);
    var w = this.panelWidth, h = this.panelHeight;
    var fonts = this.app.fonts.cpcFonts8x8Proportional;
    // the title widget is only as wide as its longest text (the three titles
    // it shows), so its hover background stays off the palm leaves
    var title = new ButtonEntity(this.aboutEntity, fonts, 0, 8, AboutModel.TEXT_WIDTH, 8, 'ABOUT GAME', {id: 'clickLabel'}, [], CPCColor.orange, false, {align: 'center', member: 'titleBar', hoverColor: CPCColor.black, clickColor: CPCColor.black});
    title.width = Math.max(title.lineWidth('ABOUT GAME'), title.lineWidth('GAME STATS'), title.lineWidth('SYSTEM INFO'));
    title.x = Math.floor((AboutModel.TEXT_WIDTH-title.width)/2);
    this.aboutEntity.addEntity(title);
    this.aboutEntity.addEntity(new TextEntity(this.aboutEntity, fonts, 0, 4*8, AboutModel.TEXT_WIDTH, h-8*8, this.aboutText, CPCColor.brightWhite, false, {align: 'center', textWrap: true, member: 'aboutText'}));
    // the buttons as CANCEL / OK of the player name dialog draw them
    // (PlayerNameEntity): the font's height plus 8, the text 4 px down, 2 px
    // over the bottom edge
    var buttonHeight = fonts.charsHeight+8;
    // a row over the grass (operator 2026-12-21)
    var buttonY = h-buttonHeight-2-8;
    var topMargin = Math.floor((buttonHeight-fonts.charsHeight)/2);
    this.aboutEntity.addEntity(new ButtonEntity(this.aboutEntity, fonts, 8, buttonY, 82, buttonHeight, 'MORE INFO', {id: 'openAboutURL'}, ['Enter', 'GamepadOK'], CPCColor.brightWhite, CPCColor.green, {align: 'center', topMargin: topMargin}));
    this.aboutEntity.addEntity(new ButtonEntity(this.aboutEntity, fonts, AboutModel.TEXT_WIDTH-52-8, buttonY, 52, buttonHeight, 'CLOSE', {id: 'closeAbout'}, ['Escape', 'GamepadExit'], CPCColor.brightWhite, CPCColor.blue, {align: 'center', topMargin: topMargin}));

    this.fetchData('stats.db', false, {});


    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData

  setData(data) {
    this.statsText = '';
    Object.entries(data.data).forEach(([periodKey, periodValue]) => {
      this.statsText += periodKey + ': [';
      Object.entries(periodValue).forEach(([key, value]) => {
        this.statsText += key + ':' + value + ', ';
      });
      this.statsText = this.statsText.slice(0, -2) + ']\n';
    });
  } // setData

  errorData(error) {
  } // errorData

  /**
   * Switches the panel between the about text, the statistics and the system
   * information, by the count of clicks on the title bar.
   * @returns {void}
   */
  updateAbout() {
    switch (Math.floor(this.clickCounter/5)) {
      case 1:
        this.sendEvent(0, {id: 'updateEntity', member: 'titleBar', text: 'GAME STATS'});
        this.sendEvent(0, {id: 'updateEntity', member: 'aboutText', text: this.statsText});
        break;
      case 2:
        this.sendEvent(0, {id: 'updateEntity', member: 'titleBar', text: 'SYSTEM INFO'});
        var ipLabelSeparator = ' ';
        if (window.clientIP.indexOf(':') >= 0) {
          ipLabelSeparator = '\n';
        }
        var sysInfoText =
          'version: ' + this.app.version + '\n' +
          'element: ' + this.app.element.clientWidth + ' x ' + this.app.element.clientHeight + '\n' +
          'canvas: ' + this.app.element.width + ' x ' + this.app.element.height + '\n' +
          'platform: ' + (window.appPlatformName || '') + '\n' +
          'ratio: ' + this.app.layout.ratio + '\n' +
          'ip:' + ipLabelSeparator + window.clientIP + '\n';
        this.sendEvent(0, {id: 'updateEntity', member: 'aboutText', text: sysInfoText});
        break;
      default:
        this.sendEvent(0, {id: 'updateEntity', member: 'titleBar', text: 'ABOUT GAME'});
        this.sendEvent(0, {id: 'updateEntity', member: 'aboutText', text: this.aboutText});
        break;
    }
  } // updateAbout

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;

      case 'closeAbout':
        this.app.setModel('MenuModel');
        return true;

      case 'openAboutURL':
        window.location.href = 'about';
        return true;

      case 'clickLabel':
        if (this.clickCounter < 14) {
          this.clickCounter++;
        } else {
          this.clickCounter = 0;
        }
        if (this.clickCounter%5 == 0) {
          this.updateAbout();
        }
        return true;

      case 'resizeModel':
        if (this.clickCounter > 9) {
          this.updateAbout();
        }
        return false;
    }

    return false;
  } // handleEvent

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    }

    this.drawModel();
  } // loopModel

} // AboutModel

/** the text is wider than the panel: under the palm's leaves it runs up to the trunk, 4 px short of it */
AboutModel.TEXT_WIDTH = 30*8-4;

/**
 * The text of the panel: the original and its authors, and the story.
 * ? The credits beyond David Perry are those of the archives (the music and
 * sound by Nick Jones, who also made the Amstrad CPC version; Neil
 * Strudwick; Chris Hinsley among the developers on Wikipedia) — the game
 * itself names nobody.
 */
AboutModel.ABOUT_TEXT =
  'A remake of the fifth and final game in the Wally Week series by Mikro-Gen (1986), originally ' +
  'developed for the ZX␣Spectrum by David Perry and adapted for the Amstrad␣CPC by Nick Jones.\n' +
  'Wally is all alone in the jungle and must rescue Wilma and Herbert from the Can Nibbles using ' +
  'the objects he finds along the way.';

