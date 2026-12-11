// GitHub answered from memory, with the same answers as the Vitest helper `src/engine/__tests__/fakeGithub.ts`:
// commits/<ref> returns the sha as text (403 when the repo has none), git/trees/<ref> lists the files,
// raw.githubusercontent.com serves one file. Anything else on those hosts is a 404 and is recorded, so a spec can
// see that the app asked for something it should not. Nothing is ever sent to the real GitHub.
import type { BrowserContext } from 'playwright-core';

export interface FakeRepo {
  sha?: string;
  files: Record<string, string>;
}

export interface FakeGithub {
  /** Owner/repo -> repo. Change a repo's `sha` and `files` between steps to publish a new version. */
  repos: Record<string, FakeRepo>;
  /** Every URL the page asked these two hosts for. */
  urls: string[];
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
};

export async function installFakeGithub(ctx: BrowserContext, repos: Record<string, FakeRepo>): Promise<FakeGithub> {
  const fake: FakeGithub = { repos, urls: [] };
  await ctx.route(/^https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = req.url();
    fake.urls.push(url);
    const reply = (status: number, body: string, type = 'text/plain') =>
      route.fulfill({ status, body, headers: { ...CORS, 'content-type': type } });
    const api = url.match(/^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/(commits|git\/trees)\/([^?]+)/);
    if (api) {
      const repo = fake.repos[`${api[1]}/${api[2]}`];
      if (!repo) return reply(404, 'Not Found');
      if (api[3] === 'commits') return repo.sha ? reply(200, repo.sha) : reply(403, 'nope');
      const tree = Object.keys(repo.files).map((path) => ({ path, type: 'blob' }));
      return reply(200, JSON.stringify({ tree }), 'application/json');
    }
    const raw = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/);
    if (raw) {
      const text = fake.repos[`${raw[1]}/${raw[2]}`]?.files[decodeURIComponent(raw[4]!)];
      return text === undefined ? reply(404, 'Not Found') : reply(200, text);
    }
    return reply(500, '?');
  });
  return fake;
}
