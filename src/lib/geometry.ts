import { getSpec } from '../data/furniture';
import { getSample } from '../data/roomSamples';
import type { FurnitureSpec, Opening, PlacedItem, PlacedModule, RoomSample, RoomSpec, Vec3, WallSide } from '../types';

export const WALL_THICKNESS = 0.12;
/** 画布网格，房间模块按这个步长吸附 */
export const MODULE_GRID = 0.5;
/** 家具吸附步长 */
export const ITEM_GRID = 0.1;

export interface WallBox {
  /** 房间本地坐标系下的盒子中心 */
  center: Vec3;
  size: Vec3;
  side: WallSide;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** 本地矩形：房间中心就是原点 */
export function roomRect(room: RoomSpec): Rect {
  const [w, d] = room.size;
  return { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 };
}

function edgeOf(room: RoomSpec, side: WallSide) {
  const r = roomRect(room);
  switch (side) {
    case 'north':
      return { fixed: r.minZ, from: r.minX, length: r.maxX - r.minX, axis: 'x' as const };
    case 'south':
      return { fixed: r.maxZ, from: r.minX, length: r.maxX - r.minX, axis: 'x' as const };
    case 'west':
      return { fixed: r.minX, from: r.minZ, length: r.maxZ - r.minZ, axis: 'z' as const };
    case 'east':
      return { fixed: r.maxX, from: r.minZ, length: r.maxZ - r.minZ, axis: 'z' as const };
  }
}

function boxAt(axis: 'x' | 'z', along: number, fixed: number, y: number, len: number, h: number) {
  const t = WALL_THICKNESS;
  return axis === 'x'
    ? { center: [along, y, fixed] as Vec3, size: [len, h, t] as Vec3 }
    : { center: [fixed, y, along] as Vec3, size: [t, h, len] as Vec3 };
}

/**
 * 把每面墙沿洞口切成实心块：洞口左侧、右侧、下侧、上侧。
 * 这样不用做 CSG 布尔，也能让阳光真的从窗口照进来。
 * extra 是隔壁的门在这面墙上补开的洞：两边同一位置都有洞，才算真的能穿过去。
 */
export function buildWalls(room: RoomSpec, extra?: Opening[]): WallBox[] {
  const sides: WallSide[] = ['north', 'south', 'west', 'east'];
  const out: WallBox[] = [];

  for (const side of sides) {
    const edge = edgeOf(room, side);
    const openings: Opening[] = [];
    for (const op of [...room.openings, ...(extra ?? [])]) {
      if (op.wall !== side) continue;
      // 补开的洞和自家门洞几乎重合时只留一个，否则会切出零碎的墙块
      const dup = openings.some(
        (o) => Math.min(o.offset + o.width, op.offset + op.width) - Math.max(o.offset, op.offset) > Math.min(o.width, op.width) * 0.5,
      );
      if (!dup) openings.push(op);
    }
    openings.sort((a, b) => a.offset - b.offset);

    let cursor = 0;
    for (const op of openings) {
      const start = Math.max(0, Math.min(edge.length, op.offset));
      const end = Math.max(0, Math.min(edge.length, op.offset + op.width));
      if (end <= start) continue;

      if (start - cursor > 1e-3) {
        out.push({
          ...boxAt(edge.axis, edge.from + (cursor + start) / 2, edge.fixed, room.height / 2, start - cursor, room.height),
          side,
        });
      }

      const top = Math.min(room.height, op.sill + op.height);
      if (op.sill > 1e-3) {
        out.push({
          ...boxAt(edge.axis, edge.from + (start + end) / 2, edge.fixed, op.sill / 2, end - start, op.sill),
          side,
        });
      }
      if (room.height - top > 1e-3) {
        out.push({
          ...boxAt(edge.axis, edge.from + (start + end) / 2, edge.fixed, (top + room.height) / 2, end - start, room.height - top),
          side,
        });
      }
      cursor = end;
    }

    if (edge.length - cursor > 1e-3) {
      out.push({
        ...boxAt(edge.axis, edge.from + (cursor + edge.length) / 2, edge.fixed, room.height / 2, edge.length - cursor, room.height),
        side,
      });
    }
  }
  return out;
}

/** 窗洞上的玻璃与窗框，供渲染层单独上色 */
export function buildFrames(room: RoomSpec) {
  return room.openings
    .filter((o) => o.kind === 'window')
    .map((op) => {
      const edge = edgeOf(room, op.wall);
      const b = boxAt(edge.axis, edge.from + op.offset + op.width / 2, edge.fixed, op.sill + op.height / 2, op.width, op.height);
      return { opening: op, ...b };
    });
}

export function snap(v: number, step: number) {
  return Math.round(v / step) * step;
}

/** 地毯、绿植这类贴地软饰不参与碰撞，否则摆沙发时会被地毯挡死 */
export function isFlatCategory(category: string) {
  return category === 'decor';
}

/** 家具朝向吸附到 90 度后，包围盒只需把 x/z 互换 */
export function footprintOf(size: Vec3, rotationY: number): [number, number] {
  const quarter = Math.round(rotationY / (Math.PI / 2));
  return quarter % 2 === 0 ? [size[0], size[2]] : [size[2], size[0]];
}

/** 模块旋转 90 度步长后在世界占地的宽深 */
export function moduleFootprint(sample: RoomSample, rotationY: number): [number, number] {
  const quarter = Math.round(rotationY / (Math.PI / 2));
  return quarter % 2 === 0 ? [sample.size[0], sample.size[1]] : [sample.size[1], sample.size[0]];
}

export function moduleRect(module: PlacedModule, sample: RoomSample): Rect {
  const [w, d] = moduleFootprint(sample, module.rotationY);
  return { minX: module.x - w / 2, maxX: module.x + w / 2, minZ: module.z - d / 2, maxZ: module.z + d / 2 };
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0.01) {
  return a.minX < b.maxX - gap && a.maxX > b.minX + gap && a.minZ < b.maxZ - gap && a.maxZ > b.minZ + gap;
}

// —— 通道净宽：二维矩形近似 ——

/** 单人通行的最小净宽（米）：缝隙低于它就标"狭窄"。只是可视化提示，不是建筑规范审查。 */
export const PASSAGE_MIN = 0.6;
/** 门洞前这个进深以内的家具才算挡门；再远人能绕过去。和补门 nearWall 的 0.45 同口径 */
export const DOOR_CLEAR_DEPTH = 0.45;
/** 沿门洞方向压住这么多宽度才算真堵，擦个边不算 */
export const DOOR_BLOCK_EPS = 0.05;
/** 离墙 1cm 以内就算贴墙：分享链接按厘米取整，贴墙家具解码后会有 5mm 级误差，不能当成死缝 */
export const WALL_FLUSH_EPS = 0.01;

export interface WallSeg {
  side: WallSide;
  axis: 'x' | 'z';
  /** 墙面所在的固定坐标 */
  fixed: number;
  /** 沿墙方向的起止坐标 */
  from: number;
  to: number;
}

/** 四面墙的内侧线段（房间本地坐标），不切门窗：净宽只管墙面，门洞由 doorSpans 单独判 */
export function wallSegs(room: RoomSpec): WallSeg[] {
  return (['north', 'south', 'west', 'east'] as WallSide[]).map((side) => {
    const e = edgeOf(room, side);
    return { side, axis: e.axis, fixed: e.fixed, from: e.from, to: e.from + e.length };
  });
}

export interface WallDistances {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** 家具占地到四面墙内侧线的垂直距离（房间本地坐标），负值表示已出界。
 *  只取正对墙面的垂直缝，不做斜角修正：尺寸标注要的是"这一向离墙多远"，
 *  与 wallGap 的"最近距离"语义不同，二者不要混用。 */
export function wallDistancesOf(room: RoomSpec, r: Rect): WallDistances {
  const rr = roomRect(room);
  return {
    north: r.minZ - rr.minZ,
    south: rr.maxZ - r.maxZ,
    west: r.minX - rr.minX,
    east: rr.maxX - r.maxX,
  };
}

export interface DoorSpan {
  side: WallSide;
  /** 沿墙方向的本地起止坐标 */
  from: number;
  to: number;
}

/** 门洞沿墙的本地区间（offset 是沿墙 0 基坐标，起点随墙侧不同） */
export function doorSpans(room: RoomSpec): DoorSpan[] {
  return room.openings
    .filter((o) => o.kind === 'door')
    .map((o) => {
      const e = edgeOf(room, o.wall);
      return { side: o.wall, from: e.from + o.offset, to: e.from + o.offset + o.width };
    });
}

/** 两个轴对齐矩形的最近间隙：斜向取对角距离；重叠或贴住算 0（桌椅豁免是"塞进去"，不算通道问题） */
export function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
}

/** 矩形到墙面的垂直距离：墙面穿进矩形算 0 */
function perpGap(seg: WallSeg, r: Rect): number {
  const pMin = seg.axis === 'x' ? r.minZ : r.minX;
  const pMax = seg.axis === 'x' ? r.maxZ : r.maxX;
  return seg.fixed < pMin ? pMin - seg.fixed : seg.fixed > pMax ? seg.fixed - pMax : 0;
}

/** 矩形到墙段的最近距离：正对墙面取垂直缝，错开墙段端点取对角距离 */
export function wallGap(seg: WallSeg, r: Rect): number {
  const aMin = seg.axis === 'x' ? r.minX : r.minZ;
  const aMax = seg.axis === 'x' ? r.maxX : r.maxZ;
  const perp = perpGap(seg, r);
  if (seg.from <= aMax && seg.to >= aMin) return perp;
  return Math.hypot(perp, Math.min(Math.abs(seg.from - aMax), Math.abs(seg.to - aMin)));
}

export type ClearanceKind = 'narrow' | 'wall' | 'door';

export interface ClearanceIssue {
  kind: ClearanceKind;
  /** 净宽米数：narrow/wall 是缝隙宽，door 是门洞剩余可过宽度 */
  width: number;
  /** 家具 id */
  id: string;
  /** narrow 时与之相邻的另一件家具 id */
  withId?: string;
  /** wall 时是哪面墙 */
  wall?: WallSide;
  /** door 时是哪个门洞 */
  door?: DoorSpan;
}

export interface ClearanceRect {
  id: string;
  rect: Rect;
}

/**
 * 一个房间内的通道净宽问题（本地坐标，二维矩形近似）。
 * blockers 传"会挡路"的家具矩形；地毯等软饰由调用方用 isFlatCategory 滤掉。
 * - narrow：两件家具之间留了缝但窄于 PASSAGE_MIN
 * - wall：家具与墙之间留了 WALL_FLUSH_EPS~PASSAGE_MIN 的死缝（贴墙是正常摆放，不算）
 * - door：门洞前 DOOR_CLEAR_DEPTH 进深内被家具压住，剩余门宽不足 PASSAGE_MIN
 * 重叠不产生 narrow：摆放规则已保证不重叠，桌椅豁免那类重叠是塞进去而非通道。
 */
export function roomClearance(room: RoomSpec, blockers: ClearanceRect[]): ClearanceIssue[] {
  const issues: ClearanceIssue[] = [];

  for (let i = 0; i < blockers.length; i++) {
    for (let j = i + 1; j < blockers.length; j++) {
      const g = rectGap(blockers[i].rect, blockers[j].rect);
      if (g > 0 && g < PASSAGE_MIN) {
        issues.push({ kind: 'narrow', width: g, id: blockers[i].id, withId: blockers[j].id });
      }
    }
  }

  const segs = wallSegs(room);
  for (const seg of segs) {
    for (const b of blockers) {
      const g = wallGap(seg, b.rect);
      if (g > WALL_FLUSH_EPS && g < PASSAGE_MIN) issues.push({ kind: 'wall', width: g, id: b.id, wall: seg.side });
    }
  }

  for (const door of doorSpans(room)) {
    const seg = segs.find((s) => s.side === door.side);
    if (!seg) continue;
    for (const b of blockers) {
      if (perpGap(seg, b.rect) >= DOOR_CLEAR_DEPTH) continue;
      const aMin = seg.axis === 'x' ? b.rect.minX : b.rect.minZ;
      const aMax = seg.axis === 'x' ? b.rect.maxX : b.rect.maxZ;
      const overlap = Math.min(aMax, door.to) - Math.max(aMin, door.from);
      if (overlap <= DOOR_BLOCK_EPS) continue;
      const remaining = door.to - door.from - overlap;
      if (remaining < PASSAGE_MIN) issues.push({ kind: 'door', width: remaining, id: b.id, door });
    }
  }

  return issues;
}

/** 一个房间内"会挡路"的家具矩形：软饰（地毯、绿植）不参与，跨房间的也不带进来 */
export function itemClearanceRects(items: PlacedItem[], moduleId: string): ClearanceRect[] {
  const out: ClearanceRect[] = [];
  for (const it of items) {
    if (it.moduleId !== moduleId) continue;
    const spec = getSpec(it.specId);
    if (!spec || isFlatCategory(spec.category)) continue;
    // 叠在柜子上的东西不占地面通道，也不给别的家具当对齐参考
    if (itemElevation(items, it) > 0) continue;
    const [fw, fd] = footprintOf(spec.size, it.rotationY);
    out.push({
      id: it.id,
      rect: {
        minX: it.position[0] - fw / 2,
        maxX: it.position[0] + fw / 2,
        minZ: it.position[2] - fd / 2,
        maxZ: it.position[2] + fd / 2,
      },
    });
  }
  return out;
}

/** 叠放关系只有声明过的那一对成立：电视压电视柜可以，电视压衣柜不行 */
export function stacksOn(top: FurnitureSpec, base: FurnitureSpec) {
  return !!top.stacksOn?.includes(base.id);
}

/**
 * 叠放高度：家具压到同房间里允许叠放的柜子上时，底面抬到柜面高度，否则落地（0）。
 * 高度由当前位置推出来、不写进坐标：柜子一挪走，电视自然落回地面。
 */
export function itemElevation(items: PlacedItem[], item: PlacedItem): number {
  const spec = getSpec(item.specId);
  if (!spec?.stacksOn?.length) return 0;
  const [fw, fd] = footprintOf(spec.size, item.rotationY);
  const top: Rect = {
    minX: item.position[0] - fw / 2,
    maxX: item.position[0] + fw / 2,
    minZ: item.position[2] - fd / 2,
    maxZ: item.position[2] + fd / 2,
  };
  let lift = 0;
  for (const other of items) {
    if (other.id === item.id || other.moduleId !== item.moduleId) continue;
    const base = getSpec(other.specId);
    if (!base || !stacksOn(spec, base)) continue;
    const [bw, bd] = footprintOf(base.size, other.rotationY);
    const below: Rect = {
      minX: other.position[0] - bw / 2,
      maxX: other.position[0] + bw / 2,
      minZ: other.position[2] - bd / 2,
      maxZ: other.position[2] + bd / 2,
    };
    if (rectsOverlap(top, below, 0.02)) lift = Math.max(lift, base.size[1]);
  }
  return lift;
}

/** 提示条的净宽尾巴：最窄通道 + 堵门数，全没问题返回空串 */
export function clearanceWarn(issues: ClearanceIssue[]): string {
  if (!issues.length) return '';
  const doors = issues.filter((i) => i.kind === 'door').length;
  const narrow = issues.filter((i) => i.kind !== 'door');
  const min = narrow.length ? Math.min(...narrow.map((i) => i.width)) : null;
  const parts: string[] = [];
  if (doors) parts.push(`堵门 ${doors} 处`);
  if (min !== null) parts.push(`通道窄 ${min.toFixed(2)}m`);
  return parts.join(' · ');
}

export interface GapArea {
  x: number;
  z: number;
  /** 沿缝方向的长度与缝宽；rot 是绕 y 的转角（斜向缝隙用） */
  w: number;
  d: number;
  rot: number;
}

/** 把一条净宽问题转成可以画出来的警示区（房间本地坐标）：窄缝画在缝上，堵门画在门洞前 */
export function gapArea(room: RoomSpec, issue: ClearanceIssue, blockers: ClearanceRect[]): GapArea | null {
  if (issue.kind === 'narrow') {
    const a = blockers.find((b) => b.id === issue.id)?.rect;
    const b = blockers.find((b) => b.id === issue.withId)?.rect;
    if (!a || !b) return null;
    // roomClearance 按数组顺序配对，a/b 谁在左、谁在上是任意的，缝必须按面对面的边来量
    const gapX = Math.max(b.minX - a.maxX, a.minX - b.maxX);
    const gapZ = Math.max(b.minZ - a.maxZ, a.minZ - b.maxZ);
    const overX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const overZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
    if (gapX > 0 && gapZ > 0) {
      // 斜向错位：两个最近的角之间拉一条斜带
      const ax = b.minX > a.maxX ? a.maxX : a.minX;
      const az = b.minZ > a.maxZ ? a.maxZ : a.minZ;
      const bx = b.minX > a.maxX ? b.minX : b.maxX;
      const bz = b.minZ > a.maxZ ? b.minZ : b.maxZ;
      return { x: (ax + bx) / 2, z: (az + bz) / 2, w: Math.hypot(bx - ax, bz - az), d: 0.1, rot: Math.atan2(bz - az, bx - ax) };
    }
    if (gapX > 0 && overZ > 0) {
      // x 向隔开、z 向有共同区间：画一条竖缝条
      const x0 = Math.min(a.maxX, b.maxX);
      const x1 = Math.max(a.minX, b.minX);
      const z0 = Math.max(a.minZ, b.minZ);
      const z1 = Math.min(a.maxZ, b.maxZ);
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: gapX, d: Math.max(0.05, z1 - z0), rot: 0 };
    }
    if (gapZ > 0 && overX > 0) {
      // z 向隔开、x 向有共同区间：画一条横缝条
      const z0 = Math.min(a.maxZ, b.maxZ);
      const z1 = Math.max(a.minZ, b.minZ);
      const x0 = Math.max(a.minX, b.minX);
      const x1 = Math.min(a.maxX, b.maxX);
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.max(0.05, x1 - x0), d: gapZ, rot: 0 };
    }
    return null;
  }

  const seg = wallSegs(room).find((s) => s.side === (issue.kind === 'door' ? issue.door?.side : issue.wall));
  if (!seg) return null;

  if (issue.kind === 'wall') {
    const r = blockers.find((b) => b.id === issue.id)?.rect;
    if (!r) return null;
    if (seg.axis === 'x') {
      const x0 = Math.max(r.minX, seg.from);
      const x1 = Math.min(r.maxX, seg.to);
      const z0 = r.minZ >= seg.fixed ? seg.fixed : r.maxZ;
      const z1 = r.minZ >= seg.fixed ? r.minZ : seg.fixed;
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.max(0.05, x1 - x0), d: Math.max(0.05, z1 - z0), rot: 0 };
    }
    const z0 = Math.max(r.minZ, seg.from);
    const z1 = Math.min(r.maxZ, seg.to);
    const x0 = r.minX >= seg.fixed ? seg.fixed : r.maxX;
    const x1 = r.minX >= seg.fixed ? r.minX : seg.fixed;
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.max(0.05, x1 - x0), d: Math.max(0.05, z1 - z0), rot: 0 };
  }

  if (issue.kind === 'door' && issue.door) {
    const depth = 0.35;
    if (seg.axis === 'x') {
      const z0 = issue.door.side === 'north' ? seg.fixed : seg.fixed - depth;
      const z1 = issue.door.side === 'north' ? seg.fixed + depth : seg.fixed;
      return { x: (issue.door.from + issue.door.to) / 2, z: (z0 + z1) / 2, w: issue.door.to - issue.door.from, d: depth, rot: 0 };
    }
    const x0 = issue.door.side === 'west' ? seg.fixed : seg.fixed - depth;
    const x1 = issue.door.side === 'west' ? seg.fixed + depth : seg.fixed;
    return { x: (x0 + x1) / 2, z: (issue.door.from + issue.door.to) / 2, w: depth, d: issue.door.to - issue.door.from, rot: 0 };
  }

  return null;
}

/** 两条边相差多少以内就吸到共边 */
export const MODULE_MAGNET = 0.25;
/** 共边时的浮点噪声：4.1 - 2.1 会比 2 小一丁点，不留余量就会被判成重叠 */
const FIT_EPS = 1e-6;

export interface FitResult {
  x: number;
  z: number;
  /** true = 原位置都放不下，调用方应退回拖动前坐标 */
  blocked: boolean;
  /** true = 吸附到了邻居边缘 */
  snapped: boolean;
}

/** 房间在这个矩形里会不会压到别的房间 */
function overlapsAny(modules: PlacedModule[], movingId: string, rect: Rect) {
  return modules.some((m) => {
    if (m.id === movingId) return false;
    const other = getSample(m.sampleId);
    return other ? rectsOverlap(rect, moduleRect(m, other), FIT_EPS) : false;
  });
}

/**
 * 只判重叠，用给定的精确坐标查，不取整也不吸边。
 * 旋转前问这个就够了：房间绕自己的中心转，位置一个字没动。
 */
export function fitsAt(
  modules: PlacedModule[],
  movingId: string,
  sample: RoomSample,
  x: number,
  z: number,
  rotationY: number,
): boolean {
  const [w, d] = moduleFootprint(sample, rotationY);
  return !overlapsAny(modules, movingId, { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
}

/**
 * 在 modules 里挪动 movingId 到 (x, z)：吸邻边 → 吸附网格 → 检查重叠。
 * 共边优先于网格：差 0.1m 就留一条缝，比贴上去难看多了。
 * 都不合法才 blocked，绝不偷偷把房间挪到远处。
 */
export function fitModule(
  modules: PlacedModule[],
  movingId: string,
  sample: RoomSample,
  x: number,
  z: number,
  rotationY: number,
): FitResult {
  const [w, d] = moduleFootprint(sample, rotationY);
  const rectAt = (cx: number, cz: number): Rect => ({
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
  });
  const collides = (r: Rect) => overlapsAny(modules, movingId, r);

  const gx = snap(x, MODULE_GRID);
  const gz = snap(z, MODULE_GRID);

  // 贴到邻居对应的那条边上：共边不算重叠。
  // 两条轴各攒一份候选再交叉：单轴磁吸只覆盖「另一轴取整后刚好不撞」的摆位，
  // 而 L 形转角的两个贴边来自不同邻居，网格那一边必然压在某个邻居身上，
  // 只有 x 边 × z 边 一起吸才放得进去——否则明明有空位却报 blocked，用户拼到拐角就被无声挡住。
  const xOpts: { v: number; dist: number }[] = [{ v: gx, dist: Math.abs(gx - x) }];
  const zOpts: { v: number; dist: number }[] = [{ v: gz, dist: Math.abs(gz - z) }];
  for (const m of modules) {
    if (m.id === movingId) continue;
    const other = getSample(m.sampleId);
    if (!other) continue;
    const r = moduleRect(m, other);
    for (const edge of [r.minX - w / 2, r.maxX + w / 2]) {
      const dist = Math.abs(edge - x);
      if (dist <= MODULE_MAGNET && !xOpts.some((o) => Math.abs(o.v - edge) < FIT_EPS)) xOpts.push({ v: edge, dist });
    }
    for (const edge of [r.minZ - d / 2, r.maxZ + d / 2]) {
      const dist = Math.abs(edge - z);
      if (dist <= MODULE_MAGNET && !zOpts.some((o) => Math.abs(o.v - edge) < FIT_EPS)) zOpts.push({ v: edge, dist });
    }
  }

  const cands: { x: number; z: number; dist: number; combo: number }[] = [];
  for (const ox of xOpts) {
    for (const oz of zOpts) {
      // 两轴都停在网格上就是普通落位，交给下面单独兜，这样 snapped 的含义还是「吸过边」
      if (ox.v === gx && oz.v === gz) continue;
      cands.push({
        x: ox.v,
        z: oz.v,
        dist: Math.hypot(ox.dist, oz.dist),
        // 同距离时单轴优先：只挪一条轴比两个方向各挪一下更符合拖动的手感
        combo: ox.v !== gx && oz.v !== gz ? 1 : 0,
      });
    }
  }
  cands.sort((a, b) => a.dist - b.dist || a.combo - b.combo);
  for (const c of cands) {
    if (!collides(rectAt(c.x, c.z))) return { x: c.x, z: c.z, blocked: false, snapped: true };
  }

  if (!collides(rectAt(gx, gz))) return { x: gx, z: gz, blocked: false, snapped: false };

  const home = modules.find((m) => m.id === movingId);
  return { x: home ? home.x : x, z: home ? home.z : z, blocked: true, snapped: false };
}

interface Face {
  id: string;
  roomType: RoomSample['type'];
  side: WallSide;
  /** true = 沿 x 走的横墙，落在某个 z 平面上 */
  horiz: boolean;
  plane: number;
  lo: number;
  hi: number;
  /** 本地沿墙偏移 0 落在哪个世界坐标，偏移 +1 米让世界坐标往哪边走 */
  from: number;
  dir: number;
  solid: boolean;
  /** 这一面的门：沿墙方向的世界区间 */
  portals: { lo: number; hi: number; height: number }[];
  /** 这一面上所有洞口（门和窗）的世界跨度：补门时得躲开 */
  taken: { lo: number; hi: number }[];
  /** 贴着这面墙的家具占住的世界跨度：门开在家具背后等于没开 */
  blocks: { lo: number; hi: number }[];
}

export interface HomePlan {
  /** 隔壁已经画过这面墙，本间不用再画 */
  drop: Map<string, Set<WallSide>>;
  /** 隔壁的门开在这面墙上的洞（本地坐标），交给 buildWalls 一起切 */
  holes: Map<string, Opening[]>;
  /** 每间在世界里的占地，用来判断人走到了哪一间 */
  rooms: { id: string; rect: Rect }[];
  /** 漫游的活动区：每间内缩一圈，贴着墙就停 */
  walk: Rect[];
  /** 门洞通道：把相邻两间的活动区接上，串门靠它 */
  portals: Rect[];
  /** 每面墙被隔壁房间贴合遮挡的本地偏移区间：落在这些区间里的内墙假窗自动封实 */
  shared: Map<string, Partial<Record<WallSide, [number, number][]>>>;
  /** 公区↔公区共墙（客/餐/过道/玄关/阳台）：这些墙上的门洞画成无门扇的开放建筑垭口 */
  archWalls: Map<string, Set<WallSide>>;
}

/** 门洞通道往墙两侧探出的深度：得盖过内缩后的活动区，两个圈才接得上 */
const PORTAL_DEPTH = 0.92;

/** 补门时的标准门宽，和样板房里 door() 用的一致 */
const DOOR_W = 0.9;
/** 共墙只剩一窄条时也得挤出一扇窄门，再窄就不像门了 */
const DOOR_MIN = 0.6;
/** 门边和窗框、家具之间要留的余量 */
const DOOR_PAD = 0.12;
/** 共墙短于这个长度就不算相邻，免得在墙角蹭出一条假门 */
const PAIR_MIN = 0.7;
/** 补开的洞至少要这么宽，否则串门会卡在缝里 */
const HOLE_MIN = 0.6;

const portalRect = (horiz: boolean, plane: number, lo: number, hi: number): Rect =>
  horiz
    ? { minX: lo - 0.04, maxX: hi + 0.04, minZ: plane - PORTAL_DEPTH, maxZ: plane + PORTAL_DEPTH }
    : { minX: plane - PORTAL_DEPTH, maxX: plane + PORTAL_DEPTH, minZ: lo - 0.04, maxZ: hi + 0.04 };

/** 贴着这面墙的家具在沿墙方向上占住的世界区间 */
function nearWall(sample: RoomSample, side: WallSide, from: number, dir: number) {
  const [w, d] = sample.size;
  const horiz = side === 'north' || side === 'south';
  // 沿墙是 x 还是 z，垂直于墙的进深又是哪个：两者不能混用
  const roomAlong = horiz ? w : d;
  const roomDepth = horiz ? d : w;
  return sample.furniture.flatMap((it) => {
    const spec = getSpec(it.specId);
    if (!spec || isFlatCategory(spec.category)) return [];
    const [fw, fd] = footprintOf(spec.size, it.rotationY);
    const along = horiz ? it.position[0] : it.position[1];
    const perp = horiz ? it.position[1] : it.position[0];
    const footAlong = horiz ? fw : fd;
    const footDepth = horiz ? fd : fw;
    // 家具靠墙那一侧离墙多远：超过半米就不算挡门
    const gap =
      side === 'north' || side === 'west'
        ? perp - footDepth / 2 + roomDepth / 2
        : roomDepth / 2 - (perp + footDepth / 2);
    if (gap > 0.45) return [];
    const a = from + dir * (along - footAlong / 2 + roomAlong / 2);
    const b = from + dir * (along + footAlong / 2 + roomAlong / 2);
    return [{ lo: Math.min(a, b), hi: Math.max(a, b) }];
  });
}

/** 在共墙的一段空档里摆一扇门：躲开两边墙上的门窗，必要时连贴墙家具一起让 */
function freeDoor(a: Face, b: Face, olo: number, ohi: number, avoidFurniture: boolean) {
  const used = [...a.taken, ...b.taken, ...(avoidFurniture ? [...a.blocks, ...b.blocks] : [])]
    .map((t) => ({ lo: t.lo - DOOR_PAD, hi: t.hi + DOOR_PAD }))
    .filter((t) => t.hi > olo && t.lo < ohi)
    .sort((x, y) => x.lo - y.lo);
  let best: { lo: number; hi: number } | null = null;
  const take = (lo: number, hi: number) => {
    const w = Math.min(DOOR_W, hi - lo - 0.04);
    if (w < DOOR_MIN) return;
    if (best && w <= best.hi - best.lo) return;
    const mid = (lo + hi) / 2;
    best = { lo: mid - w / 2, hi: mid + w / 2 };
  };
  let cursor = olo;
  for (const t of used) {
    if (t.lo > cursor) take(cursor, Math.min(t.lo, ohi));
    cursor = Math.max(cursor, t.hi);
  }
  if (ohi > cursor) take(cursor, ohi);
  return best ? { ...(best as { lo: number; hi: number }), height: 2.1 } : null;
}

/**
 * 一整户的墙和门：同一面墙上有门窗时两边各画各的（免得隔壁的实墙把门洞堵死），
 * 两边都是实心墙才合并。隔壁的门在这面墙上也补一个洞，串门看过去才不是一堵墙。
 */
export function planHome(
  modules: PlacedModule[],
  byId: (id: string) => RoomSample | undefined,
): HomePlan {
  const SIDES: WallSide[] = ['north', 'south', 'west', 'east'];
  const faces: Face[] = [];
  const rooms: { id: string; rect: Rect }[] = [];

  for (const m of modules) {
    const s = byId(m.sampleId);
    if (!s) continue;
    rooms.push({ id: m.id, rect: moduleRect(m, s) });
    for (const side of SIDES) {
      const e = edgeOf(s, side);
      // 横墙沿 x 走、竖墙沿 z 走：along 和 fixed 不能传反，转 90 度后更明显
      const alongX = side === 'north' || side === 'south';
      const [ax, az] = alongX ? localToWorld(m, e.from, e.fixed) : localToWorld(m, e.fixed, e.from);
      const [bx, bz] = alongX
        ? localToWorld(m, e.from + e.length, e.fixed)
        : localToWorld(m, e.fixed, e.from + e.length);
      const horiz = Math.abs(bz - az) < 1e-6;
      const w0 = horiz ? ax : az;
      const w1 = horiz ? bx : bz;
      const dir = w1 >= w0 ? 1 : -1;
      faces.push({
        id: m.id,
        roomType: s.type,
        side,
        horiz,
        plane: horiz ? (az + bz) / 2 : (ax + bx) / 2,
        lo: Math.min(w0, w1),
        hi: Math.max(w0, w1),
        from: w0,
        dir,
        solid: !s.openings.some((o) => o.wall === side),
        portals: s.openings
          .filter((o) => o.kind === 'door' && o.wall === side)
          .map((o) => {
            const p0 = w0 + dir * o.offset;
            const p1 = w0 + dir * (o.offset + o.width);
            return { lo: Math.min(p0, p1), hi: Math.max(p0, p1), height: o.height };
          }),
        taken: s.openings
          .filter((o) => o.wall === side)
          .map((o) => {
            const p0 = w0 + dir * o.offset;
            const p1 = w0 + dir * (o.offset + o.width);
            return { lo: Math.min(p0, p1), hi: Math.max(p0, p1) };
          }),
        blocks: nearWall(s, side, w0, dir),
      });
    }
  }

  const drop = new Map<string, Set<WallSide>>();
  const holes = new Map<string, Opening[]>();
  const shared = new Map<string, Partial<Record<WallSide, [number, number][]>>>();
  const archWalls = new Map<string, Set<WallSide>>();
  const isPublicZone = (t: RoomSample['type']) => t === 'living' || t === 'dining' || t === 'hall' || t === 'entry' || t === 'balcony';
  const recordShared = (f: Face, wLo: number, wHi: number) => {
    const len = f.hi - f.lo;
    const p0 = (wLo - f.from) * f.dir;
    const p1 = (wHi - f.from) * f.dir;
    const s0 = Math.max(0, Math.min(len, Math.min(p0, p1)));
    const s1 = Math.max(0, Math.min(len, Math.max(p0, p1)));
    if (s1 - s0 < 0.05) return;
    const rec = shared.get(f.id) ?? {};
    const list = rec[f.side] ?? [];
    list.push([s0, s1]);
    rec[f.side] = list;
    shared.set(f.id, rec);
  };
  const markArch = (f: Face) => {
    const set = archWalls.get(f.id) ?? new Set<WallSide>();
    set.add(f.side);
    archWalls.set(f.id, set);
  };
  const portals: Rect[] = [];
  const pairs: { a: Face; b: Face; lo: number; hi: number; done: boolean }[] = [];

  // 并查集：判断还有哪几间没门可走
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const up = parent.get(id) ?? id;
    if (up === id) return id;
    const root = find(up);
    parent.set(id, root);
    return root;
  };
  const union = (x: string, y: string) => {
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent.set(rx, ry);
  };

  /** 把隔壁的洞口按世界坐标挪到这一面墙的本地偏移上 */
  const addHole = (to: Face, p: { lo: number; hi: number; height: number }) => {
    const len = to.hi - to.lo;
    const a = (p.lo - to.from) * to.dir;
    const b = (p.hi - to.from) * to.dir;
    const offset = Math.max(0, Math.min(len, Math.min(a, b)));
    const end = Math.max(0, Math.min(len, Math.max(a, b)));
    if (end - offset < 0.2) return;
    const list = holes.get(to.id) ?? [];
    list.push({ wall: to.side, offset, width: end - offset, sill: 0, height: p.height, kind: 'door' });
    holes.set(to.id, list);
  };

  /** 两间都在同一位置开了门（样板房常见的对门）时只留一条通道 */
  const pushPortal = (horiz: boolean, plane: number, lo: number, hi: number) => {
    const rect = portalRect(horiz, plane, lo, hi);
    const dup = portals.some(
      (q) => Math.abs(q.minX - rect.minX) < 0.01 && Math.abs(q.maxX - rect.maxX) < 0.01 && Math.abs(q.minZ - rect.minZ) < 0.01,
    );
    if (!dup) portals.push(rect);
  };

  /** 一扇门两边各开一个洞；两面墙几乎重合且都是实墙时只留一面，洞开在留下的那面上 */
  const placeDoor = (a: Face, b: Face, door: { lo: number; hi: number; height: number }) => {
    const dropped = (f: Face) => drop.get(f.id)?.has(f.side) ?? false;
    if (dropped(a)) addHole(b, door);
    else if (dropped(b)) addHole(a, door);
    else {
      addHole(a, door);
      addHole(b, door);
    }
    pushPortal(a.horiz, a.plane, door.lo, door.hi);
    union(a.id, b.id);
  };

  for (let i = 0; i < faces.length; i++)
    for (let j = i + 1; j < faces.length; j++) {
      const a = faces[i];
      const b = faces[j];
      if (a.id === b.id || a.horiz !== b.horiz) continue;
      if (Math.abs(a.plane - b.plane) > 0.02) continue;
      const lo = Math.max(a.lo, b.lo);
      const hi = Math.min(a.hi, b.hi);
      if (hi - lo < PAIR_MIN) continue;

      const pair = { a, b, lo, hi, done: false };
      pairs.push(pair);
      recordShared(a, lo, hi);
      recordShared(b, lo, hi);
      if (isPublicZone(a.roomType) && isPublicZone(b.roomType)) {
        markArch(a);
        markArch(b);
      }

      // 两面墙几乎完全重合又都是实墙时才只留一面，免得同一条线上叠两层墙皮；
      // 只搭上一小截的共墙得两边都留着，否则会漏出一条通到屋外的缝
      if (a.solid && b.solid && hi - lo >= Math.min(a.hi - a.lo, b.hi - b.lo) * 0.6) {
        const loser = a.id < b.id ? b : a;
        const set = drop.get(loser.id) ?? new Set<WallSide>();
        set.add(loser.side);
        drop.set(loser.id, set);
      }

      // 门正好落在这段共用墙里：对面墙上补洞，门洞本身留一条能走过去的通道
      let linked = false;
      for (const [mine, other] of [
        [a, b],
        [b, a],
      ] as const) {
        for (const p of mine.portals) {
          const mid = (p.lo + p.hi) / 2;
          if (mid <= lo + 0.02 || mid >= hi - 0.02) continue;
          // 只在这段共墙里留下够宽的一截，太窄的洞不像门
          if (Math.min(p.hi, hi) - Math.max(p.lo, lo) < HOLE_MIN) continue;
          addHole(other, p);
          pushPortal(mine.horiz, mine.plane, p.lo, p.hi);
          union(a.id, b.id);
          linked = true;
        }
      }
      if (linked) {
        pair.done = true;
        continue;
      }

      // 样板房里这面墙上没门：两间之间也要有一扇，不然只能隔着墙看
      const door = freeDoor(a, b, lo, hi, true);
      if (door) placeDoor(a, b, door);
      pair.done = !!door;
    }

  // 兜底：样板房的墙常被窗、门和贴墙家具占满，实在挤不出空档时就从宽到窄试一遍共墙，
  // 先挑一扇不用挪家具的；一扇都摆不下，才让家具给门让路——总比一整间屋子走不进去强
  for (;;) {
    const roots = new Set(modules.filter((m) => byId(m.sampleId)).map((m) => find(m.id)));
    if (roots.size <= 1) break;
    const open = pairs
      .filter((p) => !p.done && find(p.a.id) !== find(p.b.id))
      .sort((x, y) => y.hi - y.lo - (x.hi - x.lo));
    if (!open.length) break;
    let pick: (typeof pairs)[number] | null = null;
    let door: { lo: number; hi: number; height: number } | null = null;
    for (const p of open) {
      door = freeDoor(p.a, p.b, p.lo, p.hi, true);
      if (door) {
        pick = p;
        break;
      }
    }
    if (!pick) {
      pick = open[0];
      door = freeDoor(pick.a, pick.b, pick.lo, pick.hi, false);
    }
    pick.done = true;
    if (door) placeDoor(pick.a, pick.b, door);
  }

  const walk = rooms.map(({ rect }) => {
    const i = walkInset(rect);
    return { minX: rect.minX + i, maxX: rect.maxX - i, minZ: rect.minZ + i, maxZ: rect.maxZ - i };
  });

  return { drop, holes, rooms, walk, portals, shared, archWalls };
}

const quarter = (rotationY: number) => ((Math.round(rotationY / (Math.PI / 2)) % 4) + 4) % 4;

/** 房间本地坐标 → 画布世界坐标 */
export function localToWorld(module: PlacedModule, lx: number, lz: number): [number, number] {
  switch (quarter(module.rotationY)) {
    case 0:
      return [module.x + lx, module.z + lz];
    case 1:
      return [module.x + lz, module.z - lx];
    case 2:
      return [module.x - lx, module.z - lz];
    default:
      return [module.x - lz, module.z + lx];
  }
}

/** 画布世界坐标 → 房间本地坐标，拖家具时要先转回来 */
export function worldToLocal(module: PlacedModule, wx: number, wz: number): [number, number] {
  const dx = wx - module.x;
  const dz = wz - module.z;
  switch (quarter(module.rotationY)) {
    case 0:
      return [dx, dz];
    case 1:
      return [-dz, dx];
    case 2:
      return [-dx, -dz];
    default:
      return [dz, -dx];
  }
}

export function clampToRect(r: Rect, halfW: number, halfD: number, x: number, z: number) {
  return [
    Math.min(r.maxX - halfW, Math.max(r.minX + halfW, x)),
    Math.min(r.maxZ - halfD, Math.max(r.minZ + halfD, z)),
  ] as [number, number];
}

/**
 * 吸附到最近的墙：返回贴墙后的本地坐标与朝向。
 * 靠墙家具（床、柜、书桌、洁具）用它对齐，避免摆得歪歪扭扭。
 */
export function snapToWall(r: Rect, halfW: number, halfD: number, x: number, z: number) {
  const cands = [
    { side: 'north' as WallSide, d: Math.abs(z - r.minZ - halfD), x, z: r.minZ + halfD, rot: 0 },
    { side: 'south' as WallSide, d: Math.abs(r.maxZ - halfD - z), x, z: r.maxZ - halfD, rot: Math.PI },
    { side: 'west' as WallSide, d: Math.abs(x - r.minX - halfD), x: r.minX + halfD, z, rot: Math.PI / 2 },
    { side: 'east' as WallSide, d: Math.abs(r.maxX - halfD - x), x: r.maxX - halfD, z, rot: -Math.PI / 2 },
  ];
  const best = cands.reduce((nearest, cur) => (cur.d < nearest.d ? cur : nearest));
  const turned = best.side === 'west' || best.side === 'east';
  const [cx, cz] = clampToRect(r, turned ? halfD : halfW, turned ? halfW : halfD, best.x, best.z);
  return { ...best, x: cx, z: cz };
}

/** 拖动中的近墙吸附范围：家具离墙内表面不到这个距离就吸上去，拖远一点立刻放开 */
export const WALL_SNAP_RANGE = 0.35;

/**
 * 拖动已有家具时的近墙吸附，和放置时的 snapToWall 是两回事：
 * 离墙不到 WALL_SNAP_RANGE 才吸，吸上后沿墙方向保持网格落位不动。
 * 贴墙位置一律按当前占地算（家具转成什么样就按什么样贴，穿不进墙）；
 * 靠墙类家具的 rot 字段返回该墙的标准朝向——但拖动中不要应用它，
 * 转向会改占地、让下一帧判定把家具弹回（吸附闪烁），扶正留到松手结算。
 * 普通家具只吸位置不碰朝向。返回 null 表示离墙都远，维持网格落位。
 */
export function wallSnapNear(
  r: Rect,
  curHalfW: number,
  curHalfD: number,
  rotY: number,
  needsWall: boolean,
  x: number,
  z: number,
): { x: number; z: number; rot: number; wall: WallSide } | null {
  const gaps: [WallSide, number][] = [
    ['north', z - curHalfD - r.minZ],
    ['south', r.maxZ - (z + curHalfD)],
    ['west', x - curHalfW - r.minX],
    ['east', r.maxX - (x + curHalfW)],
  ];
  const best = gaps.reduce<{ wall: WallSide; d: number } | null>(
    (near, [wall, d]) => (d >= 0 && d <= WALL_SNAP_RANGE && (near === null || d < near.d) ? { wall, d } : near),
    null,
  );
  if (!best) return null;
  // 贴墙位一律按当前占地算：家具转成什么样就按什么样贴，穿不进墙；
  // 靠墙类的扶正只体现在 rot 字段上（拖动中不应用，松手才按原始占地重新贴墙）
  const [nx, nz] =
    best.wall === 'north'
      ? [x, r.minZ + curHalfD]
      : best.wall === 'south'
        ? [x, r.maxZ - curHalfD]
        : best.wall === 'west'
          ? [r.minX + curHalfW, z]
          : [r.maxX - curHalfW, z];
  const rot = needsWall
    ? best.wall === 'north'
      ? 0
      : best.wall === 'south'
        ? Math.PI
        : best.wall === 'west'
          ? Math.PI / 2
          : -Math.PI / 2
    : rotY;
  return { x: nx, z: nz, rot, wall: best.wall };
}

/** 拖动中的家具对齐阈值：与另一件家具的同侧边或中心线差不到这个距离就吸齐 */
export const ALIGN_SNAP_RANGE = 0.12;

/**
 * 拖动中的家具对齐吸附（smart guides）：与同房间另一件家具的同侧边
 * （自己的 min 对它的 min、max 对 max）或中心线差不到 ALIGN_SNAP_RANGE 就吸齐。
 * 只修被吸轴的坐标、另一轴保持网格落位，不碰朝向也不改占地——吸上后差值恒为 0，
 * 没有墙吸附那种转向反馈回路，拖离阈值立即放开。
 * 候选传入 itemClearanceRects 的结果（软饰已被排除）；id 等于 selfId 的跳过。
 * 返回 null 表示没有可对齐的线；value 是吸附线在该轴上的房间本地坐标（画参考线用），
 * pos 是家具中心该落的坐标（min/max 对齐时 ≠ value）。
 */
export function alignSnapNear(
  others: ClearanceRect[],
  selfId: string,
  curHalfW: number,
  curHalfD: number,
  x: number,
  z: number,
): { axis: 'x' | 'z'; value: number; pos: number; other: string; kind: 'min' | 'max' | 'center' } | null {
  const self = { minX: x - curHalfW, maxX: x + curHalfW, minZ: z - curHalfD, maxZ: z + curHalfD };
  type Snap = { axis: 'x' | 'z'; value: number; pos: number; other: string; kind: 'min' | 'max' | 'center' };
  let bestSnap: Snap | null = null;
  let bestD = Infinity;
  for (const o of others) {
    if (o.id === selfId) continue;
    const cX = (o.rect.minX + o.rect.maxX) / 2;
    const cZ = (o.rect.minZ + o.rect.maxZ) / 2;
    const cands: { axis: 'x' | 'z'; kind: 'min' | 'max' | 'center'; selfV: number; value: number; pos: number }[] = [
      { axis: 'x', kind: 'min', selfV: self.minX, value: o.rect.minX, pos: o.rect.minX + curHalfW },
      { axis: 'x', kind: 'max', selfV: self.maxX, value: o.rect.maxX, pos: o.rect.maxX - curHalfW },
      { axis: 'x', kind: 'center', selfV: x, value: cX, pos: cX },
      { axis: 'z', kind: 'min', selfV: self.minZ, value: o.rect.minZ, pos: o.rect.minZ + curHalfD },
      { axis: 'z', kind: 'max', selfV: self.maxZ, value: o.rect.maxZ, pos: o.rect.maxZ - curHalfD },
      { axis: 'z', kind: 'center', selfV: z, value: cZ, pos: cZ },
    ];
    for (const p of cands) {
      const d = Math.abs(p.selfV - p.value);
      if (d <= ALIGN_SNAP_RANGE && d < bestD) {
        bestD = d;
        bestSnap = { axis: p.axis, value: p.value, pos: p.pos, other: o.id, kind: p.kind };
      }
    }
  }
  return bestSnap;
}

export function totalArea(modules: PlacedModule[], byId: (id: string) => RoomSample | undefined) {
  return modules.reduce((sum, m) => {
    const s = byId(m.sampleId);
    return s ? sum + s.size[0] * s.size[1] : sum;
  }, 0);
}

/** 走进人眼高度，单位米 */
export const EYE_HEIGHT = 1.62;

export interface WalkPose {
  eye: Vec3;
  look: Vec3;
}

/** 镜头凑近某间房的位姿：方向固定、距离按房间大小走，参考图「点哪间看哪间」就是这个 */
export function focusPose(module: PlacedModule, room: RoomSample): [Vec3, Vec3] {
  const r = moduleRect(module, room);
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  const span = Math.max(r.maxX - r.minX, r.maxZ - r.minZ);
  const d = Math.min(12, Math.max(7.2, span * 1.15));
  return [
    [cx + d * 0.63, 0.55 + d * 0.45, cz + d * 0.65],
    [cx, 0.55, cz],
  ];
}

/** 漫游时人离墙的最小距离：小房间只能贴得近一点，大房间留出一圈活动空间 */
export function walkInset(r: Rect) {
  return Math.min(0.55, Math.max(0.35, Math.min(r.maxX - r.minX, r.maxZ - r.minZ) * 0.14));
}

/**
 * 站进房间时的相机位姿。
 * 有门就从门口迈进半步、望向对角：样板间该是走进去的，不是被塞在墙角。
 * 没门才退回站在离窗最远的角上。看点再往窗偏一点，画面里同时有相邻两面墙和家具。
 */
export function walkPose(module: PlacedModule, room: RoomSpec): WalkPose {
  const r = roomRect(room);
  const inset = walkInset(r);
  const win = room.openings.find((o) => o.kind === 'window');
  const door = room.openings.find((o) => o.kind === 'door');
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  const corners: [number, number][] = [
    [r.minX, r.minZ],
    [r.maxX, r.minZ],
    [r.maxX, r.maxZ],
    [r.minX, r.maxZ],
  ];
  const farCorner = (x: number, z: number) =>
    corners.reduce((best, c) =>
      Math.hypot(c[0] - x, c[1] - z) > Math.hypot(best[0] - x, best[1] - z) ? c : best,
    );

  let elx: number;
  let elz: number;
  if (door) {
    const edge = edgeOf(room, door.wall);
    const along = edge.from + door.offset + door.width / 2;
    const [cx, cz] = edge.axis === 'x' ? [along, edge.fixed] : [edge.fixed, along];
    const [ux, uz] = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] }[door.wall];
    elx = clamp(cx + ux * 0.75, r.minX + inset, r.maxX - inset);
    elz = clamp(cz + uz * 0.75, r.minZ + inset, r.maxZ - inset);
  } else {
    const ranked = corners
      .map((c, i) => {
        const opp = corners[(i + 2) % 4];
        // 对角那一点上相接的两面墙，就是站在这个角时正对着看的那两面
        const farWalls: WallSide[] = [opp[0] === r.minX ? 'west' : 'east', opp[1] === r.minZ ? 'north' : 'south'];
        const winSide = win && farWalls.includes(win.wall) ? win : null;
        return { c, score: Math.hypot(opp[0] - c[0], opp[1] - c[1]) + (winSide ? 1.2 : 0) };
      })
      .reduce((a, b) => (b.score > a.score ? b : a));
    elx = ranked.c[0] === r.minX ? r.minX + inset : r.maxX - inset;
    elz = ranked.c[1] === r.minZ ? r.minZ + inset : r.maxZ - inset;
  }

  const opp = farCorner(elx, elz);
  const farWalls: WallSide[] = [opp[0] === r.minX ? 'west' : 'east', opp[1] === r.minZ ? 'north' : 'south'];
  const winSide = win && farWalls.includes(win.wall) ? win : null;
  // 正对墙角看会把那条竖线摆在中间，先往房间中心收一点，再把看点拉向窗
  let lx = lerp(opp[0], 0, 0.28);
  let lz = lerp(opp[1], 0, 0.28);
  if (winSide) {
    const edge = edgeOf(room, winSide.wall);
    const along = edge.from + winSide.offset + winSide.width / 2;
    const [wx, wz] = edge.axis === 'x' ? [along, edge.fixed] : [edge.fixed, along];
    lx = lerp(lx, wx, 0.45);
    lz = lerp(lz, wz, 0.45);
  }

  // 视线略低于眼高，地板和家具才进画面
  const lookY = EYE_HEIGHT - 0.42;
  const [ex, ez] = localToWorld(module, elx, elz);
  const [lxw, lzw] = localToWorld(module, lx, lz);
  return { eye: [ex, EYE_HEIGHT, ez], look: [lxw, lookY, lzw] };
}

export interface Bounds extends Rect {
  cx: number;
  cz: number;
  w: number;
  d: number;
}

export function overviewPose(
  bounds: Bounds,
  size: { width: number; height: number },
  insets: { left: number; right: number; top: number; bottom: number },
  height: number,
  fov: number,
): [Vec3, Vec3] {
  const length = Math.hypot(0.85, 0.84, 1.14);
  const back: Vec3 = [0.85 / length, 0.84 / length, 1.14 / length];
  const horizontal = Math.hypot(back[0], back[2]);
  const right: Vec3 = [back[2] / horizontal, 0, -back[0] / horizontal];
  const up: Vec3 = [back[1] * right[2], horizontal, -back[1] * right[0]];
  const tanY = Math.tan((fov * Math.PI) / 360);
  const tanX = tanY * size.width / size.height;
  const centerX = (insets.left - insets.right) / size.width;
  const centerY = (insets.bottom - insets.top) / size.height;
  const halfX = Math.max(1, size.width - insets.left - insets.right - 24) / size.width;
  const halfY = Math.max(1, size.height - insets.top - insets.bottom - 24) / size.height;
  const target: Vec3 = [bounds.cx, height / 2, bounds.cz];
  let distance = 6;
  for (const x of [bounds.minX - 0.2, bounds.maxX + 0.2]) {
    for (const y of [-0.2, height]) {
      for (const z of [bounds.minZ - 0.2, bounds.maxZ + 0.2]) {
        const p = [x - target[0], y - target[1], z - target[2]];
        const px = p[0] * right[0] + p[2] * right[2];
        const py = p[0] * up[0] + p[1] * up[1] + p[2] * up[2];
        const depth = p[0] * back[0] + p[1] * back[1] + p[2] * back[2];
        // 偏心取景时近端角点放大更多，距离约束必须同时包含深度和面板偏移。
        distance = Math.max(distance, depth + Math.abs(px / tanX + centerX * depth) / halfX, depth + Math.abs(py / tanY + centerY * depth) / halfY);
      }
    }
  }
  for (let i = 0; i < 3; i++) target[i] -= distance * (centerX * tanX * right[i] + centerY * tanY * up[i]);
  return [target.map((v, i) => v + back[i] * distance) as Vec3, target];
}

export function boundsOf(rects: Rect[]): Bounds {
  if (!rects.length) return { minX: -4, maxX: 4, minZ: -4, maxZ: 4, cx: 0, cz: 0, w: 8, d: 8 };
  const b = rects.reduce(
    (acc, r) => ({
      minX: Math.min(acc.minX, r.minX),
      maxX: Math.max(acc.maxX, r.maxX),
      minZ: Math.min(acc.minZ, r.minZ),
      maxZ: Math.max(acc.maxZ, r.maxZ),
    }),
    rects[0],
  );
  return { ...b, cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, w: b.maxX - b.minX, d: b.maxZ - b.minZ };
}
