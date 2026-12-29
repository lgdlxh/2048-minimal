"use strict";

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(__dirname, "..");
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9347;
const PROFILE = path.join(__dirname, ".edge-profile");
const PREVIEW = path.join(PROJECT, "preview");
const URL = pathToFileURL(path.join(PROJECT, "index.html")).href + "?test=1";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PREVIEW, { recursive: true });

const child = spawn(
  EDGE,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--hide-scrollbars",
    "--window-size=900,900",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "about:blank"
  ],
  { stdio: "ignore" }
);

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();

    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
        else pending.resolve(message.result);
        return;
      }

      const handlers = this.listeners.get(message.method);
      if (handlers) {
        for (const handler of handlers) handler(message.params, message.sessionId);
      }
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(
        JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })
      );
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 15000);
    });
  }
}

async function waitFor(fn, timeout = 6000, label = "condition") {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      /* keep polling */
    }
    await sleep(80);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

let browserWs = null;
for (let attempt = 0; attempt < 80; attempt += 1) {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    const info = await response.json();
    if (info.webSocketDebuggerUrl) {
      browserWs = info.webSocketDebuggerUrl;
      break;
    }
  } catch (error) {
    /* Edge is still starting */
  }
  await sleep(250);
}

if (!browserWs) {
  child.kill();
  throw new Error("Edge DevTools endpoint did not start");
}

const socket = new WebSocket(browserWs);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

const cdp = new CDP(socket);
const exceptions = [];
const consoleErrors = [];
const logErrors = [];

cdp.on("Runtime.exceptionThrown", (params) => {
  exceptions.push(params.exceptionDetails.text || "Runtime exception");
});
cdp.on("Runtime.consoleAPICalled", (params) => {
  if (params.type === "error") {
    consoleErrors.push(
      params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ")
    );
  }
});
cdp.on("Log.entryAdded", (params) => {
  if (params.entry.level === "error") logErrors.push(params.entry.text);
});

let sessionId;
let testsRun = 0;

function pass(label) {
  testsRun += 1;
  console.log(`ok ${testsRun} - ${label}`);
}

try {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const attached = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  sessionId = attached.sessionId;

  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Log.enable", {}, sessionId);
  await cdp.send("Page.bringToFront", {}, sessionId);
  await cdp.send(
    "Emulation.setDeviceMetricsOverride",
    { width: 900, height: 900, deviceScaleFactor: 1, mobile: false },
    sessionId
  );

  async function evaluate(expression) {
    const { result, exceptionDetails } = await cdp.send(
      "Runtime.evaluate",
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true
      },
      sessionId
    );
    if (exceptionDetails) {
      throw new Error(
        exceptionDetails.exception?.description || exceptionDetails.text || "Evaluation failed"
      );
    }
    return result.value;
  }

  async function snapshot() {
    return evaluate("window.__game2048.snapshot()");
  }

  async function loadBoard(values, options = {}) {
    await evaluate(
      `window.__game2048.load(${JSON.stringify(values)}, ${JSON.stringify(options)})`
    );
    await sleep(80);
  }

  async function press(key, keyCode) {
    await cdp.send(
      "Input.dispatchKeyEvent",
      {
        type: "keyDown",
        key,
        code: key,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode
      },
      sessionId
    );
    await cdp.send(
      "Input.dispatchKeyEvent",
      {
        type: "keyUp",
        key,
        code: key,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode
      },
      sessionId
    );
  }

  async function screenshot(name) {
    const { data } = await cdp.send(
      "Page.captureScreenshot",
      { format: "png", fromSurface: true, captureBeyondViewport: false },
      sessionId
    );
    const output = path.join(PREVIEW, name);
    fs.writeFileSync(output, Buffer.from(data, "base64"));
    return output;
  }

  await cdp.send("Page.navigate", { url: URL }, sessionId);
  await waitFor(
    () => evaluate("Boolean(window.__game2048)"),
    8000,
    "the game to boot"
  );
  await sleep(600);

  let state = await snapshot();
  assert.equal(state.score, 0, "initial score is 0");
  assert.equal(state.overlayMode, null, "no overlay on a fresh game");
  const initialTiles = state.values.flat().filter(Boolean).length;
  assert.equal(initialTiles, 2, "a new game starts with two tiles");
  pass("page boots with a fresh two-tile game");

  const layout = await evaluate(`(() => {
    const board = document.querySelector(".board").getBoundingClientRect();
    const cells = [...document.querySelectorAll(".cell")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const tiles = [...document.querySelectorAll(".tile")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, text: el.textContent };
    });
    const inner = document.querySelector(".tile__inner");
    const style = getComputedStyle(document.querySelector(".tile"));
    const innerStyle = getComputedStyle(inner);
    return {
      board: { w: board.width, h: board.height },
      cells,
      tiles,
      transition: style.transitionDuration,
      animation: innerStyle.animationName,
      viewportWidth: innerWidth,
      scrollWidth: document.documentElement.scrollWidth
    };
  })()`);

  assert.ok(
    Math.abs(layout.board.w - layout.board.h) < 1.1,
    `board should be square (${layout.board.w} × ${layout.board.h})`
  );
  assert.ok(layout.tiles.length >= 2, "tiles are rendered");
  for (const tile of layout.tiles) {
    const cell = layout.cells.find(
      (candidate) =>
        Math.abs(candidate.x - tile.x) < 1.5 &&
        Math.abs(candidate.y - tile.y) < 1.5
    );
    assert.ok(cell, `tile ${tile.text} aligns with a grid cell`);
    assert.ok(
      Math.abs(cell.w - tile.w) < 1.5 && Math.abs(cell.h - tile.h) < 1.5,
      `tile ${tile.text} matches the cell size`
    );
  }
  assert.ok(
    parseFloat(layout.transition) > 0,
    `tiles have a slide transition (${layout.transition})`
  );
  assert.ok(
    layout.scrollWidth <= layout.viewportWidth + 1,
    "desktop page has no horizontal overflow"
  );
  pass("board grid, tile geometry and slide transition are aligned");

  await screenshot("browser-initial.png");
  pass("initial screenshot captured");

  await loadBoard(
    [
      [0, 0, 0, 8],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    { score: 0, best: 0, hasWon: true }
  );
  const slideStart = await evaluate(`(() => {
    const tile = document.querySelector('.tile[data-value="8"]').getBoundingClientRect();
    const target = document.querySelectorAll(".cell")[0].getBoundingClientRect();
    return { x: tile.x, targetX: target.x };
  })()`);
  await press("ArrowLeft", 37);
  await sleep(30);
  const slideMid = await evaluate(
    `document.querySelector('.tile[data-value="8"]').getBoundingClientRect().x`
  );
  assert.ok(
    slideMid < slideStart.x - 1,
    "the tile starts sliding immediately after a key press"
  );
  assert.ok(
    slideMid > slideStart.targetX + 1,
    "the tile is between its old and new cells mid-transition"
  );
  await sleep(380);
  pass("tile movement is animated rather than snapped");

  await evaluate("Math.random = () => 0");
  await loadBoard(
    [
      [2, 2, 4, 4],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    { score: 0, best: 0, hasWon: false }
  );
  await press("ArrowLeft", 37);
  await sleep(380);
  state = await snapshot();
  assert.deepEqual(
    state.values[0],
    [4, 8, 2, 0],
    "left move merges pairs once and spawns one tile"
  );
  assert.equal(state.score, 12, "merge score is correct");
  assert.equal(state.best, 12, "best score follows the current score");
  assert.equal(state.bestStored, 12, "best score is persisted");
  pass("keyboard move, merge, score and high-score persistence work");

  await loadBoard(
    [
      [65536, 65536, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    { score: 0, best: 0, hasWon: true }
  );
  await press("ArrowLeft", 37);
  await sleep(380);
  state = await snapshot();
  assert.ok(
    state.values.flat().includes(131072),
    "values above 2048 keep merging"
  );
  assert.equal(state.score, 131072, "score is not capped");
  assert.equal(state.overlayMode, null, "large values do not force an overlay");
  pass("no score or tile-value cap");

  await loadBoard(
    [
      [131072, 65536, 32768, 16384],
      [8192, 4096, 2048, 1024],
      [512, 256, 128, 64],
      [32, 16, 8, 4]
    ],
    { score: 999999, best: 999999, hasWon: true }
  );
  const largeTiles = await evaluate(`[...document.querySelectorAll(".tile__inner")].map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    return {
      text: el.textContent,
      textWidth: text.width,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      fontSize: getComputedStyle(el).fontSize
    };
  })`);
  assert.equal(largeTiles.length, 16, "a full large-value board renders every tile");
  for (const tile of largeTiles) {
    assert.ok(
      tile.textWidth <= tile.clientWidth,
      `tile ${tile.text} does not overflow its box`
    );
    assert.ok(
      tile.scrollWidth <= tile.clientWidth + 1,
      `tile ${tile.text} does not create a scroll overflow`
    );
  }
  assert.equal(
    await evaluate(
      `document.querySelector('.tile[data-value="2048"]').hasAttribute("data-tier")`
    ),
    false,
    "2048 keeps its celebratory tile style"
  );
  assert.equal(
    await evaluate(
      `document.querySelector('.tile[data-value="65536"]').dataset.tier`
    ),
    "max",
    "tiles above 2048 use the high-value style"
  );
  await screenshot("browser-large-values.png");
  pass("large tile values render without overflow");

  await loadBoard(
    [
      [1024, 1024, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0]
    ],
    { score: 0, best: 0, hasWon: false }
  );
  await press("ArrowLeft", 37);
  await sleep(700);
  state = await snapshot();
  assert.equal(state.score, 2048, "merging two 1024s scores 2048");
  assert.equal(state.overlayMode, "win", "reaching 2048 opens the success dialog");
  const winCopy = await evaluate(`({
    title: document.getElementById("overlay-title").textContent,
    eyebrow: document.getElementById("overlay-eyebrow").textContent,
    primary: document.getElementById("overlay-primary").textContent,
    secondary: document.getElementById("overlay-secondary").textContent,
    secondaryHidden: document.getElementById("overlay-secondary").hidden,
    badgeVisible: !document.getElementById("won-badge").hidden
  })`);
  assert.equal(winCopy.title, "2048");
  assert.equal(winCopy.eyebrow, "目标达成");
  assert.equal(winCopy.primary, "继续游戏");
  assert.equal(winCopy.secondary, "重新开始");
  assert.equal(winCopy.secondaryHidden, false);
  assert.equal(winCopy.badgeVisible, true, "the success badge stays visible");
  await screenshot("browser-win.png");
  pass("success dialog appears at 2048 with a continue button");

  await press("Enter", 13);
  await sleep(450);
  state = await snapshot();
  assert.equal(state.overlayMode, null, "continue closes the success dialog");
  assert.equal(state.paused, false, "game is playable after continuing");
  assert.equal(state.hasWon, true, "success is remembered for this run");

  await press("ArrowRight", 39);
  await sleep(380);
  state = await snapshot();
  assert.equal(state.overlayMode, null, "no second success dialog after continuing");
  assert.ok(
    state.values.flat().includes(2048),
    "the 2048 tile is still on the board after continuing"
  );
  pass("game continues normally after success");

  await loadBoard(
    [
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [0, 4, 2, 4]
    ],
    { score: 100, best: 100, hasWon: false }
  );
  await press("ArrowLeft", 37);
  await sleep(700);
  state = await snapshot();
  assert.equal(state.overlayMode, "over", "a locked board ends the game");
  const overCopy = await evaluate(`({
    title: document.getElementById("overlay-title").textContent,
    primary: document.getElementById("overlay-primary").textContent,
    text: document.getElementById("overlay-text").textContent
  })`);
  assert.equal(overCopy.title, "无法移动");
  assert.equal(overCopy.primary, "再来一局");
  assert.match(overCopy.text, /最高 100/);
  await screenshot("browser-over.png");
  pass("game-over dialog appears when no moves remain");

  await evaluate('document.getElementById("overlay-primary").click()');
  await sleep(450);
  state = await snapshot();
  assert.equal(state.overlayMode, null, "restart closes the game-over dialog");
  assert.equal(state.score, 0, "restart resets the score");
  assert.equal(
    state.values.flat().filter(Boolean).length,
    2,
    "restart creates a new two-tile board"
  );
  assert.equal(state.best, 100, "restart keeps the high score");
  pass("restart resets the run but keeps the high score");

  await cdp.send("Page.reload", { ignoreCache: true }, sessionId);
  await waitFor(
    () => evaluate("Boolean(window.__game2048)"),
    8000,
    "the reloaded game to boot"
  );
  await sleep(500);
  state = await snapshot();
  assert.equal(state.best, 100, "high score survives a reload");
  assert.equal(state.bestStored, 100, "localStorage high score survives a reload");
  assert.equal(
    await evaluate('document.getElementById("best").textContent'),
    "100",
    "high score is rendered after reload"
  );
  pass("high score persists across reloads");

  await cdp.send(
    "Emulation.setDeviceMetricsOverride",
    { width: 390, height: 844, deviceScaleFactor: 1, mobile: true },
    sessionId
  );
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 }, sessionId);
  await sleep(400);

  const mobileLayout = await evaluate(`(() => {
    const board = document.querySelector(".board").getBoundingClientRect();
    return {
      board: { w: board.width, h: board.height, x: board.x },
      viewportWidth: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      touchHint: getComputedStyle(document.querySelector(".hint__touch")).display,
      keyHint: getComputedStyle(document.querySelector(".hint__keys")).display
    };
  })()`);
  assert.ok(
    Math.abs(mobileLayout.board.w - mobileLayout.board.h) < 1.1,
    "mobile board is square"
  );
  assert.ok(
    mobileLayout.scrollWidth <= mobileLayout.viewportWidth + 1,
    "mobile page has no horizontal overflow"
  );
  assert.ok(mobileLayout.board.w <= 390, "mobile board fits the viewport");
  assert.ok(
    mobileLayout.touchHint !== "none",
    "touch hint is shown on touch devices"
  );
  assert.equal(mobileLayout.keyHint, "none", "keyboard hint is hidden on touch devices");
  await screenshot("browser-mobile.png");
  pass("responsive mobile layout fits without overflow");

  await loadBoard(
    [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [2, 2, 0, 0]
    ],
    { score: 0, best: 100, hasWon: true }
  );
  const box = await evaluate(`(() => {
    const r = document.querySelector(".board").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await cdp.send(
    "Input.dispatchTouchEvent",
    {
      type: "touchStart",
      touchPoints: [{ x: box.x, y: box.y, radiusX: 4, radiusY: 4, force: 1 }]
    },
    sessionId
  );
  await cdp.send(
    "Input.dispatchTouchEvent",
    {
      type: "touchMove",
      touchPoints: [{ x: box.x - 90, y: box.y, radiusX: 4, radiusY: 4, force: 1 }]
    },
    sessionId
  );
  await cdp.send(
    "Input.dispatchTouchEvent",
    { type: "touchEnd", touchPoints: [] },
    sessionId
  );
  await sleep(380);
  state = await snapshot();
  assert.equal(state.score, 4, "left swipe merges the pair");
  assert.ok(
    state.values[3].includes(4),
    "swipe moved the merged tile to the left edge"
  );
  pass("touch swipe input works");

  assert.deepEqual(exceptions, [], "no uncaught runtime exceptions");
  assert.deepEqual(consoleErrors, [], "no console errors");
  assert.deepEqual(logErrors, [], "no browser log errors");

  console.log(`\n${testsRun} browser checks passed.`);
} finally {
  try {
    await cdp.send("Browser.close");
  } catch (error) {
    /* Browser may already be closing. */
  }
  socket.close();
  child.kill();
  await sleep(500);
  fs.rmSync(PROFILE, { recursive: true, force: true });
}
