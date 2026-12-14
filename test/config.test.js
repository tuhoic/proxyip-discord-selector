import assert from "node:assert/strict";
import test from "node:test";

import { parseTargetCountries } from "../src/config.js";

test("default target countries are Japan, Singapore, and Taiwan", () => {
  assert.deepEqual(parseTargetCountries(""), ["Japan", "Singapore", "Taiwan"]);
});
