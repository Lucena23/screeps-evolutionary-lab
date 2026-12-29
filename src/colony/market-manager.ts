import type { AksurimMemoryState } from "../policy/types.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

const MARKET_CHECK_INTERVAL = 50;
// Mantém 5.000 unidades de reserva estratégica (para futuros Labs em W4S57)
const MINERAL_STRATEGIC_RESERVE = 5000;
const MIN_SALE_BATCH = 500;
const MAX_SALE_BATCH = 1500;
const MIN_ACCEPTABLE_PRICE = 0.05;
const MIN_TERMINAL_ENERGY_BUFFER = 1000;

/**
 * Gerenciador de Mercado (RCL 6+ com Terminal):
 * Vende automaticamente o excedente do mineral nativo acima da reserva estratégica (5.000),
 * escolhendo a ordem ORDER_BUY com melhor retorno líquido (descontando frete em energia)
 * e acumulando Créditos para compra futura de minerais raros (sem gastar com H).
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
  const buyOrders = Game.market.getAllOrders({
    type: ORDER_BUY,
    resourceType,
  });

  if (buyOrders.length === 0) {
    return;
  }

  let bestOrder: Order | null = null;
  let bestAmount = 0;
  let bestTxCost = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < buyOrders.length; i += 1) {
    const order = buyOrders[i];
    if (
      !order.roomName ||
      order.amount < MIN_SALE_BATCH ||
      order.price < MIN_ACCEPTABLE_PRICE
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

    // Score líquido: créditos ganhos penalizando fretes muito distantes (custo de energia)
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
      grossCredits,
      energyCost: bestTxCost,
      buyerRoom: bestOrder.roomName,
      creditsAfter: Math.round(Game.market.credits * 100) / 100,
    });
    console.log(
      `[MARKET] ${room.name} vendeu ${bestAmount} ${resourceType} a ${bestOrder.price} cr/u (+${grossCredits} cr | frete ${bestTxCost} E).`,
    );
  }
}
