const API_BASE = "http://localhost:3010/api";

function safeParseJson(text) {
  try {
    return {
      ok: true,
      value: JSON.parse(text),
    };
  } catch {
    return {
      ok: false,
      value: null,
    };
  }
}

function createClientError(message, details = {}) {
  const error = new Error(message);
  Object.assign(error, details);
  return error;
}

export async function parseApiResponse(response) {
  if (response.status === 204) {
    return null;
  }

  const text = await response.text();
  const parsed = safeParseJson(text);
  const snippet = String(text ?? "").slice(0, 200);
  const looksLikeHtml = /^\s*(<!DOCTYPE|<html\b)/i.test(text);

  if (!parsed.ok) {
    throw createClientError(
      looksLikeHtml
        ? "后端返回了 HTML 页面，请确认后端已重启并且接口路径存在。"
        : "后端返回了非 JSON 响应。",
      {
        kind: looksLikeHtml ? "html_response" : "invalid_json",
        statusCode: response.status,
        responseSnippet: snippet,
        isHtml: looksLikeHtml,
      },
    );
  }

  const payload = parsed.value;
  if (!response.ok) {
    throw createClientError(payload.error ?? "请求失败", {
      kind: payload.kind ?? "http_error",
      statusCode: payload.statusCode ?? response.status,
      url: payload.url ?? null,
      isHtml: payload.isHtml ?? false,
      responseSnippet: payload.responseSnippet ?? snippet,
      contentType: payload.contentType ?? response.headers.get("content-type"),
    });
  }

  return payload;
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
    ...options,
  });

  return parseApiResponse(response);
}

export function getConfig() {
  return request("/config");
}

export function updateConfig(config) {
  return request("/config", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export function getAccounts() {
  return request("/accounts");
}

export function createAccount(payload) {
  return request("/accounts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAccount(id, payload) {
  return request(`/accounts/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteAccount(id) {
  return request(`/accounts/${id}`, {
    method: "DELETE",
  });
}

export function runAllAccounts() {
  return request("/run", {
    method: "POST",
  });
}

export function runSingleAccount(id) {
  return request(`/accounts/${id}/run`, {
    method: "POST",
  });
}

export function checkProxy(proxy) {
  return request("/proxy/check", {
    method: "POST",
    body: JSON.stringify({ proxy }),
  });
}

export function getLogs() {
  return request("/logs");
}
