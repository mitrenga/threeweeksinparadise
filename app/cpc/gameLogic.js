// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) loaded before it
// begin code

/**
 * The original's game (the Amstrad CPC version) over the original's
 * memory: the main loop `$3087` — Wally, the scripts of the rooms, the
 * pockets, the arrow, the loss of a life.
 *
 * **The style is the original's code over its memory, its buffer and the
 * video memory included** (? a proposal, ZADANI chap. 12). Every method is
 * one routine of the original, named by its address; the variables are the
 * original's bytes at the original's addresses.
 *
 * **CPC-M3: the main loop without the rooms' own routines.** A pass is the
 * 26 calls of `$3087` in the original's order and the top of the loop
 * `$307D` that follows them:
 *
 * | `$31A5` | the dark room 21 built again once the light is there |
 * | `$3285` | the queue of the prints, on the screen and into the buffer |
 * | `$0174` | the keyboard: the ten rows of the matrix into `$016A` |
 * | `$3421` | the loss of a life: the stars, the ghost, a skull less |
 * | `$3562` | the script of the room: 4 conditions, 19 actions |
 * | `$3791` | the pockets: an object taken, put down, exchanged |
 * | `$58F7` | the objects lying behind Wally |
 * | `$55C2` | the wanderer going through his rooms |
 * | `$4468` | the room's routine before Wally — CPC-M4, empty here |
 * | `$5628` | the arrow of the bow |
 * | `$3A27` | Wally: the floor under him, walking, a jump, a fall |
 * | `$4CBA` | climbing and swimming |
 * | `$335A` | Wally sinking |
 * | `$58CE` | Wally drawn |
 * | `$58FE` | the objects lying in front of him |
 * | `$4478` | the room's routine after Wally — CPC-M4, empty here |
 * | `$351C` | CTRL, SHIFT and ESC: back to the title |
 * | `$39D8` | the eyes of the figure in the panel |
 * | `$4A65`, `$4924` | the running text and its row moving |
 * | `$2EC9` | the sound of the steps asked for |
 * | `$30D7` | the four timers of the sounds: the writes into the AY |
 * | `$4AB6` | the carried objects in the panel |
 * | `$3510` | ESC, the pause — the remake's own pause panel instead |
 * | `$6DC7` | the prints into the buffer, the dirty rectangles onto the screen |
 * | `$3211` | the delay — the worker's tick instead |
 * | `$307D` | the sprites out of the buffer again, the rising water |
 *
 * ★ The order differs from the ZX version's (the pockets come before the
 * sprites, the keyboard is a step of its own) and there is nothing here of
 * what the CPC does not have: the attributes, Wally's colour, the tune in
 * the game and its key.
 *
 * ★ The rooms' own routines (the tables `$5AF4` and `$5AB6`: the animals,
 * the devices, the ropes and the water) are CPC-M4:
 * {@link RoomRenderer#routines} is where they come, and what is not there
 * is not called — which is the original with both tables pointing at the
 * empty routine `$47E7`, what tools/cpc/matchphysics.mjs measures. They
 * are also what in the whole game takes a life (`$005B`), lets Wally climb
 * (`$006B`) and starts the running text (`$005A`).
 *
 * What the original does with the machine is handed out:
 *
 * - **the controls** — `controls` in the place of the keys pressed:
 *   {@link GameLogic#keyboard0174} puts them into the matrix `$016A` as
 *   the keys of the original (P, O, the space bar, A, 1, 2) and the
 *   routines read the matrix as the original does, the joystick's row
 *   included (nothing is ever held there). `quit` is CTRL, SHIFT and ESC,
 *   `cheat` is ★ K, A, T and H held while a life is being lost (`$32B5`):
 *   the losing of lives turned off
 * - **time** — `onShow()` is called when `$6DC7` has put a picture on the
 *   screen; a blocking sequence (the loss of a life) calls it many times
 *   in one pass. `onDelay(count)` is the delay loop `$6233` between the
 *   steps of the jingle
 * - **sound** — `onAY(register, value)` is every write into the sound
 *   chip (`$0148`), in the original's order. ★ The puzzle solved plays a
 *   jingle with a loop of its own (`$61F5`): the title's player `$01BC` /
 *   `$01F4` over three short voices. ★ CPC-M6: with `ay` there (`{t,
 *   writes}`) every write is added to it with **its time in microseconds
 *   of the machine** (`t, register, value`) and `ay.t` goes on by what the
 *   original spends in its sound routines — `$30D7`, `$2FAE`, `$61F5` and
 *   `$61AB`, each told to `onSound(address)` as it starts. The time of a
 *   write is the start of the `OUT` that puts the value into the chip
 *   (`$0163`). The time outside those routines is not counted: the chip
 *   plays on by itself and a tick is the worker's
 * - **the ends** — `ended` is 'gameOver' (`$3035`, the last life) or
 *   'menu' (`$305A`); the pass stops where the original jumps away
 *
 * tools/cpc/matchphysics.mjs holds every pass against the original run in
 * a simulator: every byte of the 64 KB, and the pictures and the writes
 * into the chip in their order.
 */
class GameLogic extends RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    this.controls = GameLogic.newControls();
    this.onAY = null;
    this.onDelay = null;
    this.onSound = null;
    // ★ CPC-M6: {t, writes} — the time of the sound routines so far, in
    // microseconds, and their writes into the chip `[t, register, value, …]`
    this.ay = null;
    // false, 'gameOver' or 'menu'
    this.ended = false;
    // ? the running text a room's routine has asked for (`$4A3A`, one
    // running or none) since the worker last looked, or null: the display
    // runs the text by itself (gameWorker.js)
    this.textAsked = null;
  } // constructor

  static newControls() {
    return {left: false, right: false, jump: false, action: false, pick1: false, pick2: false, stow: false,
            quit: false, cheat: false};
  } // newControls

  /** the original jumps out of the main loop */
  exit(reason) {
    this.ended = reason;
    throw GameLogic.EXIT;
  } // exit

  // ------------------------------------------------------------ the machine

  /**
   * ★ `$0148`: the value C into the register A of the sound chip. ★ The
   * routine takes 60 µs and the chip gets the value 43 µs into it.
   */
  ay0148(a, c) {
    if (this.onAY) {
      this.onAY(a & 0xFF, c & 0xFF);
    }
    var ay = this.ay;
    if (ay) {
      ay.writes.push(ay.t+43, a & 0xFF, c & 0xFF);
      ay.t += 60;
    }
  } // ay0148

  /**
   * The original's time spent in a sound routine outside `$0148`.
   * @param {number} us - Microseconds of the machine.
   */
  us(us) {
    if (this.ay) {
      this.ay.t += us;
    }
  } // us

  /** a sound routine of the original starts: the hook `onSound(address)` */
  sound(address) {
    if (this.onSound) {
      this.onSound(address);
    }
  } // sound

  /**
   * ★ `$6233`: the delay loop — HL turns of 7 µs. The turns are told to
   * `onDelay`.
   * @param {number} count - The turns.
   */
  delay6233(count) {
    if (this.onDelay) {
      this.onDelay(count);
    }
    this.us(7*count+2);
  } // delay6233

  /**
   * ★ `$0174`: the keyboard — the ten rows of the matrix into `$016A`, a
   * key held is a nought bit. Here the rows are put together out of
   * {@link GameLogic#controls}: P right, O left, the space bar the jump, A
   * the action, 1 and 2 the pockets.
   */
  keyboard0174() {
    var memory = this.memory, controls = this.controls;
    var rows = [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF];
    if (controls.right) {
      rows[3] &= 0xF7;
    }
    if (controls.left) {
      rows[4] &= 0xFB;
    }
    if (controls.jump) {
      rows[5] &= 0x7F;
    }
    if (controls.action) {
      rows[8] &= 0xDF;
    }
    if (controls.pick1) {
      rows[8] &= 0xFE;
    }
    if (controls.pick2) {
      rows[8] &= 0xFD;
    }
    if (controls.cheat) {
      // K, A, T, H
      rows[4] &= 0xDF;
      rows[8] &= 0xDF;
      rows[6] &= 0xF7;
      rows[5] &= 0xEF;
    }
    if (controls.quit) {
      // CTRL, SHIFT, ESC
      rows[2] &= 0x5F;
      rows[8] &= 0xFB;
    }
    for (var row = 0; row < 10; row++) {
      memory[0x016A+row] = rows[row];
    }
  } // keyboard0174

  /** ★ `$2FAE`: the sound chip silenced. */
  silence2FAE() {
    this.sound(0x2FAE);
    this.us(9);
    this.ay0148(0x07, 0xB8);
    this.us(8);
    this.ay0148(0x08, 0x00);
    this.us(6);
    this.ay0148(0x09, 0x00);
    this.us(4);
    this.ay0148(0x0A, 0x00);
  } // silence2FAE

  /** ★ `$5ED3`: the screen cleared — and the chip silenced first. */
  clear5ED3() {
    this.silence2FAE();
    super.clear5ED3();
  } // clear5ED3

  // ------------------------------------------------------------- the start

  /**
   * ★ `$3344`: a new game — the screen cleared, the start `$3BF0`, Wally
   * at `$58B8`, the panel and the first room.
   * @param {Function} [placed] - Called when Wally is placed, before the
   *        panel and the room: the place a tool or a developer's parameter
   *        starts the game at.
   */
  game3344(placed) {
    this.ended = false;
    this.clear5ED3();
    this.memory[0x6DAA] = 0;
    this.start3BF0();
    this.setWord(0x0040, 0x58B8);
    if (placed) {
      placed();
    }
    this.panel393A();
    this.room4B3B();
  } // game3344

  // -------------------------------------------------------------- the pass

  /**
   * ★ `$3087`: one pass of the main loop and the top of the loop `$307D`
   * after it. It stops early where the original leaves the loop
   * ({@link GameLogic#ended}).
   */
  pass3087() {
    try {
      this.dark31A5();
      this.flush3285();
      this.keyboard0174();
      this.life3421();
      this.script3562();
      this.pockets3791();
      this.objects58F7();
      this.wanderer55C2();
      this.routine4468();
      this.arrow5628();
      this.wally3A27();
      this.climb4CBA();
      this.sink335A();
      this.wally58CE();
      this.objects58FE();
      this.routine4478();
      this.quit351C();
      this.eyes39D8();
      this.text4A65();
      this.scroll4924();
      this.steps2EC9();
      this.sound30D7();
      this.pockets4AB6(GameLogic.BLANK_PEN);
      // `$3510`, ESC: the pause is the remake's own
      this.pass6DC7();
      this.delay3211();
      this.top307D();
    } catch (error) {
      if (error !== GameLogic.EXIT) {
        throw error;
      }
    }
  } // pass3087

  /** ★ `$4468`: the room's routine before Wally (the table `$5AF4`). */
  routine4468() {
    this.routine(0x5AF4);
  } // routine4468

  /** ★ `$4478`: the room's routine after Wally (the table `$5AB6`). */
  routine4478() {
    this.routine(0x5AB6);
  } // routine4478

  routine(table) {
    var routine = this.routines[this.word(table+((this.memory[0x0062] << 1) & 0xFF))];
    if (routine) {
      routine.call(this);
    }
  } // routine

  /**
   * ★ `$31A5`: the room `$15` is dark while the object 0 lies where it lay
   * at the start; once it is somewhere else the room is built again, once
   * (`$0093`, cleared when a room is entered).
   */
  dark31A5() {
    var memory = this.memory;
    if (memory[0x0062] !== 0x15 || memory[0x0097] === 0x32 || memory[0x0093] !== 0) {
      return;
    }
    memory[0x0093] = 0xFF;
    this.room4B3B();
  } // dark31A5

  // ------------------------------------------------------------ the inputs

  /**
   * ★ `$4C02`: right — P or the joystick; not while Wally falls or is
   * pulled up, ★ and always in the state 5.
   */
  right4C02() {
    var memory = this.memory;
    var state = memory[0x0059];
    if (state === 0x05) {
      return 1;
    }
    if (state >= 0x02) {
      return 0;
    }
    return (memory[0x016D] & 0x08) === 0 || (memory[0x0173] & 0x08) === 0 ? 1 : 0;
  } // right4C02

  /** ★ `$4C20`: the action — any of the keys A to L. */
  action4C20() {
    var memory = this.memory;
    for (var row = 0x016E; row <= 0x0171; row++) {
      if (((memory[row] | 0xCF)+1) & 0xFF) {
        return 1;
      }
    }
    return ((memory[0x0172] | 0xDF)+1) & 0xFF ? 1 : 0;
  } // action4C20

  /** ★ `$4C4D`: the key 1, once a press (`$0050`). */
  pick4C4D() {
    return this.pick(0x01, 0x0050);
  } // pick4C4D

  /** ★ `$4C67`: the key 2, once a press (`$0052`). */
  pick4C67() {
    return this.pick(0x02, 0x0052);
  } // pick4C67

  pick(bit, held) {
    var memory = this.memory;
    if (memory[0x0172] & bit) {
      memory[held] = 0;
      return 0;
    }
    if (memory[held] !== 0) {
      return 0;
    }
    memory[held] = 1;
    return 1;
  } // pick

  /** ★ `$4C81`: left — O or the joystick; not while Wally falls or is pulled up. */
  left4C81() {
    var memory = this.memory;
    if (memory[0x0059] >= 0x02) {
      return 0;
    }
    return (memory[0x016E] & 0x04) === 0 || (memory[0x0173] & 0x04) === 0 ? 1 : 0;
  } // left4C81

  /** ★ `$4C9B`: the jump — the space bar or the joystick's button; not where it is forbidden (`$006C`) and not while climbing. */
  jump4C9B() {
    var memory = this.memory;
    if (memory[0x006C] !== 0 || memory[0x0059] !== 0) {
      return 0;
    }
    return (memory[0x016F] & 0x80) === 0 || (memory[0x0173] & 0x10) === 0 ? 1 : 0;
  } // jump4C9B

  /**
   * ★ `$32B5`: K (or A), T and H held while a life is being lost turn the
   * losing of lives off (`$008B`).
   */
  cheat32B5() {
    var memory = this.memory;
    if (memory[0x008B] !== 0) {
      return;
    }
    if ((memory[0x016E] & memory[0x0172] & 0x20) !== 0 || (memory[0x0170] & 0x08) !== 0 ||
        (memory[0x016F] & 0x10) !== 0) {
      return;
    }
    memory[0x008B] = 1;
  } // cheat32B5

  /** ★ `$351C`: ESC with CTRL and SHIFT — back to the title `$305A`. */
  quit351C() {
    var memory = this.memory;
    if ((memory[0x0172] & 0x04) !== 0 || (memory[0x016C] & 0x80) !== 0 || (memory[0x016C] & 0x20) !== 0) {
      return;
    }
    this.exit('menu');
  } // quit351C

  // ---------------------------------------------------------------- a life

  /**
   * ★ `$33D4`: is Wally on the floor of the room (the table `$33B3`)? If
   * not, he falls (the state 2).
   */
  floor33D4() {
    var memory = this.memory;
    memory[0x0059] = 0;
    if (memory[0x0041] !== memory[(0x33B3+memory[0x0062]) & 0xFFFF]) {
      memory[0x0059] = 0x02;
    }
  } // floor33D4

  /**
   * ★ `$3421`: the loss of a life (`$005B`) — Wally falls to the floor
   * first; then, in this one pass: he lies down (two pictures), the stars
   * go round above him (14 times three), he stands and his ghost blinks
   * above him (50 pictures), and a skull of the panel is crossed out
   * (`$39A4`). Every picture is a pass of its own kind (`$34DD`).
   */
  life3421() {
    var memory = this.memory;
    if (memory[0x005B] === 0) {
      return;
    }
    this.floor33D4();
    if (memory[0x0059] === 0x02) {
      return;
    }
    memory[0x0044] = 0;
    memory[0x004B] = 0x08;
    this.frame34DD();
    this.frame34D7(0x09);
    var count = 0x0E;
    do {
      memory[0x0056] = count;
      var star = 0x02;
      do {
        memory[0x0057] = star;
        this.erase6D09();
        this.setWord(0x58CC, 0x70EE);
        memory[0x0090] = (memory[0x0040]+0x04) & 0xFF;
        memory[0x0091] = (memory[0x0041]-0x0C) & 0xFF;
        this.sprite6021(memory[0x0057]);
        this.frame34DD();
        star = (memory[0x0057]-1) & 0xFF;
      } while (star !== 0xFF);
      count = (memory[0x0056]-1) & 0xFF;
    } while (count !== 0);
    this.frame34D7(0x00);
    for (var b = 0x32; b > 0; b--) {
      memory[0x004B] = memory[0x004B] !== 0 ? 0x00 : 0x0A;
      this.erase6D09();
      this.setWord(0x58CC, 0x70F4);
      memory[0x0090] = memory[0x0040];
      memory[0x0091] = (memory[0x0041]-0x20) & 0xFF;
      memory[0x0058] ^= 0x01;
      this.sprite603F(memory[0x0058]);
      this.frame34DD();
    }
    this.erase6D09();
    memory[0x0090] = memory[0x0040] >> 2;
    memory[0x0091] = (memory[0x0041]-0x20) & 0xFF;
    this.mark6F67();
    memory[0x004B] = 0;
    memory[0x005B] = 0;
    memory[0x003D] = 0;
    memory[0x0066] = 0;
    this.lives39A4();
  } // life3421

  /** ★ `$34D7`: Wally's phase A, the sprites out of the buffer and a picture `$34DD`. */
  frame34D7(a) {
    this.memory[0x004B] = a;
    this.erase6D09();
    this.frame34DD();
  } // frame34D7

  /**
   * ★ `$34DD`: a picture of the loss of a life — the main loop without
   * the script, the pockets and Wally's moving.
   */
  frame34DD() {
    this.keyboard0174();
    this.flush3285();
    this.objects58F7();
    this.wanderer55C2();
    this.routine4468();
    this.arrow5628();
    this.wally58CE();
    this.objects58FE();
    this.routine4478();
    this.quit351C();
    this.eyes39D8();
    this.text4A65();
    this.scroll4924();
    this.sound30D7();
    this.cheat32B5();
    this.delay3211();
    this.pass6DC7();
    // `$3510`, ESC: the pause is the remake's own
  } // frame34DD

  /**
   * ★ `$39A4`: a life less — the skull of the panel crossed out; with no
   * life left the game ends (`$3035`). Nothing with the hidden choice on
   * (`$008B`).
   */
  lives39A4() {
    var memory = this.memory;
    if (memory[0x008B] !== 0) {
      return;
    }
    var hl = (0x3993+((memory[0x2E7A] << 1) & 0xFF)) & 0xFFFF;
    this.print5F11(0x399B, memory[(hl+1) & 0xFFFF] >> 3, memory[hl] >> 3, 0x0F);
    var lives = (memory[0x2E7A]-1) & 0xFF;
    if (lives === 0xFF) {
      this.over3035();
    }
    memory[0x2E7A] = lives;
  } // lives39A4

  /**
   * ★ `$3035`: the end of the game — the original leaves its main loop
   * for the screen of the end (GameRules, CPC-M4).
   */
  over3035() {
    this.exit('gameOver');
  } // over3035

  // ------------------------------------------------------------ the scripts

  /**
   * ★ `$3562`: the script of the room `($0062)` — the same interpreter as
   * the ZX version's `$BEC5`. A rule is conditions (a byte under `$FA`,
   * the table `$3531`), `$FD`, actions (the table `$3539`), `$FE`; `$FB n`
   * and `$FA n` put in the template `$3C68` / `$3C72` with the parameter
   * n; `$FF` ends the script (or the template).
   */
  script3562() {
    var memory = this.memory;
    memory[0x3561] = 0;
    memory[0x007D] = this.action4C20();
    var hl = this.skip4B20(0x3C7C, memory[0x0062]);
    for (;;) {
      var a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (a === 0xFF) {
        if (memory[0x3561] === 0) {
          return;
        }
        memory[0x3561] = 0;
        hl = this.word(0x355F);
      } else if (a === 0xFD) {
        hl = this.actions35CB(hl);
      } else if (a === 0xFB || a === 0xFA) {
        var template = a === 0xFB ? 0x3C68 : 0x3C72;
        memory[template+5] = memory[hl];
        hl = (hl+1) & 0xFFFF;
        this.setWord(0x355F, hl);
        hl = template;
        memory[0x3561] = 1;
      } else {
        hl = this.condition(this.word(0x3531+((a << 1) & 0xFF)), hl);
      }
    }
  } // script3562

  /**
   * A condition of a rule. A condition that does not hold skips the rule
   * (`$35C3`: to the byte after the next `$FE`).
   * @returns {number} Where the script goes on.
   */
  condition(routine, hl) {
    var memory = this.memory;
    var x = memory[0x0040], y = memory[0x0041];
    var holds;
    switch (routine) {

      case 0x35E1:
        // near a point: 8 points to either side, 3 lines above to 2 below
        if (((memory[hl]-x-0x09) & 0xFF) < 0xEF) {
          holds = false;
          hl = (hl+2) & 0xFFFF;
        } else {
          holds = ((memory[(hl+1) & 0xFFFF]-y-0x03) & 0xFF) >= 0xFA;
          hl = (hl+2) & 0xFFFF;
        }
        break;

      case 0x35FE:
        // at a point; `$FC` is any
        var px = memory[hl], py = memory[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
        if (px !== 0xFC && ((px-x-0x02) & 0xFF) < 0xFC) {
          holds = false;
        } else {
          holds = py === 0xFC || ((py-y-0x02) & 0xFF) >= 0xFC;
        }
        break;

      case 0x3624:
        // an object carried
        holds = memory[hl] === memory[0x2E7B] || memory[hl] === memory[0x2E7C];
        hl = (hl+1) & 0xFFFF;
        break;

      case 0x363A:
        // a byte of the table of words equals
        holds = memory[this.word04EA(hl)] === memory[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
        break;

      default:
        throw new Error('a condition of a script at $'+routine.toString(16)+' is not converted');
    }
    if (!holds) {
      while (memory[hl] !== 0xFE) {
        hl = (hl+1) & 0xFFFF;
      }
      hl = (hl+1) & 0xFFFF;
    }
    return hl;
  } // condition

  /**
   * ★ `$35CB`: the actions of a rule up to `$FE`.
   * @returns {number} The byte after the `$FE`.
   */
  actions35CB(hl) {
    var memory = this.memory;
    for (;;) {
      var a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (a === 0xFE) {
        return hl;
      }
      var routine = this.word(0x3539+((a << 1) & 0xFF));
      switch (routine) {

        case 0x3890:
          hl = this.goto3890(hl);
          break;

        case 0x3654:
          // a byte of the table of words set
          memory[this.word04EA(hl)] = memory[(hl+1) & 0xFFFF];
          hl = (hl+2) & 0xFFFF;
          break;

        case 0x38B6:
          // another room without the picture cleared: the shaft
          memory[0x0061] = 1;
          this.show4BE6();
          hl = this.goto3890(hl);
          break;

        case 0x3647:
          memory[0x003D] = 0;
          memory[0x004B] = 0;
          memory[0x003C] = 0;
          break;

        case 0x369E:
          this.print36AA(0x0E0E, 0x0BEE);
          break;

        case 0x36DD:
          this.print36AA(0x090F, 0x101B);
          break;

        case 0x36E5:
          memory[0x0089] = 0x07;
          this.print36AA(0x0605, 0x0D66);
          break;

        case 0x375F:
          this.panel(0x374E, 0x1D, 0x03, 0x8DEC, 0x03);
          break;

        case 0x365D:
        case 0x3667:
          var de = this.word04EA(hl);
          hl = (hl+1) & 0xFFFF;
          memory[de] &= 0x7F;
          break;

        case 0x3693:
          // ★ the sound of the ZX version: `$60DE` is a plain RET here
          break;

        case 0x366E:
        case 0x36A7:
          break;

        case 0x3671:
          // an object out of the pocket for good
          var object = memory[hl];
          hl = (hl+1) & 0xFFFF;
          if (memory[0x2E7B] === object) {
            memory[0x2E7B] = 0xFF;
            memory[0x0076] = 1;
          } else if (memory[0x2E7C] === object) {
            memory[0x2E7C] = 0xFF;
            memory[0x0076] = 1;
          }
          break;

        case 0x36F2:
          this.print36AA(0x0C0F, 0x0C00);
          break;

        case 0x38CC:
          this.solved38D5();
          this.solved38D5();
          break;

        case 0x36FA:
          this.print36AA(0x0B00, 0x052D);
          break;

        case 0x3716:
          this.panel(0x3702, 0x1A, 0x02, 0x88D8, 0x05);
          this.print36AA(0x001A, 0x370F);
          break;

        default:
          // `$3635`, a call of a word of the table, is in no script
          throw new Error('an action of a script at $'+routine.toString(16)+' is not converted');
      }
    }
  } // actions35CB

  /**
   * ★ `$36AA`: a print put on the queue `$3238` — the stream DE at the
   * row B, the column C, ★ in the pen C. The parameters go through the
   * operands of `$36B8`.
   */
  print36AA(bc, de) {
    this.setWord(0x36BC, de);
    this.setWord(0x36B9, bc);
    this.queue326C(de, bc >> 8, bc & 0xFF, bc & 0xFF);
  } // print36AA

  /**
   * ★ `$375F`, `$3716`: a drawing in the panel — a stream at the row
   * `$11` and two sprites of the set `$7138`, one under the other,
   * straight on the screen.
   */
  panel(stream, column, pen, place, sprite) {
    var memory = this.memory;
    this.setVector(RoomRenderer.CHAR_SCREEN);
    this.print5F11(stream, 0x11, column, pen);
    this.setWord(0x58CC, 0x7138);
    this.setWord(0x0090, place);
    this.sprite63A7(sprite);
    memory[0x0091] = ((place >> 8)+0x10) & 0xFF;
    this.sprite63A7(sprite+1);
  } // panel

  /**
   * ★ `$3890`: into another room — the room, the point and the line
   * (`$FC` leaves it as it is), Wally turned to face into the room and
   * the room entered.
   */
  goto3890(hl) {
    var memory = this.memory;
    memory[0x0051] = memory[0x0062];
    memory[0x0062] = memory[hl];
    var x = memory[(hl+1) & 0xFFFF], y = memory[(hl+2) & 0xFFFF];
    if (x !== 0xFC) {
      memory[0x0040] = x;
    }
    if (y !== 0xFC) {
      memory[0x0041] = y;
    }
    this.turn4488();
    this.enter44BF();
    return (hl+3) & 0xFFFF;
  } // goto3890

  /**
   * ★ `$4488`: Wally faces into the room he enters — not in the shaft
   * (the rooms 8 to 12) and the rooms `$0E` and `$14`.
   */
  turn4488() {
    var memory = this.memory;
    memory[0x004B] = 0;
    var room = memory[0x0062];
    if ((room >= 0x08 && room < 0x0D) || room === 0x0E || room === 0x14) {
      return;
    }
    if (memory[0x003D] !== 0) {
      memory[0x0044] = memory[0x0045];
    }
    if (memory[0x0040] < 0x87) {
      if (memory[0x2E79] === 0) {
        this.mirror5880();
      }
    } else if (memory[0x2E79] !== 0) {
      this.mirror5880();
    }
  } // turn4488

  /**
   * ★ `$44BF`: a room entered — the room's variables cleared, the bounds
   * of Wally's walking back to the whole room, the room built (unless the
   * script moved Wally through the shaft, `$0061`).
   */
  enter44BF() {
    var memory = this.memory;
    memory[0x0093] = 0;
    memory[0x003F] = 0;
    memory[0x006F] = 0;
    memory[0x003C] = 0;
    memory[0x006C] = 0;
    memory[0x006A] = 0;
    memory[0x006E] = 0;
    memory[0x0071] = 0;
    memory[0x2E8C] = 0;
    memory[0x0094] = 0;
    this.setWord(0x2E86, 0xE404);
    if (memory[0x0061] === 0) {
      memory[0x0059] = 0;
      this.room4B3B();
    }
    memory[0x0061] = 0;
    memory[0x007A] = 0;
    this.setWord(0x5422, 0x6832);
    this.setWord(0x2E9C, 0x1CC0);
  } // enter44BF

  /**
   * ★ `$38D5`: a step of a puzzle solved — the count `$003B` one up, the
   * next line of the water into the panel's window, and every other time
   * the jingle.
   */
  solved38D5() {
    var memory = this.memory;
    memory[0x003B] = (memory[0x003B]+1) & 0xFF;
    var from = this.word(0x38C8), to = this.word(0x38CA);
    for (var i = 0; i < 0x10; i++) {
      memory[(to+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
    }
    this.setWord(0x38C8, from+0x10);
    this.setWord(0x38CA, this.down04D6(to));
    memory[0x3904] ^= 0x01;
    if (memory[0x3904] !== 0) {
      this.jingle61F5();
    }
  } // solved38D5

  // -------------------------------------------------------------- the tune

  /**
   * ★ `$61F5`: the jingle of a puzzle solved — the timers of the sounds
   * cleared, the title's player started over the three voices at `$0394`
   * and stepped, with a delay after every step, until a voice ends; then
   * the player's voices put back to the title's tune.
   */
  jingle61F5() {
    var memory = this.memory;
    this.sound(0x61F5);
    memory[0x0003] = 0;
    memory[0x0002] = 0;
    memory[0x0001] = 0;
    memory[0x0000] = 0;
    this.setWord(0x01D3, 0x0394);
    this.setWord(0x01D9, 0x0394);
    this.setWord(0x01DF, 0x0394);
    this.us(40);
    this.tune01BC();
    do {
      this.us(5);
      this.tune01F4();
      this.us(8);
      this.delay6233(0x1770);
      this.us(memory[0x01B5] === 0 ? 8 : 7);
    } while (memory[0x01B5] === 0);
    this.setWord(0x01D3, 0x03A3);
    this.setWord(0x01D9, 0x0479);
    this.setWord(0x01DF, 0x040C);
    this.us(27);
  } // jingle61F5

  /**
   * ★ `$01BC`: the player started — the three volumes down, the three
   * tones on, the voices at their beginnings (the operands `$01D3`,
   * `$01D9`, `$01DF`), a note due at once.
   */
  tune01BC() {
    var memory = this.memory;
    this.us(9);
    this.ay0148(0x08, 0x00);
    this.us(6);
    this.ay0148(0x09, 0x00);
    this.us(6);
    this.ay0148(0x0A, 0x00);
    this.us(9);
    this.ay0148(0x07, 0x38);
    this.us(46);
    this.setWord(0x01AC, this.word(0x01D3));
    this.setWord(0x01AE, this.word(0x01D9));
    this.setWord(0x01B0, this.word(0x01DF));
    memory[0x01B2] = 1;
    memory[0x01B3] = 1;
    memory[0x01B4] = 1;
    memory[0x01B5] = 0;
  } // tune01BC

  /**
   * ★ `$01F4`: a step of the player. Each of the three voices is pairs of
   * a length and a note (the periods of the notes from `$17` on are at
   * `$0332`); a new note starts at the voice's volume and the volume goes
   * down one every 2nd, 4th and 6th step. `$FF` in any voice ends the
   * tune (`$01B5`). ★ The third voice sets its volume through the
   * register `$0C`, not `$0A` — it stays where the fading left it.
   */
  tune01F4() {
    var memory = this.memory;
    var voices = GameLogic.VOICES;
    this.us(16);
    for (var i = 0; i < 3; i++) {
      var divider = 0x01B6+i;
      memory[divider] = (memory[divider]-1) & 0xFF;
      this.us(9);
      if (memory[divider] === 0) {
        memory[divider] = voices[i].every;
        this.us(3);
      }
    }
    for (i = 0; i < 3; i++) {
      var voice = voices[i];
      var left = 0x01B2+i, volume = 0x01B9+i;
      divider = 0x01B6+i;
      memory[left] = (memory[left]-1) & 0xFF;
      // ★ the first voice tests with JR, the other two with JP
      this.us(i === 0 ? (memory[left] === 0 ? 8 : 9) : 9);
      if (memory[left] === 0) {
        var hl = this.word(0x01AC+2*i);
        var a = memory[hl];
        this.us(i === 0 ? (a === 0xFF ? 11 : 12) : 12);
        if (a === 0xFF) {
          memory[0x01B5] = 1;
          this.us(15);
          this.ay0148(0x08, 0x00);
          this.us(6);
          this.ay0148(0x09, 0x00);
          this.us(6);
          this.ay0148(0x0A, 0x00);
          this.us(15);
          return;
        }
        memory[left] = a;
        var note = memory[(hl+1) & 0xFFFF];
        this.setWord(0x01AC+2*i, hl+2);
        var period = (0x0332+(((note-0x17) << 1) & 0xFF)) & 0xFFFF;
        this.us(36);
        this.ay0148(2*i, memory[period]);
        this.us(10);
        this.ay0148(2*i+1, memory[(period+1) & 0xFFFF]);
        this.us(9);
        this.ay0148(voice.start, voice.volume);
        memory[volume] = voice.volume;
        memory[divider] = voice.every;
        this.us(11);
      }
      this.us(9);
      if (memory[divider] === 1) {
        this.us(memory[volume] !== 0 ? 7 : 8);
        if (memory[volume] !== 0) {
          memory[volume] = (memory[volume]-1) & 0xFF;
          this.us(13);
          this.ay0148(0x08+i, memory[volume]);
        }
      }
    }
    this.us(18);
  } // tune01F4

  // ------------------------------------------------------------ the pockets

  /**
   * ★ `$3791`: the pockets; a pocket that has changed asks for the sound
   * (`$0001`).
   */
  pockets3791() {
    var memory = this.memory;
    var first = memory[0x2E7B], second = memory[0x2E7C];
    this.pockets37AB();
    if (memory[0x2E7C] !== second || memory[0x2E7B] !== first) {
      memory[0x0001] = 0xFF;
    }
  } // pockets3791

  /**
   * ★ `$37AB`: the keys 1 and 2 — not high up (`$0077`), not while a life
   * is being lost, in the air, in a jump or climbing.
   */
  pockets37AB() {
    var memory = this.memory;
    if (memory[0x0077] !== 0) {
      return;
    }
    if ((memory[0x005B] | memory[0x003C] | memory[0x003D] | memory[0x0059]) !== 0) {
      return;
    }
    if (this.pick4C4D() !== 0) {
      this.pocket37D5(0x2E7B);
    }
    if (this.pick4C67() !== 0) {
      this.pocket37D5(0x2E7C);
    }
    this.stowPockets();
  } // pockets37AB

  /**
   * ? The remake's own control, not the original's (the operator,
   * 2027-01-02; the stick of the touch screen pulled down): one move for
   * both pockets. What the second pocket holds goes out — into the place
   * of the object Wally stands at, or down at his feet —, what the first
   * holds moves into the second and the object Wally stood at comes into
   * the first. It is the original's key of the second pocket (`$37D5`)
   * and the two pockets changed over: the object put down is not looked
   * at again, so it cannot be taken in the same move. ★ Nothing moves when
   * the second pocket could not be emptied (four objects lie in the room).
   * A new press only, as the original's keys; the flag is the remake's.
   */
  stowPockets() {
    var memory = this.memory;
    if (!this.controls.stow) {
      this.stowHeld = false;
      return;
    }
    if (this.stowHeld) {
      return;
    }
    this.stowHeld = true;
    var second = memory[0x2E7C];
    this.pocket37D5(0x2E7C);
    if (second !== 0xFF && memory[0x2E7C] === second) {
      return;
    }
    var taken = memory[0x2E7C];
    memory[0x2E7C] = memory[0x2E7B];
    memory[0x2E7B] = taken;
    this.pockets4ABF(GameLogic.BLANK_PEN);
  } // stowPockets

  /**
   * ★ `$37D5`: a pocket used — the first object of the room near enough
   * is taken (`$3827`); with none the carried object is put down where
   * Wally stands, unless four objects lie in the room already (`$008A`).
   * @param {number} ix - The pocket.
   */
  pocket37D5(ix) {
    var memory = this.memory;
    for (var index = 0; index < 0x14; index++) {
      var hl = 0x0097+4*index;
      if ((memory[hl+1] & 0x80) === 0 && memory[0x0062] === memory[hl]) {
        if (this.take3827(hl, ix)) {
          return;
        }
      }
    }
    if (memory[0x008A] >= 0x04) {
      return;
    }
    var object = memory[ix];
    if (object === 0xFF) {
      return;
    }
    hl = (0x0095+((object << 2) & 0xFF)) & 0xFFFF;
    memory[hl] = ((memory[0x0040] & 0xF8)+((memory[0x2E79] << 3) & 0xFF)) & 0xFF;
    memory[(hl+1) & 0xFFFF] = ((memory[0x0041] & 0xF8)+0x10) & 0xFF;
    memory[(hl+2) & 0xFFFF] = memory[0x0062];
    memory[ix] = 0xFF;
    this.pockets4ABF(GameLogic.BLANK_PEN);
  } // pocket37D5

  /**
   * ★ `$3827`: the object whose byte of the room is at HL is taken when
   * Wally stands by it — into an empty pocket (its place goes on the list
   * of the dirty rectangles), or in exchange for the carried one, which
   * takes its place.
   * @returns {boolean} Taken: the pocket is done with.
   */
  take3827(hl, ix) {
    var memory = this.memory;
    var x = memory[hl-2], y = memory[hl-1];
    if (((memory[0x0040]-x-0x0E) & 0xFF) < 0xE4 || ((memory[0x0041]-y) & 0xFF) < 0xE0) {
      return false;
    }
    var held = memory[ix];
    if (held === 0xFF) {
      memory[0x0090] = x >> 2;
      memory[0x0091] = y;
      this.mark6F4F();
    } else {
      var de = (0x0095+((held << 2) & 0xFF)) & 0xFFFF;
      memory[de] = x;
      memory[(de+1) & 0xFFFF] = y;
      memory[(de+2) & 0xFFFF] = memory[0x0062];
    }
    memory[hl] = 0xFF;
    memory[ix] = memory[hl+1];
    this.pockets4ABF(GameLogic.BLANK_PEN);
    return true;
  } // take3827

  // ------------------------------------------------- the wanderer, the arrow

  /**
   * ★ `$55C2`: the wanderer goes through his rooms (the list `$55BD`: 1,
   * `$1D`, `$1E`) whether Wally sees him or not — his point `$2E99` by
   * the step `$2E9B`; at an edge into the next room of the list, at the
   * list's end back again. The place he leaves in Wally's room goes on
   * the list of the dirty rectangles.
   */
  wanderer55C2() {
    var memory = this.memory;
    var x = (memory[0x2E99]+memory[0x2E9B]) & 0xFF;
    var hl;
    if (x >= 0xE0) {
      hl = this.word(0x2E97);
      if (memory[0x0062] === memory[hl]) {
        this.setWord(0x0090, 0x5838);
        this.mark6F67();
      }
      hl = (this.word(0x2E97)+1) & 0xFFFF;
      this.setWord(0x2E97, hl);
      if (memory[hl] === 0xFF) {
        this.setWord(0x2E97, hl-1);
        memory[0x2E9B] = (-memory[0x2E9B]) & 0xFF;
        return;
      }
      x = 0x04;
    } else if (x < 0x04) {
      hl = this.word(0x2E97);
      if (memory[0x0062] === memory[hl]) {
        this.setWord(0x0090, 0x5802);
        this.mark6F67();
      }
      hl = (this.word(0x2E97)-1) & 0xFFFF;
      this.setWord(0x2E97, hl);
      if (memory[hl] === 0xFF) {
        this.setWord(0x2E97, hl+1);
        memory[0x2E9B] = (-memory[0x2E9B]) & 0xFF;
        return;
      }
      x = 0xE0;
    }
    memory[0x2E99] = x;
  } // wanderer55C2

  /**
   * ★ `$5858`: the pixels of the arrow's sprite swapped in place for the
   * time it is drawn flying the other way (`$589F` over one sprite of 16
   * lines).
   */
  mirror5858(a) {
    var memory = this.memory;
    memory[0x58A4] = 0x01;
    memory[0x58A6] = 0x10;
    this.swap589F((this.word(0x58CC)+((a << 1) & 0xFF)) & 0xFFFF);
    memory[0x58A6] = 0x20;
    memory[0x58A4] = 0x0E;
  } // mirror5858

  /**
   * ★ `$5628`: the arrow — with the bow (the object `$0E`) in a pocket the
   * action shoots it the way Wally faces: 8 points a pass to the edge.
   * Not in the shaft and the rooms `$12` and `$17`, not while climbing or
   * losing a life, and 20 passes after the last one. In the room 4 an
   * arrow that gets as far as `$B4` hits (`$007F`).
   */
  arrow5628() {
    var memory = this.memory;
    if (memory[0x007A] === 0) {
      var room = memory[0x0062];
      if ((room >= 0x08 && room < 0x0D) || room === 0x12 || room === 0x17) {
        return;
      }
      if (memory[0x007C] !== 0) {
        memory[0x007C]--;
        return;
      }
      if ((memory[0x005B] | memory[0x006B]) !== 0) {
        return;
      }
      if (memory[0x2E7C] !== 0x0E && memory[0x2E7B] !== 0x0E) {
        return;
      }
      if (this.action4C20() === 0) {
        return;
      }
      memory[0x0002] = 0x1F;
      memory[0x004E] = memory[0x2E79];
      memory[0x0083] = (memory[0x0040]+0x04) & 0xFF;
      memory[0x0084] = (memory[0x0041]+0x06) & 0xFF;
      memory[0x007A] = 1;
    }
    var step = memory[0x004E] !== 0 ? 0x08 : 0xF8;
    memory[0x0090] = memory[0x0083] >> 2;
    memory[0x0091] = memory[0x0084];
    this.mark6F4F();
    var x = (memory[0x0083]+step) & 0xFF;
    if (x < 0xE8 && x >= 0x0A) {
      memory[0x0083] = x;
      this.setWord(0x0090, this.word(0x0083));
      this.setWord(0x58CC, 0x716E);
      if (memory[0x004E] !== 0) {
        this.mirror5858(0);
        this.sprite62A8(0);
        this.mirror5858(0);
      } else {
        this.sprite6021(0);
      }
      if (memory[0x0062] !== 0x04 || memory[0x007F] !== 0 || memory[0x0083] < 0xB4) {
        return;
      }
      memory[0x007F] = 1;
    }
    memory[0x007A] = 0;
    memory[0x007C] = 0x14;
  } // arrow5628

  // ------------------------------------------------------------------ Wally

  /** Wally's place on the list of the dirty rectangles (`($0090)` ← the column, the line; `$6F67`). */
  markWally() {
    var memory = this.memory;
    memory[0x0090] = memory[0x0040] >> 2;
    memory[0x0091] = memory[0x0041];
    this.mark6F67();
  } // markWally

  /**
   * ★ `$4DF5`: is there a floor under Wally? `$003C` is nought when he
   * stands on a platform of the room's list (the table `$4DA0` says which
   * list of `$4DC1`: the line of his feet, from a point, to a point) or
   * climbs.
   */
  floor4DF5() {
    var memory = this.memory;
    if (memory[0x0059] === 0x01) {
      memory[0x003C] = 0;
      return;
    }
    memory[0x003C] = 1;
    var hl = this.skip4B20(0x4DC1, memory[(0x4DA0+memory[0x0062]) & 0xFFFF]);
    var feet = (memory[0x0041]+0x20) & 0xFF;
    var x = (memory[0x0040]+0x0A) & 0xFF;
    while (memory[hl] !== 0xFF) {
      if (memory[hl] === feet && x >= memory[(hl+1) & 0xFFFF] && x < memory[(hl+2) & 0xFFFF]) {
        memory[0x003C] = 0;
        return;
      }
      hl = (hl+3) & 0xFFFF;
    }
  } // floor4DF5

  /**
   * ★ `$3A27`: Wally — falling (the state 2) and pulled up (3) first;
   * then the floor under him, a jump going on, a fall (or sinking slowly
   * where he can swim), a jump started and walking.
   */
  wally3A27() {
    var memory = this.memory;
    if (memory[0x0059] === 0x02) {
      this.fall3AA7();
      return;
    }
    if (memory[0x005B] !== 0) {
      return;
    }
    if (memory[0x0059] === 0x03) {
      // `$3ABF`: pulled up
      this.markWally();
      memory[0x0041] = (memory[0x0041]-0x04) & 0xFF;
      return;
    }
    this.floor4DF5();
    if (memory[0x003D] !== 0) {
      this.jump3B0C();
      return;
    }
    if (memory[0x003C] !== 0) {
      if (memory[0x006B] === 0) {
        this.fall3AA7();
        return;
      }
      this.markWally();
      memory[0x0041] = (memory[0x0041]+0x02) & 0xFF;
    } else if (memory[0x0079] === 0 && this.jump4C9B() !== 0) {
      // `$3AF7`: a jump starts, the way he faces when he stands
      if (memory[0x0044] === 0) {
        memory[0x0044] = memory[0x0045];
      }
      memory[0x003D] = 1;
      memory[0x0043] = 0;
      this.jump3B0C();
      return;
    }
    memory[0x0044] = 0;
    var way;
    if (this.right4C02() !== 0) {
      if (memory[0x2E79] === 0) {
        this.mirror5880();
      }
      way = 0x01;
    } else {
      if (this.left4C81() === 0) {
        return;
      }
      if (memory[0x2E79] !== 0) {
        this.mirror5880();
      }
      way = 0xFF;
    }
    memory[0x0044] = way;
    memory[0x0045] = way;
    this.walk3BC0();
  } // wally3A27

  /** ★ `$3AA7`: a fall — to the next line that is a multiple of four. */
  fall3AA7() {
    var memory = this.memory;
    this.markWally();
    memory[0x0041] = ((memory[0x0041] & 0xFC)+0x04) & 0xFF;
  } // fall3AA7

  /**
   * ★ `$3B0C`: a step of a jump — the 12 steps of the table `$3AD3` (the
   * points to the side, the lines, the phase); on the way down it ends as
   * soon as there is a floor. The point is kept within the bounds
   * `$2E86`, `$2E87`.
   */
  jump3B0C() {
    var memory = this.memory;
    this.markWally();
    var right = memory[0x0044] === 0x01;
    if (right ? memory[0x2E79] === 0 : memory[0x2E79] !== 0) {
      this.mirror5880();
    }
    var hl = (0x3AD3+((memory[0x0043]*3) & 0xFF)) & 0xFFFF;
    var dx = memory[hl], dy = memory[(hl+1) & 0xFFFF], phase = memory[(hl+2) & 0xFFFF];
    if (dy === 0x04 && memory[0x003C] === 0) {
      memory[0x003D] = 0;
      memory[0x004B] = 0;
      return;
    }
    var low = memory[0x2E86], high = memory[0x2E87];
    var x;
    if (right) {
      x = (memory[0x0040]+dx) & 0xFF;
      if (x >= high) {
        x = (high-0x04) & 0xFF;
      }
    } else {
      x = (memory[0x0040]-dx) & 0xFF;
      if (x < low) {
        x = low;
      }
    }
    memory[0x0041] = (memory[0x0041]+dy) & 0xFF;
    memory[0x0040] = x;
    memory[0x004B] = phase;
    memory[0x0043] = (memory[0x0043]+1) & 0xFF;
    if (memory[0x0043] === 0x0C) {
      memory[0x003D] = 0;
    }
  } // jump3B0C

  /** ★ `$3BC0`: a step of walking — the next of the six phases, four points the way `$0044`, within the bounds. */
  walk3BC0() {
    var memory = this.memory;
    var low = memory[0x2E86], high = memory[0x2E87];
    var phase = (memory[0x004B]+1) & 0xFF;
    memory[0x004B] = phase >= 0x06 ? 0 : phase;
    var x;
    if (memory[0x0044] === 0xFF) {
      x = (memory[0x0040]-0x04) & 0xFF;
      if (x < low) {
        x = low;
      }
    } else {
      x = (memory[0x0040]+0x04) & 0xFF;
      if (x >= high) {
        x = (high-0x04) & 0xFF;
      }
    }
    memory[0x0040] = x;
  } // walk3BC0

  /**
   * ★ `$4CBA`: climbing and swimming, where the room lets Wally
   * (`$006B`) — the action takes him two lines up (the state 1), without
   * it he keeps his phase; high up the pockets are not read (`$0077`).
   */
  climb4CBA() {
    var memory = this.memory;
    memory[0x0077] = 0;
    if (memory[0x006B] === 0 || memory[0x005B] !== 0) {
      return;
    }
    memory[0x003D] = 0;
    if (this.action4C20() === 0) {
      memory[0x004B] = memory[0x2E78];
      memory[0x0059] = 0;
      if (memory[0x0041] < 0x58) {
        memory[0x0077] = 1;
      }
      if (memory[0x0044] === 0) {
        return;
      }
    } else {
      memory[0x0059] = 0x01;
      this.markWally();
      memory[0x0041] = (memory[0x0041]-0x02) & 0xFF;
      memory[0x003D] = 0;
    }
    var phase = (memory[0x2E78]+1) & 0xFF;
    if (phase === 0x11) {
      phase = 0x0D;
    }
    memory[0x2E78] = phase;
    memory[0x004B] = phase;
  } // climb4CBA

  /**
   * ★ `$335A`: Wally sinking (`$0079`) — 16 passes his picture goes down
   * two lines at a time: the sprite `$11` of his set is put together anew
   * at `$9EC1` every pass, the empty lines first; then he is put at the
   * point `$30` and loses a life.
   */
  sink335A() {
    var memory = this.memory;
    if (memory[0x0079] === 0) {
      return;
    }
    if (memory[0x0079] === 0x01) {
      memory[0x0070] = 0x20;
      memory[0x0079] = 0x20;
    }
    if (memory[0x0070] === 0) {
      memory[0x0079] = 0;
      memory[0x0040] = 0x30;
      memory[0x005B] = 1;
      return;
    }
    memory[0x0070] = (memory[0x0070]-0x02) & 0xFF;
    var hl = 0x9EC2;
    for (var b = 0x20; b > 0; b--) {
      memory[hl] = 0x80;
      memory[hl+1] = 0x01;
      hl += 2;
    }
    memory[0x9EC1] = 0x05;
    var to = 0x9EC2+2*((0x20-memory[0x0070]) & 0xFF);
    for (var i = 0; i < 0xCE; i++) {
      memory[(to+i) & 0xFFFF] = memory[0x9374+i];
    }
  } // sink335A

  // -------------------------------------------------------------- the panel

  /**
   * ★ `$39D8`: the eyes of the figure in the panel (four bytes of the
   * video memory): they follow Wally while he walks; when he has stood
   * for 75 passes they blink.
   */
  eyes39D8() {
    var memory = this.memory;
    if ((memory[0x0085] | memory[0x0086]) !== 0) {
      return;
    }
    var d, e;
    if (memory[0x0044] !== 0) {
      memory[0x0055] = 0;
      memory[0x0054] = 0;
      d = 0x08;
      e = 0x04;
    } else {
      if (memory[0x0055] < 0x4B) {
        memory[0x0055]++;
        return;
      }
      var a = (memory[0x0054]+1) & 0xFF;
      memory[0x0054] = a;
      if (a >= 0x06) {
        memory[0x0054] = 0;
        d = 0x08;
        e = 0x04;
      } else if (a === 0x03) {
        d = 0x0C;
        e = 0x00;
      } else {
        return;
      }
    }
    memory[0xF538] = d;
    memory[0xFD38] = e;
    memory[0xF53E] = d;
    memory[0xFD3E] = e;
  } // eyes39D8

  /**
   * ★ `$4A65`: the running text — every other pass the next character
   * 16 x 16 at the right end of the panel's row (a blank is not printed);
   * 15 blanks end it (`$4A2B`).
   */
  text4A65() {
    var memory = this.memory;
    if (memory[0x005A] === 0) {
      return;
    }
    var beat = (memory[0x2E7D]+1) & 0xFF;
    if (beat !== 0x02) {
      memory[0x2E7D] = beat;
      return;
    }
    var hl = this.word(0x2E7E);
    var a = memory[hl];
    this.setWord(0x2E7E, hl+1);
    if (a !== 0x20) {
      this.char2DD4(a, 0x2C, 0x0F, 0x01);
    }
    memory[0x005A] = (memory[0x005A]-1) & 0xFF;
    if (memory[0x005A] === 0x0F) {
      this.setWord(0x2E7E, 0x4A2B);
    }
    memory[0x2E7D] = 0;
  } // text4A65

  /**
   * ★ `$4924`: the row of the running text moves two bytes to the left —
   * 14 raster lines (the table `$5E74`), 62 bytes each, the last two
   * cleared. Every pass, a text or none.
   */
  scroll4924() {
    var memory = this.memory;
    for (var line = 0; line < 0x0E; line++) {
      var to = this.word(0x5E74+2*line);
      var from = (to & 0xFF00) | ((to+2) & 0xFF);
      for (var i = 0; i < 0x3E; i++) {
        memory[(to+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
      }
      memory[(from+0x3D) & 0xFFFF] = 0;
      memory[(from+0x3C) & 0xFFFF] = 0;
    }
  } // scroll4924

  // -------------------------------------------------------------- the sound

  /**
   * ★ `$2EC9`: the sound of a step asked for (`$0000`) — Wally walking on
   * a floor, in the phases 0 and 3.
   */
  steps2EC9() {
    var memory = this.memory;
    if ((memory[0x003C] | memory[0x006B] | memory[0x0059] | memory[0x003D]) !== 0 || memory[0x0044] === 0) {
      return;
    }
    if (memory[0x004B] !== 0 && memory[0x004B] !== 0x03) {
      return;
    }
    memory[0x0000] = 0xFF;
  } // steps2EC9

  /**
   * ★ `$30D7`: the sounds of the game — four timers under the program,
   * the first that is not nought wins: `$0003` (a noise fading for as
   * long as it counts), `$0002` (a noise rising in pitch — the arrow),
   * `$0001` (a tone with an envelope — the pockets), `$0000` (a short
   * noise with an envelope — a step).
   */
  sound30D7() {
    var memory = this.memory;
    this.sound(0x30D7);
    var a = memory[0x0003];
    if (a !== 0) {
      a = (a-1) & 0xFF;
      memory[0x0003] = a;
      if (a === 0) {
        this.us(24);
        this.ay0148(0x07, 0xB8);
        return;
      }
      memory[0x0002] = 0;
      memory[0x0001] = 0;
      memory[0x0000] = 0;
      this.us(37);
      this.ay0148(0x06, 0x1F);
      this.us(8);
      this.ay0148(0x07, 0xB7);
      this.us(12);
      this.ay0148(0x08, memory[0x0003] >> 1);
      return;
    }
    a = memory[0x0002];
    if (a !== 0) {
      a = (a-1) & 0xFF;
      memory[0x0002] = a;
      if (a === 0) {
        this.us(36);
        this.ay0148(0x07, 0xB8);
        return;
      }
      this.us(37);
      this.ay0148(0x06, a ^ 0x1F);
      memory[0x0001] = 0;
      memory[0x0000] = 0;
      this.us(18);
      this.ay0148(0x07, 0xB7);
      this.us(14);
      this.ay0148(0x08, memory[0x0002] >> 2);
      return;
    }
    if (memory[0x0001] !== 0) {
      memory[0x0000] = 0;
      memory[0x0001] = 0;
      this.us(39);
      this.ay0148(0x00, 0x64);
      this.us(7);
      this.ay0148(0x01, 0x00);
      this.us(7);
      this.ay0148(0x0D, 0x00);
      this.us(6);
      this.ay0148(0x0C, 0x00);
      this.us(7);
      this.ay0148(0x0B, 0xFF);
      this.us(9);
      this.ay0148(0x07, 0xBE);
      this.us(6);
      this.ay0148(0x08, 0x10);
      return;
    }
    if (memory[0x0000] !== 0) {
      memory[0x0000] = 0;
      this.us(45);
      this.ay0148(0x06, 0x0F);
      this.us(9);
      this.ay0148(0x0D, 0x00);
      this.us(6);
      this.ay0148(0x0C, 0x00);
      this.us(8);
      this.ay0148(0x0B, 0x50);
      this.us(9);
      this.ay0148(0x07, 0xB7);
      this.us(6);
      this.ay0148(0x08, 0x10);
      return;
    }
    this.us(35);
  } // sound30D7

} // GameLogic

/** thrown where the original jumps out of the main loop */
GameLogic.EXIT = {exit: true};
/** ? the pen left in the register C where the names of the pockets are cleared: it prints blanks */
GameLogic.BLANK_PEN = 0x0F;
/**
 * ★ the three voices of the player `$01F4`: the steps between two fadings
 * of the volume, the volume a note starts at and the register it is
 * written to (★ `$0C` for the third voice)
 */
GameLogic.VOICES = [{every: 0x02, volume: 0x0F, start: 0x08},
                    {every: 0x04, volume: 0x0D, start: 0x09},
                    {every: 0x06, volume: 0x0C, start: 0x0C}];

if (typeof self !== 'undefined') { self.GameLogic = GameLogic; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameLogic; }
