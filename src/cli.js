import path from "node:path";
import { checkCandidates } from "./checker.js";
import { loadConfig } from "./config.js";
import { writeJson } from "./io.js";
import { fetchFromEdgeTunnel } from "./proxyip-source.js";
import { checkRealPath } from "./real-path.js";

const command = process.argv[2] || "help";
const config = await loadConfig();

try {
  if (command === "fetch") {
    const candidates = await fetchFromEdgeTunnel(config);
    await writeJson(path.join(config.dataDir, "candidates.json"), candidates);
    console.log(`wrote ${candidates.length} candidates to ${config.dataDir}/candidates.json`);
  } else if (command === "check") {
    const appCheck = process.argv.includes("--app");
    const results = await checkCandidates(config, { appCheck });
    console.table(
      results.map((item) => ({
        proxyip: item.proxyip,
        country: item.country,
        type: item.nodeType,
        asn: item.asn,
        risk: item.riskRating || item.riskScore,
        lowRisk: item.lowRisk,
        discord: item.discordReachable,
        app: item.discordAppUsable,
        latency: item.latencyMs
      }))
    );
  } else if (command === "check-real-path") {
    const results = await checkRealPath(config);
    console.table(
      results.map((item) => ({
        proxyip: item.proxyip,
        node: item.bestNode,
        delay: item.clashLatencyMs,
        exit: item.realExitIp,
        country: item.realExitCountry,
        type: item.realExitNodeType,
        risk: item.realExitRiskRating || item.realExitRiskScore,
        discord: item.discordRealPathUsable,
        mbps: item.downloadMbps
      }))
    );
  } else {
    console.log("Usage: node src/cli.js fetch | check [--app] | check-real-path");
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
