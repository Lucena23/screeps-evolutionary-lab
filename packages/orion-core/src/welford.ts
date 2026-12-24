/**
 * Algoritmo incremental de Welford para média, variância, desvio-padrão e UCB1.
 * Permite quantificar incerteza real (n baixo = baixa confiança) em qualquer domínio.
 */

export interface WelfordStats {
  readonly samples: number;
  readonly mean: number;
  readonly m2: number;
}

export function createWelfordStats(): WelfordStats {
  return { samples: 0, mean: 0, m2: 0 };
}

export function updateWelfordStats(
  current: WelfordStats,
  value: number,
): WelfordStats {
  const n = current.samples + 1;
  const delta = value - current.mean;
  const nextMean = current.mean + delta / n;
  const delta2 = value - nextMean;
  const nextM2 = current.m2 + delta * delta2;
  return { samples: n, mean: nextMean, m2: nextM2 };
}

export function getSampleVariance(stats: WelfordStats): number {
  if (stats.samples < 2) return 0;
  return stats.m2 / (stats.samples - 1);
}

export function getStdDev(stats: WelfordStats): number {
  return Math.sqrt(Math.max(0, getSampleVariance(stats)));
}

export function getStdError(stats: WelfordStats): number {
  if (stats.samples < 2) return Infinity;
  return getStdDev(stats) / Math.sqrt(stats.samples);
}

/**
 * Upper Confidence Bound (UCB1): equilibra exploração de estratégias incertas
 * com aproveitamento das melhores conhecidas, a custo $0 (sem LLM).
 */
export function computeUcb1Score(
  stats: WelfordStats,
  totalTrials: number,
  explorationC = 0.45,
): number {
  if (stats.samples === 0) return Infinity;
  const bonus =
    explorationC * Math.sqrt(Math.log(Math.max(1, totalTrials)) / stats.samples);
  return stats.mean + bonus;
}
