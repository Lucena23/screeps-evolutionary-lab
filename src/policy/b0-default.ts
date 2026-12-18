import type { ColonyPolicyConfig } from "./types.js";

/**
 * Política inicial B0 derivada do estudo de condutas Screeps (v1).
 * Todos os parâmetros aqui são os "genes" iniciais que B1/L1 e o motor evolutivo
 * poderão ajustar dentro das faixas seguras documentadas em ESTUDO_CONDUTAS_SCREEPS_V1.md.
 */
export const B0_DEFAULT_POLICY: ColonyPolicyConfig = {
  name: "b0-survival-baseline",
  version: "0.1.0",
  kind: "B0_BASELINE",
  targetHarvestersPerSource: 2,
  targetUpgraders: 2,
  targetBuilders: 1,
  workerBodyProfile: "BALANCED",
  spawnEnergyReserveRatio: 0.5,
  repairThresholdRatio: 0.75,
  reusePathTicks: 5,
  snapshotIntervalTicks: 20,
  controllerEmergencyTicks: 3000,
  lowBucketThreshold: 2000,
};
