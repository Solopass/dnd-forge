/**
 * Chat-API client for the local llama.cpp router (OpenAI style). Rule 10 of the workstation rules:
 * the chat API, the model's own sampling defaults with a fixed seed, a JSON schema for anything a program reads,
 * and `finish_reason=length` / `done_reason=length` means "ran out", not "wrong".
 */
import type { ChatMessage, TurnView } from './ai-prompt';

export const DEFAULT_LLM_URL = 'http://127.0.0.1:11440/v1';
export const LLM_TIMEOUT_MS = 30_000;

export interface LlmRequest {
  model: string;
  messages: ChatMessage[];
  /** JSON schema the reply must follow. */
  schema: object;
  schemaName: string;
  seed: number;
  maxTokens: number;
  timeoutMs: number;
  /** false = ask the model not to think out loud (`enable_thinking: false`). Gemma-class thinking models spend 1000+ tokens (15 s) on a choice that needs 80. Undefined = server default. */
  thinking?: boolean;
  /** The structured turn view, for a fake model only (the real client ignores it). */
  view?: TurnView;
}

export interface LlmReply {
  text: string;
  /** The reply was cut off (`finish_reason` or `done_reason` is "length"). */
  truncated: boolean;
}

export interface LlmClient {
  chat(req: LlmRequest): Promise<LlmReply>;
}

function stringOf(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function createHttpLlm(baseUrl = DEFAULT_LLM_URL, fetchImpl: typeof fetch = fetch): LlmClient {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return {
    async chat(req) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), req.timeoutMs);
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: ctl.signal,
          body: JSON.stringify({
            model: req.model,
            messages: req.messages,
            seed: req.seed,
            max_tokens: req.maxTokens,
            stream: false,
            ...(req.thinking === false ? { chat_template_kwargs: { enable_thinking: false } } : {}),
            response_format: { type: 'json_schema', json_schema: { name: req.schemaName, strict: true, schema: req.schema } },
          }),
        });
        if (!res.ok) throw new Error(`model server answered ${res.status}`);
        const body = (await res.json()) as { choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown; done_reason?: unknown }>; done_reason?: unknown };
        const choice = body.choices?.[0];
        const reason = stringOf(choice?.finish_reason) || stringOf(choice?.done_reason) || stringOf(body.done_reason);
        return { text: stringOf(choice?.message?.content), truncated: reason === 'length' };
      } catch (e) {
        if (ctl.signal.aborted) throw new Error(`model did not answer within ${Math.round(req.timeoutMs / 1000)} s`);
        throw e;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
