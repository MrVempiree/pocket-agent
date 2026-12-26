'use strict';
// Minimal QR encoder (byte mode, ECC level M, versions 1-10), original implementation
// from the QR specification. Fixed mask pattern; format bits declare it, so any
// standard scanner can read the result.
const EXP = new Array(512), LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const gmul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;
function rsGenerator(n) {
  let poly = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) { next[j] ^= gmul(poly[j], EXP[i]); next[j + 1] ^= poly[j]; }
    poly = next;
  }
  return poly; // coefficients, highest degree last
}
function rsEncode(data, n) {
  const gen = rsGenerator(n);
  const res = new Array(n).fill(0);
  for (const b of data) {
    const factor = b ^ res.shift(); res.push(0);
    for (let i = 0; i < n; i++) res[i] ^= gmul(gen[n - 1 - i], factor);
  }
  return res;
}
// version: [ecCodewordsPerBlock, [[blocks, dataCodewordsEach], ...], alignmentCenters, remainderBits]
const TABLE = {
  1: [10, [[1, 16]], [], 0], 2: [16, [[1, 28]], [6, 18], 7], 3: [26, [[1, 44]], [6, 22], 7],
  4: [18, [[2, 32]], [6, 26], 7], 5: [24, [[2, 43]], [6, 30], 7], 6: [16, [[4, 27]], [6, 34], 7],
  7: [18, [[4, 31]], [6, 22, 38], 0], 8: [22, [[2, 38], [2, 39]], [6, 24, 42], 0],
  9: [22, [[3, 36], [2, 37]], [6, 26, 46], 0], 10: [26, [[4, 43], [1, 44]], [6, 28, 50], 0],
};
function dataCapacity(v) { return TABLE[v][1].reduce((s, [n, d]) => s + n * d, 0); }
function encodeData(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const lenBits = v < 10 ? 8 : 16;
    if (4 + lenBits + bytes.length * 8 <= dataCapacity(v) * 8) { version = v; break; }
  }
  if (!version) throw new Error('text too long for QR (max ~213 bytes)');
  const bits = [];
  const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  push(0b0100, 4); push(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const cap = dataCapacity(version) * 8;
  push(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < dataCapacity(version); pad ^= 0xec ^ 0x11) data.push(pad);
  // split into blocks, interleave data then EC
  const [ecLen, groups] = TABLE[version];
  const blocks = []; let off = 0;
  for (const [count, len] of groups) for (let i = 0; i < count; i++) { const d = data.slice(off, off + len); off += len; blocks.push({ d, e: rsEncode(d, ecLen) }); }
  const out = [];
  const maxD = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.e[i]);
  return { version, codewords: out };
}
function qrMatrix(text) {
  const { version, codewords } = encodeData(text);
  const size = version * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(null));
  const set = (x, y, v) => { if (x >= 0 && x < size && y >= 0 && y < size) m[y][x] = v; };
  const finder = (x0, y0) => {
    for (let y = -1; y < 8; y++) for (let x = -1; x < 8; x++) {
      const edge = x === 0 || x === 6 || y === 0 || y === 6;
      const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
      set(x0 + x, y0 + y, (edge || core) && x >= 0 && x < 7 && y >= 0 && y < 7 ? 1 : 0);
    }
  };
  finder(0, 0); finder(size - 7, 0); finder(0, size - 7);
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0 ? 1 : 0); set(6, i, i % 2 === 0 ? 1 : 0); }
  const centers = TABLE[version][2];
  for (const cy of centers) for (const cx of centers) {
    if (m[cy][cx] !== null) continue;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++)
      set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1 ? 1 : 0);
  }
  set(8, size - 8, 1); // dark module
  // reserve format areas
  for (let i = 0; i < 9; i++) { if (m[8][i] === null) m[8][i] = 0; if (m[i][8] === null) m[i][8] = 0; }
  for (let i = 0; i < 8; i++) { if (m[8][size - 1 - i] === null) m[8][size - 1 - i] = 0; if (m[size - 1 - i][8] === null) m[size - 1 - i][8] = 0; }
  if (version >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { m[i][size - 11 + j] = 0; m[size - 11 + j][i] = 0; }
  // data bits + remainder
  const bits = [];
  for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
  for (let i = 0; i < TABLE[version][3]; i++) bits.push(0);
  const MASK = 2; // mask pattern 010: flip when column % 3 === 0
  let bit = 0, upward = true;
  for (let x = size - 1; x > 0; x -= 2) {
    if (x === 6) x = 5;
    for (let n = 0; n < size; n++) {
      const y = upward ? size - 1 - n : n;
      for (const xx of [x, x - 1]) {
        if (m[y][xx] === null) {
          let v = bit < bits.length ? bits[bit++] : 0;
          if (xx % 3 === 0) v ^= 1;
          m[y][xx] = v;
        }
      }
    }
    upward = !upward;
  }
  // format information: ECC M = 00, mask 010 -> data 00010, BCH(15,5), XOR mask
  const fmtData = (0b00 << 3) | MASK;
  let rem = fmtData;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >> 9) & 1) ? 0x537 : 0);
  const fmt = ((fmtData << 10) | (rem & 0x3ff)) ^ 0x5412;
  const fbit = (i) => (fmt >> i) & 1;
  const pos1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
  pos1.forEach(([x, y], i) => { m[y][x] = fbit(14 - i); });
  for (let i = 0; i < 8; i++) m[8][size - 1 - i] = fbit(14 - i);
  for (let i = 0; i < 7; i++) m[size - 7 + i][8] = fbit(6 - i);
  m[size - 8][8] = 1;
  if (version >= 7) {
    let vrem = version;
    for (let i = 0; i < 12; i++) vrem = (vrem << 1) ^ (((vrem >> 11) & 1) ? 0x1f25 : 0);
    const vinfo = (version << 12) | (vrem & 0xfff);
    for (let i = 0; i < 18; i++) {
      const v = (vinfo >> i) & 1;
      m[Math.floor(i / 3)][size - 11 + (i % 3)] = v;
      m[size - 11 + (i % 3)][Math.floor(i / 3)] = v;
    }
  }
  return m;
}
function qrTerminal(text) {
  const m = qrMatrix(text);
  const quiet = 2, size = m.length;
  const lines = [];
  for (let y = -quiet; y < size + quiet; y += 2) {
    let line = '';
    for (let x = -quiet; x < size + quiet; x++) {
      const top = y >= 0 && y < size && x >= 0 && x < size ? m[y][x] : 0;
      const bot = y + 1 >= 0 && y + 1 < size && x >= 0 && x < size ? m[y + 1][x] : 0;
      line += top && bot ? '█' : top ? '▀' : bot ? '▄' : ' ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}
module.exports = { qrMatrix, qrTerminal, encodeData };
