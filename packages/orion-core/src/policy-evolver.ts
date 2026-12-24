/**
 * Motor de Evolução Contínua de Políticas sem LLM (F9.2).
 * 1. Muta parâmetros dentro das faixas seguras declaradas pelo DomainAdapter.
 * 2. Executa comparação A/B científica estratificada por contextKey com Welford z-score.
 * 3. Emite veredito objetivo: INSUFFICIENT_DATA | PROMOTE | HOLD | ROLLBACK.
 */

import {
  sanitizeParameterValue,
  type ParameterValue,
  type PolicyParameterSpec,
} from "./contracts.js";
import {
  createWelfordStats,
  getSampleVariance,
  updateWelfordStats,
  type WelfordStats,
} from "./welford.js";

export interface PolicyEvaluationSample {
  readonly policyVersion: string;
  readonly contextKey: string;
  readonly reward: number;
  readonly hadEmergency: boolean;
}

export type ScientificVerdict =
  | "INSUFFICIENT_DATA"
  | "PROMOTE"
  | "HOLD"
  | "ROLLBACK";

export interface AbComparisonReport {
  readonly verdict: ScientificVerdict;
  readonly baselineVersion: string;
  readonly candidateVersion: string;
  readonly commonContexts: number;
  readonly baselineSamples: number;
  readonly candidateSamples: number;
  readonly meanDelta: number;
  readonly zScore: number;
  readonly baselineEmergencyRate: number;
  readonly candidateEmergencyRate: number;
  readonly reason: string;
}

export interface PolicyMutationProposal {
  readonly mutatedParameter: string;
  readonly previousValue: ParameterValue;
  readonly candidateValue: ParameterValue;
  readonly nextParameters: Record<string, ParameterValue>;
}

/**
 * Gera uma mutação controlada de 1 parâmetro dentro das faixas seguras
 * (isolando causa e efeito para testes A/B limpos).
 */
export function proposeControlledMutation(
  specs: readonly PolicyParameterSpec[],
  currentParams: Record<string, ParameterValue>,
  seed: number,
): PolicyMutationProposal | null {
  if (specs.length === 0) return null;
  const idx = Math.abs(Math.floor(seed)) % specs.length;
  const spec = specs[idx];
  if (!spec) return null;

  const currentVal = currentParams[spec.key] ?? spec.defaultValue;
  let candidateVal: ParameterValue | null = null;

  if (spec.kind === "enum") {
    const alternatives = spec.allowed.filter((v) => v !== currentVal);
    if (alternatives.length === 0) return null;
    candidateVal = alternatives[Math.abs(Math.floor(seed / 7)) % alternatives.length] ?? null;
  } else {
    const direction = seed % 2 === 0 ? 1 : -1;
    const rawNext = Number(currentVal) + direction * spec.step;
    let safe = sanitizeParameterValue(spec, rawNext);
    if (safe === currentVal) {
      safe = sanitizeParameterValue(spec, Number(currentVal) - direction * spec.step);
    }
    candidateVal = safe;
  }

  if (candidateVal === null || candidateVal === currentVal) {
    return null;
  }

  return {
    mutatedParameter: spec.key,
    previousValue: currentVal,
    candidateValue: candidateVal,
    nextParameters: {
      ...currentParams,
      [spec.key]: candidateVal,
    },
  };
}

/**
 * Comparação A/B Científica Estratificada por Contexto (evita viés entre fases distintas do ambiente).
 */
export function comparePoliciesScientific(
  samples: readonly PolicyEvaluationSample[],
  baselineVersion: string,
  candidateVersion: string,
  options?: { minSamplesPerPolicy?: number; minZScore?: number; maxEmergencyRateIncrease?: number },
): AbComparisonReport {
  const minSamples = options?.minSamplesPerPolicy ?? 15;
  const minZ = options?.minZScore ?? 1.65; // ~95% unilateral
  const maxEmergInc = options?.maxEmergencyRateIncrease ?? 0.05;

  const baseByCtx = new Map<string, WelfordStats>();
  const candByCtx = new Map<string, WelfordStats>();
  let baseTotal = 0;
  let candTotal = 0;
  let baseEmerg = 0;
  let candEmerg = 0;

  for (const s of samples) {
    if (s.policyVersion === baselineVersion) {
      baseTotal += 1;
      if (s.hadEmergency) baseEmerg += 1;
      const cur = baseByCtx.get(s.contextKey) ?? createWelfordStats();
      baseByCtx.set(s.contextKey, updateWelfordStats(cur, s.reward));
    } else if (s.policyVersion === candidateVersion) {
      candTotal += 1;
      if (s.hadEmergency) candEmerg += 1;
      const cur = candByCtx.get(s.contextKey) ?? createWelfordStats();
      candByCtx.set(s.contextKey, updateWelfordStats(cur, s.reward));
    }
  }

  const baseEmergRate = baseTotal > 0 ? baseEmerg / baseTotal : 0;
  const candEmergRate = candTotal > 0 ? candEmerg / candTotal : 0;

  // Regra de segurança imediata: aumento excessivo de emergências dispara ROLLBACK mesmo antes de fechar janela longa
  if (candTotal >= Math.min(8, minSamples) && candEmergRate - baseEmergRate > maxEmergInc) {
    return {
      verdict: "ROLLBACK",
      baselineVersion,
      candidateVersion,
      commonContexts: 0,
      baselineSamples: baseTotal,
      candidateSamples: candTotal,
      meanDelta: 0,
      zScore: -3,
      baselineEmergencyRate: Math.round(baseEmergRate * 1000) / 1000,
      candidateEmergencyRate: Math.round(candEmergRate * 1000) / 1000,
      reason: `Taxa de emergência subiu de ${(baseEmergRate * 100).toFixed(1)}% para ${(candEmergRate * 100).toFixed(1)}% (> +${(maxEmergInc * 100).toFixed(1)}%).`,
    };
  }

  if (baseTotal < minSamples || candTotal < minSamples) {
    return {
      verdict: "INSUFFICIENT_DATA",
      baselineVersion,
      candidateVersion,
      commonContexts: 0,
      baselineSamples: baseTotal,
      candidateSamples: candTotal,
      meanDelta: 0,
      zScore: 0,
      baselineEmergencyRate: Math.round(baseEmergRate * 1000) / 1000,
      candidateEmergencyRate: Math.round(candEmergRate * 1000) / 1000,
      reason: `Amostra insuficiente (base n=${baseTotal}, candidata n=${candTotal}, mínimo=${minSamples}).`,
    };
  }

  // Estratificação por contextos em comum (ponderada pelo nº de amostras em cada estrato)
  let weightedDeltaSum = 0;
  let weightedVarSum = 0;
  let totalWeight = 0;
  let commonContexts = 0;

  for (const [ctx, bStats] of baseByCtx.entries()) {
    const cStats = candByCtx.get(ctx);
    if (!cStats || bStats.samples < 3 || cStats.samples < 3) continue;
    commonContexts += 1;
    const w = Math.min(bStats.samples, cStats.samples);
    const delta = cStats.mean - bStats.mean;
    const seSq =
      getSampleVariance(bStats) / bStats.samples +
      getSampleVariance(cStats) / cStats.samples;
    weightedDeltaSum += w * delta;
    weightedVarSum += w * w * seSq;
    totalWeight += w;
  }

  if (commonContexts === 0 || totalWeight === 0) {
    return {
      verdict: "INSUFFICIENT_DATA",
      baselineVersion,
      candidateVersion,
      commonContexts: 0,
      baselineSamples: baseTotal,
      candidateSamples: candTotal,
      meanDelta: 0,
      zScore: 0,
      baselineEmergencyRate: Math.round(baseEmergRate * 1000) / 1000,
      candidateEmergencyRate: Math.round(candEmergRate * 1000) / 1000,
      reason: "Sem contextos em comum suficientes para comparação estratificada sem viés.",
    };
  }

  const meanDelta = weightedDeltaSum / totalWeight;
  const combinedSe = Math.sqrt(weightedVarSum) / totalWeight;
  const zScore = combinedSe > 1e-6 ? meanDelta / combinedSe : meanDelta > 0 ? 5 : meanDelta < 0 ? -5 : 0;

  let verdict: ScientificVerdict = "HOLD";
  let reason = `Diferença estatisticamente inconclusiva (Δ=${meanDelta.toFixed(3)}, z=${zScore.toFixed(2)}).`;

  if (zScore >= minZ && meanDelta > 0.02) {
    verdict = "PROMOTE";
    reason = `Candidata superou a base com significância estatística (Δ=+${meanDelta.toFixed(3)}, z=${zScore.toFixed(2)} em ${commonContexts} contexto(s)).`;
  } else if (zScore <= -minZ && meanDelta < -0.02) {
    verdict = "ROLLBACK";
    reason = `Candidata degradou desempenho com significância estatística (Δ=${meanDelta.toFixed(3)}, z=${zScore.toFixed(2)}).`;
  }

  return {
    verdict,
    baselineVersion,
    candidateVersion,
    commonContexts,
    baselineSamples: baseTotal,
    candidateSamples: candTotal,
    meanDelta: Math.round(meanDelta * 1000) / 1000,
    zScore: Math.round(zScore * 100) / 100,
    baselineEmergencyRate: Math.round(baseEmergRate * 1000) / 1000,
    candidateEmergencyRate: Math.round(candEmergRate * 1000) / 1000,
    reason,
  };
}
