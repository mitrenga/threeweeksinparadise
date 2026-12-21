// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) and GameLogic (gameLogic.js) loaded before it
// begin code

/**
 * The original's whole game (the Amstrad CPC version) over the original's
 * memory: the main loop of {@link GameLogic} with **the rooms' own
 * routines** and the two ends of the game.
 *
 * ★ Every room has two routines, called every pass — and every picture of
 * the loss of a life — by the main loop only (the building of a room does
 * not call them, as the ZX version's does): one before Wally is drawn
 * (the table `$5AF4`, `$4468`) and one after him (the table `$5AB6`,
 * `$4478`). They are the animals and the devices of the game, and they
 * are also everything that takes a life (`$005B`), lets Wally climb and
 * swim (`$006B`), sets the limits of his walking (`$2E86`) and starts the
 * running text (`$4A3A`). 36 addresses are in the two tables; a method
 * here is one routine of the original, named by its address, as everywhere
 * in the conversion.
 *
 * What moves is built of a few common pieces, the same as the ZX
 * version's:
 *
 * - `$4E92` / `$4E36`: a list of creatures — point, line and their steps —
 *   copied to `$00E5` when the room is entered and bounced between four
 *   limits
 * - `$4F89`: a sequence of phases with a pointer of its own; `$FF` goes
 *   back to the start, `$FE n` waits at the phase before it while the
 *   chance is below n
 * - `$33ED`: the creature just drawn at `($0090)` touches Wally — the 18th
 *   touch takes a life
 * - `$5825`: two points closer than 13 points and 13 lines
 *
 * ★ The drawing is the CPC's own: a creature is a sprite of the set
 * `($58CC)` put into the buffer (`$6021` 16 lines, `$603F` 32 lines) and
 * its place on the list of the dirty rectangles; one facing the other way
 * is drawn from right to left over its data mirrored in place for the time
 * of the drawing (`$5858`, `$62A8`). What stands still and only has to be
 * shown again is a rectangle on the list (`$6F4F`, `$6F67`); the rooms'
 * routines after Wally put prints into the buffer on the queue `$6DAB`
 * (what is in front of him) and add to the count of the sprites `$6EFC`,
 * by which the original's delay `$3211` evens the passes out.
 *
 * ★ **The chance** is the register R (`$4F71`: a seed at `$2E88`
 * multiplied by 41, XORed with R). The seed is the original's;
 * `onRandom()` stands for R — the worker has a seeded generator there,
 * the tools the bytes the original drew.
 *
 * ★ **The ends**: the last life lost — `$3035`, the screen `DEAD-E-POOS!`
 * with the percentage, `ended` = 'gameOver'; and the game finished —
 * `$32F2` from the routine of room 19, `CONGRATULATIONS!` 81 times in the
 * next of the pens, a sprite carried across the screen and `YOU SOLVED
 * nn%`, `ended` = 'solved'. Both wait for a key (`$5EA4`) and go to the
 * title; the pass stops at that wait (`onEnd()`), with the screen as the
 * original shows it. While `$32F2` runs `ending` is 'solved' and every
 * delay `$32D7` (`onWait(turns)`) is a picture.
 *
 * ★ The device of room 16 makes its noise in a loop of its own (`$61AB`,
 * 15 writes into the chip with the delay `$6233` between them — 420 ms):
 * `onDelay(count)` is told, as with the jingle.
 *
 * tools/cpc/matchrules.mjs holds every pass against the original running
 * with no patch of its code (tools/cpc/tracerules.py): whole games.
 */
class GameRules extends GameLogic {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    // the register R at `LD A,R`: a function returning a byte
    this.onRandom = null;
    // a delay of the end's sequence: the turns of the loop `$32D7`
    this.onWait = null;
    // the original waits for a key on a screen of the end
    this.onEnd = null;
    // 'solved' while the sequence of the end `$32F2` runs
    this.ending = false;
    var rules = this;
    var table = {
      0x4509: this.pair4509, 0x4515: this.room4515, 0x4549: this.room4549, 0x457A: this.room457A,
      0x45E8: this.empty47E7, 0x45E9: this.room45E9, 0x45ED: this.room45ED, 0x45FC: this.room45FC,
      0x460E: this.room460E, 0x4614: this.room4614, 0x461C: this.room461C, 0x4686: this.room4686,
      0x46C5: this.room46C5, 0x46D5: this.room46D5, 0x46DF: this.room46DF, 0x46E7: this.room46E7,
      0x46F6: this.room46F6, 0x4714: this.room4714, 0x472D: this.room472D, 0x4732: this.room4732,
      0x47B6: this.room47B6, 0x47E8: this.room47E8, 0x4FDA: this.swarm4FDA, 0x5008: this.fire5008,
      0x50EC: this.swarm50EC, 0x521A: this.creature521A, 0x5424: this.creature5424,
      0x57EB: this.four57EB,
      0x47E7: this.empty47E7, 0x482F: this.scenery482F, 0x4839: this.scenery4839,
      0x4867: this.scenery4867, 0x4876: this.scenery4876, 0x4883: this.scenery4883,
      0x4888: this.scenery4888, 0x4891: this.scenery4891, 0x48A6: this.scenery48A6,
      0x48C6: this.scenery48C6
    };
    Object.keys(table).forEach(function(address) { rules.routines[address] = table[address]; });
  } // constructor

  /**
   * ★ `$4468` / `$4478`: the routine of the room. An address that is not a
   * routine of the original is an error, not an empty routine.
   */
  routine(table) {
    var address = this.word(table+((this.memory[0x0062] << 1) & 0xFF));
    var routine = this.routines[address];
    if (!routine) {
      throw new Error('GameRules: no routine of a room at $'+address.toString(16));
    }
    routine.call(this);
  } // routine

  /** ★ `$47E7`, `$45E8`: RET */
  empty47E7() {
  } // empty47E7

  /** ★ `$3344`: a new game. */
  game3344(placed) {
    this.ending = false;
    super.game3344(placed);
  } // game3344

  // ---------------------------------------------------- chance and time

  /**
   * ★ `$4F71`: the chance — the seed `($2E88)` times 41, and the register
   * R XORed with both its bytes.
   * @returns {number} A byte.
   */
  random4F71() {
    var hl = (this.word(0x2E88)*41) & 0xFFFF;
    this.setWord(0x2E88, hl);
    var r = this.onRandom ? this.onRandom() & 0xFF : 0x00;
    return (r ^ (hl & 0xFF) ^ (hl >> 8)) & 0xFF;
  } // random4F71

  /**
   * ★ `$32D7`: a delay — BC turns of a loop of 11 µs.
   */
  wait32D7(bc) {
    if (this.onWait) {
      this.onWait(bc);
    }
  } // wait32D7

  // --------------------------------------------------------- the pieces

  /**
   * ★ `$4A3A`: starts the running text A (the table `$4945`: its length
   * and its characters) unless one runs.
   */
  text4A3A(a) {
    var memory = this.memory;
    // the remake's own: what the display's running text goes by
    this.textAsked = a;
    if (memory[0x005A] !== 0) {
      return;
    }
    var hl = this.word(0x4945+((a << 1) & 0xFF));
    memory[0x005A] = memory[hl];
    this.setWord(0x2E7E, hl+1);
    memory[0x2E7D] = 0x00;
  } // text4A3A

  /**
   * ★ `$5825`: whether the points HL and DE are closer than 13 points and
   * 13 lines.
   * @returns {number} 1 or 0.
   */
  close5825(hl, de) {
    if ((((hl & 0xFF)-(de & 0xFF)-0x0D) & 0xFF) < 0xE6) {
      return 0;
    }
    if ((((hl >> 8)-(de >> 8)-0x0D) & 0xFF) < 0xE6) {
      return 0;
    }
    return 1;
  } // close5825

  /**
   * ★ `$33ED`: the creature drawn at `($0090)` and Wally — when it is in
   * his picture, the count `$0066` goes up, and the 18th touch takes a
   * life (`$005B`).
   */
  touch33ED() {
    var memory = this.memory;
    if (memory[0x005B] !== 0) {
      return;
    }
    if (((memory[0x0090]-memory[0x0040]-0x0D) & 0xFF) < 0xE6) {
      return;
    }
    if (((memory[0x0091]-memory[0x0041]-0x1C) & 0xFF) < 0xD6) {
      return;
    }
    var count = (memory[0x0066]+1) & 0xFF;
    memory[0x0066] = count;
    if (count < 0x12) {
      return;
    }
    memory[0x0066] = 0x00;
    memory[0x005B] = 0x01;
  } // touch33ED

  /**
   * ★ `$4E92`: the creatures of a room — the header at IX is the length
   * of their list, where it is kept, their four limits and their count.
   * The list is copied to `$00E5` once, when the room is entered
   * (`$003F`).
   * @returns {Object} {b: the count, iy: the limits}; the list is at `$00E5`.
   */
  creatures4E92(ix) {
    var memory = this.memory;
    if (memory[0x003F] === 0) {
      memory[0x003F] = 0x01;
      var from = this.word(ix+1);
      // LDIR with B nought: the length is the byte
      var length = memory[ix] === 0 ? 0x10000 : memory[ix];
      for (var i = 0; i < length; i++) {
        memory[(0x00E5+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
      }
    }
    return {b: memory[(ix+5) & 0xFFFF], iy: this.word(ix+3)};
  } // creatures4E92

  /**
   * ★ `$4E36`: a creature a step on — the point, the line and their steps
   * at IX; a step out of the limits at IY (the point: not below `(IY+0)`
   * or below `(IY+1)`; the line: below `(IY+2)` or not below `(IY+3)`) is
   * taken all the same and turns the step round. `$0042` says which
   * turned: 1 the point, 2 the line. The place goes to `($0090)`.
   * @returns {number} The place: the line in the high byte.
   */
  step4E36(ix, iy) {
    var memory = this.memory;
    memory[0x0042] = 0x00;
    var e = memory[(ix+2) & 0xFFFF], d = memory[(ix+3) & 0xFFFF];
    var l = (memory[ix]+e) & 0xFF;
    if (l >= memory[iy] || l < memory[(iy+1) & 0xFFFF]) {
      memory[(ix+2) & 0xFFFF] = (-e) & 0xFF;
      memory[0x0042] = 0x01;
    }
    var h = (memory[(ix+1) & 0xFFFF]+d) & 0xFF;
    if (h < memory[(iy+2) & 0xFFFF] || h >= memory[(iy+3) & 0xFFFF]) {
      memory[(ix+3) & 0xFFFF] = (-d) & 0xFF;
      memory[0x0042] = (memory[0x0042]+0x02) & 0xFF;
    }
    memory[(ix+1) & 0xFFFF] = h;
    memory[ix] = l;
    memory[0x0090] = l;
    memory[0x0091] = h;
    return (h << 8) | l;
  } // step4E36

  /**
   * ★ `$4F89`: the next phase of a sequence — HL is where its pointer is
   * kept. `$FF nn`: the pointer goes back to nn and the phase there is
   * given without moving on. `$FE n v`: while the chance is below n the
   * phase before the `$FE` is given and the pointer stays; then v.
   * @returns {number} The phase.
   */
  phase4F89(hl) {
    var memory = this.memory;
    var de = this.word(hl);
    var a = memory[de];
    de = (de+1) & 0xFFFF;
    if (a === 0xFF) {
      var bc = this.word(de);
      this.setWord(hl, bc);
      return memory[bc];
    }
    if (a === 0xFE) {
      if (this.random4F71() < memory[de]) {
        return memory[(de-2) & 0xFFFF];
      }
      de = (de+1) & 0xFFFF;
      a = memory[de];
      de = (de+1) & 0xFFFF;
    }
    this.setWord(hl, de);
    return a;
  } // phase4F89

  /** the sprite A of the set drawn at `($0090)` facing the other way: `$5858`, `$62A8`, `$5858` */
  mirrored(a) {
    this.mirror5858(a);
    this.sprite62A8(a);
    this.mirror5858(a);
  } // mirrored

  /**
   * ★ `$583A`: as `$5858` for a sprite of 32 lines — the pixels of the
   * sprite A of the set swapped in place (`$589F` over one sprite).
   */
  mirror583A(a) {
    var memory = this.memory;
    memory[0x58A4] = 0x01;
    this.swap589F((this.word(0x58CC)+((a << 1) & 0xFF)) & 0xFFFF);
    memory[0x58A4] = 0x0E;
  } // mirror583A

  /**
   * ★ `$4D1F`: the rope at the point B — with the action Wally is pulled
   * up it (the state 3, the phases `$0B` and `$0C`, the sound of a step);
   * without, he lets go.
   */
  rope4D1F(b) {
    var memory = this.memory;
    if (memory[0x005B] !== 0 || memory[0x0059] === 0x02 || memory[0x2E79] === 0 || memory[0x0040] !== b) {
      return;
    }
    if (this.action4C20() === 0) {
      if (memory[0x0059] !== 0x03) {
        return;
      }
      memory[0x0059] = 0x00;
      memory[0x003D] = 0x00;
      memory[0x004B] = 0x00;
      return;
    }
    memory[0x0059] = 0x03;
    var a = (memory[0x2E80]+1) & 0xFF;
    if (a >= 0x0D) {
      a = 0x0B;
    }
    memory[0x2E80] = a;
    memory[0x004B] = a;
    memory[0x0000] = a;
  } // rope4D1F

  /**
   * ★ `$4D64`: the stream at the point `$8C` carries Wally up while it
   * runs (`$006D`) — in room 20 only up to the line `$21`.
   */
  stream4D64() {
    var memory = this.memory;
    if (memory[0x0040] !== 0x8C || memory[0x005B] !== 0 || memory[0x0059] === 0x02) {
      return;
    }
    if (memory[0x006D] === 0) {
      if (memory[0x0059] !== 0x03) {
        return;
      }
    } else if (!(memory[0x0062] === 0x14 && memory[0x0041] < 0x21)) {
      memory[0x0059] = 0x03;
      return;
    }
    memory[0x0059] = 0x00;
    memory[0x003D] = 0x00;
    memory[0x004B] = 0x00;
  } // stream4D64

  /**
   * ★ `$61AB`: the noise of the device of room 16 taking a life — a loop
   * of its own: the timers of the sounds cleared, the noise's period down
   * from `$1F` to `$19` and up from `$18` to `$1F`, the delay `$6233`
   * after every write.
   */
  noise61AB() {
    var memory = this.memory;
    this.sound(0x61AB);
    memory[0x0003] = 0;
    memory[0x0002] = 0;
    memory[0x0001] = 0;
    memory[0x0000] = 0;
    this.us(26);
    this.ay0148(0x08, 0x0F);
    this.us(9);
    this.ay0148(0x07, 0xB7);
    this.us(2);
    var c;
    for (c = 0x1F; c !== 0x18; c--) {
      this.us(11);
      this.ay0148(0x06, c);
      this.us(11);
      this.delay6233(0x0FA0);
      this.us(c === 0x19 ? 6 : 7);
    }
    for (; c !== 0x20; c++) {
      this.us(11);
      this.ay0148(0x06, c);
      this.us(11);
      this.delay6233(0x0FA0);
      this.us(c === 0x1F ? 6 : 7);
    }
    this.us(7);
    this.ay0148(0x08, 0x00);
  } // noise61AB

  /** Wally's place on the list of the dirty rectangles and a life taken (`$005B`) */
  caught() {
    var memory = this.memory;
    memory[0x0090] = memory[0x0040] >> 2;
    memory[0x0091] = memory[0x0041];
    this.mark6F67();
  } // caught

  // ------------------------------------------------------- the creatures

  /** ★ `$4509`: the animal `$54B4` and the wanderer `$56EA` — the rooms 1, 29 and 30. */
  pair4509() {
    this.creature54B4();
    this.wanderer56EA();
  } // pair4509

  /**
   * ★ `$4EDB`: creatures of five bytes — the fifth a count from 0 to 2 —
   * of the set `$7110`, the sprite by the point.
   */
  swarm4EDB() {
    var memory = this.memory;
    var list = this.creatures4E92(0x4ED5);
    this.setWord(0x58CC, 0x7110);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      var a = (memory[ix]+1) & 0xFF;
      if (a === 0x03) {
        a = 0x00;
      }
      memory[ix] = a;
      ix = (ix+1) & 0xFFFF;
      this.sprite6021((memory[0x0090] >> 1) & 0x01);
      this.touch33ED();
    }
  } // swarm4EDB

  /**
   * ★ `$4F27`: creatures of five bytes that, having turned at a limit,
   * start again from the line `$6E` going up — the shaft.
   */
  swarm4F27() {
    var memory = this.memory;
    var list = this.creatures4E92(0x4F1D);
    this.setWord(0x58CC, 0x7110);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      if (memory[0x0042] !== 0) {
        var x = memory[0x0090];
        memory[0x0090] = x >> 2;
        this.mark6F4F();
        memory[0x0090] = x;
        memory[0x0091] = 0x6E;
        memory[(ix-3) & 0xFFFF] = 0x6E;
        memory[(ix-1) & 0xFFFF] = 0xFF;
      }
      ix = (ix+1) & 0xFFFF;
      this.sprite6021((memory[0x0090] >> 1) & 0x01);
      this.touch33ED();
    }
  } // swarm4F27

  /**
   * ★ `$4FDA`: creatures two sprites wide (the set `$7148`), the pair by
   * the point; each half touches.
   */
  swarm4FDA() {
    var memory = this.memory;
    var list = this.creatures4E92(0x4FD4);
    this.setWord(0x58CC, 0x7148);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      var place = this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      var a = memory[0x0090] & 0x02;
      this.sprite6021(a);
      this.touch33ED();
      memory[0x0090] = ((place & 0xFF)+0x14) & 0xFF;
      this.sprite6021(a+1);
      this.touch33ED();
    }
  } // swarm4FDA

  /**
   * ★ `$5008`: the fire of room 27 at `$6034` once it burns (`$0053`).
   * ★ `$5012`: the fire of room 16 at `$6078` until it is out (`$0080`).
   */
  fire5008() {
    if (this.memory[0x0053] === 0) {
      return;
    }
    this.fire501A(0x6034);
  } // fire5008

  fire5012() {
    if (this.memory[0x0080] !== 0) {
      return;
    }
    this.fire501A(0x6078);
  } // fire5012

  /** ★ `$501A`: four phases of two passes (`$0069`), the last two mirrored. */
  fire501A(hl) {
    var memory = this.memory;
    this.setWord(0x0090, hl);
    this.setWord(0x58CC, 0x70D2);
    var a = (memory[0x0069]+1) & 0x07;
    memory[0x0069] = a;
    a >>= 1;
    if (a < 0x02) {
      this.sprite6021(a);
      return;
    }
    this.mirrored(a);
  } // fire501A

  /**
   * ★ `$504E`: the figure of room 30 at `$5838` (the set `$715C`) — the
   * phase 1, and the sequence `($504C)` once `$0082` is not nought.
   */
  figure504E() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x715C);
    this.setWord(0x0090, 0x5838);
    var a = (memory[0x0082]+1) & 0xFF;
    if (a !== 0x01) {
      a = this.phase4F89(0x504C);
    }
    this.sprite603F(a);
  } // figure504E

  /**
   * ★ `$506B`: the device of room 16 made safe (`$00C0` = `$0A`): two
   * places shown again and, two passes of four (`$50A8`), two sprites of
   * the set `$7150`.
   */
  device506B() {
    var memory = this.memory;
    if (memory[0x00C0] !== 0x0A) {
      return;
    }
    this.setWord(0x0090, 0x572E);
    this.mark6F4F();
    this.setWord(0x0090, 0x5712);
    this.mark6F4F();
    this.setWord(0x58CC, 0x7150);
    var a = (memory[0x50A8]+1) & 0x03;
    memory[0x50A8] = a;
    if ((a & 0x02) === 0) {
      return;
    }
    this.setWord(0x0090, 0x57BA);
    this.sprite6021(0x00);
    this.setWord(0x0090, 0x5748);
    this.sprite6021(0x00);
  } // device506B

  /**
   * ★ `$50A9`: room 4 — two places shown again and the target at `$58B8`
   * until the arrow has hit it (`$007F`).
   */
  target50A9() {
    this.setWord(0x0090, 0x582E);
    this.mark6F67();
    this.setWord(0x0090, 0x3C2E);
    this.mark6F67();
    if (this.memory[0x007F] !== 0) {
      return;
    }
    this.setWord(0x58CC, 0x7152);
    this.setWord(0x0090, 0x58B8);
    this.sprite603F(0x00);
  } // target50A9

  /** ★ `$50D0`: the sprite 0 of the set `$713E` at `$3878` — room 16. */
  sprite50D0() {
    this.setWord(0x58CC, 0x713E);
    this.setWord(0x0090, 0x3878);
    this.sprite6021(0x00);
  } // sprite50D0

  /** ★ `$50EC`: creatures of the set `$7164`, the sprite by the point. */
  swarm50EC() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x7164);
    var list = this.creatures4E92(0x4FD4);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      this.sprite6021((memory[0x0090] & 0x02) >> 1);
      this.touch33ED();
    }
  } // swarm50EC

  /**
   * ★ `$510F`: the creature of room 20 coming from the right (`$2E9C`:
   * its point and line): it waits at `$C0` or beyond while Wally carries
   * the object 2, the object `$14` lies where it lay or Wally is not above
   * the line `$30`; then it comes 8 points a pass. Near Wally it takes a
   * life and throws him 8 points to the left and 8 lines down.
   */
  creature510F() {
    var memory = this.memory;
    var hl = this.word(0x2E9C);
    if ((hl & 0xFF) >= 0xC0) {
      if (memory[0x2E7C] === 0x02 || memory[0x2E7B] === 0x02 || memory[0x009F] === 0x14 ||
          memory[0x0041] >= 0x30) {
        return;
      }
    }
    var de = this.word(0x0040);
    var a = this.close5825(hl, de);
    memory[0x0090] = (de & 0xFF) >> 2;
    memory[0x0091] = de >> 8;
    this.mark6F67();
    if (a !== 0) {
      memory[0x005B] = a;
      memory[0x0041] = ((de >> 8)+0x08) & 0xFF;
      memory[0x0040] = ((de & 0xFF)-0x08) & 0xFF;
    }
    if ((hl & 0xFF) < 0x08) {
      return;
    }
    hl = (hl & 0xFF00) | ((hl-0x08) & 0xFF);
    this.setWord(0x2E9C, hl);
    var c = this.three517A(hl);
    memory[0x0090] = (c-0x28) & 0xFF;
    memory[0x0091] = 0x2C;
    this.sprite6021(0x03);
  } // creature510F

  /** ★ `$5172`: the three sprites `$517A` at `$28A0` — room 24. */
  three5172() {
    this.three517A(0x28A0);
  } // three5172

  /** ★ `$5177`: the three sprites `$517A` at `$2850` — room 30. */
  three5177() {
    this.three517A(0x2850);
  } // three5177

  /**
   * ★ `$517A`: three sprites of the set `$7130` side by side, 20 points
   * apart: 0, 1 and the 0 mirrored.
   * @returns {number} The register C as the routine leaves it: the point after the third.
   */
  three517A(hl) {
    var memory = this.memory;
    this.setWord(0x0090, hl);
    var c = hl & 0xFF;
    this.setWord(0x58CC, 0x7130);
    for (var e = 0; e < 3; e++) {
      if (e === 0x02) {
        this.mirrored(0x00);
      } else {
        this.sprite6021(e);
      }
      c = (c+0x14) & 0xFF;
      memory[0x0090] = c;
    }
    return c;
  } // three517A

  /** ★ `$51B4`: creatures of 32 lines (the set `$712E`) — room 23 full of water. */
  swarm51B4() {
    var list = this.creatures4E92(0x51AE);
    this.setWord(0x58CC, 0x712E);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      this.sprite603F(0x00);
      this.touch33ED();
    }
  } // swarm51B4

  /** ★ `$51E8`: creatures of the set `$712C` facing the way they go — room 18. */
  swarm51E8() {
    var memory = this.memory;
    var list = this.creatures4E92(0x51D2);
    this.setWord(0x58CC, 0x712C);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      if ((memory[(ix-2) & 0xFFFF] & 0x80) !== 0) {
        this.mirrored(0x00);
      } else {
        this.sprite6021(0x00);
      }
      this.touch33ED();
    }
  } // swarm51E8

  /**
   * ★ `$521A`: the creature going along the line `$68` from right to left
   * (its point `$5218`, two points a pass); at `$06` it starts again at
   * `$E4`.
   */
  creature521A() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x70EA);
    this.setWord(0x0090, this.word(0x5218));
    var a = (memory[0x5218]-0x02) & 0xFF;
    if (a === 0x04) {
      memory[0x0090] = 0x01;
      this.mark6F4F();
      a = 0xE4;
    }
    memory[0x5218] = a;
    memory[0x0090] = a;
    this.sprite6021((a >> 1) & 0x01);
    this.touch33ED();
  } // creature521A

  /**
   * ★ `$5268`: what falls in room 24 (the set `$716A`) — a creature gone
   * down to the line `$64` starts again at the line 2, at a point drawn
   * by chance.
   */
  swarm5268() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x716A);
    var list = this.creatures4E92(0x5262);
    var ix = 0x00E5;
    for (var b = list.b; b > 0; b--) {
      this.step4E36(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      if (memory[(ix-3) & 0xFFFF] >= 0x64) {
        memory[0x0090] = memory[(ix-4) & 0xFFFF] >> 2;
        this.mark6F4F();
        memory[(ix-3) & 0xFFFF] = 0x02;
        memory[0x0091] = 0x02;
        var a = this.random4F71();
        if (a >= 0xD8) {
          a = 0xE0;
        }
        a = (a+0x08) & 0xFF;
        memory[(ix-4) & 0xFFFF] = a;
        memory[0x0090] = a;
      }
      this.sprite6021(0x00);
      this.touch33ED();
    }
  } // swarm5268

  /**
   * ★ `$52AF`: the bubble of the rooms 18 and 23 (`$2E91`: its point and
   * line) going up a line a pass; above the line 4 a new one starts 16
   * lines above Wally — when he is deep enough. Not while the water goes
   * out (`$2E8C`).
   */
  bubble52AF() {
    var memory = this.memory;
    if (memory[0x2E8C] !== 0) {
      return;
    }
    this.setWord(0x58CC, 0x70DA);
    var l = memory[0x2E91], h = (memory[0x2E92]-1) & 0xFF;
    if (h < 0x04) {
      memory[0x0090] = l >> 2;
      memory[0x0091] = h;
      this.mark6F4F();
      l = memory[0x0040];
      h = memory[0x0041];
      if (h < 0x18) {
        return;
      }
      h = (h-0x10) & 0xFF;
      l = (l+0x04) & 0xFF;
    }
    memory[0x2E91] = l;
    memory[0x2E92] = h;
    memory[0x0090] = l;
    memory[0x0091] = h;
    this.sprite6021(0x00);
  } // bubble52AF

  /**
   * ★ `$52F4`: the figure of room 1 at `$67A8`, two sprites wide — the
   * phase of the sequence `($52F2)` and the same mirrored beside it.
   */
  figure52F4() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x7126);
    this.setWord(0x0090, 0x67A8);
    var a = this.phase4F89(0x52F2);
    this.sprite6021(a);
    memory[0x0090] = (memory[0x0090]+0x14) & 0xFF;
    this.mirrored(a);
  } // figure52F4

  /**
   * ★ `$5321`: the figure of room 26 at `$6880` — two phases of two passes
   * (`$5320`) and the other one mirrored beside it; once freed (`$007B`)
   * the sprite 2 there.
   */
  figure5321() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x7120);
    this.setWord(0x0090, 0x6880);
    var a = (memory[0x5320]+1) & 0x03;
    memory[0x5320] = a;
    a >>= 1;
    this.sprite6021(a);
    memory[0x0090] = (memory[0x0090]+0x14) & 0xFF;
    if (memory[0x007B] !== 0) {
      this.sprite6021(0x02);
      return;
    }
    this.mirrored(a ^ 0x01);
  } // figure5321

  /**
   * ★ `$5361`: the figure of room 17 at `$6060`, two sprites wide (the
   * set `$7114`): it looks where Wally is unless he carries the object
   * `$13`; while a life is being lost, the sequence `($53B0)`.
   */
  figure5361() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x7114);
    this.setWord(0x0090, 0x6060);
    var b = 0x00;
    if (memory[0x005B] !== 0) {
      b = this.phase4F89(0x53B0);
    } else if (memory[0x2E7C] !== 0x13 && memory[0x2E7B] !== 0x13) {
      b = 0x04;
      if (memory[0x0040] >= 0x90) {
        b = 0x02;
        if (memory[0x0040] >= 0xB8) {
          b = 0x00;
        }
      }
    }
    this.sprite6021(b);
    memory[0x0090] = 0x70;
    this.sprite6021((b+1) & 0xFF);
  } // figure5361

  /**
   * ★ `$53B2`: the drop of room 12 (`$2E83`: its point and line) falls a
   * line a pass to the line `$69`, lies there three passes (`$2E85`, its
   * sprite) and starts again from the line 0. Near Wally it says so
   * (`$0074`).
   */
  drop53B2() {
    var memory = this.memory;
    memory[0x0074] = 0x00;
    this.setWord(0x58CC, 0x7156);
    var l = memory[0x2E83], h = memory[0x2E84];
    if (h !== 0x69) {
      h = (h+1) & 0xFF;
      memory[0x2E84] = h;
    } else {
      var a = (memory[0x2E85]+1) & 0xFF;
      memory[0x2E85] = a;
      if (a === 0x03) {
        memory[0x0090] = l >> 2;
        memory[0x0091] = h;
        this.mark6F4F();
        memory[0x2E85] = 0x00;
        memory[0x2E84] = 0x00;
        return;
      }
    }
    memory[0x0090] = l;
    memory[0x0091] = h;
    this.sprite6021(memory[0x2E85]);
    a = this.close5825((h << 8) | l, this.word(0x0040));
    if (a !== 0) {
      memory[0x0074] = a;
    }
  } // drop53B2

  /**
   * ★ `$53FF`: with the object `$13` in a pocket — room 17 — the sprite of
   * the set `$70E8` at the point `$64`, its line `$53FE` going between
   * `$4F` and `$4E`.
   */
  sprite53FF() {
    var memory = this.memory;
    if (memory[0x2E7C] !== 0x13 && memory[0x2E7B] !== 0x13) {
      return;
    }
    this.setWord(0x58CC, 0x70E8);
    memory[0x53FE] ^= 0x01;
    this.setWord(0x0090, this.word(0x53FD));
    this.sprite6021(0x00);
  } // sprite53FF

  /**
   * ★ `$5424`: the creature of room 6, two sprites wide (`$5422`: its
   * point and line), coming from the left 4 points a pass. With the
   * object 3 in a pocket it is thrown back to the point 7 or `$0B`; when
   * it gets to Wally it takes a life, he is put at the point `$B6` and it
   * starts again from 8. While a life is being lost it stands.
   */
  creature5424() {
    var memory = this.memory;
    memory[0x0090] = memory[0x5422] >> 2;
    memory[0x0091] = memory[0x5423];
    this.mark6F4F();
    memory[0x0090] = (memory[0x0090]+0x05) & 0xFF;
    this.mark6F4F();
    var l = memory[0x5422];
    if (memory[0x005B] === 0) {
      if (memory[0x2E7C] === 0x03 || memory[0x2E7B] === 0x03) {
        memory[0x5422] = ((this.random4F71() & 0x04)+0x07) & 0xFF;
      }
      l = memory[0x5422];
      if (memory[0x0040] < ((l+0x04) & 0xFF)) {
        memory[0x005B] = 0x01;
        this.caught();
        memory[0x0040] = 0xB6;
        memory[0x5422] = 0x08;
        l = 0x08;
      }
      l = (l+0x04) & 0xFF;
    }
    memory[0x5422] = l;
    memory[0x0090] = l;
    memory[0x0091] = memory[0x5423];
    this.setWord(0x58CC, 0x7168);
    this.sprite6021(0x00);
    memory[0x0090] = (memory[0x0090]+0x14) & 0xFF;
    this.mirrored(0x00);
  } // creature5424

  /**
   * ★ `$54B4`: the animal of the rooms 1, 29 and 30 (`$2E8D`: its point
   * and line; `$2E8F`: where in the list `$55BD` it is), two sprites wide.
   * With the object 7 in a pocket it goes away from Wally a point a pass,
   * and over an edge into the next room of its list. In the
   * room of the figure `$504E` (`$0082`) it spits by the sequence
   * `($54B2)` — the sound `$0003` — and what it spits, between the points
   * `$26` and `$56`, says so (`$0073`).
   */
  creature54B4() {
    var memory = this.memory;
    memory[0x0073] = 0x00;
    var de = this.word(0x2E8F);
    if (memory[0x0062] !== memory[de]) {
      return;
    }
    memory[0x0090] = ((memory[0x2E8D]+0x0C) & 0xFF) >> 2;
    memory[0x0091] = (memory[0x2E8E]+0x0C) & 0xFF;
    this.mark6F67();
    if (memory[0x2E7B] === 0x07 || memory[0x2E7C] === 0x07) {
      var b = memory[0x2E8D];
      b = (memory[0x0040] < b ? b+1 : b-1) & 0xFF;
      if (b >= 0xDA) {
        de = (de+1) & 0xFFFF;
        if (memory[de] !== 0xFF) {
          this.left54B4();
          this.moved558F(0x0F, de);
          return;
        }
      } else if (b < 0x0C) {
        de = (de-1) & 0xFFFF;
        if (memory[de] !== 0xFF) {
          this.left54B4();
          this.moved558F(0xD2, de);
          return;
        }
      } else {
        this.moved558F(b, de);
      }
    }
    // `$55B2`
    this.setWord(0x58CC, 0x70DC);
    de = this.word(0x2E8D);
    var e = de & 0xFF, d = de >> 8;
    if (memory[0x0082] !== 0) {
      if (this.phase4F89(0x54B2) !== 0) {
        memory[0x0090] = (e+0x08) & 0xFF;
        memory[0x0091] = (d+0x0D) & 0xFF;
        this.sprite603F(0x04);
        memory[0x0003] = 0x1F;
        if (e >= 0x26 && e < 0x56) {
          memory[0x0073] = 0x01;
        }
      }
    }
    this.setWord(0x0090, de);
    this.sprite6021(0x00);
    memory[0x0090] = (e+0x10) & 0xFF;
    this.sprite6021(0x01);
  } // creature54B4

  /** the two halves of the animal `$54B4` shown again where it leaves the room */
  left54B4() {
    var memory = this.memory;
    memory[0x0090] = memory[0x2E8D] >> 2;
    memory[0x0091] = memory[0x2E8E];
    this.mark6F4F();
    memory[0x0090] = (memory[0x0090]+0x05) & 0xFF;
    this.mark6F4F();
  } // left54B4

  /**
   * ★ `$558F`: the animal `$54B4` at the point A, its place in the list
   * DE; two rectangles to show again.
   */
  moved558F(a, de) {
    var memory = this.memory;
    memory[0x2E8D] = a;
    this.setWord(0x2E8F, de);
    memory[0x0090] = ((a >> 2)+0x02) & 0xFF;
    var h = (memory[0x2E8E]+0x0D) & 0xFF;
    memory[0x0091] = h;
    this.mark6F4F();
    memory[0x0091] = (h+0x10) & 0xFF;
    this.mark6F4F();
  } // moved558F

  /**
   * ★ `$56EA`: the wanderer drawn — when Wally is in the room he is in
   * (`$2E97`): the arrow that gets near him is taken away and turns him
   * round; his phase by his point and the way he goes, mirrored when he
   * goes to the right. He touches twice a pass.
   */
  wanderer56EA() {
    var memory = this.memory;
    if (memory[0x0062] !== memory[this.word(0x2E97)]) {
      return;
    }
    this.setWord(0x58CC, 0x7152);
    if (memory[0x007A] !== 0) {
      var de = this.word(0x0083);
      if (this.close5825(this.word(0x2E99), de) !== 0) {
        memory[0x0090] = (de & 0xFF) >> 2;
        memory[0x0091] = de >> 8;
        this.mark6F4F();
        memory[0x007A] = 0x00;
        memory[0x2E9B] = (-memory[0x2E9B]) & 0xFF;
        memory[0x007C] = 0x14;
      }
    }
    this.setWord(0x0090, this.word(0x2E99));
    var h = memory[0x2E99] & 0x02;
    var back = (memory[0x2E9B] & 0x80) !== 0;
    if (back) {
      h ^= 0x02;
    }
    var a = h >> 1;
    memory[0x006A] = a;
    if (back) {
      this.sprite603F(a);
    } else {
      this.mirror583A(a);
      this.sprite628A(a);
      this.mirror583A(a);
    }
    this.touch33ED();
    this.touch33ED();
  } // wanderer56EA

  /**
   * ★ `$5767`: the stream of room 14 while it runs (`$006D`, counted
   * down): seven sprites one above another at the point `$90`, mirrored
   * every four passes; when it stops, the seven places are shown again.
   */
  stream5767() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x716C);
    var a = memory[0x006D];
    if (a === 0) {
      memory[0x007E] = 0x00;
      return;
    }
    a = (a-1) & 0xFF;
    memory[0x006D] = a;
    if (a === 0) {
      var hl = 0x0224;
      for (var b = 0x07; b > 0; b--) {
        this.setWord(0x0090, hl);
        this.mark6F4F();
        hl = (hl+0x1000) & 0xFFFF;
      }
      return;
    }
    this.column5792(0x0290, a);
  } // stream5767

  /** ★ `$57C8`: the stream of room 20, always running (its count `$57DA`). */
  stream57C8() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x716C);
    var a = (memory[0x57DA]+1) & 0xFF;
    memory[0x57DA] = a;
    this.column5792(0x0A90, a);
  } // stream57C8

  /** ★ `$5792`: seven sprites 0 from HL down, 16 lines apart — mirrored when the bit 2 of A is set. */
  column5792(hl, a) {
    var memory = this.memory;
    var b;
    memory[0x007E] = 0x01;
    if ((a & 0x04) === 0) {
      for (b = 0x07; b > 0; b--) {
        this.setWord(0x0090, hl);
        this.sprite6021(0x00);
        hl = (hl+0x1000) & 0xFFFF;
      }
      return;
    }
    this.mirror5858(0x00);
    for (b = 0x07; b > 0; b--) {
      this.setWord(0x0090, hl);
      this.sprite62A8(0x00);
      hl = (hl+0x1000) & 0xFFFF;
    }
    this.mirror5858(0x00);
  } // column5792

  /**
   * ★ `$57EB`: the four of room 2 (the table `$57DB`: point, line, phase,
   * wait) — each waits its count of passes hidden (the phase 0), then
   * goes through the phases 1 to 6 and waits `$32` passes again.
   */
  four57EB() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x70F8);
    var hl = 0x57DB;
    for (var b = 0x04; b > 0; b--) {
      memory[0x0090] = memory[hl];
      memory[0x0091] = memory[hl+1];
      var a = memory[hl+2];
      this.sprite6021(a);
      if (a !== 0) {
        a = (a+1) & 0xFF;
        if (a === 0x07) {
          memory[hl+2] = 0x00;
          memory[hl+3] = 0x32;
        } else {
          memory[hl+2] = a;
        }
      } else {
        memory[hl+3] = (memory[hl+3]-1) & 0xFF;
        if (memory[hl+3] === 0) {
          memory[hl+2] = 0x01;
        }
      }
      hl += 4;
    }
  } // four57EB

  // ------------------------------------------- the rooms before Wally

  /**
   * ★ `$4515`: room 1 — the counted print of `$0089` (a stream going down
   * the panel, the last step a print of its own and `$00AF`), the figure
   * `$52F4`, the animal and the wanderer, the running text 1.
   */
  room4515() {
    var memory = this.memory;
    var a = memory[0x0089];
    if (a !== 0) {
      var b = a;
      a = (a+1) & 0xFF;
      if (a === 0x0F) {
        memory[0x00AF] = 0x01;
        memory[0x0089] = 0x00;
        this.print36AA(0x0E05, 0x0D55);
        return;
      }
      memory[0x0089] = a;
      this.print36AA((b << 8) | 0x04, 0x450F);
    }
    this.figure52F4();
    this.pair4509();
    this.text4A3A(0x01);
  } // room4515

  /**
   * ★ `$4549`: room 4 — the running text 0, the target, and what comes
   * down at the point `$D8` (`$0085`: its line, from `$10` to `$64`).
   */
  room4549() {
    var memory = this.memory;
    this.setWord(0x0090, 0x4835);
    this.mark6F67();
    this.text4A3A(0x00);
    this.target50A9();
    var a = memory[0x0085];
    if (a === 0x64) {
      return;
    }
    if (a === 0) {
      a = 0x10;
    } else {
      a = (a+1) & 0xFF;
      memory[0x0085] = a;
    }
    this.setWord(0x58CC, 0x7146);
    memory[0x0090] = 0xD8;
    memory[0x0091] = a;
    this.sprite603F(0x00);
  } // room4549

  /**
   * ★ `$457A`: room 19 — five pairs of sprites of the set `$70DC`, and
   * with both flags (`$0085`, `$0086`) **the end of the game** `$32F2`.
   */
  room457A() {
    var memory = this.memory;
    this.setWord(0x58CC, 0x70DC);
    var places = [0x2828, 0x0848, 0x1878, 0x08B8, 0x38C8, 0x283C, 0x085C, 0x188C, 0x08CC, 0x38DC];
    for (var i = 0; i < places.length; i++) {
      this.setWord(0x0090, places[i]);
      this.sprite6021(i < 5 ? 0x00 : 0x01);
    }
    if (memory[0x0085] === 0 || memory[0x0086] === 0) {
      return;
    }
    this.finished32F2();
  } // room457A

  /** ★ `$45E9`: room 8 — Wally's jump cleared, and the shaft `$45ED`. */
  room45E9() {
    this.memory[0x003D] = 0x00;
    this.room45ED();
  } // room45E9

  /** ★ `$45ED`: the rooms 9 to 11 — the limits `$54`-`$A8`, the rope at `$A4`, the creatures `$4F27`. */
  room45ED() {
    this.setWord(0x2E86, 0xA854);
    this.rope4D1F(0xA4);
    this.swarm4F27();
  } // room45ED

  /** ★ `$45FC`: room 12 — the limits, the rope, the drop and the creatures `$4EDB`. */
  room45FC() {
    this.setWord(0x2E86, 0xA854);
    this.rope4D1F(0xA4);
    this.drop53B2();
    this.swarm4EDB();
  } // room45FC

  /** ★ `$460E`: room 14 — the stream drawn and carrying. */
  room460E() {
    this.stream5767();
    this.stream4D64();
  } // room460E

  /** ★ `$4614`: room 15 — the running text 7 and the creatures `$4FDA`. */
  room4614() {
    this.text4A3A(0x07);
    this.swarm4FDA();
  } // room4614

  /**
   * ★ `$461C`: room 16 — the running text 5 until `$0086`; the device:
   * until it is made safe (`$00C0` = `$0A`) Wally between the points
   * `$3A` and `$AC` loses a life with a noise of its own and is put out
   * of it, to the nearer side; the fire, three places shown again and the
   * sprite `$50D0` until `$0086`.
   */
  room461C() {
    var memory = this.memory;
    if (memory[0x0086] === 0) {
      this.text4A3A(0x05);
    }
    var x = memory[0x0040];
    if (memory[0x00C0] !== 0x0A && x >= 0x3A && x < 0xAC) {
      this.caught();
      memory[0x0040] = x >= 0x74 ? 0xC8 : 0x22;
      this.noise61AB();
      memory[0x005B] = 0x01;
    }
    this.device506B();
    this.fire5012();
    this.setWord(0x0090, 0x381E);
    this.mark6F4F();
    this.setWord(0x0090, 0x601E);
    this.mark6F4F();
    this.setWord(0x0090, 0x6C2F);
    this.mark6F4F();
    if (memory[0x0086] !== 0) {
      return;
    }
    this.sprite50D0();
  } // room461C

  /**
   * ★ `$4686`: room 17 — the running text 4 and the figure; without the
   * object `$13` Wally between the points `$52` and `$74` loses a life
   * and is put at `$88`.
   */
  room4686() {
    var memory = this.memory;
    this.sprite53FF();
    this.setWord(0x0090, 0x4F19);
    this.mark6F4F();
    this.text4A3A(0x04);
    this.figure5361();
    if (memory[0x2E7C] === 0x13 || memory[0x2E7B] === 0x13) {
      return;
    }
    var x = memory[0x0040];
    if (x < 0x52 || x >= 0x74) {
      return;
    }
    this.caught();
    memory[0x0040] = 0x88;
    memory[0x005B] = 0x01;
  } // room4686

  /** ★ `$46C5`: room 20 — the creature `$510F`, the limits `$50`-`$E4`, the stream carrying and drawn. */
  room46C5() {
    this.creature510F();
    this.setWord(0x2E86, 0xE450);
    this.stream4D64();
    this.stream57C8();
  } // room46C5

  /** ★ `$46D5`: room 21 — the running text 2 while it is dark (`$0078`). */
  room46D5() {
    if (this.memory[0x0078] !== 0) {
      return;
    }
    this.text4A3A(0x02);
  } // room46D5

  /** ★ `$46DF`: room 22 — the limits `$04`-`$70`. */
  room46DF() {
    this.setWord(0x2E86, 0x7004);
  } // room46DF

  /** ★ `$46E7`: room 18 — the bubble, the creatures `$51E8`, swimming and no jumping. */
  room46E7() {
    this.bubble52AF();
    this.swarm51E8();
    this.memory[0x006B] = 0x01;
    this.memory[0x006C] = 0x01;
  } // room46E7

  /**
   * ★ `$46F6`: room 23 — full of water: the bubble, the creatures
   * `$51B4`, swimming; the water going out (`$2E8C`): `$2EEF` takes eight
   * lines of it a pass and Wally walks.
   */
  room46F6() {
    var memory = this.memory;
    this.bubble52AF();
    var a;
    if (memory[0x2E8C] !== 0) {
      this.level2EEF();
      a = 0x00;
      memory[0x0059] = a;
    } else {
      this.swarm51B4();
      a = 0x01;
    }
    memory[0x006B] = a;
    memory[0x006C] = a;
  } // room46F6

  /**
   * ★ `$2EEF`: the water of room 23 eight lines lower (`$2E8C`, up to
   * `$82`) — the lines `$31BD` takes it out of at the top of the next
   * pass (`$0094`).
   */
  level2EEF() {
    var memory = this.memory;
    var a = (memory[0x2E8C]+0x08) & 0xFF;
    if (a >= 0x82) {
      return;
    }
    memory[0x2E8C] = a;
    memory[0x0094] = a;
  } // level2EEF

  /** ★ `$4714`: room 24 — the running text 8, the three sprites, the limits `$04`-`$DC`, what falls. */
  room4714() {
    this.text4A3A(0x08);
    this.three5172();
    this.setWord(0x2E86, 0xDC04);
    this.memory[0x006B] = 0x00;
    this.memory[0x006C] = 0x00;
    this.swarm5268();
  } // room4714

  /** ★ `$472D`: room 25 — the running text 6. */
  room472D() {
    this.text4A3A(0x06);
  } // room472D

  /**
   * ★ `$4732`: room 26 — the figure, the running text 3 once it is freed,
   * three pairs of sprites; with the object 9 the way is open (the left
   * limit 4); without it Wally on the floor is kept on his side of the
   * point `$4A` — and on the far side he sinks (`$0079`).
   */
  room4732() {
    var memory = this.memory;
    this.figure5321();
    if (memory[0x007B] !== 0) {
      this.text4A3A(0x03);
    }
    this.setWord(0x58CC, 0x70DC);
    var places = [0x08B0, 0x3890, 0x28D0, 0x08C4, 0x38A4, 0x28E4];
    for (var i = 0; i < places.length; i++) {
      this.setWord(0x0090, places[i]);
      this.sprite6021(i < 3 ? 0x00 : 0x01);
    }
    if (memory[0x2E7B] === 0x09 || memory[0x2E7C] === 0x09) {
      memory[0x2E86] = 0x04;
      return;
    }
    if (memory[0x0041] !== 0x58) {
      return;
    }
    var b;
    if (memory[0x0040] >= 0x4A) {
      b = 0x01;
      memory[0x2E86] = 0x4A;
    } else {
      b = 0x00;
      memory[0x2E86] = 0x04;
    }
    if (memory[0x0079] !== 0) {
      return;
    }
    memory[0x0079] = b;
  } // room4732

  /**
   * ★ `$47B6`: room 28 — the creature `$521A`; with the object `$10` the
   * running text 3; without it Wally left of the point `$3A` loses a life
   * and is put at `$50`.
   */
  room47B6() {
    var memory = this.memory;
    this.creature521A();
    if (memory[0x2E7C] === 0x10 || memory[0x2E7B] === 0x10) {
      this.text4A3A(0x03);
      return;
    }
    if (memory[0x0040] >= 0x3A) {
      return;
    }
    this.caught();
    memory[0x005B] = 0x01;
    memory[0x0040] = 0x50;
  } // room47B6

  /** ★ `$47E8`: room 30 — the three sprites, the figure, the animal and the wanderer. */
  room47E8() {
    this.three5177();
    this.figure504E();
    this.pair4509();
  } // room47E8

  // -------------------------------------------- the rooms after Wally

  /** the count of the sprites `$6EFC` up by n: the pass's delay shorter */
  busy(n) {
    this.memory[0x6EFC] = (this.memory[0x6EFC]+n) & 0xFF;
  } // busy

  /** ★ `$482F`: room 0 — the stream `$05F4` into the buffer at the row 6, the column `$0D`. */
  scenery482F() {
    this.busy(0x02);
    this.queue6DAB(0x05F4, 0x06, 0x0D);
  } // scenery482F

  /** ★ `$4839`: room 4 — the stream `$05F4` at the row 6, the column 3. */
  scenery4839() {
    this.busy(0x02);
    this.queue6DAB(0x05F4, 0x06, 0x03);
  } // scenery4839

  /** ★ `$4867`: room 5 — the eight streams of the table `$4847`. */
  scenery4867() {
    this.busy(0x08);
    this.table5E90(0x4847, 0x08, 0x00);
  } // scenery4867

  /** ★ `$4876`: room 6 — the stream `$0C40` at the row `$0C`, the column `$0A`. */
  scenery4876() {
    this.busy(0x01);
    this.queue6DAB(0x0C40, 0x0C, 0x0A);
  } // scenery4876

  /** ★ `$4883`: room 13 — the stream `$0C40` at the row `$0C`, the column 9. */
  scenery4883() {
    this.busy(0x01);
    this.queue6DAB(0x0C40, 0x0C, 0x09);
  } // scenery4883

  /** ★ `$4888`: room 20 — the stream `$0E65` at the row 6, the column `$0A`. */
  scenery4888() {
    this.queue6DAB(0x0E65, 0x06, 0x0A);
  } // scenery4888

  /** ★ `$4891`: room 21 — while it is dark (`$0078`), the sprite of the set `$70E6` at `$6850`. */
  scenery4891() {
    if (this.memory[0x0078] !== 0) {
      return;
    }
    this.setWord(0x58CC, 0x70E6);
    this.setWord(0x0090, 0x6850);
    this.sprite6021(0x00);
  } // scenery4891

  /** ★ `$48A6`: room 25 — the stream `$074C` at the row 4, the column 6. */
  scenery48A6() {
    this.busy(0x06);
    this.queue6DAB(0x074C, 0x04, 0x06);
  } // scenery48A6

  /** ★ `$48C6`: room 29 — the stream `$05F4` at the row 7, the column `$0B`, and the four streams of the table `$48B6`. */
  scenery48C6() {
    this.queue6DAB(0x05F4, 0x07, 0x0B);
    this.busy(0x08);
    this.table5E90(0x48B6, 0x04, 0x00);
  } // scenery48C6

  // ------------------------------------------------------------ the ends

  /**
   * ★ `$2E9F`: the percentage — three for every part solved (`$003B`),
   * four more from `$50` on — in three digits 16 x 16 in the pen 1, from
   * the cell D, E on.
   */
  percent2E9F(d, e) {
    var a = (this.memory[0x003B]*3) & 0xFF;
    if (a >= 0x50) {
      a = (a+0x04) & 0xFF;
    }
    var divisors = [0x64, 0x0A, 0x01];
    for (var i = 0; i < 3; i++) {
      var h = 0x2F;
      var carry;
      do {
        h++;
        carry = a < divisors[i];
        a = (a-divisors[i]) & 0xFF;
      } while (!carry);
      a = (a+divisors[i]) & 0xFF;
      this.char2DD4(h, d, e, 0x01);
      e = (e+1) & 0xFF;
    }
  } // percent2E9F

  /**
   * ★ `$3040`: a stream 16 x 16, the percentage at the row `$2A`, and the
   * wait for a key (`$5EA4`) before the title (`$305A`).
   */
  end3040(hl, d, e, c, reason) {
    this.setVector(RoomRenderer.CHAR_DOUBLE);
    this.print5F11(hl, d, e, c);
    this.percent2E9F(0x2A, 0x0C);
    this.setVector(RoomRenderer.CHAR_SCREEN);
    if (this.onEnd) {
      this.onEnd(reason);
    }
    this.exit(reason);
  } // end3040

  /**
   * ★ `$3035`: the last life lost — the screen cleared and `DEAD-E-POOS!
   * WITH YOUR HELP THE NATIVES WILL HAVE A BIG FEAST TONIGHT- WILMA &
   * HERBERT! YOU SOLVED nn%`.
   */
  over3035() {
    this.clear5ED3();
    this.end3040(0x2FC3, 0x00, 0x02, 0x01, 'gameOver');
  } // over3035

  /**
   * ★ `$32F2`: the game finished — the screen cleared, the stream `$04FA`
   * at the row `$13`, `CONGRATULATIONS!` 16 x 16 printed 81 times, each
   * time in the next of the 16 pens; then the sprite of the set `$7170`
   * carried along the line `$68` from the point `$94` to `$E6`, two
   * points a step, straight on the screen; then `YOU SOLVED nn%`.
   */
  finished32F2() {
    this.ending = 'solved';
    this.clear5ED3();
    this.print5F11(0x04FA, 0x13, 0x00, 0x0F);
    var c = 0x00;
    for (var b = 0x51; b > 0; b--) {
      c = (c+1) & 0x0F;
      this.print600F(0x32DF, 0x01, 0x00, c);
      this.wait32D7(0x05DC);
    }
    this.setWord(0x58CC, 0x7170);
    var hl = 0x6894;
    do {
      this.setWord(0x0090, hl);
      this.sprite63A7(0x00);
      this.wait32D7(0x0DAC);
      hl = (hl & 0xFF00) | ((hl+0x02) & 0xFF);
    } while ((hl & 0xFF) < 0xE8);
    // ★ the pen is the register C as the delay leaves it: nought
    this.end3040(0x3025, 0x2A, 0x01, 0x00, 'solved');
  } // finished32F2

} // GameRules

if (typeof self !== 'undefined') { self.GameRules = GameRules; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameRules; }
