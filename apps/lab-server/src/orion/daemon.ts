import type { PrismaClient } from "../generated/prisma/client.js";
import type { TelemetrySourceAdapter } from "../telemetry/contracts.js";
import { ingestTelemetry } from "../telemetry/ingest-service.js";
import { scanForCuriosityQuestions } from "./curiosity-engine.js";
import {
  sendOrionAlertToTelegram,
  sendOrionQuestionToTelegram,
} from "./telegram-bot.js";

const CRITICAL_EVENT_KINDS = new Set([
  "HOSTILE_DETECTED",
  "EMERGENCY_RECOVERY",
  "SAFE_MODE_ACTIVATED",
  "POLICY_ROLLED_BACK",
  "CONTROLLER_EMERGENCY",
]);

export interface OrionDaemonStatus {
  enabled: boolean;
  intervalSeconds: number;
  isRunning: boolean;
  cyclesCompleted: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
  lastNewEvents: number;
  alertsSent: number;
  questionsSent: number;
}

export interface OrionDaemonHandle {
  stop: () => void;
  getStatus: () => OrionDaemonStatus;
  triggerNow: () => Promise<void>;
}

function getConfiguredIntervalSeconds(): number {
  const raw = process.env.ORION_AUTO_SYNC_SECONDS?.trim();
  if (raw === undefined || raw === "") {
    return 60;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return Math.max(15, Math.round(parsed));
}

function formatAlertBody(
  colonyName: string,
  kind: string,
  tick: number,
  payload: unknown,
): { title: string; details: string; severity: "CRITICAL" | "WARNING" } {
  const obj =
    typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const parts = Object.entries(obj)
    .slice(0, 5)
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(" · ");

  switch (kind) {
    case "HOSTILE_DETECTED":
      return {
        title: `INVASÃO DETECTADA (${colonyName})`,
        details: `Tick #${tick} · ${parts || "Hostil na sala"}`,
        severity: "CRITICAL",
      };
    case "EMERGENCY_RECOVERY":
      return {
        title: `RECUPERAÇÃO DE EMERGÊNCIA (${colonyName})`,
        details: `Tick #${tick} · ${parts || "Colônia entrou em modo emergência"}`,
        severity: "CRITICAL",
      };
    case "SAFE_MODE_ACTIVATED":
      return {
        title: `SAFE MODE ATIVADO (${colonyName})`,
        details: `Tick #${tick} · ${parts || "Proteção automática acionada"}`,
        severity: "CRITICAL",
      };
    case "POLICY_ROLLED_BACK":
      return {
        title: `AUTO-ROLLBACK DE POLÍTICA (${colonyName})`,
        details: `Tick #${tick} · ${parts || "Política revertida por segurança"}`,
        severity: "WARNING",
      };
    case "CONTROLLER_EMERGENCY":
      return {
        title: `CONTROLLER EM RISCO DE DOWNGRADE (${colonyName})`,
        details: `Tick #${tick} · ${parts || "Ticks críticos"}`,
        severity: "CRITICAL",
      };
    default:
      return {
        title: `${kind} (${colonyName})`,
        details: `Tick #${tick} · ${parts}`,
        severity: "WARNING",
      };
  }
}

/**
 * Pulmão autônomo 24/7 do AKSURIM ORION.
 * Sincroniza telemetria a cada N segundos (padrão 60s) sem depender de navegador aberto,
 * dispara alertas críticos no Telegram e executa o Motor de Curiosidade Epistêmica.
 */
export function startOrionDaemon(
  prisma: PrismaClient,
  adapter: TelemetrySourceAdapter,
): OrionDaemonHandle {
  const intervalSeconds = getConfiguredIntervalSeconds();
  const enabled = intervalSeconds > 0;

  const status: OrionDaemonStatus = {
    enabled,
    intervalSeconds,
    isRunning: false,
    cyclesCompleted: 0,
    lastRunAt: null,
    nextRunAt: enabled
      ? new Date(Date.now() + 4000).toISOString()
      : null,
    lastError: null,
    lastNewEvents: 0,
    alertsSent: 0,
    questionsSent: 0,
  };

  let stopped = false;
  let lastCheckedEventTime = new Date(Date.now() - 2 * 60 * 1000);
  const alertedEventIds = new Set<string>();

  const runCycle = async (): Promise<void> => {
    if (stopped || status.isRunning) {
      return;
    }
    status.isRunning = true;
    try {
      const telemetry = await adapter.readTelemetry();
      const summary = await ingestTelemetry(prisma, telemetry);
      status.lastNewEvents = summary.eventsIngested;

      // 1. Verificar eventos críticos recém-chegados para alerta imediato no Telegram
      if (summary.eventsIngested > 0) {
        const recentCritical = await prisma.telemetryEvent.findMany({
          where: {
            colonyId: summary.colonyId,
            kind: { in: Array.from(CRITICAL_EVENT_KINDS) },
            createdAt: { gte: lastCheckedEventTime },
          },
          orderBy: { tick: "desc" },
          take: 5,
        });

        for (const ev of recentCritical) {
          if (alertedEventIds.has(ev.id)) continue;
          alertedEventIds.add(ev.id);
          const alert = formatAlertBody(
            summary.room,
            ev.kind,
            ev.tick,
            ev.payload,
          );
          const sent = await sendOrionAlertToTelegram(
            alert.title,
            alert.details,
            alert.severity,
          ).catch(() => false);
          if (sent) {
            status.alertsSent += 1;
          }
        }
        lastCheckedEventTime = new Date();
        // Evita crescimento infinito do set em sessões longas
        if (alertedEventIds.size > 500) {
          alertedEventIds.clear();
        }
      }

      // 2. Motor de Curiosidade Epistêmica autônomo
      const scan = await scanForCuriosityQuestions(prisma, summary.colonyId);
      for (const q of scan.created) {
        const sent = await sendOrionQuestionToTelegram(prisma, {
          ...q,
          colonyId: summary.colonyId,
        }).catch(() => false);
        if (sent) {
          status.questionsSent += 1;
        }
      }

      status.cyclesCompleted += 1;
      status.lastRunAt = new Date().toISOString();
      status.lastError = null;
    } catch (err: unknown) {
      status.lastRunAt = new Date().toISOString();
      status.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      status.isRunning = false;
      if (enabled && !stopped) {
        status.nextRunAt = new Date(
          Date.now() + intervalSeconds * 1000,
        ).toISOString();
      }
    }
  };

  let bootTimer: ReturnType<typeof setTimeout> | null = null;
  let intervalTimer: ReturnType<typeof setInterval> | null = null;

  if (enabled) {
    bootTimer = setTimeout(() => {
      void runCycle();
    }, 4000);
    intervalTimer = setInterval(() => {
      void runCycle();
    }, intervalSeconds * 1000);
    console.log(
      `[AKSURIM ORION] Daemon 24/7 ativo (sincronização autônoma a cada ${intervalSeconds}s, sem depender de navegador)`,
    );
  }

  return {
    stop: () => {
      stopped = true;
      if (bootTimer) clearTimeout(bootTimer);
      if (intervalTimer) clearInterval(intervalTimer);
      status.nextRunAt = null;
    },
    getStatus: () => ({ ...status }),
    triggerNow: () => runCycle(),
  };
}
