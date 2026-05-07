import crypto from "node:crypto";
import { readJsonFile, writeJsonFile } from "./json-store.mjs";
import { LOGS_PATH } from "./paths.mjs";

const MAX_LOG_ENTRIES = 200;

export class LogStore {
  async listLogs() {
    return readJsonFile(LOGS_PATH, []);
  }

  async append(entry) {
    const logs = await this.listLogs();
    const next = [
      {
        id: crypto.randomUUID(),
        ...entry,
      },
      ...logs,
    ].slice(0, MAX_LOG_ENTRIES);

    await writeJsonFile(LOGS_PATH, next);
    return next[0];
  }

  async latestByAccount() {
    const logs = await this.listLogs();
    const latest = new Map();
    for (const log of logs) {
      if (log.accountId && !latest.has(log.accountId)) {
        latest.set(log.accountId, log);
      }
    }
    return latest;
  }
}
