// What Node has, and browsers do not. esbuild puts Buffer in place of Node's global one.
export { Buffer } from "./buffer.js";

// Safari has this since 16.4 and Firefox since 119.
String.prototype.isWellFormed ??= function () {
  return !/\p{Surrogate}/u.test(this);
};
