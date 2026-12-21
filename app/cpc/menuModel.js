const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { MenuEntity } = await import('../svision/js/platform/canvas2D/menuEntity.js?ver='+window.srcVersion);
const { CPCPlayerNameEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcPlayerNameEntity.js?ver='+window.srcVersion);
const { CPCVolumeEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVolumeEntity.js?ver='+window.srcVersion);
const { CPCSettingsEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcSettingsEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
const { CPCDialogProperties } = await import('../svision/js/platform/canvas2D/cpc/cpcDialogProperties.js?ver='+window.srcVersion);
const { DialogEntity } = await import('../svision/js/platform/canvas2D/dialogs/dialogEntity.js?ver='+window.srcVersion);
const { WaitForAudioEventEntity } = await import('../svision/js/platform/canvas2D/dialogs/waitForAudioEventEntity.js?ver='+window.srcVersion);
const { VolumeControl } = await import('../svision/js/platform/canvas2D/dialogs/volumeControl.js?ver='+window.srcVersion);
// begin code

/**
 * Main menu of the CPC version, the same structure as the ZX version's.
 *
 * ★ The original of this version has no menu: its title (`$305A`) waits
 * for a key and the game starts. ? The remake's menu is on **the scenery
 * of that title** — the palm tree, the sign, the lion and the grass,
 * without the title's texts (ScreenComposer.scenery305A) —, its items in
 * the free part of the picture left of the palm tree, in the colours of the
 * ZX version's menu out of the 27 of this machine. START GAME goes to the
 * original's title (mainModel.js), where a key starts the game.
 *
 * **The platform** (R-065): when the server says the game has more than one
 * version (`window.appPlatforms`), the menu gets the item SWITCH TO <the other version>; choosing
 * it writes the cookie and restarts the page (AbstractApp.switchPlatform).
 * With one version the item is not there.
 *
 * The dialogs are svision's CPC contents (CPCPlayerNameEntity,
 * CPCVolumeEntity, CPCSettingsEntity) in its window (DialogEntity) over the
 * menu, coloured by `GameApp.dialogProperties`.
 *
 * The menu itself never touches the audio buses (R-024).
 */
export class MenuModel extends SceneryModel {

  constructor(app, selectionItem) {
    super(app);
    this.id = 'MenuModel';

    // ? the colours are the remake's, as the ZX version's menu has them:
    // the game itself in cyan, the choices in yellow, LOAD TAPE and
    // ABOUT GAME in magenta (operator 2026-12-21)
    var game = CPCColor.brightCyan, choice = CPCColor.brightYellow, about = CPCColor.brightMagenta;
    this.menuItems = [
      {t1: 'START GAME', event: {id: 'startGame'}, penColor: game},
      {t1: 'PLAYER NAME', event: {id: 'setPlayerName'}, penColor: game, t2: 'playerName'},
      {t1: 'HALL OF FAME', event: {id: 'showHallOfFame'}, penColor: game},
      {t1: 'SOUNDS', event: {id: 'setSounds'}, penColor: choice, t2: 'sounds'},
      {t1: 'MUSIC', event: {id: 'setMusic'}, penColor: choice, t2: 'music'},
      {t1: 'SETTINGS', event: {id: 'setSettings'}, penColor: choice},
      {t1: 'LOAD TAPE', event: {id: 'startTapeLoading'}, penColor: about},
      {t1: 'ABOUT GAME', event: {id: 'showAbout'}, penColor: about}
    ];
    // the versions of the game the server offers (R-065); the item is there
    // only when there is something to choose from
    this.platforms = Array.isArray(window.appPlatforms) ? window.appPlatforms : [];
    if (this.platforms.length > 1) {
      // the item names the version it goes to (operator 2026-12-21; it
      // was PLATFORM with the running version at the right)
      this.menuItems.splice(6, 0, {t1: 'SWITCH TO '+MenuModel.platformLabel(this.nextPlatform()), event: {id: 'switchPlatform'}, penColor: choice});
    }
    // eight items 15 px apart, or nine with SWITCH TO 13 px apart: 120 px at
    // most (initData)
    var pitch = this.menuItems.length > 8 ? 13 : 15;
    this.menuOptions = {
      // the firmware's set (lower case for the player's name), proportional
      fonts: this.app.fonts.cpcFonts8x8Proportional,
      leftMargin: 0,
      // the bar ends 1 px short of the palm tree's leaves
      rightMargin: 1,
      topMargin: 0,
      itemHeight: pitch,
      itemPitch: pitch,
      t1LeftMargin: 3,
      t1TopMargin: pitch > 13 ? 4 : 3,
      t2Width: 96,
      t2RightMargin: 3,
      t2TopMargin: pitch > 13 ? 4 : 3,
      textColor: CPCColor.brightWhite,
      // the bar takes the colour of the selected item's group (selectionBarColor
      // false) and the text goes black on it
      selectionTextColor: CPCColor.black,
      selectionBarColor: false,
      hoverColor: '#404040ff',
      selectionHoverColor: false,
      clickColor: '#606060ff',
      selectionClickColor: false,
      // the item with that event, or the first
      selection: Math.max(0, this.menuItems.findIndex((item) => item.event.id === selectionItem))
    };
    /** the look of the dialogs the menu opens (GameApp.dialogProperties) */
    this.dialogProperties = this.app.dialogProperties;

    this.sceneryEntity = null;
    this.versionEntity = null;
    this.remakeEntity = null;
    this.menuEntity = null;
    this.newVersionAvailable = false;
    // the window of the dialog open from the menu (openDialog), while it lasts
    this.dialogEntity = null;
  } // constructor

  init() {
    super.init();

    this.sendEvent(0, {id: 'closeAllAudioBuses'});
  } // init

  /**
   * ★ The whole scenery of the original's title (`$305A`): besides the palm
   * and the grass of SceneryModel the sign, the lion and the plants from the row 15 — the entries 0-6 of the table `$2EFE`.
   */
  moreScenery() {
    return MenuModel.SCENERY;
  } // moreScenery

  /**
   * The menu's own objects over the scenery, on the desktop (no panel).
   */
  initScreen() {
    // the items from the picture's top left corner to the leaves and to
    // the JUNGLE sign (MenuModel.MENU_*), as the ZX version has them
    this.menuEntity = new MenuEntity(this.desktopEntity, MenuModel.MENU_X, MenuModel.MENU_Y, MenuModel.MENU_WIDTH, MenuModel.MENU_HEIGHT, this.desktopEntity.bkColor, this.menuOptions, this, this.getMenuData);
    this.desktopEntity.addEntity(this.menuEntity);

    // the version in the menu's font, at the left where the items' text
    // begins, half way between the items and the green plant; still a
    // button, because a newer version on the server turns it into UPGRADE !
    this.versionEntity = new ButtonEntity(this.desktopEntity, this.app.fonts.cpcFonts8x8Proportional, MenuModel.VERSION_X, MenuModel.VERSION_Y, MenuModel.VERSION_WIDTH, 8, 'v'+this.app.version, {id: 'upgradeApp'}, [], CPCColor.white, CPCColor.black, {align: 'left'});
    this.desktopEntity.addEntity(this.versionEntity);
    // suppress the hover/click colors resolved in init(), so the button always
    // looks like plain text
    this.versionEntity.hoverColor = false;
    this.versionEntity.clickColor = false;
    this.checkServerVersion();
    // the version and the remake's line are grey — the machine's `white`,
    // the half-bright one (operator 2026-12-21)
    // the remake's own line: up the screen (turned by 90 degrees, read from
    // the bottom) in the 5x5 font, in the gap left of the palm
    // tree's trunk; 6 px wide, because the comma hangs one point under the
    // 5 of the font
    this.remakeEntity = new TextEntity(this.desktopEntity, this.app.fonts.fonts5x5, MenuModel.REMAKE_X, MenuModel.REMAKE_Y, 6, MenuModel.REMAKE_HEIGHT, MenuModel.REMAKE_TEXT, CPCColor.white, false, {align: 'center', rotation: 90});
    this.desktopEntity.addEntity(this.remakeEntity);
  } // initScreen

  checkServerVersion() {
    var receiver = {
      id: this.id+'Version',
      fetchDataId: '',
      setData: (data) => {
        if (data.data.version && data.data.version !== 'unknown' && data.data.version !== this.app.version) {
          this.newVersionAvailable = true;
          this.showVersion();
        }
      },
      errorData: () => {}
    };
    receiver.fetchDataId = this.app.fetchData('version.db', false, {}, receiver);
  } // checkServerVersion

  getMenuData(self, key, row) {
    switch (key) {

      case 'numberOfItems':
        return self.menuItems.length;

      case 't2':
        switch (self.menuItems[row].t2) {
          case 'playerName':
            return self.app.playerName;
          case 'sounds':
            return self.volumeText(self.app.audioManager.volume.sounds);
          case 'music':
            return self.volumeText(self.app.audioManager.volume.music);
        }
        break;

      default:
        if (key in self.menuItems[row]) {
          return self.menuItems[row][key];
        }
        break;

    }
    return '';
  } // getMenuData

  /**
   * The level as the volume dialog words it (VolumeControl.levelText): OFF,
   * 10%..90%, MAX.
   * @param {number} volume - A slider's 0-10.
   * @returns {string}
   */
  volumeText(volume) {
    return VolumeControl.levelText(volume);
  } // volumeText

  /**
   * Opens a dialog from the menu: svision's window with the title
   * (DialogEntity), placed and coloured by the dialog properties, and the
   * contents the factory makes for it, as the modal of the desktop.
   * @param {string} title - The text of the title bar.
   * @param {Function} contentFactory - Called with the window, returns the contents entity.
   */
  openDialog(title, contentFactory) {
    var p = this.dialogProperties;
    this.dialogEntity = new DialogEntity(this.desktopEntity, p.x, p.y, p.width, p.height, title, p, contentFactory);
    this.desktopEntity.addModalEntity(this.dialogEntity);
  } // openDialog

  /**
   * The version line: the version number, or UPGRADE ! in red when the
   * server has a newer one.
   */
  showVersion() {
    if (!this.versionEntity) {
      return;
    }
    if (this.newVersionAvailable) {
      this.versionEntity.setText('UPGRADE !');
      this.versionEntity.setPenColor(CPCColor.brightRed);
    } else {
      this.versionEntity.setText('v'+this.app.version);
      this.versionEntity.setPenColor(CPCColor.white);
    }
  } // showVersion

  /**
   * Asks for the browser's gesture for audio before an action that plays
   * sound: WaitForAudioEventEntity in a window without a title, centred on
   * the screen, coloured by the `waitForAudioEvent` dialog properties.
   * @param {string} continueEvent - The event sent when the gesture comes.
   */
  openWaitForAudioEvent(continueEvent) {
    var p = this.dialogProperties.waitForAudioEvent;
    var x = Math.floor((this.desktopWidth-p.width)/2), y = Math.floor((this.desktopHeight-p.height)/2);
    this.desktopEntity.addModalEntity(new DialogEntity(this.desktopEntity, x, y, p.width, p.height, false, p, (dialog) => new WaitForAudioEventEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, continueEvent, p)));
  } // openWaitForAudioEvent

  handleEvent(event) {
    // the dialog's window closing — the desktop removes it in super.handleEvent
    if (event.id == 'destroy' && event.entity === this.dialogEntity) {
      this.dialogEntity = null;
    }
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'startGame':
        if (!this.app.playerName.length) {
          this.openDialog('PLAYER NAME', (dialog) => new CPCPlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, true, this.dialogProperties));
          return true;
        } else {
          if (this.app.inputEventsManager.needEventForAudio()) {
            this.openWaitForAudioEvent('startGame2');
            return true;
          }
        }
      case 'startGame2':
        // ★ as the original: its title first (mainModel.js), a key there
        // starts the game
        this.app.setModel('MainModel');
        return true;

      case 'startTapeLoading':
        // ★ the load is silent: the CPC does not play the tape
        this.app.setModel('TapeLoadingModel');
        return true;

      case 'setPlayerName':
        this.openDialog('PLAYER NAME', (dialog) => new CPCPlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, false, this.dialogProperties));
        return true;

      case 'showHallOfFame':
        // a screen of its own (hallOfFameModel.js); silent, so no gesture for
        // audio is needed on the way
        this.app.setModel('HallOfFameModel');
        return true;

      case 'setSounds':
        // the sample is AudioManager.volumeSample
        this.openDialog('SOUNDS', (dialog) => new CPCVolumeEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, 'sounds', 'audioBusSoundsLevel', 'volumeSample', this.dialogProperties));
        return true;

      case 'setMusic':
        // the sample is the first seconds of the title's tune (AudioManager, the bus `music`)
        this.openDialog('MUSIC', (dialog) => new CPCVolumeEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, 'music', 'audioBusMusicLevel', 'musicSample', this.dialogProperties));
        return true;

      case 'setSettings':
        // a screen of its own (SettingsModel)
        this.app.setModel('SettingsModel');
        return true;

      case 'switchPlatform':
        // the next version in the server's order; the page restarts and
        // boots on it (R-065)
        this.app.switchPlatform(this.nextPlatform());
        return true;

      case 'showAbout':
        // a screen of its own (aboutModel.js)
        this.app.setModel('AboutModel');
        return true;

      case 'upgradeApp':
        if (this.newVersionAvailable) {
          this.app.upgradeApp();
        }
        return true;

    }

    return false;
  } // handleEvent

  loopScreen(timestamp) {
    if (this.menuEntity) {
      // a player's name too long for its column ping-pongs
      this.menuEntity.loopEntity(timestamp);
    }
  } // loopScreen

  /**
   * The version the item SWITCH TO goes to: the next one in the server's
   * order.
   * @returns {string} 'zx' or 'cpc'.
   */
  nextPlatform() {
    return this.platforms[(this.platforms.indexOf(window.appPlatformName)+1)%this.platforms.length];
  } // nextPlatform

  /**
   * How the menu names a version of the game.
   * @param {string} platform - 'zx' or 'cpc'.
   * @returns {string}
   */
  static platformLabel(platform) {
    return MenuModel.PLATFORM_LABELS[platform] || String(platform || '').toUpperCase();
  } // platformLabel

} // MenuModel

/** ? where the items are: the left edge and the width in pixels (the picture's columns 0-23 and a bit), and the picture's row of the version */
// the items from the picture's top left corner (the picture begins 32 px
// into the machine's lines) to the palm tree's leaves, which begin at x 234,
// and down to the JUNGLE sign, whose top is line 120
MenuModel.MENU_X = 32;
MenuModel.MENU_Y = 0;
MenuModel.MENU_WIDTH = 202;
MenuModel.MENU_HEIGHT = 120;
/** the version: where the items' text begins (the margin 3), half way between the items and the plant (its top is line 160) */
MenuModel.VERSION_X = 35;
MenuModel.VERSION_Y = 136;
MenuModel.VERSION_WIDTH = 96;
/** the remake's line up the screen, left of the palm tree's trunk (x 272): the columns 266-271 are empty from line 15 to line 183 */
MenuModel.REMAKE_TEXT = 'REMAKE BY L. MITRENGA, CC BY-NC-SA';
MenuModel.REMAKE_X = 266;
MenuModel.REMAKE_Y = 16;
MenuModel.REMAKE_HEIGHT = 168;
/** the versions of the game as the menu names them (R-065) */
MenuModel.PLATFORM_LABELS = {zx: 'ZX SPECTRUM', cpc: 'AMSTRAD CPC'};

/** ★ the scenery besides the palm and the grass (ScreenComposer.PALM_AND_GRASS) */
MenuModel.SCENERY = [0, 1, 2, 3, 4, 5, 6];
