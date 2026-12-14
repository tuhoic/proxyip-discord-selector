import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkCandidateList, compareResults } from "./checker.js";
import { loadConfig } from "./config.js";
import { readJson, writeJson } from "./io.js";
import { fetchFromEdgeTunnel, loadAllJson } from "./proxyip-source.js";
import { parseProxyipAllCountries } from "./proxyip-parsers.js";
import { mergeIntoResults, recordReport, reputationFile } from "./reputation.js";
import { readFileSync, existsSync } from "node:fs";
import { BackgroundScanner } from "./scanner.js";

let scanner = null;

export function createApp(config) {
  if (!scanner) {
    scanner = new BackgroundScanner(config);
    scanner.start().catch(console.error);
  }
  
  return createServer(async (request, response) => {
  try {
    // 静态资源路由 (Static Files)
    if (!request.url.startsWith("/api/")) {
      const parsedUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
      const reqPath = parsedUrl.pathname === "/" ? "/index.html" : parsedUrl.pathname;
      const publicPath = path.join(process.cwd(), "public");
      const filePath = path.join(publicPath, reqPath);
      
      // 防止路径穿越攻击
      if (!filePath.startsWith(publicPath)) {
        response.writeHead(403);
        return response.end("Forbidden");
      }
      
      if (existsSync(filePath)) {
        let contentType = "text/html; charset=utf-8";
        if (filePath.endsWith(".css")) contentType = "text/css; charset=utf-8";
        if (filePath.endsWith(".js")) contentType = "application/javascript; charset=utf-8";
        
        response.writeHead(200, { "content-type": contentType });
        return response.end(readFileSync(filePath));
      } else {
        response.writeHead(404);
        return response.end("File not found");
      }
    }
    
    if (request.url === "/api/config" && request.method === "GET") {
      return json(response, { targetCountries: config.targetCountries });
    }
    if (request.url === "/api/candidates" && request.method === "POST") {
      const body = await readRequestJson(request);
      const candidates = await fetchFromEdgeTunnel(config, body.targetCountries);
      await writeJson(path.join(config.dataDir, "candidates.json"), candidates);
      return json(response, { candidates });
    }
    if (request.url === "/api/countries" && request.method === "GET") {
      const data = await loadAllJson(config);
      const countries = parseProxyipAllCountries(data);
      return json(response, { countries });
    }
    if (request.url === "/api/refresh-all" && request.method === "POST") {
      await scanner.forceRefreshPool();
      return json(response, { success: true });
    }
    if (request.url === "/api/scanner/status" && request.method === "GET") {
      return json(response, scanner.getStatus());
    }
    if (request.url === "/api/scanner/pause" && request.method === "POST") {
      scanner.pause();
      return json(response, { success: true });
    }
    if (request.url === "/api/scanner/resume" && request.method === "POST") {
      scanner.resume();
      return json(response, { success: true });
    }
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    if (url.pathname === "/api/results" && request.method === "GET") {
      const results = await readJson(path.join(config.dataDir, "results.json"), []);
      const enriched = await mergeIntoResults(results, reputationFile(config.dataDir));
      const filtered = filterResults(enriched, url.searchParams);
      const sortKey = url.searchParams.get("sort") || "";
      const sortOrder = url.searchParams.get("order") === "desc" ? "desc" : "asc";
      if (sortKey) {
        filtered.sort((a, b) => sortResults(a, b, sortKey, sortOrder));
      } else {
        filtered.sort(compareResultsWithReputation);
      }

      const pageSize = clampNumber(Number(url.searchParams.get("pageSize")), 1, 50000, 50);
      const page = clampNumber(Number(url.searchParams.get("page")), 1, Number.MAX_SAFE_INTEGER, 1);
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * pageSize;
      return json(response, {
        results: filtered.slice(start, start + pageSize),
        total,
        page: safePage,
        pageSize,
        totalPages
      });
    }
    if (url.pathname === "/api/real-path" && request.method === "GET") {
      const realPathResults = await readJson(path.join(config.dataDir, "real-path-results.json"), []);
      return json(response, { results: realPathResults });
    }
    if (url.pathname === "/api/stats" && request.method === "GET") {
      const results = await readJson(path.join(config.dataDir, "results.json"), []);
      const enriched = await mergeIntoResults(results, reputationFile(config.dataDir));
      const usable = enriched.filter((r) => r.proxyProtocol).length;
      const geoUnknown = enriched.filter((r) => !r.country && !r.countryCode).length;
      const low = enriched.filter((r) => r.riskScore != null && r.riskScore < 20).length;
      const med = enriched.filter((r) => r.riskScore != null && r.riskScore >= 20 && r.riskScore < 60).length;
      const high = enriched.filter((r) => r.riskScore != null && r.riskScore >= 60).length;
      const riskUnknown = enriched.length - low - med - high;
      const countryCount = new Map();
      for (const r of enriched) {
        const key = r.country || r.countryCode || "未知";
        countryCount.set(key, (countryCount.get(key) || 0) + 1);
      }
      const topCountries = [...countryCount.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name, count]) => ({ name, count }));
      return json(response, {
        total: enriched.length,
        usable,
        geoUnknown,
        riskLow: low,
        riskMed: med,
        riskHigh: high,
        riskUnknown,
        topCountries
      });
    }
    if (request.url === "/api/report" && request.method === "POST") {
      const body = await readRequestJson(request);
      if (!body.host) throw new Error("Missing host");
      if (!["success", "captcha", "blocked"].includes(body.result)) {
        throw new Error("result must be one of success|captcha|blocked");
      }
      await recordReport(body.host, body.result, reputationFile(config.dataDir));
      return json(response, { success: true });
    }
    if (request.url === "/api/set-proxyip" && request.method === "POST") {
      const body = await readRequestJson(request);
      if (!body.proxyip) throw new Error("Missing proxyip");
      
      const { setEdgeTunnelProxyip } = await import('./proxyip-source.js');
      await setEdgeTunnelProxyip(config, body.proxyip);
      
      const clashUrl = config.clashVergeApiUrl || "http://127.0.0.1:9097/providers/proxies/tuhoic";
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const clashRes = await fetch(clashUrl, {
          method: "PUT",
          headers: { "Authorization": "Bearer set-your-secret" },
          signal: controller.signal
        });
        if (!clashRes.ok) {
          const text = await clashRes.text();
          if (clashRes.status === 404) {
            return json(response, { success: true, warning: "EdgeTunnel 配置已成功修改！(因该订阅由 Clash Verge 界面接管，无法通过内核 API 自动刷新，请去软件内手动点一下刷新订阅)" });
          }
          throw new Error(`API 返回 ${clashRes.status}: ${text}`);
        }
      } catch (e) {
        console.error("Clash Verge refresh failed:", e);
        throw new Error("EdgeTunnel 已成功修改！但在尝试刷新本地 Clash 订阅时失败，原因: " + e.message);
      } finally {
        clearTimeout(timeout);
      }
      
      return json(response, { success: true });
    }
    response.writeHead(404);
    response.end("not found");
  } catch (error) {
    json(response, { error: error.message }, 500);
  }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = await loadConfig();
  const port = Number(process.env.PORT) || 8787;
  createApp(config).listen(port, "0.0.0.0", () => {
    console.log(`ProxyIP Discord Selector: http://0.0.0.0:${port}`);
  });
}

function json(response, body, status = 200) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readRequestJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function filterResults(results, params) {
  const countries = splitValues(params.get("country"));
  const protocols = splitValues(params.get("protocol"));
  const minReputation = clampNumber(params.get("minReputation"), 0, 1, 0);
  const excludeExitMismatch = params.get("excludeExitMismatch") === "true";
  const maxRisk = params.get("maxRisk") == null ? null : clampNumber(params.get("maxRisk"), 0, 100, 100);
  const query = String(params.get("q") || "").trim().toLowerCase();
  const nodeType = String(params.get("nodeType") || "").trim().toLowerCase();

  return results.filter((result) => {
    if (query) {
      const haystack = [result.proxyip, result.asn, result.org, result.country, result.countryCode]
        .map((v) => String(v || "").toLowerCase())
        .join(" ");
      if (!haystack.includes(query)) return false;
    }
    if (nodeType && !String(result.nodeType || "").toLowerCase().includes(nodeType)) return false;
    if (maxRisk != null && result.riskScore != null && result.riskScore > maxRisk) return false;
    if (countries.length > 0) {
      const country = toCode(result.countryCode);
      const exitCountry = toCode(result.exitCountryCode);
      if (!countries.some(code => code === country || code === exitCountry)) {
        return false;
      }
    }
    if (protocols.length > 0) {
      const proto = toCode(result.proxyProtocol);
      if (protocols.includes("USABLE") && !proto) return false;
      if (protocols.includes("RELAY") && proto) return false;
      if (!protocols.includes("USABLE") && !protocols.includes("RELAY") && !protocols.includes(proto)) return false;
    }
    if (minReputation > 0 && (result.score == null || result.score < minReputation)) return false;
    if (excludeExitMismatch && result.exitMismatch === true) return false;
    return true;
  });
}

function sortResults(a, b, key, order) {
  const direction = order === "desc" ? -1 : 1;
  let valA = a[key];
  let valB = b[key];
  if (key === "latencyMs" || key === "riskScore") {
    valA = valA == null ? 999999 : Number(valA);
    valB = valB == null ? 999999 : Number(valB);
    return (valA - valB) * direction;
  }
  valA = String(valA == null ? "" : valA).toLowerCase();
  valB = String(valB == null ? "" : valB).toLowerCase();
  if (valA === valB) return 0;
  return (valA < valB ? -1 : 1) * direction;
}

function splitValues(value) {
  const raw = value == null ? "" : String(value);
  return raw
    .split(/,/)
    .map(item => String(item).trim().toUpperCase())
    .filter(Boolean);
}

function compareResultsWithReputation(a, b) {
  const aScore = a.score == null ? -Infinity : a.score;
  const bScore = b.score == null ? -Infinity : b.score;
  if (aScore !== bScore) return bScore - aScore;
  return compareResults(a, b);
}

function toCode(value) {
  return String(value || "").toUpperCase();
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
