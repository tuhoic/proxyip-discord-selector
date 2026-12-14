import path from "node:path";
import { readJson, writeJson } from "./src/io.js";
import { getRisk, isLowRisk } from "./src/risk.js";
import { loadConfig } from "./src/config.js";

const RESULTS_FILE = path.join("data", "results.json");
const CONCURRENCY = 14;
const CONFIG = { targetCountries: ["JP", "US", "GB", "DE", "FR", "SG", "KR", "AU", "CA", "NL", "IN"], riskScoreMax: 30 };

function splitHostPort(proxyip) {
  const match = String(proxyip || "").trim().match(/^(?:\w+:\/\/)?([^:\s]+):(\d{1,5})$/);
  return match ? { host: match[1] } : { host: String(proxyip || "").trim() };
}

async function main() {
  const config = await loadConfig();
  const results = await readJson(RESULTS_FILE, []);
  console.log(`[repair] loaded ${results.length} rows`);

  const seen = new Set();
  const queue = [];
  for (const r of results) {
    if (r.riskError) continue;
    const h = splitHostPort(r.proxyip || r.host).host;
    if (!h || seen.has(h)) continue;
    const poisoned = !r.country || !r.countryCode || r.riskScore == null;
    if (poisoned) { seen.add(h); queue.push({ host: h }); }
  }
  console.log(`[repair] ${queue.length} unique hosts to fix`);
  let done = 0, fixed = 0, failed = 0;

  async function worker() {
    while (queue.length) {
      const { host } = queue.shift();
      try {
        const risk = await getRisk(host, config);
        if (!risk.country && !risk.countryCode && !risk.riskScore) throw new Error("empty payload");
        for (const r of results.filter((x) => splitHostPort(x.proxyip || x.host).host === host)) {
          if (risk.country && !r.country) r.country = risk.country;
          if (risk.countryCode && !r.countryCode) r.countryCode = risk.countryCode;
          if (r.riskScore == null || r.riskScore === 0) {
            r.riskScore = risk.riskScore;
            r.riskFlags = risk.riskFlags;
            r.org = risk.org || r.org || "";
            r.asn = risk.asn || r.asn || "";
          }
          r.geoSource = risk.geoSource;
          r.lowRisk = isLowRisk(r, CONFIG.riskScoreMax);
          fixed++;
        }
      } catch (e) {
        for (const r of results.filter((x) => splitHostPort(x.proxyip || x.host).host === host)) r.riskError = e.message;
        failed++;
      }
      done++;
      if (done % 100 === 0) {
        console.log(`[repair] ${done}/${queue.length + done} | fixed=${fixed} failed=${failed}`);
        await writeJson(RESULTS_FILE, results);
      }
      await sleep(120);
    }
  }
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await writeJson(RESULTS_FILE, results);
  console.log(`[repair] DONE fixed=${fixed} failed=${failed}`);
}

await main();
