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
    for (var i = 0; i < data.segments.length; i++) {
      var segment = data.segments[i];
      if (segment.address <= TitleSound.EFFECTS && TitleSound.EFFECTS+54 <= segment.address+segment.length) {
        this.effects = TitleSound.bytes(segment.bytes).subarray(TitleSound.EFFECTS-segment.address);
      }
    }
    this.table = TitleSound.bytes(data.tune.table.bytes);
    this.notes = TitleSound.bytes(data.tune.notes.bytes);
    // where the tune goes round from, in notes
    this.loop = (data.tune.notes.loop-data.tune.notes.address)/3;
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
   * @returns {Object|boolean} The pulse data, or false with nothing to play.
   */
  static pulses(run, sampleRate, volume) {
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
    if (level !== 0) {
      edges.push(run.length);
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
