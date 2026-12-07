// Two-phase Rubik's cube solver written from scratch for the make.fun bounty.
//
// Method: cubie model derived from 3D geometry (positions + sticker normals),
// coordinate move tables generated from that model, BFS pruning tables for
// phase 1 (corner twist, edge flip, UD-slice position) and phase 2 (corner
// permutation, UD-edge permutation, slice-edge permutation), then an
// iterative-deepening search that keeps the best complete solution found
// within a fixed node budget. The budget counts search nodes, never time,
// so repeated runs produce identical output.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Sticker slots per cubie position: [face index, index within that face].
// Corner order: URF UFL ULB UBR DFR DLF DBL DRB (primary U/D sticker first).
const CORNER_SLOTS = [
  [[0, 8], [1, 0], [2, 2]], [[0, 6], [2, 0], [4, 2]],
  [[0, 0], [4, 0], [5, 2]], [[0, 2], [5, 0], [1, 2]],
  [[3, 2], [2, 8], [1, 6]], [[3, 0], [4, 8], [2, 6]],
  [[3, 6], [5, 8], [4, 6]], [[3, 8], [1, 8], [5, 6]],
];
// Edge order: UR UF UL UB DR DF DL DB FR FL BL BR (primary sticker first).
const EDGE_SLOTS = [
  [[0, 5], [1, 1]], [[0, 7], [2, 1]], [[0, 3], [4, 1]], [[0, 1], [5, 1]],
  [[3, 5], [1, 7]], [[3, 1], [2, 7]], [[3, 3], [4, 7]], [[3, 7], [5, 7]],
  [[2, 5], [1, 3]], [[2, 3], [4, 5]], [[5, 5], [4, 3]], [[5, 3], [1, 5]],
];
const CORNER_XYZ = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const EDGE_XYZ = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

// One clockwise quarter turn of `face`, as a rotation of integer vectors.
function rotate(face, v) {
  const [x, y, z] = v;
  switch (face) {
    case 0: return [-z, y, x];   // U
    case 3: return [z, y, -x];   // D
    case 1: return [x, z, -y];   // R
    case 4: return [x, -z, y];   // L
    case 2: return [y, -x, z];   // F
    default: return [-y, x, z];  // B
  }
}
function inLayer(face, v) {
  const axis = [1, 0, 2, 1, 0, 2][face];
  const sign = face < 3 ? 1 : -1;
  return v[axis] === sign;
}
function rotateTimes(face, power, v) {
  let r = v;
  for (let i = 0; i < power; i++) r = rotate(face, r);
  return r;
}

// Cubie move tables for the 18 moves (move = face * 3 + power - 1).
// dest[i] = position the cubie at i moves to; delta[i] = orientation change.
function buildCubieMoves(xyz, slots) {
  const dest = [], delta = [];
  const posIndex = new Map(xyz.map((p, i) => [p.join(','), i]));
  for (let face = 0; face < 6; face++) {
    for (let power = 1; power <= 3; power++) {
      const d = new Int8Array(xyz.length), o = new Int8Array(xyz.length);
      for (let i = 0; i < xyz.length; i++) {
        if (!inLayer(face, xyz[i])) { d[i] = i; continue; }
        const j = posIndex.get(rotateTimes(face, power, xyz[i]).join(','));
        d[i] = j;
        const primary = rotateTimes(face, power, NORMALS[slots[i][0][0]]);
        o[i] = slots[j].findIndex(([f]) => NORMALS[f].join(',') === primary.join(','));
      }
      dest.push(d); delta.push(o);
    }
  }
  return { dest, delta };
}
const CORNER_MOVE = buildCubieMoves(CORNER_XYZ, CORNER_SLOTS);
const EDGE_MOVE = buildCubieMoves(EDGE_XYZ, EDGE_SLOTS);

function applyMove(state, move) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const j = CORNER_MOVE.dest[move][i];
    cp[j] = state.cp[i];
    co[j] = (state.co[i] + CORNER_MOVE.delta[move][i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const j = EDGE_MOVE.dest[move][i];
    ep[j] = state.ep[i];
    eo[j] = state.eo[i] ^ EDGE_MOVE.delta[move][i];
  }
  return { cp, co, ep, eo };
}

const cornerByColors = new Map(), edgeByColors = new Map();
CORNER_SLOTS.forEach((slots, i) =>
  cornerByColors.set(slots.map(([f]) => FACES[f]).sort().join(''), i));
EDGE_SLOTS.forEach((slots, i) =>
  edgeByColors.set(slots.map(([f]) => FACES[f]).sort().join(''), i));

export function faceletsToCubie(s) {
  const f = s.replace(/\s+/g, '');
  if (f.length !== 54) throw new Error('cube.txt must hold 54 facelets');
  const cp = [], co = [], ep = [], eo = [];
  for (const slots of CORNER_SLOTS) {
    const colors = slots.map(([face, idx]) => f[face * 9 + idx]);
    cp.push(cornerByColors.get([...colors].sort().join('')));
    co.push(colors.findIndex((c) => c === 'U' || c === 'D'));
  }
  for (const slots of EDGE_SLOTS) {
    const colors = slots.map(([face, idx]) => f[face * 9 + idx]);
    const cubie = edgeByColors.get([...colors].sort().join(''));
    ep.push(cubie);
    const primary = cubie < 8 ? 'UD' : 'FB';
    eo.push(colors.findIndex((c) => primary.includes(c)));
  }
  if (cp.includes(undefined) || ep.includes(undefined) ||
      co.includes(-1) || eo.includes(-1)) throw new Error('invalid cube state');
  return { cp, co, ep, eo };
}

// ---- Coordinates -----------------------------------------------------------
function encodeTwist(co) { let n = 0; for (let i = 0; i < 7; i++) n = n * 3 + co[i]; return n; }
function decodeTwist(n) {
  const co = new Array(8); let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = n % 3; sum += co[i]; n = (n / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function encodeFlip(eo) { let n = 0; for (let i = 0; i < 11; i++) n = n * 2 + eo[i]; return n; }
function decodeFlip(n) {
  const eo = new Array(12); let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = n & 1; sum += eo[i]; n >>= 1; }
  eo[11] = sum & 1;
  return eo;
}
const CHOOSE = Array.from({ length: 13 }, () => new Array(6).fill(0));
for (let n = 0; n < 13; n++) {
  CHOOSE[n][0] = 1;
  for (let k = 1; k < 6; k++) CHOOSE[n][k] = (CHOOSE[n - 1]?.[k - 1] ?? 0) + (CHOOSE[n - 1]?.[k] ?? 0);
}
function encodeSlice(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return CHOOSE[pos[0]][1] + CHOOSE[pos[1]][2] + CHOOSE[pos[2]][3] + CHOOSE[pos[3]][4];
}
function decodeSlicePositions(n) {
  const pos = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (CHOOSE[p + 1][k] <= n) p++;
    pos[k - 1] = p;
    n -= CHOOSE[p][k];
  }
  return pos;
}
const SLICE_SOLVED = encodeSlice([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
function encodePerm(p) {
  let n = 0;
  for (let i = 0; i < p.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) smaller++;
    n = n * (p.length - i) + smaller;
  }
  return n;
}
function decodePerm(n, len) {
  const avail = Array.from({ length: len }, (_, i) => i), p = [];
  const fact = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
  for (let i = 0; i < len; i++) {
    const f = fact[len - 1 - i], idx = (n / f) | 0;
    n -= idx * f;
    p.push(avail.splice(idx, 1)[0]);
  }
  return p;
}

// ---- Move tables over coordinates ------------------------------------------
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2

function coordMoveTable(size, moves, decodeState, encodeState) {
  const table = new Int32Array(size * moves.length);
  for (let c = 0; c < size; c++) {
    const state = decodeState(c);
    for (let mi = 0; mi < moves.length; mi++) {
      table[c * moves.length + mi] = encodeState(applyMove(state, moves[mi]));
    }
  }
  return table;
}
const identity = () => ({
  cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0),
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0),
});
const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);

let TABLES = null;
function buildTables() {
  if (TABLES) return TABLES;
  const twistMove = coordMoveTable(2187, ALL_MOVES,
    (c) => ({ ...identity(), co: decodeTwist(c) }), (s) => encodeTwist(s.co));
  const flipMove = coordMoveTable(2048, ALL_MOVES,
    (c) => ({ ...identity(), eo: decodeFlip(c) }), (s) => encodeFlip(s.eo));
  const sliceMove = coordMoveTable(495, ALL_MOVES, (c) => {
    const ep = new Array(12).fill(-1), pos = decodeSlicePositions(c);
    pos.forEach((p, i) => { ep[p] = 8 + i; });
    let next = 0;
    for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = next++;
    return { ...identity(), ep };
  }, (s) => encodeSlice(s.ep));
  const cornerPermMove = coordMoveTable(40320, PHASE2_MOVES,
    (c) => ({ ...identity(), cp: decodePerm(c, 8) }), (s) => encodePerm(s.cp));
  const udEdgePermMove = coordMoveTable(40320, PHASE2_MOVES,
    (c) => ({ ...identity(), ep: [...decodePerm(c, 8), 8, 9, 10, 11] }),
    (s) => encodePerm(s.ep.slice(0, 8)));
  const slicePermMove = coordMoveTable(24, PHASE2_MOVES,
    (c) => ({ ...identity(), ep: [0, 1, 2, 3, 4, 5, 6, 7, ...decodePerm(c, 4).map((x) => x + 8)] }),
    (s) => encodePerm(s.ep.slice(8).map((x) => x - 8)));

  function pruning(sizeA, moveA, sizeB, moveB, nMoves, targetA, targetB) {
    const dist = new Int8Array(sizeA * sizeB).fill(-1);
    const queue = new Int32Array(sizeA * sizeB);
    let head = 0, tail = 0;
    const start = targetA * sizeB + targetB;
    dist[start] = 0; queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const a = (cur / sizeB) | 0, b = cur % sizeB, d = dist[cur] + 1;
      const aBase = a * nMoves, bBase = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const nxt = moveA[aBase + m] * sizeB + moveB[bBase + m];
        if (dist[nxt] < 0) { dist[nxt] = d; queue[tail++] = nxt; }
      }
    }
    return dist;
  }

  TABLES = {
    twistMove, flipMove, sliceMove, cornerPermMove, udEdgePermMove, slicePermMove,
    pruneTwist: pruning(2187, twistMove, 495, sliceMove, 18, 0, SLICE_SOLVED),
    pruneFlip: pruning(2048, flipMove, 495, sliceMove, 18, 0, SLICE_SOLVED),
    pruneCorner: pruning(40320, cornerPermMove, 24, slicePermMove, 10, 0, 0),
    pruneUdEdge: pruning(40320, udEdgePermMove, 24, slicePermMove, 10, 0, 0),
  };
  return TABLES;
}

// Merge adjacent same-face moves (phase boundary) and drop cancellations.
function mergeMoves(moves) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0, power = (m % 3) + 1;
    const last = out[out.length - 1];
    if (last !== undefined && ((last / 3) | 0) === face) {
      const total = ((last % 3) + 1 + power) % 4;
      out.pop();
      if (total !== 0) out.push(face * 3 + total - 1);
    } else out.push(m);
  }
  return out;
}

// Move order for phase 1: U/D first, then R/L, then F/B.
const PHASE1_ORDER = [0, 2, 1, 9, 11, 10, 3, 5, 4, 12, 14, 13, 6, 8, 7, 15, 17, 16];

export function solveCubie(start, budget = 60000000) {
  const T = buildTables();
  const twist0 = encodeTwist(start.co), flip0 = encodeFlip(start.eo),
    slice0 = encodeSlice(start.ep);
  let nodes = 0, aborted = false;
  let best = null, bestLen = 99;

  // Phase 2: iterative deepening from the pruning lower bound.
  function searchPhase2(cpC, udC, spC, maxDepth) {
    const lb = Math.max(T.pruneCorner[cpC * 24 + spC], T.pruneUdEdge[udC * 24 + spC]);
    const path = [];
    // Per-leaf node cap: one unlucky G1 state must not eat the whole budget
    // proving phase-2 depths while other phase-1 paths wait unexplored.
    const nodeCap = 3000000, startNodes = nodes;
    let localAbort = false;
    function dfs(rem, a, b, c, lastFace) {
      if (++nodes > budget) { aborted = true; return false; }
      if (nodes - startNodes > nodeCap) { localAbort = true; return false; }
      if (a === 0 && b === 0 && c === 0) return true;
      if (rem === 0) return false;
      const bound = Math.max(T.pruneCorner[a * 24 + c], T.pruneUdEdge[b * 24 + c]);
      if (bound > rem) return false;
      for (let mi = 0; mi < 10; mi++) {
        const face = (PHASE2_MOVES[mi] / 3) | 0;
        if (lastFace >= 0 && face % 3 === lastFace % 3 && face <= lastFace) continue;
        path.push(PHASE2_MOVES[mi]);
        if (dfs(rem - 1, T.cornerPermMove[a * 10 + mi],
          T.udEdgePermMove[b * 10 + mi], T.slicePermMove[c * 10 + mi], face)) return true;
        path.pop();
        if (aborted || localAbort) return false;
      }
      return false;
    }
    for (let depth = lb; depth <= maxDepth; depth++) {
      path.length = 0;
      if (dfs(depth, cpC, udC, spC, -1)) return [...path];
      if (aborted || localAbort) return null;
    }
    return null;
  }

  function tryPhase2(path1) {
    let state = start;
    for (const m of path1) state = applyMove(state, m);
    const cpC = encodePerm(state.cp), udC = encodePerm(state.ep.slice(0, 8)),
      spC = encodePerm(state.ep.slice(8).map((x) => x - 8));
    const lb2 = Math.max(T.pruneCorner[cpC * 24 + spC], T.pruneUdEdge[udC * 24 + spC]);
    if (path1.length + lb2 > bestLen) return;
    const maxDepth = best === null ? 18 : bestLen - path1.length;
    const path2 = searchPhase2(cpC, udC, spC, maxDepth);
    if (path2) {
      const merged = mergeMoves([...path1, ...path2]);
      if (merged.length < bestLen) { best = merged; bestLen = merged.length; }
    }
  }

  function dfsPhase1(rem, tw, fl, sl, lastFace, path) {
    if (++nodes > budget) { aborted = true; return; }
    if (rem === 0) {
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) tryPhase2(path);
      return;
    }
    const bound = Math.max(T.pruneTwist[tw * 495 + sl], T.pruneFlip[fl * 495 + sl]);
    if (bound > rem || bound === 0) return;
    for (const m of PHASE1_ORDER) {
      const face = (m / 3) | 0;
      if (lastFace >= 0 && face % 3 === lastFace % 3 && face <= lastFace) continue;
      path.push(m);
      dfsPhase1(rem - 1, T.twistMove[tw * 18 + m], T.flipMove[fl * 18 + m],
        T.sliceMove[sl * 18 + m], face, path);
      path.pop();
      if (aborted) return;
    }
  }

  const lb1 = Math.max(T.pruneTwist[twist0 * 495 + slice0],
    T.pruneFlip[flip0 * 495 + slice0]);
  if (lb1 === 0) tryPhase2([]);
  // Quick first solution: one phase-1 path to G1, then phase 2. This keeps a
  // valid answer in hand before the improvement search spends the budget.
  if (best === null && lb1 > 0) {
    const path = [];
    const quick = (rem, tw, fl, sl, lastFace) => {
      if (++nodes > budget) { aborted = true; return false; }
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) return true;
      if (rem === 0) return false;
      const bound = Math.max(T.pruneTwist[tw * 495 + sl], T.pruneFlip[fl * 495 + sl]);
      if (bound > rem) return false;
      for (const m of PHASE1_ORDER) {
        const face = (m / 3) | 0;
        if (lastFace >= 0 && face % 3 === lastFace % 3 && face <= lastFace) continue;
        path.push(m);
        if (quick(rem - 1, T.twistMove[tw * 18 + m], T.flipMove[fl * 18 + m],
          T.sliceMove[sl * 18 + m], face)) return true;
        path.pop();
        if (aborted) return false;
      }
      return false;
    };
    for (let d1 = lb1; d1 <= 12 && best === null && !aborted; d1++) {
      path.length = 0;
      if (quick(d1, twist0, flip0, slice0, -1)) tryPhase2([...path]);
    }
  }
  for (let d1 = Math.max(lb1, 1); d1 <= 14 && !aborted; d1++) {
    if (best !== null && d1 >= bestLen) break;
    dfsPhase1(d1, twist0, flip0, slice0, -1, []);
  }
  return { moves: best, nodes, aborted };
}

export function moveName(m) {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}
export function solveFacelets(s, budget) {
  const { moves } = solveCubie(faceletsToCubie(s), budget);
  return moves === null ? null : moves.map(moveName);
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  for (const id of readdirSync(inputDir).sort()) {
    const cube = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8');
    let answer = '';
    try {
      const solution = solveFacelets(cube);
      if (solution) answer = solution.join(' ');
    } catch { answer = ''; }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), answer + '\n');
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main();
}
