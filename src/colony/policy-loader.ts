import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
  WorkerBodyProfile,
} from "../policy/types.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

const COMMAND_SEGMENT_ID = 2;
const ROLLBACK_EMERGENCY_LIMIT = 2;

interface IncomingCommandEnvelope {
  commandId?: unknown;
  policyVersion?: unknown;
  parameters?: unknown;
}

function clampInt(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampFloat(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.round(Math.max(min, Math.min(max, val)) * 100) / 100;
}

function sanitizeParameters(raw: unknown): Partial<ColonyPolicyConfig> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const safe: Partial<Record<keyof ColonyPolicyConfig, unknown>> = {};

  const harv = clampInt(obj.targetHarvestersPerSource, 1, 3);
  if (harv !== undefined) safe.targetHarvestersPerSource = harv;

  const upg = clampInt(obj.targetUpgraders, 1, 5);
  if (upg !== undefined) safe.targetUpgraders = upg;

  const bld = clampInt(obj.targetBuilders, 0, 3);
  if (bld !== undefined) safe.targetBuilders = bld;

  const res = clampFloat(obj.spawnEnergyReserveRatio, 0.2, 0.8);
  if (res !== undefined) safe.spawnEnergyReserveRatio = res;

  const rep = clampFloat(obj.repairThresholdRatio, 0.4, 0.9);
  if (rep !== undefined) safe.repairThresholdRatio = rep;

  const reuse = clampInt(obj.reusePathTicks, 3, 15);
  if (reuse !== undefined) safe.reusePathTicks = reuse;

  const snap = clampInt(obj.snapshotIntervalTicks, 10, 100);
  if (snap !== undefined) safe.snapshotIntervalTicks = snap;

  if (
    obj.workerBodyProfile === "BALANCED" ||
    obj.workerBodyProfile === "WORK_HEAVY" ||
    obj.workerBodyProfile === "CARRY_HEAVY"
  ) {
    safe.workerBodyProfile = obj.workerBodyProfile as WorkerBodyProfile;
  }

  return safe as Partial<ColonyPolicyConfig>;
}

/**
 * Lê comandos de promoção de política em RawMemory.segments[2], valida faixas seguras,
 * aplica override em Memory.aksurim.policyOverride e executa Auto-Rollback se ocorrerem
 * emergências recorrentes após a promoção.
 */
export function resolveActiveBasePolicy(
  defaultPolicy: ColonyPolicyConfig,
  state: AksurimMemoryState,
  roomName: string,
  isEmergency: boolean,
): ColonyPolicyConfig {
  const rawSegment = RawMemory.segments[COMMAND_SEGMENT_ID];
  if (rawSegment && rawSegment.trim()) {
    try {
      const parsed = JSON.parse(rawSegment) as IncomingCommandEnvelope;
      const commandId =
        typeof parsed.commandId === "string" ? parsed.commandId.trim() : "";
      const policyVersion =
        typeof parsed.policyVersion === "string"
          ? parsed.policyVersion.trim()
          : defaultPolicy.version;

      if (commandId && commandId !== state.lastAppliedCommandId) {
        const safeParams = sanitizeParameters(parsed.parameters);
        state.lastAppliedCommandId = commandId;
        state.policyOverride = {
          commandId,
          policyVersion,
          parameters: safeParams,
          appliedAtTick: Game.time,
          emergenciesObserved: 0,
        };

        recordTelemetryEvent(state, roomName, "POLICY_PROMOTED", {
          commandId,
          policyVersion,
          appliedKeys: Object.keys(safeParams).join(","),
        });
      }
    } catch {
      // Ignora segmento malformado sem afetar a sobrevivência da colônia
    }
  }

  // Auto-Rollback: se uma política promovida sofrer emergências recorrentes, volta ao padrão seguro
  if (state.policyOverride && isEmergency && Game.time % 20 === 0) {
    state.policyOverride.emergenciesObserved += 1;
    if (state.policyOverride.emergenciesObserved >= ROLLBACK_EMERGENCY_LIMIT) {
      const failedVersion = state.policyOverride.policyVersion;
      const failedCmd = state.policyOverride.commandId;
      state.policyOverride = null;
      recordTelemetryEvent(state, roomName, "POLICY_ROLLED_BACK", {
        commandId: failedCmd,
        policyVersion: failedVersion,
        reason: "repeated_emergency_after_promotion",
      });
    }
  }

  if (!state.policyOverride) {
    return defaultPolicy;
  }

  return {
    ...defaultPolicy,
    ...state.policyOverride.parameters,
    version: state.policyOverride.policyVersion,
  };
}
