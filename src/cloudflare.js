import https from "node:https";

function extractIpAddress(candidate) {
  let host = candidate.trim();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end !== -1) return host.slice(1, end);
  }
  const parts = host.split(":");
  if (parts.length === 2) {
    const port = Number(parts[1]);
    if (Number.isInteger(port) && port >= 0 && port <= 65535) return parts[0];
  }
  return host;
}

// 探测特定的 CF 域名是否能够通过该 Anycast IP 路由
function probeDomain(targetIp, domain, path = "/") {
  return new Promise((resolve) => {
    const started = Date.now();
    const req = https.request({
      hostname: targetIp,
      port: 443,
      path: path,
      headers: { 
        Host: domain,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      },
      servername: domain,
      method: "GET",
      timeout: 10000
    }, (res) => {
      // 2xx 和 3xx 都算网络层面路由成功，403/429/400 算阻断
      const isBlocked = res.statusCode === 403 || res.statusCode === 429 || res.statusCode >= 500;
      resolve({
        ok: !isBlocked,
        status: res.statusCode,
        latencyMs: Date.now() - started
      });
    });
    
    req.on("error", (e) => {
      resolve({ ok: false, status: 0, latencyMs: Date.now() - started, error: e.message });
    });
    
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: 0, latencyMs: Date.now() - started, error: "timeout" });
    });
    
    req.end();
  });
}

export async function checkCloudflareStrictReachability(proxyip) {
  const target = extractIpAddress(proxyip);
  
  // 并行探测三个极其严格的 AI 级开发常用域名
  // 这里选用 /cdn-cgi/trace 优先，因为业务路径经常有正常的鉴权跳转，而 trace 可以纯粹验证 CDN 路由。
  // 但对于某些严格域名，尝试直接访问根路径也很关键
  const probes = [
    probeDomain(target, "chatgpt.com", "/cdn-cgi/trace"),
    probeDomain(target, "api.anthropic.com", "/")
  ];

  const results = await Promise.all(probes);
  
  // 综合判定：只要有一个关键域名被 403 或无法握手，即认为“非 AI 级安全”
  const isStrictPass = results.every(r => r.ok);
  
  return {
    cfStrictPass: isStrictPass,
    details: {
      chatgpt: results[0],
      anthropic: results[1]
    }
  };
}
