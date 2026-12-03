import { describe, expect, test } from 'bun:test';
import { createHttpLlm } from '../src/llm';

const req = { model: 'sol-fast', messages: [{ role: 'user' as const, content: 'hi' }], schema: { type: 'object' }, schemaName: 'turn', seed: 42, maxTokens: 100, timeoutMs: 200 };
const reply = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });

describe('http llm client (rule 10: chat API, fixed seed, JSON schema, length is not failure)', () => {
  test('sends the chat request with seed, schema and no temperature', async () => {
    let sent: Record<string, unknown> = {};
    let url = '';
    const llm = createHttpLlm('http://127.0.0.1:11440/v1/', (async (u: string, init: RequestInit) => {
      url = u;
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":1}' }, finish_reason: 'stop' }] }), { status: 200 });
    }) as never);
    const out = await llm.chat(req);
    expect(url).toBe('http://127.0.0.1:11440/v1/chat/completions');
    expect(sent['model']).toBe('sol-fast');
    expect(sent['seed']).toBe(42);
    expect(sent['max_tokens']).toBe(100);
    expect('temperature' in sent).toBe(false);
    expect(sent['response_format']).toEqual({ type: 'json_schema', json_schema: { name: 'turn', strict: true, schema: { type: 'object' } } });
    expect(out).toEqual({ text: '{"ok":1}', truncated: false });
  });

  test('thinking false asks the server not to think; otherwise the server default is used', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const llm = createHttpLlm('http://x', (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }), { status: 200 });
    }) as never);
    await llm.chat({ ...req, thinking: false });
    await llm.chat(req);
    expect(bodies[0]?.['chat_template_kwargs']).toEqual({ enable_thinking: false });
    expect('chat_template_kwargs' in (bodies[1] ?? {})).toBe(false);
  });

  test('finish_reason or done_reason "length" means truncated', async () => {
    expect((await createHttpLlm('http://x', reply({ choices: [{ message: { content: '{"a' }, finish_reason: 'length' }] }) as never).chat(req)).truncated).toBe(true);
    expect((await createHttpLlm('http://x', reply({ choices: [{ message: { content: '{"a' }, done_reason: 'length' }] }) as never).chat(req)).truncated).toBe(true);
  });

  test('a server error and a slow server are errors the brain can retry', async () => {
    await expect(createHttpLlm('http://x', (async () => new Response('no', { status: 503 })) as never).chat(req)).rejects.toThrow('503');
    const slow = (async (_u: string, init: RequestInit) =>
      new Promise((_r, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as never;
    await expect(createHttpLlm('http://x', slow).chat(req)).rejects.toThrow('did not answer within');
  });
});
