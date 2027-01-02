/**
 * checkstow – vlastní ovládání remaku „obě kapsy jedním tahem“
 * (`GameLogic.stowPockets`, páčka dotykového displeje dolů) nad převodem
 * obou verzí. Originál ho nemá, proti originálu se tedy neměří: nástroj
 * drží pravidlo operátora (2027-01-02):
 *
 *   věc z druhé kapsy jde ven, věc z první kapsy do druhé a věc, u které
 *   Wally stál, do první; odložená věc se v tomtéž tahu znovu nesebere.
 *
 *   node tools/checkstow.mjs
 */
import * as zx from './matchlib.mjs';
import * as cpc from './cpc/matchlib.mjs';

let checks = 0, diffs = 0;
const check = (ok, what) => {
  checks += 1;
  if (!ok) {
    diffs += 1;
    console.log('  ROZDÍL: '+what);
  }
};

// adresy verze: kapsy, poloha a místnost Wallyho, kam se dívá, tabulka
// předmětů (bod, řádek, místnost, číslo), počet ležících v místnosti,
// co kapsám brání, rutina kapes a start hry
const VERSIONS = {
  zx: {
    lib: zx, pockets: [0xB934, 0xB935], x: 0xF6AB, y: 0xF6AC, room: 0xF6CD, facing: 0xB932,
    objects: 0xFF7E, lying: 0xF6F5, guards: [0xF6E2, 0xF6C6, 0xF6A7, 0xF6A8, 0xF6C4], air: 0xF6A7,
    start: (logic) => { logic.onRandom = () => 0; logic.gameBCCF(); },
    run: (logic) => logic.pocketsC116(),
    keys: (logic) => { logic.memory[0xF6BB] = 0; logic.memory[0xF6BD] = 0; }
  },
  cpc: {
    lib: cpc, pockets: [0x2E7B, 0x2E7C], x: 0x0040, y: 0x0041, room: 0x0062, facing: 0x2E79,
    objects: 0x0095, lying: 0x008A, guards: [0x0077, 0x005B, 0x003C, 0x003D, 0x0059], air: 0x003C,
    start: (logic) => { logic.onRandom = () => 0; logic.game3344(); logic.top307D(); },
    run: (logic) => logic.pockets37AB(),
    // klávesy 1 a 2 čte originál z matice: puštěná = bit nastavený
    keys: (logic) => { logic.memory[0x0172] |= 0x03; }
  }
};

const A = 3, B = 4, X = 5, NONE = 0xFF, ELSEWHERE = 0x30;

for (const [name, v] of Object.entries(VERSIONS)) {
  /** hra na startu, Wally stojí, v místnosti neleží nic; kapsy a věc u Wallyho podle zadání */
  const scene = (first, second, near, lying = 0) => {
    const logic = v.lib.newRules();
    const memory = logic.memory;
    v.start(logic);
    v.guards.forEach((address) => { memory[address] = 0; });
    v.keys(logic);
    const room = memory[v.room];
    for (let object = 1; object <= 20; object++) {
      const entry = v.objects+4*object;
      if (memory[entry+2] === room) { memory[entry+2] = ELSEWHERE; }
    }
    [first, second].forEach((object) => { if (object !== NONE) { memory[v.objects+4*object+2] = NONE; } });
    memory[v.pockets[0]] = first;
    memory[v.pockets[1]] = second;
    if (near) {
      const entry = v.objects+4*X;
      memory[entry] = memory[v.x];
      memory[entry+1] = (memory[v.y]+0x10) & 0xFF;
      memory[entry+2] = room;
    }
    memory[v.lying] = lying;
    logic.controls = Object.assign(logic.constructor.newControls(), {stow: true});
    return logic;
  };
  const state = (logic) => {
    const memory = logic.memory, room = memory[v.room];
    const where = (object) => memory[v.objects+4*object+2] === room ? 'here' : memory[v.objects+4*object+2] === NONE ? 'taken' : 'away';
    return [memory[v.pockets[0]], memory[v.pockets[1]], where(A), where(B), where(X)].join();
  };

  // věc u Wallyho: druhá kapsa ven na její místo, první do druhé, věc do první
  let logic = scene(A, B, true);
  const place = [logic.memory[v.objects+4*X], logic.memory[v.objects+4*X+1]].join();
  v.run(logic);
  check(state(logic) === [X, A, 'taken', 'here', 'taken'].join(), name+': věc u Wallyho: '+state(logic));
  check([logic.memory[v.objects+4*B], logic.memory[v.objects+4*B+1]].join() === place, name+': věc z druhé kapsy leží na místě sebrané');
  // držené ovládání není nový tah – a odložená věc se hned znovu nesebere
  v.run(logic);
  v.run(logic);
  check(state(logic) === [X, A, 'taken', 'here', 'taken'].join(), name+': držené ovládání už nic nehýbe: '+state(logic));
  // nový stisk: věc ležící u Wallyho je další na řadě
  logic.controls.stow = false;
  v.run(logic);
  logic.controls.stow = true;
  v.run(logic);
  check(state(logic) === [B, X, 'here', 'taken', 'taken'].join(), name+': nový stisk točí dál: '+state(logic));

  // nic k sebrání: druhá kapsa k nohám, první do druhé, první prázdná
  logic = scene(A, B, false);
  v.run(logic);
  check(state(logic) === [NONE, A, 'taken', 'here', 'away'].join(), name+': nic k sebrání: '+state(logic));
  const feet = logic.memory[v.objects+4*B];
  check(feet === ((logic.memory[v.x] & 0xF8)+(logic.memory[v.facing] << 3)) & 0xFF, name+': odložená věc leží u nohou, jak ji klade originál');
  v.run(logic);
  check(state(logic) === [NONE, A, 'taken', 'here', 'away'].join(), name+': odložená věc se v tomtéž stisku nesebere: '+state(logic));

  // v místnosti leží čtyři věci: druhá kapsa se nevyprázdní, nic se nehýbe
  logic = scene(A, B, false, 4);
  v.run(logic);
  check(state(logic) === [A, B, 'taken', 'taken', 'away'].join(), name+': čtyři věci v místnosti: nic se nehýbe: '+state(logic));

  // druhá kapsa prázdná
  logic = scene(A, NONE, true);
  v.run(logic);
  check(state(logic) === [X, A, 'taken', 'away', 'taken'].join(), name+': druhá kapsa prázdná, věc u Wallyho: '+state(logic));
  logic = scene(A, NONE, false);
  v.run(logic);
  check(state(logic) === [NONE, A, 'taken', 'away', 'away'].join(), name+': druhá kapsa prázdná, nic k sebrání: '+state(logic));
  logic = scene(NONE, NONE, false);
  v.run(logic);
  check(state(logic) === [NONE, NONE, 'away', 'away', 'away'].join(), name+': obě kapsy prázdné: '+state(logic));

  // ve vzduchu kapsy nejdou, jako klávesy originálu; stisk vydrží do dopadu
  logic = scene(A, B, true);
  logic.memory[v.air] = 1;
  v.run(logic);
  check(state(logic) === [A, B, 'taken', 'taken', 'here'].join(), name+': ve vzduchu nic: '+state(logic));
  logic.memory[v.air] = 0;
  v.run(logic);
  check(state(logic) === [X, A, 'taken', 'here', 'taken'].join(), name+': po dopadu držený stisk platí: '+state(logic));

  // bez nového ovládání se kapsy chovají jako dřív
  logic = scene(A, B, true);
  logic.controls.stow = false;
  v.run(logic);
  check(state(logic) === [A, B, 'taken', 'taken', 'here'].join(), name+': bez ovládání nic: '+state(logic));
}

console.log('checkstow: '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
