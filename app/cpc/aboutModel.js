const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * ABOUT GAME as a screen of its own on the background of SceneryModel (the
 * grass and the palm): the heading, the about text in capitals and its
 * buttons, in the menu's font. Silent like the menu.
 *
 * The heading keeps the dialog's counter: five clicks on it show the game
 * statistics from the server, five more the system information, five more the
 * text again. CLOSE (Escape, GamepadExit) goes back to the menu, MORE INFO
 * (Enter, GamepadOK) opens the about page.
 */
export class AboutModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'AboutModel';

    // as written, small letters too (operator 2026-12-22; in capitals only before)
    this.aboutText = AboutModel.ABOUT_TEXT;
    this.statsText = 'error:\nstatistics data not available!';
    this.clickCounter = 0;
  } // constructor

  initPanel(panel, w, h) {
    // an empty row, the heading, two empty rows, the text centred, the buttons
    this.addTitle(['ABOUT GAME', 'GAME STATS', 'SYSTEM INFO'], {id: 'clickLabel'}, {member: 'titleBar', penColor: SceneryModel.ABOUT_COLOR});
    panel.addEntity(new TextEntity(panel, this.panelFonts(), 0, 4*8, w, h-8*8, this.aboutText, CPCColor.white, false, {align: 'center', textWrap: true, member: 'aboutText'}));
    this.addButton(0, 82, 'MORE INFO', {id: 'openAboutURL'}, ['Enter', 'GamepadOK'], CPCColor.brightGreen, CPCColor.black);
    // MORE INFO above in the green of the palm's leaves (their main one, the pen 10), black on it;
    // CLOSE as the dialogs have it (SETTINGS): the theme's colours
    var theme = this.app.dialogProperties.theme;
    this.addButton('right', 52, 'CLOSE', {id: 'closeAbout'}, ['Escape', 'GamepadExit'], theme.closeButtonColor, theme.buttonPenColor);

    this.fetchData('stats.db', false, {});
  } // initPanel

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

} // AboutModel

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

