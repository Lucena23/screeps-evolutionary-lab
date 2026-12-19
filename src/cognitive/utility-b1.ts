import type {
  ActionAlternativeScore,
  ColonyContextSnapshot,
  ColonyPolicyConfig,
  StrategicActionKey,
  StrategyEstimateMemory,
} from "../policy/types.js";

export interface UtilitySelectionResult {
  readonly chosenAction: StrategicActionKey;
  readonly chosenScore: number;
  readonly wasExploratory: boolean;
  readonly reason: string;
  readonly alternatives: ActionAlternativeScore[];
}

export function makeEstimateKey(
  contextKey: string,
  actionKey: StrategicActionKey,
): string {
  return `${contextKey}|${actionKey}`;
}

function getAdmissibleActions(
  context: ColonyContextSnapshot,
): StrategicActionKey[] {
  const actions: StrategicActionKey[] = [
    "BALANCED_FLOW",
    "BOOST_UPGRADE",
    "STABILIZE_ECONOMY",
  ];
  if (context.constructionSites > 0) {
    actions.push("ACCELERATE_BUILD");
  }
  return actions;
}

/**
 * Pontuação explicável de Utility AI (B1) em [0, 1] antes do ajuste de aprendizado L1.
 */
function computeBaseUtility(
  context: ColonyContextSnapshot,
  action: StrategicActionKey,
): number {
  switch (action) {
    case "STABILIZE_ECONOMY":
      return Math.min(
        1,
        Math.max(0.1, 0.75 - context.energyRatio * 0.6 + (context.creepCount < 4 ? 0.2 : 0)),
      );
    case "BOOST_UPGRADE":
      return Math.min(
        1,
        Math.max(0.1, 0.25 + context.energyRatio * 0.65 - (context.constructionSites > 0 ? 0.2 : 0)),
      );
    case "ACCELERATE_BUILD":
      return context.constructionSites > 0
        ? Math.min(1, 0.55 + Math.min(0.35, context.constructionSites * 0.08))
        : 0;
    case "BALANCED_FLOW":
    default:
      return 0.52;
  }
}

export function selectStrategicAction(
  context: ColonyContextSnapshot,
  estimates: Record<string, StrategyEstimateMemory>,
  decisionCounter: number,
): UtilitySelectionResult {
  const admissible = getAdmissibleActions(context);

  const alternatives: ActionAlternativeScore[] = admissible.map((actionKey) => {
    const utilityScore =
      Math.round(computeBaseUtility(context, actionKey) * 1000) / 1000;
    const est = estimates[makeEstimateKey(context.contextKey, actionKey)];
    const samples = est?.samples ?? 0;
    const learnedValue = est ? Math.round(est.meanValue * 1000) / 1000 : 0;

    // Peso progressivo do aprendizado L1: começa pequeno (0) e sobe até 0.55 conforme acumula amostras
    const learnedWeight = Math.min(0.55, samples * 0.12);
    const finalScore =
      Math.round(
        ((1 - learnedWeight) * utilityScore + learnedWeight * ((learnedValue + 1) / 2)) *
          1000,
      ) / 1000;

    return {
      actionKey,
      utilityScore,
      learnedValue,
      finalScore,
      samples,
    };
  });

  alternatives.sort((a, b) => b.finalScore - a.finalScore);

  // Exploração segura e determinística (1 a cada 5 decisões testa a ação menos explorada)
  const leastExplored = [...alternatives].sort((a, b) => a.samples - b.samples)[0];
  const shouldExplore =
    !context.emergencyMode &&
    alternatives.length > 1 &&
    decisionCounter % 5 === 0 &&
    leastExplored.actionKey !== alternatives[0].actionKey;

  const chosen = shouldExplore ? leastExplored : alternatives[0];
  const reason = shouldExplore
    ? `Exploração controlada (${chosen.samples} amostras) no contexto ${context.contextKey}`
    : `Maior score combinado (${chosen.finalScore}, utilidade=${chosen.utilityScore}, Q=${chosen.learnedValue}, n=${chosen.samples}) em ${context.contextKey}`;

  return {
    chosenAction: chosen.actionKey,
    chosenScore: chosen.finalScore,
    wasExploratory: shouldExplore,
    reason,
    alternatives,
  };
}

/**
 * Traduz a ação estratégica escolhida em ajustes seguros e limitados sobre a política base.
 * Nunca viola os limites definidos no estudo de condutas.
 */
export function applyStrategicAction(
  basePolicy: ColonyPolicyConfig,
  action: StrategicActionKey,
): ColonyPolicyConfig {
  switch (action) {
    case "BOOST_UPGRADE":
      return {
        ...basePolicy,
        targetHarvestersPerSource: 2,
        targetUpgraders: 3,
        targetBuilders: 1,
        workerBodyProfile: "WORK_HEAVY",
        spawnEnergyReserveRatio: 0.45,
      };
    case "STABILIZE_ECONOMY":
      return {
        ...basePolicy,
        targetHarvestersPerSource: 2,
        targetUpgraders: 1,
        targetBuilders: 1,
        workerBodyProfile: "CARRY_HEAVY",
        spawnEnergyReserveRatio: 0.65,
      };
    case "ACCELERATE_BUILD":
      return {
        ...basePolicy,
        targetHarvestersPerSource: 2,
        targetUpgraders: 1,
        targetBuilders: 2,
        workerBodyProfile: "BALANCED",
        spawnEnergyReserveRatio: 0.5,
      };
    case "BALANCED_FLOW":
    default:
      return basePolicy;
  }
}
