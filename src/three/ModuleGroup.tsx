import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { getSample } from '../data/roomSamples';
import { getSpec } from '../data/furniture';
import { itemPlacementIssue, useScene } from '../store/useScene';
import type { Opening, PlacedItem, PlacedModule, StylePreset, WallSide } from '../types';
import { MODULE_GRID, fitModule, footprintOf, isFlatCategory, itemElevation, snap, worldToLocal, type ClearanceRect } from '../lib/geometry';
import { RoomShell } from './RoomShell';
import { ClearanceOverlay } from './ClearanceOverlay';
import { DimensionOverlay } from './DimensionOverlay';
import { FurnitureMesh, resolveItemDrop } from './FurnitureMesh';

function groundPoint(e: ThreeEvent<PointerEvent>): [number, number] | null {
  const { origin, direction } = e.ray;
  if (Math.abs(direction.y) < 1e-6) return null;
  const t = -origin.y / direction.y;
  if (t < 0) return null;
  return [origin.x + direction.x * t, origin.z + direction.z * t];
}

const boxEdgeCache = new Map<string, THREE.BoxGeometry>();
function boxEdges(w: number, d: number) {
  const key = `${w.toFixed(2)}x${d.toFixed(2)}`;
  let g = boxEdgeCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w + 0.04, 0.04, d + 0.04);
    boxEdgeCache.set(key, g);
  }
  return g;
}

/** 四条窄面拼出的边框：线材质在 WebGL 里只有 1px，拖动预览需要远近都看得清 */
function EdgeFrame({ w, d, color }: { w: number; d: number; color: string }) {
  return (
    <group position={[0, 0.05, 0]}>
      {[
        [0, -(d / 2 - 0.05), w, 0.1],
        [0, d / 2 - 0.05, w, 0.1],
        [-(w / 2 - 0.05), 0, 0.1, d],
        [w / 2 - 0.05, 0, 0.1, d],
      ].map(([x, z, bw, bd], i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0, z]} renderOrder={999}>
          <planeGeometry args={[bw, bd]} />
          {/* 放不下时红框常被目标位置的家具和墙挡住，这里不测深度，永远压在场景上面 */}
          <meshBasicMaterial color={color} transparent opacity={0.85} depthWrite={false} depthTest={false} />
        </mesh>
      ))}
    </group>
  );
}

interface Props {
  module: PlacedModule;
  preset: StylePreset;
  conflict: boolean;
  itemConflicts: Set<string>;
  suppress?: Set<WallSide>;
  holes?: Opening[];
  shared?: Partial<Record<WallSide, [number, number][]>>;
  archWalls?: Set<WallSide>;
}

/** 一个房间模块：整块可以在画布上拖动，里面的家具跟着一起走 */
export function ModuleGroup({ module, preset, conflict, itemConflicts, suppress, holes, shared, archWalls }: Props) {
  const sample = getSample(module.sampleId);
  const allItems = useScene((s) => s.items);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const selectedModule = useScene((s) => s.selectedModuleId) === module.id;
  const walk = useScene((s) => s.viewMode) === 'walk';
  const focusModule = useScene((s) => s.focusModule);
  const moveModule = useScene((s) => s.moveModule);
  const rotateModule = useScene((s) => s.rotateModule);
  const addItem = useScene((s) => s.addItem);
  const setHoveredModule = useScene((s) => s.setHoveredModule);
  const setDragLabel = useScene((s) => s.setDragLabel);
  const setDragKind = useScene((s) => s.setDragKind);
  // 本房间的拖动参考线：别的房间吸附时 selector 返回 null，参考线层不会跟着渲染
  const wallSnap = useScene((s) => (s.wallSnap && s.wallSnap.moduleId === module.id ? s.wallSnap.wall : null));
  const alignSnap = useScene((s) => (s.alignSnap && s.alignSnap.moduleId === module.id ? s.alignSnap : null));
  const hovered = useScene((s) => s.hoveredModuleId) === module.id;
  const [ghost, setGhost] = useState<{ x: number; z: number; rot: number } | null>(null);
  /** 拖动中的落位预览：绿 = 能放，红 = 放不下（返回的是尝试位置） */
  const [dragFit, setDragFit] = useState<{ x: number; z: number; tx: number; tz: number; blocked: boolean; snapped: boolean } | null>(null);
  const dragging = useRef(false);
  const moved = useRef(false);
  /** 按下点和房间中心的差：从墙顶起拖时不让房间先跳一下 */
  const grab = useRef<[number, number] | null>(null);
  const hoverOut = useRef<number | null>(null);
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const gl = useThree((s) => s.gl);

  // 松手可能落在房间外面，射线打不到这间就收不到 pointerup：窗口级兜底
  const endDrag = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    useScene.getState().endEdit(`移动「${getSample(module.sampleId)?.name ?? '房间'}」`);
    grab.current = null;
    setDragFit(null);
    setDragLabel(null);
    setDragKind(null);
    gl.domElement.style.cursor = hovered ? 'grab' : '';
    if (controls) controls.enabled = true;
  }, [gl, controls, setDragLabel, setDragKind, hovered]);

  useEffect(
    () => () => {
      if (hoverOut.current) window.clearTimeout(hoverOut.current);
      window.removeEventListener('pointerup', endDrag);
      // 拖到一半组件被卸载（删房间、换模板）时别把提示和相机锁留在画布上
      if (dragging.current) {
        dragging.current = false;
        useScene.getState().setDragLabel(null);
        useScene.getState().setDragKind(null);
        if (controls) controls.enabled = true;
      }
    },
    [endDrag, controls],
  );

  // 在同一间房里从地板挪到椅子上时，over 会紧跟 out 回来，所以 out 只延迟清、不直接清
  const onHoverIn = () => {
    // 已经在拖东西时鼠标扫过的只是背景，别再抢光标、亮边
    if (walk || useScene.getState().dragKind) return;
    if (hoverOut.current) {
      window.clearTimeout(hoverOut.current);
      hoverOut.current = null;
    }
    setHoveredModule(module.id);
    gl.domElement.style.cursor = 'grab';
  };
  const onHoverOut = () => {
    if (walk || useScene.getState().dragKind) return;
    if (!dragging.current) gl.domElement.style.cursor = '';
    if (hoverOut.current) window.clearTimeout(hoverOut.current);
    hoverOut.current = window.setTimeout(() => {
      hoverOut.current = null;
      const s = useScene.getState();
      if (s.hoveredModuleId === module.id) s.setHoveredModule(null);
    }, 120);
  };

  const items = useMemo(() => allItems.filter((it) => it.moduleId === module.id), [allItems, module.id]);
  if (!sample) return null;

  const [w, d] = sample.size;
  // 选中就照参考图那样给地板染一层主色，红色只留给真的摆重了的房间
  const edgeColor = conflict ? '#ef4444' : preset.palette.accent;
  const pendingSpec = pendingSpecId ? getSpec(pendingSpecId) : null;
  const ghostItem: PlacedItem | null = pendingSpec && ghost ? {
    id: 'preview', moduleId: module.id, specId: pendingSpec.id,
    position: [ghost.x, 0, ghost.z] as [number, number, number], rotationY: ghost.rot,
  } : null;
  const ghostIssue = ghostItem && itemPlacementIssue(module, allItems, ghostItem);
  // 叠到柜子上的预览不占地面通道，否则会在柜子顶上画一道假的净宽警告
  const ghostLift = ghostItem ? itemElevation(allItems, ghostItem) : 0;
  // 待放幽灵也算净宽障碍：把沙发拖到门前时，门洞立刻标红
  const ghostBlocker: ClearanceRect[] = pendingSpec && ghost && ghostLift === 0 && !isFlatCategory(pendingSpec.category)
    ? (() => {
        const [fw, fd] = footprintOf(pendingSpec.size, ghost.rot);
        return [{ id: 'preview', rect: { minX: ghost.x - fw / 2, maxX: ghost.x + fw / 2, minZ: ghost.z - fd / 2, maxZ: ghost.z + fd / 2 } }];
      })()
    : [];

  /** 屏幕上的这一点落到本房间本地坐标系里的哪个位置 */
  const localDrop = (e: ThreeEvent<PointerEvent>) => {
    const hit = groundPoint(e);
    if (!hit) return null;
    const [lx, lz] = worldToLocal(module, hit[0], hit[1]);
    if (!pendingSpecId) return { x: lx, z: lz, rot: 0 };
    return resolveItemDrop(module, pendingSpecId, lx, lz);
  };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    // 人在屋里时地板不是拖动手柄：一拖房间就从脚下溜走
    if (pendingSpecId || walk) return;
    dragging.current = true;
    moved.current = false;
    setDragFit(null);
    const hit = groundPoint(e);
    grab.current = hit ? [module.x - hit[0], module.z - hit[1]] : null;
    useScene.getState().beginEdit();
    setDragKind('module');
    setDragLabel(`移动房间「${sample.name}」 · x ${module.x.toFixed(2)} · z ${module.z.toFixed(2)}`);
    gl.domElement.style.cursor = 'grabbing';
    if (controls) controls.enabled = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    window.addEventListener('pointerup', endDrag, { once: true });
  };

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (pendingSpecId) {
      setGhost(localDrop(e));
      return;
    }
    if (!dragging.current) return;
    e.stopPropagation();
    const hit = groundPoint(e);
    if (!hit) return;
    const [ox, oz] = grab.current ?? [0, 0];
    const tx = snap(hit[0] + ox, MODULE_GRID);
    const tz = snap(hit[1] + oz, MODULE_GRID);
    // 和落位走同一个 fitModule：预览的绿/红就是松手后真正会发生的事
    const fit = fitModule(useScene.getState().modules, module.id, sample, tx, tz, module.rotationY);
    setDragFit({ x: fit.x, z: fit.z, tx, tz, blocked: fit.blocked, snapped: fit.snapped });
    setDragLabel(
      `移动房间「${sample.name}」 · x ${fit.x.toFixed(2)} · z ${fit.z.toFixed(2)}${
        fit.blocked ? ' · 放不下' : fit.snapped ? ' · 已贴合' : ''
      }`,
    );
    moveModule(module.id, tx, tz);
  };

  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (pendingSpecId) {
      e.stopPropagation();
      const p = localDrop(e);
      if (!p) return;
      if (addItem(module.id, pendingSpecId, p.x, p.z, p.rot)) setGhost(null);
      else setGhost(p);
      return;
    }
    const wasDragging = dragging.current;
    endDrag();
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    e.stopPropagation();
    // 拖过一段距离就是转视角/挪房间，不该顺手改选中
    if (!wasDragging && !walk) return;
    if (moved.current || e.delta > 6) return;
    // 站在屋里点自己脚下不该把人送回门口，串门靠走
    if (walk && selectedModule) return;
    focusModule(module.id);
  };

  return (
    <>
    {/* 整间都是拖动手柄，墙也算：只让地板能拖，会让「按在墙上拖」变成转相机。
        家具自己会 stopPropagation，落到这里的就是房间本体 */}
    <group
      position={[module.x, 0, module.z]}
      rotation={[0, module.rotationY, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverIn();
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        setGhost(null);
        onHoverOut();
      }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (walk || pendingSpecId) return;
        rotateModule(module.id, Math.PI / 2);
      }}
    >
      {/* 地板只负责染色和接收待放置的幽灵预览；拖动事件冒泡到整间房的 group */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial
          transparent
          opacity={selectedModule ? 0.15 : hovered ? 0.06 : 0}
          color={edgeColor}
          depthWrite={false}
        />
      </mesh>

      {/* 选中和扫过都给一圈边框：地板被家具盖住时，光靠浅色底看不出这间的边界。
          线材质在 WebGL 里只有 1px，这里用四条窄面画，远近都看得清 */}
      {(selectedModule || hovered) && !conflict && (
        <group position={[0, 0.045, 0]}>
          {[
            [0, -(d / 2 - 0.04), w, 0.08],
            [0, d / 2 - 0.04, w, 0.08],
            [-(w / 2 - 0.04), 0, 0.08, d],
            [w / 2 - 0.04, 0, 0.08, d],
          ].map(([x, z, bw, bd], i) => (
            <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0, z]}>
              <planeGeometry args={[bw, bd]} />
              {/* 统一用家具选中时的天蓝色：暖色地板上一眼能认出来 */}
              <meshBasicMaterial
                color="#0ea5e9"
                transparent
                opacity={selectedModule ? 0.95 : 0.6}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      )}

      {conflict && (
        <lineSegments position={[0, 0.03, 0]}>
          <edgesGeometry args={[boxEdges(w, d)]} />
          <lineBasicMaterial color={edgeColor} />
        </lineSegments>
      )}

      {/* 家具拖动中吸到墙的参考线：沿墙内侧一条亮条，松手即消失。
          不测深度让它压在家具和墙上，吸没吸上一眼可辨 */}
      {wallSnap && !walk && (
        <mesh
          name={`wall-snap-guide-${module.id}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={
            wallSnap === 'north'
              ? [0, 0.03, -d / 2 + 0.05]
              : wallSnap === 'south'
                ? [0, 0.03, d / 2 - 0.05]
                : wallSnap === 'west'
                  ? [-w / 2 + 0.05, 0.03, 0]
                  : [w / 2 - 0.05, 0.03, 0]
          }
          renderOrder={997}
        >
          <planeGeometry args={wallSnap === 'north' || wallSnap === 'south' ? [w, 0.1] : [0.1, d]} />
          <meshBasicMaterial color="#0ea5e9" transparent opacity={0.9} depthWrite={false} depthTest={false} />
        </mesh>
      )}

      {/* 家具对齐参考线：贯穿房间的一条粉线，标出正在对齐的邻居家边/中心线。
          粉色与墙吸附的青色区分，吸没吸上一眼可辨 */}
      {alignSnap && !walk && (
        <mesh
          name={`align-snap-guide-${module.id}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={alignSnap.axis === 'x' ? [alignSnap.value, 0.03, 0] : [0, 0.03, alignSnap.value]}
          renderOrder={998}
        >
          <planeGeometry args={alignSnap.axis === 'x' ? [0.08, d] : [w, 0.08]} />
          <meshBasicMaterial color="#ec4899" transparent opacity={0.85} depthWrite={false} depthTest={false} />
        </mesh>
      )}

      {pendingSpec && ghost && (
        <group position={[ghost.x, ghostLift, ghost.z]} rotation={[0, ghost.rot, 0]}>
          <mesh name={`placement-preview-${module.id}`} position={[0, pendingSpec.size[1] / 2, 0]} raycast={() => null}>
            <boxGeometry args={pendingSpec.size} />
            <meshBasicMaterial color={ghostIssue ? '#ef4444' : '#38bdf8'} transparent opacity={0.42} depthWrite={false} depthTest={false} />
          </mesh>
        </group>
      )}

      <RoomShell room={sample} preset={preset} moduleId={module.id} suppress={suppress} holes={holes} shared={shared} archWalls={archWalls} />

      {items.map((it) => (
        <FurnitureMesh key={it.id} item={it} module={module} preset={preset} conflict={itemConflicts.has(it.id)} />
      ))}

      <ClearanceOverlay moduleId={module.id} extra={ghostBlocker} />
      <DimensionOverlay moduleId={module.id} />
    </group>

    {/* 拖动落位预览：绿 = 松手能放（可能是磁吸后的位置），红 = 放不下、会停回原处。
        放世界坐标里，不挂在被拖的房间组内部，免得本地偏移再叠一次房间旋转 */}
    {dragFit && (
      <group
        position={[dragFit.blocked ? dragFit.tx : dragFit.x, 0, dragFit.blocked ? dragFit.tz : dragFit.z]}
        rotation={[0, module.rotationY, 0]}
      >
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} renderOrder={998}>
          <planeGeometry args={[w, d]} />
          <meshBasicMaterial
            color={dragFit.blocked ? '#ef4444' : '#22c55e'}
            transparent
            opacity={0.18}
            depthTest={false}
            depthWrite={false}
          />
        </mesh>
        <EdgeFrame w={w} d={d} color={dragFit.blocked ? '#ef4444' : '#22c55e'} />
      </group>
    )}
    </>
  );
}
