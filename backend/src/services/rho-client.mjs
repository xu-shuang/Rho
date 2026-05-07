import http from "node:http";
import https from "node:https";
import { SocksProxyAgent } from "socks-proxy-agent";
import { createRhoSignature, DEFAULT_BASE_URL } from "./rho-core.mjs";

const HTML_RESPONSE_PATTERN = /^\s*(<!DOCTYPE|<html\b)/i;
const JSON_CONTENT_TYPE_PATTERN = /application\/json|application\/problem\+json/i;
const RESPONSE_SNIPPET_LIMIT = 200;

export class DiagnosticError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "DiagnosticError";
    Object.assign(this, details);
  }
}

function createDiagnosticError(message, details = {}) {
  return new DiagnosticError(message, details);
}

function makeResponseSnippet(text) {
  return String(text ?? "").slice(0, RESPONSE_SNIPPET_LIMIT);
}

function looksLikeHtml(text) {
  return HTML_RESPONSE_PATTERN.test(String(text ?? ""));
}

function isJsonContentType(contentType) {
  return JSON_CONTENT_TYPE_PATTERN.test(String(contentType ?? ""));
}

function parseJsonText(text, url, statusCode) {
  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    throw createDiagnosticError("响应内容不是合法的 JSON。", {
      kind: "invalid_json",
      statusCode,
      url: String(url),
      isHtml: looksLikeHtml(text),
      responseSnippet: makeResponseSnippet(text),
    });
  }
}

export function createProxyAgent(proxy) {
  if (!proxy?.enabled || !proxy?.host || !proxy?.port) {
    return undefined;
  }

  return new SocksProxyAgent(`socks5://${proxy.host}:${proxy.port}`);
}

export async function requestJson(urlLike, options = {}) {
  const url = typeof urlLike === "string" ? new URL(urlLike) : urlLike;
  const transport = url.protocol === "https:" ? https : http;
  const {
    method = "GET",
    headers = {},
    body,
    agent,
    timeoutMs = 20_000,
  } = options;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method,
        headers,
        agent,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const contentType = response.headers["content-type"] ?? "";
          const statusCode = response.statusCode ?? 500;
          const urlString = String(url);
          const snippet = makeResponseSnippet(text);
          const htmlDetected = looksLikeHtml(text);
          const expectsJson = headers.Accept?.includes("application/json");

          if (htmlDetected || (expectsJson && text && !isJsonContentType(contentType) && !contentType.startsWith("text/plain"))) {
            reject(
              createDiagnosticError("响应返回了 HTML 页面，而不是 JSON。", {
                kind: "html_response",
                statusCode,
                url: urlString,
                isHtml: true,
                responseSnippet: snippet,
                contentType: String(contentType),
              }),
            );
            return;
          }

          let parsed;
          try {
            parsed = parseJsonText(text, url, statusCode);
          } catch (error) {
            reject(error);
            return;
          }

          if (statusCode >= 400) {
            const detail = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
            reject(
              createDiagnosticError(`HTTP ${statusCode} ${url.pathname} 请求失败。`, {
                kind: "http_error",
                statusCode,
                url: urlString,
                isHtml: false,
                responseSnippet: makeResponseSnippet(detail),
                contentType: String(contentType),
              }),
            );
            return;
          }

          resolve(parsed);
        });
      },
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(
        createDiagnosticError(`请求超时，超过 ${timeoutMs}ms。`, {
          kind: "timeout",
          statusCode: null,
          url: String(url),
          isHtml: false,
          responseSnippet: "",
        }),
      );
    });
    request.on("error", (error) => {
      if (error instanceof DiagnosticError) {
        reject(error);
        return;
      }

      reject(
        createDiagnosticError(`网络请求失败：${error.message}`, {
          kind: "network_error",
          statusCode: null,
          url: String(url),
          isHtml: false,
          responseSnippet: "",
        }),
      );
    });

    if (body != null) {
      request.write(body);
    }

    request.end();
  });
}

export async function queryIp2Location(proxy, requestImpl = requestJson) {
  try {
    const result = await requestImpl(new URL("https://api.ip2location.io/?format=json"), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      agent: createProxyAgent(proxy),
    });

    return {
      ip: result.ip ?? "",
      countryCode: result.country_code ?? "",
      countryName: result.country_name ?? "",
      regionName: result.region_name ?? "",
      cityName: result.city_name ?? "",
      isp: result.isp ?? "",
      asn: result.asn ?? "",
      isProxy: result.is_proxy ?? null,
    };
  } catch (error) {
    if (error instanceof DiagnosticError) {
      throw error;
    }

    throw createDiagnosticError(`IP2Location 查询失败：${error.message}`, {
      kind: "network_error",
      statusCode: null,
      url: "https://api.ip2location.io/?format=json",
      isHtml: false,
      responseSnippet: "",
    });
  }
}

export class RhoApiClient {
  constructor({
    apiKey,
    secret,
    baseUrl = DEFAULT_BASE_URL,
    requestImpl = requestJson,
    now = Date.now,
    proxy = null,
  }) {
    if (!apiKey) {
      throw new Error("Missing API key.");
    }
    if (!secret) {
      throw new Error("Missing API secret.");
    }

    this.apiKey = apiKey;
    this.secret = secret;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.requestImpl = requestImpl;
    this.now = now;
    this.agent = createProxyAgent(proxy);
  }

  async get(pathname, query) {
    return this.request({ method: "GET", pathname, query });
  }

  async post(pathname, body) {
    return this.request({ method: "POST", pathname, body });
  }

  async request({ method, pathname, query, body }) {
    const url = new URL(`${this.baseUrl}${pathname}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value == null) {
          continue;
        }
        url.searchParams.set(key, String(value));
      }
    }

    const bodyString = body == null ? "" : JSON.stringify(body);
    const expiration = new Date(this.now() + 10_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const rhoHeaders = { RhoExpiration: expiration };
    const { signature } = createRhoSignature({
      secret: this.secret,
      method,
      path: url.pathname,
      query: url.searchParams.toString(),
      headers: rhoHeaders,
      body: bodyString,
    });

    const headers = {
      Accept: "application/json",
      Authorization: `ApiKey ${this.apiKey}`,
      ...rhoHeaders,
      RhoSignature: signature,
    };

    if (body != null) {
      headers["Content-Type"] = "application/json";
    }

    try {
      return await this.requestImpl(url, {
        method,
        headers,
        body: body == null ? undefined : bodyString,
        agent: this.agent,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof DiagnosticError) {
        throw createDiagnosticError(`Rho API ${method} ${url.pathname} failed: ${message}`, {
          kind: error.kind,
          statusCode: error.statusCode,
          url: error.url,
          isHtml: error.isHtml,
          responseSnippet: error.responseSnippet,
          contentType: error.contentType,
        });
      }

      throw new Error(`Rho API ${method} ${url.pathname} failed: ${message}`);
    }
  }
}

export class PublicRhoApiClient {
  constructor({
    baseUrl = DEFAULT_BASE_URL,
    requestImpl = requestJson,
    proxy = null,
  }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.requestImpl = requestImpl;
    this.agent = createProxyAgent(proxy);
  }

  async get(pathname, query) {
    const url = new URL(`${this.baseUrl}${pathname}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value == null) {
          continue;
        }
        url.searchParams.set(key, String(value));
      }
    }

    try {
      return await this.requestImpl(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        agent: this.agent,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Rho API GET ${url.pathname} failed: ${message}`);
    }
  }
}
