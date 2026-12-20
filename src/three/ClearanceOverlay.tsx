import { getSample } from '../data/roomSamples';
import { gapArea, itemClearanceRects, roomClearance, WALL_FLUSH_EPS, WALL_THICKNESS, type ClearanceRect } from '../lib/geometry';
import { useScene } from '../store/useScene';

interface Props {
  moduleId: string;
  /** 待放置的幽灵家具：也算进净宽，摆门前时门洞立刻标红 */
  extra: ClearanceRect[];
}

/**
 * 通道净宽警示区（房间本地坐标）：黄 = 缝隙窄于单人通行 0.6m，红 = 挡住门洞。
 * 只在拖动家具或等待放置时出现，松手就消失，不干扰正常浏览。
 */
export function ClearanceOverlay({ moduleId, extra }: Props) {
  const module = useScene((s) => s.modules.find((m) => m.id === moduleId));
  const items = useScene((s) => s.items);
  const dragKind = useScene((s) => s.dragKind);
  const selectedItemId = useScene((s) => s.selectedItemId);
  const walk = useScene((s) => s.viewMode) === 'walk';
  if (!module || walk) return null;
  const sample = getSample(module.sampleId);
  if (!sample) return null;
  const draggingHere =
    dragKind === 'item' && !!items.find((it) => it.id === selectedItemId && it.moduleId === moduleId);
  if (!draggingHere && !extra.length) return null;

  const blockers = [...itemClearanceRects(items, moduleId), ...extra];
  // 净宽从房间边界起算，墙厚范围内的缝隙实际在墙内，不能通行。
  const issues = roomClearance(sample, blockers)
    .filter((issue) => issue.kind !== 'wall' || issue.width > WALL_THICKNESS + WALL_FLUSH_EPS);
  if (!issues.length) return null;

  return (
    <group name={`clearance-${moduleId}`}>
      {issues.map((issue, i) => {
        const area = gapArea(sample, issue, blockers);
        if (!area) return null;
        const color = issue.kind === 'door' ? '#ef4444' : '#f59e0b';
        return (
          <mesh key={i} rotation={[-Math.PI / 2, area.rot, 0]} position={[area.x, 0.07, area.z]} raycast={() => null} renderOrder={998}>
            <planeGeometry args={[area.w, area.d]} />
            <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
          </mesh>
        );
      })}
    </group>
  );
}
