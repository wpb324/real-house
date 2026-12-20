# 队友任务卡（成员 B：规则 / 数据 / 素材）

> 给接手的同学和他的 AI 助手：读完这一页就能开工。产品背景和目录见根目录 `README.md`，
> 这里只写「做到什么算完成」和「哪些地方别碰」。
> **2026-11-18 更新**：上半部分是 v2 任务（任务 5～8，对应群里说的 T1～T4），
> 下半部分的旧 P0 卡（任务 1～4）已全部交付，只留备查。
> **2026-11-19 更新**：任务 5（T5 豁免收窄）已交付合入；新增任务 9～10（RC 素材包 + 线上验收清单）。

## 先决条件（2026-11-18 起）

```bash
git fetch origin
git checkout main
git pull --ff-only                # 到 89b8e9e 或更新
git checkout -b feat/rules-v2
npm ci
npm run verify                    # 先确认基线是绿的
```

起点是 `main`（当前 = `feat/ui-shell` = `89b8e9e`）：P0 规则、材质卡、过道户型、看全相机修复都已合入。
其中 `4134925` 改过你负责的 `src/data/roomSamples.ts`（新增走廊样板间 +43 行）和
`scripts/check.ts`（+8/-2），是队长直接改的**基线，不要回退或重写**，在它上面继续。

## 时间口径（内部排期，官方截止不变）

- **官方截止：2026-11-30 18:00**（报名 + 作品帖），交的是线上公开链接和作品帖，不是内部版本号。
- 内部里程碑：**11-21 首次 RC 发布 + 线上验收** → **11-26 终版发布** → **11-27 代码冻结 + 打 tag**
  → **11-29 作品帖发布** → 11-30 18:00 官方截止。
- 11-21 不是交卷日，是留 9 天缓冲修 RC 暴露的问题；11-27 之后只修发布阻断问题，不接新功能。

## 硬约束

- 先做下面四个 v2 任务，别顺手加新功能；11-27 后除发布阻断外不动代码。
- **不要发布站点**。只有 owner 有 `.住进去看看.qoder.site`，它已在 `.gitignore` 里；不要创建、不要提交。
- **不要把 API Key 写进代码、`.env` 或对话**。Secret 只在 Qoder Sites 的 Settings → Environment variables。
- 不新增依赖前先问；`functions/*` 和 `src/data/styles.ts` 不在本次范围内。
- 改 `App.tsx` / `src/ui/*` / `ModuleGroup.tsx` / `FurnitureMesh.tsx` 的交互外观前先打招呼——这些是界面同学的领地。
  本次你只改 `src/store/useScene.ts`、`src/lib/geometry.ts`、`src/data/materials.ts`、`scripts/check.ts`。

---

## 任务 5（v2 T1）：家具松手时不能穿模

**背景**：评审实测「家具能拖进另一件家具里」。现在 `src/store/useScene.ts` 的 `conflictingItems`
只负责描边和状态栏（`Viewport.tsx` 用它画红框），`moveItem` 不拦。拖动**过程中**不该拦
（贴着沙发挪过去是正常操作），**松手时**判一次，重叠就让界面退回拖动前坐标。

**接口**（签名固定，界面侧按这个接）：

```ts
/** 家具放到 (x, z) 会不会压到同房间的其他家具；口径必须和 conflictingItems 完全一致 */
export function itemFits(
  items: PlacedItem[],
  id: string,          // 被移动的家具
  x: number,
  z: number,
  rotationY: number,
): boolean;
```

放在 `src/store/useScene.ts`（和 `conflictingItems` 同文件），复用同一套跳过规则：

1. 只比同一 `moduleId` 的家具；
2. `isFlatCategory` 的地毯/挂画不参与；
3. 桌 + 座位的组合放行（餐椅推进桌下是正常摆法）；
4. 0.02 容差和 `rectsOverlap` 保持一致。
建议把 `conflictingItems` 里的配对判定抽成一个内部函数，两处共用，**不要复制第二份判定逻辑**。

**界面侧怎么用**（你不用改）：`FurnitureMesh` 松手时若 `itemFits` 为 false，用 `moveItem` 退回按下时坐标，
再 `endEdit`；净变化为零时不产生历史。

**验收**：

- `npm run check` 新增断言：同房间床与床头柜重叠 → `false`；餐椅压餐桌 → `true`；
  地毯压沙发 → `true`（不参与）；不同房间相同坐标 → `true`；候选位置出房间 → 由调用方 clamp，不在这里判。
- 手测：把沙发拖到茶几上松手，自动弹回原位；拖着沙发从另一件家具上方经过（不松手）不受阻。

---

## 任务 6（v2 T2）：房间拖动预览的返回值与断言

**背景**：界面侧要把 `fitModule` 的结果画成绿/红预览。`FitResult` 已有 `blocked` / `snapped`，
需要你确认三件事并补断言，**不要为了预览另写一套判定**：

1. 拖到放不下的位置时，返回的 `x/z` 必须是**调用前**坐标（界面用它回弹）；若当前行为不是，改正行为，签名不动。
2. `snapped` 只在真的吸到邻居边时为 `true`（0.25m 阈值内）；网格取整不算吸附。
3. 预览和真正落位走同一套判定：抽查 20 个候选点，`fitModule` 返回的 `x/z` 与随后 `moveModule`
   的实际坐标一致。

**验收**：`npm run check` 覆盖：0.1m 贴边吸附、0.3m 不吸附、重叠 `blocked` 且坐标回原值、
L 形转角双轴吸附、旋转后的 footprint 判定。四套样板间「无重叠」断言保留。

---

## 任务 7（v2 T3）：新交互下的历史与分享回归

**背景**：家具松手回退是界面侧调 `moveItem` 完成的，不能把历史或分享链接搞乱。

**验收**（写进 `scripts/check.ts`）：

- 一次「拖出去再弹回」的手势：`beginEdit` → `moveItem` ×N → 退回起点 → `endEdit`，历史只 +0；
- 一次正常拖动仍只 +1，旋转仍只 +1；
- 分享 v2 编解码在「拖动 + 换色」后逐项相等，链接仍 < 2KB；v1 旧链接仍能打开。

---

## 任务 8（v2 T4）：评审与变异验证（每个分支都要）

- 提交前自己跑 `npm run lint && npm run check && npm run verify`，推 `feat/rules-v2`，
  在群里报：分支名 + HEAD 哈希 + 改了什么 + 新增了哪些断言。
- 不自行合并、不建 PR、不动 `main`。
- 队长评审时会独立跑一遍 verify，并做变异验证：把被断言保护的旧逻辑退回，确认新断言真的会红；
  通过后当天 `--ff-only` 合入 `main` 并推送。

---

## 任务 9（RC 收尾）：定妆素材包（11-21 前）

**背景**：11-21 首发 RC、11-29 发作品帖，都需要一批稳定的展示素材。代码侧不用你改，产出一份可复用的素材包即可。

**要做的**：

1. 定妆截图（1280×800 桌面）：四套样板间各 1 张；三句 AI 提示词各 1 张——「40平米奶油风的客厅」「68平两居室，北欧一点」「100平三室，多巴胺撞色」。统一在「看全」视角、默认左栏收起状态拍，别带调试浮层。
2. 移动端截图 390×844：样板间 + 一次 AI 生成，各 1 张。
3. 一条可打开的分享链接（含改过的家具位置和颜色），写进素材清单。
4. 用表格列清每张图对应的提示词/样板间和当时的工作区面积（HUD 上的数字），别让图注和画面对不上。

**放置**：`docs/rc-assets/`，图片压到每张 < 300KB；清单写 `docs/rc-assets/README.md`。

**禁止**：不改 `src/`、`functions/`、`package.json`；不发布站点。

---

## 任务 10（RC 收尾）：线上验收清单（11-21 发布后当天）

**背景**：RC 发布由 owner 做。发布后你按清单在线上站走一遍，把结果落成文档，谁修哪项由队长分派。

**清单最少覆盖**：

1. 四套样板间能进、能串门，房间名牌和 HUD 面积正确；
2. 一句话生成三句（同任务 9），说明里的面积和 HUD 一致；
3. 拖动房间互撞顶住、绿/红预览正确；家具拖进别件家具松手弹回（沙发压茶几必须弹回）；
4. 一次拖动 = 一条撤销；换色后撤销颜色回来；
5. 分享链接新标签页恢复：房间、家具位置、颜色一致，长度 < 2KB；
6. 移动端 390×844 无横向滚动、抽屉能开合、能进样板间。

**产出**：`docs/rc-acceptance.md`，每项写「通过 / 失败（现象 + 截图路径）」。发现规则类问题可开 `feat/rules-v4` 修，UI 和发布交给队长。

**禁止**：不发布、不碰 `.住进去看看.qoder.site`、不改 UI 文件。

---

## 任务 11（RC 收尾）：分享链接压到 2 KB 内（11-20 前）

**背景**：P4 全流程回归实测，100㎡ 三室（11 间 / 56 件家具）的分享链接长 2345 字符，
超过 2 KB 目标（JSON 1739 字符）。`check.ts` 里两处长度断言只跑较小的模板场景，所以一直是绿的；
大链接发微信有被截断的风险，也过不了任务 10 清单第 5 条。

**要做的**（只动 `src/lib/share.ts` 和 `scripts/check.ts`）：

1. 新增 v3 payload，保持 `h1.` 前缀：
   - 模块 sampleId、家具 specId、颜色角色/色值收进字典，数组里只写下标；
   - 坐标按厘米取整，旋转仍是 0..3；
   - v2 的 items/颜色语义不变，恢复后仍覆盖全部家具。
2. `decodeScene` 同时认 v1 / v2 / v3，旧链接必须还能打开。
3. `check.ts` 两处长度断言改成用最差场景（100 平三室生成结果，11 间 / 56 件）验证 < 2048；
   编码 → 解码 → 模块 / 家具位置 / 颜色逐项相等的断言保留。

**验收**：

- `npm run verify` 绿，日志打印 100㎡ 场景链接长度（现在 2345，目标 < 2048）；
- 旧 v1 / v2 链接解码不回归；
- 变异：把字典退回明文写 id，新断言必须红。

**禁止**：不改 UI / `functions/`；不发布；不碰 `.住进去看看.qoder.site`。

---

## 已完成（2026-11-17 交付，保留备查）

> 下面四张是旧卡，全部已合入 `main`（含修修补补），**照做只会重复劳动**，只看 v2 卡片即可。

## 任务 1（P0-3）：一次拖动 = 一条历史

**现状**：`src/store/useScene.ts:273` 的 `moveModule`、`:305` 的 `moveItem`、`:310` 的 `rotateItem`、
`:330` 的 `setItemColor` 都直接 `set`，不写历史。所以拖完房间，工具栏的撤销还是灰的。

**要做的**：在 `SceneState` 上补三个成员（README「三条约定」第 1 条）：

```ts
beginEdit: () => void;            // 记录当前快照，重复调用不叠加
endEdit: (label: string) => void; // 状态真的变了才推一条历史，并写 lastAction
lastAction: { label: string; at: number } | null;
```

规则：

- `moveModule` / `moveItem` 拖动过程中**不**写历史；`onPointerDown` 调 `beginEdit`，
  `onPointerUp` 调 `endEdit('移动「主卧」')`（家具同理：`endEdit('移动「餐椅」')`）。
- `rotateItem` / `rotateModule`（双击、R 键、面板按钮）是单次操作：各自包一层
  `beginEdit()` + 改 + `endEdit('旋转「餐椅」')`，不要再让调用方管。
- `setItemColor` 连点同一件家具的同一部位合成一条：同一件 + 同一 role + 紧挨历史栈顶 + 距上次 < 600ms，
  四条同时满足才合并，合并时只刷新栈顶那条的标签和时间，不再压快照。任一条不满足就新记一条 `换色「餐椅」`。
- `endEdit` 里判断「快照和当前一致」就直接丢弃，避免点一下没拖动也占一条历史。
- 撤销后 `lastAction` 置空；`past` 仍是 50 条上限。

**动手位置**：`src/store/useScene.ts` 加 API；`src/three/ModuleGroup.tsx` 的 `onDown/onUp`、
`src/three/FurnitureMesh.tsx` 的 `onDown/onUp` 各加一行 `beginEdit` / `endEdit`。
界面同学之后会重排手柄，语义别改。

**验收**：

- 拖动任一房间或家具松手后，撤销按钮立刻可点，点一次回到拖之前。
- 连续拖 5 次只产生 5 条历史，不是几十条。
- 换一次颜色点一次撤销，颜色回来。
- `npm run check` 里新增断言：模拟 begin→move×3→end，`past.length` 只 +1。

---

## 任务 2（P0-1）：房间不允许重叠

**现状**：`src/lib/geometry.ts` 有 `moduleRect`、`rectsOverlap`、`snap`、`MODULE_GRID = 0.5`；
`useScene.ts` 的 `conflictingModules` 只用于状态栏警告，没有任何拦截。

**要做的**：在 `geometry.ts` 新增（签名固定，界面侧按这个接）：

```ts
export interface FitResult {
  x: number;
  z: number;
  blocked: boolean;  // true = 原位置都放不下，调用方应退回拖动前坐标
  snapped: boolean;  // true = 吸附到了邻居边缘
}

/** 在 modules 里挪动 movingId 到 (x, z)：吸附网格 → 吸邻边 → 检查重叠 */
export function fitModule(
  modules: PlacedModule[],
  movingId: string,
  sample: RoomSample,
  x: number,
  z: number,
  rotationY: number,
): FitResult;
```

规则（从简，别做物理仿真）：

1. 坐标先按 `MODULE_GRID` 取整。
2. 与任一其他房间的 `Rect` 用 `rectsOverlap(..., 0)` 判重叠；重叠就拒绝——先只试网格位置，
   不要偷偷挪到别处。
3. 若与某个邻居的边相差 ≤ 0.25，吸附到共边（`snapped = true`），吸附后仍要复查重叠。
4. 全部失败返回 `blocked: true`，`x/z` 给拖动前的值。

然后在 `useScene.moveModule` 里调用 `fitModule`：放不下就**不移动**（拖到邻居身上时房间顶住边缘），
这样任何路径（拖动、快捷键、以后的批量操作）都不会叠。`rotateModule` 同样检查旋转后的
footprint 是否与邻居重叠，重叠就拒绝旋转。

**验收**：

- 任意拖两个房间互撞，边缘对齐停住，不会互相穿插；状态栏不再出现「N 个房间叠在一起」。
- 四个样板间在 `npm run check` 里通过「无重叠」断言（现有断言保留）。
- 旋转会撞邻居时，房间不动，`rotateModule` 返回/保持原值。

---

## 任务 3（P0-4）：分享链接带上家具

**现状**：`src/lib/share.ts` 的 v1 payload 只有 `{ v, style, rooms: [sampleId,x,z,quarter] }`，
注释里自己承认「手工挪过的家具不进链接」。验收标准第 8 条要求「所有操作完成后都能分享和恢复」。

**要做的**：payload v2，保持 v1 能解码：

```ts
// v2
{
  v: 2,
  style: string,
  modules: [sampleId, x, z, quarter][],
  items: [moduleIndex, specId, lx, lz, quarter, colorOverride?][],
}
```

- `items` 的位置是**模块本地坐标**（`PlacedItem.position` 存的就是本地坐标），`moduleIndex`
  指向 `modules` 数组下标，不写家具 id。
- 颜色只写改过的角色：`{ role: color }`，没有覆盖就省略。
- 小数取两位（`Math.round(v * 100) / 100`），链接保持能发微信的长度。
- `decodeScene` 同时认 v1 / v2：原有 `modules` / `styleId` 之外**追加可选 `items`**（v1 链接没有就是 undefined）。
  v2 带家具就必须动 `hydrate` 的签名并让 `App.tsx` 把解码结果传进去——原稿写「不用改」是错的，
  家具不传进去，恢复出来的永远只是样例默认摆法。
- 家具 id 由 `instantiate` 重新生成，恢复后不需要和原 id 一致。

**验收**：

- `npm run check`：编码 → 解码 → 模块、家具、颜色逐项相等；v1 的旧链接仍能打开。
- 手工测：挪两件家具、换一个颜色 → 分享 → 新标签页打开链接，摆法一致，撤销从空开始。
- 状态栏的分享链接长度打印保留，别超过 2 KB。

---

## 任务 4（P1-7）：材质包数据

**前置**：任务 1–3 合并且 `npm run verify` 绿之后再动。

**要做的**：新增 `src/data/materials.ts`，只出数据、不做 UI：

```ts
export interface MaterialPreset {
  id: string;
  role: string;      // 对应家具 spec 的 materialRoles，如 'fabric' | 'wood' | 'metal'
  name: string;      // 中文短名，卡片上显示
  color: string;     // hex
  rough?: number;
  metal?: number;
  grain?: 'wood' | 'fabric' | 'stone' | null;
}

export const materialsByRole: Record<string, MaterialPreset[]>;
export const materialById: (id: string) => MaterialPreset | undefined;
```

每个角色给 4–6 个选项，色板跟 `src/data/styles.ts` 的五个风格对得上。界面同学负责卡片和
`FurnitureMesh` 的消费，你只需要保证 `role` 覆盖 `src/data/furniture.ts` 里出现过的全部角色。

**验收**：`npm run check` 断言「家具库里出现的每个 role 都有至少 4 个材质」。
之后界面侧会用 `setItemColor` 继续写 `colorOverride`，不新增存储字段。

---

## 自测清单（推分支前）

```bash
npm run lint
npm run check
npm run verify
```

- 拖动互撞、拖动后撤销、换色后撤销、分享恢复，各手动过一遍。
- `git status` 里没有 `.env*`、没有 `.住进去看看.qoder.site`。
- 提交信息写清为什么，例如 `fix: 拖动松手才落一条历史，撤销不再陪跑几十步`。

有接口拿不准就在群里问，别两边各写一套。v2 期间界面侧在等的是 `itemFits`（任务 5）和
`FitResult` 行为确认（任务 6）；`beginEdit/endEdit`、`fitModule`、`materials.ts` 都已在 `main` 里。
