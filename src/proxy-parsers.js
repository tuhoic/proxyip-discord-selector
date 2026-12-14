const IP_PORT_PATTERN = /(?:\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b)(?::\d{2,5})/i;
const PROTOCOL_PREFIX = /^(socks5|socks4|http|https):\/\/([^:\s]+)(?::(\d{1,5}))?/i;

export function parseProxySourceEntry(entry) {
  const value = String(entry || "").trim();
  if (!value) return null;
  const [url, protocol] = value.split("|").map((part) => part.trim());
  if (!url) return null;
  return { url, protocol: normalizeProtocol(protocol) };
}

export function parseProxySourceUrls(configValue) {
  return String(configValue || "")
    .split(",")
    .map(parseProxySourceEntry)
    .filter(Boolean);
}

export function parseProxyListText(text, defaultProtocol = "http") {
  const found = new Map();
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const protoMatch = line.match(PROTOCOL_PREFIX);
    let protocol, ipPort;
    if (protoMatch) {
      protocol = normalizeProtocol(protoMatch[1]);
      const host = protoMatch[2];
      const port = protoMatch[3] ? Number(protoMatch[3]) : 80;
      ipPort = { host, port };
    } else {
      const match = line.match(IP_PORT_PATTERN);
      if (!match) continue;
      const [host, port] = match[0].split(":");
      ipPort = { host, port: Number(port) || 80 };
      protocol = normalizeProtocol(defaultProtocol);
    }
    if (!ipPort.port || ipPort.port < 1 || ipPort.port > 65535) continue;

    const key = `${protocol}|${ipPort.host}|${ipPort.port}`;
    if (!found.has(key)) found.set(key, { ip: ipPort.host, port: ipPort.port, protocol });
  }
  return [...found.values()];
}

export function parseProxyJsonList(payload, defaultProtocol = "http") {
  const found = new Map();
  if (!payload || !Array.isArray(payload.data)) return [];
  for (const item of payload.data) {
    if (!item || !item.ip) continue;
    const protocols = Array.isArray(item.protocols) ? item.protocols : [item.protocol || defaultProtocol];
    const port = Number(item.port) || 80;
    for (const proto of protocols) {
      const normalized = normalizeProtocol(proto);
      if (!normalized) continue;
      const key = `${normalized}|${item.ip}|${port}`;
      if (!found.has(key)) found.set(key, { ip: item.ip, port, protocol: normalized, country: item.country || "" });
    }
  }
  return [...found.values()];
}

export function mergeProxyLists(lists) {
  const merged = new Map();
  for (const entry of lists) {
    if (!entry?.ip) continue;
    const key = `${entry.protocol}|${entry.ip}|${entry.port}`;
    if (!merged.has(key)) merged.set(key, { ip: entry.ip, port: entry.port, protocol: entry.protocol, country: entry.country || "" });
  }
  return [...merged.values()];
}

export function proxyKey(entry) {
  return `${entry.protocol}|${entry.ip}|${entry.port}`;
}

function normalizeProtocol(value) {
  const v = String(value || "").toLowerCase();
  if (v === "socks5" || v === "socks") return "socks5";
  if (v === "socks4") return "socks4";
  if (v === "https") return "http";
  if (v === "http") return "http";
  if (v === "auto" || v === "") return null;
  return null;
}
