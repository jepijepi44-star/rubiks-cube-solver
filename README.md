# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/jepijepi44-star/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/jepijepi44-star/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Built for the [make.fun bounty: rubiks-cube-solver-01-run-20261206](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

A Rubik's Cube solver in one program, `main.ts` (Node 22, standard library
only). It answers every instance of a set in one run: it reads
`<input>/<id>/cube.txt` (a 54-letter facelet string in Kociemba order) and
writes `<output>/<id>/solution.txt` with a move string that solves the cube.

## Method

Kociemba's two-phase search, written from scratch:

- **Phase 1** drives the cube into the subgroup where every corner and edge
  is oriented and the four middle-layer edges sit in the middle layer
  (coordinates: corner twist, edge flip, middle slice).
- **Phase 2** solves inside that subgroup with quarter turns of U/D and half
  turns of R/L/F/B (coordinates: corner permutation, U/D-edge permutation,
  middle-edge permutation).

Both phases are iterative-deepening depth-first searches guided by pruning
tables built at startup (combined twist+slice, flip+slice, corner+slice and
edge+slice tables). The solver enumerates many phase-1 solutions, ranks the
resulting states by their phase-2 lower bound, and keeps the shortest total.
All budgets are fixed node counts, never the wall clock, so two runs write
the same bytes. No network, no clock reads.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

(With no environment variables it uses `/input` and `/output`, as the
grader does.)

## Results (practice set, kit)

- 10/10 cubes solved, average 20.3 moves, score 640,600 / 1,000,000.
- 30 random 16–18-move scrambles: 30/30 solved, average 19.3 moves.
- One run over the practice set takes about 5.5 seconds locally (table
  build ~1.5 s), well inside the 60-second wall budget.

## License

MIT. See [LICENSE](LICENSE).
