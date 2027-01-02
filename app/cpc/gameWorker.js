
// classic worker script (importScripts): no import, no export — R-001
// begin code

/**
 * The game worker of the CPC version: keeps the game and ticks
 * (WORKER-PROTOCOL.md). A classic script — no `import`, no `export`; the
 * tools load it the same way the browser does (tools/cpc/runworker.mjs).
 *
 * ★ **CPC-M4: the whole game.** The worker has the original's memory —
 * 64 KB of noughts with the segments of `data/cpc/rooms.json`,
 * `sprites.json`, `panel.json` and `game.json` in it — and over it the
 * original's main loop `$3087` with the rooms' own routines (gameRules.js
 * over gameLogic.js over roomRenderer.js): a tick is a pass. Wally walks,
 * jumps, climbs and swims, the scripts of the rooms take him from room to
 * room, the pockets take the objects and put them down, the bow shoots,
 * the animals and the devices of the rooms take his lives. The frame
 * carries **the 16 KB of the machine's video memory** at the end of the
 * pass, with the mode, the pens, the border and the shape of the picture
 * of the tape's loader.
 *
 * ★ **A blocking sequence** of the original — the loss of a life `$3421`,
 * 95 pictures in one pass of the main loop — is shown a picture a tick;
 * the controls wait. ★ The original's pictures of it come about as fast
 * as its passes (77 ms, tools/cpc/tracephysics.py); ? such a tick is
 * `blockingMs` long.
 *
 * ★ **The ends** are the original's: the last life lost — the screen
 * `DEAD-E-POOS!` (`$3035`) — and the game finished — `CONGRATULATIONS!`
 * 81 times in the next of the pens and a sprite carried across the screen
 * (`$32F2`), 123 pictures in the original's times (`finishedMs`). Both end
 * with `YOU SOLVED nn%` and the original waits for a key there; ? the
 * worker shows that screen for `endMs` or until a control is pressed,
 * then says `gameOver`.
 *
 * ★ **The chance**: the original's only one is the register R in `$4F71`,
 * read by the rooms' routines. ? The worker has a seeded generator of its
 * own in its place (`seed`), never the browser's unseeded one. A tool's game
 * has the bytes the original drew first (`test.random`).
 *
 * **CPC-M6: the sound.** ★ The original's sound is writes straight into
 * the registers of the machine's chip, the AY-3-8912 (`$0148`), and the
 * chip plays on by itself: the sounds of the game `$30D7` are three to
 * seven writes a pass and take no time. Every frame carries the writes
 * made since the last picture (`ay`: `t, register, value` — the time in
 * microseconds of the machine from the frame's sound start, held write by
 * write against the original by tools/cpc/matchsound.mjs), how long the
 * original spends in its sound routines (`ayT`) and where on the game's
 * clock the frame starts (`clock`, in ms): the model hands them to
 * svision's AY, which keeps the spacing of the writes whatever the timer
 * does.
 *
 * ★ Two sounds hold the original's loop: the jingle of a puzzle solved
 * (`$61F5`, 638.6 ms) and the noise of the device of room 16 (`$61AB`,
 * 421.6 ms) are loops of their own with delays between the writes. ? **A
 * picture whose sound is longer than its tick stays until the sound ends**
 * (`holdMs`), as in the ZX version; the sounds of the next pass would
 * otherwise be written into the middle of it.
 *
 * ★ The original's main loop waits for nothing and a pass takes 77.8 to
 * 82.7 ms. ? The worker ticks every `passMs` (80 ms) by a recursive
 * `setTimeout`, **one pass a call of the timer and nothing caught up**
 * (R-046): a late timer makes the game slower, never faster.
 *
 */

// `stow` is the remake's own (GameLogic.stowPockets): the touch screen's stick down
var CONTROLS = ['left', 'right', 'jump', 'action', 'pick1', 'pick2', 'stow'];
/** the data files the memory is filled with (db/appData.php) */
var DATA_FILES = ['cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game', 'cpc/sound'];
// ★ 31 rooms (the tables `$47F1`, `$5AB6`, `$5AF4`)
var ROOMS = 31;
// ? a proposal (★ the original's pass: 77.8-82.7 ms)
// ? the sound routines of the original the model has a prepared sound for
var SOUND_NAMES = {0x61F5: 'jingle', 0x61AB: 'noise'};
var PASS_MS = 80;
// ? a tick of a blocking sequence (★ the original: 77 ms between the
// pictures of the loss of a life)
var BLOCKING_MS = 80;
// the water of room 23 going out
var WATER = 0x2E8C;
// ? how long the original's screen of the end stays (★ the original waits
// for a key), and from when a press ends it
var END_MS = 6000;
var END_MIN_MS = 1000;
// ★ the two delays of the sequence of the end `$32F2` (the turns of the
// loop `$32D7`) and the time from one picture of theirs to the next:
// `CONGRATULATIONS!` printed again 87.8 ms apart, the sprite a step every
// 39.9 ms (tools/cpc/tracerules.py, the record `finished`)
var FINISHED_MS = {0x05DC: 88, 0x0DAC: 40};
/** ★ the room `($0062)`, Wally's point and line, the lives, the two pockets */
var ROOM = 0x0062, WALLY = 0x0040, LIVES = 0x2E7A, POCKET_1 = 0x2E7B, POCKET_2 = 0x2E7C;
/** ★ the parts of the game solved, the hidden option: the lives are not taken */
var SOLVED = 0x003B, IMMORTAL = 0x008B;
// the table of the running texts, the blanks that roll a text out (they are
// in its length) and the big font: the code times eight from there
var TEXTS = 0x4945, TEXT_BLANKS = 15, BIG_FONT = 0x6DFA;
/** the keys of a pass of a test flight (tools/cpc/mkflight.mjs) */
var FLIGHT_KEYS = {L: 'left', R: 'right', J: 'jump', U: 'action', 1: 'pick1', 2: 'pick2'};

var query = (typeof self !== 'undefined' && self.location) ? self.location.search : '';
if (typeof importScripts === 'function') {
  importScripts('roomRenderer.js'+query);
  importScripts('gameLogic.js'+query);
  importScripts('gameRules.js'+query);
}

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
  state = {session: null, running: false, paused: false, headless: false,
           passMs: PASS_MS, blockingMs: BLOCKING_MS, endMs: END_MS, finishedMs: FINISHED_MS,
           // the frame being shown is the screen of the end ('gameOver' or
           // 'solved'), and when it was posted (Date.now())
           ending: false, endTime: 0,
           // the state of the generator, 32 bits, never nought
           random: 1,
           // how long the frame being shown stays, ms
           shownMs: PASS_MS,
           pass: 0, seed: 1, display: null, logic: null, rooms: 0,
           // the pictures of a blocking sequence that wait to be shown, a
           // tick each: {video, blocking, ms, ending, ay, ayT}
           pending: [],
           // ★ the writes into the sound chip since the last picture and the
           // time of the sound routines: {t: µs, writes: [t, register,
           // value, …]} (GameLogic.ay)
           ay: {t: 0, writes: []},
           // ? the prepared sounds called since the last picture, and
           // where in `ay.writes` their writes are: from, to, …
           sounds: [], scripted: [], writes: false,
           // where on the game's clock the frame being shown starts, ms: the
           // sum of the times the frames before it stayed
           clock: 0,
           // when the last tick came (Date.now()), false before the first one
           lastTime: false,
           // 'gameOver' or 'solved' when the original left its main loop for an end
           ended: false,
           // the test flight (newGame): {keys: the keys of every pass, at:
           // the passes played, speed}, or null
           flight: null,
           // whether the frame being posted is a step of a blocking sequence
           blocking: false,
           controls: newControls(),
           // a press that also came up before the pass read the controls is
           // kept for that pass
           pressed: newControls()};
} // reset

/**
 * The game's own seeded generator in the place of the register R: a
 * xorshift of 32 bits.
 * @returns {number} A byte, 0-127 (★ the register R counts in its low
 *          seven bits; its bit 7 stays as the program left it — nought).
 */
function randomByte() {
  var x = state.random;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  x >>>= 0;
  state.random = x;
  return (x >>> 8) & 0x7F;
} // randomByte

/**
 * The picture on the screen right now.
 * @param {boolean} blocking - A picture inside a blocking sequence.
 * @param {number} [ms] - How long it stays; a tick of its kind otherwise.
 * @returns {Object} {video, blocking, ms, ending, ay, ayT}: a copy of the
 *          video memory, the writes into the sound chip since the last
 *          picture and the time of their sound routines.
 */
function picture(blocking, ms) {
  var ay = state.ay;
  // ? the writes of the prepared sounds (the jingle, the noise) are not
  // the stream's: the model starts those sounds by their names. The
  // tools' game keeps every write (`writes` of `init`)
  var writes = ay.writes;
  var scripted = state.scripted;
  if (scripted.length % 2) {
    scripted.push(writes.length);
  }
  if (!state.writes && scripted.length > 0) {
    writes = [];
    for (var i = 0, range = 0; i < ay.writes.length; i += 3) {
      while (range < scripted.length && i >= scripted[range+1]) {
        range += 2;
      }
      if (!(range < scripted.length && i >= scripted[range])) {
        writes.push(ay.writes[i], ay.writes[i+1], ay.writes[i+2]);
      }
    }
  }
  var shown = {video: state.logic.screen(), blocking: blocking,
               ms: ms === undefined ? (blocking ? state.blockingMs : state.passMs) : ms,
               ending: false, text: textShown(), ay: writes, ayT: ay.t, sounds: state.sounds};
  state.sounds = [];
  state.scripted = [];
  ay.writes = [];
  ay.t = 0;
  return shown;
} // picture

/**
 * ? The running text a room's routine has asked for since the last
 * picture, for the display that runs it by itself: the
 * table `$4945` — the length, 15 blanks of its end included, and the
 * characters — and the eight bytes of the big font `$6DFA` of each character.
 * @returns {Object|null|boolean} {id, glyphs}; null when no text was asked
 *          for; false when the picture is not the game's (the end).
 */
function textShown() {
  var logic = state.logic, memory = logic.memory;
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
  var glyphs = [];
  for (var i = 0; i < memory[text]-TEXT_BLANKS; i++) {
    var code = memory[(text+1+i) & 0xFFFF];
    var from = BIG_FONT+code*8;
    for (var line = 0; line < 8; line++) {
      // ★ a blank is not printed, whatever the font has at its place
      glyphs.push(code === 0x20 ? 0x00 : memory[(from+line) & 0xFFFF]);
    }
  }
  return glyphs.length > 0 ? {id: asked, glyphs: glyphs} : null;
} // textShown

/**
 * The sound of a picture that gives way to the next one goes before the
 * next one's.
 * @param {Object} shown - The picture that stays.
 * @param {Object} [before] - The picture it replaces.
 * @returns {Object} `shown`.
 */
function soundBefore(shown, before) {
  if (before && before.ay.length > 0) {
    for (var i = 0; i < shown.ay.length; i += 3) {
      before.ay.push(shown.ay[i]+before.ayT, shown.ay[i+1], shown.ay[i+2]);
    }
    shown.ay = before.ay;
  } else if (before) {
    for (var k = 0; k < shown.ay.length; k += 3) {
      shown.ay[k] += before.ayT;
    }
  }
  if (before) {
    shown.ayT += before.ayT;
    shown.sounds = before.sounds.concat(shown.sounds);
    // ? and so does the running text it was asked for
    if (shown.text === null) {
      shown.text = before.text;
    }
  }
  return shown;
} // soundBefore

function newGame(initData) {
  ['passMs', 'blockingMs', 'endMs'].forEach(function(name) {
    if (initData[name] !== undefined) {
      if (!(initData[name] > 0)) {
        throw new Error(name+' is not a time');
      }
      state[name] = initData[name];
    }
  });
  if (initData.finishedMs !== undefined) {
    // {turns of the loop `$32D7`: ms} for the two delays of the end
    Object.keys(FINISHED_MS).forEach(function(turns) {
      if (!(initData.finishedMs[turns] > 0)) {
        throw new Error('finishedMs is not the times of the two delays');
      }
    });
    state.finishedMs = initData.finishedMs;
  }
  state.shownMs = state.passMs;
  state.seed = (initData.seed & 0xFFFF) || 1;
  // the seed spread over the 32 bits of the generator's state
  state.random = (Math.imul(state.seed+1, 0x9E3779B1) >>> 0) || 1;
  var data = initData.data || {};
  // ★ the mode, the pens, the border and the shape of the picture are the
  // tape loader's (data/cpc/screen.json `title`); the program never sets them
  var screen = data['cpc/screen'];
  if (!screen || !screen.title || !screen.title.inks) {
    throw new Error('the data cpc/screen are missing');
  }
  DATA_FILES.forEach(function(name) {
    if (!data[name] || !data[name].segments) {
      throw new Error('the data '+name+' are missing');
    }
  });
  var title = screen.title;
  state.display = {mode: title.mode, inks: title.inks.slice(), border: title.border, crtc: title.crtc};
  state.rooms = ROOMS;
  // the test flight (testFlightPage.php, tools/cpc/mkflight.mjs), or null:
  // a game from the original's start, so nothing of the developer's applies
  var flight = initData.flight || null;
  var room = flight || initData.room === undefined || initData.room === null ? null : Number(initData.room);
  if (room !== null && !(room >= 0 && room < state.rooms && room === Math.floor(room))) {
    throw new Error('the room is not 0-'+(state.rooms-1));
  }
  var pokes = flight ? [] : initData.pokes || [];
  if (flight) {
    // the runs `[count, keys, …]` spread into the keys of every pass
    var keys = [];
    for (var run = 0; run < flight.keys.length; run += 2) {
      for (var n = flight.keys[run]; n > 0; n--) {
        keys.push(flight.keys[run+1]);
      }
    }
    state.flight = {keys: keys, at: 0, speed: Math.max(1, flight.speed || 1)};
  }

  var logic = new GameRules(new Uint8Array(0x10000));
  DATA_FILES.forEach(function(name) { logic.loadFile(data[name]); });
  state.logic = logic;
  var memory = logic.memory;
  state.ay = {t: 0, writes: []};
  logic.ay = state.ay;
  state.writes = initData.writes === true;
  state.sounds = [];
  state.scripted = [];
  logic.onSound = function(address) {
    // a sound routine starts: the one before has made its writes
    if (state.scripted.length % 2) {
      state.scripted.push(state.ay.writes.length);
    }
    var name = SOUND_NAMES[address];
    if (name) {
      state.sounds.push(name);
      state.scripted.push(state.ay.writes.length);
    }
  };
  // ? the register R of the original's chance: the game's own generator.
  // A tool's game has the bytes the original drew first (`test.random`)
  // — and a test flight those of its record
  var fed = (flight ? flight.random : (initData.test || {}).random || []).slice();
  logic.onRandom = function() {
    return fed.length > 0 ? fed.shift() & 0xFF : randomByte();
  };
  // ★ the delays of the sequence of the end are its pictures
  logic.onWait = function(turns) {
    state.pending.push(picture(true, state.finishedMs[turns] || state.blockingMs));
  };
  // ★ the start of the game `$3344` and the top of the main loop `$307D`
  logic.game3344(function() {
    if (room !== null) {
      // ? `?devRoom=`: the room the game starts in
      memory[ROOM] = room;
      // ★ the water of room 23 (`$2E8C`) is cleared only by entering a
      // room (`$44BF`), which a game started in a room never does; the
      // cassette has `$FF` there, and with it the original writes all
      // over its memory (`$2EEF`, `$31BD`)
      memory[WATER] = 0x00;
    }
    // ? `?devPoke=`: bytes of the original's data
    pokes.forEach(function(pair) { memory[pair[0] & 0xFFFF] = pair[1] & 0xFF; });
    if (initData.immortal && !flight) {
      // ? `?devImmortal=1`: ★ the original's hidden option (`$32B5`: K, A,
      // T and H while a life is being lost) — the lives are not taken
      memory[IMMORTAL] = 0x01;
    }
  });
  logic.top307D();
  // every picture the original puts on the screen inside a pass
  logic.onShow = function() { state.pending.push(picture(true)); };
  state.pass = 0;
} // newGame

/**
 * The controls as a pass reads them: what is held, and what was pressed
 * since the last pass.
 */
function readControls() {
  var result = GameLogic.newControls();
  CONTROLS.forEach(function(key) {
    result[key] = state.controls[key] || state.pressed[key];
    state.pressed[key] = false;
  });
  return result;
} // readControls

/**
 * ★ `$2E9F`: the percentage the original prints at its end — three for
 * every part solved, and four more from `$50` on.
 */
function percent() {
  var a = (state.logic.memory[SOLVED]*3) & 0xFF;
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
  state.shownMs = Math.max(shown.ms, shown.ayT/1000);
  if (state.flight && state.flight.speed > 1 && !shown.ending) {
    // a test flight that goes faster: its sounds play (operator,
    // 2026-12-25), but no sound holds its picture — the frame's sound ends
    // with its last write (the prepared ones play by themselves), so the
    // game's clock keeps the real time
    shown.ayT = shown.ay.length >= 3 ? shown.ay[shown.ay.length-3] : 0;
    state.shownMs = shown.ms/state.flight.speed;
  }
  state.ending = shown.ending;
  if (shown.ending) {
    state.endTime = Date.now();
  }
  var display = state.display, memory = state.logic.memory;
  var message = {id: 'frame', session: state.session, pass: state.pass, room: memory[ROOM],
                 blocking: shown.blocking, ending: shown.ending,
                 video: shown.video, mode: display.mode, inks: display.inks,
                 // ? the running text a room's routine asks for (`$4A3A`):
                 // {id, glyphs} — eight bytes of the big font a character;
                 // null when none is asked for, false when the picture is
                 // not the game's. The display runs it by itself
                 // (GameModel.runText)
                 text: shown.text,
                 border: display.border, crtc: display.crtc,
                 x: memory[WALLY], y: memory[WALLY+1], lives: memory[LIVES],
                 solved: memory[SOLVED],
                 // the percentage the game stands at (EXIT GAME of the
                 // pause stores it)
                 percent: percent(),
                 pockets: [memory[POCKET_1], memory[POCKET_2]],
                 // the passes of the test flight played so far, or null
                 flight: state.flight ? state.flight.at : null,
                 // where on the game's clock the frame starts, in ms
                 clock: state.clock,
                 // ★ CPC-M6: the writes into the sound chip, `[t, register,
                 // value, …]` in µs from the frame's start, how long the
                 // original's sound routines take together, and how long
                 // the frame stays (a tick, or its sound when that is longer)
                 ay: shown.ay,
                 // ? the prepared sounds the model is to start with this
                 // frame (`jingle`, `noise`): their writes are not in `ay`
                 sounds: shown.sounds,
                 ayT: shown.ayT,
                 holdMs: state.shownMs};
  postMessage(message, [message.video.buffer]);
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
 * One tick: a pass of the original's main loop `$3087`. A picture of a
 * blocking sequence that waits is shown and nothing else happens.
 *
 * ★ The pass puts its picture on the screen with `$6DC7`; the top of the
 * loop after it may still change the screen (`$31BD`, the rising water),
 * so the frame is the video memory at the end of the pass. Every picture
 * before the last one — the pictures of the loss of a life, of the end — is
 * a frame of its own and waits its tick.
 */
function pass() {
  if (state.ended && state.pending.length === 0) {
    finish();
    return;
  }
  state.pass++;
  // a picture stays for its own time: its tick, or its sound
  state.clock += state.shownMs;
  if (state.pending.length > 0) {
    // ★ the sequence does not let the controls act: a press that came and
    // went meanwhile is lost
    state.pressed = newControls();
    post();
    return;
  }
  var logic = state.logic;
  var controls = readControls();
  var flight = state.flight;
  if (flight && flight.at < flight.keys.length) {
    // ★ the test flight: the keys of this pass of the game played to its
    // end on the original (tools/cpc/mkfullgame.py)
    var held = flight.keys[flight.at++];
    Object.keys(FLIGHT_KEYS).forEach(function(key) {
      controls[FLIGHT_KEYS[key]] = held.indexOf(key) >= 0;
    });
  }
  logic.controls = controls;
  logic.pass3087();
  if (logic.ended === 'menu') {
    // ★ back to the title: the last picture stays its tick
    state.ended = logic.ended;
    if (state.pending.length === 0) {
      state.pending.push(picture(true));
    }
  } else if (logic.ended) {
    // ★ the original has left its main loop: the screen it waits for a key
    // on is the last frame
    state.ended = logic.ended;
    var end = picture(true, state.endMs);
    end.ending = logic.ended;
    state.pending.push(end);
  } else {
    // the last picture gives way to the screen as the pass leaves it
    var before = state.pending.pop();
    state.pending.push(soundBefore(picture(false), before));
  }
  post();
} // pass

function schedule() {
  if (state.headless || !state.running || state.paused) {
    return;
  }
  // one pass a call of the timer, nothing caught up (R-046): a late timer
  // makes the pass longer and the game's clock goes on by as much
  var length = state.shownMs;
  timer = setTimeout(function() {
    timer = 0;
    if (!state.running || state.paused) {
      return;
    }
    var now = Date.now();
    if (state.lastTime !== false) {
      state.clock += Math.max(0, now-state.lastTime-length);
    }
    state.lastTime = now;
    pass();
    schedule();
  }, length);
} // schedule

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
        // the pause is not a late timer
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
