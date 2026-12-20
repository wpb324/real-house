import type { RoomType } from '../types';
import { stylePresets } from '../data/styles';

export interface RemotePlan {
  rooms: RoomType[];
  styleId: string;
  area: number | null;
  note: string;
}

const CLIENT_TIMEOUT_MS = 18000;

/**
 * 问后端要一份户型方案。任何一步不对都返回 null，由调用方回退本地规则——
 * 演示时网络或密钥出问题也不至于开口就报错。
 */
export async function requestPlan(text: string, styleId: string): Promise<RemotePlan | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch('/functions/v1/app', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, styleId }),
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const data: unknown = await res.json();
    if (!data || typeof data !== 'object') return null;
    const body = data as Record<string, unknown>;
    if (body.ok !== true || !Array.isArray(body.rooms) || body.rooms.length === 0) return null;
    const rooms = body.rooms.filter((r): r is string => typeof r === 'string');
    if (!rooms.length) return null;

    return {
      // 未知类型由 assemble 自然丢掉（没有对应样例）
      rooms: rooms as RoomType[],
      styleId:
        typeof body.styleId === 'string' && stylePresets.some((p) => p.id === body.styleId) ? body.styleId : styleId,
      area: typeof body.area === 'number' && Number.isFinite(body.area) ? body.area : null,
      note: typeof body.note === 'string' ? body.note : '',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}