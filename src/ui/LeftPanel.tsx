import { useEffect, useRef, useState } from 'react';
import { houseTemplates } from '../data/houseTemplates';
import { areaOf, getSample, roomSamples, roomTypes, samplesByType } from '../data/roomSamples';
import type { RoomType } from '../types';
import { useScene } from '../store/useScene';
import { Icon, roomTypeIcon } from './icons';
import { PlanThumb } from './PlanThumb';
import { ResponsivePanel, type Density, type RailItem } from './ResponsivePanel';

const templateArea = (t: (typeof houseTemplates)[number]) =>
  t.modules.reduce((sum, m) => {
    const s = getSample(m.sampleId);
    return sum + (s ? areaOf(s) : 0);
  }, 0);

const ALL_GROUP = '全部';
const groups = [ALL_GROUP, ...Array.from(new Set(roomTypes.map((t) => t.group)))];
const sampleCount = roomSamples.length;
const showroomTemplates = [...houseTemplates].sort((a, b) => Number(b.id === 'two-bed') - Number(a.id === 'two-bed'));

interface Props {
  density: Density;
  open: boolean;
  onToggle: (side: 'left' | 'right') => void;
}

/** 左侧：房间类型库。挑一个成品样例，再到画布上点一下就放下来 */
export function LeftPanel({ density, open, onToggle }: Props) {
  const [group, setGroup] = useState(ALL_GROUP);
  const [type, setType] = useState<RoomType | 'all'>('all');
  const pendingSampleId = useScene((s) => s.pendingSampleId);
  const setPendingSample = useScene((s) => s.setPendingSample);
  const loadTemplate = useScene((s) => s.loadTemplate);
  const samplesRef = useRef<HTMLDivElement>(null);
  const templatesRef = useRef<HTMLElement>(null);
  /** 从图标栏点进来时想落到哪一段：样板间顶部，还是某个分类的样例 */
  const railPick = useRef<'top' | 'type' | null>(null);

  // 点图标要直接看到那一类；只展开面板、让用户自己往下找等于没跳
  useEffect(() => {
    const pick = railPick.current;
    if (!open || !pick) return;
    railPick.current = null;
    const node = pick === 'top' ? templatesRef.current : samplesRef.current;
    node?.scrollIntoView({ block: 'start' });
  }, [open]);

  /** 点样板间：载入整套户型并在装配视角下自动看全（想进屋再点「走进去」） */
  const enterShowroom = (id: string) => {
    loadTemplate(id);
    // 窄屏上抽屉盖住整块画布：点完先让开，方便一眼看全整套户型
    if (density === 'drawer') onToggle('left');
  };

  const typesInGroup = group === ALL_GROUP ? roomTypes : roomTypes.filter((t) => t.group === group);
  const samples =
    type === 'all'
      ? group === ALL_GROUP
        ? roomSamples
        : roomSamples.filter((s) => typesInGroup.some((t) => t.id === s.type))
      : samplesByType(type);

  const pickType = (t: RoomType | 'all') => {
    if (t === 'all') {
      setGroup(ALL_GROUP);
      setType('all');
      return;
    }
    const owner = roomTypes.find((x) => x.id === t);
    if (owner) setGroup(owner.group);
    setType(t);
  };

  // 图标栏只在收起态出现，所以点任意一项都要顺手展开面板
  const rail: RailItem[] = [
    {
      id: 'templates',
      icon: 'template',
      label: '样板间',
      hint: `${houseTemplates.length} 套`,
      onSelect: () => {
        railPick.current = 'top';
        onToggle('left');
      },
    },
    ...roomTypes.map<RailItem>((t) => ({
      id: t.id,
      icon: roomTypeIcon[t.id],
      label: t.label,
      hint: `${samplesByType(t.id).length} 个方案`,
      on: open && type === t.id,
      onSelect: () => {
        railPick.current = 'type';
        pickType(t.id);
        if (!open) onToggle('left');
      },
    })),
  ];

  return (
    <ResponsivePanel
      side="left"
      density={density}
      open={open}
      onToggle={onToggle}
      title="房间库"
      railLabel="房间库"
      rail={rail}
      footer={
        pendingSampleId
          ? '移动鼠标到画布上预览，点一下放下。Esc 取消。'
          : '点样板间先看全整套户型；挑单间样例则到画布上点一下放下。'
      }
    >
      <section ref={templatesRef} className="mb-5">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-label font-semibold text-muted">样板间</h3>
          <span className="text-micro text-hint">点一套看全整户</span>
        </div>
        <div className="flex flex-col gap-1.5">
          {showroomTemplates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => enterShowroom(t.id)}
              className="card tap flex items-center gap-2.5 px-2 py-2 text-left"
            >
              <PlanThumb
                template={t}
                className={`h-14 w-14 shrink-0 rounded-md bg-white/[0.06] text-hint ${
                  t.modules.length ? '' : 'opacity-60'
                }`}
              />
              <span className="min-w-0">
                <span className="flex items-baseline gap-1.5">
                  <span className="text-body text-ink">{t.name}</span>
                  <span className="shrink-0 text-micro text-hint tabular-nums">{templateArea(t).toFixed(0)}㎡</span>
                </span>
                <span className="mt-0.5 block text-micro leading-relaxed text-faint">{t.tagline}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-label font-semibold text-muted">按区域挑房间</h3>
          <span className="text-micro text-hint tabular-nums">{roomTypes.length} 类 · {sampleCount} 个方案</span>
        </div>

        <div
          role="tablist"
          aria-label="房间分区"
          className="mb-2 flex gap-1 rounded-xl bg-white/5 p-1"
        >
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              onClick={() => {
                setGroup(g);
                if (g === ALL_GROUP) {
                  setType('all');
                } else {
                  setType('all');
                }
              }}
              className={`tap-tight flex-1 rounded-lg px-2 py-1.5 text-label transition-colors duration-150 ${
                group === g ? 'bg-white/16 text-ink' : 'text-faint hover:bg-white/8 hover:text-ink'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="mb-3 grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => setType('all')}
            aria-pressed={type === 'all'}
            className={`tap-tight flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-label transition-colors duration-150 ${
              type === 'all' ? 'bg-white/16 text-ink' : 'text-faint hover:bg-white/8 hover:text-ink'
            }`}
          >
            <Icon name="template" className="h-[17px] w-[17px] shrink-0" />
            <span className="truncate">全部房型</span>
            <span className={`ml-auto text-micro tabular-nums ${type === 'all' ? 'text-muted' : 'text-hint'}`}>
              {group === ALL_GROUP ? sampleCount : roomSamples.filter((s) => typesInGroup.some((t) => t.id === s.type)).length}
            </span>
          </button>
          {typesInGroup.map((t) => {
            const active = type === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setType(t.id)}
                aria-pressed={active}
                className={`tap-tight flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-label transition-colors duration-150 ${
                  active ? 'bg-white/16 text-ink' : 'text-faint hover:bg-white/8 hover:text-ink'
                }`}
              >
                <Icon name={roomTypeIcon[t.id]} className="h-[17px] w-[17px] shrink-0" />
                <span className="truncate">{t.label}</span>
                <span className={`ml-auto text-micro tabular-nums ${active ? 'text-muted' : 'text-hint'}`}>{samplesByType(t.id).length}</span>
              </button>
            );
          })}
        </div>

        <div ref={samplesRef} className="scroll-mt-1">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <h4 className="text-label font-semibold text-muted">
              {type === 'all' ? (group === ALL_GROUP ? '全部房间' : `${group}全部`) : roomTypes.find((t) => t.id === type)?.label ?? '房间'}样例
            </h4>
            <span className="text-micro text-hint tabular-nums">{samples.length} 个方案</span>
          </div>
          <div className="flex flex-col gap-1.5">
          {samples.map((s) => {
            const active = pendingSampleId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setPendingSample(active ? null : s.id)}
                aria-pressed={active}
                className={`card tap px-3 py-2.5 text-left ${active ? 'card-on' : ''}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-body text-ink">{s.name}</span>
                  <span className="shrink-0 text-label text-muted tabular-nums">{areaOf(s).toFixed(1)}㎡</span>
                </div>
                <div className="mt-0.5 text-micro leading-relaxed text-faint">{s.blurb}</div>
                <div className="mt-1.5 flex gap-1.5 text-micro text-muted tabular-nums">
                  <span className="chip px-1.5 py-0.5">
                    {s.size[0]}×{s.size[1]}m
                  </span>
                  <span className="chip px-1.5 py-0.5">{s.furniture.length} 件家具</span>
                </div>
              </button>
            );
          })}
          </div>
        </div>
      </section>
    </ResponsivePanel>
  );
}
