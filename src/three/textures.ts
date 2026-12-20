import { useCallback, useEffect, useSyncExternalStore } from 'react';
import * as THREE from 'three';

/**
 * 程序化贴图：不依赖任何外部资产，画到离屏 canvas 上当 map 用。
 * 底图接近纯白，颜色由材质的 color 决定，所以切风格预设时贴图不用重画。
 */

type Base = 'wood' | 'tile' | 'plaster' | 'concrete';
type TextureKind = Base | 'grain' | 'weave';
type Channel = 'color' | 'bump' | 'roughness';
const cache = new Map<string, THREE.Texture>();

// 每个种子只影响自己的板材，刷新、房间绘制顺序和切换风格都不会改变纹理。
function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const gray = (value: number) => `rgb(${value},${value},${value})`;

/** 家具木饰面：颜色通道画木纹；粗糙度通道用同一布局画缎面抛痕（顺纹略亮、木节略钝）。 */
function grainCanvas(channel: Channel) {
  const random = seededRandom(7319);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = channel === 'roughness' ? gray(233) : '#ffffff';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 88; i++) {
    const y = random() * 512;
    ctx.strokeStyle =
      channel === 'roughness'
        ? `rgba(120,120,120,${0.14 + random() * 0.16})`
        : `rgba(78,47,27,${0.035 + random() * 0.055})`;
    ctx.lineWidth = 0.6 + random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.025 + i) * (1.2 + random() * 1.3));
    ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    const x = random() * 512;
    const y = random() * 512;
    ctx.strokeStyle = channel === 'roughness' ? 'rgba(255,255,255,0.4)' : 'rgba(75,43,23,0.06)';
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + random() * 9, 1 + random() * 2.5, 0.1, 0, Math.PI * 2);
    ctx.stroke();
  }
  return c;
}

/** 3.6 × 1.44 米的无缝单元：8 排 18cm 宽长板，端缝错开；三通道使用同一布局。 */
function plankCanvas(channel: Channel) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const rowHeight = 64;
  const offsets = [0, 0.53, 0.18, 0.77, 0.35, 0.91, 0.58, 0.24];
  for (let row = 0; row < offsets.length; row++) {
    const layout = seededRandom(917 + row * 61);
    const split = 512 + (layout() - 0.5) * 100;
    let start = offsets[row] * 512;
    for (let board = 0; board < 2; board++) {
      const length = board === 0 ? split : c.width - split;
      // 跨越左右边缘的板材重复绘制同一份细纹，不在画布边缘额外加一道接缝。
      for (const shift of [-c.width, 0, c.width]) {
        const x = start + shift;
        if (x >= c.width || x + length <= 0) continue;
        const y = row * rowHeight;
        const random = seededRandom(1729 + row * 101 + board * 937);
        const tone = random();
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, length, rowHeight);
        ctx.clip();
        ctx.fillStyle = gray(channel === 'color' ? 244 + Math.floor(tone * 10) : channel === 'bump' ? 178 : 208 + Math.floor(tone * 12));
        ctx.fillRect(x, y, length, rowHeight);
        // 细长、轻微起伏的纤维；灰度底图保留 preset.floor 的着色空间。
        for (let line = 0; line < 48; line++) {
          const gy = y + 2 + random() * (rowHeight - 4);
          const phase = random() * Math.PI * 2;
          const amplitude = 0.4 + random() * 1.6;
          const alpha = 0.025 + random() * 0.045;
          ctx.strokeStyle = `rgba(70,65,56,${channel === 'color' ? alpha : alpha * 0.75})`;
          ctx.lineWidth = 0.35 + random() * 0.65;
          ctx.beginPath();
          for (let step = 0; step <= 24; step++) {
            const t = step / 24;
            const py = gy + Math.sin(t * Math.PI * 2 + phase) * amplitude + Math.sin(t * Math.PI * 4 + phase) * 0.3;
            if (step === 0) ctx.moveTo(x, py);
            else ctx.lineTo(x + t * length, py);
          }
          ctx.stroke();
        }
        // 很浅的倒角和板缝；凹凸图只表达微小高差，不把板材色差当成高度。
        ctx.strokeStyle = channel === 'color' ? 'rgba(65,57,44,0.22)' : channel === 'bump' ? '#737373' : '#eeeeee';
        ctx.lineWidth = 0.9;
        ctx.strokeRect(x, y, length, rowHeight);
        ctx.strokeStyle = channel === 'color' ? 'rgba(255,255,255,0.45)' : channel === 'bump' ? '#b9b9b9' : '#cccccc';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x + 1, y + rowHeight - 1);
        ctx.lineTo(x + 1, y + 1);
        ctx.lineTo(x + length - 1, y + 1);
        ctx.stroke();
        ctx.restore();
      }
      start += length;
    }
  }
  return c;
}

/** 布纹：近白底图保留 preset 着色空间；十字织纹加少量纱结，凹凸/粗糙度通道用同一布局。 */
function weaveCanvas(channel: Channel) {
  const random = seededRandom(51413);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = channel === 'roughness' ? gray(242) : '#ffffff';
  ctx.fillRect(0, 0, 256, 256);
  const step = 4;
  for (let i = 0; i < 256; i += step) {
    ctx.strokeStyle = channel === 'roughness' ? 'rgba(140,140,140,0.18)' : 'rgba(118,110,98,0.11)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(0, i + step / 2);
    ctx.lineTo(256, i + step / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + step / 2, 0);
    ctx.lineTo(i + step / 2, 256);
    ctx.stroke();
  }
  for (let i = 0; i < 700; i++) {
    const x = random() * 256;
    const y = random() * 256;
    ctx.fillStyle =
      channel === 'roughness'
        ? `rgba(255,255,255,${0.2 + random() * 0.2})`
        : `rgba(92,86,76,${0.03 + random() * 0.05})`;
    ctx.fillRect(x, y, step, step * 0.6);
  }
  return c;
}

/** 乳胶漆：低频抹痕云斑 + 细颗粒，近白底图交给 preset.color 上色；凹凸通道刻意压得很平。 */
function plasterCanvas(channel: Channel) {
  const random = seededRandom(8127);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = gray(channel === 'bump' ? 128 : 250);
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 26; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const r = 34 + random() * 62;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const alpha = channel === 'bump' ? 0.045 + random() * 0.04 : 0.02 + random() * 0.025;
    g.addColorStop(0, `rgba(118,112,102,${alpha})`);
    g.addColorStop(1, 'rgba(118,112,102,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 收光抹痕：几条大半径浅弧，方向随机，批墙的痕迹就到这个强度为止
  for (let i = 0; i < 9; i++) {
    const y = random() * 256;
    ctx.strokeStyle = `rgba(108,104,96,${channel === 'bump' ? 0.05 : 0.016})`;
    ctx.lineWidth = 10 + random() * 16;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(128, y + (random() - 0.5) * 46, 256, y + (random() - 0.5) * 30);
    ctx.stroke();
  }
  for (let i = 0; i < 4200; i++) {
    const x = random() * 256;
    const y = random() * 256;
    ctx.fillStyle = `rgba(96,92,84,${channel === 'bump' ? 0.05 + random() * 0.04 : 0.02 + random() * 0.02})`;
    ctx.fillRect(x, y, 0.6, 0.6);
  }
  return c;
}

/** 清水混凝土：大块水渍云斑 + 细麻面 + 蝉缝/明缝；凹凸通道把缝压成浅沟。 */
function concreteCanvas(channel: Channel) {
  const random = seededRandom(6307);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = gray(channel === 'bump' ? 138 : 240);
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 34; i++) {
    const x = random() * 256;
    const y = random() * 256;
    const r = 26 + random() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const alpha = channel === 'bump' ? 0.05 + random() * 0.05 : 0.03 + random() * 0.03;
    g.addColorStop(0, `rgba(104,102,96,${alpha})`);
    g.addColorStop(1, 'rgba(104,102,96,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 模板拼缝把单元分成 2×2 块 1.2m 板面：缝要直，高差很浅
  ctx.strokeStyle = channel === 'bump' ? '#5f5f5f' : 'rgba(70,70,66,0.14)';
  ctx.lineWidth = channel === 'bump' ? 2.2 : 1.1;
  for (let i = 0; i <= 256; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  // 锥形拉孔眼：每块板面四角附近一枚，颜色通道几乎不可见
  for (const [dx, dy] of [[26, 26], [102, 26], [26, 102], [102, 102]]) {
    for (let k = 0; k < 4; k++) {
      const random = seededRandom(3312 + k * 77 + dx * 13 + dy * 7);
      const x = k % 2 ? 128 + dx : dx;
      const y = k < 2 ? dy : 128 + dy;
      ctx.fillStyle = channel === 'bump' ? 'rgba(70,70,70,0.5)' : 'rgba(88,86,82,0.12)';
      ctx.beginPath();
      ctx.arc(x + (random() - 0.5) * 3, y + (random() - 0.5) * 3, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (let i = 0; i < 5200; i++) {
    const x = random() * 256;
    const y = random() * 256;
    ctx.fillStyle = `rgba(88,86,80,${channel === 'bump' ? 0.06 + random() * 0.05 : 0.02 + random() * 0.025})`;
    ctx.fillRect(x, y, 0.5, 0.5);
  }
  return c;
}

function tileCanvas(channel: Channel) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const random = seededRandom(431);
  for (let x = 0; x < 256; x += 64) {
    for (let y = 0; y < 256; y += 64) {
      const tone = random();
      ctx.fillStyle = gray(channel === 'color' ? 248 + Math.floor(tone * 7) : channel === 'bump' ? 180 : 214 + Math.floor(tone * 8));
      ctx.fillRect(x, y, 64, 64);
    }
  }
  // 低对比度的程序化表面颗粒；保留浅色石砖，不依赖实拍素材。
  for (let i = 0; i < 6000; i++) {
    const x = random() * 256;
    const y = random() * 256;
    ctx.fillStyle = `rgba(70,70,70,${0.015 + random() * 0.025})`;
    ctx.fillRect(x, y, 0.5, 0.5);
  }
  ctx.strokeStyle = channel === 'color' ? 'rgba(45,45,42,0.17)' : channel === 'bump' ? '#7c7c7c' : '#eeeeee';
  ctx.lineWidth = 0.6;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  return c;
}

/** 仅在请求贴图时绘制画布；clone 共享 Source，不为每间房重画。 */
function base(kind: TextureKind, channel: Channel) {
  const key = `base|${kind}|${channel}`;
  let tex = cache.get(key);
  if (!tex) {
    const canvas =
      kind === 'grain'
        ? grainCanvas(channel)
        : kind === 'weave'
          ? weaveCanvas(channel)
          : kind === 'wood'
            ? plankCanvas(channel)
            : kind === 'plaster'
              ? plasterCanvas(channel)
              : kind === 'concrete'
                ? concreteCanvas(channel)
                : tileCanvas(channel);
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = channel === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    cache.set(key, t);
    tex = t;
  }
  return tex;
}

function tiled(kind: TextureKind, rx: number, ry: number, channel: Channel = 'color') {
  const key = `${kind}|${channel}|${rx}|${ry}`;
  let tex = cache.get(key);
  if (!tex) {
    const t = base(kind, channel).clone();
    t.repeat.set(rx, ry);
    cache.set(key, t);
    tex = t;
  }
  return tex;
}

function floorRepeat(kind: Base, w: number, d: number): [number, number] {
  // 木地板单元 3.6 × 1.44m；砖与混凝土单元 2.4m（砖 4×4 块 0.6m，混凝土 2×2 块 1.2m 板面）；腻子面 1.8m。不可取整拉伸。
  return kind === 'wood' ? [w / 3.6, d / 1.44] : kind === 'plaster' ? [w / 1.8, d / 1.8] : [w / 2.4, d / 2.4];
}

/** 地面入口保持不变，非整数 repeat 让小房间和大房间使用同样的米制板宽。 */
export function floorTexture(kind: Base, w: number, d: number) {
  return tiled(kind, ...floorRepeat(kind, w, d));
}

/** 与地面颜色图严格对齐的线性数据贴图；全部为程序生成，并非实拍贴图。 */
export function floorDetailMaps(kind: Base, w: number, d: number) {
  const [rx, ry] = floorRepeat(kind, w, d);
  return {
    bumpMap: tiled(kind, rx, ry, 'bump'),
    roughnessMap: tiled(kind, rx, ry, 'roughness'),
  };
}

/**
 * 墙面选材（surfacePresets）的近白底图：repeat 按墙段的米制尺寸算并取整到 0.1，
 * 让长短不一的墙段共享同一份 clone，缓存不至于按段爆炸。
 */
export function wallSurfaceTexture(kind: Base, along: number, height: number) {
  const unit = kind === 'wood' ? 3.6 : kind === 'plaster' ? 1.2 : 2.4;
  const rx = Math.round((along / unit) * 10) / 10;
  const ry = Math.round((height / (kind === 'wood' ? 1.44 : unit)) * 10) / 10;
  return tiled(kind, Math.max(0.1, rx), Math.max(0.1, ry));
}

/** 墙面只带凹凸不带粗糙度图：墙面上粗糙度变化肉眼几乎读不出来，省一份 clone。 */
export function wallSurfaceBump(kind: Base, along: number, height: number) {
  const unit = kind === 'wood' ? 3.6 : kind === 'plaster' ? 1.2 : 2.4;
  const rx = Math.round((along / unit) * 10) / 10;
  const ry = Math.round((height / (kind === 'wood' ? 1.44 : unit)) * 10) / 10;
  return tiled(kind, Math.max(0.1, rx), Math.max(0.1, ry), 'bump');
}

/** 家具与木压顶继续使用独立细纹，不能复用长条地板图。 */
export function woodGrain(size = 0.35) {
  const n = Math.max(1, Math.round(1 / size));
  return tiled('grain', n, n);
}

/** 布艺近白颜色图与同布局的线性凹凸图：程序布艺靠它贴近真实模型的织纹。 */
export function fabricWeave() {
  return tiled('weave', 9, 9);
}

export function fabricWeaveBump() {
  return tiled('weave', 9, 9, 'bump');
}

/** 木饰面的缎面粗糙度图：与 woodGrain 同布局同 repeat，条纹顺纹略亮。 */
export function woodGrainRough(size = 0.35) {
  const n = Math.max(1, Math.round(1 / size));
  return tiled('grain', n, n, 'roughness');
}

/** 布艺粗糙度图：与 fabricWeave 同布局，纱线处略亮（更糙）、绒毛结更钝。 */
export function fabricWeaveRough() {
  return tiled('weave', 9, 9, 'roughness');
}

export interface PhotoSurface {
  assetId: string;
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  averageColor: THREE.Color;
}

type PhotoChannel = 'diffuse' | 'nor_gl' | 'rough';
const photoLoader = new THREE.TextureLoader();
const photoChannels = new Map<string, THREE.Texture>();
const photoLoads = new Map<string, Promise<PhotoSurface>>();
const photoSnapshots = new Map<string, PhotoSurface | null>();
const photoListeners = new Map<string, Set<() => void>>();
const photoClones = new Map<string, THREE.Texture>();

export const PHOTO_NORMAL_SCALE = new THREE.Vector2(0.6, 0.6);

// Poly Haven info.dimensions 使用毫米；这些是扫描资产的真实覆盖尺寸，不是画布像素尺寸。
const PHOTO_UNITS: Record<string, number> = {
  beige_wall_001: 3,
  plastered_wall_02: 2.23,
  concrete_wall_005: 1.15,
  wood_floor: 1.7,
  terrazzo_tiles: 2,
  white_oak_veneer: 0.5,
  black_walnut_veneer_01: 1,
  ash_veneer: 1,
  wool_boucle: 0.315,
  knitted_fleece: 0.266,
  fabric_leather_01: 0.4,
  metal_plate: 0.5,
};

const FURNITURE_PHOTO_ASSETS = new Set([
  'white_oak_veneer',
  'black_walnut_veneer_01',
  'ash_veneer',
  'wool_boucle',
  'knitted_fleece',
  'fabric_leather_01',
  'metal_plate',
]);

export const photoTextureUnit = (assetId: string) => PHOTO_UNITS[assetId] ?? 1;

function publishPhoto(assetId: string, surface: PhotoSurface | null) {
  photoSnapshots.set(assetId, surface);
  for (const listener of photoListeners.get(assetId) ?? []) listener();
}

function loadPhotoChannel(assetId: string, channel: PhotoChannel) {
  const key = `${assetId}|${channel}`;
  const cached = photoChannels.get(key);
  if (cached) return Promise.resolve(cached);
  return photoLoader.loadAsync(`/textures/polyhaven/${assetId}/${assetId}_${channel}_1k.jpg`).then((texture) => {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = channel === 'diffuse' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = FURNITURE_PHOTO_ASSETS.has(assetId) ? 1 : 2;
    texture.name = key;
    texture.needsUpdate = true;
    photoChannels.set(key, texture);
    return texture;
  });
}

function diffuseAverage(texture: THREE.Texture) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const context = canvas.getContext('2d')!;
  context.drawImage(texture.image as CanvasImageSource, 0, 0, 16, 16);
  const pixels = context.getImageData(0, 0, 16, 16).data;
  const average = new THREE.Color(0, 0, 0);
  const sample = new THREE.Color();
  for (let i = 0; i < pixels.length; i += 4) {
    sample.setRGB(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255, THREE.SRGBColorSpace);
    average.r += sample.r;
    average.g += sample.g;
    average.b += sample.b;
  }
  return average.multiplyScalar(1 / (pixels.length / 4));
}

export function loadPhotoSurface(assetId: string) {
  const existing = photoLoads.get(assetId);
  if (existing) return existing;
  const load = Promise.all([
    loadPhotoChannel(assetId, 'diffuse'),
    loadPhotoChannel(assetId, 'nor_gl'),
    loadPhotoChannel(assetId, 'rough'),
  ]).then(([map, normalMap, roughnessMap]) => ({
    assetId,
    map,
    normalMap,
    roughnessMap,
    averageColor: diffuseAverage(map),
  }));
  photoLoads.set(assetId, load);
  load.then(
    (surface) => publishPhoto(assetId, surface),
    () => publishPhoto(assetId, null),
  );
  return load;
}

function subscribePhoto(assetId: string, listener: () => void) {
  let listeners = photoListeners.get(assetId);
  if (!listeners) {
    listeners = new Set();
    photoListeners.set(assetId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners!.delete(listener);
    if (!listeners!.size) photoListeners.delete(assetId);
  };
}

export function usePhotoSurface(assetId?: string) {
  const subscribe = useCallback((listener: () => void) => (assetId ? subscribePhoto(assetId, listener) : () => {}), [assetId]);
  const snapshot = useCallback(() => (assetId ? photoSnapshots.get(assetId) ?? null : null), [assetId]);
  const surface = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (assetId) void loadPhotoSurface(assetId).catch(() => {});
  }, [assetId]);
  return surface;
}

const quantized = (value: number) => Math.round(value * 100) / 100;

export function photoSurfaceMaps(
  surface: PhotoSurface,
  repeatX: number,
  repeatY: number,
  offsetX = 0,
  offsetY = 0,
  rotation = 0,
) {
  const values = [
    Math.max(0.01, quantized(repeatX)),
    Math.max(0.01, quantized(repeatY)),
    quantized(offsetX),
    quantized(offsetY),
    quantized(rotation),
  ];
  const maps = [surface.map, surface.normalMap, surface.roughnessMap].map((source, index) => {
    const key = `${surface.assetId}|${index}|${values.join('|')}`;
    let texture = photoClones.get(key);
    if (!texture) {
      texture = source.clone();
      texture.repeat.set(values[0], values[1]);
      texture.offset.set(values[2], values[3]);
      texture.rotation = values[4];
      texture.center.set(0.5, 0.5);
      photoClones.set(key, texture);
    }
    return texture;
  });
  return { map: maps[0], normalMap: maps[1], roughnessMap: maps[2] };
}

export function photoTint(surface: PhotoSurface, target: THREE.ColorRepresentation) {
  const color = new THREE.Color(target);
  const average = surface.averageColor;
  return new THREE.Color().setRGB(
    color.r / Math.max(average.r, 0.001),
    color.g / Math.max(average.g, 0.001),
    color.b / Math.max(average.b, 0.001),
    THREE.LinearSRGBColorSpace,
  );
}

const imageLoader = new THREE.TextureLoader();
const imageSnapshots = new Map<string, THREE.Texture | null>();
const imageLoads = new Map<string, Promise<THREE.Texture | null>>();
const imageListeners = new Map<string, Set<() => void>>();

function loadImageTexture(url: string) {
  const existing = imageLoads.get(url);
  if (existing) return existing;
  const load = imageLoader.loadAsync(url).then((texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.anisotropy = 4;
    texture.name = url;
    texture.needsUpdate = true;
    return texture;
  }).catch(() => null);
  imageLoads.set(url, load);
  load.then((texture) => {
    imageSnapshots.set(url, texture);
    for (const listener of imageListeners.get(url) ?? []) listener();
  });
  return load;
}

export function useImageTexture(url: string) {
  const subscribe = useCallback((listener: () => void) => {
    let listeners = imageListeners.get(url);
    if (!listeners) {
      listeners = new Set();
      imageListeners.set(url, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners!.delete(listener);
      if (!listeners!.size) imageListeners.delete(url);
    };
  }, [url]);
  const snapshot = useCallback(() => imageSnapshots.get(url) ?? null, [url]);
  const texture = useSyncExternalStore(subscribe, snapshot, () => null);
  useEffect(() => {
    void loadImageTexture(url);
  }, [url]);
  return texture;
}
