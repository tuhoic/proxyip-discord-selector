import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { classifyNodeType, formatRiskRating, calculateRiskScore, hasRiskSignals } from "./risk.js";
import { markKeyUsed, pickKey } from "./ipapi-key-pool.js";

const execFileAsync = promisify(execFile);

export async function fetchExitInfo(config) {
  const keyEntry = await pickKey(config);
  const url = keyEntry
    ? `https://api.ipapi.is?key=${encodeURIComponent(keyEntry.key)}`
    : "https://api.ipapi.is";
  const text = await curlThroughMihomo(config, ["-sS", url]);
  const data = JSON.parse(text);
  if (keyEntry && data?.ip) await markKeyUsed(config, keyEntry.key);
  return normalizeExitInfo(data);
}

export async function checkDiscordThroughMihomo(config) {
  try {
    const output = await curlThroughMihomo(config, [
      "-sS",
      "-o",
      "/dev/null",
      "-w",
      "%{http_code}",
      "--max-time",
      "20",
      "https://discord.com/"
    ]);
    const status = Number(output.trim());
    return { ok: status >= 200 && status < 500, status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function measureDownloadSpeed(config) {
  try {
    const output = await curlThroughMihomo(config, [
      "-L",
      "-sS",
      "-o",
      "/dev/null",
      "-w",
      "%{speed_download}",
      "--max-time",
      "20",
      config.realPathSpeedtestUrl
    ]);
    return { downloadMbps: bytesPerSecondToMbps(Number(output.trim())) };
  } catch {
    return { downloadMbps: null };
  }
}

export function normalizeExitInfo(data) {
  const hasRiskData = hasRiskSignals(data);
  const riskScore = hasRiskData ? calculateRiskScore(data) : null;
  const risk = {
    riskFlags: hasRiskData ? {
      datacenter: Boolean(data.is_datacenter ?? data.datacenter),
      proxy: Boolean(data.is_proxy ?? data.proxy),
      vpn: Boolean(data.is_vpn ?? data.vpn),
      tor: Boolean(data.is_tor ?? data.tor),
      mobile: Boolean(data.is_mobile ?? data.mobile),
      satellite: Boolean(data.is_satellite ?? data.satellite)
    } : null
  };
  return {
    ip: data.ip || data.clientIp || "",
    country: data.location?.country || data.country || "",
    asn: data.asn?.asn || data.asn || "",
    org: data.asn?.org || data.company?.name || data.organization || "",
    riskScore,
    riskRating: hasRiskData ? formatRiskRating(riskScore) : "未知",
    nodeType: classifyNodeType(risk)
  };
}

export function bytesPerSecondToMbps(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond)) return null;
  return Number(((bytesPerSecond * 8) / 1_000_000).toFixed(2));
}

async function curlThroughMihomo(config, args) {
  const proxyHost = config.riskProxyHost || "127.0.0.1";
  const { stdout } = await execFileAsync("curl", ["--proxy", `http://${proxyHost}:${config.realPathProxyPort}`, ...args], {
    timeout: 30000,
    maxBuffer: 5 * 1024 * 1024
  });
  return stdout;
}
