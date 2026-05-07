import test from "node:test";
import assert from "node:assert/strict";
import { getRecentPrimarySymbols } from "../src/services/rho-core.mjs";

test("history lookup is isolated per account payload", () => {
  const accountA = [{ symbol: "A" }, { symbol: "B" }, { symbol: "C" }];
  const accountB = [{ symbol: "X" }, { symbol: "Y" }];

  assert.deepEqual(getRecentPrimarySymbols(accountA), ["B", "C"]);
  assert.deepEqual(getRecentPrimarySymbols(accountB), ["X", "Y"]);
});
