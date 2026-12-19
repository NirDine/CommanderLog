import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA = join(ROOT, 'data');
export const CACHE = join(ROOT, '.cache');

export async function readJson(path, fallback = null) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

// Top-level keys that only record when a run happened. A file whose other
// content is unchanged is left alone, so scheduled runs don't commit noise.
const VOLATILE = new Set(['builtAt', 'syncedAt', 'scryfallSyncedAt', 'scrapedAt', 'lastRun']);
const stable = (v) =>
  JSON.stringify(v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !VOLATILE.has(k))) : v);

export async function writeJson(path, value) {
  const existing = await readJson(path).catch(() => null);
  if (existing !== null && stable(existing) === stable(value)) return false;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', 'utf8');
  return true;
}

export async function writeText(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, 'utf8');
}

export async function readText(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}
