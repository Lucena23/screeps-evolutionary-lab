import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
  CreepRole,
  StrategicActionKey,
} from "../policy/types.js";
import { recordTelemetryEvent } from "../colony/telemetry-writer.js";
import { classifyColonyContext } from "./context.js";
import {
  applyStrategicAction,
  makeEstimateKey,
  selectStrategicAction,
} from "./utility-b1.js";

const DECISION_HORIZON_TICKS = 100;
const LEARNING_RATE_ALPHA = 0.25;

export interface CognitiveCycleOutput {
  readonly effectivePolicy: ColonyPolicyConfig;
  readonly activeAction: StrategicActionKey;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Executa o ciclo cognitivo B1 (Utility AI) + L1 (Aprendizado Incremental Contextual):
 * 1. Avalia recompensa atrasada de decisões pendentes após 100 ticks.
 * 2. Atualiza Q(contexto, ação) em Memory.aksurim.estimates.
 * 3. Escolhe a próxima ação estratégica fora de modo emergência.
 */
export function runCognitiveCycle(
  room: Room,
  basePolicy: ColonyPolicyConfig,
  state: AksurimMemoryState,
  creepCounts: Record<CreepRole, number>,
  constructionSitesCount: number,
  emergencyMode: boolean,
): CognitiveCycleOutput {
  const controllerProgress = room.controller?.progress ?? 0;

  if (state.pendingDecision && emergencyMode) {
    state.pendingDecision.hadEmergency = true;
  }

  // 1. Avaliar experiência pendente ao completar o horizonte de 100 ticks
  if (
    state.pendingDecision &&
    state.pendingDecision.room === room.name &&
    Game.time >= state.pendingDecision.evaluateAtTick
  ) {
    const pending = state.pendingDecision;
    const deltaProgress = Math.max(
      0,
      controllerProgress - pending.baselineControllerProgress,
    );
    const deltaEnergy = room.energyAvailable - pending.baselineEnergyAvailable;
    const capacity = Math.max(1, room.energyCapacityAvailable);

    // Recompensa normalizada em [-1, +1]: premia progresso real do controller + saúde energética, penaliza emergência
    const progressScore = clamp(deltaProgress / 250, 0, 1);
    const energyScore = clamp(deltaEnergy / capacity, -0.5, 0.5);
    const emergencyPenalty = pending.hadEmergency ? 0.6 : 0;
    const reward =
      Math.round(
        clamp(progressScore * 0.75 + energyScore * 0.35 - emergencyPenalty, -1, 1) *
          1000,
      ) / 1000;

    const estKey = makeEstimateKey(pending.contextKey, pending.actionKey);
    const current = state.estimates[estKey] ?? {
      samples: 0,
      meanValue: 0,
      lastUpdatedTick: Game.time,
    };

    const nextMean =
      current.samples === 0
        ? reward
        : current.meanValue + LEARNING_RATE_ALPHA * (reward - current.meanValue);

    const updated = {
      samples: current.samples + 1,
      meanValue: Math.round(nextMean * 1000) / 1000,
      lastUpdatedTick: Game.time,
    };
    state.estimates[estKey] = updated;

    recordTelemetryEvent(state, room.name, "EXPERIENCE_EVALUATED", {
      externalDecisionId: pending.externalDecisionId,
      contextKey: pending.contextKey,
      actionKey: pending.actionKey,
      reward,
      samples: updated.samples,
      meanValue: updated.meanValue,
      deltaControllerProgress: deltaProgress,
      deltaEnergy,
      hadEmergency: pending.hadEmergency,
      status: "EVALUATED",
    });

    state.pendingDecision = null;
  }

  // 2. Em modo emergência, suspende exploração e força recuperação estável
  if (emergencyMode) {
    state.activeAction = "STABILIZE_ECONOMY";
    return {
      effectivePolicy: applyStrategicAction(basePolicy, "STABILIZE_ECONOMY"),
      activeAction: "STABILIZE_ECONOMY",
    };
  }

  // 3. Se não houver decisão pendente, seleciona nova estratégia via B1 + L1
  if (!state.pendingDecision) {
    const context = classifyColonyContext(
      room,
      creepCounts,
      constructionSitesCount,
      emergencyMode,
    );
    state.decisionCounter += 1;

    const selection = selectStrategicAction(
      context,
      state.estimates,
      state.decisionCounter,
    );

    const externalDecisionId = `${room.name}_${state.streamEpoch}_${state.decisionCounter}`;
    state.activeAction = selection.chosenAction;
    state.pendingDecision = {
      externalDecisionId,
      tick: Game.time,
      evaluateAtTick: Game.time + DECISION_HORIZON_TICKS,
      room: room.name,
      contextKey: context.contextKey,
      actionKey: selection.chosenAction,
      baselineControllerProgress: controllerProgress,
      baselineEnergyAvailable: room.energyAvailable,
      baselineCreepCount: context.creepCount,
      hadEmergency: false,
    };

    recordTelemetryEvent(state, room.name, "DECISION_MADE", {
      externalDecisionId,
      policyName: basePolicy.name,
      policyVersion: basePolicy.version,
      contextKey: context.contextKey,
      context,
      actionKey: selection.chosenAction,
      score: selection.chosenScore,
      reason: selection.reason,
      wasExploratory: selection.wasExploratory,
      alternatives: selection.alternatives,
    });
  }

  return {
    effectivePolicy: applyStrategicAction(basePolicy, state.activeAction),
    activeAction: state.activeAction,
  };
}
