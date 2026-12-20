# 任务 C 答辩材料：写实三步对照与帧率（2026-11-24 用户拍板定稿）

> 写实方向：用户对照 AI 示意图拍板（目标观感 `.preview/style-refs/mock-realistic.png`），三步逐步交付，每步 before/after 截图过目后才进下一步。
> 过程记录与文件边界见 [taskC-negotiation.md](taskC-negotiation.md)；测量方法与口径见 [perf-notes.md](perf-notes.md)（本文件第 3 节与其 §8 汇总表同源）。
> 所有截图在 `.preview/`，可由 `lighting-shots.mjs` / `finish-shots.mjs` / `finish-bed-shots.mjs` / `step3-closeups.mjs` / `pbr-layer1-shots.mjs` 一键复现；层 1 专项回归为 `pbr1-check.mjs`。

## 1. 三步改动一览

| 步骤 | 动的文件 | 改了什么 | 视觉收益 |
| --- | --- | --- | --- |
| ① 光照与色调 | `Viewport.tsx` | 环境光 0.35→0.48；冷向补光 0.55@高度8.5；装配俯视加 ContactShadows 接触阴影（漫游/拖动不渲染，零帧率损失） | 家具落地感、暗部过渡 |
| ② 墙地材质 | `textures.ts` + `RoomShell.tsx` | plaster / concrete 程序化底图（凹凸+粗糙度通道）；墙面/地板按 `surfaceById` 注入用户选材；未知 id 容错 | 抹痕/板缝/模板缝可读 |
| ③ 家具材质 | `textures.ts` + `primitives.tsx` | 布面 sheen+织纹粗糙度图；木面顺纹缎面粗糙度图；金属 envMapIntensity 1.5；**GLTF 实景模型零改动** | 绒面柔光、漆面缎光、金属反射 |

红线执行：useScene.ts / check.ts / geometry.ts / README.md / share.ts / types.ts / RightPanel.tsx / FurnitureModel.tsx / lib/model.ts 全程未动；`public/models/**` 零字节改动；贴图全程序化（无新依赖、无大文件下载）。

## 2. before/after 对照表

### 第 ① 步 光照与色调（只动渲染，不动资源）

| 场景 | 前 | 后 | 量化差异 |
| --- | --- | --- | --- |
| 装配俯视 · 原木客厅 | ![before](../.preview/lighting-before-doll.png) | ![after](../.preview/lighting-after-doll.png) | 平均亮度 +8.9%，家具脚下接触阴影可见 |
| 接触阴影放大 | ![before](../.preview/cmp-doll-before-zoom.png) | ![after](../.preview/cmp-doll-after-zoom.png) | 沙发/单椅不再浮在地板上 |
| 漫游 · 标准客厅 | ![before](../.preview/lighting-before-walk.png) | ![after](../.preview/lighting-after-walk.png) | 平均亮度 +2.9%，顶面/角落暗部变软 |
| 漫游 · 一居室小主卧 | ![before](../.preview/lighting-before-bedroom.png) | ![after](../.preview/lighting-after-bedroom.png) | 平均亮度 +3.5% |

### 第 ② 步 墙地选材（功能开关：不设置 = 原风格，非全局滤镜）

| 用例 | 截图 | 看点 |
| --- | --- | --- |
| 客厅 = 赤陶墙 + 深胡桃木地板（俯视） | ![finish-a](../.preview/finish-a-doll.png) | 墙地换材质，其余房间不受影响 |
| 站进客厅特写 | ![finish-b](../.preview/finish-b-walk.png) | 赤陶抹痕细腻、胡桃木板缝可见 |
| 「跟随风格」重置 | ![finish-c](../.preview/finish-c-reset-doll.png) | 回到奶油风风格色板 |
| 未知 id（分享容错路径） | ![finish-d](../.preview/finish-d-unknown-doll.png) | 与重置态逐像素一致（avg diff 0.14），按未设置渲染 |
| 主卧 = 清水灰墙 + 水磨石（站进特写） | ![finish-f](../.preview/finish-f-bed-walk.png) | 混凝土模板缝/拉孔眼/云斑清晰可读 |

### 第 ③ 步 家具材质（GLTF 实景模型不动原始贴图）

| 场景 | 前 | 后 | 看点 |
| --- | --- | --- | --- |
| 客厅俯视 | ![before](../.preview/furn-before-doll.png) | ![after](../.preview/furn-after-doll.png) | 远景差异细微——主变化在近景材质 |
| 漫游 · 客厅 | ![before](../.preview/furn-before-walk.png) | ![after](../.preview/furn-after-walk.png) | 几乎无差 = 「实景模型不染色、不动贴图」的直接证据 |
| 漫游 · 主卧（核心对照） | ![before](../.preview/furn-before-bedroom.png) | ![after](../.preview/furn-after-bedroom.png) | 衣柜木门平光→缎面漆光；床品出绒面柔光；把手金属变亮 |
| 皮沙发特写（实景模型） | — | ![leather](../.preview/step3-sofa-leather.png) | sofa_02 拉扣皮纹/皮革高光原样完好；右侧面板「实景模型·保留原始纹理」即本步边界 |
| 落地灯金属特写 | — | ![metal](../.preview/step3-lamp-metal.png) | 灯杆/底盘环境反射渐变（envMapIntensity 1.5） |
| 床品 sheen 特写 | — | ![fabric](../.preview/step3-bed-fabric.png) | 被子/枕头绒面柔光 + 织纹粗糙度变化 |

## 3. 帧率（`perf-check.mjs`，1440×900 · RTX 4060 Laptop · 约 240Hz 屏）

| 场景 | 基线 11-23 | 第 ① 步后 | 第 ② 步后 | 第 ③ 步后（最终） |
| --- | --- | --- | --- | --- |
| 静态俯视 | 4.18ms / 约 239fps | 4.2~7.1ms / 140~185fps（含接触阴影） | 225.8fps | 183.7fps（P95 8.4ms） |
| 拖动沙发（CDP 合成输入） | 约 60.6fps（P95 45.7ms） | 15~48fps（异常带，A/B 证明与代码无关） | 59.6fps（P95 66.7ms） | 45.2fps（P95 100.1ms） |
| 漫游按住 W | 约 240fps | 143~239fps（机器负载波动，回退代码同现） | 240fps | 239fps |

答辩口径三条：

1. **漫游全程无降级**（任务书验收项）——三步之后仍贴 240Hz 刷新上限。
2. **静态最重一档 183.7fps**，仍远超 60Hz 观感门槛；开销来自 sheen 物理材质（约 +两成渲染时间），换来的正是特写里的绒面/缎面质感。
3. **拖动数字波动是测量口径问题**：CDP 每帧派发一次鼠标事件（单次往返数毫秒），且 A/B 排查（回退代码复测 + 重启服务复测）证明与三步改动无关——上午异常、下午即回到基线附近（59.6fps）支持「测试环境假说」。**答辩前用真人手速复测拖动是唯一遗留开放项**（perf-notes §8）。

## 4. 任务 C 专场动线（约 3 分钟，补充 README「三分钟展示建议」）

> README 官方动线（两居室桥段）已含本成果的两处轻量触点：第 3 步「室内光照」、第 4 步「换一面墙/一块地板的色卡」。评审追问材质/写实细节时，用下面这条专场动线深入；两份材料互补不冲突。

1. **俯视原木客厅**（接触阴影 + 写实色调）→ 对照 `lighting-before/after-doll.png`。
2. **走进去**漫游客厅，看暗部过渡 → 对照 `lighting-before/after-walk.png`。
3. 右侧「墙面与地板」选 **赤陶墙 + 胡桃木地板** → 对应 `finish-a/b`；再点「跟随风格」重置。
4. **进主卧**：衣柜缎面漆光、床品绒光（对照 `furn-before/after-bedroom.png`），凑近看床品特写 `step3-bed-fabric.png`。
5. **凑近皮沙发**（`step3-sofa-leather.png`）：实景模型皮纹原样；顺带落地灯金属特写 `step3-lamp-metal.png`。
6. 如被问帧率：漫游 239fps（240Hz 满帧）、静态最重 183.7fps；拖动为合成口径，真人实测数据答辩前补录。

## 5. 全屋写实 PBR 层 1：墙地真实扫描材质（2026-11-25，待用户拍板）

> 本轮只交付层 1，未进入层 2 家具 PBR。`FurnitureModel.tsx`、`lib/model.ts`、`public/models/**` 与 GLTF 原始贴图均未改动；README 未由国际版修改。

### 四组受控 before/after

两组使用同一场景、同一镜头、同一色卡；前图屏蔽 `*textures/polyhaven/*` 走原程序化墙地，后图加载真实 PBR。

| 组 | 场景与看点 | 程序化前 | 真实 PBR 后 |
| --- | --- | --- | --- |
| A | 奶油风两居室俯视：默认墙地已接入真实贴图，远景差异克制 | ![before](../.preview/pbr1-control-before-a-cream-oak-doll.png) | ![after](../.preview/pbr1-control-after-a-cream-oak-doll.png) |
| B | 客厅橡木地板近景：板缝、木纹和粗糙度变化可辨 | ![before](../.preview/pbr1-control-before-b-cream-oak-walk.png) | ![after](../.preview/pbr1-control-after-b-cream-oak-walk.png) |
| C | 主卧奶油墙 + 水磨石近景：骨料、斑点与砖缝可辨 | ![before](../.preview/pbr1-control-before-c-cream-terrazzo-walk.png) | ![after](../.preview/pbr1-control-after-c-cream-terrazzo-walk.png) |
| D | 主卧清水灰墙 + 混凝土地近景：墙面云斑/裂纹与地面骨料可辨 | ![before](../.preview/pbr1-control-before-d-greige-concrete-walk.png) | ![after](../.preview/pbr1-control-after-d-greige-concrete-walk.png) |

### 实现与验收口径

- **资产**：Poly Haven CC0 扫描资产，层 1 使用 `beige_wall_001`、`plastered_wall_02`、`concrete_wall_005`、`wood_floor`、`terrazzo_tiles`；保留 1K 原图。
- **三通道成组**：diffuse→`map`（sRGB），nor_gl→`normalMap`、rough→`roughnessMap`（线性）；repeat/offset/rotation 严格同步，clone 共享同一 `Source`。
- **颜色**：diffuse 的 16×16 样本先转线性再平均，目标风格色/预设色除以该平均作为 tint；最终仍是 `material.color × map`，没有把墙地刷成纯色滤镜。
- **默认与回退**：未设置或未知 finishes→默认真实墙地 + 风格染色；显式色卡→对应真实资产；任一通道失败→整组回退原程序化材质，不白屏。
- **物理尺寸**：按 Poly Haven `info.dimensions` 的米制覆盖尺寸标定，未沿用程序化 3.6×1.44m 木地板单元。
- **性能取舍**：三通道 anisotropy 最终为 2；未生成 512 副本。静态/漫游仍远超 60Hz，CDP 拖拽低值在同代码程序化对照组中同样出现，不能归因于 PBR。
- **回归**：`npm run verify` 通过；墙地 UI 19/19、主交互 52/52、多房间 18/18；层 1 专项 10/10，覆盖默认/未知 id/重置/快速切换/请求去重/Source 共享/加载失败/显式材质/刷新缓存，结果见 `.preview/pbr1-check-results.json`。

### 性能答辩数字

Chrome 158、1440×900、RTX 4060 Laptop，连续三次取中位数：静态 **143.2fps**、漫游 **201.0fps**、CDP 合成拖动 **24.3fps**；同代码强制程序化回退对照组分别为 176.3 / 234.6 / 19.4fps。详细原值、加载时间、纹理/堆与测量局限见 [perf-notes.md](perf-notes.md) §9。显存补测为长驻 D 组漫游场景的 Chrome GPU 进程总量（Dedicated 460.77MiB / Shared 12.79MiB 中位数），只作容量记录，不冒充 PBR 贴图精确占用。真人手速拖动仍是答辩前唯一开放的测量项。

2026-11-25 国内版独立复测（串行窗口，photo / 对照各 3 轮中位数）：静态 **181.7 vs 179.9fps**、漫游 **229.4 vs 228.2fps**、CDP 拖动 **17.8 vs 17.8fps**，draw call 均 69。该轮 photo 三次静态原值 126.8 / 181.9 / 181.7fps，首轮受冷启动影响；对照第三轮 96.5fps 为环境抖动。中位数口径下真实 PBR 与程序化对照几乎无差。

## 6. 全屋写实 PBR 层 2：程序化家具真实扫描材质（2026-11-25，待用户拍板）

> 本轮只交付层 2，未进入层 3。`FurnitureModel.tsx`、`lib/model.ts`、`public/models/**` 与 GLTF 原始贴图均未改动；README 未由国际版修改。对照脚本为 `pbr-layer2-shots.mjs`，专项回归为 `pbr2-check.mjs`。

### 四组受控 before/after

两组始终屏蔽 `*/models/*`，强制显示程序化家具；前图额外屏蔽层 2 的 7 个贴图资产，后图加载真实家具 PBR。层 1 墙地真实 PBR 在两组都开启，因此差异只来自家具表面。

| 组 | 场景与看点 | 程序化家具前 | 家具真实 PBR 后 |
| --- | --- | --- | --- |
| A | 奶油风两居室俯视：默认木、布、金属与地毯 | ![before](../.preview/pbr2-control-before-a-living-doll.png) | ![after](../.preview/pbr2-control-after-a-living-doll.png) |
| B | 客厅漫游近景：木纹、织物与金属细节 | ![before](../.preview/pbr2-control-before-b-living-walk.png) | ![after](../.preview/pbr2-control-after-b-living-walk.png) |
| C | 主卧漫游：衣柜/床架木纹与床品织物 | ![before](../.preview/pbr2-control-before-c-bedroom-walk.png) | ![after](../.preview/pbr2-control-after-c-bedroom-walk.png) |
| D | 厨房漫游：餐椅皮革软包与金属件 | ![before](../.preview/pbr2-control-before-d-kitchen-walk.png) | ![after](../.preview/pbr2-control-after-d-kitchen-walk.png) |

### 实现与验收口径

- **资产映射**：浅木→白橡木皮、中木→白蜡木皮、深木→黑胡桃木皮；默认布/抱枕/地毯→针织绒，粗麻色卡→羊毛圈绒；金属→钢板；皮革仅餐椅坐垫与靠背。`accent` 保持织物，不整体贴皮。
- **换色不失效**：材质卡先按 role+color 精确匹配，自定义色回退角色默认 PBR；最终仍是 `material.color × map`，颜色来自原 palette/colorOverride，store、分享和 UI 无需改字段。
- **三通道**：diffuse→map（sRGB），nor_gl→normalMap、rough→roughnessMap（线性）；UV 三通道同步，clone 共享 Source，同资产三通道各请求一次。
- **回退与竞态**：任一通道失败整组回退并清空旧 normal/roughness；快速换色时旧请求不覆盖当前 asset；1K 原图保持 `[1,1]`，anisotropy=2。
- **GLTF 隔离**：专项回归确认 sofa_03 仍使用原模型 map，家具 PBR 不注入实景模型路径。
- **回归**：`npm run verify` 全绿；层 2 专项 **15/15**；主交互 52/52、存档分享 17/17、层 1 专项 10/10 已先行通过。

### 性能答辩数字与边界

Chrome 158、1440×900、RTX 4060 Laptop，匹配同几何三轮中位数：

| 场景 | 家具 PBR | 程序化家具对照 | 判读 |
| --- | --- | --- | --- |
| 静态俯视 | **97.4fps** | 87.7fps | 中位数不低于对照 |
| CDP 合成拖动 | **11.9fps** | 10.8fps | 中位数不低于对照；仍受输入往返限制 |
| 漫游按住 W | **89.2fps** | 119.8fps | PBR 中位数低约 25.6%，但三轮波动大，需独立复测 |

两组 draw call 与几何完全一致：装配 195 calls / 46,466 triangles / 91 geometries；漫游后 102 calls / 22,816 triangles / 98 geometries。纹理数 PBR 20→26、对照 16→22。加载中位数画布 8.27 vs 7.75s、材质就绪 8.09 vs 7.52s，均含 Vite 开发模式模块转换开销。

**不能宣称漫游已稳定无降级**：PBR 三轮为 169.7 / 83.3 / 89.2fps，环境抖动明显；绝对帧率虽高于 60Hz，仍建议国内版串行复测并由真人手速补测拖动。显存采用全新 Chrome 进程分别测量：PBR Dedicated 279.98MiB / Shared 5.60MiB，对照 259.66MiB / 8.10MiB，合计约 +17.82MiB；这是整个 GPU 进程总量，不是家具 PBR 的精确占用。完整原值与局限见 [perf-notes.md](perf-notes.md) §10 和 `.preview/pbr2-gpu-memory.json`。

### 国内版验收结论（2026-11-25）

- **功能通过**：`npm run verify` 全绿；层 2 专项 15/15、层 1 专项 10/10、主交互 52/52、存档分享 17/17、墙地面板 19/19、多房间 18/18。GLTF 模型与原始贴图仍零改动。
- **视觉方向通过，待用户拍板**：四组同几何对照已由国内版重拍并逐张核对；木纹、织物、金属与餐椅皮革的近景细节真实，远景差异克制。截图见 `.preview/pbr2-domestic-{a,b,c,d}-*.png` 与 `.preview/pbr2-domestic-control-{a,b,c,d}-*.png`。
- **性能部分达标**：干净三轮复测（预热、着色器预编译、前台可见、拒绝后台节流）中，静态 **136.5 vs 159.1fps（-14.2%）**，未达原定 10% 上限；漫游 **219.6 vs 226.6fps（-3.1%）** 达标；CDP 拖动 **12.6 vs 15.2fps**，只作合成输入 A/B。静态逐轮差值均为负，P95 中位数 12.5 vs 8.4ms，需交回国际版优化后复测。
- **答辩口径**：可说“家具真实 PBR 功能已完成，漫游性能达标，静态仍有约 14% 采样开销正在优化”；不能说“层 2 性能已全面达标”或“漫游全程无降级”。用户批准当前取舍前不进入层 3，真人手速拖动复测仍是答辩前开放项。

完整方法、原值与排除项见 [perf-notes.md](perf-notes.md) §10 和 `.preview/pbr2-domestic-perf-summary.json`。

### 层 3 实景模型点睛（2026-11-26）

- 用户已批准层 2 现状并授权收尾；国内版只完成三件已批准实景模型的样板展示，不扩大模型清单。
- 标准客厅默认加入大理石小圆几 `(1.25, 0.2)`，两居室、三居室和单客厅展示均稳定出现；餐椅与书架继续来自 `dining_chair_02`、`drawer_cabinet`。
- `npm run verify`、主交互 52/52、多房间 18/18、层 2 专项 15/15、层 1 专项 10/10 复跑通过；GLTF 原始材质与模型文件未改。
- 展示材料：`.preview/layer3-20261126-01-twobed.png`、`02-dining.png`、`03-bookshelf.png`、`04-side-table.png`。圆几近景为验收脚本同帧渲染，不代表新增相机功能。
- 层 3 完成时的静态 -14.2% 是历史基线；随后 anisotropy 优化已由国内版独立复测通过当前快照门槛，但整体写实观感未通过用户验收，已重开返工。

### 层 2 各向异性优化国内版复测（2026-11-26）

- 国际版将 7 个家具 PBR 资产 anisotropy 2→1，层 1 墙地保持 2，1K 原图与全部材质行为不变；国内版已核对生产差异。
- 国内版独立串行复测：`verify` 通过、层 2 专项 **15/15**、四张优化截图复核通过；三轮中位数静态 **112.7 vs 103.0fps（+9.4%）**、漫游 **185.2 vs 181.6fps（+2.0%）**，draw call 不增加，当前快照满足 10% 上限。
- 可说“优化后的当前快照通过国内版三轮中位数复测”；不能说“各向异性优化带来了确定的绝对帧率提升”。静态逐轮差值 -13.9% / +22.7% / -10.5%，机器负载漂移明显。
- CDP 拖动 11.5 vs 9.5fps 仍只作合成输入 A/B；真人手速拖动已在本文 §7 完成并关闭，GPU 显存复测和层 3 整体写实观感返工仍开放。完整数据见 `.preview/pbr2-domestic-opt-perf-summary.json`。

### 层 2 静态采样优化结果（2026-11-26）

**优化内容**：只把 7 个家具 PBR 资产的 diffuse / nor_gl / rough anisotropy 从 2 降为 1，层 1 墙地仍为 2；继续使用现有 1K 原图，未生成 512 副本。材质映射、换色、tint、回退、异步竞态、Source 共享与 GLTF 路径均不变。

**验收**：`npm run verify` 通过；层 2 专项 **15/15、0 失败**（`2026-11-25T17:21:54.251Z`）。四张优化后近景已过目，正式 `pbr2-control-after-{a,b,c,d}.png` 已更新；旧 anisotropy=2 图另存为 `pbr2-aniso2-{a,b,c,d}.png`，before 图不变。

同几何三轮中位数（两组均屏蔽 GLTF 模型，保留层 1 墙地；对照只额外屏蔽家具 PBR）：

| 场景 | 家具 PBR | 同几何对照 | 中位数比 | P95 中位数（PBR / 对照） | 结论 |
| --- | --- | --- | --- | --- | --- |
| 静态俯视 | **135.0fps** | **134.5fps** | **+0.4%** | 8.5 / 8.5ms | 满足 10% 上限 |
| 漫游按住 W | **202.3fps** | **193.8fps** | **+4.4%** | 8.4 / 8.4ms | 满足 10% 上限 |
| CDP 合成拖动 | **14.6fps** | **12.4fps** | +17.7% | 129.1 / 133.2ms | 首轮离群，不能宣称稳定收益 |

- PBR 静态原值 145.7 / 135.0 / 125.7fps，对照 143.2 / 134.5 / 130.6fps；漫游 PBR 202.3 / 203.3 / 190.7fps，对照 193.8 / 187.5 / 194.7fps。原始报告：`.preview/pbr2-opt-aniso1-{photo,control}-{1,2,3}.json`。
- draw call 与几何完全一致：装配两组均 **201 calls / 47,010 triangles / 94 geometries**；漫游后均 **105 calls / 23,088 triangles / 101 geometries**。纹理统计 PBR 29→35、对照 20→26。
- **答辩可用结论**：“仅降低家具贴图各向异性，保留 1K 原图；优化后静态与漫游中位数不低于同几何对照，draw call 不增加，视觉与功能回归通过。”
- **不能说的话**：不能说“anisotropy 带来了确定的绝对帧率提升”。优化前国际版基线只有静态 -1.3%，未复现国内版上一轮 -14.2%；漫游 PBR 与对照绝对帧率都较基线下降，存在机器负载漂移。
- CDP 拖动首轮 66.3fps / P95 66.6ms 为离群值，后两轮 13.0 / 14.6fps；中位数 +17.7% 不作为收益承诺。真人手速拖动已在本文 §7 完成演示机复测。
- anisotropy 不减少贴图字节或显存；GPU 进程显存本轮未重测。加载中位数 PBR 6.960 / 6.345s（画布 / 材质就绪），对照 6.232 / 5.845s，没有加载收益。
- 国内版上一轮静态 **-14.2%** 保留为历史未达标记录；当前快照的优化后值是 **+0.4%**，两者测量快照与环境不同，不应混为同一轮结果。

完整口径见 [perf-notes.md](perf-notes.md) §11，交接清单与局限见 [taskC-negotiation.md](taskC-negotiation.md) 国际版优化回报节。

### 层 3 最终美术确认（2026-11-26，用户反馈后重开）

**结论：未通过整体写实观感验收，旧“通过 / 冻结美术”结论撤回。** 原四项技术检查只证明模型、贴图、比例和截图可用，不能替代用户对真实感、家具细节与门体完整度的验收。

| 缺口 | 当前实现与证据 | 观感影响 |
| --- | --- | --- |
| 家具覆盖不足 | `src/data/furniture.ts` 共 31 个规格，仅 8 个配置 GLTF；餐桌、书桌、餐边柜、衣柜、床、橱柜、冰箱、洗手台等仍走 `FurnitureModel.tsx:46` 的程序化回退和 `primitives.tsx:731` 体块拼装 | 大件家具轮廓、接缝、五金与软包细节不足，材质变真实但造型仍是简模 |
| 门体不完整 | `RoomShell.tsx:337` 明确“门洞只留两根细门套”；没有门板、门把手、铰链、门槛、门缝阴影或开合规则 | 俯视像未装门的墙洞，漫游时缺少真实空间围合 |
| 材质提升不等于建模提升 | 层 2 的 7 张真实贴图主要接入程序化家具表面（`primitives.tsx:43`）；GLTF 在 `lib/model.ts:23` 克隆原材质并改色，不重新映射层 2 家具贴图 | 同一画面里写实模型与简化家具并存，风格和细节密度不一致 |
| 接触与光照偏棚拍 | `Viewport.tsx:47` 使用 RoomEnvironment、方向光和点光；`Viewport.tsx:123` 的 ContactShadows 只在 doll 模式启用，walk 与拖动时关闭 | 漫游时家具脚下接触弱、窗向光不足，更容易显“浮”和“假” |

- 用户原话：“为什么我觉得里真实感差很多，好多家具没有变化，门也没有处理好”。该反馈直接推翻旧美术通过结论。
- 四张截图与 SHA-256 仍保留在 `.preview/layer3-final-art-results.json`，但状态已改为 `needs-improvement` / `reopen-layer3-art`；技术检查与视觉验收分开记录。
- `.preview/ui-realmodels.mjs` 仍只是验收取景脚本，没有修改生产渲染或模型文件。
- 下一轮美术门槛：先补门体，再优先替换或增强大面积程序化家具，随后补漫游接触阴影与窗向光照，最后重拍全户和近景。
- GPU 显存复测与三分钟展示彩排暂缓，不能把旧“美术开放项关闭”当作当前状态。

## 7. 演示机真人手速复测（2026-11-26）

**答辩可用结论**：anisotropy=1 优化后的当前快照已完成真人鼠标验收，两段各 3 次操作全部有效；家具拖动与漫游转头的客观帧率记录如下。此前“真人手速拖动仍待复测”的开放项已关闭。

| 操作 | 有效手势 | 单次 FPS | 中位数 FPS | P95 帧间隔 | 最坏帧 | 超过 50ms |
| --- | --- | --- | --- | --- | --- | --- |
| 拖动三人沙发 | 3/3 | 136.6 / 115.9 / 140.2 | **136.6fps** | **29.1ms** | **41.8ms** | 0 |
| 漫游左右转头 | 3/3 | 236.7 / 236.4 / 235.6 | **236.4fps** | **4.3ms** | **12.6ms** | 0 |

- **真实输入证据**：由用户操作鼠标；正式录制器只接收 `isTrusted=true` 的真实指针事件，不发送合成鼠标或键盘输入。家具三次位置确实从 `x=-0.10` 变为 `+1.20 / -1.20 / +1.20`；漫游三次相机确实转动 0.2019 / 1.7052 / 2.0874rad，且没有误拖家具。
- **环境与完整性**：RTX 4060 Laptop、Chrome 158、1440×900、DPR 1；6 个 GLTF 模型资源就绪、失败数 0。六次手势均前台可见，`handlerErrors=[]`、`rejectedEvents=[]`，测试后原方案恢复。
- **不夸大**：原项目没有约定真人 FPS 合格线，不把“有效完成”说成“达到某条性能线”；本机单机单轮六次操作不代表所有电脑，也不能把 136.6fps 中位数与 29.1ms 的 P95 混为同一指标。
- **与 CDP 的区别**：此前 11.5fps 是脚本合成输入 A/B，受输入往返频率限制；本节的真人数据与它不构成同一口径的前后对比，不能用倍数计算优化收益。
- **本轮边界**：没有修改生产源码；验证的是新增录制脚本、正式 JSON 报告和文档一致性。完整方法与原始数据见 [perf-notes.md](perf-notes.md) §12 和 `.preview/human-drag-results-20261126.json`。

仍开放：层 3 整体写实观感（门体、核心家具、接触阴影与窗向光照）、GPU 显存复测和三分钟展示彩排。
