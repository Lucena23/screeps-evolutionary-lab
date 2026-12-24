/**
 * AKSURIM ORION — Mundo #2: Paper-Trading Portfolio & Risk Engine
 * Simulação rigorosa com taxas reais (0.1%), slippage (0.05%), Stop-Loss,
 * Take-Profit e Circuit-Breaker de Drawdown.
 */

export type TradingAction = "BUY" | "SELL" | "HOLD";

export interface RiskParameters {
  maxPositionFraction: number;
  stopLossPct: number;
  takeProfitPct: number;
  maxDrawdownCircuitBreakerPct: number;
  cooldownSteps: number;
}

export interface PortfolioSnapshot {
  cashUsd: number;
  positionQty: number;
  avgEntryPrice: number;
  equityUsd: number;
  peakEquityUsd: number;
  drawdownPct: number;
  realizedPnlUsd: number;
  totalFeesUsd: number;
  tradeCount: number;
  winningTrades: number;
  winRate: number;
  circuitBreakerActive: boolean;
  returnPct: number;
}

export interface TradeExecutionResult {
  executed: boolean;
  side: TradingAction;
  reason: string;
  fillPrice: number;
  qty: number;
  feeUsd: number;
  realizedPnlUsd: number;
  hadEmergency: boolean;
}

const DEFAULT_FEE_RATE = 0.001; // 0.10% (Binance spot padrão)
const DEFAULT_SLIPPAGE_RATE = 0.0005; // 0.05%

export class PaperPortfolio {
  private readonly initialCashUsd: number;
  private cashUsd: number;
  private positionQty = 0;
  private avgEntryPrice = 0;
  private peakEquityUsd: number;
  private realizedPnlUsd = 0;
  private totalFeesUsd = 0;
  private tradeCount = 0;
  private winningTrades = 0;
  private lastTradeStep = -999;
  private circuitBreakerActive = false;

  constructor(initialCashUsd = 10_000) {
    this.initialCashUsd = initialCashUsd;
    this.cashUsd = initialCashUsd;
    this.peakEquityUsd = initialCashUsd;
  }

  public getEquity(currentPrice: number): number {
    return this.cashUsd + this.positionQty * currentPrice;
  }

  public getSnapshot(currentPrice: number): PortfolioSnapshot {
    const equityUsd = this.getEquity(currentPrice);
    if (equityUsd > this.peakEquityUsd) {
      this.peakEquityUsd = equityUsd;
    }
    const drawdownPct =
      this.peakEquityUsd > 0
        ? Math.max(0, (this.peakEquityUsd - equityUsd) / this.peakEquityUsd)
        : 0;

    return {
      cashUsd: Number(this.cashUsd.toFixed(2)),
      positionQty: Number(this.positionQty.toFixed(6)),
      avgEntryPrice: Number(this.avgEntryPrice.toFixed(2)),
      equityUsd: Number(equityUsd.toFixed(2)),
      peakEquityUsd: Number(this.peakEquityUsd.toFixed(2)),
      drawdownPct: Number(drawdownPct.toFixed(5)),
      realizedPnlUsd: Number(this.realizedPnlUsd.toFixed(2)),
      totalFeesUsd: Number(this.totalFeesUsd.toFixed(2)),
      tradeCount: this.tradeCount,
      winningTrades: this.winningTrades,
      winRate: this.tradeCount > 0 ? this.winningTrades / this.tradeCount : 0,
      circuitBreakerActive: this.circuitBreakerActive,
      returnPct: Number(((equityUsd - this.initialCashUsd) / this.initialCashUsd).toFixed(5)),
    };
  }

  /**
   * Avalia travas duras de risco antes de executar a ação decidida pela IA:
   * 1. Circuit-Breaker de drawdown máximo (liquida posição e bloqueia novas compras)
   * 2. Stop-Loss e Take-Profit automáticos sobre posição aberta
   */
  public step(
    stepIndex: number,
    currentPrice: number,
    requestedAction: TradingAction,
    risk: RiskParameters,
  ): TradeExecutionResult {
    const snap = this.getSnapshot(currentPrice);

    // 1. Circuit-breaker de drawdown máximo
    if (snap.drawdownPct >= risk.maxDrawdownCircuitBreakerPct) {
      this.circuitBreakerActive = true;
      if (this.positionQty > 0) {
        return this.executeSell(stepIndex, currentPrice, "CIRCUIT_BREAKER_DRAWDOWN", true);
      }
      return {
        executed: false,
        side: "HOLD",
        reason: "CIRCUIT_BREAKER_ACTIVE",
        fillPrice: currentPrice,
        qty: 0,
        feeUsd: 0,
        realizedPnlUsd: 0,
        hadEmergency: true,
      };
    }

    // Reativa operação normal se drawdown recuar abaixo de 60% do limite
    if (this.circuitBreakerActive && snap.drawdownPct < risk.maxDrawdownCircuitBreakerPct * 0.6) {
      this.circuitBreakerActive = false;
    }

    // 2. Stop-Loss / Take-Profit automáticos
    if (this.positionQty > 0 && this.avgEntryPrice > 0) {
      const unrealizedPct = (currentPrice - this.avgEntryPrice) / this.avgEntryPrice;
      if (unrealizedPct <= -risk.stopLossPct) {
        return this.executeSell(stepIndex, currentPrice, "STOP_LOSS_TRIGGERED", true);
      }
      if (unrealizedPct >= risk.takeProfitPct) {
        return this.executeSell(stepIndex, currentPrice, "TAKE_PROFIT_TRIGGERED", false);
      }
    }

    // 3. Cooldown anti-overtrading
    if (requestedAction !== "HOLD" && stepIndex - this.lastTradeStep < risk.cooldownSteps) {
      return {
        executed: false,
        side: "HOLD",
        reason: "COOLDOWN_ACTIVE",
        fillPrice: currentPrice,
        qty: 0,
        feeUsd: 0,
        realizedPnlUsd: 0,
        hadEmergency: false,
      };
    }

    if (requestedAction === "BUY" && this.positionQty === 0 && !this.circuitBreakerActive) {
      return this.executeBuy(stepIndex, currentPrice, risk.maxPositionFraction);
    }

    if (requestedAction === "SELL" && this.positionQty > 0) {
      return this.executeSell(stepIndex, currentPrice, "AI_SIGNAL_SELL", false);
    }

    return {
      executed: false,
      side: "HOLD",
      reason: "NO_OP",
      fillPrice: currentPrice,
      qty: 0,
      feeUsd: 0,
      realizedPnlUsd: 0,
      hadEmergency: false,
    };
  }

  private executeBuy(
    stepIndex: number,
    currentPrice: number,
    maxPositionFraction: number,
  ): TradeExecutionResult {
    const budget = this.cashUsd * Math.max(0.05, Math.min(0.95, maxPositionFraction));
    if (budget < 10) {
      return {
        executed: false,
        side: "HOLD",
        reason: "INSUFFICIENT_CASH",
        fillPrice: currentPrice,
        qty: 0,
        feeUsd: 0,
        realizedPnlUsd: 0,
        hadEmergency: false,
      };
    }

    const fillPrice = currentPrice * (1 + DEFAULT_SLIPPAGE_RATE);
    const feeUsd = budget * DEFAULT_FEE_RATE;
    const netSpend = budget - feeUsd;
    const qty = netSpend / fillPrice;

    this.cashUsd -= budget;
    this.positionQty = qty;
    this.avgEntryPrice = fillPrice;
    this.totalFeesUsd += feeUsd;
    this.lastTradeStep = stepIndex;

    return {
      executed: true,
      side: "BUY",
      reason: "AI_SIGNAL_BUY",
      fillPrice,
      qty,
      feeUsd,
      realizedPnlUsd: 0,
      hadEmergency: false,
    };
  }

  private executeSell(
    stepIndex: number,
    currentPrice: number,
    reason: string,
    hadEmergency: boolean,
  ): TradeExecutionResult {
    const fillPrice = currentPrice * (1 - DEFAULT_SLIPPAGE_RATE);
    const grossProceeds = this.positionQty * fillPrice;
    const feeUsd = grossProceeds * DEFAULT_FEE_RATE;
    const netProceeds = grossProceeds - feeUsd;
    const costBasis = this.positionQty * this.avgEntryPrice;
    const pnl = netProceeds - costBasis;

    const soldQty = this.positionQty;
    this.cashUsd += netProceeds;
    this.positionQty = 0;
    this.avgEntryPrice = 0;
    this.realizedPnlUsd += pnl;
    this.totalFeesUsd += feeUsd;
    this.tradeCount += 1;
    if (pnl > 0) this.winningTrades += 1;
    this.lastTradeStep = stepIndex;

    return {
      executed: true,
      side: "SELL",
      reason,
      fillPrice,
      qty: soldQty,
      feeUsd,
      realizedPnlUsd: pnl,
      hadEmergency,
    };
  }
}
