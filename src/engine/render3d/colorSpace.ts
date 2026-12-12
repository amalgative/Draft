/**
 * Colour space at the WebGL boundary (spec.md §16.7).
 *
 * ⚠ **EVERY COLOUR IN THE 3D PANE WAS DRAWN PALE, and this is the whole reason.**
 * three.js has colour management enabled by default: a value written straight
 * into a vertex-colour buffer is taken to be in the LINEAR working space
 * already, and the renderer converts it upward on output. So an entity colour of
 * `#8c4444` — a brick red — reached the screen as roughly `#c58c8c`, a washed-out
 * pink. The same entity in the 2D pane, drawn through a canvas 2D context that
 * does no such conversion, came out `#8c4444`. **One drawing, two colours,
 * depending which pane you looked at it in.**
 *
 * Material colours were never affected, which is why this went unnoticed for so
 * long: `new Color(0x14161a)` and `Color.setStyle` both convert on the way in, so
 * the background, the hidden-line fill and every other material read correctly.
 * It is only the raw `BufferAttribute` path — the one every per-entity colour
 * takes — that bypasses it.
 *
 * **Applied at the RENDERER BOUNDARY**, where the buffer is handed to three.js,
 * rather than inside `rgbOf` or inside each builder. The builders answer "what
 * colour is this entity", which is a question about the drawing and has one
 * answer; this answers "what number does this renderer want for that color",
 * which is a question about three.js. Converting inside `rgbOf` would also make
 * the function's name a lie, and would silently double-convert anything that
 * mixes colours before emitting them — §16.5's grid fades toward the background
 * and must do that mixing in sRGB, so that it fades the way the 2D pane's grid
 * fades.
 */

/**
 * An sRGB colour buffer, converted IN PLACE to the linear working space.
 *
 * ⚠ **In place, and it returns the same array** — the caller hands it straight to
 * a `BufferAttribute`, and a second copy of every vertex colour on every rebuild
 * is worth avoiding. The consequence to know about: **do not call this twice on
 * one buffer.** Every caller builds a fresh array immediately before converting
 * it, which is what makes that safe.
 *
 * The exact sRGB transfer function rather than a 2.2-gamma approximation. Grid
 * tokens and drawing backgrounds live at the near-black end, and that is
 * precisely where the linear toe and a pure power curve disagree most — a 2.2
 * curve renders `#101010` about a third too dark.
 */
export function srgbToLinearInPlace(colors: Float32Array): Float32Array {
  for (let i = 0; i < colors.length; i++) {
    const s = colors[i];
    colors[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }
  return colors;
}
