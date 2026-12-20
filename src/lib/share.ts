import type { MaterialRole, PlacedItem, PlacedModule } from '../types';

const MAGIC = 'h1';
const QUARTER = Math.PI / 2;

type RoomTuple = [string, number, number, number];
/** [模块下标, 家具 id, 本地 x, 本地 z, 90 度倍数, 只有改过色才带的颜色表] */
type ItemTuple = [number, string, number, number, number, Record<string, string>?];

interface PayloadV1 {
  v: 1;
  style: string;
  rooms: RoomTuple[];
}

interface PayloadV2 {
  v: 2;
  style: string;
  modules: RoomTuple[];
  items: ItemTuple[];
}

/**
 * v3 把重复出现的 id 和色值收进字典，记录里只写下标，坐标按厘米取整，
 * 记录之间用逗号、字段之间用分号——JSON 的方括号在 60 件家具面前也是成本。
 * 100 平三室（11 间 / 60 件）实测：v2 链接 2345 字符，v3 压到 1800 左右，才敢直接发微信。
 */
interface PayloadV3 {
  v: 3;
  style: string;
  /** 样例 id 字典，逗号分隔 */
  s: string;
  /** 家具 id 字典，逗号分隔 */
  f: string;
  /** 换过的颜色字典：`角色#色值`，逗号分隔 */
  c: string;
  /** 模块记录，逗号分隔：`样例下标;x 厘米;z 厘米;90 度倍数` */
  m: string;
  /** 家具记录，逗号分隔：`模块下标;家具下标;x 厘米;z 厘米;90 度倍数;颜色字典下标…` */
  i: string;
}

/**
 * v4 只为墙面/地板材质（finishes）而生，其余字段与 v3 相同。
 * 只在真的有模块设置了 finish 时才发 v4：没有材质选择的链接保持 v3 字节不变，
 * 旧版本照常打开；带 finishes 的 v4 链接旧版本解不开，但两版客户端始终同步升级。
 * k 字典里的 id 解码时不校验是否存在——渲染层查不到就按「未设置」处理，旧预设 id 不会毁掉整个链接。
 */
interface PayloadV4 extends Omit<PayloadV3, 'v'> {
  v: 4;
  /** finish 预设 id 字典，逗号分隔 */
  k: string;
  /** 模块 finish 记录，逗号分隔：`模块下标;墙面字典下标;地板字典下标`，-1 = 未设置 */
  mf: string;
}

/** 解码出来的家具还没进 store，所以没有实例 id，只带模块下标 */
export interface DecodedItem {
  moduleIndex: number;
  specId: string;
  /** 房间本地坐标 */
  x: number;
  z: number;
  rotationY: number;
  colorOverride?: Partial<Record<MaterialRole, string>>;
}

export interface DecodedScene {
  modules: Omit<PlacedModule, 'id'>[];
  styleId: string;
  /** v1 的链接里没有家具，此时是 undefined，交给样例默认摆法 */
  items?: DecodedItem[];
}

function b64urlEncode(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(text: string) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** 链接要发微信，厘米精度足够还原摆法，还能把浮点尾巴剪掉 */
const cm = (v: number) => Math.round(v * 100);
/** rotationY 会一路累加，写成 0..3 才不会把链接越转越长；
 *  Math.round 对 -0.5 向 +∞ 取整，预置摆法里的 -90° 会被折成 0°，恢复时朝向就错了，
 *  所以先吸附到半步长消掉浮点噪声，再对半值向下取整 */
const quarterOf = (rotationY: number) => {
  const quarters = Math.round((rotationY / QUARTER) * 2) / 2;
  return ((Math.floor(quarters) % 4) + 4) % 4;
};
const normQuarter = (quarter: number) => (((quarter % 4) + 4) % 4) * QUARTER;

const toModule = ([sampleId, x, z, quarter]: RoomTuple) => ({
  sampleId,
  x,
  z,
  rotationY: normQuarter(quarter),
});

/** 写进字典并返回下标，同一个值只占一次位置 */
function dictIndex(list: string[], value: string) {
  const at = list.indexOf(value);
  if (at >= 0) return at;
  list.push(value);
  return list.length - 1;
}

/**
 * v3 把房间、家具、换过的颜色一起写进链接，恢复出来的摆法和分享时一致。
 * 家具不写实例 id，只写它属于第几个模块，id 由 store 重新生成。
 * id 和色值先进字典、记录里只写下标，坐标按厘米取整——大户型才塞得进 2 KB。
 */
export function encodeScene(modules: PlacedModule[], styleId: string, items: PlacedItem[] = []): string {
  const s: string[] = [];
  const f: string[] = [];
  const c: string[] = [];
  const m = modules
    .map((mo) => [dictIndex(s, mo.sampleId), cm(mo.x), cm(mo.z), quarterOf(mo.rotationY)].join(';'))
    .join(',');
  const i = modules
    .flatMap((mo, mi) =>
      items
        .filter((it) => it.moduleId === mo.id)
        .map((it) => {
          const colors = Object.entries(it.colorOverride ?? {}).map(([role, hex]) => dictIndex(c, `${role}#${hex}`));
          return [mi, dictIndex(f, it.specId), cm(it.position[0]), cm(it.position[2]), quarterOf(it.rotationY), ...colors].join(';');
        }),
    )
    .join(',');
  const k: string[] = [];
  const mf = modules
    .flatMap((mo, mi) => {
      if (!mo.finishes) return [];
      const wall = mo.finishes.wall ? dictIndex(k, mo.finishes.wall) : -1;
      const floor = mo.finishes.floor ? dictIndex(k, mo.finishes.floor) : -1;
      return wall < 0 && floor < 0 ? [] : [[mi, wall, floor].join(';')];
    })
    .join(',');
  const payload: PayloadV3 | PayloadV4 = k.length
    ? { v: 4, style: styleId, s: s.join(','), f: f.join(','), c: c.join(','), m, i, k: k.join(','), mf }
    : { v: 3, style: styleId, s: s.join(','), f: f.join(','), c: c.join(','), m, i };
  return `${MAGIC}.${b64urlEncode(JSON.stringify(payload))}`;
}

/** 逗号分隔的字典；空串是「一条都没有」，不能当成一条空 id */
function entries(text: unknown): string[] {
  return typeof text === 'string' && text ? text.split(',') : [];
}

/** 分号分隔的记录，字段不够或有非数字就返回 null 让调用方丢掉 */
function fields(rec: string, count: number): number[] | null {
  const parts = rec.split(';');
  if (parts.length < count) return null;
  const nums = parts.map(Number);
  return nums.every(Number.isFinite) ? nums : null;
}

export function decodeScene(hash: string): DecodedScene | null {
  const raw = hash.replace(/^#/, '');
  if (!raw.startsWith(`${MAGIC}.`)) return null;
  try {
    const payload = JSON.parse(b64urlDecode(raw.slice(MAGIC.length + 1))) as PayloadV1 | PayloadV2 | PayloadV3 | PayloadV4;
    if (payload.v === 1 && Array.isArray(payload.rooms))
      return { styleId: payload.style, modules: payload.rooms.map(toModule) };
    if (payload.v === 2 && Array.isArray(payload.modules)) {
      const items = (payload.items ?? [])
        .filter(([index]) => Number.isInteger(index) && index >= 0 && index < payload.modules.length)
        .map(([index, specId, x, z, quarter, colors]) => ({
          moduleIndex: index,
          specId,
          x,
          z,
          rotationY: normQuarter(quarter),
          colorOverride: colors as Partial<Record<MaterialRole, string>> | undefined,
        }));
      return { styleId: payload.style, modules: payload.modules.map(toModule), items };
    }
    if (payload.v === 3 && typeof payload.m === 'string') return decodeV3(payload);
    if (payload.v === 4 && typeof payload.m === 'string' && typeof payload.k === 'string') return decodeV3(payload);
    return null;
  } catch {
    return null;
  }
}

/** v3/v4 共用解码主体：房间下标查不到样例就是链接坏了，整条按打不开处理；家具挂错房间只丢那一件 */
function decodeV3(payload: Omit<PayloadV3, 'v'> & { v: 3 | 4; k?: string; mf?: string }): DecodedScene | null {
  const s = entries(payload.s);
  const f = entries(payload.f);
  const c = entries(payload.c);
  const modules: Omit<PlacedModule, 'id'>[] = [];
  for (const rec of entries(payload.m)) {
    const [si, x, z, quarter] = fields(rec, 4) ?? [];
    if (!Number.isInteger(si) || si < 0 || si >= s.length) return null;
    modules.push(toModule([s[si], x / 100, z / 100, quarter]));
  }
  // v4 的墙面/地板 finish：模块下标挂不上的整条丢掉，字典下标越界的那个面按未设置处理
  const kd = entries(payload.k);
  for (const rec of entries(payload.mf)) {
    const [mi, wi, fi] = fields(rec, 3) ?? [];
    if (!Number.isInteger(mi) || mi < 0 || mi >= modules.length) continue;
    const finishes: PlacedModule['finishes'] = {};
    if (Number.isInteger(wi) && wi >= 0 && wi < kd.length) finishes.wall = kd[wi];
    if (Number.isInteger(fi) && fi >= 0 && fi < kd.length) finishes.floor = kd[fi];
    if (finishes.wall || finishes.floor) modules[mi] = { ...modules[mi], finishes };
  }
  const items: DecodedItem[] = [];
  for (const rec of entries(payload.i)) {
    const parsed = fields(rec, 5);
    if (!parsed) continue;
    const [mi, fi, x, z, quarter, ...colors] = parsed;
    if (!Number.isInteger(mi) || mi < 0 || mi >= modules.length) continue;
    if (!Number.isInteger(fi) || fi < 0 || fi >= f.length) continue;
    items.push({
      moduleIndex: mi,
      specId: f[fi],
      x: x / 100,
      z: z / 100,
      rotationY: normQuarter(quarter),
      colorOverride: colorOf(c, colors),
    });
  }
  return { styleId: payload.style, modules, items };
}

/** 颜色字典里存的是 `角色#色值`，认不出的下标跳过 */
function colorOf(dict: string[], indexes: number[]) {
  const colors: Partial<Record<MaterialRole, string>> = {};
  for (const at of indexes) {
    const entry = dict[at];
    const hash = entry?.indexOf('#') ?? -1;
    if (hash <= 0) continue;
    colors[entry.slice(0, hash) as MaterialRole] = entry.slice(hash + 1);
  }
  return Object.keys(colors).length ? colors : undefined;
}
