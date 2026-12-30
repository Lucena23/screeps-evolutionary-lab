import type { AksurimMemoryState } from "../policy/types.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

const TERMINAL_BALANCE_INTERVAL = 50;
const LAB_FORTRESS_ROOM = "W4S57";

/**
 * Balanceador Multi-Sala via Terminal (Item 2 — v2.1.0):
 * 1. Envia Utrium (U) de salas produtoras (ex.: W3S57) para a fortaleza de Labs (W4S57)
 *    assim que W4S57 tiver Terminal construído (< 2.000 U estocados).
 * 2. Transfere energia de salas com Storage abundante (> 50k) para salas irmãs
 *    com Storage baixo (< 15k) — pronto para 2, 3 ou mais salas no GCL 3+.
 */
export function runTerminalBalancer(
  room: Room,
  state: AksurimMemoryState,
): void {
  if (Game.time % TERMINAL_BALANCE_INTERVAL !== 0) {
    return;
  }

  const terminal = room.terminal;
  if (!terminal || !terminal.my || terminal.cooldown > 0) {
    return;
  }

  const termEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY);
  if (termEnergy < 1500) {
    return;
  }

  // 1. Suprimento de Utrium (U) para a fortaleza de Labs (W4S57)
  if (room.name !== LAB_FORTRESS_ROOM) {
    const fortress = Game.rooms[LAB_FORTRESS_ROOM];
    const fortressTerm = fortress?.terminal;
    if (fortress && fortress.controller?.my && fortressTerm && fortressTerm.my) {
      const localU = terminal.store.getUsedCapacity(RESOURCE_UTRIUM);
      const fortressU = fortressTerm.store.getUsedCapacity(RESOURCE_UTRIUM);
      if (localU >= 2000 && fortressU < 2000) {
        const sendAmt = 1000;
        const txCost = Game.market.calcTransactionCost(
          sendAmt,
          room.name,
          LAB_FORTRESS_ROOM,
        );
        if (termEnergy >= txCost + 500) {
          const res = terminal.send(
            RESOURCE_UTRIUM,
            sendAmt,
            LAB_FORTRESS_ROOM,
            "ORION_LAB_SUPPLY_U",
          );
          if (res === OK) {
            recordTelemetryEvent(state, room.name, "TERMINAL_TRANSFER", {
              resourceType: RESOURCE_UTRIUM,
              amount: sendAmt,
              toRoom: LAB_FORTRESS_ROOM,
              energyCost: txCost,
              reason: "Suply Utrium para Labs da fortaleza",
            });
            return;
          }
        }
      }
    }
  }

  // 2. Balanceamento de Energia entre salas irmãs (doador rico -> irmão precisando)
  const localStorageEnergy = room.storage
    ? room.storage.store.getUsedCapacity(RESOURCE_ENERGY)
    : 0;
  if (localStorageEnergy < 50000 || termEnergy < 8000) {
    return;
  }

  let neediestRoom: Room | null = null;
  let lowestEnergy = 15000;

  for (const rName in Game.rooms) {
    if (rName === room.name) continue;
    const sister = Game.rooms[rName];
    if (!sister.controller?.my || !sister.terminal || !sister.terminal.my) {
      continue;
    }
    const sisterEnergy = sister.storage
      ? sister.storage.store.getUsedCapacity(RESOURCE_ENERGY)
      : sister.terminal.store.getUsedCapacity(RESOURCE_ENERGY);
    if (sisterEnergy < lowestEnergy) {
      lowestEnergy = sisterEnergy;
      neediestRoom = sister;
    }
  }

  if (!neediestRoom) {
    return;
  }

  const sendEnergy = 4000;
  const txCost = Game.market.calcTransactionCost(
    sendEnergy,
    room.name,
    neediestRoom.name,
  );
  if (termEnergy >= sendEnergy + txCost + 500) {
    const res = terminal.send(
      RESOURCE_ENERGY,
      sendEnergy,
      neediestRoom.name,
      "ORION_EMPIRE_BALANCE",
    );
    if (res === OK) {
      recordTelemetryEvent(state, room.name, "TERMINAL_TRANSFER", {
        resourceType: RESOURCE_ENERGY,
        amount: sendEnergy,
        toRoom: neediestRoom.name,
        energyCost: txCost,
        reason: "Balanceamento de energia entre salas irmãs",
      });
    }
  }
}
