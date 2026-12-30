import { neon } from "@neondatabase/serverless";
import {
  buildClearSessionCookie,
  buildSetSessionCookie,
  getAuthenticatedUser,
  isAuthEnabled,
  verifyCredentials,
} from "./auth.js";
import type { OrionCloudEnv } from "./env.js";
import {
  buildOverviewCloud,
  decideProposalCloud,
  decideQuestionCloud,
  evaluateActiveExperimentsCloud,
  evaluateKnowledgeRoiCloud,
  getFreeCuriosityEnabled,
  getScreepsLinkEnabled,
  getWorldRunsCloud,
  handleTelegramWebhookCloud,
  markQuestionAppliedCloud,
  mentorOrionCloud,
  purgePendingQuestionsSilentCloud,
  runAuthenticCuriosityReflectionCloud,
  runPaperTradingWorldCloud,
  scanCuriosityCloud,
  sendTelegramAlertCloud,
  setFreeCuriosityEnabled,
  setScreepsLinkEnabled,
  trainNeuralPolicyOnRealDataCloud,
} from "./orion-brain.js";
import { syncScreepsToNeon } from "./screeps-sync.js";

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(extraHeaders ?? {}),
    },
  });
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json();
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(
    request: Request,
    env: OrionCloudEnv,
  ): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method;
    const isHttps = url.protocol === "https:";

    // Arquivos estáticos do frontend (Mission Control + Cérebro Neural SVG)
    if (!pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (!env.DATABASE_URL?.trim()) {
      return jsonResponse(
        { ok: false, error: "DATABASE_URL (Neon) não configurada nos Secrets da Cloudflare." },
        500,
      );
    }

    const sql = neon(env.DATABASE_URL);

    try {
      // Rotas públicas: health, auth e webhook do Telegram
      if (method === "GET" && pathname === "/api/health") {
        await sql`SELECT 1`;
        return jsonResponse({
          ok: true,
          runtime: "cloudflare-workers",
          database: "neon-connected",
          authEnabled: isAuthEnabled(env),
          daemon: { enabled: true, intervalSeconds: 900 },
          timestamp: new Date().toISOString(),
        });
      }

      if (method === "GET" && pathname === "/api/auth/me") {
        const user = await getAuthenticatedUser(request, env);
        return jsonResponse({
          ok: true,
          authEnabled: isAuthEnabled(env),
          authenticated: Boolean(user),
          username: user,
        });
      }

      if (method === "POST" && pathname === "/api/auth/login") {
        const body = await readJson(request);
        const username = typeof body.username === "string" ? body.username.trim() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const ok = await verifyCredentials(env, username, password);
        if (!ok) {
          return jsonResponse({ ok: false, error: "Usuário ou senha inválidos." }, 401);
        }
        const effectiveUser = username || "lucena";
        const cookie = await buildSetSessionCookie(env, effectiveUser, isHttps);
        return jsonResponse(
          { ok: true, authenticated: true, username: effectiveUser },
          200,
          { "Set-Cookie": cookie },
        );
      }

      if (method === "POST" && pathname === "/api/auth/logout") {
        const cookie = buildClearSessionCookie(isHttps);
        return jsonResponse({ ok: true }, 200, { "Set-Cookie": cookie });
      }

      if (method === "POST" && pathname === "/api/telegram/webhook") {
        const expectedSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
        if (expectedSecret) {
          const provided = request.headers.get("x-telegram-bot-api-secret-token");
          if (provided !== expectedSecret) {
            return jsonResponse({ ok: false, error: "Secret inválido." }, 403);
          }
        }
        const upd = await readJson(request);
        const handled = await handleTelegramWebhookCloud(sql, env, upd);
        return jsonResponse({ ok: true, handled });
      }

      // Gate de autenticação para todas as demais rotas /api/*
      const currentUser = await getAuthenticatedUser(request, env);
      if (!currentUser) {
        return jsonResponse(
          { ok: false, authRequired: true, error: "Autenticação necessária." },
          401,
        );
      }

      if (method === "GET" && pathname === "/api/overview") {
        const colonyId = url.searchParams.get("colonyId")?.trim() || undefined;
        const overview = await buildOverviewCloud(sql, env, colonyId);
        return jsonResponse(overview);
      }

      if (method === "POST" && pathname === "/api/orion/link-toggle") {
        const body = await readJson(request);
        const current = await getScreepsLinkEnabled(sql);
        const next = typeof body.enabled === "boolean" ? body.enabled : !current;
        await setScreepsLinkEnabled(sql, next);
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, screepsLinkEnabled: next, overview });
      }

      if (method === "POST" && pathname === "/api/sync") {
        // Executa apenas o sync nesta invocação (frontend busca /api/overview em seguida)
        // para nunca somar subrequests de sync + overview acima do limite de 50 do plano Free.
        const summary = await syncScreepsToNeon(sql, env);
        return jsonResponse({
          ok: true,
          summary,
          curiosityCreated: 0,
        });
      }

      if (method === "POST" && pathname === "/api/orion/curiosity/toggle") {
        const body = await readJson(request);
        const current = await getFreeCuriosityEnabled(sql);
        const next = typeof body.enabled === "boolean" ? body.enabled : !current;
        await setFreeCuriosityEnabled(sql, next);
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, freeCuriosityEnabled: next, overview });
      }

      if (method === "POST" && pathname === "/api/orion/curiosity/reflect") {
        const pre = await buildOverviewCloud(sql, env);
        const colonyId = pre.activeColony ? String(pre.activeColony.id) : null;
        if (!colonyId) {
          return jsonResponse({ ok: false, error: "Nenhuma colônia sincronizada." }, 400);
        }
        const reflection = await runAuthenticCuriosityReflectionCloud(sql, env, colonyId, {
          force: true,
        });
        const overview = await buildOverviewCloud(sql, env, colonyId);
        return jsonResponse({ ok: true, reflection, overview });
      }

      if (method === "POST" && pathname === "/api/orion/curiosity/scan") {
        const pre = await buildOverviewCloud(sql, env);
        const colonyId = pre.activeColony ? String(pre.activeColony.id) : null;
        const scan = colonyId
          ? await scanCuriosityCloud(sql, env, colonyId)
          : { created: 0, telegramSent: 0 };
        const overview = await buildOverviewCloud(sql, env, colonyId ?? undefined);
        return jsonResponse({
          ok: true,
          created: scan.created,
          telegramSent: scan.telegramSent,
          overview,
        });
      }

      if (method === "POST" && pathname === "/api/orion/questions/decide") {
        const body = await readJson(request);
        const questionId = typeof body.questionId === "string" ? body.questionId.trim() : "";
        const rawAction = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
        if (
          !questionId ||
          (rawAction !== "approve" && rawAction !== "defer" && rawAction !== "reject")
        ) {
          return jsonResponse({ ok: false, error: "Parâmetros inválidos." }, 400);
        }
        const result = await decideQuestionCloud(sql, env, questionId, rawAction);
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, result, overview });
      }

      if (method === "POST" && pathname === "/api/orion/questions/mark-applied") {
        const body = await readJson(request);
        const questionId = typeof body.questionId === "string" ? body.questionId.trim() : "";
        if (!questionId) {
          return jsonResponse({ ok: false, error: "Informe questionId válido." }, 400);
        }
        const result = await markQuestionAppliedCloud(sql, questionId);
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, result, overview });
      }

      if (method === "POST" && pathname === "/api/orion/questions/purge-pending") {
        const purged = await purgePendingQuestionsSilentCloud(sql);
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, purged, overview });
      }

      if (method === "POST" && pathname === "/api/orion/mentor") {
        const body = await readJson(request);
        const message = typeof body.message === "string" ? body.message.trim() : "";
        const colonyId = typeof body.colonyId === "string" ? body.colonyId.trim() : undefined;
        if (!message) {
          return jsonResponse({ ok: false, error: "Digite uma orientação para o ORION." }, 400);
        }
        const result = await mentorOrionCloud(sql, env, colonyId, message, "WEB");
        const overview = await buildOverviewCloud(sql, env, colonyId);
        return jsonResponse({ ok: true, result, overview });
      }

      if (method === "POST" && pathname === "/api/orion/neural/train") {
        const result = await trainNeuralPolicyOnRealDataCloud(sql);
        return jsonResponse({ ok: true, result });
      }

      if (method === "GET" && pathname === "/api/worlds/status") {
        const worlds = await getWorldRunsCloud(sql);
        return jsonResponse({ ok: true, worlds });
      }

      if (method === "POST" && pathname === "/api/worlds/paper-trading/run") {
        const body = await readJson(request);
        const symbol = typeof body.symbol === "string" ? body.symbol : "BTCUSDT";
        const useLiveBinance = body.useLiveBinance === true;
        const result = await runPaperTradingWorldCloud(sql, { symbol, useLiveBinance });
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, result, overview });
      }

      if (method === "POST" && pathname === "/api/orion/roi/evaluate") {
        const pre = await buildOverviewCloud(sql, env);
        const colonyId = pre.activeColony ? String(pre.activeColony.id) : null;
        const result = colonyId
          ? await evaluateKnowledgeRoiCloud(sql, colonyId)
          : { evaluated: 0, validated: 0 };
        const overview = await buildOverviewCloud(sql, env, colonyId ?? undefined);
        return jsonResponse({ ok: true, result, overview });
      }

      if (method === "POST" && pathname === "/api/proposals/decide") {
        const body = await readJson(request);
        const proposalId = typeof body.proposalId === "string" ? body.proposalId.trim() : "";
        const rawAction = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
        if (
          !proposalId ||
          (rawAction !== "approve" &&
            rawAction !== "reject" &&
            rawAction !== "standby" &&
            rawAction !== "discard")
        ) {
          return jsonResponse({ ok: false, error: "Parâmetros inválidos." }, 400);
        }
        const result = await decideProposalCloud(sql, env, proposalId, rawAction);
        const overview = await buildOverviewCloud(sql, env);
        return jsonResponse({ ok: true, result, overview });
      }

      if (method === "POST" && pathname === "/api/deploy/mmo") {
        return jsonResponse(
          {
            ok: false,
            error:
              "O envio de código local (dist/main.js) é feito pelo computador via SCREEPS_WORLD_DeployMMO.bat.",
          },
          400,
        );
      }

      return jsonResponse({ ok: false, error: `Rota não encontrada: ${method} ${pathname}` }, 404);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonResponse({ ok: false, error: message }, 500);
    }
  },

  /**
   * Pulmão 24/7 na Cloudflare (Cron Trigger: a cada 60 segundos).
   * Roda mesmo com o PC desligado!
   */
  async scheduled(
    _event: ScheduledEvent,
    env: OrionCloudEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    if (!env.DATABASE_URL?.trim() || !env.SCREEPS_MMO_TOKEN?.trim()) {
      return;
    }
    const sql = neon(env.DATABASE_URL);
    ctx.waitUntil(
      (async () => {
        const linkEnabled = await getScreepsLinkEnabled(sql);
        if (!linkEnabled) {
          return;
        }
        const summary = await syncScreepsToNeon(sql, env);
        // Cooldown de 5 min por sala/tipo no Telegram para evitar spam de alertas repetidos
        const sentKinds = new Set<string>();
        for (const ev of summary.criticalEvents) {
          const dedupKey = `ALERT_${summary.room}_${ev.kind}`;
          if (sentKinds.has(dedupKey)) continue;
          sentKinds.add(dedupKey);

          let shouldSend = true;
          try {
            const lastAlert = (await sql`
              SELECT "updatedAt" FROM "OrionSetting" WHERE "key" = ${dedupKey} LIMIT 1
            `) as Array<{ updatedAt: string }>;
            if (
              lastAlert.length > 0 &&
              Date.now() - new Date(lastAlert[0].updatedAt).getTime() < 5 * 60 * 1000
            ) {
              shouldSend = false;
            }
          } catch {
            // tabela ainda não existe
          }
          if (!shouldSend) continue;

          const details = `Sala ${summary.room} · Tick #${ev.tick} · ${JSON.stringify(ev.payload).slice(0, 220)}`;
          await sendTelegramAlertCloud(
            env,
            ev.kind,
            details,
            ev.kind === "POLICY_ROLLED_BACK" ? "WARNING" : "CRITICAL",
          ).catch(() => false);
          await sql`
            INSERT INTO "OrionSetting" ("key", "value", "updatedAt")
            VALUES (${dedupKey}, ${String(ev.tick)}, NOW())
            ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = NOW()
          `.catch(() => null);
        }
        await scanCuriosityCloud(sql, env, summary.colonyId).catch(() => null);
        await runAuthenticCuriosityReflectionCloud(sql, env, summary.colonyId).catch(() => null);
        await evaluateActiveExperimentsCloud(sql, env, summary.colonyId).catch(() => null);
        await evaluateKnowledgeRoiCloud(sql, summary.colonyId).catch(() => null);
      })(),
    );
  },
};
