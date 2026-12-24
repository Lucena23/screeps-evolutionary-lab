import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { runOfflineAiAnalysis } from "../ai/deepseek-advisor.js";
import { buildOrionAuditReport } from "../analytics/ai-audit.js";
import { buildPolicyComparison } from "../analytics/policy-comparator.js";
import {
  decideOrionQuestion,
  scanForCuriosityQuestions,
  type OrionQuestionDecisionAction,
} from "../orion/curiosity-engine.js";
import {
  startOrionDaemon,
  type OrionDaemonStatus,
} from "../orion/daemon.js";
import {
  handleTelegramWebhookUpdate,
  isTelegramConfigured,
  sendOrionQuestionToTelegram,
  startTelegramPolling,
  type TelegramUpdatePayload,
} from "../orion/telegram-bot.js";
import {
  buildClearSessionCookie,
  buildSetSessionCookie,
  getAuthenticatedUser,
  isAuthEnabled,
  isRequestHttps,
  verifyCredentials,
} from "./auth.js";
import {
  decidePolicyProposal,
  type ProposalDecisionAction,
} from "../ai/proposal-service.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createTelemetryAdapterFromEnv } from "../telemetry/adapter-factory.js";
import { ingestTelemetry } from "../telemetry/ingest-service.js";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4810;

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(typeof parsed === "object" && parsed !== null ? parsed : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(extraHeaders ?? {}),
  });
  res.end(payload);
}

function resolvePublicDir(): string {
  // Em dist/api/server.js -> volta duas pastas até apps/lab-server/public
  return path.resolve(import.meta.dirname, "..", "..", "public");
}

function serveStaticFile(
  reqPath: string,
  res: http.ServerResponse,
): boolean {
  const publicDir = resolvePublicDir();
  const normalized = reqPath === "/" ? "/index.html" : reqPath;
  const candidate = path.resolve(publicDir, `.${normalized}`);

  // Proteção estrita contra path traversal
  if (!candidate.startsWith(publicDir + path.sep) && candidate !== publicDir) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Acesso negado.");
    return true;
  }

  if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
    return false;
  }

  const ext = path.extname(candidate).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const content = fs.readFileSync(candidate);

  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  res.end(content);
  return true;
}

async function buildOverview(
  prisma: PrismaClient,
  requestedColonyId?: string,
  daemonStatus?: OrionDaemonStatus,
) {
  const configuredMode =
    process.env.SCREEPS_SOURCE_MODE?.trim().toLowerCase() === "mmo"
      ? "MMO"
      : "PRIVATE";

  const envColonies = await prisma.colony.findMany({
    where: { environment: configuredMode },
    orderBy: { updatedAt: "desc" },
  });

  const activeColony =
    (requestedColonyId
      ? envColonies.find((c) => c.id === requestedColonyId)
      : undefined) ??
    envColonies[0] ??
    (await prisma.colony.findFirst({
      orderBy: { updatedAt: "desc" },
    }));

  const colonyFilter = activeColony ? { colonyId: activeColony.id } : undefined;

  const [
    policies,
    syncSessions,
    events,
    decisions,
    analyses,
    proposals,
    snapshotsDesc,
    counts,
  ] = await Promise.all([
    prisma.policyVersion.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.syncSession.findMany({
      where: colonyFilter,
      orderBy: { startedAt: "desc" },
      take: 12,
    }),
    prisma.telemetryEvent.findMany({
      where: colonyFilter,
      orderBy: [{ tick: "desc" }, { seq: "desc" }],
      take: 50,
    }),
    prisma.decision.findMany({
      where: colonyFilter,
      orderBy: { tick: "desc" },
      take: 25,
      include: {
        experience: true,
        policyVersion: {
          select: { name: true, version: true, kind: true },
        },
      },
    }),
    prisma.aiAnalysis.findMany({
      where: colonyFilter,
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.policyProposal.findMany({
      where: colonyFilter,
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        appliedPolicyVersion: {
          select: { name: true, version: true },
        },
      },
    }),
    activeColony
      ? prisma.colonySnapshot.findMany({
          where: { colonyId: activeColony.id },
          orderBy: { tick: "desc" },
          take: 60,
        })
      : Promise.resolve([]),
    Promise.all([
      prisma.colony.count(),
      prisma.colonySnapshot.count({ where: colonyFilter }),
      prisma.telemetryEvent.count({ where: colonyFilter }),
      prisma.policyVersion.count(),
      prisma.decision.count({ where: colonyFilter }),
      prisma.aiAnalysis.count({ where: colonyFilter }),
    ]),
  ]);

  // Isola StrategyEstimate apenas aos contextos realmente observados nesta colônia
  const observedContexts = Array.from(
    new Set(decisions.map((d) => d.contextKey)),
  );
  const strategyEstimates =
    observedContexts.length > 0
      ? await prisma.strategyEstimate.findMany({
          where: { contextKey: { in: observedContexts } },
          orderBy: [{ meanValue: "desc" }, { samples: "desc" }],
          take: 40,
          include: {
            policyVersion: {
              select: { name: true, version: true },
            },
          },
        })
      : [];

  const [
    policyComparison,
    orionAudit,
    orionQuestions,
    orionKnowledge,
    orionJournal,
  ] = await Promise.all([
    buildPolicyComparison(prisma, activeColony?.id ?? null),
    buildOrionAuditReport(prisma, activeColony?.id ?? null),
    prisma.orionQuestion.findMany({
      where: colonyFilter,
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.orionKnowledgeNode.findMany({
      orderBy: [{ timesReferenced: "desc" }, { updatedAt: "desc" }],
      take: 30,
    }),
    prisma.orionJournalEntry.findMany({
      where: colonyFilter,
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
  ]);

const RCL_PROGRESS_TOTAL: Record<number, number> = {
  1: 200,
  2: 45000,
  3: 135000,
  4: 405000,
  5: 1215000,
  6: 3645000,
  7: 10935000,
  8: 0,
};

function formatEtaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "em instantes";
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `~${Math.max(1, mins)} min`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `~${hours}h ${remMins}m` : `~${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `~${days}d ${remHours}h` : `~${days}d`;
}

function buildRclProgressMeta(
  snapshots: Array<{
    tick: number;
    rcl: number;
    controllerProgress: number;
    observedAt: Date;
  }>,
  latest: {
    tick: number;
    rcl: number;
    controllerProgress: number;
    observedAt: Date;
  } | null,
) {
  if (!latest) {
    return null;
  }
  const total = RCL_PROGRESS_TOTAL[latest.rcl] ?? 0;
  if (total <= 0) {
    return {
      rcl: latest.rcl,
      nextRcl: null,
      progress: latest.controllerProgress,
      total: 0,
      percent: 100,
      progressPerTick: 0,
      etaTicks: null,
      etaFormatted: "Nível máximo (RCL 8)",
    };
  }

  const percent = Math.min(
    100,
    Math.round((latest.controllerProgress / total) * 1000) / 10,
  );
  const sameRcl = snapshots.filter((s) => s.rcl === latest.rcl);
  let progressPerTick = 0;
  let secondsPerTick = 3.8;

  if (sameRcl.length >= 2) {
    const first = sameRcl[0];
    const last = sameRcl[sameRcl.length - 1];
    const tickDelta = last.tick - first.tick;
    const progDelta = last.controllerProgress - first.controllerProgress;
    const timeDeltaSec =
      (new Date(last.observedAt).getTime() -
        new Date(first.observedAt).getTime()) /
      1000;
    if (tickDelta > 0 && progDelta > 0) {
      progressPerTick = Math.round((progDelta / tickDelta) * 100) / 100;
    }
    if (tickDelta > 0 && timeDeltaSec > 0) {
      secondsPerTick = Math.min(8, Math.max(0.5, timeDeltaSec / tickDelta));
    }
  }

  const remaining = Math.max(0, total - latest.controllerProgress);
  const etaTicks =
    progressPerTick > 0 ? Math.round(remaining / progressPerTick) : null;
  const etaFormatted =
    etaTicks !== null
      ? formatEtaDuration(etaTicks * secondsPerTick)
      : "Calculando...";

  return {
    rcl: latest.rcl,
    nextRcl: latest.rcl + 1,
    progress: latest.controllerProgress,
    total,
    percent,
    progressPerTick,
    etaTicks,
    etaFormatted,
  };
}

  const snapshots = [...snapshotsDesc].reverse();
  const latestSnapshot = snapshotsDesc[0] ?? null;
  const rclProgress = buildRclProgressMeta(snapshots, latestSnapshot);

  // Detecta alerta de hostil recente (últimos 400 ticks) ou sala remota sob ataque
  const latestTick = latestSnapshot?.tick ?? 0;
  const recentHostileEvent = events.find(
    (e) =>
      (e.kind === "HOSTILE_DETECTED" || e.kind === "SAFE_MODE_ACTIVATED") &&
      latestTick - e.tick <= 400,
  );
  const infraObj = (latestSnapshot?.infrastructure ?? null) as Record<
    string,
    unknown
  > | null;
  const remoteList = Array.isArray(infraObj?.remoteRooms)
    ? (infraObj.remoteRooms as Array<{
        room: string;
        reservationTicks: number;
        hostileActive: boolean;
      }>)
    : [];
  const remoteUnderAttack = remoteList.find((r) => r.hostileActive);
  const hostileAlert = remoteUnderAttack
    ? {
        active: true,
        kind: "REMOTE_ATTACK",
        room: remoteUnderAttack.room,
        message: `HOSTIL ATIVO em ${remoteUnderAttack.room} (remoteDefender despachado)`,
      }
    : recentHostileEvent
      ? {
          active: true,
          kind: recentHostileEvent.kind,
          room: activeColony?.room ?? "",
          message:
            recentHostileEvent.kind === "SAFE_MODE_ACTIVATED"
              ? `SAFE MODE ATIVO em ${activeColony?.room ?? "sala"} (Tick ${recentHostileEvent.tick})`
              : `HOSTIL recente em ${activeColony?.room ?? "sala"} (Tick ${recentHostileEvent.tick})`,
        }
      : { active: false, kind: null, room: null, message: "" };
  const mmoWriteActive =
    configuredMode === "MMO" &&
    process.env.SCREEPS_MMO_WRITE_ENABLED?.trim().toLowerCase() === "true" &&
    Boolean(process.env.SCREEPS_MMO_WRITE_TOKEN?.trim()) &&
    process.env.SCREEPS_MMO_WRITE_TOKEN?.trim() !== "CHANGE_ME";

  return {
    serverTime: new Date().toISOString(),
    environment: activeColony?.environment ?? configuredMode,
    configuredMode,
    mmoWriteActive,
    activeColony,
    colonies: envColonies.map((c) => ({
      id: c.id,
      room: c.room,
      shard: c.shard,
      name: c.name,
      environment: c.environment,
    })),
    hostileAlert,
    latestSnapshot,
    rclProgress,
    snapshots,
    syncSessions,
    events,
    policies,
    policyComparison,
    orionAudit,
    orionQuestions,
    orionKnowledge,
    orionJournal,
    telegramConfigured: isTelegramConfigured(),
    daemon: daemonStatus ?? null,
    authEnabled: isAuthEnabled(),
    decisions,
    strategyEstimates,
    analyses,
    proposals,
    totals: {
      colonies: counts[0],
      snapshots: counts[1],
      events: counts[2],
      policies: counts[3],
      decisions: counts[4],
      strategyEstimates: strategyEstimates.length,
      aiAnalyses: counts[5],
    },
    deepseekConfigured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
    deepseekEnabled:
      process.env.DEEPSEEK_ENABLED?.trim().toLowerCase() === "true",
  };
}

export function createLabHttpServer(prisma: PrismaClient): http.Server {
  const adapter = createTelemetryAdapterFromEnv();
  const stopTelegram = startTelegramPolling(prisma);
  const daemon = startOrionDaemon(prisma, adapter);

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const parsedUrl = new URL(req.url ?? "/", `http://${DEFAULT_HOST}`);
    const pathname = parsedUrl.pathname;

    try {
      // Rotas públicas (Healthcheck, Auth e Webhook Telegram)
      if (method === "GET" && pathname === "/api/health") {
        await prisma.$queryRaw`SELECT 1`;
        sendJson(res, 200, {
          ok: true,
          database: "connected",
          adapter: adapter.name,
          authEnabled: isAuthEnabled(),
          daemon: daemon.getStatus(),
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (method === "GET" && pathname === "/api/auth/me") {
        const user = getAuthenticatedUser(req);
        sendJson(res, 200, {
          ok: true,
          authEnabled: isAuthEnabled(),
          authenticated: Boolean(user),
          username: user,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/auth/login") {
        const body = await readJsonBody(req);
        const username =
          typeof body.username === "string" ? body.username.trim() : "";
        const password =
          typeof body.password === "string" ? body.password : "";

        if (!verifyCredentials(username, password)) {
          sendJson(res, 401, {
            ok: false,
            error: "Usuário ou senha inválidos.",
          });
          return;
        }

        const effectiveUser = username || "lucena";
        const cookie = buildSetSessionCookie(effectiveUser, isRequestHttps(req));
        sendJson(
          res,
          200,
          { ok: true, authenticated: true, username: effectiveUser },
          { "Set-Cookie": cookie },
        );
        return;
      }

      if (method === "POST" && pathname === "/api/auth/logout") {
        const cookie = buildClearSessionCookie(isRequestHttps(req));
        sendJson(res, 200, { ok: true }, { "Set-Cookie": cookie });
        return;
      }

      if (method === "POST" && pathname === "/api/telegram/webhook") {
        const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
        if (expectedSecret) {
          const provided = req.headers["x-telegram-bot-api-secret-token"];
          if (provided !== expectedSecret) {
            sendJson(res, 403, { ok: false, error: "Secret inválido." });
            return;
          }
        }
        const update = (await readJsonBody(req)) as TelegramUpdatePayload;
        const handled = await handleTelegramWebhookUpdate(prisma, update);
        sendJson(res, 200, { ok: true, handled });
        return;
      }

      // Trava de autenticação para todas as demais rotas /api/*
      if (pathname.startsWith("/api/")) {
        const currentUser = getAuthenticatedUser(req);
        if (!currentUser) {
          sendJson(res, 401, {
            ok: false,
            authRequired: true,
            error: "Autenticação necessária para acessar o ORION Mission Control.",
          });
          return;
        }
      }

      if (method === "GET" && pathname === "/api/overview") {
        const requestedColonyId =
          parsedUrl.searchParams.get("colonyId")?.trim() || undefined;
        const overview = await buildOverview(
          prisma,
          requestedColonyId,
          daemon.getStatus(),
        );
        sendJson(res, 200, overview);
        return;
      }

      if (method === "POST" && pathname === "/api/sync") {
        const telemetry = await adapter.readTelemetry();
        const summary = await ingestTelemetry(prisma, telemetry);
        const scan = await scanForCuriosityQuestions(prisma, summary.colonyId);
        for (const q of scan.created) {
          await sendOrionQuestionToTelegram(prisma, {
            ...q,
            colonyId: summary.colonyId,
          }).catch(() => false);
        }
        const overview = await buildOverview(
          prisma,
          undefined,
          daemon.getStatus(),
        );
        sendJson(res, 200, {
          ok: true,
          summary,
          curiosityCreated: scan.created.length,
          overview,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/orion/curiosity/scan") {
        const overviewPre = await buildOverview(prisma);
        const colonyId = overviewPre.activeColony?.id ?? null;
        const scan = await scanForCuriosityQuestions(prisma, colonyId);
        let telegramSent = 0;
        if (colonyId) {
          for (const q of scan.created) {
            const sent = await sendOrionQuestionToTelegram(prisma, {
              ...q,
              colonyId,
            }).catch(() => false);
            if (sent) telegramSent += 1;
          }
        }
        const overview = await buildOverview(
          prisma,
          colonyId ?? undefined,
          daemon.getStatus(),
        );
        sendJson(res, 200, {
          ok: true,
          created: scan.created.length,
          resolvedByMemory: scan.resolvedByMemory,
          telegramSent,
          overview,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/orion/questions/decide") {
        const body = await readJsonBody(req);
        const questionId =
          typeof body.questionId === "string" ? body.questionId.trim() : "";
        const rawAction =
          typeof body.action === "string" ? body.action.trim().toLowerCase() : "";

        if (
          !questionId ||
          (rawAction !== "approve" &&
            rawAction !== "reject" &&
            rawAction !== "defer")
        ) {
          sendJson(res, 400, {
            ok: false,
            error:
              "Informe questionId válido e action em: approve | defer | reject.",
          });
          return;
        }

        const result = await decideOrionQuestion(
          prisma,
          questionId,
          rawAction as OrionQuestionDecisionAction,
        );
        const overview = await buildOverview(prisma);
        sendJson(res, 200, {
          ok: true,
          result,
          overview,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/ai/analyze") {
        const body = await readJsonBody(req);
        const mode = body.mode === "live" ? "live" : "mock";
        const analysis = await runOfflineAiAnalysis(prisma, { mode });
        const overview = await buildOverview(prisma);
        sendJson(res, 200, {
          ok: true,
          analysis,
          overview,
        });
        return;
      }

      if (method === "POST" && pathname === "/api/deploy/mmo") {
        const sourceFile = path.resolve(process.cwd(), "..", "..", "dist", "main.js");
        if (!fs.existsSync(sourceFile)) {
          sendJson(res, 404, {
            ok: false,
            error:
              "Arquivo dist/main.js nao encontrado. Execute npm run build (ou SCREEPS_WORLD_DeployMMO.bat) primeiro.",
          });
          return;
        }

        const defaultMmoDir = path.join(
          process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"),
          "Screeps",
          "scripts",
          "screeps.com",
          "default",
        );
        const targetDir =
          process.env.SCREEPS_LOCAL_SCRIPTS_DIR?.trim() || defaultMmoDir;
        if (!fs.existsSync(targetDir)) {
          sendJson(res, 404, {
            ok: false,
            error: `Pasta local do cliente Screeps nao encontrada: ${targetDir}`,
          });
          return;
        }

        const targetFile = path.join(targetDir, "main.js");
        fs.copyFileSync(sourceFile, targetFile);
        const stat = fs.statSync(targetFile);
        sendJson(res, 200, {
          ok: true,
          bytes: stat.size,
          targetFile,
          updatedAt: stat.mtime.toISOString(),
        });
        return;
      }

      if (method === "POST" && pathname === "/api/proposals/decide") {
        const body = await readJsonBody(req);
        const proposalId =
          typeof body.proposalId === "string" ? body.proposalId.trim() : "";
        const rawAction =
          typeof body.action === "string" ? body.action.trim().toLowerCase() : "";

        if (
          !proposalId ||
          (rawAction !== "approve" &&
            rawAction !== "reject" &&
            rawAction !== "standby" &&
            rawAction !== "discard")
        ) {
          sendJson(res, 400, {
            ok: false,
            error:
              "Informe proposalId válido e action em: approve | reject | standby | discard.",
          });
          return;
        }

        const result = await decidePolicyProposal(
          prisma,
          proposalId,
          rawAction as ProposalDecisionAction,
        );
        const overview = await buildOverview(prisma);
        sendJson(res, 200, {
          ok: true,
          result,
          overview,
        });
        return;
      }

      if (method === "GET" && !pathname.startsWith("/api/")) {
        if (serveStaticFile(pathname, res)) {
          return;
        }
      }

      sendJson(res, 404, {
        ok: false,
        error: `Rota não encontrada: ${method} ${pathname}`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 500, {
        ok: false,
        error: message,
      });
    }
  });

  server.on("close", () => {
    stopTelegram();
    daemon.stop();
  });

  return server;
}

export function getServerAddress(): { host: string; port: number } {
  const rawPort = Number(process.env.LAB_SERVER_PORT);
  const port =
    Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536
      ? rawPort
      : DEFAULT_PORT;
  return { host: DEFAULT_HOST, port };
}
