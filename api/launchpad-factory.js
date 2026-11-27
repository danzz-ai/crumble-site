// Crumble Launchpad — /api/launchpad-factory
// Vercel serverless function. Reads the Montra LaunchFactory state
// SERVER-SIDE from the Montra RPC (the visitor's phone blocks client-side
// RPC fetches), so the launch page always shows the real on-chain fee.
//
// Reads (all eth_call, no signing):
//   launchFee()      -> HYPE the factory charges per launch (0 today)
//   launchEnabled()  -> whether launches are open
//   configCount()    -> how many launch configs exist
//   getConfig(0)     -> the HYPE 1% tier used by this launchpad
// Plus the quote-asset list from the Montra public API (for the Pair
// dropdown) and the opening market cap implied by config 0's start tick.

const RPC_URL = "https://rpc.montramarkets.xyz";
const API_URL = "https://api.montramarkets.xyz";
const FACTORY = "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15";
const CHAIN_ID = 99901;

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=60");
  res.end(JSON.stringify(obj));
}

function hexWord(data, i) {
  // i-th 32-byte word of an ABI-encoded return value, as a BigInt.
  const hex = data.slice(2 + i * 64, 2 + (i + 1) * 64);
  return BigInt("0x" + hex);
}

function signedWord(data, i) {
  // A signed integer word (int24 etc. are sign-extended to 256 bits).
  let v = hexWord(data, i);
  if (v >= 2n ** 255n) v -= 2n ** 256n;
  return v;
}

function addrWord(data, i) {
  const hex = data.slice(2 + i * 64, 2 + (i + 1) * 64);
  return "0x" + hex.slice(24);
}

function toU256(n) {
  return "0x" + BigInt(n).toString(16).padStart(64, "0");
}

async function rpcBatch(calls) {
  const body = calls.map(([id, method, params]) => ({
    jsonrpc: "2.0",
    id,
    method,
    params,
  }));
  const r = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("Montra RPC HTTP " + r.status);
  const j = await r.json();
  const out = {};
  for (const item of j) {
    if (item.error) throw new Error("RPC error: " + JSON.stringify(item.error));
    out[item.id] = item.result;
  }
  return out;
}

function decodeConfig(data) {
  // LaunchConfig: 20 static words, in ABI order.
  const words = [];
  for (let i = 0; i < 20; i++) words.push(data.slice(2 + i * 64, 2 + (i + 1) * 64));
  const u = (i) => Number(BigInt("0x" + words[i]));
  const cfg = {
    moduleSetId: Number(BigInt("0x" + words[0])),
    quote: addrWord(data, 1),
    baseSupply: BigInt("0x" + words[2]).toString(),
    tickSpacing: Number(signedWord(data, 3)),
    startTick: Number(signedWord(data, 4)),
    graduationTicks: u(5),
    lpLineTicks: u(6),
    totalFeePips: u(7),
    totalFeeMinPips: u(8),
    protocolFeePips: u(9),
    lpFeePips: u(10),
    earlyBuyFeeStartPips: u(11),
    earlyBuyFeeWindow: u(12),
    liquidityPolicy: addrWord(data, 13),
    liquiditySealed: u(14) !== 0,
    streamDuration: u(15),
    pushBountyBps: u(16),
    pushFloor: BigInt("0x" + words[17]).toString(),
    enabled: u(18) !== 0,
    exists: u(19) !== 0,
  };
  // The creator's share is whatever is left of the total fee.
  cfg.creatorFeePips =
    cfg.totalFeePips - cfg.protocolFeePips - cfg.lpFeePips;
  return cfg;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Use GET." });
  }

  // launchFee() = 0xcf3cf573, launchEnabled() = 0x236a4afb,
  // configCount() = 0xa0620634, getConfig(uint256) = 0xa81b2f8d.
  let rpc;
  try {
    rpc = await rpcBatch([
      ["fee", "eth_call", [{ to: FACTORY, data: "0xcf3cf573" }, "latest"]],
      ["enabled", "eth_call", [{ to: FACTORY, data: "0x236a4afb" }, "latest"]],
      ["count", "eth_call", [{ to: FACTORY, data: "0xa0620634" }, "latest"]],
      [
        "config0",
        "eth_call",
        [{ to: FACTORY, data: "0xa81b2f8d" + toU256(0).slice(2) }, "latest"],
      ],
    ]);
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not read the LaunchFactory from the Montra RPC: " + e.message,
    });
  }

  const launchFeeWei = BigInt(rpc.fee).toString();
  const config = decodeConfig(rpc.config0);

  // Opening market cap implied by config 0's start tick: at the opening
  // tick, tokens-per-HYPE is 1.0001^startTick, so the market cap in HYPE
  // is baseSupplyTokens / tokensPerHype. (Verified against CRUMBLE's real
  // first buy: 0.8 HYPE -> ~18.2M tokens, within 0.2% of this formula.)
  const baseSupplyTokens = Number(BigInt(config.baseSupply) / 10n ** 18n);
  const tokensPerHype = Math.pow(1.0001, config.startTick);
  const openingMcHype = baseSupplyTokens / tokensPerHype;

  // Quote assets (for the Pair dropdown) from Montra's own config.
  let quotes = [{ address: "0x0000000000000000000000000000000000000000", symbol: "HYPE", decimals: 18, native: true, usd: null, enabled: true }];
  try {
    const cRes = await fetch(API_URL + "/api/config");
    if (cRes.ok) {
      const cJson = await cRes.json();
      if (Array.isArray(cJson.quotes) && cJson.quotes.length) quotes = cJson.quotes;
    }
  } catch (e) {
    // Keep the HYPE fallback above.
  }

  return sendJson(res, 200, {
    ok: true,
    chainId: CHAIN_ID,
    factory: FACTORY,
    launchFeeWei,
    launchFeeHype: (Number(BigInt(launchFeeWei)) / 1e18).toString(),
    launchEnabled: BigInt(rpc.enabled) !== 0n,
    configCount: Number(BigInt(rpc.count)),
    configId: 0,
    config,
    openingMcHype,
    quotes,
    fetchedAt: new Date().toISOString(),
  });
};
