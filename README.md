# Rubik's Cube Solver — two-phase search

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Octha86/makefun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Octha86/makefun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for the make.fun bounty, written by `main.ts`.

An original two-phase (Kociemba-style) solver: cubie model derived from 3D
geometry, coordinate move tables and BFS pruning tables generated at startup,
iterative-deepening phase-1/phase-2 search keeping the best complete solution
found within a fixed node budget (work-counted, never clock-counted, so runs
are deterministic).

## Install and run

No dependencies to install; only Node.js 22 or later is required (it runs
the TypeScript entrypoint directly).

```sh
node --version   # v22.x or later
node main.ts     # reads /input, writes /output
```

For a local run against other directories, override the input/output roots:

```sh
MAKEFUN_INPUT_DIR=path/to/input MAKEFUN_OUTPUT_DIR=path/to/output node main.ts
```

## Input and output format

Input: one directory per instance under the input root
(`i001/` … `i010/`), each holding a `cube.txt` with the scrambled cube as a
54-letter facelet string in Kociemba order — faces `U`, `R`, `F`, `D`, `L`,
`B`, nine facelets each, row by row.

Output: for every instance id, the program creates `<output>/<id>/` and
writes `solution.txt` containing the solving moves separated by single
spaces, in half-turn metric notation: a face letter (`U`, `R`, `F`, `D`,
`L`, `B`) alone for a clockwise quarter turn, with `2` for a half turn or
`'` for a counter-clockwise quarter turn, e.g. `R U2 F' D`. An empty line
means no solution was found within the node budget.

## Tests and benchmark

The validation harness (independent facelet simulator, move tests, practice
set, and seeded scramble benchmark) lives outside this entry repository so
the submitted entry stays small. From the project root that holds both
`submission/` and `tests/`:

```sh
node tests/bench.mjs 20000000 34
```

The arguments are the per-cube node budget and the number of scrambles per
seed (three seeds, 16–18 HTM scrambles, so `34` gives 102 cubes). The
harness first runs 18 move tests, then solves the kit practice set, then
the seeded scrambles, verifying every solution with its own simulator.

## Validation results (honest summary)

Measured locally on 6 December 2026 with the default 60,000,000-node budget:

- Move tests: 18/18 passed.
- Kit practice set: 10/10 cubes solved and independently verified, mean
  solution length 19.6 HTM (median 20, max 21), about 30 s wall for all
  ten cubes including table construction (limit: 60 s).
- Seeded benchmark: 102/102 scrambles (16–18 HTM, three seeds) solved and
  verified, mean length about 18.7–19.1 HTM per seed, max 22.
- Local kit grading of the practice set scored 663,744, above the house
  two-phase baseline's 585,405 on the same set.

These are practice/benchmark numbers, not a guarantee: the scored set is
drawn after entries close, so final score and placement can differ.
