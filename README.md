# Tidewisp · 潮汐拾光

**商业化上线项目 · 游玩轨迹 (play-trajectory) 素材包 — 单件交付**

Tidewisp（潮汐拾光）是一款原创的**光路解谜**浏览器游戏：在潮汐礁盘上转动玻璃棱镜，把灯塔光束引过每一处「微光」。本仓库同时是**可运行的游戏工程**与一条**可复现的游玩轨迹生成管线**：

- **可运行工程**：源码 + 全部生成素材 + 版本化的关卡数据。
- **游玩轨迹**：画面 / 操作 / 结果三要素在同一个 tick 时钟上对齐的录制（逐帧 JSON + 真实 MP4 视频）。
- **试玩评审**：每条评价都定位到 **构建版本 + 场景 + tick + 帧**，附复现步骤与建议。

本件覆盖的平台需求里 `商业化上线项目` 这一子项。素材/代码来源可追溯、授权覆盖 AI 训练与评测（见文末「来源与授权」）。

---

## 快速开始

需要 **Node.js ≥ 18**（仅用标准库，**无需 `npm install`**）与任意现代浏览器。

```bash
# 1) 启动本地静态服务器（游戏需要经 http 打开，不能直接 file://）
node tools/serve.mjs
#   → http://127.0.0.1:8080/
#   可选：node tools/serve.mjs --port 9000

# 2) 浏览器打开 http://127.0.0.1:8080/ 即可游玩
```

**操作**：点击/触摸任意棱镜翻转它；或按数字键 `1`–`9` 翻转第 n 枚棱镜；`H` 提示，`R` 重开本关。HUD 右上角可静音。

---

## 验证（离线、仅标准库）

```bash
# 全部自动化测试
node tests/run_all.mjs

# 数据集完整性校验（轨迹自洽 / 评审可定位 / 视频存在）
node tools/validate_dataset.mjs
```

`node tests/run_all.mjs` 会跑：几何与光路、关卡编译器、求解器与机器人、引擎状态机、轨迹录制/回放对齐、数据集、评审、静态服务器——共 8 个测试文件。全部通过时打印 `ALL GREEN`。

---

## 项目结构

```
index.html                 可玩游戏的入口（含 HUD / 结算卡）
replay.html                轨迹回放器（逐帧驱动，供视频采集与人工核对）
src/
  sim/                     与 DOM 无关的确定性内核（游戏、采集、测试共用）
    rng.js                 mulberry32 PRNG + FNV-1a 内容指纹
    geometry.js            网格、棱镜反射、光束追踪 traceLevel
    levels.js              ASCII → 运行时关卡的编译器与校验
    solver.js              穷举求解 / 提示 / 唯一解验证
    engine.js              权威状态机：rotate / tick / 判胜 / 计分 / snapshot
    bot.js                 三种玩家策略（老练 / 首次 / 回归）
    capture.js             轨迹录制与回放（screen·input·result 对齐）
    campaign.js            教程 + 生成关卡的拼接与排序
  render/                  canvas 绘制（棋盘 + 特效层）
  audio/kit.js             WebAudio 合成乐器（马林巴 / 水铃 / 日钟）
  ui/                      HUD、图标、样式
  main.js                  可玩入口的装配
  replay.js                回放入口
data/levels.json           12 个经认证的唯一解关卡（含见证解）
assets/                    全部原创生成的 SVG 素材（见 assets/MANIFEST_MEDIA.json）
tools/                     生成器 / 采集 / 校验 / 服务器（见下）
dataset/                   ★ 游玩轨迹数据集（交付物主体，见 dataset/README.md）
tests/                     离线测试
docs/                      结构说明 / 来源授权 / 可供量
```

### `tools/` 一览

| 命令 | 作用 |
|------|------|
| `node tools/generate_levels.mjs` | 从路径首先生成关卡并**穷举验证唯一解**，写出 `data/levels.json`（确定性，seed=7601） |
| `node tools/build_dataset.mjs` | 用三种玩家策略跑完整战役，写出 `dataset/sessions/*.json` + `dataset/manifest.json` |
| `node tools/build_reviews.mjs` | 由真实轨迹派生 + 手写评审，写出 `dataset/reviews/*.json` |
| `node tools/capture_video.mjs` | 通过无头 Chromium 逐帧渲染轨迹为 **真实 MP4**（可选，需无头浏览器 CLI + `ffmpeg`） |
| `node tools/validate_dataset.mjs` | 一键校验整个交付（轨迹自洽、评审可定位、视频存在） |
| `node tools/make_assets.mjs` | 生成全部原创 SVG 素材（见「来源与授权」） |
| `node tools/serve.mjs` | 本地静态服务器；带 `/_frames` 帧接收端点（供视频采集） |

> 一键重建全部数据：`node tools/generate_levels.mjs && node tools/build_dataset.mjs && node tools/build_reviews.mjs`。三条命令均确定性，输出逐字节可复现。

---

## 交付结构（题目四项验收）

1. **结构与格式说明** → [`docs/STRUCTURE.md`](docs/STRUCTURE.md)、[`dataset/README.md`](dataset/README.md)
2. **工程可运行 / 轨迹三要素对齐 / 评审可定位** → 游戏可运行（`node tools/serve.mjs`）；轨迹对齐由 `tests/capture.test.mjs` 与 `tools/validate_dataset.mjs` 机器验证；评审定位到版本+场景+tick+帧，由 `tests/reviews.test.mjs` 校验
3. **可供量** → [`docs/SUPPLY.md`](docs/SUPPLY.md)
4. **来源与授权** → [`docs/PROVENANCE.md`](docs/PROVENANCE.md)、[`LICENSE`](LICENSE)、每条素材/数据的 license 字段

逐条验收标准与对应文件/测试的映射见 [`ACCEPTANCE.md`](ACCEPTANCE.md)。设计决策与取舍见 [`docs/DESIGN.md`](docs/DESIGN.md)。

---

## 来源与授权（摘要）

- **代码**：百分百原创，MIT（见 `LICENSE`）。
- **素材**：**全部由本项目脚本程序化生成**（`tools/make_assets.mjs` 绘制的原创 SVG：分层渐变、体积光、玻璃高光），无第三方素材，不复制任何搜索结果内容。许可：`self-generated`。清单见 `assets/MANIFEST_MEDIA.json`。
- **数据**：`dataset/` 由确定性机器人策略在真实构建上运行产生，**不含任何真人数据、个人隐私、有效凭证或真实生产数据**。
- **AI 训练与评测**：本项目著作权人授权将本仓库的代码、素材与 `dataset/` 用于 AI 模型训练与评测，并允许改写加工。

> 说明：本仓库全部视觉与音频素材均由仓库内确定性脚本（`tools/make_assets.mjs` 程序化矢量 SVG/Canvas 与 `src/audio/kit.js` 实时 WebAudio 合成）独立产出，保证 100% 离线复现与清晰的自产授权边界。
