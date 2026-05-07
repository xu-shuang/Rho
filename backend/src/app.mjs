import express from "express";
import cors from "cors";
import { AccountStore, sanitizeProxy, toPublicAccount } from "./services/account-store.mjs";
import { ConfigStore } from "./services/config-store.mjs";
import { HistoryStore } from "./services/history-store.mjs";
import { LogStore } from "./services/log-store.mjs";
import { TradingOrchestrator } from "./services/orchestrator.mjs";
import { DailyScheduler } from "./services/schedule.mjs";
import { queryIp2Location } from "./services/rho-client.mjs";

function normalizeErrorStatus(error) {
  if (String(error?.message ?? "").toLowerCase().includes("not found")) {
    return 404;
  }
  return 400;
}

function toErrorPayload(error) {
  return {
    error: error instanceof Error ? error.message : String(error),
    kind: error?.kind ?? "unknown_error",
    statusCode: error?.statusCode ?? null,
    url: error?.url ?? null,
    isHtml: error?.isHtml ?? false,
    responseSnippet: error?.responseSnippet ?? "",
    contentType: error?.contentType ?? null,
  };
}

export async function createBackendApp({ masterPassword }) {
  const accountStore = new AccountStore({ masterPassword });
  const configStore = new ConfigStore();
  const historyStore = new HistoryStore();
  const logStore = new LogStore();
  const orchestrator = new TradingOrchestrator({
    accountStore,
    configStore,
    historyStore,
    logStore,
  });

  const scheduler = new DailyScheduler({
    getScheduleTime: async () => {
      const config = await configStore.getConfig();
      return config.scheduleTime;
    },
    onRun: async () => {
      await orchestrator.runAllEnabledAccounts();
    },
  });

  await scheduler.start();

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/api/config", async (_request, response, next) => {
    try {
      const [config, rawAccounts, latestByAccount] = await Promise.all([
        configStore.getConfig(),
        accountStore.listRawAccounts(),
        logStore.latestByAccount(),
      ]);

      response.json({
        config,
        scheduler: {
          running: orchestrator.isRunning,
          nextRunAt: scheduler.nextRunAt?.toISOString() ?? null,
        },
        accounts: rawAccounts.map((account) => toPublicAccount(account, latestByAccount.get(account.id) ?? null)),
      });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/config", async (request, response, next) => {
    try {
      const config = await configStore.updateConfig(request.body ?? {});
      await scheduler.start();
      response.json({ config, nextRunAt: scheduler.nextRunAt?.toISOString() ?? null });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/accounts", async (_request, response, next) => {
    try {
      const [rawAccounts, latestByAccount] = await Promise.all([
        accountStore.listRawAccounts(),
        logStore.latestByAccount(),
      ]);
      response.json({
        accounts: rawAccounts.map((account) => toPublicAccount(account, latestByAccount.get(account.id) ?? null)),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/accounts", async (request, response, next) => {
    try {
      const account = await accountStore.createAccount(request.body ?? {});
      response.status(201).json({ account: toPublicAccount(account, null) });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/accounts/:id", async (request, response, next) => {
    try {
      const account = await accountStore.updateAccount(request.params.id, request.body ?? {});
      response.json({ account: toPublicAccount(account, null) });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/accounts/:id", async (request, response, next) => {
    try {
      await accountStore.deleteAccount(request.params.id);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/run", async (_request, response, next) => {
    try {
      const results = await orchestrator.runAllEnabledAccounts();
      response.json({ results });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/accounts/:id/run", async (request, response, next) => {
    try {
      const result = await orchestrator.runSingleAccount(request.params.id);
      response.json({ result });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/proxy/check", async (request, response, next) => {
    try {
      const proxy = sanitizeProxy(request.body?.proxy ?? {});
      if (!proxy.enabled) {
        throw new Error("请先启用 SOCKS5 代理后再测试。");
      }

      const port = Number.parseInt(proxy.port, 10);
      if (!proxy.host) {
        throw new Error("请填写代理主机。");
      }
      if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        throw new Error("代理端口格式不正确。");
      }

      const ipInfo = await queryIp2Location(proxy);
      response.json({
        proxy,
        ipInfo,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/logs", async (_request, response, next) => {
    try {
      const logs = await logStore.listLogs();
      response.json({ logs });
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _request, response, _next) => {
    response.status(normalizeErrorStatus(error)).json(toErrorPayload(error));
  });

  return {
    app,
    scheduler,
    stores: {
      accountStore,
      configStore,
      historyStore,
      logStore,
    },
    orchestrator,
  };
}
