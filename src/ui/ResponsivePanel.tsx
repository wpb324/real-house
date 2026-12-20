import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './icons';

export type Density = 'panel' | 'rail' | 'drawer';
export type PanelSide = 'left' | 'right';

const RAIL = '(min-width: 1180px)';
const DRAWER = '(min-width: 780px)';

/** 内容驱动的三档密度：≥1180 双栏全开，780–1180 收成图标栏，<780 画布独占 + 底部抽屉 */
export function useDensity(): Density {
  const read = (): Density =>
    matchMedia(RAIL).matches ? 'panel' : matchMedia(DRAWER).matches ? 'rail' : 'drawer';
  const [density, setDensity] = useState(read);

  useEffect(() => {
    const on = () => setDensity(read());
    const a = matchMedia(RAIL);
    const b = matchMedia(DRAWER);
    a.addEventListener('change', on);
    b.addEventListener('change', on);
    return () => {
      a.removeEventListener('change', on);
      b.removeEventListener('change', on);
    };
  }, []);

  return density;
}

export interface RailItem {
  id: string;
  icon: IconName;
  label: string;
  hint?: string;
  on?: boolean;
  onSelect: () => void;
}

export interface PanelProps {
  side: PanelSide;
  density: Density;
  open: boolean;
  onToggle: (side: PanelSide) => void;
  title: string;
  /** 收起态图标栏顶部的小标签；点它也能展开面板 */
  railLabel?: string;
  rail: RailItem[];
  /** 标题下固定的工具条（标签页切换等），不随内容滚动 */
  toolbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

function Rail({
  side,
  items,
  label,
  onExpand,
}: {
  side: PanelSide;
  items: RailItem[];
  label?: string;
  onExpand: () => void;
}) {
  /** 图标只有图形，悬停/聚焦立刻给名称，不等原生 title 那一秒 */
  const [tip, setTip] = useState<{ label: string; hint?: string; top: number; left: number } | null>(null);
  const leftward = side === 'right';
  const showTip = (el: HTMLElement, it: RailItem) => {
    const r = el.getBoundingClientRect();
    setTip({ label: it.label, hint: it.hint, top: r.top + r.height / 2, left: leftward ? r.left - 8 : r.right + 8 });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center">
      {label && (
        <button
          type="button"
          onClick={onExpand}
          title={`展开${label}`}
          className="mt-2 mb-1 shrink-0 rounded-md px-1.5 py-1 text-micro text-hint transition-colors duration-150 hover:bg-white/8 hover:text-ink"
        >
          {label}
        </button>
      )}
      <div
        className="scroll-thin flex w-full min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-2"
        onScroll={() => setTip(null)}
      >
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            aria-label={it.label}
            aria-pressed={it.on}
            onClick={it.onSelect}
            onPointerEnter={(e) => showTip(e.currentTarget, it)}
            onPointerLeave={() => setTip(null)}
            onFocus={(e) => showTip(e.currentTarget, it)}
            onBlur={() => setTip(null)}
            className={`rail-btn tap-tight ${it.on ? 'rail-btn-on' : ''}`}
          >
            <Icon name={it.icon} />
          </button>
        ))}
        {items.length === 0 && <div className="px-2 py-3 text-center text-micro text-faint">无可选项</div>}
        <span className="sr-only">{side === 'left' ? '左侧房间库已收起' : '右侧调整面板已收起'}</span>
      </div>
      {tip &&
        createPortal(
          <div
            role="tooltip"
            style={{
              top: tip.top,
              left: tip.left,
              transform: `translate(${leftward ? '-100%' : '0'}, -50%)`,
            }}
            className="pointer-events-none fixed z-[60] whitespace-nowrap rounded-md border border-hairline bg-[var(--color-panel)] px-2 py-1 text-micro text-ink shadow-lg"
          >
            {tip.label}
            {tip.hint && <span className="ml-1 text-hint">{tip.hint}</span>}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function ResponsivePanel({
  side,
  density,
  open,
  onToggle,
  title,
  railLabel,
  rail,
  toolbar,
  footer,
  children,
}: PanelProps) {
  const Header = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-3 py-2.5">
      <h2 className="text-label font-semibold tracking-wide text-muted">{title}</h2>
      <button
        type="button"
        onClick={() => onToggle(side)}
        title={density === 'drawer' ? '关闭面板' : '收起面板，只留图标'}
        aria-label={density === 'drawer' ? `关闭${title}` : `收起${title}`}
        className={`${density === 'drawer' ? 'tap -mr-1 h-9 min-w-11' : 'tap-tight -mr-1 h-7 w-7'} flex items-center justify-center rounded-lg text-faint transition-colors duration-150 hover:bg-white/10 hover:text-ink`}
      >
        <Icon name={density === 'drawer' ? 'close' : side === 'left' ? 'chevronLeft' : 'chevronRight'} className="h-4 w-4" />
      </button>
    </div>
  );

  const Body = (
    <>
      {Header}
      {toolbar && <div className="shrink-0 border-b border-hairline px-3 py-2">{toolbar}</div>}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 py-3">{children}</div>
      {footer && <div className="shrink-0 border-t border-hairline px-3 py-2 text-micro leading-relaxed text-faint">{footer}</div>}
    </>
  );

  if (density === 'drawer') {
    if (!open) return null;
    return (
      <div className="fixed inset-0 z-40">
        <button
          type="button"
          aria-label="关闭面板"
          onClick={() => onToggle(side)}
          className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        />
        <aside className="panel pointer-events-auto absolute inset-x-2 top-14 bottom-[calc(env(safe-area-inset-bottom)_+_3.25rem)] flex flex-col overflow-hidden">
          {Body}
        </aside>
      </div>
    );
  }

  // 宽屏不再用 flex 占宽：面板浮在画布上，收起时只留一列图标
  const anchor = side === 'left' ? 'left-3' : 'right-3';

  if (!open) {
    return (
      <aside
        className={`panel pointer-events-auto absolute top-3 z-30 ${anchor} flex max-h-[calc(100%-1.5rem)] w-rail flex-col overflow-hidden`}
        aria-label={`${title}（已收起）`}
      >
        <Rail side={side} items={rail} label={railLabel} onExpand={() => onToggle(side)} />
      </aside>
    );
  }

  return (
    <aside
      className={`panel pointer-events-auto absolute inset-y-3 z-30 ${anchor} flex w-panel flex-col overflow-hidden`}
      aria-label={title}
    >
      {Body}
    </aside>
  );
}
