import net from "node:net";

const PROBE_TIMEOUT_MS = 6000;
const MAX_CONCURRENT = 4;
const EXIT_TARGET_HOST = "ip-api.com";
const EXIT_TARGET_PORT = 80;
const EXIT_PATH = "/json/?fields=status,country,countryCode,timezone,query,as,org,isp";

const exitRequest = [
  `GET ${EXIT_PATH} HTTP/1.1`,
  `Host: ${EXIT_TARGET_HOST}`,
  "User-Agent: curl/8.5.0",
  "Accept: application/json",
  "Connection: close",
  "",
  ""
].join("\r\n");

let activeProbes = 0;
const probeWaiters = [];

export async function probeExit(host, port, protocol) {
  if (activeProbes >= MAX_CONCURRENT) {
    await new Promise((resolve) => probeWaiters.push(resolve));
  }
  activeProbes += 1;
  try {
    return await runProbe(host, port, protocol);
  } finally {
    activeProbes -= 1;
    const next = probeWaiters.shift();
    if (next) {
      activeProbes += 1;
      next();
    }
  }
}

async function runProbe(host, port, protocol) {
  const started = Date.now();
  const probeBody = protocol === "socks5" ? probeSocks5Body : probeHttpBody;
  const body = await probeBody(host, port);
  if (body == null) return null;
  return buildExit(body, host, Date.now() - started);
}

function buildExit(body, host, latencyMs) {
  let data;
  try {
    data = JSON.parse(body);
  } catch (error) {
    console.error(`[exit-probe] ${host} invalid json body:`, error.message);
    return null;
  }
  if (!data || data.status !== "success") {
    console.error(`[exit-probe] ${host} target failed:`, data ? data.message : "no response");
    return null;
  }
  return {
    exitIp: data.query,
    country: data.country || "",
    countryCode: data.countryCode || "",
    timezone: data.timezone || "",
    asn: data.as || "",
    org: data.org || data.isp || "",
    latencyMs,
    exitMismatch: data.query != null && data.query !== host
  };
}

function probeHttpBody(proxyHost, proxyPort) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: proxyHost, port: proxyPort });
    const timeout = setTimeout(() => cleanup(null), PROBE_TIMEOUT_MS);
    let settled = false;
    let buffer = Buffer.alloc(0);
    let step = "connect";

    function cleanup(body) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.destroy();
      resolve(body);
    }

    socket.setTimeout(PROBE_TIMEOUT_MS, () => cleanup(null));
    socket.on("connect", () => {
      socket.write(
        [
          `CONNECT ${EXIT_TARGET_HOST}:${EXIT_TARGET_PORT} HTTP/1.1`,
          `Host: ${EXIT_TARGET_HOST}:${EXIT_TARGET_PORT}`,
          "Proxy-Connection: keep-alive",
          "",
          ""
        ].join("\r\n")
      );
      step = "tunnel";
    });
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (step === "tunnel") {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) return;
        const statusMatch = buffer.toString("latin1", 0, headerEnd).match(/^HTTP\/1\.[01]\s+(\d{3})/);
        if (!statusMatch || Number(statusMatch[1]) < 200 || Number(statusMatch[1]) >= 300) {
          cleanup(null);
          return;
        }
        buffer = buffer.subarray(headerEnd + 4);
        step = "http";
        socket.write(exitRequest);
      }
      if (step === "http") {
        const body = tryExtractBody(buffer);
        if (body !== null) cleanup(body);
      }
    });
    socket.on("error", () => cleanup(null));
    socket.on("close", () => {
      if (step === "http" && !settled) {
        const body = tryExtractBody(buffer);
        if (body !== null) cleanup(body);
      }
    });
  });
}

function probeSocks5Body(proxyHost, proxyPort) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: proxyHost, port: proxyPort });
    const timeout = setTimeout(() => cleanup(null), PROBE_TIMEOUT_MS);
    let settled = false;
    let buffer = Buffer.alloc(0);
    let step = "greet";

    function cleanup(body) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.destroy();
      resolve(body);
    }

    socket.setTimeout(PROBE_TIMEOUT_MS, () => cleanup(null));
    socket.on("connect", () => socket.write(Buffer.from([0x05, 0x01, 0x00])));
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (step === "greet") {
        if (buffer.length < 2) return;
        if (buffer[0] !== 0x05 || buffer[1] !== 0x00) {
          cleanup(null);
          return;
        }
        buffer = buffer.subarray(2);
        step = "negotiate";
        socket.write(buildSocksConnectRequest());
      }
      if (step === "negotiate") {
        const len = socksReplyLength(buffer);
        if (len === null) return;
        if (buffer[1] !== 0x00) {
          cleanup(null);
          return;
        }
        buffer = buffer.subarray(len);
        step = "http";
        socket.write(exitRequest);
      }
      if (step === "http") {
        const body = tryExtractBody(buffer);
        if (body !== null) cleanup(body);
      }
    });
    socket.on("error", () => cleanup(null));
    socket.on("close", () => {
      if (step === "http" && !settled) {
        const body = tryExtractBody(buffer);
        if (body !== null) cleanup(body);
      }
    });
  });
}

function buildSocksConnectRequest() {
  const domain = Buffer.from(EXIT_TARGET_HOST);
  const header = Buffer.from([0x05, 0x01, 0x00, 0x03, domain.length]);
  const port = Buffer.alloc(2);
  port.writeUInt16BE(EXIT_TARGET_PORT);
  return Buffer.concat([header, domain, port]);
}

function socksReplyLength(buffer) {
  if (buffer.length < 4) return null;
  switch (buffer[3]) {
    case 0x01:
      return buffer.length >= 10 ? 10 : null;
    case 0x03:
      return buffer.length >= 5 && buffer.length >= 4 + 1 + buffer[4] + 2 ? 4 + 1 + buffer[4] + 2 : null;
    case 0x04:
      return buffer.length >= 4 + 16 + 2 ? 4 + 16 + 2 : null;
    default:
      return null;
  }
}

function tryExtractBody(buffer) {
  const headerEnd = buffer.indexOf("\r\n\r\n");
  if (headerEnd === -1) return null;
  const headerText = buffer.toString("latin1", 0, headerEnd);
  const headers = {};
  for (const line of headerText.split("\r\n").slice(1)) {
    const sep = line.indexOf(":");
    if (sep !== -1) headers[line.slice(0, sep).trim().toLowerCase()] = line.slice(sep + 1).trim();
  }
  const bodyStart = headerEnd + 4;
  const body = buffer.subarray(bodyStart);
  const transferEncoding = headers["transfer-encoding"];
  if (transferEncoding && transferEncoding.toLowerCase().includes("chunked")) {
    return decodeChunked(body);
  }
  const contentLength = headers["content-length"];
  if (contentLength != null) {
    if (body.length < Number(contentLength)) return null;
    return body.toString("latin1", 0, Number(contentLength));
  }
  return body.toString("latin1");
}

function decodeChunked(body) {
  const chunks = [];
  let offset = 0;
  while (true) {
    const lineEnd = body.indexOf(0x0d, offset);
    if (lineEnd === -1 || body[lineEnd + 1] !== 0x0a) return null;
    const sizeText = body.slice(offset, lineEnd).toString("latin1").split(";")[0].trim();
    const size = parseInt(sizeText, 16);
    if (!Number.isFinite(size)) return null;
    if (size === 0) return Buffer.concat(chunks).toString("latin1");
    const chunkStart = lineEnd + 2;
    if (chunkStart + size + 2 > body.length) return null;
    chunks.push(body.subarray(chunkStart, chunkStart + size));
    offset = chunkStart + size + 2;
  }
}