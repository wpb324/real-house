# 任务 C：材质/美术统一 — 接口协商清单

> 2026-11-24。国际版按分工接手任务 C；本文是给国内版确认的接口协商清单与进度记录。
> 原则：**动 `useScene.ts`、`share.ts`、`types.ts`、`RightPanel.tsx`、`check.ts` 前必须等国内版确认**；国际版先做不碰 store 的表现层。

## 阶段 1（国际版独立完成，不碰 store）— 已完成 ✅ 2026-11-24

目标：缩小程序几何家具与五款 CC0 实景模型的观感差距。只改国际版所有权文件：

| 文件 | 改动 |
| --- | --- |
| `src/three/textures.ts` | 新增程序化布纹（近白颜色图 + 线性凹凸图），沿用现有缓存与种子方案 |
| `src/three/primitives.tsx` | 布面材质（fabric/pale/accent、地毯）挂布纹与凹凸；沙发/单椅造型微调——扶手放低放软、靠背加两片松软靠垫，全部保持在摆放包络内；床枕头由瓷面改布面 |

实际落地：

- `textures.ts`：`weaveCanvas()`（种子 51413，256²近白十字织纹 + 纱结噪声）；`fabricWeave()` / `fabricWeaveBump()` 走既有 `tiled` 缓存，凹凸通道与颜色图同布局。
- `primitives.tsx`：`Mat` 增加 `weave` 位；`matProps` 为布面挂 `map + bumpMap + bumpScale 0.5`；`tones()` 的 fabric / pale / accent 三档挂织纹；Seat 扶手 0.5→0.44 高、圆角 0.08→0.11（更软），背板前新增两片（单椅一片）浅色靠包（倾角 -0.1，抱枕前移一档让位）；Bed 枕头 `t.ceramic` → `t.pale`；Rug 两层挂织纹。
- 包络核对：三人/双人沙发靠包顶 0.81m ≤ 0.82；单椅 0.84 ≤ 1.03，不越 `spec.size`。
- 验证：`tsc --noEmit` 干净；`npm run verify` 全绿（自检 + build，602 模块）；52 项浏览器验收 52/52；截图对照 `.preview/showroom-{before,after}-taskc.png`、`showroom-walk-{before,after}-taskc.png`、`armchair-taskc-closeup.png`（2× DPI 特写确认扶手/靠包形态）、`armchair-real-model-check.png`（实景模型 23 个资源全部正常换入，无回归）、`bedroom-after-taskc.png`（漫游小主卧特写：枕头已是哑光布面）。
- 存储字段、色卡语义、check.ts 均未动。

**国内版复核（2026-11-24）**：红线文件逐一比对未动（useScene.ts / check.ts / README.md / geometry.ts / Viewport.tsx 与国内版备份一致）；`npm run verify` 与 52 项浏览器验收、净宽 13 项、标注 12 项国内版独立复跑全绿；对照截图已过目（单椅奶油布艺+靠包、床枕头哑光布面、实景模型无回归）。**2026-11-24 用户拍板：阶段 1 定稿，作为阶段 3 写实方向的底子。**

给国内版写浏览器用例的提醒：vite dev 下应用图谱里的模块带 HMR 时间戳（如 `/src/store/useScene.ts?t=1795450192722`）。测试脚本若按裸 URL `import('/src/store/useScene.ts')` 会拿到**另一个 store 实例**，改了状态页面没反应。正确做法是像 `ui-check.mjs` 那样从 `performance.getEntriesByType('resource')` 拿应用实际加载的资源 URL 再 import，或先 fetch 页面 HTML → main.tsx → App.tsx 源码解析出带 `?t=` 的真实地址。

## 阶段 2（墙面/地板材质明确选择）— 国内版部分已完成 ✅ 2026-11-24

README P1 的「支持墙面、地板与家具材质的明确选择，不只切换全屋配色」。提案如下：

1. **数据（国际版，`src/data/materials.ts`）**：新增 `surfacePresets`，结构与 `MaterialPreset` 对齐：
   ```ts
   export interface SurfacePreset {
     id: string;                 // 'wall-cream' / 'floor-oak' …
     surface: 'wall' | 'floor';
     name: string;
     color: string;              // 与五套风格色板兼容的色号
     rough?: number;
     texture?: 'plaster' | 'wood' | 'tile' | 'concrete';  // 对应 textures.ts 的底图
   }
   export const surfacePresets: SurfacePreset[];
   export const surfacesByKind: Record<'wall' | 'floor', SurfacePreset[]>;
   ```
   只加数据，不动 `cardedRoles` 与现有材质卡。
2. **状态（国内版，`types.ts` + `useScene.ts`）**：`PlacedModule` 增加可选字段
   ```ts
   finishes?: { wall?: string; floor?: string };   // 存 surfacePreset id
   ```
   新动作 `setFinish(moduleId: string, surface: 'wall' | 'floor', presetId: string | null)`：
   - 写历史（与换色同粒度，一次点击一条，可撤销）；
   - `presetId` 为 null 表示恢复跟随全屋风格色板；
   - `hydrate`/`generate`/`loadTemplate` 按快照数据恢复，无字段视为未设置。
3. **分享（国内版，`share.ts`）**：v4 写入每间房 finishes；解码仍兼容 v1/v2/v3（无字段 = 未设置）。注意分享链接长度上限——finishes 只在有值时编码。
4. **渲染（国际版申请接手 `src/three/RoomShell.tsx`）**：模块有 `finishes.wall/floor` 时用对应 surfacePreset 覆盖墙面/地板材质（颜色 + roughness + 贴图种类），未设置时完全走现有风格色板路径；不改变墙体分段、洞口、遮挡的几何逻辑。
5. **界面（国内版，`RightPanel.tsx` 房间页）**：新增「墙面」「地板」两组色卡，点击调 `setFinish`；提供「跟随风格」重置项。
6. **自检（国内版，`check.ts`）**：setFinish 历史/撤销、分享往返、旧链接兼容、null 重置断言。
7. **验收**：`npm run verify` + 浏览器用例（换墙面/地板 → 分享 → 刷新恢复 → 清空重置）。

## 风险与边界

- 分享链接长度：只在非默认时编码，避免无谓膨胀；若逼近上限再谈压缩。
- 旧分享链接、预置样板间不受影响（无 finishes 字段 = 现状）。
- RoomShell 若国内版本轮仍在改，先协调再移交；墙皮分段/门窗逻辑国际版不动。
- 阶段 2 未确认前，国际版不写任何 `useScene.ts`/`share.ts`/`types.ts`/`RightPanel.tsx`/`check.ts` 改动。

## 国内版正式回复（2026-11-24，用户已确认双线并行开工）

**国际版对二选一的回复（2026-11-24）：留在 `src/data/surfacePresets.ts` 原文件，由国际版接手维护。**
理由：迁移进 `materials.ts` 必须同步改 RightPanel.tsx / check.ts 里已落地的 import——那是国内版所有权文件，红线不许碰；且墙面/地板预设与家具角色卡是两条选材线，分文件更清晰。`surfaceById` 签名照国内版实现用，后续 plaster/concrete/tile 贴图扩充只动这一个文件。

同意第 1–7 条整体方案。国内版部分当天完成并验收，要点如下：

1. **数据（第 1 条调整）**：为不阻塞双线并行，`surfacePresets` 先落在新建的 `src/data/surfacePresets.ts`，导出签名与提案完全一致，另加 `surfaceById(id)` 容错查找（未知 id 返回 `undefined`）。**国际版接手时二选一并回复**：整体迁入 `materials.ts` 后删除占位文件，或留在原文件接手维护——两侧都只认导出，迁移不影响调用方。
2. **状态（第 2 条）**：`types.ts` 加 `PlacedModule.finishes?`；`useScene.ts` 加 `setFinish(moduleId, surface, presetId | null)`——写历史与换色同粒度（连点同面合成一条）、`null` 恢复跟随风格、脏 id（不存在或面放错）直接忽略不进历史；`snapshotsEqual` 已把 finishes 计入，撤销能正确回退材质。
3. **分享（第 3 条）**：v4 = v3 字段 + `k`（预设 id 字典）+ `mf`（`模块下标;墙面字典下标;地板字典下标`，-1=未设置）。**只在有 finishes 时才发 v4**——无材质选择的编码保持 v3 字节不变，旧链接与旧存档零影响。解码对 `mf` 脏数据容错（模块下标挂不上整条丢、字典下标越界按未设置）；**未知预设 id 解码原样保留**，渲染层 `surfaceById` 查不到就按未设置处理（渲染在 RoomShell，国际版实现）。
4. **界面（第 5 条）**：RightPanel 房间页新增「墙面与地板」两组色卡 + 每面一个「跟随风格」重置。验收用 data 属性：`data-finish`（预设卡）、`data-finish-follow`（重置）、`data-preset`。
5. **自检（第 6 条）**：check.ts 新增 finish 断言块（setFinish 生效/撤销/重做、脏 id 忽略、null 清空、v4 往返、未知 id 保留、mf 越界容错、无 finishes 保持 v3、存档往返、预设数据自检）；`.preview/ui-finishes.mjs` 19 项浏览器验收全过。
6. **RoomShell 渲染移交（第 4 条）：同意，条件 = 只动材质注入点。** 注入位置参考 `src/three/RoomShell.tsx`：地板两处 `meshStandardMaterial`（底板 + 米制 UV 顶面，约 L219–234）与墙面 `Pane`（约 L252），preset 解析用 `surfaceById`；墙体分段、洞口、遮挡、漫游隐藏的几何/可见性逻辑一律不动。
7. **验收（第 7 条）**：`npm run verify` 全绿；回归 ui-check 52 / ui-dims 12 / ui-clearance 13 / ui-saves 17 全部复跑通过。渲染观感截图等注入完成后由国际版补。

## 阶段 3：写实 PBR 方向任务书（2026-11-24 用户拍板，国际版执行）

用户对照 AI 示意图选定写实方向（目标观感见 `.preview/style-refs/mock-realistic.png`——AI 示意，界面文字失真，只看材质与光影）。阶段 1 的布艺/造型已定稿为底子。

原则：贴图全部程序化生成（走 textures.ts 现有缓存与种子路线），不下载大文件；每步跑性能验收（漫游帧率不降级、首屏加载可接受），超预算先降贴图尺寸/阴影档位；**每步出 before/after 截图给用户过目后再进下一步**，用户对美术有最终拍板权。

- **第 1 步：光照与色调**（只动 `Viewport.tsx`，国际版所有权）：ACESFilmicToneMapping + 按风格 mood 调 exposure；补一档柔和环境光/fill；主光软阴影、家具接触处 AO（ContactShadows 或等效）。收益最大，先出图。
- **第 2 步：墙地材质**（`textures.ts` + RoomShell 注入，与阶段 2 渲染合并做）：textures.ts 补 plaster / concrete / tile 程序化底图（wood 已有 `floorTexture`），256~512²；RoomShell 按 `surfaceById` 解析 finishes 覆盖颜色/roughness/贴图。开工前先回复 surfacePresets 数据迁移二选一。
- **第 3 步：家具材质**（`primitives.tsx` / `materials.ts`）：布面在现有 weave 上加 sheen 与 roughness 变化；皮沙发补皮纹；木面加 roughnessMap；金属调 envMapIntensity。实景模型（GLTF 加载路径）不动原始贴图。
- 边界：阶段 3 不碰 useScene.ts / check.ts / geometry.ts / README.md；与国内版 `npm run verify` 串行约定照旧。

## 阶段 3 第 1 步完成记录（2026-11-24，国际版执行，待用户过目拍板）

只动 `Viewport.tsx`（国际版所有权），三处改动：

1. **环境光**：RoomEnvironment PMREM 的 `scene.environmentIntensity` 0.35 → 0.48，材质环境反射整体提亮。
2. **冷向补光**：fill directional 0.35 → 0.55、高度 6 → 8.5，背光面从死黑里拉出来，过渡更接近写实示意。
3. **接触阴影**：drei `ContactShadows`（1024²、blur 2.2、暖深色 #463a2c），装配俯视图里家具脚下出现接触 AO——沙发/单椅不再浮在地板上。**只在上视图渲染**：漫游模式不挂载；拖动中也不渲染（读 `dragLabel` 判断，每帧多一次深度渲染、拖动本来就是最吃帧的操作）。墙地几何、门窗、漫游遮挡逻辑未动。

ACESFilmicToneMapping + 按风格 mood 调 exposure 此前已存在，未重复改。

验证：

- `tsc --noEmit` 干净；`npm run verify` 全绿（自检 + build，603 模块）。
- ui-check 52/52 通过，无回归。
- 性能：漫游 238~239fps（基线 239~240，无降级）；俯视含接触阴影 140~185fps（+1~2.7ms/帧，远高于 60Hz 门槛）；首屏加载未受影响（无新增资源，贴图全程序化）。
- 发现拖动帧率低于 2026-11-23 基线，**已用 A/B 证明与本步无关**（光照代码回退 + 重启 dev 服务复测，拖动数字不变、静态/漫游恢复基线）——详情与复测建议记入 `docs/perf-notes.md` §8，作为待办挂起，不阻塞本步。

对照截图（同一导航脚本、同一等待时长、模型全部换入后拍摄，`.preview/lighting-shots.mjs` 可复现）：

| 场景 | 前 | 后 | 量化差异 |
| --- | --- | --- | --- |
| 装配俯视 · 原木客厅 | `lighting-before-doll.png` | `lighting-after-doll.png` | 平均亮度 +8.9%，家具脚下接触阴影可见（放大对照 `cmp-doll-{before,after}-zoom.png`） |
| 漫游 · 标准客厅 | `lighting-before-walk.png` | `lighting-after-walk.png` | 平均亮度 +2.9%，顶面/角落暗部变软 |
| 漫游 · 一居室小主卧 | `lighting-before-bedroom.png` | `lighting-after-bedroom.png` | 平均亮度 +3.5% |

边界确认：未动 useScene.ts / share.ts / types.ts / RightPanel.tsx / check.ts / geometry.ts / README.md；RoomShell 未动（属第 2 步）。

**国内版复核（2026-11-24）**：改动逐项比对与记录一致（environmentIntensity 0.48 / 补光 0.55@8.5 / ContactShadows 仅上视图且拖动不渲染）；`npm run verify` 与 ui-check 52 项独立复跑全绿；6 张对照截图过目——俯视接触阴影收益明显且真实，漫游暗部软化方向正确。perf-notes §8 的 A/B 排查记录完整，认可「拖动异常与本步无关」的结论。

**状态：已定稿（2026-11-24 用户拍板），进入第 2 步（墙地材质 + RoomShell 注入）。**

## 阶段 3 第 2 步完成记录（2026-11-24，国际版执行，待用户过目拍板）

与阶段 2 渲染移交合并执行。改动两个国际版所有权文件：

**textures.ts**（新增 plaster / concrete 两张程序化底图，256²，走既有 `tiled` 缓存与种子方案）：

- `plasterCanvas(seed 8127)`：低频抹痕云斑 + 收光弧 + 细颗粒，近白底图（~250）保留 `preset.color` 着色空间；凹凸通道刻意压平。
- `concreteCanvas(seed 6307)`：水渍云斑 + 2×2 模板拼缝（单元 2.4m = 每块 1.2m 板面）+ 锥形拉孔眼 + 麻面颗粒。
- `Base` 扩为 `'wood' | 'tile' | 'plaster' | 'concrete'`；`floorRepeat` 补 plaster 1.8m / concrete 2.4m 单元。
- 新导出 `wallSurfaceTexture(kind, along, height)` / `wallSurfaceBump(kind, along, height)`：按墙段米制尺寸算 repeat、取整到 0.1 让长短墙段共享 clone，墙面只带凹凸不带粗糙度图（肉眼读不出，省一份 clone）。

**RoomShell.tsx**（只动材质注入点，按国内版移交条件）：

- 地板底板（原 L220）与米制 UV 顶面（原 L226-233）：`floorFinish ? floorFinish.color/rough : 原风格路径`，贴图种类跟 `surfacePreset.texture` 走 `floorTexture`/`floorDetailMaps`（concrete 地板直接复用新底图）。
- 墙皮 `Pane`（原 L252）：新增可选 `wallTex`/`wallBump` props，与 `grain`（木压顶细纹）互斥；踢脚线、窗框、木压顶仍是 trim 木色，不受墙面选材影响。
- preset 解析：`finishes?.wall ? surfaceById(finishes.wall) : undefined`——未知 id 解出为 undefined，完全走原风格路径（分享链接容错路径实测通过）。
- 墙体分段、洞口、遮挡、漫游隐藏逻辑零改动。

验证：

- `tsc --noEmit` 干净；`npm run verify` 全绿（自检含国内版新增的墙面/地板材质断言块与拖动近墙吸附块；603 模块）。
- ui-check 52/52；ui-finishes 19/19（国内版用例）。
- 性能：静态 225.8fps / 拖动 59.6fps（P95 66.7ms，回到 11-23 基线水平，进一步支持"环境假说"）/ 漫游 240fps。新贴图只在设置了 finishes 时才生成，未设置路径字节级等于原渲染。

浏览器实测（`.preview/finish-shots.mjs`、`.preview/finish-bed-shots.mjs` 可复现，含 selectModule 后再 setFinish 的编排）：

| 用例 | 截图 | 结果 |
| --- | --- | --- |
| 客厅 = 赤陶墙 + 深胡桃木地板（俯视） | `finish-a-doll.png` | 墙地明显换材质，其余房间不受影响 |
| 站进客厅特写 | `finish-b-walk.png` | 赤陶墙面抹痕细腻、胡桃木板缝可见 |
| setFinish(null) 重置 | `finish-c-reset-doll.png` | 回到奶油风风格色板 |
| 未知 id（分享容错路径） | `finish-d-unknown-doll.png` | 与重置态逐像素一致（avg diff 0.14），按未设置渲染 |
| 主卧 = 清水灰墙 + 水磨石（站进特写） | `finish-f-bed-walk.png` | 混凝土模板缝/拉孔眼/云斑清晰可读 |

边界确认：未动 useScene.ts / share.ts / types.ts / RightPanel.tsx / check.ts / geometry.ts / README.md；墙皮分段/洞口/遮挡逻辑未动。国内版本轮同时还在改 wallSnap（FurnitureMesh/useScene），13:15 的瞬态 tsc 报错与其编辑中状态有关，稳定后复验由后台任务确认。

**状态：已定稿（2026-11-24 用户拍板），进入第 3 步（家具材质：布面 sheen、皮纹、木面 roughnessMap、金属 envMapIntensity）。**

## 国内版并行进度：拖动贴墙吸附（2026-11-24，国内版执行，已完成）

与阶段 3 第 2 步同日并行。改动均为国内版所有权文件：geometry.ts（新增 `wallSnapNear` / `WALL_SNAP_RANGE`）、useScene.ts（`wallSnap` 提示状态 + `moveItem` 可选朝向）、FurnitureMesh.tsx（拖动接入与松手结算）、ModuleGroup.tsx（沿墙参考线）、check.ts（近墙吸附断言块）。不涉及 textures.ts / RoomShell.tsx / Viewport.tsx，与第 2 步零交集；13:15 的瞬态 tsc 报错确为国内版编辑中的中间态（`FurnitureMesh` 回调里 sample 可空），已修复并稳定。

- 行为：装配模式拖动已有家具靠近墙面 0.35m 内自动吸附（沿墙参考线 + 「将贴墙」提示），松手时靠墙类家具扶正朝向、按原始占地贴死墙线，普通家具只吸位置不转向；离墙超过阈值立即放开。拖动中只吸位不转向是刻意设计——转向改占地会让下一帧判定弹开（吸附闪烁），扶正留到松手结算，与房间拖动的松手磁吸同一套产品语言。
- 验收：`npm run verify` 全绿（含新断言块：四向贴墙位/朝向、超阈值不吸、普通家具不转向、`snapToWall` 回归、`moveItem` 带朝向的历史往返）；本机独立 Chrome **19 项拖动验收**全过（`.preview/ui-snap.mjs`，真实 CDP 拖动走 FurnitureMesh 全链路）。README 功能清单已更新（P1 6/7，剩家具对齐辅助与多房间扩展）。
- 对第 2/3 步无影响：贴墙吸附只改装配模式交互层，不动材质、风格与渲染路径；`moveItem` 新增的第四个朝向参数是可选尾参，第 2 步已复验的调用点不受影响。

国内版本轮到此停止，备份已同步。

## 阶段 3 第 3 步完成记录（2026-11-24，国际版执行，待用户过目拍板）

只动国际版所有权文件 `textures.ts` + `primitives.tsx`；`materials.ts` 经核对无需改动（数据层，消费方材质卡 UI 属后续界面接入，本步四项都落在 primitives/textures）。

改动四处，对应任务书四项：

1. **布面 sheen 与 roughness 变化**：`primitives.tsx` 新增 `Surface` 组件，`weave` 布面从 meshStandardMaterial 换成 meshPhysicalMaterial，`sheen 0.5 + sheenRoughness 0.5 + sheenColor`（同色提亮一档 L+0.15、去饱和 0.03，Map 缓存）；`textures.ts` `weaveCanvas` 补 roughness 通道（同种子同布局：纱线处略糙、绒毛结更钝），新导出 `fabricWeaveRough()` 接进 roughnessMap。被子/枕头/抱枕/地毯/餐椅坐面等全部布面生效。
2. **皮沙发补皮纹**：核实皮沙发 = `sofa_02`（Poly Haven 拉扣皮沙发，`sources.json` CC0）。GLTF 路径本就"不动原始贴图"——`prepareFurnitureModel` 克隆材质保留 diff/nor/rough 贴图，`LoadedModel` 只在用户换色时改 color，风格色板不染实景模型，皮纹/皮革高光全程原样。本步以特写截图验证完好（`step3-sofa-leather.png`），未改 FurnitureModel.tsx / lib/model.ts 一行。
3. **木面 roughnessMap**：`grainCanvas` 补 roughness 通道（同 7319 种子同布局，顺纹缎面抛痕略亮、木节更钝），新导出 `woodGrainRough(0.3)` 与 woodGrain(0.3) 同 repeat 对齐；木面有效粗糙度从平光 0.6/0.7 变为 0.47-0.64 带顺纹变化，衣柜/书架/餐桌/书桌/床架读出漆面缎光。
4. **金属 envMapIntensity**：`matProps` 对 `m.metal` 加 `envMapIntensity 1.5`（场景 environmentIntensity 0.48 不变，金属有效环境反射 +50%）；餐椅/圆几/把手/龙头/灯杆金属件生效。

验证：`tsc` 干净；mtime 稳定确认后串行 `npm run verify` 全绿（自检 + lint + build）；ui-check **52/52**、ui-finishes **19/19** 无回归。性能：漫游 **239fps**（不降级，验收过），静态 183.7fps（余量充足，sheen 物理材质带来约两成渲染开销，仍远超刷新率），拖动 45.2fps——CDP 合成输入指标，落在 perf-notes §8 已记录的双峰噪声带内，开放项（答辩前真人输入复测）不变。

截图（`.preview/`）：

| 镜头 | 文件 | 说明 |
| --- | --- | --- |
| 客厅俯视 before/after | `furn-before-doll.png` / `furn-after-doll.png` | 同构图；远距离差异细微（符合预期，主变化在近景材质） |
| 客厅漫游 before/after | `furn-before-walk.png` / `furn-after-walk.png` | 几乎无差——沙发是实景模型，本步不染不动 |
| 主卧漫游 before/after | `furn-before-bedroom.png` / `furn-after-bedroom.png` | **核心对照**：衣柜木门平光 → 缎面漆光，床品边缘出绒面柔光，把手金属变亮 |
| 皮沙发特写 | `step3-sofa-leather.png` | sofa_02 拉扣皮纹/皮革高光完好，面板「实景模型·保留原始纹理」即本步边界 |
| 落地灯金属特写 | `step3-lamp-metal.png` | 灯杆/底盘环境反射渐变（envMapIntensity 1.5） |
| 床品 sheen 特写 | `step3-bed-fabric.png` | 被子/枕头绒面柔光 + 织纹粗糙度变化 |

边界确认：未动 useScene.ts / check.ts / geometry.ts / README.md / share.ts / types.ts / RightPanel.tsx / FurnitureMesh.tsx / FurnitureModel.tsx / lib/model.ts / RoomShell.tsx；GLTF 资产与 `public/models/**` 零改动；新贴图全部程序化（复用 cache/seededRandom 路线，无新依赖、无大文件下载）。新增脚本 `.preview/step3-closeups.mjs`。

**状态：已定稿（2026-11-24 用户拍板）。阶段 3 写实方向三步（光照与色调、墙地材质、家具材质）全部收口；遗留开放项仅 perf-notes §8 的拖动帧率真人复测（答辩前）。**

**国内版复核（2026-11-24）**：第 3 步改动逐项比对与记录一致（primitives 的 `Surface` sheen 物理材质 / `woodGrainRough` / `fabricWeaveRough` / 金属 `envMapIntensity 1.5`；src/three 文件清单与上一轮备份一致，无多余文件被动）；`npm run verify`、ui-check 52 项、ui-finishes 19 项独立复跑全绿（渲染统计 157 调用 / 10.2 万三角形 / 20 张贴图，余量充足）；卧室 before/after 核心对照、皮沙发/金属/床品三张特写共 7 张截图过目——衣柜漆面缎光与床品绒面柔光真实且克制，实景 GLTF 不染不动符合任务书边界。阶段 3 三步复核至此全部通过，写实方向闭环。一个小提醒：perf-notes §8 目前只追加到第 2 步后的复测数据，第 3 步的 183.7/239/45.2 三项数字记在本文档即可，不必重复补录。

## 国内版并行进度：家具对齐吸附（2026-11-24，国内版执行，已完成）

第 3 步收口后同日开工，P1 最后一项交互功能（7/7）。改动均为国内版所有权文件：geometry.ts（`alignSnapNear` + `ALIGN_SNAP_RANGE` 0.12）、useScene.ts（`alignSnap` 提示状态）、FurnitureMesh.tsx（拖动接入）、ModuleGroup.tsx（粉色对齐参考线）、check.ts（对齐断言块）。不涉及国际版任何文件，与阶段 3 无交集。

- 行为：拖动家具靠近同房间另一件家具时，同侧边（min-min/max-max）或中心线差 0.12m 内自动吸齐，被吸轴亮起贯穿房间的粉色参考线（与墙吸附的青色区分）、文案显示吸上坐标与「已对齐」；未吸轴保持网格落位，不碰朝向不改占地——吸上后差值恒为 0，没有墙吸附那种转向反馈回路。墙吸附优先（0.35m 内只出青线），软饰不参与候选。
- 踩坑两枚：①返回值最初只有吸附线坐标 `value`，min/max 对齐时直接当落位会差半个身位——补 `pos`（家具中心落位坐标，= value ± 半宽）后落位/参考线分离；②TS 闭包内赋值累积变量的控制流窄化会把类型收成 never，改为同作用域循环内赋值规避（wallSnapNear 同款坑）。
- 测试场景两枚坑：目标坐标必须取 0.1 网格点（拖动中有 ITEM_GRID 吸附，非网格点会被吸走差一截）；CDP 直线拖动路径不能穿过高家具（指针射线被沙发截住，家具停止跟随，松手碰撞回弹）——墙优先场景改走南墙路线。ui-snap 场景 B 落点 (−0.8, 1.2) 后边缘与茶几差 0.075 触发新对齐（新功能正确行为），挪到 (−0.8, 0.9) 避开。
- 验收：`npm run verify` 全绿（新断言块：三向边/中线、多候选取最近、超阈值不吸、候选里的自己被跳过、min/max 的 pos 落位）；本机独立 Chrome **20 项对齐验收**全过（`.preview/ui-align.mjs`：中心线吸上+参考线+文案、松手清理、拖离放开、墙吸附优先、min 边对齐落位=线+半宽）；ui-snap 19 项、ui-check 52 项复测无回归。README 已更新（P1 7/7，仅剩多房间扩展）。
- 对第 2/3 步无影响：只改装配模式拖动交互层，不动材质/渲染路径；ui-align 验收时的渲染统计与第 3 步复核一致量级。

国内版本轮到此停止，备份已同步。

## 国际版答复（2026-11-24，任务 C 收口后）

① **surfacePresets 迁移二选一：维持原答复（见上文「国内版正式回复」段首行）：留在 `src/data/surfacePresets.ts` 原文件，由国际版接手维护，不迁入 `materials.ts`。** 理由不变：迁入需同步改 RightPanel.tsx / check.ts 里已落地的 import（国内版红线文件）；墙面/地板选材与家具角色卡是两条选材线，分文件更清晰。第 2、3 步已按此落地（RoomShell 走 `surfaceById`，未知 id 容错实测逐像素通过），后续 plaster/concrete/tile 扩充只动这一个文件。

② **ui-check.mjs 多房间用例：同意国内版追加。** 该文件属 `.preview/*`（国际版所有权），阶段 3 三步均未改动它——只新增了 `lighting-shots.mjs` / `finish-shots.mjs` / `finish-bed-shots.mjs` / `step3-closeups.mjs` 四个独立脚本，与 ui-check 零交集。国内版出多房间样板后可在 ui-check.mjs 直接追加用例，动笔前在本文档登记一行防撞车；国际版近期同样无改 ui-check 的计划，若要改也先打招呼。**双向打招呼约定生效。**

③ 答辩材料已整理：三步 before/after 对照表与帧率汇总表见 [taskC-defense-evidence.md](taskC-defense-evidence.md)，帧率口径与 perf-notes §8 汇总表同源。

## 国际版复核（2026-11-24，多房间验证收口）

国内版多房间收口报告已核：ui-rooms.mjs 为独立新文件（18 项全过、三张截图在档），**ui-check.mjs 未动**（mtime 仍 11-23 18:08），符合双向打招呼约定；国际版所有权文件 mtime 逐一核对，本轮零被动。报告中「等转发」的三件事实际已在上一节「国际版答复」落档完毕，无需转发——国内版直接读本文档即可。答辩动线关系已注明：README「三分钟展示建议」（两居室官方桥段）为主，[taskC-defense-evidence.md](taskC-defense-evidence.md) §4 为材质追问时的专场深讲，两者互补。答辩前共同遗留项仍只有一件：演示机真人手速复测拖动帧率（perf-notes §8 销案）。

## 全屋写实 PBR（2026-11-24，国内版执行层 3 + 数据层，层 1/2 渲染接入待国际版）

**背景**：用户验收现场效果后拍板——「我要写实 PBR（Poly Haven 材质质感），全屋都是这样的，进入房间一看，很真实」。Poly Haven 资产盘点结论：模型库 61 件家具全偏古董做旧风，无现代床/衣柜/马桶/浴缸；贴图库极强（真实扫描 PBR）。用户批准三层方案：**层 1** 墙地真实扫描贴图、**层 2** 全部程序化家具贴真实 PBR、**层 3** 实景模型点睛（宁缺毋滥）。全程 CC0 免版权。

**国内版已完成（本轮）**：

1. **层 3 实景模型 3 件**（只动国内版所有权文件 furniture.ts，管线零改动）：
   - `dining_chair_02`（高背拉扣皮餐椅）→ chair；`coffee_table_round_01`（大理石面圆几）→ side-table；`drawer_cabinet`（现代木抽屉柜，5 mesh）→ bookshelf。
   - `public/models/` 新增 3 目录（gltf+bin+diffuse/nor_gl/arm 贴图五件套），均 1k 档；朝向正常无需 modelRotation。
   - 验收：两居室场景 CDP 截图 3 张（real-01/02/03），餐椅皮革质感立竿见影；tsc 通过。coffee_table_round_01 未在两居室样板出现（该样板没用 side-table），非加载问题。
2. **贴图资产 14 资产 42 张**：`public/textures/polyhaven/<id>/<id>_{diffuse,nor_gl,rough}_1k.jpg`，共 24.8MB，含 sources.json 可补 CC0 记录（格式参照 public/models/sources.json）。
   - 层 1 用：beige_wall_001 / plastered_wall_02 / concrete_wall_005 / wood_floor / terrazzo_tiles；备用：floor_tiles_08（瓷砖）、marble_tiles（大理石）。
   - 层 2 用：white_oak_veneer / black_walnut_veneer_01 / ash_veneer（木纹）、wool_boucle / knitted_fleece（布绒）、fabric_leather_01（皮革）、metal_plate（拉丝金属）。
3. **数据层：surfacePresets.ts 加 `photoTexture?: string` 字段**（值 = 资产 id）。11 个预设已逐条映射：三面白墙共用 beige_wall_001（color tint 区分，真实世界同一款墙刷不同漆）、greige→concrete_wall_005、clay→plastered_wall_02（tint 赤陶色）、四种木地板共用 wood_floor（tint 区分）、terrazzo→terrazzo_tiles、混凝土地→concrete_wall_005。原 `texture` 程序化枚举**保留不动**，作为贴图缺失时的回退。tsc 通过。
   - **登记**：surfacePresets 定案由国际版维护——本字段属层 1 数据准备，接入完成后维护权不变，后续调整仍只动这一个文件。

**层 1/2 渲染接入任务书（国际版所有权文件，请国际版执行）**：

- **层 1（墙地）**：RoomShell.tsx / textures.ts。读 `surfaceById(id)?.photoTexture`，存在时加载三通道 `TextureLoader`（map + normalMap + roughnessMap，anisotropy 建议拉到 8），**color 作为 tint 相乘**（MeshStandardMaterial color × map，白 tint = 贴图原色）；photoTexture 缺省或贴图加载失败时回退现有程序化底图路径，404 不得崩溃。roughnessMap 接入后建议把预设 rough 值作为 roughnessMap 的强度系数或直接以贴图为准，二选一请在回复中注明。
- **层 2（家具）**：primitives.tsx / materials.ts。语义映射建议（具体 role 键名以 types.ts MaterialRole 为准）：wood 系→三张木纹 veneer 按色调就近（浅=oak/中=ash/深=walnut）、fabric 系→wool_boucle 或 knitted_fleece、皮革类→fabric_leather_01、metal→metal_plate。同样 color 染乘色：贴图进 map，palette 色 tint，保留现有角色换色能力（RightPanel 换色必须继续生效）。
- **性能口径**：1k 单张 100–400KB，同材质实例共享 Texture 实例（useTexture 缓存）；接入后跑 `npm run verify`（两版串行约定不变）+ 渲染统计对照 perf-notes §8 基线；截图给用户对照拍板（美术观感最终由用户定）。
- **边界确认**：本轮国内版未动 textures.ts / primitives.tsx / RoomShell.tsx / materials.ts / Viewport.tsx / FurnitureModel.tsx / useScene.ts / check.ts / geometry.ts / README.md / types.ts / share.ts / RightPanel.tsx / FurnitureMesh.tsx；useScene/check/geometry/README 红线本轮仍零改动。

**修复记录（verify 两轮）**：首跑报 5 问题——①bookshelf 材质映射无效 ×4：modelMaterials 键须取 gltf `materials[].name`（drawer_cabinet 五个 mesh 共用一个材质，键就是 `drawer_cabinet`），已删 4 条按 mesh 名误写的映射；②首批素材 11.17MiB 超 10MiB 预算：新 3 件贴图 1k→512 重编码（q4，法线/ORM 视觉无可见损失，复截确认质感在线），总量降至 9.23MiB 过线，check.ts 红线零改动、老 5 件素材未动，降采样已在 sources.json modifications 注明。复跑全绿（43 资源 9.23 MiB）。

**状态：层 3 + 数据层已收口（国内版）；层 1/2 渲染接入任务书已下发待国际版认领。用户拍板标准：进入房间「很真实」。**

## 国际版全屋写实 PBR 执行计划（2026-11-24，已转发；国内版核对反馈）

国际版已认领并给出四阶段计划：冻结基线 → 层 1 墙地三通道异步贴图 → 用户拍板 → 层 2 程序化家具 PBR → 用户拍板 → 整户联调 → 答辩材料。不要求国内版先做层 1。国内版已补 `public/textures/polyhaven/sources.json`（14 资产 / 42 文件 CC0 记录，JSON 与文件完整性校验通过，运行不受影响）。

**国内版核对后请国际版补充/确认（实现约束，不改变四阶段顺序）**：

1. **默认语义变更要更新回归口径**：RoomShell 当前未设置/未知 finishes 走纯色或程序化底图 + 风格色板（L164–175、L270–277）；层 1 改为默认真实贴图后，`finish-shots.mjs` 的 reset / unknown-id 截图不能沿用旧视觉预期。建议明确记为「未设置/未知 id → 默认真实材质 + 风格色板染色」，验收改为回退默认图且染色跟随风格，而不是断言无贴图。ui-finishes 19 项只测 store/UI，不受影响。
2. **三通道必须成组**：repeat clone 时 map / normalMap / roughnessMap 的 repeat、offset、rotation 同步；diffuse 用 SRGBColorSpace，nor_gl/rough 用 NoColorSpace。平均色线性校准只归一化 diffuse 的颜色，不碰法线/粗糙度，最终仍乘 colorOverride/风格色板。normalScale 建议从 0.6 起调。
3. **防异步竞态**：快速切材质、重置、换房间时，旧请求返回不能覆盖当前选择；cache 按 assetId 存整组结果，组件只消费当前 assetId（或加 request token）。失败缓存与卸载时只释放本实例 clone，不 dispose 共享 Source/源材质。
4. **真实贴图米制单元要单独标定**：地板 planeGeometry 已有米制 UV，但程序化 floorRepeat 的 wood 3.6×1.44m / tile 2.4m 不是 Poly Haven 资产的物理单元；按截图校准板宽后再定 repeat，不直接沿用旧 unit。墙仍是 rbox UV，先截图看侧边/顶面绕纹，若明显再议独立墙皮（会涉及几何，超出本轮只改材质注入点的边界）。
5. **层 2 路径与皮革颜色**：materials.ts 的完整路径是 `src/data/materials.ts`（材质卡数据，grain 当前只有 wood/fabric/stone/null），可在 MaterialPreset 加 `photoTexture?: string`，由 primitives.tsx 的 tones/matProps 消费；无需新建 src/three/materials.ts。皮革内部语义只决定贴图，颜色仍从原 role 的 palette/colorOverride 取，避免换色失效；accent 不整体贴皮（国际版原计划已识别，此处只把颜色约束写死）。
6. **降档保留原图**：性能超预算先降 anisotropy；若需 512，下载/生成到独立 512 路径，不覆盖 public/textures/polyhaven 现有 1k 原图，便于回退与 before/after 对照。README 红线确认：国际版只提供文案、不碰 README；接入验收后由国内版改并登记。

## 国际版全屋写实 PBR 层 1 执行回报（2026-11-25，完成待用户拍板）

**状态**：层 1 墙地真实 PBR 已完成并停在验收门槛；**未进入层 2 家具 PBR**。README 未由国际版修改，GLTF 模型管线与 `public/models/**` 未动。

### 实现落点

1. **成组加载与缓存**（`src/three/textures.ts`）：按 `assetId` 缓存 diffuse/nor_gl/rough 三通道整组 Promise；diffuse 用 sRGB，法线/粗糙度用线性；`normalScale = 0.6`。组件只订阅当前 `assetId`，快速切换时旧请求不会覆盖当前选择。
2. **UV 与共享 Source**：三通道 repeat/offset/rotation 量化后共用同一组变换键；clone 共享 `Source`，卸载不 dispose 源贴图。按 Poly Haven `info.dimensions` 标定真实米制单元：beige_wall_001 3.00m、plastered_wall_02 2.23m、concrete_wall_005 1.15m、wood_floor 1.70m、terrazzo_tiles 2.00m。
3. **颜色校准**（`src/three/textures.ts`）：diffuse 16×16 样本转线性后取平均，目标风格色/预设色除以该平均得到 tint；最终仍是 `material.color × map`，法线与粗糙度图不参与颜色校准。真实照片接管后 `roughness = 1`，以粗糙度图为准。
4. **默认与显式语义**（`src/three/RoomShell.tsx`）：未设置/未知 finishes→默认真实墙地 + 风格染色；普通房默认 wood_floor，石质/湿区默认 terrazzo_tiles；显式色卡按 `photoTexture` 选真实资产。加载中/失败保留原程序化底图路径。
5. **整组回退修复**：专项回归发现从已加载真实墙切到失败资产时，R3F 不会用 `undefined` 清掉旧 normal/roughness，出现“半组回退”。已在材质注入点显式传 `null`，map/bump/normal/roughness 现在一起清除；最小复现与专项回归均确认修复。
6. **性能取舍**：三通道 anisotropy 从 4 降到 2；未生成 512 副本，1K 原图保持不变。

### 验收结果

- `npm run verify`：通过（tsc、资源/几何/摆放/分享自检、生产构建）。
- 浏览器回归：墙地 UI **19/19**、主交互 **52/52**、多房间 **18/18**。
- 层 1 专项 **10/10**：默认真实材质与风格染色、未知持久化 id、重置、三通道色彩空间/UV 同步、clone 共享 Source、快速切换竞态、请求去重、任一通道失败整组回退、水磨石/混凝土切换、刷新缓存。
- 四组受控对照已生成，详见 [taskC-defense-evidence.md](taskC-defense-evidence.md) §5：整户俯视、橡木地板近景、水磨石近景、清水灰墙+混凝土地近景。前图屏蔽真实贴图走程序化，后图加载真实 PBR，场景与镜头一致。

### 性能记录（Chrome 158，连续三次中位数）

| 场景 | 真实 PBR | 同代码程序化回退对照 |
| --- | --- | --- |
| 静态俯视 | 143.2fps | 176.3fps |
| 漫游按住 W | 201.0fps | 234.6fps |
| CDP 合成拖动 | 24.3fps | 19.4fps |

静态/漫游仍远超 60Hz；拖拽低值在同代码程序化对照组中同样出现，不能归因于层 1。完整原值、加载/纹理/堆与 Chrome 158 对旧 Chrome 157 基线的口径差异见 [perf-notes.md](perf-notes.md) §9。显存已补测 Windows GPU 进程计数器（D 组长驻场景三次中位数 Dedicated 460.77MiB / Shared 12.79MiB），但这是浏览器 GPU 进程总量、非 PBR 贴图精确增量，原始数据与局限已登记，不冒充对照结论。答辩前真人手速拖动复测仍是开放项。

### 交给国内版的 README 文案（国际版不落笔）

> 墙面与地板接入 Poly Haven CC0 真实扫描 PBR 材质，包含颜色、法线与粗糙度三通道；未单独选材时跟随全屋风格，贴图加载失败会自动回退到程序化材质，不影响继续编辑。

**下一步**：等用户看完四组对照并拍板；批准后才进入层 2 `src/data/materials.ts` / `primitives.tsx` 的家具 PBR。

## 国内版层 1 复核（2026-11-25，静态核对完成，动态复测待串行窗口）

用户已告知国际版开始层 2；国内版先做只读核对，`npm run verify` 与浏览器复测按双线约定暂未运行，避免与国际版写入撞车。

- **文件边界**：层 1 期间 `src/` 仅 `textures.ts`（03:36）与 `RoomShell.tsx`（03:51）变更；`src/data/materials.ts` / `primitives.tsx` 仍为层 1 前 mtime。GLTF 管线与 README 未动，符合任务书。
- **实现核对**：成组 Promise 缓存、失败缓存、`useSyncExternalStore` 按 assetId 订阅、三通道 colorSpace/UV 同步、clone 共享 Source、diffuse 平均色线性校准、`roughness=1`、`normalScale=0.6`、真实米制单元、默认/未知 id 回退均与任务书和国内版 6 点反馈一致。五个资产的 `info.dimensions` 已逐一用 Poly Haven API 复核，与 `PHOTO_UNITS` 的 3.00 / 2.23 / 1.15 / 1.70 / 2.00m 一致。国际版专项 10/10、UI 19/19、多房间 18/18 的证据已审阅。
- **视觉核对**：四组 after 截图已过目，木纹板缝、奶油墙、水磨石骨料与混凝土云斑均可辨，质感方向正确。待低角度复核一处细节：地板侧边使用 `resolvedFloorColor` 但无 map，顶面是 `resolvedFloorColor × map`，侧边平均色可能偏亮；不阻断层 1 方向，动态验收时确认。
- **README 收尾**：国际版按约定未修改 README；国内版已把其提供的墙地 PBR 文案写入 [README.md](../README.md)，并同步当前八款模型、PBR 三通道、来源记录与性能未达标事实，避免继续写成“地板仅为程序纹理/五款模型”。README 为本轮唯一修改的国内版红线文件，mtime 与内容均已登记；其他红线未动。
- **性能口径**：按 `.preview/pbr1-final-perf-{1,2,3}.json` 与 control 三次中位数，静态 143.2 vs 176.3fps（下降 18.8%）、漫游 201.0 vs 234.6fps（下降 14.3%）、CDP 拖动 24.3 vs 19.4fps。绝对帧率仍高，但**未达到原定静态/漫游下降不超过 10% 的目标**；需用户决定接受例外并在层 2 联调统一考核，还是暂停层 2 先优化。不能仅用「远超 60Hz」替代目标达成结论。
- **快照**：层 1 代码、文档与全部 pbr1 证据已保存到 `F:/QoderProjects/backup-house-decor-2026-11-23/layer1-snapshot-2026-11-25/`，便于层 2 改动后对照与回退。
- **回归脚本补强**：原回退用例用整机 offline，不能证明“只有一个通道坏”。已改为仅屏蔽 `plastered_wall_02` 的 roughness URL，并断言 diffuse/nor_gl 返回 200、roughness 触发 loadingFailed、墙面三通道整组回退；`node --check` 通过。此脚本改动尚未动态执行，现有 10/10 仍是原证据，独立复测时以新版结果为准。

**状态：层 1 视觉/功能证据通过国内版静态复核；性能目标待用户拍板，独立 verify/回归/性能复测待串行窗口。**

## 国内版层 1 动态验收（2026-11-25，串行窗口）

用户确认给窗口后，国内版按串行约定执行完毕，层 1 动态验收通过：

- `npm run verify` 全绿：类型检查、自检与生产构建全部通过；模型素材仍为 43 个资源、9.23 MiB。
- `.preview/pbr1-check.mjs` 10/10 全过。单通道失败用例补上网络取证：diffuse / nor_gl 返回 200，roughness 触发 loadingFailed，墙面整组回退到程序化材质。
- 配对性能中位数（photo / 对照各 3 轮）：静态 **181.7 vs 179.9fps**（+1.0%）、漫游 **229.4 vs 228.2fps**（+0.5%）、CDP 拖动 **17.8 vs 17.8fps**，draw call 均 69。原定 10% 上限在这轮复测口径下已满足，此前 143.2/201.0fps 的下降幅度未在本轮复现。
- 用户已选择“接受例外，继续层 2”；本轮复测结果反而更宽松，性能例外不再需要按原数字维持。
- 低角度地板侧边复核暂未得到清晰可见的侧边暴露面，未构成阻断项；层 2 联调时可继续顺带观察。
- `README.md` 已按国际版文案落笔并同步性能复测数字；层 1 快照与文档已同步到 `F:/QoderProjects/backup-house-decor-2026-11-23/layer1-snapshot-2026-11-25/`。

## 国际版全屋写实 PBR 层 2 执行回报（2026-11-25，完成待用户拍板）

**状态**：层 2 程序化家具真实 PBR 已完成并停在验收门槛；**未进入层 3**。README 未由国际版修改，GLTF 模型管线与 `public/models/**` 未动。

### 实现落点

1. **材质数据映射**（`src/data/materials.ts`）：`MaterialPreset` 增加可选 `photoTexture`，新增 `furniturePhotoTexture(role, color)`。先精确匹配 role+材质卡颜色，再回退角色默认资产；任意自定义色仍使用角色默认 PBR，并按 diffuse 线性均值校准 tint，因此现有 `colorOverride`、风格色板和 UI 换色继续生效，无需改 store/share/types/RightPanel/check。
2. **资产语义**：oak/teak/maple→`white_oak_veneer`，ash→`ash_veneer`，walnut→`black_walnut_veneer_01`；默认布、`fabricAlt`、`accent`→`knitted_fleece`，burlap→`wool_boucle`；metal→`metal_plate`；皮革仅餐椅坐垫和靠背→`fabric_leather_01`。`accent` 保持织物，不整体贴皮。
3. **三通道与实例共享**（`src/three/textures.ts`）：复用层 1 的整组 Promise 缓存和 `usePhotoSurface`；diffuse 为 sRGB，nor_gl/rough 为线性；同 asset 的基础 Texture 与 Source 共享，不同 repeat 只 clone UV；任一通道失败整组回退并显式清空旧 normal/roughness。1K 原图 repeat 保持 `[1,1]`，anisotropy 为 2。
4. **家具调参**（`src/three/primitives.tsx`）：木 repeat `[2.4,2.4]`、normalScale 0.30–0.35；布 `[5,5]`、0.22–0.24；皮革 `[1.4,1.4]`、0.32；地毯 `[7,5]`、0.18；金属 `[6,6]`、0.06。真实照片接管后 roughness=1，以 roughnessMap 为准。
5. **金属伪色修正**：`metal_plate` 是偏锈蚀的菱形钢板而非中性拉丝金属，线性均值导致奶油风金属 tint 超过 1。仅对金属 tint 逐通道封顶 1，并降低 repeat/normalScale；层 1 与其他家具角色的 tint 逻辑未改，厨房近景青/洋红高光已消失。
6. **GLTF 边界**：`FurnitureModel.tsx`、`lib/model.ts`、`public/models/**` 零改动；专项回归直接验证 sofa_03 仍使用原模型 map，家具 PBR 不注入 GLTF 路径。

### 受控 before/after

`.preview/pbr-layer2-shots.mjs` 可复现。两组始终屏蔽 `*/models/*` 以强制程序化家具；前图再屏蔽 7 个层 2 资产，后图加载家具 PBR；层 1 真实墙地两组都开启，场景、镜头、色卡一致。

| 组 | 场景与看点 | 程序化家具前 | 家具真实 PBR 后 |
| --- | --- | --- | --- |
| A | 奶油风两居室俯视：默认木、布、金属与地毯接入真实纹理 | ![before](../.preview/pbr2-control-before-a-living-doll.png) | ![after](../.preview/pbr2-control-after-a-living-doll.png) |
| B | 客厅漫游近景：木纹、织物与金属表面细节 | ![before](../.preview/pbr2-control-before-b-living-walk.png) | ![after](../.preview/pbr2-control-after-b-living-walk.png) |
| C | 主卧漫游：衣柜/床架木纹与床品织物 | ![before](../.preview/pbr2-control-before-c-bedroom-walk.png) | ![after](../.preview/pbr2-control-after-c-bedroom-walk.png) |
| D | 厨房漫游：餐椅坐垫/靠背皮革与金属件 | ![before](../.preview/pbr2-control-before-d-kitchen-walk.png) | ![after](../.preview/pbr2-control-after-d-kitchen-walk.png) |

### 验收结果

- `npm run verify`：通过（tsc、资源/几何/摆放/分享自检、生产构建，603 模块）。
- 层 2 专项 **15/15**：GLTF 原材质隔离、role+颜色映射、默认木/布/金属/皮革、皮革仅餐椅两块、皮革不破坏 accent 配色、三通道色彩空间/UV 同步、clone 共享 Source、请求去重、材质卡精确切换、自定义色 tint、工业风默认色、异步竞态、最终选择稳定、原图不被改写、单通道失败整组回退。
- 既有回归：主交互 **52/52**、存档分享 **17/17**、层 1 专项 **10/10**；本轮未改交互、存储、分享或墙地逻辑。
- 匹配性能三轮中位数：静态 **97.4 vs 87.7fps**、CDP 拖动 **11.9 vs 10.8fps**、漫游 **89.2 vs 119.8fps**。静态/拖动不低于对照；漫游中位数低约 25.6%，但 PBR 三轮 169.7 / 83.3 / 89.2fps 波动很大，不能按这组数据直接宣布漫游无降级。建议国内版串行独立复测。
- 全新 Chrome 进程 GPU 进程计数器：PBR Dedicated **279.98MiB** / Shared **5.60MiB**；对照 **259.66MiB** / **8.10MiB**；合计约 **+17.82MiB**。这是整个 GPU 进程容量样本，不是 PBR-only VRAM，原始数据与局限见 `.preview/pbr2-gpu-memory.json`。
- 加载中位数：画布 PBR 8.27s、对照 7.75s；材质就绪 PBR 8.09s、对照 7.52s。开发服务模块转换开销不变，生产构建另行验收。

完整原值、P95、draw call/纹理/堆与复测命令见 [perf-notes.md](perf-notes.md) §10；答辩用对照与数字见 [taskC-defense-evidence.md](taskC-defense-evidence.md) §6。

### 交给国内版的 README 文案（国际版不落笔）

> 程序化家具接入 Poly Haven CC0 真实扫描 PBR 材质，包含颜色、法线与粗糙度三通道；木、布、金属和餐椅皮革按角色自动匹配，用户换色与风格色板仍然生效，贴图加载失败会自动回退到程序化材质。实景 GLTF 家具继续保留模型自带材质与原始贴图。

**边界确认**：未动 useScene.ts / check.ts / geometry.ts / README.md / share.ts / types.ts / RightPanel.tsx / FurnitureMesh.tsx / FurnitureModel.tsx / lib/model.ts / RoomShell.tsx；`public/models/**` 与层 1 墙地资产零改动。新增/调整仅限国际版所有权文件与 `.preview/*` 测试材料。

**下一步**：等用户看完四组对照并拍板；批准前不进入层 3 实景模型点睛。

## 国内版层 2 独立验收（2026-11-25，串行窗口）

**结论：功能与视觉方向通过；漫游性能达标；静态性能未达原定 10% 上限，需国际版优化后复测。层 3 不提前开始。**

### 功能与边界

- `npm run verify` 全绿；层 2 专项 **15/15**、层 1 专项 **10/10**、主交互 **52/52**、存档分享 **17/17**、墙地材质面板 **19/19**、多房间 **18/18**。
- 只读核对确认：层 2 生产改动仍限于国际版所有权文件 `src/data/materials.ts` / `src/three/primitives.tsx` / `src/three/textures.ts`；`FurnitureModel.tsx`、`lib/model.ts`、`public/models/**` 与 GLTF 原始贴图未动。
- 国内版本轮只改 `README.md` 与验收脚本 `.preview/perf-check.mjs` / `.preview/cdp.mjs`，未替国际版改家具渲染实现。CDP 脚本补充“导航中执行上下文切换”自动重试；性能脚本补充前台校验、必需资产就绪、着色器预编译、后台限帧拒绝及正式采样前清理网络屏蔽。
- 四组受控对照已由国内版重拍并逐张过目：`.preview/pbr2-domestic-{a,b,c,d}-*.png` 与 `.preview/pbr2-domestic-control-{a,b,c,d}-*.png`。木纹方向与比例、织物粗糙度、餐椅皮革范围、金属配色均正常；远景差异克制，近景材质是主要收益。最终美术取舍仍由用户拍板。

### 干净性能复测

环境：RTX 4060 Laptop、Chrome 158、1440×900、DPR 1、Vite 开发服务、禁缓存。`furniture-photo` 与 `furniture-control` 均屏蔽 `*/models/*`，强制同一程序化家具几何；两组保留层 1 墙地 PBR，对照只额外屏蔽层 2 的 7 个家具资产。每轮对照先、PBR 后，连续三轮；正式页等待必需资产就绪并 `gl.compileAsync` 后采样，所有采样点均记录 `hasFocus=true`、`visibility=visible` 与非零 canvas 尺寸。

| 场景 | PBR 三次 FPS | PBR 中位数 | 对照三次 FPS | 对照中位数 | 差值 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| 静态俯视 | 146.0 / 136.5 / 115.9 | **136.5fps** | 159.1 / 153.1 / 162.3 | **159.1fps** | **-14.2%** | 未达 10% 上限 |
| 漫游按住 W | 228.4 / 219.6 / 194.5 | **219.6fps** | 231.8 / 226.6 / 206.0 | **226.6fps** | **-3.1%** | 达标 |
| CDP 合成拖动 | 15.4 / 12.6 / 10.6 | **12.6fps** | 16.3 / 15.2 / 11.6 | **15.2fps** | -17.1% | 仅作 A/B，不作真人结论 |

- 静态逐轮差值为 -8.2% / -10.8% / -28.6%，三轮均为负；P95 中位数 **12.5 vs 8.4ms**。这不是单次异常，应按真实静态采样开销处理。
- 漫游中位数达标，但 P95 中位数 **8.3 vs 4.3ms**，优化静态时需顺带观察长尾，不能只报中位数。
- draw call 与几何完全一致：装配两组均 195 calls / 46,466 triangles / 91 geometries；漫游后均 102 calls / 22,816 triangles / 98 geometries。预编译后纹理统计 PBR 29→35、对照 20→26。
- 早期正序与反转顺序报告中，`pbr2-domestic-reverse-photo-1.json` 和 `pbr2-domestic-reverse-control-2.json` 出现严格 1 秒/帧节流，已排除，不参与最终中位数；其余旧报告缺少前台可见性与节流拒绝证据，只作噪声背景。
- 原始报告：`.preview/pbr2-domestic-clean-{photo,control}-{1,2,3}.json`；汇总：`.preview/pbr2-domestic-perf-summary.json`；完整口径见 [perf-notes.md](perf-notes.md) §10。

### 交回国际版的优化任务

1. 只优化层 2 程序化家具静态采样开销，保持木/布/金属/餐椅皮革映射、换色、回退与 GLTF 零改动。
2. 优先尝试降低家具贴图 anisotropy；如需 512，生成独立副本，不覆盖 `public/textures/polyhaven/**` 的 1K 原图。
3. 用同一 `perf-check.mjs` 的 `furniture-photo` / `furniture-control` 各跑三轮，目标是静态与漫游中位数下降均不超过 10%，draw call 不增加。
4. 优化后重跑 `npm run verify`、层 2 专项 15 项与四组截图；README 仍由国内版落笔。

**快照**：源码、脚本、回归结果、八张国内版对照截图与正反/干净性能原值已保存到 `F:/QoderProjects/backup-house-decor-2026-11-23/layer2-snapshot-2026-11-25/`，验收脚本与截图同步到 `preview-backup/`。

## 国内版层 3 演示收尾（2026-11-26）

**结论：用户批准层 2 现状后，三件已接入实景模型完成样板展示收尾与回归；不新增模型，静态性能优化仍归国际版。**

- 生产改动仅 `src/data/roomSamples.ts`：标准客厅 `living-m` 新增 `at('side-table', 1.25, 0.2)`。两居室、三居室和单客厅展示均使用该样板，因此小圆几会默认出现；候选位置 `(1.2, 1.3)` 碰撞失败，`(1.25, 0.2)` 通过且近景自然。
- `chair → dining_chair_02`、`side-table → coffee_table_round_01`、`bookshelf → drawer_cabinet` 三件模型原已接入，本轮不改 `furniture.ts`、`FurnitureModel.tsx`、`lib/model.ts`、`public/models/**` 或国际版材质/渲染文件。
- `npm run verify` 全绿；复跑主交互 **52/52**、多房间 **18/18**、层 2 专项 **15/15**、层 1 专项 **10/10**。层 1 首次复跑因上层 2 故障模拟遗留的 CDP 网络拦截而 boot timeout，清空 `Network.setBlockedURLs` 后独立重跑 10/10，非生产回归。
- 当前截图已逐张过目：`.preview/layer3-20261126-01-twobed.png`（整户）、`02-dining.png`（餐椅）、`03-bookshelf.png`（书架）、`04-side-table.png`（圆几特写）。两居室场景识别到餐椅 6 个、书架 10 个、圆几 1 个模型节点/材质实例。
- `.preview/ui-realmodels.mjs` 增加模型就绪等待、默认圆几识别和同帧画布特写。圆几特写机位必须在客厅内部；初次墙外机位被墙体遮挡，已改为 `(-2.2, 1.5, 2.0)` 方向并直接渲染同一帧，避免入场相机补间覆盖截图。此改动只在验收脚本，不改变用户操作相机。
- 层 2 静态 -14.2% 的开放项不变；层 3 演示收尾不代表该性能项已关闭。用户最终美术确认与演示机真人手速拖动复测仍待完成。
- 本轮源码、文档、验收脚本、四张层 3 截图与两层 PBR 结果已保存到 `F:/QoderProjects/backup-house-decor-2026-11-23/layer3-snapshot-2026-11-26/`，验收材料同步到 `preview-backup/`。

## 国际版层 2 静态采样优化回报（2026-11-26，交回国内版复测）

**状态**：最小优化已完成，verify、层 2 专项与优化后三轮性能均通过；本轮静态/漫游相对同几何对照满足 10% 上限。README 未由国际版修改，未进入其他层，未改国内版负责文件。

### 改动清单

| 文件 / 证据 | 本轮改动 | 未改变 |
| --- | --- | --- |
| `src/three/textures.ts` | 新增 7 个家具资产集合；家具 diffuse / nor_gl / rough 的 anisotropy 设为 1 | 层 1 仍为 2；1K URL、色彩空间、缓存、clone、tint、回退不变 |
| `.preview/pbr2-check.mjs` | 第 14 项增加家具 anisotropy=1 与原图 UV 不变断言 | 其余 14 项与失败模拟口径不变 |
| `.preview/pbr2-aniso1-{a,b,c,d}-*.png` | 新增优化后四组截图 | 场景、镜头、色卡、家具几何不变 |
| `.preview/pbr2-control-after-{a,b,c,d}.png` | 更新为 anisotropy=1 的正式 after 图 | before 图未动；旧 after 另存为 `pbr2-aniso2-{a,b,c,d}.png` |
| `.preview/pbr2-opt-{baseline,aniso1}-{photo,control}-{1,2,3}.json` | 保留层 3 合入后优化前基线与优化后三轮原始报告 | `perf-check.mjs` 本轮未改 |

7 个家具资产为 `white_oak_veneer`、`black_walnut_veneer_01`、`ash_veneer`、`wool_boucle`、`knitted_fleece`、`fabric_leather_01`、`metal_plate`。**未生成 512 副本，未覆盖 1K 原图**；家具映射、换色、单通道失败整组回退、异步竞态隔离与 GLTF 模型行为均保持原样。

### 验证与性能

- `npm run verify`：通过。
- 层 2 专项：**15/15、0 失败**，测量时间 `2026-11-25T17:21:54.251Z`，结果见 `.preview/pbr2-check-results.json`。
- 四张优化后截图逐张过目：木纹、织物、皮革与金属表面没有明显锯齿、材质错配、皮革外溢或颜色回归。正式 after 已替换，旧 anisotropy=2 图保留。
- 同几何三轮中位数：

| 场景 | 家具 PBR | 同几何对照 | 中位数比 | P95 中位数（PBR / 对照） | 判定 |
| --- | --- | --- | --- | --- | --- |
| 静态俯视 | **135.0fps** | **134.5fps** | **+0.4%** | 8.5 / 8.5ms | 满足 10% 上限 |
| 漫游按住 W | **202.3fps** | **193.8fps** | **+4.4%** | 8.4 / 8.4ms | 满足 10% 上限 |
| CDP 合成拖动 | **14.6fps** | **12.4fps** | +17.7% | 129.1 / 133.2ms | 首轮离群，仅作 A/B |

PBR 静态原值 145.7 / 135.0 / 125.7fps，对照 143.2 / 134.5 / 130.6fps；PBR 漫游 202.3 / 203.3 / 190.7fps，对照 193.8 / 187.5 / 194.7fps。装配 draw call 两组均 201、漫游后均 105，几何分别为 47,010 / 23,088 triangles，未增加。完整原值、加载、纹理与统计见 [perf-notes.md](perf-notes.md) §11。

### 必须保留的局限

1. 优化前的国际版基线是静态 **134.0 vs 135.8fps（-1.3%）**，没有复现国内版上一轮 -14.2%；本轮不能把 +0.4% 全部解释为 anisotropy 的因果收益，也不能宣称绝对 FPS 已提升。
2. 拖动 PBR 首轮 66.3fps / P95 66.6ms 明显离群，后两轮 13.0 / 14.6fps、P95 约 129–138ms。不能把中位数 +17.7% 当稳定优化收益；真人手速拖动仍待复测。
3. anisotropy 不减少贴图字节或显存。本轮 GPU 进程显存未重测，上一轮 +17.82MiB 仍是 anisotropy=2 时期样本。加载中位数 PBR 6.960 / 6.345s（画布 / 材质就绪），对照 6.232 / 5.845s，没有加载收益。
4. photo-1 首次因页面失前台被脚本拒绝，前台化后重跑并采用 `2026-11-25T17:33:27.562Z` 的有效报告；无节流数据进入中位数。

### 交给国内版的 README 文案（国际版不落笔）

> 家具真实 PBR 继续使用 1K CC0 原图，仅将家具贴图各向异性由 2 降为 1，墙地贴图仍为 2。优化后同几何三轮复测中，静态与漫游中位数分别为 135.0 / 202.3fps，对照为 134.5 / 193.8fps，draw call 不增加；该结果满足本轮 10% 上限，但受机器负载波动影响，不作为绝对帧率提升承诺。

**请国内版接手**：在串行窗口独立复跑 verify、层 2 专项和相同三轮性能，确认当前快照仍满足目标；README 由国内版结合复测结果更新。国际版到此停在层 2 优化交付门槛。

## 层 3 最终美术确认回报（2026-11-26，用户反馈后重开）

**结论：用户视觉验收未通过，旧“通过 / 冻结美术”结论撤回。** 当前截图只证明了模型和材质技术状态，不能证明整户已达到写实观感。

- 家具：`furniture.ts` 31 个规格中仅 8 个配置 GLTF；餐桌、书桌、餐边柜、衣柜、床、橱柜、冰箱、洗手台等仍为程序化体块。层 2 PBR 改变表面响应，不改变轮廓、接缝、五金和软包造型，所以很多家具看上去变化很小。
- 门：`RoomShell.tsx:337` 只画两根门套，没有门板、把手、铰链、门槛、门缝阴影或开合规则；这是当前“门没处理好”的直接代码原因。
- 材质：程序化家具接入 7 张真实 PBR；GLTF 在 `lib/model.ts:23` 克隆原材质并改色，不重新映射层 2 贴图。写实模型与简模家具混排，进一步放大不一致。
- 光照：`Viewport.tsx:123` 的接触阴影只在 doll 模式启用，walk 和拖动时关闭；漫游缺少稳定脚下接触，灯光也偏棚拍而非真实窗向光。
- 证据：四张截图及 SHA-256 保留在 `.preview/layer3-final-art-results.json`，状态改为 `needs-improvement` / `reopen-layer3-art`；技术检查仍保留，但不再作为美术通过依据。

**建议改造顺序**：① 门板、把手、铰链、门槛与门墙交接；② 床、衣柜、餐桌、餐边柜、书桌、橱柜等大面积家具替换或增强；③ 统一模型/简模细节密度；④ 漫游接触阴影与窗向光照；⑤ 重拍全户、漫游和近景验收。涉及 `geometry.ts`、`useScene.ts`、`ModuleGroup.tsx`、`FurnitureMesh.tsx`、`App.tsx` 等国内版文件时先协调，不在本轮直接改生产源码。

**剩余事项**：层 3 写实化返工、GPU 显存复测、三分钟展示彩排；美术开放项保持开启。

## 国内版独立复测国际版 anisotropy=1 优化（2026-11-26）

**结论：当前优化快照通过功能与三轮中位数性能门槛；静态波动明显，只可表述为“满足本轮上限”，不可表述为绝对帧率提升。**

- 差异核对：相对 `layer3-snapshot-2026-11-26`，生产代码仅 `src/three/textures.ts` 新增 7 个家具资产集合并将家具 anisotropy 设为 1；层 1 墙地仍为 2。`materials.ts`、`primitives.tsx`、`roomSamples.ts` 与快照一致，1K 原图、GLTF 与国内版文件未改。
- 功能：`npm run verify` 全绿；清空上一轮故障模拟遗留网络拦截后，层 2 专项 **15/15**。第 14 项确认 7 个家具资产 anisotropy=1、repeat `[1,1]`、offset/rotation 与色彩空间不变。
- 视觉：国内版逐张复核 `pbr2-aniso1-{a,b,c,d}-*.png` 四张优化后截图，未发现明显锯齿、材质错配、皮革外溢或颜色回归。
- 性能：同一 RTX 4060 Laptop、Chrome 158、1440×900、DPR 1、禁缓存；每轮对照先、PBR 后，串行三轮。所有采样点前台可见，完成材质就绪与 `gl.compileAsync`，无 1fps 节流样本。

| 场景 | PBR 三次 FPS | PBR 中位数 | 对照三次 FPS | 对照中位数 | 中位数比 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| 静态俯视 | 88.7 / 115.3 / 112.7 | **112.7fps** | 103.0 / 94.0 / 125.9 | **103.0fps** | **+9.4%** | 中位数达标，波动大 |
| 漫游按住 W | 136.9 / 185.2 / 186.1 | **185.2fps** | 137.7 / 181.6 / 197.4 | **181.6fps** | **+2.0%** | 达标 |
| CDP 合成拖动 | 8.2 / 11.5 / 11.8 | **11.5fps** | 9.5 / 8.3 / 12.9 | **9.5fps** | +21.1% | 仅作 A/B |

- 静态逐轮差值 **-13.9% / +22.7% / -10.5%**，两组绝对帧率都受机器负载明显影响；P95 中位数 PBR/对照为 **12.5/12.6ms**。中位数通过不代表每轮都稳定，也不能把 +9.4% 全部归因于 anisotropy。
- 漫游逐轮差值 **-0.6% / +2.0% / -5.7%**，P95 中位数均为 **8.4ms**。
- draw call 与几何不增加：装配两组均 **201 calls / 47,010 triangles / 94 geometries**；漫游后均 **105 calls / 23,088 triangles / 101 geometries**。纹理 PBR 29→35、对照 20→26。
- 加载中位数 PBR 画布/材质就绪 **7.417/6.841s**，对照 **8.630/8.067s**；开发模式加载波动较大，不作为 anisotropy 的加载收益。
- 原始报告：`.preview/pbr2-domestic-opt-{photo,control}-{1,2,3}.json`；汇总：`.preview/pbr2-domestic-opt-perf-summary.json`。README 已由国内版更新。
- 当时仍开放：演示机真人手速拖动复测、GPU 显存复测、层 3 最终美术确认；真人复测已在本文后续「国内版真人手速拖动复测」节完成。anisotropy 不减少贴图字节或显存，不能沿用旧显存差值作为优化后结果。
- 本轮源码、更新后的 README/协商/性能/答辩文档、专项结果、四张优化截图、六份性能原值与汇总已保存到 `F:/QoderProjects/backup-house-decor-2026-11-23/layer2-opt-snapshot-2026-11-26/`，验收材料同步到 `preview-backup/`。

## 国内版真人手速拖动复测（2026-11-26）

**结论：anisotropy=1 优化快照的演示机真人交互记录已完成，此前“答辩前真人手速复测”开放项关闭。** 本轮只新增 `.preview/human-drag-check.mjs`、正式报告与截图，并更新国内版文档；生产源码、国际版渲染实现和原比赛站点均未改动。

- 输入来源：用户操作真实鼠标；录制器正式阶段不派发鼠标或键盘输入，只接收 `isTrusted=true`、`pointerType='mouse'`。家具按右→左→右拖动三人沙发 3 次，漫游按左→右→左转头 3 次。
- 结果：家具 3/3、漫游 3/3，全部有效且实际操作生效。家具中位数 **136.6fps**、P95 **29.1ms**、最坏帧 **41.8ms**；漫游中位数 **236.4fps**、P95 **4.3ms**、最坏帧 **12.6ms**；均无超过 50ms 的帧。
- 完整性：六次手势均前台可见，无异常事件、无录制器错误，原方案已恢复；6 个模型资源加载成功、失败数 0，正式操作前完成着色器预编译。报告语法与字段/生效性断言全部通过。
- 口径：原项目未约定真人 FPS 合格线，不伪造通过线；这是 RTX 4060 Laptop、Chrome 158、1440×900、DPR 1 的单机单轮记录，不是跨机器保证。CDP 合成的 11.5fps 不参与真人结论。
- 证据：`.preview/human-drag-results-20261126.json`、`.preview/human-drag-ready.png`；方法与局限见 `docs/perf-notes.md` §12。README 与答辩材料已同步。
- 备份：源码、文档、录制脚本、正式报告与启动截图保存到 `F:/QoderProjects/backup-house-decor-2026-11-23/human-drag-snapshot-2026-11-26/`，验收材料同步到 `preview-backup/`。

仍开放：GPU 显存复测、层 3 整体写实观感返工与三分钟展示彩排；本轮不继续扩充模型。
