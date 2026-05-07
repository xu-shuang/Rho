import { DEFAULT_BASE_URL } from "./rho-core.mjs";
import { runAccountTradeCycle } from "./rho-runner.mjs";

function normalizeError(error) {
  return error instanceof Error ? error.message : String(error);
}

export class TradingOrchestrator {
  constructor({ accountStore, configStore, historyStore, logStore }) {
    this.accountStore = accountStore;
    this.configStore = configStore;
    this.historyStore = historyStore;
    this.logStore = logStore;
    this.isRunning = false;
  }

  async runAllEnabledAccounts() {
    if (this.isRunning) {
      throw new Error("A trading cycle is already running.");
    }

    this.isRunning = true;
    const startedAt = new Date().toISOString();
    try {
      const config = await this.configStore.getConfig();
      const rawAccounts = await this.accountStore.listRawAccounts();
      const enabledAccounts = rawAccounts.filter((account) => account.enabled);
      const results = [];

      for (const rawAccount of enabledAccounts) {
        const result = await this.runSingleAccount(rawAccount.id, { config });
        results.push(result);
      }

      await this.logStore.append({
        type: "batch",
        status: results.every((result) => result.status === "success") ? "success" : "partial",
        startedAt,
        finishedAt: new Date().toISOString(),
        accountCount: enabledAccounts.length,
        results,
      });

      return results;
    } finally {
      this.isRunning = false;
    }
  }

  async runSingleAccount(accountId, { config } = {}) {
    const effectiveConfig = config ?? (await this.configStore.getConfig());
    const rawAccounts = await this.accountStore.listRawAccounts();
    const accountMeta = rawAccounts.find((item) => item.id === accountId);
    if (!accountMeta) {
      throw new Error("Account not found.");
    }

    const startedAt = new Date().toISOString();
    try {
      const account = await this.accountStore.getDecryptedAccount(accountId);
      const history = await this.historyStore.listForAccount(accountId);
      const tradeResult = await runAccountTradeCycle({
        account,
        history,
        notional: effectiveConfig.notional,
        baseUrl: process.env.RHO_API_BASE_URL ?? DEFAULT_BASE_URL,
      });

      await this.historyStore.appendForAccount(accountId, {
        symbol: tradeResult.selectedSymbol,
        timestamp: new Date().toISOString(),
        requestedNotional: String(effectiveConfig.notional),
        executedQuantity: tradeResult.buyExecution.executedQuantity,
        buyOrderIds: tradeResult.buyExecution.orderIds,
        sellOrderIds: tradeResult.sellExecution?.orderIds ?? [],
      });

      const logEntry = await this.logStore.append({
        type: "account",
        accountId,
        accountLabel: accountMeta.label,
        status: "success",
        startedAt,
        finishedAt: new Date().toISOString(),
        symbol: tradeResult.selectedSymbol,
        message: `Buy ${tradeResult.buyExecution.executedQuantity}, sell ${tradeResult.sellExecution?.executedQuantity ?? "0"}`,
      });

      return {
        accountId,
        accountLabel: accountMeta.label,
        status: "success",
        symbol: tradeResult.selectedSymbol,
        startedAt,
        finishedAt: logEntry.finishedAt,
        message: logEntry.message,
      };
    } catch (error) {
      const logEntry = await this.logStore.append({
        type: "account",
        accountId,
        accountLabel: accountMeta.label,
        status: "error",
        startedAt,
        finishedAt: new Date().toISOString(),
        message: normalizeError(error),
      });

      return {
        accountId,
        accountLabel: accountMeta.label,
        status: "error",
        startedAt,
        finishedAt: logEntry.finishedAt,
        message: logEntry.message,
      };
    }
  }
}
