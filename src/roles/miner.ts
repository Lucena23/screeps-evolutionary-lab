import type { ColonyPolicyConfig } from "../policy/types.js";

/**
 * Static Miner: vai até o Container adjacente à sua Source atribuída,
 * sobe sobre o Container e minera continuamente sem se deslocar.
 */
export function runMinerRole(creep: Creep, policy: ColonyPolicyConfig): void {
  const source = creep.memory.sourceId
    ? Game.getObjectById(creep.memory.sourceId)
    : creep.room.find(FIND_SOURCES)[0];

  if (!source) {
    return;
  }

  const container = source.pos.findInRange<StructureContainer>(
    FIND_STRUCTURES,
    1,
    {
      filter: (s) => s.structureType === STRUCTURE_CONTAINER,
    },
  )[0];

  if (container && !creep.pos.isEqualTo(container.pos)) {
    creep.moveTo(container.pos, { reusePath: policy.reusePathTicks });
    return;
  }

  const res = creep.harvest(source);
  if (res === ERR_NOT_IN_RANGE) {
    creep.moveTo(source, { reusePath: policy.reusePathTicks });
  }
}
