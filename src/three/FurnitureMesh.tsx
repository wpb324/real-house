import { useCallback, useEffect, useRef } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { Edges } from '@react-three/drei';
import { getSpec } from '../data/furniture';
import { getSample } from '../data/roomSamples';
import { itemPlacementIssue, useScene } from '../store/useScene';
import type { MaterialRole, PlacedItem, PlacedModule, StylePreset } from '../types';
import {
  ITEM_GRID,
  alignSnapNear,
  clampToRect,
  clearanceWarn,
  footprintOf,
  itemClearanceRects,
  itemElevation,
  roomClearance,
  roomRect,
  snap,
  snapToWall,
  wallSnapNear,
  WALL_FLUSH_EPS,
  WALL_THICKNESS,
  worldToLocal,
} from '../lib/geometry';
import { FurnitureModel } from './FurnitureModel';

/** 射线打到 y=0 地面上的点（世界坐标） */
function groundPoint(e: ThreeEvent<PointerEvent>): [number, number] | null {
  const { origin, direction } = e.ray;
  if (Math.abs(direction.y) < 1e-6) return null;
  const t = -origin.y / direction.y;
  if (t < 0) return null;
  return [origin.x + direction.x * t, origin.z + direction.z * t];
}

/**
 * 拖到墙边时自动贴墙。家具坐标存的是房间本地值，
 * 所以模块怎么旋转平移都不影响这里的计算。
 */
export function resolveItemDrop(module: PlacedModule, specId: string, lx: number, lz: number) {
  const spec = getSpec(specId);
  const sample = getSample(module.sampleId);
  if (!spec || !sample) return { x: lx, z: lz, rot: 0 };
  const rect = roomRect(sample);
  const [fw, fd] = footprintOf(spec.size, 0);
  if (!spec.needsWall) {
    const [x, z] = clampToRect(rect, fw / 2, fd / 2, snap(lx, ITEM_GRID), snap(lz, ITEM_GRID));
    return { x, z, rot: 0 };
  }
  const s = snapToWall(rect, fw / 2, fd / 2, snap(lx, ITEM_GRID), snap(lz, ITEM_GRID));
  return { x: s.x, z: s.z, rot: s.rot };
}

interface Props {
  item: PlacedItem;
  module: PlacedModule;
  preset: StylePreset;
  conflict: boolean;
}

export function FurnitureMesh({ item, module, preset, conflict }: Props) {
  const spec = getSpec(item.specId);
  const sample = getSample(module.sampleId);
  const selectItem = useScene((s) => s.selectItem);
  const selectModule = useScene((s) => s.selectModule);
  const moveItem = useScene((s) => s.moveItem);
  const rotateItem = useScene((s) => s.rotateItem);
  const removeItem = useScene((s) => s.removeItem);
  const setDragLabel = useScene((s) => s.setDragLabel);
  const setDragKind = useScene((s) => s.setDragKind);
  const setWallSnap = useScene((s) => s.setWallSnap);
  const setAlignSnap = useScene((s) => s.setAlignSnap);
  const selected = useScene((s) => s.selectedItemId) === item.id;
  const pending = useScene((s) => s.pendingSpecId) !== null;
  // 压在柜子上时抬到柜面高度；柜子挪走就落回地面
  const elevation = useScene((s) => itemElevation(s.items, item));
  // 漫游时家具只是眼前的陈设：鼠标要留给转视角，别一拖就把沙发拖走了
  const walk = useScene((s) => s.viewMode) === 'walk';
  const dragging = useRef(false);
  /** 按下点和家具中心的差：从家具顶面按下时，别让中心瞬移到鼠标脚下的地面投影 */
  const grab = useRef<[number, number] | null>(null);
  /** 按下时的坐标：松手压到别的家具就退回这里，净变化为零、不留历史 */
  const home = useRef<[number, number] | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const gl = useThree((s) => s.gl);

  // 拖过一段距离后松手可能不在这件家具上，射线打不到就收不到 pointerup：窗口级兜底
  const endDrag = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    window.removeEventListener('pointerup', endDrag, true);
    window.removeEventListener('pointercancel', endDrag, true);
    window.removeEventListener('blur', endDrag, true);
    const s = useScene.getState();
    let cur = s.items.find((it) => it.id === item.id);
    const start = home.current;
    home.current = null;
    grab.current = null;
    // 松手结算：拖动中吸附只吸了位置，靠墙类家具这一刻才扶正朝向、按原始占地贴死墙
    if (cur && s.wallSnap?.moduleId === module.id) {
      const spec0 = getSpec(item.specId);
      const sm = getSample(module.sampleId);
      if (spec0?.needsWall && sm) {
        const final = snapToWall(roomRect(sm), spec0.size[0] / 2, spec0.size[2] / 2, cur.position[0], cur.position[2]);
        s.moveItem(item.id, final.x, final.z, final.rot);
        cur = s.items.find((it) => it.id === item.id);
      }
    }
    // 松手才判一次：拖动途中允许贴着别人挪过去，落点压到家具就退回按下时的位置
    const issue = cur && itemPlacementIssue(module, s.items, cur);
    const bounced = !!start && !!issue;
    if (bounced && start) s.moveItem(item.id, start[0], start[1]);
    s.endEdit(`移动「${getSpec(item.specId)?.name ?? '家具'}」`);
    setDragKind(null);
    s.setWallSnap(null);
    s.setAlignSnap(null);
    if (bounced) {
      const notice = issue === 'bounds' ? '放不下：家具超出房间边界，已回到原位' : '放不下：这里会压到别的家具，已回到原位';
      setDragLabel(notice);
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => {
        noticeTimer.current = null;
        // 2 秒内又开始拖的话，别把新提示清掉
        if (useScene.getState().dragLabel === notice) useScene.getState().setDragLabel(null);
      }, 2200);
    } else {
      setDragLabel(null);
    }
    gl.domElement.style.cursor = 'grab';
    if (controls) controls.enabled = true;
  }, [gl, controls, setDragLabel, setDragKind, item.id, item.specId, module]);

  useEffect(
    () => () => {
      window.removeEventListener('pointerup', endDrag, true);
      window.removeEventListener('pointercancel', endDrag, true);
      window.removeEventListener('blur', endDrag, true);
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
      if (dragging.current) {
        dragging.current = false;
        useScene.getState().setDragLabel(null);
        useScene.getState().setDragKind(null);
        useScene.getState().setWallSnap(null);
        useScene.getState().setAlignSnap(null);
        if (controls) controls.enabled = true;
      }
    },
    [endDrag, controls],
  );

  if (!spec || !sample) return null;

  const rect = roomRect(sample);
  const [fw, fd] = footprintOf(spec.size, item.rotationY);
  const palette = { ...preset.palette, ...(item.colorOverride as Record<MaterialRole, string>) };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    // 正在等放置新家具时，把事件让给地板，好把新件放在这件家具所在的位置
    if (pending || walk) return;
    e.stopPropagation();
    selectModule(module.id);
    selectItem(item.id);
    dragging.current = true;
    home.current = [item.position[0], item.position[2]];
    const hit = groundPoint(e);
    if (hit) {
      const [hx, hz] = worldToLocal(module, hit[0], hit[1]);
      grab.current = [item.position[0] - hx, item.position[2] - hz];
    } else {
      grab.current = null;
    }
    if (noticeTimer.current) {
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = null;
    }
    useScene.getState().beginEdit();
    setDragKind('item');
    setWallSnap(null);
    setAlignSnap(null);
    setDragLabel(`移动家具「${spec.name}」 · x ${item.position[0].toFixed(2)} · z ${item.position[2].toFixed(2)}`);
    gl.domElement.style.cursor = 'grabbing';
    if (controls) controls.enabled = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    // 捕获阶段先完成碰撞回退，再由全局手势兜底结算历史。
    window.addEventListener('pointerup', endDrag, { capture: true, once: true });
    window.addEventListener('pointercancel', endDrag, { capture: true, once: true });
    window.addEventListener('blur', endDrag, { capture: true, once: true });
  };

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (pending || walk || !dragging.current) return;
    e.stopPropagation();
    const hit = groundPoint(e);
    if (!hit) return;
    const [lx, lz] = worldToLocal(module, hit[0], hit[1]);
    const [ox, oz] = grab.current ?? [0, 0];
    const [x, z] = clampToRect(rect, fw / 2, fd / 2, snap(lx + ox, ITEM_GRID), snap(lz + oz, ITEM_GRID));
    // 近墙吸附：靠墙家具拖到墙边自动贴墙，普通家具也吸位置但不转向；
    // 朝向扶正留到松手结算，避免转向改占地后判定闪烁
    const snapped = wallSnapNear(rect, fw / 2, fd / 2, item.rotationY, !!spec.needsWall, x, z);
    // 墙吸附优先（贴墙意图更明确）；没吸到墙再看有没有与邻居同侧边/中心线差半格以内的对齐线
    const others = itemClearanceRects(useScene.getState().items, module.id);
    const aligned = snapped ? null : alignSnapNear(others, item.id, fw / 2, fd / 2, x, z);
    const fx = snapped ? snapped.x : aligned?.axis === 'x' ? aligned.pos : x;
    const fz = snapped ? snapped.z : aligned?.axis === 'z' ? aligned.pos : z;
    setWallSnap(snapped ? { moduleId: module.id, wall: snapped.wall } : null);
    setAlignSnap(!snapped && aligned ? { moduleId: module.id, axis: aligned.axis, value: aligned.value } : null);
    // 坐标跟着鼠标走，松手前就能确认落在哪一格；净宽问题实时跟在后面
    const warn = clearanceWarn(roomClearance(sample, others)
      .filter((issue) => issue.kind !== 'wall' || issue.width > WALL_THICKNESS + WALL_FLUSH_EPS));
    setDragLabel(`移动家具「${spec.name}」 · x ${fx.toFixed(2)} · z ${fz.toFixed(2)}${snapped ? ' · 将贴墙' : aligned ? ' · 已对齐' : ''}${warn ? ` · ${warn}` : ''}`);
    // 拖动中只吸位置、不扶正朝向：转向会改占地，下一帧判定里家具「离墙变远」，
    // 吸附立刻失效弹回（兔耳朵）。扶正留到松手结算，和房间拖动的松手磁吸同一套产品语言
    moveItem(item.id, fx, fz);
  };

  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (pending || walk) return;
    endDrag();
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    e.stopPropagation();
  };

  return (
    <group name={`furniture-${item.id}`} position={[item.position[0], elevation, item.position[2]]} rotation={[0, item.rotationY, 0]}>
      <group
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onDoubleClick={(e) => {
          if (pending || walk) return;
          e.stopPropagation();
          rotateItem(item.id, Math.PI / 2);
        }}
        onContextMenu={(e) => {
          if (pending || walk) return;
          e.stopPropagation();
          e.nativeEvent.preventDefault();
          removeItem(item.id);
        }}
      >
        <FurnitureModel spec={spec} palette={palette} colors={item.colorOverride} />
        {(selected || conflict) && (
          <mesh position={[0, spec.size[1] / 2, 0]}>
            <boxGeometry args={spec.size} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            <Edges linewidth={2} scale={1.03} threshold={15} color={conflict ? '#ef4444' : '#0ea5e9'} />
          </mesh>
        )}
      </group>
      {conflict && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <planeGeometry args={[fw, fd]} />
          <meshBasicMaterial color="#ef4444" transparent opacity={0.15} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
