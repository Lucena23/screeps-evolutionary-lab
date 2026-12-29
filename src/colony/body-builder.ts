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
 * Defender local: Paladino Ranged + Heal (dispara e cura no mesmo tick, imune a kiting em pântano),
 * com fallback escalonado para orçamentos menores.
 */
export function buildDefenderBody(energyBudget: number): BodyPartConstant[] {
  if (energyBudget >= 1400) {
    return [
      RANGED_ATTACK,
      RANGED_ATTACK,
      RANGED_ATTACK,
      RANGED_ATTACK,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      HEAL,
      HEAL,
    ];
  }
  if (energyBudget >= 700) {
    return [RANGED_ATTACK, RANGED_ATTACK, MOVE, MOVE, MOVE, HEAL];
  }
  if (energyBudget >= 400) {
    return [RANGED_ATTACK, RANGED_ATTACK, MOVE, MOVE];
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
 * Claimer de conquista (GCL 2+): 1 CLAIM + 2 MOVE (700 energia) para cruzar pântanos rápido.
 */
export function buildClaimerBody(energyBudget: number): BodyPartConstant[] {
  if (energyBudget >= 700) {
    return [CLAIM, MOVE, MOVE];
  }
  return [CLAIM, MOVE]; // 650
}

/**
 * Pioneer (Construtor expedicionário de 2ª colônia): até 6x [WORK, CARRY, MOVE] (1.200 energia).
 */
export function buildPioneerBody(energyBudget: number): BodyPartConstant[] {
  const body: BodyPartConstant[] = [];
  let remaining = Math.min(energyBudget, 1200);
  while (remaining >= 200 && body.length + 3 <= 18) {
    body.push(WORK, CARRY, MOVE);
    remaining -= 200;
  }
  return body.length > 0 ? body : [WORK, CARRY, MOVE];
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
 * Remote Defender (Paladino Ranged + Heal): 4 RANGED_ATTACK + 6 MOVE + 2 HEAL (1.400 energia).
 * Move 1:1 sem atolar em pântanos, dispara a 3 tiles e cura simultaneamente no mesmo tick.
 */
export function buildRemoteDefenderBody(
  energyBudget: number,
): BodyPartConstant[] {
  if (energyBudget >= 1400) {
    return [
      RANGED_ATTACK,
      RANGED_ATTACK,
      RANGED_ATTACK,
      RANGED_ATTACK,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      MOVE,
      HEAL,
      HEAL,
    ];
  }
  if (energyBudget >= 700) {
    return [RANGED_ATTACK, RANGED_ATTACK, MOVE, MOVE, MOVE, HEAL];
  }
  if (energyBudget >= 500) {
    return [RANGED_ATTACK, MOVE, MOVE, HEAL];
  }
  return [RANGED_ATTACK, MOVE, MOVE]; // 250 fallback
}

export function getEmergencyBodyCost(): number {
  return EMERGENCY_COST;
}


/**
 * Corpo dedicado para extração de minerais (RCL 6+):
 * Prioriza WORK (extrai a cada 6 ticks), CARRY suficiente para levar ao Terminal e MOVE para estrada/planície.
 */
export function buildMineralMinerBody(energyAvailable: number): BodyPartConstant[] {
  if (energyAvailable >= 1200) {
    return [
      WORK, WORK, WORK, WORK, WORK, WORK, WORK, WORK,
      CARRY, CARRY,
      MOVE, MOVE, MOVE, MOVE, MOVE,
    ];
  }
  if (energyAvailable >= 900) {
    return [
      WORK, WORK, WORK, WORK, WORK, WORK,
      CARRY, CARRY,
      MOVE, MOVE, MOVE, MOVE,
    ];
  }
  if (energyAvailable >= 600) {
    return [WORK, WORK, WORK, WORK, CARRY, MOVE, MOVE, MOVE];
  }
  return [WORK, WORK, CARRY, MOVE, MOVE];
}
