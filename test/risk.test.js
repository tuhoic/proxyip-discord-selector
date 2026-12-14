import assert from "node:assert/strict";
import test from "node:test";

import { classifyNodeType, formatRiskRating, hasRiskSignals, isLowRisk } from "../src/risk.js";

test("node type accepts datacenter but rejects risky network types", () => {
  const datacenter = { riskScore: 9, riskFlags: { datacenter: true } };
  const proxy = { riskScore: 9, riskFlags: { proxy: true } };

  assert.equal(classifyNodeType(datacenter), "Datacenter");
  assert.equal(isLowRisk(datacenter, 20), true);
  assert.equal(classifyNodeType(proxy), "Proxy");
  assert.equal(isLowRisk(proxy, 20), false);
});

test("does not classify incomplete risk responses as residential", () => {
  assert.equal(hasRiskSignals({ ip: "192.0.2.1", is_bogon: false }), false);
  assert.equal(classifyNodeType({}), "unknown");
});

test("formats risk score into user-facing risk rating", () => {
  assert.equal(formatRiskRating(9.05), "9.05% 轻微风险");
  assert.equal(formatRiskRating(42), "42.00% 中等风险");
  assert.equal(formatRiskRating(100), "100.00% 高风险");
});
