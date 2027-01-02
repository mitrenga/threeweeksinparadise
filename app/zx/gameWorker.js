
// classic worker script (importScripts): no import, no export — R-001
// begin code

/**
 * The game worker of the ZX version: keeps the game and ticks. A classic
 * script — the tools load it the same way the browser does
 * (tools/runworker.mjs).
 *
 * **M4: the whole game.** The worker has the original's memory — 64 KB
 * filled out of data/zx/rooms.json, sprites.json, panel.json and
 * game.json, the ROM's font from `init` — and over it the original's main
 * loop `$BBBA` with the rooms' own routines (gameRules.js over
 * gameLogic.js over roomRenderer.js): a tick is a pass. Wally walks, jumps,
 * climbs and swims, the scripts of the rooms take him from room to room,
 * the pockets take the objects and put them down, the animals and the
 * devices of the rooms take his lives. A frame is the original's video
 * memory at the end of the pass.
 *
 * ★ **The ends** are the original's: the last life lost — the screen
 * `DEAD-E-POOS!` (`$BB90`) — and the game finished — `CONGRATULATIONS!`
 * in 200 colours and a sprite carried across the screen (`$BC6E`), 307
 * pictures in the original's times. Both end with `YOU SOLVED nn%` and the
 * original waits for a key there; ? the worker shows that screen for
 * `endMs` or until a control is pressed, then says `gameOver`.
 *
 * ★ **A blocking sequence** of the original — the wipe of a new room
 * `$D4BE` (four steps), the loss of a life `$BD96` (95 pictures in one
 * pass of the main loop) — is shown a picture a tick; the controls wait.
 * ★ The original's pictures of the loss of a life come faster than its
 * passes (tools/tracephysics.py); ? such a tick is `blockingMs` long.
 *
 * ★ The original gives Wally no colour of his own: it makes the cells he
 * is in bright yellow (`$C217`). ? Every frame says which cells those are,
 * what they had before and which points are his (`wally`), for a display
 * that shows him as a layer of his own (gameAreaEntity.js).
 *
 * ★ The original runs with the interrupts off and its main loop (`$BBBA`)
 * waits for nothing: a pass takes 3.4 to 5.8 frames of the machine
 * (tools/tracecadence.py). ? The remake ticks every `passMs` = 80 ms (a
 * proposal, ZADANI chap. 10) by a recursive `setTimeout`, **one pass a
 * call and nothing is caught up** (R-046): a timer that comes late makes
 * that pass longer, it never makes two passes at once.
 *
 * ★ The original's only chance is the register R (`LD A,R` at `$D985`).
 * ? The remake has a seeded generator of its own in its place;
 * `Math.random()` is not used. The rooms' routines draw from it (the
 * phases of the animals, where a thing falls); ★ the seed the original
 * multiplies (`$B942`) is the original's.
 *
 * **M6: the sound.** ★ The original's sound is the beeper in loops inside
 * its passes, timed by the program itself: the effects `$A741`, the tones
 * `$A886`, the noise `$A8FF`, the notes of the tune `$F49C`. The converted
 * routines give **every write of port `$FE`** in T states (gameLogic.js;
 * tools/matchsound.mjs holds every write against the original), and by
 * them the worker knows how long the sounds of a pass take (`beeperT`).
 * ? What is heard is not those writes (the operator, 2026-12-25): a frame
 * **names the sounds** called since the last picture (`sounds`:
 * `effect0`-`effect12`, `pockets`, `solved`, `noise`), and the model
 * starts them — lists of pulses the audio manager has prepared from the
 * same routines (audioManager.js, titleSound.js). The notes of the tune
 * are not among them: the tune plays by itself on a bus of its own. The
 * writes themselves (`beeper`, `beeperTune`) go into a frame only for the
 * tools (`writes` of `init`).
 *
 * ★ **The original's sound holds its loop**: the game stands while a
 * sound lasts. ? In the remake a sound that fits into a tick changes
 * nothing — the tick is the original's average pass, the tune included —
 * and **a picture whose sound is longer than its tick stays until the
 * sound ends** (`holdMs`): a puzzle solved (297 ms), the noise of room 16
 * (323 ms), the click of the intro's effect (ZADANI chap. 10).
 *
 * ★ The tune of the game is on from the start and the original's key 5
 * turns it off and on (`$B97C`); with it off the steps are heard
 * (`$B9C9`). ? The remake has the switch in its settings (`music` of
 * `init` and the message `music`): the worker presses the original's key
 * 5 for the player whenever the tune is not as it is wanted.
 *
 * The protocol is in WORKER-PROTOCOL.md.
 */

// ? a proposal (★ the original's pass: 3.4-5.8 frames = 68-116 ms)
var PASS_MS = 80;
// ? a tick of a blocking sequence (★ the original: 58 ms between the
// pictures of the loss of a life, 80 ms between the steps of the wipe of
// a room, tools/tracephysics.py)
var BLOCKING_MS = 80;
// ? how long the screen of the end stays when no control is pressed (★ the
// original waits for a key), and how long it stays at least
var END_MS = 6000;
var END_MIN_MS = 1000;
// ★ the pictures of the sequence of the end `$BC6E`, by the turns of its
// delay `$BC35`: `CONGRATULATIONS!` is printed 200 times 40.5 ms apart (the
// delay itself is 8.8 ms, the print the rest), the sprite takes 107 steps
// 44.1 ms apart; 12.97 s together (tools/tracerules.py, record `finished`)
var DELAY_MS = {0x02EE: 41, 0x0DAC: 44};
// ★ 31 rooms (the tables `$D170`, `$E69A`, `$E6D8`)
var ROOMS = 31;
// ★ the original's variables
var ROOM = 0xF6CD;            // the room
var WALLY = 0xF6AB;           // Wally: the point, the line
var LIVES = 0xB933;
var POCKETS = 0xB934;         // the two carried objects
var COLOUR_OFF = 0xF6CF;      // Wally takes the room's colours (key 3)
var SOLVED = 0xF6A6;          // the parts of the game solved
var IMMORTAL = 0xF6F6;        // ★ the hidden option: the lives are not taken
// ? the sound routines of the original the model has a prepared sound for
// (the effect `$A741` is `effect` and its number; a note `$F49C` has none)
var SOUND_NAMES = {0xA8EE: 'pockets', 0xA91E: 'solved', 0xA8FF: 'noise'};
var MUSIC = 0xF6FA;           // ★ bit 7: the tune is off (key 5)
var TEXTS = 0xD2A7;           // the table of the running texts
var TEXT_BLANKS = 15;         // the blanks that roll a text out are in its length
// ★ the 48K's Z80: 3.5 MHz
var T_PER_MS = 3500;

// `stow` is the remake's own (GameLogic.stowPockets): the touch screen's stick down
var CONTROLS = ['left', 'right', 'jump', 'action', 'pick1', 'pick2', 'stow'];
// the data files the memory is filled with; the sound's are the table of
// the effects and ★ the 256 bytes of the ROM the noise `$A8FF` reads
var DATA_FILES = ['zx/sound', 'zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game'];
var COLOURS_FILE = 'zx/colours';

var query = (typeof self !== 'undefined' && self.location) ? self.location.search : '';
if (typeof importScripts === 'function') {
  importScripts('roomRenderer.js'+query);
  importScripts('gameLogic.js'+query);
  importScripts('gameRules.js'+query);
}

// the runs of a test flight: printable ASCII without the digits (the count
// of a run follows its character), the space, `"` and `\\`
// (tools/mkflight.mjs ALPHABET)
var FLIGHT_ALPHABET = Array.from({length: 94}, function(_, i) { return String.fromCharCode(33+i); })
  .filter(function(c) { return !/[0-9"\\]/.test(c); }).join('');

var state = null;
var timer = 0;

function newControls() {
  var controls = {};
  CONTROLS.forEach(function(key) { controls[key] = false; });
  return controls;
} // newControls

function reset() {
  clearTimeout(timer);
  timer = 0;
  state = {
    session: null,
    running: false, paused: false, headless: false,
    passMs: PASS_MS,
    blockingMs: BLOCKING_MS,
    endMs: END_MS,
    finishedMs: DELAY_MS,
    // how long the frame being shown stays, ms: its tick, or its sound when
    // that is longer
    shownMs: PASS_MS,
    // ? the tune of the game is wanted (the original's key 5)
    music: true,
    // the writes of port `$FE` since the last picture: {t, writes: [t,
    // byte, …], tune: [from, to, …]} (GameLogic.beeper); `tune` says which
    // places of `writes` are the notes of the game's tune
    beeper: null,
    // ? the names of the sounds called since the last picture, the notes
    // of the tune left out — the model starts them (audioManager.js)
    sounds: [],
    // the tools' game: a frame carries the writes of port `$FE` too
    writes: false,
    // the frame being shown is the screen of the end: 'gameOver' or 'solved'
    ending: false,
    // when it was posted (Date.now())
    endTime: 0,
    pass: 0,
    // the game's clock in ms: where the pass that is being shown starts.
    // It follows the real time (a late timer moves it on)
    clock: 0,
    // when the last tick came (Date.now()), false before the first one
    lastTime: false,
    // ★ the 64 KB of the original and its game over them
    memory: null,
    logic: null,
    // the pictures of a blocking sequence that wait to be shown, a tick
    // each: {screen, wally, blocking, ms, ending, beeper, beeperT, beeperTune}
    pending: [],
    // 'gameOver' or 'solved' when the original left its main loop for an end
    ended: false,
    // whether the frame being posted is one of them
    blocking: false,
    // the test flight (decodeFlight), or null
    flight: null,
    seed: 0,
    // the state of the generator, 32 bits, never nought
    random: 1,
    // the last byte drawn
    randomByte: 0,
    controls: newControls(),
    // a press that also came up before the pass read the controls is kept
    // for that pass
    pressed: newControls(),
    // what the last pass read: a control acts when it is newly down
    read: newControls()
  };
} // reset

/**
 * The game's own seeded generator in the place of the register R: a
 * xorshift of 32 bits.
 * @returns {number} A byte, 0-127.
 */
function randomByte() {
  var x = state.random;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  x >>>= 0;
  state.random = x;
  // ★ seven bits: the register R counts in its low seven bits and its bit 7
  // is 0 all through the game (all the 2190 reads of the recording RZX)
  state.randomByte = (x >>> 8) & 0x7F;
  return state.randomByte;
} // randomByte

/**
 * The test flight of `init` (tools/mkflight.mjs) for pass(): its runs (a
 * character of FLIGHT_ALPHABET = an index of `table`, then the count of
 * passes in decimal, none for 1) spread into an index a pass.
 * @param {Object} flight - {entry, table, runs, random, speed, …}.
 * @returns {Object} {table, passes: Uint8Array, at, speed}.
 */
function decodeFlight(flight) {
  var out = [];
  var runs = flight.runs;
  for (var at = 0; at < runs.length;) {
    var value = FLIGHT_ALPHABET.indexOf(runs[at++]);
    var digits = '';
    while (at < runs.length && runs[at] >= '0' && runs[at] <= '9') {
      digits += runs[at++];
    }
    for (var n = digits === '' ? 1 : Number(digits); n > 0; n--) {
      out.push(value);
    }
  }
  return {table: flight.table, passes: Uint8Array.from(out), at: 0, speed: Math.max(1, flight.speed || 1)};
} // decodeFlight

/**
 * ★ The controls of a pass of the test flight: the recording changes its
 * keys inside a pass, so every read of a control gets the next value the
 * original read in that pass.
 * @param {Object} reads - {control: [0 / 1, …]} of the flight's table.
 * @returns {Object} The controls GameLogic reads.
 */
function flightControls(reads) {
  var controls = {};
  Object.keys(GameLogic.newControls()).forEach(function(key) {
    var queue = (reads[key] || []).slice();
    Object.defineProperty(controls, key, {
      enumerable: true,
      get: function() { return queue.length > 0 ? queue.shift() !== 0 : false; },
      set: function() {}
    });
  });
  return controls;
} // flightControls

/**
 * The controls as a pass reads them: what is held, and what was pressed
 * since the last pass.
 * @returns {Object} A flag for each of CONTROLS.
 */
function readControls() {
  var result = {};
  CONTROLS.forEach(function(key) {
    result[key] = state.controls[key] || state.pressed[key];
    state.pressed[key] = false;
  });
  return result;
} // readControls

/**
 * ? The running text a room's routine has asked for since the last
 * picture, for the display that runs it by itself: the
 * table `$D2A7` — the length, 15 blanks of its end included, and the
 * characters — and the eight bytes of the ROM's font of each character.
 * @returns {Object|null|boolean} {id, text}; null when no text was asked
 *          for; false when the picture is not the game's (the end).
 */
function textShown() {
  var logic = state.logic, memory = state.memory;
  var asked = logic.textAsked;
  logic.textAsked = null;
  if (logic.ending || logic.ended) {
    return false;
  }
  if (asked === null) {
    return null;
  }
  var at = (TEXTS+asked*2) & 0xFFFF;
  var text = memory[at] | (memory[(at+1) & 0xFFFF] << 8);
  var chars = '';
  for (var i = 0; i < memory[text]-TEXT_BLANKS; i++) {
    // the ROM's character set: the pound and the copyright sign are its own
    var code = memory[(text+1+i) & 0xFFFF];
    chars += code === 0x60 ? '£' : (code === 0x7F ? '©' : String.fromCharCode(code));
  }
  return chars.length > 0 ? {id: asked, text: chars} : null;
} // textShown

/**
 * The picture on the screen right now.
 * @param {boolean} blocking - A picture inside a blocking sequence.
 * @param {number} [ms] - How long it stays; a tick of its kind otherwise.
 * @returns {Object} {screen, wally, blocking, ms, ending}: a copy of the
 *          video memory and Wally's layer (GameLogic.wallyShown).
 */
function picture(blocking, ms) {
  // ★ M6: the sounds since the last picture go with this one
  var beeper = state.beeper;
  // ★ the screens of the end are not the game's picture: the layers of
  // the last pass (Wally's cells, the sprites', the scenery's) would
  // recolour the text printed over the cleared screen
  var game = !(state.logic.ending || state.logic.ended);
  var shown = {screen: state.logic.screen(), wally: game ? state.logic.wallyShown() : null,
               sprites: game ? state.logic.spritesShown() : null,
               scenery: game ? state.logic.sceneryShown() : null, blocking: blocking,
               ms: ms === undefined ? (blocking ? state.blockingMs : state.passMs) : ms, ending: false,
               text: textShown(),
               beeper: beeper.writes, beeperT: beeper.t, beeperTune: beeper.tune,
               sounds: state.sounds};
  state.sounds = [];
  beeper.writes = [];
  beeper.tune = [];
  beeper.t = 0;
  return shown;
} // picture

/**
 * The sound of a picture that gives way to the next one goes before the
 * next one's.
 * @param {Object} shown - The picture that stays.
 * @param {Object} [before] - The picture it replaces.
 * @returns {Object} `shown`.
 */
function soundBefore(shown, before) {
  if (before && before.beeper.length > 0) {
    // the places of the tune's writes move with them
    var moved = before.beeper.length;
    shown.beeperTune = before.beeperTune.concat(shown.beeperTune.map(function(place) { return place+moved; }));
    for (var i = 0; i < shown.beeper.length; i += 2) {
      before.beeper.push(shown.beeper[i]+before.beeperT, shown.beeper[i+1]);
    }
    shown.beeper = before.beeper;
  }
  if (before) {
    shown.sounds = before.sounds.concat(shown.sounds);
    shown.beeperT += before.beeperT;
    // ? and so does the running text it was asked for
    if (shown.text === null) {
      shown.text = before.text;
    }
  }
  return shown;
} // soundBefore

/**
 * The frame the model draws.
 * @param {Object} shown - {screen, wally, beeper, beeperT} of {@link picture}.
 * @returns {Object} The 'frame' message.
 */
function frame(shown) {
  var memory = state.memory;
  var controls = {};
  CONTROLS.forEach(function(key) { controls[key] = state.controls[key]; });
  return {
    id: 'frame',
    session: state.session,
    pass: state.pass,
    border: state.logic.border,
    controls: controls,
    seed: state.seed,
    random: state.randomByte,
    passMs: state.passMs,
    // where on the game's clock the pass starts, in ms
    clock: state.clock,
    // whether the frame is a step of a blocking sequence (a wipe, the loss
    // of a life)
    blocking: state.blocking,
    // the frame is the original's screen of the end: 'gameOver' or 'solved'
    ending: state.ending,
    room: memory[ROOM],
    lives: memory[LIVES],
    x: memory[WALLY],
    y: memory[WALLY+1],
    pockets: [memory[POCKETS], memory[POCKETS+1]],
    colourOff: memory[COLOUR_OFF] !== 0,
    solved: memory[SOLVED],
    // the percentage the game stands at (EXIT GAME of the pause stores it)
    percent: percent(),
    // the passes of the test flight played so far, or null
    flight: state.flight ? state.flight.at : null,
    screen: shown.screen,
    wally: shown.wally,
    // ? the layers of the objects, the animals and the devices
    // (GameLogic.spritesShown), or null
    sprites: shown.sprites,
    // ? the scenery shown without the clash (GameLogic.sceneryShown), or null
    scenery: shown.scenery,
    // ? the running text a room's routine asks for (`$D39D`): {id, text}
    // — eight bytes of the ROM's font a character; null when none is asked
    // for, false when the picture is not the game's. The display
    // runs it by itself (GameModel.runText)
    text: shown.text,
    // ? the sounds the model is to start with this frame, in the order
    // the original called them: names of prepared sounds (audioManager.js)
    sounds: shown.sounds,
    // ★ M6: how long the frame's sounds take together, in T states, and
    // how long the frame stays (a tick, or its sound when that is longer)
    beeperT: shown.beeperT,
    holdMs: state.shownMs,
    // the tools' game only (`writes` of `init`): the writes of port `$FE`
    // the frame's sounds are, `[t, byte, …]` in T states from the frame's
    // start, and which of them are the notes of the tune (`$F49C`):
    // `[from, to, …]`, places in `beeper`
    beeper: state.writes ? shown.beeper : undefined,
    beeperTune: state.writes ? shown.beeperTune : undefined,
    music: (memory[MUSIC] & 0x80) === 0
  };
} // frame

/**
 * ★ `$B99B`: the percentage the original prints at its end — three for
 * every part solved, and four more from `$50` on.
 */
function percent() {
  var a = (state.memory[SOLVED]*3) & 0xFF;
  return a >= 0x50 ? (a+4) & 0xFF : a;
} // percent

/**
 * Posts a frame: the next picture of a blocking sequence when one waits,
 * the video memory as it is otherwise.
 */
function post() {
  announceResult();
  var shown = state.pending.length > 0 ? state.pending.shift() : picture(false);
  state.blocking = shown.blocking;
  // ★ the sound holds the loop: ? a picture stays its tick, or as long as
  // its sound when that is longer
  state.shownMs = Math.max(shown.ms, shown.beeperT/T_PER_MS);
  if (state.flight && state.flight.speed > 1 && !shown.ending) {
    // a test flight that goes faster: its sounds play (operator,
    // 2026-12-25 — they are prepared ones, the frame names them), but no
    // sound holds its picture; the game's tune plays on at its own speed
    shown.beeper = [];
    shown.beeperT = 0;
    shown.beeperTune = [];
    state.shownMs = shown.ms/state.flight.speed;
  }
  state.ending = shown.ending;
  if (shown.ending) {
    state.endTime = Date.now();
  }
  var message = frame(shown);
  postMessage(message, [message.screen.buffer]);
} // post

/**
 * The game has just found its end — the last life lost (`gameOver`) or
 * every part solved (`solved`): `result` with the original's percentage,
 * at once and once, before the pictures of the end are shown. The model
 * stores it in the hall of fame (operator 2026-12-26).
 */
function announceResult() {
  if (!state.ended || state.ended === 'menu' || state.resultSession === state.session) {
    return;
  }
  state.resultSession = state.session;
  postMessage({id: 'result', session: state.session, won: state.ended === 'solved', percent: percent()});
} // announceResult

/**
 * The game is over and its last screen has been shown: `gameOver` with
 * the original's percentage, and the worker stands.
 */
function finish() {
  state.running = false;
  clearTimeout(timer);
  timer = 0;
  postMessage({id: 'gameOver', session: state.session, won: state.ended === 'solved', percent: percent()});
} // finish

/**
 * One tick: a pass of the original's main loop `$BBBA`. A picture of a
 * blocking sequence that waits is shown and nothing else happens.
 *
 * ★ The pass puts a picture on the screen with `$D50F` and prints into the
 * panel after it; the frame is the video memory at the end of the pass.
 * Every picture before the last one — the steps of a wipe, the pictures
 * of the loss of a life, of the end — is a frame of its own and waits its
 * tick.
 */
function pass() {
  if (state.ended && state.pending.length === 0) {
    // the screen of the end has had its time
    finish();
    return;
  }
  state.pass++;
  // a picture of a blocking sequence stays for its own, shorter tick
  state.clock += state.shownMs;
  if (state.pending.length > 0) {
    // ★ the original does not read the keyboard inside the sequence: a
    // press that came and went meanwhile is lost
    state.pressed = newControls();
    post();
    return;
  }
  var logic = state.logic;
  var controls = readControls();
  var keys = GameLogic.newControls();
  keys.left = controls.left;
  keys.right = controls.right;
  keys.jump = controls.jump;
  keys.up = controls.action;
  keys.pick1 = controls.pick1;
  keys.pick2 = controls.pick2;
  keys.stow = controls.stow;
  // ? the original's key 5, pressed for the player when the tune is not as
  // it is wanted (★ `$B97C` takes a new press: the next pass lets it go)
  keys.music = ((state.memory[MUSIC] & 0x80) === 0) !== state.music;
  var flight = state.flight;
  if (flight && flight.at < flight.passes.length) {
    // ★ the test flight: what the original read in this pass of the
    // recording, the keys the remake does not have among them
    keys = flightControls(flight.table[flight.passes[flight.at++]]);
  }
  logic.controls = keys;
  logic.passBBBA();
  if (logic.ended) {
    // ★ the original has left its main loop: the screen it waits for a key
    // on is the last frame
    state.ended = logic.ended;
    var last = picture(true, state.endMs);
    last.ending = logic.ended;
    state.pending.push(last);
  } else {
    // the last picture gives way to the screen as the pass leaves it
    var before = state.pending.pop();
    state.pending.push(soundBefore(picture(false), before));
  }
  post();
} // pass

function schedule() {
  if (!state.running || state.paused || state.headless) {
    return;
  }
  // one pass a call, nothing is caught up (R-046): a late timer makes the
  // pass longer and the game's clock goes on by as much
  var length = state.shownMs;
  timer = setTimeout(function() {
    if (state.running && !state.paused) {
      var now = Date.now();
      if (state.lastTime !== false) {
        state.clock += Math.max(0, now-state.lastTime-length);
      }
      state.lastTime = now;
      pass();
      schedule();
    }
  }, length);
} // schedule

/**
 * A new game: the original's memory out of the data and its start `$BCCF`.
 * @param {Object} initData - `init.initData` (WORKER-PROTOCOL.md).
 */
function newGame(initData) {
  state.seed = (initData.seed || 0) & 0xFFFF;
  // the seed spread over the 32 bits of the generator's state
  state.random = (Math.imul(state.seed+1, 0x9E3779B1) >>> 0) || 1;
  if (initData.passMs !== undefined) {
    if (!(initData.passMs > 0)) {
      throw new Error('passMs has to be a positive number');
    }
    state.passMs = initData.passMs;
  }
  if (initData.endMs !== undefined) {
    if (!(initData.endMs > 0)) {
      throw new Error('endMs has to be a positive number');
    }
    state.endMs = initData.endMs;
  }
  if (initData.finishedMs !== undefined) {
    // {turns of the loop `$BC35`: ms} for the two delays of the end
    Object.keys(DELAY_MS).forEach(function(turns) {
      if (!(initData.finishedMs[turns] > 0)) {
        throw new Error('finishedMs has to give a positive number for the delay '+turns);
      }
    });
    state.finishedMs = initData.finishedMs;
  }
  if (initData.blockingMs !== undefined) {
    if (!(initData.blockingMs > 0)) {
      throw new Error('blockingMs has to be a positive number');
    }
    state.blockingMs = initData.blockingMs;
  }
  var data = initData.data || {};
  DATA_FILES.forEach(function(name) {
    if (!data[name] || !data[name].segments) {
      throw new Error('the data file '+name+' is missing');
    }
  });
  if (!initData.font || initData.font.length !== 768) {
    throw new Error('the font of the ROM is missing');
  }
  // the test flight (testFlightPage.php), or null
  var flight = initData.flight || null;
  var room = flight || initData.room === undefined || initData.room === null ? false : initData.room;
  if (room !== false && !(Number.isInteger(room) && room >= 0 && room < ROOMS)) {
    throw new Error('the room has to be 0 to '+(ROOMS-1));
  }
  var pokes = flight ? [] : initData.pokes || [];
  state.music = initData.music !== false;
  var memory = new Uint8Array(0x10000);
  var logic = new GameRules(memory);
  // ★ M6: the sound routines write here what they write to port `$FE`
  state.beeper = {t: 0, writes: [], tune: []};
  logic.beeper = state.beeper;
  state.writes = initData.writes === true;
  state.sounds = [];
  logic.onSound = function(address, a) {
    var name = address === 0xA741 ? 'effect'+a : SOUND_NAMES[address];
    if (name) {
      state.sounds.push(name);
    }
  };
  logic.loadFont(initData.font);
  DATA_FILES.forEach(function(name) { logic.loadFile(data[name]); });
  // ? the colours of the sprites point by point (the sprite editor's file)
  if (data[COLOURS_FILE]) {
    logic.loadColours(data[COLOURS_FILE]);
  }
  state.memory = memory;
  state.logic = logic;
  if (flight) {
    // ★ the test flight starts as its recording did: the state the
    // recording comes into the game with (the controls chosen, what the
    // loading left behind the tape's block) — before the start, as in the
    // original
    state.flight = decodeFlight(flight);
    for (var e = 0; e < flight.entry.length; e += 2) {
      memory[flight.entry[e] & 0xFFFF] = flight.entry[e+1] & 0xFF;
    }
  }
  // ★ `$BCCF`: the screen cleared, the start, Wally at `$58B8`, the panel
  // and the first room. The panel under an empty area is the first frame;
  // the four steps of the wipe follow, a tick each
  var shown = function() { state.pending.push(picture(true)); };
  logic.onBuilt = shown;
  logic.onWipeStep = shown;
  // ? the register R of the original's chance: the game's own generator.
  // A tool's game has the bytes the original drew first (`test.random`)
  // — and a test flight those of its recording
  var fed = (flight ? flight.random : (initData.test || {}).random || []).slice();
  logic.onRandom = function() {
    return fed.length > 0 ? fed.shift() & 0xFF : randomByte();
  };
  // ★ the delays of the sequence of the end are its pictures; the delay of
  // a room with nothing to draw is the tick's
  logic.onDelay = function(turns) {
    if (logic.ending) {
      state.pending.push(picture(true, state.finishedMs[turns] || state.blockingMs));
    }
  };
  var placed = function() {
    if (room !== false) {
      // ? `?devRoom=`: the room the game starts in
      memory[ROOM] = room;
    }
    // ? `?devPoke=`: bytes of the original's data
    pokes.forEach(function(pair) { memory[pair[0] & 0xFFFF] = pair[1] & 0xFF; });
    if (initData.immortal && !flight) {
      // ? `?devImmortal=1`: ★ the original's hidden option (`$BC0D`: D, P and
      // SYMBOL SHIFT while a life is being lost) — the lives are not taken
      memory[IMMORTAL] = 0x01;
    }
  };
  try {
    logic.gameBCCF(placed);
  } catch (error) {
    // ★ a room's routine may end the game while the first room is built
    if (error !== GameLogic.EXIT) {
      throw error;
    }
  }
  if (logic.ended) {
    state.ended = logic.ended;
    var last = picture(true, state.endMs);
    last.ending = logic.ended;
    state.pending.push(last);
  }
  // a room built later: the screen before its wipe is already shown
  logic.onBuilt = null;
  logic.onShow = shown;
} // newGame

onmessage = function(event) {
  var message = event.data;
  switch (message.id) {

    case 'init':
      reset();
      var initData = message.initData || {};
      state.session = message.session === undefined ? null : message.session;
      state.headless = !!initData.headless;
      try {
        newGame(initData);
      } catch (error) {
        postMessage({id: 'error', session: state.session, message: 'gameWorker: '+error.message});
        return;
      }
      state.running = true;
      // the frame of the start: pass 0
      post();
      schedule();
      break;

    case 'controls':
      if (!state.running) {
        break;
      }
      var pressed = false;
      CONTROLS.forEach(function(key) {
        if (key in message) {
          var value = !!message[key];
          if (value && !state.controls[key]) {
            state.pressed[key] = true;
            pressed = true;
          }
          state.controls[key] = value;
        }
      });
      // ★ the original waits for a key on its screen of the end
      if (pressed && state.ending && state.pending.length === 0 && !state.headless
          && Date.now()-state.endTime >= END_MIN_MS) {
        finish();
      }
      break;

    case 'music':
      // ? the switch of the tune: the next pass presses the original's key 5
      state.music = message.on !== false;
      break;

    case 'anyKey':
      // ? a key the game has no control for — Enter, a click, a touch, a
      // button of the gamepad — on the screen of the end
      if (state.running && state.ending && state.pending.length === 0 && !state.headless
          && Date.now()-state.endTime >= END_MIN_MS) {
        finish();
      }
      break;

    case 'pause':
      if (state.running && !state.paused) {
        state.paused = true;
        clearTimeout(timer);
        timer = 0;
      }
      break;

    case 'continue':
      if (state.running && state.paused) {
        state.paused = false;
        // the time of the pause is not the timer's lateness
        state.lastTime = false;
        schedule();
      }
      break;

    case 'tick':
      if (state.running && state.headless) {
        pass();
      }
      break;

    case 'reset':
      reset();
      break;
  }
}; // onmessage

reset();
