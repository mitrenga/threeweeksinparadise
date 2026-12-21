const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { MenuEntity } = await import('../svision/js/platform/canvas2D/menuEntity.js?ver='+window.srcVersion);
const { ZXPlayerNameEntity } = await import('../svision/js/platform/canvas2D/zx/zxPlayerNameEntity.js?ver='+window.srcVersion);
const { ZXVolumeEntity } = await import('../svision/js/platform/canvas2D/zx/zxVolumeEntity.js?ver='+window.srcVersion);
const { ZXSettingsEntity } = await import('../svision/js/platform/canvas2D/zx/zxSettingsEntity.js?ver='+window.srcVersion);
const { ZXWaitForAudioEventEntity } = await import('../svision/js/platform/canvas2D/zx/zxWaitForAudioEventEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
const { ZXDialogEntity } = await import('../svision/js/platform/canvas2D/zx/zxDialogEntity.js?ver='+window.srcVersion);
const { ZXDialogProperties } = await import('../svision/js/platform/canvas2D/zx/zxDialogProperties.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * Main menu of the ZX version, the same structure as the other ZX remakes.
 *
 * ★ The original's own menu (`$BBA5`) only chooses the controls — 1
 * Sinclair, 2 Kempston, 3 keyboard, 4 to start — on a screen of its own: a
 * palm tree down the right edge, the jungle along the bottom and the four
 * items above it (ScreenComposer.sceneryBBA5 and itemsBAD1;
 * tools/matchscreen.mjs holds them against the original's video memory).
 * The remake's menu is its own, as with its siblings (ZADANI chap. 10):
 * the player's name, the hall of fame on the server, SOUNDS, SETTINGS (the
 * keys, the touch controls, the gamepad), LOAD TAPE and ABOUT GAME.
 *
 * ? The look is a proposal for the operator (CHECKLIST H4): **the
 * original's menu screen without its four items** — the palm tree and the
 * jungle composed by the original's routine out of data/zx/screen.json —
 * and the remake's items where the original has its own, green as the
 * original's are, the selected one on a white bar.
 *
 * **The platform** (R-065): when the server says the game has more than one
 * version (`window.appPlatforms`), the menu gets the item SWITCH TO <the other version>; choosing
 * it writes the cookie and restarts the page (AbstractApp.switchPlatform).
 * With one version the item is not there.
 *
 * The menu itself never touches the audio buses (R-024); items that need
 * sound go through ZXWaitForAudioEventEntity first when the browser wants a
 * user gesture.
 */
export class MenuModel extends AbstractModel {

  constructor(app, selectionItem) {
    super(app);
    this.id = 'MenuModel';

    // ★ the items of the original's menu are bright green on black (the
    // table `$BA8B`); ? the remake's are the same, all of them
    var game = ZXColor.brightGreen, choice = ZXColor.brightGreen, about = ZXColor.brightGreen;
    this.menuItems = [
      {t1: 'START GAME', event: {id: 'startGame'}, penColor: game},
      {t1: 'PLAYER NAME', event: {id: 'setPlayerName'}, penColor: game, t2: 'playerName'},
      {t1: 'HALL OF FAME', event: {id: 'showHallOfFame'}, penColor: game},
      {t1: 'SOUNDS', event: {id: 'setSounds'}, penColor: choice, t2: 'sounds'},
      {t1: 'MUSIC', event: {id: 'setMusic'}, penColor: choice, t2: 'music'},
      {t1: 'SETTINGS', event: {id: 'setSettings'}, penColor: choice},
      {t1: 'LOAD TAPE', event: {id: 'startTapeLoading'}, penColor: choice},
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
    this.menuOptions = {
      // the game's letters — the ROM's made bold (GameApp.boldFont); the
      // version line, the dialogs and the other screens stay in the ROM's
      fonts: this.app.fonts.zxFonts8x8Menu,
      // the selection bar from the very left edge to x 199, 1 px short of
      // the leaves (they begin at x 201)
      leftMargin: 0,
      rightMargin: 1,
      topMargin: 0,
      // eight items of 15 px, or nine of 13 with SWITCH TO: 120 px at most;
      // the selection bar a point lower than the pitch (operator
      // 2026-12-21): the same margin above the letters and below them
      itemHeight: this.menuItems.length > 8 ? 12 : 14,
      // MenuEntity's own pitch is 16: without this the items run over the
      // version line
      itemPitch: this.menuItems.length > 8 ? 13 : 15,
      t1LeftMargin: 3,
      t1TopMargin: this.menuItems.length > 8 ? 2 : 3,
      // wide enough for ZX SPECTRUM in the bold font
      t2Width: 112,
      t2RightMargin: 3,
      t2TopMargin: this.menuItems.length > 8 ? 2 : 3,
      textColor: ZXColor.brightGreen,
      // the selected item black on a bright white bar
      selectionTextColor: ZXColor.black,
      selectionBarColor: ZXColor.brightWhite,
      hoverColor: '#333333ff',
      selectionHoverColor: false,
      clickColor: '#444444ff',
      selectionClickColor: false,
      // the item with that event, or the first
      selection: Math.max(0, this.menuItems.findIndex((item) => item.event.id === selectionItem))
    };
    // the dialogs opened from the menu: a black window with the title in
    // bright red over the black screen. The contents come from svision and are
    // laid out for 200 x 124 px; the window has no frame, only the title bar,
    // so they get 192 x 117 — the right edge of the volume panel (MAX, +) and
    // of the keyboard loses up to 6 px, the bottom row moves up with the
    // height. It fills cells 4-27 in width and has the title on the row of
    // the menu's first item (y 42), with the bottom edge at 168. What is not set here is the default of
    // ZXDialogProperties (the look of Manic Miner)
    this.dialogProperties = ZXDialogProperties.merge({
      x: 32,
      y: 42,
      width: 192,
      height: 126,
      frameWidth: 0,
      titleColor: ZXColor.brightRed,
      bkColor: ZXColor.black,
      // the title and the buttons in the proportional ROM font, as the about
      // screen and the hall of fame have them
      fonts: 'zxFonts8x8',
      theme: {
        buttonFont: 'zxFonts8x8',
        penColor: ZXColor.brightWhite,
        valueColor: ZXColor.brightCyan,
        selectionColor: ZXColor.brightYellow,
        selectionPenColor: ZXColor.black,
        hoverColor: '#333333ff',
        clickColor: '#444444ff',
        separatorColor: ZXColor.brightWhite,
        iconColor: ZXColor.brightCyan,
        sliderColor: ZXColor.brightWhite,
        keyboardButtonsBkColor: ZXColor.brightCyan,
        // the default keyboard is 194 px wide, the panel 192: the rows are shifted
        // by 7 instead of 9 and SPACE is 23 instead of 25, so the widest row is
        // exactly 192. `update` merges `buttons` key by key (the other keys stay)
        // and replaces `rows` whole
        keyboardLayout: {
          action: 'update',
          options: {
            rows: [{shiftX: 0}, {shiftX: 5}, {shiftX: 10}, {shiftX: 0}],
            buttons: {
              '⇧': {width: 19},
              ' ': {width: 21}
            }
          }
        }
      },
      // the remap dialog covers the whole settings window, its title bar
      // included: the contents start 9 px under the top of the window, so the
      // dialog sits at -9 and the contents must not clip it. It looks like the
      // settings window itself: no frame, black panel, the title in bright
      // red, the same colours inside
      clipsChildren: false,
      remapKeys: {
        x: 0,
        y: -9,
        width: 192,
        height: 126,
        frameWidth: 0,
        titleColor: ZXColor.brightRed,
        bkColor: ZXColor.black,
        theme: {
          penColor: ZXColor.brightWhite,
          valueColor: ZXColor.brightCyan,
          // the field awaiting the key: black cursor on cyan
          selectionColor: ZXColor.cyan,
          selectionPenColor: ZXColor.black
        }
      },
      // the gesture for audio: the popup of the about panel, black on yellow
      waitForAudioEvent: {frameColor: ZXColor.black, bkColor: ZXColor.brightYellow, theme: {penColor: ZXColor.black}}
    });

    // the settings and the volume dialogs: the window from row 3 to row 22
    // (24-176), so that the title is where the hall of fame and the about
    // screen have their heading and the bottom buttons end at 174, as their
    // buttons do
    this.settingsProperties = DialogTheme.mergeDeep(this.dialogProperties, {
      y: 24,
      height: 152,
      // and the settings window all the width of the desktop
      x: 0,
      width: 256,
      // the remap dialog covers the whole settings window, so it grows with
      // it; it and the gamepad list are in the proportional ROM font as well
      remapKeys: {
        width: 256,
        height: 152,
        fonts: 'zxFonts8x8',
        theme: {labelFont: 'zxFonts8x8', buttonFont: 'zxFonts8x8'}
      },
      // eight rows of the font's height plus 5 in a 1 px frame
      // (SelectingGamepadEntity.windowHeight): 106 px instead of 83
      selectingGamepad: {
        height: 106,
        fonts: 'zxFonts8x8',
        theme: {labelFont: 'zxFonts8x8'}
      },
      // its items in the proportional ROM font too: all of the labels fit in
      // the full width (the widest is FLY RIGHT); only the mouse tab's
      // CONTROL IS DISABLED is 15 px wider than its area and spills into the
      // margins on either side
      theme: {labelFont: 'zxFonts8x8'}
    });
    // the volume dialog: rows 3-22 as well, its labels in the proportional
    // ROM font too, and the window 240 px wide (8-248) instead of 192, because
    // CHANGE VOLUME FOR GAME SOUNDS is 226 px in that font
    this.soundsProperties = DialogTheme.mergeDeep(this.dialogProperties, {
      y: 24,
      height: 152,
      x: 8,
      width: 240,
      theme: {labelFont: 'zxFonts8x8'}
    });

    // the player name dialog: the same black window, but the keys of its
    // keyboard bright white and a held CAPS SHIFT / SYMBOL SHIFT bright
    // yellow; the other dialogs keep the menu's. The window is rows 3-22
    // (24-176) like the settings and the volume dialogs, so the title is where
    // theirs is and CANCEL / OK end where their buttons do. The prompt, the
    // input and the keyboard, centred between the top and the buttons, are
    // moved 5 px down to stay where the window of 34-176 had them. A plain
    // deep merge over the menu's properties: ZXDialogProperties.merge would
    // fill them in from the ZX defaults again (the yellow window of Manic Miner)
    this.playerNameProperties = DialogTheme.mergeDeep(this.dialogProperties, {
      y: 24,
      height: 152,
      theme: {
        inputBlockShift: 5,
        keyboardButtonsBkColor: ZXColor.brightWhite,
        keyboardButtonsShiftColor: ZXColor.brightYellow
      }
    });

    this.titleEntity = null;
    this.subtitleEntity = null;
    this.versionEntity = null;
    this.copyrightEntity = null;
    this.remakeEntity = null;
    this.menuEntity = null;
    this.newVersionAvailable = false;
    // the window of the dialog open from the menu (openDialog), while it lasts
    this.dialogEntity = null;
    this.gameInfoEntity = null;
  } // constructor

  newBorderEntity() {
    return new BorderEntity(false, false);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the original's menu is on black, border and paper (`$A4C9`)
    this.borderEntity.bkColor = ZXColor.black;
    this.desktopEntity.bkColor = ZXColor.black;

    // the data files: at once from localStorage, or from the server when
    // they are missing there (R-062)
    this.loadDataFiles(['zx/screen'], (files, error) => this.initData(files, error));

    this.sendEvent(0, {id: 'closeAllAudioBuses'});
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
    // ★ the scenery of the original's menu (`$BBA5`, the table `$BA4F`):
    // the palm tree in columns 30-31 and the jungle on rows 15-23
    if (files && files['zx/screen']) {
      var composer = new ScreenComposer(files['zx/screen']);
      composer.sceneryBBA5();
      this.titleEntity = new ZXVideoRAMEntity(this.desktopEntity, 0, 0);
      this.titleEntity.restore(composer.screen);
      this.desktopEntity.addEntity(this.titleEntity);
    }
    // ★ the original's items are on rows 2-12; the remake's fill the screen
    // from its top left corner: 200 px wide — up to the palm tree's leaves,
    // which begin at x 201 — and 120 high, down to the JUNGLE sign, whose
    // post begins on line 121
    this.menuEntity = new MenuEntity(this.desktopEntity, MenuModel.MENU_X, MenuModel.MENU_Y, MenuModel.MENU_WIDTH, MenuModel.MENU_HEIGHT, this.desktopEntity.bkColor, this.menuOptions, this, this.getMenuData);
    this.desktopEntity.addEntity(this.menuEntity);

    // the version in the menu's font, at the left where the items' text
    // begins, half way between the items and the green plant (its top is
    // line 160); still a button, because a newer version on the server
    // turns it into UPGRADE !
    var versionText = 'v'+this.app.version;
    this.versionEntity = new ButtonEntity(this.desktopEntity, this.app.fonts.zxFonts8x8Menu, MenuModel.VERSION_X, MenuModel.VERSION_Y, MenuModel.VERSION_WIDTH, 8, versionText, {id: 'upgradeApp'}, [], ZXColor.white, ZXColor.black, {align: 'left'});
    this.desktopEntity.addEntity(this.versionEntity);
    // suppress the hover/click colors resolved in init(), so the button always
    // looks like plain text
    this.versionEntity.hoverColor = false;
    this.versionEntity.clickColor = false;
    // the copyright line of the original under an open dialog (openDialog),
    // on row 23 as the about screen and the hall of fame have it
    this.copyrightEntity = new TextEntity(this.desktopEntity, this.app.fonts.zxFonts8x8Mono, 0, 23*8, this.desktopWidth, 8, '©1986 Mikro-Gen', ZXColor.white, false, {align: 'center', hide: true});
    this.desktopEntity.addEntity(this.copyrightEntity);
    this.checkServerVersion();
    // the remake's own line: up the screen (turned by 90 degrees, read from
    // the bottom) in the 5x5 font, white without BRIGHT as the version is
    // (operator 2026-12-21), in the gap left of the palm
    // tree's trunk (x 240-255) — columns 234-239 are empty in the scenery
    // from line 16 (under the leaves) to line 183 (above the jungle); the
    // text is 164 px long; the entity is 6 px wide, because the comma hangs
    // one point under the 5 of the font
    this.remakeEntity = new TextEntity(this.desktopEntity, this.app.fonts.fonts5x5, MenuModel.REMAKE_X, MenuModel.REMAKE_Y, 6, MenuModel.REMAKE_HEIGHT, MenuModel.REMAKE_TEXT, ZXColor.white, false, {align: 'center', rotation: 90});
    this.desktopEntity.addEntity(this.remakeEntity);

    // the flash clock of the ZX attributes (app.stack.flashState, 330 ms like
    // the ROM's 16 frames): the blinking cursor of the remap dialog and of the
    // player name input reads it, so the menu has to keep it going like every
    // other model
    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData


  checkServerVersion() {
    var receiver = {
      id: this.id+'Version',
      fetchDataId: '',
      setData: (data) => {
        if (data.data.version && data.data.version !== 'unknown' && data.data.version !== this.app.version) {
          this.newVersionAvailable = true;
          // not over the copyright line of an open dialog; showVersion() puts
          // UPGRADE ! there when the dialog closes
          if (this.dialogEntity === null) {
            this.showVersion();
          }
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
    return ZXVolumeEntity.levelText(volume);
  } // volumeText

  /**
   * Opens a dialog from the menu: the window with the title (ZXDialogEntity)
   * over the black screen below the panel, placed and coloured by the dialog
   * properties, and the contents the factory makes for it, as the modal of
   * the desktop.
   * @param {string} title - The text of the title bar.
   * @param {Function} contentFactory - Called with the window, returns the contents entity.
   */
  openDialog(title, contentFactory, properties) {
    var p = properties || this.dialogProperties;
    this.dialogEntity = new ZXDialogEntity(this.desktopEntity, p.x, p.y, p.width, p.height, title, p, contentFactory);
    this.desktopEntity.addModalEntity(this.dialogEntity);
    // while the dialog is open the bottom band shows the copyright line of the
    // original's screen on row 23, like the hall of fame and the about
    // screen do, and the version is away; it comes back when the dialog
    // closes (handleEvent, 'destroy' of the window; showVersion)
    this.versionEntity.hide = true;
    this.copyrightEntity.hide = false;
    this.remakeEntity.hide = true;
    // the dialogs would cut the scenery and the items in pieces, so both
    // go away with them: a dialog is on a black screen
    if (this.titleEntity) {
      this.titleEntity.hide = true;
    }
    this.menuEntity.hide = true;
  } // openDialog

  /**
   * Puts the version back on the bottom band: the version number, or UPGRADE !
   * in red when the server has a newer one.
   */
  showVersion() {
    this.versionEntity.hide = false;
    this.copyrightEntity.hide = true;
    this.remakeEntity.hide = false;
    if (this.titleEntity) {
      this.titleEntity.hide = false;
    }
    this.menuEntity.hide = false;
    if (this.newVersionAvailable) {
      this.versionEntity.setText('UPGRADE !');
      this.versionEntity.setPenColor(ZXColor.brightRed);
    } else {
      this.versionEntity.setText('v'+this.app.version);
      this.versionEntity.setPenColor(ZXColor.white);
    }
  } // showVersion

  /**
   * Asks for the browser's gesture for audio before an action that plays
   * sound: ZXWaitForAudioEventEntity in a window without a title, centred on
   * the screen, coloured by the `waitForAudioEvent` dialog properties.
   * @param {string} continueEvent - The event sent when the gesture comes.
   */
  openWaitForAudioEvent(continueEvent) {
    var p = this.dialogProperties.waitForAudioEvent;
    this.desktopEntity.addModalEntity(new ZXDialogEntity(this.desktopEntity, 66, 77, 124, 41, false, p, (dialog) => new ZXWaitForAudioEventEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, continueEvent, p)));
  } // openWaitForAudioEvent

  handleEvent(event) {
    // the dialog's window closing — the desktop removes it in super.handleEvent
    // and returns true, so the version has to come back before that
    if (event.id == 'destroy' && event.entity === this.dialogEntity) {
      this.dialogEntity = null;
      this.showVersion();
    }
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'startGame':
        if (!this.app.playerName.length) {
          this.openDialog('PLAYER NAME', (dialog) => new ZXPlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, true, this.playerNameProperties), this.playerNameProperties);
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

      case 'setPlayerName':
        this.openDialog('PLAYER NAME', (dialog) => new ZXPlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, false, this.playerNameProperties), this.playerNameProperties);
        return true;

      case 'showHallOfFame':
        // a screen of its own (hallOfFameModel.js); silent, so no gesture for
        // audio is needed on the way
        this.app.setModel('HallOfFameModel');
        return true;

      case 'setSounds':
        // the sample is AudioManager.volumeSample
        this.openDialog('SOUNDS', (dialog) => new ZXVolumeEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, 'sounds', 'audioBusSoundsLevel', 'volumeSample', this.soundsProperties), this.soundsProperties);
        return true;

      case 'setMusic':
        // the sample is the first notes of the title's tune (AudioManager, the bus `music`)
        this.openDialog('MUSIC', (dialog) => new ZXVolumeEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, 'music', 'audioBusMusicLevel', 'musicSample', this.soundsProperties), this.soundsProperties);
        return true;

      case 'setSettings':
        this.openDialog('SETTINGS', (dialog) => new ZXSettingsEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, this.app.controlsOptions, this.settingsProperties), this.settingsProperties);
        return true;

      case 'startTapeLoading':
        if (this.app.inputEventsManager.needEventForAudio()) {
          this.openWaitForAudioEvent('startTapeLoading2');
          return true;
        }
      case 'startTapeLoading2':
        this.app.setModel('TapeLoadingModel');
        return true;

      case 'switchPlatform':
        // the next version in the server's order; the page restarts and
        // boots on it (R-065)
        this.app.switchPlatform(this.nextPlatform());
        return true;

      case 'showAbout':
        // a screen of its own (aboutModel.js)
        if (this.app.inputEventsManager.needEventForAudio()) {
          this.openWaitForAudioEvent('showAbout2');
          return true;
        }
      case 'showAbout2':
        this.app.setModel('AboutModel');
        return true;

      case 'upgradeApp':
        if (this.newVersionAvailable) {
          this.app.upgradeApp();
        }
        return true;

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;
    }

    return false;
  } // handleEvent

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    } else if (this.menuEntity) {
      // a player's name too long for its column ping-pongs
      this.menuEntity.loopEntity(timestamp);
    }

    this.drawModel();
  } // loopModel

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

/** where the items are: from the top left corner to the palm tree's leaves and to the JUNGLE sign */
MenuModel.MENU_X = 0;
MenuModel.MENU_Y = 0;
MenuModel.MENU_WIDTH = 200;
MenuModel.MENU_HEIGHT = 120;
/** the version: where the items' text begins (the margin 3), half way between the items and the plant */
MenuModel.VERSION_X = 3;
MenuModel.VERSION_Y = 136;
MenuModel.VERSION_WIDTH = 96;
/** the remake's line up the screen, left of the palm tree's trunk */
MenuModel.REMAKE_TEXT = 'REMAKE BY L. MITRENGA, CC BY-NC-SA';
MenuModel.REMAKE_X = 234;
MenuModel.REMAKE_Y = 16;
MenuModel.REMAKE_HEIGHT = 168;
/** the versions of the game as the menu names them (R-065) */
MenuModel.PLATFORM_LABELS = {zx: 'ZX SPECTRUM', cpc: 'AMSTRAD CPC'};

export default MenuModel;
