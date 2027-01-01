const { AbstractAudioManager } = await import('../svision/js/audio/abstractAudioManager.js?ver='+window.srcVersion);
const { AudioSilentHandler } = await import('../svision/js/audio/audioSilentHandler.js?ver='+window.srcVersion);
const { AudioChipHandler } = await import('../svision/js/audio/audioChipHandler.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { TitleTune } = await import('./titleTune.js?ver='+window.srcVersion);
// begin code

/**
 * Audio manager of the CPC version. One slider, SOUNDS (R-024), kept in the
 * cookie the other version of the game uses too.
 *
 * ★ The original's sound is the machine's chip, the AY-3-8912, written
 * straight through the ports by one routine (`$0148`; the program does not
 * use the firmware), and nothing else: both buses are **the chip itself**
 * (svision `audio/chip/ay.js` at 1 MHz) in an AudioWorklet
 * (`AudioChipHandler`, `ChipStream`) fed with the original's register
 * writes, each at its microsecond.
 *
 * **`game`** (CPC-M6) is the game's own sound. ★ A sound of the game is
 * three to seven writes made by the main loop (`$30D7`) and the chip plays
 * it on by itself; the jingle of a puzzle solved (`$61F5`) and the noise of
 * the device of room 16 (`$61AB`) are loops of writes with delays. Every
 * ? Those two are **prepared scripts** of the bus `sounds` (`jingle`,
 * `noise`), started by the model when the worker's frame names them
 * (`sounds`; the operator, 2026-12-25, as the ZX version's sounds). Every
 * frame of the worker carries the writes of the short sounds made since
 * the last one (`ay`: `t, register, value`, held write by write against
 * the original by tools/cpc/matchsound.mjs). ? They are **prepared** too
 * (the operator, 2026-12-26, as Pyjamarama):
 * {@link AudioManager#frameSound} makes the stream's writes of a frame's
 * sounds once and keeps them under their name, and
 * {@link AudioManager#hearFrame} mixes them into the chip's stream, placed
 * in microseconds from the frame's place on the game's clock — the chip
 * plays a short sound on while the next comes, a script of its own would
 * clear the chip.
 *
 * **`sounds`** is the original's tune player as a script of the chip
 * (titleTune.js):
 *
 * - `titleTune`: ★ a round of the title's tune (`$0116`, 21.896 s), played
 *   over and over as the original does (mainModel.js). ? A frame of the
 *   script is a hundredth of a second, so a round is played 4.1 ms longer
 *   than the original's
 * - `volumeSample`, the sample of the SOUNDS dialog, and `jingle`: ★ the
 *   jingle of a puzzle solved (`$61F5`, 638.6 ms), from the state of the
 *   player the cassette has
 * - `noise`: ★ the noise of the rooms' devices (`$61AB`, 421.6 ms)
 *
 * The remake's menu is silent (R-024); ★ the tape loads in silence too.
 */
export class AudioManager extends AbstractAudioManager {

  /**
   * ★ The bus of the scripts: the AY at 1 MHz, a frame of the stream a
   * hundredth of a second and the unit a write is placed by a microsecond.
   * The writes are placed 60 ms ahead of the audio thread. `gain` 3 brings
   * the chip's own scale up to the loudness of the sibling remakes at the
   * same slider.
   */
  static get CHIP_OPTIONS() {
    return {chip: 'AY', chipSource: 'audio/chip/ay.js', clock: AudioManager.AY_CLOCK,
            rate: 100, lines: AudioManager.SCRIPT_FRAME_US, latency: 0.06, maxLead: 0.25, gain: 3};
  } // CHIP_OPTIONS

  /**
   * ★ The bus of the game's sound: the same chip, and the stream's "frame"
   * is a millisecond of the game's clock (1 000 µs), so a picture may stay
   * for any time. The writes are placed 70 ms ahead of the audio thread; a
   * frame that comes more than half a second early or at all late
   * re-anchors the stream (svision `ChipStream`).
   */
  static get GAME_OPTIONS() {
    return {chip: 'AY', chipSource: 'audio/chip/ay.js', clock: AudioManager.AY_CLOCK,
            rate: 1000, lines: 1000, latency: 0.07, maxLead: 0.5, gain: 3};
  } // GAME_OPTIONS

  constructor(app) {
    super(app);
    this.id = 'AudioManager';
    // the one slider, out of its cookie (the volume dialog writes it); 5 the
    // first time
    this.volume = {};
    this.volume.sounds = Math.min(10, Math.max(0, Math.round(Number(Tool.readCookie('audioBusSoundsLevel', 5)))));
    // ★ no slider MUSIC: the CPC version has no tune in the game, and the
    // title's tune has the level of SOUNDS (operator 2026-12-25)
    // the original's tune player (titleTune.js), built when
    // data/cpc/sound.json is there, and its scripts by name
    this.titleTune = null;
    this.scripts = {};
    // the prepared short sounds of the game by name (frameSound)
    this.effects = {};
    // until when, on the game's clock in ms, the sound handed over so far runs
    this.busy = 0;
  } // constructor

  /** a new game: its clock starts anew */
  resetGame() {
    this.busy = 0;
  } // resetGame

  /**
   * ? The short sounds of a frame of the worker, prepared: the writes the
   * chip's stream is given for them, made once and kept under their name —
   * every write its microsecond, its register and its value in hex.
   * @param {number[]} ay - `t, register, value` a write, in µs from the frame's sound start.
   * @returns {Object} `{name, writes}`: the writes `[µs, register, value]`.
   */
  frameSound(ay) {
    var name = '';
    for (var i = 0; i < ay.length; i += 3) {
      name += (i ? '+' : '')+ay[i].toString(16)+':'+('0'+ay[i+1].toString(16)).slice(-2)+('0'+ay[i+2].toString(16)).slice(-2);
    }
    if (!(name in this.effects)) {
      var writes = [];
      for (var k = 0; k < ay.length; k += 3) {
        writes.push([ay[k], ay[k+1], ay[k+2]]);
      }
      this.effects[name] = {name: name, writes: writes};
    }
    return this.effects[name];
  } // frameSound

  /**
   * ★ The sound of a frame of the worker (CPC-M6): the original's writes
   * into the chip (`ay`: `t, register, value` a write, in µs from the
   * frame's sound start), placed from the frame's place on the game's
   * clock (`clock`, in ms) — or after the sound before, when that still
   * runs. ? The writes are the frame's prepared sound
   * ({@link AudioManager#frameSound}), mixed into the chip's stream.
   * @param {Object} data - The `frame` message.
   */
  hearFrame(data) {
    var ay = data.ay;
    var scripted = data.sounds && data.sounds.length > 0;
    if ((!ay || !ay.length) && !scripted) {
      return;
    }
    var shift = Math.max(0, Math.round((this.busy-data.clock)*1000));
    var writes = [];
    if (scripted) {
      // ? a prepared sound of the frame plays on the other chip (the bus
      // `sounds`): what the game's chip still sounds is cut, as the
      // routine's own writes would cut it (★ the effects use the voice A
      // alone, and the routine clears their timers)
      writes.push([shift, 8, 0]);
    }
    var sound = ay && ay.length ? this.frameSound(ay).writes : [];
    if (shift === 0 && !scripted) {
      // the prepared writes as they are
      writes = sound;
    } else {
      for (var i = 0; i < sound.length; i++) {
        writes.push([shift+sound[i][0], sound[i][1], sound[i][2]]);
      }
    }
    this.busy = data.clock+(shift+data.ayT)/1000;
    this.writeChip('game', {frame: data.clock, writes: writes});
  } // hearFrame

  /**
   * The original's tune player out of data/cpc/sound.json, once the file
   * has arrived.
   * @returns {TitleTune|null}
   */
  getTitleTune() {
    if (this.titleTune === null) {
      // not kept while there is none: the next model may have it from the
      // server (R-062)
      var model = this.app.model;
      var sound = model && model.loadDataFile ? model.loadDataFile('cpc/sound') : Tool.loadDataFile('cpc/sound');
      this.titleTune = sound && sound.segments ? new TitleTune(sound) : null;
    }
    return this.titleTune;
  } // getTitleTune

  /**
   * A sound of the bus `sounds` as a script of the chip, made once:
   * `titleTune` (★ a round of the title's tune) and `volumeSample` (★ the
   * jingle of a puzzle solved).
   * @param {string} sound - The name.
   * @returns {Object|boolean} `{script, ms}`, or false without the data.
   */
  tuneScript(sound) {
    if (!(sound in this.scripts)) {
      var tune = this.getTitleTune();
      if (!tune) {
        return false;
      }
      var run;
      if (sound == 'titleTune') {
        // ★ every round writes the same: the counters of the fading the
        // rounds differ by are set again by each voice's first note
        tune.reset();
        run = tune.round();
      } else if (sound == 'noise') {
        run = TitleTune.noise();
      } else {
        run = tune.jingle();
      }
      var frames = TitleTune.script(run, AudioManager.SCRIPT_FRAME_US);
      this.scripts[sound] = {script: frames, ms: frames.length*AudioManager.SCRIPT_FRAME_US/1000};
    }
    return this.scripts[sound];
  } // tuneScript

  /**
   * How long a script of the bus `sounds` plays.
   * @param {string} sound - `titleTune` or `volumeSample`.
   * @returns {number} Milliseconds, 0 without the data.
   */
  tuneMs(sound) {
    var script = this.tuneScript(sound);
    return script ? script.ms : 0;
  } // tuneMs

  createAudioHandler(bus, options) {
    var volume = this.busVolume(bus);

    if (options.audioSilentHandler != 'disable' && volume == 0.0) {
      return new AudioSilentHandler(this.app);
    }

    if (this.unsupportedAudioBus == false) {
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
    }

    // the chip in a worklet: no fallback, a browser without AudioWorklet
    // stays silent
    // ★ the chip that did not come up (its files, its worklet) is silent
    // for this session only: it says nothing about AudioWorklet, so it is
    // not what the other buses go by, and no cookie remembers it
    if (this.unsupportedAudioBus == 'AudioChipHandler') {
      this.chipFailed = true;
      this.unsupportedAudioBus = Tool.readCookie('unsupportedAudioHandler', false);
    }
    if (this.chipFailed || this.unsupportedAudioBus !== false) {
      return new AudioSilentHandler(this.app);
    }
    Object.assign(options, bus == 'game' ? AudioManager.GAME_OPTIONS : AudioManager.CHIP_OPTIONS);
    var chipHandler = new AudioChipHandler(this.app);
    chipHandler.setBusVolume(volume);
    return chipHandler;
  } // createAudioHandler

  audioData(bus, sound, options) {
    var data = super.audioData(bus, sound, options);
    if (data !== false) {
      return data;
    }

    if (bus == 'sounds' && (sound == 'volumeSample' || sound == 'jingle' || sound == 'noise' || sound == 'titleTune')) {
      return this.tuneScript(sound);
    }
    return false;
  } // audioData

  /**
   * A slider moved while its bus is open (the volume dialog): the bus gets
   * the level again.
   * @param {string} bus - The bus whose level may have changed.
   */
  refreshVolume(bus) {
    // every open bus follows its slider (the game's bus stays open under
    // the pause's dialog)
    Object.keys(this.buses).forEach((name) => {
      var handler = this.buses[name];
      if (handler && typeof handler.setBusVolume === 'function') {
        handler.setBusVolume(this.busVolume(name));
      }
    });
  } // refreshVolume

  /**
   * The level of a bus: the one slider SOUNDS.
   * @param {string} bus - The bus.
   * @returns {number} The gain.
   */
  busVolume(bus) {
    return this.volumeLevel(this.volume.sounds);
  } // busVolume

  volumeLevel(volume) {
    var levels = [0, 0.005, 0.01, 0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29];
    return levels[volume];
  } // volumeLevel

} // AudioManager

/** ★ the clock of the AY-3-8912 on the CPC, in Hz */
AudioManager.AY_CLOCK = 1000000;
/** a frame of a script of the chip, in µs */
AudioManager.SCRIPT_FRAME_US = 10000;
