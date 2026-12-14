import { readFile } from "node:fs/promises";
import path from "node:path";

export async function loadConfig() {
  await loadDotEnv(path.resolve(".env"));
  return {
    edgeTunnelBaseUrl: trimSlash(process.env.EDGETUNNEL_BASE_URL || ""),
    edgeTunnelAdminPassword: process.env.EDGETUNNEL_ADMIN_PASSWORD || "",
    proxyipSourceUrl: process.env.PROXYIP_SOURCE_URL || "https://zip.cm.edu.kg/all.json",
    proxySourceUrls: process.env.PROXY_SOURCE_URLS || "",
    targetCountries: parseTargetCountries(process.env.TARGET_COUNTRIES || process.env.TARGET_COUNTRY || ""),
    riskScoreMax: number(process.env.RISK_SCORE_MAX, 20),
    maxCandidates: number(process.env.MAX_CANDIDATES, 30),
    discordServerUrl: process.env.DISCORD_SERVER_URL || "",
    discordBrowserProxy: process.env.DISCORD_BROWSER_PROXY || "",
    discordBrowserProfile: process.env.DISCORD_BROWSER_PROFILE || "./browser-profile/discord-check",
    candidateProxyCommand: process.env.CANDIDATE_PROXY_COMMAND || "",
    subscriptionUrl: process.env.SUBSCRIPTION_URL || "",
    realPathNodeLimit: number(process.env.REAL_PATH_NODE_LIMIT, 10),
    realPathMaxCandidates: number(process.env.REAL_PATH_MAX_CANDIDATES, 3),
    realPathDelayUrl: process.env.REAL_PATH_DELAY_URL || "https://www.gstatic.com/generate_204",
    realPathProxyPort: number(process.env.REAL_PATH_PROXY_PORT, 17897),
    realPathControllerPort: number(process.env.REAL_PATH_CONTROLLER_PORT, 19097),
    realPathSpeedtestUrl:
      process.env.REAL_PATH_SPEEDTEST_URL || "https://speed.cloudflare.com/__down?bytes=10000000",
    realPathDockerImage: process.env.REAL_PATH_DOCKER_IMAGE || "metacubex/mihomo:latest",
    realPathContainerName: process.env.REAL_PATH_CONTAINER_NAME || "proxyip-realpath-mihomo",
    realPathKeepContainer: ["1", "true"].includes(String(process.env.REAL_PATH_KEEP_CONTAINER || "").toLowerCase()),
    riskProxyHost: process.env.RISK_PROXY_HOST || "127.0.0.1",
    riskProxyPort: number(process.env.RISK_PROXY_PORT, 17890),
    ipapiIsKeys: process.env.IPAPI_IS_KEYS || process.env.IPAPI_IS_KEY || "",
    clashVergeApiUrl: process.env.CLASH_VERGE_API_URL || "http://127.0.0.1:9097/providers/proxies/tuhoic",
    dataDir: "data"
  };
}

export function parseTargetCountries(value) {
  const countries = String(value)
    .split(",")
    .map((country) => country.trim())
    .filter(Boolean);
  return countries.length > 0 ? countries : ["Japan", "Singapore", "Taiwan"];
}

async function loadDotEnv(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = value;
  }
}

function number(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function trimSlash(value) {
  return value.replace(/\/+$/, "");
}
