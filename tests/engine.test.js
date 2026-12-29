"use strict";

const assert = require("node:assert/strict");
const E = require("../engine.js");

function gridFrom(rows) {
  const grid = E.createGrid();
  rows.forEach((row, r) => {
    row.forEach((value, c) => {
      if (value) grid[r][c] = E.makeTile(value, r, c);
    });
  });
  return grid;
}

function board(rows) {
  return gridFrom(rows);
}

function expectValues(actual, expected, label) {
  assert.deepEqual(E.values(actual), expected, label);
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test("empty grid and spawn", () => {
  const grid = E.createGrid();
  assert.equal(E.values(grid).flat().filter(Boolean).length, 0);
  assert.equal(E.emptyCells(grid).length, 16);

  let calls = 0;
  const seq = [0, 0.95]; // first empty cell, then a 4
  const tile = E.spawn(grid, () => seq[calls++]);
  assert.equal(tile.value, 4);
  assert.equal(tile.r, 0);
  assert.equal(tile.c, 0);
  assert.equal(grid[0][0], tile);
  assert.equal(E.emptyCells(grid).length, 15);

  assert.equal(E.spawn(board(Array.from({ length: 4 }, () => [2, 2, 2, 2]))), null);
});

test("left: merges each pair exactly once", () => {
  const grid = board([
    [2, 2, 2, 2],
    [0, 0, 0, 2],
    [0, 2, 0, 2],
    [4, 0, 0, 0]
  ]);
  const result = E.move(grid, "left");
  assert.equal(result.moved, true);
  assert.equal(result.gained, 12);
  assert.equal(result.merges.length, 3);
  expectValues(grid, [
    [4, 4, 0, 0],
    [2, 0, 0, 0],
    [4, 0, 0, 0],
    [4, 0, 0, 0]
  ], "left board");
});

test("left: a tile formed this move cannot merge again", () => {
  const grid = board([
    [2, 2, 4, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
  const result = E.move(grid, "left");
  assert.equal(result.gained, 4);
  expectValues(grid, [[4, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
});

test("right: slides toward the right edge", () => {
  const grid = board([
    [2, 2, 2, 0],
    [4, 2, 2, 4],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
  const result = E.move(grid, "right");
  assert.equal(result.gained, 8);
  expectValues(grid, [
    [0, 0, 2, 4],
    [0, 4, 4, 4],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
});

test("up: merges vertically and scores both merges", () => {
  const grid = board([
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [4, 0, 0, 0],
    [4, 0, 0, 0]
  ]);
  const result = E.move(grid, "up");
  assert.equal(result.moved, true);
  assert.equal(result.gained, 12);
  assert.equal(result.merges.length, 2);
  expectValues(grid, [
    [4, 0, 0, 0],
    [8, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
});

test("down: merges vertically toward the bottom", () => {
  const grid = board([
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [4, 0, 0, 0],
    [4, 0, 0, 0]
  ]);
  const result = E.move(grid, "down");
  assert.equal(result.gained, 12);
  expectValues(grid, [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [4, 0, 0, 0],
    [8, 0, 0, 0]
  ]);
});

test("merge keeps the target tile and returns the incoming tile", () => {
  const grid = board([
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
  const survivor = grid[0][0];
  const incoming = grid[0][1];
  const result = E.move(grid, "left");
  assert.equal(result.merges.length, 1);
  assert.equal(result.merges[0].survivor, survivor);
  assert.equal(result.merges[0].incoming, incoming);
  assert.equal(survivor.value, 4);
  assert.equal(grid[0][0], survivor);
  assert.equal(grid[0][1], null);
  assert.equal(incoming.r, 0);
  assert.equal(incoming.c, 0);
});

test("a move that changes nothing reports moved=false", () => {
  const grid = board([
    [2, 4, 8, 16],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
  const result = E.move(grid, "left");
  assert.equal(result.moved, false);
  assert.equal(result.gained, 0);
  assert.equal(result.merges.length, 0);
});

test("canMove detects free cells and equal neighbours", () => {
  const empty = E.createGrid();
  assert.equal(E.canMove(empty), true);

  const locked = board([
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [4, 2, 4, 2]
  ]);
  assert.equal(E.canMove(locked), false);

  const pair = board([
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [4, 2, 4, 4]
  ]);
  assert.equal(E.canMove(pair), true);

  const gap = board([
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [4, 2, 4, 0]
  ]);
  assert.equal(E.canMove(gap), true);
});

test("values far beyond 2048 keep merging without a cap", () => {
  const grid = board([
    [65536, 65536, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
  const result = E.move(grid, "left");
  assert.equal(result.gained, 131072);
  expectValues(grid, [
    [131072, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]);
});

test("maxTile reports the largest board value", () => {
  const grid = board([
    [2, 4, 0, 0],
    [0, 1024, 0, 0],
    [0, 0, 512, 0],
    [0, 0, 0, 32]
  ]);
  assert.equal(E.maxTile(grid), 1024);
});

let passed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    passed += 1;
    console.log(`ok ${passed} - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}
console.log(`\n${passed}/${tests.length} engine tests passed.`);
