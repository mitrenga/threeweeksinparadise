const { CPCPlatform } = await import('../svision/js/platform/canvas2D/cpc/cpcPlatform.js?ver='+window.srcVersion);
// begin code

/**
 * The CPC version of Three Weeks in Paradise runs on the Amstrad CPC
 * platform of svision (R-066): the 320x200 logical pixels of the machine's
 * picture — a pixel of mode 1; the game's mode 0 has pixels two of them
 * wide — and a border of at least 16 pixels the models recolour.
 *
 * ★ The original narrows the picture to 32 x 24 characters (CRTC R1 = 32,
 * R6 = 24: 256 x 192 pixels of mode 1, the Spectrum's picture) and centres
 * it only across (R2 = 42; R7 stays the firmware's, so it sits at the top).
 * The screens of the original are shown in that shape (the menu's scenery,
 * the title, the game, LOAD TAPE); ? the remake's own screens (HALL OF
 * FAME, ABOUT GAME, GAME OVER) use the machine's full 40 x 25.
 *
 * The game has a version per machine (R-065): the server picks the platform
 * from the player's cookie and loads the entry point of its directory —
 * this one is app/cpc/main.js.
 */
export function appPlatform() {
  return new CPCPlatform({
    width: 320,
    height: 200,
    pixelAspect: 1,
    minimalBorder: 16
  });
} // appPlatform
