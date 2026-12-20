import { useMemo } from 'react';
import { houseTemplates } from '../data/houseTemplates';
import { getSample } from '../data/roomSamples';
import { getStyle } from '../data/styles';
import { shade } from '../lib/color';
import { useScene } from '../store/useScene';

type Template = (typeof houseTemplates)[number];

const PRIVATE = new Set(['master', 'bedroom', 'kids', 'study']);

/** 样板间小平面图：按真实尺寸画，一眼认出是哪套户型，也不占体积 */
export function PlanThumb({ template, className = '' }: { template: Template; className?: string }) {
  const styleId = useScene((s) => s.styleId);
  const palette = getStyle(styleId).palette;

  const plan = useMemo(() => {
    const cells = template.modules.flatMap((m) => {
      const s = getSample(m.sampleId);
      if (!s) return [];
      const swap = Math.abs(Math.sin(m.rotationY)) > 0.5;
      const w = swap ? s.size[1] : s.size[0];
      const d = swap ? s.size[0] : s.size[1];
      const fill = s.type === 'bath' ? palette.stone : PRIVATE.has(s.type) ? palette.fabric : palette.fabricAlt;
      return [{ x: m.x - w / 2, z: m.z - d / 2, w, d, fill }];
    });
    if (!cells.length) return null;
    const minX = Math.min(...cells.map((c) => c.x));
    const minZ = Math.min(...cells.map((c) => c.z));
    const maxX = Math.max(...cells.map((c) => c.x + c.w));
    const maxZ = Math.max(...cells.map((c) => c.z + c.d));
    return { cells, minX, minZ, w: maxX - minX, d: maxZ - minZ };
  }, [template, palette]);

  if (!plan) {
    return (
      <svg className={className} viewBox="0 0 40 40" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
        <rect x="5" y="5" width="30" height="30" rx="2" fill="none" stroke="currentColor" strokeOpacity=".3" strokeDasharray="3 3" />
      </svg>
    );
  }

  const pad = 0.4;
  return (
    <svg
      className={className}
      viewBox={`${plan.minX - pad} ${plan.minZ - pad} ${plan.w + pad * 2} ${plan.d + pad * 2}`}
      aria-hidden="true"
      preserveAspectRatio="xMidYMid meet"
    >
      {plan.cells.map((c, i) => (
        <rect
          key={i}
          x={c.x}
          y={c.z}
          width={c.w}
          height={c.d}
          fill={c.fill}
          fillOpacity={0.92}
          stroke={shade(c.fill, 0.42)}
          strokeWidth={0.14}
        />
      ))}
    </svg>
  );
}
