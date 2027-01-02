# Protokol mezi `gameModel.js` a `gameWorker.js` (verze CPC)

Worker drží hru a tiká. Model do něj posílá jen vstupy a kreslí to, co
dostane zpátky (R-037: kreslí se na zprávu `frame`, smyčka modelu je
záloha).

## Stav: CPC-M4 – celá hra

Worker drží **paměť originálu** (64 KB nul s úseky `data/cpc/rooms.json`,
`sprites.json`, `panel.json`, `game.json`) a nad ní převod hlavní smyčky
originálu `$3087` s rutinami místností (`gameRules.js` nad `gameLogic.js`
nad `roomRenderer.js`, klasické skripty přes `importScripts`). Hra začne
jako originál (`$3344` a vrchol smyčky `$307D`) a **tik je průchod**:
klávesnice, ztráta života, skripty místností, kapsy, šíp, rutiny místnosti
před Wallym (zvířata, zařízení, lana, proudy, voda), Wally, rutina po něm,
běžící text, časovače zvuku, obraz.

★ **Blokující sekvence** – víc obrazů v jednom průchodu originálu – jde po
obrazu na tik (`blocking: true`); ovládání čeká a stisk během ní se
ztratí. Poslední obraz průchodu má `blocking: false`. Jsou dvě: ztráta
života `$3421` (96 obrazů po `blockingMs`; rutiny místnosti v ní běží dál)
a závěr `$32F2` (81 tisků `CONGRATULATIONS!` a 42 kroků spritu, každý obraz
po době originálu z `finishedMs`).

★ **Konec** je obrazovka konce originálu: `DEAD-E-POOS!` po posledním
životě (`$3035`) nebo konec závěru, obojí s `YOU SOLVED nn%`. Je to
poslední snímek (`ending: true`); originál na ní čeká na klávesu, ? worker
ji drží `endMs` nebo do stisku ovládání (nejdřív po 1 s) a pak pošle
`gameOver`.

★ **Náhoda** originálu je registr R (`$4F71`). Worker má vlastní seedovaný
generátor (xorshift ze `seed`, 7 bitů jako R); nástrojům bajty dodá záznam
originálu (`test.random`).

## Model → worker

| zpráva | co nese | co dělá |
|---|---|---|
| `init` | `session`, `initData` | nová hra; první snímek (průchod 0) hned |
| `controls` | `left`, `right`, `jump`, `action`, `pick1`, `pick2` (jen změněné stačí) | stav ovládání; stisk, který začal i skončil mezi dvěma průchody, se počítá jednou |
| `anyKey` | – | stisk, na který hra ovládání nemá (Enter, mezerník, klik myši, dotyk, OK a EXIT gamepadu): na obrazovce konce platí jako klávesa, jinde se zahodí |
| `pause` / `continue` | – | zastaví / pustí časovač |
| `tick` | – | jeden průchod; jen s `headless` (nástroje) |
| `reset` | – | konec hry, worker mlčí |

`initData`: `headless` (bez časovače), `seed` (16 bitů, 0 = 1; semínko
generátoru náhody), `passMs` (tik, výchozí 80), `blockingMs` (tik obrazu
ztráty života, výchozí 80), `endMs` (jak dlouho stojí obrazovka konce,
výchozí 6 000), `finishedMs` (doby obrazů závěru podle otáček zpoždění
originálu: `{0x05DC: 88, 0x0DAC: 40}`), `test` (jen nástroje: `random` =
bajty náhody v pořadí, jak je četl originál), `room` (místnost startu 0–30 nebo nic = start originálu;
`?devRoom=`), `pokes` (dvojice [adresa, bajt] zapsané do paměti před
startem; `?devPoke=`), `immortal` (★ schovaná volba originálu `$008B`,
životy se neubírají; `?devImmortal=1`), `data` – `cpc/screen` (z `title` si
worker bere režim, pera, rámeček a tvar obrazu; ty nastavuje zavaděč
kazety, program nikdy) a `cpc/rooms`, `cpc/sprites`, `cpc/panel`,
`cpc/game`, `cpc/sound` (paměť; `cpc/sound` je celá paměť přehrávače
znělky a periody not). Chybějící soubor, `passMs` / `blockingMs` / `endMs` ≤ 0,
neúplné `finishedMs` nebo místnost mimo 0–30 = zpráva `error`.

| ovládání | klávesa originálu | co dělá v originálu |
|---|---|---|
| `left`, `right` | `O`, `P` | chůze; obě naráz = vpravo |
| `jump` | mezerník | skok do strany, kam Wally hledí |
| `action` | `A`–`L` | vejít / šplhat / plavat / použít |
| `pick1`, `pick2` | `1`, `2` | kapsa: vzít, položit, vyměnit |

Nepřevedeno: joystick, pauza originálu (`ESC`, `$3510` – pauza je remaku),
nová hra `CTRL` + `SHIFT` + `ESC` (převedená, worker ji nemačká).

## Test flight (`initData.flight`)

Celá dohraná hra od startu originálu, kterou worker hraje sám (záznam
`fullgame`, 7 934 průchodů do 100 %). Data dělá `tools/cpc/mkflight.mjs`,
stránka `?testFlight` (`testFlightPage.php`) je schová do
`window.appIconSprite` a `GameModel` je pošle v `init` jako `initData.flight`:

| pole | význam |
|---|---|
| `keys` | průchody jako běhy `[počet, klávesy, …]`; klávesy jsou znaky `L`, `R`, `J`, `U` (akce), `1`, `2` (kapsy) |
| `random` | bajty registru R v pořadí, jak je originál četl – jdou místo `test.random` |
| `speed` | 1–32 (`?speed=N`), doplňuje stránka |
| `source`, `passes`, `outcome` | jméno záznamu, počet průchodů a konec (jen pro člověka a nápis) |

- Dokud průchody letu nedojdou, bere `pass3087()` šest ovládání z letu;
  `room`, `pokes` a `immortal` se neberou.
- Snímek nese `flight` = kolik průchodů letu už proběhlo (jinak `null`).
- `speed` > 1: každý obraz stojí `ms / speed`; **zvuky hraje** (`ay`
  i `sounds` – operátor 2026-12-25), ale žádný zvuk obraz nedrží: `ayT` je
  čas posledního zápisu snímku; obrazovka konce stojí svůj čas.
- Po posledním průchodu hra skončila závěrem – `gameOver` přijde jako jindy.

## Worker → model

| zpráva | co nese |
|---|---|
| `frame` | `session`, `pass` (pořadí snímku – roste i s obrazy blokující sekvence), `blocking` (obraz uprostřed průchodu originálu), `ending` (obrazovka konce originálu – poslední snímek hry), `room` (`($0062)`), **`video`** (16 384 B videopaměti `$C000`, přenesený buffer; ★ skryté části – znakové sady hry – jsou v něm nulové), `mode`, `inks` (16 barev firmwaru), `border`, `crtc` (`columns`, `hsync`, `rows`, `vsync`), `x`, `y` (Wally, `($0040)`, `($0041)`), `lives` (v záloze, `($2E7A)`), `solved` (vyřešené části, `($003B)`), `pockets` (dva nesené předměty, `$FF` = nic), `clock` (hodiny hry v ms, kde snímek začíná – součet dob předchozích snímků a zpoždění časovače), **`ay`** (★ CPC-M6: zápisy do zvukového čipu od minulého obrazu – `[t, registr, hodnota, …]`, `t` v mikrosekundách stroje od začátku zvuku snímku; zvukové rutiny jdou za sebou; ? zápisy znělky `$61F5` a šumu `$61AB` v něm nejsou, jen s `initData.writes` – nástroje), **`sounds`** (? připravené zvuky, které průchod zavolal: `jingle`, `noise` – model je spustí událostí `playSound` na sběrnici `sounds`, operátor 2026-12-25), `ayT` (kolik mikrosekund zvukové rutiny originálu ve snímku trvají dohromady), `holdMs` (jak dlouho snímek stojí: tik svého druhu, nebo `ayT` / 1000, když je delší), `text` (? běžící text, o který rutina místnosti od minulého obrazu žádala – `$4A3A`, ať už ho originál pustil, nebo mu jiný ještě běží: `{id, glyphs}` = číslo textu tabulky `$4945` a osm bajtů velkého fontu `$6DFA` na znak, bez 15 mezer konce, mezera prázdná; `null` = nikdo nežádá; `false` = snímek není obraz hry – závěr, obrazovka konce. Zobrazení text originálu ze snímku maže a pouští ho samo entitou, `GameModel.runText`) |
| `gameOver` | `session`, `won` (hra dohraná závěrem `$32F2`), `percent` (★ `($003B)` × 3, od `$50` + 4 – výpočet originálu) |
| `error` | `session`, `message` – `init` bez dat nebo s nesmyslným `passMs` / `blockingMs` / `endMs` / `finishedMs` / `room` |

Každá zpráva nese `session` z `init`; aplikace pustí k modelu jen zprávy
poslední relace.

## Tempo

★ Hlavní smyčka originálu `$3087` na snímek nečeká: průchod 77,8 ms (Wally
stojí) až 82,7 ms (chůze). ? Worker tiká po `passMs` = 80 ms rekurzivním
`setTimeout`, **jeden průchod na zavolání časovače, nic nedohání** (R-046):
opožděný časovač hru zpomalí, nikdy nezrychlí.

Snímek 0 (z `init`) je obrazovka po startu originálu; snímek průchodu je
videopaměť na jeho konci.

★ Zpoždění `$3211` (podle počtu spritů `$6EFC`) worker nedělá – tempo drží
časovač.

## Zvuk (CPC-M6)

★ Zvuk originálu jsou zápisy rovnou do registrů AY-3-8912 rutinou `$0148`
a čip hraje sám. Zvuky hry `$30D7` (tři až sedm zápisů za průchod) čas
neberou. ★ Dva zvuky smyčku originálu drží – jsou to vlastní smyčky zápisů
se zpožděním: znělka vyřešené části `$61F5` (638,6 ms) a šum zařízení
místnosti 16 `$61AB` (421,6 ms).

Snímek nese zápisy od minulého obrazu (`ay`) s časem v mikrosekundách od
začátku zvuku snímku a čas, který originál ve zvukových rutinách stráví
(`ayT`); čas mimo ně se nepočítá. Model je předá čipu `AY` svision
(`AudioManager.hearFrame`, sběrnice `game`) od místa snímku na hodinách
hry (`clock`) – ? jako připravený zvuk: zápisy krátkých zvuků snímku se
udělají jednou a drží pod jménem (`AudioManager.frameSound`, `effects`;
operátor 2026-12-26, jako Pyjamarama) a do proudu čipu se přimíchají.

? **Snímek, jehož zvuk je delší než jeho tik, stojí, dokud zvuk nedozní**
(`holdMs`): se znělkou 638,6 ms, se šumem 421,6 ms. Hodiny hry jdou o
`holdMs` dál. Jako verze ZX.

★ Závěr originálu: `CONGRATULATIONS!` 81× po 87,8 ms, sprite 42 kroků po
39,9 ms, celkem 9,03 s – worker stejně (`finishedMs`). Obrazovku konce po
posledním životě originál tiskne 540 ms; worker ji ukáže naráz.

## Nástroje

`tools/cpc/runworker.mjs` – worker bezhlavě proti partiím originálu
(`build/cpc/rules/`, ty bez zápisů do dat uprostřed): klávesy průchod po
průchodu, náhoda ze záznamu, po každém tiku viditelná videopaměť bajt po
bajtu, obrazy blokujících sekvencí proti otiskům originálu, zápisy do
čipu (s časy, `ayT`, `holdMs` a `clock` proti druhému průchodu záznamů
`build/cpc/sound/`), stav, obrazovka konce a `gameOver`; protokol, `pokes`, `immortal`,
pauza, relace, chybějící data, hodiny (obrazovka konce, závěr v časech
originálu).
