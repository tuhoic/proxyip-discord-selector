import path from "node:path";
import net from "node:net";
import { checkDiscordAppUsability, checkDiscordReachability } from "./discord.js";
import { probeExit } from "./exit-probe.js";
import { readJson, writeJson } from "./io.js";
import { getRisk, isLowRisk } from "./risk.js";

const PROBE_TIMEOUT_MS = 4000;

export function splitHostPort(candidate) {
  const value = String(candidate || "").trim();
  const match = value.match(/^(?:\w+:\/\/)?([^:\s]+):(\d{1,5})$/);
  if (match) {
    const port = Number(match[2]);
    if (port >= 1 && port <= 65535) return { host: match[1], port, hasPort: true };
  }
  return { host: value, port: null, hasPort: false };
}

export async function detectProxyProtocol(candidate) {
  const { host, port, hasPort } = splitHostPort(candidate);
  if (!hasPort) return null;

  if (await probeSocks5(host, port)) return "socks5";
  if (await probeHttpConnect(host, port)) return "http";
  return null;
}

async function probeSocks5(host, port) {
  return probeSocket(host, port, (socket) => {
    socket.write(Buffer.from([0x05, 0x01, 0x00]));
  }, (buffer) => buffer.length >= 2 && buffer[0] === 0x05 && buffer[1] === 0x00);
}

async function probeHttpConnect(host, port) {
  const connectReq = [
    "CONNECT www.gstatic.com:443 HTTP/1.1",
    "Host: www.gstatic.com:443",
    "Proxy-Connection: keep-alive",
    "",
    ""
  ].join("\r\n");
  return probeSocket(host, port, (socket) => {
    socket.write(connectReq);
  }, (buffer) => {
    const text = buffer.toString("latin1");
    const statusMatch = text.match(/^HTTP\/1\.[01]\s+(\d{3})/);
    return statusMatch && Number(statusMatch[1]) >= 200 && Number(statusMatch[1]) < 300;
  });
}

function probeSocket(host, port, onConnect, checkResponse) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timeout = setTimeout(() => cleanup(false), PROBE_TIMEOUT_MS);
    let settled = false;

    function cleanup(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.destroy();
      resolve(result);
    }

    socket.setTimeout(PROBE_TIMEOUT_MS, () => cleanup(false));
    socket.on("connect", () => onConnect(socket));
    socket.on("data", (buffer) => {
      if (checkResponse(buffer)) cleanup(true);
    });
    socket.on("error", () => cleanup(false));
    socket.on("close", () => cleanup(false));
  });
}

export async function checkCandidates(config, { appCheck = false } = {}) {
  const candidatesFile = path.join(config.dataDir, "candidates.json");
  const candidates = await readJson(candidatesFile, []);
  const results = await checkCandidateList(config, candidates, { appCheck });
  await writeJson(path.join(config.dataDir, "results.json"), results);
  return results;
}

export async function checkCandidateList(config, candidates, { appCheck = false, onResult = null, abortState = null } = {}) {
  const items = candidates; // Consume the full unfiltered pool passed from source
  const results = [];
  const concurrencyLimit = 10;
  let nextIndex = 0;
  
  const quantity = config.quantity || 20;
  const timeoutMs = (config.timeout || 60) * 1000;
  const nodeTypeCondition = config.nodeType || "any";
  const maxRisk = config.maxRisk !== undefined ? config.maxRisk : 100;
  
  console.log(`[${new Date().toISOString()}] Start pipeline: Pool=${items.length}, Target=${quantity}, Timeout=${timeoutMs}ms, Node=${nodeTypeCondition}, MaxRisk=${maxRisk}`);

  let validCount = 0;
  let isDone = false;
  
  return new Promise((resolve) => {
    // Global Time Limit
    const timer = setTimeout(() => {
      isDone = true;
      resolve(results.sort(compareResults));
    }, timeoutMs);

    const worker = async () => {
      while (nextIndex < items.length && !isDone && (!abortState || !abortState.aborted)) {
        const index = nextIndex++;
        const proxyip = items[index];
        const result = await checkOneCandidate(config, proxyip, { appCheck });
        
        // Base Requirements
        if (result.riskError) { 
          // API error, skip hard failing
        }
        
        // We'll keep it.
        let isPerfect = true;
        let failReason = "";
        
        if (result.riskScore > maxRisk) { isPerfect = false; failReason = `Risk (${result.riskScore}) > ${maxRisk}`; }
        else if (nodeTypeCondition === "Residential" && result.nodeType !== "Residential") { isPerfect = false; failReason = `Type (${result.nodeType}) != Residential`; }
        else if (nodeTypeCondition === "Datacenter" && result.nodeType !== "Datacenter") { isPerfect = false; failReason = `Type (${result.nodeType}) != Datacenter`; }
        
        if (isPerfect) {
          validCount++;
        } else {
          console.log(`[Soft constraint missed] ${proxyip} -> ${failReason}`);
        }
        
        results.push(result);
        if (onResult) onResult(result);
        
        if (validCount >= quantity) {
          isDone = true;
          clearTimeout(timer);
          resolve(results.sort(compareResults));
          return;
        }
      }
    };

    const workers = Array.from({ length: Math.min(concurrencyLimit, items.length) }, worker);
    Promise.all(workers).then(() => {
      if (!isDone) {
        isDone = true;
        clearTimeout(timer);
        resolve(results.sort(compareResults));
      }
    });
  });
}

export async function probeTcpLatency(host, port = 443, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.createConnection({ host, port });
    let settled = false;

    const timer = setTimeout(() => cleanup(null), timeoutMs);

    function cleanup(latency) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(latency);
    }

    socket.setTimeout(timeoutMs, () => cleanup(null));
    socket.on("connect", () => cleanup(Date.now() - started));
    socket.on("error", () => cleanup(null));
    socket.on("close", () => cleanup(null));
  });
}

export async function checkOneCandidate(config, proxyip, { appCheck }) {
  const { host, port, hasPort } = splitHostPort(proxyip);
  const result = {
    proxyip,
    port: port || null,
    proxyProtocol: null,
    source: hasPort ? "proxy-list" : "all.json",
    checkedAt: new Date().toISOString(),
    countryMatch: false,
    lowRisk: false,
    discordReachable: null,
    discordAppUsable: null,
    latencyMs: null
  };

  const latencyPromise = (async () => {
    const latencyPort = hasPort ? port : 443;
    let ms = await probeTcpLatency(host, latencyPort);
    if (ms == null && !hasPort) {
      ms = await probeTcpLatency(host, 80);
    }
    return ms;
  })();

  try {
    if (hasPort) {
      result.proxyProtocol = await detectProxyProtocol(proxyip);
      if (result.proxyProtocol) {
        const exit = await probeExit(host, port, result.proxyProtocol);
        if (exit) {
          result.exitCountry = exit.country;
          result.exitCountryCode = exit.countryCode;
          result.timezone = exit.timezone;
          result.exitIp = exit.exitIp;
          result.exitMismatch = exit.exitMismatch;
          result.exitLatencyMs = exit.latencyMs;
        } else {
          result.exitProbeFailed = true;
        }
      }
    }
    const [latencyMs, risk] = await Promise.all([
      latencyPromise,
      getRisk(host, config).catch((err) => {
        result.riskError = err.message;
        return null;
      })
    ]);
    result.latencyMs = latencyMs;
    if (risk) {
      Object.assign(result, risk);
      result.countryMatch = matchesAnyTargetCountry(risk, config.targetCountries || [config.targetCountry]);
      result.lowRisk = isLowRisk(risk, config.riskScoreMax);
    }
  } catch (error) {
    result.riskError = error.message;
    result.latencyMs = await latencyPromise.catch(() => null);
  }

  if (appCheck) {
    const app = await checkDiscordAppUsability(config, proxyip);
    result.discordAppUsable = app.ok;
    result.discordApp = app;
  }

  return result;
}

export function matchesAnyTargetCountry(risk, targetCountries) {
  const targets = new Set(targetCountries.filter(Boolean).map((value) => String(value).toLowerCase()));
  return [risk.country, risk.countryCode].filter(Boolean).some((value) => targets.has(String(value).toLowerCase()));
}

export function compareResults(a, b) {
  return score(b) - score(a) || (a.latencyMs || 999999) - (b.latencyMs || 999999);
}

function score(result) {
  return (
    Number(result.discordAppUsable === true) * 1000 +
    Number(result.lowRisk === true) * 100 +
    Number(result.countryMatch === true) * 50 -
    Number(result.riskScore || 100)
  );
}
