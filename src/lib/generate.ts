import { samplesByType, getSample, areaOf } from '../data/roomSamples';
import { stylePresets } from '../data/styles';
import { getSpec } from '../data/furniture';
import { boundsOf, footprintOf, isFlatCategory, localToWorld, moduleFootprint, planHome, rectsOverlap } from './geometry';
import type { PlacedModule, RoomSample, RoomType } from '../types';

export interface Generated {
  modules: Omit<PlacedModule, 'id'>[];
  styleId: string;
  /** 给用户看的一句话解释，接上模型后由模型自己写 */
  note: string;
}

const STYLE_WORDS: [string, string[]][] = [
  ['japandi', ['日式', '原木', '无印', 'muji', '侘寂']],
  ['nordic', ['北欧', '简约', '性冷淡', '白墙']],
  ['cream', ['奶油', '奶白', '驼色', '温柔']],
  ['industrial', ['工业', '复古', '水泥', '黑铁', 'loft']],
  ['mint', ['多巴胺', '撞色', '薄荷', '马卡龙', '彩色']],
];

const ROOM_WORDS: [RoomType, string[]][] = [
  ['living', ['客厅', '起居室']],
  ['dining', ['餐厅', '饭厅']],
  ['kitchen', ['厨房']],
  ['hall', ['过道', '走廊', '走道']],
  ['bath', ['卫生间', '浴室', '厕所', '洗手间']],
  ['master', ['主卧']],
  ['bedroom', ['次卧', '客卧', '卧室']],
  ['kids', ['儿童房', '小孩房', '婴儿房']],
  ['study', ['书房', '工作间']],
  ['balcony', ['阳台', '露台']],
  ['entry', ['玄关', '门厅', '入户']],
];

/** 没写面积时，每种房间默认挑该类型中间大小的样例 */
const AREA_SHARE: Partial<Record<RoomType, number>> = {
  living: 0.3,
  dining: 0.12,
  kitchen: 0.1,
  hall: 0.08,
  bath: 0.07,
  master: 0.22,
  bedroom: 0.16,
  kids: 0.14,
  study: 0.12,
  balcony: 0.06,
  entry: 0.04,
};

const ORDER: RoomType[] = ['living', 'dining', 'kitchen', 'hall', 'bath', 'master', 'bedroom', 'kids', 'study', 'balcony', 'entry'];

/** 私密区：这些房间拼在过道另一侧，门朝过道开 */
const PRIVATE_TYPES: RoomType[] = ['bath', 'master', 'bedroom', 'kids', 'study'];
const PRIVATE_ORDER: Record<string, number> = { bath: 0, master: 1, bedroom: 2, kids: 3, study: 4 };

const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5 };

function pickStyle(text: string, fallback: string) {
  const low = text.toLowerCase();
  const hit = STYLE_WORDS.find(([, words]) => words.some((w) => low.includes(w)));
  return hit ? hit[0] : fallback;
}

export function parseArea(text: string): number | null {
  // 「68平两居室」这种口语里「平」后面直接接名词，也得认
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡|平方|个平|平)/);
  const area = m ? Number(m[1]) : 0;
  return Number.isFinite(area) && area > 0 ? area : null;
}

function bedroomCount(text: string): number | null {
  const m = text.match(/([一二两三四五1-5])\s*(?:室|居|个卧室|间卧室)/);
  if (!m) return null;
  return Number(m[1]) || CN_NUM[m[1]] || null;
}

function medianArea(list: RoomSample[]) {
  const areas = list.map(areaOf).sort((a, b) => a - b);
  return areas[Math.floor(areas.length / 2)] ?? 10;
}

function pickSample(type: RoomType, wantArea: number) {
  const list = samplesByType(type);
  if (!list.length) return null;
  return list.reduce((best, s) => (Math.abs(areaOf(s) - wantArea) < Math.abs(areaOf(best) - wantArea) ? s : best));
}

const hallCache = new Map<number, RoomSample[]>();

/** 私密区总宽要过道盖住：一段不够就并到最多四段，接缝处由拼装层按邻墙自动开门 */
function hallRow(width: number, slack = 1.2): RoomSample[] {
  const minWidth = width - slack;
  const cached = hallCache.get(minWidth);
  if (cached) return cached;
  const halls = samplesByType('hall').sort((a, b) => a.size[0] - b.size[0]);
  if (!halls.length) return [];
  let best: RoomSample[] | null = null;
  let bestLen = Infinity;
  const counts = new Array(halls.length).fill(0);
  const evalCounts = () => {
    const n = counts.reduce((a, b) => a + b, 0);
    if (!n || n > 4) return;
    let len = 0;
    for (let i = 0; i < halls.length; i += 1) len += counts[i] * halls[i].size[0];
    if (len < minWidth - 1e-9 || len >= bestLen) return;
    bestLen = len;
    best = halls.flatMap((h, i) => Array<RoomSample>(counts[i]).fill(h));
  };
  const walk = (i: number) => {
    if (i === halls.length) {
      evalCounts();
      return;
    }
    for (let n = 0; n <= 4; n += 1) {
      counts[i] = n;
      walk(i + 1);
    }
    counts[i] = 0;
  };
  walk(0);
  const result = best ?? [...Array(4).fill(halls[halls.length - 1])];
  hallCache.set(minWidth, result);
  return result;
}

/** 按 ORDER 排序，但保留重复的卧室（三居就是三间，不能合并成一间） */
function ordered(list: RoomType[]): RoomType[] {
  const out: RoomType[] = [];
  for (const t of ORDER) {
    const n = list.filter((x) => x === t).length;
    for (let i = 0; i < n; i += 1) out.push(t);
  }
  return out;
}

/** 有房门的房间拼成一户时，中间得有过道，不然只能一间间穿过去 */
function withHall(list: RoomType[]): RoomType[] {
  const out = [...list];
  if (out.some((t) => PRIVATE_TYPES.includes(t)) && out.length >= 2 && !out.includes('hall')) out.push('hall');
  return ordered(out);
}

/** 卧室名额：点名的先占位，差额补主卧/次卧；最多四间，再多样例库撑不住 */
function bedroomList(present: Set<RoomType>, beds: number): RoomType[] {
  const named = (['master', 'bedroom', 'kids'] as RoomType[]).filter((t) => present.has(t));
  const want = Math.min(beds, 4);
  const out = [...named];
  if (out.length < want) {
    if (want >= 2 && !out.includes('master')) out.unshift('master');
    while (out.length < want) out.push('bedroom');
  }
  return out;
}

function demand(text: string): RoomType[] {
  const beds = bedroomCount(text);
  const present = new Set(ROOM_WORDS.filter(([, words]) => words.some((w) => text.includes(w))).map(([t]) => t));
  // 「两室一厅」里的「一厅」也是客厅，关键词表只认「客厅」
  if (/[一二两三四五1-5]\s*厅/.test(text)) present.add('living');

  if (!beds) {
    if (!present.size) return [];
    return withHall([...present]);
  }
  // 说了几室就是整户：公共区 + 卧室 + 点名房间，不能只拼点名的那几间
  const out: RoomType[] = ['living', 'dining', 'kitchen', 'hall', 'bath', ...bedroomList(present, beds)];
  if (present.has('study')) out.push('study');
  if (present.has('balcony') || (parseArea(text) ?? 0) >= 80) out.push('balcony');
  out.push('entry');
  return ordered(out);
}

/** 按行往右排，排满换行；中心坐标不吸附，房间才能严丝合缝共墙 */
function pack(chosen: RoomSample[]) {
  const rowWidth = Math.max(6, Math.round(Math.sqrt(chosen.reduce((s, c) => s + areaOf(c), 0)) * 1.7));
  const out: Omit<PlacedModule, 'id'>[] = [];
  let x = 0;
  let rowTop = 0;
  let rowDepth = 0;
  for (const c of chosen) {
    const [w, d] = c.size;
    if (x > 0 && x + w > rowWidth) {
      x = 0;
      rowTop += rowDepth;
      rowDepth = 0;
    }
    out.push({ sampleId: c.id, x: x + w / 2, z: rowTop + d / 2, rotationY: 0 });
    x += w;
    rowDepth = Math.max(rowDepth, d);
  }
  return out;
}

function compactLayout(chosen: RoomSample[], turns: Partial<Record<RoomType, number>> = {}, alignment = 1): Omit<PlacedModule, 'id'>[] | null {
  const beds = chosen.filter((s) => ['master', 'bedroom', 'kids'].includes(s.type));
  if (beds.length < 2 || !chosen.some((s) => s.type === 'living')) return null;
  const privateRooms = chosen.filter((s) => PRIVATE_TYPES.includes(s.type) && s.type !== 'bath');
  const byType = (type: RoomType) => chosen.find((s) => s.type === type);
  const groups = [
    [byType('living'), byType('balcony')],
    [byType('dining'), byType('kitchen')],
    [byType('entry'), byType('bath')],
  ].map((group) => group.filter((s): s is RoomSample => !!s)).filter((group) => group.length);
  const facing = (sample: RoomSample, south: boolean) => {
    const wall = sample.openings.find((o) => o.kind === 'door')?.wall ?? 'north';
    const quarter = ({ north: 0, east: 1, south: 2, west: 3 }[wall] + (south ? 2 : 0) + (turns[sample.type] ?? 0)) % 4;
    const [w, d] = quarter % 2 ? [sample.size[1], sample.size[0]] : sample.size;
    return { sample, w, d, rotationY: quarter * Math.PI / 2 };
  };
  const bedrooms = privateRooms.map((s) => facing(s, false));
  const columns = groups.map((group) => group.map((s) => facing(s, true)));
  const privateWidth = bedrooms.reduce((sum, r) => sum + r.w, 0);
  // 房门朝过道，末端也必须完整覆盖，不能靠穿过另一间卧室兜底。
  const halls = hallRow(privateWidth, 0);
  const hallWidth = halls.reduce((sum, r) => sum + r.size[0], 0);
  const hallDepth = halls[0].size[1];
  const widths = columns.map((column) => Math.max(...column.map((r) => r.w)));
  // 中列不能上窄下宽，外侧凹口只能朝屋外，否则过道会封出内空洞。
  if (columns.some((column, i) => column[0].w < widths[i] - 1e-6 &&
    (i > 0 && i < columns.length - 1 || i === 0 && !(alignment & 1) || i === columns.length - 1 && !!(alignment & (1 << i))))) return null;
  const publicWidth = widths.reduce((sum, w) => sum + w, 0);
  const width = Math.max(privateWidth, publicWidth, hallWidth);
  const out: Omit<PlacedModule, 'id'>[] = [];
  let x = (width - privateWidth) / 2;
  for (const r of bedrooms) {
    out.push({ sampleId: r.sample.id, x: x + r.w / 2, z: hallDepth + r.d / 2, rotationY: r.rotationY });
    x += r.w;
  }
  x = (width - hallWidth) / 2;
  for (const r of halls) {
    out.push({ sampleId: r.id, x: x + r.size[0] / 2, z: hallDepth / 2, rotationY: 0 });
    x += r.size[0];
  }
  x = (width - publicWidth) / 2;
  columns.forEach((column, i) => {
    let depth = 0;
    for (const r of column) {
      const left = x + (alignment & (1 << i) ? widths[i] - r.w : 0);
      out.push({ sampleId: r.sample.id, x: left + r.w / 2, z: -depth - r.d / 2, rotationY: r.rotationY });
      depth += r.d;
    }
    x += widths[i];
  });
  return out;
}

function layout(chosen: RoomSample[]): Omit<PlacedModule, 'id'>[] {
  const compact = compactLayout(chosen);
  if (compact) return compact;
  const hall = chosen.find((c) => c.type === 'hall') ?? null;
  const priv = chosen
    .filter((c) => PRIVATE_TYPES.includes(c.type))
    .sort((a, b) => (PRIVATE_ORDER[a.type] ?? 9) - (PRIVATE_ORDER[b.type] ?? 9));
  const pub = chosen.filter((c) => c.type !== 'hall' && !PRIVATE_TYPES.includes(c.type));
  const rest = chosen.filter((c) => c.type !== 'hall');
  if (!hall || !priv.length || !pub.length) return pack(rest.length ? rest : chosen);

  const out: Omit<PlacedModule, 'id'>[] = [];
  const rowWidth = (list: RoomSample[]) => list.reduce((sum, c) => sum + c.size[0], 0);
  const placeRow = (list: RoomSample[], top: number, align: 'top' | 'bottom' = 'top') => {
    let x = 0;
    let depth = 0;
    for (const c of list) {
      const [w, d] = c.size;
      depth = Math.max(depth, d);
      const z = align === 'bottom' ? top - d / 2 : top + d / 2;
      out.push({ sampleId: c.id, x: x + w / 2, z, rotationY: 0 });
      x += w;
    }
    return depth;
  };

  const privWidth = rowWidth(priv);
  const halls = hallRow(privWidth);
  const pubDepth = Math.max(...pub.map((c) => c.size[1]));
  placeRow(pub, pubDepth, 'bottom');
  const hallDepth = placeRow(halls, pubDepth);
  placeRow(priv, pubDepth + hallDepth);
  return out;
}

/** 给用户看的面积统一口径：取一位小数，整数就不带 .0 */
function fmtArea(area: number): string {
  const v = Math.round(area * 10) / 10;
  return `${Number.isInteger(v) ? v : v.toFixed(1)}㎡`;
}

const AREA_IN_TEXT = /\d+(?:\.\d+)?\s*(?:㎡|平米|平方米|平方|平)/g;

/** 模型写的面积常常和实际拼出来的对不上：有数字就换成实际面积，没数字就补一句 */
function withActualArea(note: string | undefined, actual: number): string {
  const text = note?.trim().slice(0, 60);
  if (!text) return '';
  AREA_IN_TEXT.lastIndex = 0;
  if (AREA_IN_TEXT.test(text)) {
    AREA_IN_TEXT.lastIndex = 0;
    return text.replace(AREA_IN_TEXT, fmtArea(actual));
  }
  const tail = `，约 ${fmtArea(actual)}`;
  return text.length + tail.length <= 60 ? `${text}${tail}` : `${text.slice(0, 60 - tail.length)}${tail}`;
}

/** 单个类型按预算取最近的几间样例 */
function candidates(type: RoomType, budget: number, limit: number): RoomSample[] {
  return [...samplesByType(type)]
    .sort((a, b) => Math.abs(areaOf(a) - budget) - Math.abs(areaOf(b) - budget))
    .slice(0, limit);
}

function areaOfModules(modules: Omit<PlacedModule, 'id'>[]): number {
  return modules.reduce((sum, m) => {
    const s = getSample(m.sampleId);
    return sum + (s ? areaOf(s) : 0);
  }, 0);
}

function outlinePenalty(modules: Omit<PlacedModule, 'id'>[]): number {
  if (modules.filter((m) => ['master', 'bedroom', 'kids'].includes(getSample(m.sampleId)!.type)).length < 2) return 0;
  const rects = modules.map((m) => {
    const [w, d] = moduleFootprint(getSample(m.sampleId)!, m.rotationY);
    return { minX: m.x - w / 2, maxX: m.x + w / 2, minZ: m.z - d / 2, maxZ: m.z + d / 2 };
  });
  const b = boundsOf(rects);
  const area = areaOfModules(modules);
  const aspect = Math.max(b.w, b.d) / Math.min(b.w, b.d);
  return (b.w * b.d - area) * 0.35 + Math.max(0, aspect - 1.5) * area * 0.3;
}

function doorwayPenalty(modules: Omit<PlacedModule, 'id'>[]): number {
  const placed = modules.map((m, i) => ({ ...m, id: `${i}` }));
  const plan = planHome(placed, getSample);
  const furniture = placed.flatMap((m) => getSample(m.sampleId)!.furniture.flatMap((f) => {
    const spec = getSpec(f.specId)!;
    if (isFlatCategory(spec.category)) return [];
    const [x, z] = localToWorld(m, ...f.position);
    const [w, d] = footprintOf(spec.size, m.rotationY + f.rotationY);
    return [{ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }];
  }));
  const adjacency = placed.map(() => new Set<number>());
  let blocked = 0;
  for (const p of plan.portals) {
    const horizontal = p.maxZ - p.minZ > p.maxX - p.minX;
    const mid = horizontal ? (p.minZ + p.maxZ) / 2 : (p.minX + p.maxX) / 2;
    const lo = (horizontal ? p.minX : p.minZ) + 0.04;
    const hi = (horizontal ? p.maxX : p.maxZ) - 0.04;
    // 漫游通道深入房内，检查门槛净宽而非整条通道，允许进门后转身。
    const door = horizontal
      ? { minX: lo, maxX: hi, minZ: mid - 0.18, maxZ: mid + 0.18 }
      : { minX: mid - 0.18, maxX: mid + 0.18, minZ: lo, maxZ: hi };
    const occupied = furniture.filter((f) => rectsOverlap(door, f, 1e-6)).map((f) =>
      horizontal ? [f.minX, f.maxX] : [f.minZ, f.maxZ]).sort((a, b) => a[0] - b[0]);
    let cursor = lo;
    let clear = 0;
    for (const [start, end] of occupied) {
      clear = Math.max(clear, Math.min(start, hi) - cursor);
      cursor = Math.max(cursor, end);
    }
    clear = Math.max(clear, hi - cursor);
    if (clear < 0.6 - 1e-6) {
      blocked += 1;
      continue;
    }
    const hit = plan.walk.map((r, i) => rectsOverlap(r, p, -0.001) ? i : -1).filter((i) => i >= 0);
    for (const a of hit) for (const b of hit) if (a !== b) adjacency[a].add(b);
  }
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length) {
    for (const n of adjacency[queue.pop()!]) if (!seen.has(n)) {
      seen.add(n);
      queue.push(n);
    }
  }
  return blocked + (placed.length - seen.size) * 100;
}

function refineDoors(modules: Omit<PlacedModule, 'id'>[]): Omit<PlacedModule, 'id'>[] {
  const chosen = modules.map((m) => getSample(m.sampleId)!);
  if (!compactLayout(chosen)) return modules;
  let best = modules;
  let score = Infinity;
  const counts = (type: RoomType) => chosen.some((s) => s.type === type) ? 4 : 1;
  for (let living = 0; living < counts('living'); living += 1)
    for (let dining = 0; dining < counts('dining'); dining += 1)
      for (let kitchen = 0; kitchen < counts('kitchen'); kitchen += 1)
        for (let alignment = 0; alignment < 8; alignment += 1) {
          const candidate = compactLayout(chosen, { living, dining, kitchen }, alignment);
          if (!candidate) continue;
          const next = doorwayPenalty(candidate) * 1000 + outlinePenalty(candidate);
          if (next < score - 1e-9) {
            best = candidate;
            score = next;
          }
        }
  return best;
}

interface LayoutPick {
  modules: Omit<PlacedModule, 'id'>[];
  diff: number;
  score: number;
}

/** 单间离预算太远（比如 100㎡ 的客厅只给 13㎡）会让整户配比失调，也要扣分 */
const MISS_WEIGHT = 0.4;

/** 面积、单间预算和外轮廓一起打分，避免用长条突出凑面积。 */
function searchLayout(slots: RoomType[], total: number, roomBase: number, shareSum: number): LayoutPick | null {
  const options = slots.map((t) => {
    const budget = (roomBase * (AREA_SHARE[t] ?? 0.1)) / shareSum;
    // 过道由 hallRow 按私密区宽度现场补段，选哪间过道不影响结果，不参与组合
    const list = candidates(t, budget, t === 'hall' ? 1 : 5);
    return list.map((s) => ({ sample: s, miss: Math.abs(areaOf(s) - budget) }));
  });
  if (options.some((o) => o.length === 0)) return null;

  const state: { best: (LayoutPick & { miss: number }) | null } = { best: null };
  const pick: RoomSample[] = new Array(slots.length);
  const walk = (i: number, miss: number) => {
    if (i === slots.length) {
      const modules = layout(pick);
      const diff = Math.abs(areaOfModules(modules) - total);
      const score = diff + MISS_WEIGHT * miss + outlinePenalty(modules);
      const best = state.best;
      if (
        !best ||
        score < best.score - 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 && miss < best.miss - 1e-9)
      ) {
        state.best = { modules, diff, score, miss };
      }
      return;
    }
    for (const o of options[i]) {
      pick[i] = o.sample;
      walk(i + 1, miss + o.miss);
    }
  };
  walk(0, 0);
  return state.best ? { modules: state.best.modules, diff: state.best.diff, score: state.best.score } : null;
}

/** 过道实际拼出来的面积：跟着房间总宽走，和预算份额是两回事 */
function hallAreaOf(modules: Omit<PlacedModule, 'id'>[]): number {
  return modules.reduce((sum, m) => {
    const s = getSample(m.sampleId);
    return sum + (s && s.type === 'hall' ? areaOf(s) : 0);
  }, 0);
}

/** 小户型允许「客餐厅一体」：去掉餐厅再搜一遍，取更接近目标的那套 */
function searchWithVariants(slots: RoomType[], total: number): LayoutPick | null {
  const variants = [slots];
  if (total < 75 && slots.includes('dining')) variants.push(slots.filter((t) => t !== 'dining'));
  let best: LayoutPick | null = null;
  for (const v of variants) {
    let found = searchLayout(v, total, total, shareSumOf(v));
    if (found) {
      // 先拼一遍量出实际过道面积，再按「总面积减过道」重算各房间预算，免得过道把客厅挤成十几平
      const roomBase = Math.max(total * 0.5, total - hallAreaOf(found.modules));
      const refined = searchLayout(v, total, roomBase, shareSumOf(v.filter((t) => t !== 'hall')));
      if (refined) found = refined;
    }
    if (found && (!best || found.score < best.score - 1e-9)) best = found;
  }
  return best;
}

/** 模型和本地规则共用这一步：给定房间类型与总面积，挑样例、拼排布、出说明 */
export function assemble(types: RoomType[], total: number | null, styleId: string, note?: string): Generated | null {
  if (!types.length) return null;
  const sid = stylePresets.some((p) => p.id === styleId) ? styleId : stylePresets[0].id;

  // 次卧/儿童房可以多间，其余同类型只留一个；类型清单做个上限，别把画布铺爆
  const seen = new Set<RoomType>();
  const slots = withHall(types)
    .filter((t) => {
      if (t === 'bedroom' || t === 'kids') return true;
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    })
    .slice(0, 12);
  if (!slots.length) return null;

  const shareSum = shareSumOf(slots);
  let picked = total ? searchWithVariants(slots, total) : null;
  if (!picked) {
    const chosen = slots
      .map((t) => pickSample(t, total ? (total * (AREA_SHARE[t] ?? 0.1)) / shareSum : medianArea(samplesByType(t))))
      .filter((s): s is RoomSample => s !== null);
    if (!chosen.length) return null;
    picked = { modules: layout(chosen), diff: Infinity, score: Infinity };
  }

  const modules = refineDoors(picked.modules);
  // 过道可能按长度并了两段，chosen 里未必都有，按 sampleId 重新查
  const area = areaOfModules(modules);
  const styleName = stylePresets.find((p) => p.id === sid)?.name ?? '';
  const autoNote = `拼好 ${modules.length} 个房间，约 ${fmtArea(area)}，风格换成「${styleName}」。拖动地板就能挪房间，双击旋转。`;

  return {
    modules,
    styleId: sid,
    note: withActualArea(note, area) || autoNote,
  };
}

/** 预算份额按槽位合计：三居两间次卧就是两份 .16，不然预算总和会超过面积盘子 */
function shareSumOf(types: RoomType[]): number {
  return types.reduce((sum, t) => sum + (AREA_SHARE[t] ?? 0.1), 0);
}

export function generate(text: string, currentStyleId: string): Generated | null {
  const types = demand(text);
  if (!types.length) return null;
  return assemble(types, parseArea(text), pickStyle(text, currentStyleId));
}
