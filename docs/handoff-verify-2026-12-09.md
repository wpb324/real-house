# 复核交接单（国内版 → 其他 agent，2026-12-09）

项目目录：`F:\QoderProjects\house-decor-innovation-2026-11-23`（无 `.git`，改动靠手工备份）

## 1. 请你核什么

本轮国内版做了两件事：

1. **修掉三处样板堵门**（唯一的产品代码改动，只动 `src/data/roomSamples.ts`）：
   - `kitchen-u`：东门洞 `door('east', 1.5, 0.85)` → `door('east', 1.0, 0.85)`（北移让开东南角冰箱的门口保留区）
   - `living-l`：西墙双人沙发 `on(LL, 'west', 'sofa-2', -0.6)` → `on(LL, 'west', 'sofa-2', 0)`（南移让开西门洞）
   - `bath-m`：北墙马桶 `on([3.0, 2.2], 'north', 'toilet', -0.9)` → `-0.6`（东移出西门 0.45m 保留区）
2. **跑完 15 个浏览器验收套件**，并修了 3 个**验收脚本**的过期前提（没动产品代码）。

请按下面第 3 节复跑，然后回答第 5 节的四个问题。**重点不是"过了多少条"，而是你这边跑出来和我的记录是否一致。**

## 2. 边界（先看这个再动手）

- 不要改动或发布 https://home-preview-3d-wpbla4ul9h5.qoder.zone；不要复制或提交任何发布标识、密钥、凭据。
- 不要改 `scripts/check.ts` 放宽 10 MiB 素材预算（当前 148 个资源 / 9.96 MiB，只剩约 40 KiB）。
- 红线文件两版不得同时改：`src/store/useScene.ts`、`scripts/check.ts`、`README.md`、`src/lib/geometry.ts`。
- `README.md` 与 `src/data/roomSamples.ts` 本轮由国内版维护；你若发现文档有错，写进复核结论，别直接改。
- `src/three/RoomShell.tsx`、`src/three/textures.ts`、`src/three/primitives.tsx`、`src/data/materials.ts` 是写实 PBR 层的实现文件，改动前先说一声。
- 只做复核时，请不要顺手"修好"下面第 4 节那条已知过期项——它的处理方式要两队一起定。

## 3. 环境与命令

前提：Node 24、本机已装 Chrome。两个端口要说清楚：

- **开发服务**：项目 `vite.config.ts` 写死 5173，但国内版这台机器上 5173 被另一个无关项目占着，所以本项目跑在 **5199**。你那边如果 5173 是空的，直接 `npm run dev` 即可，不用下面的 shim。
- **CDP**：`.preview/cdp.mjs` 默认连 **9224** 的独立无头 Chrome（`CDP_PORT` 可覆盖）。这台机器当前状态：5199 = 200、9224 = Chrome/158.0.8127.108 在线。

启动（本项目当前用的方式）：

```bash
npx vite --port 5199 --strictPort
"C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --remote-debugging-port=9224 \
  --user-data-dir=.preview/chrome-headless --disable-backgrounding-occluded-windows --disable-renderer-backgrounding
```

跑单个套件：

```bash
export LOAD_TIMEOUT_MS=180000 WAIT_TIMEOUT_MS=120000   # 本机整页重载/贴图加载偏慢，只放宽等待，不改断言
# 若你的应用不在 5173，用 shim 改写脚本里的导航地址，脚本源码不动：
APP_URL=http://127.0.0.1:5199 node --import ./.preview/app-url-shim.mjs .preview/ui-check.mjs
# 你的应用在 5173 时直接：
node .preview/ui-check.mjs
```

一次跑完 15 个：`bash .preview/regression-20261209/run-all.sh`（脚本内已带环境变量，串行写 `<套件>.log` + `summary.txt`）。

自检（不含浏览器）：`npm run verify` = `tsc --noEmit` + SSR 构建 `scripts/check.ts` + 生产构建。

## 4. 我这边的结果（用来和你的输出对比）

逐条日志在 [.preview/regression-20261209/](../.preview/regression-20261209/summary.txt)，`summary.txt` 里"复跑"段落是改脚本后的最终值。

| 套件 | 结果 | 说明 |
| --- | --- | --- |
| ui-check | 67/67 | 明细见 `.preview/ui-results.json`（已复制一份到回归目录） |
| ui-snap | 19 | 拖动近墙吸附 |
| ui-align | 20 | 家具对齐吸附（脚本内 C、D 两段顺序本轮调整过） |
| ui-rooms | 18 | 多房间交互（贴东墙床位期望改为按 `bed-18` 进深现算） |
| ui-saves / ui-finishes / ui-dims / ui-clearance | 17 / 19 / 12 / 13 | 存档、墙地材质、尺寸标注、净宽可视化 |
| real-furniture / batch-b / batch-c / batch-e | 16 / 12 / 16 / 10 | 真实家具接入与批次收口 |
| pbr1-check | 10/10 | 层 1 墙地 PBR（原先 15s 等待在本机不够，现走 `WAIT_TIMEOUT_MS`） |
| ui-realmodels | 出统计 | 两居室 347 帧 / 1144 次调用 / 631632 三角形 |
| **pbr2-check** | **前 2 条过，之后超时** | 见下 |

`pbr2-check` 是**已知过期项，不是产品缺陷**，请这样理解：

- 它等 `wardrobe` 等家具身上出现 `white_oak_veneer|diffuse` 这类注入贴图；但层 3 之后 33 件家具有 31 件带 GLTF 模型（只剩 `counter`、`shower` 是程序几何），而既定规则就是"GLTF 家具保留原模型材质、不注入家具 PBR"，所以这些断言不可能再成立。
- 国内版已用探针确认 GLTF 家具换色仍生效：衣柜 `wood` 角色设 `#6f4f38` 后，`MAT_Wardrobe_Baked_wardrobe-3-door` 的 `color` 由 `#ffffff` 变为 `#6f4f38`（见 `src/three/FurnitureModel.tsx` 的 `LoadedModel` effect）。
- 想请你判断的是：这套层 2 断言应该改挂在 `counter` / `shower` 上、还是整体标注"由层 3 取代"。**先别动手改。**

## 5. 请回这四件事

1. **一致性**：15 个套件在你机器上的数字 vs 上表，列出差异项和你的失败原文。
2. **三处堵门**：跑一遍 `scripts/check.ts` 之外，用浏览器把这 3 间房走一遍（`kitchen-u` / `living-l` / `bath-m`），确认门洞黄条/红条消失、漫游能穿过去，并说明你走的路线。
3. **pbr2 的判断**：按第 4 节给结论（保留实景模型 → 层 2 家具注入路径只剩 2 件；或提出别的处理）。
4. **真人鼠标一处**：在浏览器里手动把一个贴墙家具**往外拖开**，看是否平滑跟随、松手不弹回。这一段本轮只有 CDP 合成事件覆盖，而 CDP 的 `mouseMoved` 会让浏览器隐式释放指针捕获（这是我们调整 `ui-align` 段落顺序的原因），所以真实指针路径需要人眼确认。

## 6. 证据文件

- 汇总与逐条日志：`.preview/regression-20261209/`（含 `summary.txt`、`ui-check-results.final.json`、`pbr1-results.final.json`、`pbr2-results.last.json`、`run-all.sh`）
- 拖动截图（对齐粉线 / 左边线对齐 / 墙吸附优先）：`.preview/align-during.png`、`.preview/align-min-during.png`、`.preview/align-wall-priority.png`
- 多房间截图：`.preview/rooms-align-during.png`、`.preview/rooms-bed-during.png`、`.preview/rooms-walk-living.png`
- 主验收明细：`.preview/ui-results.json`
- 文档口径：`README.md` §8「全量浏览器回归与堵门修复（2026-12-09，国内版）」与文末"建议下一步"

## 7. 仍开放（不用你验，只是别当成已完成）

层 3 最终美术由用户拍板、GPU 显存复测、三分钟演示彩排、P0 未勾选的统一美术风格与细分材质替换。所有帧率/耗时数字都是单机单轮记录，不是跨机器保证。
