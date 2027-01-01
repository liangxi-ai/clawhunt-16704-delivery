# 交付结构与格式说明

本件交付一套「商业化上线项目 · 游玩轨迹」材料。结构与格式如下。

## 一、交付物总览

| 交付层 | 位置 | 说明 |
|--------|------|------|
| **可运行游戏工程** | `index.html` + `src/` + `data/` + `assets/` | 原创光路解谜游戏，`node tools/serve.mjs` 即可运行 |
| **源码 / 版本历史** | `src/sim/`（确定性内核）、`data/levels.json`（关卡，含见证解与内容指纹） | 每个场景带 `fingerprint`，可追溯到具体构建 |
| **游玩轨迹（画面·操作·结果）** | `dataset/sessions/*.json` | 单次会话逐帧录制，三要素对齐同一 tick 时钟 |
| **游玩轨迹视频** | `dataset/videos/*.mp4` | 由同一渲染器逐帧渲染的真实视频（可选，需采集环境） |
| **试玩评审** | `dataset/reviews/*.json` | 玩家评价 / 问题 / Bug 复现，均关联版本与场景 |
| **总清单** | `dataset/manifest.json` | 构建信息、场景表、按玩家统计、全部会话索引 |

## 二、工程结构（便于训练/评测取用）

```
src/sim/  ← 与 DOM 无关的纯逻辑（游戏、采集、测试三重复用同一份）
  rng.js       确定性 PRNG + 内容指纹
  geometry.js  网格/反射/光束追踪（traceLevel）
  levels.js    ASCII→运行时关卡编译器（含校验、槽位阅读序）
  solver.js    穷举求解 / 提示 / 唯一解验证
  engine.js    权威状态机（rotate/tick/判胜/计分/snapshot）
  bot.js       游玩策略（老练/首次/易放弃/回归）
  capture.js   轨迹录制与回放（screen·input·result 对齐）
  campaign.js  教程 + 生成关卡拼接排序
src/render/   canvas 绘制（棋盘 + 特效）
src/audio/    WebAudio 合成器
src/ui/       HUD/图标/样式
```

**关键工程保证**：整个游戏逻辑不依赖 DOM，测试与采集直接 `import` 同一套 `src/sim/*`。因此「游戏里的行为」与「数据集里的记录」是同源产物，不存在两套实现漂移。

## 三、轨迹格式（三要素如何对齐）

一次会话 = 一个玩家 × 一个场景 × 一次游玩。三要素以**整数 tick**（30 tps）为唯一时间基：

- **画面**：`frames[i].state` 是该 tick 的完整 `Engine.snapshot()`，可独立重建屏幕。
- **操作**：`decisions[j]`（tick + 槽位）驱动引擎；`events[]` 记录每一次 `rotate` 与逐步 `beam-step`。
- **结果**：`result`（结局/转数/星级/用时/得分）由最后一帧派生。

**对齐证明**（机器可查）：`replayDecisions()` 只用 `scene` + `decisions` 重建引擎，逐帧断言 `frame.state` 一致、末帧等于 `result`。见 `tests/capture.test.mjs`、`tools/validate_dataset.mjs`。

完整字段规范见 [`dataset/README.md`](../dataset/README.md)。

## 四、评审如何定位到版本 + 场景

每条评审 `tidewisp.review/1` 携带定位三元组：

- `build.version` + `build.contentHash`（**版本**）
- `scene.levelId` + `scene.fingerprint`（**场景**）
- `evidence.tick` + `evidence.frame` + `linkedSession`（**可回看的会话内精确位置**）

对「问题 / Bug 复现」类评审，另有 `repro[]` 复现步骤与 `recommendation` 处置建议。`evidence.tick ∈ [0, clock.ticks]`、`evidence.frame ∈ [0, frames.length)` 由测试校验。

## 五、视频格式
`tidewisp.videos/1`：逐帧渲染的真实 H.264 MP4，`videos/index.json` 记录每条的 `frames/aligned/宽高/fps`。视频帧与 `sessions/*.json` 的 `frames[]` 一一对应（同一渲染器、同一 tps），因此「视频画面」可直接对回 JSON 轨迹的某一 tick。
