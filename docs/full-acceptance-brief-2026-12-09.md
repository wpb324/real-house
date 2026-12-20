# 全项目验收交接单（2026-12-09）

> 给接手的 agent：这份文档是**自包含**的，读完就能开工，不需要再问人。
> 项目目录：`F:\QoderProjects\house-decor-innovation-2026-11-23`
> 你的产出：按第 7 节矩阵逐条填「你的结论」，并按第 9 节格式回传。
> 最重要的一条：**不要相信本文任何数字，自己跑一遍。** 本文给的是"我这边跑出来的结果"，用来和你对比差异，不是让你抄。
>
> 如果你的项目目录不是 `F:\QoderProjects\house-decor-innovation-2026-11-23`，把文中 `file:///F:/...` 的绝对链接换成你的路径即可，所有命令用的都是目录内相对路径，不用改。

## 0. 怎么读这份文档

- 第 1 节讲**为什么做这个东西**（决定哪些缺陷算致命）。
- 第 2 节讲**做到什么算完成**（验收口径分四层，别只盯功能）。
- 第 3 节是**现状快照**（数字都在源码里核过，见 §3 末尾的核对方法）。
- 第 4 节是**架构地图**（要改/要看哪个能力去哪个文件）。
- 第 5 节是**环境与命令**（跑不起来就别继续）。
- 第 6 节讲**证据分级**——这是本项目最容易说错话的地方，务必先读。
- 第 7 节是**你要逐条填的验收矩阵**（11 组，A–K）。
- 第 8 节是**已知问题与开放项**，别当成新缺陷重复报。

## 1. 项目初衷

**产品名**：住进去看看。**性质**：计算机图形学课程项目（三维交互软件 + 室内场景设计），不是商业产品。

**要解决的问题**：让用户像逛家居样板间一样，先把家具摆进真实尺寸的房间里，再走进去看自己的装修方案。宜家只是体验参考——项目不使用其品牌模型，也不声称达到同等画质。

**这门课要考的不是"会不会调 AI 接口"**，而是能否实现并解释下面这些图形学内容，代码对应关系见 README §3：

| 图形学内容 | 项目里的实现 |
| --- | --- |
| 三维建模与素材接入 | 程序几何家具 + 第三方 glTF 的等比归一、朝向校正、实例材质隔离 |
| 层次结构与坐标系统 | 房间用世界坐标、家具用房间本地坐标，房间移动/旋转带动内部家具 |
| 相机控制与射线拾取 | 透视相机、轨道观察、看全构图、室内漫游；R3F 射线选中后投影到拖动平面 |
| 拖放与吸附 | 网格取整、邻边磁吸、贴墙吸附、家具对齐吸附、非法落位回退 |
| 空间约束与碰撞 | 二维轴对齐占地判定、房间边界裁限、门口保留区、通道净宽计算 |
| 光照、材质、纹理、阴影 | 多种光源 + 标准材质 + 软阴影 + ACES 色调映射；真实扫描 PBR 三通道与程序化回退 |
| 室内漫游与连通 | 按房间活动区/门洞通道约束移动，家具占地挡人，穿门自动切房 |

**改进主线（既定策略，别推翻）**：先做一个真实、完整、可编辑的客厅 → 再扩展多房间 → AI 只作为辅助入口，联网和模型服务绝不能成为核心演示的前提。

**明确不做**：任意画墙/改墙长的户型编辑器、专业施工图、商业报价、海量家具商城、多人协同、完整物理仿真。

**协作背景**：两人队，分「国内版」和「国际版」两个 AI 客户端会话并行。文件级分工与红线见 `docs/task-split-2026-11-23.md`；无 `.git`，靠手工备份（`F:\QoderProjects\backup-house-decor-2026-11-23`）。

## 2. 最终目标与验收口径

原比赛排期（内部里程碑 11-27 代码冻结、官方截止 11-30 18:00，见 `docs/teammate-brief.md`）**已过期，该文件只作历史参考**。当前交付目标是**课程答辩**：可运行项目 + 三分钟演示 + 关键算法讲解 + 素材授权说明 + 测试记录 + 如实说明局限。

完成度按四层判，缺任何一层都不算"完成"：

- **L1 能跑**：`npm ci && npm run dev` 起得来、`npm run verify` 全绿、控制台无阻断错误、**断网也能完整演示**（AI 不可用要回退本地规则）。
- **L2 能演示**：README §4 三段验收标准全部当场成立——
  - P0：一个完整客厅有可信比例/材质/光照；用户能添加家具、调整摆放、撤销、走进去看、恢复分享方案，而不是只看静态模型。
  - P1：用户能独立完成"选房间 → 加家具 → 调位置与外观 → 室内检查 → 保存方案"，不依赖 AI，也不依赖开发者预先摆好。
  - P2：现场改变家具位置，让通道/堵门提示随几何关系实时变化，并能用计算过程解释原因。
- **L3 能讲**：能指着代码讲清上面每个图形学点；能区分"框架提供的能力（Three.js 渲染/材质/射线）"和"项目实现的逻辑（组织、规则、交互、算法）"；不把第三方模型说成全部自行建模。
- **L4 能交付**：素材有授权记录且总量 ≤10 MiB；前端/文档/提交里没有任何密钥或凭据；不覆盖原比赛站点；所有性能数字标明机器与轮次，不冒充跨机器保证。

## 3. 现状快照（2026-12-09，数字均已从源码核出）

**数据规模**

- 房间样例 **29 个**，覆盖 **11 种房型**：living / dining / kitchen / bath / master / bedroom / kids / study / hall / balcony / entry（`src/data/roomSamples.ts`）。
- 整户模板 **5 套**：`one-bed` 6 间、`two-bed` 8 间、`three-bed` 13 间、默认打开的 `living-dining-master` 3 间（53.32㎡、27 件预置家具）、`living-showroom` 1 间，外加 `empty`。
- 家具与装饰 **33 款**，其中 **31 款有本地 glTF 模型**（去重后 **30 个模型文件**）；仍为程序几何的只有 `counter`（橱柜台）和 `shower`（淋浴房），样板里实际用到的只有淋浴房。
- 墙面/地板材质预设 **11 张**，家具材质色卡 **30 张**（`src/data/surfacePresets.ts`、`src/data/materials.ts`）。
- 真实扫描 PBR 贴图 14 组（Poly Haven，CC0）在 `public/textures/polyhaven/`；模型与纹理来源记录在 `public/models/sources.json` 与 `public/textures/polyhaven/sources.json`，外部素材 21 条：**19 条 CC0-1.0、1 条 CC-BY-4.0、1 盏落地灯按「Render a House model page terms」**（以 sources.json 字段为准，J2 要核的就是这个区别）。

**已打通的链路**：样板间/整户载入 → 添加/选择/拖动/旋转/复制/删除 → 贴墙吸附与对齐吸附 → 冲突回弹与原因提示 → 尺寸与离墙标注 → 通道净宽警示 → 部位换色与墙地材质 → 装配/漫游切换与穿门 → 撤销重做 → 本地存档 / 分享链接 / PNG 截图 → 自然语言生成整户（可断网回退）。

**本轮（2026-12-09）改动**：只动了 `src/data/roomSamples.ts` 三处堵门（`kitchen-u` 东门洞北移、`living-l` 西墙双人沙发南移、`bath-m` 马桶沿北墙东移），以及三个验收脚本的过期前提；README 同步。**产品代码其余零改动。**

**核对方法**（想自己确认上面的数字）：

```bash
# vite-node 不支持 -e，写个临时脚本再跑（跑完删掉）
cat > .preview/tmp-counts.ts <<'EOF'
import { roomSamples } from '../src/data/roomSamples';
import { houseTemplates } from '../src/data/houseTemplates';
import { furnitureSpecs } from '../src/data/furniture';
console.log('样例', roomSamples.length,
  '房型', new Set(roomSamples.map((r: any) => r.type)).size,
  '家具', furnitureSpecs.length,
  '带模型', furnitureSpecs.filter((f: any) => f.model).length,
  '模板', houseTemplates.map((t: any) => t.id + ':' + t.modules.length).join(' '));
EOF
npx vite-node .preview/tmp-counts.ts && rm -f .preview/tmp-counts.ts
```

输出应为：`样例 29 房型 11 家具 33 带模型 31 模板 one-bed:6 two-bed:8 three-bed:13 living-dining-master:3 empty:0 living-showroom:1`（vite 若打印 `.preview/chrome-headless` 的 `EBUSY` 文件监听警告，忽略）。

## 4. 架构地图（按"要验什么"查）

| 要验的能力 | 入口文件 | 关键实现 |
| --- | --- | --- |
| 场景状态、编辑事务、撤销重做、碰撞拦截 | [src/store/useScene.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/store/useScene.ts) | `addItem` / `moveItem` / `rotateItem` / `duplicateItem` / `beginEdit`-`endEdit` 历史事务 / `itemPlacementIssue` |
| 几何、吸附、净宽、门洞、相机 | [src/lib/geometry.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/lib/geometry.ts) | `PASSAGE_MIN=0.6` `DOOR_CLEAR_DEPTH=0.45` `DOOR_BLOCK_EPS=0.05` `WALL_FLUSH_EPS=0.01` `WALL_SNAP_RANGE=0.35` `ALIGN_SNAP_RANGE=0.12` `ITEM_GRID=0.1`；`roomClearance` / `wallSnapNear` / `alignSnapNear` / `fitModule` / `footprintOf` / `itemElevation` |
| 房间分组、房间拖动、参考线 | [src/three/ModuleGroup.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/ModuleGroup.tsx) | 青墙线 `wall-snap-guide-<roomId>`、粉对齐线 `align-snap-guide-<roomId>`、绿/红落位预览 `EdgeFrame` |
| 家具拾取与拖动 | [src/three/FurnitureMesh.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/FurnitureMesh.tsx) | `resolveItemDrop`（墙吸附优先，短路对齐候选）、松手结算扶正朝向 |
| glTF 加载与换色 | [src/three/FurnitureModel.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/FurnitureModel.tsx) | `LoadedModel` 的 colorOverride effect、`ModelBoundary` + `Suspense` 回退到程序几何 |
| 墙/地/门窗/窗帘与 PBR 接入 | [src/three/RoomShell.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/RoomShell.tsx)、[textures.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/textures.ts) | 三通道整组异步加载、单通道失败回退（国际版领地） |
| 程序化家具与材质 | [src/three/primitives.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/primitives.tsx) | `photoTexture` 按角色注入（国际版领地） |
| 相机、漫游、光照、舞台 | [src/three/Viewport.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/Viewport.tsx) | 眼高 1.62m、0.3m 半径家具挡人、穿门自动切房 |
| 净宽警示 / 尺寸标注 | [ClearanceOverlay.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/ClearanceOverlay.tsx)、[DimensionOverlay.tsx](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/three/DimensionOverlay.tsx) | 黄=窄/墙缝，红=堵门 |
| 分享与本地存档 | [src/lib/share.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/lib/share.ts)、[localPlans.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/lib/localPlans.ts) | 快照 v3 写出、兼容读 v1/v2；墙地材质到 v4；localStorage 最多 20 份 |
| AI 与本地规则回退 | [src/lib/ai.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/lib/ai.ts)、[generate.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/src/lib/generate.ts)、[functions/handler.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/functions/handler.ts) | 远程只回房型/风格/面积，坐标由前端确定性算法生成；国内主 + 国际备用 + 本地兜底 |
| 无浏览器自检 | [scripts/check.ts](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/scripts/check.ts) | 25+ 检查块（数据、占地吸附、松手判定一致性、门洞连通、生成、相机构图、历史、分享往返、存档容错、墙地材质、贴墙/对齐阈值、净宽阈值与耗时、素材预算） |

## 5. 环境与命令

**依赖**：Node 24（本机 v24.22.1）、npm、Chrome。`npm ci` 装依赖。

```bash
npm ci
npm run dev          # 默认 5173；本机 5173 被另一个无关项目占用，所以国内版跑在 5199
npm run verify       # 类型检查 + SSR 跑 scripts/check.ts + 生产构建
npm run build        # 只构建前端
npm run preview      # 预览构建产物
```

**浏览器验收**（不属于 `npm run verify`）：

```bash
# 1) 无头 Chrome（默认端口 9224，profile 放 .preview/chrome-headless）
chrome --headless=new --remote-debugging-port=9224 --user-data-dir=.preview/chrome-headless \
  --disable-backgrounding-occluded-windows --disable-renderer-backgrounding

# 2) 跑单个套件
export LOAD_TIMEOUT_MS=180000 WAIT_TIMEOUT_MS=120000   # 本机整页重载与贴图加载偏慢，只放宽等待，不改断言
node .preview/ui-check.mjs                              # 应用若在 5173：直接跑
APP_URL=http://127.0.0.1:5199 node --import ./.preview/app-url-shim.mjs .preview/ui-check.mjs   # 不在 5173 时用 shim

# 3) 15 个套件一次跑完（串行）
export WAIT_TIMEOUT_MS=120000        # run-all.sh 内部只设了 LOAD_TIMEOUT_MS，pbr 两个套件还要这个
bash .preview/regression-20261209/run-all.sh
```

注意 `run-all.sh` 会把日志**写回 `.preview/regression-20261209/`（覆盖国内版这轮的 `.log`）**，并往 `summary.txt` 追加。想保留我这边的原始记录，请先复制一份目录，或逐个套件跑。
另外 `summary.txt` 里的 `pass=/fail=` 只统计 `^PASS` 行，多数套件打印的是"N 项通过"，所以**以各套件 `.log` 尾部为准**，别只看汇总。

`.preview/app-url-shim.mjs` 只把脚本里以 `http://localhost:5173` 开头的 `Page.navigate` 地址改写到 `APP_URL`，**不改脚本源码**，所以两端可以用同一套脚本。

**跑之前请注意**（国内版这台机器踩过的坑）：

- 不要在第二个端口再起一个 dev server：多起一个实例会让页面卡在 `readyState=interactive`，vite 日志还会被 `.preview/chrome-headless/` 的 `EBUSY` 文件监听错误刷屏。
- 别动占用 5173 的那个项目，那不是本项目。
- CDP 合成的 `mouseMoved` 会让浏览器**隐式释放指针捕获**（`lostpointercapture` 打在 CANVAS 上、R3F 的 capturedMap 被清空）。家具没被墙吸附钳住时射线仍能命中自身网格，拖动看着照常；一旦被 `wallSnapNear` 钳住（指针垂直方向离开模型）就会停止跟随。**这是测试输入方式的限制，不是产品缺陷**——遇到"对齐线没出现"先怀疑这一点，别去改 `FurnitureMesh`。

## 6. 证据分级（本项目最容易说错话的地方）

每条结论必须标级别，**不许混用**：

| 级别 | 含义 | 例子 |
| --- | --- | --- |
| **L1 代码已实现** | 读得到实现，没跑过 | 窗帘窗台高度分档逻辑 |
| **L2 自检通过** | `npm run verify` / `scripts/check.ts` 断言过，无浏览器 | 净宽阈值边界、松手判定与描边口径一致 |
| **L3 浏览器已验** | `.preview` 套件里真实 CDP 操作 + 断言通过 | ui-check 67 项、ui-align 20 项 |
| **L4 人眼已确认** | 截图或真机真人操作被看过并认可 | 层 3 四张效果图、真人拖动 3/3 有效 |

反例（不要写）：把 `check.ts` 通过写成"画面和交互都合格"（README §8 明确：自检通过不等于画面合格）；把 CDP 帧率写成真人帧率；把单机单轮写成跨机器保证。

## 7. 全项目验收矩阵

"国内版结论"是我这边的记录（含级别），"你的结论"留给你填。**任何一条对不上，都要写失败原文，不要静默跳过。**

### A. 数据与场景完整性

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| A1 | 29 个样例无出界、无叠放、无堵门 | `node .preview/all-samples-door-check.mjs`（自带 SSR，不用起 dev、不用 Chrome） | 输出「29 个样例，出界/叠放/堵门 0 处」，退出码 0 | L2，12-09 新建并跑通 | |
| A1b | 墙/窗/洞口都在墙面上、房间机位在屋内 | `npm run verify`（check.ts 对全部 29 个样例逐条断言） | 全绿 | L2 | |
| A2 | 三处堵门修复是否合理 | 左栏房间库载入 `kitchen-u`（显示名「L 型厨房」）/ `living-l`（「大客厅」）/ `bath-m`（「主卧卫生间」），看门口黄/红条是否消失，再切漫游从门洞走出去 | 门洞净宽达标、可通行 | L3 部分（净宽脚本）+ 待你复核 | |
| A3 | 整户模板门洞连通 | `npm run verify`（全模板 portal 连通图断言） | 每套模板连通 | L2 | |
| A4 | 房间/家具规模口径 | 跑 §3 末尾的核对命令 | 与本文数字一致 | L1 | |

### B. 编辑链路（P1 核心）

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| B1 | 主交互全链路 | `node .preview/ui-check.mjs` | 67/67 | **L3 67/67** | |
| B2 | 非法落位回弹且不记历史 | ui-check / ui-snap 内断言 + 手动拖到别件家具上松手 | 回原位、提示原因、`past` 只 +1 或 0 | L3 | |
| B3 | 一次拖动只记一条历史；旋转/换色/换风格可撤销重做 | ui-check 断言 + 手动连按 Ctrl+Z | 一致 | L2+L3 | |
| B4 | 复制自动找附近空位、无空位时提示不记历史 | 面板点"复制" | 一致 | L2+L3 | |
| B5 | 叠放关系（电视压电视柜自动抬到柜面、柜子移走落回地面；电视压沙发仍被拦） | `node .preview/batch-b-check.mjs`（内含「电视压沙发仍被拦下」「叠放高度等于柜面高度且不标红」「柜子移走后电视落回地面」） | 一致 | L3 12/12 | |
| B6 | 装饰类重叠豁免与桌椅例外不被误拦 | ui-check 内断言 | 不误拦 | L2+L3 | |

### C. 吸附与对齐

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| C1 | 贴墙吸附（0.35m 内、青线、「将贴墙」、松手扶正） | `node .preview/ui-snap.mjs` | 19/19 | **L3 19/19** | |
| C2 | 家具对齐吸附（0.12m、粉线、「已对齐」、min-min/max-max/中心线） | `node .preview/ui-align.mjs` | 20/20 | **L3 20/20** | |
| C3 | 墙吸附优先于对齐（同时满足时只出墙吸附） | ui-align D 段 | `wallSnap=south` 且 `alignSnap=null` | L3 | |
| C4 | 参考线只画在被拖房间（跨房间隔离） | `node .preview/ui-rooms.mjs` | 一致 | L3 18/18 | |
| C5 | **真人鼠标**把一个贴墙家具往外拖开 | 手动操作，看是否平滑跟随、松手不弹回 | 平滑、无异常 | **未验**（本轮只有 CDP，见 §5 限制） | |

### D. 通道净宽与创新点（P2）

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| D1 | 黄/红警示区随几何实时变化 | `node .preview/ui-clearance.mjs` | 13/13 | **L3 13/13** | |
| D2 | 阈值与判定口径（0.6 / 0.45 / 0.05 / 0.01） | `npm run verify`（净宽块 + 12 件×10000 次耗时） | 断言全过、约 5µs/次 | L2 | |
| D3 | 三组演示场景（正常/狭窄/堵门）链接可复现 | `node .preview/ui-demo-clearance.mjs` 生成链接，浏览器打开 | 三组表现与 README §通道净宽一致 | L2+L3 | |
| D4 | 待放置幽灵家具也参与净宽判定 | 选家具悬停在门前 | 门洞立刻标红 | L3 | |
| D5 | 表述合规：只称"设计辅助提示"，不称建筑规范审查 | 读界面文案与 README | 无夸大表述 | L4 | |

### E. 漫游

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| E1 | 眼高 1.62m、家具挡人、斜撞贴边滑、地毯可踩 | ui-check 漫游用例 | 一致 | L3 | |
| E2 | 穿门自动切房、隐墙跟随、无视角跳变 | ui-check + `ui-rooms` 漫游段 | 一致 | L3 | |
| E3 | 漫游里家具不可拖动（鼠标留给转视角） | 手动在漫游模式拖沙发 | 拖不动、视角正常转 | L2（代码短路）+ 待你复核 | |
| E4 | 真人漫游转头流畅度 | 手动，或用 `human-drag-check.mjs` 录制器 | 无 >50ms 卡顿感 | L4（11-26 中位数 236.4fps，单轮） | |

### F. 材质与观感

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| F1 | 墙/地真实 PBR 三通道与失败回退 | `node .preview/pbr1-check.mjs` | 10/10（含单通道 404 回退取证） | **L3 10/10** | |
| F2 | 房间页逐间指定墙/地材质、可撤销、脏 id 容错、分享往返一致 | `node .preview/ui-finishes.mjs` | 19/19 | **L3 19/19** | |
| F3 | 程序家具按角色注入 PBR 且换色仍生效 | `node .preview/pbr2-check.mjs` | **前 2 条过，之后必然超时**——见 §8 第 1 条 | 已知过期 | |
| F4 | **GLTF 家具换色是否生效** | 选中衣柜换木色，看材质 color 变不变 | 变（探针已确认 `#ffffff → #6f4f38`） | L3+L2 代码 | |
| F5 | GLTF 家具保留原模型材质、不注入层 2 PBR | `pbr2-check` 第一条断言 | 通过 | L3 | |
| F6 | 窗帘规则（室内才显示、窗下有家具停在顶面+3cm、台面高窗垂到窗台、高家具只留上半截） | 手动进漫游看几扇窗 | 与 README §窗帘一致 | L4（用户已拍板该取舍） | |
| F7 | 模型加载中/失败显示简化替代且不崩 | 断网或改错路径 | 可继续编辑 | L2+L1 | |
| F8 | 整体观感是否达到"真实、可信" | 看 `.preview/regression-20261209/*.png` 与整户截图 | **由用户判断，agent 只描述看到的差异，不要替用户拍板** | **开放** | |

### G. 数据持久

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| G1 | 本地存档命名/恢复/删除/刷新仍在/坏数据容错 | `node .preview/ui-saves.mjs` | 17/17 | **L3 17/17** | |
| G2 | 分享链接在新标签恢复同一摆放与颜色（含墙地材质 v4） | ui-check 用例 + 手动复制链接 | 一致 | L2+L3 | |
| G3 | 存档与分享互不影响、恢复存档不进撤销历史 | 手动 | 一致 | L2+L3 | |
| G4 | PNG 截图导出可用 | 点"拍照" | 下载到当前视角 | L3 | |

### H. AI 与离线

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| H1 | 无后端/断网时本地规则生成可用、界面不阻塞 | 停掉后端或 DevTools 离线，输入「68 平两居室」 | 回退本地规则并提示 | L2 覆盖，**浏览器断网项在 README 清单里仍未勾选，请你实测** | |
| H2 | 远程只回房型/风格/面积，坐标由前端算法生成 | 读 `ai.ts` / `generate.ts` | 一致 | L1 | |
| H3 | 国内主 + 国际备用的回退条件（网络/超时/401/403/408/429/5xx/坏 JSON，400 不重试） | `npm run verify`（后端用模拟响应） | 一致 | L2（模拟，不代表真实服务连通） | |

### I. 性能与资源

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| I1 | 素材预算 ≤10 MiB | `npm run verify` 输出 | 148 个资源 / 9.96 MiB（**只剩约 40 KiB**） | L2 | |
| I2 | 静态/漫游/拖动帧率 | `.preview/perf-check.mjs` / `perf-prod.mjs` 配对采样 | 层 1 相对对照几乎无差；层 2 优化快照中位数满足 10% 上限 | L4（11-25/26 单轮） | |
| I3 | draw call 与三角形 | `node .preview/ui-realmodels.mjs` | 两居室 347 帧 / 1144 次调用 / 631632 三角形 | L3 统计 | |
| I4 | **GPU 显存** | 需真机任务管理器或扩展统计 | 阈值未定 | **未测** | |
| I5 | 真人拖动实测 | `human-drag-check.mjs`（只收 `isTrusted=true`） | 11-26 中位数 136.6fps、无 >50ms 帧；无预设合格线 | L4（单轮） | |

### J. 工程与合规

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| J1 | 类型检查与生产构建 | `npm run verify` | 全绿 | L2 12-09 复跑 | |
| J2 | 素材授权记录完整（每条模型/贴图有来源与许可） | 读两个 `sources.json` 与 README §模型来源 | 无缺漏、无品牌资产 | L4（11-25 已核） | |
| J3 | 前端/文档/脚本里**没有密钥或凭据** | 全局搜 `api key` / `sk-` / token | 只有变量名，无值 | L4 | |
| J4 | 未覆盖/未发布原比赛站点 | 检查是否有发布动作或站点描述文件 | 无 | L4 | |
| J5 | `node_modules/` `dist/` `.check/` 未被手工改动；`.preview/` 不进构建发布 | 读 `vite.config.ts` 与目录 | 一致 | L1 | |

### K. 演示（最终交付）

| # | 验什么 | 怎么验 | 预期 | 国内版结论 | 你的结论 |
| --- | --- | --- | --- | --- | --- |
| K1 | 三分钟动线五步（看场景 → 做设计 → 走进去 → 留方案 → 讲原理） | 照 README「三分钟展示建议」真人走一遍并计时 | 三分钟内讲完、无卡死、无翻车 | **未彩排** | |
| K2 | 演示电脑离线可用（含断网、无 Key） | 拔网线跑 K1 | 全程可用 | **未验** | |
| K3 | 追问深讲动线（材质/净宽算法） | 读 `docs/taskC-defense-evidence.md` §4/§6 | 有 before/after 与口径 | L4 | |

## 8. 已知问题与开放项（别当新缺陷报）

1. **`pbr2-check` 的前提已被层 3 取代**：它等 `wardrobe/bed-18/tv/chair` 出现注入贴图，但 33 件家具有 31 件改用 GLTF，而既定规则是"GLTF 保留原模型材质、不注入家具 PBR"，所以从层 3 起这些断言不可能成立。真正还走原始几何体 PBR 注入的只有 `counter`、`shower`。**怎么处理（改挂两件程序几何 / 标注由层 3 取代）要两队一起定，先别动手改。**
2. **真人鼠标的"从贴墙位置往外拖"只有 CDP 覆盖过**（C5）——这是本轮最想让你补的一条。
3. **GPU 显存未复测**、**三分钟演示未彩排**、**离线演示未验**（I4 / K1 / K2）。
4. **P0 未勾选项**：统一沙发与其他家具的美术风格；单椅之外的细分材质替换（共用图集的家具只能整体染色，界面已如实显示"整体色调"）。
5. **资源余量只有约 40 KiB**：接任何新模型前必须先压旧贴图或降到 768px，不要改 `scripts/check.ts` 放宽预算。
6. **观感是否达标由用户拍板**，agent 只描述看到的差异，不要替用户判定"通过"。
7. 结构性局限（属设计取舍，不是 bug）：房间是固定尺寸样例、不是任意户型编辑器；碰撞是二维占地近似、不看模型网格与高度（茶几也挡人）；自动补门参考预置家具、不随当前摆设完整重算；普通刷新不保留未存档编辑；项目无 `.git`。
8. **历史数字口径**：README 里出现的"主交互 52 项""层 2 专项 15 项"是历史轮次的数字，当前分别是 ui-check 67 项、pbr2 只剩前 2 条可过；对比时以当前快照为准，别按旧数字判定回归。

## 9. 回传格式

请按三段回，**每条都要带失败原文或截图路径**：

1. **跑动了什么**：环境（Node/Chrome 版本、应用端口、是否用 shim）、`npm run verify` 结果、15 个套件的通过数与耗时。
2. **和国内版记录不一致的地方**：逐条列「矩阵编号 → 我记录的 → 你看到的 → 你的判断（产品缺陷 / 脚本过期 / 环境问题）」。**这一栏最有价值，哪怕全是"一致"也要写。**
3. **需要人决定的事**：F8 观感、§8 第 1 条 pbr2 的处置、真人拖墙（C5）与离线演示（K2）的结论。

如果你想省时间，最低限度做完这五件：**`npm run verify` + ui-check + ui-snap + ui-align + 一次真人从贴墙往外拖**，其余标注"未覆盖"交回，不要凭读代码给结论。

---

### 参考文档

- [README.md](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/README.md) — 功能清单、边界、图形学对应、P0/P1/P2、验收记录
- [docs/handoff-domestic.md](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/docs/handoff-domestic.md) — 国际版 → 国内版交接
- [docs/task-split-2026-11-23.md](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/docs/task-split-2026-11-23.md) — 文件级分工与红线
- [docs/perf-notes.md](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/docs/perf-notes.md) — 帧率口径与配对复测
- [docs/taskC-negotiation.md](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/docs/taskC-negotiation.md) — 写实 PBR 三层方案与两队往来记录
- [docs/handoff-verify-2026-12-09.md](file:///F:/QoderProjects/house-decor-innovation-2026-11-23/docs/handoff-verify-2026-12-09.md) — 本轮回归的窄口径复核单
- `.preview/regression-20261209/` — 15 套件逐条日志与截图
