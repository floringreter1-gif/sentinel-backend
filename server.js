/**
 * SENTINEL·ONE — Live Data Backend
 * Proxies Finnhub news + quotes to your browser app
 * Deploy on Railway · Node.js 18+
 */

const https = require("https");
const http  = require("http");
const url   = require("url");

const FINNHUB_KEY = process.env.FINNHUB_KEY || "YOUR_FINNHUB_KEY_HERE";
const PORT        = process.env.PORT || 3000;

/* ─── CORS headers ─── */
const CORS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

/* ─── Finnhub fetch helper ─── */
function finnhub(path) {
  return new Promise((resolve, reject) => {
    const fullUrl = `https://finnhub.io/api/v1${path}&token=${FINNHUB_KEY}`;
    https.get(fullUrl, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(new Error("JSON parse error")); }
      });
    }).on("error", reject);
  });
}

/* ─── Routes ─── */
const ROUTES = {

  // GET /news?category=general|forex|crypto|merger
  "/news": async (params) => {
    const category = params.category || "general";
    const data = await finnhub(`/news?category=${category}`);
    // Return top 20, trimmed to what SENTINEL needs
    return (data || []).slice(0, 20).map((item) => ({
      headline: item.headline,
      summary:  item.summary,
      source:   item.source,
      url:      item.url,
      datetime: item.datetime,
      category: item.category,
    }));
  },

  // GET /company-news?symbol=AAPL
  "/company-news": async (params) => {
    const symbol = params.symbol || "AAPL";
    const today  = new Date();
    const from   = new Date(today - 7 * 24 * 60 * 60 * 1000); // last 7 days
    const fmt    = (d) => d.toISOString().split("T")[0];
    const data   = await finnhub(
      `/company-news?symbol=${symbol}&from=${fmt(from)}&to=${fmt(today)}`
    );
    return (data || []).slice(0, 10).map((item) => ({
      headline: item.headline,
      source:   item.source,
      url:      item.url,
      datetime: item.datetime,
    }));
  },

  // GET /quote?symbol=AAPL,NVDA,MSFT  (comma-separated)
  "/quote": async (params) => {
    const symbols = (params.symbol || "AAPL").split(",").map((s) => s.trim());
    const results = await Promise.all(
      symbols.map(async (sym) => {
        try {
          const q = await finnhub(`/quote?symbol=${sym}`);
          return {
            symbol: sym,
            price:  q.c,          // current price
            open:   q.o,
            high:   q.h,
            low:    q.l,
            prev:   q.pc,         // previous close
            change: q.c - q.pc,
            changePct: q.pc
              ? (((q.c - q.pc) / q.pc) * 100).toFixed(2)
              : "0.00",
          };
        } catch {
          return { symbol: sym, error: true };
        }
      })
    );
    return results;
  },

  // GET /crypto-candles?symbol=BINANCE:BTCUSDT  (Finnhub format)
  "/crypto": async (params) => {
    const symbol = params.symbol || "BINANCE:BTCUSDT";
    const q = await finnhub(`/crypto/candle?symbol=${symbol}&resolution=D&count=1`);
    return {
      symbol,
      price: q.c ? q.c[q.c.length - 1] : null,
      open:  q.o ? q.o[q.o.length - 1] : null,
    };
  },

  // GET /health
  "/health": async () => ({
    status: "ok",
    time:   new Date().toISOString(),
    key:    FINNHUB_KEY ? "configured" : "missing",
  }),
};

/* ─── HTTP Server ─── */
const server = http.createServer(async (req, res) => {
  const parsed   = url.parse(req.url, true);
  const pathname = parsed.pathname;
  const params   = parsed.query;

  // Preflight
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  const handler = ROUTES[pathname];
  if (!handler) {
    res.writeHead(404, CORS);
    res.end(JSON.stringify({ error: "Not found", routes: Object.keys(ROUTES) }));
    return;
  }

  try {
    const result = await handler(params);
    res.writeHead(200, CORS);
    res.end(JSON.stringify(result));
  } catch (err) {
    console.error(`[${pathname}]`, err.message);
    res.writeHead(500, CORS);
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`SENTINEL·ONE backend running on port ${PORT}`);
  console.log(`Finnhub key: ${FINNHUB_KEY ? "✓ configured" : "✗ MISSING"}`);
});
