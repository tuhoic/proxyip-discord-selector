import assert from "node:assert/strict";
import test from "node:test";

import {
  filterProxyipsByTargetCountries,
  parseEdgeTunnelAddApiProxyips,
  parseEdgeTunnelAddApiRecords,
  parseProxyipAllJson,
  tryFetchProxyipSource
} from "../src/proxyip-source.js";

test("parses EdgeTunnel ProxyIP all.json entries using the original frontend rules", () => {
  const data = {
    data: [
      { ip: "1.1.1.1", port: [443], meta: { country: "JP" } },
      { ip: "2.2.2.2", port: 8443, meta: { country: "SG" } },
      { ip: "3.3.3.3", port: 443, meta: { country: "TW" } }
    ]
  };

  assert.deepEqual(parseProxyipAllJson(data), ["1.1.1.1", "3.3.3.3"]);
});

test("extracts only ip fields from EdgeTunnel getADDAPI fallback output", () => {
  const data = {
    success: true,
    data: [
      '"ip": "159.60.146.81",:443',
      '"clientIp": "185.94.142.98",:443',
      '"ip": "43.170.25.96",:443'
    ]
  };

  assert.deepEqual(parseEdgeTunnelAddApiProxyips(data), ["159.60.146.81", "43.170.25.96"]);
});

test("fallback records keep country context so target countries are preferred before limiting", () => {
  const payload = {
    success: true,
    data: [
      '"ip": "1.1.1.1",:443',
      '"country": "US",:443',
      '"ip": "2.2.2.2",:443',
      '"country": "JP",:443',
      '"ip": "3.3.3.3",:443',
      '"country": "SG",:443'
    ]
  };

  const records = parseEdgeTunnelAddApiRecords(payload);

  assert.deepEqual(filterProxyipsByTargetCountries(records, ["Japan", "Singapore"]), ["2.2.2.2", "3.3.3.3"]);
});

test("fallback records inherit the previous country when compact source lines omit it", () => {
  const payload = {
    success: true,
    data: [
      '"ip": "1.1.1.1",:443',
      '"country": "JP",:443',
      '"ip": "1.1.1.2",:443',
      '"clientIp": "9.9.9.9",:443',
      '"ip": "2.2.2.2",:443',
      '"country": "SG",:443'
    ]
  };

  assert.deepEqual(parseEdgeTunnelAddApiRecords(payload), [
    { ip: "1.1.1.1", country: "JP" },
    { ip: "1.1.1.2", country: "JP" },
    { ip: "2.2.2.2", country: "SG" }
  ]);
});

test("direct source fetch failure returns no candidates so fallback can continue", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("dns failed");
  };
  try {
    assert.deepEqual(await tryFetchProxyipSource("https://example.invalid/all.json", 10), []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
