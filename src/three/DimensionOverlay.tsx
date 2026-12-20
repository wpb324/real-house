import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { getSpec } from '../data/furniture';
import { getSample } from '../data/roomSamples';
import { footprintOf, roomRect, wallDistancesOf } from '../lib/geometry';
import { useScene } from '../store/useScene';
import type { WallSide } from '../types';

/** 离墙小于这个值不画该向标注：贴墙是正常摆放，cm 取整带出的 5mm 级误差不能当成有缝 */
const FLUSH_HIDE = 0.055;
const LINE_Y = 0.055;
const CHIP_Y = 0.1;
const MAX_LINES = 4;

function drawChip(canvas: HTMLCanvasElement, text: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const px = 32;
  ctx.font = `600 ${px}px system-ui, sans-serif`;
  const w = Math.min(canvas.width - 8, ctx.measureText(text).width + px);
  ctx.fillStyle = 'rgba(15,23,42,0.85)';
  ctx.beginPath();
  ctx.roundRect((canvas.width - w) / 2, (canvas.height - px - 18) / 2, w, px + 18, 15);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
}

/** 平躺地面的文字芯片：同一张 canvas 随文本重绘，拖动时每帧只做一次小纹理上传 */
function TextChip({ text, position, width, side }: { text: string; position: [number, number, number]; width: number; side?: WallSide }) {
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    return c;
  }, []);
  const map = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [canvas]);
  useEffect(() => {
    drawChip(canvas, text);
    map.needsUpdate = true;
  }, [canvas, map, text]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={1000} userData={{ text, side }}>
      <planeGeometry args={[width, width / 4]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} />
    </mesh>
  );
}

/**
 * 家具尺寸与离墙距离标注（房间本地坐标，随房间移动/旋转自动跟随）：
 * 选中即显示占地宽×深与四向到墙的垂直距离，拖动中数值实时跟手。
 * 数值写在 userData.text、方向写在 userData.side，浏览器验收据此断言。
 */
export function DimensionOverlay({ moduleId }: { moduleId: string }) {
  const viewMode = useScene((s) => s.viewMode);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const selectedItemId = useScene((s) => s.selectedItemId);
  const item = useScene((s) => s.items.find((it) => it.id === s.selectedItemId && it.moduleId === moduleId));
  const module = useScene((s) => s.modules.find((m) => m.id === moduleId));
  if (viewMode === 'walk' || pendingSpecId || !module || !item || item.id !== selectedItemId) return null;
  return <DimensionContent moduleId={moduleId} key={item.id} />;
}

function DimensionContent({ moduleId }: { moduleId: string }) {
  const viewMode = useScene((s) => s.viewMode);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const selectedItemId = useScene((s) => s.selectedItemId);
  const item = useScene((s) => s.items.find((it) => it.id === s.selectedItemId && it.moduleId === moduleId));
  const module = useScene((s) => s.modules.find((m) => m.id === moduleId));

  const lineGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LINES * 6), 3));
    return g;
  }, []);
  useEffect(() => () => lineGeo.dispose(), [lineGeo]);

  if (viewMode === 'walk' || pendingSpecId || !module || !item || item.id !== selectedItemId) return null;
  const spec = getSpec(item.specId);
  const sample = module ? getSample(module.sampleId) : null;
  if (!spec || !sample) return null;

  const [fw, fd] = footprintOf(spec.size, item.rotationY);
  const rr = roomRect(sample);
  const rect = {
    minX: item.position[0] - fw / 2,
    maxX: item.position[0] + fw / 2,
    minZ: item.position[2] - fd / 2,
    maxZ: item.position[2] + fd / 2,
  };
  const dist = wallDistancesOf(sample, rect);
  const clampX = (x: number) => Math.min(Math.max(x, rr.minX + 0.3), rr.maxX - 0.3);
  const clampZ = (z: number) => Math.min(Math.max(z, rr.minZ + 0.2), rr.maxZ - 0.2);

  const lines: { side: WallSide; a: [number, number]; b: [number, number]; mid: [number, number]; text: string }[] = [];
  if (dist.north > FLUSH_HIDE) lines.push({ side: 'north', a: [item.position[0], rect.minZ], b: [item.position[0], rr.minZ], mid: [item.position[0], (rect.minZ + rr.minZ) / 2], text: dist.north.toFixed(2) });
  if (dist.south > FLUSH_HIDE) lines.push({ side: 'south', a: [item.position[0], rect.maxZ], b: [item.position[0], rr.maxZ], mid: [item.position[0], (rect.maxZ + rr.maxZ) / 2], text: dist.south.toFixed(2) });
  if (dist.west > FLUSH_HIDE) lines.push({ side: 'west', a: [rect.minX, item.position[2]], b: [rr.minX, item.position[2]], mid: [(rect.minX + rr.minX) / 2, item.position[2]], text: dist.west.toFixed(2) });
  if (dist.east > FLUSH_HIDE) lines.push({ side: 'east', a: [rect.maxX, item.position[2]], b: [rr.maxX, item.position[2]], mid: [(rect.maxX + rr.maxX) / 2, item.position[2]], text: dist.east.toFixed(2) });

  const attr = lineGeo.attributes.position as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  lines.forEach((l, i) => {
    arr.set([l.a[0], LINE_Y, l.a[1], l.b[0], LINE_Y, l.b[1]], i * 6);
  });
  attr.needsUpdate = true;
  lineGeo.setDrawRange(0, lines.length * 2);

  return (
    <group name={`dims-${moduleId}`}>
      <lineSegments geometry={lineGeo} raycast={() => null} renderOrder={999}>
        <lineBasicMaterial color="#475569" transparent opacity={0.9} depthWrite={false} />
      </lineSegments>
      <TextChip text={`${fw.toFixed(2)} × ${fd.toFixed(2)}`} position={[clampX(item.position[0]), CHIP_Y, clampZ(rect.maxZ + 0.26)]} width={0.62} />
      {lines.map((l) => (
        <TextChip key={l.side} text={l.text} position={[clampX(l.mid[0]), CHIP_Y, clampZ(l.mid[1])]} width={0.44} side={l.side} />
      ))}
    </group>
  );
}
