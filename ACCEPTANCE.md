# 验收标准逐条对照（Acceptance Criteria）

本文件逐条列出题目 `acceptance_criteria` 与附加的平台要求，并指明**具体由哪个文件实现、由哪个测试验证**。所有测试均离线运行、仅用 Node 标准库：

```bash
node tests/run_all.mjs            # 68 项测试，全绿
node tools/validate_dataset.mjs   # 193 项数据校验，全通过
```

---

## 题目验收标准（4 条）

### 1. 交付一套「商业化上线项目·游玩轨迹」材料并附结构/格式说明
**状态：已满足。**

- 材料：
  - `dataset/sessions/*.json` — 56 条游玩轨迹（画面·操作·结果对齐）
  - `dataset/reviews/*.json` — 13 条试玩评审（评价/问题/复现）
  - `dataset/videos/*.mp4` — 6 条真实渲染视频
  - `dataset/manifest.json` — 总清单
- 结构/格式说明：`docs/STRUCTURE.md`（结构）、`dataset/README.md`（轨迹/评审/视频字段规范 schema）
- 验证测试：`tests/dataset.test.mjs`（清单结构）、`tests/reviews.test.mjs`（评审结构）

### 2. 工程能运行 / 轨迹三要素可对齐 / 评审可定位到版本场景
**状态：已满足（三项均可机器验证）。**

| 子项 | 实现 | 验证 |
|------|------|------|
| 工程能运行 | `index.html` + `src/` + `node tools/serve.mjs` | 远程 Chromium 冒烟检查（无 console error / page error / 失败请求，主交互「点击棱镜→点亮微光→获胜」通过） |
| 轨迹三要素可对齐 | `src/sim/capture.js`（`recordSession` / `replayDecisions`） | `tests/capture.test.mjs`：仅凭 scene+decisions 重建引擎，逐帧断言画面一致、末帧等于结果；`tools/validate_dataset.mjs` 对全部 56 条复算 |
| 评审可定位到版本+场景 | `dataset/reviews/*.json` 的 `build.version + scene.levelId + evidence.tick/frame` | `tests/reviews.test.mjs` + `tools/validate_dataset.mjs`：断言 tick∈[0,ticks]、frame∈[0,frames.length) |

### 3. 写明可供量
**状态：已满足。** 见 `docs/SUPPLY.md`——已交付的确定数字（14 场景 / 56 轨迹 / 13 评审 / 6 视频 / 6 素材，均可由 `tools/validate_dataset.mjs` 复算）与可扩展追加（同管线的线性成本估计，已明确标注为「估计」而非实测）。

### 4. 附来源与授权说明
**状态：已满足。** 见 `docs/PROVENANCE.md`、`LICENSE`、`assets/MANIFEST_MEDIA.json`——代码 MIT 原创、素材全程序化 self-generated、数据由确定性机器人产生且授权 AI 训练与评测并允许改写加工、无真人数据/隐私/凭证/第三方无权内容。

---

## 平台要求逐条

| 要求 | 状态 | 落点 |
|------|------|------|
| 可运行游戏工程＝源码/素材/版本历史/设计草案 | ✅ | 源码 `src/`；素材 `assets/`（+ `tools/make_assets.mjs` 生成器）；版本化关卡 `data/levels.json`（含 `fingerprint`、`witness`、`_meta`）；**设计草案 `docs/DESIGN.md`**；版本历史 `git log` |
| 游玩轨迹＝画面·操作·结果按时间对齐的录制 | ✅ | 30 tps 单时钟；`frames[]`(画面)/`decisions[]+events[]`(操作)/`result`(结果)；`tests/capture.test.mjs` 机器证明对齐 |
| 试玩评审＝玩家评价/问题/Bug 复现，均关联版本与场景 | ✅ | `dataset/reviews/*.json`，每条含 `build/scene/evidence/linkedSession/repro/recommendation/tags` |
| 素材、代码、成品来源可追溯 | ✅ | 三条确定性生成命令（关卡/轨迹/评审）逐字节复现；轨迹携带 build+contentHash+scene.fingerprint |
| 授权覆盖 AI 模型训练与评测并允许改写加工 | ✅ | `LICENSE` 尾段 + `docs/PROVENANCE.md` §3 明文授权 |
| 不含真实生产数据/有效凭证/个人隐私/无权第三方内容 | ✅ | 全部机器人生成；无真人数据（`docs/PROVENANCE.md` §3） |
| 开源或购买素材须附来源与许可证 | ✅（无第三方素材） | 全部 self-generated；`assets/MANIFEST_MEDIA.json` 逐条 `license` 字段 |

---

## 测试清单（8 个文件，68 项）

| 文件 | 覆盖 | 项数 |
|------|------|------|
| `tests/geometry.test.mjs` | 反射定律、光束追踪、环路终止、确定性 | 11 |
| `tests/levels.test.mjs` | 关卡编译器、唯一解验证、见证解、排序、槽位上限 | 8 |
| `tests/solver.test.mjs` | 穷举求解、提示、机器人策略 | 10 |
| `tests/engine.test.mjs` | 状态机 rotate/tick/判胜/计分/星级/确定性 | 12 |
| `tests/capture.test.mjs` | **轨迹录制/回放对齐（三要素）**、全部 56 条自洽 | 8 |
| `tests/dataset.test.mjs` | 清单结构、会话文件、版本+场景定位 | 7 |
| `tests/reviews.test.mjs` | 评审定位三元组、证据落在会话内 | 5 |
| `tests/server.test.mjs` | 静态服务器、帧接收端点、路径穿越防护 | 7 |

---

## 诚实性说明（未能/打了折扣之处，如实列出）

1. **美术与音效为全程序化自产**：本仓库的 6 个核心素材由 `tools/make_assets.mjs` 程序化绘制为矢量 SVG 并结合 Canvas 分层渲染，音效由 `src/audio/kit.js` 经 WebAudio 实时合成；未包含外包手绘位图插画、真人配音或 3D 模型，优先保证 100% 离线确定性复现与无争议的自产版权边界。
2. **视频为「逐帧渲染的真实录像」，非实时屏幕录制**：视频由同一 canvas 渲染器按录制轨迹逐帧渲染再编码，`aligned=true` 表示回放自检通过。它精确对应 `frames[]` 的每个 tick，但**不是**真人实时操作的重放录屏（本环境无真人）。这一点在 `dataset/README.md` 与视频 `index.json` 的 `note` 中写明。
3. **「可供量」的扩展上限为估计**：已交付的确定数字可复算；「可扩展到数百场景/千级轨迹」是基于管线性质的成本估计，非已生成实测，已在 `docs/SUPPLY.md` 标注。
4. **美术规模**：6 个程序化 SVG 素材 + canvas 分层绘制，视觉风格统一且轻量自包含；`assets/MANIFEST_MEDIA.json` 已保留标准字段以便后续按需替换或扩展更高清位图资源。
