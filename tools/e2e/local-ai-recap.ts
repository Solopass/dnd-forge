// Calls SOL's local llama.cpp router (http://127.0.0.1:11440/v1) to turn a session recap
// Markdown file into a concise tavern-bard narration.
// Usage: bun run tools/e2e/local-ai-recap.ts <path-to-recap.md> [--model sol-fast]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROUTER_URL = 'http://127.0.0.1:11440/v1/chat/completions';

async function main() {
  const args = process.argv.slice(2);
  const modelIdx = args.indexOf('--model');
  const model = modelIdx >= 0 ? (args[modelIdx + 1] ?? 'sol-fast') : 'sol-fast';
  const inputArg = args.find((a, i) => !a.startsWith('--') && (modelIdx < 0 || i !== modelIdx + 1));
  if (!inputArg) {
    console.error('Usage: bun run tools/e2e/local-ai-recap.ts <recap.md> [--model sol-fast]');
    process.exit(2);
  }
  const inputPath = resolve(inputArg);
  if (!existsSync(inputPath)) {
    console.error(`File not found: ${inputPath}`);
    process.exit(1);
  }

  const recap = readFileSync(inputPath, 'utf8').trim();
  const prompt = [
    'You are a lively D&D tavern bard turning a session log into a short, punchy chronicle.',
    'Write 2-3 tight paragraphs plus 3 short bullet highlights. Stick strictly to events in the log.',
    '',
    '--- SESSION LOG ---',
    recap.slice(0, 12000),
  ].join('\n');

  const res = await fetch(ROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 1800,
      messages: [
        { role: 'system', content: 'Be vivid, concise, and faithful to the provided D&D session log.' },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Router error ${res.status}: ${body.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
  };
  const choice = data.choices?.[0];
  const content = choice?.message?.content?.trim() ?? '';
  if (!content) {
    throw new Error(`Empty response from ${model} (finish_reason=${choice?.finish_reason ?? 'unknown'})`);
  }

  const outPath = inputPath.replace(/\.md$/i, '') + '.bard.md';
  const note =
    choice?.finish_reason === 'length'
      ? '\n\n> Note: output hit token limit (`finish_reason=length`).\n'
      : '';
  writeFileSync(outPath, content + note, 'utf8');
  console.log(`[local-ai-recap] Wrote ${outPath} (model=${model}, finish_reason=${choice?.finish_reason ?? 'stop'})`);
  console.log('\n' + content);
}

main().catch((err) => {
  console.error(`[local-ai-recap] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
