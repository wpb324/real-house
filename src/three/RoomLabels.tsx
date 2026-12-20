import { useMemo, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getSample } from '../data/roomSamples';
import { useScene } from '../store/useScene';
import { DOLL_WALL_SCALE } from './RoomShell';

export type LabelNodes = Map<string, HTMLButtonElement>;

/** 名牌锚点：矮沿墙顶上再抬一点 */
const labelHeight = (h: number) => h * DOLL_WALL_SCALE + 0.34;

/**
 * 名牌不再用 drei 的 Html：换户型时七块名牌在同一个 commit 里卸载，
 * R3F 的 DOM 挂载点会抛 removeChildFromContainer。
 * 改成画布外的一层普通 DOM，每帧把锚点投影成屏幕坐标直接写样式，不触发 React 重渲染。
 */
export function LabelProjector({ nodes, insets }: { nodes: RefObject<LabelNodes>; insets: { left: number; right: number; top: number; bottom: number } }) {
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, size }) => {
    const dom = nodes.current;
    if (!dom || !dom.size) return;
    for (const m of useScene.getState().modules) {
      const el = dom.get(m.id);
      if (!el) continue;
      const s = getSample(m.sampleId);
      if (!s) continue;
      v.set(m.x, labelHeight(s.height), m.z).project(camera);
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      if (!width || !height) continue;
      const minX = insets.left + width / 2 + 4;
      const maxX = Math.max(minX, size.width - insets.right - width / 2 - 4);
      const minY = insets.top + height / 2 + 4;
      const maxY = Math.max(minY, size.height - insets.bottom - height / 2 - 4);
      const passive = el.classList.contains('room-label-passive');
      const projectedX = (v.x * 0.5 + 0.5) * size.width;
      const projectedY = (-v.y * 0.5 + 0.5) * size.height;
      const x = passive ? projectedX : THREE.MathUtils.clamp(projectedX, minX, maxX);
      const y = passive ? projectedY : THREE.MathUtils.clamp(projectedY, minY, maxY);
      el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
      // 投影到相机背后的点会翻到画面另一侧，宁可藏起来
      el.style.visibility = v.z > 1 ? 'hidden' : '';
    }
  });

  return null;
}

export function RoomIndex() {
  const modules = useScene((s) => s.modules);
  const selectedModuleId = useScene((s) => s.selectedModuleId);
  const showAll = useScene((s) => s.showAllLabels);
  const viewMode = useScene((s) => s.viewMode);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const focusModule = useScene((s) => s.focusModule);
  if (!showAll || viewMode === 'walk' || pendingSpecId || !modules.length) return null;

  return (
    <div className="room-index pointer-events-auto hidden min-w-0 basis-full gap-1.5 overflow-x-auto pb-1" data-room-index role="group" aria-label="全部房间名，左右滑动选择">
      {modules.map((m) => {
        const sample = getSample(m.sampleId)!;
        return (
          <button
            key={m.id}
            type="button"
            data-module-id={m.id}
            aria-pressed={m.id === selectedModuleId}
            onClick={() => focusModule(m.id)}
            className={`chip tap flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-label ${m.id === selectedModuleId ? 'chip-on' : 'text-muted hover:text-ink'}`}
          >
            {sample.name}
            <span className="tabular-nums text-faint">{(sample.size[0] * sample.size[1]).toFixed(1)}㎡</span>
          </button>
        );
      })}
    </div>
  );
}

/** 每间房一块名牌，点一下就凑过去 */
export function RoomLabels({ nodes }: { nodes: RefObject<LabelNodes> }) {
  const modules = useScene((s) => s.modules);
  const selectedModuleId = useScene((s) => s.selectedModuleId);
  const hoveredModuleId = useScene((s) => s.hoveredModuleId);
  const showAll = useScene((s) => s.showAllLabels);
  const viewMode = useScene((s) => s.viewMode);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const focusModule = useScene((s) => s.focusModule);

  // 进了屋或正在摆家具时画面要干净，名牌整层先摘掉
  if (viewMode === 'walk' || pendingSpecId) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {modules.map((m) => {
        const s = getSample(m.sampleId);
        if (!s) return null;
        const selected = m.id === selectedModuleId;
        const hovered = m.id === hoveredModuleId;
        if (!selected && !hovered && !showAll) return null;
        return (
          <button
            key={m.id}
            type="button"
            ref={(el) => {
              const dom = nodes.current;
              if (!dom) return;
              if (el) dom.set(m.id, el);
              else dom.delete(m.id);
            }}
            aria-pressed={selected}
            onClick={() => focusModule(m.id)}
            style={{ transform: 'translate3d(-9999px,-9999px,0)' }}
            className={`room-label ${selected || hovered ? '' : 'room-label-passive'} tap-tight absolute left-0 top-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 transition-colors duration-150 ${
              // 只亮一下的牌子不接鼠标：否则它冒在指针底下，hover 会被自己打断
              selected || showAll ? 'pointer-events-auto' : 'pointer-events-none'
            } ${
              selected
                ? 'bg-accent/90 text-white ring-white/40'
                : 'bg-black/60 text-white/70 ring-white/15 hover:bg-black/80 hover:text-white'
            }`}
          >
            {s.name}
            <span className="ml-1.5 tabular-nums opacity-70">{(s.size[0] * s.size[1]).toFixed(1)}㎡</span>
          </button>
        );
      })}
    </div>
  );
}
