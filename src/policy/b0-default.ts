import type { ColonyPolicyConfig } from "./types.js";

/**
 * Política baseline fixa B0 (v0.1.0), derivada do estudo de condutas Screeps.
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

/**
 * Política adaptativa L1 (v0.2.0): herda os limites de sobrevivência de B0
 * e combina Utility AI (B1) com estimativa incremental de recompensa (L1).
 */
export const L1_ADAPTIVE_POLICY: ColonyPolicyConfig = {
  ...B0_DEFAULT_POLICY,
  name: "l1-contextual-adaptive",
  version: "0.2.0",
  kind: "L1_ADAPTIVE",
  parentName: B0_DEFAULT_POLICY.name,
  parentVersion: B0_DEFAULT_POLICY.version,
};
