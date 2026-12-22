import type { WorkerBodyProfile } from "../policy/types.js";

const EMERGENCY_BODY: BodyPartConstant[] = [WORK, CARRY, MOVE];
const EMERGENCY_COST = 200;
const MAX_BODY_PARTS = 24;

export function calculateBodyCost(body: readonly BodyPartConstant[]): number {
  let total = 0;
  for (const part of body) {
    total += BODYPART_COST[part];
  }
  return total;
}

function getProfileUnit(profile: WorkerBodyProfile): BodyPartConstant[] {
  switch (profile) {
    case "WORK_HEAVY":
      return [WORK, WORK, CARRY, MOVE]; // 300
    case "CARRY_HEAVY":
      return [WORK, CARRY, CARRY, MOVE, MOVE]; // 300
    case "BALANCED":
    default:
      return [WORK, CARRY, MOVE]; // 200
  }
}

export function buildWorkerBody(
  energyBudget: number,
  profile: WorkerBodyProfile,
  isEmergency: boolean,
): BodyPartConstant[] {
  if (isEmergency || energyBudget < 300) {
    return [...EMERGENCY_BODY];
  }

  const unit = getProfileUnit(profile);
  const unitCost = calculateBodyCost(unit);
  const body: BodyPartConstant[] = [];
  let remaining = energyBudget;

  while (remaining >= unitCost && body.length + unit.length <= MAX_BODY_PARTS) {
    body.push(...unit);
    remaining -= unitCost;
  }

  while (remaining >= 100 && body.length + 2 <= MAX_BODY_PARTS) {
    body.push(CARRY, MOVE);
    remaining -= 100;
  }

  if (body.length === 0) {
    return [...EMERGENCY_BODY];
  }

  return body;
}

/**
 * Static Miner: até 5 WORK (10 energia/tick = taxa exata de regeneração de 1 Source) + 1 MOVE (550 energia).
 */
export function buildMinerBody(energyBudget: number): BodyPartConstant[] {
  if (energyBudget >= 550) {
    return [WORK, WORK, WORK, WORK, WORK, MOVE];
  }
  if (energyBudget >= 450) {
    return [WORK, WORK, WORK, WORK, MOVE];
  }
  return [WORK, WORK, CARRY, MOVE]; // 300 fallback
}

/**
 * Hauler puro: proporção 1:1 CARRY/MOVE (zero WORK), escalando até 12 partes no MVP.
 */
export function buildHaulerBody(energyBudget: number): BodyPartConstant[] {
  const body: BodyPartConstant[] = [];
  let remaining = energyBudget;

  while (remaining >= 100 && body.length + 2 <= 12) {
    body.push(CARRY, MOVE);
    remaining -= 100;
  }

  return body.length > 0 ? body : [CARRY, MOVE];
}

/**
 * Defender de combate corpo-a-corpo (TOUGH na frente para absorver dano, depois ATTACK e MOVE).
 */
export function buildDefenderBody(energyBudget: number): BodyPartConstant[] {
  if (energyBudget >= 540) {
    return [TOUGH, TOUGH, ATTACK, ATTACK, ATTACK, MOVE, MOVE, MOVE, MOVE, MOVE];
  }
  if (energyBudget >= 390) {
    return [TOUGH, ATTACK, ATTACK, MOVE, MOVE, MOVE];
  }
  if (energyBudget >= 260) {
    return [ATTACK, ATTACK, MOVE, MOVE];
  }
  return [TOUGH, ATTACK, MOVE, MOVE]; // 190
}

/**
 * Reserver de expansão: com 1.300 energia usa 2x CLAIM + 2x MOVE para acumular reserva
 * (+1 tick líquido por tick até o teto de 5.000 ticks).
 */
export function buildReserverBody(energyBudget: number): BodyPartConstant[] {
  if (energyBudget >= 1300) {
    return [CLAIM, CLAIM, MOVE, MOVE];
  }
  return [CLAIM, MOVE]; // 650 fallback
}

/**
 * Remote Miner: 5 WORK (satura 100% da source), 1 CARRY (repara/constroi container) e 3 MOVE.
 */
export function buildRemoteMinerBody(energyBudget: number): BodyPartConstant[] {
  if (energyBudget >= 700) {
    return [WORK, WORK, WORK, WORK, WORK, CARRY, MOVE, MOVE, MOVE];
  }
  return [WORK, WORK, WORK, CARRY, MOVE, MOVE]; // 450 fallback
}

/**
 * Remote Hauler: alta capacidade de carga 1:1 CARRY/MOVE (até 16 partes = 400 energia/viagem).
 */
export function buildRemoteHaulerBody(energyBudget: number): BodyPartConstant[] {
  const body: BodyPartConstant[] = [];
  let remaining = Math.min(energyBudget, 800);
  while (remaining >= 100 && body.length + 2 <= 16) {
    body.push(CARRY, MOVE);
    remaining -= 100;
  }
  return body.length > 0 ? body : [CARRY, MOVE];
}

/**
 * Remote Defender: 2 TOUGH + 4 ATTACK + 7 MOVE + 1 HEAL (940 energia) — move 1:1,
 * abate NPC Invaders rapidamente e se cura sozinho entre ataques.
 */
export function buildRemoteDefenderBody(
  energyBudget: number,
): BodyPartConstant[] {
  if (energyBudget >= 940) {
    return [
      TOUGH,
      TOUGH,
      ATTACK,
      ATTACK,
      ATTACK,
      ATTACK,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      HEAL,
    ];
  }
  if (energyBudget >= 620) {
    return [TOUGH, ATTACK, ATTACK, MOVE, MOVE, MOVE, MOVE, HEAL];
  }
  return [TOUGH, ATTACK, ATTACK, MOVE, MOVE, MOVE]; // 320 fallback
}

export function getEmergencyBodyCost(): number {
  return EMERGENCY_COST;
}
