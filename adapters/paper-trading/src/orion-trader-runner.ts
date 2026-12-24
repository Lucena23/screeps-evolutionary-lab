import {
  comparePoliciesScientific,
  matchDistilledRule,
  OrionNeuralPolicy,
  proposeControlledMutation,
  updateDistilledRuleOutcome,
  type DistilledRule,
  type PolicyEvaluationSample,
  type SerializedNeuralPolicy,
} from "@aksurim/orion-core";
import { generateMultiRegimeCandles, type Candle } from "./market-engine.js";
import { PaperTradingAdapter } from "./paper-trading-adapter.js";
import type { PortfolioSnapshot, TradingAction } from "./portfolio.js";

/**
 * AKSURIM ORION — Runner Cognitivo do Mundo #2 (Paper-Trading)
 * Executa o ciclo completo: Observar -> Regra Destilada ($0) -> Rede Neural Própria ->
 * Executar no Mercado -> Treinar Neurônios -> Evoluir Parâmetros de Risco A/B.
 */

export interface PaperTradingEpisodeResult {
  domainId: "paper-trading";
  symbol: string;
  stepsExecuted: number;
  initialCashUsd: number;
  finalPortfolio: PortfolioSnapshot;
  buyAndHoldReturnPct: number;
  outperformedBuyAndHold: boolean;
  neuralTrainSteps: number;
  neuralParameterCount: number;
  distilledRulesTriggered: number;
  policyEvolutionVerdict: string;
  policyEvolutionReason: string;
  policyMutationsAttempted: number;
  avgReward: number;
  exportedWeights: SerializedNeuralPolicy;
}

const NEURAL_FEATURES = [
  "return1",
  "emaSpreadPct",
  "rsiNormalized",
  "volatility",
  "drawdownPct",
  "hasPosition",
  "unrealizedPnlPct",
];

const DEFAULT_DISTILLED_RULES: DistilledRule[] = [
  {
    id: "pt-rule-vol-defense",
    sourceNodeId: "orion-core-risk-01",
    domainId: "paper-trading",
    title: "Proteção de Alta Volatilidade e Drawdown",
    conditions: [
      { metric: "volatility", op: ">=", threshold: 0.028 },
      { metric: "drawdownPct", op: ">=", threshold: 0.03 },
    ],
    actionParameters: {
      maxPositionFraction: 0.2,
      stopLossPct: 0.02,
    },
    confidence: 0.82,
    timesTriggered: 0,
    successes: 0,
  },
];

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function runOrionPaperTradingEpisode(options?: {
  symbol?: string;
  candles?: Candle[];
  initialCashUsd?: number;
  seed?: number;
  initialWeights?: SerializedNeuralPolicy;
}): Promise<PaperTradingEpisodeResult> {
  const seed = options?.seed ?? 20261224;
  const initialCashUsd = options?.initialCashUsd ?? 10_000;
  const candles =
    options?.candles ?? generateMultiRegimeCandles({ count: 220, startPrice: 50_000, seed });
  const symbol = options?.symbol ?? "BTCUSDT_PAPER";

  const adapter = new PaperTradingAdapter({
    symbol,
    candles,
    initialCashUsd,
    warmupCandles: 21,
  });

  const neural = options?.initialWeights
    ? OrionNeuralPolicy.importWeights(options.initialWeights)
    : new OrionNeuralPolicy({
        featureKeys: NEURAL_FEATURES,
        actions: ["BUY", "SELL", "HOLD"],
        hiddenSize: 10,
        learningRate: 0.05,
        seed,
      });

  const rng = seededRng(seed + 77);
  let rules = DEFAULT_DISTILLED_RULES.map((r) => ({ ...r }));
  const evalSamples: PolicyEvaluationSample[] = [];
  let activePolicyVersion = "baseline";
  let mutationsAttempted = 0;
  let distilledRulesTriggered = 0;
  let rewardSum = 0;
  let stepsExecuted = 0;

  const startPrice = candles[21].close;

  while (adapter.hasNextStep()) {
    const obs = await adapter.readObservation(symbol);

    // 1. Camada de Destilação ($0): verifica se alguma regra destilada de risco dispara
    const matched = matchDistilledRule(obs, rules);
    if (matched) {
      await adapter.applyPolicyCommand({
        commandId: `cmd-distilled-${stepsExecuted}`,
        domainId: "paper-trading",
        entityId: symbol,
        policyVersion: `distilled-${matched.rule.id}`,
        parameters: matched.rule.actionParameters,
        issuedAt: obs.timestamp,
      });
      distilledRulesTriggered += 1;
    }

    // 2. Evolução Científica A/B (meio do episódio testa uma mutação controlada)
    if (stepsExecuted === 90) {
      const proposal = proposeControlledMutation(
        adapter.parameterSpecs,
        adapter.getCurrentParameters(),
        stepsExecuted,
      );
      if (proposal) {
        await adapter.applyPolicyCommand({
          commandId: `cmd-mut-${stepsExecuted}`,
          domainId: "paper-trading",
          entityId: symbol,
          policyVersion: "candidate-1",
          parameters: { [proposal.mutatedParameter]: proposal.candidateValue },
          issuedAt: obs.timestamp,
        });
        activePolicyVersion = "candidate-1";
        mutationsAttempted += 1;
      }
    }

    // 3. Inferência da Rede Neural Própria (exploração controlada decrescente)
    const exploreProb = Math.max(0.05, 0.28 - stepsExecuted * 0.0012);
    const pred = neural.predict(obs.metrics, {
      exploratory: rng() < exploreProb,
      rng,
    });

    const chosenAction = pred.action as TradingAction;
    const { trade, reward } = adapter.executeAndAdvance(chosenAction);

    // 4. Aprendizado Online dos Neurônios Próprios (REINFORCE)
    neural.trainStep(obs.metrics, chosenAction, reward);

    // Atualiza confiança da regra destilada se ela foi acionada
    if (matched) {
      rules = rules.map((r) =>
        r.id === matched.rule.id ? updateDistilledRuleOutcome(r, !trade.hadEmergency && reward >= 0) : r,
      );
    }

    evalSamples.push({
      policyVersion: activePolicyVersion,
      contextKey: obs.contextKey,
      reward,
      hadEmergency: trade.hadEmergency,
    });

    rewardSum += reward;
    stepsExecuted += 1;
  }

  // 5. Comparação A/B Científica ao final do episódio
  const abReport = comparePoliciesScientific(evalSamples, "baseline", "candidate-1");
  if (abReport.verdict === "ROLLBACK") {
    await adapter.rollback(`ab-rollback: ${abReport.reason}`);
  }

  const finalPortfolio = adapter.getCurrentPortfolio();
  const endPrice = candles[candles.length - 1].close;
  const buyAndHoldReturnPct = Number(((endPrice - startPrice) / startPrice).toFixed(5));

  return {
    domainId: "paper-trading",
    symbol,
    stepsExecuted,
    initialCashUsd,
    finalPortfolio,
    buyAndHoldReturnPct,
    outperformedBuyAndHold: finalPortfolio.returnPct >= buyAndHoldReturnPct,
    neuralTrainSteps: neural.getTrainSteps(),
    neuralParameterCount: neural.getParameterCount(),
    distilledRulesTriggered,
    policyEvolutionVerdict: abReport.verdict,
    policyEvolutionReason: abReport.reason,
    policyMutationsAttempted: mutationsAttempted,
    avgReward: Number((rewardSum / Math.max(1, stepsExecuted)).toFixed(4)),
    exportedWeights: neural.exportWeights(),
  };
}
