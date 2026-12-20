/**
 * 一句话 → 户型方案。模型只负责「听懂 + 选房间 + 定风格 + 写一句说明」，
 * 真正摆房间仍由前端的确定性拼装完成，模型不碰坐标。
 */

const ROOM_TYPES = ['living', 'dining', 'kitchen', 'hall', 'bath', 'master', 'bedroom', 'kids', 'study', 'balcony', 'entry'] as const;
const STYLE_IDS = ['japandi', 'nordic', 'cream', 'industrial', 'mint'] as const;

type RoomType = (typeof ROOM_TYPES)[number];
type StyleId = (typeof STYLE_IDS)[number];

export interface PlanReply {
  rooms: RoomType[];
  styleId: StyleId;
  area: number | null;
  note: string;
}

export interface HandlerOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  /** 国内主接口 */
  endpoint?: string;
  /** 国际站备接口；显式传 null 可关闭回退 */
  fallbackEndpoint?: string | null;
  /** 国际站密钥；不填则复用 apiKey */
  fallbackApiKey?: string;
  model?: string;
  /** 国际站模型；不填则复用 model */
  fallbackModel?: string;
}

const DEFAULT_ENDPOINT = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const FALLBACK_ENDPOINT = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions';
const DEFAULT_MODEL = 'qwen3.7-flash';
/** 两次尝试合计要留在前端 18 秒超时之内 */
const ATTEMPT_TIMEOUT_MS = 8000;

const SYSTEM_PROMPT = [
  '你是「住进去看看」的户型规划助手。用户用一句话描述想要的房子，你要挑房间、定风格、写一句说明。',
  `房间类型只能从这些 id 里选：${ROOM_TYPES.join(' ')}（分别对应：客厅、餐厅、厨房、过道、卫生间、主卧、次卧、儿童房、书房、阳台、玄关）。`,
  '规则：',
  '1. 用户只说一间房，就只返回那一间。',
  '2. 用户说整户（如「68平两居室」），返回完整户型：客厅、餐厅、厨房、过道、卫生间；卧室数量必须够——两居室就要 master 加 bedroom；三居室要 master 加两个 bedroom；80㎡以上加 balcony；再加 entry；房间总数 5~10。整户必须有 hall（过道/走廊），卧室、卫生间都从它进门，不能漏。',
  '3. 用户点名要书房、儿童房、阳台的，必须包含。',
  `4. styleId 只能是 ${STYLE_IDS.join(' / ')}；中文对应：japandi=日式原木，nordic=北欧简约，cream=奶油风，industrial=工业风，mint=多巴胺撞色。用户提到的风格必须选对应 id，没说才用 defaultStyleId。`,
  '5. area 是用户说的总面积（数字，平方米），没说填 null。',
  '6. note 是给用户看的一句话（不超过 40 个汉字），说清几间卧室、多大、什么风格；不要提 AI、模型、提示词。',
  '示例：',
  '「68平两居室，北欧一点」→ {"rooms":["living","dining","kitchen","hall","bath","master","bedroom","entry"],"styleId":"nordic","area":68,"note":"两居室，约 68㎡，北欧简约"}',
  '「奶油风的客厅」→ {"rooms":["living"],"styleId":"cream","area":null,"note":"一间奶油风客厅"}',
  '「90平三室，工业风」→ {"rooms":["living","dining","kitchen","hall","bath","master","bedroom","bedroom","entry"],"styleId":"industrial","area":90,"note":"三居室，约 90㎡，工业风"}',
  '「三室一厅带书房和阳台」→ {"rooms":["living","dining","kitchen","hall","bath","master","bedroom","bedroom","study","balcony"],"styleId":"nordic","area":null,"note":"三居室，带书房和阳台"}',
  '只输出一个 JSON 对象，不要 Markdown、不要解释。',
].join('\n');

const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5 };

const STYLE_WORDS: [StyleId, string[]][] = [
  ['japandi', ['日式', '原木', '无印', '侘寂']],
  ['nordic', ['北欧', '简约', '性冷淡', '白墙']],
  ['cream', ['奶油', '奶白', '驼色', '温柔']],
  ['industrial', ['工业', '复古', '水泥', '黑铁', 'loft']],
  ['mint', ['多巴胺', '撞色', '薄荷', '马卡龙', '彩色']],
];

/** 模型经常认不出中文风格词，这里按关键词纠一次 */
function styleFromText(text: string): StyleId | null {
  const low = text.toLowerCase();
  return STYLE_WORDS.find(([, words]) => words.some((w) => low.includes(w)))?.[0] ?? null;
}

/** 模型偶尔会漏卧室，按「两居/三室」这类说法兜底补齐 */
function wantBedrooms(text: string): number | null {
  const m = text.match(/([一二两三四五1-5])\s*(?:室|居)/);
  if (!m) return null;
  return Number(m[1]) || CN_NUM[m[1]] || null;
}

const isRoom = (value: unknown): value is RoomType => typeof value === 'string' && (ROOM_TYPES as readonly string[]).includes(value);
const isStyle = (value: unknown): value is StyleId => typeof value === 'string' && (STYLE_IDS as readonly string[]).includes(value);

const json = (status: number, body: unknown, extra?: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

/** 模型偶尔会裹 ```json ``` 或者多说一句，这里只认最外层那一对花括号 */
function readJsonObject(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** 模型说什么都要过一遍：未知房间丢掉、风格兜底、面积出界当没说、卧室数补齐 */
function sanitize(payload: unknown, fallbackStyle: StyleId, text: string): PlanReply | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const rooms = Array.isArray(obj.rooms) ? obj.rooms.filter(isRoom).slice(0, 10) : [];
  if (!rooms.length) return null;
  const beds = wantBedrooms(text);
  if (beds) {
    let have = rooms.filter((r) => r === 'master' || r === 'bedroom' || r === 'kids').length;
    while (have < beds && rooms.length < 10) {
      rooms.push('bedroom');
      have += 1;
    }
  }
  // 整户（客厅 + 带门的房间）必须有过道，模型漏了就补一条
  if (
    rooms.includes('living') &&
    rooms.some((r) => r === 'bath' || r === 'master' || r === 'bedroom' || r === 'kids' || r === 'study') &&
    !rooms.includes('hall')
  ) {
    rooms.push('hall');
  }
  const keywordStyle = styleFromText(text);
  const modelStyle = isStyle(obj.styleId) ? obj.styleId : fallbackStyle;
  const styleId = keywordStyle ?? modelStyle;
  const area =
    typeof obj.area === 'number' && Number.isFinite(obj.area) && obj.area >= 20 && obj.area <= 400 ? Math.round(obj.area) : null;
  const note =
    typeof obj.note === 'string'
      ? obj.note.replace(/\s+/g, ' ').trim().slice(0, 60)
      : '';
  const noteStyle = note ? styleFromText(note) : null;
  return {
    rooms,
    styleId,
    area,
    // 模型那句话里提到的风格和最终风格对不上时丢掉，交给前端按实际结果重写
    note: noteStyle && noteStyle !== styleId ? '' : note,
  };
}

interface Attempt {
  endpoint: string;
  apiKey: string;
  model: string;
  region: 'cn' | 'intl';
}

/** ok = 拿到内容；retry = 网络/超时/限流，换区域；fail = 请求本身有问题，不必再试 */
type AttemptResult = { kind: 'ok'; raw: string } | { kind: 'retry'; status?: number } | { kind: 'fail'; status: number };

const retryableStatus = (status: number) =>
  status === 401 || status === 403 || status === 408 || status === 429 || status >= 500;

async function askModel(
  attempt: Attempt,
  fetchImpl: typeof fetch,
  fallbackStyle: StyleId,
  text: string,
): Promise<AttemptResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  try {
    const res = await fetchImpl(attempt.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${attempt.apiKey}`,
      },
      body: JSON.stringify({
        model: attempt.model,
        temperature: 0.2,
        max_tokens: 400,
        response_format: { type: 'json_object' },
        // Qwen3 默认可能开思考，挑房间用不上，关掉能快一倍
        ...(attempt.model.startsWith('qwen3') ? { enable_thinking: false } : {}),
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `用户描述：${text}\ndefaultStyleId: ${fallbackStyle}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`${attempt.region} dashscope ${res.status} ${detail.slice(0, 300)}`);
      return retryableStatus(res.status) ? { kind: 'retry', status: res.status } : { kind: 'fail', status: res.status };
    }
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = data.choices?.[0]?.message?.content;
    return { kind: 'ok', raw: typeof content === 'string' ? content : '' };
  } catch (err) {
    console.error(`${attempt.region} dashscope request failed: ${err instanceof Error ? err.name : 'unknown'}`);
    return { kind: 'retry' };
  } finally {
    clearTimeout(timer);
  }
}

export function createHandler({
  apiKey,
  fetchImpl = fetch,
  endpoint = DEFAULT_ENDPOINT,
  fallbackEndpoint = FALLBACK_ENDPOINT,
  fallbackApiKey,
  model = DEFAULT_MODEL,
  fallbackModel = model,
}: HandlerOptions) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') {
      return json(405, { ok: false, error: 'method_not_allowed' }, { allow: 'POST' });
    }

    let text = '';
    let fallbackStyle: StyleId = 'nordic';
    try {
      const body = (await req.json()) as Record<string, unknown>;
      text = typeof body.text === 'string' ? body.text.trim() : '';
      if (isStyle(body.styleId)) fallbackStyle = body.styleId;
    } catch {
      return json(400, { ok: false, error: 'bad_request' });
    }
    if (!text || text.length > 200) return json(400, { ok: false, error: 'bad_request' });

    if (!apiKey) return json(503, { ok: false, error: 'service_not_configured' });

    const attempts: Attempt[] = [{ endpoint, apiKey, model, region: 'cn' }];
    if (fallbackEndpoint) {
      attempts.push({ endpoint: fallbackEndpoint, apiKey: fallbackApiKey ?? apiKey, model: fallbackModel, region: 'intl' });
    }

    let upstreamFailed = false;
    let lastStatus: number | null = null;
    for (const attempt of attempts) {
      const result = await askModel(attempt, fetchImpl, fallbackStyle, text);
      if (result.kind === 'ok') {
        const plan = sanitize(readJsonObject(result.raw), fallbackStyle, text);
        if (plan) return json(200, { ok: true, ...plan });
        // 内容不可用也换区域再要一次
        continue;
      }
      upstreamFailed = true;
      if (result.status !== undefined) lastStatus = result.status;
      if (result.kind === 'fail') break;
    }

    return json(502, upstreamFailed
      ? { ok: false, error: 'upstream_failed', ...(lastStatus !== null ? { status: lastStatus } : {}) }
      : { ok: false, error: 'invalid_model_output' });
  };
}