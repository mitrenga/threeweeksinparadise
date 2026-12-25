// begin code

/**
 * The sound of the original **outside its game**: what it writes to port
 * `$FE` and when, in T states of its Z80.
 *
 * - ★ **the click of the intro**: the effect 7 (`$A741`) after each of the
 *   36 pictures of the gorilla (`$F7D6`, `$F7ED`) — 201 pulses, 198 ms
 * - ★ **the title tune** `$F813`, played over the last picture of the
 *   intro until a key comes: notes of three bytes from `$F8CC` — the
 *   length and the tones of two voices, numbers into the table of
 *   half-waves `$F896` — played by `$F85A`, one loop of 96 T a turn that
 *   counts both voices down and writes the speaker **twice a turn**, once
 *   for each voice. Where the two differ the speaker flips 36 thousand
 *   times a second and the ear hears the middle: that is how one bit plays
 *   two voices. After the note of length nought the tune goes round from
 *   `$F8CF` — the first note, a rest of 140 ms, is played once
 * - ★ **the tones `$A886`** (the ROM's BEEPER copied into the program): the
 *   five of a puzzle solved (`$A91E`) are the sample of the SOUNDS dialog
 *
 * It is a free rewrite of those routines with the T states of their
 * instructions counted: tools/matchsound.mjs holds every write — its time
 * and its byte — and the length of each against the original's
 * (tools/tracesound.py). The effect and the tones are the worker's too
 * (gameLogic.js: a classic script, which a module cannot import; the tools
 * hold both).
 *
 * The time of a write is the T state its `OUT ($FE),A` starts at. Free of
 * the DOM (R-001): the tools run this very file.
 *
 * **How it is played.** A list of writes becomes samples by
 * {@link TitleSound.pcm}: every sample is the part of its time the speaker
 * was on — the two voices of the tune come out as three levels, as from
 * the machine's speaker — and what does not move is taken away slowly, so
 * that nothing clicks. svision's sample handler plays them
 * (audioManager.js, the bus `title`).
 */
export class TitleSound {

  /** 3.5 MHz, the clock of the 48K's Z80 */
  static get CLOCK() { return 3500000; }

  /** ★ the table of the effects `$A70B`: six bytes an effect */
  static get EFFECTS() { return 0xA70B; }

  /**
   * @param {Object} data - The parsed data/zx/sound.json (tools/dumpsound.py).
   */
  constructor(data) {
    this.effects = null;
    // ★ the 256 bytes of the ROM the noise `$A8FF` is made of
    this.rom = null;
    for (var i = 0; i < data.segments.length; i++) {
      var segment = data.segments[i];
      if (segment.key == 'effectTable') {
        this.effects = TitleSound.bytes(segment.bytes);
      }
      if (segment.key == 'romNoise') {
        this.rom = TitleSound.bytes(segment.bytes);
      }
    }
    this.table = TitleSound.bytes(data.tune.table);
    this.notes = TitleSound.bytes(data.tune.notes);
    // where the tune goes round from, in notes
    this.loop = data.tune.loop;
  } // constructor

  /** base64 → bytes */
  static bytes(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } // bytes

  // ------------------------------------------------------------ the effect

  /**
   * ★ `$A741`: the effect A, from its first instruction to its return —
   * C pulses whose half-wave is B less H after each, D pulses of the
   * half-wave as it is, E pulses of B more L after each (`$A76C`).
   * @param {number} a - The effect, 0-8; the intro's is 7.
   * @returns {Object} `{writes: [t, value, …], length}` in T states.
   */
  effect(a) {
    var at = (a*6) & 0xFF;
    var table = this.effects;
    var c = table[at], b = table[at+1], e = table[at+2], d = table[at+3], l = table[at+4], h = table[at+5];
    var run = {t: 217, writes: []};
    do {
      b = (b-h) & 0xFF;
      run.t += 29;
      TitleSound.pulse(run, b);
      c = (c-1) & 0xFF;
      run.t += c ? 16 : 11;
    } while (c);
    do {
      run.t += 17;
      TitleSound.pulse(run, b);
      d = (d-1) & 0xFF;
      run.t += d ? 16 : 11;
    } while (d);
    do {
      b = (b+l) & 0xFF;
      run.t += 29;
      TitleSound.pulse(run, b);
      e = (e-1) & 0xFF;
      run.t += e ? 16 : 11;
    } while (e);
    return {writes: run.writes, length: run.t+48};
  } // effect

  /** ★ `$A785`: a pulse — `$10` and `$00`, a `DJNZ` over B after each */
  static pulse(run, b) {
    var wait = ((b || 0x100)-1)*13+8;
    run.t += 7;
    run.writes.push(run.t, 0x10);
    run.t += 36+wait;
    run.writes.push(run.t, 0x00);
    run.t += 42+wait;
  } // pulse

  // ------------------------------------------------------------- the tones

  /**
   * ★ `$A886`: a tone — the half-wave is H rounds of 1024 T and L of four
   * more each, DE + 1 waves.
   * @param {Object} run - `{t, writes}`.
   * @param {number} hl - The half-wave.
   * @param {number} de - The waves, less one.
   */
  static beep(run, hl, de) {
    var h = hl >> 8;
    var fine = hl & 0x03;
    var l = (hl & 0xFF) >> 2;
    var wait = function(b, c) {
      return (c || 0x100)*16+16+((b || 0x100)-1)*1024;
    };
    var t = run.t+131+wait(1, 4-fine);
    var back = 4*fine+8;
    var a = 0x00;
    for (;;) {
      a ^= 0x10;
      t += 7;
      run.writes.push(t, a);
      t += 27;
      if (a) {
        t += 28+back+wait((h+1) & 0xFF, (l+2) & 0xFF);
        continue;
      }
      t += 15;
      if (de === 0) {
        t += 12;
        break;
      }
      de--;
      t += 29+back+wait((h+1) & 0xFF, (l+1) & 0xFF);
    }
    run.t = t+30;
  } // beep

  /**
   * ★ `$A91E`: a puzzle solved — five tones of 61 waves going up.
   * @returns {Object} `{writes, length}` in T states.
   */
  static solved() {
    var run = {t: 20, writes: []};
    var hl = 0x01F4;
    do {
      run.t += 17;
      TitleSound.beep(run, hl, 0x003C);
      hl = (hl+0xFFCE) & 0xFFFF;
      run.t += 29+((hl >> 8) ? 12 : 7);
    } while (hl >> 8);
    return {writes: run.writes, length: run.t+10};
  } // solved

  /**
   * ★ `$A8EE`: a pocket has changed — 32 tones of two waves, each of the
   * half-wave `$0100`.
   * @returns {Object} `{writes, length}` in T states.
   */
  static pockets() {
    var run = {t: 11, writes: []};
    for (var b = 0x20; b > 0; b--) {
      run.t += 49;
      TitleSound.beep(run, 0x0100, 0x0001);
      run.t += b > 1 ? 23 : 18;
    }
    return {writes: run.writes, length: run.t+10};
  } // pockets

  /**
   * ★ `$A8FF`: the noise of the rooms' devices — 256 pulses, the two
   * halves of each as long as a byte of the ROM `$0000`-`$00FF` says.
   * @returns {Object} `{writes, length}` in T states.
   */
  noise() {
    var run = {t: 17, writes: []};
    for (var hl = 0x0000; hl < 0x0100; hl++) {
      var wait = (this.rom[hl] || 0x100)*16-5;
      run.t += 35;
      run.writes.push(run.t, 0x10);
      run.t += 26+wait;
      run.writes.push(run.t, 0x00);
      run.t += 34+wait+(hl < 0xFF ? 13 : 8);
    }
    return {writes: run.writes, length: run.t+10};
  } // noise

  /**
   * A sound of the game by its name, as the worker's frames name them
   * (gameWorker.js `sounds`): `effect0`-`effect12` (`$A741`), `pockets`
   * (`$A8EE`), `solved` (`$A91E`), `noise` (`$A8FF`).
   * @param {string} name - The name.
   * @returns {Object|boolean} `{writes, length}` in T states, or false.
   */
  gameSound(name) {
    var effect = /^effect(\d+)$/.exec(name);
    if (effect) {
      return this.effect(Number(effect[1]));
    }
    switch (name) {
      case 'pockets': return TitleSound.pockets();
      case 'solved': return TitleSound.solved();
      case 'noise': return this.rom ? this.noise() : false;
    }
    return false;
  } // gameSound

  /**
   * Sounds one after another, as the original plays those of one pass.
   * @param {Object[]} runs - `{writes, length}` each.
   * @returns {Object} `{writes, length}` in T states.
   */
  static sequence(runs) {
    var writes = [], t = 0;
    runs.forEach(function(run) {
      for (var i = 0; i < run.writes.length; i += 2) {
        writes.push(t+run.writes[i], run.writes[i+1]);
      }
      t += run.length;
    });
    return {writes: writes, length: t};
  } // sequence

  // ----------------------------------------------------- the game's tune

  /**
   * ★ `$F49C`: a note of the game's tune — 1024 turns of a loop that
   * counts the note down and flips the speaker when it gets to nought (a
   * turn that flips takes 46 T, any other 55).
   * @param {Object} run - `{t, writes}`.
   * @param {number} note - The half-wave, in turns.
   * @param {number} a - The byte the speaker was left with.
   * @returns {number} The byte the speaker is left with.
   */
  static note(run, note, a) {
    var t = run.t+80;
    var l = note;
    for (var i = 0; i < 0x400; i++) {
      l = (l-1) & 0xFF;
      if (l === 0) {
        a ^= 0x10;
        l = note;
        run.writes.push(t+15, a);
        t += 33;
      } else {
        t += 42;
      }
      t += (i & 0xFF) != 0xFF ? 13 : i != 0x3FF ? 24 : 19;
    }
    run.t = t+70;
    return a;
  } // note

  /**
   * ★ `$F4D1`: the tune of the game, one round — two notes every other
   * pass out of the list `$F518` (`$FE` is a rest, `$FF` the end). ? The
   * remake plays the round over and over on a bus of its own, a step
   * every `stepT`.
   * @param {Uint8Array} notes - The list from `$F518` on.
   * @param {number} stepT - T states between two pairs of notes.
   * @param {number} [count] - Only the first so many pairs (the sample of the MUSIC screen).
   * @returns {Object} `{writes, length}` in T states.
   */
  static gameTune(notes, stepT, count) {
    var run = {t: 0, writes: []};
    var a = 0x00, steps = 0;
    for (var n = 0; n+1 < notes.length && notes[n] != 0xFF && !(steps >= count); n += 2) {
      run.t = steps*stepT;
      for (var voice = 0; voice < 2; voice++) {
        if (notes[n+voice] != 0xFE) {
          a = TitleSound.note(run, notes[n+voice], a);
        }
      }
      steps++;
    }
    return {writes: run.writes, length: steps*stepT};
  } // gameTune

  // -------------------------------------------------------------- the tune

  /**
   * ★ `$F813` from its first instruction to where it finds the end of the
   * notes for the first time (`$F837`): the rest it starts with and all
   * the notes, no key coming.
   * @param {boolean} [all] - Every write; without it only those that move the speaker.
   * @returns {Object} `{writes, length, level}` in T states.
   */
  tuneFirst(all) {
    // LD HL,$F8CC / LD ($F9B1),HL
    return this.tune(26, 0, 0x00, all);
  } // tuneFirst

  /**
   * ★ The first note alone, from `$F813` to the look at the keyboard
   * before the second: a rest — both voices at the shortest half-wave of
   * the table, 18 kHz — which the tune does not come back to.
   * @param {boolean} [all] - Every write.
   * @returns {Object} `{writes, length, level}` in T states.
   */
  tuneRest(all) {
    return this.tune(26, 0, 0x00, all, false, this.loop);
  } // tuneRest

  /**
   * ★ One round of the tune as it goes on for ever: from `$F837` to
   * `$F837` again, the notes from `$F8CF`.
   * @param {boolean} [all] - Every write.
   * @param {number} [level] - The byte the speaker was left with.
   * @returns {Object} `{writes, length, level}` in T states.
   */
  tuneRound(all, level) {
    // LD HL,$F8CF / LD ($F9B1),HL / JP $F824
    return this.tune(36, this.loop, level || 0x00, all, true);
  } // tuneRound

  /**
   * The notes from one on, up to the note of length nought.
   * @param {number} t - The T states before the first look at the keyboard.
   * @param {number} from - The first note.
   * @param {number} level - The byte the speaker has.
   * @param {boolean} all - Every write, or only those that move the speaker.
   * @param {boolean} [fetched] - The first note comes without the look at the keyboard.
   * @param {number} [end] - The note to stop before; the note of length nought without.
   */
  tune(t, from, level, all, fetched, end) {
    var notes = this.notes, table = this.table;
    var writes = [];
    for (var n = from; n !== end; n++) {
      // $F819: XOR A / IN A,($FE) / AND $1F / CP $1F / JP Z — no key
      if (!fetched) {
        t += 39;
      }
      fetched = false;
      // $F824: the note out of ($F9B1), OR A / JP NZ
      t += 98;
      var length = notes[3*n];
      if (length === 0) {
        break;
      }
      var d = table[notes[3*n+1]], h = table[notes[3*n+2]];
      // $F840: the half-waves of the two voices out of the table, CALL $F85A
      // $F85A: LD A,($F9B0) … LD D,$10
      t += 109+57;
      var e = 1, l = 1, first = 0x00, second = 0x00;
      var c = length;
      do {
        // B from nought: 256 turns of 96 T, and a T more where C is counted
        for (var b = 0; b < 0x100; b++) {
          // NOP / NOP (not after INC C / JP NZ,$F86B) / EX AF,AF' / DEC E /
          // OUT ($FE),A
          t += b || c == length ? 16 : 8;
          if (all || first != level) {
            writes.push(t, first);
            level = first;
          }
          e = (e-1) & 0xFF;
          if (e === 0) {
            e = d;
            first ^= 0x10;
          }
          // the other voice, 48 T on
          t += 48;
          if (all || second != level) {
            writes.push(t, second);
            level = second;
          }
          l = (l-1) & 0xFF;
          if (l === 0) {
            l = h;
            second ^= 0x10;
          }
          // OUT ($FE),A and 8 T of either branch, DJNZ
          t += b < 0xFF ? 32 : 27;
        }
        // INC C / JP NZ,$F86B
        c = (c+1) & 0xFF;
        t += 14;
      } while (c);
      // RET / JP $F819
      t += 20;
    }
    return {writes: writes, length: t, level: level};
  } // tune

  // ------------------------------------------------------------ the samples

  /**
   * The writes of a routine as samples: each is the part of its time the
   * speaker was on, less what stands still (a filter of one pole at 20 Hz
   * — the speaker's rest does not click). The swing of the speaker is 1.
   * @param {Object} run - `{writes, length}`.
   * @param {number} sampleRate - Samples a second.
   * @param {Object} [state] - `{level, x, y}` carried from the sound before
   *        to the one after it; made anew without.
   * @returns {Float32Array} The samples, `length` of the run long.
   */
  static pcm(run, sampleRate, state) {
    state = state || {level: 0, x: 0, y: 0};
    var out = TitleSound.levels(run, sampleRate, state);
    var keep = 1-2*Math.PI*20/sampleRate;
    var x = state.x, y = state.y;
    for (var s = 0; s < out.length; s++) {
      y = out[s]-x+keep*y;
      x = out[s];
      out[s] = y;
    }
    state.x = x;
    state.y = y;
    return out;
  } // pcm

  /**
   * The writes of a routine as the part of each sample's time the speaker
   * was on, 0 to 1.
   * @param {Object} run - `{writes, length}`.
   * @param {number} sampleRate - Samples a second.
   * @param {Object} state - `{level}`: the speaker before the first write, and after the last.
   * @returns {Float32Array}
   */
  static levels(run, sampleRate, state) {
    var perSample = TitleSound.CLOCK/sampleRate;
    var count = Math.max(1, Math.round(run.length/perSample));
    var out = new Float32Array(count);
    var writes = run.writes;
    var level = state.level;
    var at = 0;
    for (var i = 0; i <= writes.length; i += 2) {
      var to = i < writes.length ? writes[i] : run.length;
      if (level && to > at) {
        var first = Math.floor(at/perSample), last = Math.floor(to/perSample);
        if (first == last) {
          if (first < count) {
            out[first] += (to-at)/perSample;
          }
        } else {
          if (first < count) {
            out[first] += first+1-at/perSample;
          }
          for (var k = first+1; k < last && k < count; k++) {
            out[k] = 1;
          }
          if (last < count) {
            out[last] += to/perSample-last;
          }
        }
      }
      at = to;
      if (i < writes.length) {
        level = (writes[i+1] & 0x10) ? 1 : 0;
      }
    }
    state.level = level;
    return out;
  } // levels

  /**
   * The writes of a routine of one voice as svision's pulse handlers play
   * them: `{fragments, pulses, volume}` — the lengths between the changes
   * of the speaker in samples, converted cumulatively so that the rounding
   * does not drift. The handlers start with the speaker on, so the sound
   * starts at the first write that turns it on.
   * @param {Object} run - `{writes, length}`.
   * @param {number} sampleRate - The audio context's rate.
   * @param {number} volume - 0 to 1.
   * @param {boolean} [whole] - The pulses take the whole length of the run,
   *        the silence at its end too (a round that is repeated).
   * @returns {Object|boolean} The pulse data, or false with nothing to play.
   */
  static pulses(run, sampleRate, volume, whole) {
    var edges = [];
    var level = 0;
    for (var i = 0; i < run.writes.length; i += 2) {
      var next = run.writes[i+1] & 0x10;
      if (next !== level) {
        edges.push(run.writes[i]);
        level = next;
      }
    }
    if (edges.length < 2) {
      return false;
    }
    if (level !== 0 || (whole && edges[edges.length-1] < run.length)) {
      edges.push(run.length);
    }
    if (whole) {
      // a round played over and over: as long as the run, the time before
      // its first edge at its end
      edges.push(run.length+edges[0]);
    }
    var fragments = [], index = new Map(), pulses = [];
    var written = 0;
    for (var edge = 1; edge < edges.length; edge++) {
      var target = Math.round((edges[edge]-edges[0])*sampleRate/TitleSound.CLOCK);
      var samples = Math.max(1, target-written);
      written += samples;
      if (!index.has(samples)) {
        index.set(samples, fragments.length);
        fragments.push(samples);
      }
      pulses.push(index.get(samples));
    }
    return {fragments: fragments, pulses: pulses, volume: volume};
  } // pulses

} // TitleSound

export default TitleSound;
