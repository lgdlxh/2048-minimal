# 2048 · 极简版

[English](README.md) · **简体中文**

一个无需安装、无需联网的 2048 小游戏。直接双击 `index.html` 即可游玩，也可以在线试玩：**<https://lgdlxh.github.io/2048-minimal/>**

![demo](https://img.shields.io/badge/demo-GitHub%20Pages-2f6f4e) ![javascript](https://img.shields.io/badge/JavaScript-vanilla-f7df1e) [![engine tests](https://github.com/lgdlxh/2048-minimal/actions/workflows/test.yml/badge.svg)](https://github.com/lgdlxh/2048-minimal/actions/workflows/test.yml)

## 预览

![初始界面](preview/browser-initial.png)

![达成 2048](preview/browser-win.png)

## 特点

- **简约界面**：暖白纸感配色、克制的圆角与阴影，只保留游戏需要的信息。
- **动作流畅**：方块滑动、合并、新方块出现都有独立动画；连续按键会缓冲下一步操作。
- **记录最高分**：最高分写入浏览器 `localStorage`，下次打开仍然保留。
- **2048 即成功**：首次合成 2048 时弹出成功提示，可以选择继续游戏，挑战更高数字。
- **没有分数上限**：分数、方块数值都会继续增长，不设封顶。
- **多端操作**：方向键 / WASD、手机滑动都可以；支持 `R` 快速开新局、`Enter` 确认弹窗。
- **响应式**：桌面和手机浏览器均可使用。

## 运行

最简单的方式：双击 `index.html`（Windows 也可用 `启动2048.bat`）。

如果希望通过本地服务器运行（最高分在固定的 localhost 域下保存）：

```bash
cd 2048-minimal
python -m http.server 8000
# 打开 http://localhost:8000
```

## 文件

- `index.html` — 页面结构
- `styles.css` — 视觉与动画
- `engine.js` — 纯游戏逻辑（移动、合并、生成、结束判断）
- `app.js` — 界面渲染、输入、动画调度、最高分存储
- `tests/engine.test.js` — 游戏引擎单元测试
- `tests/browser-smoke.mjs` — 可选的浏览器冒烟测试（本机 Edge 无头模式，生成 `preview/` 截图）

## 测试

```bash
node tests/engine.test.js
```

预期输出 `11/11 engine tests passed.`

## License

[MIT](LICENSE) © 2026 Xuhan Li