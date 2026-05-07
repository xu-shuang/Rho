import crypto from "node:crypto";

export const DEFAULT_BASE_URL = "https://api.x.rho.trading/api/v1";

export function parseDecimal(value, fieldName) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric value for ${fieldName}: ${value}`);
  }
  return parsed;
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function normalizeSecret(secret) {
  const trimmed = secret.trim();
  if (/^[0-9a-f]+$/i.test(trimmed) && trimmed.length % 2 === 0) {
    return Buffer.from(trimmed, "hex");
  }
  return Buffer.from(trimmed, "utf8");
}

export function hashRequestBody(body) {
  return sha256Hex(body ?? "");
}

export function canonicalizeRhoHeaders(headers) {
  return Object.entries(headers)
    .filter(([name, value]) => /^rho/i.test(name) && !/^rhosignature$/i.test(name) && value != null)
    .map(([name, value]) => [name.toLowerCase(), String(value)])
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
}

export function createSignaturePayload({ method, path: requestPath, query = "", headers = {}, body = "" }) {
  return [
    method.toUpperCase(),
    requestPath ?? "",
    query,
    canonicalizeRhoHeaders(headers),
    hashRequestBody(body),
  ].join("\n");
}

export function createRhoSignature({ secret, method, path: requestPath, query = "", headers = {}, body = "" }) {
  const payload = createSignaturePayload({
    method,
    path: requestPath,
    query,
    headers,
    body,
  });
  const signature = crypto
    .createHmac("sha256", normalizeSecret(secret))
    .update(payload)
    .digest("hex");

  return { payload, signature };
}

function compareSpreadSelection(left, right) {
  if (left.spread !== right.spread) {
    return left.spread - right.spread;
  }
  if (left.volumeChange !== right.volumeChange) {
    return right.volumeChange - left.volumeChange;
  }
  if (left.lastAccumulatedVolume !== right.lastAccumulatedVolume) {
    return right.lastAccumulatedVolume - left.lastAccumulatedVolume;
  }
  return left.symbol.localeCompare(right.symbol);
}

export function buildEligibleCandidates(exchangeInfo, tickers) {
  const tickersBySymbol = new Map((tickers?.tickers ?? []).map((ticker) => [ticker.symbol, ticker]));

  return (exchangeInfo?.symbols ?? [])
    .filter((symbolInfo) => {
      return (
        symbolInfo.marginAccount === "funding" &&
        symbolInfo.productType === "funding-rate-futures" &&
        symbolInfo.settlementCurrency === "USDT" &&
        symbolInfo.pausedOrders !== true &&
        symbolInfo.pausedLiquidations !== true &&
        symbolInfo.isExpired !== true &&
        symbolInfo.isFinalized !== true &&
        symbolInfo.isLockedUp !== true
      );
    })
    .map((symbolInfo) => {
      const ticker = tickersBySymbol.get(symbolInfo.symbol);
      if (!ticker) {
        return null;
      }

      const bidPrice = Number.parseFloat(ticker.bidPrice);
      const askPrice = Number.parseFloat(ticker.askPrice);
      const volumeChange = Number.parseFloat(ticker.volumeChange);
      const lastAccumulatedVolume = Number.parseFloat(ticker.lastAccumulatedVolume);

      if (
        !Number.isFinite(bidPrice) ||
        !Number.isFinite(askPrice) ||
        !Number.isFinite(volumeChange) ||
        !Number.isFinite(lastAccumulatedVolume) ||
        askPrice <= bidPrice
      ) {
        return null;
      }

      return {
        symbol: symbolInfo.symbol,
        spread: askPrice - bidPrice,
        bidPrice,
        askPrice,
        volumeChange,
        lastAccumulatedVolume,
        symbolInfo,
        ticker,
      };
    })
    .filter(Boolean);
}

export function selectCandidate(candidates, recentSymbols = []) {
  const historySet = new Set(recentSymbols.filter(Boolean));
  let filteredCandidates = candidates.filter((candidate) => !historySet.has(candidate.symbol));
  let historyRelaxed = false;

  if (filteredCandidates.length === 0) {
    filteredCandidates = [...candidates];
    historyRelaxed = historySet.size > 0;
  }

  const volumeRanked = [...filteredCandidates].sort((left, right) => {
    if (left.volumeChange !== right.volumeChange) {
      return right.volumeChange - left.volumeChange;
    }
    if (left.lastAccumulatedVolume !== right.lastAccumulatedVolume) {
      return right.lastAccumulatedVolume - left.lastAccumulatedVolume;
    }
    return left.symbol.localeCompare(right.symbol);
  });

  const topThree = volumeRanked.slice(0, 3);
  if (topThree.length === 0) {
    throw new Error("No eligible funding symbols were found.");
  }

  const selected = [...topThree].sort(compareSpreadSelection)[0];
  return { selected, topThree, historyRelaxed };
}

export function resolveOrderQuantity({ requestedNotional, minTradeNotional }) {
  const requested = parseDecimal(requestedNotional, "requestedNotional");
  const minimum = parseDecimal(minTradeNotional ?? "0", "minTradeNotional");
  return String(requested >= minimum ? requestedNotional : minTradeNotional);
}

function createClientOrderId(prefix) {
  const suffix = crypto.randomBytes(6).toString("hex");
  return `${prefix}-${Date.now()}-${suffix}`.slice(0, 36);
}

export function buildBuyOrderPayload({ symbol, price, requestedNotional, minTradeNotional }) {
  return {
    clientOrderId: createClientOrderId("rho-buy"),
    orderType: "limit",
    price: String(price),
    quantity: resolveOrderQuantity({
      requestedNotional,
      minTradeNotional,
    }),
    side: "buy",
    symbol,
    timeInForce: "IOC",
  };
}

export function buildSellOrderPayload({ symbol, price, quantity }) {
  return {
    clientOrderId: createClientOrderId("rho-sell"),
    orderType: "limit",
    price: String(price),
    quantity: String(quantity),
    side: "sell",
    symbol,
    timeInForce: "IOC",
  };
}

export function extractExecutedQuantity(orderResponse) {
  const orderExecuted = (orderResponse?.orders ?? []).reduce((sum, order) => {
    const executed = Number.parseFloat(order.executedQuantity ?? "0");
    return Number.isFinite(executed) ? sum + executed : sum;
  }, 0);

  if (orderExecuted > 0) {
    return {
      executedQuantity: String(orderExecuted),
      orderIds: (orderResponse?.orders ?? []).map((order) => order.orderId).filter(Boolean),
      tradeCount: (orderResponse?.trades ?? []).length,
    };
  }

  const tradedVolume = (orderResponse?.trades ?? []).reduce((sum, trade) => {
    const volume = Number.parseFloat(trade.volume ?? "0");
    return Number.isFinite(volume) ? sum + volume : sum;
  }, 0);

  return {
    executedQuantity: String(tradedVolume),
    orderIds: (orderResponse?.orders ?? []).map((order) => order.orderId).filter(Boolean),
    tradeCount: (orderResponse?.trades ?? []).length,
  };
}

export function getRecentPrimarySymbols(history, limit = 2) {
  return history.slice(-limit).map((entry) => entry.symbol).filter(Boolean);
}

export function normalizeOrderBook(book) {
  const asks = Array.isArray(book?.asks) ? book.asks : [];
  const bids = Array.isArray(book?.bids) ? book.bids : [];
  return { asks, bids, symbol: book?.symbol ?? null, seqId: book?.seqId ?? null };
}

function normalizeBookLevel(level) {
  if (Array.isArray(level)) {
    return {
      price: level[0],
      quantity: level[1],
    };
  }

  return {
    price: level?.price,
    quantity: level?.quantity,
  };
}

export function getBestOrderBookLevels(book) {
  const normalized = normalizeOrderBook(book);
  const bestAsk = normalizeBookLevel(normalized.asks[0]);
  const bestBid = normalizeBookLevel(normalized.bids[0]);

  if (!bestAsk?.price || !bestBid?.price) {
    throw new Error("Order book did not contain both a best ask and best bid.");
  }

  return {
    bestAsk: {
      price: String(bestAsk.price),
      quantity: String(bestAsk.quantity ?? ""),
    },
    bestBid: {
      price: String(bestBid.price),
      quantity: String(bestBid.quantity ?? ""),
    },
  };
}
