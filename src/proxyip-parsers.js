const PROXYIP_PATTERN = /(?:\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b)(?::\d{2,5})?/gi;
const IGNORE_HOSTS = new Set(["discord.com", "cloudflare.com", "pages.dev", "github.com"]);

export function parseProxyipAllJson(data, targetCountries = null) {
  if (!Array.isArray(data?.data)) return [];
  
  let validItems = data.data.filter((item) => (Array.isArray(item.port) ? item.port.includes(443) : item.port === 443));
  
  if (targetCountries && targetCountries.includes("GLOBAL_RANDOM")) {
    validItems.sort(() => Math.random() - 0.5);
  } else if (targetCountries && targetCountries.length > 0) {
    const targets = countryTargets(targetCountries);
    validItems = validItems.filter(item => {
      const countryCode = String(item.meta?.country || "").toLowerCase();
      const countryEn = String(item.meta?.country_en || "").toLowerCase();
      const countryCn = String(item.meta?.country_cn || "").toLowerCase();
      return targets.has(countryCode) || targets.has(countryEn) || targets.has(countryCn);
    });
  }
  
  return unique(validItems.map((item) => item.ip).filter(Boolean));
}

export function parseProxyipAllCountries(data) {
  if (!Array.isArray(data?.data)) return [];
  const countries = new Map();
  for (const item of data.data) {
    if (item.meta && item.meta.country && item.meta.country_en) {
      countries.set(item.meta.country_en, item.meta.country);
    }
  }
  const result = [];
  for (const [name, code] of countries.entries()) {
    result.push({ name, code });
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

export function parseEdgeTunnelAddApiProxyips(payload) {
  return parseEdgeTunnelAddApiRecords(payload).map((record) => record.ip);
}

export function parseEdgeTunnelAddApiRecords(payload) {
  if (!payload?.success || !Array.isArray(payload.data)) return [];
  const records = [];
  let current = null;
  let lastCountry = "";
  for (const line of payload.data) {
    const text = String(line);
    const ipMatch = text.match(/"ip"\s*:\s*"([^"]+)"/);
    if (ipMatch) {
      current = { ip: ipMatch[1], country: lastCountry };
      records.push(current);
      continue;
    }
    if (!current) continue;
    const countryMatch = text.match(/"country"\s*:\s*"([^"]+)"/);
    if (countryMatch) {
      lastCountry = countryMatch[1];
      current.country = lastCountry;
    }
  }
  return uniqueRecords(records);
}

export function filterProxyipsByTargetCountries(records, targetCountries) {
  const targets = countryTargets(targetCountries);
  return records.filter((record) => targets.has(String(record.country).toLowerCase())).map((record) => record.ip);
}

export function extractProxyips(texts) {
  const found = new Set();
  for (const text of texts) {
    for (const match of String(text).matchAll(PROXYIP_PATTERN)) {
      const candidate = normalizeCandidate(match[0]);
      if (!candidate || shouldIgnore(candidate)) continue;
      found.add(candidate);
    }
  }
  return [...found];
}

function unique(values) {
  return [...new Set(values)];
}

function uniqueRecords(records) {
  const seen = new Set();
  return records.filter((record) => {
    if (seen.has(record.ip)) return false;
    seen.add(record.ip);
    return true;
  });
}

function countryTargets(countries) {
  const aliases = new Map([
    ["japan", "jp"],
    ["singapore", "sg"],
    ["taiwan", "tw"]
  ]);
  const targets = new Set();
  for (const country of countries) {
    const normalized = String(country).toLowerCase();
    targets.add(normalized);
    if (aliases.has(normalized)) targets.add(aliases.get(normalized));
  }
  return targets;
}

function normalizeCandidate(value) {
  return value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

function shouldIgnore(value) {
  const host = value.split(":")[0].toLowerCase();
  return IGNORE_HOSTS.has(host) || host.endsWith(".js") || host.endsWith(".css");
}
