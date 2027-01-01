# 来源与授权（Provenance & Licensing）

本件对「素材、代码、成品来源可追溯，授权覆盖 AI 训练与评测并允许改写加工」与「不含真实生产数据/凭证/隐私/无权第三方内容；开源或购买素材附来源与许可证」的要求逐条作答。

## 1. 代码 — 原创，MIT

全部源码（`src/`、`tools/`、`tests/`、`replay.html`、`index.html`）为本件作者原创，采用 **MIT** 许可（见仓库根 `LICENSE`）。无复制自第三方的代码片段。所用运行时仅为 **Node.js 标准库**（离线测试/工具）与浏览器原生 API（Canvas 2D、WebAudio、ES Modules）——皆是平台内置，不引入第三方库。

## 2. 素材 — 全部程序化生成，self-generated

`assets/` 下的每一个文件都由本仓库的 `tools/make_assets.mjs` **用代码绘制**（原创矢量：分层天光渐变、体积光、玻璃高光、等距礁盘、微光/灯塔精灵）。不存在任何下载、抓取或复制的第三方图片、字体、音效、模型。

- **许可**：`self-generated`（作者自产）。
- **声音**：全部由 `src/audio/kit.js` 用 WebAudio **实时合成**（加性/减法合成 + ADSR 包络 + 反馈延迟混响），无第三方音频文件。
- **清单**：`assets/MANIFEST_MEDIA.json` 的 `assets[]` 逐条列 `path / kind / provider / prompt_summary / license`。

> 设计说明：为了保证全仓库 100% 离线确定性复现、零外部依赖且版权边界完全清晰，本项目全部视觉素材与声音均在仓库内程序化原创生成，不依赖外部在线资源或第三方素材包。

## 3. 数据 — 确定性机器人产生，无真人数据/隐私/凭证

`dataset/` 的所有轨迹由确定性机器人策略（`src/sim/bot.js`）在**真实构建**上运行产生：

- **不含真人数据**：`mira/juno/noah/regress` 均为策略化虚拟画像，非真实用户。
- **不含个人隐私**：无姓名、账号、设备标识、IP、位置等；场景为程序化棋盘。
- **不含有效凭证**：无任何 token/key/密钥。
- **不含真实生产数据 / 无权第三方内容**：关卡与素材皆自产。
- 全部可追溯：每条轨迹携带 `build.version + contentHash + scene.fingerprint`，可唯一定位到产生它的构建与场景。

**数据许可**：本件著作权人授权 `dataset/`（轨迹、评审、视频）用于 **AI 模型训练与评测**，并**允许改写与再加工**。该授权声明即本文件的效力条款，可随交付一并引用。

## 4. 可复现性（来源可追溯的技术保证）

- 关卡：`node tools/generate_levels.mjs`（seed=7601）逐字节复现。
- 轨迹：`node tools/build_dataset.mjs` 逐字节复现。
- 评审：`node tools/build_reviews.mjs` 逐字节复现。
- 校验：`node tools/validate_dataset.mjs` 打印全部计数与对齐结论。

任何人可从零重跑以上命令，得到与本仓库完全一致的产物——这就是「来源可追溯」的机器证明。

## 5. 参考与借鉴（非代码/素材复制）

视觉与手感方向参考了现代精品独立游戏（如 Monument Valley、Alto's Odyssey 等的**审美取向**：柔光、玻璃拟态、圆润倒角），但**未复制**任何具体的美术、关卡、角色、音乐或代码。玩法为原创的「单光束穿过多微光的反射路由」机制。
