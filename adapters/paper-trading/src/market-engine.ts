/**
 * AKSURIM ORION — Mundo #2: Paper-Trading Market Engine
 * Fase 10.1: Motor de candles OHLCV, indicadores técnicos (EMA, RSI, volatilidade)
 * e detecção de regimes de mercado (BULL_TREND, BEAR_CRASH, SIDEWAYS_CHOP, VOLATILITY_SPIKE).
 */

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type MarketRegime =
  | "BULL_TREND"
  | "BEAR_CRASH"
  | "SIDEWAYS_CHOP"
  | "VOLATILITY_SPIKE";

export interface MarketIndicators {
  price: number;
  return1: number;
  emaFast: number;
  emaSlow: number;
  emaSpreadPct: number;
  rsi14: number;
  volatility: number;
  regime: MarketRegime;
}

function ema(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let current = values[0];
  for (let i = 1; i < values.length; i += 1) {
    current = values[i] * k + current * (1 - k);
  }
  return current;
}

function rsi(closes: number[], period = 14): number {
  if (closes.length < 2) return 50;
  const slice = closes.slice(-Math.min(closes.length, period + 1));
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const diff = slice[i] - slice[i - 1];
    if (diff > 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / Math.max(1, slice.length - 1);
  const avgLoss = losses / Math.max(1, slice.length - 1);
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function realizedVolatility(closes: number[], window = 14): number {
  if (closes.length < 3) return 0;
  const slice = closes.slice(-Math.min(closes.length, window + 1));
  const returns: number[] = [];
  for (let i = 1; i < slice.length; i += 1) {
    if (slice[i - 1] > 0) {
      returns.push((slice[i] - slice[i - 1]) / slice[i - 1]);
    }
  }
  if (returns.length < 2) return 0;
  const mean = returns.reduce((acc, r) => acc + r, 0) / returns.length;
  const variance =
    returns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(Math.max(0, variance));
}

export function computeMarketIndicators(candles: Candle[]): MarketIndicators {
  const closes = candles.map((c) => c.close);
  const price = closes[closes.length - 1] ?? 0;
  const prev = closes[closes.length - 2] ?? price;
  const return1 = prev > 0 ? (price - prev) / prev : 0;

  const emaFast = ema(closes.slice(-30), 7);
  const emaSlow = ema(closes.slice(-60), 21);
  const emaSpreadPct = emaSlow > 0 ? (emaFast - emaSlow) / emaSlow : 0;
  const rsi14 = rsi(closes, 14);
  const volatility = realizedVolatility(closes, 14);

  let regime: MarketRegime = "SIDEWAYS_CHOP";
  if (volatility >= 0.028) {
    regime = "VOLATILITY_SPIKE";
  } else if (emaSpreadPct >= 0.004 && rsi14 >= 52) {
    regime = "BULL_TREND";
  } else if (emaSpreadPct <= -0.004 && rsi14 <= 48) {
    regime = "BEAR_CRASH";
  }

  return {
    price,
    return1,
    emaFast,
    emaSlow,
    emaSpreadPct,
    rsi14,
    volatility,
    regime,
  };
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Gera uma série determinística multi-regime (Alta -> Queda -> Lateral -> Volatilidade -> Alta)
 * para backtesting científico reproduzível do ORION.
 */
export function generateMultiRegimeCandles(options?: {
  count?: number;
  startPrice?: number;
  seed?: number;
}): Candle[] {
  const count = options?.count ?? 240;
  const rng = seededRandom(options?.seed ?? 20261224);
  let price = options?.startPrice ?? 50000;
  const baseTs = Date.UTC(2026, 11, 1, 0, 0, 0);
  const candles: Candle[] = [];

  for (let i = 0; i < count; i += 1) {
    const phase = Math.floor((i / count) * 5);
    let drift = 0;
    let vol = 0.006;

    if (phase === 0 || phase === 4) {
      drift = 0.0032; // BULL_TREND
      vol = 0.0065;
    } else if (phase === 1) {
      drift = -0.0042; // BEAR_CRASH
      vol = 0.009;
    } else if (phase === 2) {
      drift = 0.0001; // SIDEWAYS_CHOP
      vol = 0.0045;
    } else {
      drift = -0.001; // VOLATILITY_SPIKE
      vol = 0.032;
    }

    const noise = (rng() - 0.5) * 2 * vol;
    const open = price;
    const close = Math.max(100, open * (1 + drift + noise));
    const high = Math.max(open, close) * (1 + rng() * vol * 0.6);
    const low = Math.min(open, close) * (1 - rng() * vol * 0.6);
    const volume = 100 + rng() * 900 * (1 + vol * 20);

    candles.push({
      timestamp: baseTs + i * 3600_000,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Number(volume.toFixed(2)),
    });
    price = close;
  }

  return candles;
}

/**
 * Busca candles reais da API pública da Binance (sem necessidade de API Key).
 * Usado quando o ORION opera com dados reais de mercado ao vivo (read-only).
 */
export async function fetchBinancePublicCandles(
  symbol = "BTCUSDT",
  interval = "15m",
  limit = 120,
): Promise<Candle[]> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(
    symbol,
  )}&interval=${encodeURIComponent(interval)}&limit=${Math.min(500, Math.max(20, limit))}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Binance public klines HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<Array<string | number>>;
  return rows.map((r) => ({
    timestamp: Number(r[0]),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
}
