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

/**
 * Escala o corpo dinamicamente conforme o orçamento energético da sala.
 * Em emergência (ou energia < 300), retorna imediatamente o corpo mínimo de sobrevivência (200).
 */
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

  // Aproveita sobra energética de 100+ para adicionar [CARRY, MOVE] se couber
  while (remaining >= 100 && body.length + 2 <= MAX_BODY_PARTS) {
    body.push(CARRY, MOVE);
    remaining -= 100;
  }

  if (body.length === 0) {
    return [...EMERGENCY_BODY];
  }

  return body;
}

export function getEmergencyBodyCost(): number {
  return EMERGENCY_COST;
}
