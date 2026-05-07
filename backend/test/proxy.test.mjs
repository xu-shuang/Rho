import test from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { PassThrough } from "node:stream";
import { DiagnosticError, createProxyAgent, queryIp2Location, requestJson } from "../src/services/rho-client.mjs";

test("createProxyAgent returns undefined when proxy is absent", () => {
  assert.equal(createProxyAgent(null), undefined);
});

test("createProxyAgent returns an agent when proxy is configured", () => {
  const agent = createProxyAgent({
    enabled: true,
    host: "127.0.0.1",
    port: "1080",
  });
  assert.ok(agent);
});

test("queryIp2Location uses the IP2Location endpoint and returns normalized fields", async () => {
  let seenUrl = null;
  let seenOptions = null;
  const fakeRequest = async (url, options) => {
    seenUrl = String(url);
    seenOptions = options;
    return {
      ip: "1.2.3.4",
      country_code: "US",
      country_name: "United States",
      region_name: "California",
      city_name: "Los Angeles",
      isp: "Test ISP",
      asn: "AS12345",
      is_proxy: true,
    };
  };

  const result = await queryIp2Location(
    {
      enabled: true,
      host: "127.0.0.1",
      port: "1080",
    },
    fakeRequest,
  );

  assert.equal(seenUrl, "https://api.ip2location.io/?format=json");
  assert.equal(seenOptions.method, "GET");
  assert.ok(seenOptions.agent);
  assert.equal(result.ip, "1.2.3.4");
  assert.equal(result.countryCode, "US");
  assert.equal(result.isProxy, true);
});

test("queryIp2Location surfaces html responses as structured diagnostics", async () => {
  const fakeRequest = async () => {
    const error = new DiagnosticError("响应返回了 HTML 页面，而不是 JSON。", {
      kind: "html_response",
      statusCode: 200,
      url: "https://api.ip2location.io/?format=json",
      isHtml: true,
      responseSnippet: "<!DOCTYPE html><html>",
    });
    throw error;
  };

  await assert.rejects(
    () =>
      queryIp2Location(
        {
          enabled: true,
          host: "127.0.0.1",
          port: "1080",
        },
        fakeRequest,
      ),
    (error) => {
      assert.equal(error.kind, "html_response");
      assert.equal(error.isHtml, true);
      assert.match(error.responseSnippet, /<!DOCTYPE html>/i);
      return true;
    },
  );
});

test("requestJson marks html body as html_response", async () => {
  const originalRequest = https.request;
  https.request = ((url, options, callback) => {
    const response = new PassThrough();
    response.statusCode = 200;
    response.headers = { "content-type": "text/html" };
    callback(response);
    response.end("<!DOCTYPE html><html><body>bad</body></html>");

    return {
      setTimeout() {},
      on() {},
      write() {},
      end() {},
      destroy() {},
    };
  });

  try {
    await assert.rejects(
      () =>
        requestJson(new URL("https://api.ip2location.io/?format=json"), {
          method: "GET",
          headers: { Accept: "application/json" },
        }),
      (error) => {
        assert.equal(error.kind, "html_response");
        assert.equal(error.statusCode, 200);
        assert.equal(error.isHtml, true);
        return true;
      },
    );
  } finally {
    https.request = originalRequest;
  }
});
