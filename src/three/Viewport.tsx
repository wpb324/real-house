import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Grid, OrbitControls, useProgress } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getSample } from '../data/roomSamples';
import { getSpec } from '../data/furniture';
import { DOLL_WALL_SCALE } from './RoomShell';
import { getStyle } from '../data/styles';
import { shade } from '../lib/color';
import { conflictingItems, conflictingModules, useScene } from '../store/useScene';
import {
  MODULE_GRID,
  boundsOf,
  focusPose,
  footprintOf,
  isFlatCategory,
  localToWorld,
  planHome,
  moduleFootprint,
  moduleRect,
  snap,
  walkPose,
  type Bounds,
  type HomePlan,
  type Rect,
} from '../lib/geometry';
import { ModuleGroup } from './ModuleGroup';
import { LabelProjector, RoomLabels, type LabelNodes } from './RoomLabels';
import type { StylePreset } from '../types';

function boundsNow(): Bounds {
  const rects = useScene
    .getState()
    .modules.map((m) => {
      const s = getSample(m.sampleId);
      return s ? moduleRect(m, s) : null;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  return boundsOf(rects);
}

/** 点是否落在矩形里，边界算在内：站在活动区边上不该被判成出界 */
const insideRect = (r: Rect, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

function Lighting({ styleId, assetsActive }: { styleId: string; assetsActive: boolean }) {
  const preset = getStyle(styleId);
  const modules = useScene((s) => s.modules);
  const items = useScene((s) => s.items);
  const revision = useScene((s) => s.past.length);
  const viewMode = useScene((s) => s.viewMode);
  // 拖家具时摘掉接触阴影：它每帧多一次深度渲染，拖动本来就是最吃帧的操作
  const dragging = useScene((s) => s.dragLabel !== null);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  // 补光要罩住整栋房子，所以跟着模块的实际范围走，别只照亮中间那一间
  const b = useMemo(() => boundsNow(), [modules]);
  const r = Math.max(5, Math.hypot(b.w, b.d) * 0.55);
  const sunTarget = useMemo(() => new THREE.Object3D(), []);
  sunTarget.position.set(b.cx, 0, b.cz);

  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const studio = new RoomEnvironment();
    const environment = generator.fromScene(studio, 0.04);
    const previous = scene.environment;
    const intensity = scene.environmentIntensity;
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.48;
    studio.dispose();
    generator.dispose();
    return () => {
      scene.environment = previous;
      scene.environmentIntensity = intensity;
      environment.dispose();
    };
  }, [gl, scene]);

  useEffect(() => {
    scene.environmentIntensity = viewMode === 'walk' ? 0.38 : 0.54;
  }, [scene, viewMode]);

  useEffect(() => {
    // 曝光和雾色只在 onCreated 里设过一次，切风格得跟着换；雾色改走柔和天光色，避免远处发黑
    gl.toneMappingExposure = preset.mood.exposure;
    if (scene.fog instanceof THREE.FogExp2) scene.fog.color.set(shade(preset.mood.sky, 0.92));
  }, [gl, scene, preset]);

  return (
    <>
      {/* 暖色天光打底，冷色只留一点点做背面补光，屋里才不会像停尸房 */}
      <hemisphereLight args={[preset.mood.sky, preset.mood.ground, viewMode === 'walk' ? 0.68 : 1.2]} />
      <ambientLight intensity={viewMode === 'walk' ? 0.08 : 0.24} />
      <primitive object={sunTarget} />
      <directionalLight
        position={[b.cx + 6.5, 11.5, b.cz + 7.5]}
        target={sunTarget}
        intensity={preset.mood.sunIntensity * (viewMode === 'walk' ? 1.04 : 0.85)}
        color={preset.mood.sun}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.00015}
        shadow-normalBias={0.012}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={0.5}
        shadow-camera-far={52}
      />
      {/* 冷向补光：把背光面从死黑里拉出来，写实示意图的柔和过渡就靠它 */}
      <directionalLight position={[b.cx - 8, 8.5, b.cz - 6]} intensity={viewMode === 'walk' ? 0.24 : 0.55} color={preset.mood.sky} />
      {/* 一暖一冷两盏补光：金属件和自发光玻璃全靠它们撑出层次 */}
      <pointLight
        position={[b.cx - r * 0.55, 3.3, b.cz + r * 0.5]}
        intensity={viewMode === 'walk' ? 6 : 14}
        distance={r * 2.6}
        decay={2}
        color="#ffc98b"
      />
      <pointLight
        position={[b.cx + r * 0.6, 3, b.cz - r * 0.35]}
        intensity={viewMode === 'walk' ? 3 : 7}
        distance={r * 2.4}
        decay={2}
        color="#d6e5df"
      />
      {/* 资产加载完成且场景变更后只烘焙两帧；拖动时完全摘掉，避免交互多一遍深度渲染 */}
      {!dragging && !assetsActive && (
        <ContactShadows
          key={`${viewMode}-${styleId}-${modules.length}-${items.length}-${revision}`}
          position={[b.cx, 0.008, b.cz]}
          scale={[b.w + 2.4, b.d + 2.4]}
          far={viewMode === 'walk' ? 0.36 : 0.55}
          resolution={viewMode === 'walk' ? 512 : 1024}
          frames={2}
          blur={viewMode === 'walk' ? 2.4 : 2.0}
          opacity={viewMode === 'walk' ? 0.5 : 0.44}
          color="#463a2c"
          smooth
        />
      )}
    </>
  );
}

/** 装配模式下俯视整张画布，漫游模式把人眼放进当前房间 */
const TWEEN_MS = 760;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
/** 站在屋里时用人的视野，34° 的俯视镜头塞进房间只会看到半张沙发 */
const FOV = { doll: 34, walk: 56 };
const DOLL_ELEVATION = THREE.MathUtils.degToRad(38);

interface OrbitLike {
  target: THREE.Vector3;
  enabled: boolean;
  enableDamping?: boolean;
  maxDistance: number;
  update: () => void;
}

interface Tween {
  fromPos: THREE.Vector3;
  fromTgt: THREE.Vector3;
  toPos: THREE.Vector3;
  toTgt: THREE.Vector3;
  fromFov: number;
  toFov: number;
  t0: number;
}

/** 每帧插值出来的看点，复用同一个向量避免每帧新建 */
const look = new THREE.Vector3();
/** 每帧算出来的水平前进方向，同样复用 */
const fwd = new THREE.Vector3();
/** 拖拽转头时算出来的视线方向，同样复用 */
const aim = new THREE.Vector3();
/** 漫游时注视点放在眼前多远：移动代码是按 相机/注视点 同速平移写的，距离固定就行 */
const LOOK_AHEAD = 2.4;

/** 按住的方向键 → [横移, 前进]：WASD 和方向键走同一套 */
const MOVE_KEYS: Record<string, [number, number]> = {
  w: [0, 1],
  s: [0, -1],
  a: [-1, 0],
  d: [1, 0],
  arrowup: [0, 1],
  arrowdown: [0, -1],
  arrowleft: [-1, 0],
  arrowright: [1, 0],
};

/** 记着按下还没松的移动键：在帧里按时间走，按键一松就停 */
function useHeldKeys() {
  const held = useRef(new Set<string>());
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const k = e.key.toLowerCase();
      if (!(k in MOVE_KEYS)) return;
      // 方向键默认会滚页面，按住时得拦掉
      e.preventDefault();
      held.current.add(k);
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.key.toLowerCase());
    const clear = () => held.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    // 切走窗口再回来时键的 keyup 收不到，不清会一直往前走
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, []);
  return held;
}

/** 加高后的装配墙需要更陡的俯角，才不会把低家具挡在墙后。 */
function fitDollOverview(
  bounds: Bounds,
  size: { width: number; height: number },
  insets: { left: number; right: number; top: number; bottom: number },
  height: number,
  fov: number,
): [[number, number, number], [number, number, number]] {
  const horizontal = Math.hypot(0.85, 1.14);
  const rise = horizontal * Math.tan(DOLL_ELEVATION);
  const length = Math.hypot(horizontal, rise);
  const back = [0.85 / length, rise / length, 1.14 / length] as const;
  const planar = Math.hypot(back[0], back[2]);
  const right = [back[2] / planar, 0, -back[0] / planar] as const;
  const up = [back[1] * right[2], planar, -back[1] * right[0]] as const;
  const tanY = Math.tan((fov * Math.PI) / 360);
  const tanX = tanY * size.width / size.height;
  const centerX = (insets.left - insets.right) / size.width;
  const centerY = (insets.bottom - insets.top) / size.height;
  const halfX = Math.max(1, size.width - insets.left - insets.right - 24) / size.width;
  const halfY = Math.max(1, size.height - insets.top - insets.bottom - 24) / size.height;
  const target: [number, number, number] = [bounds.cx, height / 2, bounds.cz];
  let distance = 6;
  for (const x of [bounds.minX - 0.2, bounds.maxX + 0.2]) {
    for (const y of [-0.2, height]) {
      for (const z of [bounds.minZ - 0.2, bounds.maxZ + 0.2]) {
        const px = (x - target[0]) * right[0] + (z - target[2]) * right[2];
        const py = (x - target[0]) * up[0] + (y - target[1]) * up[1] + (z - target[2]) * up[2];
        const depth = (x - target[0]) * back[0] + (y - target[1]) * back[1] + (z - target[2]) * back[2];
        distance = Math.max(distance, depth + Math.abs(px / tanX + centerX * depth) / halfX, depth + Math.abs(py / tanY + centerY * depth) / halfY);
      }
    }
  }
  for (let i = 0; i < 3; i++) target[i] -= distance * (centerX * tanX * right[i] + centerY * tanY * up[i]);
  return [target.map((v, i) => v + back[i] * distance) as [number, number, number], target];
}

function dollFocusPose(module: Parameters<typeof focusPose>[0], room: Parameters<typeof focusPose>[1]): [[number, number, number], [number, number, number]] {
  const [p, t] = focusPose(module, room);
  const dx = p[0] - t[0];
  const dz = p[2] - t[2];
  const horizontal = Math.hypot(dx, dz);
  const distance = horizontal * 1.12;
  return [
    [t[0] + dx * (distance / horizontal), t[1] + distance * Math.tan(DOLL_ELEVATION), t[2] + dz * (distance / horizontal)],
    t,
  ];
}

/** 面板浮在画布两侧时，把整户平移到真正看得见的那块区域中间 */
function offsetForInsets(
  toPos: THREE.Vector3,
  toTgt: THREE.Vector3,
  size: { width: number; height: number },
  insetLeft: number,
  insetRight: number,
) {
  // 可见区偏右就要把相机往左挪，物体才会在屏幕上往右走
  const offsetPx = (insetRight - insetLeft) / 2;
  if (Math.abs(offsetPx) < 1) return;
  const dist = toPos.distanceTo(toTgt);
  if (dist < 1e-3) return;
  const worldPerPx = (2 * dist * Math.tan((FOV.doll * Math.PI) / 360)) / Math.max(1, size.height);
  const forward = new THREE.Vector3().subVectors(toTgt, toPos).normalize();
  const right = forward.cross(new THREE.Vector3(0, 1, 0)).normalize();
  const shift = right.multiplyScalar(offsetPx * worldPerPx);
  toPos.add(shift);
  toTgt.add(shift);
}

/** 拖动 / 滚轮的惯性只在 update() 里衰减，而补间期间 controls 是停用的：
    这段余量会一直憋到落地后才一次性放出来，把镜头甩离目标。开补间前先原地放掉。 */
function flushMomentum(controls: OrbitLike | null) {
  if (!controls || controls.enableDamping === false) return;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = true;
}

/** 漫游时把人当成半径 0.3m 的圆，家具按外扩后的二维占地挡人；地毯等装饰直接踩过去 */
const WALK_RADIUS = 0.3;

function furnitureBlocker(): (x: number, z: number) => boolean {
  const { items, modules } = useScene.getState();
  const rects: Rect[] = [];
  for (const item of items) {
    const spec = getSpec(item.specId);
    if (!spec || isFlatCategory(spec.category)) continue;
    const module = modules.find((m) => m.id === item.moduleId);
    if (!module) continue;
    const [w, d] = footprintOf(spec.size, item.rotationY);
    const hw = w / 2 + WALK_RADIUS;
    const hd = d / 2 + WALK_RADIUS;
    const [ax, az] = localToWorld(module, item.position[0] - hw, item.position[2] - hd);
    const [bx, bz] = localToWorld(module, item.position[0] + hw, item.position[2] + hd);
    rects.push({ minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) });
  }
  return (x, z) => rects.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
}

interface ViewportInsets {
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
}

function CameraRig({ home, insetLeft, insetRight, insetTop, insetBottom }: { home: HomePlan } & ViewportInsets) {
  const viewMode = useScene((s) => s.viewMode);
  const fitSignal = useScene((s) => s.fitSignal);
  const focusSignal = useScene((s) => s.focusSignal);
  const selectModule = useScene((s) => s.selectModule);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as OrbitLike | null;
  const gl = useThree((s) => s.gl);
  const tween = useRef<Tween | null>(null);
  const held = useHeldKeys();
  // fitSignal / focusSignal 都是自增计数，光看值分不出这次是不是刚点的，得记着上次处理到哪
  const lastFit = useRef(-1);
  const lastFocus = useRef(-1);
  const lastMode = useRef('');

  useEffect(() => {
    const b = boundsNow();
    const st = useScene.getState();
    const focus = st.modules.find((m) => m.id === st.selectedModuleId) ?? null;
    const sample = focus ? getSample(focus.sampleId) : null;
    const fitHit = fitSignal !== lastFit.current;
    const focusHit = focusSignal !== lastFocus.current;
    const modeChanged = viewMode !== lastMode.current;
    lastFit.current = fitSignal;
    lastFocus.current = focusSignal;
    lastMode.current = viewMode;

    // 选中家具会让面板展开、inset 一变就重跑这段。拖动途中重新构图会把房子从脚下滑走，
    // 所以手势进行中只认明确的看全/聚焦信号。
    if (st.dragKind && !fitHit && !focusHit && !modeChanged) return;

    const toPos = new THREE.Vector3();
    const toTgt = new THREE.Vector3();
    let fitted = false;
    const overview = () => {
      const height = Math.max(2.2,
        ...st.modules.map((m) => getSample(m.sampleId)!.height * DOLL_WALL_SCALE),
        ...st.items.map((item) => item.position[1] + getSpec(item.specId)!.size[1]),
      );
      const [pos, target] = fitDollOverview(b, size, { left: insetLeft, right: insetRight, top: insetTop, bottom: insetBottom }, height, FOV.doll);
      toPos.set(...pos);
      toTgt.set(...target);
      fitted = true;
    };

    // 切进漫游这一下必须站进屋里：样板间是一键载入 + 一键走进，两件事在同一帧发生，
    // 这时顺带的自增是个「看全」信号，不能让它把人留在远处俯视。
    if (viewMode === 'walk') {
      if ((modeChanged || focusHit) && focus && sample) {
        const p = walkPose(focus, sample);
        toPos.set(p.eye[0], p.eye[1], p.eye[2]);
        toTgt.set(p.look[0], p.look[1], p.look[2]);
      } else {
        // 串门走进隔壁：人已经站在屋里了，镜头别再被拽回门口
        return;
      }
    } else if (fitHit) overview();
    else if (focusHit) {
      // 点了哪间就凑近哪间，参考图选房间就是这个动作。
      // 只认「刚点过」这一下：面板开合、窗口缩放也会重跑这段，凭 focusSignal>0
      // 就会在看全之后把镜头又拽回房间里。
      if (focus && sample) {
        const [p, t] = dollFocusPose(focus, sample);
        toPos.set(p[0], p[1], p[2]);
        toTgt.set(t[0], t[1], t[2]);
      } else {
        toPos.copy(camera.position);
        toTgt.copy(controls ? controls.target : toTgt);
      }
    } else overview();

    // 漫游时人已经在屋里，画面中心不能跟着面板漂
    if (viewMode !== 'walk' && !fitted) offsetForInsets(toPos, toTgt, size, insetLeft, insetRight);
    const maxDistance = viewMode === 'walk' ? 8 : Math.max(26, toPos.distanceTo(toTgt) * 2);
    if (controls) controls.maxDistance = maxDistance;
    camera.far = Math.max(90, maxDistance + Math.hypot(b.w, b.d) * 2);
    camera.updateProjectionMatrix();

    // 起点先记下来，再放惯性：放惯性那一下的位移不该算进补间起点
    const fromPos = camera.position.clone();
    const fromTgt = controls ? controls.target.clone() : toTgt.clone();
    flushMomentum(controls);

    tween.current = {
      fromPos,
      fromTgt,
      toPos,
      toTgt,
      fromFov: camera.fov,
      toFov: viewMode === 'walk' ? FOV.walk : FOV.doll,
      t0: performance.now(),
    };
  }, [viewMode, fitSignal, focusSignal, camera, controls, size, insetLeft, insetRight, insetTop, insetBottom]);

  // 漫游时拖动是原地转头。交给 OrbitControls 的话它会绕着 2.4m 外的注视点公转，
  // 一转身人就甩到墙外去了，串门时尤其穿帮。
  const drag = useRef({ on: false, x: 0, y: 0 });
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || useScene.getState().viewMode !== 'walk') return;
      const t = tween.current;
      if (t) {
        tween.current = null;
        camera.position.copy(t.toPos);
        if (controls) controls.target.copy(t.toTgt);
        camera.fov = t.toFov;
        camera.updateProjectionMatrix();
        camera.lookAt(t.toTgt);
        if (controls) controls.enabled = false;
      }
      drag.current.on = true;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
      el.setPointerCapture?.(e.pointerId);
      e.preventDefault();
      // 漫游手势只留给相机，松手落到别的房间也不能触发聚焦。
      e.stopImmediatePropagation();
    };
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d.on) return;
      if (useScene.getState().viewMode !== 'walk') {
        d.on = false;
        return;
      }
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      camera.getWorldDirection(aim);
      const yaw = Math.atan2(aim.x, aim.z) - dx * 0.0042;
      const pitch = THREE.MathUtils.clamp(
        Math.asin(THREE.MathUtils.clamp(aim.y, -1, 1)) - dy * 0.0032,
        -1.45,
        1.45,
      );
      aim.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      if (controls) controls.target.copy(camera.position).addScaledVector(aim, LOOK_AHEAD);
      camera.lookAt(controls ? controls.target : camera.position.clone().add(aim));
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const up = (e: PointerEvent) => {
      if (!drag.current.on) return;
      drag.current.on = false;
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    el.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, [camera, controls, gl]);

  useFrame((_, dt) => {
    const keys = held.current;
    const t = tween.current;
    if (t) {
      // 补间途中按方向键就当场接管镜头，没必要等它跑完
      if (!keys.size) {
        // 途中让 OrbitControls 别插手：它每帧按 min/maxDistance 夹一次距离，会把半路的相机拽回原位
        if (controls) controls.enabled = false;
        const k = Math.min(1, (performance.now() - t.t0) / TWEEN_MS);
        const e = easeOutCubic(k);
        camera.position.lerpVectors(t.fromPos, t.toPos, e);
        look.lerpVectors(t.fromTgt, t.toTgt, e);
        if (controls) controls.target.copy(look);
        camera.fov = t.fromFov + (t.toFov - t.fromFov) * e;
        camera.updateProjectionMatrix();
        // enabled=false 时它整段 update 直接 return，不会替相机转头，朝向只能自己管
        camera.lookAt(look);
        if (k >= 1) {
          tween.current = null;
          // 补间途中开始拖房间/家具的话，enabled 归它管，别在这里抢回来
          if (controls) controls.enabled = viewMode !== 'walk' && !useScene.getState().dragKind;
        }
        return;
      }
      tween.current = null;
      // 进屋补间被按键打断时，先完整落脚，不能从屋外的半途位置开始走。
      if (viewMode === 'walk') {
        flushMomentum(controls);
        camera.position.copy(t.toPos);
        if (controls) controls.target.copy(t.toTgt);
        camera.lookAt(t.toTgt);
      }
      camera.fov = viewMode === 'walk' ? FOV.walk : FOV.doll;
      camera.updateProjectionMatrix();
      if (controls) controls.enabled = viewMode !== 'walk' && !useScene.getState().dragKind;
    }

    if (!controls || !keys.size) return;

    let axisF = 0;
    let axisS = 0;
    for (const k of keys) {
      const [s, f] = MOVE_KEYS[k];
      axisS += s;
      axisF += f;
    }
    if (!axisF && !axisS) return;

    // 视线压到地平线上：低头时按 W 也该平着走，不是往地里钻
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) return;
    fwd.normalize();

    // 漫游按人的步速走；装配模式速度跟着视距走，拉远了走得快、凑近了不至于一按就飞出去
    const walkNow = viewMode === 'walk';
    const dist = camera.position.distanceTo(controls.target);
    const speed = walkNow ? 1.8 : THREE.MathUtils.clamp(dist * 0.25, 1.2, 3.6);
    const step = (speed * dt) / Math.hypot(axisF, axisS);
    const dx = (fwd.x * axisF - fwd.z * axisS) * step;
    const dz = (fwd.z * axisF + fwd.x * axisS) * step;

    if (walkNow) {
      // 串门：活动区是各间内缩一圈的地面，门洞处再接一条穿墙的通道，
      // 于是能直接走到隔壁，不用退出来再点进去。只挡不拽，斜着撞墙能贴着墙滑。
      const stand = (x: number, z: number) =>
        home.walk.some((r) => insideRect(r, x, z)) || home.portals.some((r) => insideRect(r, x, z));
      const px = camera.position.x;
      const pz = camera.position.z;
      // 站在户型外（比如正待着的那间刚被删掉）就没墙可挡了，别把人锁死在原地
      const free = !stand(px, pz);
      // 家具只挡不拽：x/z 分开判断，斜着撞上去能贴着家具边滑过去。
      // 若落脚点本来就在家具里（换布局、传送后），先放行让人走出来，免得锁死。
      const blocked = furnitureBlocker();
      const stuck = blocked(px, pz);
      const canWalk = (x: number, z: number) => (free || stand(x, z)) && (stuck || !blocked(x, z));
      const moveX = canWalk(px + dx, pz) ? dx : 0;
      const moveZ = canWalk(px + moveX, pz + dz) ? dz : 0;
      camera.position.x += moveX;
      camera.position.z += moveZ;
      controls.target.x += moveX;
      controls.target.z += moveZ;

      // 跨过门洞就是进了隔壁：选中项跟着换，墙、右侧面板和「站在哪间」才对得上
      const here = home.rooms.find((r) => insideRect(r.rect, camera.position.x, camera.position.z));
      if (here && here.id !== useScene.getState().selectedModuleId) selectModule(here.id);
      return;
    }

    // 装配模式只拦在整户外面：镜头和看点一起滑，距离和朝向都不变
    const b = boundsNow();
    const pad = 2.6;
    const box = { minX: b.minX - pad, maxX: b.maxX + pad, minZ: b.minZ - pad, maxZ: b.maxZ + pad };
    const moveX = insideRect(box, controls.target.x + dx, controls.target.z) ? dx : 0;
    const moveZ = insideRect(box, controls.target.x + moveX, controls.target.z + dz) ? dz : 0;
    camera.position.x += moveX;
    camera.position.z += moveZ;
    controls.target.x += moveX;
    controls.target.z += moveZ;
  });

  return null;
}

/** 画布层：点一下地面就把待放置的房间模块放下 */
function CanvasFloor() {
  const styleId = useScene((s) => s.styleId);
  const pendingSampleId = useScene((s) => s.pendingSampleId);
  const addModule = useScene((s) => s.addModule);
  const selectModule = useScene((s) => s.selectModule);
  const viewMode = useScene((s) => s.viewMode);
  const [ghost, setGhost] = useState<[number, number] | null>(null);
  // 从家具/墙上按下来、在空地上松手时也会收到这里的 pointerup：
  // 只有「按下也在地面上」才算点空地，否则拖完家具会把选中清掉
  const floorDown = useRef(false);
  const preset = getStyle(styleId);
  const sample = pendingSampleId ? getSample(pendingSampleId) : null;

  const hit = (e: ThreeEvent<PointerEvent | MouseEvent>): [number, number] | null => {
    const { origin, direction } = e.ray;
    if (Math.abs(direction.y) < 1e-6) return null;
    const t = -origin.y / direction.y;
    if (t < 0) return null;
    return [snap(origin.x + direction.x * t, MODULE_GRID), snap(origin.z + direction.z * t, MODULE_GRID)];
  };

  const [mw, md] = sample ? moduleFootprint(sample, 0) : [0, 0];

  return (
    <>
      {/* 拾取面留在 y=0：命中计算就是按地面解的，它只负责收事件，不画东西 */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.02, 0]}
        onPointerMove={sample ? (e) => setGhost(hit(e)) : undefined}
        onPointerOut={() => setGhost(null)}
        onPointerDown={(e) => {
          if (e.button === 0) floorDown.current = true;
        }}
        onPointerUp={(e) => {
          const startedHere = floorDown.current;
          floorDown.current = false;
          if (!startedHere) return;
          if (e.delta > 6) return;
          const p = hit(e);
          if (!p) return;
          e.stopPropagation();
          if (sample) {
            addModule(sample.id, p[0], p[1], 0);
            setGhost(null);
            return;
          }
          // 漫游时拖动转视角，射线常从门窗缝里打到屋外的空地：这一下不该把人踢出这间房
          if (viewMode === 'walk') return;
          selectModule(null);
        }}
      >
        <planeGeometry args={[400, 400]} />
        <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
      </mesh>

      {/* 浅暖建筑地台：房子落在柔和的自然日景地面上，而不是暗黑舞台 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.36, 0]} receiveShadow>
        <circleGeometry args={[28, 72]} />
        <meshStandardMaterial color={shade(preset.mood.sky, 0.88)} roughness={0.94} />
      </mesh>

      <Grid
        position={[0, -0.35, 0]}
        cellSize={0.5}
        cellThickness={0.35}
        cellColor={shade(preset.mood.sky, 0.78)}
        sectionSize={2}
        sectionThickness={0.7}
        sectionColor={shade(preset.mood.sky, 0.68)}
        fadeDistance={sample ? 34 : 24}
        fadeStrength={2.6}
        infiniteGrid
      />

      {sample && ghost && (
        <group position={[ghost[0], 0, ghost[1]]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
            <planeGeometry args={[mw, md]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.24} depthWrite={false} />
          </mesh>
          <lineSegments position={[0, sample.height / 2, 0]}>
            <edgesGeometry args={[cachedBox(mw, sample.height, md)]} />
            <lineBasicMaterial color="#0ea5e9" />
          </lineSegments>
        </group>
      )}
    </>
  );
}

const boxCache = new Map<string, THREE.BoxGeometry>();
function cachedBox(w: number, h: number, d: number) {
  const key = `${w}|${h}|${d}`;
  let g = boxCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, g);
  }
  return g;
}

/**
 * 台面按房间轮廓拼，而不是取包围盒：L 形、台阶形的户型里
 * 包围盒会在缺角处留出一大块空地，看上去像凭空多了一间没墙的房间。
 */
function trayPieces(rects: Rect[], pad: number) {
  const grown = rects.map((r) => ({
    minX: r.minX - pad,
    maxX: r.maxX + pad,
    minZ: r.minZ - pad,
    maxZ: r.maxZ + pad,
  }));
  const zs = [...new Set(grown.flatMap((r) => [r.minZ, r.maxZ]))].sort((a, b) => a - b);
  const pieces: Rect[] = [];
  for (let i = 0; i < zs.length - 1; i += 1) {
    const z0 = zs[i];
    const z1 = zs[i + 1];
    const spans = grown
      .filter((r) => r.minZ <= z0 + 1e-6 && r.maxZ >= z1 - 1e-6)
      .map((r) => [r.minX, r.maxX] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let cur: [number, number] | null = null;
    const flush = () => {
      if (cur) pieces.push({ minX: cur[0], maxX: cur[1], minZ: z0, maxZ: z1 });
      cur = null;
    };
    for (const s of spans) {
      if (!cur) cur = [s[0], s[1]];
      else if (s[0] <= cur[1] + 1e-6) cur[1] = Math.max(cur[1], s[1]);
      else {
        flush();
        cur = [s[0], s[1]];
      }
    }
    flush();
  }
  // 上下相邻、横向范围一致的两条并成一块，网格数从几十降到十几
  const out: Rect[] = [];
  for (const p of pieces) {
    const prev = out.find(
      (o) => o.minX === p.minX && o.maxX === p.maxX && Math.abs(o.maxZ - p.minZ) < 1e-6,
    );
    if (prev) prev.maxZ = p.maxZ;
    else out.push({ ...p });
  }
  return out;
}

/** 整户通铺的台面：每间房各自铺底座，房间之间就会露出缝、还高高低低 */
function HomeBase({ preset }: { preset: StylePreset }) {
  const modules = useScene((s) => s.modules);
  const pieces = useMemo(
    () =>
      trayPieces(
        modules
          .map((m) => {
            const s = getSample(m.sampleId);
            return s ? moduleRect(m, s) : null;
          })
          .filter((r): r is Rect => r !== null),
        0.16,
      ),
    [modules],
  );
  if (!pieces.length) return null;
  return (
    <>
      {pieces.map((p, i) => (
        <mesh key={i} position={[(p.minX + p.maxX) / 2, -0.1, (p.minZ + p.maxZ) / 2]} receiveShadow>
          <boxGeometry args={[p.maxX - p.minX, 0.16, p.maxZ - p.minZ]} />
          <meshStandardMaterial color={shade(preset.palette.wood, 0.34)} roughness={0.92} />
        </mesh>
      ))}
    </>
  );
}

function AssetProgress({ active, loaded, total }: { active: boolean; loaded: number; total: number }) {
  if (!active) return null;
  return (
    <div role="status" className="pointer-events-none absolute bottom-28 left-1/2 z-10 -translate-x-1/2 rounded-lg bg-black/80 px-3 py-2 text-label text-white">
      正在载入家具与材质 {loaded} / {total}
    </div>
  );
}

export function Viewport({ insetLeft = 0, insetRight = 0, insetTop = 0, insetBottom = 0 }: Partial<ViewportInsets>) {
  const styleId = useScene((s) => s.styleId);
  const modules = useScene((s) => s.modules);
  const items = useScene((s) => s.items);
  const viewMode = useScene((s) => s.viewMode);
  const preset = getStyle(styleId);
  const { active: assetsActive, loaded, total } = useProgress();
  const modConflicts = useMemo(() => conflictingModules(modules), [modules]);
  const itemConflicts = useMemo(() => conflictingItems(items), [items]);
  const shell = useMemo(() => planHome(modules, getSample), [modules]);
  const labelNodes = useRef<LabelNodes>(new Map());

  return (
    <>
      <Canvas
      shadows="soft"
      dpr={[1, 1.8]}
      gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
      camera={{ position: [10.4, 10.8, 13.8], fov: 34, near: 0.045, far: 90 }}
      onCreated={({ gl, scene }) => {
        // 画布透明，暖黑的舞台底交给 CSS，边缘暗角和颗粒才不会跟着镜头缩放
        gl.setClearColor(0x000000, 0);
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = preset.mood.exposure;
        scene.fog = new THREE.FogExp2(shade(preset.mood.sky, 0.92), 0.008);
      }}
    >
      <Lighting styleId={styleId} assetsActive={assetsActive} />
      <CameraRig home={shell} insetLeft={insetLeft} insetRight={insetRight} insetTop={insetTop} insetBottom={insetBottom} />
      <CanvasFloor />
      <HomeBase preset={preset} />
      {modules.map((m) => (
        <ModuleGroup
          key={m.id}
          module={m}
          preset={preset}
          conflict={modConflicts.has(m.id)}
          itemConflicts={itemConflicts}
          suppress={shell.drop.get(m.id)}
          holes={shell.holes.get(m.id)}
          shared={shell.shared.get(m.id)}
          archWalls={shell.archWalls.get(m.id)}
        />
      ))}
      <LabelProjector nodes={labelNodes} insets={{ left: insetLeft, right: insetRight, top: insetTop, bottom: insetBottom }} />
      <OrbitControls
        makeDefault
        enabled={viewMode !== 'walk'}
        enableDamping
        dampingFactor={0.065}
        rotateSpeed={0.65}
        zoomSpeed={0.82}
        panSpeed={0.7}
        enableRotate={viewMode !== 'walk'}
        enablePan={viewMode !== 'walk'}
        enableZoom={viewMode !== 'walk'}
        minPolarAngle={viewMode === 'walk' ? 0 : 0.08}
        maxPolarAngle={viewMode === 'walk' ? 1.75 : Math.PI - 0.08}
        minDistance={viewMode === 'walk' ? 0.4 : 1.2}
      />
      </Canvas>
      <RoomLabels nodes={labelNodes} />
      <AssetProgress active={assetsActive} loaded={loaded} total={total} />
    </>
  );
}
