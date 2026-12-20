import { createHandler } from './handler.ts';

// Deno 运行时才有；不引入 @types/deno，也避免被前端 tsconfig 当成 DOM 代码
const runtime = globalThis as unknown as {
  Deno: {
    serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
    env: { get: (name: string) => string | undefined };
  };
};

const env = runtime.Deno.env;

// 国内主、国际站备用；密钥与模型/地址都可分别覆盖，未配置时保持默认
runtime.Deno.serve(
  createHandler({
    apiKey: env.get('DASHSCOPE_API_KEY'),
    fallbackApiKey: env.get('DASHSCOPE_API_KEY_INTL'),
    endpoint: env.get('DASHSCOPE_ENDPOINT'),
    fallbackEndpoint: env.get('DASHSCOPE_ENDPOINT_INTL'),
    model: env.get('DASHSCOPE_MODEL'),
    fallbackModel: env.get('DASHSCOPE_MODEL_INTL'),
  }),
);