// A hash as a picture, the same one as in the launch film: 32 bars for its 32 bytes, standing on a line or hanging
// from it. A bar is half as wide as the step to the next one, and its height is the value of its byte.
export const WIDTH = 63;
export const HEIGHT = 13; // of one half. Both halves together are 2.4 times as wide as high.

/** Where bar `i` of 32 goes. Without a hash, all bars are as short as a zero. */
export function bar(hex, i, hangs) {
  const value = hex ? parseInt(hex.slice(2 * i, 2 * i + 2), 16) / 255 : 0;
  const height = Math.round(HEIGHT * (0.12 + 0.88 * value) * 100) / 100;
  return { x: 2 * i, y: hangs ? 0 : Math.round((HEIGHT - height) * 100) / 100, width: 1, height };
}
