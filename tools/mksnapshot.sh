#!/bin/sh
# Z kazety udělá snapshoty (tools/twiplib.py, sources/docs/tape_layout.md):
#
#   build/threeweeks-loaded.z80   PC $FF0A — zavaděč z BASICu nahrál turbo blok
#                                 (videopaměť i program naráz), součet sedí
#                                 a běh pokračuje v bloku; program je zamíchaný
#   build/threeweeks.z80          PC $F6A6 — program se rozpletl (XOR úvodním
#                                 obrázkem, pak XOR registrem R) a startuje
#
# Potřebuje sources/tape/Three Weeks In Paradise - 48k.tzx (mimo git,
# sources/tape/README.md) a SkoolKit ve svision (R-008). tap2sna.py nahrává
# pulz po pulzu kódem ROM a pak kódem zavaděče (`fast-load=0`: žádná zkratka
# přes LD-BYTES); rozpletení provede simulovaný procesor včetně registru R.
# Výsledek porovná s obrazem složeným bez pulzů a bez CPU tools/matchimage.py.
# Simulované nahrání, ne build aplikace.
#
#   ./tools/mksnapshot.sh [kazeta.tzx [prefix]]   # jiná kazeta → build/<prefix>*.z80
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SK=$(cd "$ROOT/tools" && python3 -c 'import twiplib; print(twiplib.SKOOLKIT)')
TAPE=${1:-$(cd "$ROOT/tools" && python3 -c 'import twiplib; print(twiplib.TAPE)')}
PREFIX=${2:-threeweeks}
T2S="$SK/skoolkit-10.1.data/scripts/tap2sna.py"
mkdir -p "$ROOT/build"
[ -f "$TAPE" ] || { echo "chybi $TAPE - viz sources/tape/README.md"; exit 1; }
PYTHONPATH="$SK" python3 "$T2S" -c fast-load=0 --start 0xFF0A "$TAPE" "$ROOT/build/$PREFIX-loaded.z80" | grep -v '^\[' || true
PYTHONPATH="$SK" python3 "$T2S" -c fast-load=0 --start 0xF6A6 "$TAPE" "$ROOT/build/$PREFIX.z80" | grep -v '^\[' || true
