import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Viewport } from './three/Viewport';
import { RoomIndex } from './three/RoomLabels';
import { LeftPanel } from './ui/LeftPanel';
import { RightPanel } from './ui/RightPanel';
import { Toolbar } from './ui/Toolbar';
import { AiBar } from './ui/AiBar';
import { Icon, type IconName } from './ui/icons';
import { useDensity, type PanelSide } from './ui/ResponsivePanel';
import { conflictingModules, useScene } from './store/useScene';
import { getSample } from './data/roomSamples';
import { getStyle } from './data/styles';
import { decodeScene } from './lib/share';

/** 画布是透明的，导出时要自己把舞台底色铺回去，否则分享的 PNG 背景全空 */
function shoot() {
  const canvas = document.querySelector('canvas');
  if (!canvas) return;
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return;
  const { bg, base } = getStyle(useScene.getState().styleId).mood;
  const grad = ctx.createRadialGradient(
    out.width * 0.5,
    out.height * 0.42,
    0,
    out.width * 0.5,
    out.height * 0.42,
    out.width * 0.78,
  );
  grad.addColorStop(0, base);
  grad.addColorStop(1, bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  const a = document.createElement('a');
  a.href = out.toDataURL('image/png');
  a.download = `住进去看看-${Date.now()}.png`;
  a.click();
}

function useKeyboard(onPanel: (side: PanelSide) => void, closeDrawer?: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const s = useScene.getState();
      const k = e.key.toLowerCase();

      if (e.key === 'Escape') {
        const busy = s.pendingSampleId || s.pendingSpecId || s.selectedItemId || (s.viewMode !== 'walk' && s.selectedModuleId);
        s.setPendingSample(null);
        s.setPendingItem(null);
        s.selectItem(null);
        // 抽屉是覆盖层，没有东西可取消时 Esc 就负责关掉它
        if (!busy) closeDrawer?.();
        return;
      }
      // 拖动进行中：这几个键会提前结束事务，松手后剩下的移动就不记历史了
      if (s.editing && (k === 'r' || e.key === 'Delete' || e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y'))))
        return;
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
        }
        if (k === 'y') {
          e.preventDefault();
          s.redo();
        }
        return;
      }
      if (e.key === '[') {
        onPanel('left');
        return;
      }
      if (e.key === ']') {
        onPanel('right');
        return;
      }
      if (k === 'f') {
        s.requestFit();
        return;
      }
      if (k === 'v') {
        s.setViewMode(s.viewMode === 'doll' ? 'walk' : 'doll');
        return;
      }
      if (k === 'r') {
        if (s.selectedItemId) s.rotateItem(s.selectedItemId, Math.PI / 2);
        else if (s.selectedModuleId) s.rotateModule(s.selectedModuleId, Math.PI / 2);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.selectedItemId) s.removeItem(s.selectedItemId);
        else if (s.selectedModuleId) s.removeModule(s.selectedModuleId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onPanel, closeDrawer]);
}

function StatusBar() {
  const modules = useScene((s) => s.modules);
  const targetArea = useScene((s) => s.targetArea);
  const showAllLabels = useScene((s) => s.showAllLabels);
  const toggleAllLabels = useScene((s) => s.toggleAllLabels);
  const conflicts = useMemo(() => conflictingModules(modules).size, [modules]);
  const area = modules.reduce((sum, m) => {
    const sample = getSample(m.sampleId);
    return sum + (sample ? sample.size[0] * sample.size[1] : 0);
  }, 0);

  return (
    <div className="status-panel panel pointer-events-none flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-label text-muted">
      <span className="whitespace-nowrap tabular-nums">{modules.length} 个房间</span>
      {targetArea !== null && <span className="whitespace-nowrap tabular-nums">目标 {targetArea}㎡</span>}
      <span className="whitespace-nowrap tabular-nums text-ink">实际 {area.toFixed(1)}㎡</span>
      {conflicts > 0 && (
        <>
          <span className="h-3 w-px bg-white/15" />
          <span className="text-danger">{conflicts} 个房间叠在一起</span>
        </>
      )}
      <span className="h-3 w-px bg-white/15" />
      <div className="room-controls contents">
        <button
          type="button"
          onClick={toggleAllLabels}
          aria-pressed={showAllLabels}
          title={showAllLabels ? '只留选中或鼠标扫过的房间名' : '把所有房间名一起打开'}
          className={`chip tap-tight pointer-events-auto shrink-0 px-2 py-0.5 text-label ${
            showAllLabels ? 'chip-on text-ink' : 'text-muted hover:text-ink'
          }`}
        >
          全部房间名
        </button>
        <RoomIndex />
      </div>
      {modules.length > 0 && <span className="area-explanation basis-full text-micro">按固定尺寸样例拼装，面积为近似值</span>}
    </div>
  );
}

function PendingHint() {
  const pendingSampleId = useScene((s) => s.pendingSampleId);
  const pendingSpecId = useScene((s) => s.pendingSpecId);
  const sample = pendingSampleId ? getSample(pendingSampleId) : null;
  if (!sample && !pendingSpecId) return null;

  return (
    <div className="panel pointer-events-none px-3 py-1.5 text-label text-ink">
      {sample ? `正在放置「${sample.name}」— 在画布空地上点一下` : '正在放家具 — 在房间中点击，蓝色可放 / 红色放不下（Esc 取消）'}
    </div>
  );
}

/** 拖动时点明现在动的是房间还是家具、落在哪；松手后原地变成「撤销」入口 */
function EditHint() {
  const dragLabel = useScene((s) => s.dragLabel);
  const dragKind = useScene((s) => s.dragKind);
  const lastAction = useScene((s) => s.lastAction);
  const placementError = useScene((s) => s.placementError);
  const [settled, setSettled] = useState<{ label: string; at: number } | null>(null);

  useEffect(() => {
    if (!lastAction) {
      setSettled(null);
      return;
    }
    setSettled(lastAction);
    const timer = window.setTimeout(() => setSettled(null), 4000);
    return () => window.clearTimeout(timer);
  }, [lastAction]);

  useEffect(() => {
    if (!placementError) return;
    setSettled(null);
    const timer = window.setTimeout(() => useScene.setState({ placementError: null }), 4000);
    return () => window.clearTimeout(timer);
  }, [placementError]);

  if (placementError) {
    return (
      <div role="alert" className="panel pointer-events-none max-w-full px-3 py-2 text-center text-label text-red-300">
        {placementError.message}
      </div>
    );
  }
  if (dragLabel) {
    return (
      <div role="status" className="panel pointer-events-none flex items-center gap-1.5 px-2.5 py-1 text-label text-ink">
        <Icon name="fit" className="h-3.5 w-3.5 text-accent" />
        {dragKind ? `正在${dragLabel}` : dragLabel}
      </div>
    );
  }
  if (!settled) return null;
  return (
    <div role="status" className="panel pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 text-label text-ink">
      <span className="max-w-[46vw] truncate">{settled.label}</span>
      <button
        type="button"
        onClick={() => useScene.getState().undo()}
        className="tap-tight shrink-0 rounded-md px-1.5 py-0.5 text-label text-accent hover:bg-white/10"
      >
        撤销
      </button>
    </div>
  );
}

/** 漫游时给一条「怎么出去」的明路：窄屏下工具栏只剩图标，光靠它不知道怎么能退回来 */
function WalkHint() {
  const viewMode = useScene((s) => s.viewMode);
  const modules = useScene((s) => s.modules);
  const selectedModuleId = useScene((s) => s.selectedModuleId);
  const setViewMode = useScene((s) => s.setViewMode);
  if (viewMode !== 'walk') return null;

  const module = modules.find((m) => m.id === selectedModuleId) ?? null;
  const sample = module ? getSample(module.sampleId) : null;

  return (
    <div className="panel pointer-events-auto flex items-center gap-2 px-2 py-1.5 text-label text-ink">
      <span className="truncate">
        {sample ? (
          <>
            站在「{sample.name}」里
            <span className="@max-[760px]:hidden"> · 拖动转视角，WASD 走动，穿门能去隔壁</span>
          </>
        ) : (
          '还没有房间可站，先去装配模式拼一间'
        )}
      </span>
      <button
        type="button"
        onClick={() => setViewMode('doll')}
        className="chip tap-tight shrink-0 px-2 py-1 text-ink"
      >
        退出来
      </button>
    </div>
  );
}

function useHashBootstrap() {
  useLayoutEffect(() => {
    const saved = decodeScene(location.hash);
    if (saved) useScene.getState().hydrate(saved.modules, saved.styleId, saved.items);
  }, []);
}

function DrawerTab({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`tap flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-micro transition-colors duration-150 ${
        active ? 'bg-white/14 text-ink' : 'text-faint hover:bg-white/8 hover:text-ink'
      }`}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
}

export default function App() {
  const density = useDensity();
  const mood = useScene((s) => getStyle(s.styleId).mood);
  const selectedItemId = useScene((s) => s.selectedItemId);
  // 宽屏默认只开房间库，右侧留一列图标：画布不被两张常驻面板挤窄
  const [open, setOpen] = useState<Record<PanelSide, boolean>>({ left: true, right: false });

  // 每过一道断点重新给一次默认开合，之后由用户自己决定
  useEffect(() => {
    setOpen(density === 'panel' ? { left: true, right: false } : { left: false, right: false });
  }, [density]);

  // 点中家具就把 Inspector 浮出来；房间库先让开，别两边一起压住画布
  const prevItemId = useRef<string | null>(null);
  useEffect(() => {
    if (density === 'panel' && selectedItemId && selectedItemId !== prevItemId.current) {
      setOpen((o) => (o.right && !o.left ? o : { left: false, right: true }));
    }
    prevItemId.current = selectedItemId;
  }, [selectedItemId, density]);

  // 浮层实际占掉的宽度：面板 288+12，收起后的图标栏 52+12
  const insetLeft = density === 'drawer' ? 0 : open.left ? 300 : 64;
  const insetRight = density === 'drawer' ? 0 : open.right ? 300 : 64;
  const statusRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [verticalInsets, setVerticalInsets] = useState({ top: 0, bottom: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      const top = Math.ceil(statusRef.current?.getBoundingClientRect().height ?? 0) + 12;
      const bottom = Math.ceil(toolbarRef.current?.getBoundingClientRect().height ?? 0) + 12;
      setVerticalInsets((prev) => prev.top === top && prev.bottom === bottom ? prev : { top, bottom });
    };
    const observer = new ResizeObserver(measure);
    if (statusRef.current) observer.observe(statusRef.current);
    if (toolbarRef.current) observer.observe(toolbarRef.current);
    measure();
    return () => observer.disconnect();
  }, []);

  const toggle = useCallback(
    (side: PanelSide) =>
      setOpen((o) => {
        const next = !o[side];
        return density === 'drawer' ? { left: false, right: false, [side]: next } : { ...o, [side]: next };
      }),
    [density],
  );

  const closeDrawer = useCallback(() => {
    setOpen((o) => (o.left || o.right ? { left: false, right: false } : o));
  }, []);

  useKeyboard(toggle, density === 'drawer' ? closeDrawer : undefined);
  useHashBootstrap();

  return (
    <div className="shell flex h-full flex-col gap-2 sm:gap-3">
      <header className="@container flex shrink-0 items-center gap-3 px-1 @max-[640px]:gap-2 @max-[640px]:px-0.5">
        <div className="shrink-0">
          <h1 className="text-title font-semibold text-ink">住进去看看</h1>
          <p className="text-micro text-faint @max-[640px]:hidden">布置你的家，走进去看看</p>
        </div>
        <AiBar />
        <p className="hidden shrink-0 text-right text-micro leading-relaxed text-faint rail:block">
          空白处拖动 360° 看 · 滚轮缩放 · 地板拖房间 · 双击旋转 · 右键家具删除
          <br />
          WASD / 方向键 移动视角 · F 看全 · V 切换视角 · [ ] 收起侧栏
        </p>
      </header>

      <main className="relative min-h-0 flex-1">
        <section
          className="stage relative h-full w-full overflow-hidden rounded-panel border border-hairline"
          style={
            {
              '--stage-bg': mood.bg,
              '--stage-lit': mood.base,
              '--stage-sky': mood.sky,
              '--stage-inset-left': `${insetLeft}px`,
              '--stage-inset-right': `${insetRight}px`,
            } as CSSProperties
          }
        >
          <Viewport insetLeft={insetLeft} insetRight={insetRight} insetTop={verticalInsets.top} insetBottom={verticalInsets.bottom} />
          <div className="stage-shade" />
          <div className="stage-grain" />
          <div
            className="pointer-events-none @container absolute inset-0 flex flex-col items-center justify-between p-3"
            style={{ paddingLeft: insetLeft + 12, paddingRight: insetRight + 12 }}
          >
            <div ref={statusRef} className="flex w-full flex-wrap items-start justify-between gap-2" data-stage-status>
              <StatusBar />
              <div className="flex min-w-0 flex-col items-end gap-1.5">
                <PendingHint />
                <WalkHint />
              </div>
            </div>
            <div className="flex w-full flex-col items-center gap-2">
              <EditHint />
              <div ref={toolbarRef} className="flex w-full justify-center"><Toolbar onShot={shoot} /></div>
            </div>
          </div>
        </section>

        {/* 浮在画布上：主画布保持整宽，面板不再永久占一条 */}
        <LeftPanel density={density} open={open.left} onToggle={toggle} />
        <RightPanel
          density={density}
          open={open.right}
          onToggle={toggle}
          onOpenLibrary={() => setOpen((o) => (density === 'drawer' ? { left: true, right: false } : { ...o, left: true }))}
        />
      </main>

      {density === 'drawer' && (
        <nav
          aria-label="面板"
          className="panel pointer-events-auto flex shrink-0 items-stretch gap-1 p-1.5"
        >
          <DrawerTab icon="template" label="房间库" active={open.left} onClick={() => toggle('left')} />
          <DrawerTab icon="furniture" label="房间与家具" active={open.right} onClick={() => toggle('right')} />
        </nav>
      )}
    </div>
  );
}
