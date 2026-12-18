// begin code

/**
 * Geometry and timing of the Three Weeks in Paradise screen on the Amstrad
 * CPC, read out of the original's own code and of the machine
 * (sources/docs/cpc/, tools/cpc/).
 *
 * ★ The game runs in **mode 0**: two pixels of sixteen pens a byte, the
 * video memory at `$C000` with the lines of the raster `$800` apart. ★ The
 * tape's loader narrows the picture to **32 by 24 characters** (CRTC R1 =
 * 32, R6 = 24, R2 = 42): 64 bytes a line, 192 lines — the Spectrum's
 * picture in the middle of the machine's lines, with nothing above it (the
 * loader leaves R7 alone) and the border around. The program never touches
 * the gate array or the CRTC: the mode, the pens and the border are the
 * loader's too (data/cpc/tape.json `display`, data/cpc/screen.json `title`).
 */
export const ScreenLayout = {

  // the machine's picture in svision's logical pixels (a pixel of mode 1;
  // a pixel of mode 0 is two of them wide)
  WIDTH: 320,
  HEIGHT: 200,

  // ★ the original's picture in it: 32 x 24 characters
  COLS: 32,
  ROWS: 24,
  PICTURE_X: 32,
  PICTURE_Y: 0,
  PICTURE_WIDTH: 256,
  PICTURE_HEIGHT: 192,

  // ★ what the CRTC shows: the 16 KB from `$C000` (R12 = `$30`, R13 = 0),
  // of every `$800` bytes of a raster line `$600`
  VIDEO: 0xC000,
  VIDEO_SIZE: 0x4000,
  LINE_BYTES: 64,
  LINES: 192,

  // ★ a frame of the machine: 312 lines of 64 µs = 19 968 µs, 50.08 Hz
  FRAME_US: 19968,

  // ★ The original runs with the interrupts off and its main loop (`$3087`)
  // waits for nothing: a pass takes 77.8 ms when Wally stands and 82.7 ms
  // when he walks (tools/cpc/tracecadence.py). ? The remake ticks every
  // 80 ms, as the ZX version does.
  PASS_MS: 80,

  // ★ The pictures of the loss of a life (`$3421`, 95 of them in one pass
  // of the main loop) come 77 ms apart (tools/cpc/tracephysics.py). ? A
  // tick of a blocking sequence is as long as a pass.
  BLOCKING_MS: 80,

  // ★ The original waits for a key on its screens of the end (`$3035`,
  // `$32F2`). ? The remake shows one for this long, or until a control is
  // pressed, and goes on to its own screen of the result.
  END_MS: 6000,

  // ★ The sequence of the end `$32F2`: `CONGRATULATIONS!` printed 81
  // times, 87.8 ms from one to the next (1 500 turns of the delay `$32D7`
  // and the print itself), then the sprite in 42 steps 39.9 ms apart
  // (3 500 turns); 9.03 s together (tools/cpc/tracerules.py, the record
  // `finished`). The remake shows them as measured.
  FINISHED_MS: {0x05DC: 88, 0x0DAC: 40}

}; // ScreenLayout
