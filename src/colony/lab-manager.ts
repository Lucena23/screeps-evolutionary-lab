/**
 * Gerenciador de Laboratórios & Decisão Contextual de Química (Item 3 — v2.1.0):
 * - Opera em salas com >= 3 Labs (foco inicial na fortaleza W4S57 ao atingir RCL 6).
 * - Escolhe autonomamente a reação prioritária conforme o contexto real (combate vs upgrade)
 *   e os insumos disponíveis nos Labs de entrada.
 * - Aplica boost tático sob demanda em creeps militares adjacentes quando há ameaça.
 */

interface ReactionRecipe {
  readonly product: MineralCompoundConstant;
  readonly r1: MineralConstant | MineralCompoundConstant;
  readonly r2: MineralConstant | MineralCompoundConstant;
  readonly targetStock: number;
}

const COMBAT_RECIPES: ReactionRecipe[] = [
  { product: RESOURCE_UTRIUM_HYDRIDE, r1: RESOURCE_UTRIUM, r2: RESOURCE_HYDROGEN, targetStock: 2000 }, // UH (+100% ATTACK)
  { product: RESOURCE_LEMERGIUM_OXIDE, r1: RESOURCE_LEMERGIUM, r2: RESOURCE_OXYGEN, targetStock: 2000 }, // LO (+100% HEAL)
  { product: RESOURCE_KEANIUM_OXIDE, r1: RESOURCE_KEANIUM, r2: RESOURCE_OXYGEN, targetStock: 2000 }, // KO (+100% RANGED)
  { product: RESOURCE_GHODIUM_OXIDE, r1: RESOURCE_GHODIUM, r2: RESOURCE_OXYGEN, targetStock: 1500 }, // GO (-30% dano TOUGH)
];

const ECONOMY_RECIPES: ReactionRecipe[] = [
  { product: RESOURCE_GHODIUM, r1: RESOURCE_UTRIUM, r2: RESOURCE_LEMERGIUM, targetStock: 1500 }, // G (base GH/GO)
  { product: RESOURCE_GHODIUM_HYDRIDE, r1: RESOURCE_GHODIUM, r2: RESOURCE_HYDROGEN, targetStock: 2000 }, // GH (+50% UPGRADE)
  { product: RESOURCE_UTRIUM_HYDRIDE, r1: RESOURCE_UTRIUM, r2: RESOURCE_HYDROGEN, targetStock: 2000 }, // UH (sempre manter reserva)
  { product: RESOURCE_UTRIUM_OXIDE, r1: RESOURCE_UTRIUM, r2: RESOURCE_OXYGEN, targetStock: 1500 }, // UO (+200% HARVEST)
];

export function runLabManager(room: Room, hostilesCount: number): void {
  const labs = room.find(FIND_MY_STRUCTURES, {
    filter: (s): s is StructureLab => s.structureType === STRUCTURE_LAB,
  });

  if (labs.length < 3) {
    return;
  }

  // Identifica os 2 labs de entrada (os mais próximos entre si) e o(s) lab(s) de saída
  const lab1 = labs[0];
  const lab2 = labs[1];
  const outputLabs = labs.slice(2);

  // 1. Boost tático sob demanda quando houver hostis na sala
  if (hostilesCount > 0) {
    for (let i = 0; i < outputLabs.length; i += 1) {
      const outLab = outputLabs[i];
      if (
        !outLab.mineralType ||
        outLab.store.getUsedCapacity(outLab.mineralType) < 30 ||
        outLab.store.getUsedCapacity(RESOURCE_ENERGY) < 20
      ) {
        continue;
      }
      const nearbyDefenders = outLab.pos.findInRange(FIND_MY_CREEPS, 1, {
        filter: (c) =>
          (c.memory.role === "defender" || c.memory.role === "remoteDefender") &&
          c.body.some((p) => !p.boost),
      });
      if (nearbyDefenders.length > 0) {
        outLab.boostCreep(nearbyDefenders[0]);
      }
    }
  }

  // 2. Execução da reação química contextual (a cada 5 ticks para economizar CPU)
  if (Game.time % 5 !== 0) {
    return;
  }

  const m1 = lab1.mineralType;
  const m2 = lab2.mineralType;
  if (!m1 || !m2) {
    return;
  }
  if (
    lab1.store.getUsedCapacity(m1) < LAB_REACTION_AMOUNT ||
    lab2.store.getUsedCapacity(m2) < LAB_REACTION_AMOUNT
  ) {
    return;
  }

  // Verifica se a combinação nos labs de entrada corresponde a uma receita válida
  const priorityList = hostilesCount > 0 ? COMBAT_RECIPES : ECONOMY_RECIPES;
  const matchingRecipe = priorityList.find(
    (r) => (r.r1 === m1 && r.r2 === m2) || (r.r1 === m2 && r.r2 === m1),
  );
  if (!matchingRecipe) {
    return;
  }

  for (let i = 0; i < outputLabs.length; i += 1) {
    const outLab = outputLabs[i];
    if (outLab.cooldown > 0) {
      continue;
    }
    if (outLab.store.getFreeCapacity(matchingRecipe.product) < LAB_REACTION_AMOUNT) {
      continue;
    }
    outLab.runReaction(lab1, lab2);
  }
}
