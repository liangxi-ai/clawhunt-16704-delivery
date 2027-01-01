# dataset/ — 游玩轨迹数据集

本目录是「商业化上线项目 · 游玩轨迹」交付物主体。一次**会话（session）**对应一名玩家在一个**场景（scene）**上的一次完整游玩，以同一个 **tick 时钟**记录三要素：

| 轴 | 字段 | 含义 |
|----|------|------|
| **画面 screen** | `frames[]` | 每帧的完整渲染状态 `frames[i].state`——即 `Engine.snapshot()` 的对象，足以逐像素重现该 tick 的屏幕 |
| **操作 input** | `decisions[]` + `events[]` | 玩家的每一次 `rotate`（在哪个 tick、翻了哪枚棱镜）；`events` 同时含光束逐步推进事件 |
| **结果 result** | `result` | 结局、转数、星级、用时、得分，均由最后一帧状态派生 |

三者以整数 tick 严格对齐（默认 **30 tps**）。`tests/capture.test.mjs` 与 `tools/validate_dataset.mjs` 会**仅凭场景 + 操作**重建引擎，逐帧断言 `frames[i]` 一致，并断言最终状态等于 `result`——这是「三要素可对齐」的机器证明。

## 目录

```
manifest.json            总清单：构建信息、场景表、按玩家统计、全部会话索引
sessions/<id>.json       单次会话轨迹（格式见下）
reviews/index.json       评审索引（每条定位到 版本+场景+tick+帧）
reviews/<id>.json        单条评审（含复现步骤与建议）
videos/index.json        视频索引（可选生成；需远程 Chromium + ffmpeg）
videos/<id>.mp4          由同一渲染器逐帧渲染的真实 H.264 视频（schema: tidewisp.videos/1）
```

## 轨迹格式 `tidewisp.trajectory/1`

```jsonc
{
  "schema": "tidewisp.trajectory/1",
  "session": { "id": "mira-TW-007", "scene": "TW-007", "build": "1.0.0",
               "player": "mira", "mode": "human-like", "seed": 41234 },
  "build":   { "version": "1.0.0", "channel": "release", "builtAt": "...",
               "engine": "tidewisp-engine-1", "contentHash": "1a2b3c4d" },
  "scene":   { "levelId": "TW-007", "levelName": "Reef II-3", "chapter": 2,
               "difficulty": 26, "par": 6,
               "board": ["E.wD.....#.", "..."],        // 字符网格（见「瓦片」）
               "start": [0,0,0,0,0,1],                  // 起始朝向，按编译后槽位（阅读）顺序
               "solution": [1,1,0,0,1,0],               // 唯一解朝向向量
               "fingerprint": "9f3c2a10" },
  "clock":   { "tps": 30, "ticks": 328, "startedAtMs": 0, "frameEvery": 2 },
  "frames":  [ { "t": 0, "state": { /* 见「快照」 */ },
                 "lit": 0, "score": 0, "combo": 0, "status": "playing" }, ... ],
  "events":  [ { "t": 0, "type": "rotate", "slot": 0, ... },
               { "t": 1, "type": "beam-step", "r": 2, "c": 1, "dir": "east", "kind": "travel" }, ... ],
  "decisions": [ { "t": 0, "slot": 0, "via": "policy" }, ... ],
  "result":  { "outcome": "win", "rotations": 6, "par": 6, "elapsedMs": 2200,
               "stars": 3, "finalScore": 600, "lit": 3, "wisps": 3 }
}
```

### 瓦片 `board`
| 字符 | 含义 |
|------|------|
| `.` | 开阔水面（光束通过） |
| `#` | 潮汐岩（光束被吸收） |
| `S` | 灯塔源（恰一个；光束每 tick 向东离开） |
| `w` | 微光（目标；光束穿过即点亮） |
| `A`–`Z` | 可旋转棱镜槽位（阅读顺序编号，不含 `S`） |

### 快照 `frames[i].state` — `tidewisp.state/1`
包含：`t, levelId, levelName, chapter, w, h, tiles[], mirrors[{letter,r,c,orient,glyph}],
wisps[{r,c,lit}], beam[{r,c}]（本 tick 已绘制到的光束折线）, beamSettled, beamEnd, litCount,
wispCount, allLit, turns, par, combo, score, shake, status, stars`。该对象只依赖引擎状态，序列化后即可独立重放/训练。

## 评审格式 `tidewisp.review/1`

```jsonc
{
  "schema": "tidewisp.review/1",
  "id": "RV-004",
  "kind": "balance | retention | ux | spec | visual | a11y",
  "severity": "critical | major | minor | nit",
  "title": "初次玩家在 Reef II-3 超预算 7 倍",
  "scene": { "levelId": "TW-007", "levelName": "Reef II-3", "chapter": 2, "fingerprint": "9f3c2a10" },
  "build": { "version": "1.0.0", "contentHash": "1a2b3c4d" },
  "linkedSession": "juno-TW-007",
  "evidence": { "tick": 126, "frame": 63 },   // 在该会话中可定位的 tick 与帧号
  "observed": "...", "repro": ["..."], "recommendation": "...", "tags": ["..."]
}
```

**定位三元组**：`build.version` + `scene.levelId`（+ `fingerprint`）+ `evidence.tick/frame`。`evidence.tick` 落在 `[0, clock.ticks]`，`evidence.frame` 落在 `[0, frames.length)`——由 `tests/reviews.test.mjs` 与 `tools/validate_dataset.mjs` 校验。

## 视频格式 `tidewisp.videos/1`
`videos/index.json` 列每条视频的 `id, scene, chapter, player, outcome, file, frames, aligned, width, height, fps`。`aligned=true` 表示回放自检（重建态 == 录制结果）通过；帧由**同一 canvas 渲染器**在远程无头 Chromium 中按该会话的 `frames[]` 逐帧渲染后编码为 H.264。

## 玩家（personas）
| id | 画像 | 策略 |
|----|------|------|
| `mira` | 老练玩家 | 最小旋转求解 + 12% 失误 |
| `juno` | 首次玩家 | 半随机探索（会大幅超预算） |
| `noah` | 易放弃玩家 | 旋转预算 = par+2，超出即退出（产生 abandon） |
| `regress` | 回归机器人 | 全最优，用于回归测试基线 |

## 复现
```bash
node tools/generate_levels.mjs     # 关卡（确定性 seed 7601）
node tools/build_dataset.mjs       # 轨迹
node tools/build_reviews.mjs       # 评审
node tools/validate_dataset.mjs    # 校验
```
