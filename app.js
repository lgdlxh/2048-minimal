(function () {
  "use strict";

  var engine = window.Game2048;
  if (!engine) return;

  var BEST_KEY = "game2048.best.v1";
  var MOVE_MS = 110;
  var numberFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });

  var boardEl = document.getElementById("board");
  var gridEl = document.getElementById("grid");
  var tilesEl = document.getElementById("tiles");
  var scoreEl = document.getElementById("score");
  var bestEl = document.getElementById("best");
  var scoreCard = document.getElementById("score-card");
  var bestCard = document.getElementById("best-card");
  var wonBadge = document.getElementById("won-badge");
  var newGameBtn = document.getElementById("new-game");
  var overlayEl = document.getElementById("overlay");
  var overlayEyebrow = document.getElementById("overlay-eyebrow");
  var overlayTitle = document.getElementById("overlay-title");
  var overlayText = document.getElementById("overlay-text");
  var overlayPrimary = document.getElementById("overlay-primary");
  var overlaySecondary = document.getElementById("overlay-secondary");
  var liveEl = document.getElementById("live");
  var backgroundEls = [
    document.querySelector(".topbar"),
    document.querySelector(".toolbar"),
    document.querySelector(".footer")
  ];

  var grid = engine.createGrid();
  var score = 0;
  var best = readBest();
  var hasWon = false;
  var busy = false;
  var paused = false;
  var overlayMode = null;
  var queuedDirection = null;
  var moveTimer = 0;
  var overlayTimer = 0;
  var focusTimer = 0;
  var touchStart = null;
  var pulseTimers = new WeakMap();
  var popTimers = new WeakMap();

  function formatScore(value) {
    return numberFormat.format(value);
  }

  function readBest() {
    try {
      var raw = window.localStorage.getItem(BEST_KEY);
      var value = raw === null ? 0 : Number(raw);
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    } catch (error) {
      return 0;
    }
  }

  function saveBest() {
    try {
      window.localStorage.setItem(BEST_KEY, String(best));
    } catch (error) {
      /* Private mode or blocked storage: the in-memory best still works. */
    }
  }

  function syncBestFromStorage() {
    var stored = readBest();
    if (stored > best) {
      best = stored;
      if (bestEl) bestEl.textContent = formatScore(best);
    }
  }

  function renderScore() {
    scoreEl.textContent = formatScore(score);
    bestEl.textContent = formatScore(best);
  }

  function pulse(element) {
    var previous = pulseTimers.get(element);
    if (previous) window.clearTimeout(previous);

    element.classList.remove("is-bumped");
    void element.offsetWidth;
    element.classList.add("is-bumped");

    pulseTimers.set(
      element,
      window.setTimeout(function () {
        element.classList.remove("is-bumped");
        pulseTimers.delete(element);
      }, 340)
    );
  }

  function addPoints(gained) {
    if (gained <= 0) return;

    syncBestFromStorage();
    score += gained;
    scoreEl.textContent = formatScore(score);
    pulse(scoreCard);

    if (score > best) {
      best = score;
      bestEl.textContent = formatScore(best);
      saveBest();
      pulse(bestCard);
    }
  }

  function setBackgroundInert(value) {
    backgroundEls.forEach(function (el) {
      if (el) el.inert = value;
    });
  }

  function setTilePosition(el, r, c) {
    el.style.setProperty("--r", String(r));
    el.style.setProperty("--c", String(c));
  }

  function applyTileAppearance(el, value) {
    var inner = el.firstElementChild;
    var digits = String(value).length;

    el.dataset.value = String(value);
    el.dataset.len = String(Math.min(digits, 8));
    if (value >= 65536) {
      el.dataset.tier = "max";
    } else {
      el.removeAttribute("data-tier");
    }
    inner.textContent = String(value);
  }

  function createTileElement(tile, options) {
    var opts = options || {};
    var el = document.createElement("div");
    var inner = document.createElement("div");

    el.className = "tile";
    if (opts.isNew) el.classList.add("tile--new");
    inner.className = "tile__inner";
    el.appendChild(inner);

    applyTileAppearance(el, tile.value);
    setTilePosition(el, tile.r, tile.c);

    if (opts.delay) inner.style.animationDelay = opts.delay + "ms";
    tilesEl.appendChild(el);
    tile.el = el;

    if (opts.isNew) {
      window.setTimeout(function () {
        el.classList.remove("tile--new");
        inner.style.animationDelay = "";
      }, 240 + (opts.delay || 0));
    }

    return el;
  }

  function spawnTile(options) {
    var tile = engine.spawn(grid);
    if (!tile) return null;
    createTileElement(tile, options || { isNew: true });
    return tile;
  }

  function createGridCells() {
    var fragment = document.createDocumentFragment();
    for (var i = 0; i < engine.SIZE * engine.SIZE; i += 1) {
      var cell = document.createElement("div");
      cell.className = "cell";
      fragment.appendChild(cell);
    }
    gridEl.appendChild(fragment);
  }

  function popTile(el) {
    var previous = popTimers.get(el);
    if (previous) window.clearTimeout(previous);

    el.classList.remove("tile--merged");
    void el.offsetWidth;
    el.classList.add("tile--merged");

    popTimers.set(
      el,
      window.setTimeout(function () {
        el.classList.remove("tile--merged");
        popTimers.delete(el);
      }, 230)
    );
  }

  function finishMove(result) {
    moveTimer = 0;

    result.merges.forEach(function (merge) {
      if (merge.incoming.el && merge.incoming.el.parentNode) {
        merge.incoming.el.remove();
      }
    });

    result.merges.forEach(function (merge) {
      if (!merge.survivor.el) return;
      applyTileAppearance(merge.survivor.el, merge.survivor.value);
      merge.survivor.el.classList.remove("tile--survivor");
      popTile(merge.survivor.el);
    });

    tilesEl.querySelectorAll(".tile--moving").forEach(function (el) {
      el.classList.remove("tile--moving");
    });

    busy = false;

    if (!hasWon && engine.maxTile(grid) >= 2048) {
      hasWon = true;
      wonBadge.hidden = false;
      liveEl.textContent = "成功达成 2048，可以继续游戏";
      showOverlay("win");
      return;
    }

    if (!engine.canMove(grid)) {
      liveEl.textContent = "没有可以移动的方块，本局结束";
      showOverlay("over");
      return;
    }

    if (queuedDirection) {
      var next = queuedDirection;
      queuedDirection = null;
      performMove(next);
    }
  }

  function performMove(direction) {
    if (paused || overlayMode) return;

    if (busy) {
      queuedDirection = direction;
      return;
    }

    var result = engine.move(grid, direction);
    if (!result.moved) return;

    busy = true;
    addPoints(result.gained);

    engine.tiles(grid).forEach(function (tile) {
      if (!tile.el) return;
      tile.el.classList.add("tile--moving");
      setTilePosition(tile.el, tile.r, tile.c);
    });

    result.merges.forEach(function (merge) {
      if (merge.survivor.el) merge.survivor.el.classList.add("tile--survivor");
      if (!merge.incoming.el) return;
      setTilePosition(merge.incoming.el, merge.r, merge.c);
      merge.incoming.el.classList.add("tile--moving", "tile--doomed");
    });

    // The new tile is part of the final board immediately, but pops in
    // underneath the sliding tiles so the movement stays readable.
    spawnTile({ isNew: true });

    if (result.gained > 0) {
      liveEl.textContent = "合并，当前得分 " + formatScore(score);
    }

    moveTimer = window.setTimeout(function () {
      finishMove(result);
    }, MOVE_MS + 12);
  }

  function showOverlay(mode) {
    window.clearTimeout(overlayTimer);
    window.clearTimeout(focusTimer);
    overlayTimer = 0;
    focusTimer = 0;

    overlayMode = mode;
    paused = true;
    queuedDirection = null;

    if (mode === "win") {
      overlayEyebrow.textContent = "目标达成";
      overlayTitle.textContent = "2048";
      overlayTitle.classList.add("overlay__title--gold");
      overlayText.textContent = "你已抵达 2048。还可以继续合并，挑战更高的分数。";
      overlayPrimary.textContent = "继续游戏";
      overlaySecondary.hidden = false;
      overlaySecondary.textContent = "重新开始";
    } else {
      overlayEyebrow.textContent = "本局结束";
      overlayTitle.textContent = "无法移动";
      overlayTitle.classList.remove("overlay__title--gold");
      overlayText.textContent =
        "本局得分 " + formatScore(score) + " · 最高 " + formatScore(best);
      overlayPrimary.textContent = "再来一局";
      overlaySecondary.hidden = true;
    }

    overlayEl.classList.add("is-open");
    overlayEl.setAttribute("aria-hidden", "false");
    setBackgroundInert(true);

    focusTimer = window.setTimeout(function () {
      focusTimer = 0;
      if (overlayMode && !overlayEl.contains(document.activeElement)) {
        overlayPrimary.focus({ preventScroll: true });
      }
    }, 240);
  }

  function hideOverlay() {
    window.clearTimeout(focusTimer);
    window.clearTimeout(overlayTimer);
    focusTimer = 0;
    overlayTimer = 0;

    if (overlayEl.contains(document.activeElement)) {
      document.activeElement.blur();
    }

    overlayEl.classList.remove("is-open");
    overlayEl.setAttribute("aria-hidden", "true");
    setBackgroundInert(false);
    overlayMode = null;
  }

  function continueGame() {
    if (overlayMode !== "win") return;

    hideOverlay();
    paused = false;
    liveEl.textContent = "继续游戏";

    if (!engine.canMove(grid)) {
      overlayTimer = window.setTimeout(function () {
        overlayTimer = 0;
        if (!overlayMode) showOverlay("over");
      }, 260);
    }
  }

  function newGame() {
    window.clearTimeout(moveTimer);
    window.clearTimeout(overlayTimer);
    moveTimer = 0;
    overlayTimer = 0;

    hideOverlay();
    paused = false;
    busy = false;
    queuedDirection = null;
    touchStart = null;

    engine.resetIds();
    grid = engine.createGrid();
    tilesEl.replaceChildren();
    score = 0;
    hasWon = false;
    wonBadge.hidden = true;

    spawnTile({ isNew: true, delay: 0 });
    spawnTile({ isNew: true, delay: 70 });

    syncBestFromStorage();
    renderScore();
    scoreCard.classList.remove("is-bumped");
    bestCard.classList.remove("is-bumped");
    liveEl.textContent = "新游戏开始";
  }

  function primaryAction() {
    if (overlayMode === "win") {
      continueGame();
    } else if (overlayMode === "over") {
      newGame();
    }
  }

  function secondaryAction() {
    if (overlayMode === "win") newGame();
  }

  var keyMap = {
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
    a: "left",
    d: "right",
    w: "up",
    s: "down",
    A: "left",
    D: "right",
    W: "up",
    S: "down"
  };

  window.addEventListener("keydown", function (event) {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    if (event.key === "Enter" && overlayMode) {
      event.preventDefault();
      if (document.activeElement === overlaySecondary) {
        secondaryAction();
      } else {
        primaryAction();
      }
      return;
    }

    if (event.key === "Escape" && overlayMode === "win") {
      event.preventDefault();
      continueGame();
      return;
    }

    var direction = keyMap[event.key];
    if (direction) {
      event.preventDefault();
      if (event.repeat || overlayMode) return;
      performMove(direction);
      return;
    }

    if ((event.key === "r" || event.key === "R") && !overlayMode) {
      event.preventDefault();
      newGame();
    }
  });

  boardEl.addEventListener(
    "touchstart",
    function (event) {
      if (overlayMode || event.touches.length !== 1) {
        touchStart = null;
        return;
      }
      touchStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY
      };
    },
    { passive: true }
  );

  boardEl.addEventListener(
    "touchmove",
    function (event) {
      if (touchStart && event.cancelable) event.preventDefault();
    },
    { passive: false }
  );

  boardEl.addEventListener(
    "touchend",
    function (event) {
      if (!touchStart) return;

      var touch = event.changedTouches[0];
      var dx = touch.clientX - touchStart.x;
      var dy = touch.clientY - touchStart.y;
      var distance = Math.max(Math.abs(dx), Math.abs(dy));
      touchStart = null;

      if (distance < 24 || overlayMode) return;

      if (Math.abs(dx) > Math.abs(dy)) {
        performMove(dx > 0 ? "right" : "left");
      } else {
        performMove(dy > 0 ? "down" : "up");
      }
    },
    { passive: true }
  );

  boardEl.addEventListener("touchcancel", function () {
    touchStart = null;
  });

  newGameBtn.addEventListener("click", newGame);
  overlayPrimary.addEventListener("click", primaryAction);
  overlaySecondary.addEventListener("click", secondaryAction);
  window.addEventListener("focus", syncBestFromStorage);

  createGridCells();
  renderScore();
  newGame();

  // Small, opt-in hook used by the automated browser smoke test.
  if (new URLSearchParams(window.location.search).get("test") === "1") {
    window.__game2048 = {
      snapshot: function () {
        return {
          values: engine.values(grid),
          score: score,
          best: best,
          bestStored: readBest(),
          hasWon: hasWon,
          overlayMode: overlayMode,
          busy: busy,
          paused: paused
        };
      },
      load: function (values, options) {
        var opts = options || {};

        window.clearTimeout(moveTimer);
        window.clearTimeout(overlayTimer);
        moveTimer = 0;
        overlayTimer = 0;
        hideOverlay();

        paused = false;
        busy = false;
        queuedDirection = null;
        touchStart = null;

        engine.resetIds();
        grid = engine.createGrid();
        tilesEl.replaceChildren();

        values.forEach(function (row, r) {
          row.forEach(function (value, c) {
            if (!value) return;
            var tile = engine.makeTile(value, r, c);
            grid[r][c] = tile;
            createTileElement(tile, { isNew: false });
          });
        });

        score = Number.isFinite(opts.score) ? opts.score : 0;
        if (Number.isFinite(opts.best)) {
          best = opts.best;
          saveBest();
        }
        hasWon = Boolean(opts.hasWon);
        wonBadge.hidden = !hasWon;

        renderScore();
        liveEl.textContent = "测试局面已载入";
      }
    };
  }
})();
