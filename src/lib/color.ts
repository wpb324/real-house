const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/**
 * 按比例明暗一个 #rrggbb：k<1 变暗、k>1 变亮。
 * 用来从风格预设里推出描边、木压顶这些派生色，切风格时不用逐个预设再配一遍。
 */
export function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp255(((n >> 16) & 255) * k);
  const g = clamp255(((n >> 8) & 255) * k);
  const b = clamp255((n & 255) * k);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
