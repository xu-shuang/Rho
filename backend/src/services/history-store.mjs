import { readJsonFile, writeJsonFile } from "./json-store.mjs";
import { HISTORIES_PATH } from "./paths.mjs";

export class HistoryStore {
  async readAll() {
    return readJsonFile(HISTORIES_PATH, {});
  }

  async listForAccount(accountId) {
    const histories = await this.readAll();
    return Array.isArray(histories[accountId]) ? histories[accountId] : [];
  }

  async appendForAccount(accountId, entry) {
    const histories = await this.readAll();
    const current = Array.isArray(histories[accountId]) ? histories[accountId] : [];
    histories[accountId] = [...current, entry];
    await writeJsonFile(HISTORIES_PATH, histories);
  }
}
