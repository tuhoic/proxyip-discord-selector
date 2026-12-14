import path from "node:path";
import { readJson, writeJson } from "./src/io.js";
import { getRisk, isLowRisk } from "./src/risk.js";
import { probeExit } from "./src/exit-probe.js";
import { detectProxyProtocol } from "./src/checker.js";
import { loadConfig } from "./src/config.js";

const CONFIG = {
  dataDir: "data",
  targetCountries: ["JP", "US", "GB", "DE", "FR", "SG", "KR", "AU", "CA", "NL", "IN"],
  riskScoreMax: 30,
};

const RESULTS_FILE = path.join(CONFIG.dataDir, "results.json");
const CONCURRENCY = 6;
const EXIT_CONCURRENCY = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function splitHostPort(proxyip) {
  const value = String(proxyip || "").trim();
  const match = value.match(/^(?:\w+:\/\/)?([^:\s]+):(\d{1,5})$/);
  if (match) {
    const port = Number(match[2]);
    if (port >= 1 && port <= 65535) return { host: match[1], port, hasPort: true };
  }
  return { host: value, port: null, hasPort: false };
}

async function backfillRisk(results, config) {
  const targets = results.filter((r) => {
    const h = splitHostPort(r.proxyip).host;
    if (!h || r.riskError) return false;
    const empty = (v) => v == null || v === "";
    return empty(r.country) || empty(r.countryCode) || r.riskScore == null;
  });
  console.log(`[risk] ${targets.length} rows missing country/risk`);
  const seen = new Set();
  let done = 0;
  let updated = 0;
  const queue = targets.slice();

  async function worker() {
    while (queue.length) {
      const entry = queue.shift();
      const { host } = splitHostPort(entry.proxyip || entry.host);
      if (!host || seen.has(host)) {
        done++;
        continue;
      }
      seen.add(host);
      try {
        const risk = await getRisk(host, config);
        const match = results.filter((r) => splitHostPort(r.proxyip || r.host).host === host);
        for (const r of match) {
          const prev = { ...r };
          Object.assign(r, risk);
          r.countryMatch = matchesAnyCountry(risk, CONFIG.targetCountries);
          r.lowRisk = isLowRisk(r, CONFIG.riskScoreMax);
          updated += 1;
        }
      } catch (e) {
        for (const r of results.filter((x) => splitHostPort(x.proxyip || x.host).host === host)) r.riskError = e.message;
      }
      done++;
      if (done % 50 === 0) {
        console.log(`[risk] ${done}/${targets.length} hosts checked`);
        await writeJson(RESULTS_FILE, results);
      }
      await sleep(150);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await writeJson(RESULTS_FILE, results);
  console.log(`[risk] done: ${updated} fields updated`);
}

function matchesAnyCountry(risk, targets) {
  const set = new Set(targets.filter(Boolean).map((v) => String(v).toLowerCase()));
  return [risk.country, risk.countryCode].filter(Boolean).some((v) => set.has(String(v).toLowerCase()));
}

async function backfillExit(results) {
  const targets = results.filter((r) => {
    const { host, port } = splitHostPort(r.proxyip);
    return host && port && r.proxyProtocol && !r.exitCountryCode && !r.exitProbeFailed;
  });
  console.log(`[exit] ${targets.length} candidates with protocol missing exit`);
let done = 0;
  let updated = 0;
  let next = 0;

  async function exitWorker() {
    while (true) {
      const idx = next++;
      const entry = targets[idx];
      if (!entry) return;
      try {
          const { host, port } = splitHostPort(entry.proxyip || entry.host);
          const exit = await probeExit(host, port, entry.proxyProtocol);
          if (exit) {
            entry.exitCountry = exit.country;
            entry.exitCountryCode = exit.countryCode;
            entry.timezone = exit.timezone;
            entry.exitIp = exit.exitIp;
            entry.exitMismatch = exit.exitMismatch;
            entry.exitLatencyMs = exit.latencyMs;
            updated += 1;
          } else {
            entry.exitProbeFailed = true;
          }
        } catch (e) {
          entry.exitProbeFailed = true;
        }
        done++;
        if (done % 100 === 0) {
          console.log(`[exit] ${done} probed`);
          await writeJson(RESULTS_FILE, results);
        }
        await sleep(200);
      }
  }

  await Promise.all(Array.from({ length: EXIT_CONCURRENCY }, exitWorker));
  await writeJson(RESULTS_FILE, results);
  console.log(`[exit] done: ${updated} exit filled`);
}

async function main() {
  const results = await readJson(RESULTS_FILE, []);
  const config = await loadConfig();
  console.log(`[backfill] loaded ${results.length} results`);
  await backfillRisk(results, config);
  await backfillExit(results);
}

await main();