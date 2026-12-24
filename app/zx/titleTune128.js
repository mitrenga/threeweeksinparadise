// begin code

/**
 * The title's tune of the **128K variant** of the original, as the writes
 * into the sound chip the original makes, each with its time in T states
 * of the Spectrum 128.
 *
 * ? The remake is the 48K version; of the 128K variant it has this tune
 * only: with COLOURS: NO CLASH (SETTINGS > DISPLAY) the intro plays it in
 * place of the beeper's tune of the 48K, which stays with COLOURS:
 * ORIGINAL (the operator, 2026-12-20; mainModel.js).
 *
 * ★ The 128K variant plays the tune by the loop `$C0E8` before its menu
 * (`$8DC0`): the player started (`$C135`), and then a step (`$C16D`), a
 * delay of 6000 turns and the keyboard, until a key comes — 144 840 T
 * (40.8 ms) a step on average, 513 steps and 20.949 s a round; the first
 * voice to end starts the tune again. A key ends it with `$3F` written to
 * the register 7.
 *
 * ★ The player is the one the CPC version has (app/cpc/titleTune.js) at
 * other addresses and with the notes the same: three voices, each pairs of
 * a length in steps and a note, `$FF` at the end; the periods of the notes
 * from `$17` on are the table `$C2AB`. A note starts at its voice's volume
 * and the volume goes one down every 2nd, 4th and 6th step. ★ The third
 * voice sets its volume through the register `$0C`, not `$0A`: it sounds
 * only as far as the fading writes it. ★ The start does not clear the
 * counters of the fading (`$C12F`-`$C134`).
 *
 * tools/matchtune128.mjs holds it against the original write by write
 * (tools/tracetune128.py). The time of a write is the start of the `OUT`
 * that puts the value into the chip (`$C11F`). ★ The original reads port
 * `$FE` once a step; what the ULA may hold that read by (6 T at most) is
 * not counted.
 *
 * No DOM and no imports: the tools load it from Node.
 */
export class TitleTune128 {

  /**
   * @param {Object} data - data/zx/tune128.json: the segments of the
   *        player's memory and of its data, and `tune` — where the voices
   *        start and the turns of the delay.
   */
  constructor(data) {
    this.id = 'TitleTune128';
    this.segments = data.segments.map((segment) => {
      var binary = atob(segment.bytes);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      var address = TitleTune128.MEMORY[segment.key];
      if (address === undefined) {
        throw new Error('TitleTune128: no place in the memory for the key '+segment.key);
      }
      return {address: address, data: bytes};
    });
    this.voices = data.tune.voices;
    this.turns = data.tune.turns;
    this.memory = new Uint8Array(TitleTune128.SIZE);
    this.t = 0;
    this.writes = [];
    this.reset();
  } // constructor

  /** the memory as the cassette has it */
  reset() {
    this.memory.fill(0);
    this.segments.forEach((segment) => this.memory.set(segment.data, segment.address-TitleTune128.BASE));
  } // reset

  peek(address) {
    return this.memory[address-TitleTune128.BASE];
  } // peek

  poke(address, value) {
    this.memory[address-TitleTune128.BASE] = value & 0xFF;
  } // poke

  word(address) {
    return this.peek(address) | (this.peek(address+1) << 8);
  } // word

  setWord(address, value) {
    this.poke(address, value);
    this.poke(address+1, value >> 8);
  } // setWord

  /** the player's memory `$C125`-`$C134`, as hexadecimal digits */
  state() {
    var out = '';
    for (var address = 0xC125; address < 0xC135; address++) {
      out += this.peek(address).toString(16).padStart(2, '0');
    }
    return out;
  } // state

  /**
   * ★ `CALL $C112`: the value into a register of the chip — 142 T with
   * the call, the chip gets the value 90 T in.
   */
  ayC112(register, value) {
    this.writes.push(this.t+90, register & 0xFF, value & 0xFF);
    this.t += 142;
  } // ayC112

  /**
   * ★ `$C135`: the player started — the three volumes down, the three
   * tones on, the voices at their beginnings, a note due at once.
   */
  startC135() {
    this.t += 14;
    this.ayC112(0x08, 0x00);
    this.t += 4;
    this.ayC112(0x09, 0x00);
    this.t += 4;
    this.ayC112(0x0A, 0x00);
    this.t += 14;
    this.ayC112(0x07, 0x38);
    this.setWord(0xC125, this.voices[0]);
    this.setWord(0xC127, this.voices[1]);
    this.setWord(0xC129, this.voices[2]);
    this.poke(0xC12B, 1);
    this.poke(0xC12C, 1);
    this.poke(0xC12D, 1);
    this.poke(0xC12E, 0);
    this.t += 151;
  } // startC135

  /** ★ `$C16D`: a step of the player. */
  stepC16D() {
    var voices = TitleTune128.VOICES;
    this.t += 44;
    for (var i = 0; i < 3; i++) {
      var divider = 0xC12F+i;
      this.poke(divider, this.peek(divider)-1);
      this.t += 31;
      if (this.peek(divider) === 0) {
        this.poke(divider, voices[i].every);
        this.t += 10;
      }
    }
    for (i = 0; i < 3; i++) {
      var voice = voices[i];
      var left = 0xC12B+i, volume = 0xC132+i;
      divider = 0xC12F+i;
      this.poke(left, this.peek(left)-1);
      // ★ the first voice tests with JR, the other two with JP
      this.t += i === 0 ? (this.peek(left) === 0 ? 28 : 33) : 31;
      if (this.peek(left) === 0) {
        var hl = this.word(0xC125+2*i);
        var a = this.peek(hl);
        this.t += i === 0 ? (a === 0xFF ? 37 : 42) : 40;
        if (a === 0xFF) {
          // `$C19A`: the end — the volumes down
          this.poke(0xC12E, 1);
          this.t += 34;
          this.ayC112(0x08, 0x00);
          this.t += 4;
          this.ayC112(0x09, 0x00);
          this.t += 4;
          this.ayC112(0x0A, 0x00);
          this.t += 50;
          return;
        }
        this.poke(left, a);
        var note = this.peek(hl+1);
        this.setWord(0xC125+2*i, hl+2);
        var period = 0xC2AB+(((note-0x17) << 1) & 0xFF);
        this.t += 105;
        this.ayC112(2*i, this.peek(period));
        this.t += 17;
        this.ayC112(2*i+1, this.peek(period+1));
        this.t += 14;
        this.ayC112(voice.start, voice.volume);
        this.poke(volume, voice.volume);
        this.poke(divider, voice.every);
        this.t += 37;
      }
      this.t += 30;
      if (this.peek(divider) === 1) {
        this.t += this.peek(volume) !== 0 ? 24 : 29;
        if (this.peek(volume) !== 0) {
          this.poke(volume, this.peek(volume)-1);
          this.t += 28;
          this.ayC112(0x08+i, this.peek(volume));
        }
      }
    }
    this.t += 60;
  } // stepC16D

  /** what has been played since the last call: `{writes, length}` */
  taken() {
    var run = {writes: this.writes, length: this.t};
    this.writes = [];
    this.t = 0;
    return run;
  } // taken

  /**
   * ★ `$C0E8`: the tune — the player started, and a step, the delay and
   * the keyboard until a voice ends or a key comes. The next call is the
   * next round (★ the counters of the fading go on from where the round
   * before left them).
   * @param {number} [key] - A key is down from when this many steps are
   *        made; without it the round is played whole.
   * @param {Function} [each] - Called after every step.
   * @returns {Object} `{writes: [T, register, value, …], length, steps}`.
   */
  round(key, each) {
    var steps = 0;
    this.t += 17;
    this.startC135();
    for (;;) {
      this.t += 17;
      this.stepC16D();
      steps++;
      if (each) {
        each(steps);
      }
      // `$C0EE`: the delay, the keyboard
      this.t += 10+24*this.turns+39;
      if (key !== undefined && steps >= key) {
        // `$C101`: silence, and the return of `$C112` is the tune's
        this.t += 24;
        this.writes.push(this.t+73, 0x07, 0x3F);
        this.t += 125;
        break;
      }
      this.t += 27;
      if (this.peek(0xC12E) !== 0) {
        this.t += 10;
        break;
      }
    }
    var run = this.taken();
    run.steps = steps;
    return run;
  } // round

  /**
   * Writes with their times as svision's `ChipStream` plays a script: a
   * list of frames, each a list of `[unit, register, value]`.
   * @param {Object} run - `{writes, length}`.
   * @param {number} frameT - The T states of a frame of the stream.
   * @returns {Array} The frames; the last one is the one `length` ends in.
   */
  static script(run, frameT) {
    var frames = [];
    var count = Math.max(1, Math.ceil(run.length/frameT));
    for (var f = 0; f < count; f++) {
      frames.push([]);
    }
    for (var i = 0; i < run.writes.length; i += 3) {
      var frame = Math.min(count-1, Math.floor(run.writes[i]/frameT));
      frames[frame].push([run.writes[i]-frame*frameT, run.writes[i+1], run.writes[i+2]]);
    }
    return frames;
  } // script

} // TitleTune128

/** the player's memory and data lie from this address on, and how many bytes of them */
TitleTune128.BASE = 0xC000;

/**
 * Where the keys of data/zx/tune128.json lie in the memory of the 128K's
 * cassette. The data carry keys only; tools/dumptune128.py holds every key
 * against this table (svision/tools/retro/datakeys.py).
 */
TitleTune128.MEMORY = {
  // data/zx/tune128.json (tools/dumptune128.py)
  playerMemory: 0xC125,
  notePeriods: 0xC2AB,
  tuneVoices: 0xC30D,
};
TitleTune128.SIZE = 0x0500;
/** ★ the clock of the Z80 of the Spectrum 128, in Hz; the chip has a half of it */
TitleTune128.CLOCK = 3546900;
/**
 * ★ the three voices of the player `$C16D`: the steps between two fadings
 * of the volume, the volume a note starts at and the register it is
 * written to (★ `$0C` for the third voice)
 */
TitleTune128.VOICES = [{every: 0x02, volume: 0x0F, start: 0x08},
                       {every: 0x04, volume: 0x0D, start: 0x09},
                       {every: 0x06, volume: 0x0C, start: 0x0C}];

export default TitleTune128;
