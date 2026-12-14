import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const DAILY_LIMIT = 1000;
const QUOTA_FILE = "ipapi-quota.json";

let quotaCache = null;

export function resolveKeys(config) {
  const list = [];
  const raw =
    String(config.ipapiIsKeys || process.env.IPAPI_IS_KEYS || process.env.IPAPI_IS_KEY || "")
      .split(/[,;\s]+/)
      .map((key) => key.trim())
      .filter(Boolean);
  for (const entry of raw) {
    const [key, bindIp] = entry.split(/[@|]/);
    const trimmed = (key || "").trim();
    if (trimmed) list.push({ key: trimmed, bindIp: (bindIp || "").trim() || null });
  }
  return list;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

async function loadQuotas(config) {
  if (quotaCache) return quotaCache;
  const file = path.join(config.dataDir, QUOTA_FILE);
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return {};
  }
}

async function saveQuotas(config, quotas) {
  quotaCache = quotas;
  const file = path.join(config.dataDir, QUOTA_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(quotas, null, 2) + "\n");
}

export function quotaFor(quotas, key) {
  const entry = quotas[key] || {};
  return entry.date === today() ? entry : { date: today(), used: 0, invalid: false };
}

export function isKeyExhausted(entry) {
  return Boolean(entry.invalid) || Number(entry.used) >= DAILY_LIMIT;
}

export async function markKeyUsed(config, key) {
  const quotas = await loadQuotas(config);
  const entry = quotaFor(quotas, key);
  entry.used = Number(entry.used) + 1;
  quotas[key] = entry;
  await saveQuotas(config, quotas);
}

export async function markKeyInvalid(config, key) {
  const quotas = await loadQuotas(config);
  const entry = quotaFor(quotas, key);
  entry.invalid = true;
  quotas[key] = entry;
  await saveQuotas(config, quotas);
}

export async function pickKey(config) {
  const keys = resolveKeys(config);
  if (keys.length === 0) return null;
  const quotas = await loadQuotas(config);
  const valid = keys.filter((item) => !quotaFor(quotas, item.key).invalid);
  if (valid.length === 0) return null;
  const fresh = valid.filter((item) => !isKeyExhausted(quotaFor(quotas, item.key)));
  const pool = fresh.length > 0 ? fresh : valid;
  return pool[Math.floor(Math.random() * pool.length)];
}

export async function pickKeyForIp(config, ip) {
  const keys = resolveKeys(config);
  const quotas = await loadQuotas(config);
  const bound = keys.find((item) => item.bindIp === ip && !isKeyExhausted(quotaFor(quotas, item.key)));
  if (bound) return bound;
  return pickKey(config);
}

export { DAILY_LIMIT };