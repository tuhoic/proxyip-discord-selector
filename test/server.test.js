import assert from "node:assert/strict";
import test from "node:test";

import { renderHtml } from "../src/server.js";

test("web page exposes default country choices, node type, and risk rating columns", () => {
  const html = renderHtml({ targetCountries: ["Japan", "Singapore", "Taiwan"] });

  assert.match(html, /value="Japan" checked/);
  assert.match(html, /value="Singapore" checked/);
  assert.match(html, /value="Taiwan" checked/);
  assert.match(html, /<th>风控评级<\/th>/);
  assert.match(html, /<th>Type<\/th>/);
  assert.match(html, /risk-low/);
});
