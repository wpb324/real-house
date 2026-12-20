import { useRef, useState } from 'react';
import { assemble, generate, parseArea } from '../lib/generate';
import { requestPlan } from '../lib/ai';
import { useScene } from '../store/useScene';
import type { PlacedModule } from '../types';
import { Icon } from './icons';

const EXAMPLES = ['68平两居室，北欧一点', '奶油风的客厅', '三室一厅带书房和阳台', '100平三室，多巴胺撞色'];

/** 一句话 → 整套房间排布。先问后端模型，接口不通就退回本地规则 */
export function AiBar() {
  const [text, setText] = useState('');
  const [note, setNote] = useState<{ msg: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** 生成结果那份 modules 的引用：画布还是它就一直给反悔入口，动过就不再承诺 */
  const [genRef, setGenRef] = useState<PlacedModule[] | null>(null);
  const modules = useScene((s) => s.modules);
  const items = useScene((s) => s.items);
  const styleId = useScene((s) => s.styleId);
  const generated = useRef<{ items: typeof items; styleId: string } | null>(null);
  const canRevert = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const generateScene = useScene((s) => s.generateScene);
  const undo = useScene((s) => s.undo);

  const run = async (value: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const currentStyle = useScene.getState().styleId;
      const targetArea = parseArea(value);
      const plan = await requestPlan(value, currentStyle);
      const remote = plan ? assemble(plan.rooms, targetArea ?? plan.area, plan.styleId, plan.note) : null;
      const g = remote ?? generate(value, currentStyle);
      if (!g) {
        setGenRef(null);
        setNote({ msg: '没听出要几个房间，试试「68平两居室，北欧一点」。', failed: true });
        return;
      }
      // 读当前状态而不是订阅值：这一帧的 modules.length 才是「会不会覆盖掉东西」
      const had = useScene.getState().modules.length > 0;
      generateScene(g.modules, g.styleId, targetArea);
      const scene = useScene.getState();
      generated.current = { items: scene.items, styleId: scene.styleId };
      setGenRef(scene.modules);
      canRevert.current = had;
      setNote({ msg: remote ? g.note : `AI 那边暂时没接上，先按本地规则拼了一版。${g.note}`, failed: false });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const unchanged = !!genRef && modules === genRef && items === generated.current?.items && styleId === generated.current?.styleId;
  const revertible = unchanged && canRevert.current;

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
      <form
        aria-busy={busy}
        className="panel pointer-events-auto flex w-full max-w-[560px] items-center gap-1.5 px-2 py-1.5 focus-within:border-accent"
        onSubmit={(e) => {
          e.preventDefault();
          const value = text.trim();
          if (!value) {
            setNote({ msg: '先说一句想要什么样的房，比如「68平两居室，奶油风」。', failed: true });
            input.current?.focus();
            return;
          }
          void run(value);
        }}
      >
        <label htmlFor="wish" className="sr-only">
          描述你想要的房子
        </label>
        <Icon name="sparkle" className="ml-1 h-[18px] w-[18px] shrink-0 text-accent" />
        <input
          id="wish"
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="说你想要什么房，比如「68平两居室，奶油风」"
          aria-invalid={note?.failed ? true : undefined}
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 text-body text-ink outline-offset-2 placeholder:text-hint"
        />
        <button
          type="submit"
          disabled={busy}
          className="tap shrink-0 rounded-lg bg-white/90 px-3 py-1.5 text-label font-medium text-black transition-colors duration-150 hover:bg-white disabled:cursor-progress disabled:opacity-60"
        >
          {busy ? '生成中…' : '生成'}
        </button>
      </form>
      <div className="ai-examples scroll-thin flex w-full justify-center gap-1.5 overflow-x-auto pb-0.5 @max-[700px]:justify-start">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            disabled={busy}
            onClick={() => {
              setText(ex);
              void run(ex);
            }}
            className="chip tap-tight shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-micro text-muted hover:text-ink disabled:opacity-60"
          >
            {ex}
          </button>
        ))}
      </div>
      {note && (note.failed || unchanged) && (
        <p
          role={note.failed ? 'alert' : 'status'}
          className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 px-2 text-label"
        >
          <span className={note.failed ? 'text-danger' : 'text-accent'}>{note.msg}</span>
          {revertible && !note.failed && <span className="text-muted">已换掉原来那一版</span>}
          {revertible && !note.failed && (
            <button
              type="button"
              onClick={() => {
                undo();
                setGenRef(null);
                setNote(null);
              }}
              className="chip tap-tight shrink-0 px-2 py-0.5 text-label text-ink"
            >
              撤销这次生成
            </button>
          )}
        </p>
      )}
    </div>
  );
}
