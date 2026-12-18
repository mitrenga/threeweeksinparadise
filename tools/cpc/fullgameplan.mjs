#!/usr/bin/env node
/**
 * Hledač kláves celé hry nad **převodem** – pomocník `tools/cpc/mkfullgame.py`.
 *
 *   node tools/cpc/fullgameplan.mjs --dry build/cpc/fullgame/plan.json [do kroku]
 *
 * `mkfullgame.py` drží originál v simulátoru (16 průchodů za sekundu)
 * a tenhle nástroj mu po řádcích JSON říká, co má udělat: provést klávesy,
 * uložit stav, vrátit se k uloženému. Hledání běží nad
 * `app/cpc/gameRules.js` (převod doložený `matchrules` na bajt, 14 000
 * průchodů za sekundu) – paměť převodu se před každým hledáním nastaví na
 * paměť originálu, takže hledač vždycky vychází ze stavu, ve kterém originál
 * opravdu je. `--dry` = zkouška bez originálu: klávesy provádí převod sám.
 *
 * **Plán** je řešení verze ZX z nahrávky RZX (`mkfullgame.py` ho vytáhne
 * z `build/rules/rzx.json`): posloupnost stavů (místnost, levá kapsa, pravá
 * kapsa, počet vyřešených částí, místnost zvířete `$54B4`) a ke každému
 * kroku cesta Wallyho na ZX.
 * Krok = dostat hru do dalšího stavu plánu:
 *
 * - **A\*** po jednotlivých průchodech (11 kombinací kláves), cena =
 *   průchody + dotyky zvířat, odhad = zbytek cesty verze ZX od nejbližšího
 *   jejího bodu (★ Wally na CPC chodí po 4 bodech, na ZX po 2 – klávesy
 *   nahrávky se přehrát nedají, cesta ano)
 * - stavy se slučují podle Wallyho (místnost, bod, řádek, skok, směr)
 *   a stavu hádanek (předměty, příznaky, šíp, zvíře `$54B4`, voda, proud);
 *   druhý pokus i podle času (zvířata se míjejí čekáním)
 * - cestou se nesmí stát nic, co plán nechce (jiná místnost, jiný předmět),
 *   a nesmí ubýt život
 * - **couvání**: když krok bez ztráty života nejde (zvíře stojí u vchodu),
 *   předchozí krok se provede znovu a déle (`DELAYS`), ať Wally přijde
 *   v jinou chvíli; teprve když nepomůže žádné zdržení, smí život ubýt
 *
 * **Náhoda**: originál čte registr R, který převod nezná – hledač dosazuje
 * čísla podle hloubky průchodu. `mkfullgame.py` proto po každém průchodu
 * originálu porovná otisk paměti s předpovědí; když se liší, pošle paměť
 * znovu a hledač zbytek cesty ověří, nebo najde jinou. Život ztracený
 * proti předpovědi = krok znovu od svého začátku a o něco déle.
 *
 * Dotaz `{cmd: 'init', plan}`, potom hlášení `{ram, done, lost, end}`;
 * odpověď `{save?, keys, crcs}` / `{restore}` / `{finished}` / `{error}`.
 */
import fs from 'node:fs';
import readline from 'node:readline';
import { newRules } from './matchlib.mjs';
import { controls } from './ruleslib.mjs';

const ROOM = 0x0062, X = 0x0040, Y = 0x0041, P1 = 0x2E7B, P2 = 0x2E7C, SOLVED = 0x003B, LIVES = 0x2E7A, LOSING = 0x005B;
const TOUCHES = 0x0066;
const ACTIONS = ['', 'L', 'R', 'J', 'LJ', 'RJ', 'U', 'LU', 'RU', '1', '2'];
// Wally: bod, řádek, stav, skok, krok skoku, směry, plavání, topení a jeho odpočet, ztráta života
const WALLY = [ROOM, X, Y, 0x0059, 0x003D, 0x0043, 0x0044, 0x0045, 0x006B, 0x0079, 0x0070, LOSING, P1, P2, SOLVED];
// příznaky hádanek a co se po akci samo mění (sjíždějící věc, rostoucí věc, voda, zvíře `$54B4`)
const FLAGS = [0x004C, 0x004D, 0x0053, 0x0071, 0x0072, 0x0075, 0x0078, 0x007B, 0x007F, 0x0080, 0x0082,
               0x0085, 0x0086, 0x0087, 0x0088, 0x0089, 0x00AF, 0x2E8C, 0x2E8D, 0x2E8F, 0x2E90];
const OBJECTS = [0x0095, 0x00E5];
// pokusy: `timed` = stavy i podle času (čekání), `full` = podle celého času
// (krok má trvat déle), `touch` = zvíře se Wallyho dotknout smí, `strict` =
// předmět jen tam, kde na ZX, `life` = život ubýt smí
// ★ bez času se stavy liší i polohou zvířete `$54B4` (Wally ho s předmětem 7 tlačí bod za průchod):
// čekání u něj je řada stavů, proto tolik
const UNTIMED = {name: 'bez času', limit: 250000, timed: false, strict: true};
// ★ zvíře stojí, dokud je Wally jinde: kde ho nechal u vchodu, tam se ho po
// návratu dotkne – pár dotyků se smí (dotyk je drahý, takže kde to jde bez něj, jde to bez něj)
const FEW = {name: 's časem, nejvýš čtyři dotyky', limit: 40000, timed: true, touch: true, most: 4, strict: true};
const LONGER = {name: 'déle', limit: 40000, timed: true, full: true, strict: true};
const TOUCHING = {name: 's dotyky', limit: 60000, timed: true, touch: true, strict: true};
const ANYWHERE = {name: 's dotyky, předmět kdekoli', limit: 60000, timed: true, touch: true};
const LIFE = {name: 'se ztrátou života', limit: 150000, timed: true, touch: true, life: true};
// o kolik průchodů déle má trvat předchozí krok, když tenhle bez více dotyků nejde
const DELAYS = [[16, 48, 112], []];
// o kolik déle krok, ve kterém originál ztratil život proti předpovědi
const AGAIN = [6, 14, 30, 50];
// předmět se bere a pokládá nejdál tolik bodů a řádků od místa, kde na ZX
const NEAR = 12;
// ★ osmnáctý dotyk zvířete bere život a dotyky se sčítají přes celou hru:
// hledá se nejdřív cesta bez dotyku, a kde není, stojí dotyk jako 25 průchodů
const BACK_COST = 3;
const TOUCH_COST = 25;

const logic = newRules();
const memory = logic.memory;
let depth = 0, draws = 0;
// ★ náhoda hledače: podle hloubky průchodu a pořadí čtení v něm – táž cesta dá podruhé totéž
logic.onRandom = () => {
  let s = Math.imul(depth*8+draws+1, 0x9E3779B1) >>> 0;
  draws++;
  s ^= s >>> 15;
  return (s >>> 8) & 0x7F;
};

let plan = null, lastExpanded = 0;

const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  CRC[n] = c >>> 0;
}
/** CRC-32 paměti mimo zásobník hry a ukazatel zásobníku znakových rutin – totéž počítá `mkfullgame.py` */
function crc(m) {
  let c = 0xFFFFFFFF;
  for (let a = 0; a < 0x10000; a++) {
    if ((a >= 0x0006 && a < 0x0038) || a === 0x61A9 || a === 0x61AA) { continue; }
    c = CRC[(c ^ m[a]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// stav plánu: místnost, kapsy, vyřešené části a ★ místnost, ve které je zvíře `$54B4` – Wally ho
// s předmětem 7 přetlačí z místnosti 30 přes 29 do 1, a bez toho se místnost 1 nevyřeší
const abstractOf = (m) => [m[ROOM], m[P1], m[P2], m[SOLVED], m[m[0x2E8F] | m[0x2E90] << 8]];
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4];

/** jeden průchod převodu nad `memory`; vrací konec hry nebo false */
function pass(keys, at) {
  depth = at;
  draws = 0;
  logic.ended = false;
  logic.ending = false;
  logic.controls = controls(logic, keys);
  logic.pass3087();
  return logic.ended;
}

/** klíč stavu: Wally a stav hádanek; `timed` i čas po čtyřech průchodech */
function keyOf(m, g, tier) {
  let text = '';
  for (const a of WALLY) { text += String.fromCharCode(m[a]); }
  let h = 0x811C9DC5;
  for (const a of FLAGS) { h = Math.imul(h ^ m[a], 0x01000193) >>> 0; }
  for (let a = OBJECTS[0]; a < OBJECTS[1]; a++) { h = Math.imul(h ^ m[a], 0x01000193) >>> 0; }
  // šíp letí: kde je; proud běží: jak dlouho ještě (po čtyřech průchodech)
  // ★ jen v místnosti 4 (terč): jinde by každý výstřel z luku stavy znásobil a k ničemu není
  if (m[ROOM] === 4 && m[0x007A] !== 0) { h = Math.imul(h ^ m[0x0083], 0x01000193) >>> 0; h = Math.imul(h ^ m[0x0084], 0x01000193) >>> 0; }
  h = Math.imul(h ^ (m[0x006D] >> 2), 0x01000193) >>> 0;
  text += String.fromCharCode(h & 0xFFFF, h >>> 16);
  if (tier.full) { text += String.fromCharCode(g >> 1); } else if (tier.timed) { text += String.fromCharCode((g >> 2) & 31); }
  return text;
}

/** odhad: k bodu cesty verze ZX a po ní do konce (cesta ZX jde poloviční rychlostí) */
function estimate(m, step) {
  const path = step.path, n = path.length;
  if (n === 0) { return 0; }
  const x = m[X], y = m[Y];
  let best = Infinity;
  for (let j = 0; j < n; j++) {
    const p = path[j];
    const h = (n-1-j)*0.5+(Math.abs(p[0]-x)+Math.abs(p[1]-y))*0.3;
    if (h < best) { best = h; }
  }
  return best+animal(m, step)+descent(m, step);
}

/**
 * ★ Místnost 4: po akci u `$C8` sjíždí zařízení `$0085` od `$10` do `$48`
 * bod za průchod a teprve pak přibude vyřešená část – čekání má být vidět
 * v odhadu, jinak hledač projde každé místo místnosti pro každou polohu.
 */
function descent(m, step) {
  if (!step.goal || m[ROOM] !== 4 || m[0x007F] !== 2 || step.goal[3] === m[0x003B]) { return 0; }
  const at = m[0x0085];
  if (at === 0) { return 60; }
  return at <= 0x48 ? 0x48-at : 0;
}

const ANIMAL_ROOMS = [1, 29, 30];

/**
 * ★ Krok, ve kterém má zvíře `$54B4` přejít do vedlejší místnosti svého
 * seznamu: s předmětem 7 couvá před Wallym bod za průchod – odhad je, kolik
 * bodů mu zbývá k okraji, a Wally má být na té straně, ze které ho tlačí.
 */
function animal(m, step) {
  if (!step.goal) { return 0; }
  const room = m[m[0x2E8F] | m[0x2E90] << 8];
  if (room === step.goal[4]) { return 0; }
  const x = m[0x2E8D];
  const left = ANIMAL_ROOMS.indexOf(step.goal[4]) < ANIMAL_ROOMS.indexOf(room);
  if (m[ROOM] !== room) { return 250; }
  if (left) { return Math.max(0, x-0x0B)+(m[X] < x ? 40 : 0); }
  return Math.max(0, 0xDA-x)+(m[X] >= x ? 40 : 0);
}

class Heap {
  constructor() { this.items = []; }
  get length() { return this.items.length; }
  push(node) {
    const items = this.items;
    let i = items.length;
    items.push(node);
    while (i > 0) {
      const parent = (i-1) >> 1;
      if (items[parent].f <= node.f) { break; }
      items[i] = items[parent];
      i = parent;
    }
    items[i] = node;
  }
  pop() {
    const items = this.items, top = items[0], last = items.pop();
    const n = items.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2*i+1;
        if (child >= n) { break; }
        if (child+1 < n && items[child+1].f < items[child].f) { child++; }
        if (items[child].f >= last.f) { break; }
        items[i] = items[child];
        i = child;
      }
      items[i] = last;
    }
    return top;
  }
}

/**
 * Je krok splněný? `strict`: předmět se bere a pokládá tam, kde na ZX
 * (★ předmět položený jinde může být past – místnost 28 bez předmětu `$10`
 * vlevo bere život).
 */
function reached(m, ended, step, strict) {
  if (step.kind === 'end') { return ended === 'solved'; }
  // ★ poslední krok plánu: vstup do místnosti 19 se vším vyřešeným je na CPC
  // závěr v tomtéž průchodu (na ZX o průchod později)
  if (step.final && ended === 'solved') { return true; }
  if (ended || !same(abstractOf(m), step.goal)) { return false; }
  if (strict && step.near) {
    return Math.abs(m[X]-step.near[0]) <= NEAR && Math.abs(m[Y]-step.near[1]) <= NEAR;
  }
  return true;
}

/**
 * A* od stavu `start` ke stavu kroku.
 * @returns {string[]|null} klávesy průchodů
 */
function search(start, step, tier, offset, least, now, before) {
  const lives = start[LIVES];
  const open = new Heap(), seen = new Set();
  // s časem: čekat se má u cíle, ne se rozhlížet po celé místnosti
  const weight = tier.timed ? 5 : 1.6;
  let expanded = 0;
  open.push({mem: start, g: 0, f: 0, parent: null, keys: null, cost: 0, touched: 0});
  seen.add(keyOf(start, 0, tier));
  while (open.length > 0 && expanded < tier.limit) {
    const node = open.pop();
    expanded++;
    for (const keys of ACTIONS) {
      memory.set(node.mem);
      const touches = memory[TOUCHES];
      let ended;
      try {
        ended = pass(keys, offset+node.g);
      } catch (error) {
        continue;
      }
      const child = {mem: null, g: node.g+1, f: 0, parent: node, keys: keys, cost: node.cost+1, touched: node.touched};
      const lost = memory[LOSING] !== 0 || memory[LIVES] !== lives;
      if (reached(memory, ended, step, tier.strict)) {
        // krok má trvat aspoň `least` průchodů a život v jeho posledním průchodu ubýt nesmí
        const more = lost ? 0 : memory[TOUCHES]-touches;
        if (child.g < least || (lost && !tier.life) || (more > 0 && (!tier.touch || (tier.most && node.touched+more > tier.most)))) { continue; }
        const out = [];
        for (let n = child; n.parent; n = n.parent) { out.push(n.keys); }
        lastExpanded = expanded;
        return {keys: out.reverse(), expanded: expanded};
      }
      if (ended) { continue; }
      // ★ na hraně místností se Wally vrací: lano mezi místnostmi 12 a 11 ho
      // bez klávesy nahoru pustí zpátky – stav před minulým krokem se smí
      const there = abstractOf(memory);
      if (!same(there, now)) {
        if (!before || !same(there, before)) { continue; }
        child.cost += BACK_COST;
      }
      if (lost) {
        if (!tier.life || memory[LIVES] === 0xFF) { continue; }
        // ztráta života stojí jednou – v průchodu, ve kterém život ubyl
        if (memory[LIVES] !== node.mem[LIVES]) { child.cost += 400; }
      }
      // ★ osmnáctý dotyk bere život: dotyk je drahý
      if (memory[TOUCHES] !== touches) {
        child.touched += memory[TOUCHES]-touches;
        if (!tier.touch || (tier.most && child.touched > tier.most)) { continue; }
        child.cost += TOUCH_COST;
      }
      const key = keyOf(memory, child.g, tier);
      if (seen.has(key)) { continue; }
      seen.add(key);
      child.mem = memory.slice();
      child.f = child.cost+weight*estimate(memory, step);
      open.push(child);
    }
    node.mem = null;
  }
  lastExpanded = expanded;
  if (process.env.TWIP_DEBUG && expanded < 3) { probe(start, offset, 3); }
  return null;
}

/** Ladění: co udělá každá kombinace kláves v prvních průchodech kroku. */
function probe(start, offset, count) {
  for (const keys of ACTIONS) {
    memory.set(start);
    const out = [];
    for (let i = 0; i < count; i++) {
      let ended;
      try { ended = pass(keys, offset+i); } catch (error) { ended = 'chyba '+error.message; }
      out.push(abstractOf(memory).join(',')+' x '+memory[X].toString(16)+' y '+memory[Y].toString(16)+' ž '+memory[LIVES]+(memory[LOSING] ? ' ztráta' : '')+(ended ? ' '+ended : ''));
      if (ended) { break; }
    }
    console.error('  '+JSON.stringify(keys)+': '+out.join(' | '));
  }
}

/**
 * Přehraje klávesy od stavu `start`: otisky paměti po každém průchodu, po
 * kolika průchodech je krok splněný (`reached`, jinak −1) a jestli cestou
 * ubyl život.
 */
function replay(start, keys, step, offset) {
  memory.set(start);
  const lives = start[LIVES], crcs = [];
  let at = -1, lost = false;
  for (let i = 0; i < keys.length; i++) {
    let ended;
    try {
      ended = pass(keys[i], offset+i);
    } catch (error) {
      return {crcs, reached: -1, lost: true};
    }
    crcs.push(crc(memory));
    if (memory[LOSING] !== 0 || memory[LIVES] !== lives) { lost = true; }
    if (reached(memory, ended, step)) {
      at = i+1;
      break;
    }
    if (ended) { break; }
  }
  return {crcs, reached: at, lost};
}

/**
 * Řízení: co má vykonavatel (originál v simulátoru, nebo převod při `--dry`)
 * udělat dál. `report` = výsledek minulého příkazu: paměť, kolik průchodů
 * provedl, jestli ubyl život a jestli hra skončila.
 */
class Driver {
  constructor(steps) {
    this.plan = steps;
    for (let i = 0; i+1 < steps.length; i++) { steps[i].final = steps[i+1].kind === 'end'; }
    this.k = 0;                 // krok plánu
    this.total = 0;             // průchodů od startu
    this.lengthAt = {};         // krok → průchodů na jeho začátku
    this.base = {};             // krok → kolik průchodů trval poprvé
    this.least = {};            // krok → kolik průchodů má trvat
    this.delayed = {};          // krok → kolikrát se kvůli němu zdržel předchozí
    this.failed = {};           // krok → kolikrát v něm originál ztratil život proti předpovědi
    this.level = {};            // krok → 0 bez dotyků, 1 s dotyky, 2 smí ubýt život
    this.pending = [];
    this.pendingStep = -1;
    this.expectLoss = false;
    this.stats = {searches: 0, delays: 0, again: 0, lost: 0};
    this.log = [];
  }

  say(text) { this.log.push(text); }

  before(k) { return k > 0 ? this.plan[k-1].goal : this.plan[0].from; }

  /** stav před minulým krokem */
  back2(k) { return k > 1 ? this.plan[k-2].goal : this.plan[0].from; }

  next(report) {
    const ram = report.ram;
    this.total += report.done || 0;
    if (report.end === 'solved') { return {finished: true}; }
    if (report.end) {
      // konec hry, který plán nechce: krok znovu
      return this.again('konec hry '+report.end, true);
    }
    if (report.lost && !this.expectLoss) { return this.again('ztracený život proti předpovědi', false, ram); }
    if (report.lost) { this.stats.lost++; }
    const plan = this.plan;
    let save;
    const was = this.k;
    while (this.k < plan.length && plan[this.k].kind !== 'end' && same(abstractOf(ram), plan[this.k].goal)) { this.k++; }
    if (this.k !== was || this.lengthAt[this.k] === undefined) {
      if (this.k !== was && this.base[was] === undefined) { this.base[was] = this.total-this.lengthAt[was]; }
      this.lengthAt[this.k] = this.total;
      save = this.k;
      this.pending = [];
    }
    const k = this.k, step = plan[k];
    // ★ hledač smí o stav zpátky (hrana místností): i tam může originál přečíst náhodu jinak
    if (!same(abstractOf(ram), this.before(k)) && !same(abstractOf(ram), this.back2(k))) {
      return {error: 'stav '+abstractOf(ram)+' není stav plánu '+this.before(k)+' (krok '+k+')'};
    }
    const spent = this.total-this.lengthAt[k];
    const least = Math.max(0, (this.least[k] || 0)-spent);
    // zbytek minulé cesty, pokud od skutečného stavu pořád vede k cíli
    if (this.pendingStep === k && report.done !== undefined) {
      const rest = this.pending.slice(report.done);
      if (rest.length > 0) {
        const again = replay(ram, rest, step, this.total);
        if (again.reached > 0 && (!again.lost || this.level[k] === 2)) {
          this.pending = rest.slice(0, again.reached);
          this.expectLoss = again.lost;
          return {save, keys: this.pending, crcs: again.crcs, rest: true};
        }
      }
    }
    const level = this.level[k] || 0;
    const tiers = level === 2 ? [LIFE] : level === 1 ? [TOUCHING, ANYWHERE] : least > 0 ? [LONGER] : [UNTIMED, FEW];
    for (const tier of tiers) {
      const found = search(ram, step, tier, this.total, least, this.before(k), this.back2(k));
      this.stats.searches++;
      if (process.env.TWIP_DEBUG) { console.error('krok '+k+', '+tier.name+', aspoň '+least+': '+(found ? found.keys.length+' průchodů' : 'nic')+', '+lastExpanded+' stavů'); }
      if (found) {
        const again = replay(ram, found.keys, step, this.total);
        this.pending = found.keys;
        this.pendingStep = k;
        this.expectLoss = again.lost;
        this.say('krok '+k+'/'+plan.length+' → '+(step.goal || 'konec')+': '+tier.name+(least ? ' (aspoň '+least+')' : '')+', '
                 +found.expanded+' stavů, '+found.keys.length+' průchodů'+(again.lost ? ', ztráta života' : ''));
        return {save, keys: found.keys, crcs: again.crcs};
      }
    }
    return this.stuck(k, save);
  }

  /** krok `k` od stavu, ve kterém hra je, na své úrovni (bez dotyků, s dotyky, se ztrátou života) nejde */
  stuck(k, save) {
    if (this.least[k] && this.delayed[k+1] !== undefined && this.waiting === k+1) {
      // zdržený krok sám tak dlouho nejde: další zdržení kroku, kvůli kterému se zdržuje
      return this.delay(k+1);
    }
    return this.delay(k, save);
  }

  /** předchozí krok znovu a déle – a když zdržení dojdou, o úroveň níž: s dotyky, pak se ztrátou života */
  delay(k, save) {
    const level = this.level[k] || 0;
    const n = this.delayed[k] || 0;
    const delays = DELAYS[level] || [];
    if (k > 0 && n < delays.length && this.lengthAt[k-1] !== undefined && this.base[k-1] !== undefined) {
      this.delayed[k] = n+1;
      this.waiting = k;
      this.stats.delays++;
      this.least[k-1] = this.base[k-1]+delays[n];
      return this.back(k-1, 'krok '+k+' '+LEVELS[level]+' nejde: krok '+(k-1)+' znovu, aspoň '+this.least[k-1]+' průchodů');
    }
    if (level === 2) { return {error: 'krok '+k+' ('+this.before(k)+' → '+(this.plan[k].goal || 'konec')+'): cesta nenalezena'}; }
    this.level[k] = level+1;
    this.delayed[k] = 0;
    this.waiting = undefined;
    if (k > 0 && this.least[k-1]) {
      // zdržení nepomohlo: předchozí krok zase nejkratší
      this.least[k-1] = 0;
      return this.back(k-1, 'krok '+k+' '+LEVELS[level]+' nejde ani se zdržením: dál '+LEVELS[level+1]);
    }
    this.say('krok '+k+' '+LEVELS[level]+' nejde: dál '+LEVELS[level+1]);
    const again = this.next({ram: this.lastRam, done: undefined});
    if (save !== undefined && again.save === undefined) { again.save = save; }
    return again;
  }

  back(k, text) {
    this.say(text);
    this.k = k;
    this.total = this.lengthAt[k];
    this.pending = [];
    this.pendingStep = -1;
    return {restore: k};
  }

  /** originál v kroku ztratil život (nebo hra skončila) proti předpovědi: krok znovu a o něco déle */
  again(text, fatal, ram) {
    const k = this.k, n = this.failed[k] || 0;
    if (n >= AGAIN.length) {
      if (fatal) { return {error: 'krok '+k+': '+text}; }
      this.say('krok '+k+': '+text+' – přijato');
      this.stats.lost++;
      this.expectLoss = true;
      const out = this.next({ram: ram, done: 0, lost: true});
      this.expectLoss = false;
      return out;
    }
    this.failed[k] = n+1;
    this.stats.again++;
    this.least[k] = Math.max(this.least[k] || 0, this.base[k] || 0)+AGAIN[n];
    return this.back(k, 'krok '+k+': '+text+' – znovu, aspoň '+this.least[k]+' průchodů');
  }
}

const LEVELS = ['s nejvýš čtyřmi dotyky', 's dotyky', 'se ztrátou života'];
let driver = null;

function answer(request) {
  if (request.cmd === 'init') {
    plan = JSON.parse(fs.readFileSync(request.plan, 'utf8'));
    driver = new Driver(plan);
    if (request.step !== undefined) {
      // pokračování: hra je na začátku kroku `step` po `total` průchodech
      driver.k = request.step;
      driver.total = request.total;
      driver.lengthAt[request.step] = request.total;
    }
    return {steps: plan.length};
  }
  const report = Object.assign({}, request, {ram: Uint8Array.from(Buffer.from(request.ram, 'base64'))});
  driver.lastRam = report.ram;
  const reply = driver.next(report);
  reply.log = driver.log;
  reply.step = driver.k;
  reply.stats = driver.stats;
  driver.log = [];
  return reply;
}

if (process.argv[2] === '--dry') {
  // zkouška hledače bez originálu: klávesy provádí převod sám (s náhodou hledače)
  plan = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  driver = new Driver(plan);
  const to = Number(process.argv[4] || 1e9);
  logic.game3344(() => {});
  logic.top307D();
  const saved = {};
  let ram = memory.slice(), total = 0, report = {ram: ram};
  const cache = (k) => process.argv[3].replace(/plan\.json$/, 'dry-'+k+'.bin');
  if (process.env.TWIP_FROM) {
    // od uloženého stavu kroku (zkouška hledače na jednom místě plánu)
    const k = Number(process.env.TWIP_FROM), file = fs.readFileSync(process.env.TWIP_STATE || cache(k));
    ram = Uint8Array.from(file.subarray(4));
    total = file.readUInt32LE(0);
    driver.k = k;
    driver.total = total;
    driver.lengthAt[k] = total;
    saved[k] = {ram: ram.slice(), total: total};
    report = {ram: ram};
    if (process.env.TWIP_KEYS) {
      // ladění: klávesy `40*R,U,30*` od uloženého stavu, stav po každém průchodu
      memory.set(ram);
      let n = 0;
      for (const part of process.env.TWIP_KEYS.split(',')) {
        const [count, keys] = part.includes('*') ? part.split('*') : [1, part];
        for (let i = 0; i < Number(count); i++, n++) {
          const ended = pass(keys, total+n);
          console.error(n+' '+JSON.stringify(keys)+' '+abstractOf(memory).join(',')+' x '+memory[X].toString(16)+' y '+memory[Y].toString(16)+
            ' životů '+memory[LIVES]+' dotyků '+memory[TOUCHES]+(memory[LOSING] ? ' ztráta' : '')+
            ' '+(process.env.TWIP_WATCH || '').split(',').filter(Boolean).map((a) => a+'='+memory[parseInt(a, 16)].toString(16)).join(' ')+(ended ? ' '+ended : ''));
          if (ended) { process.exit(0); }
        }
      }
      process.exit(0);
    }
  }
  for (;;) {
    driver.lastRam = report.ram;
    const command = driver.next(report);
    for (const text of driver.log) { console.log(text+'; místnost '+ram[ROOM]+' x '+ram[X].toString(16)+' y '+ram[Y].toString(16)+' životů '+ram[LIVES]+' dotyků '+ram[TOUCHES]+', celkem '+total); }
    driver.log = [];
    if (command.error) { console.log('NEZDAR: '+command.error); break; }
    if (command.finished) { console.log('hra dohraná: '+total+' průchodů, životů '+ram[LIVES]+', '+JSON.stringify(driver.stats)); break; }
    if (command.restore !== undefined) {
      ram = saved[command.restore].ram.slice();
      total = saved[command.restore].total;
      report = {ram: ram, done: 0};
      continue;
    }
    if (command.save !== undefined) {
      saved[command.save] = {ram: ram.slice(), total: total};
      const header = Buffer.alloc(4);
      header.writeUInt32LE(total);
      fs.writeFileSync(cache(command.save), Buffer.concat([header, Buffer.from(ram)]));
    }
    if (driver.k >= to) { break; }
    memory.set(ram);
    const lives = ram[LIVES];
    let done = 0, end = null, lost = false;
    for (const keys of command.keys) {
      end = pass(keys, total) || null;
      total++;
      done++;
      if (end) { break; }
      if (memory[LIVES] !== lives) { lost = true; break; }
    }
    ram = memory.slice();
    if (driver.plan[driver.k].goal && same(abstractOf(ram), driver.plan[driver.k].goal)) {
      // krok splněný: stav pro zkoušku dalšího kroku (`TWIP_FROM`)
      const header = Buffer.alloc(4);
      header.writeUInt32LE(total);
      fs.writeFileSync(cache(driver.k+1), Buffer.concat([header, Buffer.from(ram)]));
    }
    report = {ram: ram, done: done, lost: lost, end: end};
  }
  process.exit(0);
}

const lines = readline.createInterface({input: process.stdin, terminal: false});
lines.on('line', (line) => {
  let reply;
  try {
    reply = answer(JSON.parse(line));
  } catch (error) {
    reply = {error: String(error && error.stack || error)};
  }
  process.stdout.write(JSON.stringify(reply)+'\n');
});
