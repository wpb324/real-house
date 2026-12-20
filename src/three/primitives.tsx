import { useLayoutEffect, useMemo, useRef, type JSX } from 'react';
import * as THREE from 'three';
import type { MaterialRole, PrimitiveKind, Vec3 } from '../types';
import { shade } from '../lib/color';
import { furniturePhotoTexture } from '../data/materials';
import {
  fabricWeave,
  fabricWeaveBump,
  fabricWeaveRough,
  photoSurfaceMaps,
  photoTint,
  usePhotoSurface,
  woodGrain,
  woodGrainRough,
  type PhotoSurface,
} from './textures';
import { rbox, sphere } from './geo';

type Palette = Record<MaterialRole, string>;

interface Mat {
  color: string;
  rough?: number;
  metal?: number;
  grain?: boolean;
  /** 布面挂十字织纹，和木纹分开 */
  weave?: boolean;
  photoTexture?: string;
  photoRepeat?: [number, number];
  photoNormalScale?: number;
  emissive?: string;
  glow?: number;
  opacity?: number;
  /** 玻璃这种半透明件不写深度，几片叠在一起才不会互相挖洞 */
  depth?: boolean;
}

/**
 * 家具质感照参考实现来：木器带纹路、布面全哑、金属留一点反光。
 * 颜色仍从风格预设的角色里取，用户在右侧改某个角色时对应零件跟着变；
 * 深木、纸、屏这些派生色也从角色推，只有布面和瓷面各留一档（参考图就是靠这两档把沙发和床品分开的）。
 */
function tones(p: Palette) {
  const woodPhoto = furniturePhotoTexture('wood', p.wood);
  return {
    wood: { color: p.wood, rough: 0.6, grain: true, photoTexture: woodPhoto, photoRepeat: [2.4, 2.4], photoNormalScale: 0.35 },
    dark: { color: shade(p.wood, 0.55), rough: 0.7, grain: true, photoTexture: woodPhoto, photoRepeat: [2.4, 2.4], photoNormalScale: 0.3 },
    fabric: { color: p.fabric, rough: 0.92, weave: true, photoTexture: furniturePhotoTexture('fabric', p.fabric), photoRepeat: [5, 5], photoNormalScale: 0.24 },
    pale: { color: p.fabricAlt, rough: 0.95, weave: true, photoTexture: furniturePhotoTexture('fabricAlt', p.fabricAlt), photoRepeat: [5, 5], photoNormalScale: 0.22 },
    accent: { color: p.accent, rough: 0.84, weave: true, photoTexture: furniturePhotoTexture('accent', p.accent), photoRepeat: [5, 5], photoNormalScale: 0.22 },
    leather: { color: p.accent, rough: 0.52, photoTexture: 'fabric_leather_01', photoRepeat: [1.4, 1.4], photoNormalScale: 0.32 },
    metal: { color: p.metal, rough: 0.33, metal: 0.45, photoTexture: furniturePhotoTexture('metal', p.metal), photoRepeat: [6, 6], photoNormalScale: 0.06 },
    stone: { color: p.stone, rough: 0.45 },
    ceramic: { color: p.fabricAlt, rough: 0.36 },
    green: { color: p.green, rough: 0.92 },
    paper: { color: shade(p.wall, 0.97), rough: 0.9 },
    black: { color: '#1c1b19', rough: 0.48 },
    screen: { color: '#111b1d', rough: 0.2, emissive: '#0a1a1c', glow: 0.7 },
    glow: { color: '#ffe4bd', rough: 0.55, emissive: '#ffb86b', glow: 1.1 },
    glass: { color: '#d9eef1', rough: 0.08, opacity: 0.3, depth: false },
    mirror: { color: '#d7e9e9', rough: 0.08, emissive: '#b9d8d7', glow: 0.35 },
  } satisfies Record<string, Mat>;
}

type T = ReturnType<typeof tones>;
interface PartProps {
  size: Vec3;
  t: T;
}

/** 布面 sheen 用提亮一档的同色：绒布边缘那圈柔光不能白得发灰 */
const sheenTints = new Map<string, string>();
function sheenColorOf(color: string) {
  let tint = sheenTints.get(color);
  if (!tint) {
    const c = new THREE.Color(color);
    c.offsetHSL(0, -0.03, 0.15);
    tint = `#${c.getHexString()}`;
    sheenTints.set(color, tint);
  }
  return tint;
}

const matProps = (m: Mat, photo: PhotoSurface | null = null) => {
  const repeat = m.photoRepeat ?? [2, 2];
  const maps = photo ? photoSurfaceMaps(photo, repeat[0], repeat[1]) : null;
  const normalScale = m.photoNormalScale ?? 0.3;
  const tint = photo ? photoTint(photo, m.color) : null;
  if (tint && m.metal) {
    tint.r = Math.min(1, tint.r);
    tint.g = Math.min(1, tint.g);
    tint.b = Math.min(1, tint.b);
  }
  return {
    color: tint ?? m.color,
    roughness: photo ? 1 : m.rough ?? 0.8,
    metalness: m.metal ?? 0,
    map: maps?.map ?? (m.grain ? woodGrain(0.3) : m.weave ? fabricWeave() : null),
    roughnessMap: maps?.roughnessMap ?? (m.grain ? woodGrainRough(0.3) : m.weave ? fabricWeaveRough() : null),
    bumpMap: maps ? null : m.weave ? fabricWeaveBump() : null,
    bumpScale: maps ? undefined : m.weave ? 0.5 : undefined,
    normalMap: maps?.normalMap ?? null,
    normalScale: maps ? new THREE.Vector2(normalScale, normalScale) : undefined,
    envMapIntensity: m.metal ? 1.5 : undefined,
    emissive: m.emissive ?? '#000000',
    emissiveIntensity: m.glow ?? 0,
    transparent: m.opacity !== undefined,
    opacity: m.opacity ?? 1,
    depthWrite: m.depth ?? true,
  };
};

/** 布面走物理材质开 sheen：绒布/床品的柔光边缘是 standard 材质给不出来的 */
function Surface({ m, doubleSide }: { m: Mat; doubleSide?: boolean }) {
  const photo = usePhotoSurface(m.photoTexture);
  const props = matProps(m, photo);
  if (m.weave) {
    return <meshPhysicalMaterial {...props} sheen={0.5} sheenRoughness={0.5} sheenColor={sheenColorOf(m.color)} />;
  }
  return <meshStandardMaterial {...props} side={doubleSide ? THREE.DoubleSide : THREE.FrontSide} />;
}

/* 几何缓存放 geo.ts 和墙体共用，圆角盒按最小边自动夹半径 */

function Box({
  args,
  position,
  m,
  r = 0.04,
  cast = true,
  rot,
}: {
  args: Vec3;
  position: Vec3;
  m: Mat;
  r?: number;
  cast?: boolean;
  rot?: Vec3;
}) {
  return (
    <mesh geometry={rbox(args[0], args[1], args[2], r)} position={position} rotation={rot} castShadow={cast} receiveShadow>
      <Surface m={m} />
    </mesh>
  );
}

const cylCache = new Map<string, THREE.BufferGeometry>();
function cylGeo(rTop: number, rBottom: number, h: number, seg: number, open: boolean) {
  const key = `${rTop.toFixed(3)}|${rBottom.toFixed(3)}|${h.toFixed(3)}|${seg}|${open}`;
  let g = cylCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
    cylCache.set(key, g);
  }
  return g;
}

function Cyl({
  rTop,
  rBottom,
  h,
  position,
  m,
  seg = 20,
  rot,
  open,
  cast = true,
}: {
  rTop: number;
  rBottom: number;
  h: number;
  position: Vec3;
  m: Mat;
  seg?: number;
  rot?: Vec3;
  open?: boolean;
  cast?: boolean;
}) {
  return (
    <mesh geometry={cylGeo(rTop, rBottom, h, seg, !!open)} position={position} rotation={rot} castShadow={cast} receiveShadow>
      <Surface m={m} doubleSide={!!open} />
    </mesh>
  );
}

/** 单位球靠 scale 拉成叶片、果实、花器，一份几何就够 */
function Ball({ r, position, m, scale, seg = 16, rot }: { r: number; position: Vec3; m: Mat; scale?: Vec3; seg?: number; rot?: Vec3 }) {
  const s = scale ?? [1, 1, 1];
  return (
    <mesh geometry={sphere(seg)} position={position} scale={[r * s[0], r * s[1], r * s[2]]} rotation={rot} castShadow receiveShadow>
      <Surface m={m} />
    </mesh>
  );
}

/** 一圈细腿，家具尺寸变了也自动贴角 */
function Dowels({ xs, zs, h, r, m }: { xs: number[]; zs: number[]; h: number; r: number; m: Mat }) {
  return (
    <>
      {xs.map((x) =>
        zs.map((z) => (
          <Cyl key={`${x}|${z}`} rTop={r} rBottom={r * 0.85} h={h} position={[x, h / 2, z]} m={m} seg={12} />
        )),
      )}
    </>
  );
}

/* ── 坐具 ──────────────────────────────────────────── */

/** 沙发与单椅：底座 + 坐垫 + 靠背 + 两条扶手，再撂一个抱枕和一本书 */
function Seat({ size, t, single }: PartProps & { single?: boolean }) {
  const [w, h, d] = size;
  const legH = 0.19;
  const baseTop = legH + 0.26;
  const cushTop = baseTop + 0.2;
  const backH = Math.max(0.26, h - 0.42);
  const armW = single ? w * 0.13 : w * 0.082;
  return (
    <>
      <Box args={[w, 0.26, d]} position={[0, legH + 0.13, 0]} m={t.fabric} r={0.1} />
      <Box args={[w - armW * 2.1, 0.2, d * 0.8]} position={[0, baseTop + 0.1, d * 0.05]} m={t.pale} r={0.09} />
      <Box args={[w, backH, d * 0.2]} position={[0, 0.42 + backH / 2, -d / 2 + d * 0.1]} m={t.fabric} r={0.09} />
      {[-1, 1].map((s) => (
        <Box
          key={s}
          args={[armW, 0.44, d * 0.97]}
          position={[s * (w / 2 - armW / 2), 0.43, 0]}
          m={t.fabric}
          r={0.11}
        />
      ))}
      {/* 靠包斜倚在背板上，沙发立刻不是六个方块了 */}
      {(single ? [0] : [-1, 1]).map((s) => (
        <Box
          key={`c${s}`}
          args={[single ? w * 0.62 : w * 0.33, single ? 0.4 : 0.34, 0.13]}
          position={[s * (single ? 0 : w * 0.18), cushTop - 0.01, -d * 0.2]}
          m={t.pale}
          r={0.09}
          rot={[-0.1, s * 0.03, 0]}
        />
      ))}
      {/* 抱枕往前挪一档，靠在靠包上；靠包挡住了背板前的那条空当 */}
      {[-1, 1]
        .filter((s) => !single || s < 0)
        .map((s) => (
          <Box
            key={`p${s}`}
            args={[single ? w * 0.5 : w * 0.24, 0.16, 0.14]}
            position={[s * (single ? 0 : w * 0.2), cushTop + 0.07, -d * 0.02]}
            m={t.accent}
            r={0.07}
            rot={[-0.3, s * 0.09, 0]}
          />
        ))}
      {!single && (
        <>
          <Box args={[0.26, 0.035, 0.2]} position={[w * 0.14, cushTop + 0.02, d * 0.08]} m={t.paper} r={0.01} rot={[0, -0.16, 0]} cast={false} />
          <Box args={[0.23, 0.03, 0.18]} position={[w * 0.15, cushTop + 0.05, d * 0.07]} m={t.accent} r={0.008} rot={[0, 0.12, 0]} cast={false} />
        </>
      )}
      <Dowels xs={[-w / 2 + 0.16, w / 2 - 0.16]} zs={[-d / 2 + 0.18, d / 2 - 0.18]} h={legH} r={0.035} m={t.dark} />
    </>
  );
}

/** 餐椅：一块坐板、一片往后倒的靠背、四条细金属腿 */
function Chair({ size, t }: PartProps) {
  const [w, h, d] = size;
  const seatH = h * 0.5;
  return (
    <>
      <Box args={[w, 0.09, d]} position={[0, seatH, 0]} m={t.leather} r={0.05} />
      <Box
        args={[w, h * 0.58, 0.08]}
        position={[0, seatH + h * 0.3, -d / 2 + 0.05]}
        m={t.leather}
        r={0.04}
        rot={[-0.26, 0, 0]}
      />
      <Dowels
        xs={[-w / 2 + 0.055, w / 2 - 0.055]}
        zs={[-d / 2 + 0.055, d / 2 - 0.055]}
        h={seatH - 0.045}
        r={0.019}
        m={t.metal}
      />
    </>
  );
}

/* ── 桌几 ──────────────────────────────────────────── */

/** 桌板上一块深色嵌板是参考的做法，纯木桌板在灯光下会糊成一片 */
function Table({ size, t, round }: PartProps & { round?: boolean }) {
  const [w, h, d] = size;
  const topT = Math.max(0.05, h * 0.11);
  const legH = h - topT;
  if (round) {
    // 小圆几走另一条路：一根金属柱加一个底盘，参考里的边几就是这个样子
    return (
      <>
        <Cyl rTop={w * 0.48} rBottom={w * 0.47} h={topT} position={[0, h - topT / 2, 0]} m={t.wood} seg={28} />
        <Cyl rTop={0.035} rBottom={0.045} h={legH} position={[0, legH / 2, 0]} m={t.metal} seg={16} />
        <Cyl rTop={w * 0.36} rBottom={w * 0.42} h={0.035} position={[0, 0.018, 0]} m={t.metal} seg={24} />
      </>
    );
  }
  return (
    <>
      <Box args={[w, topT, d]} position={[0, h - topT / 2, 0]} m={t.wood} r={0.03} />
      <Box args={[w * 0.85, topT + 0.012, d * 0.68]} position={[0, h - topT / 2, 0]} m={t.dark} r={0.02} cast={false} />
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => (
        <Box
          key={`${sx}${sz}`}
          args={[0.07, legH, 0.07]}
          position={[sx * (w / 2 - 0.11), legH / 2, sz * (d / 2 - 0.11)]}
          m={t.dark}
          r={0.018}
        />
      ))}
    </>
  );
}

/** 桌面上的小东西：一只碗、两颗果子和一叠纸，桌面才不像刚出厂 */
function Tabletop({ size, t, stuff }: PartProps & { stuff: 'book' | 'bowl' | 'none' }) {
  const [w, h, d] = size;
  if (stuff === 'none') return null;
  if (stuff === 'bowl') {
    return (
      <>
        <Cyl rTop={w * 0.11} rBottom={w * 0.08} h={0.08} position={[0, h + 0.04, 0]} m={t.ceramic} seg={22} />
        <Ball r={0.045} position={[-0.05, h + 0.08, 0.03]} m={t.accent} scale={[1, 0.9, 1]} />
        <Ball r={0.04} position={[0.06, h + 0.075, -0.02]} m={t.green} scale={[1, 0.9, 1]} />
      </>
    );
  }
  return (
    <>
      <Box args={[0.3, 0.03, 0.22]} position={[-w * 0.22, h + 0.015, d * 0.04]} m={t.paper} r={0.008} rot={[0, -0.16, 0]} cast={false} />
      <Box args={[0.26, 0.028, 0.19]} position={[-w * 0.21, h + 0.044, d * 0.03]} m={t.accent} r={0.008} rot={[0, 0.14, 0]} cast={false} />
      <Cyl rTop={0.072} rBottom={0.06} h={0.09} position={[w * 0.27, h + 0.045, 0]} m={t.ceramic} seg={20} />
    </>
  );
}

function Desk({ size, t }: PartProps) {
  const [w, h, d] = size;
  const topT = 0.06;
  return (
    <>
      {[-1, 1].map((s) => (
        <Box key={s} args={[0.065, h - topT, d * 0.9]} position={[s * (w / 2 - 0.07), (h - topT) / 2, 0]} m={t.metal} r={0.015} />
      ))}
      <Box args={[w, topT, d]} position={[0, h - topT / 2, 0]} m={t.wood} r={0.025} />
      {/* 显示器：屏幕略微后仰，摆在靠墙那半边 */}
      <Cyl rTop={0.03} rBottom={0.04} h={0.16} position={[w * 0.05, h + 0.09, -d * 0.24]} m={t.metal} seg={14} />
      <Box args={[0.42, 0.025, 0.2]} position={[w * 0.05, h + 0.015, -d * 0.2]} m={t.metal} r={0.01} cast={false} />
      <Box args={[0.68, 0.42, 0.035]} position={[w * 0.05, h + 0.36, -d * 0.25]} m={t.black} r={0.02} rot={[-0.08, 0, 0]} />
      <Box args={[0.62, 0.35, 0.012]} position={[w * 0.05, h + 0.36, -d * 0.25 + 0.02]} m={t.screen} r={0.012} rot={[-0.08, 0, 0]} cast={false} />
      <Box args={[0.36, 0.02, 0.14]} position={[-w * 0.3, h + 0.01, d * 0.18]} m={t.paper} r={0.006} rot={[0, 0.12, 0]} cast={false} />
      <Cyl rTop={0.05} rBottom={0.045} h={0.1} position={[w * 0.34, h + 0.05, d * 0.16]} m={t.ceramic} seg={18} />
    </>
  );
}

/* ── 收纳 ──────────────────────────────────────────── */

/** 矮柜：柜体离地留一条影缝，深色门片配细金属把手 */
function Cabinet({ size, t, doors, decor }: PartProps & { doors: number; decor?: boolean }) {
  const [w, h, d] = size;
  const legH = Math.min(0.1, h * 0.14);
  const bodyH = h - legH - 0.045;
  const cellW = (w - 0.06) / doors;
  return (
    <>
      <Dowels xs={[-w / 2 + 0.1, w / 2 - 0.1]} zs={[-d / 2 + 0.08, d / 2 - 0.08]} h={legH} r={0.026} m={t.dark} />
      <Box args={[w, bodyH, d]} position={[0, legH + bodyH / 2, 0]} m={t.wood} r={0.035} />
      <Box args={[w * 0.96, 0.045, d * 0.9]} position={[0, h - 0.023, 0]} m={t.dark} r={0.02} cast={false} />
      {Array.from({ length: doors }, (_, i) => (
        <group key={i}>
          <Box
            args={[cellW - 0.02, bodyH - 0.08, 0.022]}
            position={[-w / 2 + 0.03 + cellW * (i + 0.5), legH + bodyH / 2, d / 2 + 0.012]}
            m={t.dark}
            r={0.01}
            cast={false}
          />
          <Box
            args={[0.022, 0.13, 0.03]}
            position={[-w / 2 + 0.03 + cellW * (i + 0.5) + (i ? -cellW * 0.32 : cellW * 0.32), legH + bodyH * 0.52, d / 2 + 0.03]}
            m={t.metal}
            r={0.01}
            cast={false}
          />
        </group>
      ))}
      {decor && (
        <>
          <Ball r={0.075} position={[-w * 0.3, h + 0.06, 0]} m={t.ceramic} scale={[1, 1.1, 1]} seg={18} />
          <Box args={[0.24, 0.035, 0.18]} position={[w * 0.26, h + 0.02, 0]} m={t.accent} r={0.008} rot={[0, 0.1, 0]} cast={false} />
          <Box args={[0.2, 0.03, 0.16]} position={[w * 0.27, h + 0.052, 0]} m={t.paper} r={0.008} rot={[0, -0.08, 0]} cast={false} />
        </>
      )}
    </>
  );
}

function Wardrobe({ size, t }: PartProps) {
  const [w, h, d] = size;
  const doors = w > 1.7 ? 3 : 2;
  const cellW = (w - 0.05) / doors;
  return (
    <>
      <Box args={[w, h - 0.03, d]} position={[0, h / 2, 0]} m={t.wood} r={0.04} />
      {Array.from({ length: doors }, (_, i) => (
        <group key={i}>
          <Box
            args={[cellW - 0.02, h - 0.1, 0.024]}
            position={[-w / 2 + 0.025 + cellW * (i + 0.5), h / 2, d / 2 + 0.013]}
            m={t.dark}
            r={0.01}
            cast={false}
          />
          <Box
            args={[0.02, 0.22, 0.03]}
            position={[-w / 2 + 0.025 + cellW * (i + 0.5) + (i === doors - 1 ? -cellW * 0.34 : cellW * 0.34), h * 0.53, d / 2 + 0.032]}
            m={t.metal}
            r={0.008}
            cast={false}
          />
        </group>
      ))}
    </>
  );
}

/** 一排书，高矮和颜色交替，书架里最有看头的就是这条 */
function BookRow({ x, y, z, count, gap, t, seed }: { x: number; y: number; z: number; count: number; gap: number; t: T; seed: number }) {
  const colors = [t.accent, { color: '#6e9497', rough: 0.82 }, { color: '#c7985d', rough: 0.82 }, t.paper, t.green];
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Box
          key={i}
          args={[0.062, 0.2 + ((i + seed) % 2) * 0.05, 0.16]}
          position={[x + i * gap, y + 0.1 + ((i + seed) % 2) * 0.025, z]}
          m={colors[(i + seed) % colors.length]}
          r={0.008}
          cast={false}
        />
      ))}
    </>
  );
}

function Shelf({ size, t }: PartProps) {
  const [w, h, d] = size;
  const rows = 4;
  return (
    <>
      {[-1, 1].map((s) => (
        <Box key={s} args={[0.05, h, d]} position={[s * (w / 2 - 0.025), h / 2, 0]} m={t.dark} r={0.012} />
      ))}
      <Box args={[w - 0.1, h, 0.02]} position={[0, h / 2, -d / 2 + 0.01]} m={t.dark} r={0.008} cast={false} />
      {Array.from({ length: rows + 1 }, (_, i) => (
        <Box
          key={`s${i}`}
          args={[w, 0.045, d]}
          position={[0, 0.06 + (i * (h - 0.12)) / rows, 0]}
          m={t.wood}
          r={0.012}
          cast={false}
        />
      ))}
      {Array.from({ length: rows }, (_, r) => (
        <BookRow
          key={`r${r}`}
          x={-w / 2 + 0.12}
          y={0.08 + (r * (h - 0.12)) / rows}
          z={0.02}
          count={Math.max(3, Math.floor((w - 0.28) / 0.085))}
          gap={0.085}
          t={t}
          seed={r}
        />
      ))}
      <Ball r={0.075} position={[w * 0.26, 0.08 + (h - 0.12) / rows + 0.075, 0.02]} m={t.ceramic} scale={[1, 1.15, 1]} seg={18} />
    </>
  );
}

/* ── 电器与装饰 ────────────────────────────────────── */

function Tv({ size, t }: PartProps) {
  const [w, h, d] = size;
  return (
    <>
      <Box args={[w, h, d]} position={[0, h / 2, 0]} m={t.black} r={0.018} />
      <Box args={[w * 0.94, h * 0.9, 0.012]} position={[0, h / 2, d / 2]} m={t.screen} r={0.01} cast={false} />
      <Box args={[w * 0.3, 0.025, d * 1.5]} position={[0, 0.012, 0]} m={t.metal} r={0.012} cast={false} />
    </>
  );
}

function Mirror({ size, t }: PartProps) {
  const [w, h, d] = size;
  return (
    <>
      <Box args={[w, h, d]} position={[0, h / 2, 0]} m={t.dark} r={0.03} />
      <Box args={[w - 0.06, h - 0.07, 0.014]} position={[0, h / 2, d / 2]} m={t.mirror} r={0.02} cast={false} />
    </>
  );
}

function Leaf({ position, direction, length, width, m }: { position: Vec3; direction: Vec3; length: number; width: number; m: Mat }) {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const rows = 10;
    const cols = 6;
    for (let row = 0; row <= rows; row++) {
      const v = row / rows;
      const taper = Math.pow(Math.sin(Math.PI * v), 0.72);
      for (let col = 0; col <= cols; col++) {
        const u = col / cols;
        const across = (u - 0.5) * 2;
        positions.push(across * taper * 0.32, v, Math.sin(Math.PI * v) * (0.09 - Math.abs(across) * 0.045) + v * v * 0.035);
        uvs.push(u, v);
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * (cols + 1) + col;
        const b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, []);
  const quaternion = useMemo(
    () => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...direction).normalize()),
    [direction],
  );
  return (
    <mesh geometry={geometry} position={position} quaternion={quaternion} scale={[length * width, length, length * width]} castShadow receiveShadow>
      <Surface m={m} doubleSide />
    </mesh>
  );
}

function Branch({ points, radius, m }: { points: Vec3[]; radius: number; m: Mat }) {
  const geometry = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return new THREE.TubeGeometry(curve, 10, radius, 6, false);
  }, [points, radius]);
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <Surface m={m} />
    </mesh>
  );
}

function RugTassels({ width, depth, m }: { width: number; depth: number; m: Mat }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.CylinderGeometry(0.0022, 0.003, 1, 5), []);
  const transforms = useMemo(() => {
    const result: { position: Vec3; rotation: Vec3; length: number }[] = [];
    const alongX = Math.max(12, Math.floor(width / 0.035));
    const alongZ = Math.max(10, Math.floor(depth / 0.035));
    for (let i = 0; i < alongX; i++) {
      const x = -width / 2 + ((i + 0.5) / alongX) * width;
      for (const side of [-1, 1]) result.push({ position: [x, 0.025, side * (depth / 2 + 0.027)], rotation: [Math.PI / 2, 0, (i % 2 ? 1 : -1) * 0.08], length: 0.065 + (i % 3) * 0.006 });
    }
    for (let i = 1; i < alongZ - 1; i++) {
      const z = -depth / 2 + ((i + 0.5) / alongZ) * depth;
      for (const side of [-1, 1]) result.push({ position: [side * (width / 2 + 0.027), 0.025, z], rotation: [0, 0, Math.PI / 2 + (i % 2 ? 1 : -1) * 0.08], length: 0.062 + (i % 3) * 0.006 });
    }
    return result;
  }, [width, depth]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    transforms.forEach((item, i) => {
      quaternion.setFromEuler(new THREE.Euler(...item.rotation));
      scale.set(1, item.length, 1);
      matrix.compose(new THREE.Vector3(...item.position), quaternion, scale);
      mesh.current!.setMatrixAt(i, matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [transforms]);
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, transforms.length]} receiveShadow frustumCulled={false}>
      <Surface m={m} />
    </instancedMesh>
  );
}

/** 落地灯：织物灯罩挡住直射光，只留一小团暖光从下缘溢出 */
function FloorLamp({ size, t }: PartProps) {
  const [w, h] = size;
  const shadeH = h * 0.23;
  const shadeY = h - shadeH / 2;
  const shadeMat = { ...t.pale, color: shade(t.pale.color, 1.08), emissive: '#ffd3a1', glow: 0.13 };
  return (
    <>
      <Cyl rTop={w * 0.46} rBottom={w * 0.54} h={0.045} position={[0, 0.023, 0]} m={t.metal} seg={32} />
      <Cyl rTop={w * 0.37} rBottom={w * 0.45} h={0.018} position={[0, 0.052, 0]} m={t.dark} seg={28} />
      <Cyl rTop={0.018} rBottom={0.022} h={h - shadeH - 0.05} position={[0, (h - shadeH + 0.05) / 2, 0]} m={t.metal} seg={16} />
      <Cyl rTop={w * 0.36} rBottom={w * 0.53} h={shadeH} position={[0, shadeY, 0]} m={shadeMat} seg={48} open cast={false} />
      <Cyl rTop={w * 0.31} rBottom={w * 0.47} h={shadeH * 0.94} position={[0, shadeY - 0.004, 0]} m={{ ...t.pale, color: shade(t.pale.color, 0.86) }} seg={40} open cast={false} />
      <Cyl rTop={0.038} rBottom={0.038} h={0.012} position={[0, shadeY + shadeH / 2 - 0.006, 0]} m={t.pale} seg={24} cast={false} />
      <Cyl rTop={0.027} rBottom={0.031} h={0.07} position={[0, shadeY - shadeH * 0.28, 0]} m={t.metal} seg={18} cast={false} />
      <Ball r={0.052} position={[0, shadeY - shadeH * 0.19, 0]} m={t.glow} scale={[0.82, 1.22, 0.82]} seg={20} />
      <pointLight position={[0, shadeY - shadeH * 0.43, 0]} intensity={1.6} distance={3.4} decay={2} color="#ffbf7d" />
    </>
  );
}

function Plant({ size, t }: PartProps) {
  const [w, h] = size;
  const potH = h * 0.27;
  const stem = { color: shade(t.green.color, 0.47), rough: 0.9 };
  const leaves = useMemo(() => Array.from({ length: 11 }, (_, i) => {
    const angle = i * 2.399 + 0.35;
    const level = potH + (h - potH) * (0.2 + i * 0.062);
    const reach = w * (0.46 + (i % 3) * 0.09);
    const radial = [Math.cos(angle), Math.sin(angle)];
    const start: Vec3 = [radial[0] * reach * 0.3, level - h * 0.055, radial[1] * reach * 0.3];
    const end: Vec3 = [radial[0] * reach, level, radial[1] * reach];
    return {
      start,
      end,
      direction: [radial[0] * 0.85, 0.44 + (i % 2) * 0.16, radial[1] * 0.85] as Vec3,
      length: h * (0.16 + (i % 3) * 0.018),
      width: 0.92 + (i % 2) * 0.16,
      m: { ...(i % 3 ? t.green : { color: shade(t.green.color, 1.18), rough: 0.86 }), side: THREE.DoubleSide } as Mat,
    };
  }), [h, potH, t.green, w]);
  const trunk = useMemo<Vec3[]>(() => [[0, potH - 0.02, 0], [0.012, potH + h * 0.2, 0.008], [-0.014, potH + h * 0.43, -0.006], [0.018, h * 0.92, 0.012]], [h, potH]);
  return (
    <>
      <Cyl rTop={w * 0.39} rBottom={w * 0.29} h={potH} position={[0, potH / 2, 0]} m={t.ceramic} seg={40} />
      <Cyl rTop={w * 0.415} rBottom={w * 0.395} h={0.035} position={[0, potH - 0.017, 0]} m={t.ceramic} seg={40} cast={false} />
      <Cyl rTop={w * 0.365} rBottom={w * 0.365} h={0.012} position={[0, potH - 0.008, 0]} m={{ color: '#3a3025', rough: 1 }} seg={32} cast={false} />
      <Branch points={trunk} radius={0.009} m={stem} />
      {leaves.map((leaf, i) => (
        <group key={i}>
          <Branch points={[leaf.start, [leaf.start[0] * 1.35 + leaf.end[0] * 0.35, leaf.start[1] + h * 0.04, leaf.start[2] * 1.35 + leaf.end[2] * 0.35], leaf.end]} radius={0.0045} m={stem} />
          <Leaf position={leaf.end} direction={leaf.direction} length={leaf.length} width={leaf.width} m={leaf.m} />
        </group>
      ))}
    </>
  );
}

function Rug({ size, t }: PartProps) {
  const [w, , d] = size;
  const wool = { color: shade(t.accent.color, 0.9), rough: 1, weave: true, photoTexture: t.accent.photoTexture, photoRepeat: [7, 5] as [number, number], photoNormalScale: 0.18 };
  const border = { ...wool, color: shade(t.accent.color, 0.67) };
  const fringe = { ...wool, color: shade(t.accent.color, 1.28) };
  return (
    <>
      <Box args={[w, 0.024, d]} position={[0, 0.013, 0]} m={wool} r={0.025} cast={false} />
      <Box args={[w - 0.16, 0.006, d - 0.16]} position={[0, 0.028, 0]} m={{ ...wool, color: shade(t.accent.color, 1.16) }} r={0.018} cast={false} />
      {[-1, 1].map((side) => (
        <group key={side}>
          <Box args={[w - 0.08, 0.005, 0.055]} position={[0, 0.032, side * (d / 2 - 0.065)]} m={border} r={0.008} cast={false} />
          <Box args={[0.055, 0.005, d - 0.08]} position={[side * (w / 2 - 0.065), 0.032, 0]} m={border} r={0.008} cast={false} />
        </group>
      ))}
      <RugTassels width={w} depth={d} m={fringe} />
    </>
  );
}

/* ── 厨卫 ──────────────────────────────────────────── */

/** 橱柜台：下面一组柜门，上面石材台面，水槽龙头和吊柜照参考摆 */
function Counter({ size, t }: PartProps) {
  const [w, h, d] = size;
  const topT = 0.06;
  const bodyH = h - topT;
  const doors = Math.max(2, Math.round(w / 0.75));
  const cellW = (w - 0.05) / doors;
  return (
    <>
      <Box args={[w, bodyH, d]} position={[0, bodyH / 2, 0]} m={t.pale} r={0.025} />
      <Box args={[w + 0.03, topT, d + 0.03]} position={[0, h - topT / 2, 0]} m={t.ceramic} r={0.022} />
      {Array.from({ length: doors }, (_, i) => (
        <Box
          key={i}
          args={[cellW - 0.02, bodyH - 0.1, 0.02]}
          position={[-w / 2 + 0.025 + cellW * (i + 0.5), bodyH / 2, d / 2 + 0.011]}
          m={t.wood}
          r={0.01}
          cast={false}
        />
      ))}
      {/* 水槽 + 龙头：靠右摆，左边留出灶台的空地 */}
      <Box args={[0.5, 0.035, 0.34]} position={[w * 0.26, h + 0.01, 0.02]} m={t.metal} r={0.045} cast={false} />
      <Cyl rTop={0.017} rBottom={0.017} h={0.26} position={[w * 0.26, h + 0.15, -d * 0.22]} m={t.metal} seg={12} />
      <Cyl rTop={0.016} rBottom={0.016} h={0.18} position={[w * 0.26, h + 0.27, -d * 0.22 + 0.08]} m={t.metal} seg={12} rot={[Math.PI / 2, 0, 0]} />
      <Cyl rTop={0.075} rBottom={0.062} h={0.1} position={[-w * 0.28, h + 0.06, 0]} m={t.dark} seg={20} />
      {/* 吊柜：娃娃屋压扁墙面之后，它就是让房间不空的那一层 */}
      <Box args={[w * 0.86, 0.68, 0.34]} position={[0, h + 0.95, -d / 2 + 0.17]} m={t.wood} r={0.03} />
      {[-1, 1].map((s) => (
        <Box
          key={s}
          args={[w * 0.4, 0.58, 0.02]}
          position={[s * w * 0.215, h + 0.95, -d / 2 + 0.35]}
          m={t.paper}
          r={0.01}
          cast={false}
        />
      ))}
      {[-1, 1].map((s) => (
        <Box
          key={`h${s}`}
          args={[0.022, 0.13, 0.035]}
          position={[s * w * 0.215 - s * w * 0.16, h + 0.83, -d / 2 + 0.37]}
          m={t.metal}
          r={0.008}
          cast={false}
        />
      ))}
    </>
  );
}

function Fridge({ size, t }: PartProps) {
  const [w, h, d] = size;
  return (
    <>
      <Box args={[w, h, d]} position={[0, h / 2, 0]} m={t.ceramic} r={0.07} />
      <Box args={[w * 0.96, 0.015, d * 0.96]} position={[0, h * 0.34, 0]} m={t.metal} r={0.008} cast={false} />
      <Box args={[0.032, h * 0.26, 0.032]} position={[-w * 0.4, h * 0.53, d / 2]} m={t.metal} r={0.012} cast={false} />
      <Box args={[0.032, h * 0.14, 0.032]} position={[-w * 0.4, h * 0.74, d / 2]} m={t.metal} r={0.012} cast={false} />
    </>
  );
}

function Toilet({ size, t }: PartProps) {
  const [w, h, d] = size;
  const bowlH = h * 0.54;
  return (
    <>
      <Box args={[w, bowlH, d * 0.86]} position={[0, bowlH / 2, d * 0.04]} m={t.ceramic} r={0.12} />
      <Cyl rTop={w * 0.44} rBottom={w * 0.38} h={0.08} position={[0, bowlH + 0.02, d * 0.04]} m={t.ceramic} seg={26} cast={false} />
      <Cyl rTop={w * 0.34} rBottom={w * 0.3} h={0.02} position={[0, bowlH + 0.06, d * 0.04]} m={t.pale} seg={26} cast={false} />
      <Box args={[w * 1.02, h - bowlH + 0.06, 0.19]} position={[0, bowlH - 0.06 + (h - bowlH + 0.06) / 2, -d / 2 + 0.1]} m={t.ceramic} r={0.05} />
    </>
  );
}

function Vanity({ size, t }: PartProps) {
  const [w, h, d] = size;
  const topT = 0.06;
  return (
    <>
      <Box args={[w, h - topT, d]} position={[0, (h - topT) / 2, 0]} m={t.wood} r={0.04} />
      <Box args={[w * 0.86, (h - topT) * 0.7, 0.02]} position={[0, (h - topT) / 2, d / 2 + 0.011]} m={t.dark} r={0.012} cast={false} />
      <Box args={[w + 0.06, topT, d + 0.03]} position={[0, h - topT / 2, 0]} m={t.ceramic} r={0.025} />
      {/* 台盆是个压扁的球，比圆柱看着像个能盛水的坑 */}
      <Ball r={w * 0.28} position={[0, h + 0.02, 0.01]} m={t.ceramic} scale={[1.2, 0.36, 0.82]} seg={22} />
      <Cyl rTop={0.015} rBottom={0.015} h={0.24} position={[0, h + 0.12, -d * 0.28]} m={t.metal} seg={12} />
      <Cyl rTop={0.014} rBottom={0.014} h={0.12} position={[0, h + 0.23, -d * 0.28 + 0.05]} m={t.metal} seg={12} rot={[Math.PI / 2, 0, 0]} />
      <Box args={[w * 0.82, 0.86, 0.04]} position={[0, h + 0.62, -d / 2 + 0.03]} m={t.dark} r={0.1} />
      <Box args={[w * 0.74, 0.78, 0.014]} position={[0, h + 0.62, -d / 2 + 0.058]} m={t.mirror} r={0.06} cast={false} />
    </>
  );
}

function Shower({ size, t }: PartProps) {
  const [w, h, d] = size;
  const frameT = 0.026;
  const trayH = 0.075;
  return (
    <>
      {/* 防滑石材底盆 + 四周挡水沿 + 金属条形地漏 */}
      <Box args={[w, trayH, d]} position={[0, trayH / 2, 0]} m={t.stone} r={0.02} />
      <Box args={[w - 0.08, 0.014, d - 0.08]} position={[0, trayH + 0.004, 0]} m={t.ceramic} r={0.006} cast={false} />
      <Box args={[w * 0.42, 0.006, 0.055]} position={[0, trayH + 0.011, -d * 0.3]} m={t.metal} r={0.002} cast={false} />
      {/* 极简金属上下导轨与立柱框 */}
      <Box args={[w, frameT, frameT]} position={[0, h - frameT / 2, d / 2 - frameT / 2]} m={t.metal} r={0.004} cast={false} />
      <Box args={[w, frameT, frameT]} position={[0, trayH + frameT / 2, d / 2 - frameT / 2]} m={t.metal} r={0.004} cast={false} />
      <Box args={[frameT, frameT, d]} position={[-w / 2 + frameT / 2, h - frameT / 2, 0]} m={t.metal} r={0.004} cast={false} />
      <Box args={[frameT, frameT, d]} position={[-w / 2 + frameT / 2, trayH + frameT / 2, 0]} m={t.metal} r={0.004} cast={false} />
      <Box args={[frameT, h - trayH, frameT]} position={[-w / 2 + frameT / 2, (h + trayH) / 2, d / 2 - frameT / 2]} m={t.metal} r={0.004} cast={false} />
      <Box args={[frameT, h - trayH, frameT]} position={[w / 2 - frameT / 2, (h + trayH) / 2, d / 2 - frameT / 2]} m={t.metal} r={0.004} cast={false} />
      <Box args={[frameT, h - trayH, frameT]} position={[-w / 2 + frameT / 2, (h + trayH) / 2, -d / 2 + frameT / 2]} m={t.metal} r={0.004} cast={false} />
      <Box args={[frameT * 0.85, h - trayH, frameT * 0.85]} position={[0, (h + trayH) / 2, d / 2 - frameT / 2]} m={t.metal} r={0.004} cast={false} />
      {/* 钢化玻璃隔断 + 不锈钢拉手 */}
      <Box args={[w - frameT * 2, h - trayH - frameT * 2, 0.012]} position={[0, (h + trayH) / 2, d / 2 - frameT / 2]} m={t.glass} r={0.002} cast={false} />
      <Box args={[0.012, h - trayH - frameT * 2, d - frameT * 2]} position={[-w / 2 + frameT / 2, (h + trayH) / 2, 0]} m={t.glass} r={0.002} cast={false} />
      <Cyl rTop={0.009} rBottom={0.009} h={0.34} position={[w * 0.14, h * 0.5, d / 2 + 0.025]} m={t.metal} seg={12} />
      <Cyl rTop={0.009} rBottom={0.009} h={0.34} position={[w * 0.14, h * 0.5, d / 2 - 0.05]} m={t.metal} seg={12} />
      {/* 恒温花洒立杆 + 顶喷 + 混水阀 + 手持花洒 + 墙面置物搁板 */}
      <Cyl rTop={0.014} rBottom={0.014} h={1.08} position={[w * 0.18, h - 0.68, -d / 2 + 0.06]} m={t.metal} seg={14} />
      <Cyl rTop={0.012} rBottom={0.012} h={0.28} position={[w * 0.18, h - 0.14, -d / 2 + 0.19]} m={t.metal} seg={12} rot={[Math.PI / 2, 0, 0]} />
      <Cyl rTop={0.11} rBottom={0.1} h={0.022} position={[w * 0.18, h - 0.18, -d / 2 + 0.31]} m={t.metal} seg={24} />
      <Box args={[0.24, 0.042, 0.065]} position={[w * 0.18, 1.02, -d / 2 + 0.05]} m={t.metal} r={0.012} cast={false} />
      <Cyl rTop={0.018} rBottom={0.018} h={0.04} position={[w * 0.18 - 0.11, 1.02, -d / 2 + 0.05]} m={t.metal} seg={12} rot={[0, 0, Math.PI / 2]} />
      <Cyl rTop={0.018} rBottom={0.018} h={0.04} position={[w * 0.18 + 0.11, 1.02, -d / 2 + 0.05]} m={t.metal} seg={12} rot={[0, 0, Math.PI / 2]} />
      <Cyl rTop={0.012} rBottom={0.01} h={0.18} position={[w * 0.18 + 0.06, 1.32, -d / 2 + 0.1]} m={t.metal} seg={12} rot={[0.35, 0, 0]} />
      <Box args={[0.28, 0.022, 0.11]} position={[-w * 0.14, 1.15, -d / 2 + 0.06]} m={t.metal} r={0.006} cast={false} />
    </>
  );
}

function Bathtub({ size, t }: PartProps) {
  const [w, h, d] = size;
  return (
    <>
      <Box args={[w, h - 0.02, d]} position={[0, (h - 0.02) / 2 + 0.01, 0]} m={t.ceramic} r={0.16} />
      <Box args={[w - 0.2, 0.05, d - 0.18]} position={[0, h - 0.05, 0]} m={t.glass} r={0.1} cast={false} />
      <Cyl rTop={0.018} rBottom={0.018} h={0.32} position={[-w / 2 + 0.09, h + 0.16, 0]} m={t.metal} seg={12} />
      <Cyl rTop={0.016} rBottom={0.016} h={0.18} position={[-w / 2 + 0.18, h + 0.31, 0]} m={t.metal} seg={12} rot={[0, 0, -Math.PI / 2]} />
    </>
  );
}

function Washer({ size, t }: PartProps) {
  const [w, h, d] = size;
  return (
    <>
      <Box args={[w, h, d]} position={[0, h / 2, 0]} m={t.ceramic} r={0.045} />
      <Cyl
        rTop={w * 0.31}
        rBottom={w * 0.31}
        h={0.04}
        position={[0, h * 0.46, d / 2]}
        m={t.black}
        seg={24}
        rot={[Math.PI / 2, 0, 0]}
        cast={false}
      />
      <Cyl rTop={w * 0.24} rBottom={w * 0.24} h={0.02} position={[0, h * 0.46, d / 2 + 0.02]} m={t.glass} seg={24} rot={[Math.PI / 2, 0, 0]} cast={false} />
      <Box args={[w * 0.8, h * 0.1, 0.015]} position={[0, h * 0.87, d / 2 + 0.008]} m={t.metal} r={0.006} cast={false} />
    </>
  );
}

/**
 * CC0 模型到位前，家具一律照参考实现的配方用体块拼：
 * Box/Cyl/Ball 负责圆角与质感，尺寸全部按 spec.size 推，改包围盒不用改造型。
 * kind 与 data/furniture.ts 的 primitive 字段一一对应，新增件只要在这里补一条 case。
 */
export function furnitureParts(kind: PrimitiveKind, size: Vec3, p: Palette): JSX.Element {
  const t = tones(p);
  const part = { size, t };
  switch (kind) {
    case 'sofa':
      return <Seat {...part} />;
    case 'armchair':
      return <Seat {...part} single />;
    case 'chair':
      return <Chair {...part} />;
    case 'diningTable':
      return (
        <>
          <Table {...part} />
          <Tabletop {...part} stuff="bowl" />
        </>
      );
    case 'coffeeTable':
      return (
        <>
          <Table {...part} />
          <Tabletop {...part} stuff="book" />
        </>
      );
    case 'sideTable':
      return <Table {...part} round />;
    case 'desk':
      return <Desk {...part} />;
    case 'tvStand':
      return <Cabinet {...part} doors={3} decor />;
    case 'sideboard':
      return <Cabinet {...part} doors={2} decor />;
    case 'wardrobe':
      return <Wardrobe {...part} />;
    case 'bookshelf':
      return <Shelf {...part} />;
    case 'tv':
      return <Tv {...part} />;
    case 'mirror':
      return <Mirror {...part} />;
    case 'counter':
      return <Counter {...part} />;
    case 'fridge':
      return <Fridge {...part} />;
    case 'toilet':
      return <Toilet {...part} />;
    case 'vanity':
      return <Vanity {...part} />;
    case 'shower':
      return <Shower {...part} />;
    case 'bathtub':
      return <Bathtub {...part} />;
    case 'washer':
      return <Washer {...part} />;
    case 'bed':
      return <Bed {...part} />;
    case 'floorLamp':
      return <FloorLamp {...part} />;
    case 'rug':
      return <Rug {...part} />;
    case 'plant':
      return <Plant {...part} />;
  }
}

/** 床：床架、床垫、被子、床头板、两只枕头和床尾一条毯 */
function Bed({ size, t }: PartProps) {
  const [w, h, d] = size;
  const frameH = 0.22;
  const matH = 0.22;
  const matTop = 0.18 + frameH + matH;
  return (
    <>
      <Dowels xs={[-w / 2 + 0.12, w / 2 - 0.12]} zs={[-d / 2 + 0.12, d / 2 - 0.12]} h={0.18} r={0.045} m={t.dark} />
      <Box args={[w, frameH, d]} position={[0, 0.18 + frameH / 2, 0]} m={t.dark} r={0.07} />
      <Box args={[w * 0.92, matH, d * 0.91]} position={[0, 0.18 + frameH + matH / 2, 0.01]} m={t.ceramic} r={0.11} />
      {/* 被子只盖后半张床，枕头那截留白，床才有睡过的样子 */}
      <Box args={[w * 0.94, 0.16, d * 0.66]} position={[0, matTop + 0.05, d * 0.13]} m={t.fabric} r={0.13} />
      <Box args={[w * 1.04, h + 0.5, 0.12]} position={[0, (h + 0.5) / 2, -d / 2 - 0.02]} m={t.pale} r={0.1} />
      {[-1, 1].map((s) => (
        <Box
          key={s}
          args={[w * 0.4, 0.17, 0.42]}
          position={[s * w * 0.24, matTop + 0.05, -d * 0.33]}
          m={t.pale}
          r={0.08}
          rot={[0, -s * 0.05, 0]}
        />
      ))}
      {/* 床尾一条撞色毯 */}
      <Box args={[w * 0.62, 0.1, 0.46]} position={[0, matTop + 0.12, d * 0.3]} m={t.accent} r={0.07} rot={[0, 0.03, 0]} />
    </>
  );
}
