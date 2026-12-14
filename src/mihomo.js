const GROUP_TYPES = new Set(["Selector", "URLTest", "Fallback", "LoadBalance", "Relay", "Compatible", "Direct", "Reject"]);

export function prepareMihomoConfig(subscriptionText, proxyip) {
  let text = subscriptionText.replace(/\/proxyip[=.][^,}\s]+/g, `/proxyip=${proxyip}`);
  text = replaceOrPrepend(text, /^port:\s*\d+/m, "port: 7897");
  text = replaceOrPrepend(text, /^allow-lan:\s*(true|false)/m, "allow-lan: true");
  text = replaceOrPrepend(text, /^mode:\s*\w+/m, "mode: global");
  text = replaceOrPrepend(text, /^external-controller:\s*.*/m, "external-controller: 0.0.0.0:9090");
  text = replaceOrPrepend(text, /^secret:\s*.*/m, "secret: ''");
  return text;
}

export function selectProxyCandidates(proxies, limit) {
  return Object.values(proxies)
    .filter((proxy) => proxy?.name && !GROUP_TYPES.has(proxy.type))
    .map((proxy) => proxy.name)
    .slice(0, limit);
}

export async function controllerJson(config, controllerPath, init = {}) {
  const response = await fetch(`http://127.0.0.1:${config.realPathControllerPort}${controllerPath}`, init);
  if (!response.ok) throw new Error(`mihomo controller ${controllerPath} returned ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

export async function waitForController(config, { timeoutMs = 15000, intervalMs = 500 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await controllerJson(config, "/version");
      return;
    } catch {
      await sleep(intervalMs);
    }
  }
  throw new Error("mihomo controller did not become ready");
}

export async function measureDelays(config, names) {
  const results = new Array(names.length);
  const concurrencyLimit = 3;
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < names.length) {
      const index = nextIndex++;
      const name = names[index];
      try {
        const data = await controllerJson(
          config,
          `/proxies/${encodeURIComponent(name)}/delay?timeout=5000&url=${encodeURIComponent(config.realPathDelayUrl)}`
        );
        results[index] = { name, delayMs: Number(data.delay) };
      } catch {
        results[index] = { name, delayMs: null };
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrencyLimit, names.length) }, worker);
  await Promise.all(workers);
  return results;
}

export async function selectGlobalProxy(config, name) {
  await controllerJson(config, "/proxies/GLOBAL", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name })
  });
}

function replaceOrPrepend(text, pattern, replacement) {
  return pattern.test(text) ? text.replace(pattern, replacement) : `${replacement}\n${text}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
