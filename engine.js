/*
 * 2048 game engine — pure logic, no DOM.
 * Tiles keep their identity so the UI can animate slides and merges.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Game2048 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SIZE = 4;
  var DIRECTIONS = {
    left: { dr: 0, dc: -1 },
    right: { dr: 0, dc: 1 },
    up: { dr: -1, dc: 0 },
    down: { dr: 1, dc: 0 }
  };
  var nextId = 1;

  function resetIds() {
    nextId = 1;
  }

  function createGrid() {
    var grid = [];
    for (var r = 0; r < SIZE; r += 1) {
      grid.push([null, null, null, null]);
    }
    return grid;
  }

  function makeTile(value, r, c) {
    return { id: nextId++, value: value, r: r, c: c };
  }

  function inBounds(r, c) {
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
  }

  function eachTile(grid, fn) {
    for (var r = 0; r < SIZE; r += 1) {
      for (var c = 0; c < SIZE; c += 1) {
        if (grid[r][c]) fn(grid[r][c], r, c);
      }
    }
  }

  function emptyCells(grid) {
    var cells = [];
    for (var r = 0; r < SIZE; r += 1) {
      for (var c = 0; c < SIZE; c += 1) {
        if (!grid[r][c]) cells.push({ r: r, c: c });
      }
    }
    return cells;
  }

  function spawn(grid, random) {
    var rand = random || Math.random;
    var cells = emptyCells(grid);
    if (cells.length === 0) return null;

    var cell = cells[Math.floor(rand() * cells.length)];
    // Keep the cell index from ever falling outside the list.
    if (!cell) cell = cells[cells.length - 1];
    var value = rand() < 0.9 ? 2 : 4;
    var tile = makeTile(value, cell.r, cell.c);
    grid[cell.r][cell.c] = tile;
    return tile;
  }

  function findFarthest(grid, start, dir) {
    var r = start.r;
    var c = start.c;
    var nr;
    var nc;

    // Walk over empty cells until the next cell is occupied or off-board.
    while (true) {
      nr = r + dir.dr;
      nc = c + dir.dc;
      if (!inBounds(nr, nc) || grid[nr][nc]) break;
      r = nr;
      c = nc;
    }

    return {
      r: r,
      c: c,
      next: inBounds(nr, nc) ? { r: nr, c: nc } : null
    };
  }

  /**
   * Move every tile once in `direction`.
   * Mutates the grid and the tiles' r/c positions.
   * Returns { moved, gained, merges }.
   * merges: [{ survivor, incoming, value, r, c }]
   */
  function move(grid, direction) {
    var dir = DIRECTIONS[direction];
    if (!dir) throw new Error("Unknown direction: " + direction);

    var rows = [0, 1, 2, 3];
    var cols = [0, 1, 2, 3];
    if (dir.dr === 1) rows.reverse();
    if (dir.dc === 1) cols.reverse();

    // A tile may merge only once per move.
    eachTile(grid, function (tile) {
      tile.merged = false;
    });

    var merges = [];
    var gained = 0;
    var moved = false;

    for (var ri = 0; ri < rows.length; ri += 1) {
      for (var ci = 0; ci < cols.length; ci += 1) {
        var r = rows[ri];
        var c = cols[ci];
        var tile = grid[r][c];
        if (!tile) continue;

        var spot = findFarthest(grid, { r: r, c: c }, dir);
        var target = spot.next ? grid[spot.next.r][spot.next.c] : null;

        if (target && target.value === tile.value && !target.merged) {
          // The target tile survives and doubles. The moving tile slides
          // underneath it, then the UI removes it after the animation.
          grid[r][c] = null;
          target.value *= 2;
          target.merged = true;
          gained += target.value;

          tile.r = target.r;
          tile.c = target.c;

          merges.push({
            survivor: target,
            incoming: tile,
            value: target.value,
            r: target.r,
            c: target.c
          });
          moved = true;
        } else if (spot.r !== r || spot.c !== c) {
          grid[r][c] = null;
          grid[spot.r][spot.c] = tile;
          tile.r = spot.r;
          tile.c = spot.c;
          moved = true;
        }
      }
    }

    return { moved: moved, gained: gained, merges: merges };
  }

  function canMove(grid) {
    for (var r = 0; r < SIZE; r += 1) {
      for (var c = 0; c < SIZE; c += 1) {
        var tile = grid[r][c];
        if (!tile) return true;
        if (r + 1 < SIZE && grid[r + 1][c] && grid[r + 1][c].value === tile.value) {
          return true;
        }
        if (c + 1 < SIZE && grid[r][c + 1] && grid[r][c + 1].value === tile.value) {
          return true;
        }
      }
    }
    return false;
  }

  function maxTile(grid) {
    var max = 0;
    eachTile(grid, function (tile) {
      if (tile.value > max) max = tile.value;
    });
    return max;
  }

  function values(grid) {
    return grid.map(function (row) {
      return row.map(function (tile) {
        return tile ? tile.value : 0;
      });
    });
  }

  function tiles(grid) {
    var list = [];
    eachTile(grid, function (tile) {
      list.push(tile);
    });
    return list;
  }

  return {
    SIZE: SIZE,
    DIRECTIONS: DIRECTIONS,
    resetIds: resetIds,
    createGrid: createGrid,
    makeTile: makeTile,
    emptyCells: emptyCells,
    spawn: spawn,
    move: move,
    canMove: canMove,
    maxTile: maxTile,
    values: values,
    tiles: tiles
  };
});
