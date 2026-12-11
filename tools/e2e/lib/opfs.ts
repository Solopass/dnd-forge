// The Windows folder picker cannot be driven, so `showDirectoryPicker` is replaced by a folder inside the browser's
// private file system (OPFS). It is the same FileSystemDirectoryHandle API, so the app's own save, prune and
// permission code runs unchanged; only the "which folder" dialog is skipped.
import type { BrowserContext, Page } from 'playwright-core';

export const FOLDER_NAME = 'e2e-backups';

export async function useOpfsFolderPicker(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript((name) => {
    (window as unknown as { showDirectoryPicker: () => Promise<unknown> }).showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle(name, { create: true });
    };
  }, FOLDER_NAME);
}

/** Names of the files in the backup folder. */
export async function folderFiles(page: Page): Promise<string[]> {
  return page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(name, { create: true });
    const out: string[] = [];
    // @ts-expect-error async iteration over a directory handle
    for await (const [n, h] of dir.entries()) if (h.kind === 'file') out.push(n);
    return out.sort();
  }, FOLDER_NAME);
}

export async function readFolderFile(page: Page, file: string): Promise<string> {
  return page.evaluate(
    async ({ name, file }) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(name);
      return (await (await dir.getFileHandle(file)).getFile()).text();
    },
    { name: FOLDER_NAME, file }
  );
}
