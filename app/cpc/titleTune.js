// begin code

/**
 * The original's tune player of the CPC version outside the game's worker:
 * the tune of the title and the jingle of a puzzle solved, as the writes
 * into the sound chip the original makes, each with its time in
 * microseconds of the machine.
 *
 * ★ The original has one player, `$01BC` (the start) and `$01F4` (a step),
 * over three voices — each pairs of a length in steps and a note, `$FF` at
 * the end; the periods of the notes from `$17` on are the table `$0332`. A
 * note starts at its voice's volume and the volume goes one down every
 * 2nd, 4th and 6th step. ★ The third voice sets its volume through the
 * register `$0C`, not `$0A`: it sounds only as far as the fading writes
 * it. It is played two ways:
 *
 * - **the title `$0116`**: the voices `$03A3`, `$0479` and `$040C`, a step
 *   and then a delay of 6000 turns and the keyboard — 42.7 ms a step, 513
 *   steps and 21.896 s a round; the first voice to end starts the tune
 *   again
 * - **the jingle `$61F5`** of a puzzle solved: all three voices on the
 *   seven notes at `$0394`, the delay `$6233` after every step — 638.6 ms.
 *   ★ The player's start does not clear the counters of the fading
 *   (`$01B6`-`$01BB`), so the jingle sounds by what was played before; here
 *   it is played from the state the cassette has
 *
 * The same player is in the worker's gameLogic.js (a classic script, over
 * the game's memory); tools/cpc/matchsound.mjs holds both against the
 * original write by write. The time of a write is the start of the `OUT`
 * that puts the value into the chip (`$0163`).
 *
 * No DOM and no imports: the tools load it from Node.
 */
export class TitleTune {

  /**
   * @param {Object} sound - data/cpc/sound.json: the segments of the
   *        player's memory and of its data.
   */
  constructor(sound) {
    this.id = 'TitleTune';
    this.segments = sound.segments.map((segment) => {
      var binary = atob(segment.bytes);
      var data = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) {
        data[i] = binary.charCodeAt(i);
      }
      var address = TitleTune.MEMORY[segment.key];
      if (address === undefined) {
        throw new Error('TitleTune: no place in the memory for the key '+segment.key);
      }
      return {address: address, data: data};
    });
    this.memory = new Uint8Array(TitleTune.SIZE);
    this.t = 0;
    this.writes = [];
    this.reset();
  } // constructor

  /** the memory as the cassette has it */
  reset() {
    this.memory.fill(0);
    this.segments.forEach((segment) => this.memory.set(segment.data, segment.address));
  } // reset

  word(address) {
    return this.memory[address] | (this.memory[address+1] << 8);
  } // word

  setWord(address, value) {
    this.memory[address] = value & 0xFF;
    this.memory[address+1] = (value >> 8) & 0xFF;
  } // setWord

  /** ★ `$0148`: the value into a register of the chip — 60 µs, the chip gets it 43 µs in */
  ay0148(register, value) {
    this.writes.push(this.t+43, register & 0xFF, value & 0xFF);
    this.t += 60;
  } // ay0148

  /**
   * ★ `$01BC`: the player started — the three volumes down, the three
   * tones on, the voices at their beginnings, a note due at once.
   * @param {Array<number>} voices - Where the three voices start (the
   *        operands `$01D3`, `$01D9`, `$01DF`).
   */
  start01BC(voices) {
    var memory = this.memory;
    this.t += 9;
    this.ay0148(0x08, 0x00);
    this.t += 6;
    this.ay0148(0x09, 0x00);
    this.t += 6;
    this.ay0148(0x0A, 0x00);
    this.t += 9;
    this.ay0148(0x07, 0x38);
    this.setWord(0x01AC, voices[0]);
    this.setWord(0x01AE, voices[1]);
    this.setWord(0x01B0, voices[2]);
    memory[0x01B2] = 1;
    memory[0x01B3] = 1;
    memory[0x01B4] = 1;
    memory[0x01B5] = 0;
    this.t += 46;
  } // start01BC

  /** ★ `$01F4`: a step of the player. */
  step01F4() {
    var memory = this.memory;
    var voices = TitleTune.VOICES;
    this.t += 16;
    for (var i = 0; i < 3; i++) {
      var divider = 0x01B6+i;
      memory[divider] = (memory[divider]-1) & 0xFF;
      this.t += 9;
      if (memory[divider] === 0) {
        memory[divider] = voices[i].every;
        this.t += 3;
      }
    }
    for (i = 0; i < 3; i++) {
      var voice = voices[i];
      var left = 0x01B2+i, volume = 0x01B9+i;
      divider = 0x01B6+i;
      memory[left] = (memory[left]-1) & 0xFF;
      // ★ the first voice tests with JR, the other two with JP
      this.t += i === 0 ? (memory[left] === 0 ? 8 : 9) : 9;
      if (memory[left] === 0) {
        var hl = this.word(0x01AC+2*i);
        var a = memory[hl];
        this.t += i === 0 ? (a === 0xFF ? 11 : 12) : 12;
        if (a === 0xFF) {
          memory[0x01B5] = 1;
          this.t += 15;
          this.ay0148(0x08, 0x00);
          this.t += 6;
          this.ay0148(0x09, 0x00);
          this.t += 6;
          this.ay0148(0x0A, 0x00);
          this.t += 15;
          return;
        }
        memory[left] = a;
        var note = memory[hl+1];
        this.setWord(0x01AC+2*i, hl+2);
        var period = 0x0332+(((note-0x17) << 1) & 0xFF);
        this.t += 36;
        this.ay0148(2*i, memory[period]);
        this.t += 10;
        this.ay0148(2*i+1, memory[period+1]);
        this.t += 9;
        this.ay0148(voice.start, voice.volume);
        memory[volume] = voice.volume;
        memory[divider] = voice.every;
        this.t += 11;
      }
      this.t += 9;
      if (memory[divider] === 1) {
        this.t += memory[volume] !== 0 ? 7 : 8;
        if (memory[volume] !== 0) {
          memory[volume] = (memory[volume]-1) & 0xFF;
          this.t += 13;
          this.ay0148(0x08+i, memory[volume]);
        }
      }
    }
    this.t += 18;
  } // step01F4

  /** what has been played since the last call: `{writes, length}` */
  taken() {
    var run = {writes: this.writes, length: this.t};
    this.writes = [];
    this.t = 0;
    return run;
  } // taken

  /**
   * ★ `$0116`: a round of the title's tune — the player started, and a
   * step, the delay of 6000 turns, the keyboard `$0174` and its ten rows
   * tested until a voice ends. The next call is the next round (★ the
   * counters of the fading go on from where the round before left them).
   * @returns {Object} `{writes: [µs, register, value, …], length, steps}`.
   */
  round() {
    var steps = 0;
    this.t += 5;
    this.start01BC(TitleTune.TITLE_VOICES);
    do {
      this.t += 5;
      this.step01F4();
      steps++;
      // the delay `$011C`, the keyboard and the test of its rows, `$013E`
      this.t += 3+41999+313+91+8;
    } while (this.memory[0x01B5] === 0);
    this.t += 3;
    var run = this.taken();
    run.steps = steps;
    return run;
  } // round

  /**
   * ★ `$61F5`: the jingle of a puzzle solved, from the state of the
   * player the cassette has.
   * @returns {Object} `{writes: [µs, register, value, …], length}`.
   */
  jingle() {
    this.reset();
    this.t += 40;
    this.start01BC(TitleTune.JINGLE_VOICES);
    do {
      this.t += 5;
      this.step01F4();
      // `$6214`: the delay `$6233` of `$1770` turns
      this.t += 8+7*0x1770+2;
      this.t += this.memory[0x01B5] === 0 ? 8 : 7;
    } while (this.memory[0x01B5] === 0);
    this.t += 27;
    return this.taken();
  } // jingle

  /**
   * ★ `$61AB`: the noise of the rooms' devices — the noise's period down
   * from `$1F` to `$19` and up from `$18` to `$1F`, the delay `$6233` of
   * `$0FA0` turns after every write (★ `$0148` takes 60 µs and the chip
   * gets the value 43 µs into it).
   * @returns {Object} `{writes: [µs, register, value, …], length}`.
   */
  static noise() {
    var t = 0, writes = [];
    var ay = function(register, value) {
      writes.push(t+43, register, value);
      t += 60;
    };
    t += 26;
    ay(0x08, 0x0F);
    t += 9;
    ay(0x07, 0xB7);
    t += 2;
    var c;
    for (c = 0x1F; c !== 0x18; c--) {
      t += 11;
      ay(0x06, c);
      t += 11+7*0x0FA0+2+(c === 0x19 ? 6 : 7);
    }
    for (; c !== 0x20; c++) {
      t += 11;
      ay(0x06, c);
      t += 11+7*0x0FA0+2+(c === 0x1F ? 6 : 7);
    }
    t += 7;
    ay(0x08, 0x00);
    return {writes: writes, length: t};
  } // noise

  /**
   * Writes with their times as svision's `ChipStream` plays a script: a
   * list of frames, each a list of `[unit, register, value]`.
   * @param {Object} run - `{writes, length}`.
   * @param {number} frameUs - The microseconds of a frame of the stream.
   * @param {Array} [before] - Writes for the start of the first frame.
   * @returns {Array} The frames; the last one is the one `length` ends in.
   */
  static script(run, frameUs, before) {
    var frames = [];
    var count = Math.max(1, Math.ceil(run.length/frameUs));
    for (var f = 0; f < count; f++) {
      frames.push([]);
    }
    (before || []).forEach((write) => frames[0].push(write));
    for (var i = 0; i < run.writes.length; i += 3) {
      var frame = Math.min(count-1, Math.floor(run.writes[i]/frameUs));
      frames[frame].push([run.writes[i]-frame*frameUs, run.writes[i+1], run.writes[i+2]]);
    }
    return frames;
  } // script

} // TitleTune

/** the player's memory and data end below this address */
TitleTune.SIZE = 0x0600;
/**
 * Where the keys of data/cpc/sound.json lie in the original's memory. The
 * data carry keys only; tools/cpc/dumpsound.py holds every key against
 * this table (svision/tools/retro/datakeys.py).
 */
TitleTune.MEMORY = {
  // data/cpc/sound.json (tools/cpc/dumpsound.py)
  playerMemory: 0x01AC,
  notePeriods: 0x0332,
  jingleNotes: 0x0394,
  tuneVoices: 0x03A3,
};
/** ★ the operands `$01D3`, `$01D9`, `$01DF` of the title: the three voices */
TitleTune.TITLE_VOICES = [0x03A3, 0x0479, 0x040C];
/** ★ `$61F5`: all three voices on the seven notes of the jingle */
TitleTune.JINGLE_VOICES = [0x0394, 0x0394, 0x0394];
/**
 * ★ the three voices of the player `$01F4`: the steps between two fadings
 * of the volume, the volume a note starts at and the register it is
 * written to (★ `$0C` for the third voice)
 */
TitleTune.VOICES = [{every: 0x02, volume: 0x0F, start: 0x08},
                    {every: 0x04, volume: 0x0D, start: 0x09},
                    {every: 0x06, volume: 0x0C, start: 0x0C}];
