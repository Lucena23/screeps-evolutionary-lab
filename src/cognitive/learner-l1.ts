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
 * Meta de progresso do Controller em 100 ticks calibrada pelo RCL atual.
 * Evita saturação em 1.0 no RCL 4-8 para que o motor L1 continue diferenciando ações.
 */
function getProgressTargetForRcl(rcl: number): number {
  if (rcl >= 5) return 1800;
  if (rcl === 4) return 1400;
  if (rcl === 3) return 900;
  if (rcl === 2) return 450;
  return 200;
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
  if (!state.pendingDecisionsByRoom) {
    state.pendingDecisionsByRoom = {};
  }
  if (!state.activeActionByRoom) {
    state.activeActionByRoom = {};
  }

  let roomPending = state.pendingDecisionsByRoom[room.name] ?? null;

  if (roomPending && emergencyMode) {
    roomPending.hadEmergency = true;
  }

  // 1. Avaliar experiência pendente desta sala ao completar o horizonte de 100 ticks
  if (roomPending && Game.time >= roomPending.evaluateAtTick) {
    const pending = roomPending;
    const deltaProgress = Math.max(
      0,
      controllerProgress - pending.baselineControllerProgress,
    );
    const deltaEnergy = room.energyAvailable - pending.baselineEnergyAvailable;
    const capacity = Math.max(1, room.energyCapacityAvailable);

    // Recompensa calibrada por RCL em [-1, +1]: evita saturação no RCL 4-8 e pondera obras ativas
    const rcl = room.controller?.level ?? 1;
    const progressTarget = getProgressTargetForRcl(rcl);
    const isBuildingContext = pending.contextKey.indexOf("_BUILDING") !== -1;
    const progressScore = clamp(deltaProgress / progressTarget, 0, 1);
    const energyScore = clamp(deltaEnergy / capacity, -0.5, 0.5);
    const emergencyPenalty = pending.hadEmergency ? 0.6 : 0;
    const rawScore = isBuildingContext
      ? progressScore * 0.5 + (energyScore + 0.5) * 0.5 - emergencyPenalty
      : progressScore * 0.78 + energyScore * 0.32 - emergencyPenalty;
    const reward = Math.round(clamp(rawScore, -1, 1) * 1000) / 1000;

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

    state.pendingDecisionsByRoom[room.name] = null;
    roomPending = null;
  }

  // 2. Em modo emergência, suspende exploração e força recuperação estável
  if (emergencyMode) {
    state.activeActionByRoom[room.name] = "STABILIZE_ECONOMY";
    state.activeAction = "STABILIZE_ECONOMY";
    return {
      effectivePolicy: applyStrategicAction(basePolicy, "STABILIZE_ECONOMY"),
      activeAction: "STABILIZE_ECONOMY",
    };
  }

  // 3. Se não houver decisão pendente nesta sala, seleciona nova estratégia via B1 + L1
  if (!roomPending) {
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
    state.activeActionByRoom[room.name] = selection.chosenAction;
    state.activeAction = selection.chosenAction;
    state.pendingDecisionsByRoom[room.name] = {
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

  const roomAction = state.activeActionByRoom[room.name] ?? state.activeAction;
  return {
    effectivePolicy: applyStrategicAction(basePolicy, roomAction),
    activeAction: roomAction,
  };
}
