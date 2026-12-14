import assert from "node:assert/strict";
import test from "node:test";

import { prepareMihomoConfig, selectProxyCandidates } from "../src/mihomo.js";
import { validateSubscriptionText } from "../src/real-path.js";
import { bytesPerSecondToMbps, normalizeExitInfo } from "../src/real-path-probes.js";

test("rewrites only docker-local proxyip paths in a subscription config", () => {
  const source = [
    "port: 7890",
    "socks-port: 7891",
    "mode: rule",
    "external-controller: 127.0.0.1:9090",
    "proxies:",
    "  - {name: JP-3, type: vless, ws-opts: {path: /proxyip=1.1.1.1, headers: {Host: example.com}}}"
  ].join("\n");

  const result = prepareMihomoConfig(source, "2.2.2.2");

  assert.match(result, /port: 7897/);
  assert.match(result, /mode: global/);
  assert.match(result, /external-controller: 0\.0\.0\.0:9090/);
  assert.match(result, /path: \/proxyip=2\.2\.2\.2,/);
});

test("selects concrete proxies and excludes controller groups", () => {
  const proxies = {
    GLOBAL: { name: "GLOBAL", type: "Selector" },
    COMPATIBLE: { name: "COMPATIBLE", type: "Compatible" },
    DIRECT: { name: "DIRECT", type: "Direct" },
    "JP-3": { name: "JP-3", type: "Vless" },
    "SG-2": { name: "SG-2", type: "Hysteria2" }
  };

  assert.deepEqual(selectProxyCandidates(proxies, 1), ["JP-3"]);
});

test("normalizes real exit risk data for the result table", () => {
  const exit = normalizeExitInfo({
    ip: "104.28.163.56",
    location: { country: "Hong Kong" },
    asn: { asn: "AS13335", org: "Cloudflare" },
    risk: { score: 9.05 },
    is_datacenter: true
  });

  assert.deepEqual(exit, {
    ip: "104.28.163.56",
    country: "Hong Kong",
    asn: "AS13335",
    org: "Cloudflare",
    riskScore: 9.05,
    riskRating: "9.05% 轻微风险",
    nodeType: "Datacenter"
  });
});

test("converts curl download speed into Mbps", () => {
  assert.equal(bytesPerSecondToMbps(1250000), 10);
  assert.equal(bytesPerSecondToMbps(Number.NaN), null);
});

test("rejects subscription converter error pages before starting mihomo", () => {
  assert.throws(
    () => validateSubscriptionText("订阅转换后端异常：Bad Request"),
    /not a mihomo config/
  );
});
