import { describe, expect, it } from "vitest";
import {
  comparePoliciesScientific,
  computeUcb1Score,
  createWelfordStats,
  getStdDev,
  matchDistilledRule,
  OrionNeuralPolicy,
  proposeControlledMutation,
  updateDistilledRuleOutcome,
  updateWelfordStats,
  type DistilledRule,
  type DomainObservation,
  type PolicyEvaluationSample,
  type PolicyParameterSpec,
} from "../src/index.js";

describe("AKSURIM ORION Core (Fase 9 — Núcleo Agnóstico, Evolução A/B e Destilação $0)", () => {
  it("Welford + UCB1 calcula média, desvio-padrão e bônus de exploração corretamente", () => {
    let stats = createWelfordStats();
    for (const v of [0.4, 0.6, 0.8, 0.6]) {
      stats = updateWelfordStats(stats, v);
    }
    expect(stats.samples).toBe(4);
    expect(stats.mean).toBeCloseTo(0.6, 5);
    expect(getStdDev(stats)).toBeCloseTo(0.1633, 3);
    expect(computeUcb1Score(stats, 40)).toBeGreaterThan(stats.mean);
  });

  it("PolicyEvolver gera mutação controlada dentro das faixas seguras de qualquer domínio", () => {
    const tradingSpecs: PolicyParameterSpec[] = [
      { key: "maxPositionPct", kind: "float", min: 0.05, max: 0.3, step: 0.05, defaultValue: 0.1 },
      { key: "stopLossPct", kind: "float", min: 0.01, max: 0.1, step: 0.01, defaultValue: 0.03 },
      { key: "regimeMode", kind: "enum", allowed: ["TREND", "MEAN_REVERT", "DEFENSIVE"], defaultValue: "TREND" },
    ];
    const proposal = proposeControlledMutation(
      tradingSpecs,
      { maxPositionPct: 0.1, stopLossPct: 0.03, regimeMode: "TREND" },
      2,
    );
    expect(proposal).not.toBeNull();
    expect(proposal!.mutatedParameter).toBe("regimeMode");
    expect(proposal!.candidateValue).not.toBe("TREND");
  });

  it("Comparador A/B Científico estratificado: PROMOTE, ROLLBACK e INSUFFICIENT_DATA", () => {
    const samples: PolicyEvaluationSample[] = [];
    for (let i = 0; i < 20; i += 1) {
      samples.push({
        policyVersion: "v1.0",
        contextKey: "VOLATILE_MARKET",
        reward: 0.4 + (i % 3) * 0.05,
        hadEmergency: false,
      });
      samples.push({
        policyVersion: "v1.1",
        contextKey: "VOLATILE_MARKET",
        reward: 0.72 + (i % 3) * 0.05,
        hadEmergency: false,
      });
    }
    const promoteReport = comparePoliciesScientific(samples, "v1.0", "v1.1");
    expect(promoteReport.verdict).toBe("PROMOTE");
    expect(promoteReport.zScore).toBeGreaterThan(2);

    // Rollback imediato se taxa de emergência explodir
    const unsafeSamples: PolicyEvaluationSample[] = [];
    for (let i = 0; i < 12; i += 1) {
      unsafeSamples.push({ policyVersion: "v1.0", contextKey: "CTX", reward: 0.6, hadEmergency: false });
      unsafeSamples.push({ policyVersion: "v1.2", contextKey: "CTX", reward: 0.7, hadEmergency: i < 4 });
    }
    const rollbackReport = comparePoliciesScientific(unsafeSamples, "v1.0", "v1.2");
    expect(rollbackReport.verdict).toBe("ROLLBACK");
  });

  it("KnowledgeDistiller executa regras locais ($0) em múltiplos mundos (Screeps e Paper-Trading)", () => {
    const rules: DistilledRule[] = [
      {
        id: "r1",
        sourceNodeId: "kn_1",
        domainId: "paper-trading",
        title: "Proteção de Drawdown Intraday",
        conditions: [
          { metric: "drawdownPct", op: ">=", threshold: 0.04 },
          { metric: "volatility", op: ">", threshold: 0.025 },
        ],
        actionParameters: { maxPositionPct: 0.05, regimeMode: "DEFENSIVE" },
        confidence: 0.8,
        timesTriggered: 0,
        successes: 0,
      },
    ];

    const obs: DomainObservation = {
      domainId: "paper-trading",
      entityId: "BTCUSDT_SIM",
      step: 1042,
      timestamp: new Date().toISOString(),
      contextKey: "HIGH_VOL_DRAWDOWN",
      metrics: { drawdownPct: 0.052, volatility: 0.038, equity: 9480 },
      flags: { marketOpen: true },
      recentEvents: [],
    };

    const match = matchDistilledRule(obs, rules);
    expect(match).not.toBeNull();
    expect(match!.rule.actionParameters.regimeMode).toBe("DEFENSIVE");

    const updated = updateDistilledRuleOutcome(match!.rule, true);
    expect(updated.confidence).toBeGreaterThan(0.8);
    expect(updated.successes).toBe(1);
  });

  it("OrionNeuralPolicy (Fase 10.2) aprende a discriminar regimes e serializa pesos sem perda", () => {
    const net = new OrionNeuralPolicy({
      featureKeys: ["momentum", "volatility"],
      actions: ["BUY", "SELL", "HOLD"],
      hiddenSize: 8,
      learningRate: 0.08,
      seed: 1337,
    });

    // Treina a rede em dois contextos distintos via Policy Gradient
    for (let i = 0; i < 120; i += 1) {
      net.trainStep({ momentum: 0.8, volatility: 0.2 }, "BUY", 1.0);
      net.trainStep({ momentum: 0.8, volatility: 0.2 }, "SELL", -0.8);
      net.trainStep({ momentum: -0.8, volatility: 0.9 }, "SELL", 1.0);
      net.trainStep({ momentum: -0.8, volatility: 0.9 }, "BUY", -0.8);
    }

    const bullPred = net.predict({ momentum: 0.8, volatility: 0.2 });
    const bearPred = net.predict({ momentum: -0.8, volatility: 0.9 });

    expect(bullPred.action).toBe("BUY");
    expect(bullPred.confidence).toBeGreaterThan(0.75);
    expect(bearPred.action).toBe("SELL");
    expect(bearPred.confidence).toBeGreaterThan(0.75);
    expect(net.getTrainSteps()).toBe(480);

    // Serialização / desserialização exata (para persistência no Neon PostgreSQL)
    const exported = net.exportWeights();
    const restored = OrionNeuralPolicy.importWeights(exported);
    const restoredPred = restored.predict({ momentum: 0.8, volatility: 0.2 });
    expect(restoredPred.action).toBe(bullPred.action);
    expect(restoredPred.confidence).toBeCloseTo(bullPred.confidence, 6);
  });
});
