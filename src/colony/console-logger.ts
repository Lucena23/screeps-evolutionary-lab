import type { TelemetryEventKind } from "../policy/types.js";

interface ConsoleWithUnsafe {
  logUnsafe?: (message: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function badge(label: string, color: string): string {
  return `<span style="color:${color};font-weight:bold">[${escapeHtml(label)}]</span>`;
}

function text(content: string, color: string): string {
  return `<span style="color:${color}">${escapeHtml(content)}</span>`;
}

function emitColoredLog(
  label: string,
  labelColor: string,
  message: string,
  messageColor: string,
): void {
  const unsafeConsole = console as unknown as ConsoleWithUnsafe;
  if (typeof unsafeConsole.logUnsafe === "function") {
    unsafeConsole.logUnsafe(
      `${badge(label, labelColor)} ${text(message, messageColor)}`,
    );
    return;
  }
  console.log(`[${label}] ${message}`);
}

/**
 * Emite logs coloridos em HTML nativo no console do Screeps (via console.logUnsafe
 * com sanitização estrita dos valores dinâmicos) para diferenciar visualmente ordens
 * da Central/DeepSeek, decisões da IA local, infra e alertas.
 */
export function logTelemetryToConsole(
  room: string,
  kind: TelemetryEventKind,
  payload: Record<string, unknown>,
): void {
  switch (kind) {
    case "POLICY_PROMOTED": {
      const version = String(payload.policyVersion ?? "?");
      const keys = String(payload.appliedKeys ?? "");
      emitColoredLog(
        "COMANDO · CENTRAL/DEEPSEEK",
        "#4ade80",
        `Sala ${room} aplicou PolicyVersion v${version} (${keys})`,
        "#bbf7d0",
      );
      break;
    }

    case "DECISION_MADE": {
      const ctx = String(payload.contextKey ?? "?");
      const action = String(payload.actionKey ?? "?");
      const score = String(payload.score ?? "?");
      const explore = Boolean(payload.wasExploratory);
      emitColoredLog(
        explore ? "IA · EXPLORAÇÃO B1/L1" : "IA · DECISÃO B1/L1",
        explore ? "#facc15" : "#38bdf8",
        `Sala ${room} | ${ctx} -> ${action} (score=${score})`,
        explore ? "#fef08a" : "#bae6fd",
      );
      break;
    }

    case "EXPERIENCE_EVALUATED": {
      const ctx = String(payload.contextKey ?? "?");
      const action = String(payload.actionKey ?? "?");
      const reward = String(payload.reward ?? "?");
      const mean = String(payload.meanValue ?? "?");
      const n = String(payload.samples ?? "?");
      emitColoredLog(
        "IA · APRENDIZADO L1",
        "#c084fc",
        `Sala ${room} | ${ctx} -> ${action} | recompensa=${reward} -> Q=${mean} (n=${n})`,
        "#e9d5ff",
      );
      break;
    }

    case "CONSTRUCTION_PLANNED": {
      const struct = String(payload.structureType ?? "?");
      const x = String(payload.x ?? "?");
      const y = String(payload.y ?? "?");
      emitColoredLog(
        "INFRA · PLANNER",
        "#fb923c",
        `Sala ${room} planejou ${struct} em (${x}, ${y})`,
        "#fed7aa",
      );
      break;
    }

    case "CREEP_RECYCLED": {
      const name = String(payload.creepName ?? "?");
      const ttl = String(payload.ticksToLive ?? "?");
      emitColoredLog(
        "INFRA · RECICLAGEM",
        "#fb923c",
        `Sala ${room} reciclou ${name} (TTL=${ttl}) devolvendo energia`,
        "#fed7aa",
      );
      break;
    }

    case "HOSTILE_DETECTED": {
      const count = String(payload.count ?? "1");
      const owner = String(payload.owner ?? "desconhecido");
      emitColoredLog(
        "ALERTA · DEFESA",
        "#f87171",
        `Sala ${room} detectou ${count} hostil(is) de ${owner}!`,
        "#fecaca",
      );
      break;
    }

    case "EMERGENCY_RECOVERY": {
      const name = String(payload.creepName ?? "?");
      emitColoredLog(
        "ALERTA · EMERGÊNCIA",
        "#f87171",
        `Sala ${room} acionou recuperação de emergência (${name})!`,
        "#fecaca",
      );
      break;
    }

    case "SAFE_MODE_ACTIVATED": {
      const reason = String(payload.reason ?? "ameaca");
      emitColoredLog(
        "ALERTA · SAFE MODE",
        "#f87171",
        `Sala ${room} ativou SAFE MODE automático (${reason})!`,
        "#fecaca",
      );
      break;
    }

    case "POLICY_ROLLED_BACK": {
      const version = String(payload.policyVersion ?? "?");
      emitColoredLog(
        "ALERTA · AUTO-ROLLBACK",
        "#f87171",
        `Sala ${room} reverteu política v${version} por emergências recorrentes!`,
        "#fecaca",
      );
      break;
    }

    case "CONTROLLER_EMERGENCY": {
      const ticks = String(payload.ticksToDowngrade ?? "?");
      emitColoredLog(
        "ALERTA · CONTROLLER",
        "#f87171",
        `Sala ${room} com downgrade iminente (${ticks} ticks)!`,
        "#fecaca",
      );
      break;
    }

    case "LOW_BUCKET_MODE": {
      const bucket = String(payload.bucket ?? "?");
      emitColoredLog(
        "ALERTA · CPU BUCKET",
        "#facc15",
        `Bucket baixo (${bucket}) — modo econômico ativado`,
        "#fef08a",
      );
      break;
    }

    case "ROOM_RESERVED": {
      const target = String(payload.targetRoom ?? room);
      const ticks = String(payload.ticksToEnd ?? "?");
      emitColoredLog(
        "INFRA · RESERVA",
        "#2dd4bf",
        `Sala ${target} reservada (ticks restantes: ${ticks})`,
        "#ccfbf1",
      );
      break;
    }

    case "CREEP_SPAWNED":
    default:
      // Spawns normais ficam registrados na telemetria sem poluir o console colorido
      break;
  }
}

export function logPeriodicStatus(
  room: string,
  rcl: number,
  policyVersion: string,
  activeAction: string,
  energyAvailable: number,
  energyCapacity: number,
  creepsSummary: string,
  cpuUsed: number,
): void {
  emitColoredLog(
    "STATUS",
    "#94a3b8",
    `Tick=${Game.time} Room=${room} RCL=${rcl} Pol=v${policyVersion} Action=${activeAction} Energy=${energyAvailable}/${energyCapacity} Creeps(${creepsSummary}) CPU=${cpuUsed.toFixed(2)}`,
    "#94a3b8",
  );
}
