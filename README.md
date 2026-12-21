![](/images/app-icon-256x256.png)

Three Weeks in Paradise
=====================
The 1986 ZX Spectrum game, being rebuilt for modern web browsers.

## About
Three Weeks in Paradise was written in 1986 by David Perry and published by
Mikro-Gen — the fifth and last game of the Wally Week series. The music and
the sound are by Nick Jones, who also made the Amstrad CPC version; Neil
Strudwick and Chris Hinsley are credited as well. This is a
faithful remake based on the original tapes — not an emulator and not a
binary copy. It is built on the [svision](https://github.com/mitrenga/svision)
library.

The game has two versions switched in the menu (the item `PLATFORM`) — ZX
Spectrum 48K (the default) and Amstrad CPC. Each is a remake of its own
original and has its code in `app/<platform>/`, its data in
`data/<platform>/` and its tools in `tools/` (ZX) or `tools/<platform>/`.

**Status: both versions are a whole game with its sound (milestone M6),
checked by the tools — in a browser they have not been gone through yet,
and nobody has listened to them.** What remains is the tuning and the
release (M7).

Each version is the code of its original converted routine by routine,
running over the original's own memory: the menu on the scenery of the
original's menu, LOAD TAPE with the loading picture coming out of the bytes
that are heard, the original's intro, the 31 rooms built by the original's
screen routines, Wally walking, jumping, climbing and swimming, the scripts
of the rooms with their 90 rules, the two pockets, the animals and devices
of all the rooms, the loss of a life, `DEAD-E-POOS!` and
`CONGRATULATIONS!` with `YOU SOLVED nn%`. The original has no score; the
hall of fame takes the percentage.

- **ZX Spectrum 48K** — the sound is the beeper, write by write to the port
  in T states of the Z80: the effects, the noise read from the ROM, the
  tune in the game and the two-voice tune of the intro. Wally is drawn as a
  layer of his own colour, without the attribute clash (`COLOURS: NO CLASH /
  ORIGINAL` in SETTINGS > DISPLAY); the tune in the game is always on (the
  original's key `5` is not there).
- **Both versions** — the running text of the panel runs by itself at a
  constant speed, as an entity of its own over the game's picture (the
  original moves it half a character a pass; `?devSmooth=0` shows that).
- **Amstrad CPC** (CPC 464, mode 0) — the original does not call the
  firmware; it writes straight to the AY chip, and so does the remake, with
  the times in microseconds. The title plays the original's three-voice
  tune.

The original's main loop does not wait for the frame; the remake's worker
ticks every 80 ms. Where the original's sound holds its loop up, the frame
of the remake stands until the sound ends. The joystick and the pause of
the original are not converted (the remake has its own), and neither is the
sound of the original's menu of controls.

Supported:
- keyboard (redefinable keys)
- gamepad
- touchscreen
- PWA application

Everything is checked against the running original — the whole memory after
every pass of the main loop, byte for byte. The ZX Spectrum version
(`tools/`):

| tool | what it compares | checks | differences |
|---|---|---|---|
| `matchimage.py` | the memory image assembled from the tape without pulses or CPU, against the simulated pulse-by-pulse load, the unscrambling run by the simulated CPU, and four other witnesses | 482 403 | 0 |
| `matchloading.py` | the loading picture: tape block, saved file, video memory after loading, other tapes | 55 296 | 0 |
| `playrzx.py --image` | a recording of the whole game made from the Erbe release, replayed over the reference tape image | 48 360 | 0 |
| `matchscreen.mjs` | the original's intro and menu composed by the converted print routine (40 screens), and the routine alone on 400 made-up streams | 581 779 | 0 |
| `matchtape.mjs` | LOAD TAPE: data against the tape, pulses, and the video memory step by step against a simulated load | 2 424 297 | 0 |
| `matchrooms.mjs` | the start, the panel and all 31 rooms built by the converted routines, with the steps of the wipe | 5 701 278 | 0 |
| `matchsprites.mjs` | the sprite and erasing routines called alone — 3 959 cases | 44 587 992 | 0 |
| `matchpanel.mjs` | the panel, the window, the water, the pockets with every object | 3 196 336 | 0 |
| `matchphysics.mjs` | the game without the animals: 75 075 passes of 323 records, the whole memory after every pass | 4 622 144 677 | 0 |
| `matchrules.mjs` | whole games with the original's code untouched: a recording of a player solving the game to 100 % and 155 scripted games, 106 043 passes | 7 343 047 657 | 0 |
| `matchentities.mjs` | the 27 kinds of animals and devices, each from records of its own: 173 380 passes of 537 records | 12 009 131 262 | 0 |
| `matchsound.mjs` | the sound: every write to the speaker's port and its time in T states — the routines alone, the intro's tune, 156 games | 14 269 999 | 0 |
| `runworker.mjs` | the worker: the original's games given to it through its protocol alone, frame by frame | 1 582 237 234 | 0 |
| `runapp.mjs` | the application without a browser: models, menu, dialogs, intro, game, LOAD TAPE | 160 | 0 |

The Amstrad CPC version (`tools/cpc/`):

| tool | what it compares | checks | differences |
|---|---|---|---|
| `matchimage.py` | the memory image built from the tape without pulses, against the simulated load, a load in MAME and the disk release | 207 332 | 0 |
| `matchscreen.mjs` | the title composed by the converted print routine | 121 471 | 0 |
| `matchtape.mjs` | LOAD TAPE: the tape's own loader microsecond by microsecond over 62 tapes, the faulty ones among them | 572 154 | 0 |
| `matchrooms.mjs` | the start and all 31 rooms: the buffer, the screen, the dirty rectangles | 6 450 970 | 0 |
| `matchsprites.mjs` | the sprite routines called alone — 2 216 cases | 90 564 052 | 0 |
| `matchpanel.mjs` | the panel and the pockets with every object | 7 524 561 | 0 |
| `matchphysics.mjs` | the game without the animals: 78 284 passes of 375 records, all 64 KB after every pass and the writes to the AY in order | 5 136 434 861 | 0 |
| `matchrules.mjs` | whole games with the original's code untouched: 94 507 passes of 233 records | 6 195 470 103 | 0 |
| `matchentities.mjs` | the 27 kinds of animals and devices, each from records of its own, and a whole game solved from the original's start: 142 471 passes of 578 records | 9 345 441 630 | 0 |
| `matchsound.mjs` | the sound: every write to the AY and its time in microseconds — the routines alone, the title's tune, 234 games | 1 346 771 | 0 |
| `runworker.mjs` | the worker: the original's games given to it through its protocol alone, with the sound and its times | 3 119 899 421 | 0 |
| `runapp.mjs` | the application without a browser, and the switch of the platform both ways | 161 | 0 |


## Controls
| key | action |
|---|---|
| ← → | walk |
| Space | jump |
| ↑ | enter / swim / climb / use |
| 1, 2 | pick up or drop with pocket one / two |
| Esc | pause |

All keys can be redefined in the menu.


## Requirements
- PHP 8.1+
- nginx
- MySQL / MariaDB
- Node.js + terser, for building the bundle (`npm i -g terser`)
- es-check, for the ES2018 compatibility gate in `svtool verify` (`npm i -g es-check`)
- Python 3, only for the tools that extract and verify the data of the original


## Install
(`~/` below refers to the project root, not your home directory.)
- clone this repository
- clone library repository https://github.com/mitrenga/svision **next to it** —
  `~/app/svision` is a relative symlink to `../../svision`
- check symlink ~/app/svision
- configure nginx (example: ~/config/nginx.conf)
- create path ~/js with permissions 0777
- create database (script: ~/config/createDB.sql) — the hall of fame needs it;
  the game itself starts without it
- create configuration file ~/config/config.php (example: ~/config/config.php.sample)
- build the production bundle: ~/app/svision/tools/svtool build bundle


## Developer mode
`$devMode = true;` in `~/config/config.php` serves the sources under `app/`
directly, without a bundle, and bypasses the service worker;
`['serviceWorker' => true]` keeps the service worker; `false` or not set is
production (minified bundle + service worker). `$devModeName` is a label
shown in the top border of the screen, so a development instance is
recognizable at a glance.

`?devSeed=<n>` starts the game from a given seed, `?devRoom=<0-30>` in a
given room. `?devImmortal=1` switches on the original's hidden option (no
life is lost), `?devPoke=<address>:<value>,…` writes bytes into the game's
memory at its start. `?devPlatform=<zx|cpc>` picks the version of the game
for one page load, whatever the cookie says. `?devSmooth=0` shows the
running text of the panel the way the original moves it — half a character
a pass, out of its video memory — instead of the remake's own text entity
(for comparing the two). All of them work in developer mode only.


## Build & tooling
The `svtool` CLI (`~/app/svision/tools/svtool`) builds and checks the deploy. Run it from the project root:
- `svtool build bundle` — minified production bundles, one per platform listed in `config/compile.json`: `js/bundle.<version>.<platform>.min.js` (requires terser)
- `svtool build debug-bundle` — the same concatenation left unminified, for debugging on a device whose console cannot be opened
- `svtool verify` — check the `js/` deploy is complete, matches the current sources, and stays within ES2018
- `svtool info` — show the app version, deploy state and the most recent database records
- `svtool clean` — remove everything generated from `js/`


## Game data
The data of the game are in `data/`, described in
[data/README.md](data/README.md). The server sends them to the application
in a single request (`db/appData.php`). Each file is written by one tool from
`tools/` ([tools/README.md](tools/README.md)), never by hand, so the
application runs from this repository as it is. The protocol between the
game and its worker is in [app/zx/WORKER-PROTOCOL.md](app/zx/WORKER-PROTOCOL.md)
and [app/cpc/WORKER-PROTOCOL.md](app/cpc/WORKER-PROTOCOL.md).

Regenerating or verifying the data needs the original, which is copyrighted
and **not part of this repository**; it goes to `sources/`. The program of
the original is not in the data: LOAD TAPE plays it as noise. Only the
stretches of memory the converted routines read are there — the rooms, the
sprites, the texts, the tables, the tunes and the game's variables — and,
for the ZX Spectrum version, the 256 bytes of the ROM the original reads
its noise from (the ROM's font comes from svision).


## Repository layout
| path | contents |
|---|---|
| `app/zx/`, `app/cpc/` | the ZX Spectrum and the Amstrad CPC version of the game — ES modules; the workers are classic scripts |
| `data/` | the data extracted from the originals; `data/zx/` and `data/cpc/` those of a version |
| `tools/` | extraction (`dump*`, `mk*`), recording (`trace*`) and verification (`match*`) tools |
| `db/` | PHP endpoints: game data, hall of fame, statistics |
| `config/` | nginx, database, bundle configuration |
| `images/` | poster, cover, application icon and favicon |


## Credits
- **Three Weeks in Paradise** © 1986 Mikro-Gen, written by David Perry. This is an
  unofficial fan remake, not affiliated with the original's authors or
  publishers.
- The ZX Spectrum version prints with the ZX Spectrum ROM font and reads
  the noise of one room from the ROM © Amstrad plc; Amstrad permits its
  redistribution for non-commercial use.
- Built on the [svision](https://github.com/mitrenga/svision) library.


## License
The remake's source code is licensed under CC BY-NC-SA 4.0, see the
[LICENSE](LICENSE) file. The license does not cover the original game — its
graphics, texts, music and the data extracted from it belong to their
authors.
