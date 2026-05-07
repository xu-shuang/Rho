import {
  buildEligibleCandidates,
  buildBuyOrderPayload,
  buildSellOrderPayload,
  extractExecutedQuantity,
  getBestOrderBookLevels,
  getRecentPrimarySymbols,
  parseDecimal,
  selectCandidate,
} from "./rho-core.mjs";
import { PublicRhoApiClient, RhoApiClient } from "./rho-client.mjs";

async function fetchCandidateContext({ client, requestedNotional, history }) {
  const [exchangeInfo, tickers] = await Promise.all([client.get("/exchange/info"), client.get("/tickers")]);
  const candidates = buildEligibleCandidates(exchangeInfo, tickers);
  const recentSymbols = getRecentPrimarySymbols(history);
  const selection = selectCandidate(candidates, recentSymbols);

  return {
    requested: String(requestedNotional),
    recentSymbols,
    ...selection,
  };
}

async function fetchBestLevelsForSymbol(client, symbol) {
  const orderBook = await client.get(`/symbols/${encodeURIComponent(symbol)}/order-book`, { depth: 1 });
  return getBestOrderBookLevels(orderBook);
}

export async function runDrySelection({ proxy, baseUrl, history, requestedNotional }) {
  const client = new PublicRhoApiClient({ proxy, baseUrl });
  const context = await fetchCandidateContext({ client, requestedNotional, history });
  const levels = await fetchBestLevelsForSymbol(client, context.selected.symbol);

  return {
    ...context,
    buyPayload: buildBuyOrderPayload({
      symbol: context.selected.symbol,
      price: levels.bestAsk.price,
      requestedNotional: context.requested,
      minTradeNotional: context.selected.symbolInfo.minTradeNotional,
    }),
    sellPayloadTemplate: buildSellOrderPayload({
      symbol: context.selected.symbol,
      price: levels.bestBid.price,
      quantity: "<buy_executed_quantity>",
    }),
  };
}

export async function runAccountTradeCycle({
  account,
  history = [],
  notional,
  baseUrl,
  fetchImpl,
}) {
  const client = new RhoApiClient({
    apiKey: account.apiKey,
    secret: account.secret,
    proxy: account.proxy,
    baseUrl,
    fetchImpl,
  });

  const context = await fetchCandidateContext({
    client,
    requestedNotional: String(notional),
    history,
  });

  const buyLevels = await fetchBestLevelsForSymbol(client, context.selected.symbol);
  const buyPayload = buildBuyOrderPayload({
    symbol: context.selected.symbol,
    price: buyLevels.bestAsk.price,
    requestedNotional: context.requested,
    minTradeNotional: context.selected.symbolInfo.minTradeNotional,
  });

  const buyResponse = await client.post("/orders", buyPayload);
  const buyExecution = extractExecutedQuantity(buyResponse);
  const executedQuantity = parseDecimal(buyExecution.executedQuantity, "buy executed quantity");

  let sellPayload = null;
  let sellExecution = null;
  if (executedQuantity > 0) {
    const sellLevels = await fetchBestLevelsForSymbol(client, context.selected.symbol);
    sellPayload = buildSellOrderPayload({
      symbol: context.selected.symbol,
      price: sellLevels.bestBid.price,
      quantity: buyExecution.executedQuantity,
    });
    const sellResponse = await client.post("/orders", sellPayload);
    sellExecution = extractExecutedQuantity(sellResponse);
  }

  return {
    selectedSymbol: context.selected.symbol,
    shortlistedSymbols: context.topThree.map((candidate) => candidate.symbol),
    historyRelaxed: context.historyRelaxed,
    spread: context.selected.spread,
    buyPayload,
    buyExecution,
    sellPayload,
    sellExecution,
  };
}
