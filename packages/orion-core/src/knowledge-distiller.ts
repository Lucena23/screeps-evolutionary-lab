/**
 * Motor de Destilação de Conhecimento (F9.3 — LLM -> Regras Locais Executáveis a $0).
 * Converte nós VALIDATED do Grafo em regras condicionais determinísticas com peso
 * adaptativo, reduzindo progressivamente a dependência de LLMs externas.
 */

import type { DomainObservation, ParameterValue } from "./contracts.js";

export type MetricOperator = "<" | "<=" | ">" | ">=" | "==";

export interface RuleCondition {
  readonly metric: string;
  readonly op: MetricOperator;
  readonly threshold: number;
}

export interface DistilledRule {
  readonly id: string;
  readonly sourceNodeId: string;
  readonly domainId: string;
  readonly title: string;
  readonly conditions: readonly RuleCondition[];
  readonly actionParameters: Record<string, ParameterValue>;
  readonly confidence: number; // 0..1 atualizado por feedback real
  readonly timesTriggered: number;
  readonly successes: number;
}

export interface RuleMatchResult {
  readonly rule: DistilledRule;
  readonly score: number;
}

function evaluateCondition(
  metrics: Record<string, number>,
  cond: RuleCondition,
): boolean {
  const val = metrics[cond.metric];
  if (val === undefined || !Number.isFinite(val)) return false;
  switch (cond.op) {
    case "<":
      return val < cond.threshold;
    case "<=":
      return val <= cond.threshold;
    case ">":
      return val > cond.threshold;
    case ">=":
      return val >= cond.threshold;
    case "==":
      return Math.abs(val - cond.threshold) < 1e-6;
  }
}

/**
 * Avalia todas as regras destiladas ativas para a observação atual (custo $0)
 * e retorna a regra de maior confiança cujas condições foram 100% satisfeitas.
 */
export function matchDistilledRule(
  observation: DomainObservation,
  rules: readonly DistilledRule[],
  minConfidence = 0.5,
): RuleMatchResult | null {
  let best: RuleMatchResult | null = null;

  for (const rule of rules) {
    if (rule.domainId !== observation.domainId && rule.domainId !== "*") {
      continue;
    }
    if (rule.confidence < minConfidence || rule.conditions.length === 0) {
      continue;
    }
    const allMatch = rule.conditions.every((c) =>
      evaluateCondition(observation.metrics, c),
    );
    if (!allMatch) continue;

    const score = rule.confidence * (1 + Math.min(0.25, rule.conditions.length * 0.05));
    if (!best || score > best.score) {
      best = { rule, score };
    }
  }

  return best;
}

/**
 * Atualiza a confiança real da regra destilada após observar o resultado no ambiente
 * (reforço positivo quando ajuda; penalidade quando falha).
 */
export function updateDistilledRuleOutcome(
  rule: DistilledRule,
  succeeded: boolean,
): DistilledRule {
  const timesTriggered = rule.timesTriggered + 1;
  const successes = rule.successes + (succeeded ? 1 : 0);
  const delta = succeeded ? 0.06 : -0.12;
  const confidence = Math.round(
    Math.max(0.1, Math.min(0.99, rule.confidence + delta)) * 1000,
  ) / 1000;

  return {
    ...rule,
    timesTriggered,
    successes,
    confidence,
  };
}
