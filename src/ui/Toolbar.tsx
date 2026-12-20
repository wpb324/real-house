import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { decodeScene, encodeScene } from '../lib/share';
import { defaultPlanName, formatPlanTime } from '../lib/localPlans';
import { snapshotsEqual, useScene } from '../store/useScene';
import { Icon, type IconName } from './icons';

function Btn({
  onClick,
  disabled,
  children,
  active,
  danger,
  icon,
  title,
  collapse = true,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  active?: boolean;
  danger?: boolean;
  icon: IconName;
  title?: string;
  collapse?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`chip tap flex items-center gap-1.5 px-2.5 py-1.5 text-label ${
        active
          ? danger
            ? 'bg-danger/20 text-danger ring-1 ring-danger/60'
            : 'chip-on'
          : danger
            ? 'text-danger hover:bg-danger/15'
            : 'text-muted hover:text-ink'
      } disabled:pointer-events-none disabled:opacity-40`}
    >
      <Icon name={icon} className="h-4 w-4" />
      <span className={collapse ? '@max-[640px]:sr-only' : undefined}>{children}</span>
    </button>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  disabled,
  danger,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`tap flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-label transition-colors duration-150 ${
        danger ? 'text-danger hover:bg-danger/15' : 'text-ink hover:bg-white/8'
      } disabled:pointer-events-none disabled:opacity-40`}
    >
      <Icon name={icon} className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

const Sep = () => <span className="mx-0.5 h-6 w-px shrink-0 bg-white/12" />;

/**
 * 本地存档面板：保存在这台浏览器的 localStorage 里，与分享链接互不影响。
 * 恢复和删除都是即时生效的操作，都走「先点一次武装、再点确认」的两段式。
 */
function SavesMenu({ editing }: { editing: boolean }) {
  const localPlans = useScene((s) => s.localPlans);
  const [open, setOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [armed, setArmed] = useState<{ id: string; action: 'restore' | 'delete' } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const doSave = () => {
    if (editing) return;
    const label = draftName.trim() || defaultPlanName();
    useScene.getState().saveLocalPlan(label);
    setDraftName('');
    setMsg(`已存档「${label}」`);
  };

  const doRestore = (id: string) => {
    if (armed?.id !== id || armed.action !== 'restore') {
      setArmed({ id, action: 'restore' });
      return;
    }
    setArmed(null);
    const ok = useScene.getState().restoreLocalPlan(id);
    setOpen(false);
    if (!ok) {
      // 恢复失败只可能是快照解不开（旧版本格式）：借画布的错误条提醒，面板已经关了
      useScene.setState({ placementError: { message: '这条存档读不出来（可能是旧版本格式），删掉后重新存一份吧', at: Date.now() } });
    }
  };

  const doDelete = (id: string) => {
    if (armed?.id !== id || armed.action !== 'delete') {
      setArmed({ id, action: 'delete' });
      return;
    }
    setArmed(null);
    useScene.getState().deleteLocalPlan(id);
    setMsg('已删除存档');
  };

  const plans = [...localPlans].sort((a, b) => b.createdAt - a.createdAt);

  return (
    <div ref={rootRef} className="relative" data-saves-root>
      <Btn onClick={() => setOpen((v) => !v)} icon="save" active={open} title="本地存档：保存在这台浏览器里，随时恢复">
        存档
      </Btn>
      {open && (
        <div
          data-saves-panel
          className="panel absolute bottom-full left-1/2 z-50 mb-3 w-64 -translate-x-1/2 overflow-y-auto bg-black/95 p-1.5"
          style={{ maxHeight: 320 }}
        >
          <p className="px-2.5 py-2 text-label text-muted">存档保存在这台浏览器里，与分享链接互不影响；恢复会替换当前画布</p>
          <div className="flex items-center gap-1.5 px-1.5 pb-1.5">
            <input
              data-save-input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') doSave();
              }}
              maxLength={24}
              placeholder="方案名，留空自动起名"
              className="min-w-0 flex-1 rounded-lg bg-black/30 px-2 py-1.5 text-label text-ink outline-none ring-1 ring-white/10 placeholder:text-faint focus:ring-accent/60"
            />
            <button
              type="button"
              data-save-btn
              onClick={doSave}
              disabled={editing}
              className="chip tap-tight shrink-0 px-2 py-1.5 text-accent disabled:opacity-40"
            >
              保存
            </button>
          </div>
          {msg && <p data-saves-msg className="px-2.5 pb-1 text-micro text-accent">{msg}</p>}
          {plans.length === 0 && <p className="px-2.5 pb-2 text-label text-muted">还没有存档</p>}
          {plans.map((p) => (
            <div key={p.id} data-plan-row={p.id} className="flex items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-white/8">
              <div className="min-w-0 flex-1">
                <p className="truncate text-label text-ink">{p.name}</p>
                <p className="text-micro text-faint">{formatPlanTime(p.createdAt)}</p>
              </div>
              <button
                type="button"
                data-restore-btn
                onClick={() => doRestore(p.id)}
                disabled={editing}
                className={`tap-tight shrink-0 rounded-md px-1.5 py-1 text-label disabled:opacity-40 ${
                  armed?.id === p.id && armed.action === 'restore' ? 'bg-accent/15 text-accent' : 'text-accent hover:bg-white/10'
                }`}
              >
                {armed?.id === p.id && armed.action === 'restore' ? '确认恢复' : '恢复'}
              </button>
              <button
                type="button"
                data-delete-btn
                onClick={() => doDelete(p.id)}
                className={`tap-tight shrink-0 rounded-md px-1.5 py-1 text-label ${
                  armed?.id === p.id && armed.action === 'delete' ? 'bg-danger/15 text-danger' : 'text-danger hover:bg-danger/15'
                }`}
              >
                {armed?.id === p.id && armed.action === 'delete' ? '再点一次' : '删除'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function useShare() {
  const modules = useScene((s) => s.modules);
  const items = useScene((s) => s.items);
  const styleId = useScene((s) => s.styleId);
  const [saved, setSaved] = useState<Parameters<typeof snapshotsEqual>[0] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const busy = useRef(false);
  const snapshot = () => {
    const s = useScene.getState();
    return { modules: s.modules, items: s.items, styleId: s.styleId, targetArea: null, selectedModuleId: null, selectedItemId: null };
  };

  useEffect(() => {
    if (decodeScene(location.hash)) setSaved(snapshot());
  }, []);

  const dirty = !!saved && !snapshotsEqual(saved, { modules, items, styleId, targetArea: null, selectedModuleId: null, selectedItemId: null });

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  const share = async () => {
    if (busy.current || useScene.getState().editing) return;
    busy.current = true;
    setCopying(true);
    const s = snapshot();
    const hash = `#${encodeScene(s.modules, s.styleId, s.items)}`;
    history.replaceState(null, '', hash);
    setSaved(s);
    const url = `${location.origin}${location.pathname}${location.search}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      setMsg('链接已复制');
    } catch {
      setMsg('未能复制，链接已写入地址栏，请手动复制');
    } finally {
      busy.current = false;
      setCopying(false);
    }
  };

  return { msg: dirty ? null : msg, share, dirty, shared: !!saved, copying };
}

export function Toolbar({ onShot }: { onShot: () => void }) {
  const viewMode = useScene((s) => s.viewMode);
  const setViewMode = useScene((s) => s.setViewMode);
  const requestFit = useScene((s) => s.requestFit);
  const undo = useScene((s) => s.undo);
  const redo = useScene((s) => s.redo);
  // 手还没松开就撤销，会把正在进行的拖动截断成半条历史，所以拖动中一律灰掉
  const editing = useScene((s) => s.editing);
  const canUndo = useScene((s) => s.past.length > 0) && !editing;
  const canRedo = useScene((s) => s.future.length > 0) && !editing;
  const clearAll = useScene((s) => s.clearAll);
  const hasScene = useScene((s) => s.modules.length > 0);
  const [armed, setArmed] = useState(false);
  const [more, setMore] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuHeight, setMenuHeight] = useState(0);
  const { msg: shareMsg, share, dirty, shared, copying } = useShare();

  useLayoutEffect(() => {
    const anchor = menuRef.current;
    const stage = anchor?.closest('.stage');
    const toolbar = anchor?.closest('[data-toolbar]');
    if (!more || !anchor || !stage || !toolbar) return;
    const measure = () => setMenuHeight(Math.max(0, anchor.getBoundingClientRect().top - stage.getBoundingClientRect().top - 16));
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(toolbar);
    measure();
    return () => observer.disconnect();
  }, [more, dirty, shareMsg]);

  // 清空是即时危险操作：先请用户确认一次，4 秒内没点第二下就自己解除
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  // 菜单点外面或按 Esc 就收起
  useEffect(() => {
    if (!more) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMore(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMore(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [more]);

  const clear = () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    setMore(false);
    clearAll();
  };

  return (
    <div className="flex max-w-full flex-col items-center gap-1.5" data-toolbar>
      <div
        role="status"
        data-share-status={dirty ? 'dirty' : shared ? 'shared' : 'unshared'}
        data-share-notice={dirty || !!shareMsg}
        className="pointer-events-auto relative z-10 flex max-w-full flex-wrap items-center justify-center gap-x-2 rounded-lg bg-black/80 px-2 py-1 text-center text-label text-muted"
      >
        <span>{dirty ? '修改尚未更新到分享链接' : shareMsg ?? (shared ? '链接是当前方案快照；后续修改需重新分享' : '分享链接是方案快照，不会自动保存后续修改')}</span>
        {dirty && <button type="button" onClick={share} disabled={editing || copying} className="chip tap-tight shrink-0 px-2 py-1 text-accent disabled:opacity-40">更新分享</button>}
      </div>
      <div className="panel pointer-events-auto relative z-20 flex max-w-full items-center gap-1.5 px-2.5 py-2">
      <Btn onClick={() => setViewMode('doll')} icon="cube" active={viewMode === 'doll'} title="俯视整张画布，拖房间拼户型 (V)">
        装配
      </Btn>
      <Btn onClick={() => setViewMode('walk')} icon="walk" active={viewMode === 'walk'} title="站进当前房间里看 (V)">
        走进去
      </Btn>
      <Sep />
      <Btn onClick={undo} disabled={!canUndo} icon="undo" title="撤销 (Ctrl+Z)">
        撤销
      </Btn>
      <SavesMenu editing={editing} />

      {/* 窄屏只留装配 / 走进 / 撤销 / 更多，其余收进菜单 */}
      <div className="toolbar-expanded flex items-center gap-1.5 @max-[640px]:hidden">
        <Sep />
        <Btn onClick={requestFit} icon="fit" title="把相机推回能看全的位置 (F)">
          看全
        </Btn>
        <Btn onClick={redo} disabled={!canRedo} icon="redo" title="重做 (Ctrl+Y)">
          重做
        </Btn>
        <Btn onClick={share} disabled={editing || copying} icon="share" title="复制当前方案的快照链接，后续修改需重新分享">
          {copying ? '复制中…' : '分享'}
        </Btn>
        <Btn onClick={onShot} icon="camera" title="下载当前视角的截图">
          拍照
        </Btn>
        <Btn
          onClick={clear}
          icon="trash"
          danger
          disabled={!hasScene}
          active={armed}
          title={armed ? '再点一次就清空画布' : '清空画布，从零开始拼'}
          collapse={!armed}
        >
          {armed ? '再点一次就清空' : '清空'}
        </Btn>
      </div>

      <div ref={menuRef} className="toolbar-more relative hidden @max-[640px]:block">
        <Btn onClick={() => setMore((v) => !v)} icon="more" active={more} title="更多操作">
          更多
        </Btn>
        {more && (
          <div className="panel absolute bottom-full right-0 z-50 mb-2 w-52 overflow-y-auto p-1.5" style={{ maxHeight: menuHeight }}>
            <p className="px-2.5 py-2 text-label text-muted">分享链接是方案快照，不会自动保存后续修改</p>
            <p className="px-2.5 pb-2 text-micro text-muted">按固定尺寸样例拼装，面积为近似值</p>
            <MenuItem
              icon="fit"
              label="看全"
              onClick={() => {
                setMore(false);
                requestFit();
              }}
            />
            <MenuItem
              icon="redo"
              label="重做"
              disabled={!canRedo}
              onClick={() => {
                setMore(false);
                redo();
              }}
            />
            <MenuItem icon="share" label={copying ? '复制中…' : '复制分享链接'} disabled={editing || copying} onClick={() => { setMore(false); void share(); }} />
            <MenuItem
              icon="camera"
              label="拍照"
              onClick={() => {
                setMore(false);
                onShot();
              }}
            />
            <MenuItem
              icon="trash"
              label={armed ? '再点一次清空' : '清空画布'}
              danger
              disabled={!hasScene}
              onClick={clear}
            />
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
