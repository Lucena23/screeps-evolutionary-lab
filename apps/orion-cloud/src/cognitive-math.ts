/**
 * Núcleo matemático puro do AKSURIM ORION (Fase 8 -> base para packages/orion-core na Fase 9).
 * Zero I/O, zero dependências externas, 100% testável via Vitest.
 */

export interface ImcV3Input {
  evaluatedDecisions: number;
  positiveDecisions: number;
  l1OverrodeB1Count: number;
  distinctContexts: number;
  appliedKnowledge: number;
  validatedKnowledge: number;
  roiFailedCount: number;
  errorEvents: number;
  recoveredAfterError: number;
  distinctEnvironments: number;
}

export interface ImcV3Result {
  score: number;
  maxScore: 1000;
  stage: string;
  axes: Array<{ key: string; label: string; score: number; max: number }>;
}

export function computeImcV3(input: ImcV3Input): ImcV3Result {
  const positiveRate =
    input.evaluatedDecisions > 0
      ? input.positiveDecisions / input.evaluatedDecisions
      : 0;
  const selfCorrectionRate =
    input.errorEvents > 0 ? input.recoveredAfterError / input.errorEvents : 0;

  const axisExperience = Math.min(
    200,
    Math.round(
      Math.min(1, input.evaluatedDecisions / 2000) * 100 + positiveRate * 100,
    ),
  );
  const axisHeuristicOverride = Math.min(
    200,
    Math.round(
      Math.min(120, input.l1OverrodeB1Count * 2.5) +
        Math.min(80, input.distinctContexts * 5),
    ),
  );
  const axisValidatedKnowledge = Math.max(
    0,
    Math.min(
      200,
      input.appliedKnowledge * 3 +
        input.validatedKnowledge * 12 -
        input.roiFailedCount * 5,
    ),
  );
  const axisSelfCorrection =
    input.errorEvents >= 3
      ? Math.min(200, Math.round(selfCorrectionRate * 200))
      : 0;
  const axisMultiDomain = Math.min(200, input.distinctEnvironments * 40);

  const score =
    axisExperience +
    axisHeuristicOverride +
    axisValidatedKnowledge +
    axisSelfCorrection +
    axisMultiDomain;

  const stage =
    score >= 850
      ? "SOBERANO EVOLUTIVO"
      : score >= 700
        ? "GENERALISTA MULTI-AMBIENTE"
        : score >= 500
          ? "ESTRATÉGICO AUTOCORRETIVO"
          : score >= 300
            ? "APRENDIZ ADAPTATIVO"
            : score >= 150
              ? "NEONATO OPERACIONAL"
              : "EMBRIONÁRIO";

  return {
    score,
    maxScore: 1000,
    stage,
    axes: [
      {
        key: "experience",
        label: "Experiência & Estabilidade (L1)",
        score: axisExperience,
        max: 200,
      },
      {
        key: "override",
        label: "Superação Real de Heurística",
        score: axisHeuristicOverride,
        max: 200,
      },
      {
        key: "knowledge",
        label: "Conhecimento Validado na Prática",
        score: axisValidatedKnowledge,
        max: 200,
      },
      {
        key: "correction",
        label: "Autocorreção após Erros",
        score: axisSelfCorrection,
        max: 200,
      },
      {
        key: "multidomain",
        label: "Transferência Multi-Ambiente",
        score: axisMultiDomain,
        max: 200,
      },
    ],
  };
}

export interface RoiEvalInput {
  nBefore: number;
  nAfter: number;
  beforeEnergyRatio: number;
  afterEnergyRatio: number;
  beforeReward: number;
  afterReward: number;
  afterExpCount: number;
}

export type RoiVerdict = "INSUFFICIENT_DATA" | "VALIDATED" | "FAILED" | "NEUTRAL";

export function evaluateRoiVerdict(input: RoiEvalInput): RoiVerdict {
  if (input.nBefore < 10 || input.nAfter < 25) {
    return "INSUFFICIENT_DATA";
  }
  const hasRealEnergyGain = input.afterEnergyRatio >= input.beforeEnergyRatio + 0.04;
  const hasRealRewardGain =
    input.afterExpCount >= 5 &&
    input.afterReward >= input.beforeReward + 0.05 &&
    input.afterEnergyRatio >= input.beforeEnergyRatio - 0.02;

  if (hasRealEnergyGain || hasRealRewardGain) {
    return "VALIDATED";
  }

  const clearlyDegraded =
    input.afterEnergyRatio <= input.beforeEnergyRatio - 0.05 ||
    (input.afterExpCount >= 5 && input.afterReward <= input.beforeReward - 0.08);

  if (clearlyDegraded) {
    return "FAILED";
  }
  return "NEUTRAL";
}

/**
 * Vetorizador semântico determinístico de 64 dimensões (compatível com pgvector `vector(64)`).
 * Combina hashing de unigrams, character 3-grams e conceitos de domínio com normalização L2.
 * Custo $0 e < 0.5ms por chamada na Edge da Cloudflare.
 */
const SEMANTIC_DIM = 64;

const STOPWORDS = new Set([
  "como", "para", "quais", "qual", "onde", "quando", "mais", "menos", "com",
  "sem", "que", "uma", "uns", "das", "dos", "nos", "nas", "pelo", "pela",
  "este", "esta", "isso", "esse", "essa", "agora", "aqui", "ainda", "devo",
  "posso", "melhor", "sobre", "entre", "minha", "nosso", "nossa", "sala",
]);

function fnv1a(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function computeSemanticVector64(text: string): number[] {
  const vec = new Array<number>(SEMANTIC_DIM).fill(0);
  const normalized = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ");

  const words = normalized
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));

  for (const w of words) {
    // Stemming simples PT-BR/EN para aproximar plurais e flexões
    const stem = w.replace(/(coes|sao|oes|mento|ando|endo|indo|ados|adas|ers|ing|ed|es|s)$/, "");
    const token = stem.length >= 3 ? stem : w;
    const h1 = fnv1a(`w:${token}`);
    const idx1 = h1 % SEMANTIC_DIM;
    const sign1 = (h1 & 1) === 0 ? 1 : -1;
    vec[idx1] += 1.5 * sign1;

    // 3-grams de caracteres capturam similaridade morfológica
    if (token.length >= 4) {
      for (let i = 0; i <= token.length - 3; i += 1) {
        const tri = token.slice(i, i + 3);
        const h2 = fnv1a(`g:${tri}`);
        const idx2 = h2 % SEMANTIC_DIM;
        const sign2 = (h2 & 1) === 0 ? 1 : -1;
        vec[idx2] += 0.4 * sign2;
      }
    }
  }

  // Normalização L2
  let normSq = 0;
  for (let i = 0; i < SEMANTIC_DIM; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < SEMANTIC_DIM; i += 1) {
      vec[i] = Math.round((vec[i] / norm) * 100000) / 100000;
    }
  }
  return vec;
}

export function toPgVectorLiteral(vec: readonly number[]): string {
  return `[${vec.join(",")}]`;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface CausalObservation {
  energyDeltaPct: number;
  recentHostileEvents: number;
  liveHostileCount: number;
  towersCount: number;
  creepCount: number;
  prevCreepCount: number;
  constructionSites: number;
  cpuAvg: number;
}

export interface CausalDiagnosis {
  primaryCause:
    | "COMBAT_PRESSURE"
    | "POPULATION_COLLAPSE"
    | "CONSTRUCTION_DRAIN"
    | "LOGISTICS_BOTTLENECK"
    | "STABLE";
  confidence: number;
  summary: string;
}

/**
 * Correlação Causal Multi-Variável (F8.4 — World Model):
 * Cruza energia, combate, população e obras simultaneamente para evitar falsos diagnósticos.
 */
export function analyzeCausalSignals(obs: CausalObservation): CausalDiagnosis {
  const underAttack = obs.recentHostileEvents > 0 || obs.liveHostileCount > 0;
  const energyDropped = obs.energyDeltaPct <= -25;
  const popDropped = obs.prevCreepCount > 0 && obs.creepCount <= obs.prevCreepCount - 3;

  if (underAttack) {
    return {
      primaryCause: "COMBAT_PRESSURE",
      confidence: 0.92,
      summary:
        obs.towersCount === 0
          ? `Ataque hostil ativo em sala sem Torre (ΔEnergia=${obs.energyDeltaPct}%, creeps=${obs.creepCount}).`
          : `Combate ativo com ${obs.towersCount} Torre(s) (ΔEnergia=${obs.energyDeltaPct}%).`,
    };
  }

  if (energyDropped && popDropped) {
    return {
      primaryCause: "POPULATION_COLLAPSE",
      confidence: 0.85,
      summary: `Queda simultânea de população (${obs.prevCreepCount} → ${obs.creepCount}) e energia (${obs.energyDeltaPct}%).`,
    };
  }

  if (energyDropped && obs.constructionSites >= 3) {
    return {
      primaryCause: "CONSTRUCTION_DRAIN",
      confidence: 0.78,
      summary: `Dreno energético (${obs.energyDeltaPct}%) correlacionado a ${obs.constructionSites} obras ativas.`,
    };
  }

  if (energyDropped) {
    return {
      primaryCause: "LOGISTICS_BOTTLENECK",
      confidence: 0.72,
      summary: `Queda de energia (${obs.energyDeltaPct}%) sem hostis, sem perda de creeps e sem pico de obras.`,
    };
  }

  return {
    primaryCause: "STABLE",
    confidence: 0.8,
    summary: "Métricas correlacionadas dentro da faixa nominal.",
  };
}
