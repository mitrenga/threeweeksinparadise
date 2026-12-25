# Data vytažená z originálu

Commituje se. Každý soubor má nástroj, který ho vyrobí — jinak by to nebyl
podklad, ale ruční práce.

| soubor | co v něm je | vyrábí |
|---|---|---|
| `global.json` | výchozí stav hry z operandů startu `$BCCF` / `$C579`: životy, místnost, poloha Wallyho, kapsy, rámeček; společný všem verzím (R-065) | `tools/mkglobal.py` |
| `zx/screen.json` | úvod (`$F6A6`, `$F7AF`) a menu ovládání originálu (`$BBA5`): adresy proudů tiskové rutiny, tabulky kulis a položek, a 17 úseků paměti, které tisk čte (proudy, znaková sada, celá tabulka adres řádků `$A2BD`) – 2 548 B; z ROM se čte jen font, ten dodá svision | `tools/dumpscreen.py` |
| `zx/tape.json` | tři bloky kazety, jak znějí: délky pulzů, pilot, pauzy; hlavička i s bajty | `tools/mktape.py` |
| `zx/loading.json` | začátek turbo bloku – značka a 6912 B úvodního obrázku –, čísla řádku 10 BASICu (barvy, `LOADING`) a barvy pruhů zavaděče | `tools/mktape.py` |
| `zx/rooms.json` | místnosti: 31 seznamů `$C977` (sloupec, řádek, prvek; podmínky `$FE n v`), ukazatele na prvky `$7C87`, proudy prvků a znaky, které tisknou, barvy místností `$D170`, 20 předmětů `$E526`, tabulky rutin místností `$E69A` / `$E6D8` (jen adresy – rutiny jsou kód M4 / M5); `operands` = vektor znaku a znaková sada – 12 699 B | `tools/dumprooms.py` (po `tracerooms.py`, `tracepanel.py`) |
| `zx/sprites.json` | tabulka zrcadlení `$6B00`, barvy a 24 spritů předmětů `$9C6D` / `$9CBD`, adresy řádků obrazovky `$A2BD`, sprity panelu `$B790`, **Wally `$E71C`: 18 fází, na kazetě zrcadlově** – 5 904 B | `tools/dumpsprites.py` |
| `zx/panel.json` | panel: proudy rámu, okna a mazání jmen, hladina `$AA90`, jména 20 předmětů `$E562`, tabulka slov `$D23C` – 886 B | `tools/dumppanel.py` (po `tracepanel.py`) |
| `zx/game.json` | tabulky hlavní smyčky `$BBBA` (M3) a rutin místností (M4): skripty místností `$C620` se šablonami `$C60C`, plošiny `$D7CC` / `$D7ED`, tabulka skoku `$C46B`, návraty po ztrátě života `$BD28`, běžící text `$A41F` a jeho texty, místnosti tuláka `$DF08`, hudba ve hře `$F518`; **seznamy zvířat a jejich fází** (`$D8E9`, `$D92E`, `$D9D3` …), sprity zvířat a zařízení, proudy rutin místností, texty konců `$BB20` a závěru `$BC3D`, a co dalšího hra čte – 47 úseků, 6 832 B | `tools/dumpgame.py` (po `tracephysics.py` a `tracerules.py`) |

| `zx/sound.json` | **zvuk** (M6): tabulka efektů `$A70B` (9 efektů po šesti bajtech pro `$A741`) a ★ **256 bajtů ROM 48K `$0000`–`$00FF`**, které šum místnosti 16 `$A8FF` čte jako délky pulzů – oba úseky jdou do paměti workeru; `tune` = úvodní hudba `$F813` pro `app/zx/titleSound.js`: tabulka půlvln `$F896` (54 B) a 75 not po třech bajtech od `$F8CC` (délka, tón 1, tón 2) – obojí rovnou base64 –, `loop` = pořadí noty, od které jde dokola – 310 B úseků | `tools/dumpsound.py` |
| `cpc/screen.json` | **titulka verze CPC** (CPC-M1): tabulka kulisy `$2EFE`, proudy tiskové rutiny `$5F11`, texty `$2F86` a znakové sady, které tisk čte – ty leží ve skrytých částech videopaměti; `title` = režim, pera, rámeček, tvar obrazu (CRTC) a operand tiskárny `$5E90` – 28 úseků, 2 448 B | `tools/cpc/dumpscreen.py` (po `tracescreen.py`) |
| `cpc/tape.json` | kazeta CPC, jak zní: čísla zavaděče `$A034` z operandů, tvar obou turbo bloků (pilot, synchronizace, pulzy nul a jedniček), soubor `PARADISE`, texty a pera firmwaru, tvar obrazu zavaděče (`display.picture`, `display.game`), časy stroje | `tools/cpc/mktape.py` |
| `cpc/loading.json` | úvodní obrázek z prvního turbo bloku: 16 384 B videopaměti `$C000`, ★ bajty, které obraz 32 × 24 neukazuje, jsou nulové (v originálu znakové sady hry) | `tools/cpc/mktape.py` |
| `cpc/rooms.json` | **místnosti verze CPC** (CPC-M2): tabulka seznamů `$47F1` (31 místností, 27 seznamů: sloupec, řádek, prvek; podmínky `$FE n v` přes slova `$48DB`), 129 prvků `$10D8` a jejich proudy, ★ **znakové sady ze skrytých částí videopaměti** (4 016 B), tabulka předmětů `$594B`; `variables` = proměnné pod programem čtené dřív, než je hra zapíše (`$0092`, `$0094` = 0), 38 úseků, 14 736 B | `tools/cpc/dumprooms.py` (po `tracerooms.py`, `tracesprites.py`, `tracepanel.py`) |
| `cpc/sprites.json` | **sprity verze CPC**: adresy řádků obrazovky `$5D10`, masky `$6199`, tabulky tří sad (`$7106` panel 5, `$7172` předměty 20, `$934B` Wally 20 fází) a jejich proudy běhů; ★ Wally je na kazetě zrcadlově (`$2E79` = 1, bajt je v `cpc/game.json`); `operands` = stav v operandech 18 instrukcí – 8 úseků, 5 860 B | `tools/cpc/dumpsprites.py` (po `tracesprites.py`) |
| `cpc/game.json` | **hra verze CPC** (CPC-M3, od CPC-M4 i rutiny místností: seznamy zvířat a jejich fází, sprity zvířat a zařízení, proudy, texty konců `$2FC3` a závěru `$32DF` – datové mezery kódu rutin celé a co partie četly): tabulky hlavní smyčky `$3087` – stav po nahrání `$2E77`, podlahy `$33B3`, podmínky a akce skriptů `$3531`, skok `$3AD3`, šablony a skripty místností `$3C68` / `$3C7C`, běžící texty `$4945`, plošiny `$4DA0`, místnosti tuláka `$55BD`, a co smyčka četla a jinde není (znělka vyřešené části, sprity šípu a tuláka); `variables` = proměnné pod programem čtené před zápisem (časovače zvuku `$0000`–`$0003`, `$0093`) – 76 úseků, 8 980 B (CPC-M5 přidala 240 B, které čte jen sjíždějící zařízení místnosti 4 a celá hra od startu) | `tools/cpc/dumpgame.py` (po `tracephysics.py`, `tracerules.py` a `traceentities.py`) |
| `cpc/panel.json` | **panel verze CPC**: proudy rámu a textů `$07F1` / `$07F8`, hladina `$3905`, mazání jmen, `NOTHING` `$4AAE`, jména 20 předmětů `$5987`, tabulka slov `$48DB` – 30 úseků, 1 334 B | `tools/cpc/dumppanel.py` (po `tracepanel.py`) |

| `cpc/sound.json` | **zvuk verze CPC** (CPC-M6): paměť přehrávače hudby `$01AC`–`$01BB` (ukazatele hlasů, kroky, ★ počitadla doznívání a hlasitosti, která start přehrávače nenuluje), periody not `$0332` (49 slov), znělka vyřešené části `$0394` (7 not) a tři hlasy hudby titulky `$03A3`, `$040C`, `$0479`; 4 úseky, 436 B; adresy hlasů z operandů jsou konstanty přehrávače (`TitleTune.TITLE_VOICES`, hlídá je `dumpsound.py`). Zvuky hry `$30D7` a šum `$61AB` data nemají (zápisy z kódu) | `tools/cpc/dumpsound.py` |
| `zx/tune128.json` | **úvodní hudba varianty ZX 128K** (operátor 2026-12-20: hraje v úvodu při `COLOURS: TRUE`, hudba 48K při `COLOURS: ORIGINAL`): paměť přehrávače `$C135` / `$C16D` ze stránky 0 kazety 128K – stav `$C125`–`$C134` (★ počitadla doznívání a hlasitosti start nenuluje), periody 49 not `$C2AB` a tři hlasy `$C30D`–`$C43F`; `tune` = začátky hlasů a otáčky zpoždění z operandů – 3 úseky, 421 B. Čte hlavní vlákno (`app/zx/titleTune128.js`), do paměti workeru nejde | `tools/dumptune128.py` |

Pět souborů hry verze CPC (`cpc/rooms`, `cpc/sprites`, `cpc/panel`, `cpc/game`, `cpc/sound`) je paměť workeru CPC (`app/cpc/roomRenderer.js`, `gameLogic.js`); `cpc/sound` čte i hlavní vlákno (`app/cpc/titleTune.js` – hudba titulky a ukázka SOUNDS).

Pět souborů hry (`sound`, `rooms`, `sprites`, `panel`, `game`) dohromady je **paměť originálu, jak ji worker potřebuje**
(`RoomRenderer.loadFile`): úseky pod klíči, žádný nezasahuje do
instrukcí (`simlib.data_file` to hlídá), stav v operandech instrukcí jako
dvojice klíč–hodnota. Proudy a znaky jsou to, co originál při stavbě
všech místností a panelu opravdu četl – `match*` proto běží nad pamětí,
která má mimo data `$A5`.

**Úseky jsou v datech pod klíči, ne pod adresami** (operátor 2026-12-24,
obě verze, stejně jako `pyjamarama`):

- úsek je `{"key": "roomScripts", "bytes": "…"}` (base64); stav
  v operandech instrukcí (`operands`) a proměnné pod programem verze CPC
  (`variables`) jsou `{"key", "value"}`
- kde klíč v paměti leží, ví **jen tabulka aplikace** ve třídě, která data
  do paměti klade: `RoomRenderer.MEMORY` (`app/<verze>/roomRenderer.js` –
  místnosti, sprity, panel, hra, zvuk), `ScreenComposer.MEMORY` (obrazovky
  mimo hru), `TitleTune128.MEMORY` (hudba 128K verze ZX)
  a `TitleTune.MEMORY` (zvuk verze CPC v hlavním vlákně)
- nástroje `dump*` drží každý klíč proti té tabulce
  (`svision/tools/retro/datakeys.py`) – když klíč chybí nebo má jinou
  adresu, vypíšou řádky, které do ní patří. **Nový úsek = klíč v nástroji
  `dump*` + řádek v tabulce aplikace**
- klíč, který má v souboru víc úseků (hra čte jen kousky), nese pořadí
  podle adresy: `roomStreams1`–`17`, `gameData1`–`…`; když přibude úsek
  uprostřed, pořadí se posune a nástroj vypíše nové řádky tabulky
- **poznámky v datech nejsou** (`note`, `what`, délky, adresy tabulek,
  přehledy místností, počty spritů a předmětů): co úsek je, říká klíč
  a komentář u něj v nástroji `dump*`; počty si nástroje `match*` berou
  z délek úseků
- ★ adresy, které jsou **hodnotou**, v datech zůstaly: ukazatele uvnitř
  bajtů originálu a parametry obrazovek mimo hru (`title` a `menu`
  v `zx/screen.json` – proudy a tabulky tiskové rutiny, `vectors`; `title`
  a `vectors` v `cpc/screen.json`), začátky hlasů v `zx/tune128.json`,
  parametry zavaděčů v `tape.json` a `loading.json`
- prohlížeč se starými daty v localStorage na novém kódu spadne na
  neznámém klíči – cache smazat

Co v datech **není**: program originálu a font ROM (dodává svision). Z ROM je v datech jen 256 bajtů pro šum (`sound.json`). Každý soubor, který si model bere
přes `loadDataFiles()`, musí být i v `$files` nebo `$platformFiles` v `../db/appData.php`.
Soubory verze jsou v `data/<platforma>/` a jejich klíč tu cestu nese
(`zx/tape`).
| `zx/colours.json` | **barvy spritů po bodech** pro `COLOURS: NO CLASH` (operátor 2026-12-25): Wally – 18 obrazů 24 × 32 jako řádky znaků palety (`GameLogic.COLOUR_PENS`, 15 barev ZX Spectra), ve formátu editoru spritů svision (R-068). **Upravuje ho editor** na `/spriteEditor` (jen `$devMode`; `db/editorSpriteList.php`, `db/editorSaveSprite.php`) – měnit jde jen barva bodu, tvar je originál a drží ho server i `tools/mkcolours.mjs`. ★ První obraz je kopie posledního (hra si ho tak při startu přepíše). Soubor musí být zapisovatelný pro webový server – skupina `www-data` s právem zápisu, nastaví `tools/checkPerms.sh --fix` (sudo; po novém checkoutu znovu); do paměti workeru nejde, worker z něj dělá masky (`GameLogic.loadColours`) | editor spritů; tvar `tools/mkcolours.mjs` |
