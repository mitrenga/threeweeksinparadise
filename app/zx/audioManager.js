const { AbstractAudioManager } = await import('../svision/js/audio/abstractAudioManager.js?ver='+window.srcVersion);
const { AudioWorkletHandler } = await import('../svision/js/audio/audioWorkletHandler.js?ver='+window.srcVersion);
const { AudioScriptProcessorHandler } = await import('../svision/js/audio/audioScriptProcessorHandler.js?ver='+window.srcVersion);
const { AudioSilentHandler } = await import('../svision/js/audio/audioSilentHandler.js?ver='+window.srcVersion);
const { AudioChipHandler } = await import('../svision/js/audio/audioChipHandler.js?ver='+window.srcVersion);
const { AudioSampleHandler } = await import('../svision/js/audio/audioSampleHandler.js?ver='+window.srcVersion);
const { PCMSample } = await import('../svision/js/audio/pcmSample.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { ZXMachineSounds } = await import('../svision/js/platform/canvas2D/zx/zxMachineSounds.js?ver='+window.srcVersion);
const { TapeSounds } = await import('./tapeSounds.js?ver='+window.srcVersion);
const { TitleSound } = await import('./titleSound.js?ver='+window.srcVersion);
const { TitleTune128 } = await import('./titleTune128.js?ver='+window.srcVersion);
// begin code

/**
 * Audio manager of the ZX version. ★ The original has a one-bit beeper on
 * bit 4 of port `$FE` and nothing else, so there is one slider (R-024) —
 * and three buses, by how the sound comes about:
 *
 * **`game`** (M6) is the game's own sound. ★ The original makes it in loops
 * inside its passes (the effects `$A741`, the tones `$A886`, the noise
 * `$A8FF`, the notes of the tune `$F49C`), so there is no list of sounds
 * to prepare: every frame of the worker carries **the original's writes
 * of port `$FE`** made since the last one (held write by write against the
 * original by tools/matchsound.mjs) and {@link AudioManager#hearFrame}
 * hands them, placed in T states on the game's clock, to svision's beeper
 * in an AudioWorklet (`AudioChipHandler`, `ChipStream`,
 * `audio/chip/beeper.js`). The audio thread keeps the spacing of the
 * writes whatever the worker's timer does.
 *
 * **`title`** (M6) is the original's sound outside its game: the click
 * after each picture of the intro and the tune over its last one
 * (titleSound.js, mainModel.js). ★ The tune has two voices on the one bit
 * — the speaker is written twice in every 96 T and flips 36 thousand
 * times a second where the voices differ; a beeper placed on whole samples
 * would make a whistle of that. So the writes become **samples** — each
 * the part of its time the speaker was on, three levels as from the
 * machine's speaker (TitleSound.pcm) — and svision's sample handler plays
 * them (`AudioSampleHandler`), the round of the tune over and over.
 *
 * **`tune128`** is the title's tune of the **128K variant** of the
 * original (titleTune128.js) — ? the remake is the 48K version and plays
 * this tune over the intro's last picture in place of the beeper's one
 * when SETTINGS > DISPLAY says COLOURS: NO CLASH (the operator, 2026-12-20).
 * ★ The 128K variant writes it into the machine's AY-3-8912: the bus is
 * the chip itself (svision `audio/chip/ay.js` at the clock of the
 * Spectrum 128) in an AudioWorklet, fed with a script of the original's
 * register writes of one round (20.949 s), each at its T state
 * (tools/matchtune128.mjs), played over and over. ? A frame of the script
 * is a hundredth of a second, so a round is played 1.3 ms longer than the
 * original's.
 *
 * **`sounds`** is svision's pulse handlers: prepared lists of pulses. It
 * plays the tape (LOAD TAPE), the ROM's key click and the sample of the
 * SOUNDS dialog — ★ the five rising tones of a puzzle solved (`$A91E`).
 *
 * **Two sliders** (the menu's SOUNDS and MUSIC, as Manic Miner has them):
 * `volume.sounds` and `volume.music`. The music is what
 * {@link AudioManager.MUSIC_BUSES} play —
 *
 * - **`music`**: the title's 48K tune (`titleRest`, `titleTune`) and the
 *   sample of the MUSIC dialog (`musicSample`, the first notes of the
 *   tune) as samples, like `title`, which keeps only the intro's clicks
 * - **`tune128`**: the title's tune of the 128K variant
 * - **`gameMusic`**: the tune of the game. ★ The original has one speaker
 *   and plays a note or an effect, never both; the worker says which of a
 *   frame's writes are the notes (`beeperTune`) and hearFrame sends those
 *   to a second beeper, on the same clock as the first
 *
 * The tape is the three blocks as data/zx/tape.json times them
 * (tools/mktape.py) —
 *
 * - `tapeBlock1`: the header **with its bytes** (TapeSounds.block)
 * - `tapePilot2` and `tapeNoise2`: the pilot tone and data of no content
 *   for the BASIC, which the remake does not carry
 * - `tapeBlock3`: ★ the one turbo block — its pilot, its sync and the
 *   bytes of the loading picture, whose `tapeByte` events put the picture
 *   into the video memory (tapeLoadingModel.js), and then noise in the
 *   block's timing for as long as the model lets it play: the program, of
 *   which not a byte is in the repository (TapeSounds.picture)
 *
 * The remake's menu is silent (R-024).
 */
export class AudioManager extends AbstractAudioManager {

  /**
   * ★ The bus of the game's sound: the beeper, and the unit a write is
   * placed by is a **T state** of the 48K's Z80 — the stream's "frame" is a
   * millisecond of the game's clock (3 500 T), so a picture may stay for
   * any time. The writes are placed 70 ms ahead of the audio thread; a
   * frame that comes more than half a second early or at all late
   * re-anchors the stream (svision `ChipStream`).
   */
  static get GAME_OPTIONS() {
    return {chip: 'Beeper', chipSource: 'audio/chip/beeper.js', clock: TitleSound.CLOCK,
            rate: 1000, lines: TitleSound.CLOCK/1000, latency: 0.07, maxLead: 0.5, gain: 1};
  } // GAME_OPTIONS

  /**
   * ★ The bus of the 128K variant's tune: the AY at the clock of the
   * Spectrum 128 (a half of its Z80's), a frame of the stream a hundredth
   * of a second and the unit a write is placed by a T state. The writes
   * are placed 60 ms ahead of the audio thread. `gain` 3 brings the chip's
   * own scale up to the loudness of the beeper's tune at the same slider
   * (as the CPC version's).
   */
  static get TUNE128_OPTIONS() {
    return {chip: 'AY', chipSource: 'audio/chip/ay.js', clock: TitleTune128.CLOCK/2,
            rate: 100, lines: AudioManager.TUNE128_FRAME_T, latency: 0.06, maxLead: 0.25, gain: 3};
  } // TUNE128_OPTIONS

  constructor(app) {
    super(app);
    this.id = 'AudioManager';
    // the two sliders, out of their cookies (the volume dialogs write
    // them); 5 the first time
    this.volume = {};
    this.volume.sounds = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusSoundsLevel', 5)))));
    this.volume.music = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusMusicLevel', 5)))));
    // data/zx/tape.json and the bytes of the picture, handed over by the
    // tape loading (they may have come from the server rather than from
    // localStorage)
    this.tapeData = null;
    this.tapeScreen = null;
    // the original's sound outside its game (titleSound.js), built when
    // data/zx/sound.json is there, and its samples by name for a sample rate
    this.titleSound = null;
    this.titleSamples = {rate: 0};
    // the tune of the 128K variant (titleTune128.js), built when
    // data/zx/tune128.json is there, and a round of it as a script
    this.titleTune128 = null;
    this.tune128 = null;
    // a chip's bus has failed: this browser has no AudioWorklet
    this.chipless = false;
    // until when, on the game's clock in ms, the sound handed over so far runs
    this.busy = 0;
  } // constructor

  /** a new game: its clock starts anew */
  resetGame() {
    this.busy = 0;
  } // resetGame

  /**
   * ★ The sound of a frame of the worker (M6): the original's writes of
   * port `$FE` its sounds are (`beeper`: `t, byte` a write, in T from the
   * frame's start), placed from the frame's place on the game's clock
   * (`clock`, in ms) — or after the sound before, when that still runs.
   * ? The notes of the game's tune (`beeperTune`: from, to — places in
   * `beeper`) go to the bus `gameMusic`, the rest to `game`: the same
   * times on two beepers, so that the music has its own volume.
   * @param {Object} data - The `frame` message.
   */
  hearFrame(data) {
    var beeper = data.beeper;
    if (!beeper || !beeper.length) {
      return;
    }
    var perMs = TitleSound.CLOCK/1000;
    var shift = Math.max(0, Math.round((this.busy-data.clock)*perMs));
    var tune = data.beeperTune || [];
    var writes = [], music = [], next = 0;
    for (var i = 0; i < beeper.length; i += 2) {
      while (next < tune.length && i >= tune[next+1]) {
        next += 2;
      }
      (next < tune.length && i >= tune[next] ? music : writes).push([shift+beeper[i], 0, beeper[i+1]]);
    }
    this.busy = data.clock+(shift+data.beeperT)/perMs;
    if (writes.length > 0) {
      this.writeChip('game', {frame: data.clock, writes: writes});
    }
    if (music.length > 0) {
      this.writeChip('gameMusic', {frame: data.clock, writes: music});
    }
  } // hearFrame

  /**
   * The original's sound outside its game out of data/zx/sound.json, once
   * the file has arrived.
   * @returns {TitleSound|null}
   */
  getTitleSound() {
    if (this.titleSound === null) {
      // not kept while there is none: the next model may have it from the
      // server (R-062)
      var sound = this.loadDataFile('zx/sound');
      this.titleSound = sound && sound.tune ? new TitleSound(sound) : null;
    }
    return this.titleSound;
  } // getTitleSound

  /**
   * A sound of the bus `title` as samples at the context's rate, made once:
   * `introClick` (★ the effect 7 after a picture of the intro), `titleRest`
   * (★ the first note of the tune, a rest), `musicSample` (the first notes
   * of the round, the sample of the MUSIC dialog) and `titleTune` (★ a round of
   * the tune, which goes on for ever).
   * @param {string} sound - The name.
   * @returns {PCMSample|boolean} The sample, or false without the data.
   */
  titleSample(sound) {
    var title = this.getTitleSound();
    if (!title) {
      return false;
    }
    var sampleRate = this.getSampleRate();
    var samples = this.titleSamples;
    if (samples.rate != sampleRate) {
      samples = this.titleSamples = {rate: sampleRate};
    }
    if (!(sound in samples)) {
      var run = false;
      switch (sound) {
        case 'introClick': run = title.effect(AudioManager.INTRO_EFFECT); break;
        case 'titleRest': run = title.tuneRest(false); break;
        case 'titleTune': run = title.tuneRound(false, 0x00); break;
        case 'musicSample': run = title.tune(36, title.loop, 0x00, false, true, title.loop+AudioManager.SAMPLE_NOTES); break;
      }
      samples[sound] = run ? new PCMSample(TitleSound.pcm(run, sampleRate), sampleRate) : false;
    }
    return samples[sound];
  } // titleSample

  /**
   * How long a sound of the bus `title` takes, as the original's routine does.
   * @param {string} sound - `introClick`, `titleRest` or `titleTune`.
   * @returns {number} Milliseconds, 0 without the data.
   */
  titleMs(sound) {
    var sample = this.titleSample(sound);
    return sample ? sample.samples.length*1000/sample.sampleRate : 0;
  } // titleMs

  /**
   * ★ A round of the 128K variant's tune (`$C0E8`) as a script of the
   * chip, made once.
   * @returns {Object|boolean} `{script, ms}`, or false without the data.
   */
  tune128Script() {
    if (this.tune128 === null) {
      // not kept while there is none: the next model may have the data
      // from the server (R-062)
      var data = this.loadDataFile('zx/tune128');
      if (!data || !data.segments) {
        return false;
      }
      // ★ every round writes the same: the counters of the fading the
      // rounds could differ by are set again by each voice's first note
      this.titleTune128 = new TitleTune128(data);
      var frames = TitleTune128.script(this.titleTune128.round(), AudioManager.TUNE128_FRAME_T);
      this.tune128 = {script: frames, ms: frames.length*AudioManager.TUNE128_FRAME_T*1000/TitleTune128.CLOCK};
    }
    return this.tune128;
  } // tune128Script

  /**
   * How long a round of the 128K variant's tune plays.
   * @returns {number} Milliseconds, 0 without the data.
   */
  tune128Ms() {
    var script = this.tune128Script();
    return script ? script.ms : 0;
  } // tune128Ms

  /**
   * Reads a data file delivered with appData; see {@link Tool.loadDataFile}.
   * @param {string} key - The data file name without its extension.
   * @returns {Object|null} The parsed content, or null.
   */
  loadDataFile(key) {
    // through the model: a file its loadDataFiles() had to get from the
    // server is there, not in localStorage (R-062)
    var model = this.app.model;
    return model && model.loadDataFile ? model.loadDataFile(key) : Tool.loadDataFile(key);
  } // loadDataFile

  /**
   * A block of the tape as the tape loading handed it over.
   * @param {number} number - The block, 1-3 in the order of the tape.
   * @returns {Object|null}
   */
  tapeBlock(number) {
    var tape = this.tapeData || this.loadDataFile('zx/tape');
    return tape && tape.blocks && tape.blocks[number-1] ? tape.blocks[number-1] : null;
  } // tapeBlock

  /**
   * The flag and the 6912 bytes of the loading picture, as they go on the
   * tape at the start of the turbo block.
   * @returns {Uint8Array|null}
   */
  tapePicture() {
    if (!this.tapeScreen) {
      var loading = this.loadDataFile('zx/loading');
      this.tapeScreen = loading ? TapeSounds.base64(loading.screen) : null;
    }
    return this.tapeScreen;
  } // tapePicture

  /**
   * One block of the tape as it sounds, with its events: the header whole
   * (TapeSounds.block), ★ the turbo block with the bytes of the picture and
   * endless noise after them (TapeSounds.picture).
   * @returns {Object|false} svision pulse data, or false without the bytes.
   */
  tapeBlockSound(sampleRate, level, number) {
    var block = this.tapeBlock(number);
    if (!block) {
      return false;
    }
    if (block.bytes) {
      return TapeSounds.block(sampleRate, level, block, block.bytes);
    }
    if (block.block == AudioManager.SCREEN_BLOCK) {
      var bytes = this.tapePicture();
      return bytes ? TapeSounds.picture(sampleRate, level, block, bytes) : false;
    }
    return false;
  } // tapeBlockSound

  /** the pilot tone of a block, repeated for as long as the caller lets it play */
  tapePilotSound(sampleRate, level, number) {
    var block = this.tapeBlock(number);
    return block ? TapeSounds.pilot(sampleRate, level, block) : false;
  } // tapePilotSound

  /** data of no content in a block's timing */
  tapeNoiseSound(sampleRate, level, number) {
    var block = this.tapeBlock(number);
    return block ? TapeSounds.noise(sampleRate, level, block) : false;
  } // tapeNoiseSound

  /**
   * How long a block with bytes plays, in ms, **as it sounds** — a fallback
   * timer has to count with the rounding of the pulses to whole samples
   * (the lesson of Bobby Bearing, 2026-11-02). For the turbo block it is
   * the time up to the last byte of the picture.
   * @param {number} number - The block, 1-3.
   * @returns {number} Milliseconds, 0 without the data.
   */
  tapeBlockMs(number) {
    var sampleRate = this.getSampleRate();
    var audioData = this.tapeBlockSound(sampleRate, 1, number);
    return audioData ? TapeSounds.duration(audioData, sampleRate) : 0;
  } // tapeBlockMs

  createAudioHandler(bus, options) {
    var audioHandler = false;
    var volume = this.busVolume(bus);

    if (options.audioSilentHandler != 'disable' && volume == 0.0) {
      return new AudioSilentHandler(this.app);
    }

    if (this.unsupportedAudioBus == false) {
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioBus', false);
    }

    if (bus == 'title' || bus == 'music') {
      // samples through the browser's own buffer sources: no worklet
      // needed. The handler says it is unsupported only without any
      // AudioContext: the intro is silent then, and the other buses find
      // out for themselves
      if (this.unsupportedAudioBus == 'AudioSampleHandler') {
        this.unsupportedAudioBus = false;
        return new AudioSilentHandler(this.app);
      }
      var sampleHandler = new AudioSampleHandler(this.app);
      sampleHandler.setBusVolume(volume);
      return sampleHandler;
    }

    if (bus == 'game' || bus == 'gameMusic' || bus == 'tune128') {
      // a chip in a worklet: no fallback, a browser without AudioWorklet
      // plays the game silent (the pulse handlers of the other bus fall
      // back to the ScriptProcessor on their own). ? The intro then plays
      // the 48K tune instead of the 128K variant's (`chipless`, mainModel.js)
      if (this.unsupportedAudioBus !== false) {
        // (with no AudioContext at all nothing plays, whichever tune)
        this.chipless = this.chipless || this.ctx != null;
        if (this.unsupportedAudioBus == 'AudioChipHandler') {
          this.unsupportedAudioBus = 'AudioWorkletHandler';
        }
        return new AudioSilentHandler(this.app);
      }
      Object.assign(options, bus == 'tune128' ? AudioManager.TUNE128_OPTIONS : AudioManager.GAME_OPTIONS);
      var chipHandler = new AudioChipHandler(this.app);
      chipHandler.setBusVolume(volume);
      return chipHandler;
    }

    switch (this.unsupportedAudioBus) {
      case false:
        audioHandler = new AudioWorkletHandler(this.app);
        break;
      case 'AudioWorkletHandler':
        Tool.writeCookie('unsupportedAudioBus', 'AudioWorkletHandler');
        audioHandler = new AudioScriptProcessorHandler(this.app);
        break;
      default:
        Tool.writeCookie('unsupportedAudioBus', 'AudioScriptProcessorHandler');
        audioHandler = new AudioSilentHandler(this.app);
        break;
    }

    if (bus in this.restartSounds) {
      this.app.model.sendEvent(1, {id: 'playSound', bus: bus, sound: this.restartSounds[bus].sound, options: this.restartSounds[bus].options});
    }

    return audioHandler;
  } // createAudioHandler

  audioData(bus, sound, options) {
    var data = super.audioData(bus, sound, options);
    if (data !== false) {
      return data;
    }

    if (bus == 'title' || bus == 'music') {
      return this.titleSample(sound);
    }
    if (bus == 'tune128') {
      return sound == 'titleTune128' ? this.tune128Script() : false;
    }

    var sampleRate = this.getSampleRate();
    var level = this.volumeLevel(this.volume.sounds);
    var tape = /^tape(Block|Pilot|Noise)(\d+)$/.exec(sound);
    if (tape) {
      return this['tape'+tape[1]+'Sound'](sampleRate, level, Number(tape[2]));
    }
    switch (sound) {
      case 'keyboardSound': return ZXMachineSounds.keyClick(sampleRate, level);
      // ★ the five rising tones of a puzzle solved (`$A91E`), 297 ms
      case 'volumeSample': return TitleSound.pulses(TitleSound.solved(), sampleRate, level);
    }
    return false;
  } // audioData

  /**
   * A slider moved while its bus is open (the volume dialog): the buses
   * whose level is a gain get the level again.
   * @param {string} bus - The bus whose level may have changed.
   */
  refreshVolume(bus) {
    // every open bus follows its slider (the game's buses stay open under
    // the pause's dialog)
    Object.keys(this.buses).forEach((name) => {
      var handler = this.buses[name];
      if (handler && typeof handler.setBusVolume === 'function') {
        handler.setBusVolume(this.busVolume(name));
      }
    });
  } // refreshVolume

  /**
   * The level of a bus: the slider MUSIC for the buses of the music, the
   * slider SOUNDS for the others.
   * @param {string} bus - The bus.
   * @returns {number} The gain.
   */
  busVolume(bus) {
    return this.volumeLevel(AudioManager.MUSIC_BUSES.includes(bus) ? this.volume.music : this.volume.sounds);
  } // busVolume

  volumeLevel(volume) {
    var levels = [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29];
    return levels[volume];
  } // volumeLevel

} // AudioManager

/** the buses the slider MUSIC sets; the slider SOUNDS has the others */
AudioManager.MUSIC_BUSES = ['music', 'tune128', 'gameMusic'];
/** how many notes of the title's tune the sample of the MUSIC dialog is */
AudioManager.SAMPLE_NOTES = 12;
/** the block of the tape that carries the loading picture */
AudioManager.SCREEN_BLOCK = 3;
/** a frame of the script of the 128K variant's tune, in T states: a hundredth of a second */
AudioManager.TUNE128_FRAME_T = 35469;
/** ★ the effect after each picture of the intro (`$F7D6`, `$F7ED`: LD A,$07 / CALL $A741) */
AudioManager.INTRO_EFFECT = 7;
