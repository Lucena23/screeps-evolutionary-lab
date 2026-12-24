import {
  sanitizeParameterValue,
  type CommandAck,
  type DomainEvent,
  type DomainObservation,
  type DomainReadAdapter,
  type DomainWriteAdapter,
  type ParameterValue,
  type PolicyCommand,
  type PolicyParameterSpec,
} from "@aksurim/orion-core";
import { computeMarketIndicators, type Candle, type MarketIndicators } from "./market-engine.js";
import { PaperPortfolio, type RiskParameters, type TradingAction, type TradeExecutionResult } from "./portfolio.js";

/**
 * AKSURIM ORION — Adaptador Oficial do Mundo #2 (Paper-Trading)
 * Conecta o mesmo @aksurim/orion-core (zero código de Screeps) a um mercado financeiro simulado.
 */

export const PAPER_TRADING_PARAMETER_SPECS: readonly PolicyParameterSpec[] = [
  { key: "maxPositionFraction", kind: "float", min: 0.1, max: 0.8, step: 0.1, defaultValue: 0.4 },
  { key: "stopLossPct", kind: "float", min: 0.01, max: 0.08, step: 0.01, defaultValue: 0.03 },
  { key: "takeProfitPct", kind: "float", min: 0.02, max: 0.15, step: 0.01, defaultValue: 0.06 },
  { key: "maxDrawdownCircuitBreakerPct", kind: "float", min: 0.05, max: 0.25, step: 0.02, defaultValue: 0.12 },
  { key: "cooldownSteps", kind: "int", min: 1, max: 12, step: 1, defaultValue: 2 },
];

export class PaperTradingAdapter implements DomainReadAdapter, DomainWriteAdapter {
  public readonly domainId = "paper-trading" as const;
  public readonly parameterSpecs: readonly PolicyParameterSpec[] = PAPER_TRADING_PARAMETER_SPECS;

  private readonly symbol: string;
  private readonly candles: Candle[];
  private readonly portfolio: PaperPortfolio;
  private cursor: number;
  private params: Record<string, ParameterValue>;
  private previousParams: Record<string, ParameterValue> | null = null;
  private recentEvents: DomainEvent[] = [];
  private eventSeq = 0;

  constructor(options: {
    symbol?: string;
    candles: Candle[];
    initialCashUsd?: number;
    warmupCandles?: number;
    initialParams?: Record<string, ParameterValue>;
  }) {
    if (options.candles.length < 25) {
      throw new Error("PaperTradingAdapter requer pelo menos 25 candles.");
    }
    this.symbol = options.symbol ?? "BTCUSDT_PAPER";
    this.candles = options.candles;
    this.portfolio = new PaperPortfolio(options.initialCashUsd ?? 10_000);
    this.cursor = Math.min(options.candles.length - 1, Math.max(21, options.warmupCandles ?? 21));

    this.params = {};
    for (const spec of this.parameterSpecs) {
      const provided = options.initialParams?.[spec.key];
      const safe = provided !== undefined ? sanitizeParameterValue(spec, provided) : null;
      this.params[spec.key] = safe ?? spec.defaultValue;
    }
  }

  public getCurrentParameters(): Record<string, ParameterValue> {
    return { ...this.params };
  }

  public getRiskParameters(): RiskParameters {
    return {
      maxPositionFraction: Number(this.params.maxPositionFraction),
      stopLossPct: Number(this.params.stopLossPct),
      takeProfitPct: Number(this.params.takeProfitPct),
      maxDrawdownCircuitBreakerPct: Number(this.params.maxDrawdownCircuitBreakerPct),
      cooldownSteps: Number(this.params.cooldownSteps),
    };
  }

  public hasNextStep(): boolean {
    return this.cursor < this.candles.length - 1;
  }

  public getCurrentIndicators(): MarketIndicators {
    return computeMarketIndicators(this.candles.slice(0, this.cursor + 1));
  }

  public getCurrentPortfolio() {
    const price = this.candles[this.cursor].close;
    return this.portfolio.getSnapshot(price);
  }

  public async readObservation(entityId?: string): Promise<DomainObservation> {
    const indicators = this.getCurrentIndicators();
    const snap = this.portfolio.getSnapshot(indicators.price);
    const hasPosition = snap.positionQty > 0 ? 1 : 0;
    const unrealizedPnlPct =
      hasPosition && snap.avgEntryPrice > 0
        ? (indicators.price - snap.avgEntryPrice) / snap.avgEntryPrice
        : 0;

    return {
      domainId: this.domainId,
      entityId: entityId ?? this.symbol,
      step: this.cursor,
      timestamp: new Date(this.candles[this.cursor].timestamp).toISOString(),
      contextKey: `${indicators.regime}_${hasPosition ? "IN_POS" : "FLAT"}`,
      metrics: {
        price: indicators.price,
        return1: indicators.return1,
        emaSpreadPct: indicators.emaSpreadPct,
        rsiNormalized: (indicators.rsi14 - 50) / 50,
        volatility: indicators.volatility,
        drawdownPct: snap.drawdownPct,
        hasPosition,
        unrealizedPnlPct,
        equityUsd: snap.equityUsd,
        returnPct: snap.returnPct,
      },
      flags: {
        circuitBreakerActive: snap.circuitBreakerActive,
        highVolatility: indicators.regime === "VOLATILITY_SPIKE",
        inPosition: hasPosition === 1,
      },
      recentEvents: this.recentEvents.slice(-10),
    };
  }

  public async applyPolicyCommand(command: PolicyCommand): Promise<CommandAck> {
    if (command.domainId !== this.domainId) {
      return {
        commandId: command.commandId,
        accepted: false,
        reason: `Domínio incompatível: ${command.domainId}`,
      };
    }

    const next: Record<string, ParameterValue> = { ...this.params };
    let changed = false;

    for (const [key, value] of Object.entries(command.parameters)) {
      const spec = this.parameterSpecs.find((s) => s.key === key);
      if (!spec) continue;
      const safe = sanitizeParameterValue(spec, value);
      if (safe !== null && safe !== next[key]) {
        next[key] = safe;
        changed = true;
      }
    }

    if (!changed) {
      return {
        commandId: command.commandId,
        accepted: false,
        reason: "Nenhum parâmetro alterado dentro das faixas seguras.",
      };
    }

    this.previousParams = { ...this.params };
    this.params = next;
    this.pushEvent("POLICY_PROMOTED", "INFO", {
      commandId: command.commandId,
      policyVersion: command.policyVersion,
      params: next,
    });

    return { commandId: command.commandId, accepted: true };
  }

  public async rollback(reason: string): Promise<{ rolledBack: boolean }> {
    if (!this.previousParams) return { rolledBack: false };
    this.params = { ...this.previousParams };
    this.previousParams = null;
    this.pushEvent("POLICY_ROLLED_BACK", "WARNING", { reason, params: this.params });
    return { rolledBack: true };
  }

  public executeAndAdvance(action: TradingAction): {
    trade: TradeExecutionResult;
    reward: number;
    nextPrice: number;
  } {
    const priceBefore = this.candles[this.cursor].close;
    const equityBefore = this.portfolio.getEquity(priceBefore);

    const trade = this.portfolio.step(
      this.cursor,
      priceBefore,
      action,
      this.getRiskParameters(),
    );

    if (trade.executed || trade.hadEmergency) {
      this.pushEvent(
        trade.hadEmergency ? "RISK_EMERGENCY" : `TRADE_${trade.side}`,
        trade.hadEmergency ? "CRITICAL" : "INFO",
        {
          reason: trade.reason,
          fillPrice: trade.fillPrice,
          realizedPnlUsd: trade.realizedPnlUsd,
        },
      );
    }

    if (this.cursor < this.candles.length - 1) {
      this.cursor += 1;
    }

    const nextPrice = this.candles[this.cursor].close;
    const snapAfter = this.portfolio.getSnapshot(nextPrice);
    const stepReturn =
      equityBefore > 0 ? (snapAfter.equityUsd - equityBefore) / equityBefore : 0;

    let reward = stepReturn * 60;
    if (trade.hadEmergency) reward -= 0.4;
    if (snapAfter.drawdownPct > 0.05) reward -= snapAfter.drawdownPct * 2;
    reward = Math.max(-1.5, Math.min(1.5, reward));

    return { trade, reward, nextPrice };
  }

  private pushEvent(
    kind: string,
    severity: DomainEvent["severity"],
    payload: Record<string, unknown>,
  ): void {
    this.eventSeq += 1;
    this.recentEvents.push({
      id: `pt-ev-${this.eventSeq}`,
      step: this.cursor,
      kind,
      severity,
      payload,
    });
  }
}
