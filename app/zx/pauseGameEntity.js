const { AbstractEntity } = await import('../svision/js/abstractEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { MenuEntity } = await import('../svision/js/platform/canvas2D/menuEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
// begin code

/**
 * The pause panel. ★ The original pauses on the key `4` until another key
 * (`$BE79`) and leaves the game for its menu on CAPS SHIFT + SPACE
 * (`$BE83`). RESUME / SOUNDS / EXIT is the remake's own, like the main menu
 * itself. The original has a beeper only, so SOUNDS
 * is the one switch.
 *
 * The look (the operator, 2027-01-02): no frame — a band with the title
 * along the top, grey, and under it the items on bright white, the chosen one on a grey
 * bar; the letters black everywhere (otherwise the
 * colours of the CPC version). All of it in
 * the menu's font. Its top left corner is on the cell grid (gameModel.js).
 */
export class PauseGameEntity extends AbstractEntity {

  /**
   * @param {Object} [colors] - {bkColor, titleColor, titleTextColor}: the
   *        colour under the items, of the band of the title and of the
   *        title's letters; bright white, grey and black without it.
   */
  constructor(parentEntity, x, y, width, height, title, exitModel, colors = {}) {
    super(parentEntity, x, y, width, height, false, false);
    this.id = 'PauseGameEntity';

    this.title = title;
    this.exitModel = exitModel;
    this.bkPanelColor = colors.bkColor || ZXColor.brightWhite;
    this.titleColor = colors.titleColor || ZXColor.white;
    this.titleTextColor = colors.titleTextColor || ZXColor.black;
    this.menuItems = [
      {t1: 'RESUME GAME', event: {id: 'closePauseGame'}},
      {t1: 'SOUNDS', event: {id: 'changeSoundsState'}},
      {t1: 'MUSIC', event: {id: 'changeMusicState'}},
      {t1: 'EXIT GAME', event: {id: 'exitGame'}}
    ];
    // the menu's font (the remake's own screens have it)
    this.fonts = this.app.fonts.zxFonts8x8Menu;
    // the band of the title along the top
    this.titleHeight = 8;
    // the bar keeps 8 px from the sides and 12 px from the band and from
    // the bottom edge: rows of 12 px, 14 px apart. itemPitch has to be set,
    // the menu's own is 16
    this.menuOptions = {
      fonts: this.fonts,
      leftMargin: 8,
      rightMargin: 8,
      topMargin: 12,
      itemHeight: 12,
      itemPitch: 14,
      t1LeftMargin: 3,
      t1TopMargin: 2,
      t2Width: 48,
      t2RightMargin: 3,
      t2TopMargin: 2,
      textColor: ZXColor.black,
      selectionTextColor: ZXColor.black,
      selectionBarColor: ZXColor.white,
      hoverColor: '#0000001e',
      selectionHoverColor: '#00000018',
      clickColor: '#0000002e',
      selectionClickColor: '#00000030'
    };
  } // constructor

  init() {
    super.init();
    var t = this.titleHeight;
    // the band of the title: grey, the title black and centred
    this.addEntity(new AbstractEntity(this, 0, 0, this.width, t, false, this.titleColor));
    this.addEntity(new TextEntity(this, this.fonts, 0, 0, this.width, t, this.title, this.titleTextColor, false, {align: 'center'}));
    // the items under it, over all of the panel's width: no frame
    this.addEntity(new MenuEntity(this, 0, t, this.width, this.height-t, this.bkPanelColor, this.menuOptions, this, this.getMenuData));
  } // init

  getMenuData(self, key, row) {
    switch (key) {
      
      case 'numberOfItems':
        return self.menuItems.length;

      case 't2':
        switch (row) {
          case 1:
            return self.app.muted.sounds ? 'MUTE' : 'ON';
          case 2:
            return self.app.muted.music ? 'MUTE' : 'ON';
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

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
            this.sendEvent(-1, 1, {id: 'continueGame'});
            this.destroy();
            return true;
        }
        break;

      case 'closePauseGame':
        this.sendEvent(-1, 1, {id: 'continueGame'});
        this.destroy();
        return true;
        
      case 'changeSoundsState':
        this.app.muted.sounds = !this.app.muted.sounds;
        this.sendEvent(0, 0, {id: 'muteAudioBus', bus: 'sounds', muted: this.app.muted.sounds});
        this.sendEvent(1, 0, {id: 'refreshMenu'});
        return true;

      case 'changeMusicState':
        this.app.muted.music = !this.app.muted.music;
        this.sendEvent(0, 0, {id: 'muteAudioBus', bus: 'gameMusic', muted: this.app.muted.music});
        // the intro's tune (the panel OPTIONS of MainModel)
        this.sendEvent(0, 0, {id: 'muteAudioBus', bus: 'music', muted: this.app.muted.music});
        this.sendEvent(0, 0, {id: 'muteAudioBus', bus: 'tune128', muted: this.app.muted.music});
        this.sendEvent(1, 0, {id: 'refreshMenu'});
        return true;

      case 'exitGame':
        // a game left unfinished stores how it stands (GameModel.leaveGame)
        if (typeof this.app.model.leaveGame === 'function') {
          this.app.model.leaveGame();
        }
        this.app.setModel(this.exitModel);
        return true;
    }

    return false;
  } // handleEvent

} // PauseGameEntity
