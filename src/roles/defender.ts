import type { ColonyPolicyConfig } from "../policy/types.js";

export function runDefenderRole(
  creep: Creep,
  priorityTarget: Creep | null,
  policy: ColonyPolicyConfig,
): void {
  if (priorityTarget) {
    const res = creep.attack(priorityTarget);
    if (res === ERR_NOT_IN_RANGE) {
      creep.moveTo(priorityTarget, { reusePath: 2 });
    }
    return;
  }

  // Sem hostis: patrulha próximo ao Spawn sem bloquear saída
  const spawn = creep.room.find(FIND_MY_SPAWNS)[0];
  if (spawn && creep.pos.getRangeTo(spawn.pos) > 4) {
    creep.moveTo(spawn, { reusePath: policy.reusePathTicks });
  }
}
