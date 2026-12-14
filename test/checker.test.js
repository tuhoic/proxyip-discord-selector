import assert from "node:assert/strict";
import test from "node:test";

import { matchesAnyTargetCountry } from "../src/checker.js";

test("candidate matches when its country is one of the selected target countries", () => {
  const targets = ["Japan", "Singapore", "Taiwan"];

  assert.equal(matchesAnyTargetCountry({ country: "Singapore", countryCode: "SG" }, targets), true);
  assert.equal(matchesAnyTargetCountry({ country: "Germany", countryCode: "DE" }, targets), false);
});

test("candidate matches by country code as well as country name", () => {
  assert.equal(matchesAnyTargetCountry({ country: "Taiwan", countryCode: "TW" }, ["TW"]), true);
});
