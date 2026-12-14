import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { markKeyUsed, pickKey } from "./ipapi-key-pool.js";

const execFileAsync = promisify(execFile);
const RISK_FIELDS = [
  "is_datacenter",
  "datacenter",
  "is_mobile",
  "mobile",
  "is_proxy",
  "proxy",
  "is_vpn",
  "vpn",
  "is_tor",
  "tor",
  "is_satellite",
  "satellite",
  "is_abuser",
  "abuser"
];

function extractIpAddress(candidate) {
  let host = candidate.trim();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end !== -1) {
      return host.slice(1, end);
    }
  }
  const parts = host.split(":");
  if (parts.length === 2) {
    const port = Number(parts[1]);
    if (Number.isInteger(port) && port >= 0 && port <= 65535) {
      return parts[0];
    }
  }
  return host;
}

function parseAbuserScore(value) {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  const match = String(value).match(/^([0-9.]+)/);
  return match ? Number(match[1]) : 0;
}

export function calculateRiskScore(data) {
  if (data.risk?.score != null) return Number(data.risk.score);
  if (data.risk_score != null) return Number(data.risk_score);

  let score = 0;
  if (data.is_bogon || data.is_tor) return 100;
  if (data.is_vpn) score += 45;
  if (data.is_proxy) score += 45;
  if (data.is_abuser) score += 40;

  if (data.is_datacenter) {
    score += 8.0;
  }

  const asnScore = parseAbuserScore(data.asn?.abuser_score);
  const companyScore = parseAbuserScore(data.company?.abuser_score);
  const maxAbuserScore = Math.max(asnScore, companyScore);
  score += maxAbuserScore * 50;

  return Math.min(100, Math.max(0, Number(score.toFixed(2))));
}

const fallbackLock = { lastCallAt: 0, minIntervalMs: 1500 };

let regionDisplayNames = null;
function regionName(code) {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return "";
  try {
    if (!regionDisplayNames) regionDisplayNames = new Intl.DisplayNames(["en"], { type: "region" });
    return regionDisplayNames.of(code.toUpperCase()) || "";
  } catch {
    return "";
  }
}

async function ipapiQueryUrl(target, config) {
  const keyEntry = await pickKey(config);
  const base = `https://api.ipapi.is/?q=${encodeURIComponent(target)}`;
  return keyEntry ? { url: `${base}&key=${encodeURIComponent(keyEntry.key)}`, key: keyEntry.key } : { url: base, key: null };
}

async function queryIpapiIs(target, config) {
  const { url, key } = await ipapiQueryUrl(target, config);
  try {
    const data = await fetchIpapi(url, config);
    if (data && data.error) throw new Error(`ipapi.is error: ${data.error}`);
    if (!data || (!data.location && !data.country_name && data.ip === undefined)) {
      throw new Error("ipapi.is returned empty payload");
    }
    if (key) await markKeyUsed(config, key);
    return data;
  } catch (err) {
    if (key && /403|Forbidden|Invalid API key/.test(err.message)) {
      const { markKeyInvalid } = await import("./ipapi-key-pool.js");
      await markKeyInvalid(config, key);
    }
    if (config?.riskProxyHost) {
      try {
        const { url: url2, key: key2 } = await ipapiQueryUrl(target, config);
        const data = await fetchIpapi(url2, config);
        if (key2) await markKeyUsed(config, key2);
        return data;
      } catch (proxyError2) {
        throw new Error(`ipapi.is unreachable via proxy and direct: ${proxyError2.message}`);
      }
    }
    throw err;
  }
}

async function fetchIpapi(url, config) {
  if (config?.riskProxyHost) {
    try {
      return await fetchJsonThroughProxy(url, config.riskProxyHost, config.riskProxyPort, 8000);
    } catch (proxyError) {
      try {
        return await fetchJsonDirect(url);
      } catch {
        throw new Error(`ipapi.is unreachable via proxy and direct: ${proxyError.message}`);
      }
    }
  }
  return fetchJsonDirect(url);
}

async function fetchJsonThroughProxy(url, proxyHost, proxyPort, timeoutMs) {
  const { stdout } = await execFileAsync(
    "curl",
    ["-sS", "--max-time", String(Math.ceil(timeoutMs / 1000)), "--proxy", `http://${proxyHost}:${proxyPort}`, url],
    { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 }
  );
  return JSON.parse(stdout);
}

async function fetchJsonDirect(url) {
  const response = await fetchWithTimeout(url, 8000);
  if (!response.ok) {
    throw new Error(`ipapi.is returned ${response.status}`);
  }
  return response.json();
}

export async function getRisk(candidate, config) {
  const started = Date.now();
  const target = extractIpAddress(candidate);
  let data = null;
  let geoSource = "ipapi.is";
  try {
    data = await queryIpapiIs(target, config);
  } catch (err) {
    const fallback = await fallbackGeo(target);
    if (!fallback) throw err;
    data = {
      location: { country: fallback.country || "", country_code: fallback.countryCode || "" },
      asn: { asn: fallback.as || "", org: fallback.org || fallback.isp || "" }
    };
    geoSource = "ip-api.com";
  }
  const hasRiskData = geoSource === "ipapi.is" && hasRiskSignals(data);
  const calculatedScore = hasRiskData ? calculateRiskScore(data) : null;
  const countryCode = data.location?.country_code || data.country_code || data.cc || "";
  const risk = {
    country: data.location?.country || data.country || regionName(countryCode),
    countryCode,
    asn: data.asn?.asn || data.asn || "",
    org: data.asn?.org || data.company?.name || data.organization || "",
    riskScore: calculatedScore,
    riskFlags: hasRiskData
      ? {
          datacenter: Boolean(data.is_datacenter ?? data.datacenter),
          proxy: Boolean(data.is_proxy ?? data.proxy),
          vpn: Boolean(data.is_vpn ?? data.vpn),
          tor: Boolean(data.is_tor ?? data.tor),
          abuser: Boolean(data.is_abuser ?? data.abuser),
          bogon: Boolean(data.is_bogon ?? data.bogon),
          mobile: Boolean(data.is_mobile ?? data.mobile),
          satellite: Boolean(data.is_satellite ?? data.satellite)
        }
      : null,
    geoSource,
    raw: data
  };
  if (!hasRiskData) {
    return { ...risk, nodeType: "unknown", riskRating: "未知" };
  }
  return { ...risk, nodeType: classifyNodeType(risk), riskRating: formatRiskRating(risk.riskScore) };
}

async function fallbackGeo(ip) {
  const now = Date.now();
  const wait = fallbackLock.lastCallAt + fallbackLock.minIntervalMs - now;
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  fallbackLock.lastCallAt = Date.now();
  try {
    const response = await fetchWithTimeout(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,countryCode,as,org,isp`,
      5000
    );
    if (!response.ok) return null;
    const data = await response.json();
    if (data.status !== "success") return null;
    return data;
  } catch {
    return null;
  }
}

export function isLowRisk(risk, maxScore) {
  if (risk.riskScore == null || !risk.riskFlags) return false;
  const flags = risk.riskFlags || {};
  return (
    risk.riskScore <= maxScore &&
    !flags.proxy &&
    !flags.vpn &&
    !flags.tor &&
    !flags.abuser &&
    !flags.bogon &&
    !flags.mobile &&
    !flags.satellite
  );
}

export function classifyNodeType(risk) {
  const flags = risk.riskFlags || {};
  if (Object.keys(flags).length === 0) return "unknown";
  if (flags.datacenter) return "Datacenter";
  if (flags.mobile) return "Mobile";
  if (flags.proxy) return "Proxy";
  if (flags.vpn) return "VPN";
  if (flags.tor) return "Tor";
  if (flags.satellite) return "Satellite";
  return "Residential";
}

export function hasRiskSignals(data) {
  return RISK_FIELDS.some((field) => Object.hasOwn(data || {}, field));
}

export function formatRiskRating(score) {
  const value = Number.isFinite(Number(score)) ? Number(score) : 100;
  const label = value < 20 ? "轻微风险" : value < 60 ? "中等风险" : "高风险";
  return `${value.toFixed(2)}% ${label}`;
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}
