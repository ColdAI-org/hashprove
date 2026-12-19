// Templates that escape what they are given. What html`` made itself goes in as it is, and so does a list of that.
class Markup {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text) => text.replace(/[&<>"']/g, (c) => ENTITIES[c]);

function show(value) {
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(show).join("");
  if (value === false || value === null || value === "") return "";
  if (value === undefined) throw new Error("a template was given nothing to show");
  return escape(String(value));
}

export const html = (strings, ...values) =>
  new Markup(strings.reduce((out, text, i) => out + show(values[i - 1]) + text));
export const raw = (text) => new Markup(text);
