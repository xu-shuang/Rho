import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBuyOrderPayload,
  buildEligibleCandidates,
  buildSellOrderPayload,
  createRhoSignature,
  extractExecutedQuantity,
  selectCandidate,
} from "../src/services/rho-core.mjs";

test("createRhoSignature matches the documented cancel-order example", () => {
  const secret =
    "a64adb9ca70bfbc20e240ac91311bc7953dd3aee548d415973d9a932670a1b8576e39b3d997ea6912f0b850c4deb55213c32d6476f01094f3959cced1ca142bb";
  const body = '{\n    "symbol": "some_symbol",\n    "orderId": "12345"\n}';
  const { signature, payload } = createRhoSignature({
    secret,
    method: "POST",
    path: "/api/v1/orders/cancel",
    headers: { RhoExpiration: "2025-01-01T21:00:10Z" },
    body,
  });

  assert.equal(
    payload,
    "POST\n/api/v1/orders/cancel\n\nrhoexpiration=2025-01-01T21:00:10Z\na27653d147d8ea52f2f8e68adc951da2cfccd48c1850def10260f297b36b12f5",
  );
  assert.equal(signature, "4152526528639163bc8bdec646c46f4b6005a3153ba3499674c5d9fec3dac5df");
});

test("candidate filtering and ranking behavior is preserved", () => {
  const exchangeInfo = {
    symbols: [
      { symbol: "KEEP-1", marginAccount: "funding", productType: "funding-rate-futures", settlementCurrency: "USDT" },
      { symbol: "DROP-1", marginAccount: "funding", productType: "funding-rate-futures", settlementCurrency: "USDC" },
      { symbol: "KEEP-2", marginAccount: "funding", productType: "funding-rate-futures", settlementCurrency: "USDT" },
      { symbol: "KEEP-3", marginAccount: "funding", productType: "funding-rate-futures", settlementCurrency: "USDT" }
    ],
  };
  const tickers = {
    tickers: [
      { symbol: "KEEP-1", bidPrice: "1.0", askPrice: "1.1", volumeChange: "10", lastAccumulatedVolume: "100" },
      { symbol: "KEEP-2", bidPrice: "2.0", askPrice: "2.01", volumeChange: "40", lastAccumulatedVolume: "300" },
      { symbol: "KEEP-3", bidPrice: "3.0", askPrice: "3.02", volumeChange: "20", lastAccumulatedVolume: "200" },
      { symbol: "DROP-1", bidPrice: "1.0", askPrice: "1.1", volumeChange: "999", lastAccumulatedVolume: "999" }
    ],
  };

  const candidates = buildEligibleCandidates(exchangeInfo, tickers);
  const { selected } = selectCandidate(candidates, []);

  assert.equal(candidates.length, 3);
  assert.equal(selected.symbol, "KEEP-2");
});

test("buy and sell payload builders preserve IOC order shape", () => {
  const buyPayload = buildBuyOrderPayload({
    symbol: "RHO-ETHUSDT:29MAY26",
    price: "0.0099",
    requestedNotional: "100",
    minTradeNotional: "150",
  });
  const sellPayload = buildSellOrderPayload({
    symbol: "RHO-ETHUSDT:29MAY26",
    price: "0.0098",
    quantity: "42",
  });

  assert.equal(buyPayload.quantity, "150");
  assert.equal(buyPayload.timeInForce, "IOC");
  assert.equal(sellPayload.side, "sell");
});

test("extractExecutedQuantity handles partial fills", () => {
  const execution = extractExecutedQuantity({
    orders: [{ orderId: "1", executedQuantity: "10.5" }],
    trades: [{ volume: "10.5" }],
  });

  assert.equal(execution.executedQuantity, "10.5");
  assert.deepEqual(execution.orderIds, ["1"]);
});
