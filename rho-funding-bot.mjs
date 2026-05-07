import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs/promises";
import { runDrySelection, runAccountTradeCycle } from "./backend/src/services/rho-runner.mjs";
import {
  buildBuyOrderPayload,
  buildEligibleCandidates,
  buildSellOrderPayload,
  canonicalizeRhoHeaders,
  createRhoSignature,
  createSignaturePayload,
  extractExecutedQuantity,
  getBestOrderBookLevels,
  getRecentPrimarySymbols,
  hashRequestBody,
  normalizeOrderBook,
  resolveOrderQuantity,
  selectCandidate,
} from "./backend/src/services/rho-core.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_PATH);
const HISTORY_PATH = path.join(SCRIPT_DIR, "history.json");

export {
  buildBuyOrderPayload,
  buildEligibleCandidates,
  buildSellOrderPayload,
  canonicalizeRhoHeaders,
  createRhoSignature,
  createSignaturePayload,
  extractExecutedQuantity,
  getBestOrderBookLevels,
  getRecentPrimarySymbols,
  hashRequestBody,
  normalizeOrderBook,
  resolveOrderQuantity,
  selectCandidate,
};

async function loadHistory() {
  try {
    const raw = await fs.readFile(HISTORY_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function saveHistory(history) {
  await fs.writeFile(HISTORY_PATH, JSON.stringify(history, null, 2) + "\n", "utf8");
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const dryRun = argv.includes("--dry-run");
  const notional = env.RHO_NOTIONAL ?? "100";

  if (dryRun) {
    const history = await loadHistory();
    const result = await runDrySelection({
      baseUrl: env.RHO_API_BASE_URL,
      history,
      requestedNotional: notional,
    });
    console.log(`Selected symbol: ${result.selected.symbol}`);
    console.log(JSON.stringify(result.buyPayload, null, 2));
    console.log(JSON.stringify(result.sellPayloadTemplate, null, 2));
    return;
  }

  const result = await runAccountTradeCycle({
    account: {
      apiKey: env.RHO_API_KEY,
      secret: env.RHO_API_SECRET,
      proxy: {
        enabled: false,
        host: "127.0.0.1",
        port: "",
      },
    },
    history: await loadHistory(),
    notional,
    baseUrl: env.RHO_API_BASE_URL,
  });

  const history = await loadHistory();
  history.push({
    symbol: result.selectedSymbol,
    timestamp: new Date().toISOString(),
    requestedNotional: String(notional),
    executedQuantity: result.buyExecution.executedQuantity,
    buyOrderIds: result.buyExecution.orderIds,
    sellOrderIds: result.sellExecution?.orderIds ?? [],
  });
  await saveHistory(history);
  console.log(JSON.stringify(result, null, 2));
}

const isDirectExecution = path.resolve(process.argv[1] ?? "") === SCRIPT_PATH;
if (isDirectExecution) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
