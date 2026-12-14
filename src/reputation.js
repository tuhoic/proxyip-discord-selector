import path from "node:path";
import { readJson, writeJson } from "./io.js";
import { splitHostPort } from "./checker.js";

const DEFAULT_FILE = path.join("data", "reputation.json");
let writeChain = Promise.resolve();

export function reputationFile(dataDir) {
  return path.join(dataDir, "reputation.json");
}

export function recordReport(host, result, file = DEFAULT_FILE) {
  return enqueue(async () => {
    const db = await readReputation(file);
    const record = db[host] || { success: 0, captcha: 0, blocked: 0, score: null };
    record[result] += 1;
    record.score = computeScore(record);
    record.lastSeen = new Date().toISOString();
    db[host] = record;
    await writeJson(file, db);
    return record;
  });
}

export async function readReputation(file = DEFAULT_FILE) {
  return readJson(file, {});
}

export async function mergeIntoResults(results, file = DEFAULT_FILE) {
  const db = await readReputation(file);
  return results.map((result) => ({
    ...result,
    score: reputationScore(db, result.proxyip)
  }));
}

function reputationScore(db, proxyip) {
  if (proxyip in db) return db[proxyip].score ?? null;
  const { host } = splitHostPort(String(proxyip));
  if (host in db) return db[host].score ?? null;
  return null;
}

function computeScore(record) {
  const total = record.success + record.captcha + record.blocked;
  if (!total) return null;
  return (record.success + record.captcha * -0.5 + record.blocked * -2) / total;
}

function enqueue(task) {
  const run = writeChain.catch(() => {}).then(task);
  writeChain = run.catch(() => {});
  return run;
}