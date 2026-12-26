# Nástroje projektu

Prefixy podle `../../METHODOLOGY.md`: `dump*` (data z originálu),
`trace*` (záznam z běhu), `match*` (porovnání), `mk*` (artefakty),
`run*` (běh kódu aplikace bez prohlížeče), `*lib` (sdílené).

Spouští se z kořene projektu. Nástroje v Node jsou `*.mjs` a jako první si
berou `app/svision/tools/nodeEnv.mjs` (R-001); kód aplikace načítají z `app/`,
worker jako klasický skript. Každý `match*` má proměnnou prostředí, kterou
se mu podstrčí kopie převodu se záměrnou chybou (zkouška nástroje).

| nástroj | co dělá |
|---|---|
| `twiplib.py` | **jedno místo, kde je napsané, co je na kazetě** (verze ZX 48K): bloky TZX i TAP, zavaděč z BASICu (parametry z operandů), turbo blok přes celou RAM, rozpletení programu (`unscramble()`: 26 B XOR úvodním obrázkem, pak 41 625 B XOR registrem R), `memory_image(stage='loaded' / 'start')`, kazety Erbe, snapshot z nahrávky RZX |
| `tapinfo.py [--basic] [kazeta]` | vypíše kazetu blok po bloku, BASIC, parametry zavaděče a vrstvy rozpletení |
| `mksnapshot.sh [kazeta [prefix]]` | kazeta → `build/threeweeks-loaded.z80` (vstup `$FF0A`, program zamíchaný) a `build/threeweeks.z80` (start `$F6A6`, rozpletený simulovaným procesorem) – simulované nahrání pulz po pulzu, ne build |
| `matchimage.py` | **akceptace M0**: obraz bez pulzů a bez CPU × simulované nahrání × rozpletení simulovaným procesorem × soubor TAP × dvě kazety Erbe × snapshot nahrávky RZX (proti Erbe) – 482 403 kontrol / 0; rozdíl Erbe × předloha (792 B v bufferu obrazu) jen popíše |
| `matchloading.py [--write]` | **akceptace M0**: úvodní obrázek – blok × `.scr` × videopaměť po nahrání a na startu × TAP × Erbe – 55 296 kontrol / 0 |
| `traceloading.py [--analyze]` | co je vidět při nahrávání pulz po pulzu, snímek po snímku → `build/loading/` (329 obrazů, konec ve snímku 10 559) |
| `playtrace.py` | běh originálu se skriptem kláves → snímky, výpisy RAM, mapa pokrytí |
| `playrzx.py [--loop $BBBA] [--map …] [--image]` | přehrání nahrávky RZX (celá hra do 100 %, 16 756 průchodů hlavní smyčky); `--image` = nahrávka z kazety Erbe přehraná nad předlohou, RAM na konci proti přehrání nad Erbe – 48 360 kontrol / 0 |
| `mkasm.py [--coverage] [--code-map] [--ctl-from-map]` | pokrytí z nahrávky RZX a 14 skriptovaných běhů (≈ 5 min), mapa kódu (statický průchod + tabulky nepřímých skoků: 9 533 B kódu z 41 891 B), disassembly → `sources/asm/` |
| `tracecadence.py [--cmio --passes N --list --script …]` | délka průchodu hlavní smyčky `$BBBA` v T-stavech: 237 251–≈ 400 000 T, chůze bez hudby průměr 4,11 snímku = 82 ms |
| `tracestate.py [běh …]` | které bajty programu se za hry mění (nahrávka RZX + skriptované běhy): 8 857 adres, z toho 31 v operandech 22 instrukcí a 282 B kódu na jedno použití pod buffery |
| `simlib.py` | volání rutin originálu v simulátoru nad obrazem paměti (`call()`), co se četlo dřív, než se zapsalo, úseky pro `data/` (`data_file()` – úsek nesmí zasahovat do instrukcí) |
| `../svision/tools/retro/datakeys.py` | **klíče úseků v datech** (operátor 2026-12-24): data nesou klíč, adresu drží tabulka aplikace (`RoomRenderer.MEMORY`, `ScreenComposer.MEMORY`, `TitleTune128.MEMORY`, CPC `TitleTune.MEMORY`); `Table.check()` drží klíče nástrojů `dump*` proti ní a vypíše řádky, které v ní chybí, `write()` zapíše datový soubor, klíč s více úseky dostane pořadí; používají ho `simlib.py`, `cpc/simlib.py` a `dumptune128.py` |
| `tracescreen.py` | originál od startu `$F6A6`: 18 kol úvodu po fázích (videopaměť a čas v T-stavech), menu ovládání po klávesách `1`–`3` → `build/ref/*.scr`, `title.json` |
| `traceprint.py [--cases N --seed S]` | tisková rutina `$A4E9` / `$A612` volaná sama na 400 náhodných proudech ze všech 18 druhů řídicích kódů → `build/ref/print.json` (registry a každý změněný bajt paměti) |
| `dumpscreen.py` | → `data/zx/screen.json`: proudy a tabulky úvodu a menu, úseky paměti podle toho, co originál při tisku četl (17 úseků, 2 548 B) |
| `matchscreen.mjs [--verbose]` | **akceptace M1**: `app/zx/screenComposer.js` proti originálu – font, 40 obrazovek × 6912 B, zápisy jen do videopaměti, čtení jen z dat, časy úvodu, tisková rutina na 400 umělých proudech – 581 779 kontrol / 0; `TWIP_COMPOSER` |
| `mktape.py` | → `data/zx/tape.json` a `data/zx/loading.json` |
| `matchtape.mjs [--verbose]` | **akceptace M1**: data proti kazetě, pulzy hlavičky a začátku turbo bloku v T-stavech s událostmi, šum, 329 obrazů nahrávání proti krokům `app/zx/romLoader.js`, rámeček – 2 424 297 kontrol / 0; `TWIP_LOADER`, `TWIP_SOUNDS` |
| `mkglobal.py` | → `data/global.json` z operandů startu hry |
| `mkcolours.mjs [--check]` | `data/zx/colours.json` (barvy Wallyho po bodech, formát editoru spritů svision) proti kresbě originálu: bod kresby bez barvy dostane barvu těla, barva mimo kresbu zmizí, paleta = `GameLogic.COLOUR_PENS`; `--check` jen hlásí – 18 obrazů, 4 227 bodů / 0. Barvy mění editor na `/spriteEditor` |
| `checkPerms.sh [--fix [skupina]]` | práva souborů, které ukládá editor spritů (`data/zx/colours.json`): vlastník vývojář, skupina `www-data`, `rw-rw-r--` – jako v Endless Universe; `--fix` používá sudo. Práva nejsou v gitu |
| `mkflight.mjs [--name rzx] [--out testFlightPage.php]` | **test flight** verze ZX: nahrávka RZX celé hry do 100 % (`build/rules/rzx.json`) → let `zx` ve stránce `testFlightPage.php` (stav vstupu, čtení ovládání po průchodech jako běhy, bajty registru R; 16,5 KB). Než data zapíše, přehraje je `app/zx/gameWorker.js` v atrapě workeru (`initData.flight`): videopaměť posledního obrazu každého z 16 755 průchodů proti originálu / 0 rozdílů, konec závěrem a `gameOver` se 100 %. `testFlightPage.php` v kořeni je odkaz do `../testflights/threeweeksinparadise/` a nese data letů všech verzí v sobě (konstanta `FLIGHTS`, zapisuje `flightPage.mjs`) – jiný odkaz hra nepotřebuje |
| `runworker.mjs` | **worker M4** (do M2 scéna bez hry, v M3 záznamy `build/physics/`): `app/zx/gameWorker.js` v atrapě workeru – protokol, **137 partií `build/rules/` zadaných jen přes `controls` a `tick`** s náhodou ze záznamu (`test.random`; bez nahrávky RZX, bez zápisů do dat uprostřed a bez kláves, které remake nemá): pět obrazů startu, blokující obrazy proti otiskům originálu, poslední snímek průchodu celá videopaměť, místnost, poloha, kapsy, životy, obrazovka konce (`ending`) a `gameOver` s procenty; ztráta života, schovaná volba, **závěr 307 obrazů proti otiskům a časům originálu**, `endMs` a stisk, vrstva Wallyho, ovládání, semínko, hodiny (R-046) – 590 794 489 kontrol / 0 (≈ 1 min); `TWIP_WORKER`, `TWIP_RULES`, `TWIP_LOGIC`, `TWIP_RENDERER` |
| `runapp.mjs` | aplikace bez prohlížeče: modely, menu na kulise originálu, dialogy, úvod originálu v časech originálu, hra (data a font do `init` workeru, snímek, vrstva Wallyho a `COLOURS`, šest ovládání, pauza, `gameOver`), LOAD TAPE krok po kroku, zvuky kazety – 139 kontrol / 0; `TWIP_APP` (kopie `app/zx/`); jak to vypadá, neví |
| `tracerooms.py` | originál rutinu po rutině: start `$C579`, panel, stavba `$D53F` každé z 31 místností (i s 21 kombinacemi příznaků podmínek a jako změna místnosti), kroky stírání, průchod kreslení s barvou Wallyho a bez → `build/rooms/` (83 případů; `reads.json`, `pcs.json`). Tabulky rutin místností `$E6D8` a `$E69A` přepsané na prázdnou rutinu `$D196` – zvířata a zařízení jsou M4 / M5 |
| `tracesprites.py` | rutiny spritů a mazání volané samy: `$E3FD`, `$E1D3`, `$E25B` / `$E269`, `$E34E`, `$A624`, `$E17E`, `$A451`, `$E500`, `$E4A9`, `$C217`, zrcadlení `$E0FE` → `build/sprites/` (3 959 případů, 6 353 volání) |
| `tracepanel.py` | panel `$C2F9`, postavy `$C35F`, okno, voda `$C2C4`, kapsy `$D436` / `$D42D` se všemi předměty → `build/panel/` (458 případů) |
| `dumprooms.py`, `dumpsprites.py`, `dumppanel.py` | → `data/zx/rooms.json` (25 úseků, 12 699 B), `sprites.json` (6 úseků, 5 904 B), `panel.json` (11 úseků, 886 B): úseky paměti podle toho, co originál při měření četl; úsek nesmí zasahovat do instrukcí |
| `matchlib.mjs` | společné pro `match*` M2: převod nad pamětí `$A5` s daty, font ROM, počítadlo, porovnání obrazovky, bloku a **účinků** (každý bajt, který originál zapsal, a nic jiného) |
| `matchrooms.mjs [--verbose]` | **akceptace M2**: `app/zx/roomRenderer.js` proti `build/rooms/` – paměť po startu, panel, buffery a obrazovka po každém kroku stírání a průchodu kreslení, čtení jen z dat, tisková rutina se znakem do bufferu na 400 umělých proudech – 5 701 278 kontrol / 0; `TWIP_RENDERER` |
| `matchsprites.mjs [--verbose]` | **akceptace M2**: rutiny spritů proti `build/sprites/` – 44 587 992 kontrol / 0; `TWIP_RENDERER` |
| `matchpanel.mjs [--verbose]` | **akceptace M2**: panel proti `build/panel/` – 3 196 336 kontrol / 0; `TWIP_RENDERER` |
| `coverage.py` | pokrytí kódu M2 z `pcs.json` tří tracerů: 1 517 z 1 517 instrukcí |
| `dumpscripts.py [místnost …]` | čitelný výpis skriptů místností `$C620` (90 pravidel ve 31 místnostech: podmínky → akce, šablony `$FB` / `$FA` rozvinuté); `script(M, room)` pro `tracephysics.py` |
| `tracephysics.py [--list] [--add] [záznam …]` | **originál průchod po průchodu**: start `$BCCF`, pak hlavní smyčka `$BBBA` se skriptem kláves (`L R U J 1 2 3 5`, `X` schovaná volba, `Q` návrat do menu) a se zápisy do dat před startem i uprostřed záznamu; rutiny místností vypnuté v datech (`$E6D8`, `$E69A` → `$D196`), kód bez záplat. Průchod = klávesy, události (obraz `$D50F` a krok stírání s otiskem videopaměti, volání zvuku) s časem v T-stavech, každý změněný bajt `$4000`–`$FFCD`, délka v T → `build/physics/` (323 záznamů, 75 075 průchodů, ≈ 6 min na 6 jádrech; `index.json`, `reads.json`, `pcs.json`). Záznamy: start, stání, chůze se semínkem, všechny vstupy místností, **každé pravidlo skriptů splněné i s každou podmínkou zvlášť nesplněnou**, 20 předmětů, meze braní a šípu, ztráta života ve všech místnostech s podlahou, šplhání, plavání, pády, běžící text, tulák, mrkání. Hlásí pokrytí kódu M3 (1 392 z 1 392 instrukcí); `--add` přidá vyjmenované záznamy k hotovým |
| `dumpgame.py [--partial]` | → `data/zx/game.json` (47 úseků, 6 832 B): tabulky hlavní smyčky a rutin místností celé (skripty `$C620`, plošiny, seznamy zvířat a fází, texty konců – `WHOLE`, `WHOLE_RULES`) a k nim, co originál v záznamech `build/physics/` a `build/rules/` četl; po každé změně záznamů znovu. `--partial` nehlídá, že hra každou tabulku četla (neúplná sada záznamů) |
| `matchphysics.mjs [záznam …]` | **akceptace M3**: `app/zx/gameLogic.js` proti `build/physics/` – po každém průchodu celá paměť `$4000`–`$FFCD`, události v pořadí s otisky obrazů, konec záznamu; vrstva Wallyho proti dvěma dvojčatům téhož průchodu (barva vypnutá; obrázky Wallyho bez bodů) – 4 622 144 677 kontrol / 0 (≈ 4 min); převod, který nad pamětí skončí chybou, je rozdíl; `TWIP_LOGIC`, `TWIP_RENDERER`, `TWIP_SHOWN` = kolik rozdílů vypsat |
| `tracerules.py [--list] [--index] [záznam …]` | **originál běží celý a bez záplat kódu**, i s rutinami místností: `rzx` = nahrávka RZX celé hry do 100 % přehraná nad předlohou (16 756 průchodů, ≈ 25 min), 155 skriptovaných partií (`--list`; ≈ 12 min na 6 jádrech). Průchod = klávesy, **logická čtení ovládání v pořadí** (`reads` – nahrávka mění klávesy i uvnitř průchodu), události s časem v T-stavech (`f` obraz, `w` krok stírání, `b` stavba při startu, `s` zvuk, `r` čtení registru R, `d` zpoždění, `k` čekání na klávesu), každý změněný bajt, konec (`script` / `gameOver` / `solved` / `menu`); zápisy do dat před startem (`pokes`), uprostřed (`at`) a stav vstupu nahrávky (`entry`) → `build/rules/` (156 záznamů, 106 043 průchodů; vedle každého `.meta`, z nich `index.json`, `reads.json`, `pcs.json`). Hlásí pokrytí kódu M4 (1 325 z 1 325 instrukcí) |
| `matchrules.mjs [záznam …]` | **akceptace M4**: `app/zx/gameRules.js` proti `build/rules/` – start, po každém průchodu celá paměť `$4000`–`$FFCD`, události v pořadí s otisky obrazů, čtení ovládání a náhody ze záznamu (nevyčerpané nebo chybějící čtení je rozdíl), konec partie; vrstva Wallyho dvěma dvojčaty průchodu (`TWIP_LAYER=0` je vynechá) – 7 343 047 657 kontrol / 0 (≈ 70 s); `TWIP_RULES`, `TWIP_LOGIC`, `TWIP_RENDERER` |
| `spritecolours.mjs [--stats]` | vlastní barvy spritů pro `COLOURS: NO CLASH`: přehraje `build/rules/` a `build/entities/` nad převodem a každému spritu (sada `($E409)` a číslo) spočítá barvu, ve které je v obrazech originálu nejčastěji – vypíše tabulku `GameLogic.SPRITE_COLOURS` k vložení (≈ 1 min); `--stats` i rozložení barev a místnosti. Tabulka je pravidlo remaku, upravuje se ručně |
| `ruleslib.mjs` | společné pro `matchrules.mjs` a `matchentities.mjs`: `matchRecords(adresář, jména, počítadlo)` přehraje záznamy originálu proti `app/zx/gameRules.js` (start, události, celá paměť, ovládání a náhoda ze záznamu, konec, vrstva Wallyho, vrstvy věcí a zvířat třetím dvojčetem – buňky neobarví nic) |
| `traceentities.py [--list] [--keep] [--index] [záznam …]` | **zvířata a zařízení po druzích**, nadstavba `tracerules.py` (originál bez záplat kódu, stejný tvar záznamu): 27 druhů (`KINDS`: rutiny a místnosti; každá instrukce kódu zvířat patří právě jednomu druhu nebo společnému kusu – nástroj to hlídá), druh × místnost × vchod s hráčem `seeker` (jde za zvířetem podle volání dotyku `$BD62` minulého průchodu), totéž s posledním životem, stavy druhů zápisem do dat, stání a procházky v každé místnosti, ztráta života v každé místnosti, místa mimo dosah běžné hry → `build/entities/` (537 záznamů, 173 380 průchodů, ≈ 25 min na 6 jádrech; vedle každého `.meta` s voláními dotyku, dotyky a ztracenými životy podle rutiny, z nich `index.json`, `reads.json`, `pcs.json`). Vypíše pokrytí po druzích z vlastních záznamů druhu (1 252 z 1 252 instrukcí) |
| `matchentities.mjs [záznam …]` | **akceptace M5**: záznamy `build/entities/` proti `app/zx/gameRules.js` jako `matchrules.mjs`; navíc každý druh z vlastních záznamů (pokrytí, dotyky, ztracený život a konec hry u druhů, které život berou), místa mimo dosah, náhoda ze seedovaného zdroje (týž obraz s týmž semínkem, jiný s jiným, žádné `Math.random()`) – 12 009 131 262 kontrol / 0 (≈ 2 min); `TWIP_RULES`, `TWIP_LOGIC`, `TWIP_RENDERER`, `TWIP_LAYER=0` |

Od M5 bere `dumpgame.py` i čtení `build/entities/reads.json` (data se
jimi nezměnila) a `runworker.mjs` hraje i záznamy `build/entities/` (406
z nich; dohromady 543 partií, 1 576 975 759 kontrol / 0).

M6 – zvuk:

| nástroj | co dělá |
|---|---|
| `tracesound.py [--list] [--only-routines] [záznam …]` | **zvuk originálu zápis po zápisu**: druhý průchod záznamů `tracerules.py` (tytéž partie, originál bez záplat kódu) s každým voláním zvukové rutiny – adresa, A, čas v průchodu, délka a zápisy na port `$FE` s časem v T-stavech (čas = T-stav, ve kterém `OUT` začíná) → `build/sound/<záznam>.json`, `.meta`, `index.json` (156 záznamů, 106 043 průchodů, 69 956 volání, 2 883 997 zápisů; ≈ 30 min na 6 jádrech); rutiny samotné → `routines.json` (efekty 0–8, `$A8EE`, `$A91E`, `$A8FF`, 68 případů noty `$F49C`); úvodní hudba → `tune.json` (první průchod a kolo dokola) |
| `dumpsound.py` | `data/zx/sound.json` – tabulka efektů `$A70B`, 256 B ROM pro šum, tabulka `$F896` a 75 not `$F8CC` úvodní hudby |
| `matchsound.mjs [záznam …]` | **akceptace M6**: rutiny samotné (převod workeru i `app/zx/titleSound.js`), úvodní hudba zápis po zápisu a její vzorky, 156 her se zvukem (každé volání: adresa, A, zápisy, délka; každý průchod: čas zvuku) – 14 269 999 kontrol / 0; `TWIP_LOGIC`, `TWIP_RULES`, `TWIP_SOUND` (kopie `titleSound.js`) |

Od M6 drží `runworker.mjs` i zvuk ve snímcích (`beeper`, `beeperT`,
`holdMs`) proti `build/sound/`, hudbu, kroky a vypínač `music`
(1 582 237 234 kontrol / 0) a `runapp.mjs` úvod se zvukem, `hearFrame`,
řádek `MUSIC` a ukázku SOUNDS (160 kontrol / 0). Od 2026-12-25 zvuk hry
hrají připravené seznamy pulzů (`AudioManager`, `titleSound.js`) spouštěné
událostí a hudba hry dokola na vlastní sběrnici: `matchsound.mjs` drží
i připravené rutiny (`pockets`, `noise`, `note`; 14 271 970 / 0),
`runworker.mjs` jména zvuků ve snímku (`sounds`; 1 582 237 243 / 0)
a `runapp.mjs` události a připravená data (222 / 0). `tracerules.py` dostal
jen háček `stops` a třídu hry jako parametr – jeho výstup se nezměnil.

`simlib.py` od M2: `GAME_STACK` (data hry leží i za blokem kazety),
`Watched.recent` (zápisy od posledního smazání; `written` se nemaže),
`game_reads()`, `game_writes()`.

## Zkouška nástrojů záměrnou chybou (M1, 2026-12-16)

Kopie souboru s jednou změnou, nástroj ji dostane proměnnou prostředí
a musí skončit s rozdílem. Nejdřív musí projít nezměněná kopie.

| nástroj | soubor | zachyceno | co prošlo |
|---|---|---|---|
| `matchscreen` | `screenComposer.js` | 42 ze 44 | atribut předaný mezi položkami tabulky `$A43D` a nulování atributu mezi fázemi úvodu – každý proud M1 si atribut nastaví sám; M2 je nedoložila – prvky místností si ho nastavují taky |
| `matchtape` | `romLoader.js` | 18 z 19 | `CLS` vyplní o řádek víc – řádek 22 hned přepíše barva dolní části obrazovky |
| `matchtape` | `tapeSounds.js` | 13 z 13 | – |
| `runworker` | `gameWorker.js` | 42 ze 42 | – |
| `runapp` | `app/zx/` (10 souborů) | 48 ze 49 | po posledním bajtu obrázku se neruší záložní časovač – model do té doby odejde |

Totéž pro M2 (2026-12-16; `TWIP_RENDERER`, `TWIP_WORKER`):

| nástroj | soubor | zachyceno | co prošlo |
|---|---|---|---|
| `matchrooms`, `matchsprites`, `matchpanel`, `runworker` | `roomRenderer.js` | 59 ze 67 (42 / 23 / 26 / 38) | tři změny bez účinku (číslo znaku × 8 jinak zapsané, bit jasu maskovaný a hned nastavený, XOR nulou při posunu 0); pět bez účinku na datech hry: bit FLASH při tisku do bufferu, přenos přes stránku při kroku na další řádek bufferu, číslo spritu nad 127, barva okna panelu v registru C, vstupní atribut prvku místnosti `piece × 2` (každý prvek si barvu nastaví sám) |
| `runworker` | `gameWorker.js` | 14 ze 14 | – |

Obrácená podmínka u kódu `$FE` nechala `matchrooms` běžet donekonečna –
nástroje nemají hlídání času; `matchpanel` a `runworker` ji chytily
rozdílem. Rutiny místností (M4 / M5) nástroje M2 neměří.

Jen z obrazovek úvodu a menu chytil `matchscreen` 31 ze 44: řídicí kódy
`$F2`, `$F6`, `$F8`, `$F9`, `$FA`, `$FC`, opakování znaku v řádku a hranice
kódů `$21` a `$5C` v nich nejsou. Proto `traceprint.py`.

Co nástroje M1 **neříkají**: jak aplikace vypadá a zní v prohlížeči
(`runapp` kreslí do atrapy plátna a zvuk nehraje), rozložení dotykových
zón, chování na skutečném gamepadu, délky zkrácené kazety na poslech.
`screenLayout.js` (časy úvodu, tik) se zkouší jen proti měření originálu,
ne záměrnou chybou – nástroje ho berou z aplikace.

Totéž pro M3 (2026-12-17; `TWIP_LOGIC`, `TWIP_WORKER`; změny vybírá
generátor se semínkem z jednoduchých záměn operátorů, konstant, adres
a vynechaných volání):

| nástroj | soubor | zachyceno | co prošlo |
|---|---|---|---|
| `matchphysics` | `gameLogic.js` | 112 ze 120 (první kolo 105 – čtyři díry v záznamech a nehlídané body vrstvy Wallyho, doplněno) | osm bez účinku na datech hry: nulování `$F6A8`, kde už nula je; bit 0 u akce „bit 7 dolů“ (hodnota `$8A`); lichý řádek Wallyho a lichý řádek předmětu; mez braní s maskou `$FE` (práh je sudý); volání rutiny místnosti `$CE73` (v M3 prázdná); výchozí stav ovládání; mez buněk vrstvy pod spodním okrajem obrazu |
| `runworker` | `gameLogic.js` | 78 ze 120 | hraje jen 261 záznamů bez zápisů do dat a bez kláves `3`, `5`, schované volby a návratu do menu; porovnává obraz, místnost, polohu, kapsy, životy – ne celou paměť. Hlídá worker, převod hlídá `matchphysics` |
| `runworker` | `gameWorker.js` | 47 ze 60 | bajt náhody (v M3 se nečte, 2×); procenta s prahem `$50` / `$51` (násobky tří, 2×); místnost 31 (chyba vyjde i tak) a výchozí místnost (je 0); čtení adresy v Node; počáteční hodnoty stavu přepsané `init` (2×); větev `post()` bez čekajícího obrazu mimo průchod (nenastává); **`lastTime` a pauza (4×) – posun hodin o zpoždění časovače po startu a po `continue` nástroj nerozliší** |

Totéž pro M4 (2026-12-17; `TWIP_RULES`, `TWIP_WORKER`; změny vybírá
generátor se semínkem – konstanta o jedničku, záměna operátoru):

| nástroj | soubor | zachyceno | co prošlo |
|---|---|---|---|
| `matchrules` | `gameRules.js` | 114 ze 120 (první kolo 113 – díra: Wally přesně uprostřed pásu místnosti 16, doplněn záznam `room16mid`) | šest bez účinku na datech hry: lichý bod / řádek Wallyho (3×: `$F6AC` < `$21`, práh `$3A` → `$39`, krok −4 s maskou `$FE`); práh procent `$50` (počet × 3 ho nedá); nulování `$F6A8`, kde už nula je; tisk proudu `$764B` rovnou na obrazovku, který týž průchod přepíše kopie bufferu |
| `runworker` | `gameWorker.js` | 53 ze 60 (první kolo 50 – nulové `passMs` / `endMs` a místnost, která není celé číslo, nástroj nezkoušel; doplněno) | sedm: počáteční hodnoty stavu přepsané `init` (`headless`); soubor dat bez úseků (chyba vyjde i tak); obrazovka konce hry, která skončí už při startu (nenastává); `lastTime` po `reset`; pauza u bezhlavého workeru (`||` → `&&`, časovač tam neběží); čtení adresy v Node; fronta obrazů, která v tom místě není nikdy prázdná |

Totéž pro M5 (2026-12-17; `TWIP_RULES`; 120 změn kódu zvířat a zařízení
v `gameRules.js` vybraných generátorem se semínkem – konstanta o jedničku,
záměna operátoru):

| nástroj | soubor | zachyceno | co prošlo |
|---|---|---|---|
| `matchentities` | `gameRules.js` | 119 ze 120 | maska `$FFFE` u ukazatele do seznamu zvířat roje `$D9F6` – adresy `$FF5E` + 4n jsou sudé, bez účinku |

Totéž pro M6 (2026-12-17; `TWIP_LOGIC`, `TWIP_SOUND`; 60 + 60 změn
zvukových rutin vybraných generátorem se semínkem):

| nástroj | soubor | zachyceno | co prošlo |
|---|---|---|---|
| `matchsound` | `gameLogic.js` | 57 ze 60 | tři: maska bitu, který následující posun zahodí; `B` = 0 v čekání tónu `$A886` (v datech nenastává); maska bez účinku na data |
| `matchsound` | `titleSound.js` | 60 ze 60 | – |

Úvodní hudba varianty ZX 128K (2026-12-20; operátor: hraje při `COLOURS:
TRUE`, hudba 48K při `COLOURS: ORIGINAL`):

| nástroj | co dělá |
|---|---|
| `tw128lib.py` | **kazeta varianty 128K** – jediné místo, které říká, co na ní je: BASIC, zavaděč `WAIT!` `$830B` a šest turbo bloků, kam jdou (z operandů zavaděče), součet každého bloku (★ druhý jde přes konec paměti a počítá i ROM 1 stroje 128K – `128-1.rom` SkoolKitu), stránky RAM a obraz paměti; spuštěná sama vypíše bloky a ověří součty |
| `tracetune128.py` | hudba originálu `$C0E8` v simulátoru (kód bez záplat, stránka 0): tři kola bez klávesy – každý zápis do AY s časem v T-stavech, délka, paměť přehrávače po každém kroku – a klávesa po 1, 100 a 512 krocích → `build/tune128/tune.json` (kolo 513 kroků, 899 zápisů, 74 302 945 T = 20,949 s; pokrytí kódu `$C0E8`–`$C2AA` 215 z 215 instrukcí; ≈ 20 s) |
| `dumptune128.py` | `data/zx/tune128.json` – paměť přehrávače, periody not a tři hlasy (3 úseky, 421 B) |
| `matchtune128.mjs` | `app/zx/titleTune128.js` proti originálu zápis po zápisu: tři kola, klávesa, skript čipu po setinách sekundy – 12 756 kontrol / 0; zkouška záměrnou chybou `TWIP_TUNE128` (kopie souboru v adresáři s `package.json` typu `module`) 156 ze 156 |

`runapp.mjs` od té doby drží i volbu hudby podle `COLOURS` (173 kontrol / 0) včetně návratu k hudbě 48K bez AudioWorkletu.

Ohledání místností varianty ZX 128K (2026-12-21; jen podklad pro rozhodnutí
operátora o místnostech 128K navíc – nic se neporovnává, remake z toho nic
nebere):

| nástroj | co dělá |
|---|---|
| `rooms128.py` | obrázky místností originálu 128K → `build/rooms128/room<nn>-128k.png`: originál (`tw128lib.py`, kód bez záplat, stránkování portem `$7FFD`) běží v simulátoru od startu hry `$8EE8`, na zastávce `$8EFA` před stavbou místnosti se zápisem do dat přepíše místnost `($6CD8)` a hlavní smyčka `$8DD4` udělá tři průchody bez kláves – s rutinami místností, tedy i se zvířaty a zařízeními; obraz je videopaměť po posledním průchodu. Bez argumentů místnosti 24 a 31–36, jinak čísla místností (0–36); `--wally x,y` postaví Wallyho jinam, `--48` udělá totéž nad variantou 48K (místnosti 0–30, `room<nn>-48k.png`) pro srovnání |

## Verze Amstrad CPC – `tools/cpc/`

CPC-M0 až CPC-M6 (2026-12-18). Stroj je `app/svision/tools/retro/cpc/cpcemu.py`
(firmware z `sources/rom/cpc464.rom` jen pro nahrání kazety), výstupy jdou
do `build/cpc/`.

| nástroj | co dělá |
|---|---|
| `cpc/twipcpclib.py` | **jedno místo, kde je napsané, co je na kazetě CPC**: bloky CDT, záznamy firmwaru se součty, turbo bloky, zavaděč (`loader_params()` – všechna čísla z operandů s kontrolou instrukcí okolo), `memory_image(stage='loader' / 'screen' / 'start')`, `program()`, `loading_screen()`, soubory z disku (`dsk_files()`, hlavičky AMSDOS); spuštěný sám vypíše kazetu a disk |
| `cpc/mksnapshot.py [--mame]` | nahrání kazety pulz po pulzu v simulátoru od `RUN"` → `build/cpc/state-{ready,loader,screen,start}.pkl`, `sim-*.bin`, `sim-load.json` (≈ 2 min; 253,8 s stroje); `--mame` totéž v MAME `cpc464` z WAV 250 kHz z týchž pulzů → `mame-*.bin` – simulované nahrání, ne build |
| `cpc/matchimage.py [--errors]` | **akceptace CPC-M0**: obraz bez pulzů × simulátor × MAME × disk (program 40 704 B, obrázek, pera obou režimů, CRTC) – 207 332 kontrol / 0; `--errors` zkouška chybami 13 z 13 |
| `cpc/simlib.py` | `Game` = stroj se záznamem zápisů do hradlového pole, CRTC a AY a čtení portů; `machine(stage)`, úseky paměti, `code_bytes()` z disassembly |
| `cpc/playtrace.py` | klávesy matice, skripty partií (`title`, `game`, `game2`, `game3`, `left`, `right`, `idle`, `joy`, `esc`, `cheat`), `play()` |
| `cpc/mkasm.py [--coverage --seconds N]` | pokrytí ze skriptovaných běhů → `sources/asm/cpc/coverage.txt` (3 695 instrukcí při 600 s na běh), disassembly → `threeweeks.asm` (10 194 B kódu, 5 151 instrukcí; statický průchod od vstupů a tabulek `$3531`, `$3539`, `$5AF4`, `$5AB6`) |
| `cpc/tracecadence.py [--seconds N]` | délka průchodu hlavní smyčky `$3087` a smyčky úvodu `$0119` v mikrosekundách, kdo čte VSYNC (nikdo) |
| `cpc/matchzx.py` | dvojice rutin ZX ↔ CPC podle vzoru prvních instrukcí: 214 rutin ZX, 81 s jednoznačným protějškem (31 na ≥ 10 instrukcí), 66 má metodu verze ZX |
| `cpc/tracescreen.py` | titulka originálu v simulátoru po krocích (`$305A` kulisa, `$2F86` texty): videopaměť, režim, pera, tvar obrazu, co rutiny četly → `build/cpc/screen/` |
| `cpc/traceprint.py` | tisková rutina `$5F11` samotná na 400 umělých proudech znaků a řídicích kódů → `build/cpc/screen/print.json` |
| `cpc/dumpscreen.py` | → `data/cpc/screen.json` (28 úseků, 2 448 B: tabulka kulisy, proudy, znakové sady titulky ze skrytých částí videopaměti; `title` = režim, pera, rámeček, CRTC, operandy tiskárny) |
| `cpc/matchscreen.mjs` | **akceptace CPC-M1**: `app/cpc/screenComposer.js` proti originálu – 121 471 kontrol / 0; zkouška chybami `TWIP_COMPOSER=soubor` 77 z 80 |
| `cpc/traceloading.py [jména…]` | zavaděč `$A034` v simulátoru na 62 páskách (oba bloky kazety, `badsum`, `timeout`, `shortpilot`, `glitch`, `edges`, 27 × `pilotNNN`, 28 × `syncNNN`): každý uložený bajt s časem, značky fází; `screens` = 74 snímků obrazovky od zapnutí po start programu → `build/cpc/loading/` |
| `cpc/mktape.py` | → `data/cpc/tape.json` (čísla zavaděče z operandů, tvar obou bloků, texty a pera firmwaru, tvar obrazu) a `data/cpc/loading.json` (obrázek 16 384 B, skryté části nulové) |
| `cpc/matchtape.mjs` | **akceptace CPC-M1**: `turboLoader.js` na všech páskách bajt po bajtu a po mikrosekundách, `firmwareScreens.js` proti snímkům stroje, obrázek po částech – 572 154 kontrol / 0; `TWIP_LOADER` 57 z 60, `TWIP_SCREENS` 8 ze 14 |
| `cpc/tracerooms.py` | **CPC-M2**: start hry `$3344` ve všech 31 místnostech, varianty příznaků seznamů (17, i tmavá místnost 21), přechody `$4B3B`, po každém průchod scény (i s Wallym otočeným) – 79 případů: videopaměť po krocích, buffer po stavbě, zápisy → `build/cpc/rooms/` (≈ 25 s) |
| `cpc/tracesprites.py` | sprity, fronty tisků, mazání, zrcadlení, `$31BD`, `$3211`, `$5ED3` rutinu po rutině nad vzorkem v bufferu i na obrazovce – 2 216 případů, 5 469 volání → `build/cpc/sprites/` (≈ 37 s) |
| `cpc/tracepanel.py` | panel po startu, 441 dvojic nesených předmětů, jména s podmínkou – 458 případů → `build/cpc/panel/` (≈ 9 s) |
| `cpc/dumpsprites.py`, `cpc/dumppanel.py`, `cpc/dumprooms.py` | → `data/cpc/sprites.json` (8 úseků, 5 860 B), `panel.json` (30, 1 334 B), `rooms.json` (38, 14 736 B, z toho 4 016 B ze skryté videopaměti): co rutiny četly a celé tabulky, žádný bajt instrukcí; v tomhle pořadí (místnosti berou, co zbylo) |
| `cpc/matchlib.mjs` | společné pro `match*` od CPC-M2: převod nad pamětí z dat se zbytkem `$A5`, `Counter` (videopaměť, zápisy, „nic jiného se nezměnilo“) |
| `cpc/matchrooms.mjs` | **akceptace CPC-M2**: `app/cpc/roomRenderer.js` proti záznamu místností – 6 450 970 kontrol / 0 (z toho tisková rutina sama na 400 umělých proudech 47 326) |
| `cpc/matchsprites.mjs` | **akceptace CPC-M2**: sprity a ostatní rutiny obrazu krok po kroku – 90 564 052 kontrol / 0 |
| `cpc/matchpanel.mjs` | **akceptace CPC-M2**: panel a nesené předměty – 7 524 561 kontrol / 0; zkouška chybami všech tří `TWIP_RENDERER=soubor` 112 ze 120 (109 třemi `match*`, další 3 `runworker`) |
| `cpc/coverage.py` | pokrytí kódu CPC-M2 záznamy `trace*`: 1 552 z 1 552 instrukcí převedených rutin |
| `cpc/dumpscripts.py [--zx]` | **CPC-M3**: skripty místností `$3C7C` čitelně (90 pravidel ve 31 místnostech); `--zx` je porovná s verzí ZX – 6 místností stejných, 21 jen s jinými souřadnicemi, 4 s jinými pravidly (14, 16, 17, 23) |
| `cpc/tracephysics.py [--list] [--add] [jména…]` | **CPC-M3**: originál od startu `$3344` po průchodech hlavní smyčky `$3087`, rutiny místností vypnuté v datech (tabulky `$5AF4` / `$5AB6` na prázdnou `$47E7`), kód bez záplat – 375 záznamů, 78 284 průchodů: celá paměť po průchodu (jen změny), každý obraz (otisk viditelné videopaměti u `$6E7A`) a každý zápis do AY v pořadí → `build/cpc/physics/` + `reads.json`, `pcs.json`, `index.json`; pokrytí kódu CPC-M3 1 810 z 1 810 instrukcí (≈ 20 min na 6 jádrech; `--add` přidá vyjmenované k hotovým) |
| `cpc/dumpgame.py [--partial]` | → `data/cpc/game.json` (76 úseků, 8 980 B: tabulky hry celé, datové mezery kódu rutin místností a konců celé a co hra četla a v ostatních souborech není; `variables` = proměnné pod programem čtené před zápisem); po `tracephysics.py`, `tracerules.py` a `traceentities.py` |
| `cpc/matchphysics.mjs [jména…]` | **akceptace CPC-M3**: `app/cpc/gameLogic.js` proti záznamům – start, po každém průchodu celých 64 KB, obrazy a zápisy do čipu v pořadí, konec – 5 073 087 638 kontrol / 0 (≈ 27 s); zkouška chybami `TWIP_LOGIC=soubor` 109 ze 120 |
| `cpc/tracerules.py [--list] [--keep] [--index] [jména…]` | **CPC-M4**: celý originál od startu `$3344` bez záplat kódu, rutiny místností zapnuté; 233 skriptovaných partií (start, náhodné procházky do konce hry, každá místnost ze všech vstupů, stání, ztráta života v každé místnosti, předměty v kapsách, příznaky zařízení, lana, proudy, voda, konce s různými procenty, závěr) → `build/cpc/rules/` (záznam + `.meta`, `index.json`, `reads.json`, `pcs.json`); události průchodu s časem v µs: obraz, zápis do AY, zpoždění, náhoda, čekání na klávesu; pokrytí kódu CPC-M4 1 534 z 1 534 instrukcí; celé ≈ 60 min na 6 jádrech, `--keep` jen chybějící |
| `cpc/ruleslib.mjs` | přehrávač záznamů `tracerules.py` proti `app/cpc/gameRules.js` (společný `matchrules` a `matchentities`) |
| `cpc/matchrules.mjs [jména…]` | **akceptace CPC-M4**: start, po každém průchodu události v pořadí a celých 64 KB, konec hry – 6 195 470 103 kontrol / 0 na 94 507 průchodech ve 233 záznamech (≈ 10 min); zkouška chybami `TWIP_RULES=soubor` 118 ze 120; `TWIP_FIRST=1` skončí prvním rozdílem |
| `cpc/runworker.mjs` | **akceptace CPC-M4 až CPC-M6**: `app/cpc/gameWorker.js` ve `vm` – 538 partií originálu z `build/cpc/rules/` a `build/cpc/entities/` (380, včetně celé hry `fullgame`) zadaných přes worker (klávesy zprávou `controls`, náhoda `test.random`, viditelná videopaměť po každém tiku, obrazy blokujících sekvencí proti otiskům, zápisy do čipu, stav, obrazovka konce bajt po bajtu, `gameOver` s `won` a procenty), závěr proti záznamu `finished`, `pokes`, `immortal`, ovládání, protokol, pauza, reset, hodiny (obrazovka konce, závěr v časech originálu) – od CPC-M6 i zvuk s časy ze 159 partií (`ay`, `ayT`, `holdMs`, `clock` proti `build/cpc/sound/`) – 3 119 899 421 kontrol / 0 (≈ 8 min; CPC-M5 3 119 425 338, CPC-M4 sama 1 318 625 234); `TWIP_WORKER` 46 z 60, `TWIP_RULES`, `TWIP_LOGIC`, `TWIP_RENDERER` |
| `cpc/mkflight.mjs [--out testFlightPage.php]` | **test flight** verze CPC: záznam `fullgame` (`build/cpc/entities/fullgame.json`) → let `cpc` ve stránce `testFlightPage.php` (klávesy po průchodech jako běhy, bajty registru R; 12 KB). Než data zapíše, přehraje je `app/cpc/gameWorker.js` v atrapě workeru (`initData.flight`): viditelná videopaměť posledního obrazu každého ze 7 933 průchodů proti originálu / 0 rozdílů, konec závěrem a `gameOver` se 100 %. data jdou do konstanty `FLIGHTS` stránky (`flightPage.mjs`); stránka `?testFlight` hraje let verze, kterou má hráč zvolenou, a `PLATFORM` v menu nabízí jen verze s letem |
| `cpc/traceentities.py [--list] [--keep] [--index] [jména…]` | **CPC-M5**: nadstavba `tracerules.py` – zvířata a zařízení **po druzích** (`KINDS`: 27 druhů, `SHARED`: 6 společných kusů; každá instrukce kódu patří právě jednomu), hráč `seeker` jde za zvířetem, stavy druhů a místa mimo dosah zápisem do dat, ztráta života v každé místnosti, celá hra `fullgame` (je-li `tools/cpc/fullgame.json`) – 578 záznamů, 142 471 průchodů → `build/cpc/entities/` (celé ≈ 60 min na 6 jádrech); vypíše pokrytí kódu po druzích (1 461 z 1 461 instrukcí) |
| `cpc/matchentities.mjs [jména…]` | **akceptace CPC-M5**: záznamy `build/cpc/entities/` proti `app/cpc/gameRules.js` (`ruleslib.mjs`) a co má CPC-M5 doložit – každý druh celý ze svých záznamů, dotyky, ztracené životy a konce, 31 místností se ztrátou života, místo mimo dosah, celá hra od startu bez zápisu do dat, náhoda ze seedovaného zdroje – 9 345 441 630 kontrol / 0 (≈ 15 min); zkouška chybami `TWIP_RULES=soubor` 117 ze 120 |
| `cpc/tracesound.py [--list] [--only-routines] [--keep] [--index] [jména…]` | **CPC-M6**: zvuk originálu zápis po zápisu do AY s časy v µs – 71 zvukových rutin volaných samostatně (`$30D7` ve všech stavech časovačů, `$2FAE`, `$61AB`, `$61F5`), kola hudby titulky `$0116`, dokud se stav přehrávače neopakuje, a druhý průchod partií `tracerules.py` a celé hry `fullgame` (234 záznamů, 102 441 průchodů, 139 895 volání, 131 802 zápisů) → `build/cpc/sound/` (≈ 25 min na 6 jádrech) |
| `cpc/dumpsound.py` | **CPC-M6**: `data/cpc/sound.json` – paměť přehrávače, tabulka period a proudy hlasů hudby titulky a znělky (4 úseky, 436 B) |
| `cpc/matchsound.mjs` | **akceptace CPC-M6**: rutiny samotné proti `app/cpc/gameLogic.js` / `gameRules.js` (zápisy, časy, délka, časovače a paměť přehrávače), hudba titulky proti `app/cpc/titleTune.js` včetně skriptu po 10 ms a 1 ms, partie přehrané s každým voláním zvuku – 1 346 771 kontrol / 0 (≈ 6 s); zkouška chybami `TWIP_LOGIC` 116 ze 120, `TWIP_RULES` 40 ze 40, `TWIP_TUNE` 60 ze 60 |
| `cpc/mkfullgame.py [--resume]` | **CPC-M5**: celá dohraná hra od startu originálu → `tools/cpc/fullgame.json` (7 934 průchodů, jeden ztracený život, bez zápisu do dat; ≈ 13 min). Plán z nahrávky RZX verze ZX (`build/rules/rzx.json`, 237 kroků), klávesy hledá `fullgameplan.mjs`, originál v simulátoru každý průchod potvrzuje otiskem paměti; stav po krocích v `build/cpc/fullgame/` |
| `cpc/fullgameplan.mjs` | hledač `mkfullgame.py`: A* po průchodech nad převodem `app/cpc/gameRules.js` a řízení kroků plánu (`Driver`: bez dotyků → předchozí krok déle → s dotyky → se ztrátou života), povídá si s `mkfullgame.py` řádky JSON; `--dry plan.json [doKroku]` hraje nad převodem samotným, ladění `TWIP_DEBUG`, `TWIP_FROM`, `TWIP_STATE`, `TWIP_KEYS`, `TWIP_WATCH` |
| `cpc/runapp.mjs` | aplikace CPC bez prohlížeče se skutečným workerem: menu na kulise, titulka proti obrazu originálu, hra (snímek 0 a průchod = obrazovky originálu, vpravo Wally jde, `gameOver` → GAME OVER s procenty), pauza, konec, celé LOAD TAPE, přepnutí ZX ↔ CPC, od CPC-M6 zvuk (ukázka SOUNDS 77 zápisů, skript hudby 2 190 snímků / 899 zápisů, titulka hraje dokola, první zápisy snímku do čipu, konec LOAD TAPE po jednom kole) – 213 kontrol / 0 (od 2026-12-26 i krátké zvuky snímku jako připravený zvuk); `TWIP_APP=adresář` 20 ze 60 (CPC-M1; dotyk, FPS a návraty obsluh kláves neprochází) |
| `cpc/browse.mjs [game]` | bezhlavé Chromium proti vývojovému serveru: boot → menu → `PLATFORM` dokola → LOAD TAPE → titulka → hra (CPC-M3: chůze, skok, kapsa, další místnost, pauza, ztráta života přes `?devPoke=5B:1`); snímky `build/cpc/shots/browser/`, hlásí `pageerror`, odpovědi ≥ 400 a chyby konzole – 0 chyb; `game` = krátká cesta bez pásky |

Obrázky obrazovky CPC (PNG z videopaměti, per a CRTC) dělá sdílený
`app/svision/tools/retro/cpc/cpcscreen.py`.
