import type { PrismaClient } from "../generated/prisma/client.js";

export type ComparisonVerdict =
  | "IMPROVED"
  | "REGRESSED"
  | "TIE"
  | "INSUFFICIENT_DATA";

export interface PolicyScorecard {
  policyVersionId: string;
  name: string;
  version: string;
  kind: string;
  evaluatedDecisions: number;
  avgReward: number;
  rewardStdDev: number;
  avgProgressPerTick: number;
  emergencyRate: number;
  avgCpu: number | null;
  avgEnergyRatio: number | null;
  firstTick: number;
  lastTick: number;
}

export interface PolicyComparisonSummary {
  minSamples: number;
  verdict: ComparisonVerdict;
  verdictLabel: string;
  reason: string;
  baseline: PolicyScorecard | null;
  challenger: PolicyScorecard | null;
  deltas: {
    reward: number;
    progressPerTick: number;
    emergencyRate: number;
    cpu: number | null;
  } | null;
  scorecards: PolicyScorecard[];
}

const MIN_SAMPLES_FOR_VERDICT = 5;

function round(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function calcStdDev(values: number[], mean: number): number {
  if (values.length < 2) {
    return 0;
  }
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Calcula o Placar Científico A/B das PolicyVersions observadas na colônia ativa,
 * cruzando decisões avaliadas (Decision + Experience) e telemetria de snapshots.
 */
export async function buildPolicyComparison(
  prisma: PrismaClient,
  colonyId: string | null,
): Promise<PolicyComparisonSummary> {
  if (!colonyId) {
    return {
      minSamples: MIN_SAMPLES_FOR_VERDICT,
      verdict: "INSUFFICIENT_DATA",
      verdictLabel: "DADOS INSUFICIENTES",
      reason: "Nenhuma colônia sincronizada ainda.",
      baseline: null,
      challenger: null,
      deltas: null,
      scorecards: [],
    };
  }

  const [decisions, snapshots] = await Promise.all([
    prisma.decision.findMany({
      where: {
        colonyId,
        experience: {
          status: "EVALUATED",
          reward: { not: null },
        },
      },
      include: {
        experience: true,
        policyVersion: {
          select: { id: true, name: true, version: true, kind: true },
        },
      },
      orderBy: { tick: "asc" },
    }),
    prisma.colonySnapshot.findMany({
      where: { colonyId },
      select: {
        tick: true,
        cpuUsed: true,
        energyAvailable: true,
        energyCapacity: true,
      },
      orderBy: { tick: "asc" },
    }),
  ]);

  type Bucket = {
    policyVersionId: string;
    name: string;
    version: string;
    kind: string;
    rewards: number[];
    progressDeltas: number[];
    emergencies: number;
    firstTick: number;
    lastTick: number;
  };

  const buckets = new Map<string, Bucket>();

  for (const d of decisions) {
    const exp = d.experience;
    if (!exp || exp.reward === null) {
      continue;
    }

    const key = d.policyVersion.id;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        policyVersionId: d.policyVersion.id,
        name: d.policyVersion.name,
        version: d.policyVersion.version,
        kind: d.policyVersion.kind,
        rewards: [],
        progressDeltas: [],
        emergencies: 0,
        firstTick: d.tick,
        lastTick: d.tick,
      };
      buckets.set(key, bucket);
    }

    bucket.rewards.push(exp.reward);
    const outcome = exp.actualOutcome as Record<string, unknown> | null;
    const deltaProg =
      typeof outcome?.deltaControllerProgress === "number"
        ? outcome.deltaControllerProgress
        : 0;
    bucket.progressDeltas.push(deltaProg);
    if (outcome?.hadEmergency === true) {
      bucket.emergencies += 1;
    }
    if (d.tick < bucket.firstTick) bucket.firstTick = d.tick;
    if (d.tick > bucket.lastTick) bucket.lastTick = d.tick;
  }

  const scorecards: PolicyScorecard[] = [];
  for (const b of buckets.values()) {
    const n = b.rewards.length;
    const avgReward = b.rewards.reduce((s, v) => s + v, 0) / n;
    const rewardStdDev = calcStdDev(b.rewards, avgReward);
    const avgProgress100 = b.progressDeltas.reduce((s, v) => s + v, 0) / n;
    const emergencyRate = b.emergencies / n;

    const windowSnaps = snapshots.filter(
      (s) => s.tick >= b.firstTick && s.tick <= b.lastTick + 100,
    );
    const cpuSnaps = windowSnaps.filter((s) => typeof s.cpuUsed === "number");
    const avgCpu =
      cpuSnaps.length > 0
        ? round(
            cpuSnaps.reduce((sum, s) => sum + (s.cpuUsed ?? 0), 0) /
              cpuSnaps.length,
            2,
          )
        : null;
    const avgEnergyRatio =
      windowSnaps.length > 0
        ? round(
            windowSnaps.reduce(
              (sum, s) =>
                sum +
                s.energyAvailable / Math.max(1, s.energyCapacity),
              0,
            ) / windowSnaps.length,
            3,
          )
        : null;

    scorecards.push({
      policyVersionId: b.policyVersionId,
      name: b.name,
      version: b.version,
      kind: b.kind,
      evaluatedDecisions: n,
      avgReward: round(avgReward, 3),
      rewardStdDev: round(rewardStdDev, 3),
      avgProgressPerTick: round(avgProgress100 / 100, 2),
      emergencyRate: round(emergencyRate, 3),
      avgCpu,
      avgEnergyRatio,
      firstTick: b.firstTick,
      lastTick: b.lastTick,
    });
  }

  // Ordena da versão mais recente (maior lastTick) para a mais antiga
  scorecards.sort((a, b) => b.lastTick - a.lastTick);

  if (scorecards.length < 2) {
    return {
      minSamples: MIN_SAMPLES_FOR_VERDICT,
      verdict: "INSUFFICIENT_DATA",
      verdictLabel: "AGUARDANDO 2ª VERSÃO",
      reason:
        scorecards.length === 1
          ? `Apenas v${scorecards[0].version} possui decisões avaliadas (n=${scorecards[0].evaluatedDecisions}). Promova ou aguarde uma 2ª versão para comparação A/B.`
          : "Ainda não há decisões avaliadas suficientes para comparação A/B.",
      baseline: scorecards[0] ?? null,
      challenger: null,
      deltas: null,
      scorecards,
    };
  }

  const challenger = scorecards[0];
  const baseline = scorecards[1];

  const deltas = {
    reward: round(challenger.avgReward - baseline.avgReward, 3),
    progressPerTick: round(
      challenger.avgProgressPerTick - baseline.avgProgressPerTick,
      2,
    ),
    emergencyRate: round(
      challenger.emergencyRate - baseline.emergencyRate,
      3,
    ),
    cpu:
      challenger.avgCpu !== null && baseline.avgCpu !== null
        ? round(challenger.avgCpu - baseline.avgCpu, 2)
        : null,
  };

  if (
    challenger.evaluatedDecisions < MIN_SAMPLES_FOR_VERDICT ||
    baseline.evaluatedDecisions < MIN_SAMPLES_FOR_VERDICT
  ) {
    return {
      minSamples: MIN_SAMPLES_FOR_VERDICT,
      verdict: "INSUFFICIENT_DATA",
      verdictLabel: "DADOS INSUFICIENTES",
      reason: `Amostra ainda abaixo do mínimo científico (n >= ${MIN_SAMPLES_FOR_VERDICT}): v${baseline.version} tem n=${baseline.evaluatedDecisions} e v${challenger.version} tem n=${challenger.evaluatedDecisions}.`,
      baseline,
      challenger,
      deltas,
      scorecards,
    };
  }

  let verdict: ComparisonVerdict = "TIE";
  let verdictLabel = "EMPATE TÉCNICO";
  let reason = `v${challenger.version} e v${baseline.version} apresentam desempenho equivalente (ΔQ=${deltas.reward >= 0 ? "+" : ""}${deltas.reward}, Δprog=${deltas.progressPerTick >= 0 ? "+" : ""}${deltas.progressPerTick}/tick).`;

  if (deltas.emergencyRate > 0.1) {
    verdict = "REGRESSED";
    verdictLabel = "PIOROU (EMERGÊNCIAS)";
    reason = `v${challenger.version} elevou a taxa de emergências em +${Math.round(deltas.emergencyRate * 100)}% em relação à v${baseline.version}.`;
  } else if (
    deltas.reward >= 0.03 ||
    (deltas.progressPerTick >= 0.5 && deltas.reward >= -0.02)
  ) {
    verdict = "IMPROVED";
    verdictLabel = "MELHOROU";
    reason = `v${challenger.version} superou v${baseline.version}: ΔQ=${deltas.reward >= 0 ? "+" : ""}${deltas.reward} e Δprogresso=${deltas.progressPerTick >= 0 ? "+" : ""}${deltas.progressPerTick}/tick.`;
  } else if (
    deltas.reward <= -0.03 ||
    (deltas.progressPerTick <= -0.5 && deltas.reward <= 0.02)
  ) {
    verdict = "REGRESSED";
    verdictLabel = "PIOROU";
    reason = `v${challenger.version} teve desempenho inferior à v${baseline.version}: ΔQ=${deltas.reward} e Δprogresso=${deltas.progressPerTick}/tick.`;
  }

  return {
    minSamples: MIN_SAMPLES_FOR_VERDICT,
    verdict,
    verdictLabel,
    reason,
    baseline,
    challenger,
    deltas,
    scorecards,
  };
}
