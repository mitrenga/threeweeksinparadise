// begin code

/**
 * What the firmware of the Amstrad CPC 464 puts on the screen while the
 * tape of the original loads — before the tape's own loader takes over —
 * and what the loader makes of the screen.
 *
 * ★ The tape begins with one file for the firmware: `PARADISE`, machine
 * code, no BASIC. `RUN"` loads it: the machine says `Press PLAY then any
 * key:`, waits for a key, starts the motor and, when it has read the header
 * of the file, says `Loading PARADISE block 1`. When the file is in, the
 * firmware clears the screen, puts the pens back and starts the code — the
 * tape's loader (turboLoader.js). ★ The loader narrows the picture to 32
 * by 24 characters in the middle of the lines (CRTC R1, R2 and R6), turns
 * the border black and sets the pens of the loading picture in mode 1;
 * before it starts the program it sets the game's pens and mode 0
 * (data/cpc/tape.json `display`).
 *
 * Everything goes to a CPCVideoRAM as the firmware writes it to the video
 * memory: tools/cpc/matchtape.mjs holds the 16 KB, the mode, the pens, the
 * border and the CRTC after each step against the machine in a simulator
 * (`build/cpc/loading/screens.json`).
 *
 * ? The firmware draws its cursor into the video memory; here the cursor
 * is the video RAM's own (CPCVideoRAM.showCursor) and the entity draws it.
 */
export class FirmwareScreens {

  /**
   * @param {CPCVideoRAM} videoRAM - The screen.
   * @param {Object} font - The firmware's character set (CPCFonts8x8).
   * @param {Object} tape - data/cpc/tape.json.
   */
  constructor(videoRAM, font, tape) {
    this.videoRAM = videoRAM;
    this.font = font;
    this.tape = tape;
  } // constructor

  /**
   * The pens of the firmware after the switch.
   */
  pens() {
    var firmware = this.tape.firmware;
    var video = this.videoRAM;
    for (var pen = 0; pen < firmware.inks.length; pen++) {
      video.setPen(pen, firmware.inks[pen]);
    }
    // ★ the pens 14 and 15 flash between two colours each; the first pair
    var first = firmware.flashing[firmware.flashing.length-1];
    video.setPen(14, first[0]).setPen(15, first[1]);
  } // pens

  /**
   * ★ The machine switched on: mode 1, the blue screen, the banner and
   * `Ready` with the cursor under it.
   */
  boot() {
    var firmware = this.tape.firmware;
    var video = this.videoRAM;
    video.setMode(firmware.mode).setBorder(firmware.border);
    this.pens();
    video.setTextPens(1, 0).clear(0);
    firmware.banner.forEach((line) => video.print(line+'\n', this.font));
    video.showCursor(true);
  } // boot

  /**
   * A character typed at the BASIC.
   * @param {string} char - The character.
   */
  type(char) {
    this.videoRAM.print(char, this.font);
  } // type

  /**
   * ★ ENTER after `RUN"`: the firmware asks for the recorder's key.
   */
  enter() {
    this.videoRAM.print('\n'+this.tape.firmware.pressPlay+' ', this.font);
  } // enter

  /**
   * ★ A key after the prompt: the cursor goes and the motor starts.
   */
  key() {
    this.videoRAM.showCursor(false);
  } // key

  /**
   * ★ The header of the file read: its name and the block.
   */
  found() {
    var file = this.tape.file;
    this.videoRAM.print('\n'+this.tape.firmware.loading+file.name+' block '+file.block+'\n', this.font);
  } // found

  /**
   * ★ The file is in: before it starts the code, the firmware clears the
   * screen and puts its pens back.
   */
  run() {
    this.pens();
    this.videoRAM.setTextPens(1, 0).clear(0);
  } // run

  /**
   * ★ The loader's `$A14D` (before the blocks) and `$A10B` (before the
   * program starts): the size and the place of the picture, the border,
   * the pens and the mode. The video memory stays as it is.
   * @param {string} name - `picture` or `game` of data/cpc/tape.json `display`.
   */
  display(name) {
    FirmwareScreens.show(this.videoRAM, this.tape.display[name]);
  } // display

  /**
   * @param {CPCVideoRAM} video - The screen.
   * @param {Object} display - `{mode, inks, border, crtc}`.
   */
  static show(video, display) {
    video.setCRTC(display.crtc).setBorder(display.border).setPens(display.inks).setMode(display.mode);
  } // show

} // FirmwareScreens
