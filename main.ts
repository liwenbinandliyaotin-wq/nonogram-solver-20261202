// Nonogram solver: DP line solving (exact per-cell possibilities) + propagation
// + deterministic backtracking over whole-line placements. No clock, no
// randomness: the same input always yields the same output bytes.
// Input: /input/<id>/puzzle.txt  ("W H", then H row-clue lines, then W col lines)
// Output: /output/<id>/solution.txt ('#' filled, '.' empty, one line per row).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- line solver ----------
// known[i]: -1 unknown, 0 must be empty, 1 must be filled.
// Returns Int8Array of deduced values (same coding), or null if inconsistent.
function solveLine(n: number, clues: number[], known: Int8Array): Int8Array | null {
  const k = clues.length;
  const stride = k + 1;
  const preZero = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) preZero[i + 1] = preZero[i] + (known[i] === 0 ? 1 : 0);
  const fillable = (a: number, b: number): boolean => preZero[b] - preZero[a] === 0;
  const at = (t: Uint8Array, i: number, j: number): number => t[i * stride + j];
  const set = (t: Uint8Array, i: number, j: number): void => {
    t[i * stride + j] = 1;
  };
  // po[i][j]: first j blocks fit in cells [0, i) (last cell may be filled).
  const po = new Uint8Array((n + 1) * stride);
  set(po, 0, 0);
  for (let i = 1; i <= n; i++) if (at(po, i - 1, 0) && known[i - 1] !== 1) set(po, i, 0);
  for (let j = 1; j <= k; j++) {
    const len = clues[j - 1];
    for (let i = 1; i <= n; i++) {
      if (known[i - 1] !== 1 && at(po, i - 1, j)) set(po, i, j);
      if (i >= len && fillable(i - len, i)) {
        if (i - len === 0 ? at(po, 0, j - 1) : known[i - len - 1] !== 1 && at(po, i - len - 1, j - 1)) set(po, i, j);
      }
    }
  }
  // pc[i][j]: first j blocks fit in cells [0, i) AND cell i-1 is empty (or i == 0).
  const pc = new Uint8Array((n + 1) * stride);
  set(pc, 0, 0);
  for (let i = 1; i <= n; i++) if (at(pc, i - 1, 0) && known[i - 1] !== 1) set(pc, i, 0);
  for (let j = 1; j <= k; j++) {
    const len = clues[j - 1];
    for (let i = 1; i <= n; i++) {
      if (known[i - 1] !== 1 && at(pc, i - 1, j)) set(pc, i, j);
      // block j-1 ends at i-2, cell i-1 is the separator (empty)
      if (i - 1 >= len && known[i - 1] !== 1 && fillable(i - 1 - len, i - 1) && at(pc, i - 1 - len, j - 1)) set(pc, i, j);
    }
  }
  // so[i][j]: last j blocks (clues[k-j..k-1]) fit in cells [i, n) (first cell may be filled).
  const so = new Uint8Array((n + 1) * stride);
  set(so, n, 0);
  for (let i = n - 1; i >= 0; i--) if (at(so, i + 1, 0) && known[i] !== 1) set(so, i, 0);
  for (let j = 1; j <= k; j++) {
    const len = clues[k - j];
    for (let i = n - 1; i >= 0; i--) {
      if (known[i] !== 1 && at(so, i + 1, j)) set(so, i, j);
      // block (k-j) starts at i, cell i+len is the separator (empty) unless at the end
      if (i + len <= n && fillable(i, i + len)) {
        if (i + len === n ? at(so, n, j - 1) : known[i + len] !== 1 && at(so, i + len + 1, j - 1)) set(so, i, j);
      }
    }
  }
  if (!at(po, n, k)) return null;
  const out = new Int8Array(n).fill(-1);
  for (let p = 0; p < n; p++) {
    let canFill = false;
    let canEmpty = false;
    // cell p filled: some block b occupies [s, s+len) covering p
    for (let b = 0; b < k && !canFill; b++) {
      const len = clues[b];
      for (let s = Math.max(0, p - len + 1); s <= p && !canFill; s++) {
        if (s + len > n) continue;
        if (!at(pc, s, b)) continue;
        if (!fillable(s, s + len)) continue;
        if (s + len === n ? k - b - 1 === 0 : known[s + len] !== 1 && at(so, s + len + 1, k - b - 1)) canFill = true;
      }
    }
    // cell p empty: b blocks before p, rest after p (cell p is the separator)
    for (let b = 0; b <= k && !canEmpty; b++) {
      if (known[p] === 1) break;
      if (at(po, p, b) && at(so, p + 1, k - b)) canEmpty = true;
    }
    if (!canFill && !canEmpty) return null;
    if (canFill && !canEmpty) out[p] = 1;
    else if (canEmpty && !canFill) out[p] = 0;
  }
  return out;
}

// Enumerate all placements of a line consistent with known, capped at `cap`.
// A placement is an array of [start, len] per block. Returns null if over cap.
function enumPlacements(
  n: number,
  clues: number[],
  known: Int8Array,
  cap: number,
): number[][] | null {
  const res: number[][] = [];
  const cur: number[] = [];
  const k = clues.length;
  function rec(b: number, pos: number): boolean {
    if (res.length > cap) return false;
    if (b === k) {
      for (let t = pos; t < n; t++) if (known[t] === 1) return true;
      res.push(cur.slice());
      return true;
    }
    const len = clues[b];
    // minimum space the remaining blocks need after this one
    let rest = 0;
    for (let j = b + 1; j < k; j++) rest += clues[j] + 1;
    for (let s = pos; s + len + rest <= n; s++) {
      let ok = true;
      for (let t = s; t < s + len && ok; t++) if (known[t] === 0) ok = false;
      if (s > pos && known[s - 1] === 1) ok = false;
      if (!ok) continue;
      // cells between pos and s must be empty-able
      let gapOk = true;
      for (let t = pos; t < s; t++) if (known[t] === 1) gapOk = false;
      if (!gapOk) continue;
      cur.push(s);
      if (!rec(b + 1, s + len + 1)) return false;
      cur.pop();
    }
    return true;
  }
  rec(0, 0);
  return res.length > cap ? null : res;
}

// ---------- grid ----------
interface Puzzle {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
}

function readPuzzle(text: string): Puzzle {
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  const [w, h] = lines[0].split(/\s+/).map(Number);
  const rows: number[][] = [];
  for (let r = 0; r < h; r++) rows.push(lines[1 + r].trim() === '0' ? [] : lines[1 + r].trim().split(/\s+/).map(Number));
  const cols: number[][] = [];
  for (let c = 0; c < w; c++) cols.push(lines[1 + h + c].trim() === '0' ? [] : lines[1 + h + c].trim().split(/\s+/).map(Number));
  return { w, h, rows, cols };
}

class Grid {
  w: number;
  h: number;
  cells: Int8Array; // row-major, -1/0/1
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = new Int8Array(w * h).fill(-1);
  }
  clone(): Grid {
    const g = new Grid(this.w, this.h);
    g.cells.set(this.cells);
    return g;
  }
  row(r: number): Int8Array {
    return this.cells.subarray(r * this.w, (r + 1) * this.w);
  }
  col(c: number): Int8Array {
    const out = new Int8Array(this.h);
    for (let r = 0; r < this.h; r++) out[r] = this.cells[r * this.w + c];
    return out;
  }
  setRow(r: number, v: Int8Array): void {
    this.cells.set(v, r * this.w);
  }
  setCol(c: number, v: Int8Array): void {
    for (let r = 0; r < this.h; r++) this.cells[r * this.w + c] = v[r];
  }
  unknownCount(): number {
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === -1) n++;
    return n;
  }
}

// Propagate line solving to a fixed point. Returns false if inconsistent.
// Only re-solves lines touching a changed cell (dirty rows/cols). The caller
// seeds the dirty sets with the lines changed since the last propagation.
function propagate(p: Puzzle, g: Grid, dirtyR: Set<number>, dirtyC: Set<number>): boolean {
  while (dirtyR.size > 0 || dirtyC.size > 0) {
    for (const r of dirtyR) {
      const known = g.row(r);
      const d = solveLine(p.w, p.rows[r], known);
      if (d === null) return false;
      for (let c = 0; c < p.w; c++) {
        if (d[c] !== -1 && known[c] === -1) {
          known[c] = d[c];
          dirtyC.add(c);
        }
      }
    }
    dirtyR.clear();
    for (const c of dirtyC) {
      const known = g.col(c);
      const d = solveLine(p.h, p.cols[c], known);
      if (d === null) return false;
      for (let r = 0; r < p.h; r++) {
        if (d[r] !== -1 && known[r] === -1) {
          g.cells[r * p.w + c] = d[r];
          dirtyR.add(r);
        }
      }
    }
    dirtyC.clear();
  }
  return true;
}

function allDirty(p: Puzzle): [Set<number>, Set<number>] {
  const r = new Set<number>();
  const c = new Set<number>();
  for (let i = 0; i < p.h; i++) r.add(i);
  for (let i = 0; i < p.w; i++) c.add(i);
  return [r, c];
}

let nodeBudget = 0;
let totalNodes = 0;
const NODE_LIMIT = 1000;
const LINE_BRANCH_MAX = 200;
// Shared deterministic work budget for the whole set: the scored run has one
// 60 s wall for all 10 puzzles, so unsolvable-looking puzzles must fail fast
// instead of burning the wall (a run past the wall scores 0 everywhere).
const TOTAL_NODE_LIMIT = 5000;

// Count placements of a line (capped at CAP) and, per cell, how many of them
// fill it. Counts use the same closed/open/suffix DP as solveLine.
const COUNT_CAP = 100000;
function countLine(
  n: number,
  clues: number[],
  known: Int8Array,
): { total: number; fill: Float64Array } | null {
  const k = clues.length;
  const stride = k + 1;
  const preZero = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) preZero[i + 1] = preZero[i] + (known[i] === 0 ? 1 : 0);
  const fillable = (a: number, b: number): boolean => preZero[b] - preZero[a] === 0;
  const cap = (v: number): number => (v > COUNT_CAP ? COUNT_CAP : v);
  const closed = new Float64Array((n + 1) * stride);
  closed[0] = 1;
  for (let i = 1; i <= n; i++) closed[i * stride] = known[i - 1] !== 1 && closed[(i - 1) * stride] ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clues[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (known[i - 1] !== 1) v += closed[(i - 1) * stride + j];
      if (i - 1 >= len && known[i - 1] !== 1 && fillable(i - 1 - len, i - 1)) v += closed[(i - 1 - len) * stride + j - 1];
      closed[i * stride + j] = cap(v);
    }
  }
  const open = new Float64Array((n + 1) * stride);
  open[0] = 1;
  for (let i = 1; i <= n; i++) open[i * stride] = known[i - 1] !== 1 && open[(i - 1) * stride] ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clues[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (known[i - 1] !== 1) v += open[(i - 1) * stride + j];
      if (i >= len && fillable(i - len, i)) {
        v += i - len === 0 ? open[j - 1] : known[i - len - 1] !== 1 ? closed[(i - len - 1) * stride + j - 1] : 0;
      }
      open[i * stride + j] = cap(v);
    }
  }
  const total = open[n * stride + k];
  if (total === 0) return null;
  const suff = new Float64Array((n + 1) * stride);
  suff[n * stride] = 1;
  for (let i = n - 1; i >= 0; i--) suff[i * stride] = known[i] !== 1 && suff[(i + 1) * stride] ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clues[k - j];
    for (let i = n - 1; i >= 0; i--) {
      let v = 0;
      if (known[i] !== 1) v += suff[(i + 1) * stride + j];
      if (known[i] !== 1 && i + 1 + len <= n && fillable(i + 1, i + 1 + len)) v += suff[(i + 1 + len) * stride + j - 1];
      suff[i * stride + j] = cap(v);
    }
  }
  const fill = new Float64Array(n);
  for (let b = 0; b < k; b++) {
    const len = clues[b];
    for (let s = 0; s + len <= n; s++) {
      if (!fillable(s, s + len)) continue;
      const before = closed[s * stride + b];
      if (before === 0) continue;
      const after =
        s + len === n ? (k - b - 1 === 0 ? 1 : 0) : known[s + len] !== 1 ? suff[(s + len + 1) * stride + k - b - 1] : 0;
      if (after === 0) continue;
      const ways = cap(before * after);
      for (let t = s; t < s + len; t++) fill[t] = cap(fill[t] + ways);
    }
  }
  return { total, fill };
}

function search(p: Puzzle, g: Grid, dirtyR: Set<number>, dirtyC: Set<number>, depth = 0): Grid | null {
  if (nodeBudget > NODE_LIMIT || totalNodes > TOTAL_NODE_LIMIT) return null;
  nodeBudget++;
  totalNodes++;
  if (!propagate(p, g, dirtyR, dirtyC)) return null;
  if (g.unknownCount() === 0) return g;
  // Pick the line with the fewest placements (exact DP count, capped).
  let bestLine: { isRow: boolean; idx: number; total: number; fill: Float64Array } | null = null;
  const considerLine = (isRow: boolean, idx: number) => {
    const n = isRow ? p.w : p.h;
    const known = isRow ? g.row(idx) : g.col(idx);
    if (!known.includes(-1)) return;
    const cnt = countLine(n, isRow ? p.rows[idx] : p.cols[idx], known);
    if (cnt === null) return;
    if (bestLine === null || cnt.total < bestLine.total) {
      bestLine = { isRow, idx, total: cnt.total, fill: cnt.fill };
    }
  };
  for (let r = 0; r < p.h; r++) considerLine(true, r);
  for (let c = 0; c < p.w; c++) considerLine(false, c);
  if (bestLine === null) return g; // no unknown cells left (should not happen)
  if (bestLine.total <= LINE_BRANCH_MAX) {
    // Few placements: branch over whole-line placements.
    const { isRow, idx } = bestLine;
    const clues = isRow ? p.rows[idx] : p.cols[idx];
    const n = isRow ? p.w : p.h;
    const known = isRow ? g.row(idx) : g.col(idx);
    const placements = enumPlacements(n, clues, known, LINE_BRANCH_MAX);
    if (placements !== null) {
      for (const starts of placements) {
        const g2 = g.clone();
        const line = new Int8Array(n).fill(0);
        for (let b = 0; b < clues.length; b++) {
          for (let t = starts[b]; t < starts[b] + clues[b]; t++) line[t] = 1;
        }
        if (isRow) g2.setRow(idx, line);
        else g2.setCol(idx, line);
        const [dR, dC] = isRow
          ? [new Set([idx]), new Set(Array.from({ length: p.w }, (_, i) => i))]
          : [new Set(Array.from({ length: p.h }, (_, i) => i)), new Set([idx])];
        const solved = search(p, g2, dR, dC, depth + 1);
        if (solved !== null) return solved;
        if (nodeBudget > NODE_LIMIT) return null;
      }
      return null;
    }
  }
  // Many placements: branch on the unknown cell of that line whose
  // fill-fraction is closest to a half (most informative guess).
  {
    const { isRow, idx, total, fill } = bestLine;
    const n = isRow ? p.w : p.h;
    const line = isRow ? g.row(idx) : g.col(idx);
    let pick = -1;
    let pickScore = Infinity;
    for (let t = 0; t < n; t++) {
      if (line[t] !== -1) continue;
      const frac = fill[t] / total;
      const score = Math.abs(frac - 0.5);
      if (score < pickScore) {
        pickScore = score;
        pick = t;
      }
    }
    if (pick === -1) return g;
    const pos = isRow ? idx * p.w + pick : pick * p.w + idx;
    const rr = isRow ? idx : pick;
    const cc = isRow ? pick : idx;
    for (const v of [1, 0]) {
      const g2 = g.clone();
      g2.cells[pos] = v;
      const solved = search(p, g2, new Set([rr]), new Set([cc]), depth + 1);
      if (solved !== null) return solved;
      if (nodeBudget > NODE_LIMIT) return null;
    }
    return null;
  }
}

function solveOne(p: Puzzle, id: string): string {
  nodeBudget = 0;
  const g = new Grid(p.w, p.h);
  const solved = search(p, g, ...allDirty(p));
  if (process.env.NONO_DEBUG) console.error(id, 'nodes', nodeBudget, 'solved', solved !== null, 'unknown-left', (solved ?? g).unknownCount());
  const out = solved ?? g;
  const lines: string[] = [];
  for (let r = 0; r < p.h; r++) {
    let s = '';
    for (let c = 0; c < p.w; c++) s += out.cells[r * p.w + c] === 1 ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), solveOne(puzzle, id));
}
