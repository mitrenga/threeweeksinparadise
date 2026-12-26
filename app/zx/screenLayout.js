// begin code

/**
 * Geometry and timing of the Three Weeks in Paradise screen on the ZX
 * Spectrum, read out of the original's own code and measured on it
 * (sources/docs/screen_layout.md, hw_notes.md).
 *
 * The screen is the plain ZX Spectrum one: 256x192 pixels, attributes in 8x8
 * cells.
 */
export const ScreenLayout = {

  WIDTH: 256,
  HEIGHT: 192,

  CELL: 8,
  COLS: 32,
  ROWS: 24,

  // ★ rows 0-15: the play area, put together in a buffer (`$5B00`) and
  // copied to the screen whole every pass (`$D50F`); rows 16-23: the panel,
  // drawn straight into the video memory
  PLAY_ROW: 0,
  PLAY_ROWS: 16,
  PANEL_ROW: 16,
  PANEL_ROWS: 8,

  // the attributes follow the 6144 bytes of the bitmap
  ATTRIBUTES: 6144,

  // ★ `$C25F`: the ink of Wally's cells — bright yellow on black
  WALLY_ATTRIBUTE: 0x46,

  // ? COLOURS: NO CLASH — his colour under the colours point by point of
  // data/zx/colours.json (GameLogic.loadColours)
  WALLY_BODY: 0x06,

  // ★ the ZX Spectrum 48K: 69 888 T states a frame at 3.5 MHz, 50.08 Hz
  FRAME_TSTATES: 69888,
  CLOCK: 3500000,

  // ★ The original runs with the interrupts off and its main loop (`$BBBA`)
  // waits for nothing: a pass takes 3.4 to 5.8 frames — 82 ms on average
  // when Wally walks with the tune off, 87 ms over a whole game
  // (tools/tracecadence.py, tools/playrzx.py). ? The remake ticks steadily
  // every 80 ms (a proposal, CHECKLIST H2; ZADANI chap. 10/4).
  PASS_MS: 80,

  // ★ The pictures of a blocking sequence (the original shows several
  // within one pass): the 95 pictures of the loss of a life come 58 ms
  // apart and the pass takes 5.3-5.5 s, the 4 steps of the wipe of a room
  // 80 ms apart (tools/tracephysics.py, without contended memory).
  // ? The remake shows such a picture every 80 ms, the tick of a pass (ZADANI chap. 10/4).
  BLOCKING_MS: 80,

  // ★ The original's screen of the end (`DEAD-E-POOS!` or the end of the
  // sequence `CONGRATULATIONS!`, both with `YOU SOLVED nn%`) waits for a
  // key and goes back to the menu. ? The remake keeps it for 6 s or until
  // a control is pressed and goes to the original's title (MainModel;
  // operator 2026-12-26).
  END_MS: 6000,

  // ★ The pictures of the sequence of the end `$BC6E`, by the turns of its
  // delay loop `$BC35`: `CONGRATULATIONS!` 200 times in changing colours,
  // 40.5 ms apart (750 turns), then the sprite in 107 steps 44.1 ms apart
  // (3500 turns); 12.97 s together (tools/tracerules.py, the record
  // `finished`). The remake shows them as measured.
  FINISHED_MS: {0x02EE: 41, 0x0DAC: 44},

  // ★ The intro (`$F6A6`, `$F7AF`), measured on the original with contended
  // memory (tools/tracescreen.py; tools/matchscreen.mjs holds these against
  // build/ref/title.json): the gorilla's first phase is on the screen
  // 159 ms after the start, it stays 419 ms, the second phase 520 ms (the
  // whole screen is printed again before the first one comes back), 18
  // rounds; the last second phase stays 409 ms (its click and its
  // delay) and the tune starts
  TITLE_FIRST_MS: 159,
  TITLE_PHASE_MS: [419, 520],
  TITLE_LAST_MS: 409,
  TITLE_ROUNDS: 18

}; // ScreenLayout

export default ScreenLayout;
