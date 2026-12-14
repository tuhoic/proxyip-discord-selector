import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { restartMihomo, stopMihomo } from "./docker-mihomo.js";
import { readJson, writeJson } from "./io.js";
import { controllerJson, measureDelays, prepareMihomoConfig, selectGlobalProxy, selectProxyCandidates, waitForController } from "./mihomo.js";
import { checkDiscordThroughMihomo, fetchExitInfo, measureDownloadSpeed } from "./real-path-probes.js";

const execFileAsync = promisify(execFile);

export async function checkRealPath(config) {
  if (!config.subscriptionUrl) throw new Error("SUBSCRIPTION_URL is required for real-path checks");
  const candidates = await readJson(path.join(config.dataDir, "candidates.json"), []);
  const results = [];
  const subscription = await fetchSubscription(config.subscriptionUrl);

  try {
    for (const proxyip of candidates.slice(0, config.realPathMaxCandidates)) {
      const result = await checkOneRealPath(config, proxyip, subscription);
      results.push(result);
    }
  } finally {
    if (!config.realPathKeepContainer) await stopMihomo(config);
  }

  results.sort(compareRealPathResults);
  await writeJson(path.join(config.dataDir, "real-path-results.json"), results);
  return results;
}

export async function checkOneRealPath(config, proxyip, subscriptionText = null) {
  const started = Date.now();
  const workDir = path.resolve(config.dataDir, "mihomo");
  await mkdir(workDir, { recursive: true });

  const subscription = subscriptionText || (await fetchSubscription(config.subscriptionUrl));
  const mihomoConfig = prepareMihomoConfig(subscription, proxyip);
  const configFile = path.join(workDir, "config.yaml");
  await writeText(configFile, mihomoConfig);

  await restartMihomo(config, configFile);
  await waitForController(config);

  const proxies = await controllerJson(config, "/proxies");
  const candidates = selectProxyCandidates(proxies.proxies || {}, config.realPathNodeLimit);
  const delays = await measureDelays(config, candidates);
  const best = delays.filter((item) => Number.isFinite(item.delayMs)).sort((a, b) => a.delayMs - b.delayMs)[0] || null;

  if (best) await selectGlobalProxy(config, best.name);

  const [exit, discord, speed] = await Promise.all([
    fetchExitInfo(config),
    checkDiscordThroughMihomo(config),
    measureDownloadSpeed(config)
  ]);

  return {
    proxyip,
    bestNode: best?.name || null,
    clashLatencyMs: best?.delayMs ?? null,
    realExitIp: exit.ip || "",
    realExitCountry: exit.country || "",
    realExitAsn: exit.asn || "",
    realExitOrg: exit.org || "",
    realExitRiskScore: exit.riskScore,
    realExitRiskRating: exit.riskRating,
    realExitNodeType: exit.nodeType,
    discordRealPathUsable: discord.ok,
    discordStatus: discord.status,
    downloadMbps: speed.downloadMbps,
    checkedAt: new Date().toISOString(),
    elapsedMs: Date.now() - started
  };
}

export async function fetchSubscription(subscriptionUrl) {
  const stdout = await curlSubscription(subscriptionUrl);
  validateSubscriptionText(stdout);
  return stdout;
}

async function curlSubscription(subscriptionUrl) {
  try {
    const { stdout } = await execFileAsync("curl", ["--noproxy", "*", "-sS", "-A", "clash", subscriptionUrl], {
      timeout: 30000,
      maxBuffer: 20 * 1024 * 1024
    });
    return stdout;
  } catch (error) {
    const reason = error.killed || error.signal === "SIGTERM" ? "timed out" : `failed with ${error.code || error.signal || "unknown error"}`;
    const detail = error.stderr?.trim() ? `: ${error.stderr.trim()}` : "";
    throw new Error(`Subscription fetch ${reason}${detail}`);
  }
}

export function validateSubscriptionText(text) {
  const body = text.trim();
  if (!body) throw new Error("Subscription fetch returned an empty response");
  if (!/^proxies:\s*$/m.test(body) && !/^\s*-\s*\{?name:/m.test(body)) {
    throw new Error(`Subscription response is not a mihomo config: ${body.slice(0, 120)}`);
  }
}

async function writeText(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

function compareRealPathResults(a, b) {
  return (
    Number(b.discordRealPathUsable === true) - Number(a.discordRealPathUsable === true) ||
    (a.realExitRiskScore ?? 100) - (b.realExitRiskScore ?? 100) ||
    (a.clashLatencyMs ?? 999999) - (b.clashLatencyMs ?? 999999) ||
    (b.downloadMbps ?? 0) - (a.downloadMbps ?? 0)
  );
}
