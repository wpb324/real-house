import * as THREE from 'three';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { prepareFurnitureModel } from '../src/lib/model';
import { roomSamples, getSample, samplesByType } from '../src/data/roomSamples';
import { houseTemplates } from '../src/data/houseTemplates';
import { furnitureSpecs, getSpec } from '../src/data/furniture';
import { getStyle, stylePresets } from '../src/data/styles';
import { materialById, materialsByRole, materialPresets } from '../src/data/materials';
import { surfaceById, surfacePresets, surfacesByKind } from '../src/data/surfacePresets';
import { alignSnapNear, boundsOf, buildFrames, buildWalls, clampToRect, clearanceWarn, doorSpans, DOOR_CLEAR_DEPTH, fitsAt, fitModule, footprintOf, gapArea, itemClearanceRects, localToWorld, moduleRect, MODULE_GRID, MODULE_MAGNET, overviewPose, PASSAGE_MIN, planHome, rectGap, rectsOverlap, roomClearance, roomRect, snap, snapToWall, wallDistancesOf, wallGap, wallSegs, walkPose, wallSnapNear, worldToLocal, ALIGN_SNAP_RANGE, WALL_FLUSH_EPS, WALL_SNAP_RANGE, WALL_THICKNESS, type Bounds, type ClearanceIssue, type ClearanceKind, type ClearanceRect, type Rect, type WallSeg } from '../src/lib/geometry';
import { assemble, generate, parseArea } from '../src/lib/generate';
import { createHandler } from '../functions/handler.ts';
import { conflictingModules, conflictingItems, itemFits, itemPlacementIssue, snapshotsEqual, useScene } from '../src/store/useScene';
import { decodeScene, encodeScene } from '../src/lib/share';
import { loadLocalPlans, setPlanStorageForTests } from '../src/lib/localPlans';
import type { MaterialRole, Opening, PlacedItem, PlacedModule, RoomSpec, RoomType, WallSide } from '../src/types';

const problems: string[] = [];

{
  const source = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: '#b89f79' });
  material.name = 'test-fabric';
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 1), material);
  mesh.position.set(3, 2, -5);
  source.add(mesh);
  const spec = { ...getSpec('sofa-3')!, size: [2, 1, 1] as [number, number, number], modelRotation: Math.PI / 2, modelMaterials: { 'test-fabric': 'fabric' as const } };
  const first = prepareFurnitureModel(source, spec);
  const second = prepareFurnitureModel(source, spec);
  const box = new THREE.Box3().setFromObject(first.object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (Math.abs(box.min.y) > 1e-6 || Math.abs(center.x) > 1e-6 || Math.abs(center.z) > 1e-6) problems.push('model: 必须落地并居中');
  if (size.toArray().some((n, axis) => n > spec.size[axis] + 1e-6)) problems.push('model: 不能超出摆放包络');
  if (Math.abs(size.x / size.z - 1 / 4) > 1e-6) problems.push('model: 旋转后必须等比缩放');
  const colorBefore = material.color.getHex();
  (first.materials[0].material as THREE.MeshStandardMaterial).color.set('#ff0000');
  if (material.color.getHex() !== colorBefore || (second.materials[0].material as THREE.MeshStandardMaterial).color.getHex() !== colorBefore) problems.push('model: 实例换色不得污染其他家具或源材质');
  if (first.materials[0].role !== 'fabric') problems.push('model: 材质角色映射失效');
  if (!mesh.position.equals(new THREE.Vector3(3, 2, -5))) problems.push('model: 不应修改缓存源模型');
  for (const instance of [first, second]) for (const entry of instance.materials) entry.material.dispose();
  material.dispose();
  mesh.geometry.dispose();

  // 外部烘焙低模（MAT_ 前缀）物理 PBR 校准：压掉床品塑料高光与木质泛白，不修改源材质
  const bakedSrc = new THREE.Group();
  const bakedMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0.5 });
  bakedMat.name = 'MAT_Bed_test_fabric';
  const bakedMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), bakedMat);
  bakedSrc.add(bakedMesh);
  const bakedSpec = { ...getSpec('bed-18')!, modelMaterials: { MAT_Bed_test_fabric: 'fabric' as const } };
  const bakedInst = prepareFurnitureModel(bakedSrc, bakedSpec);
  const calMat = bakedInst.materials[0].material as THREE.MeshStandardMaterial;
  if (calMat.roughness < 0.94 || calMat.metalness !== 0) problems.push('model: 外部烘焙织物未校准到哑光无金属');
  if (bakedMat.roughness !== 0.4 || bakedMat.metalness !== 0.5) problems.push('model: 校准不得污染源材质');
  calMat.dispose();
  bakedMat.dispose();
  bakedMesh.geometry.dispose();

  const assets = new Set<string>();
  for (const furniture of furnitureSpecs.filter((f) => f.model)) {
    const file = resolve('public', furniture.model!.slice(1));
    if (!existsSync(file)) { problems.push(`model: 缺少 ${furniture.model}`); continue; }
    const gltf = JSON.parse(readFileSync(file, 'utf8'));
    assets.add(file);
    for (const resource of [...(gltf.buffers ?? []), ...(gltf.images ?? [])]) {
      if (!resource.uri || resource.uri.startsWith('data:')) continue;
      const dependency = resolve(dirname(file), resource.uri);
      if (!existsSync(dependency)) problems.push(`model: 缺少依赖 ${dependency}`);
      else assets.add(dependency);
    }
    const names = new Set((gltf.materials ?? []).map((m: { name: string }) => m.name));
    for (const [name, role] of Object.entries(furniture.modelMaterials ?? {})) {
      if (!names.has(name) || !furniture.roles.includes(role)) problems.push(`model: ${furniture.id} 材质映射无效 ${name}`);
    }
  }
  const bytes = [...assets].reduce((total, file) => total + statSync(file).size, 0);
  if (bytes > 25 * 1024 * 1024) problems.push('model: 全屋家具素材超过 25 MiB');
  console.log(`  真实家具：${assets.size} 个本地资源，${(bytes / 1024 / 1024).toFixed(2)} MiB；等比归一、坐标与材质隔离通过`);
}

{
  const rect = roomRect(getSample('living-m')!);
  const spec = getSpec('tvStand')!;
  const points: [number, number][] = [
    [rect.minX, 0], [rect.maxX, 0], [0, rect.minZ], [0, rect.maxZ],
    [rect.minX, rect.minZ], [rect.maxX, rect.minZ],
    [rect.minX, rect.maxZ], [rect.maxX, rect.maxZ],
  ];
  for (const [x, z] of points) {
    const drop = snapToWall(rect, spec.size[0] / 2, spec.size[2] / 2, x, z);
    const [w, d] = footprintOf(spec.size, drop.rot);
    const [cx, cz] = clampToRect(rect, w / 2, d / 2, drop.x, drop.z);
    if (Math.abs(cx - drop.x) > 1e-6 || Math.abs(cz - drop.z) > 1e-6) problems.push('wall-snap: 旋转后家具不能越界');
    const gap = Math.min(Math.abs(drop.x - w / 2 - rect.minX), Math.abs(rect.maxX - drop.x - w / 2), Math.abs(drop.z - d / 2 - rect.minZ), Math.abs(rect.maxZ - drop.z - d / 2));
    if (gap > 1e-6) problems.push('wall-snap: 旋转后的背面应贴紧墙面');
  }
}

if (useScene.getState().targetArea !== null) problems.push('round2/area: 初始场景不应带有目标面积');

for (const s of roomSamples) {
  const rect = roomRect(s);
  for (const f of s.furniture) {
    const spec = getSpec(f.specId);
    if (!spec) {
      problems.push(`${s.id}: 找不到家具 ${f.specId}`);
      continue;
    }
    const [fw, fd] = footprintOf(spec.size, f.rotationY);
    const [x, z] = clampToRect(rect, fw / 2, fd / 2, f.position[0], f.position[1]);
    if (Math.abs(x - f.position[0]) > 0.02 || Math.abs(z - f.position[1]) > 0.02) {
      problems.push(
        `${s.id}/${f.specId} 出界：想放 (${f.position[0]}, ${f.position[1]})，房间只容得下 (${x.toFixed(2)}, ${z.toFixed(2)})`,
      );
    }
  }
  if (!s.openings.length) problems.push(`${s.id}: 没有门窗`);
  // 墙体块必须贴着房间外沿：洞口偏移是沿墙的 0 基坐标，忘了加起点就会把墙挪出房间
  for (const w of buildWalls(s)) {
    const [cx, , cz] = w.center;
    const [sx, , sz] = w.size;
    const pad = WALL_THICKNESS + 0.01;
    if (cx - sx / 2 < rect.minX - pad || cx + sx / 2 > rect.maxX + pad || cz - sz / 2 < rect.minZ - pad || cz + sz / 2 > rect.maxZ + pad) {
      problems.push(`${s.id}: ${w.side} 墙的块跑到房间外了（x ${(cx - sx / 2).toFixed(2)}..${(cx + sx / 2).toFixed(2)}）`);
    }
  }
  for (const f of buildFrames(s)) {
    const [cx, , cz] = f.center;
    const [sx, , sz] = f.size;
    const pad = WALL_THICKNESS + 0.01;
    if (cx - sx / 2 < rect.minX - pad || cx + sx / 2 > rect.maxX + pad || cz - sz / 2 < rect.minZ - pad || cz + sz / 2 > rect.maxZ + pad) {
      problems.push(`${s.id}: 窗跑到房间外了（x ${cx.toFixed(2)} z ${cz.toFixed(2)}）`);
    }
  }
  for (const o of s.openings) {
    const edge = o.wall === 'north' || o.wall === 'south' ? s.size[0] : s.size[1];
    if (o.offset < 0 || o.offset + o.width > edge + 0.001) {
      problems.push(`${s.id}: ${o.wall} 墙的洞口超出墙面 (${o.offset}+${o.width} > ${edge})`);
    }
  }
  if (!samplesByType(s.type).length) problems.push(`${s.id}: 类型 ${s.type} 没有登记`);
}

// —— 样例自带的家具别叠着、别堵门：一进来就满屏红框或门口挡死，用户会以为是自己的摆法有问题 ——
for (const s of roomSamples) {
  const items: PlacedItem[] = s.furniture.map((f, i) => ({
    id: `${s.id}-${i}`,
    moduleId: s.id,
    specId: f.specId,
    position: [f.position[0], 0, f.position[1]],
    rotationY: f.rotationY,
  }));
  const bad = conflictingItems(items);
  for (const it of items) {
    if (bad.has(it.id)) problems.push(`${s.id}: 「${getSpec(it.specId)?.name ?? it.specId}」压到别的家具了`);
  }
  for (const issue of roomClearance(s, itemClearanceRects(items, s.id))) {
    if (issue.kind !== 'door') continue;
    const it = items.find((entry) => entry.id === issue.id);
    const name = it ? getSpec(it.specId)?.name ?? it.specId : issue.id;
    problems.push(`${s.id}: 「${name}」堵住 ${issue.door?.side ?? ''} 门洞（剩余净宽 ${issue.width.toFixed(2)}m < ${PASSAGE_MIN}m）`);
  }
}
console.log(`  样例默认摆法：${roomSamples.length} 个房间全部无叠放、无堵门`);

// —— 松手判定 itemFits：家具拖到别人身上要被弹回，口径得和描边用的 conflictingItems 完全一致 ——
{
  const mk = (id: string, moduleId: string, specId: string, x: number, z: number, rotationY = 0): PlacedItem => ({
    id,
    moduleId,
    specId,
    position: [x, 0, z],
    rotationY,
  });
  const nameOf = (specId: string) => getSpec(specId)?.name ?? specId;
  for (const specId of ['bed-18', 'side-table', 'chair', 'dining-table', 'rug-large', 'sofa-3', 'coffee-table', 'armchair', 'desk']) {
    if (!getSpec(specId)) problems.push(`itemFits: 家具库里没有 ${specId}，下面的用例站不住`);
  }

  // 床头柜（库里没有床头柜，小圆几尺寸最接近）压到床：同房间、不是平板、不是桌+座位，必须拦
  const bedroom = [mk('bed', 'r1', 'bed-18', 0, 0), mk('night', 'r1', 'side-table', 0.4, 0.4)];
  if (itemFits(bedroom, 'night', 0.4, 0.4, 0)) problems.push('itemFits: 小圆几压到床上却放行了');
  if (conflictingItems(bedroom).size !== 2) problems.push('itemFits: 同一组摆放，描边没把床和小圆几都标红');
  // 挪到床侧面空处就该放行
  if (!itemFits(bedroom, 'night', 1.6, 1.5, 0)) problems.push('itemFits: 床旁边的空地却被拦住');

  // 餐椅推进桌下是正常摆法
  const dining = [mk('tbl', 'r1', 'dining-table', 0, 0), mk('chr', 'r1', 'chair', 0, 0.2)];
  if (!itemFits(dining, 'chr', 0, 0.2, 0)) problems.push('itemFits: 餐椅摆进餐桌下被拦住了');
  const study = [mk('dsk', 'r1', 'desk', 0, 0), mk('chr2', 'r1', 'chair', 0, 0.2)];
  if (!itemFits(study, 'chr2', 0, 0.2, 0)) problems.push('itemFits: 椅子摆进书桌下被拦住了');

  // T5：豁免只留给真能塞进桌下的座位。沙发、单椅压到茶几，照普通家具一样要弹回、要描边
  const loungeTable = [mk('ctbl', 'r3', 'coffee-table', 0, 0), mk('csofa', 'r3', 'sofa-3', 0.4, 0.4)];
  if (itemFits(loungeTable, 'csofa', 0.4, 0.4, 0)) problems.push('itemFits: 三人沙发压到茶几却放行了');
  if (conflictingItems(loungeTable).size !== 2) problems.push('itemFits: 沙发压茶几时描边没把两件都标红');
  if (!itemFits(loungeTable, 'csofa', 0, 1.5, 0)) problems.push('itemFits: 沙发挪开茶几之后的空地却被拦住');
  const armOnTable = [mk('ctbl2', 'r4', 'coffee-table', 0, 0), mk('arm', 'r4', 'armchair', 0.4, 0.4)];
  if (itemFits(armOnTable, 'arm', 0.4, 0.4, 0)) problems.push('itemFits: 单椅压到茶几却放行了');
  const sofaOnDesk = [mk('dsk2', 'r5', 'desk', 0, 0), mk('csofa2', 'r5', 'sofa-3', 0, 0.2)];
  if (itemFits(sofaOnDesk, 'csofa2', 0, 0.2, 0)) problems.push('itemFits: 沙发压到书桌却放行了（只有餐椅/书桌椅才该豁免）');

  // 地毯压在沙发上：贴墙的不参与，两个方向都不拦
  const lounge = [mk('sofa', 'r1', 'sofa-3', 0, 0), mk('rug', 'r1', 'rug-large', 0, 0)];
  if (!itemFits(lounge, 'rug', 0, 0, 0)) problems.push('itemFits: 地毯压沙发该放行却被拦');
  if (!itemFits(lounge, 'sofa', 0, 0, 0)) problems.push('itemFits: 沙发压地毯该放行却被拦');

  // 跨房间撞了不影响观感
  const twoRooms = [mk('a', 'r1', 'bed-18', 0, 0), mk('b', 'r2', 'bed-18', 0, 0)];
  if (!itemFits(twoRooms, 'b', 0, 0, 0)) problems.push('itemFits: 不同房间的家具互相拦了');

  // 出房间界外由调用方 clamp，这里不判；查不到的家具宁可放行也别把界面卡死
  if (!itemFits([mk('x', 'r1', 'sofa-3', 0, 0)], 'x', -40, -40, 0)) problems.push('itemFits: 拖出房间不该由它拦');
  if (!itemFits(twoRooms, '没有这件家具', 0, 0, 0)) problems.push('itemFits: 查不到 id 时该放行');

  // 拦截和描边必须是同一套判定：任何人再写第二份规则，这里就红
  let probed = 0;
  let disagree = 0;
  for (const s of roomSamples) {
    const items = s.furniture.map((f, i) => mk(`${s.id}-${i}`, s.id, f.specId, f.position[0], f.position[1], f.rotationY));
    for (const it of items) {
      for (const dx of [-0.8, -0.4, 0, 0.4, 0.8]) {
        for (const dz of [-0.8, -0.4, 0, 0.4, 0.8]) {
          for (const rot of [0, Math.PI / 2]) {
            const x = it.position[0] + dx;
            const z = it.position[2] + dz;
            const moved = items.map((o) => (o.id === it.id ? { ...o, position: [x, 0, z] as [number, number, number], rotationY: rot } : o));
            probed += 1;
            const marked = conflictingItems(moved).has(it.id);
            if (itemFits(items, it.id, x, z, rot) === marked) {
              disagree += 1;
              if (disagree <= 3)
                problems.push(
                  `itemFits: ${s.id} 的「${nameOf(it.specId)}」放到 (${x.toFixed(2)}, ${z.toFixed(2)}) 时，描边判定撞=${marked}、拦截判定放得下=${!marked}`,
                );
            }
          }
        }
      }
    }
  }
  if (probed < 500) problems.push(`itemFits: 一致性扫描只跑了 ${probed} 个点，样例家具是不是变少了`);
  console.log(`  松手判定：${probed} 个候选位置上 itemFits 与描边判定完全一致`);
}

// —— 走进房间的机位：人必须在屋里、视线要有距离，否则首帧就是贴脸一堵墙 ——
for (const s of roomSamples) {
  for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const mod: PlacedModule = { id: `w-${s.id}`, sampleId: s.id, x: 10, z: -6, rotationY: rot };
    const p = walkPose(mod, s);
    const rect = roomRect(s);
    const [ex, ez] = worldToLocal(mod, p.eye[0], p.eye[2]);
    const [vx, vz] = worldToLocal(mod, p.look[0], p.look[2]);
    const m = 0.3;
    if (ex < rect.minX + m || ex > rect.maxX - m || ez < rect.minZ + m || ez > rect.maxZ - m) {
      problems.push(`walkPose: ${s.id} 转 ${Math.round((rot * 180) / Math.PI)}° 时人贴墙或站墙外 (${ex.toFixed(2)}, ${ez.toFixed(2)})`);
    }
    if (vx < rect.minX - 0.01 || vx > rect.maxX + 0.01 || vz < rect.minZ - 0.01 || vz > rect.maxZ + 0.01) {
      problems.push(`walkPose: ${s.id} 转 ${Math.round((rot * 180) / Math.PI)}° 时看点跑出房间 (${vx.toFixed(2)}, ${vz.toFixed(2)})`);
    }
    const sight = Math.hypot(vx - ex, vz - ez);
    if (sight < 0.8) problems.push(`walkPose: ${s.id} 视距只有 ${sight.toFixed(2)}m`);
  }
}

for (const t of houseTemplates) {
  const mods: PlacedModule[] = t.modules.map((m, i) => ({ ...m, id: `${t.id}-${i}` }));
  for (let i = 0; i < mods.length; i += 1) {
    const a = getSample(mods[i].sampleId);
    if (!a) {
      problems.push(`${t.id}/${mods[i].sampleId}: 样例不存在`);
      continue;
    }
    for (let j = i + 1; j < mods.length; j += 1) {
      const b = getSample(mods[j].sampleId);
      if (!b) continue;
      if (rectsOverlap(moduleRect(mods[i], a), moduleRect(mods[j], b), 0.02)) {
        problems.push(`${t.id}: ${mods[i].sampleId} 与 ${mods[j].sampleId} 房间重叠`);
      }
    }
  }
}

const groups = new Set(roomSamples.map((s) => s.type));
console.log(`样例 ${roomSamples.length} 个，覆盖 ${groups.size} 种房间类型`);

// —— 串门：门洞通道得真的把两间连上，隔壁墙上也得补上同一个洞 ——
const touches = (a: { minX: number; maxX: number; minZ: number; maxZ: number }, b: typeof a) =>
  Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > -0.001 &&
  Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > -0.001;

/** 把门洞通道当边，返回走不到主群体的房间（有门就该整户连成一张图） */
const lonelyRooms = (plan: ReturnType<typeof planHome>, mods: PlacedModule[]) => {
  if (!plan.rooms.length) return [];
  const adj = plan.walk.map(() => new Set<number>());
  for (const p of plan.portals) {
    const hit = plan.walk.map((w, k) => (touches(w, p) ? k : -1)).filter((k) => k >= 0);
    for (const x of hit) for (const y of hit) if (x !== y) adj[x].add(y);
  }
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length) {
    const k = queue.pop() as number;
    for (const n of adj[k]) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return plan.rooms.filter((_, k) => !seen.has(k)).map((r) => mods.find((m) => m.id === r.id)?.sampleId ?? r.id);
};

for (const t of houseTemplates) {
  const mods: PlacedModule[] = t.modules.map((m, i) => ({ ...m, id: `${t.id}-${i}` }));
  const plan = planHome(mods, getSample);
  plan.portals.forEach((p, k) => {
    const hit = plan.walk.filter((w) => touches(w, p));
    if (hit.length < 2) problems.push(`${t.id}: 第 ${k + 1} 条门洞通道只接上 ${hit.length} 间，走过去会卡住`);
  });
  for (const [id, holes] of plan.holes) {
    const s = getSample(mods.find((m) => m.id === id)?.sampleId ?? '');
    if (!s) continue;
    for (const h of holes) {
      const len = h.wall === 'north' || h.wall === 'south' ? s.size[0] : s.size[1];
      if (h.offset < -0.001 || h.offset + h.width > len + 0.001) {
        problems.push(`${t.id}/${s.id}: 隔壁的门补到 ${h.wall} 墙上有出界（${h.offset.toFixed(2)}+${h.width.toFixed(2)} > ${len}）`);
      }
    }
  }
  // 每间都得有门：把门洞通道当边，整户应该连成一张连通的图
  const lonely = lonelyRooms(plan, mods);
  if (lonely.length) problems.push(`${t.id}: ${lonely.join('、')} 没有门，走不到别的房间`);
  // 默认的两居室至少得能从客厅走进餐厅：样板间最常走的那一步
  if (t.id === 'two-bed') {
    const keys = ['living-m', 'dining-4'].map((id) => mods.find((m) => m.sampleId === id)?.id);
    const boxes = keys.map((id) => plan.walk[plan.rooms.findIndex((r) => r.id === id)]);
    if (boxes.some((b) => !b)) problems.push('two-bed: 找不到客厅或餐厅');
    else if (!plan.portals.some((p) => touches(boxes[0], p) && touches(boxes[1], p))) {
      problems.push('two-bed: 客厅走不到餐厅，串门断了');
    }
  }
  console.log(`  ${t.id}: ${plan.portals.length} 条门洞通道`);
}

// —— 一句话生成 ——
// 在第一次 generate 之前留底，后面的紧凑户型不能靠改样例尺寸或挪默认家具达标。
const generationSamplesBefore = new Map(roomSamples.map((s) => [s.id, JSON.stringify([s.size, s.furniture])]));
const g1 = generate('我要一个 68 平的两居室，北欧一点', 'japandi');
if (!g1) problems.push('generate: 「68 平两居室」没生成任何东西');
else {
  if (g1.styleId !== 'nordic') problems.push(`generate: 北欧没识别出来，得到 ${g1.styleId}`);
  const mods = g1.modules.map((m, i) => ({ ...m, id: `g1-${i}` }));
  for (let i = 0; i < mods.length; i += 1) {
    for (let j = i + 1; j < mods.length; j += 1) {
      const a = getSample(mods[i].sampleId)!;
      const b = getSample(mods[j].sampleId)!;
      if (rectsOverlap(moduleRect(mods[i], a), moduleRect(mods[j], b), 0.02)) {
        problems.push(`generate: ${mods[i].sampleId} 和 ${mods[j].sampleId} 重叠`);
      }
    }
  }
  const gLonely = lonelyRooms(planHome(mods, getSample), mods);
  if (gLonely.length) problems.push(`generate: ${gLonely.join('、')} 没有门，走不到别的房间`);
  if (!g1.modules.some((m) => m.sampleId.startsWith('hall-'))) problems.push('generate: 整户应该带一条过道');
  console.log(`  「68 平两居室」→ ${g1.modules.length} 个房间 · ${g1.styleId}`);
}

const g2 = generate('奶油风的客厅', 'nordic');
if (!g2 || g2.modules.length !== 1 || g2.styleId !== 'cream') {
  problems.push(`generate: 「奶油风的客厅」应只出 1 个 cream 房间，得到 ${g2?.modules.length} / ${g2?.styleId}`);
}
if (generate('今天天气不错', 'nordic')) problems.push('generate: 无关句子不该生成方案');
console.log(`  「奶油风的客厅」→ ${g2?.modules.length} 个房间 · ${g2?.styleId}`);

// —— 面积兑现：说多少平米就拼多少平米（组合搜索按真实布局含过道补段算）——
const areaCases: [string, number, number][] = [
  ['40平米奶油风的客厅', 40, 0.03],
  ['68平两居室，北欧一点', 68, 0.05],
  ['90平三室，工业风', 90, 0.05],
  ['100平三室，多巴胺撞色', 100, 0.05],
  ['120平三室，北欧风', 120, 0.05],
];
for (const [text, want, tol] of areaCases) {
  const g = generate(text, 'japandi');
  if (!g) {
    problems.push(`面积: 「${text}」没生成`);
    continue;
  }
  const actual = g.modules.reduce((sum, m) => {
    const s = getSample(m.sampleId);
    return sum + (s ? s.size[0] * s.size[1] : 0);
  }, 0);
  const shown = g.note.match(/([\d.]+)\s*㎡/)?.[1];
  if (Math.abs(actual - want) > want * tol) {
    problems.push(`面积: 「${text}」目标 ${want}㎡，拼出 ${actual.toFixed(1)}㎡`);
  }
  if (!shown || Math.abs(Number(shown) - actual) > 0.2) {
    problems.push(`面积: 「${text}」说明面积 ${shown ?? '无'} 和实际 ${actual.toFixed(1)} 不一致`);
  }
  console.log(`  「${text}」→ ${actual.toFixed(1)}㎡（目标 ${want}）`);
}

// —— 紧凑户型：面积之外还要成户、没有内空洞，默认家具不能把门堵住 ——
{
  type Box = ReturnType<typeof moduleRect>;
  const eps = 1e-6;
  const isBedroom = (t: RoomType) => t === 'master' || t === 'bedroom' || t === 'kids';

  // 矩形边坐标压缩；只合并浮点尾差，不按粗网格采样，以免漏掉狭窄内空洞。
  const enclosedEmptyArea = (rects: Box[]) => {
    if (!rects.length) return 0;
    const round = (v: number) => Math.round(v * 1e6) / 1e6;
    const boxes = rects.map((r) => ({ minX: round(r.minX), maxX: round(r.maxX), minZ: round(r.minZ), maxZ: round(r.maxZ) }));
    const edgesX = boxes.flatMap((r) => [r.minX, r.maxX]);
    const edgesZ = boxes.flatMap((r) => [r.minZ, r.maxZ]);
    const xs = [...new Set([...edgesX, Math.min(...edgesX) - 1, Math.max(...edgesX) + 1])].sort((a, b) => a - b);
    const zs = [...new Set([...edgesZ, Math.min(...edgesZ) - 1, Math.max(...edgesZ) + 1])].sort((a, b) => a - b);
    const nx = xs.length - 1;
    const nz = zs.length - 1;
    const occupied = Array.from({ length: nx * nz }, (_, k) => {
      const x = (xs[k % nx] + xs[k % nx + 1]) / 2;
      const z = (zs[Math.floor(k / nx)] + zs[Math.floor(k / nx) + 1]) / 2;
      return boxes.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
    });
    // 外包框四周多留一圈空白，从外部 floodfill；只共角不能算一条出口。
    const outside = new Set([0]);
    const queue = [0];
    for (let i = 0; i < queue.length; i += 1) {
      const k = queue[i];
      const x = k % nx;
      const z = Math.floor(k / nx);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx;
        const zz = z + dz;
        const next = zz * nx + xx;
        if (xx < 0 || xx >= nx || zz < 0 || zz >= nz || occupied[next] || outside.has(next)) continue;
        outside.add(next);
        queue.push(next);
      }
    }
    return occupied.reduce((sum, filled, k) => {
      if (filled || outside.has(k)) return sum;
      const x = k % nx;
      const z = Math.floor(k / nx);
      return sum + (xs[x + 1] - xs[x]) * (zs[z + 1] - zs[z]);
    }, 0);
  };

  // 独立门槛判定，不借用生成器的净宽/避让函数。
  // portal 的跨墙深度为 1.84m，不能把其长轴误当门宽，也不能禁止进门后转身。
  const thresholdClearWidth = (p: Box, furniture: Box[]) => {
    const acrossZ = Math.abs(p.maxZ - p.minZ - 1.84) < eps;
    if (!acrossZ && Math.abs(p.maxX - p.minX - 1.84) >= eps) return 0;
    const plane = acrossZ ? (p.minZ + p.maxZ) / 2 : (p.minX + p.maxX) / 2;
    const lo = (acrossZ ? p.minX : p.minZ) + 0.04;
    const hi = (acrossZ ? p.maxX : p.maxZ) - 0.04;
    const threshold = acrossZ
      ? { minX: lo, maxX: hi, minZ: plane - 0.18, maxZ: plane + 0.18 }
      : { minX: plane - 0.18, maxX: plane + 0.18, minZ: lo, maxZ: hi };
    let free: [number, number][] = hi > lo ? [[lo, hi]] : [];
    for (const f of furniture) {
      if (!rectsOverlap(threshold, f, eps)) continue;
      const start = acrossZ ? f.minX : f.minZ;
      const end = acrossZ ? f.maxX : f.maxZ;
      free = free.flatMap(([a, b]): [number, number][] => {
        if (end <= a || start >= b) return [[a, b]];
        const remaining: [number, number][] = [];
        if (start > a) remaining.push([a, Math.min(start, b)]);
        if (end < b) remaining.push([Math.max(end, a), b]);
        return remaining;
      });
    }
    // 两段窄缝相加够 0.6m 也不能过人，必须是一段连续净宽。
    return Math.max(0, ...free.map(([a, b]) => b - a));
  };

  // 检测器自身的正反例：封闭内洞与外轮廓凹口、门槛阻挡与进门后的家具。
  const ring: Box[] = [
    { minX: 0, maxX: 3, minZ: 0, maxZ: 1 },
    { minX: 0, maxX: 1, minZ: 1, maxZ: 2 },
    { minX: 2, maxX: 3, minZ: 1, maxZ: 2 },
    { minX: 0, maxX: 3, minZ: 2, maxZ: 3 },
  ];
  if (Math.abs(enclosedEmptyArea(ring) - 1) > eps) problems.push('compact/检测器: 没检出 1㎡ 封闭内洞');
  if (enclosedEmptyArea(ring.slice(0, 3)) > eps) problems.push('compact/检测器: 把与外部相通的 U 形凹口算成内洞');
  if (enclosedEmptyArea([...ring, { minX: 1, maxX: 2, minZ: 1, maxZ: 2 }]) > eps)
    problems.push('compact/检测器: 填满的矩形仍被判成有内洞');
  const door: Box = { minX: 0, maxX: 0.98, minZ: -0.92, maxZ: 0.92 };
  const midBlock: Box = { minX: 0.3, maxX: 0.6, minZ: -0.1, maxZ: 0.1 };
  const transpose = (b: Box): Box => ({ minX: b.minZ, maxX: b.maxZ, minZ: b.minX, maxZ: b.maxX });
  for (const turn of [false, true]) {
    const p = turn ? transpose(door) : door;
    const boxes = (bs: Box[]) => turn ? bs.map(transpose) : bs;
    if (Math.abs(thresholdClearWidth(p, []) - 0.9) > eps ||
        Math.abs(thresholdClearWidth(p, boxes([midBlock])) - 0.34) > eps)
      problems.push(`compact/检测器: ${turn ? '竖' : '横'}门 padding 或连续净宽计算有误`);
    if (Math.abs(thresholdClearWidth(p, boxes([{ minX: 0, maxX: 0.98, minZ: 0.3, maxZ: 0.8 }])) - 0.9) > eps)
      problems.push('compact/检测器: 门槛外的家具被当成堵门，不允许进门后转身');
    if (Math.abs(thresholdClearWidth(p, boxes([
      { minX: 0.04, maxX: 0.2, minZ: -0.1, maxZ: 0.1 },
      { minX: 0.1, maxX: 0.34, minZ: -0.1, maxZ: 0.1 },
    ])) - 0.6) > eps) problems.push('compact/检测器: 重叠阻挡区间扣重了，或 0.6m 净宽边界计算错误');
  }

  const checkCompact = (label: string, run: () => ReturnType<typeof generate>, beds: number, required: RoomType[], target?: number) => {
    const g = run();
    for (const [id, before] of generationSamplesBefore) {
      const s = getSample(id);
      const registered = roomSamples.find((sample) => sample.id === id);
      if (!s || !registered || JSON.stringify([s.size, s.furniture]) !== before || JSON.stringify([registered.size, registered.furniture]) !== before)
        problems.push(`compact/${label}: generate/assemble 改写了 ${id} 的样例尺寸或默认家具`);
    }
    if (!g?.modules.length) {
      problems.push(`compact/${label}: 没生成房间`);
      return;
    }
    const mods: PlacedModule[] = g.modules.map((m, i) => ({ ...m, id: `compact-${i}` }));
    if (mods.some((m) => !getSample(m.sampleId))) {
      problems.push(`compact/${label}: 生成了不存在的样例`);
      return;
    }
    const types = mods.map((m) => getSample(m.sampleId)!.type);
    const count = types.filter(isBedroom).length;
    if (count !== beds) problems.push(`compact/${label}: 应有 ${beds} 间卧室，实际 ${count} 间（kids 算卧室，study 不算）`);
    if (!types.includes('hall')) problems.push(`compact/${label}: 整户没有补 hall`);
    for (const t of new Set<RoomType>([...required, ...types.filter((type) => type !== 'hall')])) {
      const want = required.filter((type) => type === t).length;
      const got = types.filter((type) => type === t).length;
      if (got !== want) problems.push(`compact/${label}: ${t} 应为 ${want} 间，实际 ${got} 间（过道分段不计房间名额）`);
    }
    const rects = mods.map((m) => moduleRect(m, getSample(m.sampleId)!));
    for (let i = 0; i < mods.length; i += 1) {
      for (let j = i + 1; j < mods.length; j += 1) {
        if (rectsOverlap(rects[i], rects[j], eps)) problems.push(`compact/${label}: ${mods[i].sampleId}#${i} 与 ${mods[j].sampleId}#${j} 重叠`);
      }
    }
    const holes = enclosedEmptyArea(rects);
    if (holes > eps) problems.push(`compact/${label}: 封闭内空洞 ${holes.toFixed(4)}㎡，应为 0（不含外轮廓凹口）`);
    const plan = planHome(mods, getSample);
    const lonely = lonelyRooms(plan, mods);
    if (lonely.length) problems.push(`compact/${label}: 门洞整图不连通：${lonely.join('、')}`);
    for (const [k, p] of plan.portals.entries()) {
      if (plan.walk.filter((w) => touches(w, p)).length < 2)
        problems.push(`compact/${label}: 门洞 #${k + 1} 没有接上两间活动区`);
    }

    // 指定面积的四个标准样例和 AI 漏 hall 样例执行完整紧凑/净宽契约。
    // kids/study 与无面积边界只检查类型数量、无重叠/内洞及门洞连通，不强套面积或利用率。
    if (target !== undefined) {
      const area = mods.reduce((sum, m) => {
        const s = getSample(m.sampleId)!;
        return sum + s.size[0] * s.size[1];
      }, 0);
      const width = Math.max(...rects.map((r) => r.maxX)) - Math.min(...rects.map((r) => r.minX));
      const depth = Math.max(...rects.map((r) => r.maxZ)) - Math.min(...rects.map((r) => r.minZ));
      const utilization = area / (width * depth);
      const aspect = Math.max(width, depth) / Math.min(width, depth);
      if (Math.abs(area - target) > target * 0.05 + eps) problems.push(`compact/${label}: 面积 ${area.toFixed(2)}㎡ 偏离目标 ${target}㎡ 超过 5%`);
      if (utilization < 0.8 - eps) problems.push(`compact/${label}: 外包框利用率 ${(utilization * 100).toFixed(2)}% < 80%`);
      if (aspect > 1.5 + eps) problems.push(`compact/${label}: 外包框长宽比 ${aspect.toFixed(3)} > 1.5`);

      const furniture = mods.flatMap((m) => getSample(m.sampleId)!.furniture.flatMap((f): Box[] => {
        const spec = getSpec(f.specId);
        if (!spec) {
          problems.push(`compact/${label}: 默认家具 ${f.specId} 不存在`);
          return [];
        }
        if (spec.category === 'decor') return [];
        // 样例是 [x,z]；不能错取 store 家具 [x,0,z] 的下标。
        const [x, z] = localToWorld(m, f.position[0], f.position[1]);
        const [w, d] = footprintOf(spec.size, m.rotationY + f.rotationY);
        return [{ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }];
      }));
      const clearWidths = plan.portals.map((p) => thresholdClearWidth(p, furniture));
      const usable = plan.portals.filter((_, i) => clearWidths[i] >= 0.6 - eps);
      for (let i = 0; i < clearWidths.length; i += 1) {
        if (clearWidths[i] >= 0.6 - eps) continue;
        const names = plan.rooms.filter((_, k) => touches(plan.walk[k], plan.portals[i])).map((r) => mods.find((m) => m.id === r.id)!.sampleId);
        problems.push(`compact/${label}: 门洞 #${i + 1}（${names.join('↔')}）门槛连续净宽 ${clearWidths[i].toFixed(3)}m < 0.6m`);
      }
      const unreachable = lonelyRooms({ ...plan, portals: usable }, mods);
      if (unreachable.length) problems.push(`compact/${label}: 删除被家具阻挡的门洞后全屋不可达：${unreachable.join('、')}`);
      for (const [i, m] of mods.entries()) {
        if (!isBedroom(types[i])) continue;
        const walk = plan.walk[plan.rooms.findIndex((r) => r.id === m.id)];
        const halls = plan.rooms.flatMap((r, k) => types[mods.findIndex((mod) => mod.id === r.id)] === 'hall' ? [plan.walk[k]] : []);
        if (!usable.some((p) => touches(walk, p) && halls.some((hall) => touches(hall, p))))
          problems.push(`compact/${label}: ${m.sampleId}#${i} 没有净宽 ≥0.6m 的门直接通 hall（不能借道其他卧室）`);
      }

      // 落入 store 后仍必须是默认本地摆法；旋转房间不等于移动/旋转房内家具。
      useScene.getState().hydrate(g.modules, g.styleId);
      const scene = useScene.getState();
      for (const m of scene.modules) {
        const expected = getSample(m.sampleId)!.furniture.map((f) => JSON.stringify([f.specId, [f.position[0], 0, f.position[1]], f.rotationY])).sort();
        const actual = scene.items.filter((f) => f.moduleId === m.id).map((f) => JSON.stringify([f.specId, f.position, f.rotationY])).sort();
        if (JSON.stringify(actual) !== JSON.stringify(expected)) problems.push(`compact/${label}: ${m.sampleId} 落入 store 后默认家具型号/数量/本地坐标/朝向被改写`);
      }
      console.log(`  compact/${label}: ${area.toFixed(2)}㎡ · 利用率 ${(utilization * 100).toFixed(1)}% · 长宽比 ${aspect.toFixed(2)} · 内洞 ${holes.toFixed(2)}㎡ · 可通行门 ${usable.length}/${plan.portals.length}`);
    }
  };

  const publicTypes: RoomType[] = ['living', 'dining', 'kitchen', 'bath', 'entry'];
  const twoBeds: RoomType[] = ['master', 'bedroom'];
  const threeBeds: RoomType[] = ['master', 'bedroom', 'bedroom'];
  for (const [text, target, beds] of [
    ['68平两居室，北欧一点', 68, 2],
    ['90平三室，工业风', 90, 3],
    ['100平三室，多巴胺撞色', 100, 3],
    ['120平三室，北欧风', 120, 3],
  ] as [string, number, number][]) {
    const required: RoomType[] = [...publicTypes.filter((t) => target >= 75 || t !== 'dining'), ...(beds === 2 ? twoBeds : threeBeds), ...(target >= 80 ? ['balcony' as const] : [])];
    checkCompact(text, () => generate(text, 'japandi'), beds, required, target);
  }
  for (const [target, beds] of [[68, 2], [100, 3]]) {
    const aiTypes = [...publicTypes, ...(beds === 2 ? twoBeds : threeBeds)]; // 故意不带 hall；重复次卧不能被去重。
    checkCompact(`AI漏hall/${target}平${beds}居`, () => assemble(aiTypes, target, 'cream'), beds,
      aiTypes.filter((t) => target >= 75 || t !== 'dining'), target);
  }
  for (const beds of [2, 3]) {
    const namedBeds: RoomType[] = beds === 2 ? ['master', 'kids'] : ['master', 'bedroom', 'kids'];
    const named = `${beds === 2 ? '90平两居室' : '120平三居室'}，要儿童房和书房`;
    checkCompact(named, () => generate(named, 'nordic'), beds, [...publicTypes, ...namedBeds, 'study', 'balcony']);
    const noArea = beds === 2 ? '两居室，北欧风' : '三居室，奶油风';
    checkCompact(`未写面积/${noArea}`, () => generate(noArea, 'nordic'), beds, [...publicTypes, ...(beds === 2 ? twoBeds : threeBeds)]);
  }
}

// —— 最差场景：100 平三室，链接长度上限压在这套上 ——
const worst = generate('100平三室，多巴胺撞色', 'cream');
const worstMods = (worst?.modules ?? []).map((m, i) => ({ ...m, id: `w-${i}` }));
const worstItems: PlacedItem[] = worstMods.flatMap((m, i) =>
  (getSample(m.sampleId)?.furniture ?? []).map((f, k) => ({
    id: `wi-${i}-${k}`,
    moduleId: m.id,
    specId: f.specId,
    position: [f.position[0], 0, f.position[1]] as [number, number, number],
    rotationY: f.rotationY,
  })),
);
/** 样例库会涨，这里只要求「够大」，不把 11 间 / 56 件写死 */
if (worstMods.length < 10 || worstItems.length < 50)
  problems.push(`share: 最差场景才 ${worstMods.length} 间 / ${worstItems.length} 件，长度断言没有压力`);
const worstLink = encodeScene(worstMods, 'cream', worstItems);
if (worstLink.length > 2048) problems.push(`share: 100 平三室链接 ${worstLink.length} 字符，超过 2 KB 发微信会被截断`);
{
  const back = decodeScene(worstLink);
  if (!back) problems.push('share: 100 平三室的链接解不开');
  else {
    if (back.modules.length !== worstMods.length)
      problems.push(`share: 100 平三室恢复出 ${back.modules.length} 间，应为 ${worstMods.length}`);
    if (back.items?.length !== worstItems.length)
      problems.push(`share: 100 平三室恢复出 ${back.items?.length} 件家具，应为 ${worstItems.length}`);
  }
}
console.log(`  「100平三室，多巴胺撞色」→ ${worstMods.length} 间 · ${worstItems.length} 件 · 链接 ${worstLink.length} 字符`);

// —— 分享链接 v3：房间 + 家具 + 换色 ——
const base = houseTemplates[1].modules.map((m, i) => ({ ...m, id: `t-${i}` }));
/** 样例默认摆法之外，再挪一件、换一件颜色，链接要连这些一起带回来 */
const baseItems: PlacedItem[] = base.flatMap((m, i) =>
  (getSample(m.sampleId)?.furniture ?? []).map((f, k) => ({
    id: `it-${i}-${k}`,
    moduleId: m.id,
    specId: f.specId,
    position: (i === 0 && k === 0 ? [f.position[0] + 0.333, 0, f.position[1]] : [f.position[0], 0, f.position[1]]) as [
      number,
      number,
      number,
    ],
    rotationY: f.rotationY,
    colorOverride: i === 0 && k === 1 ? { wood: '#0f1e2d' } : undefined,
  })),
);
// 预置摆法的东墙家具是 -90°：quarterOf 里 Math.round(-0.5) 会把它折成 0°，恢复时朝向就错了。
// 要插在第一个模块的家具段里，验证循环按顺序配对，插到末尾会配错对
baseItems.splice(
  baseItems.map((it) => it.moduleId).lastIndexOf(base[0].id) + 1,
  0,
  { id: 'it-negrot', moduleId: base[0].id, specId: baseItems[0].specId, position: [0.5, 0, 0.5], rotationY: -Math.PI / 2 },
);
// 房间删掉之后残留的家具：不该占链接的空间
baseItems.push({ id: 'it-ghost', moduleId: 't-不存在', specId: baseItems[0].specId, position: [0, 0, 0], rotationY: 0 });

const r2 = (v: number) => Math.round(v * 100) / 100;
const TURN = Math.PI * 2;
/** -90° 和 270° 是同一个朝向，比角度要绕一圈比 */
const sameTurn = (a: number, b: number) => {
  const d = (((a - b) % TURN) + TURN) % TURN;
  return Math.min(d, TURN - d) < 1e-9;
};
const b64url = (obj: unknown) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const linkV3 = encodeScene(base, 'cream', baseItems);
const decoded = decodeScene(linkV3);
if (!decoded) problems.push('share: v3 链接解不开');
else {
  if (decoded.styleId !== 'cream') problems.push('share: 风格没带回来');
  const sameRooms =
    decoded.modules.length === base.length &&
    decoded.modules.every(
      (m, i) =>
        m.sampleId === base[i].sampleId && m.x === base[i].x && m.z === base[i].z && sameTurn(m.rotationY, base[i].rotationY),
    );
  if (!sameRooms) problems.push('share: 房间信息没能原样带回来');

  const want = baseItems.filter((it) => base.some((m) => m.id === it.moduleId));
  const got = decoded.items ?? [];
  if (got.length !== want.length)
    problems.push(`share: 家具应为 ${want.length} 件（幽灵房间那件要被丢掉），得到 ${got.length}`);
  else
    for (let i = 0; i < want.length; i += 1) {
      const a = want[i];
      const b = got[i];
      const mod = decoded.modules[b.moduleIndex];
      const src = base.find((m) => m.id === a.moduleId)!;
      if (!mod || mod.sampleId !== src.sampleId) problems.push(`share/${a.id}: 家具挂到了别的房间上`);
      if (b.specId !== a.specId) problems.push(`share/${a.id}: 家具 id 变了，得到 ${b.specId}`);
      if (b.x !== r2(a.position[0]) || b.z !== r2(a.position[2]))
        problems.push(`share/${a.id}: 本地坐标没带回来，得到 (${b.x}, ${b.z})`);
      if (!sameTurn(b.rotationY, a.rotationY)) problems.push(`share/${a.id}: 朝向没带回来`);
      const roles = Object.entries(a.colorOverride ?? {});
      for (const [role, color] of roles) {
        if (b.colorOverride?.[role as MaterialRole] !== color) problems.push(`share/${a.id}: 换的颜色 ${role} 没带回来`);
      }
      if (!roles.length && b.colorOverride) problems.push(`share/${a.id}: 没换过色不该写颜色`);
    }
  console.log(`  模板场景链接 ${linkV3.length} 字符 · ${want.length} 件家具`);
}

// 老链接（v1 只有 rooms）必须还能打开，家具退回样例默认摆法
const legacy = decodeScene(`#h1.${b64url({ v: 1, style: 'nordic', rooms: [['living-m', 2.5, -1, 3]] })}`);
if (!legacy || legacy.modules.length !== 1) problems.push('share: v1 旧链接打不开');
else {
  if (legacy.styleId !== 'nordic') problems.push('share: v1 风格没带回来');
  const m = legacy.modules[0];
  if (m.sampleId !== 'living-m' || m.x !== 2.5 || m.z !== -1 || !sameTurn(m.rotationY, -Math.PI / 2))
    problems.push(`share: v1 房间还原错位 (${m.sampleId}, ${m.x}, ${m.z}, ${m.rotationY})`);
  if (legacy.items !== undefined) problems.push('share: v1 不该凭空多出家具列表');
}

// 越界下标、不存在的家具、乱码，都不该把链接解开成一半
const broken = decodeScene(`#h1.${b64url({ v: 2, style: 'cream', modules: [['living-m', 0, 0, 0]], items: [[9, 'chair-dining', 0, 0, 0]] })}`);
if (!broken) problems.push('share: 带脏数据的 v2 链接也该能解开');
else if (broken.items?.length) problems.push('share: 越界下标的家具该丢掉，却带回来 ' + broken.items.length + ' 件');
if (decodeScene('#garbage')) problems.push('share: 乱码不该被解析成功');

// v3 的脏数据：挂到不存在房间上的家具丢掉，字典里查不到的颜色不该凭空造出来
const v3Dirty = decodeScene(
  `#h1.${b64url({ v: 3, style: 'cream', s: 'living-m', f: 'chair-dining', c: 'wood#0f1e2d', m: '0;0;0;0', i: '9;0;10;20;0,0;0;10;20;0;77' })}`,
);
if (!v3Dirty || v3Dirty.items?.length !== 1)
  problems.push(`share: v3 脏链接该只留下 1 件家具，得到 ${v3Dirty?.items?.length}`);
else if (v3Dirty.items[0].colorOverride) problems.push('share: v3 查不到的颜色下标被当成了有效换色');
// 样例下标越界的 v3 链接整条作废，别恢复出半套房子
if (decodeScene(`#h1.${b64url({ v: 3, style: 'cream', s: 'living-m', f: '', c: '', m: '7;0;0;0', i: '' })}`))
  problems.push('share: 样例下标越界的 v3 链接不该被解开');
// 空模板分享出来的就是「一套都没有」，不能和坏链接混为一谈
{
  const emptyBack = decodeScene(encodeScene([], 'cream'));
  if (!emptyBack) problems.push('share: 空模板的链接该解成 0 间，不该当坏链接丢掉');
  else if (emptyBack.modules.length || emptyBack.items?.length) problems.push('share: 空链接变出了房间或家具');
}

// 家具 spec 下标越界：只丢这一件，其余照常恢复
const v3BadSpec = decodeScene(
  `#h1.${b64url({ v: 3, style: 'cream', s: 'living-m', f: 'chair-dining', c: '', m: '0;0;0;0', i: '0;0;10;20;0,0;99;10;20;0' })}`,
);
if (!v3BadSpec || v3BadSpec.items?.length !== 1)
  problems.push(`share: v3 家具下标越界该只留下 1 件，得到 ${v3BadSpec?.items?.length}`);
else if (v3BadSpec.items[0].specId !== 'chair-dining')
  problems.push('share: v3 越界后留下的不是那件有效家具');
else {
  const kept = v3BadSpec.items[0];
  if (kept.x !== 0.1 || kept.z !== 0.2 || !sameTurn(kept.rotationY, 0))
    problems.push(`share: v3 留下的那件家具摆法不对 (${kept.x}, ${kept.z}, ${kept.rotationY})`);
}

// —— 历史栈：一次手势一条历史 ——
const st = () => useScene.getState();
/** hydrate 会把 past/future 清零，每段断言从干净起点开始 */
const freshScene = () => st().hydrate(houseTemplates[1].modules, 'cream');
/** 单间场景：历史断言不该被 fitModule 的落位判断干扰 */
const soloScene = () => st().hydrate(houseTemplates[1].modules.slice(0, 1), 'cream');

const mkMod = (x: number) => ({ id: 'm1', sampleId: 'living-m', x, z: 0, rotationY: 0 });
const mkItem = (override: Record<string, string>) => ({
  id: 'i1',
  moduleId: 'm1',
  specId: 'sofa-3',
  position: [0, 0, 0] as [number, number, number],
  rotationY: 0,
  colorOverride: override,
});
const snapOf = (mods: ReturnType<typeof mkMod>[], items: ReturnType<typeof mkItem>[], styleId = 'cream') => ({
  modules: mods,
  items,
  styleId,
  targetArea: null as number | null,
  selectedModuleId: null,
  selectedItemId: null,
});

if (!snapshotsEqual(snapOf([mkMod(3)], []), snapOf([mkMod(3 + 1e-9)], []))) {
  problems.push('snapshotsEqual: 1e-9 的位移被当成了变化');
}
if (snapshotsEqual(snapOf([mkMod(3)], []), snapOf([mkMod(3.01)], []))) {
  problems.push('snapshotsEqual: 挪了 0.01m 却没看出来');
}
if (snapshotsEqual(snapOf([], [], 'cream'), snapOf([], [], 'nordic'))) {
  problems.push('snapshotsEqual: 风格换了却没看出来');
}
if (
  !snapshotsEqual(
    snapOf([], [mkItem({ fabric: '#111111', wood: '#222222' })]),
    snapOf([], [mkItem({ wood: '#222222', fabric: '#111111' })]),
  )
) {
  problems.push('snapshotsEqual: colorOverride 只是换了键序就被当成了变化');
}
if (
  snapshotsEqual(
    snapOf([], [mkItem({ fabric: '#111111' })]),
    snapOf([], [mkItem({ fabric: '#333333' })]),
  )
) {
  problems.push('snapshotsEqual: 换了颜色却没看出来');
}

// —— 本地存档：快照复用分享格式，保存/清空/恢复一致，坏数据容错 ——
{
  const mem = new Map<string, string>();
  setPlanStorageForTests({
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
  try {
    // 存档断言要可控的家具清单：单间 + 明确清空默认摆法，别让模板家具混进来
    st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', []);
    const room = st().modules[0].id;
    st().addItem(room, 'sofa-3', 0, -0.5, 0);
    if (!st().addItem(room, 'armchair', 1.4, 1.3, 0)) problems.push('存档: 用例家具没放进去');
    const sofa = st().items.find((it) => it.specId === 'sofa-3')!;
    st().setItemColor(sofa.id, 'fabric', '#8b5cf6');
    const id1 = st().saveLocalPlan('验收方案一');
    st().addItem(room, 'plant-small', -1.9, -1.7, 0);
    const id2 = st().saveLocalPlan();
    if (st().localPlans.length !== 2) problems.push(`存档: 应有 2 份档，实际 ${st().localPlans.length}`);
    if (st().localPlans[0].id !== id2 || !st().localPlans[0].name.startsWith('方案 ')) problems.push('存档: 新档应排在最前且自动命名');
    if (st().localPlans[1].id !== id1 || st().localPlans[1].name !== '验收方案一') problems.push('存档: 自定义名字丢了');
    if (loadLocalPlans().length !== 2) problems.push('存档: persist 后 load 数量不一致');

    st().clearAll();
    if (st().modules.length !== 0 || st().items.length !== 0) problems.push('存档: clearAll 没清干净');
    if (!st().restoreLocalPlan(id1)) problems.push('存档: 恢复失败');
    if (st().items.length !== 2) problems.push(`存档: 恢复后应 2 件家具，实际 ${st().items.length}`);
    const back = st().items.find((it) => it.specId === 'sofa-3')!;
    if (Math.abs(back.position[0] - sofa.position[0]) > 1e-9 || Math.abs(back.position[2] - sofa.position[2]) > 1e-9)
      problems.push('存档: 恢复后沙发位置不一致');
    if (back.colorOverride?.fabric !== '#8b5cf6') problems.push('存档: 恢复后换色丢了');
    if (st().styleId !== 'cream') problems.push('存档: 恢复后风格不一致');

    if (st().restoreLocalPlan('plan-none')) problems.push('存档: 恢复不存在的 id 不该成功');
    useScene.setState({ localPlans: [...st().localPlans, { id: 'plan-bad', name: '坏档', createdAt: 1, snapshot: 'h1.eyJib2d1cyI6MX0' }] });
    const count = st().localPlans.length;
    if (st().restoreLocalPlan('plan-bad')) problems.push('存档: 坏快照不该恢复成功');
    if (st().localPlans.length !== count) problems.push('存档: 坏快照不该被自动删除，要留给用户自己删');

    mem.set('homedecor.savedPlans.v1', '{oops');
    if (loadLocalPlans().length !== 0) problems.push('存档: 整包损坏应返回空列表');
    mem.set('homedecor.savedPlans.v1', JSON.stringify([{ id: 1 }, null, { id: 'x', name: 'n', createdAt: 1, snapshot: 'h1.xx' }]));
    if (loadLocalPlans().length !== 1) problems.push('存档: 坏条目应被过滤掉');
    console.log('  本地存档：保存/恢复与分享同格式、多份档、坏数据容错通过');
  } finally {
    setPlanStorageForTests(null);
  }
}

// —— 墙面/地板材质（任务 C 阶段 2）：setFinish 可撤销、脏 id 忽略、null 跟随风格、分享 v4 带回来 ——
{
  /** 链接去掉 'h1.' 前缀还原 payload，用来断言版本号（无 finishes 应保持 v3） */
  const payloadOf = (link: string) => {
    const raw = link.slice(3);
    return JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (raw.length % 4)) % 4)));
  };

  st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', []);
  const room = st().modules[0].id;
  st().setFinish(room, 'wall', 'wall-clay');
  st().setFinish(room, 'floor', 'floor-walnut');
  if (st().modules[0].finishes?.floor !== 'floor-walnut' || st().modules[0].finishes?.wall !== 'wall-clay')
    problems.push('finish: setFinish 没写进模块');
  if (st().past.length !== 2) problems.push(`finish: 两次换材质应有 2 条历史，实际 ${st().past.length}`);
  st().undo();
  if (st().modules[0].finishes?.wall !== 'wall-clay' || st().modules[0].finishes?.floor !== undefined)
    problems.push('finish: 撤销后地板应回跟随风格、墙面保留');
  st().redo();
  if (st().modules[0].finishes?.floor !== 'floor-walnut') problems.push('finish: 重做丢了地板');

  const hist = st().past.length;
  st().setFinish(room, 'floor', 'not-a-preset');
  st().setFinish(room, 'floor', 'wall-clay');
  if (st().past.length !== hist || st().modules[0].finishes?.floor !== 'floor-walnut')
    problems.push('finish: 脏 id / 面放错不该进历史也不该改状态');
  st().setFinish(room, 'floor', null);
  st().setFinish(room, 'wall', null);
  if (st().modules[0].finishes !== undefined) problems.push('finish: 两面都恢复后 finishes 应清干净');

  st().setFinish(room, 'floor', 'floor-terrazzo');
  st().setFinish(room, 'wall', 'wall-purewhite');
  const finishBack = decodeScene(encodeScene(st().modules, st().styleId, st().items));
  if (!finishBack) problems.push('finish: 带 finishes 的 v4 链接解不开');
  else if (
    finishBack.modules[0].finishes?.floor !== 'floor-terrazzo' ||
    finishBack.modules[0].finishes?.wall !== 'wall-purewhite'
  )
    problems.push('finish: 分享往返丢了墙面/地板材质');

  // 链接里出现未知预设 id（新预设 + 旧端打开的场景）：解码原样保留，surfaceById 查不到 → 渲染按未设置处理
  const future = decodeScene(
    `#h1.${b64url({ v: 4, style: 'cream', s: 'living-m', f: '', c: '', m: '0;0;0;0', i: '', k: 'wall-future', mf: '0;0;-1' })}`,
  );
  if (!future || future.modules[0].finishes?.wall !== 'wall-future')
    problems.push('finish: 未知预设 id 应原样保留交给渲染层容错');
  else if (surfaceById('wall-future') !== undefined) problems.push('finish: 未知 id 不该被查成有效预设');
  // mf 的模块下标挂不上：整条丢掉，房间照常恢复
  const mfBad = decodeScene(
    `#h1.${b64url({ v: 4, style: 'cream', s: 'living-m', f: '', c: '', m: '0;0;0;0', i: '', k: 'wall-clay', mf: '9;0;-1' })}`,
  );
  if (!mfBad || mfBad.modules.length !== 1 || mfBad.modules[0].finishes)
    problems.push('finish: mf 模块下标越界该整条丢弃');

  // 没有 finishes 的编码保持 v3 字节：旧链接、旧存档不受影响；有 finishes 才升 v4
  const plainPayload = payloadOf(encodeScene([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', []));
  if (plainPayload.v !== 3 || plainPayload.k !== undefined)
    problems.push('finish: 无 finishes 的链接应保持 v3（旧版可打开）');
  if (payloadOf(encodeScene(st().modules, st().styleId, st().items)).v !== 4)
    problems.push('finish: 带 finishes 的链接应是 v4');

  // 存档复用同一格式：材质跟着快照走
  const planId = st().saveLocalPlan('材质方案');
  st().clearAll();
  if (!st().restoreLocalPlan(planId)) problems.push('finish: 存档恢复失败');
  if (
    st().modules[0].finishes?.floor !== 'floor-terrazzo' ||
    st().modules[0].finishes?.wall !== 'wall-purewhite'
  )
    problems.push('finish: 存档往返丢了墙面/地板材质');

  // 预设数据自检：id 唯一、分组不串面
  if (new Set(surfacePresets.map((p) => p.id)).size !== surfacePresets.length) problems.push('finish: 预设 id 有重复');
  if (
    surfacesByKind.wall.some((p) => p.surface !== 'wall') ||
    surfacesByKind.floor.some((p) => p.surface !== 'floor')
  )
    problems.push('finish: surfacesByKind 分组混了面');
  console.log(`  墙面/地板材质：${surfacePresets.length} 张预设卡，setFinish 可撤销、脏 id 容错、分享 v4 往返与存档一致通过`);
}

// —— 拖动近墙吸附（P1 贴墙吸附完善）：阈值内吸墙、靠墙类扶正朝向、普通家具只吸位 ——
{
  const r: Rect = { minX: -2, maxX: 2, minZ: -1.5, maxZ: 1.5 };

  // 靠墙类（原始占地 2×0.6）被用户转成竖放，拖到北墙 0.2m 内：位置按当前占地贴墙、rot 字段指向扶正后的朝向
  const s1 = wallSnapNear(r, 0.3, 1, Math.PI / 2, true, -0.4, r.minZ + 1 + 0.2);
  if (!s1 || s1.wall !== 'north' || s1.rot !== 0) problems.push(`吸附: 靠墙类近北墙应吸上并给出扶正朝向，实际 ${JSON.stringify(s1)}`);
  if (s1 && Math.abs(s1.z - (r.minZ + 1)) > 1e-6) problems.push(`吸附: 北墙贴墙位按当前半深应为 ${r.minZ + 1}，实际 ${s1?.z}`);

  // 拖离 1cm 就放开：吸附范围之外维持网格落位
  const s2 = wallSnapNear(r, 0.3, 1, Math.PI / 2, true, -0.4, r.minZ + 1 + WALL_SNAP_RANGE + 0.05);
  if (s2 !== null) problems.push('吸附: 超出 WALL_SNAP_RANGE 不该吸');

  // 普通家具（转成横放的桌子）只吸位置、不碰朝向
  const s3 = wallSnapNear(r, 0.3, 1, Math.PI / 2, false, 0.9, r.minZ + 1 + 0.1);
  if (!s3 || s3.wall !== 'north' || s3.rot !== Math.PI / 2) problems.push(`吸附: 普通家具该吸位不转向，实际 ${JSON.stringify(s3)}`);
  if (s3 && (s3.x !== 0.9 || Math.abs(s3.z - (r.minZ + 1)) > 1e-6)) problems.push(`吸附: 普通家具沿墙向应保持 x=0.9、贴墙 z=${r.minZ + 1}，实际 x=${s3?.x} z=${s3?.z}`);

  // 西墙是转向墙：吸上后 rot 字段给 π/2、x 按当前半宽贴墙
  const s4 = wallSnapNear(r, 1, 0.3, 0, true, r.minX + 1 + 0.15, 0.5);
  if (!s4 || s4.wall !== 'west' || s4.rot !== Math.PI / 2 || Math.abs(s4.x - (r.minX + 1)) > 1e-6)
    problems.push(`吸附: 靠墙类近西墙应给 π/2 并按当前半宽贴墙，实际 ${JSON.stringify(s4)}`);

  // 南墙 / 东墙各验一遍朝向映射
  const s5 = wallSnapNear(r, 1, 0.3, 0, true, 0, r.maxZ - 0.3 - 0.2);
  if (!s5 || s5.wall !== 'south' || s5.rot !== Math.PI) problems.push(`吸附: 南墙朝向映射不对，实际 ${JSON.stringify(s5)}`);
  const s6 = wallSnapNear(r, 1, 0.3, 0, true, r.maxX - 1 - 0.2, 0);
  if (!s6 || s6.wall !== 'east' || s6.rot !== -Math.PI / 2) problems.push(`吸附: 东墙朝向映射不对，实际 ${JSON.stringify(s6)}`);

  // 顺带验一下 snapToWall 自身没被改坏：远离四面墙时最近的墙照旧返回（无阈值）
  const base = snapToWall(r, 0.5, 0.5, 0, 0);
  if (base.side !== 'north' || base.rot !== 0) problems.push(`吸附: snapToWall 回归失败 ${JSON.stringify(base)}`);

  // moveItem 的可选 rot：吸附扶正走同一条路，历史一条、undo 恢复原朝向与位置
  soloScene();
  const wallSpec = furnitureSpecs.find((f) => f.needsWall)!;
  const mod = st().modules[0];
  useScene.setState((s) => ({
    items: [...s.items, { id: 'it-snap', moduleId: mod.id, specId: wallSpec.id, position: [0, 0, 0.2], rotationY: Math.PI / 2 }],
  }));
  const n0 = st().past.length;
  st().beginEdit();
  st().setWallSnap({ moduleId: mod.id, wall: 'north' });
  if (st().wallSnap?.wall !== 'north') problems.push('吸附: wallSnap 提示状态没写进 store');
  st().moveItem('it-snap', -0.4, -1.2, 0);
  st().endEdit('移动「吸附扶正」');
  const moved = st().items.find((it) => it.id === 'it-snap')!;
  if (moved.rotationY !== 0 || moved.position[0] !== -0.4 || moved.position[2] !== -1.2)
    problems.push(`吸附: moveItem 未写入扶正后的朝向与位置 ${JSON.stringify(moved.position)}/${moved.rotationY}`);
  if (st().past.length !== n0 + 1) problems.push(`吸附: 拖动吸附应只落 1 条历史，实际 ${st().past.length - n0}`);
  st().setWallSnap(null);
  if (st().wallSnap !== null) problems.push('吸附: setWallSnap(null) 没清掉提示');
  st().undo();
  const back = st().items.find((it) => it.id === 'it-snap')!;
  if (back.rotationY !== Math.PI / 2 || back.position[2] !== 0.2) problems.push('吸附: 撤销没恢复原朝向与位置');
  st().redo();
  if (st().items.find((it) => it.id === 'it-snap')!.rotationY !== 0) problems.push('吸附: 重做丢了扶正');

  console.log(`  拖动近墙吸附：四墙朝向映射、${WALL_SNAP_RANGE}m 阈值、普通家具不转向、扶正可撤销通过`);
}

// —— 家具对齐吸附（P1 对齐辅助）：同侧边/中心线阈值内吸齐、多候选取最近、自己跳过 ——
{
  const r: Rect = { minX: -2, maxX: 2, minZ: -1.5, maxZ: 1.5 };
  // 沙发（1.6×0.9）在 (0, -0.5)、桌子（1×0.8）在 (1.2, 0.8)；对齐候选直接给占地矩形
  const others: ClearanceRect[] = [
    { id: 'o-sofa', rect: { minX: -0.8, maxX: 0.8, minZ: -0.95, maxZ: -0.05 } },
    { id: 'o-table', rect: { minX: 0.7, maxX: 1.7, minZ: 0.4, maxZ: 1.2 } },
  ];
  const halfW = 0.5;
  const halfD = 0.3;

  // 中心线对齐：落位 x=0.06 与沙发中轴差 0.06 → 吸到中轴 x=0
  const c1 = alignSnapNear(others, 'it-self', halfW, halfD, 0.06, 0.5);
  if (!c1 || c1.axis !== 'x' || c1.kind !== 'center' || c1.value !== 0 || c1.pos !== 0 || c1.other !== 'o-sofa')
    problems.push(`对齐: 近中轴应吸到沙发中心线，实际 ${JSON.stringify(c1)}`);

  // 左边对齐：self.minX 与沙发 minX 差 0.08 → 吸齐左边缘（落位 = 线 + 半宽）
  const c2 = alignSnapNear(others, 'it-self', halfW, halfD, -0.3 + 0.08, 0.3);
  if (!c2 || c2.axis !== 'x' || c2.kind !== 'min' || Math.abs(c2.value - (-0.8)) > 1e-6 || Math.abs(c2.pos - (-0.3)) > 1e-6)
    problems.push(`对齐: 左边缘差 0.08 应吸齐沙发 minX=-0.8，实际 ${JSON.stringify(c2)}`);

  // 右边对齐：self.maxX 与沙发 maxX 差 0.08 → 吸齐右边缘（落位 = 线 - 半宽）
  const c3 = alignSnapNear(others, 'it-self', halfW, halfD, 0.3 - 0.08, 0.3);
  if (!c3 || c3.axis !== 'x' || c3.kind !== 'max' || Math.abs(c3.value - 0.8) > 1e-6 || Math.abs(c3.pos - 0.3) > 1e-6)
    problems.push(`对齐: 右边缘差 0.08 应吸齐沙发 maxX=0.8，实际 ${JSON.stringify(c3)}`);

  // 多候选取最近：z=-0.55 时与沙发中心线差 0.05、与它的 minZ 差 0.10 都在阈值内，中心线赢
  const c4 = alignSnapNear(others, 'it-self', halfW, halfD, 1.5, -0.55);
  if (!c4 || c4.axis !== 'z' || c4.kind !== 'center' || Math.abs(c4.value - (-0.5)) > 1e-6 || Math.abs(c4.pos - (-0.5)) > 1e-6)
    problems.push(`对齐: 多候选应取差值最小的中心线，实际 ${JSON.stringify(c4)}`);

  // 超阈值不吸：所有边/中心线差都 > 0.12 时维持网格落位
  const c5 = alignSnapNear(others, 'it-self', halfW, halfD, 0.15, -1.2);
  if (c5 !== null) problems.push(`对齐: 全部候选超阈值不该吸，实际 ${JSON.stringify(c5)}`);

  // 自己不是自己的对齐目标：候选里混进与落位完全重合的同 id 矩形也不吸
  const c6 = alignSnapNear([{ id: 'it-self', rect: { minX: 0, maxX: 1, minZ: 0, maxZ: 0.6 } }], 'it-self', halfW, halfD, 0.5, 0.3);
  if (c6 !== null) problems.push(`对齐: 候选里的自己应被跳过，实际 ${JSON.stringify(c6)}`);

  console.log(`  家具对齐吸附：三向边/中线、${ALIGN_SNAP_RANGE}m 阈值、多候选取最近、自己跳过通过`);
}

soloScene();
{
  const target = st().modules[0];
  const { x, z } = target;
  const n0 = st().past.length;
  st().beginEdit();
  st().beginEdit(); // 幂等：重复按下不该另开一份快照
  if (!st().editing) problems.push('history: beginEdit 之后 editing 该是 true');
  st().moveModule(target.id, x + 0.5, z + 0.5);
  st().moveModule(target.id, x + 1, z + 1);
  st().moveModule(target.id, x + 1.5, z + 1.5);
  st().endEdit('移动「测试」');
  if (st().past.length !== n0 + 1) problems.push(`history: 拖一下留下 ${st().past.length - n0} 条历史，应为 1 条`);
  if (st().editing) problems.push('history: endEdit 之后 editing 没收尾');
  if (st().lastAction?.label !== '移动「测试」') problems.push('history: lastAction 没记下这次拖动');
  const moved = st().modules.find((m) => m.id === target.id)!;
  if (Math.abs(moved.x - snap(x + 1.5, MODULE_GRID)) > 1e-6) problems.push('history: 拖动过程中的移动没生效');

  st().undo();
  const back = st().modules.find((m) => m.id === target.id)!;
  if (Math.abs(back.x - x) > 1e-6 || Math.abs(back.z - z) > 1e-6) problems.push('history: 撤销没回到拖动前的位置');
  if (st().lastAction !== null) problems.push('history: 撤销后 lastAction 该清空');
  st().redo();
  const again = st().modules.find((m) => m.id === target.id)!;
  if (Math.abs(again.x - snap(x + 1.5, MODULE_GRID)) > 1e-6) problems.push('history: 重做没回到拖动后的位置');

  // 按下但没挪动：不该占一条历史，也不该清掉重做栈
  st().undo(); // 让重做栈里先躺一条，才能验证「没落历史就不清 future」
  const p1 = st().past.length;
  const f1 = st().future.length;
  if (f1 === 0) problems.push('history: 撤销之后重做栈却是空的');
  st().beginEdit();
  st().endEdit('移动「空气」');
  if (st().past.length !== p1) problems.push('history: 没挪动也占了一条历史');
  if (st().future.length !== f1) problems.push('history: 没落历史时不该清空重做栈');
  st().endEdit('移动「空气」'); // endEdit 幂等：没有草稿时是空操作
  if (st().past.length !== p1) problems.push('history: 重复 endEdit 多压了一条');
  if (st().editing) problems.push('history: 空手势之后 editing 没收尾');
}

soloScene();
{
  // 家具这一侧：正常拖动一条历史；松手时 itemFits 判 false、界面退回按下时坐标，净变化为零就该一条不留
  st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', []);
  const room = st().modules[0].id;
  st().addItem(room, 'sofa-3', 0, 0, 0);
  st().addItem(room, 'armchair', 1.5, 1.2, 0);
  const sofa = st().items[0];
  const chair = st().items[1];
  if (itemFits(st().items, chair.id, 0, 0, 0)) problems.push('itemFits: 用例没把单人沙发压到三人沙发上');

  const p0 = st().past.length;
  st().beginEdit();
  st().moveItem(chair.id, 1.6, 1.3);
  st().moveItem(chair.id, 1.7, 1.5);
  st().endEdit('移动「单人沙发」');
  if (st().past.length !== p0 + 1) problems.push(`history: 家具拖一下留下 ${st().past.length - p0} 条，应为 1 条`);
  const placed = st().items[1].position;
  if (Math.abs(placed[0] - 1.7) > 1e-9 || Math.abs(placed[2] - 1.5) > 1e-9) {
    problems.push(`history: 家具拖动没生效，落在 (${placed[0]}, ${placed[2]})`);
  }
  st().undo();
  if (Math.abs(st().items[1].position[0] - 1.5) > 1e-9) problems.push('history: 撤销家具拖动没回到 1.5,1.2');

  // 松手回弹的手势：中途重叠照挪（贴着沙发挪过去是正常操作），退回起点后不占历史
  const p1 = st().past.length;
  st().beginEdit();
  st().moveItem(chair.id, 1.5, 1.5);
  st().moveItem(chair.id, sofa.position[0], sofa.position[2]); // 正好压在沙发上
  const midDrag = st().items[1].position;
  if (Math.abs(midDrag[0] - sofa.position[0]) > 1e-9) problems.push('moveItem: 拖动过程中就被拦住了，贴着别人挪过去会卡手');
  if (itemFits(st().items, chair.id, midDrag[0], midDrag[2], st().items[1].rotationY))
    problems.push('itemFits: 压在沙发上还放行，界面没法决定回弹');
  st().moveItem(chair.id, 1.5, 1.2); // 界面按按下时坐标回退
  st().endEdit('移动「单人沙发」');
  if (st().past.length !== p1) problems.push(`history: 弹回原位的拖动手势留下 ${st().past.length - p1} 条，应为 0 条`);
  const home = st().items[1].position;
  if (Math.abs(home[0] - 1.5) > 1e-9 || Math.abs(home[2] - 1.2) > 1e-9) {
    problems.push(`history: 回弹后家具不在按下位置，得到 (${home[0]}, ${home[2]})`);
  }
  if (st().editing) problems.push('history: 回弹手势之后 editing 没收尾');
  freshScene();
}

soloScene();
{
  // 旋转由 store 自己收尾：界面只调一次 rotateItem
  st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', [
    { moduleIndex: 0, specId: 'coffee-table', x: 0, z: 0, rotationY: 0 },
  ]);
  const it = st().items[0];
  const rot0 = it.rotationY;
  const p0 = st().past.length;
  st().rotateItem(it.id, Math.PI / 2);
  if (st().past.length !== p0 + 1) problems.push('history: 旋转家具没记历史');
  if (st().lastAction?.label !== `旋转「${getSpec(it.specId)?.name ?? ''}」`) {
    problems.push(`history: 旋转的标签是「${st().lastAction?.label ?? '空'}」，应为「旋转「家具名」」`);
  }
  st().undo();
  if (Math.abs(st().items[0].rotationY - rot0) > 1e-6) problems.push('history: 撤销旋转失败');

  const mod = st().modules[0];
  const modRot0 = mod.rotationY;
  const p1 = st().past.length;
  st().rotateModule(mod.id, Math.PI / 2);
  if (st().past.length !== p1 + 1) problems.push('history: 旋转房间没记历史');
  st().undo();
  if (Math.abs((st().modules.find((m) => m.id === mod.id)?.rotationY ?? -9) - modRot0) > 1e-6) {
    problems.push('history: 撤销房间旋转失败');
  }
}

soloScene();
{
  // 换风格可撤销，而且撤销要能把风格一起带回来
  const style0 = st().styleId;
  const p0 = st().past.length;
  st().setStyle('nordic');
  if (st().styleId !== 'nordic') problems.push('history: setStyle 没生效');
  if (st().past.length !== p0 + 1) problems.push('history: setStyle 没记历史');
  if (st().lastAction?.label !== `换成「${getStyle('nordic').name}」`) {
    problems.push(`history: 换风格的标签是「${st().lastAction?.label ?? '空'}」`);
  }
  st().undo();
  if (st().styleId !== style0) problems.push('history: 撤销没把风格换回来');
  st().setStyle('nordic');
  st().setStyle('nordic'); // 同一风格再来一次：不该占第二条
  if (st().past.length !== p0 + 1) problems.push(`history: 重复换同一风格多压了一条（${st().past.length - p0}）`);
}

soloScene();
{
  // 连点同一件家具的同一部位合成一条；换部位 / 换家具 / 隔着别的操作都得另起
  st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', [
    { moduleIndex: 0, specId: 'coffee-table', x: 0, z: 0, rotationY: 0 },
    { moduleIndex: 0, specId: 'sofa-3', x: 0, z: 1.4, rotationY: 0 },
    { moduleIndex: 0, specId: 'armchair', x: -1.5, z: -1.2, rotationY: 0 },
  ]);
  const it = st().items[1];
  const other = st().items[2];
  const p0 = st().past.length;
  st().setItemColor(it.id, 'fabric', '#111111');
  st().setItemColor(it.id, 'fabric', '#222222');
  st().setItemColor(it.id, 'fabric', '#333333');
  if (st().past.length !== p0 + 1) problems.push(`history: 连点同一部位留下 ${st().past.length - p0} 条，应合成 1 条`);
  if (st().items[1].colorOverride?.fabric !== '#333333') problems.push('history: 合并时颜色丢了');

  st().setItemColor(it.id, 'wood', '#444444');
  if (st().past.length !== p0 + 2) problems.push('history: 换了部位没另起一条');

  st().setItemColor(other.id, 'fabric', '#555555');
  if (st().past.length !== p0 + 3) problems.push('history: 换了家具没另起一条');

  st().rotateItem(other.id, Math.PI / 2);
  st().setItemColor(other.id, 'fabric', '#666666');
  if (st().past.length !== p0 + 5) problems.push(`history: 隔着一次旋转还合并了（+${st().past.length - p0}，应为 5）`);

  // 五次撤销 = 合并的那条 + 后面四条，回到干净起点
  for (let i = 0; i < 5; i += 1) st().undo();
  if (st().items[1].colorOverride?.fabric !== undefined) problems.push('history: 撤销换色没清掉颜色覆盖');
  if (st().past.length !== p0) problems.push(`history: 撤销 5 次后还剩 ${st().past.length - p0} 条`);

  // 历史上限 50 条
  st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }], 'cream', [
    { moduleIndex: 0, specId: 'coffee-table', x: 0, z: 0, rotationY: 0 },
  ]);
  for (let i = 0; i < 60; i += 1) st().rotateItem(st().items[0].id, Math.PI / 2);
  if (st().past.length !== 50) problems.push(`history: past 有 ${st().past.length} 条，上限应为 50`);
}

console.log('  历史：房间/家具一次拖动 1 条、松手弹回 0 条、旋转与换风格可撤销、连点换色合成 1 条、上限 50');

{
  let checks = 0;
  const expect = (label: string, value: boolean) => {
    checks++;
    if (!value) problems.push(`placement: ${label}`);
  };
  const emptyRoom = (sampleId = 'living-m', rotationY = 0) => {
    st().hydrate([{ sampleId, x: 10, z: -7, rotationY }], 'japandi', []);
    return st().modules[0];
  };
  const rejected = (label: string, action: () => void) => {
    const before = st();
    action();
    const after = st();
    expect(`${label}不能改场景、选择或历史`, before.modules === after.modules && before.items === after.items &&
      before.past === after.past && before.future === after.future && before.selectedItemId === after.selectedItemId &&
      before.selectedModuleId === after.selectedModuleId && before.pendingSpecId === after.pendingSpecId && !after.editing);
    expect(`${label}须有提示`, !!after.placementError);
  };

  let room = emptyRoom();
  st().setPendingItem('coffee-table');
  expect('空地添加应成功', st().addItem(room.id, 'coffee-table', 0, 0, 0));
  expect('添加只记一条历史并选择新件', st().past.length === 1 && st().selectedItemId === st().items[0].id && st().selectedModuleId === room.id && st().pendingSpecId === null);
  st().undo();
  expect('撤销添加', st().items.length === 0 && st().future.length === 1);
  st().redo();
  expect('重做添加恢复选择', st().items.length === 1 && st().selectedItemId === st().items[0].id);
  st().setStyle('nordic');
  st().undo();
  st().setPendingItem('armchair');
  rejected('重叠添加', () => expect('重叠添加返回失败', !st().addItem(room.id, 'armchair', 0, 0, 0)));
  expect('失败后保留待放家具', st().pendingSpecId === 'armchair');
  rejected('越界添加', () => expect('越界添加返回失败', !st().addItem(room.id, 'armchair', 100, 0, 0)));
  expect('换空位可重试', st().addItem(room.id, 'armchair', 1.5, 1.2, 0) && st().placementError === null && st().pendingSpecId === null && st().future.length === 0);

  room = emptyRoom('living-m', Math.PI / 2);
  const bounds = roomRect(getSample(room.sampleId)!);
  const candidate: PlacedItem = { id: 'probe', moduleId: room.id, specId: 'coffee-table', position: [0, 0, 0], rotationY: 0 };
  for (const rotation of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 3 * Math.PI / 2]) {
    const [w, d] = footprintOf(getSpec(candidate.specId)!.size, rotation);
    for (const [x, z, dx, dz] of [
      [bounds.minX + w / 2, 0, -0.1, 0], [bounds.maxX - w / 2, 0, 0.1, 0],
      [0, bounds.minZ + d / 2, 0, -0.1], [0, bounds.maxZ - d / 2, 0, 0.1],
    ]) {
      expect('旋转房间中的本地贴边可放', itemPlacementIssue(room, [], { ...candidate, rotationY: rotation, position: [x, 0, z] }) === null);
      expect('四面越界均被拦截', itemPlacementIssue(room, [], { ...candidate, rotationY: rotation, position: [x + dx, 0, z + dz] }) === 'bounds');
    }
  }
  st().addItem(room.id, 'sofa-3', 0, bounds.maxZ - getSpec('sofa-3')!.size[2] / 2, 0);
  const wallSofa = st().items[0];
  st().setStyle('nordic');
  st().undo();
  rejected('贴墙旋转', () => st().rotateItem(wallSofa.id, Math.PI / 2));
  expect('穿墙旋转保留原朝向与重做', st().items[0].rotationY === 0 && st().future.length === 1 && st().placementError!.message.includes('边界'));

  room = emptyRoom();
  st().addItem(room.id, 'coffee-table', 0, 0, 0);
  const coffee = st().items[0];
  st().addItem(room.id, 'armchair', 0, 1.01, 0);
  rejected('撞家具旋转', () => st().rotateItem(coffee.id, Math.PI / 2));
  expect('旋转冲突提示准确', st().placementError!.message.includes('别的家具'));
  const rotationHistory = st().past.length;
  st().rotateItem(coffee.id, Math.PI);
  expect('合法旋转只记一条历史', st().past.length === rotationHistory + 1 && st().items[0].rotationY === Math.PI && st().placementError === null);
  st().undo();
  expect('旋转可撤销', st().items[0].rotationY === 0);
  st().redo();
  expect('旋转可重做', st().items[0].rotationY === Math.PI);

  room = emptyRoom();
  st().addItem(room.id, 'coffee-table', 0, 0, Math.PI / 2);
  const source = st().items[0];
  st().setItemColor(source.id, 'wood', '#123456');
  const copyHistory = st().past.length;
  st().duplicateItem(source.id);
  const copy = st().items.find((i) => i.id !== source.id)!;
  expect('复制为合法的独立家具', !!copy && itemPlacementIssue(room, st().items, copy) === null && st().items.length === 2 && st().past.length === copyHistory + 1 && st().selectedItemId === copy.id);
  expect('复制选择最近空位且保留朝向颜色', !!copy && Math.hypot(copy.position[0], copy.position[2]) <= 0.600001 && copy.rotationY === source.rotationY && copy.colorOverride?.wood === '#123456' && copy.colorOverride !== st().items[0].colorOverride);
  st().setItemColor(copy.id, 'wood', '#abcdef');
  expect('复制件改色不改原件', st().items[0].colorOverride?.wood === '#123456');
  st().undo();
  st().undo();
  expect('撤销复制只移除复制件', st().items.length === 1 && st().items[0].id === source.id);
  st().redo();
  expect('重做复制恢复相同位置及选中', st().items.length === 2 && st().selectedItemId === copy.id && JSON.stringify(st().items[1].position) === JSON.stringify(copy.position));
  st().undo();
  st().duplicateItem(source.id);
  expect('空位搜索结果确定', JSON.stringify(st().items[1].position) === JSON.stringify(copy.position));

  room = emptyRoom('bath-s');
  st().addItem(room.id, 'sofa-3', 0, 0, 0);
  st().setStyle('nordic');
  st().undo();
  rejected('无空位复制', () => st().duplicateItem(st().items[0].id));
  expect('无空位复制保留原件与重做', st().items.length === 1 && st().future.length === 1 && st().placementError!.message.includes('腾出空间'));
  rejected('家具尺寸超过房间', () => st().addItem(room.id, 'sofa-3', 0, 0, Math.PI / 2));
  rejected('装饰类不能越界', () => st().addItem(room.id, 'rug-large', 0, 0, 0));

  room = emptyRoom();
  expect('添加餐桌', st().addItem(room.id, 'dining-table', 0, 0, 0));
  expect('餐椅可进入餐桌范围', st().addItem(room.id, 'chair', 0, 0, 0));
  st().rotateItem(st().items[1].id, Math.PI / 2);
  expect('桌下餐椅可旋转', st().items[1].rotationY === Math.PI / 2);
  st().duplicateItem(st().items[1].id);
  expect('桌下餐椅可复制且不撞原椅', st().items.length === 3 && conflictingItems(st().items).size === 0);
  expect('地毯可在家具下', st().addItem(room.id, 'rug-large', 0, 0, 0));
  st().duplicateItem(st().items[3].id);
  expect('地毯复制不在原地且仍在房内', st().items.length === 5 && st().items[4].position.some((v) => Math.abs(v) > 1e-6) && itemPlacementIssue(room, st().items, st().items[4]) === null);
  rejected('扶手椅没有桌椅豁免', () => st().addItem(room.id, 'armchair', 0, 0, 0));
  room = emptyRoom();
  st().addItem(room.id, 'desk', 0, 0, 0);
  expect('餐椅可进入书桌范围', st().addItem(room.id, 'chair', 0, 0, 0));

  st().hydrate([{ sampleId: 'living-m', x: 0, z: 0, rotationY: 0 }, { sampleId: 'living-m', x: 6, z: 0, rotationY: Math.PI / 2 }], 'japandi', []);
  st().addItem(st().modules[0].id, 'coffee-table', 0, 0, 0);
  expect('不同房间的相同本地位置不冲突', st().addItem(st().modules[1].id, 'coffee-table', 0, 0, 0));
  console.log(`  统一家具摆放：${checks} 项边界、重叠、重试、旋转、附近复制、无空位、桌椅地毯豁免及历史检查`);
  freshScene();
}

// —— 通道净宽：二维矩形近似（P2 创新点，先写几何自检再接界面）——
{
  let checks = 0;
  const expect = (label: string, value: boolean) => {
    checks++;
    if (!value) problems.push(`clearance: ${label}`);
  };
  const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
  const box = (x: number, z: number, w: number, d: number): Rect => ({
    minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2,
  });
  const room = (w: number, d: number, doors: Opening[] = []): RoomSpec => ({
    id: 't', type: 'living', name: 't', size: [w, d], height: 2.8, openings: doors, floorRole: 'floor',
  });
  const door = (wall: WallSide, offset: number, width = 0.9): Opening => ({ wall, offset, width, sill: 0, height: 2.1, kind: 'door' });
  const of = (issues: ClearanceIssue[], kind: ClearanceKind) => issues.filter((i) => i.kind === kind);

  // 墙段与门洞区间：墙侧不同，沿墙起点也不同
  const segs = wallSegs(room(6, 4));
  expect('北墙是沿 x 的横段', segs[0].side === 'north' && segs[0].axis === 'x' && near(segs[0].fixed, -2) && near(segs[0].from, -3) && near(segs[0].to, 3));
  expect('西墙是沿 z 的竖段', segs[2].side === 'west' && segs[2].axis === 'z' && near(segs[2].fixed, -3) && near(segs[2].from, -2) && near(segs[2].to, 2));
  const dn = doorSpans(room(6, 4, [door('north', 2.5)]))[0];
  expect('北墙门洞区间跟着墙起点走', dn.side === 'north' && near(dn.from, -0.5) && near(dn.to, 0.4));
  const dw = doorSpans(room(6, 4, [door('west', 1)]))[0];
  expect('西墙门洞区间从 minZ 起算', dw.side === 'west' && near(dw.from, -1) && near(dw.to, -0.1));

  // rectGap：平行、斜向、贴住、重叠
  expect('平行缝隙取轴距', near(rectGap(box(0, 0, 1, 1), box(1.5, 0, 1, 1)), 0.5));
  expect('斜向缝隙取对角距离', near(rectGap(box(0, 0, 1, 1), box(1.5, 1.5, 1, 1)), Math.SQRT1_2));
  expect('贴住算 0', rectGap(box(0, 0, 1, 1), box(1, 0, 1, 1)) === 0);
  expect('重叠算 0', rectGap(box(0, 0, 1, 1), box(0.5, 0, 1, 1)) === 0);

  // wallGap：正对、贴墙、错开端点、墙面穿过
  const north: WallSeg = { side: 'north', axis: 'x', fixed: 0, from: -2, to: 2 };
  expect('正对墙取垂直缝', near(wallGap(north, box(0, 1, 1, 1)), 0.5));
  expect('贴墙算 0', wallGap(north, box(0, 0.5, 1, 1)) === 0);
  expect('错开墙段端点取对角距离', near(wallGap(north, box(3.5, 1, 1, 1)), Math.hypot(0.5, 1)));
  expect('碰到墙段端点仍取垂直缝', near(wallGap(north, box(2.5, 1, 1, 1)), 0.5));
  expect('墙面穿过矩形算 0', wallGap(north, box(0, -0.5, 1, 1)) === 0);

  // narrow：阈值边界（严格小于）
  const r64 = room(6, 4);
  const pair = (gap: number) => [
    { id: 'a', rect: box(0, -0.75, 2, 1) },
    { id: 'b', rect: box(0, 0.25 + gap, 2, 1) },
  ];
  expect('0.59m 缝隙标狭窄', (() => {
    const issues = of(roomClearance(r64, pair(PASSAGE_MIN - 0.01)), 'narrow');
    return issues.length === 1 && near(issues[0].width, PASSAGE_MIN - 0.01) && issues[0].withId === 'b';
  })());
  expect('0.6m 缝隙不标狭窄', of(roomClearance(r64, pair(PASSAGE_MIN)), 'narrow').length === 0);
  expect('0.61m 缝隙不标狭窄', of(roomClearance(r64, pair(PASSAGE_MIN + 0.01)), 'narrow').length === 0);
  expect('重叠不产生狭窄（桌椅豁免口径）', of(roomClearance(r64, [
    { id: 'a', rect: box(0, 0, 2, 1) }, { id: 'b', rect: box(0, 0, 2, 1) },
  ]), 'narrow').length === 0);
  expect('三件排排坐只报窄的那一对', (() => {
    const issues = of(roomClearance(r64, [
      { id: 'a', rect: box(-2, 0, 1, 1) }, { id: 'b', rect: box(-0.5, 0, 1, 1) }, { id: 'c', rect: box(1.2, 0, 1, 1) },
    ]), 'narrow');
    return issues.length === 1 && issues[0].id === 'a' && issues[0].withId === 'b' && near(issues[0].width, 0.5);
  })());

  // wall：死缝、贴墙、宽敞
  expect('离墙 0.1m 报墙缝', (() => {
    const issues = of(roomClearance(r64, [{ id: 'a', rect: box(0, 1.4, 1, 1) }]), 'wall');
    return issues.length === 1 && issues[0].wall === 'south' && near(issues[0].width, 0.1);
  })());
  expect('贴墙不算问题', of(roomClearance(r64, [{ id: 'a', rect: box(0, 1.5, 1, 1) }]), 'wall').length === 0);
  expect('分享链接厘米取整产生的 5mm 离墙不算死缝', of(roomClearance(r64, [{ id: 'a', rect: box(0, 1.495, 1, 1) }]), 'wall').length === 0);
  expect('离墙 1.5cm 报墙缝', (() => {
    const issues = of(roomClearance(r64, [{ id: 'a', rect: box(0, 1.485, 1, 1) }]), 'wall');
    return issues.length === 1 && near(issues[0].width, 0.015);
  })());
  expect('离墙 0.7m 不算问题', of(roomClearance(r64, [{ id: 'a', rect: box(0, 0.8, 1, 1) }]), 'wall').length === 0);

  // door：正堵、斜堵剩窄口、让出够宽、进深外、擦边
  const withDoor = room(6, 4, [door('north', 2.5)]);
  const doorIssues = (cx: number, cz: number) =>
    of(roomClearance(withDoor, [{ id: 'a', rect: box(cx, cz, 1.2, 0.6) }]), 'door');
  expect('正对门洞算堵门', (() => {
    const issues = doorIssues(0, -1.6);
    return issues.length === 1 && near(issues[0].width, 0) && issues[0].door!.side === 'north' && near(issues[0].door!.from, -0.5) && near(issues[0].door!.to, 0.4);
  })());
  expect('斜堵剩 0.55m 也报堵', (() => {
    const issues = doorIssues(0.65, -1.6);
    return issues.length === 1 && near(issues[0].width, PASSAGE_MIN - 0.05);
  })());
  expect('让出 0.65m 不算堵', doorIssues(0.75, -1.6).length === 0);
  expect('进深超过阈值不算堵', doorIssues(0, -1.15).length === 0);
  expect('门边擦过不算堵', doorIssues(1.1, -1.6).length === 0);
  expect('进深阈值口径与常量一致', (() => {
    // 家具中心 z = 墙坐标 -2 + 离墙进深 + 半深 0.3
    const deep = of(roomClearance(withDoor, [{ id: 'a', rect: box(0, -2 + (DOOR_CLEAR_DEPTH - 0.1) + 0.3, 1.2, 0.6) }]), 'door');
    const far = of(roomClearance(withDoor, [{ id: 'a', rect: box(0, -2 + (DOOR_CLEAR_DEPTH + 0.1) + 0.3, 1.2, 0.6) }]), 'door');
    return deep.length === 1 && far.length === 0;
  })());

  // 家具转 90°：占地换向，堵门结论与剩余门宽跟着变（净宽依赖实际朝向）
  expect('家具转 90° 仍判堵门且剩余宽度变宽', (() => {
    const issues = of(roomClearance(withDoor, [{ id: 'a', rect: box(0, -1.7, 0.6, 0.8) }]), 'door');
    return issues.length === 1 && near(issues[0].width, 0.3);
  })());

  // itemClearanceRects：软饰排除、跨房间排除、占地与朝向换算
  const rectItems: PlacedItem[] = [
    { id: 'sofa', moduleId: 'm1', specId: 'sofa-3', position: [1, 0, 2], rotationY: 0 },
    { id: 'rug', moduleId: 'm1', specId: 'rug-large', position: [0, 0, 0], rotationY: 0 },
    { id: 'other', moduleId: 'm2', specId: 'sofa-3', position: [0, 0, 0], rotationY: 0 },
    { id: 'turned', moduleId: 'm1', specId: 'coffee-table', position: [0, 0, 0], rotationY: Math.PI / 2 },
  ];
  const blockers = itemClearanceRects(rectItems, 'm1');
  const sofaSpec = getSpec('sofa-3')!;
  const ctSpec = getSpec('coffee-table')!;
  expect('软饰与跨房间家具不进净宽', blockers.length === 2 && blockers.every((b) => b.id !== 'rug' && b.id !== 'other'));
  const sofaB = blockers.find((b) => b.id === 'sofa');
  expect('占地按尺寸与位置换算', !!sofaB && near(sofaB.rect.minX, 1 - sofaSpec.size[0] / 2) && near(sofaB.rect.maxX, 1 + sofaSpec.size[0] / 2) && near(sofaB.rect.minZ, 2 - sofaSpec.size[2] / 2) && near(sofaB.rect.maxZ, 2 + sofaSpec.size[2] / 2));
  const turned = blockers.find((b) => b.id === 'turned');
  expect('旋转 90° 占地宽深互换', !!turned && near(turned.rect.minX, -ctSpec.size[2] / 2) && near(turned.rect.maxX, ctSpec.size[2] / 2) && near(turned.rect.minZ, -ctSpec.size[0] / 2) && near(turned.rect.maxZ, ctSpec.size[0] / 2));

  // gapArea：窄缝、斜带、墙缝、门洞条
  const g1 = gapArea(r64, { kind: 'narrow', width: 0.5, id: 'a', withId: 'b' }, [
    { id: 'a', rect: box(-2, 0, 1, 1) }, { id: 'b', rect: box(-0.5, 0, 1, 1) },
  ]);
  expect('横向窄缝画在缝上', !!g1 && near(g1.x, -1.25) && near(g1.z, 0) && near(g1.w, 0.5) && near(g1.d, 1) && g1.rot === 0);
  const g2 = gapArea(r64, { kind: 'narrow', width: Math.SQRT1_2, id: 'a', withId: 'b' }, [
    { id: 'a', rect: box(0, 0, 1, 1) }, { id: 'b', rect: box(1.5, 1.5, 1, 1) },
  ]);
  expect('斜向缝隙拉斜带', !!g2 && near(g2.x, 0.75) && near(g2.z, 0.75) && near(g2.w, Math.SQRT1_2) && near(g2.rot, Math.PI / 4));
  // roomClearance 按数组顺序配对，谁排在前面是任意的：反过来配必须画出同一条缝
  const g5 = gapArea(r64, { kind: 'narrow', width: 0.5, id: 'b', withId: 'a' }, [
    { id: 'b', rect: box(-0.5, 0, 1, 1) }, { id: 'a', rect: box(-2, 0, 1, 1) },
  ]);
  expect('窄缝条不依赖配对先后顺序', !!g5 && near(g5.x, -1.25) && near(g5.z, 0) && near(g5.w, 0.5) && near(g5.d, 1) && g5.rot === 0);
  const g6 = gapArea(r64, { kind: 'narrow', width: 0.5, id: 'a', withId: 'b' }, [
    { id: 'a', rect: box(0, 1.2, 1, 1) }, { id: 'b', rect: box(0, -0.3, 1, 1) },
  ]);
  expect('前面的家具在上方也画出横缝条', !!g6 && near(g6.x, 0) && near(g6.z, 0.45) && near(g6.w, 1) && near(g6.d, 0.5) && g6.rot === 0);

  // wallDistancesOf：四向垂直距离（标注用途，与 wallGap 的最近距离语义不同）
  const wd = wallDistancesOf(r64, box(-2.5, 0, 1, 1));
  expect('四向离墙距离按垂直缝计算', near(wd.west, 0) && near(wd.east, 5) && near(wd.north, 1.5) && near(wd.south, 1.5));
  const wd2 = wallDistancesOf(r64, box(0, 1.8, 2, 0.4));
  expect('贴墙向为 0 且出界为负', near(wd2.south, 0) && near(wd2.north, 3.6) && near(wd2.west, 2) && near(wd2.east, 2));
  expect('出界家具该向距离为负', wallDistancesOf(r64, box(3.2, 0, 1, 1)).east < 0);
  const g3 = gapArea(r64, { kind: 'wall', width: 0.1, id: 'a', wall: 'south' }, [{ id: 'a', rect: box(0, 1.4, 1, 1) }]);
  expect('墙缝画在家具与墙之间', !!g3 && near(g3.z, 1.95) && near(g3.w, 1) && near(g3.d, 0.1));
  const g4 = gapArea(withDoor, { kind: 'door', width: 0, id: 'a', door: { side: 'north', from: -0.5, to: 0.4 } }, [{ id: 'a', rect: box(0, -1.6, 1.2, 0.6) }]);
  expect('堵门画在门洞前', !!g4 && near(g4.x, -0.05) && near(g4.z, -1.825) && near(g4.w, 0.9) && near(g4.d, 0.35));

  // clearanceWarn：无问题无尾巴，有问题带窄缝与堵门数
  expect('净宽没问题时提示条无尾巴', clearanceWarn([]) === '');
  expect('尾巴带窄缝与堵门', (() => {
    const w = clearanceWarn([
      { kind: 'narrow', width: 0.42, id: 'a', withId: 'b' },
      { kind: 'door', width: 0, id: 'c', door: { side: 'north', from: 0, to: 0.9 } },
      { kind: 'door', width: 0.1, id: 'd', door: { side: 'north', from: 1, to: 1.9 } },
    ]);
    return w.includes('堵门 2 处') && w.includes('通道窄 0.42m');
  })());

  // 耗时：12 件家具排满 6×4，重复检测 10000 次
  const crowded = Array.from({ length: 12 }, (_, i) => ({ id: `f${i}`, rect: box((i % 4) * 1.4 - 2.1, Math.floor(i / 4) * 1.2 - 1.2, 1.2, 1) }));
  expect('排满场景能算出问题', roomClearance(r64, crowded).length > 0);
  const t0 = performance.now();
  for (let i = 0; i < 10000; i++) roomClearance(r64, crowded);
  const ms = performance.now() - t0;
  console.log(`  通道净宽：${checks} 项墙段/门洞区间、平行/斜向缝隙、墙缝与贴墙容差、正堵/斜堵/侧让/进深/擦边、阈值边界与旋转一致性；12 件家具 × 10000 次检测 ${ms.toFixed(0)}ms`);
}

// —— round1：换样例 / 历史选择 / 漫游状态契约（独立起点，不依赖前一段的选择与视角）——
{
  const dataOf = () => JSON.stringify({ modules: st().modules, items: st().items, styleId: st().styleId });
  // 独立按面积找最大房间，不借用 store 的选择实现来证明自身正确。
  const biggestId = (mods = st().modules) => [...mods].sort((a, b) => {
    const sa = getSample(a.sampleId)!;
    const sb = getSample(b.sampleId)!;
    return sb.size[0] * sb.size[1] - sa.size[0] * sa.size[1];
  })[0]?.id ?? null;
  const validSelection = (label: string) => {
    const s = st();
    if (s.selectedModuleId !== null && !s.modules.some((m) => m.id === s.selectedModuleId))
      problems.push(`round1/${label}: 选中的房间已不存在`);
    if (s.selectedItemId !== null && !s.items.some((it) => it.id === s.selectedItemId && s.modules.some((m) => m.id === it.moduleId)))
      problems.push(`round1/${label}: 选中的家具或所属房间已不存在`);
    if (s.viewMode === 'walk' && (!s.modules.length || !s.selectedModuleId))
      problems.push(`round1/${label}: 漫游中没有合法房间`);
    if (!s.modules.length && s.viewMode !== 'doll') problems.push(`round1/${label}: 空场景没有回娃娃屋`);
  };
  const focusDelta = (before: number, delta: number, label: string) => {
    if (st().focusSignal !== before + delta)
      problems.push(`round1/${label}: focusSignal 应增加 ${delta}，实际增加 ${st().focusSignal - before}`);
  };
  const defaultItems = (moduleId: string, sampleId: string, label: string) => {
    const sample = getSample(sampleId)!;
    const items = st().items.filter((it) => it.moduleId === moduleId);
    const actual = items.map((it) => JSON.stringify([it.specId, it.position, it.rotationY, it.colorOverride ?? {}])).sort();
    const expected = sample.furniture.map((f) => JSON.stringify([f.specId, [f.position[0], 0, f.position[1]], f.rotationY, {}])).sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      problems.push(`round1/${label}: 家具数量、型号、本地坐标、朝向或颜色不是目标样例的默认实例`);
    if (new Set(st().items.map((it) => it.id)).size !== st().items.length || st().items.some((it) => !st().modules.some((m) => m.id === it.moduleId)))
      problems.push(`round1/${label}: 家具实例 id 重复或挂到了不存在的房间`);
  };
  const twoBed = houseTemplates.find((t) => t.id === 'two-bed');
  const medium = getSample('living-m');
  const small = getSample('living-s');
  const large = getSample('living-l');
  if (!twoBed || !medium || !small || !large || !twoBed.modules.some((m) => m.sampleId === medium.id)) {
    problems.push('round1/fixture: two-bed 或 living-m/living-s/living-l 缺失，换样例用例失效');
  } else {
    // 拒绝与同样例 no-op 都必须保留有内容的 past/future、lastAction、家具和选择。
    for (const kind of ['空间拒绝', '同样例', '未知房间', '未知样例'] as const) {
      st().hydrate(twoBed.modules, 'cream');
      const room = st().modules.find((m) => m.sampleId === medium.id)!;
      const item = st().items.find((it) => it.moduleId === room.id)!;
      st().rotateItem(item.id, Math.PI);
      st().setItemColor(item.id, 'fabric', '#123456');
      st().setStyle('nordic');
      st().undo();
      st().undo();
      st().redo();
      st().selectModule(room.id);
      st().setViewMode('walk');
      st().selectItem(item.id);
      const before = st();
      const serialized = JSON.stringify(before);
      if (!before.past.length || !before.future.length || !before.lastAction)
        problems.push(`round1/${kind}: 历史夹具应同时具备 past/future/lastAction`);
      if (kind === '空间拒绝' && fitsAt(before.modules, room.id, large, room.x, room.z, room.rotationY))
        problems.push('round1/空间拒绝: 两居室 living-m 原位换 living-l 本来就放得下，用例失效');
      const result = st().swapSample(kind === '未知房间' ? 'round1-missing-room' : room.id,
        kind === '同样例' ? medium.id : kind === '未知样例' ? 'round1-missing-sample' : large.id);
      if (result !== (kind === '同样例')) problems.push(`round1/${kind}: swapSample 返回值应为 ${kind === '同样例'}`);
      if (JSON.stringify(st()) !== serialized || st().modules !== before.modules || st().items !== before.items ||
          st().past !== before.past || st().future !== before.future || st().lastAction !== before.lastAction)
        problems.push(`round1/${kind}: no-op 改动了数据、实例、选择、历史、提示或相机信号`);
      validSelection(kind);
    }

    for (const rotatedSolo of [false, true]) {
      const label = rotatedSolo ? '旋转单间换样例' : '两居室缩小客厅';
      st().hydrate(rotatedSolo ? [{ sampleId: medium.id, x: 7.13, z: -3.27, rotationY: Math.PI / 2 }] : twoBed.modules, 'cream');
      const room = st().modules.find((m) => m.sampleId === medium.id)!;
      const item = st().items.find((it) => it.moduleId === room.id && it.specId === 'sofa-3')!;
      st().selectModule(room.id);
      st().setViewMode('walk');
      st().selectItem(item.id);
      st().beginEdit();
      st().moveItem(item.id, item.position[0] + 0.125, item.position[2] - 0.125);
      st().endEdit('移动「round1 沙发」');
      st().rotateItem(item.id, Math.PI);
      st().setItemColor(item.id, 'fabric', '#654321');
      const before = st();
      const beforeData = dataOf();
      const oldIds = new Set(before.items.filter((it) => it.moduleId === room.id).map((it) => it.id));
      if (!fitsAt(before.modules, room.id, small, room.x, room.z, room.rotationY))
        problems.push(`round1/${label}: living-s 原位本来就放不下，用例失效`);
      if (st().swapSample(room.id, small.id) !== true) problems.push(`round1/${label}: 合法替换没有返回 true`);
      const after = st();
      const changed = after.modules.find((m) => m.id === room.id);
      if (!changed || changed.sampleId !== small.id || changed.x !== room.x || changed.z !== room.z || changed.rotationY !== room.rotationY)
        problems.push(`round1/${label}: 替换未生效，或偷偷移动/取整/旋转了房间`);
      if (changed && (!fitsAt(after.modules, changed.id, small, changed.x, changed.z, changed.rotationY) || conflictingModules(after.modules).size))
        problems.push(`round1/${label}: 替换后实际房间重叠`);
      if (JSON.stringify(after.modules.filter((m) => m.id !== room.id)) !== JSON.stringify(before.modules.filter((m) => m.id !== room.id)) ||
          JSON.stringify(after.items.filter((it) => it.moduleId !== room.id)) !== JSON.stringify(before.items.filter((it) => it.moduleId !== room.id)))
        problems.push(`round1/${label}: 换客厅影响了其他房间或家具`);
      if (after.items.some((it) => it.moduleId === room.id && oldIds.has(it.id)))
        problems.push(`round1/${label}: 新样例仍用了旧家具实例`);
      defaultItems(room.id, small.id, label);
      if (after.past.length !== before.past.length + 1 || after.future.length || after.selectedModuleId !== room.id || after.selectedItemId !== null || after.viewMode !== 'walk')
        problems.push(`round1/${label}: 替换应只记一条历史，保留漫游房间并清除旧家具选择`);
      focusDelta(before.focusSignal, 1, label);
      const afterData = dataOf();
      st().undo();
      if (dataOf() !== beforeData || st().selectedModuleId !== room.id || st().selectedItemId !== item.id || st().viewMode !== 'walk')
        problems.push(`round1/${label}: 撤销没原样恢复房间、家具 id/坐标/旋转/颜色及选择`);
      focusDelta(after.focusSignal, 1, `${label}/undo`);
      validSelection(`${label}/undo`);
      const undoFocus = st().focusSignal;
      st().redo();
      if (dataOf() !== afterData || st().selectedModuleId !== room.id || st().selectedItemId !== null || st().viewMode !== 'walk')
        problems.push(`round1/${label}: 重做没恢复同一批新家具实例和有效选择`);
      focusDelta(undoFocus, 1, `${label}/redo`);
      validSelection(`${label}/redo`);
    }
  }

  // Snapshot 捕获选择，但比较器刻意忽略选择；选择本身不是一次编辑。
  const unselected = snapOf([mkMod(3)], [mkItem({ fabric: '#123456' })]);
  const selected = { ...unselected, selectedModuleId: 'm1', selectedItemId: 'i1' };
  if (!snapshotsEqual(unselected, selected)) problems.push('round1/snapshotsEqual: 仅选择变化不应判为编辑');
  freshScene();
  st().setViewMode('doll');
  {
    const [a, b] = st().modules;
    const ia = st().items.find((it) => it.moduleId === a.id)!;
    const ib = st().items.find((it) => it.moduleId === b.id)!;
    st().selectModule(a.id);
    st().selectItem(ia.id);
    st().setStyle('nordic');
    const snapshot = st().past.at(-1)?.snapshot;
    if (snapshot?.selectedModuleId !== a.id || snapshot?.selectedItemId !== ia.id)
      problems.push('round1/snapshotOf: 历史没有捕获房间和家具选择');
    st().selectModule(b.id);
    st().selectItem(ib.id);
    st().undo();
    if (st().selectedModuleId !== a.id || st().selectedItemId !== ia.id) problems.push('round1/选择历史: undo 没恢复历史房间/家具');
    validSelection('选择历史/undo');
    const future = st().future[0]?.snapshot;
    if (future?.selectedModuleId !== b.id || future?.selectedItemId !== ib.id)
      problems.push('round1/选择历史: future 没保存撤销前的选择');
    const p = st().past;
    const f = st().future;
    st().beginEdit();
    st().selectModule(b.id);
    st().selectItem(ib.id);
    st().endEdit('仅选择 round1');
    if (st().past !== p || st().future !== f || st().editing) problems.push('round1/仅选择: 多记历史、清了 future 或没结束手势');
    st().selectModule(a.id);
    st().selectItem(ia.id);
    st().redo();
    if (st().selectedModuleId !== b.id || st().selectedItemId !== ib.id) problems.push('round1/选择历史: redo 没恢复历史房间/家具');
    validSelection('选择历史/redo');
  }

  // 同房间风格撤销不应把已转头、走动后的相机拉回门口；串门选择也必须静默。
  freshScene();
  {
    const [a, b] = st().modules;
    st().selectModule(a.id);
    st().setViewMode('walk');
    st().setStyle('nordic');
    const focus = st().focusSignal;
    st().undo();
    if (st().styleId !== 'cream' || st().selectedModuleId !== a.id || st().viewMode !== 'walk') problems.push('round1/原地风格: undo 丢失风格、房间或漫游模式');
    focusDelta(focus, 0, '原地风格/undo');
    st().redo();
    if (st().styleId !== 'nordic' || st().selectedModuleId !== a.id || st().viewMode !== 'walk') problems.push('round1/原地风格: redo 丢失风格、房间或漫游模式');
    focusDelta(focus, 0, '原地风格/redo');
    st().selectModule(b.id);
    if (st().selectedModuleId !== b.id || st().viewMode !== 'walk') problems.push('round1/串门: selectModule 没静默切换房间');
    focusDelta(focus, 0, '串门');
    st().undo();
    if (st().selectedModuleId !== b.id) problems.push('round1/串门后风格撤销: 不应离开当前房间回到历史房间');
    focusDelta(focus, 0, '串门后风格/undo');
    st().redo();
    if (st().selectedModuleId !== b.id) problems.push('round1/串门后风格重做: 应留在当前房间');
    focusDelta(focus, 0, '串门后风格/redo');
    validSelection('串门后风格');
  }

  // 无历史选择时先保留当前仍存在的小房间，不直接抢到最大房间；视角不进历史。
  freshScene();
  st().setViewMode('doll');
  st().selectModule(null);
  st().setStyle('nordic');
  {
    const current = st().modules.find((m) => m.id !== biggestId())!;
    st().selectModule(current.id);
    st().setViewMode('walk');
    const focus = st().focusSignal;
    st().undo();
    if (st().selectedModuleId !== current.id || st().viewMode !== 'walk') problems.push('round1/历史无选择: undo 没保留当前有效房间和 walk');
    focusDelta(focus, 0, '历史无选择');
    st().redo();
    if (st().selectedModuleId !== current.id || st().viewMode !== 'walk') problems.push('round1/视角不入历史: redo 改变了 walk');
    st().setViewMode('doll');
    st().undo();
    if (st().viewMode !== 'doll') problems.push('round1/视角不入历史: undo 把当前 doll 改回历史 walk');
    st().redo();
    if (st().viewMode !== 'doll') problems.push('round1/视角不入历史: redo 把当前 doll 改回历史 walk');
  }
  freshScene();
  st().setViewMode('doll');
  st().selectModule(null);
  st().setStyle('nordic');
  for (const action of ['undo', 'redo'] as const) {
    st()[action]();
    if (st().selectedModuleId !== null || st().selectedItemId !== null || st().viewMode !== 'doll')
      problems.push(`round1/doll无选择/${action}: 不该强制选中房间或进入漫游`);
  }
  // 故意制造失效选择，验证进 walk 和两条历史恢复路径都不会信任幽灵 id。
  freshScene();
  st().selectModule('round1-deleted-room');
  st().selectItem('round1-deleted-item');
  st().setStyle('nordic');
  st().setViewMode('walk');
  if (st().selectedModuleId !== biggestId() || st().selectedItemId !== null) problems.push('round1/进入walk: 失效选择没有回退最大房间');
  st().selectModule('round1-other-deleted-room');
  st().selectItem('round1-other-deleted-item');
  for (const action of ['undo', 'redo'] as const) {
    st()[action]();
    if (st().selectedModuleId !== biggestId() || st().selectedItemId !== null || st().viewMode !== 'walk')
      problems.push(`round1/幽灵历史/${action}: 历史和当前选择都失效时应回退最大房间并清除家具选择`);
    validSelection(`幽灵历史/${action}`);
  }

  // 当前房间位移/旋转才重新站位；另一房间变化不应打断漫游。
  for (const change of ['移动当前', '旋转当前', '移动邻居'] as const) {
    if (change === '移动邻居') freshScene(); else soloScene();
    const room = st().modules[0];
    const target = change === '移动邻居' ? st().modules[1] : room;
    st().selectModule(room.id);
    st().setViewMode('walk');
    const before = dataOf();
    if (change === '旋转当前') st().rotateModule(target.id, Math.PI / 2);
    else {
      st().beginEdit();
      st().moveModule(target.id, target.x + 40, target.z + 40);
      st().endEdit(`round1/${change}`);
    }
    const after = dataOf();
    if (after === before) problems.push(`round1/${change}: 几何编辑未生效，用例失效`);
    for (const action of ['undo', 'redo'] as const) {
      const focus = st().focusSignal;
      st()[action]();
      if (dataOf() !== (action === 'undo' ? before : after) || st().selectedModuleId !== room.id || st().viewMode !== 'walk')
        problems.push(`round1/${change}/${action}: 数据或漫游选择没恢复`);
      focusDelta(focus, change === '移动邻居' ? 0 : 1, `${change}/${action}`);
    }
  }

  freshScene();
  {
    const room = st().modules[0];
    st().selectModule(room.id);
    st().setViewMode('walk');
    st().setPendingItem('sofa-3');
    const before = st();
    const data = dataOf();
    st().setPendingSample(null); // App Escape 应复用的 store 语义。
    if (st().selectedModuleId !== room.id || st().viewMode !== 'walk' || st().pendingSampleId !== null || st().pendingSpecId !== null)
      problems.push('round1/取消放置: walk 取消 pending 清掉了当前房间或未取消待放置家具');
    focusDelta(before.focusSignal, 0, '取消放置');
    if (dataOf() !== data || st().past !== before.past || st().future !== before.future) problems.push('round1/取消放置: 取消操作改了编辑数据或历史');
    st().setPendingSample('living-s');
    if (st().viewMode !== 'doll' || st().pendingSampleId !== 'living-s' || st().pendingSpecId !== null)
      problems.push('round1/进入放置: 非空样例没有切换 doll 并保留 pending');
  }

  // 替换全场景统一回 doll；generate 的 fit 只加一次，undo/redo 保留当前视角。
  for (const action of ['generate', 'template', 'hydrate', 'clear'] as const) {
    freshScene();
    st().selectModule(st().modules[0].id);
    st().setViewMode('walk');
    const editedItem = st().items[0];
    st().selectItem(editedItem.id);
    st().beginEdit();
    st().moveItem(editedItem.id, editedItem.position[0] + 0.125, editedItem.position[2] + 0.125);
    st().endEdit('round1 全场景替换前的手工摆法');
    st().setItemColor(editedItem.id, 'fabric', '#2468ac');
    st().setPendingItem('sofa-3');
    const beforeData = dataOf();
    const selectedId = st().selectedModuleId;
    const fit = st().fitSignal;
    const past = st().past.length;
    if (action === 'generate') st().generateScene(houseTemplates[0].modules, 'nordic');
    if (action === 'template') st().loadTemplate('one-bed');
    if (action === 'hydrate') st().hydrate(houseTemplates[0].modules, 'nordic');
    if (action === 'clear') st().clearAll();
    if (st().viewMode !== 'doll' || st().pendingSampleId !== null || st().pendingSpecId !== null)
      problems.push(`round1/${action}: 全场景替换应回 doll 并清 pending`);
    validSelection(action);
    if (action === 'generate') {
      if (st().fitSignal !== fit + 1 || st().past.length !== past + 1 || st().selectedModuleId !== biggestId() || st().styleId !== 'nordic')
        problems.push('round1/generate: 应只请求一次 fit、记录一条历史并选中最大房间');
      for (const room of st().modules) defaultItems(room.id, room.sampleId, 'generate');
    }
    if (action === 'generate' || action === 'clear') {
      const afterData = dataOf();
      st().undo();
      if (dataOf() !== beforeData || st().selectedModuleId !== selectedId || st().viewMode !== 'doll')
        problems.push(`round1/${action}/undo: 没恢复原编辑数据/历史选择，或把 doll 改回 walk`);
      validSelection(`${action}/undo`);
      st().redo();
      if (dataOf() !== afterData || st().viewMode !== 'doll') problems.push(`round1/${action}/redo: 没恢复编辑数据，或改变了当前视角`);
      validSelection(`${action}/redo`);
    }
  }

  // hydrate 是全新起点，连未结束的草稿、已有 future 和两种 pending 都不能残留。
  for (const pending of ['sample', 'item'] as const) {
    freshScene();
    st().setStyle('nordic');
    st().setStyle('japandi');
    st().undo();
    st().setViewMode('walk');
    if (pending === 'sample') st().setPendingSample('living-s'); else st().setPendingItem('sofa-3');
    st().beginEdit();
    st().hydrate(houseTemplates[0].modules, 'cream');
    if (st().past.length || st().future.length || st().editing || st().lastAction !== null || st().pendingSampleId !== null || st().pendingSpecId !== null || st().viewMode !== 'doll')
      problems.push(`round1/hydrate/${pending}: 恢复后残留历史、手势、提示、pending 或 walk`);
    const restored = dataOf();
    st().endEdit('round1 过期草稿');
    st().undo();
    if (dataOf() !== restored || st().past.length || st().future.length) problems.push(`round1/hydrate/${pending}: 过期草稿或 undo 污染了新起点`);
  }

  freshScene();
  {
    const room = st().modules.find((m) => m.sampleId === 'living-m')!;
    st().selectModule(room.id);
    st().setViewMode('walk');
    const item = st().items.find((it) => it.moduleId === room.id)!;
    st().selectItem(item.id);
    st().setItemColor(item.id, 'fabric', '#abcdef');
    const beforeData = dataOf();
    const before = st();
    const remaining = before.modules.filter((m) => m.id !== room.id);
    st().removeModule(room.id);
    if (JSON.stringify(st().modules) !== JSON.stringify(remaining) ||
        JSON.stringify(st().items) !== JSON.stringify(before.items.filter((it) => it.moduleId !== room.id)) ||
        st().selectedModuleId !== biggestId(remaining) || st().selectedItemId !== null || st().viewMode !== 'walk')
      problems.push('round1/remove: 删除当前漫游房间后未清其家具、保留其他数据并选中余下最大房间');
    focusDelta(before.focusSignal, 1, 'remove');
    const removedData = dataOf();
    const focus = st().focusSignal;
    st().undo();
    if (dataOf() !== beforeData || st().selectedModuleId !== room.id || st().selectedItemId !== item.id || st().viewMode !== 'walk')
      problems.push('round1/remove/undo: 未恢复被删房间、带颜色的家具及有效选择');
    focusDelta(focus, 1, 'remove/undo');
    validSelection('remove/undo');
    const undoFocus = st().focusSignal;
    st().redo();
    if (dataOf() !== removedData || st().selectedModuleId !== biggestId(remaining) || st().viewMode !== 'walk')
      problems.push('round1/remove/redo: 未恢复删除后的数据和最大房间选择');
    focusDelta(undoFocus, 1, 'remove/redo');
    validSelection('remove/redo');
  }
  soloScene();
  {
    const room = st().modules[0];
    st().selectModule(room.id);
    st().setViewMode('walk');
    const data = dataOf();
    st().removeModule(room.id);
    if (st().modules.length || st().items.length || st().viewMode !== 'doll' || st().selectedModuleId !== null || st().selectedItemId !== null)
      problems.push('round1/remove-last: 删除最后房间应清空场景和选择并回 doll');
    st().setViewMode('walk');
    if (st().viewMode !== 'doll' || st().selectedModuleId !== null) problems.push('round1/empty-walk: 空场景不应进入 walk');
    st().undo();
    if (dataOf() !== data || st().selectedModuleId !== room.id || st().viewMode !== 'doll') problems.push('round1/remove-last/undo: 没恢复编辑数据/选择，或恢复了历史 walk');
    validSelection('remove-last/undo');
    st().redo();
    if (st().modules.length || st().items.length || st().selectedModuleId !== null || st().selectedItemId !== null)
      problems.push('round1/remove-last/redo: 空场景残留数据或选择');
    validSelection('remove-last/redo');
  }
  freshScene();
  console.log('  round1：原位换样例与家具实例恢复、历史选择与漫游聚焦、全场景视角归一、取消放置、删房/清空闭环');
}

{
  for (const [text, expected] of [
    ['我要 68 平两居室', 68],
    ['40.3平方米的客厅', 40.3],
    ['两居室，北欧风', null],
    ['', null],
    ['0平两居室', null],
    ['0.0㎡客厅', null],
    [`${'9'.repeat(400)}平两居室`, null],
  ] as [string, number | null][]) {
    if (parseArea(text) !== expected) problems.push(`round2/parseArea: 「${text}」应为 ${expected}，得到 ${parseArea(text)}`);
  }
  const sameData = snapOf([mkMod(3)], [mkItem({ fabric: '#123456' })]);
  for (const targetArea of [null, 68, 100]) {
    const a = { ...sameData, targetArea };
    if (!snapshotsEqual(a, { ...a })) problems.push(`round2/snapshotsEqual: 相同目标 ${targetArea} 被判成变化`);
    for (const other of [null, 68, 100]) {
      if (other !== targetArea && snapshotsEqual(a, { ...sameData, targetArea: other }))
        problems.push(`round2/snapshotsEqual: 仅目标 ${targetArea} → ${other} 的变化被忽略`);
    }
  }

  const original = st();
  const samplesBefore = JSON.stringify(roomSamples);
  const areaOf = (mods: Omit<PlacedModule, 'id'>[]) => mods.reduce((sum, m) => {
    const s = getSample(m.sampleId);
    return sum + (s ? s.size[0] * s.size[1] : NaN);
  }, 0);
  const dataOf = () => JSON.stringify({ modules: st().modules, items: st().items, styleId: st().styleId, targetArea: st().targetArea });
  const checkArea = (label: string, target: number | null, expected: number) => {
    const actual = areaOf(st().modules);
    if (st().targetArea !== target) problems.push(`round2/${label}: 目标应为 ${target}，得到 ${st().targetArea}`);
    if (!Number.isFinite(actual) || Math.abs(actual - expected) > 1e-8)
      problems.push(`round2/${label}: 样例面积合计应为 ${expected}，得到 ${actual}`);
  };
  try {
    const noArea = generate('两居室，北欧风', 'cream');
    const medium = getSample('living-m');
    const small = getSample('living-s');
    if (!g1 || !worst || !noArea || !medium || !small) {
      problems.push('round2/area: 68/100/无面积生成或客厅样例缺失，用例失效');
    } else {
      freshScene();
      const initial = dataOf();
      st().generateScene(g1.modules, g1.styleId, parseArea('68平两居室'));
      checkArea('生成68', 68, areaOf(g1.modules));
      if (st().past.length !== 1 || st().past[0]?.snapshot.targetArea !== null)
        problems.push('round2/生成68: 应记录一条含原始空目标的历史');
      const scene68 = dataOf();
      st().generateScene(worst.modules, worst.styleId, parseArea('100平三室'));
      checkArea('生成100', 100, areaOf(worst.modules));
      if (st().past.length !== 2 || st().past.at(-1)?.snapshot.targetArea !== 68)
        problems.push('round2/生成100: 未保存上一次生成的 68㎡ 目标');
      const scene100 = dataOf();
      for (const [action, target, expected] of [
        ['undo', 68, scene68], ['undo', null, initial], ['redo', 68, scene68], ['redo', 100, scene100],
      ] as const) {
        st()[action]();
        if (dataOf() !== expected || st().targetArea !== target)
          problems.push(`round2/生成历史/${action}/${target}: 未同时恢复房间、家具、风格和目标`);
        if (action === 'undo' && target === 68 && st().future[0]?.snapshot.targetArea !== 100)
          problems.push('round2/生成历史: future 没有捕获 100㎡ 目标');
      }

      const beforeAdd = dataOf();
      const baseArea = areaOf(st().modules);
      const mediumArea = medium.size[0] * medium.size[1];
      const smallArea = small.size[0] * small.size[1];
      if (Math.abs(mediumArea - smallArea) < 1) problems.push('round2/换样例: 大小客厅面积差不足，用例失效');
      const added = st().addModule(medium.id, 60, -40, Math.PI / 2);
      if (!st().modules.some((m) => m.id === added && m.sampleId === medium.id)) problems.push('round2/加房: 房间未加入');
      checkArea('加房', 100, baseArea + mediumArea);
      const afterAdd = dataOf();
      if (!st().swapSample(added, small.id) || st().modules.find((m) => m.id === added)?.sampleId !== small.id)
        problems.push('round2/换样例: 空地上的客厅缩小未生效');
      checkArea('换样例', 100, baseArea + smallArea);
      const afterSwap = dataOf();
      st().removeModule(added);
      checkArea('删房', 100, baseArea);
      if (dataOf() !== beforeAdd) problems.push('round2/删房: 删除新增房间后原房间、家具、风格或目标被改动');
      for (const [action, expected, area] of [
        ['undo', afterSwap, baseArea + smallArea], ['undo', afterAdd, baseArea + mediumArea], ['undo', beforeAdd, baseArea],
        ['redo', afterAdd, baseArea + mediumArea], ['redo', afterSwap, baseArea + smallArea], ['redo', beforeAdd, baseArea],
      ] as const) {
        st()[action]();
        checkArea(`面积编辑/${action}`, 100, area);
        if (dataOf() !== expected) problems.push(`round2/面积编辑/${action}: 面积变化的历史未原样恢复`);
      }

      for (const action of ['clear', 'template', 'no-area', 'omitted-area'] as const) {
        freshScene();
        st().generateScene(g1.modules, g1.styleId, 68);
        const before = dataOf();
        if (action === 'clear') st().clearAll();
        if (action === 'template') st().loadTemplate('one-bed');
        if (action === 'no-area') st().generateScene(noArea.modules, noArea.styleId, parseArea('两居室，北欧风'));
        if (action === 'omitted-area') st().generateScene(noArea.modules, noArea.styleId);
        const expectedArea = action === 'clear' ? 0 : areaOf(action === 'template' ? houseTemplates[0].modules : noArea.modules);
        checkArea(`重置/${action}`, null, expectedArea);
        if (action === 'clear' && (st().modules.length || st().items.length)) problems.push('round2/clear: 清空后仍有房间或家具');
        const after = dataOf();
        st().undo();
        if (dataOf() !== before || st().targetArea !== 68) problems.push(`round2/重置/${action}/undo: 没恢复清除前的 68㎡ 场景`);
        st().redo();
        if (dataOf() !== after || st().targetArea !== null) problems.push(`round2/重置/${action}/redo: 旧目标再次泄漏`);
      }

      freshScene();
      st().generateScene(g1.modules, g1.styleId, 68);
      const item = st().items[0];
      st().setItemColor(item.id, 'wood', '#2468ac');
      const shared = encodeScene(st().modules, st().styleId, st().items);
      st().generateScene(worst.modules, worst.styleId, 100);
      st().undo();
      if (!st().past.length || !st().future.length || st().targetArea !== 68) problems.push('round2/hydrate: 缺少带目标的 past/future，生命周期用例失效');
      const restored = decodeScene(shared);
      if (!restored) problems.push('round2/hydrate: 带目标的现场分享解码失败');
      else {
        st().beginEdit();
        st().hydrate(restored.modules, restored.styleId, restored.items);
        checkArea('分享恢复', null, areaOf(g1.modules));
        if (encodeScene(st().modules, st().styleId, st().items) !== shared)
          problems.push('round2/分享恢复: 清除目标时丢失房间、家具、颜色或风格');
        if (st().past.length || st().future.length || st().editing || st().lastAction !== null)
          problems.push('round2/分享恢复: 旧历史、手势或提示仍残留');
        const hydrated = dataOf();
        st().endEdit('round2 过期面积草稿');
        st().undo();
        st().redo();
        if (dataOf() !== hydrated || st().targetArea !== null || st().past.length || st().future.length)
          problems.push('round2/分享恢复: 过期草稿或撤销重做复活了旧面积目标');
      }
    }
  } finally {
    if (JSON.stringify(roomSamples) !== samplesBefore) problems.push('round2/area: 面积编辑改写了样例元数据');
    freshScene();
    useScene.setState(original);
  }
  console.log('  round2 面积：正数解析、目标与实际分离、生成/编辑撤销重做、清空/模板/分享/无面积清除旧目标');
}

{
  type Size = { width: number; height: number };
  type Insets = { left: number; right: number; top: number; bottom: number };
  const eps = 1e-6;
  const project = (pose: ReturnType<typeof overviewPose>, b: Bounds, height: number, size: Size, fov: number) => {
    const camera = new THREE.PerspectiveCamera(fov, size.width / size.height, 0.045, 1e6);
    camera.position.set(...pose[0]);
    camera.lookAt(new THREE.Vector3(...pose[1]));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    const points = [];
    for (const x of [b.minX - 0.2, b.maxX + 0.2]) {
      // 墙顶也要入镜，不能只投影地板。
      for (const y of [-0.2, height]) {
        for (const z of [b.minZ - 0.2, b.maxZ + 0.2]) {
          const corner = new THREE.Vector3(x, y, z);
          const depth = -corner.clone().applyMatrix4(camera.matrixWorldInverse).z;
          const ndc = corner.project(camera);
          points.push({ x: (ndc.x + 1) * size.width / 2, y: (1 - ndc.y) * size.height / 2, z: ndc.z, depth });
        }
      }
    }
    return points;
  };
  let fits = 0;
  const checkFit = (label: string, b: Bounds, height: number, size: Size, insets: Insets, fov = 34) => {
    fits += 1;
    const pose = overviewPose(b, size, insets, height, fov);
    if (!pose.flat().every(Number.isFinite)) {
      problems.push(`round2/overview/${label}: 相机位置或看点非有限数`);
      return;
    }
    const direction = new THREE.Vector3(...pose[0]).sub(new THREE.Vector3(...pose[1])).normalize();
    if (direction.distanceTo(new THREE.Vector3(0.85, 0.84, 1.14).normalize()) > 1e-9)
      problems.push(`round2/overview/${label}: 原俯视方向被改变`);
    const points = project(pose, b, height, size, fov);
    if (points.length !== 8 || points.some((p) => !Object.values(p).every(Number.isFinite) || p.depth <= 0.045 || p.z < -1 || p.z > 1)) {
      problems.push(`round2/overview/${label}: 角点投影非有限数、落在相机后或超出近远裁剪面`);
      return;
    }
    const left = Math.min(...points.map((p) => p.x));
    const right = Math.max(...points.map((p) => p.x));
    const top = Math.min(...points.map((p) => p.y));
    const bottom = Math.max(...points.map((p) => p.y));
    const clearances = { left: left - insets.left, right: size.width - insets.right - right, top: top - insets.top, bottom: size.height - insets.bottom - bottom };
    for (const [side, clearance] of Object.entries(clearances)) {
      if (clearance < 12 - eps) problems.push(`round2/overview/${label}: ${side} 角点仅留 ${clearance.toFixed(6)}px，必须避开遮挡再留 12px`);
    }
    const fill = Math.max((right - left) / (size.width - insets.left - insets.right - 24), (bottom - top) / (size.height - insets.top - insets.bottom - 24));
    if (fill < 0.4) problems.push(`round2/overview/${label}: 房屋最长投影仅占可见区 ${(fill * 100).toFixed(1)}%，缩得过小`);
  };
  const layouts: { label: string; modules: Omit<PlacedModule, 'id'>[] }[] = houseTemplates.map((t) => ({ label: t.id, modules: t.modules }));
  for (const [label, generated] of [
    ['生成68', g1], ['生成100', worst], ['生成120', generate('120平三室，北欧风', 'nordic')],
  ] as const) {
    if (!generated?.modules.length) problems.push(`round2/overview/${label}: 生成夹具缺失`);
    else layouts.push({ label, modules: generated.modules });
  }
  for (const s of roomSamples) layouts.push({ label: s.id, modules: [{ sampleId: s.id, x: 0, z: 0, rotationY: Math.PI / 2 }] });
  const sizes: Size[] = [{ width: 320, height: 640 }, { width: 390, height: 700 }, { width: 768, height: 900 }, { width: 1280, height: 800 }, { width: 844, height: 220 }];
  for (const layout of layouts) {
    for (const variant of ['原位', '平移', '旋转平移'] as const) {
      const modules: PlacedModule[] = layout.modules.map((m, i) => ({
        ...m,
        id: `overview-${i}`,
        x: variant === '原位' ? m.x : (variant === '平移' ? m.x : m.z) + 83.25,
        z: variant === '原位' ? m.z : (variant === '平移' ? m.z : -m.x) - 47.5,
        rotationY: m.rotationY + (variant === '旋转平移' ? Math.PI / 2 : 0),
      }));
      const b = boundsOf(modules.map((m) => moduleRect(m, getSample(m.sampleId)!)));
      const height = Math.max(2.2, ...modules.map((m) => getSample(m.sampleId)!.height));
      for (const size of sizes) {
        const sides = size.width >= 768 ? [[0, 0], [300, 64], [64, 300]] : [[0, 0], [64, 0], [0, 64]];
        if (size.width === 1280) sides.push([300, 300]);
        for (const [left, right] of sides) {
          for (const [top, bottom] of [[0, 0], [50, 110], [50, 140], [80, 110], [80, 140]]) {
            if (size.width - left - right <= 24 || size.height - top - bottom <= 24) continue;
            checkFit(`${layout.label}/${variant}/${size.width}x${size.height}/${left},${right},${top},${bottom}`, b, height, size, { left, right, top, bottom });
          }
        }
      }
    }
  }

  const tall = getSample('living-xl');
  if (!tall || tall.height !== 3) problems.push('round2/overview/390边界: 缺少真实 3m 高客厅，墙顶回归用例失效');
  else {
    const b = boundsOf([moduleRect({ id: 'overview-tall', sampleId: tall.id, x: 0, z: 0, rotationY: 0 }, tall)]);
    const size = { width: 390, height: 700 };
    const span = Math.max(6, Math.hypot(b.w, b.d));
    const k = size.width / Math.max(1, size.height) < 1.1 ? 1.3 : 1;
    const oldPose: ReturnType<typeof overviewPose> = [[b.cx + span * 0.85 * k, span * 0.84 * k, b.cz + span * 1.14 * k], [b.cx, 0.55, b.cz]];
    const clipped = project(oldPose, b, tall.height, size, 34).some((p) => p.x < -eps || p.x > size.width + eps);
    if (!clipped) problems.push('round2/overview/390边界: 旧 span 启发式未横向裁切，用例不能证明回归');
    checkFit('390边界/3m墙顶', b, tall.height, size, { left: 0, right: 0, top: 50, bottom: 140 });
    checkFit('390边界/无面板', b, tall.height, size, { left: 0, right: 0, top: 0, bottom: 0 });
    checkFit('390边界/不同FOV', b, tall.height, size, { left: 0, right: 64, top: 80, bottom: 110 }, 50);
  }
  console.log(`  round2 相机：${fits} 组独立 THREE 投影，覆盖模板/68/100/120㎡/空场景/旋转/平移、手机/平板/桌面/横屏及非对称遮挡`);
}

// —— 分享恢复：链接里的手工摆法要真的回到屋里 ——
{
  freshScene();
  const cur = st();
  const a = cur.items[1];
  const b = cur.items[2];
  cur.moveItem(a.id, 1.234, -0.456);
  cur.moveItem(b.id, -2.05, 1.75);
  cur.setItemColor(a.id, 'fabric', '#654321');

  const live = st();
  /** 实例 id 每次重新生成，只能按「哪个房间 / 哪件家具 / 摆在哪 / 什么色」整体比对 */
  const fingerprint = (items: typeof live.items, mods: typeof live.modules) =>
    items
      .map((it) => {
        const mi = mods.findIndex((m) => m.id === it.moduleId);
        const q = ((Math.round(it.rotationY / (Math.PI / 2)) % 4) + 4) % 4;
        const roles = Object.entries(it.colorOverride ?? {})
          .sort()
          .join(',');
        return `${mi}|${it.specId}|${r2(it.position[0])}|${r2(it.position[2])}|${q}|${roles}`;
      })
      .sort()
      .join(';');

  const before = fingerprint(live.items, live.modules);
  const back = decodeScene(encodeScene(live.modules, live.styleId, live.items));
  if (!back) problems.push('share: 现场链接解不开');
  else {
    st().hydrate(back.modules, back.styleId, back.items);
    const after = st();
    if (fingerprint(after.items, after.modules) !== before)
      problems.push(`share: 恢复后摆法对不上（${after.items.length} 件 / 应为 ${live.items.length} 件）`);
    if (!after.items.some((it) => it.colorOverride?.fabric === '#654321'))
      problems.push('share: 换过的颜色没跟着链接回来');
    if (after.past.length || after.future.length) problems.push('share: 恢复之后撤销不该有历史');
    const liveLen = encodeScene(after.modules, after.styleId, after.items).length;
    console.log(`  恢复 ${after.items.length} 件家具 · 链接 ${liveLen} 字符`);
  }

  // 最差场景进 store 再走一遍：恢复出来的房间和家具数量不能缩水，链接仍要 < 2 KB
  st().hydrate(worstMods, 'cream', decodeScene(worstLink)?.items);
  {
    const house = st();
    if (house.modules.length !== worstMods.length)
      problems.push(`share: 100 平三室进 store 只剩 ${house.modules.length} 间`);
    if (house.items.length !== worstItems.length)
      problems.push(`share: 100 平三室进 store 只剩 ${house.items.length} 件家具，应为 ${worstItems.length}`);
    const storeLen = encodeScene(house.modules, house.styleId, house.items).length;
    if (storeLen > 2048) problems.push(`share: 100 平三室现场链接 ${storeLen} 字符，超过 2 KB`);
    console.log(`  100 平三室现场再编码 ${storeLen} 字符（首次 ${worstLink.length}）`);
  }

  // 空列表是「家具被删光了」，不能悄悄退回样例默认摆法
  st().hydrate(houseTemplates[1].modules, 'cream', []);
  if (st().items.length) problems.push(`share: 空家具列表被退回默认摆法，多出 ${st().items.length} 件`);

  // 认不出的家具、挂到不存在房间上的家具，都不该进场景
  const oneRoom = houseTemplates[1].modules.slice(0, 1);
  st().hydrate(oneRoom, 'cream', [
    { moduleIndex: 0, specId: '没有这件家具', x: 0.4, z: 0.2, rotationY: Math.PI / 2 },
    { moduleIndex: 7, specId: 'chair-dining', x: 0.4, z: 0.2, rotationY: 0 },
  ]);
  if (st().items.length) problems.push(`share: 脏数据恢复了 ${st().items.length} 件`);
  freshScene();
}

// —— 合法落位：房间不许互相压 ——
type Sample = (typeof roomSamples)[number];
const gridPoint = (v: number) => Math.floor((v - 1e-6) / MODULE_GRID) * MODULE_GRID;
const modOf = (sampleId: string, x: number, z: number, id: string, rotationY = 0) => ({ id, sampleId, x, z, rotationY });

{
  const free = fitModule([], 'me', roomSamples[0], 10.23, -4.61, 0);
  if (free.blocked || free.snapped) problems.push(`fitModule: 空画布上不该 blocked/snapped（${free.blocked}/${free.snapped}）`);
  if (Math.abs(free.x - snap(10.23, MODULE_GRID)) > 1e-9 || Math.abs(free.z - snap(-4.61, MODULE_GRID)) > 1e-9) {
    problems.push(`fitModule: 没按 ${MODULE_GRID}m 网格取整，得到 (${free.x}, ${free.z})`);
  }
}

{
  const b: Sample = roomSamples[1];
  const a: Sample = roomSamples[0];
  const home = modOf(a.id, 20, 0, 'me');
  const blocked = fitModule([modOf(b.id, 0, 0, 'nb'), home], 'me', a, 0.1, 0.2, 0);
  if (!blocked.blocked) problems.push('fitModule: 整个压在邻居身上却返回了可放置');
  if (blocked.x !== home.x || blocked.z !== home.z) {
    problems.push(`fitModule: blocked 该退回拖动前坐标 (${home.x}, ${home.z})，得到 (${blocked.x}, ${blocked.z})`);
  }
}

{
  // 网格点刚好压进邻居 0.02~0.24m，才吸得到共边；数据改了也能自动找到用例
  let mag: { a: Sample; b: Sample; touch: number; gx: number; pen: number } | null = null;
  for (const bs of roomSamples) {
    for (const as of roomSamples) {
      if (as.id === bs.id) continue;
      const touch = bs.size[0] / 2 + as.size[0] / 2;
      const gx = gridPoint(touch);
      const pen = touch - gx;
      if (pen > 0.02 && pen <= MODULE_MAGNET - 0.01) {
        mag = { a: as, b: bs, touch, gx, pen };
        break;
      }
    }
    if (mag) break;
  }
  if (!mag) {
    problems.push('fitModule: 样例尺寸变了，找不到能验证磁吸的房间对');
  } else {
    const nb = modOf(mag.b.id, 0, 0, 'nb');
    const me = modOf(mag.a.id, mag.gx - 6, 0, 'me');
    const fit = fitModule([nb, me], 'me', mag.a, mag.gx + 0.02, 0.01, 0);
    if (fit.blocked || !fit.snapped) {
      problems.push(`fitModule: 压进 ${mag.pen.toFixed(2)}m 应吸到共边，得到 blocked=${fit.blocked} snapped=${fit.snapped}`);
    }
    if (Math.abs(fit.x - mag.touch) > 1e-6) problems.push(`fitModule: 吸边后 x=${fit.x.toFixed(3)}，共边应是 ${mag.touch.toFixed(3)}`);
    const moved = modOf(mag.a.id, fit.x, fit.z, 'me');
    const overlapped = rectsOverlap(moduleRect(moved, mag.a), moduleRect(nb, mag.b), 1e-6);
    if (overlapped) problems.push('fitModule: 吸附到共边之后仍然重叠');
  }
}

{
  // 差 0.1m 的缝：网格位置本身就合法，旧顺序会直接返回它，永远留一条缝
  let gapCase: { a: Sample; b: Sample; touch: number; gap: number } | null = null;
  outerGap: for (const as of roomSamples) {
    for (const bs of roomSamples) {
      if (as.id === bs.id) continue;
      const touch = as.size[0] / 2 + bs.size[0] / 2;
      const gap = touch + 0.1;
      if (snap(gap, MODULE_GRID) === gap) {
        gapCase = { a: as, b: bs, touch, gap };
        break outerGap;
      }
    }
  }
  if (!gapCase) {
    problems.push('fitModule: 样例尺寸变了，构造不出留 0.1m 缝的磁吸用例');
  } else {
    const nb = modOf(gapCase.b.id, 0, 0, 'nb');
    const me = modOf(gapCase.a.id, -30, 0, 'me');
    const fit = fitModule([nb, me], 'me', gapCase.a, gapCase.gap, 0.01, 0);
    if (fit.blocked || !fit.snapped) {
      problems.push(
        `fitModule: 差 ${(gapCase.gap - gapCase.touch).toFixed(2)}m 的缝该吸到共边，得到 blocked=${fit.blocked} snapped=${fit.snapped}`,
      );
    } else if (Math.abs(fit.x - gapCase.touch) > 1e-6) {
      problems.push(`fitModule: 缝没合上，x=${fit.x.toFixed(3)} 应为 ${gapCase.touch.toFixed(3)}`);
    }
  }
}

{
  // L 形转角：两条贴边来自不同的邻居，网格位和任何单轴磁吸都必然压住其中一间，
  // 只有 x 边 × z 边 一起吸才放得进去。旧实现只攒单轴候选，这儿明明有合法落点却报 blocked，
  // 用户拼到拐角就被无声挡掉——坐标是队长 2026-11-18 复现的那一组。
  const living = getSample('living-s');
  const master = getSample('master-s');
  if (!living || !master) {
    problems.push('fitModule: 样例库里少了 living-s/master-s，转角磁吸用例失效');
  } else {
    const nbA = modOf(living.id, 0, 0, 'nbA');
    const nbB = modOf(master.id, 6.8, 3.5, 'nbB');
    const near = [nbA, nbB, modOf(living.id, -40, -40, 'me')];
    // 期望位：x 贴 master 的西边、z 贴 living 的南边，两轴各来自一个邻居
    const comboX = 6.8 - master.size[0] / 2 - living.size[0] / 2;
    const comboZ = living.size[1] / 2 + living.size[1] / 2;
    const gx = snap(3.45, MODULE_GRID);
    const gz = snap(3.5, MODULE_GRID);
    // 前置校验别省：这几个位置本身就得是非法的，否则这条测的根本不是组合候选
    for (const [px, pz, label] of [
      [gx, gz, '网格位'],
      [comboX, gz, '只吸 x 单边'],
      [gx, comboZ, '只吸 z 单边'],
      [living.size[0], gz, '贴第一间的东边'],
    ] as [number, number, string][]) {
      if (fitsAt(near, 'me', living, px, pz, 0)) {
        problems.push(`fitModule: 转角用例的「${label}」(${px.toFixed(2)}, ${pz.toFixed(2)}) 本来就放得下，这条测不出组合磁吸`);
      }
    }

    const fit = fitModule(near, 'me', living, 3.45, 3.5, 0);
    if (fit.blocked) {
      problems.push(`fitModule: 转角有合法组合位 (${comboX.toFixed(2)}, ${comboZ.toFixed(2)})，却返回 blocked`);
    } else {
      if (!fit.snapped) problems.push(`fitModule: 转角落点 (${fit.x.toFixed(2)}, ${fit.z.toFixed(2)}) 没吸边，snapped=false`);
      if (Math.abs(fit.x - comboX) > 1e-6 || Math.abs(fit.z - comboZ) > 1e-6) {
        problems.push(
          `fitModule: 转角期望吸到 (${comboX.toFixed(2)}, ${comboZ.toFixed(2)})，得到 (${fit.x.toFixed(2)}, ${fit.z.toFixed(2)})`,
        );
      }
      if (!fitsAt(near, 'me', living, fit.x, fit.z, 0)) problems.push('fitModule: 转角吸完还是压着邻居');
    }

    // 反过来也得钉住：一个邻居同时给得出 x 边和 z 边时，单轴贴边就已经合法，
    // 别让另一轴也白白离开网格——把排序改成组合优先，这条就会报 (3.60, 3.60)。
    const solo = [nbA, modOf(living.id, -40, -40, 'me')];
    const straight = fitModule(solo, 'me', living, 3.45, 3.5, 0);
    if (straight.blocked || !straight.snapped) {
      problems.push(`fitModule: 单邻居差 0.10m 该吸到 z 共边，得到 blocked=${straight.blocked} snapped=${straight.snapped}`);
    } else if (Math.abs(straight.x - gx) > 1e-6 || Math.abs(straight.z - comboZ) > 1e-6) {
      problems.push(
        `fitModule: 单轴贴边就够了，x 却跟着离开网格——得到 (${straight.x.toFixed(2)}, ${straight.z.toFixed(2)})，应为 (${gx.toFixed(2)}, ${comboZ.toFixed(2)})`,
      );
    }
    // 顺着 store 再走一遍：blocked 时 moveModule 直接 return，这才是用户看到的「拖不进去」
    st().hydrate(
      [
        { sampleId: living.id, x: 0, z: 0, rotationY: 0 },
        { sampleId: master.id, x: 6.8, z: 3.5, rotationY: 0 },
        { sampleId: living.id, x: -40, z: -40, rotationY: 0 },
      ],
      'cream',
    );
    const me = st().modules[2];
    st().beginEdit();
    st().moveModule(me.id, 3.45, 3.5);
    st().endEdit('移动「转角」');
    const now = st().modules[2];
    if (Math.abs(now.x - comboX) > 1e-6 || Math.abs(now.z - comboZ) > 1e-6) {
      problems.push(`moveModule: 转角拖不进去，落在 (${now.x.toFixed(2)}, ${now.z.toFixed(2)}) 而非 (${comboX.toFixed(2)}, ${comboZ.toFixed(2)})`);
    }
    if (conflictingModules(st().modules).size) problems.push('moveModule: 转角吸附之后房间叠了');
  }
}

{
  // 差 0.3m 已经出了 0.25m 的磁吸范围：这时只许按网格取整落位，不许偷偷吸到邻居边上。
  // 0.3 是写死的，谁把吸附范围放宽到 0.3 以上，这条就得红——snapped 的含义得钉死成「真的磁吸过」，
  // 界面才敢用它决定预览画不画贴边高亮。
  let farCase: { a: Sample; b: Sample; touch: number; gap: number } | null = null;
  for (const as of roomSamples) {
    for (const bs of roomSamples) {
      if (as.id === bs.id) continue;
      const touch = as.size[0] / 2 + bs.size[0] / 2;
      const gap = touch + 0.3;
      if (snap(gap, MODULE_GRID) === gap) {
        farCase = { a: as, b: bs, touch, gap };
        break;
      }
    }
  }
  if (!farCase) {
    problems.push('fitModule: 样例尺寸变了，构造不出留 0.3m 缝的用例');
  } else {
    const nb = modOf(farCase.b.id, 0, 0, 'nb');
    const me = modOf(farCase.a.id, -30, 0, 'me');
    const fit = fitModule([nb, me], 'me', farCase.a, farCase.gap, 0.01, 0);
    if (fit.blocked) problems.push(`fitModule: 离邻居 0.30m 明明放得下，却返回 blocked`);
    if (fit.snapped)
      problems.push(
        `fitModule: 离共边还有 ${(farCase.gap - farCase.touch).toFixed(2)}m（吸附半径 ${MODULE_MAGNET}m）却被吸到共边，网格取整不该报 snapped`,
      );
    if (Math.abs(fit.x - farCase.gap) > 1e-9 || Math.abs(fit.z - snap(0.01, MODULE_GRID)) > 1e-9) {
      problems.push(
        `fitModule: 没吸边时该落在网格位 (${farCase.gap.toFixed(2)}, ${snap(0.01, MODULE_GRID).toFixed(2)})，得到 (${fit.x.toFixed(2)}, ${fit.z.toFixed(2)})`,
      );
    }
  }
}

{
  // 预览画绿/红、松手真落位，两次判定必须是同一个坐标：界面按 fitModule 画预览，落位走 moveModule。
  // 对不上就是「预览说放得下、松手却被弹回」，所以 blocked 分支也得返回拖动前坐标（回弹的目标）。
  const plan = houseTemplates[1].modules;
  st().hydrate(plan, 'cream');
  let seed = 20261118;
  const rnd = () => {
    seed = (seed * 48271) % 2147483647; // Park–Miller：乘法不超 2^53，每次跑出的序列一样
    return seed / 2147483647;
  };
  let landed = 0;
  let bounced = 0;
  let magnetised = 0;
  for (let i = 0; i < 20; i += 1) {
    const before = st().modules[i % plan.length];
    const sample = getSample(before.sampleId);
    if (!sample) {
      problems.push(`fitModule: 模板里 ${before.sampleId} 认不出来，预览一致性用例跑不动`);
      break;
    }
    const px = r2(before.x + (rnd() - 0.5) * 9);
    const pz = r2(before.z + (rnd() - 0.5) * 9);
    const preview = fitModule(st().modules, before.id, sample, px, pz, before.rotationY);
    st().moveModule(before.id, px, pz);
    const after = st().modules.find((m) => m.id === before.id)!;
    if (Math.abs(after.x - preview.x) > 1e-9 || Math.abs(after.z - preview.z) > 1e-9) {
      problems.push(
        `预览一致性: 试 (${px.toFixed(2)}, ${pz.toFixed(2)}) 预览给 (${preview.x.toFixed(2)}, ${preview.z.toFixed(2)})，落位却在 (${after.x.toFixed(2)}, ${after.z.toFixed(2)})`,
      );
    }
    if (preview.blocked) {
      bounced += 1;
      if (preview.x !== before.x || preview.z !== before.z)
        problems.push(`预览一致性: blocked 该回拖动前 (${before.x}, ${before.z})，得到 (${preview.x.toFixed(2)}, ${preview.z.toFixed(2)})`);
      if (preview.snapped) problems.push('预览一致性: blocked 同时报 snapped，语义矛盾');
    } else {
      landed += 1;
      if (conflictingModules(st().modules).size)
        problems.push(`预览一致性: 预览说放得下的 (${preview.x.toFixed(2)}, ${preview.z.toFixed(2)}) 落位后叠了房间`);
    }
    if (preview.snapped) magnetised += 1;
  }
  if (!landed) problems.push('预览一致性: 20 个点没有一个放得下，用例退化成空跑');
  if (!bounced) problems.push('预览一致性: 20 个点没测到 blocked 分支，回弹坐标那条没被走过');
  if (!magnetised) problems.push('预览一致性: 20 个点没测到吸附分支，snapped 那条没被走过');
  console.log(`  预览一致性：20 个候选点落位 ${landed} · 回弹 ${bounced} · 吸附 ${magnetised}，与 moveModule 全一致`);
  freshScene();
}

freshScene();
{
  // 空地照样拖得过去，拖到邻居身上就不许叠
  const mods = st().modules;
  const a = mods[0];
  const b = mods[1];
  const open = { x: snap(a.x + 40, MODULE_GRID), z: snap(a.z - 40, MODULE_GRID) };
  st().beginEdit();
  st().moveModule(a.id, a.x + 40.2, a.z - 40.2);
  st().endEdit('移动「空地」');
  const moved = st().modules.find((m) => m.id === a.id)!;
  if (Math.abs(moved.x - open.x) > 1e-6 || Math.abs(moved.z - open.z) > 1e-6) {
    problems.push(
      `moveModule: 空地上拖不过去，落点 (${moved.x.toFixed(2)}, ${moved.z.toFixed(2)}) 而非 (${open.x.toFixed(2)}, ${open.z.toFixed(2)})`,
    );
  }
  if (conflictingModules(st().modules).size) problems.push('moveModule: 拖到空地之后房间叠了');

  for (const [dx, dz] of [[0, 0], [0.1, 0.2], [0.3, 0.4], [-0.2, 0.1], [0.05, -0.05]]) {
    st().beginEdit();
    st().moveModule(a.id, b.x + dx, b.z + dz);
    st().endEdit('移动「撞车测试」');
    const now = st().modules.find((m) => m.id === a.id)!;
    if (Math.abs(now.x - b.x) < 0.3 && Math.abs(now.z - b.z) < 0.3) {
      problems.push(`moveModule: 允许房间压到「${b.sampleId}」身上 (${now.x.toFixed(2)}, ${now.z.toFixed(2)})`);
    }
    const bad = conflictingModules(st().modules);
    if (bad.size) problems.push(`moveModule: 拖到邻居身上后还有 ${bad.size} 间叠着`);
  }
}

{
  // 转一下就撞邻居：房间不动、也不写历史。摆位靠扫出来，别硬编坐标，样例改了也不会失效
  // 样例库里的房间大多是宽>深，绕中心转 90° 会把 z 方向拉长、x 方向变窄，
  // 所以要把这件摆在邻居正上方、只用 z 分隔开，转完才会长到插进去。
  let turn: { me: Sample; nb: Sample; z: number } | null = null;
  outer: for (const meS of roomSamples) {
    for (const nbS of roomSamples) {
      if (meS.id === nbS.id) continue;
      for (let k = 1; k <= 24 && !turn; k += 1) {
        const z = k * MODULE_GRID;
        const near = [modOf(nbS.id, 0, 0, 'nb'), modOf(meS.id, 0, z, 'me')];
        // 旋转走的是 fitsAt，用例也得用它挑，否则挑出来的是磁吸的毛病不是碰撞的毛病
        if (fitsAt(near, 'me', meS, 0, z, 0) && !fitsAt(near, 'me', meS, 0, z, Math.PI / 2)) turn = { me: meS, nb: nbS, z };
      }
      if (turn) break outer;
    }
  }
  if (!turn) {
    problems.push('rotateModule: 样例库里构造不出「旋转会撞邻居」的摆位');
  } else {
    st().hydrate(
      [
        { sampleId: turn.nb.id, x: 0, z: 0, rotationY: 0 },
        { sampleId: turn.me.id, x: 0, z: turn.z, rotationY: 0 },
      ],
      'cream',
    );
    const me = st().modules[1];
    const p0 = st().past.length;
    st().rotateModule(me.id, Math.PI / 2);
    if (Math.abs(st().modules[1].rotationY) > 1e-6) problems.push(`rotateModule: 「${turn.me.name}」转 90° 会撞上「${turn.nb.name}」，却还是转了`);
    if (st().past.length !== p0) problems.push('rotateModule: 被拒绝的旋转不该写历史');
    if (st().editing) problems.push('rotateModule: 拒绝旋转后事务没收尾');

    // 挪到空地上再转，就该合法、且只写一条
    st().beginEdit();
    st().moveModule(me.id, 0, turn.z + 40);
    st().endEdit('移动「空地」');
    const p1 = st().past.length;
    st().rotateModule(me.id, Math.PI / 2);
    if (Math.abs(st().modules[1].rotationY) < 1e-6) problems.push('rotateModule: 空地上的合法旋转被拒了');
    if (st().past.length !== p1 + 1) problems.push('rotateModule: 合法旋转没写历史');
    if (conflictingModules(st().modules).size) problems.push('rotateModule: 合法旋转后两间叠了');
  }
}

{
  // 共边坐标常常不在 0.5m 格上：拿 fitModule 检查旋转，会先把房间取整压进邻居、再磁吸回来，
  // 于是 snapped=true 被当成「得挪开才转得动」，好端端一对共边房间就是转不动。
  // 坐标照队长探针那几组写死；样例尺寸一改，fitsAt 的自查就会报「用例失效」。
  const shared: [string, string, 'x' | 'z', number, string][] = [
    ['living-s', 'living-s', 'x', 3.6, '两间 3.6 见方的客厅沿 x 共边'],
    ['living-s', 'living-s', 'z', 3.6, '两间 3.6 见方的客厅沿 z 共边'],
    ['master-s', 'living-s', 'x', 3.6, '主卧沿 x 贴 3.6 客厅'],
    ['master-s', 'living-s', 'z', 3.6, '主卧摆在 z=3.6（转 90° 深度 3.4→3.6，取整就插进客厅）'],
  ];
  for (const [meId, nbId, axis, at, label] of shared) {
    const meS = getSample(meId);
    const nbS = getSample(nbId);
    if (!meS || !nbS) {
      problems.push(`rotateModule: 样例库里少了 ${meId}/${nbId}，「${label}」用例失效`);
      continue;
    }
    const [px, pz] = axis === 'x' ? [at, 0] : [0, at];
    const near = [modOf(nbId, 0, 0, 'nb'), modOf(meId, px, pz, 'me')];
    if (!fitsAt(near, 'me', meS, px, pz, 0) || !fitsAt(near, 'me', meS, px, pz, Math.PI / 2)) {
      problems.push(`rotateModule: 「${label}」起始摆位或转 90° 之后本来就叠着，用例失效`);
      continue;
    }
    st().hydrate(
      [
        { sampleId: nbId, x: 0, z: 0, rotationY: 0 },
        { sampleId: meId, x: px, z: pz, rotationY: 0 },
      ],
      'cream',
    );
    const p0 = st().past.length;
    st().rotateModule(st().modules[1].id, Math.PI / 2);
    if (Math.abs(st().modules[1].rotationY - Math.PI / 2) > 1e-6) {
      problems.push(`rotateModule: 「${label}」在 ${axis}=${at} 却转不动（rotationY=${st().modules[1].rotationY.toFixed(2)}）`);
    }
    if (st().past.length !== p0 + 1) problems.push(`rotateModule: 「${label}」转了没写历史`);
    if (conflictingModules(st().modules).size) problems.push(`rotateModule: 「${label}」转完之后两间叠了`);
  }
}

console.log(`  落位：网格取整 ${MODULE_GRID}m、吸共边 ${MODULE_MAGNET}m、压到邻居就顶住、转不动就不写历史`);

// —— 材质卡：家具库里出现的每个 role 都得有得选 ——
{
  const usedRoles = new Set<MaterialRole>(furnitureSpecs.flatMap((s) => s.roles));
  for (const role of usedRoles) {
    const list = materialsByRole[role] ?? [];
    if (list.length < 4) problems.push(`materials: 家具库里「${role}」有 ${list.length} 个材质，卡片上不够挑（要至少 4 个）`);
    if (list.length > 6) problems.push(`materials: 「${role}」给了 ${list.length} 个材质，一屏放不下（上限 6 个）`);
  }
  // 反过来也查：材质卡里出现家具库用不到的角色，就是白写的数据
  for (const role of Object.keys(materialsByRole)) {
    if (!usedRoles.has(role as MaterialRole)) problems.push(`materials: 「${role}」这个角色的材质没人用，家具库里没有对应表面`);
  }

  const paletteColors = new Set<string>(stylePresets.flatMap((s) => Object.values(s.palette)));
  const seen = new Set<string>();
  for (const m of materialPresets) {
    if (seen.has(m.id)) problems.push(`materials: 材质 id「${m.id}」重复了`);
    seen.add(m.id);
    // id 前缀就是角色，界面侧拿 id 反查角色时靠这个约定
    if (!m.id.startsWith(`${m.role}-`)) problems.push(`materials: 「${m.id}」的 id 前缀跟 role（${m.role}）不一致`);
    if (!/^#[0-9a-f]{6}$/.test(m.color)) problems.push(`materials: 「${m.id}」的颜色 ${m.color} 不是 #rrggbb`);
    // 色号必须出自某套风格色板：材质卡和「换风格」用的是同一批颜色，切风格才不会打架
    if (!paletteColors.has(m.color)) problems.push(`materials: 「${m.id}」的 ${m.color} 在五套风格的色板里找不到，色板大概改过了`);
    if (m.rough !== undefined && (m.rough < 0 || m.rough > 1)) problems.push(`materials: 「${m.id}」roughness=${m.rough} 超出 0~1`);
    if (m.metal !== undefined && (m.metal < 0 || m.metal > 1)) problems.push(`materials: 「${m.id}」metalness=${m.metal} 超出 0~1`);
    if (m.grain !== undefined && m.grain !== null && !['wood', 'fabric', 'stone'].includes(m.grain)) {
      problems.push(`materials: 「${m.id}」的纹理 ${m.grain} 不在 wood/fabric/stone 之内`);
    }
    if (materialById(m.id) !== m) problems.push(`materials: materialById('${m.id}') 取不到这张卡`);
  }
  if (materialById('wood-不存在的料') !== undefined) problems.push('materials: 查不到的 id 该返回 undefined');
  console.log(`  材质：${materialPresets.length} 张卡覆盖 ${usedRoles.size} 种表面角色，色号全部出自五套色板`);
}


// —— 一句话生成：后端函数 ——
// 模型只回「房间 + 风格 + 面积 + 一句话」，摆房间的坐标由 assemble 决定
const callPlan = (handler: (req: Request) => Promise<Response>, body: unknown, method = 'POST') =>
  handler(
    new Request('http://local/functions/v1/app', {
      method,
      headers: { 'content-type': 'application/json' },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    }),
  );

const fakeModel = (content: string, seen: { auth?: string; text?: string } = {}) => {
  const impl = async (_input: RequestInfo | URL, init?: RequestInit) => {
    seen.auth = (init?.headers as Record<string, string> | undefined)?.authorization;
    seen.text = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return impl as unknown as typeof fetch;
};

type UpstreamCall = { url: string; auth?: string };
const routed = (reply: (url: string) => Response) => {
  const calls: UpstreamCall[] = [];
  const impl = async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') ?? undefined });
    return reply(String(url));
  };
  return { calls, fetchImpl: impl as unknown as typeof fetch };
};
const modelContent = (note: string) =>
  JSON.stringify({ choices: [{ message: { content: JSON.stringify({ rooms: ['living'], styleId: 'cream', area: null, note }) } }] });

const noKey = await callPlan(createHandler({}), { text: '68平两居室', styleId: 'nordic' });
if (noKey.status !== 503 || (await noKey.json()).error !== 'service_not_configured') {
  problems.push(`functions: 没配密钥应回 503 service_not_configured，得到 ${noKey.status}`);
}
const wrongMethod = await callPlan(createHandler({ apiKey: 'x' }), null, 'GET');
if (wrongMethod.status !== 405) problems.push(`functions: GET 应回 405，得到 ${wrongMethod.status}`);
const emptyText = await callPlan(createHandler({ apiKey: 'x' }), { text: '   ' });
if (emptyText.status !== 400) problems.push(`functions: 空句子应回 400，得到 ${emptyText.status}`);

const seen: { auth?: string; text?: string } = {};
const reply = {
  rooms: ['living', 'dining', 'kitchen', 'bath', 'master', 'bedroom', 'entry', 'spaceship'],
  styleId: 'cream',
  area: 68,
  note: '两居室，约 68㎡，奶油风',
};
const okRes = await callPlan(
  createHandler({ apiKey: 'test-key', fetchImpl: fakeModel(JSON.stringify(reply), seen) }),
  { text: '68平两居室，奶油风', styleId: 'nordic' },
);
const okBody = await okRes.json();
if (okRes.status !== 200 || okBody.ok !== true) problems.push(`functions: 正常请求没通过（${okRes.status}）`);
if (okBody.rooms?.length !== 8 || !okBody.rooms?.includes('hall')) problems.push(`functions: 未知房间该被丢掉、整户该补一条过道，得到 ${okBody.rooms?.length} 个`);
if (okBody.styleId !== 'cream' || okBody.area !== 68 || okBody.note !== reply.note) problems.push('functions: 模型字段没原样带回');
if (seen.auth !== 'Bearer test-key') problems.push(`functions: 密钥没进 Authorization（${seen.auth ?? '空'}）`);
if (!seen.text?.includes('68平两居室，奶油风')) problems.push('functions: 用户句子没送进模型');

const noBedRes = await callPlan(
  createHandler({
    apiKey: 'k',
    fetchImpl: fakeModel(JSON.stringify({ rooms: ['living', 'dining', 'kitchen', 'bath', 'entry'], styleId: 'nordic' })),
  }),
  { text: '68平两居室' },
);
const noBed = await noBedRes.json();
const bedCount = (noBed.rooms ?? []).filter((r: string) => ['master', 'bedroom', 'kids'].includes(r)).length;
if (noBedRes.status !== 200 || bedCount !== 2) problems.push(`functions: 两居室只给了 ${bedCount} 间卧室，兜底没生效`);

const junkRes = await callPlan(createHandler({ apiKey: 'k', fetchImpl: fakeModel('我不太明白') }), { text: '随便' });if (junkRes.status !== 502 || (await junkRes.json()).error !== 'invalid_model_output') {
  problems.push(`functions: 模型乱答应回 502 invalid_model_output，得到 ${junkRes.status}`);
}
const downRes = await callPlan(
  createHandler({
    apiKey: 'k',
    fetchImpl: (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch,
  }),
  { text: '随便' },
);
if (downRes.status !== 502 || (await downRes.json()).error !== 'upstream_failed') {
  problems.push(`functions: 上游 500 应回 502 upstream_failed，得到 ${downRes.status}`);
}

// 国内主、国际站备用：只在该换区域时换，顺序和密钥都要对
{
  const failover = routed((url) =>
    url.includes('dashscope-intl') ? new Response(modelContent('国际备用'), { status: 200 }) : new Response('boom', { status: 500 }),
  );
  const res = await callPlan(
    createHandler({ apiKey: 'cn-key', fallbackApiKey: 'intl-key', fetchImpl: failover.fetchImpl }),
    { text: '奶油风的客厅' },
  );
  const body = await res.json();
  if (res.status !== 200 || body.note !== '国际备用') problems.push(`functions: 国内 500 时没回退国际站（${res.status}）`);
  if (failover.calls.length !== 2 || !failover.calls[0].url.includes('dashscope.aliyuncs.com') || !failover.calls[1].url.includes('dashscope-intl.aliyuncs.com')) {
    problems.push(`functions: 回退顺序应为国内→国际，实际 ${failover.calls.map((c) => c.url).join(' | ') || '没有请求'}`);
  }
  if (failover.calls[0]?.auth !== 'Bearer cn-key' || failover.calls[1]?.auth !== 'Bearer intl-key') {
    problems.push('functions: 两个区域应各用各的密钥');
  }

  const authFallback = routed((url) =>
    url.includes('dashscope-intl') ? new Response(modelContent('国际站'), { status: 200 }) : new Response('nope', { status: 401 }),
  );
  const authRes = await callPlan(createHandler({ apiKey: 'only-key', fetchImpl: authFallback.fetchImpl }), { text: '客厅' });
  if (authRes.status !== 200 || authFallback.calls.length !== 2 || authFallback.calls[1]?.auth !== 'Bearer only-key') {
    problems.push('functions: 没配国际密钥时应复用国内密钥，401 也应允许换区域');
  }

  const net = routed((url) => {
    if (url.includes('dashscope-intl')) return new Response(modelContent('换网成功'), { status: 200 });
    throw new Error('ECONNRESET');
  });
  const netRes = await callPlan(createHandler({ apiKey: 'k', fetchImpl: net.fetchImpl }), { text: '客厅' });
  if (netRes.status !== 200 || net.calls.length !== 2) problems.push('functions: 网络错误时应回退国际站');

  const junkFallback = routed((url) =>
    url.includes('dashscope-intl')
      ? new Response(modelContent('重试可用'), { status: 200 })
      : new Response(JSON.stringify({ choices: [{ message: { content: '我不太明白' } }] }), { status: 200 }),
  );
  const junkRes2 = await callPlan(createHandler({ apiKey: 'k', fetchImpl: junkFallback.fetchImpl }), { text: '客厅' });
  if (junkRes2.status !== 200 || junkFallback.calls.length !== 2) problems.push('functions: 内容不可用时应换区域再试');

  const bad = routed(() => new Response('bad', { status: 400 }));
  const badRes = await callPlan(createHandler({ apiKey: 'k', fetchImpl: bad.fetchImpl }), { text: '客厅' });
  if (badRes.status !== 502 || (await badRes.json()).status !== 400 || bad.calls.length !== 1) {
    problems.push('functions: 400 属于请求错误，应立即失败、不该重试国际站');
  }

  const single = routed(() => new Response('boom', { status: 500 }));
  const singleRes = await callPlan(createHandler({ apiKey: 'k', fallbackEndpoint: null, fetchImpl: single.fetchImpl }), { text: '客厅' });
  if (singleRes.status !== 502 || single.calls.length !== 1) problems.push('functions: fallbackEndpoint 为 null 时不该发第二次请求');
  console.log('  一句话生成后端：国内优先，网络/超时/401/限流/5xx/坏内容时回退国际站，请求错误不重试，区域密钥互不影响');
}

const assembled = assemble(okBody.rooms, okBody.area, okBody.styleId, okBody.note);
const assembledHalls = assembled?.modules.filter((m) => m.sampleId.startsWith('hall-')).length ?? 0;
const assembledArea = (assembled?.modules ?? []).reduce((sum, m) => {
  const s = getSample(m.sampleId);
  return sum + (s ? s.size[0] * s.size[1] : 0);
}, 0);
const shownArea = assembled?.note.match(/([\d.]+)\s*㎡/)?.[1];
const assembledTypes = assembled?.modules.map((m) => getSample(m.sampleId)!.type) ?? [];
const requiredTypes = (okBody.rooms as RoomType[]).filter((t) => t !== 'hall' && !(t === 'dining' && okBody.area < 75));
if (!assembled || !assembledHalls || assembled.styleId !== 'cream' || requiredTypes.some((t) =>
  assembledTypes.filter((type) => type === t).length !== requiredTypes.filter((type) => type === t).length)) {
  problems.push('functions: 模型方案缺少必需房间、卧室数量不对或没有过道');
} else if (!shownArea || Math.abs(Number(shownArea) - assembledArea) > 0.2) {
  // 模型常把用户说的面积原样写进说明，必须改成实际拼出来的面积
  problems.push(`functions: 说明面积 ${shownArea ?? '无'} 和实际 ${assembledArea.toFixed(1)} 不一致`);
}
console.log(`  后端方案 → ${assembled?.modules.length} 个房间 · ${assembled?.styleId}`);

if (problems.length) {
  console.log(`发现 ${problems.length} 个问题：`);
  for (const p of problems) console.log('  - ' + p);
  process.exitCode = 1;
} else {
  console.log('自检通过：家具不出界、家具不叠放、房间不重叠、门窗在墙内、生成与分享链接可用。');
}
