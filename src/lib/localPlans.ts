/**
 * 本地存档：快照直接存 share.ts encodeScene 的输出，分享和存档是同一份数据格式，
 * 版本演进（v1/v2/v3）由 decodeScene 统一消化，这里只管列表和 localStorage 读写。
 */
export interface LocalPlan {
  id: string;
  name: string;
  createdAt: number;
  /** encodeScene 的输出，恢复时交给 decodeScene */
  snapshot: string;
}

const KEY = 'homedecor.savedPlans.v1';
/** localStorage 有 5MB 配额；60 件家具的快照约 2KB，20 份足够个人使用 */
export const MAX_PLANS = 20;

type PlanStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
let storage: PlanStorage | null = typeof localStorage === 'undefined' ? null : localStorage;

/** check.ts 在 Node 里没有 localStorage，用内存壳验证解析与写回 */
export function setPlanStorageForTests(next: PlanStorage | null) {
  storage = next;
}

function parse(raw: string | null): LocalPlan[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    // 坏条目整条跳过，不能让一条旧数据把整个存档列表拖垮
    return data.filter(
      (p): p is LocalPlan =>
        !!p &&
        typeof p === 'object' &&
        typeof (p as LocalPlan).id === 'string' &&
        typeof (p as LocalPlan).name === 'string' &&
        typeof (p as LocalPlan).createdAt === 'number' &&
        typeof (p as LocalPlan).snapshot === 'string',
    );
  } catch {
    return [];
  }
}

export function loadLocalPlans(): LocalPlan[] {
  try {
    return parse(storage?.getItem(KEY) ?? null);
  } catch {
    return [];
  }
}

export function persistLocalPlans(list: LocalPlan[]) {
  if (!storage) return;
  try {
    storage.setItem(KEY, JSON.stringify(list));
  } catch {
    // 隐私模式 / 配额满：这一份存不进去，别拖垮编辑
  }
}

const pad = (v: number) => `${v}`.padStart(2, '0');

export function formatPlanTime(at: number) {
  const d = new Date(at);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function defaultPlanName(at = Date.now()) {
  return `方案 ${formatPlanTime(at)}`;
}
