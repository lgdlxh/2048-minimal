# 2048 · Minimal Edition

A minimal 2048 game that requires no installation and no network. Open `index.html` directly to play, or try it online: **<https://lgdlxh.github.io/2048-minimal/>**

![demo](https://img.shields.io/badge/demo-GitHub%20Pages-2f6f4e) ![javascript](https://img.shields.io/badge/JavaScript-vanilla-f7df1e) [![engine tests](https://github.com/lgdlxh/2048-minimal/actions/workflows/test.yml/badge.svg)](https://github.com/lgdlxh/2048-minimal/actions/workflows/test.yml)

[**English**](README.md) · [简体中文](README.zh-CN.md)

## Preview

![Initial screen](preview/browser-initial.png)

![Reaching 2048](preview/browser-win.png)

## Features

- **Minimal interface:** warm paper-like palette, restrained radii and shadows; only the information the game needs.
- **Smooth motion:** separate animations for tile slides, merges, and spawns; rapid key presses buffer the next move.
- **Best score persistence:** the best score is saved in browser `localStorage` and survives reloads.
- **2048 is a win, not the end:** reaching 2048 shows a success dialog; you can keep going for higher tiles.
- **No score ceiling:** score and tile values keep growing without an upper limit.
- **Multi-device controls:** arrow keys / WASD and touch swipes; `R` starts a new game, `Enter` confirms dialogs.
- **Responsive:** works on desktop and mobile browsers.

## Run

Simplest: double-click `index.html` (on Windows, `启动2048.bat` also works).

To run via a local server (best score persists under a fixed localhost origin):

```bash
cd 2048-minimal
python -m http.server 8000
# open http://localhost:8000
```

## Files

- `index.html` — page structure
- `styles.css` — visuals and animations
- `engine.js` — pure game logic (moves, merges, spawns, game-over detection)
- `app.js` — rendering, input, animation scheduling, best-score storage
- `tests/engine.test.js` — game-engine unit tests
- `tests/browser-smoke.mjs` — optional browser smoke test (local headless Edge; generates `preview/` screenshots)

## Tests

```bash
node tests/engine.test.js
```

Expected output: `11/11 engine tests passed.` The same command runs in GitHub Actions on pushes and pull requests (`.github/workflows/test.yml`).

## Design notes

- The engine is kept free of DOM code so moves and merges can be unit-tested with Node.
- Input is queued so fast play does not drop moves while an animation is running.
- No frameworks, no build step, no external requests: the game is a few static files.

## License

[MIT](LICENSE) © 2026 Xuhan Li