const { ZXMachineSounds } = await import('../svision/js/platform/canvas2D/zx/zxMachineSounds.js?ver='+window.srcVersion);
// begin code

/**
 * The tape as it sounds: the blocks of data/zx/tape.json (tools/mktape.py)
 * as svision pulse data, each in its own timing — the header and the BASIC
 * in the ROM's (pilot 2168 T, sync 667 / 735 T, bits 855 / 1710 T), the one
 * turbo block in the tape's loader's (bits 595 / 1190 T).
 *
 * - {@link TapeSounds.block}: a block **with its bytes** — the header
 *   (data/zx/tape.json). The sound says when its pilot is over
 *   (`tapePilotEnd`), sends `tapeByte` after every byte of the block's
 *   content and `tapeBlockEnd` when it is over.
 * - {@link TapeSounds.picture}: ★ the turbo block, of which the remake has
 *   the start — the flag and the 6912 bytes of the loading picture
 *   (data/zx/loading.json). Its pilot, its sync and those bytes sound as
 *   they are on the tape, `tapeByte` after every byte of the picture (`at`
 *   is its offset from `$4000`; the last one is 6911); then the sound goes
 *   on with random bits in the same timing for as long as the
 *   caller lets it — the program, of which not a byte is in the repository.
 * - {@link TapeSounds.pilot} and {@link TapeSounds.noise}: the pilot tone and
 *   data of no content for the BASIC, which the remake does not carry.
 *
 * Free of the audio manager so that tools/matchtape.mjs can check the pulses
 * against the tape under Node (R-001).
 */
export class TapeSounds {

  /**
   * @param {number} sampleRate
   * @param {number} level - Bus volume.
   * @param {Object} block - The block of data/zx/tape.json.
   * @param {Uint8Array|string} bytes - Its bytes as they go on the tape
   *        (flag and checksum included), or a hexadecimal string.
   * @returns {Object} svision pulse data.
   */
  static block(sampleRate, level, block, bytes) {
    var length = typeof bytes === 'string' ? bytes.length/2 : bytes.length;
    return ZXMachineSounds.tapeBlock(sampleRate, level, block, bytes,
      {pilotEndEvent: 'tapePilotEnd', byteEvent: 'tapeByte', endEvent: 'tapeBlockEnd',
       firstEventByte: 1, lastEventByte: length-2, eventData: {block: block.block}});
  } // block

  /**
   * ★ The turbo block: its start with the bytes the remake has, then noise.
   * @param {number} sampleRate
   * @param {number} level - Bus volume.
   * @param {Object} block - The block of data/zx/tape.json.
   * @param {Uint8Array} bytes - The flag and the picture (data/zx/loading.json).
   * @returns {Object} svision pulse data.
   */
  static picture(sampleRate, level, block, bytes) {
    var data = ZXMachineSounds.tapeBlock(sampleRate, level, block, bytes,
      {pilotEndEvent: 'tapePilotEnd', byteEvent: 'tapeByte',
       firstEventByte: 1, lastEventByte: bytes.length-1, eventData: {block: block.block}});
    // the block goes on: the pulse that closes a block does not belong
    // here. The event of the last byte is then the one at the end of the
    // list, which the handlers send as well
    data.pulses.pop();
    // the fragments of tapeBlock: 3 a zero bit, 4 a one bit, two pulses each
    data.infinityRndPulses = {fragments: [3, 4], quantity: 2};
    return data;
  } // picture

  /**
   * The pilot tone of a block on its own, to be repeated.
   * @returns {Object} svision pulse data.
   */
  static pilot(sampleRate, level, block) {
    return {fragments: [ZXMachineSounds.pulse(sampleRate, block.pilot)], pulses: [0], volume: level};
  } // pilot

  /**
   * Data of no content in a block's timing: the two sync pulses and endless
   * random bits, until the caller stops them.
   * @returns {Object} svision pulse data.
   */
  static noise(sampleRate, level, block) {
    var fragments = [block.sync[0], block.sync[1], block.zero, block.one].map(
      (tStates) => ZXMachineSounds.pulse(sampleRate, tStates));
    return {fragments: fragments, pulses: [0, 1], volume: level,
            infinityRndPulses: {fragments: [2, 3], quantity: 2}};
  } // noise

  /**
   * How long pulse data play, in ms, **as they sound**: the pulse lengths
   * rounded to whole samples play longer than the tape's own time. The
   * endless noise after them is not counted.
   * @param {Object} audioData - svision pulse data.
   * @param {number} sampleRate
   * @returns {number} Milliseconds.
   */
  static duration(audioData, sampleRate) {
    var samples = 0;
    for (var i = 0; i < audioData.pulses.length; i++) {
      samples += audioData.fragments[audioData.pulses[i]];
    }
    return Math.round(samples*1000/sampleRate);
  } // duration

  /**
   * Bytes out of base64.
   * @param {string} text
   * @returns {Uint8Array}
   */
  static base64(text) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } // base64

} // TapeSounds
