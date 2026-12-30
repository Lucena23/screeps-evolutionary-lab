import type { AksurimMemoryState } from "../policy/types.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

const PLANNER_INTERVAL_TICKS = 50;
const MAX_PENDING_SITES = 4;

function isBuildableTile(
  room: Room,
  terrain: RoomTerrain,
  x: number,
  y: number,
): boolean {
  if (x < 4 || x > 45 || y < 4 || y > 45) {
    return false;
  }
  if (terrain.get(x, y) === TERRAIN_MASK_WALL) {
    return false;
  }
  const structures = room.lookForAt(LOOK_STRUCTURES, x, y);
  if (structures.length > 0) {
    return false;
  }
  const sites = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);
  if (sites.length > 0) {
    return false;
  }
  return true;
}

/**
 * Calcula a distância real de caminhada (contornando rochas) entre a origem e um tile candidato.
 * Retorna null se o tile for inacessível ou exigir desvio excessivo por trás de parede natural.
 */
function getRealWalkingDistance(
  room: Room,
  origin: RoomPosition,
  x: number,
  y: number,
  maxAllowedSteps: number,
): number | null {
  const result = PathFinder.search(
    origin,
    { pos: new RoomPosition(x, y, room.name), range: 1 },
    { maxRooms: 1, maxOps: 400 },
  );
  if (result.incomplete || result.path.length > maxAllowedSteps) {
    return null;
  }
  return result.path.length;
}

function countAdjacentWalls(terrain: RoomTerrain, x: number, y: number): number {
  let walls = 0;
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      if (dx === 0 && dy === 0) continue;
      if (terrain.get(x + dx, y + dy) === TERRAIN_MASK_WALL) {
        walls += 1;
      }
    }
  }
  return walls;
}

/**
 * Encontra um tile livre em padrão xadrez ao redor do Spawn usando distância REAL
 * de caminhada (PathFinder), impedindo construções isoladas atrás de rochas naturais.
 */
function findCheckerboardSpot(
  room: Room,
  terrain: RoomTerrain,
  origin: RoomPosition,
  minRadius: number,
  maxRadius: number,
): { x: number; y: number } | null {
  for (let radius = minRadius; radius <= maxRadius; radius += 1) {
    let best: { x: number; y: number; score: number } | null = null;
    // Tolera no máximo +2 passos além do raio geométrico (bloqueia tiles atrás de paredões)
    const maxAllowedSteps = radius + 2;

    for (let dx = -radius; dx <= radius; dx += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) {
          continue;
        }
        // Padrão xadrez: deixa sempre tiles diagonais/ortogonais abertos para circulação
        if ((dx + dy) % 2 !== 0) {
          continue;
        }
        const x = origin.x + dx;
        const y = origin.y + dy;
        if (!isBuildableTile(room, terrain, x, y)) {
          continue;
        }
        const walkDist = getRealWalkingDistance(
          room,
          origin,
          x,
          y,
          maxAllowedSteps,
        );
        if (walkDist === null) {
          continue;
        }
        // Prefere caminho real mais curto e área aberta (menos paredes encostadas)
        const walls = countAdjacentWalls(terrain, x, y);
        const score = walkDist * 10 + walls * 2;
        if (!best || score < best.score) {
          best = { x, y, score };
        }
      }
    }

    if (best) {
      return { x: best.x, y: best.y };
    }
  }
  return null;
}

function planSourceContainers(
  room: Room,
  terrain: RoomTerrain,
  spawnPos: RoomPosition,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const sources = room.find(FIND_SOURCES);
  for (const source of sources) {
    const existing = source.pos.findInRange(FIND_STRUCTURES, 1, {
      filter: (s) => s.structureType === STRUCTURE_CONTAINER,
    });
    const pending = source.pos.findInRange(FIND_CONSTRUCTION_SITES, 1, {
      filter: (s) => s.structureType === STRUCTURE_CONTAINER,
    });

    if (existing.length > 0 || pending.length > 0) {
      continue;
    }

    let bestSpot: { x: number; y: number; dist: number } | null = null;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        if (dx === 0 && dy === 0) continue;
        const x = source.pos.x + dx;
        const y = source.pos.y + dy;
        if (!isBuildableTile(room, terrain, x, y)) continue;
        const dist = spawnPos.getRangeTo(x, y);
        if (!bestSpot || dist < bestSpot.dist) {
          bestSpot = { x, y, dist };
        }
      }
    }

    if (bestSpot) {
      const res = room.createConstructionSite(
        bestSpot.x,
        bestSpot.y,
        STRUCTURE_CONTAINER,
      );
      if (res === OK) {
        recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
          structureType: STRUCTURE_CONTAINER,
          x: bestSpot.x,
          y: bestSpot.y,
          rcl,
        });
        return true;
      }
    }
  }
  return false;
}

/**
 * Auto-planner leve (roda a cada 50 ticks) para evoluir a infraestrutura da sala:
 * 1. Extensions em padrão xadrez ao redor do Spawn (RCL 2+: 5 -> 10 -> 20).
 * 2. Containers adjacentes às Sources (RCL 2+, base para Static Mining).
 * 3. Primeira Tower defensiva próxima ao Spawn assim que atingir RCL 3.
 */
export function runRoomPlanner(
  room: Room,
  state: AksurimMemoryState,
  pendingSitesCount: number,
): void {
  const controller = room.controller;
  if (!controller || !controller.my || controller.level < 2) {
    return;
  }

  if (Game.time % PLANNER_INTERVAL_TICKS !== 0) {
    return;
  }

  if (pendingSitesCount >= MAX_PENDING_SITES) {
    return;
  }

  const spawn = room.find(FIND_MY_SPAWNS)[0];
  if (!spawn) {
    return;
  }

  const rcl = controller.level;
  const terrain = room.getTerrain();

  // Prioridade 1 (RCL 3+): garantir Towers defensivas (1 no RCL 3-4, 2 no RCL 5+)
  if (rcl >= 3) {
    const targetTowers = Math.min(
      CONTROLLER_STRUCTURES[STRUCTURE_TOWER][rcl] ?? 0,
      2,
    );
    const towersCount =
      room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER,
      }).length +
      room.find(FIND_MY_CONSTRUCTION_SITES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER,
      }).length;

    if (towersCount < targetTowers) {
      const spot = findCheckerboardSpot(room, terrain, spawn.pos, 2, 5);
      if (spot) {
        const res = room.createConstructionSite(spot.x, spot.y, STRUCTURE_TOWER);
        if (res === OK) {
          recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
            structureType: STRUCTURE_TOWER,
            x: spot.x,
            y: spot.y,
            rcl,
          });
          return;
        }
      }
    }
  }

  // Prioridade 1.5 (RCL 4+): garantir o Storage (pulmão de 1M energia) próximo ao Spawn
  if (rcl >= 4 && !room.storage) {
    const pendingStorage = room.find(FIND_MY_CONSTRUCTION_SITES, {
      filter: (s) => s.structureType === STRUCTURE_STORAGE,
    }).length;

    if (pendingStorage === 0) {
      const spot = findCheckerboardSpot(room, terrain, spawn.pos, 2, 5);
      if (spot) {
        const res = room.createConstructionSite(spot.x, spot.y, STRUCTURE_STORAGE);
        if (res === OK) {
          recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
            structureType: STRUCTURE_STORAGE,
            x: spot.x,
            y: spot.y,
            rcl,
          });
          return;
        }
      }
    }
  }

  // Prioridade 1.8 (RCL 5+): par de Links (Storage Link -> Controller Link)
  if (rcl >= 5 && room.storage && planRcl5Links(room, terrain, state, rcl)) {
    return;
  }

  // Prioridade 1.9 (RCL 6+): Terminal próximo ao Storage/Spawn (logística inter-salas e mercado)
  if (rcl >= 6 && !room.terminal && planRcl6Terminal(room, terrain, spawn, state, rcl)) {
    return;
  }

  // Prioridade 2 (RCL 2+): Extensions até o limite do RCL (máx. 40 até RCL 6 = 2.300 energia)
  const rclLimit = CONTROLLER_STRUCTURES[STRUCTURE_EXTENSION][rcl] ?? 0;
  const targetExtensions = Math.min(rclLimit, 40);
  const existingExtensions =
    room.find(FIND_MY_STRUCTURES, {
      filter: (s) => s.structureType === STRUCTURE_EXTENSION,
    }).length +
    room.find(FIND_MY_CONSTRUCTION_SITES, {
      filter: (s) => s.structureType === STRUCTURE_EXTENSION,
    }).length;

  if (existingExtensions < targetExtensions) {
    const spot = findCheckerboardSpot(room, terrain, spawn.pos, 2, 7);
    if (spot) {
      const res = room.createConstructionSite(
        spot.x,
        spot.y,
        STRUCTURE_EXTENSION,
      );
      if (res === OK) {
        recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
          structureType: STRUCTURE_EXTENSION,
          x: spot.x,
          y: spot.y,
          rcl,
        });
        return;
      }
    }
  }

  // Prioridade 2.5 (RCL 6+): Extractor sobre o depósito mineral da sala (ex.: Utrium/Hidrogênio/Keanium)
  if (rcl >= 6 && planRcl6Extractor(room, state, rcl)) {
    return;
  }

  // Prioridade 2.6 (RCL 6+ na fortaleza W4S57): 3 Laboratórios em cluster compacto para síntese de boosts
  if (rcl >= 6 && room.name === "W4S57" && planRcl6Labs(room, terrain, spawn, state, rcl)) {
    return;
  }

  // Prioridade 3 (RCL 2+): 1 Container adjacente a cada Source
  if (planSourceContainers(room, terrain, spawn.pos, state, rcl)) {
    return;
  }

  // Prioridade 4 (RCL 3+): Ramparts automáticas protegendo Spawn, Tower e Storage
  if (rcl >= 3 && planCriticalRamparts(room, state, rcl)) {
    return;
  }

  // Prioridade 4.5 (RCL 3+): Ramparts de gargalo guiadas por Flags (ex.: RAMPART1, RAMPART_NORTE)
  if (rcl >= 3 && planFlaggedRamparts(room, state, rcl)) {
    return;
  }

  // Prioridade 5 (RCL 3+): Estradas logísticas graduais (Spawn -> Sources e Spawn -> Controller)
  if (rcl >= 3) {
    planCoreRoads(room, terrain, spawn, state, rcl);
  }
}

function planFlaggedRamparts(
  room: Room,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  for (const flagName in Game.flags) {
    if (flagName.toUpperCase().indexOf("RAMPART") !== 0) {
      continue;
    }
    const flag = Game.flags[flagName];
    if (flag.pos.roomName !== room.name) {
      continue;
    }

    const hasRampart = room
      .lookForAt(LOOK_STRUCTURES, flag.pos.x, flag.pos.y)
      .some((s) => s.structureType === STRUCTURE_RAMPART);
    if (hasRampart) {
      flag.remove();
      continue;
    }

    const hasPending = room
      .lookForAt(LOOK_CONSTRUCTION_SITES, flag.pos.x, flag.pos.y)
      .some((s) => s.structureType === STRUCTURE_RAMPART);
    if (hasPending) {
      continue;
    }

    const res = room.createConstructionSite(
      flag.pos.x,
      flag.pos.y,
      STRUCTURE_RAMPART,
    );
    if (res === OK) {
      recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
        structureType: STRUCTURE_RAMPART,
        source: "flag",
        flagName,
        x: flag.pos.x,
        y: flag.pos.y,
        rcl,
      });
      flag.remove();
      return true;
    }
  }
  return false;
}

function planCoreRoads(
  room: Room,
  terrain: RoomTerrain,
  spawn: StructureSpawn,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const targets: RoomPosition[] = [];
  const sources = room.find(FIND_SOURCES);
  for (const source of sources) {
    targets.push(source.pos);
  }
  if (room.controller) {
    targets.push(room.controller.pos);
  }

  for (const targetPos of targets) {
    const path = room.findPath(spawn.pos, targetPos, {
      ignoreCreeps: true,
      swampCost: 2,
      range: 1,
      costCallback: (rName, costMatrix) => {
        if (rName !== room.name) return;
        // Evita traçar estradas passando por cima dos portões (Flags RAMPART*)
        for (const fName in Game.flags) {
          if (fName.indexOf("RAMPART") !== 0) continue;
          const flag = Game.flags[fName];
          if (flag.pos.roomName === room.name) {
            costMatrix.set(flag.pos.x, flag.pos.y, 255);
          }
        }
      },
    });

    for (const step of path) {
      if (step.x < 2 || step.x > 47 || step.y < 2 || step.y > 47) {
        continue;
      }
      if (terrain.get(step.x, step.y) === TERRAIN_MASK_WALL) {
        continue;
      }
      if (step.x === spawn.pos.x && step.y === spawn.pos.y) {
        continue;
      }

      const structures = room.lookForAt(LOOK_STRUCTURES, step.x, step.y);
      const hasRoadOrBlocking = structures.some(
        (s) =>
          s.structureType === STRUCTURE_ROAD ||
          s.structureType === STRUCTURE_WALL ||
          s.structureType === STRUCTURE_SPAWN ||
          s.structureType === STRUCTURE_EXTENSION ||
          s.structureType === STRUCTURE_TOWER ||
          s.structureType === STRUCTURE_STORAGE ||
          s.structureType === STRUCTURE_TERMINAL ||
          s.structureType === STRUCTURE_LAB,
      );
      if (hasRoadOrBlocking) {
        continue;
      }

      const sites = room.lookForAt(LOOK_CONSTRUCTION_SITES, step.x, step.y);
      if (sites.length > 0) {
        continue;
      }

      const res = room.createConstructionSite(step.x, step.y, STRUCTURE_ROAD);
      if (res === OK) {
        recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
          structureType: STRUCTURE_ROAD,
          x: step.x,
          y: step.y,
          rcl,
        });
        return true;
      }
    }
  }

  return false;
}

function planCriticalRamparts(
  room: Room,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const criticalStructures = room.find(FIND_MY_STRUCTURES, {
    filter: (s) =>
      s.structureType === STRUCTURE_SPAWN ||
      s.structureType === STRUCTURE_TOWER ||
      s.structureType === STRUCTURE_STORAGE ||
      s.structureType === STRUCTURE_TERMINAL,
  });

  // Ordem de proteção: Spawn -> Tower -> Storage -> Terminal
  const priorityOrder: Partial<Record<StructureConstant, number>> = {
    [STRUCTURE_SPAWN]: 1,
    [STRUCTURE_TOWER]: 2,
    [STRUCTURE_STORAGE]: 3,
    [STRUCTURE_TERMINAL]: 4,
  };
  criticalStructures.sort(
    (a, b) =>
      (priorityOrder[a.structureType] ?? 9) -
      (priorityOrder[b.structureType] ?? 9),
  );

  for (const structure of criticalStructures) {
    const hasRampart = room
      .lookForAt(LOOK_STRUCTURES, structure.pos.x, structure.pos.y)
      .some((s) => s.structureType === STRUCTURE_RAMPART);
    if (hasRampart) {
      continue;
    }

    const hasPendingRampart = room
      .lookForAt(LOOK_CONSTRUCTION_SITES, structure.pos.x, structure.pos.y)
      .some((s) => s.structureType === STRUCTURE_RAMPART);
    if (hasPendingRampart) {
      continue;
    }

    const res = room.createConstructionSite(
      structure.pos.x,
      structure.pos.y,
      STRUCTURE_RAMPART,
    );
    if (res === OK) {
      recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
        structureType: STRUCTURE_RAMPART,
        protectedStructure: structure.structureType,
        x: structure.pos.x,
        y: structure.pos.y,
        rcl,
      });
      return true;
    }
  }

  return false;
}

/**
 * Planeja automaticamente o par de Links do RCL 5:
 * 1. Storage Link (distância 1-2 do Storage)
 * 2. Controller Link (distância 2-3 do Controller)
 */
function planRcl5Links(
  room: Room,
  terrain: RoomTerrain,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const storage = room.storage;
  const controller = room.controller;
  if (!storage || !controller) {
    return false;
  }

  const maxLinks = Math.min(CONTROLLER_STRUCTURES[STRUCTURE_LINK][rcl] ?? 0, 2);
  const existingLinks = room.find(FIND_MY_STRUCTURES, {
    filter: (s) => s.structureType === STRUCTURE_LINK,
  });
  const pendingLinks = room.find(FIND_MY_CONSTRUCTION_SITES, {
    filter: (s) => s.structureType === STRUCTURE_LINK,
  });

  if (existingLinks.length + pendingLinks.length >= maxLinks) {
    return false;
  }

  const hasStorageLink =
    existingLinks.some((l) => l.pos.inRangeTo(storage.pos, 2)) ||
    pendingLinks.some((l) => l.pos.inRangeTo(storage.pos, 2));

  if (!hasStorageLink) {
    const spot = findCheckerboardSpot(room, terrain, storage.pos, 1, 2);
    if (spot) {
      const res = room.createConstructionSite(spot.x, spot.y, STRUCTURE_LINK);
      if (res === OK) {
        recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
          structureType: STRUCTURE_LINK,
          role: "storage_link",
          x: spot.x,
          y: spot.y,
          rcl,
        });
        return true;
      }
    }
  }

  const hasControllerLink =
    existingLinks.some((l) => l.pos.inRangeTo(controller.pos, 3)) ||
    pendingLinks.some((l) => l.pos.inRangeTo(controller.pos, 3));

  if (!hasControllerLink) {
    const spot = findCheckerboardSpot(room, terrain, controller.pos, 2, 3);
    if (spot) {
      const res = room.createConstructionSite(spot.x, spot.y, STRUCTURE_LINK);
      if (res === OK) {
        recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
          structureType: STRUCTURE_LINK,
          role: "controller_link",
          x: spot.x,
          y: spot.y,
          rcl,
        });
        return true;
      }
    }
  }

  return false;
}


/**
 * Planeja o Terminal no RCL 6+ próximo ao Storage (ou Spawn), permitindo envio de energia
 * entre salas e operações futuras de mercado.
 */
function planRcl6Terminal(
  room: Room,
  terrain: RoomTerrain,
  spawn: StructureSpawn,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const pendingTerminal = room.find(FIND_MY_CONSTRUCTION_SITES, {
    filter: (s) => s.structureType === STRUCTURE_TERMINAL,
  }).length;
  if (pendingTerminal > 0) {
    return false;
  }

  const anchor = room.storage ? room.storage.pos : spawn.pos;
  const spot = findCheckerboardSpot(room, terrain, anchor, 1, 4);
  if (!spot) {
    return false;
  }

  const res = room.createConstructionSite(spot.x, spot.y, STRUCTURE_TERMINAL);
  if (res === OK) {
    recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
      structureType: STRUCTURE_TERMINAL,
      x: spot.x,
      y: spot.y,
      rcl,
    });
    return true;
  }
  return false;
}

/**
 * Planeja o Extractor no RCL 6+ diretamente sobre o depósito mineral da sala (ex.: Utrium/Hidrogênio/Keanium).
 */
function planRcl6Extractor(
  room: Room,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const minerals = room.find(FIND_MINERALS);
  if (minerals.length === 0) {
    return false;
  }
  const mineral = minerals[0];

  const hasExtractor = room
    .lookForAt(LOOK_STRUCTURES, mineral.pos.x, mineral.pos.y)
    .some((s) => s.structureType === STRUCTURE_EXTRACTOR);
  if (hasExtractor) {
    return false;
  }

  const hasPendingExtractor = room
    .lookForAt(LOOK_CONSTRUCTION_SITES, mineral.pos.x, mineral.pos.y)
    .some((s) => s.structureType === STRUCTURE_EXTRACTOR);
  if (hasPendingExtractor) {
    return false;
  }

  const res = room.createConstructionSite(
    mineral.pos.x,
    mineral.pos.y,
    STRUCTURE_EXTRACTOR,
  );
  if (res === OK) {
    recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
      structureType: STRUCTURE_EXTRACTOR,
      mineralType: mineral.mineralType,
      x: mineral.pos.x,
      y: mineral.pos.y,
      rcl,
    });
    return true;
  }
  return false;
}


/**
 * Planeja até 3 Laboratórios no RCL 6+ em cluster compacto (alcance <= 2 entre si)
 * próximo ao Terminal/Storage da fortaleza W4S57.
 */
function planRcl6Labs(
  room: Room,
  terrain: RoomTerrain,
  spawn: StructureSpawn,
  state: AksurimMemoryState,
  rcl: number,
): boolean {
  const maxLabs = Math.min(CONTROLLER_STRUCTURES[STRUCTURE_LAB][rcl] ?? 0, 3);
  const existingLabs = room.find(FIND_MY_STRUCTURES, {
    filter: (s) => s.structureType === STRUCTURE_LAB,
  });
  const pendingLabs = room.find(FIND_MY_CONSTRUCTION_SITES, {
    filter: (s) => s.structureType === STRUCTURE_LAB,
  });

  if (existingLabs.length + pendingLabs.length >= maxLabs) {
    return false;
  }

  // Se já existe um Lab construído/planejado, planta os demais adjacentes (range <= 2)
  const firstLabPos = existingLabs[0]?.pos ?? pendingLabs[0]?.pos;
  const anchor = firstLabPos ?? room.terminal?.pos ?? room.storage?.pos ?? spawn.pos;
  const spot = findCheckerboardSpot(room, terrain, anchor, 1, firstLabPos ? 2 : 5);
  if (!spot) {
    return false;
  }

  const res = room.createConstructionSite(spot.x, spot.y, STRUCTURE_LAB);
  if (res === OK) {
    recordTelemetryEvent(state, room.name, "CONSTRUCTION_PLANNED", {
      structureType: STRUCTURE_LAB,
      x: spot.x,
      y: spot.y,
      rcl,
    });
    return true;
  }
  return false;
}
