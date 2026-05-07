import crypto from "node:crypto";
import { encryptSecretPayload, decryptSecretPayload } from "./crypto-store.mjs";
import { readJsonFile, writeJsonFile } from "./json-store.mjs";
import { ACCOUNTS_PATH } from "./paths.mjs";

function maskApiKey(apiKey) {
  if (!apiKey) {
    return "";
  }
  if (apiKey.length <= 8) {
    return `${apiKey.slice(0, 2)}***${apiKey.slice(-2)}`;
  }
  return `${apiKey.slice(0, 4)}***${apiKey.slice(-4)}`;
}

export function sanitizeProxy(proxy = {}) {
  return {
    enabled: Boolean(proxy.enabled),
    host: proxy.host?.trim() || "127.0.0.1",
    port: proxy.port ? String(proxy.port).trim() : "",
  };
}

export function sanitizeAccountInput(payload) {
  return {
    label: String(payload.label ?? "").trim(),
    apiKey: String(payload.apiKey ?? "").trim(),
    secret: String(payload.secret ?? "").trim(),
    enabled: payload.enabled !== false,
    proxy: sanitizeProxy(payload.proxy),
  };
}

export function validateAccountInput(account, { allowMissingCredentials = false } = {}) {
  if (!account.label) {
    throw new Error("Account label is required.");
  }
  if ((!allowMissingCredentials || account.apiKey) && !account.apiKey) {
    throw new Error("API key is required.");
  }
  if ((!allowMissingCredentials || account.secret) && !account.secret) {
    throw new Error("API secret is required.");
  }
  if (account.proxy.enabled) {
    const port = Number.parseInt(account.proxy.port, 10);
    if (!account.proxy.host) {
      throw new Error("Proxy host is required when SOCKS5 is enabled.");
    }
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error("Proxy port must be a valid TCP port.");
    }
  }
}

export function toPublicAccount(account, latestRun = null) {
  return {
    id: account.id,
    label: account.label,
    enabled: account.enabled,
    apiKeyMasked: maskApiKey(account.apiKeyMasked ?? account.apiKey),
    proxy: sanitizeProxy(account.proxy),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    latestRun,
  };
}

export class AccountStore {
  constructor({ masterPassword }) {
    this.masterPassword = masterPassword;
  }

  async readRawAccounts() {
    return readJsonFile(ACCOUNTS_PATH, []);
  }

  async writeRawAccounts(accounts) {
    await writeJsonFile(ACCOUNTS_PATH, accounts);
  }

  async listRawAccounts() {
    return this.readRawAccounts();
  }

  async getDecryptedAccount(accountId) {
    const accounts = await this.readRawAccounts();
    const account = accounts.find((item) => item.id === accountId);
    if (!account) {
      throw new Error("Account not found.");
    }

    const credentials = await decryptSecretPayload(this.masterPassword, account.credentials);
    return {
      ...account,
      apiKey: credentials.apiKey,
      secret: credentials.secret,
    };
  }

  async createAccount(payload) {
    const normalized = sanitizeAccountInput(payload);
    validateAccountInput(normalized);

    const encrypted = await encryptSecretPayload(this.masterPassword, {
      apiKey: normalized.apiKey,
      secret: normalized.secret,
    });
    const accounts = await this.readRawAccounts();
    const now = new Date().toISOString();
    const account = {
      id: crypto.randomUUID(),
      label: normalized.label,
      enabled: normalized.enabled,
      apiKeyMasked: normalized.apiKey,
      proxy: normalized.proxy,
      credentials: encrypted,
      createdAt: now,
      updatedAt: now,
    };

    accounts.push(account);
    await this.writeRawAccounts(accounts);
    return account;
  }

  async updateAccount(accountId, payload) {
    const accounts = await this.readRawAccounts();
    const index = accounts.findIndex((item) => item.id === accountId);
    if (index === -1) {
      throw new Error("Account not found.");
    }

    const current = accounts[index];
    const normalized = sanitizeAccountInput({
      label: payload.label ?? current.label,
      apiKey: payload.apiKey ?? "",
      secret: payload.secret ?? "",
      enabled: payload.enabled ?? current.enabled,
      proxy: payload.proxy ?? current.proxy,
    });
    validateAccountInput(normalized, { allowMissingCredentials: true });

    let credentials = current.credentials;
    let apiKeyMasked = current.apiKeyMasked;
    if (normalized.apiKey || normalized.secret) {
      if (!normalized.apiKey || !normalized.secret) {
        throw new Error("Updating credentials requires both API key and secret.");
      }
      credentials = await encryptSecretPayload(this.masterPassword, {
        apiKey: normalized.apiKey,
        secret: normalized.secret,
      });
      apiKeyMasked = normalized.apiKey;
    }

    const updated = {
      ...current,
      label: normalized.label,
      enabled: normalized.enabled,
      proxy: normalized.proxy,
      apiKeyMasked,
      credentials,
      updatedAt: new Date().toISOString(),
    };

    accounts[index] = updated;
    await this.writeRawAccounts(accounts);
    return updated;
  }

  async deleteAccount(accountId) {
    const accounts = await this.readRawAccounts();
    const nextAccounts = accounts.filter((item) => item.id !== accountId);
    if (nextAccounts.length === accounts.length) {
      throw new Error("Account not found.");
    }
    await this.writeRawAccounts(nextAccounts);
  }
}
