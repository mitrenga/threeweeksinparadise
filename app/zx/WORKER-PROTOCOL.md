# Protokol mezi `gameModel.js` a `gameWorker.js` (verze ZX)

Worker drží hru a tiká. Model do něj posílá jen vstupy a kreslí to, co
dostane zpátky (R-037: kreslí se na zprávu `frame`, smyčka modelu je
záloha).

## Stav: M6 – celá hra se zvukem

Worker má **paměť originálu** – 64 KB naplněných z `data/zx/sound.json`,
`rooms.json`, `sprites.json`, `panel.json` a `game.json` a fontem ROM
z `init` – a nad ní
**hlavní smyčku originálu s rutinami místností** (`gameRules.js` nad
`gameLogic.js` nad `roomRenderer.js`, klasické skripty přes
`importScripts`):

- **start hry `$BCCF`** jako originál: mazání, start `$C579`, Wally na
  `$58B8`, panel `$C2F9`, první místnost `$D53F`
- **průchod = `GameLogic.passBBBA()`**, celá hlavní smyčka `$BBBA`: skript
  místnosti, rutiny místnosti před Wallym (`$CE73`, tabulka `$E6D8`) a po
  něm (`$CE83`, tabulka `$E69A`) – zvířata, zařízení, lana, voda –, pohyb
  Wallyho, kapsy, šíp, ztráta života, přechody místností, běžící text,
  panel
- **konce originálu**: `$BB90` po posledním životě a závěr `$BC6E` po
  poslední hádance, oba s `YOU SOLVED nn%`
- snímek nese **videopaměť originálu** (6912 bajtů) a vrstvu Wallyho

## Zvuk (M6)

★ Zvuk originálu je beeper ve smyčkách uvnitř průchodu, které si program
časuje sám: efekty `$A741`, tóny `$A886` (série `$A8EE`, `$A91E`), šum
`$A8FF` (délky pulzů = bajty ROM) a noty hudby `$F49C`. Převedené rutiny
(`gameLogic.js`) dávají **každý zápis na port `$FE`** s T-stavem, ve kterém
jeho `OUT` začíná (`tools/matchsound.mjs` drží každý zápis proti originálu).

? Slyšet ale nejsou ty zápisy (operátor 2026-12-25, jako Manic Miner):
snímek **jmenuje zvuky**, které průchod od minulého obrazu zavolal
(`sounds`: `effect0`–`effect12`, `pockets`, `solved`, `noise`), a model je
spustí událostí `playSound` na sběrnici `sounds` jako jeden zvuk
(`game:effect8+effect8` – zvuky jednoho průchodu za sebou). Data –
seznamy pulzů z týchž rutin – připravuje `AudioManager` (`titleSound.js`)
a drží si je. Zvuk, který zazněl před obrazem, jde s ním; v posledním
snímku průchodu je i všechno po posledním obrazu. Z převedených rutin
workeru zbývá délka zvuku (`beeperT`); zápisy samotné (`beeper`,
`beeperTune`) nese snímek jen nástrojům (`initData.writes`).

? **Kroky** (efekt 5) hraje originál jen s vypnutou hudbou: model posílá
zprávu `music` podle toho, jestli je hudba slyšet (pauza `MUSIC: MUTE`,
posuvník MUSIC na nule), a bez hudby tak jdou kroky mezi `sounds`.

? **Hudba ve hře hraje sama** na sběrnici `gameMusic`: celé kolo (198 dvojic
not ze seznamu `$F518`, dvojice po 160 ms = dva tiky, 31,7 s) jako
připravený seznam pulzů dokola od prvního snímku hry do obrazovky konce,
ať hra dělá cokoli. Noty se mezi `sounds` nejmenují.

★ **Zvuk originálu smyčku drží.** ? Zvuk kratší než tik nic nemění; **obraz,
jehož zvuk je delší než jeho tik, stojí, dokud zvuk nedozní** (`holdMs` =
větší z tiku a `beeperT` / 3500): vyřešená hádanka 297 ms, šum místnosti 16
323 ms. Hodiny hry jdou o `holdMs` dál.

★ Hudba ve hře hraje od startu (dvě noty každý druhý průchod, 2 × 16 ms)
a klávesa `5` originálu ji vypíná a zapíná; bez hudby jsou slyšet kroky
(efekt 5 každý třetí průchod chůze). ? Remake má vypínač v nastavení:
`initData.music` a zpráva `music` – worker za hráče zmáčkne klávesu `5`
originálu, kdykoli hudba není tak, jak má být.

| ovládání | klávesa originálu | co dělá |
|---|---|---|
| `left`, `right` | `O`, `P` | chůze; ★ obě naráz = vpravo |
| `jump` | spodní řada | skok, vždycky do strany, kam Wally hledí |
| `action` | `A` (nahoru) | vejít / šplhat / plavat / použít – čtou ji skripty místností (`$F6E8`); s lukem v kapse šíp |
| `pick1`, `pick2` | `1`, `2` | kapsa: vzít, položit, vyměnit |

Klávesy originálu `3` (barva Wallyho), `4` (pauza), `5` (hudba), návrat do
menu (`CAPS` + `SPACE`) a schovanou volbu remake jako ovládání nemá
(`../../ZADANI.md` §10).

★ **Blokující sekvence** originálu – několik obrazů uvnitř jednoho průchodu:
stírání nové místnosti `$D4BE` (4 kroky) a ztráta života `$BD96`
(95 obrazů). Worker je ukazuje po obrazu na tik (`blocking` ve snímku)
a tik je kratší (`blockingMs`); ovládání se během ní nečte a stisk, který
mezitím přišel a skončil, se zahodí. Po `init` je snímek 0 panel pod
prázdnou plochou, snímky 1–4 kroky stírání, od snímku 5 průchody.

? **Vrstva Wallyho** (`frame.wally`, R-036): originál dává Wallyho buňkám
žlutý inkoust i s kulisou. Snímek nese, co v těch buňkách bylo předtím
(`cells`), a jeho vlastní body (`points`); `GameAreaEntity` s `COLOURS:
TRUE` buňky vrátí a body položí žlutě barevnou rovinou, s `ORIGINAL` ukáže
videopaměť, jak je.

? **Vrstvy věcí, zvířat a zařízení** (`frame.sprites`, operátor 2026-12-19):
★ věc barví své čtyři buňky i s kulisou (`$A451`), tulák jako Wally
(`$C224`); zvířata a zařízení barvu nemají a berou inkoust buněk, přes které
jdou. Snímek nese, co v obarvených buňkách bylo předtím (`cells`), a vrstvy
bodů s barvou: věc v barvách svých buněk, tulák žlutě, zvíře **celé svou
vlastní pevnou barvou** z tabulky remaku `GameLogic.SPRITE_COLOURS`. Obrazy stavby
místnosti (stírání) vrstvy nemají.

? **Masky jsou černé všude** (`frame.sprites.holes`, operátor 2026-12-19):
★ maska spritu body kolem něj maže – na černém papíru je to černý okraj,
na barevném (červený kmen místnosti 0) není vidět nic. Snímek nese body,
které masky vymazaly v buňkách s barevným papírem; `COLOURS: NO CLASH` je
rozsvítí černým inkoustem. ★ Co rutina místnosti natiskne přes sprite až
po něm (sloup s cedulí místnosti 0), zůstává celé kulisou.

? **Kulisa v popředí nemaže** (`frame.sprites.behind`, operátor 2026-12-19):
★ sloup s cedulí místnosti 0 se tiskne přes netopýry a Wallyho celými
znaky, takže je mažou i prázdné body jeho buněk. Ve všech místnostech
kromě `GameLogic.COVERED_ROOMS` (zatím žádná) a buněk
`GameLogic.COVERED_CELLS` (patky sloupů místnosti 5, truhla místností 6 a 13,
tabule se sloupem místnosti 25, sloupek cedule místnosti 29) snímek nese body spritů, které
jsou vidět kolem tvaru kulisy – tam, kde jsou natištěné buňky prázdné až ke
svému okraji; `COLOURS: NO CLASH` je rozsvítí barvou spritu.

? **Siluety** (`frame.sprites.silhouettes`, operátor 2026-12-20): ★ většina
zvířat masku nemá (`$E1D3`, `$E34E` body jen přičtou ke kulise). Sprity
z `GameLogic.SILHOUETTES` (hmyz místnosti 3, slimák místností 13 a 28,
padající kameny místnosti 24) dostanou masku spočítanou
z tvaru: tvar o bod širší dokola a vyplněné, co uzavírá. Dvojice offset
a bity mimo vlastní body spritů; `COLOURS: NO CLASH` je ukáže černě.
`frame.sprites.cleared` jsou siluety v barvě papíru (ryby ve vodě místností
18 a 23): tytéž dvojice, zobrazení ty body zhasne. V místnostech
`GameLogic.PAPER_MASK_ROOMS` (18, 23) nejsou ani černé díry masek (`holes`) –
Wally ve vodě má lem v barvě vody.

? **Kulisa bez atributového efektu** (`frame.scenery`, operátor 2026-12-20):
★ buňka, která se od sousedů liší papírem nebo jasem, je vidět jako čtverec
(pravé boky kopečků ve vodě místností 18 a 23). `GameLogic.RECOLOURED` říká,
které buňky se ukážou s jiným atributem: `cells` = dvojice offset do
videopaměti a atribut, `layers` = {pen, points} – jejich body si nechají
původní inkoust a prázdné body uvnitř tvaru (v řádku mezi jeho prvním
a posledním bodem) inkoust `fill` – kopeček má uvnitř dál tmavší modrou,
jen ne jako čtverec. Jen `COLOURS: NO CLASH`; `null`, když místnost nic takového nemá.

★ **Konec hry** je obrazovka originálu. Po posledním životě přijde za
posledním obrazem ztráty života snímek s `ending: 'gameOver'`
(`DEAD-E-POOS!`). Závěr `$BC6E` je blokující sekvence 307 obrazů – 200×
`CONGRATULATIONS!` v měnících se barvách a 107 kroků spritu –, každý stojí
tak dlouho jako v originálu (`finishedMs`), a za ní snímek s
`ending: 'solved'`. ★ Originál pak čeká na klávesu a vrátí se do menu;
? worker obrazovku konce drží `endMs` nebo do nového stisku ovládání
(nejdřív po vteřině) a pak pošle `gameOver`.

## Hodiny: průchod hlavní smyčky

★ Originál běží se zakázaným přerušením a hlavní smyčka `$BBBA` na snímek
nečeká: průchod trvá 3,4–5,8 snímku stroje (`tools/tracecadence.py`).
? Worker tiká každých **`passMs` = 80 ms** (návrh, `../../ZADANI.md` §10)
rekurzivním `setTimeout`, **jeden průchod na zavolání časovače, nic se
nedohání** (R-046): opožděný časovač průchod prodlouží, nikdy neudělá dva
naráz. `clock` jsou hodiny hry v ms – o zpoždění časovače se posunou.
Obraz blokující sekvence stojí **`blockingMs` = 60 ms** (★ originál 58 ms
mezi obrazy ztráty života, 80 ms mezi kroky stírání).

## Náhoda

★ Jediná náhoda originálu je registr R (`LD A,R` na `$D985`). ? Remake má
na jeho místě vlastní generátor (xorshift 32 bitů) se semínkem z `init`
(`seed`, 16 bitů): stejné semínko = stejný běh. `Math.random()` se
nepoužívá. Model bere semínko z času, ve vývojovém režimu z `?devSeed=`
(R-058). ★ Náhodu čtou jen rutiny místností (`$D985`: semínko `$B942` × 41
XOR registr R). Nástroje dosadí bajty registru R ze záznamu originálu
(`test.random`); když dojdou, jde dál generátor.

## Zprávy do workeru

| `id` | pole | význam |
|---|---|---|
| `init` | `session`, `initData` | nová hra; `initData`: `seed` (0–65535), `passMs`, `blockingMs` a `endMs` (ms, nepovinné), `finishedMs` (nepovinné: ms obrazu závěru podle počtu otáček zpoždění `$BC35`, klíče 750 a 3500), `immortal` (nepovinné: ★ schovaná volba originálu `$F6F6` – dotyky životy neberou; `?devImmortal=1`), `test` (nepovinné, jen nástroje: `random` = bajty registru R), `writes` (nepovinné, jen nástroje: snímky nesou i zápisy na port `$FE`), `headless` (bez časovače, tiká se zprávou `tick`), `data` (povinné: objekt se soubory `zx/rooms`, `zx/sprites`, `zx/panel`, `zx/game`), `font` (povinné: 768 bajtů fontu ROM `$3D00`–`$3FFF` – ROM v repozitáři není, model dává font svision), `room` (nepovinné, 0–30: místnost startu, `?devRoom=`), `pokes` (nepovinné: dvojice adresa–hodnota zapsané do dat originálu při startu, `?devPoke=B934:E,F6AB:60`), `music` (nepovinné, výchozí `true`: hudba ve hře; `false` = worker ji v prvním průchodu vypne klávesou `5` originálu). `data` od M6 i `zx/sound` |
| `music` | `on` | ? vypínač hudby za hry: další průchod zmáčkne klávesu `5` originálu, když hudba není, jak má být |
| `controls` | `left`, `right`, `jump`, `action`, `pick1`, `pick2` | celý stav ovládání (pravdivostní hodnoty); neznámá pole se ignorují, chybějící se nemění |
| `anyKey` | – | stisk, na který hra ovládání nemá (Enter, mezerník, klik myši, dotyk, OK a EXIT gamepadu): na obrazovce konce platí jako klávesa, jinde se zahodí |
| `pause` | – | zastaví časovač |
| `continue` | – | rozjede ho; doba pauzy se do hodin nepočítá |
| `tick` | – | jen s `headless`: právě jeden průchod |
| `reset` | – | zahodí stav, worker stojí do dalšího `init` |

Stisk, který skončí dřív, než ho průchod přečte, se pro ten průchod
podrží.

## Zprávy z workeru

Každá nese `session` z `init`; aplikace pustí k modelu jen zprávy poslední
relace (`GameApp.workerSession`).

| `id` | pole | význam |
|---|---|---|
| `frame` | viz níž | stav po průchodu; po `init` hned snímek průchodu 0 |
| `gameOver` | `won`, `percent` | konec hry: přijde po obrazovce konce originálu (po `endMs` nebo stisku), worker stojí. `percent` jsou procenta originálu (`$B99B`), `won` = hra dohraná (závěr `$BC6E`) |
| `error` | `message` | `init` se nepovedl (chybí data nebo font, nesmyslné `passMs` / `blockingMs` / `endMs` / `finishedMs`, místnost mimo 0–30); worker stojí |

`frame`:

| pole | význam |
|---|---|
| `pass` | číslo průchodu od `init` |
| `clock` | hodiny hry v ms, kde průchod začíná |
| `passMs` | délka tiku |
| `ending` | `false`, nebo obrazovka konce originálu: `'gameOver'` / `'solved'` |
| `border` | barva rámečku 0–7 (★ hra má černý, `$A4C9`) |
| `screen` | `Uint8Array` 6912 B – videopaměť originálu (předává se jako transferable) |
| `blocking` | snímek je obraz blokující sekvence (stírání, ztráta života, závěr, obrazovka konce), ne konec průchodu |
| `room`, `lives` | ★ `($F6CD)`, `($B933)` |
| `x`, `y` | ★ poloha Wallyho `($F6AB)`, `($F6AC)` |
| `pockets` | ★ dva nesené předměty `($B934)`, `($B935)`; 255 = nic |
| `colourOff` | ★ `($F6CF)` ≠ 0: Wally bez vlastní barvy |
| `solved` | ★ `($F6A6)`: kolik částí hry je vyřešeno |
| `wally` | vrstva Wallyho, nebo `null`: `cells` = dvojice (offset atributu ve videopaměti, atribut před obarvením), `points` = dvojice (offset v bitmapě, jeho bity); `parts` = jeho barvy po bodech z `zx/colours` – vrstvy `{pen, points}` kreslené přes `points` (bez souboru prázdné) |
| `sprites` | vrstvy ostatních spritů, nebo `null`: `cells` jako u `wally` (dávají se po jeho), `under` a `over` = vrstvy pod a nad body Wallyho v pořadí kreslení, každá `{pen, points}` – atribut pera (inkoust a BRIGHT) a dvojice (offset v bitmapě, bity); `holes` = dvojice (offset v bitmapě, bity) děr masek k rozsvícení černě |
| `controls` | stav ovládání, jak ho worker drží |
| `seed`, `random` | semínko a poslední bajt generátoru |
| `sounds` | ? jména zvuků, které průchod od minulého obrazu zavolal, v pořadí originálu (`effectN`, `pockets`, `solved`, `noise`; noty hudby ne) – model je spustí jako připravený zvuk |
| `beeper`, `beeperTune` | jen s `initData.writes` (nástroje): zápisy na port `$FE` od minulého obrazu – `[t, bajt, …]`, `t` v T-stavech od začátku zvuku snímku – a které z nich jsou noty hudby (`[od, do, …]`) |
| `beeperT` | kolik T-stavů zvuky snímku trvají dohromady |
| `holdMs` | jak dlouho snímek stojí: jeho tik, nebo jeho zvuk, když je delší |
| `text` | ? běžící text, o který rutina místnosti od minulého obrazu žádala (`$D39D` – ať už ho originál pustil, nebo mu jiný ještě běží): `{id, text}` – číslo textu tabulky `$D2A7` a jeho znaky (bez 15 mezer konce); pruh z nich skládá zobrazení připraveným tučným fontem ROM (`GameApp.boldFont`); `null` = nikdo nežádá; `false` = snímek není obraz hry (závěr, obrazovka konce). Zobrazení text originálu ze snímku maže a pouští ho samo entitou (`GameModel.runText`) |
| `music` | ★ hudba ve hře je zapnutá (bit 7 `($F6FA)` = 0) |

## Test flight (`initData.flight`)

Hra originálu, kterou worker hraje sám – celá nahrávka RZX do 100 %. Data
dělá `tools/mkflight.mjs`, stránka `?testFlight` (`testFlightPage.php`) je
schová do `window.appIconSprite` a `GameModel` je pošle v `init` jako
`initData.flight`:

| pole | význam |
|---|---|
| `entry` | `[adresa, hodnota, …]`: stav, se kterým nahrávka do hry vstupuje; zapíše se po načtení dat, před startem `$BCCF` |
| `table` | různé sady čtení ovládání průchodu, každá `{ovládání: [0 / 1, …]}` se jmény `GameLogic.newControls()` |
| `runs` | průchody jako běhy: znak abecedy `FLIGHT_ALPHABET` = index do `table`, za ním počet průchodů desítkově (bez čísla 1) |
| `random` | bajty registru R v pořadí, jak je originál četl – jdou místo `test.random` |
| `speed` | 1–32 (`?speed=N`), doplňuje stránka |
| `source`, `passes`, `outcome` | jméno záznamu, počet průchodů a konec (jen pro člověka a nápis) |

- Dokud průchody letu nedojdou, bere `passBBBA()` ovládání z letu: ★ každé
  čtení ovládání dostane další hodnotu, kterou v tom průchodu četl originál
  (nahrávka mění klávesy i uvnitř průchodu a mačká i klávesy, které remake
  nemá). Hráčovo ovládání, `MUSIC`, `room`, `pokes` a `immortal` se neberou.
- Snímek nese `flight` = kolik průchodů letu už proběhlo (jinak `null`).
- `speed` > 1: každý obraz stojí `ms / speed`; **zvuky hraje** (`sounds` –
  operátor 2026-12-25), ale žádný zvuk obraz nedrží; hudba hry běží svou
  rychlostí; obrazovka konce stojí svůj čas.
- Po posledním průchodu hra skončila závěrem – `gameOver` přijde jako jindy.
