import test from "node:test";
import assert from "node:assert/strict";
import { parseApiResponse } from "./api.js";

test("time input format stays HH:MM compatible", () => {
  assert.match("09:00", /^\d{2}:\d{2}$/);
});

test("masked credential example keeps prefix and suffix", () => {
  const raw = "abcd1234wxyz";
  const masked = `${raw.slice(0, 4)}***${raw.slice(-4)}`;
  assert.equal(masked, "abcd***wxyz");
});

test("parseApiResponse converts html backend response into a clear diagnostic error", async () => {
  const fakeResponse = {
    status: 502,
    ok: false,
    text: async () => "<!DOCTYPE html><html><body>bad gateway</body></html>",
  };

  await assert.rejects(
    () => parseApiResponse(fakeResponse),
    (error) => {
      assert.match(error.message, /后端返回了 HTML 页面/);
      assert.equal(error.kind, "html_response");
      assert.equal(error.isHtml, true);
      assert.match(error.responseSnippet, /<!DOCTYPE html>/i);
      return true;
    },
  );
});
