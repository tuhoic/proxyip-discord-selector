export {
  extractProxyips,
  filterProxyipsByTargetCountries,
  parseEdgeTunnelAddApiProxyips,
  parseEdgeTunnelAddApiRecords,
  parseProxyipAllJson,
  parseProxyipAllCountries
} from "./proxyip-parsers.js";
import { filterProxyipsByTargetCountries, parseEdgeTunnelAddApiProxyips, parseEdgeTunnelAddApiRecords, parseProxyipAllJson, parseProxyipAllCountries } from "./proxyip-parsers.js";
import { parseProxySourceUrls, parseProxyListText, parseProxyJsonList, mergeProxyLists } from "./proxy-parsers.js";
import { stat } from "node:fs/promises";
import path from "node:path";
import { readJson, writeJson } from "./io.js";

const USER_AGENT = "Mozilla/5.0 ProxyIP-Discord-Selector";
const PROXY_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export async function loadProxySources(config, { noCache = false } = {}) {
  const sources = parseProxySourceUrls(config.proxySourceUrls);
  if (sources.length === 0) return [];

  const cacheFile = path.join(config.dataDir, "proxies.json");

  if (!noCache) {
    const cached = await readCachedProxySources(cacheFile);
    if (cached) return cached;
  }

  const results = await Promise.allSettled(sources.map((source) => fetchProxySource(source)));
  const entries = mergeProxyLists(
    results
      .filter((result) => result.status === "fulfilled")
      .flatMap((result) => result.value)
  );

  if (entries.length > 0) {
    const payload = { fetchedAt: new Date().toISOString(), sources: sources.length, entries };
    await writeJson(cacheFile, payload);
  }

  return entries;
}

async function readCachedProxySources(cacheFile) {
  const cached = await readJson(cacheFile, null);
  if (!cached || !Array.isArray(cached.entries) || cached.entries.length === 0) return null;
  try {
    const stats = await stat(cacheFile);
    if (Date.now() - stats.mtimeMs > PROXY_CACHE_TTL_MS) return null;
  } catch {
    return null;
  }
  return cached.entries;
}

async function fetchProxySource(source) {
  const response = await fetchWithTimeout(source.url, 25000, {
    headers: { accept: "text/plain,application/json,*/*", "user-agent": USER_AGENT }
  });
  if (!response.ok) throw new Error(`${source.url} returned ${response.status}`);
  const text = await response.text();
  const trimmed = text.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    return parseProxyJsonList(JSON.parse(text), source.protocol);
  }
  return parseProxyListText(text, source.protocol);
}

export async function fetchFromEdgeTunnel(config, targetCountries = null) {
  const direct = await tryFetchProxyipSource(config, targetCountries);
  if (direct.length > 0) return direct;

  const viaAdmin = await fetchViaEdgeTunnelAddApi(config, targetCountries);
  if (viaAdmin.length > 0) return viaAdmin.slice(0, config.maxCandidates);

  throw new Error("No PROXYIP candidates found from direct source or EdgeTunnel admin fallback");
}

export async function tryFetchProxyipSource(config, targetCountries, noLimit = false) {
  const data = await loadAllJson(config);
  const results = parseProxyipAllJson(data, targetCountries);
  if (noLimit) return results;
  const maxCandidates = config.maxCandidates;
  return results.slice(0, maxCandidates);
}

export async function loadAllJson(config) {
  const sourceUrl = config.proxyipSourceUrl;
  if (!sourceUrl) return null;
  
  let data = null;
  const cacheFile = path.join(config.dataDir, "all.json");
  
  try {
    const stats = await stat(cacheFile);
    if (Date.now() - stats.mtimeMs < 12 * 60 * 60 * 1000) { // 12 hours cache
      data = await readJson(cacheFile, null);
    }
  } catch {
    // Cache miss or error
  }

  if (!data) {
    try {
      const response = await fetchWithTimeout(sourceUrl, 20000, {
        headers: {
          accept: "application/json,text/plain,*/*",
          "user-agent": USER_AGENT
        }
      });
      const text = await response.text();
      if (!response.ok || !looksLikeJson(text)) throw new Error(`Bad response: ${response.status}`);

      data = JSON.parse(text);
      await writeJson(cacheFile, data);
    } catch (error) {
      console.warn(`[loadAllJson] Live fetch failed (${error.message}), falling back to cached all.json`);
      data = await readJson(cacheFile, null);
    }
  }

  return data;
}

export async function setEdgeTunnelProxyip(config, ip) {
  if (!config.edgeTunnelBaseUrl || !config.edgeTunnelAdminPassword) {
    throw new Error("Missing EdgeTunnel credentials");
  }
  const cookie = await loginEdgeTunnel(config.edgeTunnelBaseUrl, config.edgeTunnelAdminPassword);
  
  const configUrl = `${config.edgeTunnelBaseUrl}/admin/config.json`;
  const resGet = await fetchWithTimeout(configUrl, 15000, {
    headers: { cookie, accept: "application/json", "user-agent": USER_AGENT }
  });
  if (!resGet.ok) throw new Error("Failed to fetch current config from EdgeTunnel");
  const currentConfig = JSON.parse(await resGet.text());

  if (!currentConfig["反代"]) {
    currentConfig["反代"] = {};
  }
  currentConfig["反代"]["PROXYIP"] = ip;

  const resPost = await fetchWithTimeout(configUrl, 15000, {
    method: "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      "user-agent": USER_AGENT,
      "referer": `${config.edgeTunnelBaseUrl}/admin`
    },
    body: JSON.stringify(currentConfig),
    redirect: "manual"
  });
  
  if (resPost.status !== 302 && !resPost.ok) {
    throw new Error(`Failed to save config: ${resPost.status}`);
  }
  return true;
}

export async function fetchViaEdgeTunnelAddApi(config, targetCountries = null) {
  if (!config.edgeTunnelBaseUrl || !config.edgeTunnelAdminPassword || !config.proxyipSourceUrl) return [];
  const cookie = await loginEdgeTunnel(config.edgeTunnelBaseUrl, config.edgeTunnelAdminPassword);
  const url = new URL(`${config.edgeTunnelBaseUrl}/admin/getADDAPI`);
  url.searchParams.set("url", config.proxyipSourceUrl);
  url.searchParams.set("port", "443");
  const response = await fetchWithTimeout(url, 30000, {
    headers: { cookie, accept: "application/json", "user-agent": USER_AGENT },
    redirect: "manual"
  });
  if (!response.ok) return [];
  const text = await response.text();
  if (!looksLikeJson(text)) return [];
  const payload = JSON.parse(text);
  const records = parseEdgeTunnelAddApiRecords(payload);
  const targetProxyips = filterProxyipsByTargetCountries(records, targetCountries || config.targetCountries || []);
  return targetProxyips.length > 0 ? targetProxyips : parseEdgeTunnelAddApiProxyips(payload);
}

async function loginEdgeTunnel(baseUrl, password) {
  const response = await fetchWithTimeout(`${baseUrl}/login`, 15000, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": USER_AGENT
    },
    body: new URLSearchParams({ password })
  });
  if (!response.ok) throw new Error(`EdgeTunnel login failed: ${response.status}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("EdgeTunnel login did not return an auth cookie");
  return cookie;
}

async function fetchWithTimeout(url, timeoutMs, init = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function looksLikeJson(text) {
  const trimmed = text.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}
