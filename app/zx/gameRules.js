// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) and GameLogic (gameLogic.js) loaded before it
// begin code

/**
 * The original's whole game over the original's memory: the main loop of
 * {@link GameLogic} with **the rooms' own routines** and the two ends of
 * the game.
 *
 * ★ Every room has two routines, called every pass and once while the
 * room is being built: one before Wally is drawn (the table `$E6D8`,
 * `$CE73`) and one after him (the table `$E69A`, `$CE83`). They are the
 * animals and the devices of the game, and they are also everything that
 * takes a life (`$F6C6`), lets Wally climb and swim (`$F6D6`), sets the
 * limits of his walking (`$B93F`) and starts the running text (`$D39D`).
 * 40 addresses are in the two tables; a method here is one routine of the
 * original, named by its address, as everywhere in the conversion.
 *
 * What moves is built of a few common pieces:
 *
 * - `$D8BE` / `$D862`: a list of creatures — point, line and their steps —
 *   copied to `$FF5E` when the room is entered and bounced between four
 *   limits
 * - `$D99D`: a sequence of phases with a pointer of its own; `$FF` goes
 *   back to the start, `$FE n` waits at the phase before it while the
 *   chance is below n
 * - `$BD62`: the creature just drawn at `($F6F7)` touches Wally — the
 *   18th touch takes a life
 * - `$E0CD`: two points closer than 13 points and 13 lines
 *
 * ★ **The chance** is the register R (`$D985`: a seed at `$B942`
 * multiplied by 41, XORed with R). The seed is the original's;
 * `onRandom()` stands for R — the worker has a seeded generator there,
 * the tools the bytes the original drew.
 *
 * ★ **The delays**: a room with nothing to draw waits (`$CFC3`, 1 150
 * turns of the loop `$BC35`), so that the game runs as fast everywhere.
 * `onDelay(turns)` is told; the remake's tick is constant anyway.
 *
 * ★ **The ends**: the last life lost — `$BB90`, the screen `DEAD-E-POOS!`
 * with the percentage, `ended` = 'gameOver'; and the game finished —
 * `$BC6E` from the routine of room 19, `CONGRATULATIONS!` in 200 colours,
 * a sprite carried across the screen and `YOU SOLVED nn%`, `ended` =
 * 'solved'. Both wait for a key (`$A4B0`) and go to the menu; the pass
 * stops at that wait (`onEnd()`), with the screen as the original shows
 * it. While `$BC6E` runs `ending` is 'solved' and every delay is a
 * picture.
 *
 * tools/matchrules.mjs holds every pass against the original running
 * with no patch of its code (tools/tracerules.py): whole games, the
 * recording RZX of the whole game among them.
 */
class GameRules extends GameLogic {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    // the register R at `LD A,R`: a function returning a byte
    this.onRandom = null;
    // a delay of the original: the turns of the loop `$BC35`
    this.onDelay = null;
    // the original waits for a key on a screen of the end
    this.onEnd = null;
    // 'solved' while the sequence of the end `$BC6E` runs
    this.ending = false;
    var rules = this;
    var table = {
      0xCF42: this.roomCF42, 0xCF79: this.roomCF79, 0xCF7F: this.swarmDAF6, 0xCF82: this.roomCF82,
      0xCFB6: this.roomCFB6, 0xCFC3: this.delayCFC3, 0xCFC9: this.emptyD196, 0xCFCA: this.creatureDDEF,
      0xCFCD: this.roomCFCD, 0xCFD1: this.roomCFD1, 0xCFE0: this.roomCFE0, 0xCFF2: this.roomCFF2,
      0xCFF8: this.roomCFF8, 0xCFFE: this.roomCFFE, 0xD003: this.swarmD9F6, 0xD006: this.roomD006,
      0xD046: this.roomD046, 0xD06F: this.roomD06F, 0xD07F: this.roomD07F, 0xD09E: this.roomD09E,
      0xD0A8: this.roomD0A8, 0xD0B7: this.roomD0B7, 0xD0D5: this.roomD0D5, 0xD0EE: this.roomD0EE,
      0xD0F3: this.roomD0F3, 0xD139: this.roomD139, 0xD13F: this.roomD13F, 0xD164: this.pairCF34,
      0xD167: this.roomD167,
      0xD191: this.sceneryD191, 0xD196: this.emptyD196, 0xD197: this.sceneryD197,
      0xD1C0: this.sceneryD1C0, 0xD1C8: this.sceneryD1C8, 0xD1D1: this.sceneryD1D1,
      0xD1D6: this.sceneryD1D6, 0xD1DF: this.sceneryD1DF, 0xD1F4: this.sceneryD1F4,
      0xD1FD: this.sceneryD1FD, 0xD22E: this.sceneryD22E
    };
    Object.keys(table).forEach(function(address) { rules.routines[address] = table[address]; });
  } // constructor

  /**
   * ★ `$CE73` / `$CE9B`: the routine of a room. An address that is not a
   * routine of the original is an error, not an empty routine.
   */
  routine(address) {
    var routine = this.routines[address];
    if (!routine) {
      throw new Error('GameRules: no routine of a room at $'+address.toString(16));
    }
    routine.call(this);
  } // routine

  /** ★ `$D196`: RET */
  emptyD196() {
  } // emptyD196

  // ---------------------------------------------------- chance and time

  /**
   * ★ `$D985`: the chance — the seed `($B942)` times 41, and the register
   * R XORed with both its bytes.
   * @returns {number} A byte.
   */
  randomD985() {
    var hl = (this.word(0xB942)*41) & 0xFFFF;
    this.setWord(0xB942, hl);
    var r = this.onRandom ? this.onRandom() & 0xFF : 0x00;
    return (r ^ (hl & 0xFF) ^ (hl >> 8)) & 0xFF;
  } // randomD985

  /**
   * ★ `$BC35`: a delay — BC turns of a loop of 41 T-states.
   */
  delayBC35(bc) {
    if (this.onDelay) {
      this.onDelay(bc);
    }
  } // delayBC35

  /** ★ `$CFC3`: the delay of a room with nothing to draw */
  delayCFC3() {
    this.delayBC35(0x047E);
  } // delayCFC3

  // --------------------------------------------------------- the pieces

  /**
   * ★ `$D39D`: starts the running text A (the table `$D2A7`: its length
   * and its characters) unless one runs.
   */
  textD39D(a) {
    var memory = this.memory;
    // the remake's own: what the display's running text goes by
    this.textAsked = a;
    if (memory[0xF6C5] !== 0) {
      return;
    }
    var hl = this.word((0xD2A7+a*2) & 0xFFFF);
    memory[0xF6C5] = memory[hl];
    this.setWord(0xB937, (hl+1) & 0xFFFF);
    memory[0xB936] = 0x00;
  } // textD39D

  /**
   * ★ `$A43D`: B streams printed, each at its cell — a table of four
   * bytes: the column, the row, the stream.
   */
  tableA43D(hl, b) {
    var memory = this.memory;
    for (; b > 0; b--) {
      this.print(this.word((hl+2) & 0xFFFF), memory[(hl+1) & 0xFFFF], memory[hl], this.c);
      hl = (hl+4) & 0xFFFF;
    }
  } // tableA43D

  /**
   * ★ `$E0CD`: whether the points HL and DE are closer than 13 points and
   * 13 lines.
   * @returns {number} 1 or 0.
   */
  closeE0CD(hl, de) {
    if ((((hl & 0xFF)-(de & 0xFF)-0x0D) & 0xFF) < 0xE6) {
      return 0;
    }
    if ((((hl >> 8)-(de >> 8)-0x0D) & 0xFF) < 0xE6) {
      return 0;
    }
    return 1;
  } // closeE0CD

  /**
   * ★ `$BD62`: the creature drawn at `($F6F7)` and Wally — when it is in
   * his picture, the count `$F6D1` goes up, and the 18th touch takes a
   * life (`$F6C6`).
   */
  touchBD62() {
    var memory = this.memory;
    if (memory[0xF6C6] !== 0) {
      return;
    }
    if (((memory[0xF6F7]-memory[0xF6AB]-0x0D) & 0xFF) < 0xE6) {
      return;
    }
    if (((memory[0xF6F8]-memory[0xF6AC]-0x1C) & 0xFF) < 0xD6) {
      return;
    }
    var count = (memory[0xF6D1]+1) & 0xFF;
    memory[0xF6D1] = count;
    if (count < 0x12) {
      return;
    }
    memory[0xF6D1] = 0x00;
    memory[0xF6C6] = 0x01;
  } // touchBD62

  /**
   * ★ `$D8BE`: the creatures of a room — the header at IX is the length
   * of their list, where it is kept, their four limits and their count.
   * The list is copied to `$FF5E` once, when the room is entered
   * (`$F6AA`).
   * @returns {Object} {b: the count, iy: the limits}; the list is at `$FF5E`.
   */
  creaturesD8BE(ix) {
    var memory = this.memory;
    if (memory[0xF6AA] === 0) {
      memory[0xF6AA] = 0x01;
      var from = this.word((ix+1) & 0xFFFF);
      // LDIR with B nought: the length is the byte
      var length = memory[ix] === 0 ? 0x10000 : memory[ix];
      for (var i = 0; i < length; i++) {
        memory[(0xFF5E+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
      }
    }
    return {b: memory[(ix+5) & 0xFFFF], iy: this.word((ix+3) & 0xFFFF)};
  } // creaturesD8BE

  /**
   * ★ `$D862`: a creature a step on — the point, the line and their steps
   * at IX; a step out of the limits at IY (the point: below `(IY+0)` and
   * not below `(IY+1)`; the line: not below `(IY+2)` and below `(IY+3)`)
   * is taken all the same and turns the step round. `$F6AD` says which
   * turned: 1 the point, 2 the line. The place goes to `($F6F7)`.
   * @returns {number} The place: the line in the high byte.
   */
  stepD862(ix, iy) {
    var memory = this.memory;
    memory[0xF6AD] = 0x00;
    var e = memory[(ix+2) & 0xFFFF], d = memory[(ix+3) & 0xFFFF];
    var l = (memory[ix]+e) & 0xFF;
    if (l >= memory[iy] || l < memory[(iy+1) & 0xFFFF]) {
      memory[(ix+2) & 0xFFFF] = (-e) & 0xFF;
      memory[0xF6AD] = 0x01;
    }
    var h = (memory[(ix+1) & 0xFFFF]+d) & 0xFF;
    if (h < memory[(iy+2) & 0xFFFF] || h >= memory[(iy+3) & 0xFFFF]) {
      memory[(ix+3) & 0xFFFF] = (-d) & 0xFF;
      memory[0xF6AD] = (memory[0xF6AD]+0x02) & 0xFF;
    }
    memory[(ix+1) & 0xFFFF] = h;
    memory[ix] = l;
    memory[0xF6F7] = l;
    memory[0xF6F8] = h;
    return (h << 8) | l;
  } // stepD862

  /**
   * ★ `$D99D`: the next phase of a sequence — HL is where its pointer is
   * kept. `$FF nn`: the pointer goes back to nn and the phase there is
   * given without moving on. `$FE n v`: while the chance is below n the
   * phase before the `$FE` is given and the pointer stays; then v.
   * @returns {number} The phase.
   */
  phaseD99D(hl) {
    var memory = this.memory;
    var de = this.word(hl);
    var a = memory[de];
    de = (de+1) & 0xFFFF;
    if (a == 0xFF) {
      var bc = this.word(de);
      this.setWord(hl, bc);
      return memory[bc];
    }
    if (a == 0xFE) {
      if (this.randomD985() < memory[de]) {
        return memory[(de-2) & 0xFFFF];
      }
      de = (de+1) & 0xFFFF;
      a = memory[de];
      de = (de+1) & 0xFFFF;
    }
    this.setWord(hl, de);
    return a;
  } // phaseD99D

  /**
   * ★ `$D744`: the rope at the point B — with up Wally is pulled up it
   * (the state 3, the phases `$0B` and `$0C`, the effect of a step);
   * without, he lets go.
   */
  ropeD744(b) {
    var memory = this.memory;
    if (memory[0xF6C6] !== 0 || memory[0xF6C4] == 0x02 || memory[0xB932] === 0 || memory[0xF6AB] != b) {
      return;
    }
    if (this.upD615() === 0) {
      if (memory[0xF6C4] != 0x03) {
        return;
      }
      memory[0xF6C4] = 0x00;
      memory[0xF6A8] = 0x00;
      memory[0xF6B6] = 0x00;
      return;
    }
    memory[0xF6C4] = 0x03;
    var a = (memory[0xB939]+1) & 0xFF;
    if (a >= 0x0D) {
      a = 0x0B;
    }
    memory[0xB939] = a;
    memory[0xF6B6] = a;
    memory[0xB941] ^= 0x01;
    this.sound(0xA741, memory[0xB941]);
  } // ropeD744

  /**
   * ★ `$D790`: the stream at the point `$8C` carries Wally up while it
   * runs (`$F6D8`) — in room 20 only up to the line `$21`.
   */
  streamD790() {
    var memory = this.memory;
    if (memory[0xF6AB] != 0x8C || memory[0xF6C6] !== 0 || memory[0xF6C4] == 0x02) {
      return;
    }
    if (memory[0xF6D8] === 0) {
      if (memory[0xF6C4] != 0x03) {
        return;
      }
    } else if (!(memory[0xF6CD] == 0x14 && memory[0xF6AC] < 0x21)) {
      memory[0xF6C4] = 0x03;
      return;
    }
    memory[0xF6C4] = 0x00;
    memory[0xF6A8] = 0x00;
    memory[0xF6B6] = 0x00;
  } // streamD790

  // ------------------------------------------------------- the creatures

  /** ★ `$CF34`: the creature of rooms 1, 29 and 30 and the wanderer */
  pairCF34() {
    this.creatureDE54();
    this.wandererDFEC();
  } // pairCF34

  /**
   * ★ `$D907`: four creatures of the set `$B550` in three phases
   * (room 12).
   */
  swarmD907() {
    var memory = this.memory;
    var list = this.creaturesD8BE(0xD901);
    var ix = 0xFF5E;
    this.setWord(RoomRenderer.SPRITES, 0xB550);
    for (var b = list.b; b > 0; b--) {
      this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      var a = (memory[ix]+1) & 0xFF;
      if (a == 0x03) {
        a = 0x00;
      }
      memory[ix] = a;
      ix = (ix+1) & 0xFFFF;
      this.spriteE1D3(a);
      this.touchBD62();
    }
  } // swarmD907

  /**
   * ★ `$D94C`: four creatures of the set `$B550` (rooms 8–11); one that
   * turned at a limit starts again from the line `$70`, going up.
   */
  swarmD94C() {
    var memory = this.memory;
    var list = this.creaturesD8BE(0xD942);
    var ix = 0xFF5E;
    this.setWord(RoomRenderer.SPRITES, 0xB550);
    for (var b = list.b; b > 0; b--) {
      this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      var a = (memory[ix]+1) & 0xFF;
      if (a >= 0x03) {
        a = 0x00;
      }
      memory[ix] = a;
      if (memory[0xF6AD] !== 0) {
        memory[(ix-3) & 0xFFFF] = 0x70;
        memory[(ix-1) & 0xFFFF] = 0xFC;
      }
      ix = (ix+1) & 0xFFFF;
      this.spriteE1D3(a);
      this.touchBD62();
    }
  } // swarmD94C

  /**
   * ★ `$D9F6`: three creatures two sprites wide, with a mask, of the set
   * `$B230` (rooms 0 and 15); each has its own sequence of phases
   * (`$D9E6`).
   */
  swarmD9F6() {
    var memory = this.memory;
    var list = this.creaturesD8BE(0xD9F0);
    var ix = 0xFF5E;
    var hl = 0xD9E6;
    this.setWord(RoomRenderer.SPRITES, 0xB230);
    for (var b = list.b; b > 0; b--) {
      var de = this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      var a = this.phaseD99D(hl);
      hl = (hl+2) & 0xFFFF;
      this.spriteE3FD(a);
      this.touchBD62();
      memory[0xF6F7] = (de+0x10) & 0xFF;
      this.touchBD62();
      this.spriteE3FD((a+1) & 0xFF);
      this.touchBD62();
    }
  } // swarmD9F6

  /**
   * ★ `$DA37`: the sprites `$B0F0` (`$60` bytes) inverted when they are
   * not as B says (`$B930`).
   */
  invertDA37(b) {
    var memory = this.memory;
    if (memory[0xB930] == b) {
      return;
    }
    memory[0xB930] ^= 0x01;
    for (var hl = 0xB0F0; hl < 0xB0F0+0x60; hl++) {
      memory[hl] ^= 0xFF;
    }
  } // invertDA37

  /** ★ `$DA28`: the fire of room 27, when it burns (`$F6BE`) */
  fireDA28() {
    if (this.memory[0xF6BE] === 0) {
      return;
    }
    this.invertDA37(0x01);
    this.fireDA5A(0x6038);
  } // fireDA28

  /** ★ `$DA4D`: the fire of room 16, until it is out (`$F6EB`) */
  fireDA4D() {
    if (this.memory[0xF6EB] !== 0) {
      return;
    }
    this.invertDA37(0x00);
    this.fireDA5A(0x6078);
  } // fireDA4D

  /** ★ `$DA5A`: the fire at HL — three phases of the set `$B0F0`, two passes each */
  fireDA5A(hl) {
    var memory = this.memory;
    this.setWord(0xF6F7, hl);
    this.setWord(RoomRenderer.SPRITES, 0xB0F0);
    var a = (memory[0xF6D4]+1) & 0xFF;
    if (a == 0x06) {
      a = 0x00;
    }
    memory[0xF6D4] = a;
    this.spriteE1D3(a >> 1);
  } // fireDA5A

  /** ★ `$DA81`: the figure of room 30 (the set `$AD50`), moving with `$F6ED` */
  figureDA81() {
    this.setWord(RoomRenderer.SPRITES, 0xAD50);
    this.setWord(0xF6B4, 0x5838);
    var a = this.memory[0xF6ED];
    if (a !== 0) {
      a = this.phaseD99D(0xDA7F);
    }
    this.spriteE34E(a);
  } // figureDA81

  /** ★ `$DA9C`: the sprite of room 16 while the object 10 is used (`$FFA9`) */
  spriteDA9C() {
    if (this.memory[0xFFA9] != 0x0A) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0xA1BD);
    this.setWord(0xF6F7, 0x58B8);
    this.spriteE1D3(this.phaseD99D(0xDAB7));
  } // spriteDA9C

  /** ★ `$DAC4`: the figure of room 4 (the set `$ACF0`) until `$F6EA` */
  figureDAC4() {
    if (this.memory[0xF6EA] !== 0) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0xACF0);
    this.setWord(0xF6B4, 0x58B8);
    this.spriteE34E(0x00);
  } // figureDAC4

  /** ★ `$DAD9`: the sprite 3 of the set `$B850` at `$78`, `$38` */
  spriteDAD9() {
    this.setWord(RoomRenderer.SPRITES, 0xB850);
    this.setWord(0xF6F7, 0x3878);
    this.spriteE1D3(0x03);
  } // spriteDAD9

  /**
   * ★ `$DAF6`: three creatures of the set `$B1D0`, two sprites high
   * (room 3); the list and the limits are those of `$D9F6`.
   */
  swarmDAF6() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0xB1D0);
    var list = this.creaturesD8BE(0xD9F0);
    var ix = 0xFF5E;
    var hl = 0xDAF0;
    for (var b = list.b; b > 0; b--) {
      this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      this.spriteE1D3(this.phaseD99D(hl));
      hl = (hl+2) & 0xFFFF;
      memory[0xF6F8] = (memory[0xF6F8]+0x10) & 0xFF;
      this.spriteE1D3(0x02);
      this.touchBD62();
    }
  } // swarmDAF6

  /**
   * ★ `$DB22`: what comes along room 20 from the right (`$B956`, four
   * points a pass, down to the point 8). At the right end it waits for
   * Wally to come low enough without the object 2 — unless the object 2
   * lies in room 20. Touching Wally it takes a life.
   */
  creatureDB22() {
    var memory = this.memory;
    var hl = this.word(0xB956);
    if ((hl & 0xFF) >= 0xC0) {
      if (memory[0xB935] == 0x02 || memory[0xB934] == 0x02 || memory[0xFF88] == 0x14 || memory[0xF6AC] >= 0x30) {
        return;
      }
    }
    var de = this.word(0xF6AB);
    if (this.closeE0CD(hl, de) !== 0) {
      memory[0xF6C6] = 0x01;
      memory[0xF6AC] = ((de >> 8)+0x08) & 0xFF;
      memory[0xF6AB] = ((de & 0xFF)-0x08) & 0xFF;
    }
    if ((hl & 0xFF) < 0x08) {
      return;
    }
    hl = (hl & 0xFF00) | (((hl & 0xFF)-0x04) & 0xFF);
    this.setWord(0xB956, hl);
    var c = this.threeDB7E(hl);
    memory[0xF6F7] = (c-0x28) & 0xFF;
    memory[0xF6F8] = 0x2C;
    this.spriteE1D3(0x03);
  } // creatureDB22

  /**
   * ★ `$DB7E`: the sprites `$10`, `$11` and `$12` of the set `$A990` side
   * by side from HL.
   * @returns {number} C: the point behind the third.
   */
  threeDB7E(hl) {
    var memory = this.memory;
    this.setWord(0xF6F7, hl);
    var c = hl & 0xFF;
    this.setWord(RoomRenderer.SPRITES, 0xA990);
    for (var e = 0x00; e < 0x03; e++) {
      this.spriteE1D3(e);
      c = (c+0x10) & 0xFF;
      memory[0xF6F7] = c;
    }
    return c;
  } // threeDB7E

  /**
   * ★ `$DBA5`: three creatures of the set `$AE70`, two sprites high, in
   * the water of room 23 — while it is there (`$B946`).
   */
  swarmDBA5() {
    var memory = this.memory;
    if (memory[0xB946] != 0x96) {
      return;
    }
    var list = this.creaturesD8BE(0xDB9F);
    var ix = 0xFF5E;
    this.setWord(RoomRenderer.SPRITES, 0xAE70);
    for (var b = list.b; b > 0; b--) {
      var de = this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      this.spriteE1D3(0x00);
      this.touchBD62();
      memory[0xF6F8] = ((de >> 8)+0x10) & 0xFF;
      this.spriteE1D3(0x01);
      this.touchBD62();
    }
  } // swarmDBA5

  /**
   * ★ `$DBF1`: four creatures of the set `$ABB0` in the water of room 18;
   * one that turned at a side changes its sprite.
   */
  swarmDBF1() {
    var memory = this.memory;
    var list = this.creaturesD8BE(0xDBD7);
    var ix = 0xFF5E;
    this.setWord(RoomRenderer.SPRITES, 0xABB0);
    for (var b = list.b; b > 0; b--) {
      this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      if (memory[0xF6AD] == 0x01) {
        memory[ix] ^= 0x01;
      }
      var a = memory[ix];
      ix = (ix+1) & 0xFFFF;
      this.spriteE1D3(a);
      this.touchBD62();
    }
  } // swarmDBF1

  /**
   * ★ `$DC20`: the creature of rooms 13 and 28 (the set `$A950`) going
   * left along the line `$68`, a point a pass, and in again at `$E8`.
   */
  creatureDC20() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0xA950);
    var hl = this.word(0xDC1E);
    this.setWord(0xF6F7, hl);
    var a = ((hl & 0xFF)-1) & 0xFF;
    if (a === 0) {
      a = 0xE8;
    }
    memory[0xDC1E] = a;
    this.spriteE1D3(a & 0x01);
    this.touchBD62();
  } // creatureDC20

  /**
   * ★ `$DC65`: six things of the set `$ABF0` falling in room 24; one that
   * is down at the line `$64` starts at the top again, at a point of
   * chance.
   */
  swarmDC65() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0xABF0);
    var list = this.creaturesD8BE(0xDC5F);
    var ix = 0xFF5E;
    for (var b = list.b; b > 0; b--) {
      this.stepD862(ix, list.iy);
      ix = (ix+4) & 0xFFFF;
      if (memory[(ix-3) & 0xFFFF] >= 0x64) {
        memory[(ix-3) & 0xFFFF] = 0x00;
        var a = this.randomD985();
        if (a >= 0xE8) {
          a = 0xE8;
        }
        memory[(ix-4) & 0xFFFF] = a;
      }
      var phase = memory[ix];
      ix = (ix+1) & 0xFFFF;
      this.spriteE1D3(phase);
      this.touchBD62();
    }
  } // swarmDC65

  /**
   * ★ `$DC9A`: the bubble rising from Wally under the water (`$B94B`,
   * four lines a pass; a new one from his head when he is below the line
   * `$18`).
   */
  bubbleDC9A() {
    var memory = this.memory;
    if (memory[0xB946] != 0x96) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0xAB90);
    var hl = this.word(0xB94B);
    var h = ((hl >> 8)-0x04) & 0xFF;
    hl = (h << 8) | (hl & 0xFF);
    if (h < 0x04) {
      hl = this.word(0xF6AB);
      h = hl >> 8;
      if (h < 0x18) {
        return;
      }
      hl = (((h-0x10) & 0xFF) << 8) | (((hl & 0xFF)+0x04) & 0xFF);
    }
    this.setWord(0xB94B, hl);
    this.setWord(0xF6F7, hl);
    this.spriteE1D3(0x00);
  } // bubbleDC9A

  /** ★ `$DCD8`: the creature of room 1 (the set `$B3B0`), two sprites wide at `$A8`, `$68` */
  creatureDCD8() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0xB3B0);
    this.setWord(0xF6F7, 0x68A8);
    var a = this.phaseD99D(0xDCD6);
    this.spriteE1D3(a);
    memory[0xF6F7] = 0xB8;
    this.spriteE1D3((a+1) & 0xFF);
  } // creatureDCD8

  /**
   * ★ `$DD05`: the creature of room 26 (the set `$9B8D`), two sprites
   * wide at `$80`, `$68`; with `$F6E6` its right half is the sprite 4.
   */
  creatureDD05() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0x9B8D);
    this.setWord(0xF6F7, 0x6880);
    var b = this.phaseD99D(0xDD03);
    var c = memory[0xF6E6] !== 0 ? 0x03 : b;
    this.spriteE1D3(b);
    memory[0xF6F7] = (memory[0xF6F7]+0x10) & 0xFF;
    this.spriteE1D3((c+1) & 0xFF);
  } // creatureDD05

  /**
   * ★ `$DD33`: the creature of room 17 (the set `$AEB0`), two sprites
   * wide at `$60`, `$60`: it turns after Wally unless he carries the
   * object `$13`, and moves while he loses a life.
   */
  creatureDD33() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0xAEB0);
    this.setWord(0xF6F7, 0x6060);
    var b = 0x00;
    if (memory[0xF6C6] !== 0) {
      b = this.phaseD99D(0xDD82);
    } else if (memory[0xB935] != 0x13 && memory[0xB934] != 0x13) {
      b = 0x04;
      if (memory[0xF6AB] >= 0x90) {
        b = 0x02;
        if (memory[0xF6AB] >= 0xB8) {
          b = 0x00;
        }
      }
    }
    this.spriteE1D3(b);
    memory[0xF6F7] = 0x70;
    this.spriteE1D3((b+1) & 0xFF);
  } // creatureDD33

  /**
   * ★ `$DD84`: what falls in room 12 (the set `$B470`, `$B93C`): a line a
   * pass down to the line `$69`, where it lies for three passes and
   * starts again. `$F6DF` says it is at Wally.
   */
  dropDD84() {
    var memory = this.memory;
    memory[0xF6DF] = 0x00;
    this.setWord(RoomRenderer.SPRITES, 0xB470);
    var hl = this.word(0xB93C);
    var h = hl >> 8;
    if (h != 0x69) {
      h = (h+1) & 0xFF;
      memory[0xB93D] = h;
    } else {
      h = 0x61;
      var a = (memory[0xB93E]+1) & 0xFF;
      memory[0xB93E] = a;
      if (a == 0x03) {
        memory[0xB93E] = 0x00;
        memory[0xB93D] = 0x00;
        return;
      }
    }
    hl = (h << 8) | (hl & 0xFF);
    this.setWord(0xF6F7, hl);
    this.spriteE1D3(memory[0xB93E]);
    if (this.closeE0CD(hl, this.word(0xF6AB)) !== 0) {
      memory[0xF6DF] = 0x01;
    }
  } // dropDD84

  /** ★ `$DDCA`: the sprite of room 17 (the set `$A930`, `$DDC8`) while Wally carries the object `$13` */
  spriteDDCA() {
    var memory = this.memory;
    if (memory[0xB935] != 0x13 && memory[0xB934] != 0x13) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0xA930);
    memory[0xDDC9] ^= 0x01;
    this.setWord(0xF6F7, this.word(0xDDC8));
    this.spriteE1D3(0x00);
  } // spriteDDCA

  /**
   * ★ `$DDEF`: the creature of room 6 (the set `$A6CB`, two sprites wide,
   * `$DDED`) coming three points a pass from the left. With the object 3
   * in a pocket it stays at the point 7 or 8, by chance. When it reaches
   * Wally it takes a life and puts him at the point `$B6`.
   */
  creatureDDEF() {
    var memory = this.memory;
    var hl = this.word(0xDDED);
    if (memory[0xF6C6] === 0) {
      if (memory[0xB935] == 0x03 || memory[0xB934] == 0x03) {
        memory[0xDDED] = ((this.randomD985() & 0x01)+0x07) & 0xFF;
      }
      hl = this.word(0xDDED);
      var l = hl & 0xFF;
      if (memory[0xF6AB] < ((l+0x04) & 0xFF)) {
        memory[0xF6C6] = 0x01;
        memory[0xF6AB] = 0xB6;
        memory[0xDDED] = 0x07;
        l = 0x07;
      }
      hl = (hl & 0xFF00) | ((l+0x03) & 0xFF);
    }
    this.setWord(0xDDED, hl);
    this.setWord(0xF6F7, hl);
    this.setWord(RoomRenderer.SPRITES, 0xA6CB);
    this.spriteE1D3(0x00);
    memory[0xF6F7] = (memory[0xF6F7]+0x10) & 0xFF;
    this.spriteE1D3(0x01);
  } // creatureDDEF

  /**
   * ★ `$DE54`: the creature of rooms 1, 29 and 30 (the set `$AC30`, two
   * sprites wide with a mask; its room is the byte at `($B949)`, its
   * point `$B947`). With the object 7 in a pocket it backs away from
   * Wally, a point a pass, and over an edge into the next room of its
   * list. With `$F6ED` it spits now and then (two sprites below it, the
   * effect 6) — `$F6DE` says the spit is over the points `$26`–`$55`.
   */
  creatureDE54() {
    var memory = this.memory;
    memory[0xF6DE] = 0x00;
    var de = this.word(0xB949);
    if (memory[0xF6CD] != memory[de]) {
      return;
    }
    if (memory[0xB934] == 0x07 || memory[0xB935] == 0x07) {
      var b = memory[0xB947];
      b = memory[0xF6AB] < b ? (b+1) & 0xFF : (b-1) & 0xFF;
      var leave = false;
      if (b >= 0xDA) {
        de = (de+1) & 0xFFFF;
        if (memory[de] != 0xFF) {
          b = 0x0F;
          leave = true;
        } else {
          b = false;
        }
      } else if (b < 0x08) {
        de = (de-1) & 0xFFFF;
        if (memory[de] != 0xFF) {
          b = 0xD2;
          leave = true;
        } else {
          b = false;
        }
      }
      if (b !== false) {
        memory[0xB947] = b;
        this.setWord(0xB949, de);
      }
      if (leave) {
        return;
      }
    }
    this.setWord(RoomRenderer.SPRITES, 0xAC30);
    var place = this.word(0xB947);
    var x = place & 0xFF, y = place >> 8;
    if (memory[0xF6ED] !== 0 && this.phaseD99D(0xDE52) !== 0) {
      memory[0xF6F7] = (x+0x08) & 0xFF;
      memory[0xF6F8] = (y+0x0D) & 0xFF;
      this.spriteE1D3(0x04);
      memory[0xF6F8] = (y+0x1D) & 0xFF;
      this.spriteE1D3(0x05);
      this.sound(0xA741, 0x06);
      if (x >= 0x26 && x < 0x56) {
        memory[0xF6DE] = 0x01;
      }
    }
    this.setWord(0xF6F7, place);
    this.spriteE3FD(0x00);
    memory[0xF6F7] = (x+0x10) & 0xFF;
    this.spriteE3FD(0x01);
  } // creatureDE54

  /**
   * ★ `$DFEC`: the wanderer of {@link GameLogic#wandererDF0D} drawn when
   * he is in Wally's room — two phases of the set `$AF70`, with a mask,
   * his cells yellow as Wally's (`$C224`). An arrow that reaches him
   * (`$F6E5`, `$F6EE`) turns him round. He touches twice a pass.
   */
  wandererDFEC() {
    var memory = this.memory;
    if (memory[0xF6CD] != memory[this.word(0xB951)]) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0xAF70);
    if (memory[0xF6E5] !== 0 && this.closeE0CD(this.word(0xB953), this.word(0xF6EE)) !== 0) {
      memory[0xF6E5] = 0x00;
      memory[0xB955] = (-memory[0xB955]) & 0xFF;
      this.mirrorE11D(0xAF70, 0x0180);
      memory[0xF6E7] = 0x14;
    }
    var hl = this.word(0xB953);
    this.setWord(0xF6B4, hl);
    this.setWord(0xF6F7, hl);
    memory[0xF6D5] ^= 0x01;
    this.spriteE25B(memory[0xF6D5]);
    this.touchBD62();
    this.touchBD62();
    // ? the cells are his, not Wally's: the layer of Wally is not told
    this.tintC224(this.word(0xB953));
  } // wandererDFEC

  /**
   * ★ `$E03C`: the stream of room 14 — seven sprites of the set `$B150`
   * in a row along the line `$00`, four phases — while it runs (`$F6D8`
   * counts down; `$F6E9` says it does).
   */
  streamE03C() {
    var memory = this.memory;
    var a = memory[0xF6D8];
    if (a === 0) {
      memory[0xF6E9] = 0x00;
      this.delayCFC3();
      return;
    }
    memory[0xF6D8] = (a-1) & 0xFF;
    memory[0xF6E9] = 0x01;
    this.setWord(RoomRenderer.SPRITES, 0xB150);
    this.rowE05D(0x0090, 0x07);
  } // streamE03C

  /** ★ `$E05D`: B sprites one under another from HL, the phase `$F6D2` going round four */
  rowE05D(hl, b) {
    var memory = this.memory;
    var a = memory[0xF6D2];
    for (; b > 0; b--) {
      this.setWord(0xF6F7, hl);
      this.spriteE1D3(a);
      hl = (hl+0x1000) & 0xFFFF;
    }
    a = (a+1) & 0xFF;
    if (a == 0x04) {
      a = 0x00;
    }
    memory[0xF6D2] = a;
  } // rowE05D

  /** ★ `$E076`: the stream of room 20, eight sprites, always */
  streamE076() {
    this.setWord(RoomRenderer.SPRITES, 0xB150);
    this.rowE05D(0x0090, 0x08);
  } // streamE076

  /**
   * ★ `$E093`: four things of room 2 (the set `$B4D0`, the table
   * `$E083`: point, line, phase, count) — each waits its count of passes
   * and then shows its phases 1 to 3.
   */
  fourE093() {
    var memory = this.memory;
    this.setWord(RoomRenderer.SPRITES, 0xB4D0);
    var hl = 0xE083;
    for (var b = 0x04; b > 0; b--) {
      memory[0xF6F7] = memory[hl];
      memory[0xF6F8] = memory[hl+1];
      var a = memory[hl+2];
      this.spriteE1D3(a);
      if (a === 0) {
        memory[hl+3] = (memory[hl+3]-1) & 0xFF;
        if (memory[hl+3] === 0) {
          memory[hl+2] = 0x01;
        }
      } else {
        a = (a+1) & 0xFF;
        if (a == 0x04) {
          memory[hl+2] = 0x00;
          memory[hl+3] = 0x32;
        } else {
          memory[hl+2] = a;
        }
      }
      hl += 4;
    }
  } // fourE093

  /**
   * ★ `$B9FA`: the water of room 23 going (`$B946` counts down from
   * `$96`): a row of the background's attributes a pass loses its paper
   * (`$B944`), Wally gets no colour (`$F6D9`); when it is gone, the stream
   * `$764B` is printed once into the buffer and onto the screen.
   */
  waterB9FA() {
    var memory = this.memory;
    var a = memory[0xB946];
    if (a == 0x96) {
      return;
    }
    if (a === 0) {
      memory[0xF6D9] = 0x00;
      if (memory[0xF6DA] !== 0) {
        return;
      }
      this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_BUFFER);
      this.print(0x764B, 0x0E, 0x0E, this.c);
      this.setWord(RoomRenderer.VECTOR+1, RoomRenderer.CHAR_SCREEN);
      this.print(0x764B, 0x0E, 0x0E, this.c);
      memory[0xF6DA] = 0x01;
      return;
    }
    if (a == 0x0F) {
      memory[0xF6B6] = 0x00;
    }
    memory[0xB946] = (a-1) & 0xFF;
    memory[0xF6D9] = 0x01;
    var hl = this.word(0xB944);
    for (var b = 0x20; b > 0; b--) {
      memory[hl] &= 0x47;
      hl = (hl+1) & 0xFFFF;
    }
    this.setWord(0xB944, hl);
  } // waterB9FA

  // ------------------------------------------- the rooms: before Wally

  /**
   * ★ `$CF42` (room 1): the thing growing at the column 4 (`$F6F4`, a row
   * a pass; at the row `$0E` the object of `$FF98` appears and the stream
   * `$7843` is printed), the creature `$DCD8`, the pair `$CF34`, the
   * running text 1.
   */
  roomCF42() {
    var memory = this.memory;
    var a = memory[0xF6F4];
    if (a !== 0) {
      var row = a;
      a = (a+1) & 0xFF;
      if (a == 0x0F) {
        memory[0xFF98] = 0x01;
        memory[0xF6F4] = 0x00;
        this.printC015(0x7843, 0x0E, 0x05);
        return;
      }
      memory[0xF6F4] = a;
      this.printC015(0xCF3A, row, 0x04);
    }
    this.creatureDCD8();
    this.pairCF34();
    this.textD39D(0x01);
    this.delayCFC3();
  } // roomCF42

  /** ★ `$CF79` (room 2) */
  roomCF79() {
    this.fourE093();
    this.delayCFC3();
  } // roomCF79

  /**
   * ★ `$CF82` (room 4): the running text 0, the figure `$DAC4`, and three
   * sprites of the set `$B850` one under another at the point `$D8`,
   * coming down four lines a pass once `$F6F0` is set, to the line `$64`.
   */
  roomCF82() {
    var memory = this.memory;
    this.textD39D(0x00);
    this.figureDAC4();
    var a = memory[0xF6F0];
    if (a == 0x64) {
      return;
    }
    if (a === 0) {
      a = 0x10;
    } else {
      a = (a+0x04) & 0xFF;
      memory[0xF6F0] = a;
    }
    this.setWord(RoomRenderer.SPRITES, 0xB850);
    var hl = (a << 8) | 0xD8;
    for (var c = 0x00; c < 0x03; c++) {
      this.setWord(0xF6F7, hl);
      this.spriteE1D3(c);
      hl = (hl+0x1000) & 0xFFFF;
    }
  } // roomCF82

  /** ★ `$CFB6` (room 19): with both `$F6F1` and `$F6F0` the game is finished */
  roomCFB6() {
    var memory = this.memory;
    if (memory[0xF6F1] === 0 || memory[0xF6F0] === 0) {
      return;
    }
    this.finishedBC6E();
  } // roomCFB6

  /** ★ `$CFCD` (room 8): no jump goes on; then as rooms 9–11 */
  roomCFCD() {
    this.memory[0xF6A8] = 0x00;
    this.roomCFD1();
  } // roomCFCD

  /** ★ `$CFD1` (rooms 9–11): the shaft — the limits `$50`–`$A1`, the rope at `$A0`, the swarm */
  roomCFD1() {
    this.setWord(0xB93F, 0xA150);
    this.ropeD744(0xA0);
    this.swarmD94C();
  } // roomCFD1

  /** ★ `$CFE0` (room 12): the bottom of the shaft */
  roomCFE0() {
    this.setWord(0xB93F, 0xA150);
    this.ropeD744(0xA0);
    this.dropDD84();
    this.swarmD907();
  } // roomCFE0

  /** ★ `$CFF2` (room 13) */
  roomCFF2() {
    this.delayCFC3();
    this.creatureDC20();
  } // roomCFF2

  /** ★ `$CFF8` (room 14) */
  roomCFF8() {
    this.streamE03C();
    this.streamD790();
  } // roomCFF8

  /** ★ `$CFFE` (room 15): the running text 7 and the swarm of room 0 */
  roomCFFE() {
    this.textD39D(0x07);
    this.swarmD9F6();
  } // roomCFFE

  /**
   * ★ `$D006` (room 16): the running text 5 until `$F6F1`; without the
   * object 10 used (`$FFA9`) the middle of the room — the points
   * `$3A`–`$AB` — takes a life and throws Wally to the nearer side, with
   * the noise `$A8FF`.
   */
  roomD006() {
    var memory = this.memory;
    if (memory[0xF6F1] === 0) {
      this.textD39D(0x05);
    }
    if (memory[0xFFA9] != 0x0A) {
      var a = memory[0xF6AB];
      if (a >= 0x3A && a < 0xAC) {
        memory[0xF6AB] = a < 0x74 ? 0x22 : 0xC8;
        memory[0xF6C6] = 0x01;
        this.sound(0xA8FF, 0x00);
      }
    }
    this.spriteDA9C();
    this.fireDA4D();
    if (memory[0xF6F1] !== 0) {
      return;
    }
    this.spriteDAD9();
  } // roomD006

  /**
   * ★ `$D046` (room 17): the running text 4; without the object `$13`
   * the points `$52`–`$73` take a life and Wally is put at `$88`.
   */
  roomD046() {
    var memory = this.memory;
    this.spriteDDCA();
    this.textD39D(0x04);
    this.creatureDD33();
    if (memory[0xB935] == 0x13 || memory[0xB934] == 0x13) {
      return;
    }
    var a = memory[0xF6AB];
    if (a < 0x52 || a >= 0x74) {
      return;
    }
    memory[0xF6AB] = 0x88;
    memory[0xF6C6] = 0x01;
  } // roomD046

  /** ★ `$D06F` (room 20) */
  roomD06F() {
    this.creatureDB22();
    this.setWord(0xB93F, 0xE750);
    this.streamD790();
    this.streamE076();
  } // roomD06F

  /**
   * ★ `$D07F` (room 21): dark until `$F6E3` — the running text 2 and all
   * the working attributes white ink on black, their brightness kept.
   */
  roomD07F() {
    var memory = this.memory;
    if (memory[0xF6E3] !== 0) {
      this.delayCFC3();
      return;
    }
    this.textD39D(0x02);
    for (var hl = 0xF900; hl < 0xFB00; hl++) {
      memory[hl] = (memory[hl] & 0x40) | 0x07;
    }
  } // roomD07F

  /** ★ `$D09E` (room 22): the limits `$02`–`$71` */
  roomD09E() {
    this.setWord(0xB93F, 0x7102);
    this.delayCFC3();
  } // roomD09E

  /** ★ `$D0A8` (room 18): under the water — Wally swims, no jumps */
  roomD0A8() {
    var memory = this.memory;
    this.bubbleDC9A();
    this.swarmDBF1();
    memory[0xF6D6] = 0x01;
    memory[0xF6D7] = 0x01;
  } // roomD0A8

  /** ★ `$D0B7` (room 23): the water that can be let out (`$B946`) */
  roomD0B7() {
    var memory = this.memory;
    this.bubbleDC9A();
    var a = 0x01;
    if (memory[0xB946] != 0x96) {
      memory[0xF6C4] = 0x00;
      a = 0x00;
    }
    memory[0xF6D6] = a;
    memory[0xF6D7] = a;
    this.swarmDBA5();
    this.waterB9FA();
  } // roomD0B7

  /** ★ `$D0D5` (room 24): the running text 8, the limits `$02`–`$DD` */
  roomD0D5() {
    var memory = this.memory;
    this.textD39D(0x08);
    this.threeDB7E(0x30A8);
    this.setWord(0xB93F, 0xDD02);
    memory[0xF6D6] = 0x00;
    memory[0xF6D7] = 0x00;
    this.swarmDC65();
  } // roomD0D5

  /** ★ `$D0EE` (room 25): the running text 6 */
  roomD0EE() {
    this.textD39D(0x06);
  } // roomD0EE

  /**
   * ★ `$D0F3` (room 26): with the object 9 in a pocket the whole floor is
   * Wally's; without it he stays on his side of the point `$4A` — and to
   * the right of it he sinks (`$F6E4`).
   */
  roomD0F3() {
    var memory = this.memory;
    this.creatureDD05();
    if (memory[0xF6E6] !== 0) {
      this.textD39D(0x03);
    }
    if (memory[0xB934] == 0x09 || memory[0xB935] == 0x09) {
      memory[0xB93F] = 0x02;
      return;
    }
    if (memory[0xF6AC] != 0x58) {
      return;
    }
    var right = memory[0xF6AB] >= 0x4A;
    memory[0xB93F] = right ? 0x4A : 0x02;
    if (memory[0xF6E4] !== 0) {
      return;
    }
    memory[0xF6E4] = right ? 0x01 : 0x00;
  } // roomD0F3

  /** ★ `$D139` (room 27) */
  roomD139() {
    this.delayCFC3();
    this.fireDA28();
  } // roomD139

  /**
   * ★ `$D13F` (room 28): with the object `$10` the running text 3;
   * without it the points left of `$3A` take a life and Wally is put at
   * `$50`.
   */
  roomD13F() {
    var memory = this.memory;
    this.creatureDC20();
    if (memory[0xB935] == 0x10 || memory[0xB934] == 0x10) {
      this.textD39D(0x03);
      return;
    }
    if (memory[0xF6AB] >= 0x3A) {
      return;
    }
    memory[0xF6C6] = 0x01;
    memory[0xF6AB] = 0x50;
  } // roomD13F

  /** ★ `$D167` (room 30) */
  roomD167() {
    this.threeDB7E(0x3058);
    this.figureDA81();
    this.pairCF34();
  } // roomD167

  // -------------------------------------------- the rooms: after Wally

  /** ★ `$D191` (room 0): the stream `$6DA8` in front of Wally */
  sceneryD191() {
    this.print(0x6DA8, 0x06, 0x0D, this.c);
  } // sceneryD191

  /** ★ `$D197` (room 4) */
  sceneryD197() {
    this.print(0x6DA8, 0x06, 0x03, this.c);
  } // sceneryD197

  /** ★ `$D1C0` (room 5): eight streams of the table `$D1A0` */
  sceneryD1C0() {
    this.tableA43D(0xD1A0, 0x08);
  } // sceneryD1C0

  /** ★ `$D1C8` (room 6) */
  sceneryD1C8() {
    this.print(0x76B0, 0x0C, 0x0A, this.c);
  } // sceneryD1C8

  /** ★ `$D1D1` (room 13) */
  sceneryD1D1() {
    this.print(0x76B0, 0x0C, 0x09, this.c);
  } // sceneryD1D1

  /** ★ `$D1D6` (room 20) */
  sceneryD1D6() {
    this.print(0x7A25, 0x06, 0x0A, this.c);
  } // sceneryD1D6

  /** ★ `$D1DF` (room 21): the sprite 0 of the set `$9C2D` with a mask, until `$F6E3` */
  sceneryD1DF() {
    if (this.memory[0xF6E3] !== 0) {
      return;
    }
    this.setWord(RoomRenderer.SPRITES, 0x9C2D);
    this.setWord(0xF6F7, 0x6850);
    this.spriteE3FD(0x00);
  } // sceneryD1DF

  /** ★ `$D1F4` (room 25) */
  sceneryD1F4() {
    this.print(0x6F78, 0x04, 0x06, this.c);
  } // sceneryD1F4

  /** ★ `$D1FD` (room 27): two streams at the sides taking turns (`$F6EC`) */
  sceneryD1FD() {
    var memory = this.memory;
    var a = memory[0xF6EC];
    memory[0xF6EC] = a ^ 0x01;
    this.print((a ^ 0x01) !== 0 ? 0x6ED3 : 0x6EEF, 0x02, 0x03, this.c);
    this.print(a !== 0 ? 0x6ED3 : 0x6EEF, 0x02, 0x1C, this.c);
  } // sceneryD1FD

  /** ★ `$D22E` (room 29): the stream `$6DA8` and four of the table `$D21E` */
  sceneryD22E() {
    this.print(0x6DA8, 0x07, 0x0B, this.c);
    this.tableA43D(0xD21E, 0x04);
  } // sceneryD22E

  // ------------------------------------------------------------ the ends

  /**
   * ★ `$B99B`: the percentage — three for every part solved (`$F6A6`),
   * four more from `$50` on — in three digits 16 x 16 of the ROM's font,
   * bright white, from the cell D, E on.
   */
  percentB99B(d, e) {
    var memory = this.memory;
    var a = (memory[0xF6A6]*3) & 0xFF;
    if (a >= 0x50) {
      a = (a+0x04) & 0xFF;
    }
    this.setWord(RoomRenderer.FONT, 0x3C00);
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
      e = (this.charA7F1(h, d, e, 0x47)+1) & 0xFF;
    }
    this.c = 0x47;
  } // percentB99B

  /**
   * ★ `$BB99`: a stream 16 x 16, the percentage at the row `$16`, and the
   * wait for a key (`$A4B0`) before the menu (`$BBA5`).
   */
  endBB99(hl, d, e, reason) {
    this.c = this.printA612(hl, d, e, this.c).c;
    this.percentB99B(0x16, 0x16);
    if (this.onEnd) {
      this.onEnd(reason);
    }
    this.exit(reason);
  } // endBB99

  /**
   * ★ `$BB90`: the last life lost — the screen cleared and
   * `DEAD-E-POOS! WITH YOUR HELP THE NATIVES WILL HAVE A BIG FEAST
   * TONIGHT- WILMA & HERBERT! YOU SOLVED nn%`.
   */
  overBB90() {
    this.clearA4C9();
    this.endBB99(0xBB20, 0x00, 0x03, 'gameOver');
  } // overBB90

  /**
   * ★ `$BC6E`: the game finished — the screen cleared, the stream `$6C13`
   * at the row `$13`, `CONGRATULATIONS!` 16 x 16 printed 200 times, each
   * time in the next of the eight bright colours; then the sprite `$BC4E`
   * carried along the line `$68` from the point `$84` to `$EE`, a point a
   * step (XORed in and out); then `YOU SOLVED nn%`.
   */
  finishedBC6E() {
    this.ending = 'solved';
    this.clearA4C9();
    this.print(0x6C13, 0x13, 0x00, this.c);
    for (var b = 0xC8; b > 0; b--) {
      this.c = this.printA612(0xBC3D, 0x01, 0x00, ((b+0x06) & 0x07) | 0x40).c;
      this.delayBC35(0x02EE);
    }
    this.setWord(RoomRenderer.SPRITES, 0xBC4E);
    var hl = 0x6884;
    this.setWord(0xF6F7, hl);
    this.spriteA624(0x00);
    for (;;) {
      this.delayBC35(0x0DAC);
      hl = (hl & 0xFF00) | ((hl+1) & 0xFF);
      if ((hl & 0xFF) == 0xEF) {
        break;
      }
      this.spriteA624(0x00);
      this.setWord(0xF6F7, hl);
      this.spriteA624(0x00);
    }
    this.spriteA624(0x00);
    this.endBB99(0xBB81, 0x16, 0x00, 'solved');
  } // finishedBC6E

} // GameRules

if (typeof self !== 'undefined') { self.GameRules = GameRules; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameRules; }
