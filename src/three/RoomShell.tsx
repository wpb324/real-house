import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Opening, RoomSpec, RoomType, StylePreset, Vec3, WallSide } from '../types';
import { useScene } from '../store/useScene';
import { surfaceById } from '../data/surfacePresets';
import { WALL_THICKNESS, buildFrames, buildWalls, footprintOf, itemElevation, rectsOverlap, roomRect, type Rect, type WallBox } from '../lib/geometry';
import { getSpec } from '../data/furniture';
import { shade } from '../lib/color';
import { floorDetailMaps, floorTexture, PHOTO_NORMAL_SCALE, photoSurfaceMaps, photoTextureUnit, photoTint, useImageTexture, usePhotoSurface, wallSurfaceBump, wallSurfaceTexture, woodGrain, fabricWeave, fabricWeaveBump } from './textures';
import { rbox } from './geo';

const NORMALS: Record<WallSide, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  west: [-1, 0],
  east: [1, 0],
};

const SIDES: WallSide[] = ['north', 'south', 'west', 'east'];

const isXPane = (wall: WallSide) => wall === 'north' || wall === 'south';

const WALL_ANGLE: Record<WallSide, number> = {
  north: 0,
  south: Math.PI,
  east: -Math.PI / 2,
  west: Math.PI / 2,
};

/** 沿墙方向 / 竖直 / 墙厚 三个量拼成盒子尺寸 */
const paneSize = (along: number, up: number, thick: number, xPane: boolean): Vec3 =>
  xPane ? [along, up, thick] : [thick, up, along];

/** 装配模式保持 1:1 真实层高，仅将面向相机的近墙剖切成矮沿，门窗/挂画/窗帘不再被压扁 */
export const DOLL_WALL_SCALE = 1;

/** 参考图的前墙不是拆掉的，是压成一道 0.34 的矮沿（2.55 的墙高里占 0.133） */
const LEDGE_SCALE = 0.133;

/** 湿区和厨房不挂画，别处才值得来两幅 */
const NO_ART: RoomType[] = ['bath', 'kitchen', 'balcony'];
const ARTWORKS = ['/art/kandinsky-several-circles.jpg', '/art/malevich-white-on-white.jpg'] as const;

/** 墙体剖切断面：只有顶到梁的实心段才加，干净的浅灰建筑混凝土断面 */
function capOf(w: { center: Vec3; size: Vec3 }, height: number) {
  const top = w.center[1] + w.size[1] / 2;
  if (Math.abs(top - height) > 1e-3) return null;
  return {
    center: [w.center[0], top + 0.012, w.center[2]] as Vec3,
    size: [w.size[0], 0.024, w.size[2]] as Vec3,
  };
}

/** 只沿实际落地的墙块做踢脚线：包含窗下墙，不包含门/窗上方悬空段。 */
function skirtingOf(w: WallBox) {
  const bottom = w.center[1] - w.size[1] / 2;
  if (Math.abs(bottom) > 1e-3 || w.size[1] <= 1e-3) return null;
  const xPane = isXPane(w.side);
  const [nx, nz] = NORMALS[w.side];
  const height = Math.min(0.075, w.size[1]);
  const thickness = 0.012;
  const inward = w.size[xPane ? 2 : 0] / 2 + thickness / 2 - 0.001;
  return {
    center: [w.center[0] - nx * inward, height / 2, w.center[2] - nz * inward] as Vec3,
    // 沿墙长度不外扩，直接继承 buildWalls 已切开的洞口边界。
    size: paneSize(w.size[xPane ? 0 : 2], height, thickness, xPane),
  };
}

/** 找墙上最长的实心段挂画：洞口的两边、家具背后都不适合 */
function artSpots(room: RoomSpec, skip: (s: WallSide) => boolean, holes?: Opening[]) {
  if (NO_ART.includes(room.type)) return [];
  return buildWalls(room, holes)
    .filter((w) => Math.abs(w.size[1] - room.height) < 1e-3 && !skip(w.side))
    .map((w) => {
      const xPane = isXPane(w.side);
      return {
        side: w.side,
        along: xPane ? w.center[0] : w.center[2],
        len: xPane ? w.size[0] : w.size[2],
      };
    })
    .filter((s) => s.len > 1.15)
    .sort((a, b) => b.len - a.len)
    .slice(0, 2);
}

function Pane({
  args,
  position,
  color,
  r = 0.02,
  rough = 0.8,
  metal = 0,
  grain,
  wallTex,
  wallBump,
  wallNormal,
  wallRoughness,
  cast = true,
}: {
  args: Vec3;
  position: Vec3;
  color: THREE.ColorRepresentation;
  r?: number;
  rough?: number;
  metal?: number;
  grain?: boolean;
  /** 墙面选材的底图/凹凸图：与 grain（木压顶细纹）互斥，选了墙面材质就不会走到 grain */
  wallTex?: THREE.Texture;
  wallBump?: THREE.Texture;
  wallNormal?: THREE.Texture;
  wallRoughness?: THREE.Texture;
  cast?: boolean;
}) {
  return (
    <mesh geometry={rbox(args[0], args[1], args[2], r)} position={position} castShadow={cast} receiveShadow>
      <meshStandardMaterial
        color={color}
        roughness={rough}
        metalness={metal}
        map={grain ? woodGrain(0.4) : wallTex ?? null}
        bumpMap={wallBump ?? null}
        bumpScale={wallBump ? 0.12 : undefined}
        normalMap={wallNormal ?? null}
        normalScale={wallNormal ? PHOTO_NORMAL_SCALE : undefined}
        roughnessMap={wallRoughness ?? null}
      />
    </mesh>
  );
}

function Door({ width, height, trim, darkWood, metal, openArch = false }: { width: number; height: number; trim: string; darkWood: string; metal: string; openArch?: boolean }) {
  const doorW = width - 0.05;
  const doorH = height - 0.025;
  return (
    <group>
      <Pane args={[width + 0.12, 0.035, WALL_THICKNESS + 0.075]} position={[0, 0.018, 0]} color={darkWood} r={0.006} rough={0.72} grain />
      {[-1, 1].map((side) => (
        <Pane
          key={side}
          args={[0.05, height + 0.1, WALL_THICKNESS + 0.035]}
          position={[side * (width / 2 + 0.025), (height + 0.1) / 2, 0]}
          color={trim}
          r={0.008}
          rough={0.68}
          grain
        />
      ))}
      <Pane args={[width + 0.1, 0.05, WALL_THICKNESS + 0.035]} position={[0, height + 0.025, 0]} color={trim} r={0.008} rough={0.68} grain />
      {!openArch && (
      <group position={[-width / 2 + 0.025, 0.012, 0]} rotation={[0, -Math.PI * 0.44, 0]}>
        <Pane args={[doorW, doorH, 0.044]} position={[doorW / 2, doorH / 2, 0]} color={trim} r={0.012} rough={0.66} grain />
        {[-1, 1].map((side) =>
          [0.31, 0.7].map((level, i) => (
            <Pane
              key={`${side}-${i}`}
              args={[doorW - 0.2, doorH * (i ? 0.31 : 0.4), 0.009]}
              position={[doorW / 2, doorH * level, side * 0.025]}
              color={shade(trim, 0.94)}
              r={0.008}
              rough={0.74}
              grain
              cast={false}
            />
          )),
        )}
        {[-1, 1].map((side) => (
          <group key={`rails-${side}`}>
            {[0.065, doorW - 0.065].map((x) => (
              <Pane key={x} args={[0.075, doorH - 0.08, 0.014]} position={[x, doorH / 2, side * 0.029]} color={shade(trim, 1.025)} r={0.006} rough={0.64} grain cast={false} />
            ))}
            {[0.065, doorH * 0.51, doorH - 0.065].map((y) => (
              <Pane key={y} args={[doorW - 0.13, y === doorH * 0.51 ? 0.085 : 0.075, 0.014]} position={[doorW / 2, y, side * 0.029]} color={shade(trim, 1.025)} r={0.006} rough={0.64} grain cast={false} />
            ))}
          </group>
        ))}
        {[0.24, 0.52, 0.8].map((level) => (
          <mesh key={level} position={[0, doorH * level, 0]} castShadow>
            <cylinderGeometry args={[0.011, 0.011, 0.075, 14]} />
            <meshStandardMaterial color={metal} metalness={0.72} roughness={0.28} />
          </mesh>
        ))}
        {[-1, 1].map((side) => (
          <group key={side} position={[doorW - 0.095, doorH * 0.48, side * 0.034]}>
            <Pane args={[0.036, 0.105, 0.012]} position={[0, 0, 0]} color={metal} r={0.008} rough={0.26} metal={0.75} cast={false} />
            <Pane args={[0.105, 0.018, 0.022]} position={[-0.032, 0.005, side * 0.012]} color={metal} r={0.008} rough={0.24} metal={0.8} cast={false} />
          </group>
        ))}
      </group>
      )}
    </group>
  );
}

function PleatedCurtain({ width, height, color }: { width: number; height: number; color: string }) {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const cols = 36;
    const rows = 16;
    for (let row = 0; row <= rows; row++) {
      const v = row / rows;
      for (let col = 0; col <= cols; col++) {
        const u = col / cols;
        const folds = Math.cos(u * Math.PI * 12);
        positions.push((u - 0.5) * width, (v - 0.5) * height, folds * 0.038 * (0.82 + 0.18 * v) + Math.sin(v * Math.PI) * 0.012);
        uvs.push(u * 2.5, v * 4);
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
  }, [width, height]);
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color={color} map={fabricWeave()} bumpMap={fabricWeaveBump()} bumpScale={0.004} roughness={0.98} side={THREE.DoubleSide} />
    </mesh>
  );
}

function ArtPrint({
  url,
  width,
  height,
  position,
  rotation,
  fallbackColor,
  accentColor,
}: {
  url: string;
  width: number;
  height: number;
  position: Vec3;
  rotation: [number, number, number];
  fallbackColor: string;
  accentColor: string;
}) {
  const texture = useImageTexture(url);
  return (
    <group position={position} rotation={rotation}>
      <mesh>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial map={texture ?? undefined} color={texture ? '#ffffff' : fallbackColor} roughness={0.96} />
      </mesh>
      {!texture && (
        <>
          <mesh position={[-width * 0.17, height * 0.16, 0.001]}>
            <circleGeometry args={[width * 0.22, 32]} />
            <meshStandardMaterial color={accentColor} roughness={1} />
          </mesh>
          <mesh position={[width * 0.09, -height * 0.18, 0.001]}>
            <planeGeometry args={[width * 0.66, height * 0.27]} />
            <meshStandardMaterial color={shade(accentColor, 0.78)} roughness={1} />
          </mesh>
        </>
      )}
    </group>
  );
}

/**
 * 一个房间的壳：地板 + 墙 + 门窗 + 挂画。
 * 墙整层按 y 缩放，娃娃屋时矮到能一眼看进去，走进去时又立回满高把房间关起来。
 * 只有漫游且这个房间被选中时，才把贴脸那面墙隐掉，不然镜头就埋在墙里了。
 * 相机要先转到房间的本地坐标系，否则模块一旋转或一平移就切错边。
 * 直接改 group.visible 和 scale，避免每帧触发 React 重渲染。
 */
export function RoomShell({
  room,
  preset,
  moduleId,
  suppress,
  holes,
  shared,
  archWalls,
}: {
  room: RoomSpec;
  preset: StylePreset;
  moduleId: string;
  /** 隔壁已经画过这面墙了，两边各画一遍就成了两个并排的盒子 */
  suppress?: Set<WallSide>;
  /** 隔壁的门在这面墙上也要开洞，不然串门过去会撞一堵实墙 */
  holes?: Opening[];
  /** 被邻房贴合遮挡的本地墙段区间：这些位置上的窗户自动封成实墙 */
  shared?: Partial<Record<WallSide, [number, number][]>>;
  /** 公区↔公区共墙：门洞画成无门扇的建筑开放垭口 */
  archWalls?: Set<WallSide>;
}) {
  const root = useRef<THREE.Group>(null);
  const shell = useRef<THREE.Group>(null);
  const ceiling = useRef<THREE.Group>(null);
  const groups = useRef<Partial<Record<WallSide, THREE.Group | null>>>({});
  const dressings = useRef<Partial<Record<WallSide, THREE.Group | null>>>({});
  // 帘子只在满高墙时画，被剖切掉的近墙会由 dressings.visible=false 一并收掉
  const curtainGroups = useRef<Record<string, THREE.Group | null>>({});
  const rect = roomRect(room);
  const [rw, rd] = room.size;
  const skip = (s: WallSide) => !!suppress?.has(s);
  // 屏蔽被相邻房间遮挡的“内墙假窗”：只有朝向室外的真实采光外墙才开窗挂帘
  const effectiveRoom = useMemo<RoomSpec>(() => {
    if (!shared) return room;
    const filtered = room.openings.filter((o) => {
      if (o.kind !== 'window') return true;
      const spans = shared[o.wall];
      if (!spans?.length) return true;
      return !spans.some(([lo, hi]) => Math.min(o.offset + o.width, hi) - Math.max(o.offset, lo) > 0.05);
    });
    return filtered.length === room.openings.length ? room : { ...room, openings: filtered };
  }, [room, shared]);
  const walls = useMemo(() => buildWalls(effectiveRoom, holes), [effectiveRoom, holes]);
  // 隔壁补开的门也要有门套：不装的话串过去看到的就是墙上一个方洞
  const doors = useMemo(() => {
    const extra = (holes ?? []).filter(
      (h) =>
        !effectiveRoom.openings.some(
          (o) => o.kind === 'door' && Math.abs(o.offset - h.offset) < 0.05 && Math.abs(o.width - h.width) < 0.05,
        ),
    );
    return [...effectiveRoom.openings.filter((o) => o.kind === 'door'), ...extra];
  }, [effectiveRoom, holes]);
  const frames = buildFrames(effectiveRoom);
  // 帘片离墙心 21cm、宽 36cm，正好落在贴墙家具的进深里：窗下有家具时帘摆要停在家具顶上
  const items = useScene((s) => s.items);
  const blockers = useMemo(() => {
    const out: (Rect & { top: number })[] = [];
    for (const it of items) {
      if (it.moduleId !== moduleId) continue;
      const spec = getSpec(it.specId);
      if (!spec) continue;
      const [fw, fd] = footprintOf(spec.size, it.rotationY);
      out.push({
        minX: it.position[0] - fw / 2,
        maxX: it.position[0] + fw / 2,
        minZ: it.position[2] - fd / 2,
        maxZ: it.position[2] + fd / 2,
        top: it.position[1] + itemElevation(items, it) + spec.size[1],
      });
    }
    return out;
  }, [items, moduleId]);
  const art = useMemo(() => artSpots(room, skip, holes), [room, suppress, holes]);
  // 木压顶、窗框、底沿都从预设木色推出来，切风格时不用逐个预设再配一遍
  const trim = shade(preset.palette.wood, 0.82);
  const darkWood = shade(preset.palette.wood, 0.55);
  const curtain = preset.palette.fabricAlt;
  // 未设置或未知 id 使用默认真实墙地；明确 preset 无 photoTexture 时才保留程序化回退。
  const finishes = useScene((s) => s.modules.find((m) => m.id === moduleId)?.finishes);
  const wallFinish = finishes?.wall ? surfaceById(finishes.wall) : undefined;
  const floorFinish = finishes?.floor ? surfaceById(finishes.floor) : undefined;
  const wallPhotoId = wallFinish ? wallFinish.photoTexture : 'beige_wall_001';
  const floorPhotoId = floorFinish
    ? floorFinish.photoTexture
    : room.floorRole === 'stone'
      ? 'terrazzo_tiles'
      : 'wood_floor';
  const wallPhoto = usePhotoSurface(wallPhotoId);
  const floorPhoto = usePhotoSurface(floorPhotoId);
  const wallColor = wallFinish ? wallFinish.color : preset.palette.wall;
  const resolvedWallColor = useMemo(
    () => (wallPhoto ? photoTint(wallPhoto, wallColor) : wallColor),
    [wallPhoto, wallColor],
  );
  // 石料色同时管着台面和湿地面的砖；照片粗糙度图接管后不再叠加 preset.rough。
  const floorColor = floorFinish
    ? floorFinish.color
    : room.floorRole === 'stone'
      ? shade(preset.palette.stone, 0.84)
      : preset.palette.floor;
  const resolvedFloorColor = useMemo(
    () => (floorPhoto ? photoTint(floorPhoto, floorColor) : floorColor),
    [floorPhoto, floorColor],
  );
  const floorKind = floorFinish ? floorFinish.texture ?? 'wood' : room.floorRole === 'stone' ? 'tile' : 'wood';
  const floorRough = floorFinish?.rough ?? 0.86;
  const floorWidth = rw - 0.02;
  const floorDepth = rd - 0.02;
  const floorPhotos = useMemo(
    () => floorPhoto
      ? photoSurfaceMaps(floorPhoto, floorWidth / photoTextureUnit(floorPhoto.assetId), floorDepth / photoTextureUnit(floorPhoto.assetId))
      : null,
    [floorPhoto, floorWidth, floorDepth],
  );
  const floorMap = useMemo(
    () => floorPhotos?.map ?? floorTexture(floorKind, floorWidth, floorDepth),
    [floorPhotos, floorKind, floorWidth, floorDepth],
  );
  const floorDetails = useMemo(
    () => floorPhotos ? null : floorDetailMaps(floorKind, floorWidth, floorDepth),
    [floorPhotos, floorKind, floorWidth, floorDepth],
  );

  /** 墙面中心线上的点：along 是沿墙方向的本地坐标 */
  const onWall = (side: WallSide, along: number): Vec3 =>
    isXPane(side)
      ? [along, 0, side === 'north' ? rect.minZ : rect.maxZ]
      : [side === 'west' ? rect.minX : rect.maxX, 0, along];

  /** 洞口中心（房间本地坐标）+ 沿墙方向的偏移 */
  const centerOf = (op: Opening, along: number) =>
    onWall(op.wall, (isXPane(op.wall) ? rect.minX : rect.minZ) + op.offset + along);

  useFrame(({ camera }) => {
    if (!root.current || !shell.current) return;
    const local = root.current.worldToLocal(camera.position.clone());
    const s = useScene.getState();
    const walk = s.viewMode === 'walk';
    const focused = s.selectedModuleId === moduleId;
    // 漫游时整户所有房间都显示天花板，透过门洞望向隔壁房间时头顶不再露天
    if (ceiling.current) ceiling.current.visible = walk;
    const target = walk ? 1 : DOLL_WALL_SCALE;
    const cur = shell.current.scale.y;
    if (Math.abs(cur - target) > 0.0015) shell.current.scale.y = cur + (target - cur) * 0.1;
    for (const side of SIDES) {
      const g = groups.current[side];
      if (!g) continue;
      const dg = dressings.current[side];
      const [nx, nz] = NORMALS[side];
      const anchorX = nx < 0 ? rect.minX : nx > 0 ? rect.maxX : 0;
      const anchorZ = nz < 0 ? rect.minZ : nz > 0 ? rect.maxZ : 0;
      // 相机到这面墙内表面的带符号距离：正数在屋外（镜头这边），负数在屋里
      const d = nx * (local.x - anchorX) + nz * (local.z - anchorZ);
      // 只有镜头真埋进墙体里才切这面墙：门槛放宽到半米时，玄关这种小房间四面墙会一起消失，站进去就是一片空地
      const buried = Math.abs(d) <= WALL_THICKNESS / 2 + 0.07;
      if (walk && focused) {
        // 站在自己这间：四面墙立回满高才像走进去了，只切掉贴脸那一片
        g.scale.y = 1;
        g.visible = !buried;
        if (dg) dg.visible = !buried;
      } else {
        // 镜头这边不拆墙，只压成一道矮沿：整套房于是还是个盒子，不是一地敞口托盘
        const low = buried || d > 0.35;
        g.scale.y = low ? LEDGE_SCALE : 1;
        g.visible = true;
        // 窗和画挂在墙上，墙成了矮沿就不该再留着它们，否则半空悬着一条窗框
        if (dg) dg.visible = !low;
      }
    }
    // 满高实墙始终显示帘杆和帘片；被剖切成矮沿的近墙会由 dressings.visible=false 一并收掉
    const curtainShow = shell.current.scale.y > 0.98;
    for (const key in curtainGroups.current) {
      const cg = curtainGroups.current[key];
      if (cg) cg.visible = curtainShow;
    }
  });

  return (
    <group ref={root}>
      {/* 只留地板：整户的底托由 Viewport 里一块通铺的台面统一画，
          每间再各自加一圈底座，房间之间就会露出缝、还高高低低 */}
      {/* 地板薄薄一片，顶面就站在 y=0 上 */}
      <mesh geometry={rbox(rw - 0.02, 0.085, rd - 0.02, 0.02)} position={[0, -0.0425, 0]} receiveShadow>
        <meshStandardMaterial color={resolvedFloorColor} roughness={0.8} />
      </mesh>
      {/* 独立顶面保证 UV 的 x/z 米制比例，纹理不随圆角盒 UV 变形或绕到薄侧边。
          高出底板 1mm 防止共面闪烁；不改变地板厚度和原有摆放/碰撞基准。 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} receiveShadow>
        <planeGeometry args={[rw - 0.02, rd - 0.02]} />
        <meshStandardMaterial
          color={resolvedFloorColor}
          map={floorMap}
          roughness={floorPhotos ? 1 : floorRough}
          bumpMap={floorDetails?.bumpMap ?? null}
          bumpScale={floorKind === 'wood' ? 0.0015 : 0.001}
          normalMap={floorPhotos?.normalMap ?? null}
          normalScale={floorPhotos ? PHOTO_NORMAL_SCALE : undefined}
          roughnessMap={floorPhotos?.roughnessMap ?? floorDetails?.roughnessMap ?? null}
        />
      </mesh>

      {/* 墙、门窗、挂画在同一层里，压扁时比例才不会散 */}
      <group ref={shell}>
        {SIDES.filter((side) => !skip(side)).map((side) => (
          <group
            key={side}
            ref={(el) => {
              groups.current[side] = el;
            }}
          >
            {walls
              .filter((w) => w.side === side)
              .map((w, i) => {
                const cap = capOf(w, room.height);
                const skirting = skirtingOf(w);
                const along = isXPane(w.side) ? w.size[0] : w.size[2];
                const wallMaps = wallPhoto
                  ? photoSurfaceMaps(
                      wallPhoto,
                      along / photoTextureUnit(wallPhoto.assetId),
                      w.size[1] / photoTextureUnit(wallPhoto.assetId),
                      -((isXPane(w.side) ? rect.minX : rect.minZ)) / photoTextureUnit(wallPhoto.assetId),
                      -(w.center[1] - w.size[1] / 2) / photoTextureUnit(wallPhoto.assetId),
                    )
                  : null;
                const wallKind = wallFinish?.texture ?? 'plaster';
                return (
                  <group key={i}>
                    <Pane
                      args={w.size}
                      position={w.center}
                      color={resolvedWallColor}
                      r={0.022}
                      rough={wallPhoto ? 1 : wallFinish?.rough ?? 0.96}
                      wallTex={wallMaps?.map ?? (wallFinish ? wallSurfaceTexture(wallKind, along, w.size[1]) : undefined)}
                      wallBump={wallMaps ? undefined : wallFinish ? wallSurfaceBump(wallKind, along, w.size[1]) : undefined}
                      wallNormal={wallMaps?.normalMap}
                      wallRoughness={wallMaps?.roughnessMap}
                    />
                    {cap && <Pane args={cap.size} position={cap.center} color={shade(preset.palette.wall, 0.85)} r={0.004} rough={0.94} cast={false} />}
                    {/* 放在墙段组而非门窗组内，始终继承墙体的缩放、隐藏和 suppress。 */}
                    {skirting && <Pane args={skirting.size} position={skirting.center} color={trim} r={0.003} rough={0.78} cast={false} />}
                  </group>
                );
              })}

            {/* 门窗和挂画跟着这面墙一起走：墙压成矮沿时整组收掉，不然半空会悬着一条窗框 */}            <group
              ref={(el) => {
                dressings.current[side] = el;
              }}
            >
              {doors
                .filter((o) => o.wall === side)
                .map((o, i) => (
                  <group key={`d${i}`} position={centerOf(o, o.width / 2)} rotation={[0, WALL_ANGLE[o.wall], 0]}>
                    <Door width={o.width} height={o.height} trim={trim} darkWood={darkWood} metal={preset.palette.metal} openArch={!!archWalls?.has(o.wall)} />
                  </group>
                ))}

              {frames
                .filter((f) => f.opening.wall === side)
                .map((f, i) => {
                  const xPane = isXPane(f.opening.wall);
                  // f.size 就是洞口：沿墙方向在 xPane 时是 x，否则是 z
                  const span = xPane ? f.size[0] : f.size[2];
                  const spanH = f.size[1];
                  const bar = 0.05;
                  const [nx, nz] = NORMALS[f.opening.wall];
                  // 屋里那一面的墙皮位置，框、窗台、帘子都从这里往外探
                  const face = WALL_THICKNESS / 2;
                  const p = (along: number, y: number, deep: number): Vec3 => [
                    f.center[0] + (xPane ? along : 0) - nx * deep,
                    y,
                    f.center[2] + (xPane ? 0 : along) - nz * deep,
                  ];
                  const mid = f.center[1];
                  const sill = f.opening.sill;
                  const panelTop = mid + spanH / 2 + 0.19;
                  // 贴着台面的矮窗（厨房）：帘子垂到窗台为止，再往下就扎进橱柜了
                  const onCounter = sill >= 0.85 && sill <= 1.25;
                  let panelBottom = onCounter ? sill : sill - 0.23;
                  // 其余的窗：窗下摆着家具时帘摆抬到家具顶上，两片共用一条底线，否则同一扇窗两侧长短不一
                  if (!onCounter) {
                    for (const s of [-1, 1]) {
                      const along = s * (span / 2 + 0.18);
                      const cx = f.center[0] + (xPane ? along : 0) - nx * (face + 0.15);
                      const cz = f.center[2] + (xPane ? 0 : along) - nz * (face + 0.15);
                      const rect: Rect = xPane
                        ? { minX: cx - 0.18, maxX: cx + 0.18, minZ: cz - 0.05, maxZ: cz + 0.05 }
                        : { minX: cx - 0.05, maxX: cx + 0.05, minZ: cz - 0.18, maxZ: cz + 0.18 };
                      for (const b of blockers) {
                        if (rectsOverlap(rect, b)) panelBottom = Math.max(panelBottom, b.top + 0.03);
                      }
                    }
                    panelBottom = Math.min(panelBottom, panelTop - 0.3);
                  }
                  const panelH = panelTop - panelBottom;
                  return (
                    <group key={`w${i}`}>
                      {/* 玻璃自己发一点天光：窗外亮着才像窗，不然墙上就是挖了个黑洞 */}
                      <mesh geometry={rbox(...paneSize(span - 0.02, spanH - 0.02, 0.02, xPane), 0.004)} position={p(0, mid, 0)}>
                        <meshStandardMaterial
                          color={preset.mood.sky}
                          emissive={preset.mood.sky}
                          emissiveIntensity={0.9}
                          transparent
                          opacity={0.62}
                          roughness={0.18}
                          side={THREE.DoubleSide}
                          depthWrite={false}
                        />
                      </mesh>
                      {[
                        paneSize(span + 0.1, bar, 0.045, xPane),
                        paneSize(span + 0.1, bar, 0.045, xPane),
                      ].map((args, k) => (
                        <Pane
                          key={`h${k}`}
                          args={args}
                          position={p(0, mid + (k ? 1 : -1) * (spanH / 2), face)}
                          color={darkWood}
                          r={0.01}
                          rough={0.7}
                          grain
                          cast={false}
                        />
                      ))}
                      {[
                        paneSize(bar, spanH + 0.1, 0.045, xPane),
                        paneSize(bar, spanH + 0.1, 0.045, xPane),
                      ].map((args, k) => (
                        <Pane
                          key={`v${k}`}
                          args={args}
                          position={p((k ? 1 : -1) * (span / 2), mid, face)}
                          color={darkWood}
                          r={0.01}
                          rough={0.7}
                          grain
                          cast={false}
                        />
                      ))}
                      {/* 十字窗棂：低多边形里让窗 recognizable 的就靠这两条 */}
                      <Pane args={paneSize(0.04, spanH, 0.03, xPane)} position={p(0, mid, face)} color={darkWood} r={0.008} rough={0.7} grain cast={false} />
                      <Pane args={paneSize(span, 0.04, 0.03, xPane)} position={p(0, mid, face)} color={darkWood} r={0.008} rough={0.7} grain cast={false} />
                      {/* 窗台：一条探进屋内的木板，窗下面不会糊成一片 */}
                      <Pane
                        args={paneSize(span + 0.2, 0.045, 0.2, xPane)}
                        position={p(0, mid - spanH / 2 - 0.05, face + 0.06)}
                        color={darkWood}
                        r={0.012}
                        rough={0.66}
                        grain
                      />
                      <group
                        ref={(el) => {
                          curtainGroups.current[`${side}:${i}:rod`] = el;
                        }}
                        position={p(0, mid + spanH / 2 + 0.23, face + 0.13)}
                        rotation={[0, WALL_ANGLE[f.opening.wall], 0]}
                      >
                        <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                          <cylinderGeometry args={[0.013, 0.013, span + 0.78, 18]} />
                          <meshStandardMaterial color={darkWood} map={woodGrain(0.35)} roughness={0.48} metalness={0.28} />
                        </mesh>
                        {[-1, 1].map((end) => (
                          <mesh key={end} position={[end * (span + 0.82) / 2, 0, 0]} castShadow>
                            <sphereGeometry args={[0.026, 16, 12]} />
                            <meshStandardMaterial color={darkWood} roughness={0.42} metalness={0.32} />
                          </mesh>
                        ))}
                        {Array.from({ length: 8 }, (_, ring) => (
                          <mesh key={ring} position={[-span / 2 - 0.25 + (ring / 7) * (span + 0.5), 0, 0]} rotation={[0, Math.PI / 2, 0]} castShadow>
                            <torusGeometry args={[0.022, 0.0035, 6, 16]} />
                            <meshStandardMaterial color={preset.palette.metal} metalness={0.7} roughness={0.3} />
                          </mesh>
                        ))}
                      </group>
                      <group
                        ref={(el) => {
                          curtainGroups.current[`${side}:${i}:panels`] = el;
                        }}
                        position={p(0, (panelTop + panelBottom) / 2, face + 0.15)}
                        rotation={[0, WALL_ANGLE[f.opening.wall], 0]}
                      >
                        {[-1, 1].map((s) => (
                          <group key={s} position={[s * (span / 2 + 0.18), 0, 0]}>
                            <PleatedCurtain width={0.36} height={panelH} color={curtain} />
                          </group>
                        ))}
                      </group>
                    </group>
                  );
                })}

                {art
                  .filter((a) => a.side === side)
                  .map((a) => {
                    const artIndex = art.indexOf(a);
                    const xPane = isXPane(a.side);
                    const [nx, nz] = NORMALS[a.side];
                    const c = onWall(a.side, a.along);
                    const aw = Math.min(0.82, a.len * 0.42);
                    const ah = aw;
                    const y = room.height * 0.74;
                    const p = (deep: number): Vec3 => [c[0] - nx * deep, y, c[2] - nz * deep];
                    const artColor = { north: preset.palette.accent, west: preset.palette.green, south: preset.palette.fabric, east: preset.palette.stone }[a.side];
                    return (
                      <group key={`a${artIndex}`}>
                        <Pane
                          args={paneSize(aw + 0.09, ah + 0.09, 0.035, xPane)}
                          position={p(WALL_THICKNESS / 2 + 0.018)}
                          color={darkWood}
                          r={0.012}
                          rough={0.7}
                          grain
                          cast={false}
                        />
                        <Pane
                          args={paneSize(aw + 0.05, ah + 0.05, 0.015, xPane)}
                          position={p(WALL_THICKNESS / 2 + 0.042)}
                          color={preset.palette.fabricAlt}
                          r={0.006}
                          rough={0.95}
                          cast={false}
                        />
                        <ArtPrint
                          url={ARTWORKS[artIndex % ARTWORKS.length]}
                          width={aw}
                          height={ah}
                          position={p(WALL_THICKNESS / 2 + 0.052)}
                          rotation={[0, Math.atan2(-nx, -nz), 0]}
                          fallbackColor={preset.palette.fabricAlt}
                          accentColor={artColor}
                        />
                      </group>
                    );
                  })}
            </group>
          </group>
        ))}
      </group>

      <group
        ref={(el) => {
          ceiling.current = el;
          if (el) el.traverse((node) => {
            if (node instanceof THREE.Mesh) node.raycast = () => {};
          });
        }}
        visible={false}
      >
        <mesh position={[0, room.height + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[rw - 0.03, rd - 0.03]} />
          <meshStandardMaterial color={typeof resolvedWallColor === 'string' ? shade(resolvedWallColor, 0.985) : resolvedWallColor} roughness={0.96} side={THREE.DoubleSide} />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            <Pane args={[rw, 0.045, 0.035]} position={[0, room.height - 0.026, side * (rd / 2 - 0.018)]} color={trim} r={0.006} rough={0.78} grain cast={false} />
            <Pane args={[0.035, 0.045, rd]} position={[side * (rw / 2 - 0.018), room.height - 0.026, 0]} color={trim} r={0.006} rough={0.78} grain cast={false} />
          </group>
        ))}
        {/* 简洁吸顶主灯：漫游抬头能看到真实室内灯具，零额外实时光源开销 */}
        <group position={[0, room.height - 0.028, 0]}>
          <mesh>
            <cylinderGeometry args={[Math.min(0.28, Math.min(rw, rd) * 0.12), Math.min(0.28, Math.min(rw, rd) * 0.12), 0.048, 28]} />
            <meshStandardMaterial color={trim} roughness={0.62} metalness={0.12} />
          </mesh>
          <mesh position={[0, -0.022, 0]}>
            <cylinderGeometry args={[Math.min(0.24, Math.min(rw, rd) * 0.105), Math.min(0.24, Math.min(rw, rd) * 0.105), 0.014, 28]} />
            <meshStandardMaterial color="#fff8eb" emissive="#ffeed2" emissiveIntensity={0.95} roughness={0.3} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
