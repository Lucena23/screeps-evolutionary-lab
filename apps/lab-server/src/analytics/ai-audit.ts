import type { PrismaClient } from "../generated/prisma/client.js";

export interface QuartileMetric {
  quartile: string;
  samples: number;
  fromTick: number;
  toTick: number;
  avgReward: number;
  avgProgress100t: number;
  emergencies: number;
}

export interface AuditedDecisionItem {
  tick: number;
  contextKey: string;
  actionKey: string;
  wasExploratory: boolean;
  reward: number;
  deltaProgress: number;
  deltaEnergy: number;
  hadEmergency: boolean;
}

export interface OrionMaturityIndex {
  score: number;
  maxScore: number;
  stage: string;
  breakdown: {
    experienceScore: number;
    accuracyScore: number;
    autonomyScore: number;
    stabilityScore: number;
  };
}

export interface OrionFinOpsSummary {
  totalCalls: number;
  liveCalls: number;
  mockCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalCostUsd: number;
  totalCostBrl: number;
  usdBrlRate: number;
  monthlyBudgetUsd: number;
  remainingBudgetUsd: number;
  budgetUsedPercent: number;
}

export interface OrionAuditReport {
  totalDecisions: number;
  evaluatedDecisions: number;
  exploitativeCount: number;
  exploratoryCount: number;
  exploitativeAvgReward: number;
  exploratoryAvgReward: number;
  l1OverrodeB1Count: number;
  emergencyRate: number;
  distinctContexts: number;
  maturity: OrionMaturityIndex;
  finOps: OrionFinOpsSummary;
  quartiles: QuartileMetric[];
  worstDecisions: AuditedDecisionItem[];
  bestDecisions: AuditedDecisionItem[];
}

function round(val: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function avg(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function resolveStageLabel(score: number): string {
  if (score >= 750) return "Nível 4 · Arquiteto Autônomo";
  if (score >= 500) return "Nível 3 · Aprendiz Estratégico";
  if (score >= 250) return "Nível 2 · Criança Curiosa";
  return "Nível 1 · Despertar Cognitivo";
}

export async function buildOrionAuditReport(
  prisma: PrismaClient,
  colonyId: string | null,
): Promise<OrionAuditReport> {
  const usdBrlRate = Number(process.env.ORION_USD_BRL_RATE ?? "5.8") || 5.8;
  const monthlyBudgetUsd =
    Number(process.env.ORION_MONTHLY_BUDGET_USD ?? "5.0") || 5.0;

  const [decisions, analyses] = await Promise.all([
    colonyId
      ? prisma.decision.findMany({
          where: { colonyId },
          include: { experience: true },
          orderBy: { tick: "asc" },
        })
      : Promise.resolve([]),
    prisma.aiAnalysis.findMany({
      select: {
        provider: true,
        status: true,
        inputTokens: true,
        outputTokens: true,
        estimatedCostUsd: true,
      },
    }),
  ]);

  // FinOps real acumulado do DeepSeek
  let liveCalls = 0;
  let mockCalls = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCostUsd = 0;

  for (const a of analyses) {
    if (a.provider === "deepseek") {
      liveCalls += 1;
    } else {
      mockCalls += 1;
    }
    totalPromptTokens += a.inputTokens ?? 0;
    totalCompletionTokens += a.outputTokens ?? 0;
    totalCostUsd += a.estimatedCostUsd ?? 0;
  }

  const remainingBudgetUsd = Math.max(0, monthlyBudgetUsd - totalCostUsd);
  const budgetUsedPercent = Math.min(
    100,
    round((totalCostUsd / Math.max(0.01, monthlyBudgetUsd)) * 100, 2),
  );

  const finOps: OrionFinOpsSummary = {
    totalCalls: analyses.length,
    liveCalls,
    mockCalls,
    totalPromptTokens,
    totalCompletionTokens,
    totalCostUsd: round(totalCostUsd, 6),
    totalCostBrl: round(totalCostUsd * usdBrlRate, 4),
    usdBrlRate,
    monthlyBudgetUsd: round(monthlyBudgetUsd, 2),
    remainingBudgetUsd: round(remainingBudgetUsd, 4),
    budgetUsedPercent,
  };

  const evaluated = decisions.filter(
    (d) =>
      d.experience &&
      d.experience.status === "EVALUATED" &&
      d.experience.reward !== null,
  );
  const exploratory = evaluated.filter((d) => d.wasExploratory);
  const exploitative = evaluated.filter((d) => !d.wasExploratory);

  const exploitativeAvgReward = round(
    avg(exploitative.map((d) => d.experience?.reward ?? 0)),
    3,
  );
  const exploratoryAvgReward = round(
    avg(exploratory.map((d) => d.experience?.reward ?? 0)),
    3,
  );

  let l1OverrodeB1Count = 0;
  let emergenciesCount = 0;
  const contexts = new Set<string>();

  for (const d of evaluated) {
    contexts.add(d.contextKey);
    const outcome = d.experience?.actualOutcome as Record<
      string,
      unknown
    > | null;
    if (outcome?.hadEmergency === true) {
      emergenciesCount += 1;
    }
    if (!d.wasExploratory && Array.isArray(d.alternatives)) {
      const alts = d.alternatives as Array<{
        actionKey?: string;
        utilityScore?: number;
      }>;
      if (alts.length >= 2) {
        const bestBase = [...alts].sort(
          (a, b) => (b.utilityScore ?? 0) - (a.utilityScore ?? 0),
        )[0];
        if (bestBase?.actionKey && bestBase.actionKey !== d.actionKey) {
          l1OverrodeB1Count += 1;
        }
      }
    }
  }

  const emergencyRate =
    evaluated.length > 0 ? round(emergenciesCount / evaluated.length, 4) : 0;

  // 4 quartis cronológicos
  const quartiles: QuartileMetric[] = [];
  if (evaluated.length >= 4) {
    const qSize = Math.floor(evaluated.length / 4);
    for (let i = 0; i < 4; i += 1) {
      const slice = evaluated.slice(
        i * qSize,
        i === 3 ? evaluated.length : (i + 1) * qSize,
      );
      const rewards = slice.map((d) => d.experience?.reward ?? 0);
      const progs = slice.map((d) => {
        const out = d.experience?.actualOutcome as Record<
          string,
          unknown
        > | null;
        return typeof out?.deltaControllerProgress === "number"
          ? out.deltaControllerProgress
          : 0;
      });
      const ems = slice.filter((d) => {
        const out = d.experience?.actualOutcome as Record<
          string,
          unknown
        > | null;
        return out?.hadEmergency === true;
      }).length;
      quartiles.push({
        quartile: `Q${i + 1}`,
        samples: slice.length,
        fromTick: slice[0]?.tick ?? 0,
        toTick: slice[slice.length - 1]?.tick ?? 0,
        avgReward: round(avg(rewards), 3),
        avgProgress100t: Math.round(avg(progs)),
        emergencies: ems,
      });
    }
  }

  const toAuditItem = (d: (typeof evaluated)[number]): AuditedDecisionItem => {
    const out = d.experience?.actualOutcome as Record<string, unknown> | null;
    return {
      tick: d.tick,
      contextKey: d.contextKey,
      actionKey: d.actionKey,
      wasExploratory: d.wasExploratory,
      reward: round(d.experience?.reward ?? 0, 3),
      deltaProgress:
        typeof out?.deltaControllerProgress === "number"
          ? out.deltaControllerProgress
          : 0,
      deltaEnergy:
        typeof out?.deltaEnergy === "number" ? out.deltaEnergy : 0,
      hadEmergency: out?.hadEmergency === true,
    };
  };

  const sortedByReward = [...evaluated].sort(
    (a, b) => (a.experience?.reward ?? 0) - (b.experience?.reward ?? 0),
  );
  const worstDecisions = sortedByReward.slice(0, 5).map(toAuditItem);
  const bestDecisions = sortedByReward
    .slice(-5)
    .reverse()
    .map(toAuditItem);

  // Índice de Maturidade Cognitiva (IMC 0–1000) em 4 eixos reais de 250 pts cada
  const experienceScore = Math.min(
    250,
    Math.round((evaluated.length / 1000) * 180 + Math.min(70, contexts.size * 7)),
  );
  const accuracyScore = Math.min(
    250,
    Math.max(0, Math.round(((exploitativeAvgReward + 1) / 2) * 250)),
  );
  const autonomyScore = Math.min(
    250,
    Math.round(
      Math.min(150, l1OverrodeB1Count * 5) +
        (exploitativeAvgReward > exploratoryAvgReward ? 100 : 40),
    ),
  );
  const stabilityScore = Math.min(
    250,
    Math.max(0, Math.round((1 - emergencyRate * 5) * 250)),
  );
  const totalImc =
    experienceScore + accuracyScore + autonomyScore + stabilityScore;

  return {
    totalDecisions: decisions.length,
    evaluatedDecisions: evaluated.length,
    exploitativeCount: exploitative.length,
    exploratoryCount: exploratory.length,
    exploitativeAvgReward,
    exploratoryAvgReward,
    l1OverrodeB1Count,
    emergencyRate,
    distinctContexts: contexts.size,
    maturity: {
      score: totalImc,
      maxScore: 1000,
      stage: resolveStageLabel(totalImc),
      breakdown: {
        experienceScore,
        accuracyScore,
        autonomyScore,
        stabilityScore,
      },
    },
    finOps,
    quartiles,
    worstDecisions,
    bestDecisions,
  };
}
