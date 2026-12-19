// Unpacks Zstandard (RFC 8878), which no browser offers everywhere yet. Like Node's zstdDecompressSync, it reads the
// first frame and ignores what follows. A mistake here cannot make a bad proof pass: whoever calls this compares
// the SHA-256 of the result with the one on the ledger. test/stand-ins.test.mjs compares it with Node's.
const bad = (why) => {
  throw new Error(`zstd: ${why}`);
};

/** Bits from the front, lowest first: tables are written like this. */
class Forward {
  constructor(bytes, at) {
    this.bytes = bytes;
    this.bit = at * 8;
  }
  peek(n) {
    const at = this.bit >> 3;
    const b = this.bytes;
    return (((b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) >>> (this.bit & 7)) & ((1 << n) - 1)) >>> 0;
  }
  take(n) {
    const value = this.peek(n);
    this.bit += n;
    return value;
  }
  end(limit) {
    const at = (this.bit + 7) >> 3;
    return at > limit ? bad("a table runs over its end") : at;
  }
}

/** Bits from the back: data is written like this. The highest 1 bit of the last byte marks where it starts. */
class Backward {
  constructor(bytes, start, end) {
    if (end <= start || !bytes[end - 1]) bad("a bit stream has no end mark");
    this.bytes = bytes;
    this.start = start;
    this.left = (end - start) * 8 - Math.clz32(bytes[end - 1]) + 23;
  }
  /** The next n bits, at most 24. Past the front there are only zeros. */
  peek(n) {
    const from = this.left - n;
    if (from < 0) return this.left <= 0 ? 0 : this.at(0, this.left) << -from;
    return this.at(from, n);
  }
  at(bit, n) {
    const i = this.start + (bit >> 3);
    const b = this.bytes;
    const word = (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
    return (word >>> (bit & 7)) & ((1 << n) - 1);
  }
  take(n) {
    if (n > 16) return this.take(n - 16) * 65536 + this.take(16);
    const value = this.peek(n);
    this.left -= n;
    return value;
  }
}

// ------------------------------------------------------------------------------------------------ FSE tables

function readCounts(bytes, at, limit, mostLog, mostSymbols) {
  const bits = new Forward(bytes, at);
  const log = bits.take(4) + 5;
  if (log > mostLog) bad("a table is too large");
  const counts = [];
  let left = (1 << log) + 1;
  let threshold = 1 << log;
  let width = log + 1;
  while (left > 1) {
    if (counts.length >= mostSymbols) bad("a table names too many symbols");
    const low = 2 * threshold - 1 - left;
    let count = bits.peek(width - 1);
    if (count < low) bits.take(width - 1);
    else {
      count = bits.take(width);
      if (count >= threshold) count -= low;
    }
    count--; // -1 stands for a probability below one
    left -= Math.abs(count);
    counts.push(count);
    if (count === 0) {
      for (let more = 3; more === 3; ) {
        more = bits.take(2);
        for (let i = 0; i < more; i++) counts.push(0);
      }
    }
    while (left < threshold) {
      width--;
      threshold >>= 1;
    }
  }
  if (left !== 1 || counts.length > mostSymbols) bad("a table does not add up");
  return { table: fseTable(counts, log), at: bits.end(limit) };
}

function fseTable(counts, log) {
  const size = 1 << log;
  const symbols = new Uint8Array(size);
  let high = size - 1;
  counts.forEach((n, symbol) => {
    if (n === -1) symbols[high--] = symbol;
  });
  const step = (size >> 1) + (size >> 3) + 3;
  let position = 0;
  counts.forEach((n, symbol) => {
    for (let i = 0; i < n; i++) {
      symbols[position] = symbol;
      do position = (position + step) & (size - 1);
      while (position > high);
    }
  });
  if (position) bad("a table does not fill up");
  const next = counts.map((n) => (n === -1 ? 1 : n));
  const widths = new Uint8Array(size);
  const bases = new Uint16Array(size);
  for (let state = 0; state < size; state++) {
    const n = next[symbols[state]]++;
    widths[state] = log - (31 - Math.clz32(n));
    bases[state] = (n << widths[state]) - size;
  }
  return { log, symbols, widths, bases };
}
const oneSymbol = (symbol) => ({ log: 0, symbols: [symbol], widths: [0], bases: [0] });

// ------------------------------------------------------------------------------------------------ literals

function huffmanTable(bytes, at, limit) {
  const head = bytes[at++];
  const weights = [];
  if (head >= 128) {
    const count = head - 127;
    for (let i = 0; i < count; i++) weights.push(i & 1 ? bytes[at + (i >> 1)] & 15 : bytes[at + (i >> 1)] >> 4);
    at += (count + 1) >> 1;
  } else {
    const end = at + head;
    if (end > limit) bad("a table runs over its end");
    const { table, at: start } = readCounts(bytes, at, end, 6, 13);
    const bits = new Backward(bytes, start, end);
    const states = [bits.take(table.log), bits.take(table.log)];
    for (let turn = 0; ; turn ^= 1) {
      const state = states[turn];
      weights.push(table.symbols[state]);
      if (weights.length > 254) bad("a table names too many symbols");
      if (bits.left < table.widths[state]) {
        weights.push(table.symbols[states[turn ^ 1]]);
        break;
      }
      states[turn] = table.bases[state] + bits.take(table.widths[state]);
    }
    at = end;
  }
  if (at > limit) bad("a table runs over its end");

  // The last weight is not written down: it is what makes the sum a power of two.
  const sum = weights.reduce((n, w) => n + (w ? 1 << (w - 1) : 0), 0);
  if (!sum) bad("a table is empty");
  const log = 32 - Math.clz32(sum);
  const rest = (1 << log) - sum;
  if (log > 11 || rest & (rest - 1)) bad("a table does not add up");
  weights.push(32 - Math.clz32(rest));
  if (weights.filter((w) => w === 1).length < 2 || weights.filter((w) => w === 1).length & 1) bad("a table does not add up");

  const symbols = new Uint8Array(1 << log);
  const widths = new Uint8Array(1 << log);
  let position = 0;
  for (let weight = 1; weight <= log; weight++) {
    weights.forEach((w, symbol) => {
      if (w !== weight) return;
      const span = 1 << (w - 1);
      symbols.fill(symbol, position, position + span);
      widths.fill(log + 1 - w, position, position + span);
      position += span;
    });
  }
  return { table: { log, symbols, widths }, at };
}

function unpackLiterals({ log, symbols, widths }, bytes, start, end, out, from, to) {
  if (end > bytes.length) bad("the literals run over their end");
  const bits = new Backward(bytes, start, end);
  for (let i = from; i < to; i++) {
    const code = bits.peek(log);
    out[i] = symbols[code];
    bits.left -= widths[code];
  }
  return bits.left;
}

function readLiterals(state, bytes, at, limit) {
  const kind = bytes[at] & 3;
  const form = (bytes[at] >> 2) & 3;
  const number = (from, length) => {
    let n = 0;
    for (let i = length - 1; i >= 0; i--) n = n * 256 + bytes[from + i];
    return n;
  };
  if (kind < 2) {
    const head = [1, 2, 1, 3][form];
    const size = Math.floor(number(at, head) / (form & 1 ? 16 : 8));
    at += head;
    if (size > 131072 || at + (kind ? 1 : size) > limit) bad("the literals run over their end");
    if (kind === 1) return { literals: new Uint8Array(size).fill(bytes[at]), at: at + 1 };
    return { literals: bytes.subarray(at, at + size), at: at + size };
  }
  const head = [3, 3, 4, 5][form];
  const width = [10, 10, 14, 18][form];
  const sizes = Math.floor(number(at, head) / 16);
  const size = sizes % 2 ** width;
  const packed = Math.floor(sizes / 2 ** width);
  at += head;
  const end = at + packed;
  if (size > 131072 || end > limit) bad("the literals run over their end");
  if (kind === 2) {
    const tree = huffmanTable(bytes, at, end);
    state.huffman = tree.table;
    at = tree.at;
  }
  const table = state.huffman ?? bad("the literals need a table that was never given");
  const literals = new Uint8Array(size);
  if (form === 0) {
    if (unpackLiterals(table, bytes, at, end, literals, 0, size)) bad("the literals do not end where they should");
  } else {
    // Zstandard's fast path does not look where these four end, so neither does this.
    const quarter = (size + 3) >> 2;
    let start = at + 6;
    for (let i = 0; i < 4; i++) {
      const stop = i < 3 ? start + number(at + 2 * i, 2) : end;
      if (stop > end || quarter * 3 > size) bad("the literals run over their end");
      unpackLiterals(table, bytes, start, stop, literals, quarter * i, i < 3 ? quarter * (i + 1) : size);
      start = stop;
    }
  }
  return { literals, at: end };
}

// ------------------------------------------------------------------------------------------------ sequences

/** Each code stands for a base and some extra bits, and the next code starts where this one ends. */
const codes = (start, steps) => {
  const bases = [];
  const widths = [];
  for (const [width, count] of steps) {
    for (let i = 0; i < count; i++) {
      bases.push(start);
      widths.push(width);
      start += 2 ** width;
    }
  }
  return { bases, widths };
};
const times = (n, value) => Array(n).fill(value);
const CODES = {
  literals: {
    ...codes(0, [[0, 16], [1, 4], [2, 2], [3, 2], [4, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1], [14, 1], [15, 1], [16, 1]]),
    mostLog: 9,
    usual: fseTable([4, 3, ...times(11, 2), 1, 1, 1, ...times(9, 2), 3, 2, ...times(5, 1), ...times(4, -1)], 6),
  },
  offsets: {
    ...codes(1, Array.from({ length: 32 }, (_, i) => [i, 1])),
    mostLog: 8,
    usual: fseTable([1, 1, 1, 1, 1, 1, 2, 2, 2, ...times(15, 1), ...times(5, -1)], 5),
  },
  matches: {
    ...codes(3, [[0, 32], [1, 4], [2, 2], [3, 2], [4, 2], [5, 1], [7, 1], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1], [14, 1], [15, 1], [16, 1]]),
    mostLog: 9,
    usual: fseTable([1, 4, 3, ...times(6, 2), ...times(37, 1), ...times(7, -1)], 6),
  },
};

function readSequences(state, bytes, at, limit) {
  let count = bytes[at++];
  if (count >= 128) count = count < 255 ? ((count - 128) << 8) + bytes[at++] : bytes[at++] + (bytes[at++] << 8) + 0x7f00;
  if (!count) return at === limit ? { count } : bad("a block goes on after its end");
  const modes = bytes[at++];
  if (modes & 3) bad("a reserved bit is set");
  for (const [kind, shift] of [["literals", 6], ["offsets", 4], ["matches", 2]]) {
    const { bases, mostLog, usual } = CODES[kind];
    const mode = (modes >> shift) & 3;
    if (mode === 0) state[kind] = usual;
    else if (mode === 1) state[kind] = bytes[at] < bases.length ? oneSymbol(bytes[at++]) : bad("an unknown code");
    else if (mode === 2) ({ table: state[kind], at } = readCounts(bytes, at, limit, mostLog, bases.length));
    else if (!state[kind]) bad("a table that was never given");
  }
  return { count, bits: new Backward(bytes, at, limit) };
}

function readBlock(state, bytes, at, end, out) {
  const { literals, at: next } = readLiterals(state, bytes, at, end);
  const { count, bits } = readSequences(state, bytes, next, end);
  let used = 0;
  if (count) {
    const states = {};
    for (const kind of ["literals", "offsets", "matches"]) states[kind] = bits.take(state[kind].log);
    const value = (kind) => {
      const code = state[kind].symbols[states[kind]];
      return CODES[kind].bases[code] + bits.take(CODES[kind].widths[code]);
    };
    const { recent } = state;
    for (let i = 0; i < count; i++) {
      let offset = value("offsets");
      const match = value("matches");
      const own = value("literals");
      if (i < count - 1) {
        for (const kind of ["literals", "matches", "offsets"]) {
          const s = states[kind];
          states[kind] = state[kind].bases[s] + bits.take(state[kind].widths[s]);
        }
      }
      if (offset > 3) {
        offset -= 3;
        recent.unshift(offset);
        recent.pop();
      } else {
        const which = offset - 1 + (own === 0 ? 1 : 0);
        offset = which === 3 ? recent[0] - 1 : recent[which];
        if (which) {
          recent.splice(which === 3 ? 2 : which, 1);
          recent.unshift(offset);
        }
      }
      if (used + own > literals.length) bad("a sequence asks for more than there is");
      out.append(literals.subarray(used, (used += own)));
      out.repeat(offset, match);
    }
    if (bits.left) bad("the sequences do not end where they should");
  }
  out.append(literals.subarray(used));
}

// ------------------------------------------------------------------------------------------------ frames

/** Grows as it fills, up to a limit. */
class Output {
  constructor(limit) {
    this.limit = limit;
    this.bytes = new Uint8Array(1024);
    this.length = 0;
  }
  room(more) {
    const need = this.length + more;
    if (need > this.limit) bad(`more than ${this.limit} bytes`);
    if (need <= this.bytes.length) return;
    const wider = new Uint8Array(Math.max(need, this.bytes.length * 2));
    wider.set(this.bytes.subarray(0, this.length));
    this.bytes = wider;
  }
  append(part) {
    this.room(part.length);
    this.bytes.set(part, this.length);
    this.length += part.length;
  }
  repeat(offset, count) {
    if (offset < 1 || offset > this.length) bad("a match starts before the file");
    this.room(count);
    for (const end = this.length + count; this.length < end; this.length++) {
      this.bytes[this.length] = this.bytes[this.length - offset];
    }
  }
}

export function unzstd(bytes, limit) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic >>> 4 === 0x184d2a5) return view.getUint32(4, true) + 8 <= bytes.length ? new Uint8Array(0) : bad("cut short");
  if (magic !== 0xfd2fb528) bad("not a zstd file");
  const head = bytes[4];
  if (head & 8) bad("a reserved bit is set");
  const single = (head >> 5) & 1;
  let at = single ? 5 : 6;
  for (let left = [0, 1, 2, 4][head & 3]; left; left--) if (bytes[at++]) bad("it needs a dictionary");
  const wide = [single, 2, 4, 8][head >> 6];
  let size = null; // of the whole file, if the frame says so
  if (wide === 1) size = view.getUint8(at);
  if (wide === 2) size = view.getUint16(at, true) + 256;
  if (wide === 4) size = view.getUint32(at, true);
  if (wide === 8) size = Number(view.getBigUint64(at, true));
  at += wide;

  const out = new Output(limit);
  const state = { recent: [1, 4, 8] };
  for (let last = 0; !last; ) {
    if (at + 3 > bytes.length) bad("cut short");
    const block = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
    at += 3;
    last = block & 1;
    const kind = (block >> 1) & 3;
    const length = block >> 3;
    const end = at + (kind === 1 ? 1 : length);
    if (kind === 3 || length > 131072) bad("an unknown kind of block");
    if (end > bytes.length) bad("cut short");
    if (kind === 0) out.append(bytes.subarray(at, end));
    else if (kind === 1) out.append(new Uint8Array(length).fill(bytes[at]));
    else readBlock(state, bytes, at, end, out);
    at = end;
  }
  const file = out.bytes.subarray(0, out.length);
  if (size !== null && size !== file.length) bad("not the size it names");
  if (head & 4 && view.getUint32(at, true) !== Number(xxh64(file) & 0xffffffffn)) bad("its checksum is wrong");
  return file;
}

// ------------------------------------------------------------------------------------------------ checksum

const [P1, P2, P3, P4, P5] = [0x9e3779b185ebca87n, 0xc2b2ae3d27d4eb4fn, 0x165667b19e3779f9n, 0x85ebca77c2b2ae63n, 0x27d4eb2f165667c5n];
const u64 = (n) => BigInt.asUintN(64, n);
const turn = (n, by) => u64((n << by) | (n >> (64n - by)));
const mix = (sum, word) => u64(turn(u64(sum + word * P2), 31n) * P1);

function xxh64(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at) => view.getBigUint64(at, true);
  let at = 0;
  let h = P5;
  if (bytes.length >= 32) {
    const v = [u64(P1 + P2), P2, 0n, u64(-P1)];
    for (; at + 32 <= bytes.length; at += 32) for (let i = 0; i < 4; i++) v[i] = mix(v[i], word(at + 8 * i));
    h = u64(turn(v[0], 1n) + turn(v[1], 7n) + turn(v[2], 12n) + turn(v[3], 18n));
    for (const x of v) h = u64((h ^ mix(0n, x)) * P1 + P4);
  }
  h = u64(h + BigInt(bytes.length));
  for (; at + 8 <= bytes.length; at += 8) h = u64(turn(h ^ mix(0n, word(at)), 27n) * P1 + P4);
  if (at + 4 <= bytes.length) {
    h = u64(turn(h ^ u64(BigInt(view.getUint32(at, true)) * P1), 23n) * P2 + P3);
    at += 4;
  }
  for (; at < bytes.length; at++) h = u64(turn(h ^ u64(BigInt(bytes[at]) * P5), 11n) * P1);
  h = u64((h ^ (h >> 33n)) * P2);
  h = u64((h ^ (h >> 29n)) * P3);
  return h ^ (h >> 32n);
}
