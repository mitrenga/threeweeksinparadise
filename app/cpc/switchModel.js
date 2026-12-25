const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
const { MachineIcons } = await import('../machineIcons.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * SWITCH TO of the CPC version as a screen of its own on the scenery of SceneryModel (the
 * operator, 2026-12-25, after Pyjamarama's; the menu's item switched by
 * itself before): the heading in the colour SETTINGS has, the picture of
 * the machine of the other version (machineIcons.js) and on the row of
 * buttons CANCEL and OK where PLAYER NAME has them. The picture is in the
 * middle of the panel, between the heading and the buttons.
 *
 * There is nothing to choose from — the game has two versions, so the
 * screen has no menu (Pyjamarama's has one): the version it goes to is
 * the one the menu's item names, the next one in the server's order.
 *
 * OK (Enter, GamepadOK) switches to it — the cookie is written and the
 * page restarts on it (AbstractApp.switchPlatform, R-065); CANCEL (Escape,
 * GamepadExit) goes back to the menu, the cursor on SWITCH TO.
 */
export class SwitchModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'SwitchModel';

    // the picture of the machine (or null: no picture of it)
    this.iconEntity = null;
    // the version the screen goes to: the next one in the server's order, as the menu's item says
    var platforms = Array.isArray(window.appPlatforms) ? window.appPlatforms : [];
    this.platform = platforms.length > 1 ? platforms[(platforms.indexOf(window.appPlatformName)+1)%platforms.length] : false;
  } // constructor

  initPanel(panel, w, h) {
    var fonts = this.panelFonts();
    this.addTitle(['SWITCH TO'], false, {penColor: SceneryModel.CHOICE_COLOR});

    // the picture in the middle of the space between the heading and the buttons
    var top = SceneryModel.HEADING_Y+fonts.charsHeight;
    var bottom = h-SceneryModel.FOOT-2-(fonts.charsHeight+8);
    if (this.platform !== false && MachineIcons.has(this.platform)) {
      var size = MachineIcons.size(this.platform);
      this.iconEntity = MachineIcons.entity(panel, this.platform, Math.floor((w-size.width)/2), top+Math.floor((bottom-top-size.height)/2), SwitchModel.DRAWING);
      panel.addEntity(this.iconEntity);
    }

    // CANCEL and OK as PLAYER NAME has them, on the panel's row of buttons
    // over the grass: as wide as CANCEL plus 15, OK 3 px from the right
    // edge, CANCEL 2 px left of it
    var width = DialogTheme.textWidth(fonts, 'CANCEL')+15;
    var theme = this.app.dialogProperties.theme;
    this.addButton(-(3+width+2), width, 'CANCEL', {id: 'closeSwitch'}, ['Escape', 'GamepadExit'], theme.dangerButtonColor, theme.buttonPenColor);
    this.addButton(-3, width, 'OK', {id: 'switchOK'}, ['Enter', 'GamepadOK'], theme.okButtonColor, theme.buttonPenColor);
  } // initPanel

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'switchOK':
        // the page restarts and boots on the other version
        if (this.platform !== false) {
          this.app.switchPlatform(this.platform);
        }
        return true;

      case 'closeSwitch':
        this.app.setModel('MenuModel');
        return true;
    }

    return false;
  } // handleEvent

} // SwitchModel

/** the colours of a machine's drawing (machineIcons.js): its lines, its grey areas, and the stripes and the keys */
SwitchModel.DRAWING = {line: CPCColor.brightWhite, fill: CPCColor.white, red: CPCColor.brightRed, yellow: CPCColor.brightYellow, green: CPCColor.brightGreen, cyan: CPCColor.brightCyan, blue: CPCColor.brightBlue};

export default SwitchModel;
