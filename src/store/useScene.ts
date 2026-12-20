import { create } from 'zustand';
import type { FurnitureSpec, MaterialRole, PlacedItem, PlacedModule, WallSide } from '../types';
import { getSample } from '../data/roomSamples';
import { getSpec } from '../data/furniture';
import { houseTemplates } from '../data/houseTemplates';
import { getStyle } from '../data/styles';
import { surfaceById } from '../data/surfacePresets';
import { decodeScene, encodeScene, type DecodedItem } from '../lib/share';
import { defaultPlanName, loadLocalPlans, persistLocalPlans, MAX_PLANS, type LocalPlan } from '../lib/localPlans';
import { fitsAt, fitModule, footprintOf, isFlatCategory, ITEM_GRID, moduleRect, rectsOverlap, roomRect, stacksOn, type Rect } from '../lib/geometry';

export type ViewMode = 'doll' | 'walk';

let uid = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(uid++).toString(36)}`;

function instantiate(sampleId: string, moduleId: string): PlacedItem[] {
  const s = getSample(sampleId);
  if (!s) return [];
  return s.furniture.map((f) => ({
    id: nextId('it'),
    moduleId,
    specId: f.specId,
    position: [f.position[0], 0, f.position[1]] as [number, number, number],
    rotationY: f.rotationY,
  }));
}

/** 链接里的家具：按下标找回对应模块，认不出的（房间被删/家具体检不过）直接丢 */
function restoreItems(modules: PlacedModule[], decoded: DecodedItem[]): PlacedItem[] {
  const out: PlacedItem[] = [];
  for (const d of decoded) {
    const mod = modules[d.moduleIndex];
    if (!mod || !getSpec(d.specId)) continue;
    out.push({
      id: nextId('it'),
      moduleId: mod.id,
      specId: d.specId,
      position: [d.x, 0, d.z],
      rotationY: d.rotationY,
      colorOverride: d.colorOverride,
    });
  }
  return out;
}

/** 走进某个房间时优先站进最大的那间，小房间站进去只能看到墙 */
export function largestModule(modules: PlacedModule[]): PlacedModule | null {
  let best: PlacedModule | null = null;
  let bestArea = 0;
  for (const m of modules) {
    const s = getSample(m.sampleId);
    if (!s) continue;
    const area = s.size[0] * s.size[1];
    if (area > bestArea) {
      best = m;
      bestArea = area;
    }
  }
  return best;
}

export function conflictingModules(modules: PlacedModule[]) {
  const bad = new Set<string>();
  for (let i = 0; i < modules.length; i += 1) {
    const a = modules[i];
    const sa = getSample(a.sampleId);
    if (!sa) continue;
    for (let j = i + 1; j < modules.length; j += 1) {
      const b = modules[j];
      const sb = getSample(b.sampleId);
      if (!sb) continue;
      if (rectsOverlap(moduleRect(a, sa), moduleRect(b, sb), 0.02)) {
        bad.add(a.id);
        bad.add(b.id);
      }
    }
  }
  return bad;
}

/** 家具实际的占地矩形：旋转 90° 后宽高互换，和家具网格画的是同一套尺寸 */
function itemRect(spec: FurnitureSpec, x: number, z: number, rotationY: number): Rect {
  const [w, d] = footprintOf(spec.size, rotationY);
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
}

/**
 * 座位能不能真的推进桌子底下收着：只有餐椅/书桌椅配餐桌或书桌。
 * 沙发、单椅配茶几或边几都不算——它们坐在那儿就是占了桌面的地方。
 */
function tucksUnderTable(seating: FurnitureSpec, table: FurnitureSpec) {
  return seating.primitive === 'chair' && (table.primitive === 'diningTable' || table.primitive === 'desk');
}

/**
 * 两件家具算不算撞车。跳过规则只有这一份：贴墙的不占地方、只有真会塞进桌下的座位才放行、
 * 声明过叠放的那一对（电视压电视柜）不算撞、0.02 的容差（贴着挪不算压）。
 * conflictingItems 描边和 itemFits 拦截都走这里。
 */
function itemsCollide(a: PlacedItem, sa: FurnitureSpec, b: PlacedItem, sb: FurnitureSpec) {
  if (isFlatCategory(sa.category) || isFlatCategory(sb.category)) return false;
  if (stacksOn(sa, sb) || stacksOn(sb, sa)) return false;
  if (
    (sa.category === 'table' && sb.category === 'seating' && tucksUnderTable(sb, sa)) ||
    (sb.category === 'table' && sa.category === 'seating' && tucksUnderTable(sa, sb))
  )
    return false;
  return rectsOverlap(
    itemRect(sa, a.position[0], a.position[2], a.rotationY),
    itemRect(sb, b.position[0], b.position[2], b.rotationY),
    0.02,
  );
}

/** 家具只在同一个房间内互相判重叠，跨房间撞了也不影响观感 */
export function conflictingItems(items: PlacedItem[]) {
  const byModule = new Map<string, PlacedItem[]>();
  for (const it of items) {
    if (!getSpec(it.specId)) continue;
    const list = byModule.get(it.moduleId) ?? [];
    list.push(it);
    byModule.set(it.moduleId, list);
  }
  const bad = new Set<string>();
  for (const list of byModule.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        if (itemsCollide(a, getSpec(a.specId)!, b, getSpec(b.specId)!)) {
          bad.add(a.id);
          bad.add(b.id);
        }
      }
    }
  }
  return bad;
}

/**
 * 家具放到 (x, z) 会不会压到同房间的其他家具——松手时判一次，false 让界面退回拖动前坐标。
 * 口径和 conflictingItems 完全一致（共用 itemsCollide）；拖出房间界外不在这里判，由调用方 clamp。
 */
export function itemFits(items: PlacedItem[], id: string, x: number, z: number, rotationY: number): boolean {
  const moving = items.find((it) => it.id === id);
  const spec = moving && getSpec(moving.specId);
  if (!moving || !spec) return true;
  const candidate = { ...moving, position: [x, 0, z] as [number, number, number], rotationY };
  return !overlapsItems(items, candidate, spec);
}

function overlapsItems(items: PlacedItem[], candidate: PlacedItem, spec: FurnitureSpec) {
  return items.some((other) => {
    if (other.id === candidate.id || other.moduleId !== candidate.moduleId) return false;
    const otherSpec = getSpec(other.specId);
    return !!otherSpec && itemsCollide(candidate, spec, other, otherSpec);
  });
}

export function itemPlacementIssue(module: PlacedModule, items: PlacedItem[], candidate: PlacedItem): 'bounds' | 'overlap' | null {
  const spec = getSpec(candidate.specId);
  const sample = getSample(module.sampleId);
  if (!spec || !sample) return 'bounds';
  const room = roomRect(sample);
  const box = itemRect(spec, candidate.position[0], candidate.position[2], candidate.rotationY);
  if (box.minX < room.minX - EPS || box.maxX > room.maxX + EPS ||
      box.minZ < room.minZ - EPS || box.maxZ > room.maxZ + EPS) return 'bounds';
  return overlapsItems(items, candidate, spec) ? 'overlap' : null;
}

interface Snapshot {
  modules: PlacedModule[];
  items: PlacedItem[];
  styleId: string;
  targetArea: number | null;
  selectedModuleId: string | null;
  selectedItemId: string | null;
}

/** 撤销要回到的状态 + 界面上「已移动「餐椅」」那句话 */
interface HistoryEntry {
  snapshot: Snapshot;
  label: string;
}

const EPS = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) <= EPS;

const sameVec3 = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => near(v, b[i]));

/** colorOverride 的键顺序跟着赋值顺序变，逐 role 取值比，别用 JSON.stringify */
function sameOverride(a: PlacedItem['colorOverride'], b: PlacedItem['colorOverride']) {
  const roles = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const role of roles) {
    if (a?.[role as MaterialRole] !== b?.[role as MaterialRole]) return false;
  }
  return true;
}

function sameModule(a: PlacedModule, b: PlacedModule) {
  return (
    a.id === b.id &&
    a.sampleId === b.sampleId &&
    near(a.x, b.x) &&
    near(a.z, b.z) &&
    near(a.rotationY, b.rotationY) &&
    (a.finishes?.wall ?? null) === (b.finishes?.wall ?? null) &&
    (a.finishes?.floor ?? null) === (b.finishes?.floor ?? null)
  );
}

function sameItem(a: PlacedItem, b: PlacedItem) {
  return (
    a.id === b.id &&
    a.moduleId === b.moduleId &&
    a.specId === b.specId &&
    near(a.rotationY, b.rotationY) &&
    sameVec3(a.position, b.position) &&
    sameOverride(a.colorOverride, b.colorOverride)
  );
}

export function snapshotsEqual(a: Snapshot, b: Snapshot) {
  if (a.styleId !== b.styleId || a.targetArea !== b.targetArea) return false;
  if (a.modules.length !== b.modules.length || a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.modules.length; i += 1) if (!sameModule(a.modules[i], b.modules[i])) return false;
  for (let i = 0; i < a.items.length; i += 1) if (!sameItem(a.items[i], b.items[i])) return false;
  return true;
}

const snapshotOf = (s: Snapshot): Snapshot => ({
  modules: s.modules,
  items: s.items,
  styleId: s.styleId,
  targetArea: s.targetArea,
  selectedModuleId: s.selectedModuleId,
  selectedItemId: s.selectedItemId,
});

const moduleName = (sampleId: string) => getSample(sampleId)?.name ?? '房间';
const itemName = (specId: string) => getSpec(specId)?.name ?? '家具';

interface SceneState extends Snapshot {
  viewMode: ViewMode;
  /** 鼠标扫过的房间：只用来决定短暂亮一下名牌，不算选中 */
  hoveredModuleId: string | null;
  /** 名牌默认只给选中的房间留一块，常开全部门牌容易糊成一团 */
  showAllLabels: boolean;
  /** 正在拖的东西，画布上给一句「在动的是房间还是家具」 */
  dragLabel: string | null;
  /** 谁占着鼠标：拖家具时房间的扫过高亮和光标要让开 */
  dragKind: 'module' | 'item' | null;
  /** 拖动中的家具吸到哪面墙（房间本地）：渲染层拿它画沿墙参考线，松手即清 */
  wallSnap: { moduleId: string; wall: WallSide } | null;
  /** 拖动中的家具对齐到哪条线（房间本地的 x 或 z 值）：渲染层拿它画贯穿房间的对齐参考线，松手即清 */
  alignSnap: { moduleId: string; axis: 'x' | 'z'; value: number } | null;
  /** 等待摆到画布上的房间模块 */
  pendingSampleId: string | null;
  /** 等待摆进当前房间的家具体 */
  pendingSpecId: string | null;
  /** 自增一次就把相机重新推到能看全画布的位置 */
  fitSignal: number;
  /** 用户主动点房间时才自增：相机凑近这一间，生成整套房时不该连着跳 */
  focusSignal: number;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** 一次手势（拖动）正在进行中：界面用它屏蔽 R / Delete / Ctrl+Z */
  editing: boolean;
  /** 最近一次真正生效的编辑，界面直接显示 label */
  lastAction: { label: string; at: number } | null;
  placementError: { message: string; at: number } | null;
  /** 本地存档列表（localStorage），新存的排前面 */
  localPlans: LocalPlan[];

  requestFit: () => void;
  /** 选中某间并把镜头凑过去 */
  focusModule: (id: string | null) => void;
  loadTemplate: (id: string) => void;
  /** 从分享链接恢复，不写历史，恢复完就是新起点；items 缺省用样例默认摆法 */
  hydrate: (mods: Omit<PlacedModule, 'id'>[], styleId: string, items?: DecodedItem[]) => void;
  /** 存一份本地档，返回档案 id；快照走 share.ts 的格式，恢复用 restoreLocalPlan */
  saveLocalPlan: (name?: string) => string;
  /** 解码并恢复存档；快照坏掉返回 false，档案保留给用户自己删 */
  restoreLocalPlan: (id: string) => boolean;
  deleteLocalPlan: (id: string) => void;
  /** 一句话生成整套房：写进历史，并自动选中最大的那间 */
  generateScene: (mods: Omit<PlacedModule, 'id'>[], styleId: string, targetArea?: number | null) => void;
  setStyle: (id: string) => void;
  setViewMode: (m: ViewMode) => void;
  setPendingSample: (id: string | null) => void;
  setPendingItem: (id: string | null) => void;
  selectModule: (id: string | null) => void;
  selectItem: (id: string | null) => void;
  setHoveredModule: (id: string | null) => void;
  toggleAllLabels: () => void;
  setDragLabel: (label: string | null) => void;
  setDragKind: (kind: 'module' | 'item' | null) => void;
  setWallSnap: (v: { moduleId: string; wall: WallSide } | null) => void;
  setAlignSnap: (v: { moduleId: string; axis: 'x' | 'z'; value: number } | null) => void;

  /** 手势开始：记下起始快照，重复调用不会叠第二份 */
  beginEdit: () => void;
  /** 手势结束：状态真变了才落一条历史 */
  endEdit: (label: string) => void;

  addModule: (sampleId: string, x: number, z: number, rotationY: number) => string;
  moveModule: (id: string, x: number, z: number) => void;
  rotateModule: (id: string, delta: number) => void;
  removeModule: (id: string) => void;
  swapSample: (moduleId: string, sampleId: string) => boolean;

  addItem: (moduleId: string, specId: string, x: number, z: number, rotationY: number) => boolean;
  moveItem: (id: string, x: number, z: number, rotY?: number) => void;
  rotateItem: (id: string, delta: number) => void;
  removeItem: (id: string) => void;
  duplicateItem: (id: string) => void;
  setItemColor: (id: string, role: string, color: string) => void;
  /** 选中房间的墙面/地板材质；presetId 为 null 表示恢复跟随全屋风格。与换色同粒度，一次点击一条历史 */
  setFinish: (moduleId: string, surface: 'wall' | 'floor', presetId: string | null) => void;

  clearAll: () => void;
  undo: () => void;
  redo: () => void;
}

function restoreSnapshot(s: SceneState, target: Snapshot): Partial<SceneState> {
  const current = target.modules.find((m) => m.id === s.selectedModuleId);
  const historical = target.modules.find((m) => m.id === target.selectedModuleId);
  const sameLayout = s.modules.length === target.modules.length && s.modules.every((m, i) => sameModule(m, target.modules[i]));
  const viewMode = s.viewMode === 'walk' && target.modules.length ? 'walk' : 'doll';
  // 串门后撤销配色或家具，不该把人送回编辑时所在的房间。
  const selected = viewMode === 'walk'
    ? (sameLayout ? current ?? historical : historical ?? current) ?? largestModule(target.modules)
    : historical;
  const selectedModuleId = selected?.id ?? null;
  const selectedItemId = target.items.find((it) => it.id === target.selectedItemId && it.moduleId === selectedModuleId)?.id ?? null;
  const previous = s.modules.find((m) => m.id === s.selectedModuleId);
  const refocus = viewMode === 'walk' && selected && (!previous || !sameModule(previous, selected));
  const refit = viewMode === 'doll' && (s.viewMode !== viewMode || s.modules.length !== target.modules.length ||
    s.modules.some((m) => !target.modules.some((t) => t.id === m.id)));
  return {
    ...target,
    viewMode,
    selectedModuleId,
    selectedItemId,
    pendingSampleId: null,
    pendingSpecId: null,
    hoveredModuleId: null,
    focusSignal: s.focusSignal + (refocus ? 1 : 0),
    fitSignal: s.fitSignal + (refit ? 1 : 0),
  };
}

const HISTORY_LIMIT = 50;
/** 连点同一件家具的同一部位：这段时间内的换色合成一条历史 */
const COLOR_MERGE_MS = 600;

const start = houseTemplates.find((template) => template.id === 'two-bed')!;
const startModules: PlacedModule[] = start.modules.map((m) => ({ ...m, id: nextId('rm') }));
const startItems: PlacedItem[] = startModules.flatMap((m) => instantiate(m.sampleId, m.id));

export const useScene = create<SceneState>((set, get) => {
  let draft: Snapshot | null = null;
  /** 手势被打断（松手在画布外 / 切走窗口）时用的兜底标签 */
  let gestureLabel: string | null = null;
  /** 只在 recordHistory 里读写，所以不需要进公开类型 */
  let colorBurst: { key: string; at: number; pastLen: number } | null = null;

  const abortGesture = () => {
    if (draft) endEdit(gestureLabel ?? '移动');
  };

  let armed = false;
  const armSafety = () => {
    if (armed || typeof window === 'undefined') return;
    armed = true;
    // 松手在画布外、pointercancel、切走窗口：手势都得收尾，否则历史栈一直悬着
    window.addEventListener('pointerup', abortGesture);
    window.addEventListener('pointercancel', abortGesture);
    window.addEventListener('blur', abortGesture);
  };
  const disarmSafety = () => {
    if (!armed || typeof window === 'undefined') return;
    armed = false;
    window.removeEventListener('pointerup', abortGesture);
    window.removeEventListener('pointercancel', abortGesture);
    window.removeEventListener('blur', abortGesture);
  };

  const closeDraft = () => {
    draft = null;
    gestureLabel = null;
    disarmSafety();
    return { editing: false, placementError: null };
  };

  /**
   * 把 before → 当前状态记成一条历史。
   * mergeKey 非空表示这条可以合并进栈顶（换色连点），前提是栈顶还是这一波按下去的那条。
   */
  const recordHistory = (before: Snapshot, label: string, mergeKey: string | null) =>
    set((s) => {
      const now = Date.now();
      if (snapshotsEqual(before, snapshotOf(s))) return draft ? closeDraft() : s;
      if (
        mergeKey &&
        colorBurst &&
        colorBurst.key === mergeKey &&
        now - colorBurst.at < COLOR_MERGE_MS &&
        colorBurst.pastLen === s.past.length &&
        s.past.length > 0
      ) {
        // 只刷新栈顶那条的时间，不再压一份快照
        colorBurst = { key: mergeKey, at: now, pastLen: colorBurst.pastLen };
        return { ...closeDraft(), lastAction: { label, at: now } };
      }
      colorBurst = mergeKey ? { key: mergeKey, at: now, pastLen: s.past.length + 1 } : null;
      return {
        ...closeDraft(),
        past: [...s.past, { snapshot: before, label }].slice(-HISTORY_LIMIT),
        future: [],
        lastAction: { label, at: now },
      };
    });

  const beginEdit = () => {
    if (draft) return;
    draft = snapshotOf(get());
    set({ editing: true, placementError: null });
    armSafety();
  };

  const endEdit = (label: string) => recordHistory(draft ?? snapshotOf(get()), label, null);

  const commit = (label: string, patch: Partial<Snapshot>) =>
    set((s) => {
      const before = draft ?? snapshotOf(s);
      const next = { ...snapshotOf(s), ...patch };
      if (snapshotsEqual(before, next)) return closeDraft();
      colorBurst = null;
      return {
        ...closeDraft(),
        ...next,
        past: [...s.past, { snapshot: before, label }].slice(-HISTORY_LIMIT),
        future: [],
        lastAction: { label, at: Date.now() },
      };
    });

  return {
    modules: startModules,
    items: startItems,
    styleId: 'japandi',
    targetArea: null,
    viewMode: 'doll',
    selectedModuleId: null,
    selectedItemId: null,
    hoveredModuleId: null,
    showAllLabels: false,
    dragLabel: null,
    wallSnap: null,
    alignSnap: null,
    dragKind: null,
    pendingSampleId: null,
    pendingSpecId: null,
    fitSignal: 0,
    focusSignal: 0,
    past: [],
    future: [],
    editing: false,
    lastAction: null,
    placementError: null,
    localPlans: loadLocalPlans(),

    beginEdit,
    endEdit,

    requestFit: () => set((s) => ({ fitSignal: s.fitSignal + 1, viewMode: 'doll' })),
    focusModule: (id) =>
      set((s) => ({
        selectedModuleId: id,
        selectedItemId: null,
        pendingSampleId: null,
        pendingSpecId: null,
        focusSignal: s.focusSignal + 1,
      })),

    loadTemplate: (id) => {
      const t = houseTemplates.find((x) => x.id === id) ?? houseTemplates[0];
      const mods = t.modules.map((m) => ({ ...m, id: nextId('rm') }));
      commit(`载入「${t.name}」`, { modules: mods, items: mods.flatMap((m) => instantiate(m.sampleId, m.id)), targetArea: null });
      set((s) => ({
        viewMode: 'doll',
        selectedModuleId: null,
        selectedItemId: null,
        pendingSampleId: null,
        pendingSpecId: null,
        hoveredModuleId: null,
        fitSignal: s.fitSignal + 1,
      }));
    },

    hydrate: (mods, styleId, decodedItems) => {
      const withIds = mods.map((m) => ({ ...m, id: nextId('rm') }));
      // 恢复出来的 id 要带进 items，所以走 set 不走 commit；历史在这里清零
      closeDraft();
      colorBurst = null;
      set((s) => ({
        viewMode: 'doll',
        pendingSampleId: null,
        pendingSpecId: null,
        hoveredModuleId: null,
        modules: withIds,
        items: decodedItems ? restoreItems(withIds, decodedItems) : withIds.flatMap((m) => instantiate(m.sampleId, m.id)),
        styleId: getStyle(styleId).id,
        targetArea: null,
        selectedModuleId: null,
        selectedItemId: null,
        past: [],
        future: [],
        editing: false,
        lastAction: null,
        placementError: null,
        fitSignal: s.fitSignal + 1,
      }));
    },

    saveLocalPlan: (name) => {
      const s = get();
      const plan: LocalPlan = {
        id: nextId('plan'),
        name: name || defaultPlanName(),
        createdAt: Date.now(),
        snapshot: encodeScene(s.modules, s.styleId, s.items),
      };
      const list = [plan, ...get().localPlans].slice(0, MAX_PLANS);
      persistLocalPlans(list);
      set({ localPlans: list });
      return plan.id;
    },

    restoreLocalPlan: (id) => {
      const plan = get().localPlans.find((p) => p.id === id);
      if (!plan) return false;
      const scene = decodeScene(plan.snapshot);
      if (!scene) return false;
      get().hydrate(scene.modules, scene.styleId, scene.items);
      return true;
    },

    deleteLocalPlan: (id) => {
      const list = get().localPlans.filter((p) => p.id !== id);
      persistLocalPlans(list);
      set({ localPlans: list });
    },

    generateScene: (mods, styleId, targetArea = null) => {
      const withIds = mods.map((m) => ({ ...m, id: nextId('rm') }));
      commit(`生成「${getStyle(styleId).name}」`, {
        modules: withIds,
        items: withIds.flatMap((m) => instantiate(m.sampleId, m.id)),
        styleId: getStyle(styleId).id,
        targetArea,
      });
      const biggest = largestModule(withIds);
      set((s) => ({
        viewMode: 'doll',
        hoveredModuleId: null,
        selectedModuleId: biggest ? biggest.id : null,
        selectedItemId: null,
        pendingSampleId: null,
        pendingSpecId: null,
        fitSignal: s.fitSignal + 1,
      }));
    },

    setStyle: (id) => {
      const style = getStyle(id);
      beginEdit();
      set({ styleId: style.id });
      endEdit(`换成「${style.name}」`);
    },
    setViewMode: (m) =>
      set((s) => {
        const selected = s.modules.find((room) => room.id === s.selectedModuleId);
        const sel = (selected ?? (m === 'walk' ? largestModule(s.modules) : null))?.id ?? null;
        return {
          viewMode: m === 'walk' && sel ? 'walk' : 'doll',
          selectedModuleId: sel,
          selectedItemId: null,
          pendingSampleId: null,
          pendingSpecId: null,
          focusSignal: s.focusSignal + (m === 'walk' && s.viewMode === 'walk' && sel !== s.selectedModuleId ? 1 : 0),
        };
      }),
    setPendingSample: (id) => set((s) => ({
      viewMode: id ? 'doll' : s.viewMode,
      pendingSampleId: id,
      pendingSpecId: null,
      selectedModuleId: !id && s.viewMode === 'walk' ? s.selectedModuleId : null,
      selectedItemId: null,
    })),
    setPendingItem: (id) => set({ pendingSpecId: id, pendingSampleId: null, placementError: null }),
    selectModule: (id) => set({ selectedModuleId: id, selectedItemId: null, pendingSpecId: null, pendingSampleId: null, placementError: null }),
    selectItem: (id) => set({ selectedItemId: id }),
    setHoveredModule: (id) => set((s) => (s.hoveredModuleId === id ? s : { hoveredModuleId: id })),
    toggleAllLabels: () => set((s) => ({ showAllLabels: !s.showAllLabels })),
    setDragLabel: (label) => set((s) => (s.dragLabel === label ? s : { dragLabel: label })),
    setDragKind: (kind) => set((s) => (s.dragKind === kind ? s : { dragKind: kind })),
    // 拖动中每帧都会算吸附，值没变就不动 store，免得参考线层跟着白渲染
    setWallSnap: (v) =>
      set((s) =>
        s.wallSnap?.moduleId === v?.moduleId && s.wallSnap?.wall === v?.wall ? s : { wallSnap: v },
      ),
    setAlignSnap: (v) =>
      set((s) =>
        s.alignSnap?.moduleId === v?.moduleId && s.alignSnap?.axis === v?.axis && s.alignSnap?.value === v?.value
          ? s
          : { alignSnap: v },
      ),

    addModule: (sampleId, x, z, rotationY) => {
      const mod: PlacedModule = { id: nextId('rm'), sampleId, x, z, rotationY };
      commit(`加入「${moduleName(sampleId)}」`, {
        modules: [...get().modules, mod],
        items: [...get().items, ...instantiate(sampleId, mod.id)],
      });
      set({ selectedModuleId: mod.id, pendingSampleId: null });
      return mod.id;
    },

    // 拖动期间只改坐标，历史由 beginEdit/endEdit 在手势两端各记一次
    moveModule: (id, x, z) =>
      set((s) => {
        const mod = s.modules.find((m) => m.id === id);
        const sample = mod ? getSample(mod.sampleId) : null;
        if (!mod || !sample) return s;
        const fit = fitModule(s.modules, id, sample, x, z, mod.rotationY);
        // 放不下就不动：房间顶在邻居边缘上，任何路径都不会互相穿插
        if (fit.blocked) return s;
        if (draft) gestureLabel = `移动「${moduleName(mod.sampleId)}」`;
        return { modules: s.modules.map((m) => (m.id === id ? { ...m, x: fit.x, z: fit.z } : m)) };
      }),

    rotateModule: (id, delta) => {
      const mod = get().modules.find((m) => m.id === id);
      const sample = mod ? getSample(mod.sampleId) : null;
      if (!mod || !sample) return;
      const rotationY = mod.rotationY + delta;
      // 转一下就撞邻居：不转。这里只判重叠——共边坐标往往不在 0.5m 格上，
      // 走 fitModule 会先把房间取整压进邻居，再磁吸回来，转个 90° 反倒被当成「要挪位」拒掉
      if (!fitsAt(get().modules, id, sample, mod.x, mod.z, rotationY)) return;
      beginEdit();
      set((s) => ({ modules: s.modules.map((m) => (m.id === id ? { ...m, rotationY } : m)) }));
      endEdit(`旋转「${moduleName(mod.sampleId)}」`);
      if (get().viewMode === 'walk' && get().selectedModuleId === id) set((s) => ({ focusSignal: s.focusSignal + 1 }));
    },

    removeModule: (id) => {
      const s = get();
      const mod = s.modules.find((m) => m.id === id);
      if (!mod) return;
      const modules = s.modules.filter((m) => m.id !== id);
      const items = s.items.filter((it) => it.moduleId !== id);
      const selectedModuleId = modules.find((m) => m.id === s.selectedModuleId)?.id ??
        (s.viewMode === 'walk' ? largestModule(modules)?.id ?? null : null);
      commit(`删除「${moduleName(mod.sampleId)}」`, {
        modules,
        items,
        selectedModuleId,
        selectedItemId: items.find((it) => it.id === s.selectedItemId)?.id ?? null,
      });
      set({
        viewMode: modules.length ? s.viewMode : 'doll',
        hoveredModuleId: null,
        focusSignal: s.focusSignal + (s.viewMode === 'walk' && selectedModuleId && selectedModuleId !== s.selectedModuleId ? 1 : 0),
      });
    },

    swapSample: (moduleId, sampleId) => {
      const s = get();
      const mod = s.modules.find((m) => m.id === moduleId);
      const sample = getSample(sampleId);
      if (!mod || !sample) return false;
      if (mod.sampleId === sampleId) return true;
      if (!fitsAt(s.modules, moduleId, sample, mod.x, mod.z, mod.rotationY)) return false;
      commit(`房间换成「${moduleName(sampleId)}」`, {
        modules: s.modules.map((m) => (m.id === moduleId ? { ...m, sampleId } : m)),
        items: [...s.items.filter((it) => it.moduleId !== moduleId), ...instantiate(sampleId, moduleId)],
        selectedItemId: null,
      });
      if (s.viewMode === 'walk' && s.selectedModuleId === moduleId) set({ focusSignal: s.focusSignal + 1 });
      return true;
    },

    addItem: (moduleId, specId, x, z, rotationY) => {
      const s = get();
      const module = s.modules.find((m) => m.id === moduleId);
      if (!module || !getSpec(specId)) return false;
      const item: PlacedItem = { id: nextId('it'), moduleId, specId, position: [x, 0, z], rotationY };
      const issue = itemPlacementIssue(module, s.items, item);
      if (issue) {
        set({ placementError: { message: issue === 'bounds' ? '放不下：家具超出房间边界，请换个位置或更小的家具' : '放不下：这里会压到别的家具，请换个位置', at: Date.now() } });
        return false;
      }
      commit(`加入「${itemName(specId)}」`, { items: [...s.items, item], selectedModuleId: moduleId, selectedItemId: item.id });
      set({ pendingSpecId: null, pendingSampleId: null });
      return true;
    },

    moveItem: (id, x, z, rotY) =>
      set((s) => {
        if (draft) gestureLabel = `移动「${itemName(s.items.find((it) => it.id === id)?.specId ?? '')}」`;
        return {
          items: s.items.map((it) =>
            it.id === id
              ? { ...it, position: [x, it.position[1], z], ...(rotY === undefined ? null : { rotationY: rotY }) }
              : it,
          ),
        };
      }),

    rotateItem: (id, delta) => {
      const s = get();
      const it = s.items.find((x) => x.id === id);
      const module = it && s.modules.find((m) => m.id === it.moduleId);
      if (!it || !module) return;
      const candidate = { ...it, rotationY: it.rotationY + delta };
      const issue = itemPlacementIssue(module, s.items, candidate);
      if (issue) {
        set({ placementError: { message: issue === 'bounds' ? '不能旋转：转动后会超出房间边界，已保留原朝向' : '不能旋转：转动后会压到别的家具，已保留原朝向', at: Date.now() } });
        return;
      }
      commit(`旋转「${itemName(it.specId)}」`, { items: s.items.map((x) => x.id === id ? candidate : x) });
    },

    removeItem: (id) => {
      const src = get().items.find((it) => it.id === id);
      commit(`删除「${itemName(src?.specId ?? '')}」`, { items: get().items.filter((it) => it.id !== id) });
      set({ selectedItemId: null });
    },

    duplicateItem: (id) => {
      const s = get();
      const src = s.items.find((it) => it.id === id);
      const module = src && s.modules.find((m) => m.id === src.moduleId);
      const spec = src && getSpec(src.specId);
      const sample = module && getSample(module.sampleId);
      if (!src || !module || !spec || !sample) return;
      const rect = roomRect(sample);
      const [w, d] = footprintOf(spec.size, src.rotationY);
      const axis = (min: number, max: number, origin: number) => {
        if (min > max + EPS) return [];
        const values = new Set([min, max]);
        if (origin >= min && origin <= max) values.add(origin);
        for (let n = Math.ceil(min / ITEM_GRID); n <= Math.floor(max / ITEM_GRID); n++) values.add(n * ITEM_GRID);
        return [...values];
      };
      const xs = axis(rect.minX + w / 2, rect.maxX - w / 2, src.position[0]);
      const zs = axis(rect.minZ + d / 2, rect.maxZ - d / 2, src.position[2]);
      const positions = xs.flatMap((x) => zs.map((z) => ({ x, z, distance: (x - src.position[0]) ** 2 + (z - src.position[2]) ** 2 })))
        .filter((p) => p.distance > EPS)
        .sort((a, b) => a.distance - b.distance || a.x - b.x || a.z - b.z);
      const copy: PlacedItem = { ...src, id: nextId('it'), colorOverride: src.colorOverride ? { ...src.colorOverride } : undefined };
      const position = positions.find(({ x, z }) => !itemPlacementIssue(module, s.items, { ...copy, position: [x, src.position[1], z] }));
      if (!position) {
        set({ placementError: { message: '无法复制：当前房间没有可用的摆放位置，请先腾出空间', at: Date.now() } });
        return;
      }
      copy.position = [position.x, src.position[1], position.z];
      commit(`复制「${itemName(src.specId)}」`, { items: [...s.items, copy], selectedModuleId: module.id, selectedItemId: copy.id });
    },

    setItemColor: (id, role, color) => {
      const src = get().items.find((it) => it.id === id);
      if (!src) return;
      const before = snapshotOf(get());
      set((s) => ({
        items: s.items.map((it) =>
          it.id === id ? { ...it, colorOverride: { ...it.colorOverride, [role]: color } } : it,
        ),
      }));
      recordHistory(before, `换色「${itemName(src.specId)}」`, `${id}|${role}`);
    },

    setFinish: (moduleId, surface, presetId) => {
      const mod = get().modules.find((m) => m.id === moduleId);
      if (!mod) return;
      // 色卡只发合法 id，脏 id（或面放错了）直接忽略，不让历史凭空多一条
      if (presetId !== null && surfaceById(presetId)?.surface !== surface) return;
      const before = snapshotOf(get());
      set((s) => ({
        modules: s.modules.map((m) => {
          if (m.id !== moduleId) return m;
          const finishes = { ...m.finishes };
          if (presetId === null) delete finishes[surface];
          else finishes[surface] = presetId;
          return { ...m, finishes: Object.keys(finishes).length ? finishes : undefined };
        }),
      }));
      recordHistory(
        before,
        `${presetId ? '换' : '恢复'}「${moduleName(mod.sampleId)}」${surface === 'wall' ? '墙面' : '地板'}`,
        `${moduleId}|${surface}`,
      );
    },

    clearAll: () => {
      commit('清空全屋', { modules: [], items: [], targetArea: null, selectedModuleId: null, selectedItemId: null });
      set((s) => ({
        viewMode: 'doll',
        pendingSampleId: null,
        pendingSpecId: null,
        hoveredModuleId: null,
        fitSignal: s.fitSignal + 1,
      }));
    },

    undo: () =>
      set((s) => {
        const prev = s.past[s.past.length - 1];
        if (!prev) return s;
        colorBurst = null;
        return {
          ...closeDraft(),
          ...restoreSnapshot(s, prev.snapshot),
          past: s.past.slice(0, -1),
          future: [{ snapshot: snapshotOf(s), label: prev.label }, ...s.future].slice(0, HISTORY_LIMIT),
          lastAction: null,
        };
      }),

    redo: () =>
      set((s) => {
        const [next, ...rest] = s.future;
        if (!next) return s;
        colorBurst = null;
        return {
          ...closeDraft(),
          ...restoreSnapshot(s, next.snapshot),
          past: [...s.past, { snapshot: snapshotOf(s), label: next.label }].slice(-HISTORY_LIMIT),
          future: rest,
          lastAction: { label: next.label, at: Date.now() },
        };
      }),
  };
});
