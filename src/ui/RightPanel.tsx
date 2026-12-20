import { useEffect, useRef, useState, type ReactNode } from 'react';
import { furnitureSpecs, getSpec } from '../data/furniture';
import { getSample, samplesByType } from '../data/roomSamples';
import { stylePresets } from '../data/styles';
import { materialsByRole } from '../data/materials';
import { surfacesByKind } from '../data/surfacePresets';
import { useScene } from '../store/useScene';
import type { FurnitureCategory, MaterialRole } from '../types';
import { Icon, type IconName } from './icons';
import { ResponsivePanel, type Density, type RailItem } from './ResponsivePanel';

const catLabels: Record<FurnitureCategory | 'all', string> = {
  all: '常用',
  seating: '座位',
  table: '桌几',
  storage: '收纳',
  bed: '床',
  lighting: '灯具',
  decor: '装饰',
  fixture: '洁具',
};

const roleLabels: Record<MaterialRole, string> = {
  wood: '木色',
  fabric: '布艺',
  fabricAlt: '浅布',
  accent: '点缀',
  metal: '金属',
  stone: '石料',
  green: '植物',
  wall: '墙面',
  floor: '地面',
};

const swatches = ['#e2c9a0', '#c9a27a', '#8a6a4f', '#e7e2d8', '#b6bdb4', '#7f94a8', '#3f5261', '#a5493f', '#5c7f5a', '#2c2f33'];

const CATS = Object.keys(catLabels) as (FurnitureCategory | 'all')[];

type TabId = 'furniture' | 'room' | 'whole';

const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: 'furniture', label: '家具', icon: 'furniture' },
  { id: 'room', label: '房间', icon: 'template' },
  { id: 'whole', label: '全屋', icon: 'palette' },
];

interface Props {
  density: Density;
  open: boolean;
  onToggle: (side: 'left' | 'right') => void;
  onOpenLibrary: () => void;
}

/** 右侧 Inspector：家具 / 房间 / 全屋 三页，选中什么自动翻到对应页 */
export function RightPanel({ density, open, onToggle, onOpenLibrary }: Props) {
  const [cat, setCat] = useState<FurnitureCategory | 'all'>('all');
  const [tab, setTab] = useState<TabId>('room');
  const [swapError, setSwapError] = useState<string | null>(null);
  const modules = useScene((s) => s.modules);
  const items = useScene((s) => s.items);
  const selectedModuleId = useScene((s) => s.selectedModuleId);
  const selectedItemId = useScene((s) => s.selectedItemId);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const styleId = useScene((s) => s.styleId);
  const setPendingItem = useScene((s) => s.setPendingItem);
  const selectModule = useScene((s) => s.selectModule);
  const setStyle = useScene((s) => s.setStyle);
  const swapSample = useScene((s) => s.swapSample);
  const rotateModule = useScene((s) => s.rotateModule);
  const removeModule = useScene((s) => s.removeModule);
  const rotateItem = useScene((s) => s.rotateItem);
  const duplicateItem = useScene((s) => s.duplicateItem);
  const removeItem = useScene((s) => s.removeItem);
  const setItemColor = useScene((s) => s.setItemColor);
  const setFinish = useScene((s) => s.setFinish);

  const module = modules.find((m) => m.id === selectedModuleId) ?? null;
  const sample = module ? getSample(module.sampleId) : null;
  const roomItems = module ? items.filter((it) => it.moduleId === module.id) : [];
  const item = items.find((it) => it.id === selectedItemId) ?? null;
  const itemSpec = item ? getSpec(item.specId) : null;

  useEffect(() => setSwapError(null), [module]);

  const specs = furnitureSpecs.filter((f) => (cat === 'all' ? true : f.category === cat));

  // 选中对象变了就翻到对应的页；用户手动切走后不再抢
  const lastSel = useRef<string | null>(null);
  useEffect(() => {
    const key = selectedItemId ?? selectedModuleId;
    if (key && key !== lastSel.current) setTab(selectedItemId ? 'furniture' : 'room');
    lastSel.current = key;
  }, [selectedItemId, selectedModuleId]);

  const rail: RailItem[] = TABS.map((t) => ({
    id: t.id,
    icon: t.icon,
    label: t.id === 'room' && sample ? `房间 · ${sample.name}` : t.label,
    on: open && tab === t.id,
    onSelect: () => {
      setTab(t.id);
      if (!open) onToggle('right');
    },
  }));

  const tabs = (
    <div role="tablist" aria-label="调整分区" className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          onClick={() => setTab(t.id)}
          className={`tap-tight flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-1.5 text-label transition-colors duration-150 ${
            tab === t.id ? 'bg-white/16 text-ink' : 'text-faint hover:bg-white/8 hover:text-ink'
          }`}
        >
          <Icon name={t.icon} className="h-3.5 w-3.5" />
          {t.label}
        </button>
      ))}
    </div>
  );

  return (
    <ResponsivePanel
      side="right"
      density={density}
      open={open}
      onToggle={onToggle}
      title={item && itemSpec ? itemSpec.name : sample ? sample.name : '房间与家具'}
      railLabel="调整"
      rail={rail}
      toolbar={tabs}
    >
      {tab === 'furniture' && (
        <>
          {item && itemSpec ? (
            <section className="mb-4 rounded-xl border border-accent/45 bg-accent/8 p-2.5">
              <h3 className="mb-1.5 text-label font-semibold text-ink">选中：{itemSpec.name}</h3>
              {itemSpec.model && <p className="mb-2 text-micro text-faint">真实模型 · 保留原始纹理与材质{itemSpec.roles.length === 1 ? '，支持统一染色' : itemSpec.roles.length > 1 ? '，可按部位染色' : '，保留原始配色'}。</p>}
              <div className="mb-2.5 flex gap-1.5">
                <MiniBtn onClick={() => rotateItem(item.id, Math.PI / 2)}>旋转</MiniBtn>
                <MiniBtn onClick={() => duplicateItem(item.id)}>复制</MiniBtn>
                <MiniBtn onClick={() => removeItem(item.id)} danger>
                  删除
                </MiniBtn>
              </div>
              {itemSpec.roles.map((role) => {
                const cards = materialsByRole[role] ?? [];
                const swatchRow = (
                  <div className="flex flex-wrap gap-1.5">
                    {swatches.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setItemColor(item.id, role, c)}
                        style={{ background: c }}
                        aria-label={`${roleLabels[role]} ${c}`}
                        aria-pressed={item.colorOverride?.[role] === c}
                        className={`tap-tight swatch h-6 w-6 rounded-md border transition-colors duration-150 ${
                          item.colorOverride?.[role] === c
                            ? 'border-ink ring-1 ring-ink/70'
                            : 'border-white/20 hover:border-white/60'
                        }`}
                      />
                    ))}
                  </div>
                );
                return (
                  <div key={role} className="mb-2">
                    <div className="mb-1 flex items-center justify-between">
                      <h4 className="text-micro text-muted">{itemSpec.model && itemSpec.roles.length === 1 ? '整体色调' : roleLabels[role]}</h4>
                      {itemSpec.model && <button type="button" onClick={() => setItemColor(item.id, role, '#ffffff')} className="chip tap-tight px-2 py-0.5 text-micro text-faint" aria-label={`恢复${roleLabels[role]}原色`}>原色</button>}
                    </div>
                    {cards.length === 0 ? (
                      swatchRow
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {cards.map((card) => {
                            const active = item.colorOverride?.[role] === card.color;
                            return (
                              <button
                                key={card.id}
                                type="button"
                                onClick={() => setItemColor(item.id, role, card.color)}
                                aria-pressed={active}
                                aria-label={`${roleLabels[role]} ${card.name}`}
                                className={`tap-tight flex items-center gap-1.5 rounded-lg border px-2 py-1 text-micro transition-colors duration-150 ${
                                  active
                                    ? 'border-ink bg-white/12 text-ink'
                                    : 'border-white/15 text-muted hover:border-white/45 hover:text-ink'
                                }`}
                              >
                                <span
                                  className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                                  style={{ background: card.color }}
                                />
                                {card.name}
                              </button>
                            );
                          })}
                        </div>
                        <details className="mt-1">
                          <summary className="cursor-pointer text-micro text-hint hover:text-muted">更多颜色</summary>
                          <div className="mt-1.5">{swatchRow}</div>
                        </details>
                      </>
                    )}
                  </div>
                );
              })}
            </section>
          ) : (
            <p className="mb-4 rounded-xl border border-hairline bg-white/[0.03] px-3 py-2.5 text-micro leading-relaxed text-faint">
              点画布上的家具，就能在这里旋转、复制、删除和换颜色。
            </p>
          )}

          {module && sample ? (
            <section>
              <h3 className="mb-1.5 text-label font-semibold text-muted">加家具到「{sample.name}」</h3>
              <div className="mb-2 flex flex-wrap gap-1">
                {CATS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCat(c)}
                    aria-pressed={cat === c}
                    className={`chip tap-tight rounded-full px-2.5 py-1 text-label ${cat === c ? 'chip-on' : 'text-faint hover:text-ink'}`}
                  >
                    {catLabels[c]}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {specs.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPendingItem(pendingSpecId === f.id ? null : f.id)}
                    aria-pressed={pendingSpecId === f.id}
                    className={`card tap px-2 py-1.5 text-left ${pendingSpecId === f.id ? 'card-on' : ''}`}
                  >
                    <div className="truncate text-label text-ink">{f.name}</div>
                    <div className="text-micro text-faint tabular-nums">
                      {f.size[0]}×{f.size[2]}m
                      {f.model && <span className="ml-1 text-accent">实景模型</span>}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-micro leading-relaxed text-faint">
                {pendingSpecId
                  ? '在房间里点一下即可放置；靠墙的家具会自己贴墙。Esc 取消。'
                  : '挑一件家具，再到选中的房间里点击放下。'}
              </p>
            </section>
          ) : (
            <section>
              <h3 className="mb-1 text-label font-semibold text-ink">先选一个房间</h3>
              <p className="text-micro leading-relaxed text-faint">点到哪间房，家具就加到哪一间。</p>
            </section>
          )}
        </>
      )}

      {tab === 'room' && (
        <>
          {module && sample ? (
            <section>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <h3 className="text-body font-semibold text-ink">{sample.name}</h3>
                <span className="shrink-0 text-label text-muted tabular-nums">
                  {sample.size[0]}×{sample.size[1]}m · {(sample.size[0] * sample.size[1]).toFixed(1)}㎡
                </span>
              </div>
              <p className="mb-2.5 text-micro leading-relaxed text-faint">{sample.blurb}</p>
              <div className="mb-3 flex gap-1.5">
                <MiniBtn onClick={() => rotateModule(module.id, Math.PI / 2)}>旋转 90°</MiniBtn>
                <MiniBtn onClick={() => removeModule(module.id)} danger>
                  删掉房间
                </MiniBtn>
              </div>
              <h4 className="mb-1.5 text-label font-semibold text-muted">换一套布局</h4>
              <div className="flex flex-wrap gap-1.5">
                {samplesByType(sample.type).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSwapError(swapSample(module.id, s.id)
                      ? null
                      : `放不下「${s.name}」：会和相邻房间重叠，原房间已保留。`)}
                    aria-pressed={s.id === sample.id}
                    className={`chip tap-tight px-2 py-1 text-label ${s.id === sample.id ? 'chip-on' : 'text-faint hover:text-ink'}`}
                  >
                    {s.name} · {(s.size[0] * s.size[1]).toFixed(1)}㎡
                  </button>
                ))}
              </div>
              {swapError && <p role="alert" className="mt-2.5 text-label leading-relaxed text-danger">{swapError}</p>}
              <h4 className="mt-3 mb-1.5 text-label font-semibold text-muted">墙面与地板</h4>
              {(['wall', 'floor'] as const).map((surface) => {
                const current = module.finishes?.[surface] ?? null;
                const label = surface === 'wall' ? '墙面' : '地板';
                return (
                  <div key={surface} className="mb-2">
                    <div className="mb-1 text-micro text-muted">{label}</div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFinish(module.id, surface, null)}
                        aria-pressed={current === null}
                        data-finish-follow={surface}
                        className={`chip tap-tight px-2 py-1 text-label ${current === null ? 'chip-on' : 'text-faint hover:text-ink'}`}
                      >
                        跟随风格
                      </button>
                      {surfacesByKind[surface].map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setFinish(module.id, surface, p.id)}
                          aria-pressed={current === p.id}
                          aria-label={`${label} ${p.name}`}
                          data-finish={surface}
                          data-preset={p.id}
                          className={`tap-tight flex items-center gap-1.5 rounded-lg border px-2 py-1 text-micro transition-colors duration-150 ${
                            current === p.id
                              ? 'border-ink bg-white/12 text-ink'
                              : 'border-white/15 text-muted hover:border-white/45 hover:text-ink'
                          }`}
                        >
                          <span className="h-3 w-3 shrink-0 rounded-full border border-white/20" style={{ background: p.color }} />
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {roomItems.length > 0 && (
                <p className="mt-2.5 text-micro text-faint">房间里已有 {roomItems.length} 件家具，点它可选取</p>
              )}
            </section>
          ) : (
            <section>
              <h3 className="mb-1 text-label font-semibold text-ink">还没有选中房间</h3>
              <p className="mb-2.5 text-micro leading-relaxed text-faint">
                {modules.length
                  ? '点画布上的房间就能选中它，然后换布局、加家具、改配色。也可以在这里直接挑一个。'
                  : '先在左侧挑一个房间放到画布上，点选它就能换布局、加家具、改配色。'}
              </p>
              {modules.length > 0 && (
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {modules.map((m) => {
                    const s = getSample(m.sampleId);
                    return s ? (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (useScene.getState().viewMode === 'walk') useScene.getState().focusModule(m.id);
                          else selectModule(m.id);
                        }}
                        className="chip tap-tight px-2 py-1 text-label text-ink hover:text-ink"
                      >
                        {s.name}
                      </button>
                    ) : null;
                  })}
                </div>
              )}
              <button type="button" onClick={onOpenLibrary} className="chip tap-tight px-2.5 py-1.5 text-label text-ink">
                打开房间库
              </button>
            </section>
          )}
        </>
      )}

      {tab === 'whole' && (
        <section>
          <h3 className="mb-1 text-label font-semibold text-muted">整体风格</h3>
          <p className="mb-2 text-micro leading-relaxed text-faint">一套风格同时决定配色、灯光和家具材质。</p>
          <div className="flex flex-col gap-1.5">
            {stylePresets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setStyle(p.id)}
                aria-pressed={styleId === p.id}
                className={`card tap flex items-center gap-2.5 px-2.5 py-2 text-left ${styleId === p.id ? 'card-on' : ''}`}
              >
                <span className="flex shrink-0 overflow-hidden rounded-md border border-white/15">
                  {(['wood', 'fabric', 'accent', 'wall'] as MaterialRole[]).map((r) => (
                    <span key={r} className="h-6 w-3.5" style={{ background: p.palette[r] }} />
                  ))}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-label text-ink">{p.name}</span>
                  <span className="block truncate text-micro text-faint">{p.blurb}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </ResponsivePanel>
  );
}

function MiniBtn({
  children,
  onClick,
  danger,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`chip tap-tight px-2.5 py-1.5 text-label ${
        danger ? 'text-danger hover:bg-danger/15' : 'text-ink'
      }`}
    >
      {children}
    </button>
  );
}
