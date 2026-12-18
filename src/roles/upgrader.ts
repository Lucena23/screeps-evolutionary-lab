import type { ColonyPolicyConfig } from "../policy/types.js";
import {
  acquireEnergy,
  updateWorkingState,
  upgradeRoomController,
} from "./shared.js";

export function runUpgraderRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
): void {
  const working = updateWorkingState(creep);
  const reusePath = policy.reusePathTicks;

  if (!working) {
    acquireEnergy(creep, reusePath);
    return;
  }

  upgradeRoomController(creep, reusePath);
}
