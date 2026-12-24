import { describe, expect, it } from "vitest";
import {
  generateMultiRegimeCandles,
  PaperPortfolio,
  PaperTradingAdapter,
  runOrionPaperTradingEpisode,
} from "../src/index.js";

describe("AKSURIM ORION — Mundo #2: Paper-Trading Adapter (Fase 10.1 + 10.2)", () => {
  it("Portfolio respeita taxas reais, stop-loss e circuit-breaker de drawdown", () => {
    const portfolio = new PaperPortfolio(10_000);
    const risk = {
      maxPositionFraction: 0.5,
      stopLossPct: 0.03,
      takeProfitPct: 0.08,
      maxDrawdownCircuitBreakerPct: 0.1,
      cooldownSteps: 1,
    };

    const buy = portfolio.step(1, 50_000, "BUY", risk);
    expect(buy.executed).toBe(true);
    expect(buy.feeUsd).toBeGreaterThan(0);

    // Queda de 5% dispara stop-loss automático (acima do limite de 3%)
    const stop = portfolio.step(2, 47_500, "HOLD", risk);
    expect(stop.executed).toBe(true);
    expect(stop.side).toBe("SELL");
    expect(stop.reason).toBe("STOP_LOSS_TRIGGERED");
    expect(stop.hadEmergency).toBe(true);
    expect(stop.realizedPnlUsd).toBeLessThan(0);
  });

  it("PaperTradingAdapter implementa DomainReadAdapter e DomainWriteAdapter com rollback", async () => {
    const candles = generateMultiRegimeCandles({ count: 60, seed: 42 });
    const adapter = new PaperTradingAdapter({ candles, symbol: "ETHUSDT_PAPER" });

    const obs = await adapter.readObservation("ETHUSDT_PAPER");
    expect(obs.domainId).toBe("paper-trading");
    expect(obs.entityId).toBe("ETHUSDT_PAPER");
    expect(obs.metrics.price).toBeGreaterThan(0);
    expect(obs.metrics.rsiNormalized).toBeGreaterThanOrEqual(-1);
    expect(obs.metrics.rsiNormalized).toBeLessThanOrEqual(1);

    const before = adapter.getCurrentParameters();
    const res = await adapter.applyPolicyCommand({
      commandId: "cmd-test-1",
      domainId: "paper-trading",
      entityId: "ETHUSDT_PAPER",
      policyVersion: "v-test",
      parameters: { stopLossPct: 0.05 },
      issuedAt: obs.timestamp,
    });
    expect(res.accepted).toBe(true);
    expect(adapter.getCurrentParameters().stopLossPct).toBe(0.05);

    const rb = await adapter.rollback("reverter-teste");
    expect(rb.rolledBack).toBe(true);
    expect(adapter.getCurrentParameters().stopLossPct).toBe(before.stopLossPct);
  });

  it("runOrionPaperTradingEpisode executa ciclo completo (Neurônios + A/B + Regras Destiladas $0)", async () => {
    const result = await runOrionPaperTradingEpisode({
      symbol: "BTCUSDT_PAPER",
      initialCashUsd: 10_000,
      seed: 20261224,
    });

    expect(result.domainId).toBe("paper-trading");
    expect(result.stepsExecuted).toBeGreaterThan(150);
    expect(result.neuralTrainSteps).toBe(result.stepsExecuted);
    expect(result.neuralParameterCount).toBeGreaterThan(50);
    expect(result.finalPortfolio.equityUsd).toBeGreaterThan(0);
    expect(result.policyMutationsAttempted).toBe(1);
    expect(["INSUFFICIENT_DATA", "PROMOTE", "HOLD", "ROLLBACK"]).toContain(
      result.policyEvolutionVerdict,
    );
    expect(result.exportedWeights.version).toBe(1);
  });
});
