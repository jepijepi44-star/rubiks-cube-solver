// Rubik's Cube solver — Kociemba two-phase, written from scratch for the
// make.fun "Build the best Rubik's Cube solver" bounty.
//
// One program, node /bot/main.ts (Node 22). It reads every instance of a set
// (<input>/<id>/cube.txt, a 54-letter facelet string in Kociemba order) and
// writes <output>/<id>/solution.txt with a move string that solves it.
//
// Method: classic two-phase search. Phase 1 drives the cube into the subgroup
// where every corner and edge is oriented and the four middle-layer edges sit
// in the middle layer (coordinates: corner twist, edge flip, middle slice).
// Phase 2 then solves inside that subgroup with quarter turns of U/D and half
// turns of R/L/F/B (coordinates: corner permutation, U/D-edge permutation,
// middle-edge permutation). Both phases are iterative-deepening depth-first
// searches guided by pruning tables built at startup, under a fixed node
// budget per cube (never the wall clock), so two runs write the same bytes.
//
// No network, no clock reads, no files outside /bot, /input, /output, /tmp.
// Standard library only (node:fs, node:path).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// The six face turns as cubie permutations and orientation changes.
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB (0..7); edges UR, UF, UL,
// UB, DR, DF, DL, DB, FR, FL, BL, BR (0..11). A turn is applied as
// newCp[to] = cp[m.cp[to]], newCo[to] = (co[m.cp[to]] + m.co[to]) % 3
// (and the same shape for edges, mod 2).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// The 18 moves: move m = face * 3 + power, power 0 quarter turn, 1 half,
// 2 counter-quarter. Composed by applying the basic turn (power + 1) times.
const MOVES = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    let cp = [0, 1, 2, 3, 4, 5, 6, 7];
    let co = [0, 0, 0, 0, 0, 0, 0, 0];
    let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const b = BASIC[f];
      const ncp = new Array(8); const nco = new Array(8);
      const nep = new Array(12); const neo = new Array(12);
      for (let t = 0; t < 8; t++) { ncp[t] = cp[b.cp[t]]; nco[t] = (co[b.cp[t]] + b.co[t]) % 3; }
      for (let t = 0; t < 12; t++) { nep[t] = ep[b.ep[t]]; neo[t] = (eo[b.ep[t]] + b.eo[t]) % 2; }
      cp = ncp; co = nco; ep = nep; eo = neo;
    }
    MOVES.push({ cp, co, ep, eo });
  }
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Facelet tables: f(face, n) = 9 * faceIndex + n - 1.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The cube a 54-letter facelet string names, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Apply move m to a cubie state (in place on the arrays given).
function applyMoveTo(cp, co, ep, eo, m) {
  const mv = MOVES[m];
  const ncp = new Array(8); const nco = new Array(8);
  const nep = new Array(12); const neo = new Array(12);
  for (let t = 0; t < 8; t++) { ncp[t] = cp[mv.cp[t]]; nco[t] = (co[mv.cp[t]] + mv.co[t]) % 3; }
  for (let t = 0; t < 12; t++) { nep[t] = ep[mv.ep[t]]; neo[t] = (eo[mv.ep[t]] + mv.eo[t]) % 2; }
  for (let t = 0; t < 8; t++) { cp[t] = ncp[t]; co[t] = nco[t]; }
  for (let t = 0; t < 12; t++) { ep[t] = nep[t]; eo[t] = neo[t]; }
}

function isSolved(cp, co, ep, eo) {
  for (let i = 0; i < 8; i++) if (cp[i] !== i || co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (ep[i] !== i || eo[i] !== 0) return false;
  return true;
}

// ---- Coordinates ----------------------------------------------------------
// twist: co[0..6] as a base-3 number, 0..2186 (co[7] follows from the sum).
// flip:  eo[0..10] as bits, 0..2047.
// slice: the 4 positions (of 12) holding the middle edges FR,FL,BL,BR
//        (edge cubies 8..11), ranked by the combinatorial number system, 0..494.
// cornerPerm: Lehmer code of cp, 0..40319.
// edgePerm8: Lehmer code of ep[0..7] (the 8 U/D edges in the 8 U/D spots),
//        0..40319. Only meaningful inside phase 2.
// slicePerm: Lehmer code of ep[8..11] - 8 (the 4 middle edges in the 4
//        middle spots), 0..23. Only meaningful inside phase 2.

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function sliceOf(ep) {
  // positions of the middle edges (cubies 8..11), ascending
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return C(pos[0], 1) + C(pos[1], 2) + C(pos[2], 3) + C(pos[3], 4);
}
function cornerPermOf(cp) {
  let p = 0;
  for (let i = 0; i < 7; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (cp[j] < cp[i]) c++;
    p += c * FACT[7 - i];
  }
  return p;
}
function edgePerm8Of(ep) {
  let p = 0;
  for (let i = 0; i < 7; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) c++;
    p += c * FACT[7 - i];
  }
  return p;
}
function slicePermOf(ep) {
  let p = 0;
  for (let i = 0; i < 3; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (ep[8 + j] < ep[8 + i]) c++;
    p += c * FACT[3 - i];
  }
  return p;
}

function decodeTwist(t) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function decodeFlip(f) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; sum += eo[i]; f = (f / 2) | 0; }
  eo[11] = sum % 2;
  return eo;
}
function decodeSlice(s) {
  // invert the combinatorial rank: pick the largest positions first
  const pos = new Array(4);
  let rem = s;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (C(n + 1, k) <= rem) n++;
    pos[k - 1] = n;
    rem -= C(n, k);
  }
  const ep = new Array(12).fill(-1);
  for (const p of pos) ep[p] = 8; // mark middle-edge spots (which middle edge is irrelevant)
  return ep;
}
function decodePerm(p, n) {
  const digits = new Array(n);
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (p / f) | 0;
    p -= idx * f;
    digits[i] = avail.splice(idx, 1)[0];
  }
  return digits;
}

// ---- Move tables ----------------------------------------------------------
// Each table maps (move, coordinate) -> coordinate after the move.

const TWIST_N = 2187, FLIP_N = 2048, SLICE_N = 495, CPERM_N = 40320, EPERM_N = 40320, SPERM_N = 24;
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildMoveTables() {
  const twistMove = new Uint16Array(18 * TWIST_N);
  const flipMove = new Uint16Array(18 * FLIP_N);
  const sliceMove = new Uint16Array(18 * SLICE_N);
  const cornerMove = new Uint16Array(18 * CPERM_N);
  const edgeMove = new Uint16Array(18 * EPERM_N); // only phase-2 moves filled
  const slicePermMove = new Uint8Array(18 * SPERM_N); // only phase-2 moves filled
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    for (let t = 0; t < TWIST_N; t++) {
      const c0 = decodeTwist(t);
      for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = c0[i]; }
      // apply move to orientations only (cp stays identity for the twist table)
      const nco = new Array(8);
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[m * TWIST_N + t] = twistOf(nco);
    }
    for (let f = 0; f < FLIP_N; f++) {
      const e0 = decodeFlip(f);
      for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = e0[i]; }
      const neo = new Array(12);
      for (let i = 0; i < 12; i++) neo[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      flipMove[m * FLIP_N + f] = flipOf(neo);
    }
    for (let s = 0; s < SLICE_N; s++) {
      const mark = decodeSlice(s);
      // edge positions holding middle edges -> after the move, where are they?
      // newEp[to] = old ep[mv.ep[to]]; a middle edge sits at `to` when the
      // edge that was at mv.ep[to] was a middle edge.
      const nmark = new Array(12).fill(-1);
      for (let to = 0; to < 12; to++) if (mark[mv.ep[to]] >= 0) nmark[to] = 8;
      // build a fake ep array with middle edges at the marked spots
      const fake = new Array(12);
      let mid = 8;
      for (let i = 0; i < 12; i++) fake[i] = nmark[i] >= 0 ? mid++ : i < 8 ? i : 0;
      // fix non-middle entries to be 0..7 in order (only their positions matter
      // for sliceOf, which only looks at which spots hold cubies >= 8)
      sliceMove[m * SLICE_N + s] = sliceOf(fake);
    }
    for (let p = 0; p < CPERM_N; p++) {
      const c0 = decodePerm(p, 8);
      for (let i = 0; i < 8; i++) cp[i] = c0[i];
      const ncp = new Array(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      cornerMove[m * CPERM_N + p] = cornerPermOf(ncp);
    }
    if (PHASE2_MOVES.includes(m)) {
      for (let p = 0; p < EPERM_N; p++) {
        const e0 = decodePerm(p, 8);
        for (let i = 0; i < 8; i++) ep[i] = e0[i];
        const nep = new Array(8);
        for (let i = 0; i < 8; i++) nep[i] = ep[mv.ep[i]];
        edgeMove[m * EPERM_N + p] = edgePerm8Of(nep);
      }
      for (let p = 0; p < SPERM_N; p++) {
        const e0 = decodePerm(p, 4);
        for (let i = 0; i < 4; i++) ep[8 + i] = e0[i] + 8;
        const nep = new Array(4);
        for (let i = 0; i < 4; i++) nep[i] = ep[mv.ep[8 + i]] - 8;
        let q = 0;
        for (let i = 0; i < 3; i++) {
          let c = 0;
          for (let j = i + 1; j < 4; j++) if (nep[j] < nep[i]) c++;
          q += c * FACT[3 - i];
        }
        slicePermMove[m * SPERM_N + p] = q;
      }
    }
  }
  return { twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove };
}

// ---- Pruning tables -------------------------------------------------------
// Breadth-first depths from the solved coordinate. Combined tables pair a
// coordinate with the slice (phase 1) or the middle-edge permutation
// (phase 2), which makes the heuristic much stronger than separate tables.

function buildPrun(moveTable, coordN, otherN, otherMove, moves, pairMove, root) {
  // Builds a table indexed [coord * otherN + other] = depth, by BFS over
  // pairs (coord, other) starting at `root` (the solved pair).
  const size = coordN * otherN;
  const prun = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  prun[root] = 0;
  queue[tail++] = root;
  while (head < tail) {
    const cur = queue[head++];
    const d = prun[cur];
    const coord = (cur / otherN) | 0;
    const other = cur % otherN;
    for (const m of moves) {
      const nc = moveTable[m * coordN + coord];
      const no = pairMove ? pairMove(m, other) : otherMove[m * otherN + other];
      const nxt = nc * otherN + no;
      if (prun[nxt] === 255) {
        prun[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return prun;
}

let TABLES = null;
function getTables() {
  if (TABLES) return TABLES;
  const mt = buildMoveTables();
  // Phase 1 combined tables: (twist, slice) and (flip, slice), 18 moves.
  // The solved slice is 494: the middle edges sit at positions 8..11, and
  // the combinatorial rank of (8,9,10,11) is C(8,1)+C(9,2)+C(10,3)+C(11,4).
  const SLICE_SOLVED = 494;
  const allMoves = [];
  for (let m = 0; m < 18; m++) allMoves.push(m);
  const twistSlicePrun = buildPrun(mt.twistMove, TWIST_N, SLICE_N, mt.sliceMove, allMoves, null, SLICE_SOLVED);
  const flipSlicePrun = buildPrun(mt.flipMove, FLIP_N, SLICE_N, mt.sliceMove, allMoves, null, SLICE_SOLVED);
  // Phase 2 combined tables: (cornerPerm, slicePerm) and (edgePerm8, slicePerm),
  // 10 moves. The solved pair is (0, 0).
  const cornerSlicePrun = buildPrun(mt.cornerMove, CPERM_N, SPERM_N, mt.slicePermMove, PHASE2_MOVES, null, 0);
  const edgeSlicePrun = buildPrun(mt.edgeMove, EPERM_N, SPERM_N, mt.slicePermMove, PHASE2_MOVES, null, 0);
  TABLES = { ...mt, twistSlicePrun, flipSlicePrun, cornerSlicePrun, edgeSlicePrun };
  return TABLES;
}

function h1(twist, flip, slice) {
  const T = TABLES;
  const a = T.twistSlicePrun[twist * SLICE_N + slice];
  const b = T.flipSlicePrun[flip * SLICE_N + slice];
  return a > b ? a : b;
}
function h2(corner, edge, sp) {
  const T = TABLES;
  const a = T.cornerSlicePrun[corner * SPERM_N + sp];
  const b = T.edgeSlicePrun[edge * SPERM_N + sp];
  return a > b ? a : b;
}

// ---- Search ----------------------------------------------------------------
// Node budgets are fixed counts, never the clock, so two runs agree byte for
// byte. Move pruning: never the same face twice in a row (two turns of one
// face collapse to one), and never the opposite face right after the first
// face of an axis (U then D is the same as D then U, so only one order is
// tried). Any solution can be rewritten to obey both without growing.

const FACE_OF = (m) => (m / 3) | 0;
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face: U<->D, R<->L, F<->B

// Candidate moves after `last`: face != last face, and face != opposite of
// last face when last face is the "first" of its axis (U, R, F).
function allowedMoves(last) {
  const out = [];
  for (let m = 0; m < 18; m++) {
    const f = FACE_OF(m);
    if (last >= 0) {
      if (f === last) continue;
      if (last < 3 && f === OPP[last]) continue;
    }
    out.push(m);
  }
  return out;
}
function allowedPhase2Moves(last) {
  const out = [];
  for (const m of PHASE2_MOVES) {
    const f = FACE_OF(m);
    if (last >= 0) {
      if (f === last) continue;
      if (last < 3 && f === OPP[last]) continue;
    }
    out.push(m);
  }
  return out;
}

let NODES = 0;
let NODE_LIMIT = 0;

// Enumerate phase-1 solutions of length <= limit, collecting up to `cap`
// of them. Returns true when the cap is hit or the node limit is hit.
function enumPhase1(twist, flip, slice, depth, limit, last, path, out, cap) {
  if (++NODES > NODE_LIMIT) return true;
  const h = h1(twist, flip, slice);
  if (h === 0) {
    out.push(path.slice());
    return out.length >= cap;
  }
  if (depth === limit || depth + h > limit) return false;
  const cands = [];
  const T = TABLES;
  for (const m of allowedMoves(last)) {
    const nt = T.twistMove[m * TWIST_N + twist];
    const nf = T.flipMove[m * FLIP_N + flip];
    const ns = T.sliceMove[m * SLICE_N + slice];
    const nh = h1(nt, nf, ns);
    if (depth + 1 + nh > limit) continue;
    cands.push([nh, m, nt, nf, ns]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  for (const c of cands) {
    path.push(c[1]);
    if (enumPhase1(c[2], c[3], c[4], depth + 1, limit, FACE_OF(c[1]), path, out, cap)) return true;
    path.pop();
  }
  return false;
}

// Phase-2 IDA*: shortest solution from (corner, edge, sp) within `limit`,
// or null. `path` is filled with the moves on success.
function phase2Search(corner, edge, sp, depth, limit, last, path) {
  if (++NODES > NODE_LIMIT) return 2; // aborted by node limit
  const h = h2(corner, edge, sp);
  if (h === 0) return 1;
  if (depth === limit || depth + h > limit) return 0;
  const cands = [];
  const T = TABLES;
  for (const m of allowedPhase2Moves(last)) {
    const nc = T.cornerMove[m * CPERM_N + corner];
    const ne = T.edgeMove[m * EPERM_N + edge];
    const ns = T.slicePermMove[m * SPERM_N + sp];
    const nh = h2(nc, ne, ns);
    if (depth + 1 + nh > limit) continue;
    cands.push([nh, m, nc, ne, ns]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  for (const c of cands) {
    path.push(c[1]);
    const r = phase2Search(c[2], c[3], c[4], depth + 1, limit, FACE_OF(c[1]), path);
    if (r === 1) return 1;
    if (r === 2) return 2;
    path.pop();
  }
  return 0;
}

function phase2Solve(corner, edge, sp, maxLen) {
  const startH = h2(corner, edge, sp);
  for (let limit = startH; limit <= maxLen; limit++) {
    const path = [];
    const r = phase2Search(corner, edge, sp, 0, limit, -1, path);
    if (r === 1) return path;
    if (r === 2) return null; // node limit hit
  }
  return null;
}

// Replay a move path on a cubie state; returns the phase-2 coordinates of
// the resulting state.
function endCoordsOf(cube, path) {
  const cp = cube.cp.slice(); const co = cube.co.slice();
  const ep = cube.ep.slice(); const eo = cube.eo.slice();
  for (const m of path) applyMoveTo(cp, co, ep, eo, m);
  return { corner: cornerPermOf(cp), edge: edgePerm8Of(ep), sp: slicePermOf(ep) };
}

// Tuning knobs (fixed counts, so runs are deterministic).
const NODES_PER_CUBE = 6000000;
const PHASE2_NODES_EACH = 120000;
const ENUM_NODES = 3000000;
const ENUM_CAP_EACH = 1500;
const TARGET_TOTAL = 19; // stop improving once a solution this short is found

function solveCube(cube) {
  const twist = twistOf(cube.co);
  const flip = flipOf(cube.eo);
  const slice = sliceOf(cube.ep);
  if (twist === 0 && flip === 0 && slice === 494) {
    const e = endCoordsOf(cube, []);
    if (e.corner === 0 && e.edge === 0 && e.sp === 0) return [];
    NODES = 0; NODE_LIMIT = NODES_PER_CUBE;
    const p2 = phase2Solve(e.corner, e.edge, e.sp, 16);
    if (p2) return p2;
  }
  const h1root = h1(twist, flip, slice);
  NODES = 0;
  NODE_LIMIT = NODES_PER_CUBE;
  // 1. Enumerate phase-1 solutions, shortest first, several lengths deep.
  //    Short phase-1 states usually leave a long phase 2, so the longer
  //    lengths matter: they hold far more states, some with a short phase 2.
  const cands = [];
  for (let L1 = h1root; L1 <= h1root + 6 && NODES < ENUM_NODES && cands.length < 8000; L1++) {
    const sols = [];
    enumPhase1(twist, flip, slice, 0, L1, -1, [], sols, ENUM_CAP_EACH);
    for (const s1 of sols) {
      const e = endCoordsOf(cube, s1);
      cands.push({ path: s1, e, lb: s1.length + h2(e.corner, e.edge, e.sp) });
    }
  }
  // 2. Try phase 2 on the most promising states first (lowest lower bound).
  cands.sort((a, b) => a.lb - b.lb);
  let best = null;
  let bestLen = Infinity;
  for (const cand of cands) {
    if (NODES > NODE_LIMIT) break;
    if (cand.lb >= bestLen) break; // sorted: nothing later can beat the best
    const save = NODE_LIMIT;
    NODE_LIMIT = NODES + PHASE2_NODES_EACH;
    const p2 = phase2Solve(cand.e.corner, cand.e.edge, cand.e.sp, Math.min(16, bestLen - cand.path.length - 1));
    NODE_LIMIT = save;
    if (p2) {
      const total = cand.path.length + p2.length;
      if (total < bestLen) {
        best = cand.path.concat(p2);
        bestLen = total;
        if (bestLen <= TARGET_TOTAL) return best;
      }
    }
  }
  if (best) return best;
  // Fallback: one more pass with a bigger budget and deeper phase 1.
  NODES = 0;
  NODE_LIMIT = NODES_PER_CUBE * 2;
  const sols = [];
  enumPhase1(twist, flip, slice, 0, h1root + 4, -1, [], sols, 1);
  if (sols.length > 0) {
    const e = endCoordsOf(cube, sols[0]);
    const p2 = phase2Solve(e.corner, e.edge, e.sp, 18);
    if (p2) return sols[0].concat(p2);
  }
  return null;
}

// ---- Entry point ------------------------------------------------------------

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  getTables();
  for (const id of readdirSync(inputDir).sort()) {
    const text = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    let moves = [];
    if (cube) {
      const sol = solveCube(cube);
      if (sol) moves = sol;
    }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

// Only run as a script, so tests can import the solver's functions.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main();
}

export { fromFacelets, applyMoveTo, isSolved, twistOf, flipOf, sliceOf, cornerPermOf, edgePerm8Of, slicePermOf, decodeTwist, decodeFlip, decodeSlice, decodePerm, getTables, h1, h2, solveCube, moveName, MOVES, phase2Solve, endCoordsOf, enumPhase1 };
