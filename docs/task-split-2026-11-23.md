# 任务分工:国内版(主)+ 国际版(辅)

> 制定时间:2026-11-23。依据 [交接文档](handoff-domestic.md) 第 6 节剩余工作与 README 第 4 节改进清单。
> 原则:**国内版为主力,做 P2 创新点;国际版为辅助,做不冲突的快速见效项。** 按文件所有权分工,两版不得同时改同一个文件。
> 本副本仍不是 Git 仓库;手工备份在 `F:\QoderProjects\backup-house-decor-2026-11-23`(2026-11-23 17:37 建立,此后随每轮完成同步追加;不含 node_modules/.check/dist)。
>
> **状态(2026-11-23 晚间,已合并验收):国内版 P2 三个阶段完成;国际版任务 A/B 完成;最终 `npm run verify` 与 52 项浏览器验收由国内版在合并状态下复跑通过。** 详见各任务末尾的状态行与 README 第 8 节。

## 1. 文件所有权(同时只准一个客户端改)

| 文件 | 所有者 | 用途 |
| --- | --- | --- |
| `src/lib/geometry.ts` | 国内版 | 净宽几何算法;国际版确需新纯函数时先协商,或另建新文件 |
| `src/store/useScene.ts` | 国内版 | 摆放检查、拖动实时净宽状态 |
| `src/three/ModuleGroup.tsx` | 国内版 | 放置预览、净宽叠加层 |
| `src/three/FurnitureMesh.tsx` | 国内版 | 拖放检查与提示 |
| `src/App.tsx` | 国内版 | 提示条文案 |
| `scripts/check.ts` | 国内版 | 净宽几何自检(先写) |
| `README.md` | 国内版 | 最后汇总两版成果,国际版不直接改 |
| `src/three/Viewport.tsx` | 国际版 | 漫游与家具碰撞(改这里一处即可) |
| `.preview/ui-check.mjs` | 国际版 | 漫游碰撞的浏览器用例 |
| `docs/walk-collision-notes.md` | 国际版 | 碰撞规则与验收记录 |
| `docs/perf-notes.md` | 国际版 | 演示机性能记录 |
| `src/three/primitives.tsx`、`textures.ts`、`src/data/*` | 国际版(可选第三项) | 美术风格统一,暂缓 |

冲突红线:`useScene.ts`、`scripts/check.ts`、`README.md`、`geometry.ts`。任何一方要动对方文件,必须先等对方本轮结束并在分工文档里登记。

## 2. 国内版(主):P2 通道净宽可视化

唯一推荐深入的创新点。目标:基于家具占地与墙线计算局部净宽,拖动时实时提示拥挤/堵门,配正常、狭窄、堵门三组对照场景。

### 阶段 1:纯几何自检(先做,不碰 UI)

- 在 `src/lib/geometry.ts` 新增净宽函数:两家具间/家具与墙间最小通行净宽、门洞被堵判定、低于阈值(如 0.6m 单人通道)标记拥挤。
- 在 `scripts/check.ts` 增加用例:平行间距、斜向最近距离、贴墙、转角、门洞正堵/斜堵、多家具叠加、旋转后占地变化、阈值边界(0.59/0.60/0.61)。
- 验收:`npm run check` 全过;输出说明算法为二维矩形近似及其局限。

### 阶段 2:拖动实时提示

- `useScene.ts` 加拖动中净宽状态(仅计算,不拦截现有摆放规则);`ModuleGroup.tsx`/`FurnitureMesh.tsx` 画净宽标尺线或红黄着色;`App.tsx` 复用 4 秒提示条。
- 验收:拖动时提示随几何关系实时变化;拥挤显示黄色、堵门显示红色;松手后状态清除;现有 84 项摆放断言与 47 项浏览器验收不回归。

### 阶段 3:对照场景与文档

- 提供"正常/狭窄/堵门"三组预设(可放 `src/data/roomSamples.ts` 或模板链接),记录检测耗时(如 1000 次判定的毫秒数)。
- `README.md` 写清阈值、算法、局限;不宣称是建筑规范审查。
- 验收:`npm run verify` + 浏览器验收;三组场景截图存 `.preview/`。

**状态:完成(2026-11-23)。** 三阶段全部交付:净宽几何 42 项自检、13 项专项浏览器回归、11 项三组对照场景演示验收、浏览器 10000 次检测 32.4ms;三组演示链接与截图在 `.preview/`。过程中顺手修复 `geometry.ts` `gapArea` 配对顺序依赖与 `share.ts` `quarterOf` 负角度取整两个 bug,均有回归用例。详见 README「通道净宽可视化」与「通道净宽演示与浏览器验收」。

## 3. 国际版(辅):两项快速见效,顺序执行

### 任务 A:漫游与家具碰撞

- 只改 `src/three/Viewport.tsx` 的漫游移动约束(约 438-457 行):在现有"活动区 + 门洞"判断上,叠加家具二维占地(复用 `geometry.ts` 已导出的 `footprintOf`、`localToWorld`、`rectsOverlap`,不要改 `geometry.ts`;确需新辅助函数就建新文件 `src/lib/walkCollision.ts`)。
- 规则建议:把人视为半径约 0.3m 的圆;家具只挡不拽,斜撞可贴边滑;保持房间边界与门洞通行;装饰类(地毯)不挡。
- 验收:新增 `.preview/ui-check.mjs` 用例(撞沙发被挡、贴桌滑行、门洞仍可通过、地毯可踩);`npm run verify` 不回归。结果写入 `docs/walk-collision-notes.md`。

**状态:完成(2026-11-23),国内版已复核。** 只改 `Viewport.tsx`(`furnitureBlocker` 与漫游分支),未建新文件;规则与建议一致并补了"落点已在障碍内放行脱困"兜底。52 项浏览器验收(含 5 项新用例)国内版复跑通过,verify 无回归。规则与局限见 [walk-collision-notes.md](walk-collision-notes.md)。

### 任务 B:演示机性能记录

- 不改代码。用真实浏览器(或本机 Chrome)记录:冷加载到可交互时间、首帧到真实模型就绪时间、拖动/漫游帧率、内存占用;与 `.preview/ui-results.json` 的无头静态采样区分开。
- 产出 `docs/perf-notes.md`(机型、浏览器版本、测量方法、数字)。这是 README P0"实际演示电脑记录加载时间与帧率"的落点。

**状态:完成(2026-11-23),国内版已复核。** 未改产品代码;真实 Chrome 实测开发/生产两种模式,数据与口径见 [perf-notes.md](perf-notes.md),原始数字在 `.preview/perf-results*.json`。README P0 对应项已勾选。

### 备选任务 C(前两项完成后,与国内版协商再开)

- 墙面/地板/家具材质明确选择、统一美术风格:涉及 `textures.ts`、`materials.ts`、`styles.ts`、`primitives.tsx`,可能牵连 `useScene.ts`,必须先与国内版确认接口。

**状态(2026-11-24):阶段 1 已由用户拍板定稿(写实方向的底子);阶段 2 国内版部分完成——finishes/setFinish/share v4/RightPanel 色卡/check 断言与 19 项浏览器验收全过,渲染注入(RoomShell)与 surfacePresets 数据待国际版接手(接口回复与阶段 3 写实任务书见 [taskC-negotiation.md](taskC-negotiation.md));阶段 3 写实方向已由用户拍板,三步走任务书已写好待国际版执行。** 国内版已起草接口协商清单 [task-c-brief.md](task-c-brief.md),美术观感的最终取舍由用户对照截图拍板。

### 本地存档任务(2026-11-24 完成)

**状态:完成(国内版单独交付)。** useScene 新增 `localPlans` 状态与 `saveLocalPlan`/`restoreLocalPlan`/`deleteLocalPlan`,新文件 [src/lib/localPlans.ts](../src/lib/localPlans.ts) 管 localStorage 读写,Toolbar 新增「存档」面板;快照复用 share.ts v3 格式,不改动分享数据格式与 Viewport。check.ts 存档自检 + `.preview/ui-saves.mjs` 17 项浏览器验收全过,52/13/12 项回归无回归,`npm run verify` 通过。

## 4. 合并与验收约定

1. `npm run verify` 会重写 `.check/` 和 `dist/`,**两版不要同时跑**,串行执行,各自记录结果。
2. 每完成一项:自跑 `npm run verify`;国际版把验收结论写进自己的 `docs/*.md`,不碰 README。
3. 两版都结束后,国内版汇总:合并 README、更新分工文档状态、跑最终 `npm run verify` + 浏览器验收。

**第 3 条已于 2026-11-23 执行:** README 已合并两版成果(2.1/2.2 功能清单、P0/P1 勾选、图形学对应表、第 8 节两版验收记录、项目结构补 `ClearanceOverlay.tsx` 与 `docs/*.md`);分工文档状态已更新;合并状态下 `npm run verify` 与 52 项浏览器验收复跑通过。
4. 重大改动前按 2026-11-23 备份目录的思路再留一份手工备份。
