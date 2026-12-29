import type { ColonyPolicyConfig } from "../policy/types.js";
import { updateWorkingState } from "./shared.js";

/**
 * Hauler (Logística pura): coleta energia caída no chão ou nos Containers das Sources
 * e distribui na fila de prioridade: Spawn/Extensions -> Tower -> Storage -> Upgraders/Builders.
 */
export function runHaulerRole(creep: Creep, policy: ColonyPolicyConfig): void {
  const delivering = updateWorkingState(creep);
  const reusePath = policy.reusePathTicks;
  const hasHostiles = creep.room.find(FIND_HOSTILE_CREEPS).length > 0;

  if (!delivering) {
    // Modo Combate: saca direto do Storage (ao lado das Torres) para recarregar munição imediatamente
    const storage = creep.room.storage;
    if (
      hasHostiles &&
      storage &&
      storage.store.getUsedCapacity(RESOURCE_ENERGY) >= 50
    ) {
      const needyTower = creep.room.find<StructureTower>(FIND_MY_STRUCTURES, {
        filter: (s) =>
          s.structureType === STRUCTURE_TOWER &&
          s.store.getUsedCapacity(RESOURCE_ENERGY) <
            s.store.getCapacity(RESOURCE_ENERGY) * 0.9,
      })[0];
      if (needyTower) {
        if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
          creep.moveTo(storage, { reusePath: 2 });
        }
        return;
      }
    }

    const dropped = creep.pos.findClosestByPath(FIND_DROPPED_RESOURCES, {
      filter: (r) => r.resourceType === RESOURCE_ENERGY && r.amount >= 50,
    });
    if (dropped) {
      if (creep.pickup(dropped) === ERR_NOT_IN_RANGE) {
        creep.moveTo(dropped, { reusePath });
      }
      return;
    }

    const containers = creep.room.find<StructureContainer>(FIND_STRUCTURES, {
      filter: (s) =>
        s.structureType === STRUCTURE_CONTAINER &&
        s.store.getUsedCapacity(RESOURCE_ENERGY) >= 100,
    });

    if (containers.length > 0) {
      containers.sort(
        (a, b) =>
          b.store.getUsedCapacity(RESOURCE_ENERGY) -
          a.store.getUsedCapacity(RESOURCE_ENERGY),
      );
      if (creep.withdraw(containers[0], RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
        creep.moveTo(containers[0], { reusePath });
      }
      return;
    }

    // Pulmão bidirecional (RCL 4+): saca do Storage quando Spawn, Extensions, Tower ou Storage Link precisam
    if (storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) >= 100) {
      const storageLink =
        storage.store.getUsedCapacity(RESOURCE_ENERGY) >= 1000
          ? storage.pos.findInRange<StructureLink>(FIND_MY_STRUCTURES, 2, {
              filter: (s) =>
                s.structureType === STRUCTURE_LINK &&
                s.store.getFreeCapacity(RESOURCE_ENERGY) >= 200,
            })[0]
          : undefined;

      const needsCriticalRefill =
        creep.room.energyAvailable < creep.room.energyCapacityAvailable ||
        Boolean(storageLink) ||
        creep.room.find(FIND_MY_STRUCTURES, {
          filter: (s) =>
            s.structureType === STRUCTURE_TOWER &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) <
              s.store.getCapacity(RESOURCE_ENERGY) * 0.8,
        }).length > 0;

      if (needsCriticalRefill) {
        if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
          creep.moveTo(storage, { reusePath });
        }
      }
    }
    return;
  }

  // Prioridade 0 (Combate ou Torre crítica < 400 E): Torres ANTES de Extensions/Storage
  const urgentTower = creep.pos.findClosestByPath<StructureTower>(
    FIND_MY_STRUCTURES,
    {
      filter: (s) =>
        s.structureType === STRUCTURE_TOWER &&
        (hasHostiles
          ? s.store.getUsedCapacity(RESOURCE_ENERGY) <
            s.store.getCapacity(RESOURCE_ENERGY) * 0.9
          : s.store.getUsedCapacity(RESOURCE_ENERGY) < 400),
    },
  );

  if (urgentTower) {
    if (creep.transfer(urgentTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(urgentTower, { reusePath: hasHostiles ? 2 : reusePath });
    }
    return;
  }

  // Prioridade 1: Spawn e Extensions
  const spawnOrExt = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
    filter: (s) =>
      (s.structureType === STRUCTURE_SPAWN ||
        s.structureType === STRUCTURE_EXTENSION) &&
      s.store.getFreeCapacity(RESOURCE_ENERGY) > 0,
  });

  if (spawnOrExt) {
    if (creep.transfer(spawnOrExt, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(spawnOrExt, { reusePath });
    }
    return;
  }

  // Prioridade 2: Tower abaixo de 80%
  const tower = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
    filter: (s) =>
      s.structureType === STRUCTURE_TOWER &&
      s.store.getUsedCapacity(RESOURCE_ENERGY) <
        s.store.getCapacity(RESOURCE_ENERGY) * 0.8,
  });

  if (tower) {
    if (creep.transfer(tower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(tower, { reusePath });
    }
    return;
  }

  // Prioridade 2.5 (RCL 5+): abastecer o Storage Link para teletransportar ao Controller
  const storage = creep.room.storage;
  if (storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) >= 1000) {
    const storageLink = storage.pos.findInRange<StructureLink>(
      FIND_MY_STRUCTURES,
      2,
      {
        filter: (s) =>
          s.structureType === STRUCTURE_LINK &&
          s.store.getFreeCapacity(RESOURCE_ENERGY) >= 100,
      },
    )[0];
    if (storageLink) {
      if (creep.transfer(storageLink, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
        creep.moveTo(storageLink, { reusePath });
      }
      return;
    }
  }

  // Prioridade 2.8 (RCL 6+): manter 5.000 de energia no Terminal para pagar frete de vendas no mercado
  const terminal = creep.room.terminal;
  if (
    terminal &&
    terminal.my &&
    terminal.store.getUsedCapacity(RESOURCE_ENERGY) < 5000 &&
    terminal.store.getFreeCapacity(RESOURCE_ENERGY) > 0
  ) {
    if (creep.transfer(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(terminal, { reusePath });
    }
    return;
  }

  // Prioridade 3: Storage (RCL 4+)
  if (storage && storage.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
    if (creep.transfer(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(storage, { reusePath });
    }
    return;
  }

  // Prioridade 4: entregar direto a um Upgrader ou Builder com espaço livre
  const needyWorker = creep.pos.findClosestByPath(FIND_MY_CREEPS, {
    filter: (c) =>
      (c.memory.role === "upgrader" || c.memory.role === "builder") &&
      c.store.getFreeCapacity(RESOURCE_ENERGY) >= 30,
  });
  if (needyWorker) {
    if (creep.transfer(needyWorker, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(needyWorker, { reusePath });
    }
  }
}
