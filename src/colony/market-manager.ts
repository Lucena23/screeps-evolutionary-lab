import type { AksurimMemoryState } from "../policy/types.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

const MARKET_CHECK_INTERVAL = 50;
// Mantém 5.000 unidades de reserva estratégica (para futuros Labs em W4S57)
const MINERAL_STRATEGIC_RESERVE = 5000;
const MIN_SALE_BATCH = 500;
const MAX_SALE_BATCH = 1500;
const HARD_FLOOR_PRICE = 12.0; // Piso de segurança contra despejo barato
const MIN_TERMINAL_ENERGY_BUFFER = 1000;

function updatePriceWelford(
  state: AksurimMemoryState,
  resourceType: string,
  observedPrice: number,
): { mean: number; stdDev: number; samples: number } {
  if (!state.marketStats) {
    state.marketStats = {};
  }
  const prev = state.marketStats[resourceType] ?? {
    samples: 0,
    mean: 0,
    m2: 0,
    lastPrice: observedPrice,
    updatedTick: 0,
  };

  // Atualiza no máximo 1x a cada 250 ticks (~15 min) para não enviesar com amostras repetidas
  if (Game.time - prev.updatedTick >= 250 || prev.samples === 0) {
    const n = prev.samples + 1;
    const delta = observedPrice - prev.mean;
    const nextMean = prev.mean + delta / n;
    const delta2 = observedPrice - nextMean;
    const nextM2 = prev.m2 + delta * delta2;
    state.marketStats[resourceType] = {
      samples: n,
      mean: Math.round(nextMean * 1000) / 1000,
      m2: Math.round(nextM2 * 1000) / 1000,
      lastPrice: observedPrice,
      updatedTick: Game.time,
    };
  }

  const cur = state.marketStats[resourceType];
  const variance = cur.samples > 1 ? cur.m2 / (cur.samples - 1) : 0;
  return {
    mean: cur.mean,
    stdDev: Math.sqrt(Math.max(0, variance)),
    samples: cur.samples,
  };
}

/**
 * Gerenciador de Mercado Adaptativo (v2.0.0 — Welford Price Learning):
 * 1. Observa continuamente a melhor oferta ORDER_BUY e aprende média + volatilidade (Welford).
 * 2. Preserva 5.000 unidades de reserva estratégica para os futuros Labs de W4S57.
 * 3. Só vende excedente quando o preço está acima do piso adaptativo (nunca despeja em fundo de preço).
 */
export function runMarketManager(
  room: Room,
  state: AksurimMemoryState,
): void {
  if (Game.time % MARKET_CHECK_INTERVAL !== 0) {
    return;
  }

  const terminal = room.terminal;
  if (!terminal || !terminal.my || terminal.cooldown > 0) {
    return;
  }

  const mineral = room.find(FIND_MINERALS)[0];
  if (!mineral) {
    return;
  }

  const resourceType = mineral.mineralType;
  const buyOrders = Game.market.getAllOrders({
    type: ORDER_BUY,
    resourceType,
  });

  if (buyOrders.length === 0) {
    return;
  }

  // Encontra o melhor preço de compra vivo no shard para alimentar o aprendizado Welford
  let topMarketPrice = 0;
  for (let i = 0; i < buyOrders.length; i += 1) {
    if (buyOrders[i].amount >= MIN_SALE_BATCH && buyOrders[i].price > topMarketPrice) {
      topMarketPrice = buyOrders[i].price;
    }
  }
  if (topMarketPrice <= 0) {
    return;
  }

  const stats = updatePriceWelford(state, resourceType, topMarketPrice);
  // Piso adaptativo: após 5 amostras, exige pelo menos (média - 0.5*desvio) e nunca abaixo de 12.0 cr/u
  const adaptiveFloor =
    stats.samples >= 5
      ? Math.max(HARD_FLOOR_PRICE, Math.round((stats.mean - 0.5 * stats.stdDev) * 100) / 100)
      : HARD_FLOOR_PRICE;

  const terminalMineral = terminal.store.getUsedCapacity(resourceType);
  const storageMineral = room.storage
    ? room.storage.store.getUsedCapacity(resourceType)
    : 0;
  const totalMineral = terminalMineral + storageMineral;

  const surplus = totalMineral - MINERAL_STRATEGIC_RESERVE;
  if (surplus < MIN_SALE_BATCH || terminalMineral < MIN_SALE_BATCH) {
    return;
  }

  const terminalEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY);
  if (terminalEnergy <= MIN_TERMINAL_ENERGY_BUFFER) {
    return;
  }

  const maxSellable = Math.min(surplus, terminalMineral, MAX_SALE_BATCH);
  let bestOrder: Order | null = null;
  let bestAmount = 0;
  let bestTxCost = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < buyOrders.length; i += 1) {
    const order = buyOrders[i];
    if (
      !order.roomName ||
      order.amount < MIN_SALE_BATCH ||
      order.price < adaptiveFloor
    ) {
      continue;
    }

    const amount = Math.min(maxSellable, order.amount);
    const txCost = Game.market.calcTransactionCost(
      amount,
      room.name,
      order.roomName,
    );
    if (txCost + MIN_TERMINAL_ENERGY_BUFFER > terminalEnergy) {
      continue;
    }

    const energyPerUnit = txCost / Math.max(1, amount);
    const netScore = order.price - energyPerUnit * 0.02;
    if (netScore > bestScore) {
      bestScore = netScore;
      bestOrder = order;
      bestAmount = amount;
      bestTxCost = txCost;
    }
  }

  if (!bestOrder || bestAmount < MIN_SALE_BATCH) {
    return;
  }

  const res = Game.market.deal(bestOrder.id, bestAmount, room.name);
  if (res === OK) {
    const grossCredits = Math.round(bestAmount * bestOrder.price * 100) / 100;
    recordTelemetryEvent(state, room.name, "MARKET_DEAL_EXECUTED", {
      side: "SELL",
      resourceType,
      amount: bestAmount,
      price: bestOrder.price,
      adaptiveFloor,
      welfordMean: stats.mean,
      grossCredits,
      energyCost: bestTxCost,
      buyerRoom: bestOrder.roomName,
      creditsAfter: Math.round(Game.market.credits * 100) / 100,
    });
    console.log(
      `[MARKET] ${room.name} vendeu ${bestAmount} ${resourceType} a ${bestOrder.price} cr/u (piso adaptativo ${adaptiveFloor} | +${grossCredits} cr | frete ${bestTxCost} E).`,
    );
  }
}
