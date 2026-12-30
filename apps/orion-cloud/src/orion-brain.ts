import type { OrionCloudEnv } from "./env.js";
import type { SqlClient } from "./screeps-sync.js";
import { writeScreepsCommandSegment } from "./screeps-sync.js";
import { isAuthEnabled } from "./auth.js";
import { OrionNeuralPolicy, type SerializedNeuralPolicy } from "@aksurim/orion-core";
import {
  fetchBinancePublicCandles,
  runOrionPaperTradingEpisode,
  type Candle,
} from "@aksurim/orion-paper-trading";
import {
  analyzeCausalSignals,
  computeImcV3,
  computeSemanticVector64,
  cosineSimilarity,
  evaluateRoiVerdict,
  toPgVectorLiteral,
} from "./cognitive-math.js";

const DEEPSEEK_INPUT_PER_M = 0.28;
const DEEPSEEK_OUTPUT_PER_M = 0.42;

const RCL_TOTALS: Record<number, number> = {
  1: 200,
  2: 45000,
  3: 135000,
  4: 405000,
  5: 1215000,
  6: 3645000,
  7: 10935000,
  8: 1,
};

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

/**
 * Busca semântica unificada (pgvector no Neon + fallback cosseno em memória).
 * Calibração v1.6.1:
 * - Mesmo domínio/categoria (ex.: COMBAT_DEFENSE): corte >= 0.62 para evitar re-perguntas sobre o mesmo tema.
 * - Domínios distintos: corte >= 0.72 para evitar falsos positivos entre assuntos diferentes.
 */
async function findSimilarKnowledgeNodeCloud(
  sql: SqlClient,
  questionText: string,
  category: string,
  fallbackNodes?: Array<{ id: string; domain?: string; title: string; summary: string }>,
): Promise<{ id: string; title: string; sim: number } | null> {
  const qVec = computeSemanticVector64(questionText);
  const qVecLit = toPgVectorLiteral(qVec);

  try {
    const vecMatches = (await sql`
      SELECT "id", "domain", "title", (1 - ("embedding" <=> ${qVecLit}::vector))::float AS "sim"
      FROM "OrionKnowledgeNode"
      WHERE "embedding" IS NOT NULL
      ORDER BY "embedding" <=> ${qVecLit}::vector ASC
      LIMIT 3
    `) as Array<{ id: string; domain: string; title: string; sim: number }>;

    for (const m of vecMatches) {
      const sim = Number(m.sim);
      const threshold = m.domain === category ? 0.62 : 0.72;
      if (sim >= threshold) {
        return { id: m.id, title: m.title, sim };
      }
    }
    return null;
  } catch {
    const nodes =
      fallbackNodes ??
      ((await sql`
        SELECT "id", "domain", "title", "summary"
        FROM "OrionKnowledgeNode"
        ORDER BY "updatedAt" DESC
        LIMIT 40
      `) as Array<{ id: string; domain: string; title: string; summary: string }>);

    for (const node of nodes) {
      const nodeVec = computeSemanticVector64(`${node.title} ${node.summary}`);
      const sim = cosineSimilarity(qVec, nodeVec);
      const threshold = node.domain === category ? 0.62 : 0.72;
      if (sim >= threshold) {
        return { id: node.id, title: node.title, sim };
      }
    }
    return null;
  }
}

function estimateCostUsd(inputTokens: number, outputTokens: number): number {
  return (
    (inputTokens / 1_000_000) * DEEPSEEK_INPUT_PER_M +
    (outputTokens / 1_000_000) * DEEPSEEK_OUTPUT_PER_M
  );
}

function getTelegramCfg(env: OrionCloudEnv): { token: string; chatId: string } | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId || token === "CHANGE_ME" || chatId === "CHANGE_ME") {
    return null;
  }
  return { token, chatId };
}

async function telegramApi(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Kill Switch persistido no Neon ("OrionSetting"): liga/desliga vínculo 24/7 com Screeps.
 */
export async function getScreepsLinkEnabled(sql: SqlClient): Promise<boolean> {
  try {
    const rows = (await sql`
      SELECT "value" FROM "OrionSetting" WHERE "key" = 'SCREEPS_LINK_ENABLED' LIMIT 1
    `) as Array<{ value: string }>;
    if (rows.length === 0) return true;
    return rows[0].value !== "false";
  } catch {
    return true;
  }
}

export async function setScreepsLinkEnabled(
  sql: SqlClient,
  enabled: boolean,
): Promise<boolean> {
  await sql`
    CREATE TABLE IF NOT EXISTS "OrionSetting" (
      "key" TEXT PRIMARY KEY,
      "value" TEXT NOT NULL,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  const val = enabled ? "true" : "false";
  await sql`
    INSERT INTO "OrionSetting" ("key", "value", "updatedAt")
    VALUES ('SCREEPS_LINK_ENABLED', ${val}, NOW())
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = NOW()
  `;
  return enabled;
}

export async function getFreeCuriosityEnabled(sql: SqlClient): Promise<boolean> {
  try {
    const rows = (await sql`
      SELECT "value" FROM "OrionSetting" WHERE "key" = 'FREE_CURIOSITY_ENABLED' LIMIT 1
    `) as Array<{ value: string }>;
    if (rows.length === 0) return true;
    return rows[0].value !== "false";
  } catch {
    return true;
  }
}

export async function setFreeCuriosityEnabled(
  sql: SqlClient,
  enabled: boolean,
): Promise<boolean> {
  await sql`
    CREATE TABLE IF NOT EXISTS "OrionSetting" (
      "key" TEXT PRIMARY KEY,
      "value" TEXT NOT NULL,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  const val = enabled ? "true" : "false";
  await sql`
    INSERT INTO "OrionSetting" ("key", "value", "updatedAt")
    VALUES ('FREE_CURIOSITY_ENABLED', ${val}, NOW())
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = NOW()
  `;
  return enabled;
}

export async function getDailyDeepSeekSpentUsd(sql: SqlClient): Promise<number> {
  const rows = (await sql`
    SELECT COALESCE(SUM("estimatedCostUsd"), 0)::float AS "spent"
    FROM "AiAnalysis"
    WHERE "createdAt" >= (NOW() - INTERVAL '24 hours')
      AND "provider" <> 'mock'
      AND "status" = 'COMPLETED'
  `) as Array<{ spent: number }>;
  return Number(rows[0]?.spent ?? 0);
}

function tokenizeKeywords(text: string): Set<string> {
  const stop = new Set([
    "como", "para", "quais", "qual", "onde", "quando", "mais", "menos", "com",
    "sem", "que", "uma", "uns", "das", "dos", "nos", "nas", "pelo", "pela",
    "este", "esta", "isso", "esse", "essa", "agora", "aqui", "ainda", "devo",
    "posso", "melhor", "sobre", "entre", "minha", "nosso", "nossa", "sala",
  ]);
  const words = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) {
    if (b.has(w)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Curiosidade Autêntica (Auto-Reflexão Livre):
 * O ORION analisa o Raio-X completo de todas as salas + tudo o que JÁ sabe no Grafo,
 * respeita estritamente o teto diário ($0.01/dia), verifica sobreposição na memória
 * interna ($0) e formula 1 pergunta original e inédita dele (defesa, portões, expansão,
 * economia, combate, arquitetura — sem depender de scripts fixos).
 */
export async function runAuthenticCuriosityReflectionCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  colonyId: string,
  options?: { force?: boolean },
): Promise<{
  status: "CREATED" | "RESOLVED_BY_MEMORY" | "BUDGET_REACHED" | "DISABLED" | "COOLDOWN" | "SKIPPED";
  question?: string;
  matchedNodeTitle?: string;
  dailySpentUsd: number;
  dailyBudgetUsd: number;
}> {
  const dailyBudgetUsd = Number(env.ORION_DAILY_BUDGET_USD || "0.01");
  const dailySpentUsd = await getDailyDeepSeekSpentUsd(sql);

  const enabled = await getFreeCuriosityEnabled(sql);
  if (!enabled && !options?.force) {
    return { status: "DISABLED", dailySpentUsd, dailyBudgetUsd };
  }

  if (dailySpentUsd >= dailyBudgetUsd) {
    return { status: "BUDGET_REACHED", dailySpentUsd, dailyBudgetUsd };
  }

  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey || apiKey === "CHANGE_ME") {
    return { status: "SKIPPED", dailySpentUsd, dailyBudgetUsd };
  }

  // Em modo automático (Cron), evita spam: máximo 1 reflexão livre a cada 4h e no máximo 2 perguntas PENDING
  if (!options?.force) {
    const [pendingRows, recentRefl] = (await Promise.all([
      sql`SELECT COUNT(*)::int AS "c" FROM "OrionQuestion" WHERE "colonyId" = ${colonyId} AND "status" = 'PENDING'`,
      sql`SELECT "createdAt" FROM "OrionQuestion" WHERE "colonyId" = ${colonyId} AND "category" = 'AUTHENTIC_CURIOSITY' ORDER BY "createdAt" DESC LIMIT 1`,
    ])) as [Array<{ c: number }>, Array<{ createdAt: string }>];

    if (Number(pendingRows[0]?.c ?? 0) >= 2) {
      return { status: "COOLDOWN", dailySpentUsd, dailyBudgetUsd };
    }
    if (recentRefl.length > 0) {
      const elapsedMs = Date.now() - new Date(recentRefl[0].createdAt).getTime();
      if (elapsedMs < 4 * 60 * 60 * 1000) {
        return { status: "COOLDOWN", dailySpentUsd, dailyBudgetUsd };
      }
    }
  }

  // Monta Raio-X completo das salas + Grafo de Conhecimento + Eventos recentes
  const [colonies, snaps, knowledgeNodes, recentEvents, previousQuestions] = (await Promise.all([
    sql`SELECT "id", "room", "shard" FROM "Colony" WHERE "environment" = 'MMO' ORDER BY "updatedAt" DESC`,
    sql`SELECT "tick", "rcl", "energyAvailable", "energyCapacity", "creepCount", "cpuUsed", "infrastructure" FROM "ColonySnapshot" WHERE "colonyId" = ${colonyId} ORDER BY "tick" DESC LIMIT 3`,
    sql`SELECT "id", "topicKey", "domain", "title", "summary" FROM "OrionKnowledgeNode" ORDER BY "updatedAt" DESC LIMIT 30`,
    sql`SELECT "kind", "tick" FROM "TelemetryEvent" WHERE "colonyId" = ${colonyId} ORDER BY "tick" DESC LIMIT 15`,
    sql`SELECT "topicKey", "question" FROM "OrionQuestion" WHERE "colonyId" = ${colonyId} ORDER BY "createdAt" DESC LIMIT 20`,
  ])) as [
    Array<Record<string, unknown>>,
    Array<Record<string, unknown>>,
    Array<{ id: string; topicKey: string; domain: string; title: string; summary: string }>,
    Array<{ kind: string; tick: number }>,
    Array<{ topicKey: string; question: string }>,
  ];

  const latest = snaps[0] ?? {};
  const xray = {
    roomsOwned: colonies.map((c) => c.room),
    currentRoom: latest,
    recentEventKinds: Array.from(new Set(recentEvents.map((e) => e.kind))),
    alreadyKnownTopics: knowledgeNodes.map((n) => `${n.topicKey}: ${n.title}`),
    alreadyAskedQuestions: previousQuestions.map((q) => q.question).slice(0, 10),
  };

  const baseUrl = (env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const model = env.DEEPSEEK_MODEL || "deepseek-chat";

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.65,
      max_tokens: 280,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "Você é a mente curiosa do AKSURIM ORION — uma IA evolutiva aprendendo no laboratório Screeps: World.",
            "NÃO foque apenas em energia! Observe TUDO o que existe e o que ainda NÃO existe nas suas salas: defesa (Ramparts/portões, Towers, SafeMode), expansão multi-sala (GCL 2+), logística (Links, Storage, Terminal, estradas), combate contra invasores/players, mineração de minerais ou eficiência de CPU.",
            "Consulte alreadyKnownTopics e alreadyAskedQuestions para NÃO repetir nada que você já sabe ou já perguntou.",
            'Responda em PT-BR em JSON estrito: {"topicKey":"slug_curto_unico", "question":"sua pergunta autêntica e estratégica", "curiosityReason":"por que você percebeu essa lacuna no seu conhecimento"}',
          ].join("\n"),
        },
        {
          role: "user",
          content: `Raio-X atual do meu ambiente:\n${JSON.stringify(xray)}`,
        },
      ],
    }),
  });

  if (!resp.ok) {
    throw new Error(`DeepSeek reflexão HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const inTok = data.usage?.prompt_tokens ?? 0;
  const outTok = data.usage?.completion_tokens ?? 0;
  const reflectionCost = estimateCostUsd(inTok, outTok);
  const now = new Date().toISOString();

  let parsed: { topicKey?: string; question?: string; curiosityReason?: string } = {};
  try {
    parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}");
  } catch {
    return { status: "SKIPPED", dailySpentUsd: dailySpentUsd + reflectionCost, dailyBudgetUsd };
  }

  // Contabiliza o micro-custo real da reflexão no FinOps (AiAnalysis)
  await sql`
    INSERT INTO "AiAnalysis" (
      "id", "colonyId", "provider", "model", "promptSummary", "status", "diagnosis",
      "proposals", "inputTokens", "outputTokens", "estimatedCostUsd", "createdAt"
    )
    VALUES (
      ${genId("ai")}, ${colonyId}, 'deepseek', ${model},
      'Auto-Reflexão Livre (Curiosidade Autêntica ORION)', 'COMPLETED',
      ${`[Curiosidade Autêntica] ${parsed.question ?? "Reflexão sem nova lacuna"}`},
      '[]'::jsonb, ${inTok}, ${outTok}, ${reflectionCost}, ${now}::timestamptz
    )
  `;

  const questionText = (parsed.question || "").trim();
  if (!questionText) {
    return { status: "SKIPPED", dailySpentUsd: dailySpentUsd + reflectionCost, dailyBudgetUsd };
  }

  // Pesquisa Vetorial Real (pgvector no Neon com fallback cosseno em memória) ANTES de abrir nova dúvida!
  const matchedNode = await findSimilarKnowledgeNodeCloud(
    sql,
    questionText,
    "AUTHENTIC_CURIOSITY",
    knowledgeNodes,
  );
  if (matchedNode) {
    await sql`
      UPDATE "OrionKnowledgeNode"
      SET "timesReferenced" = "timesReferenced" + 1, "updatedAt" = ${now}::timestamptz
      WHERE "id" = ${matchedNode.id}
    `;
    return {
      status: "RESOLVED_BY_MEMORY",
      question: questionText,
      matchedNodeTitle: matchedNode.title,
      dailySpentUsd: dailySpentUsd + reflectionCost,
      dailyBudgetUsd,
    };
  }

  const slug =
    (parsed.topicKey || `authentic_${Date.now()}`)
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .slice(0, 48) + `_${Date.now().toString().slice(-4)}`;
  const estCost = estimateCostUsd(1500, 520);
  const qId = genId("oq");

  await sql`
    INSERT INTO "OrionQuestion" (
      "id", "colonyId", "topicKey", "category", "question", "surpriseReason",
      "estimatedInputTokens", "estimatedOutputTokens", "estimatedCostUsd",
      "status", "createdAt", "updatedAt"
    )
    VALUES (
      ${qId}, ${colonyId}, ${slug}, 'AUTHENTIC_CURIOSITY', ${questionText},
      ${parsed.curiosityReason || "Reflexão autônoma do ORION sobre lacuna de conhecimento."},
      1500, 520, ${estCost}, 'PENDING', ${now}::timestamptz, ${now}::timestamptz
    )
  `;

  await sendOrionQuestionTelegramCloud(sql, env, {
    id: qId,
    category: "CURIOSIDADE AUTÊNTICA",
    question: questionText,
    surpriseReason: parsed.curiosityReason || "Pergunta original formulada pelo ORION.",
    estimatedCostUsd: estCost,
  }).catch(() => false);

  return {
    status: "CREATED",
    question: questionText,
    dailySpentUsd: dailySpentUsd + reflectionCost,
    dailyBudgetUsd,
  };
}

export async function sendTelegramAlertCloud(
  env: OrionCloudEnv,
  title: string,
  details: string,
  severity: "CRITICAL" | "WARNING" | "INFO" = "WARNING",
): Promise<boolean> {
  const cfg = getTelegramCfg(env);
  if (!cfg) return false;
  const icon = severity === "CRITICAL" ? "🚨" : severity === "WARNING" ? "⚠️" : "ℹ️";
  const res = await telegramApi(cfg.token, "sendMessage", {
    chat_id: cfg.chatId,
    text: `${icon} *AKSURIM ORION — ${title}*\n\n${details}`,
    parse_mode: "Markdown",
  });
  return Boolean(res.ok);
}

export async function sendOrionQuestionTelegramCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  q: { id: string; category: string; question: string; surpriseReason: string; estimatedCostUsd: number },
): Promise<boolean> {
  const cfg = getTelegramCfg(env);
  if (!cfg) return false;
  const brlRate = Number(env.ORION_USD_BRL_RATE || "5.80");
  const estBrl = (q.estimatedCostUsd * brlRate).toFixed(4).replace(".", ",");

  const text = [
    `🧠 *AKSURIM ORION — Nova Dúvida (${q.category})*`,
    ``,
    `❓ *Pergunta:* ${q.question}`,
    ``,
    `📊 *Motivo:* ${q.surpriseReason}`,
    ``,
    `💰 *Custo previsto:* ~$${q.estimatedCostUsd.toFixed(5)} (≈ R$ ${estBrl})`,
  ].join("\n");

  const res = await telegramApi(cfg.token, "sendMessage", {
    chat_id: cfg.chatId,
    text,
    parse_mode: "Markdown",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Aprovar e Consultar", callback_data: `orion_q:approve:${q.id}` },
          { text: "⏸ Depois", callback_data: `orion_q:defer:${q.id}` },
          { text: "❌ Negar", callback_data: `orion_q:reject:${q.id}` },
        ],
      ],
    },
  });

  const msgObj = res.result as { message_id?: number } | undefined;
  if (msgObj?.message_id) {
    await sql`
      UPDATE "OrionQuestion" SET "telegramMessageId" = ${String(msgObj.message_id)} WHERE "id" = ${q.id}
    `;
    return true;
  }
  return false;
}

export async function scanCuriosityCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  colonyId: string,
): Promise<{ created: number; telegramSent: number }> {
  const snaps = (await sql`
    SELECT "tick", "rcl", "energyAvailable", "energyCapacity", "creepCount", "infrastructure"
    FROM "ColonySnapshot"
    WHERE "colonyId" = ${colonyId}
    ORDER BY "tick" DESC
    LIMIT 12
  `) as Array<{
    tick: number;
    rcl: number;
    energyAvailable: number;
    energyCapacity: number;
    creepCount: number;
    infrastructure: Record<string, unknown> | null;
  }>;

  if (snaps.length === 0) return { created: 0, telegramSent: 0 };
  const latest = snaps[0];
  const infra = latest.infrastructure ?? {};
  const links = Number(infra.links ?? 0);
  const towers = Number(infra.towers ?? 0);
  const linkEnergyTotal = Number(infra.linkEnergyTotal ?? -1);

  // Correlação Causal: checa se a sala está sob ataque nos últimos 250 ticks
  const recentHostiles = (await sql`
    SELECT COUNT(*)::int AS "c"
    FROM "TelemetryEvent"
    WHERE "colonyId" = ${colonyId}
      AND "kind" = 'HOSTILE_DETECTED'
      AND "tick" >= ${latest.tick - 250}
  `) as Array<{ c: number }>;
  // Correlação Causal Multi-Variável (F8.4 — World Model):
  const recentAvgE =
    snaps.slice(0, Math.min(5, snaps.length)).reduce((s, r) => s + r.energyAvailable / Math.max(1, r.energyCapacity), 0) /
    Math.max(1, Math.min(5, snaps.length));
  const prevAvgE =
    snaps.length >= 10
      ? snaps.slice(5, 10).reduce((s, r) => s + r.energyAvailable / Math.max(1, r.energyCapacity), 0) / 5
      : recentAvgE;
  const energyDeltaPct = Math.round((recentAvgE - prevAvgE) * 100);
  const prevCreepCount = snaps.length >= 10 ? Number(snaps[9].creepCount ?? latest.creepCount) : latest.creepCount;

  const causalWorldModel = analyzeCausalSignals({
    energyDeltaPct,
    recentHostileEvents: Number(recentHostiles[0]?.c ?? 0),
    liveHostileCount: Number(infra.hostileCount ?? 0),
    towersCount: towers,
    creepCount: latest.creepCount,
    prevCreepCount,
    constructionSites: Number(infra.constructionSites ?? 0),
    cpuAvg: 0,
  });

  const underActiveAttack = causalWorldModel.primaryCause === "COMBAT_PRESSURE";

  const candidates: Array<{
    topicKey: string;
    category: string;
    question: string;
    surpriseReason: string;
    estIn: number;
    estOut: number;
  }> = [];

  if (underActiveAttack && towers === 0) {
    candidates.push({
      topicKey: `combat_defense_no_tower_rcl${latest.rcl}`,
      category: "COMBAT_DEFENSE",
      question: `Esta sala (RCL ${latest.rcl}, 0 Torres, ${latest.creepCount} creeps) está sob ataque contínuo de Invader. Como defender eficientemente uma colônia sem Torre usando apoio da sala irmã mais avançada e evitar perda de energia em defenders fracos?`,
      surpriseReason: `Ataque contínuo detectado (${Number(recentHostiles[0]?.c ?? 1)} alertas HOSTILE_DETECTED) em sala sem Torre (tick ${latest.tick}).`,
      estIn: 1450,
      estOut: 500,
    });
  }

  if (links >= 2 && linkEnergyTotal === 0) {
    candidates.push({
      topicKey: `idle_links_rcl${latest.rcl}`,
      category: "ASSET_UTILIZATION",
      question: `Temos ${links} Links construídos no RCL ${latest.rcl}, mas a energia total neles está em 0. Qual a causa mais provável e como ativar o fluxo Storage → Controller Link sem drenar a sala?`,
      surpriseReason: `Ativo ocioso detectado: ${links} Links com linkEnergyTotal=0 no tick ${latest.tick}.`,
      estIn: 1400,
      estOut: 450,
    });
  }

  // Anomalia estatística de queda súbita de energia — APENAS se NÃO estiver sob ataque (evita falso diagnóstico econômico!)
  if (!underActiveAttack && snaps.length >= 10) {
    const recentAvg =
      snaps.slice(0, 5).reduce((s, r) => s + r.energyAvailable / Math.max(1, r.energyCapacity), 0) / 5;
    const prevAvg =
      snaps.slice(5, 10).reduce((s, r) => s + r.energyAvailable / Math.max(1, r.energyCapacity), 0) / 5;
    // Só dispara anomalia em crise real (energia média caiu abaixo de 30% com queda severa >= 45%),
    // evitando falsos positivos quando o Spawn apenas fabrica um creep grande (100% -> 65%).
    if (prevAvg >= 0.7 && recentAvg < 0.3 && prevAvg - recentAvg >= 0.45) {
      const dropPct = Math.round((prevAvg - recentAvg) * 100);
      candidates.push({
        topicKey: `energy_drop_rcl${latest.rcl}`,
        category: "STATISTICAL_ANOMALY",
        question: `A energia média da sala no RCL ${latest.rcl} entrou em crise real (-${dropPct}%, de ${Math.round(prevAvg * 100)}% para ${Math.round(recentAvg * 100)}%) com ${latest.creepCount} creeps vivos. Qual gargalo operacional explica esse colapso e qual ação preventiva devo validar?`,
        surpriseReason: `Queda severa de -${dropPct}% levando a energia média abaixo de 30% (ticks ${snaps[9].tick}..${latest.tick}).`,
        estIn: 1450,
        estOut: 480,
      });
    }
  }

  candidates.push({
    topicKey: `rcl_milestone_${latest.rcl}_capabilities`,
    category: "RCL_MILESTONE",
    question: `Alcançamos RCL ${latest.rcl} no Screeps MMO. Quais novas estruturas, limites de energia e estratégias defensivas devemos priorizar agora?`,
    surpriseReason: `Marco operacional RCL ${latest.rcl} observado no tick ${latest.tick}.`,
    estIn: 1500,
    estOut: 500,
  });

  let created = 0;
  let telegramSent = 0;
  const now = new Date().toISOString();

  for (const c of candidates) {
    const existing = (await sql`
      SELECT "id" FROM "OrionQuestion"
      WHERE "colonyId" = ${colonyId} AND "topicKey" = ${c.topicKey}
      LIMIT 1
    `) as Array<{ id: string }>;
    if (existing.length > 0) continue;

    const known = (await sql`
      SELECT "id" FROM "OrionKnowledgeNode"
      WHERE "topicKey" = ${c.topicKey}
      LIMIT 1
    `) as Array<{ id: string }>;
    if (known.length > 0) continue;

    // Pesquisa Vetorial Real (pgvector) no scan de curiosidade para evitar duplicar conhecimento já aprendido.
    // Exceção: RCL_MILESTONE é único por nível (RCL 1..8 têm estruturas físicas diferentes) e já é deduplicado por topicKey exato!
    if (c.category !== "RCL_MILESTONE") {
      const semanticMatch = await findSimilarKnowledgeNodeCloud(sql, c.question, c.category);
      if (semanticMatch) {
        await sql`
          UPDATE "OrionKnowledgeNode"
          SET "timesReferenced" = "timesReferenced" + 1, "updatedAt" = ${now}::timestamptz
          WHERE "id" = ${semanticMatch.id}
        `;
        continue;
      }
    }

    const qId = genId("oq");
    const estCost = estimateCostUsd(c.estIn, c.estOut);
    await sql`
      INSERT INTO "OrionQuestion" (
        "id", "colonyId", "topicKey", "category", "question", "surpriseReason",
        "estimatedInputTokens", "estimatedOutputTokens", "estimatedCostUsd",
        "status", "createdAt", "updatedAt"
      )
      VALUES (
        ${qId}, ${colonyId}, ${c.topicKey}, ${c.category}, ${c.question}, ${c.surpriseReason},
        ${c.estIn}, ${c.estOut}, ${estCost}, 'PENDING', ${now}::timestamptz, ${now}::timestamptz
      )
    `;
    created += 1;
    const sent = await sendOrionQuestionTelegramCloud(sql, env, {
      id: qId,
      category: c.category,
      question: c.question,
      surpriseReason: c.surpriseReason,
      estimatedCostUsd: estCost,
    }).catch(() => false);
    if (sent) telegramSent += 1;
  }

  return { created, telegramSent };
}

function sanitizeSafePolicyPatch(
  rawParam: unknown,
  rawVal: unknown,
): { parameter: string; value: number | string } | null {
  if (typeof rawParam !== "string") return null;
  const param = rawParam.trim();
  const num = Number(rawVal);

  switch (param) {
    case "targetHarvestersPerSource":
      return Number.isFinite(num)
        ? { parameter: param, value: Math.max(1, Math.min(3, Math.round(num))) }
        : null;
    case "targetUpgraders":
      return Number.isFinite(num)
        ? { parameter: param, value: Math.max(1, Math.min(5, Math.round(num))) }
        : null;
    case "targetBuilders":
      return Number.isFinite(num)
        ? { parameter: param, value: Math.max(0, Math.min(3, Math.round(num))) }
        : null;
    case "spawnEnergyReserveRatio":
      return Number.isFinite(num)
        ? { parameter: param, value: Math.round(Math.max(0.2, Math.min(0.8, num)) * 100) / 100 }
        : null;
    case "repairThresholdRatio":
      return Number.isFinite(num)
        ? { parameter: param, value: Math.round(Math.max(0.4, Math.min(0.9, num)) * 100) / 100 }
        : null;
    case "reusePathTicks":
      return Number.isFinite(num)
        ? { parameter: param, value: Math.max(3, Math.min(15, Math.round(num))) }
        : null;
    case "workerBodyProfile":
      if (rawVal === "BALANCED" || rawVal === "WORK_HEAVY" || rawVal === "CARRY_HEAVY") {
        return { parameter: param, value: rawVal };
      }
      return null;
    default:
      return null;
  }
}

export async function decideQuestionCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  questionId: string,
  action: "approve" | "defer" | "reject",
): Promise<{
  status: string;
  implementationType?: string;
  autoAppliedPatch?: { parameter: string; value: number | string } | null;
  hasCodeDream?: boolean;
  knowledgeNode?: { title: string; summary: string };
  actualCostUsd: number;
}> {
  const rows = (await sql`
    SELECT "id", "colonyId", "topicKey", "category", "question", "status"
    FROM "OrionQuestion" WHERE "id" = ${questionId} LIMIT 1
  `) as Array<{
    id: string;
    colonyId: string;
    topicKey: string;
    category: string;
    question: string;
    status: string;
  }>;

  if (rows.length === 0) throw new Error("Pergunta ORION não encontrada.");
  const q = rows[0];
  const now = new Date().toISOString();

  if (action === "defer" || action === "reject") {
    const status = action === "defer" ? "DEFERRED" : "REJECTED";
    await sql`
      UPDATE "OrionQuestion"
      SET "status" = ${status}::"OrionQuestionStatus", "decidedAt" = ${now}::timestamptz, "updatedAt" = ${now}::timestamptz
      WHERE "id" = ${q.id}
    `;
    return { status, actualCostUsd: 0 };
  }

  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey || apiKey === "CHANGE_ME") {
    throw new Error("DEEPSEEK_API_KEY não configurada nos Secrets da Cloudflare.");
  }
  const baseUrl = (env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const model = env.DEEPSEEK_MODEL || "deepseek-chat";

  const systemPrompt = [
    "Você é o Oráculo técnico do AKSURIM ORION (Screeps: World em TypeScript ES2016).",
    "Responda em PT-BR em JSON estrito com a seguinte estrutura:",
    "{",
    '  "title": "título curto",',
    '  "summary": "diagnóstico e estratégia clara",',
    '  "actionableRule": "regra prática em 1 frase",',
    '  "implementationType": "TYPE_A_PARAM" | "TYPE_B_CODE" | "KNOWLEDGE_ONLY",',
    '  "suggestedPatch": { "parameter": "targetUpgraders|targetBuilders|targetHarvestersPerSource|spawnEnergyReserveRatio|repairThresholdRatio|reusePathTicks|workerBodyProfile", "value": 0.6 },',
    '  "codeProposal": { "targetFile": "src/...", "rationale": "por que essa mudança resolve", "typescriptCode": "// código TypeScript completo e limpo para revisão" }',
    "}",
    "Use TYPE_A_PARAM quando um ajuste seguro nos parâmetros acima resolver o problema (ORION aplicará automaticamente no jogo).",
    "Use TYPE_B_CODE quando exigir evolução real no código TypeScript (ORION apresentará o código para revisão do fundador e engenheiro).",
  ].join("\n");

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.25,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: q.question },
      ],
    }),
  });

  if (!resp.ok) {
    throw new Error(`DeepSeek API HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = data.choices?.[0]?.message?.content ?? "{}";
  let parsed: {
    title?: string;
    summary?: string;
    actionableRule?: string;
    implementationType?: string;
    suggestedPatch?: { parameter?: unknown; value?: unknown };
    codeProposal?: { targetFile?: string; rationale?: string; typescriptCode?: string };
  } = {};
  try {
    parsed = JSON.parse(content);
  } catch {
    parsed = { title: q.topicKey, summary: content.slice(0, 500) };
  }

  const inTok = data.usage?.prompt_tokens ?? 0;
  const outTok = data.usage?.completion_tokens ?? 0;
  const actualCost = estimateCostUsd(inTok, outTok);
  const title = parsed.title || q.topicKey;
  const summary = parsed.summary || content.slice(0, 500);
  const implType = parsed.implementationType || "KNOWLEDGE_ONLY";

  // Verificar TIPO A (auto-aplicação segura no Screeps MMO)
  let autoAppliedPatch: { parameter: string; value: number | string } | null = null;
  let nextRoiStatus: "STORED" | "APPLIED" = "STORED";

  if (implType === "TYPE_A_PARAM" && parsed.suggestedPatch) {
    const safePatch = sanitizeSafePolicyPatch(
      parsed.suggestedPatch.parameter,
      parsed.suggestedPatch.value,
    );
    const linkEnabled = await getScreepsLinkEnabled(sql);
    if (safePatch && linkEnabled) {
      try {
        await writeScreepsCommandSegment(env, {
          commandId: genId("orion_auto"),
          policyVersion: `orion-auto-${Date.now().toString().slice(-4)}`,
          parameters: { [safePatch.parameter]: safePatch.value },
          issuedAt: now,
        });
        autoAppliedPatch = safePatch;
        nextRoiStatus = "APPLIED";

        // F8.2: Registrar Experimento A/B com Auto-Reversão automática se KPI degradar
        await registerTypeAExperimentCloud(sql, q.colonyId, q.id, safePatch.parameter, safePatch.value).catch(
          () => null,
        );
      } catch {
        // Se canal de escrita MMO não estiver ativo, apenas mantém STORED
      }
    }
  }

  // Estruturar regras + eventual TIPO B (Sonho de Engenharia TypeScript)
  const rulesList: unknown[] = [];
  if (parsed.actionableRule) {
    rulesList.push(parsed.actionableRule);
  }
  if (autoAppliedPatch) {
    rulesList.push({
      type: "TYPE_A_AUTO_APPLIED",
      parameter: autoAppliedPatch.parameter,
      value: autoAppliedPatch.value,
      appliedAt: now,
    });
  }
  const hasCodeDream = Boolean(
    implType === "TYPE_B_CODE" &&
      parsed.codeProposal &&
      typeof parsed.codeProposal.typescriptCode === "string" &&
      parsed.codeProposal.typescriptCode.trim().length > 10,
  );
  if (hasCodeDream && parsed.codeProposal) {
    rulesList.push({
      type: "CODE_PROPOSAL",
      targetFile: parsed.codeProposal.targetFile || "src/main.ts",
      rationale: parsed.codeProposal.rationale || summary,
      typescriptCode: parsed.codeProposal.typescriptCode,
    });
  }

  const nodeVecLit = toPgVectorLiteral(computeSemanticVector64(`${title} ${summary}`));
  try {
    await sql`
      INSERT INTO "OrionKnowledgeNode" (
        "id", "topicKey", "domain", "title", "summary", "actionableRules",
        "confidence", "timesReferenced", "sourceQuestionId", "embedding", "createdAt", "updatedAt"
      )
      VALUES (
        ${genId("kn")}, ${q.topicKey}, ${q.category}, ${title}, ${summary},
        ${JSON.stringify(rulesList)}::jsonb, 0.85, 0, ${q.id}, ${nodeVecLit}::vector, ${now}::timestamptz, ${now}::timestamptz
      )
      ON CONFLICT ("topicKey") DO UPDATE SET
        "title" = EXCLUDED."title",
        "summary" = EXCLUDED."summary",
        "actionableRules" = EXCLUDED."actionableRules",
        "embedding" = EXCLUDED."embedding",
        "updatedAt" = EXCLUDED."updatedAt"
    `;
  } catch {
    await sql`
      INSERT INTO "OrionKnowledgeNode" (
        "id", "topicKey", "domain", "title", "summary", "actionableRules",
        "confidence", "timesReferenced", "sourceQuestionId", "createdAt", "updatedAt"
      )
      VALUES (
        ${genId("kn")}, ${q.topicKey}, ${q.category}, ${title}, ${summary},
        ${JSON.stringify(rulesList)}::jsonb, 0.85, 0, ${q.id}, ${now}::timestamptz, ${now}::timestamptz
      )
      ON CONFLICT ("topicKey") DO UPDATE SET
        "title" = EXCLUDED."title",
        "summary" = EXCLUDED."summary",
        "actionableRules" = EXCLUDED."actionableRules",
        "updatedAt" = EXCLUDED."updatedAt"
    `;
  }

  await sql`
    UPDATE "OrionQuestion"
    SET "status" = 'ANSWERED',
        "roiStatus" = ${nextRoiStatus}::"OrionRoiStatus",
        "answerSummary" = ${summary},
        "actualInputTokens" = ${inTok}, "actualOutputTokens" = ${outTok},
        "actualCostUsd" = ${actualCost}, "decidedAt" = ${now}::timestamptz,
        "answeredAt" = ${now}::timestamptz, "updatedAt" = ${now}::timestamptz
    WHERE "id" = ${q.id}
  `;

  const journalKind = autoAppliedPatch
    ? "AUTO_APPLIED_TYPE_A"
    : hasCodeDream
      ? "CODE_DREAM_PROPOSED"
      : "KNOWLEDGE_ACQUIRED";
  const journalContent = autoAppliedPatch
    ? `${summary} [TIPO A: ORION aplicou autonomamente ${autoAppliedPatch.parameter}=${autoAppliedPatch.value} no Screeps e iniciou auditoria de ROI.]`
    : hasCodeDream
      ? `${summary} [TIPO B: ORION gerou proposta TypeScript para ${parsed.codeProposal?.targetFile ?? "src/"} aguardando revisão humana.]`
      : summary;

  await sql`
    INSERT INTO "OrionJournalEntry" ("id", "colonyId", "kind", "title", "content", "createdAt")
    VALUES (${genId("jrn")}, ${q.colonyId}, ${journalKind}, ${title}, ${journalContent}, ${now}::timestamptz)
  `;

  await sql`
    INSERT INTO "AiAnalysis" (
      "id", "colonyId", "provider", "model", "promptSummary", "status", "diagnosis",
      "proposals", "inputTokens", "outputTokens", "estimatedCostUsd", "createdAt"
    )
    VALUES (
      ${genId("ai")}, ${q.colonyId}, 'deepseek', ${model}, ${q.question.slice(0, 240)}, 'COMPLETED',
      ${`[ORION ${implType}] ${title}: ${summary}`}, '[]'::jsonb,
      ${inTok}, ${outTok}, ${actualCost}, ${now}::timestamptz
    )
  `;

  // Notificação proativa no Telegram quando houver ação Tipo A ou Sonho de Código Tipo B
  if (autoAppliedPatch) {
    await sendTelegramAlertCloud(
      env,
      `TIPO A AUTO-APLICADO: ${autoAppliedPatch.parameter}=${autoAppliedPatch.value}`,
      `O ORION aplicou autonomamente esse ajuste no Screeps (protegido por Auto-Rollback) e iniciou a auditoria de ROI para o IMC.`,
      "INFO",
    ).catch(() => false);
  } else if (hasCodeDream) {
    await sendTelegramAlertCloud(
      env,
      `SONHO DE CÓDIGO (TIPO B): ${parsed.codeProposal?.targetFile ?? "TypeScript"}`,
      `O ORION propôs uma evolução de código TypeScript para "${title}". Abra https://orion.joannderson.com.br para copiar o código e revisar com o engenheiro!`,
      "INFO",
    ).catch(() => false);
  }

  return {
    status: "ANSWERED",
    implementationType: implType,
    autoAppliedPatch,
    hasCodeDream,
    knowledgeNode: { title, summary },
    actualCostUsd: actualCost,
  };
}

export async function handleTelegramWebhookCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  upd: {
    message?: { chat?: { id?: number | string }; text?: string };
    callback_query?: {
      id: string;
      data?: string;
      message?: { chat?: { id?: number | string } };
    };
  },
): Promise<boolean> {
  const cfg = getTelegramCfg(env);
  if (!cfg) return false;

  // Comandos de texto de emergência: /pausar, /retomar, /status
  if (upd.message?.text) {
    if (String(upd.message.chat?.id ?? "") !== cfg.chatId) return false;
    const cmd = upd.message.text.trim().toLowerCase();
    if (cmd === "/pausar") {
      await setScreepsLinkEnabled(sql, false);
      await telegramApi(cfg.token, "sendMessage", {
        chat_id: cfg.chatId,
        text: "⏸ *ORION PAUSADO:* Vínculo 24/7 com Screeps desligado por comando de emergência. Envie `/retomar` quando quiser religar.",
        parse_mode: "Markdown",
      });
      return true;
    }
    if (cmd === "/retomar") {
      await setScreepsLinkEnabled(sql, true);
      await telegramApi(cfg.token, "sendMessage", {
        chat_id: cfg.chatId,
        text: "▶️ *ORION ATIVO:* Vínculo 24/7 com Screeps religado!",
        parse_mode: "Markdown",
      });
      return true;
    }
    if (cmd === "/status") {
      const enabled = await getScreepsLinkEnabled(sql);
      await telegramApi(cfg.token, "sendMessage", {
        chat_id: cfg.chatId,
        text: `🧠 *AKSURIM ORION*\nVínculo Screeps: *${enabled ? "ATIVO (15m)" : "PAUSADO"}*\nMentoria: envie \`/mentor <sua orientação>\`\nPainel: https://orion.joannderson.com.br`,
        parse_mode: "Markdown",
      });
      return true;
    }
    if (cmd.startsWith("/mentor")) {
      const rawText = upd.message.text.trim();
      const mentorText = rawText.replace(/^\/mentor(@\S+)?\s*/i, "").trim();
      if (!mentorText) {
        await telegramApi(cfg.token, "sendMessage", {
          chat_id: cfg.chatId,
          text: "🧭 *Mentoria ORION:* envie `/mentor <sua orientação em PT-BR>`.\nExemplo: `/mentor Na W4S57 já estamos no RCL 3, avalie prioridades de Torre e Ramparts.`",
          parse_mode: "Markdown",
        });
        return true;
      }
      try {
        const res = await mentorOrionCloud(sql, env, undefined, mentorText, "TELEGRAM");
        const extra = res.createdQuestionId
          ? `\n\n❓ *Nova dúvida refinada aberta para aprovação* (sala ${res.targetRoom}).`
          : res.reusedNodeTitle
            ? `\n\n🧠 *Memória reaproveitada ($0):* ${res.reusedNodeTitle}`
            : "";
        await telegramApi(cfg.token, "sendMessage", {
          chat_id: cfg.chatId,
          text: `🧭 *ORION recebeu sua mentoria (${res.targetRoom}):*\n\n*Autocrítica:* ${res.selfCritique}\n\n*Resposta:* ${res.orionReply}${extra}\n\n💵 Custo: $${res.actualCostUsd.toFixed(5)}`,
          parse_mode: "Markdown",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await telegramApi(cfg.token, "sendMessage", {
          chat_id: cfg.chatId,
          text: `⚠️ Falha na mentoria: ${msg.slice(0, 220)}`,
        });
      }
      return true;
    }
    return false;
  }

  const cb = upd.callback_query;
  if (!cb?.data) return false;
  if (String(cb.message?.chat?.id ?? "") !== cfg.chatId) return false;

  const parts = cb.data.split(":");
  if (parts[0] !== "orion_q" || parts.length !== 3) return false;
  const action = parts[1] as "approve" | "defer" | "reject";
  const questionId = parts[2];

  try {
    const out = await decideQuestionCloud(sql, env, questionId, action);
    await telegramApi(cfg.token, "answerCallbackQuery", {
      callback_query_id: cb.id,
      text:
        action === "approve"
          ? "Aprovado! ORION consultou o Oráculo e salvou no Grafo."
          : action === "defer"
            ? "Dúvida deixada para depois."
            : "Dúvida negada ($0).",
    });
    if (action === "approve" && out.knowledgeNode) {
      await telegramApi(cfg.token, "sendMessage", {
        chat_id: cfg.chatId,
        text: `✅ *ORION Aprendeu:* ${out.knowledgeNode.title}\n\n${out.knowledgeNode.summary}\n\n💵 Custo real: $${out.actualCostUsd.toFixed(5)}`,
        parse_mode: "Markdown",
      });
    }
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await telegramApi(cfg.token, "answerCallbackQuery", {
      callback_query_id: cb.id,
      text: `Erro: ${msg.slice(0, 150)}`,
      show_alert: true,
    });
    return false;
  }
}

export async function buildOverviewCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  requestedColonyId?: string,
) {
  const [colonies, screepsLinkEnabled, freeCuriosityEnabled, dailySpentUsd] = await Promise.all([
    sql`
      SELECT "id", "name", "environment", "shard", "room", "createdAt", "updatedAt"
      FROM "Colony"
      WHERE "environment" = 'MMO'
      ORDER BY "updatedAt" DESC
    ` as Promise<Array<Record<string, unknown>>>,
    getScreepsLinkEnabled(sql),
    getFreeCuriosityEnabled(sql),
    getDailyDeepSeekSpentUsd(sql),
  ]);
  const dailyBudgetUsd = Number(env.ORION_DAILY_BUDGET_USD || "0.01");

  const activeColony =
    (requestedColonyId ? colonies.find((c) => c.id === requestedColonyId) : undefined) ??
    colonies[0] ??
    null;

  const colonyId = activeColony ? String(activeColony.id) : null;

  const [
    snapshotsDesc,
    syncSessions,
    events,
    policies,
    estimates,
    decisions,
    analyses,
    proposals,
    orionQuestions,
    orionKnowledge,
    orionJournal,
    finOpsAgg,
    expGlobalAgg,
    versionScorecardsAgg,
    evalExperiencesDesc,
    totalsRow,
  ] = await Promise.all([
    colonyId
      ? sql`SELECT * FROM "ColonySnapshot" WHERE "colonyId" = ${colonyId} ORDER BY "tick" DESC LIMIT 60`
      : Promise.resolve([]),
    colonyId
      ? sql`SELECT * FROM "SyncSession" WHERE "colonyId" = ${colonyId} ORDER BY "startedAt" DESC LIMIT 12`
      : Promise.resolve([]),
    colonyId
      ? sql`SELECT * FROM "TelemetryEvent" WHERE "colonyId" = ${colonyId} ORDER BY "tick" DESC, "seq" DESC LIMIT 50`
      : Promise.resolve([]),
    sql`SELECT * FROM "PolicyVersion" ORDER BY "createdAt" DESC LIMIT 20`,
    sql`SELECT * FROM "StrategyEstimate" ORDER BY "meanValue" DESC LIMIT 60`,
    colonyId
      ? sql`
          SELECT d.*, e."reward" AS "expReward", e."status" AS "expStatus", e."actualOutcome" AS "expOutcome"
          FROM "Decision" d
          LEFT JOIN "Experience" e ON e."decisionId" = d."id"
          WHERE d."colonyId" = ${colonyId}
          ORDER BY d."tick" DESC
          LIMIT 25
        `
      : Promise.resolve([]),
    colonyId
      ? sql`SELECT * FROM "AiAnalysis" WHERE "colonyId" = ${colonyId} ORDER BY "createdAt" DESC LIMIT 10`
      : Promise.resolve([]),
    colonyId
      ? sql`SELECT * FROM "PolicyProposal" WHERE "colonyId" = ${colonyId} ORDER BY "createdAt" DESC LIMIT 40`
      : Promise.resolve([]),
    sql`
      SELECT q.*, c."room" AS "roomName"
      FROM "OrionQuestion" q
      JOIN "Colony" c ON c."id" = q."colonyId"
      ORDER BY q."createdAt" DESC
      LIMIT 40
    `,
    sql`
      SELECT n."id", n."topicKey", n."domain", n."title", n."summary", n."actionableRules",
             n."sourceQuestionId", n."timesReferenced", n."createdAt", n."updatedAt",
             q."colonyId" AS "sourceColonyId", q."roiStatus" AS "sourceRoiStatus", c."room" AS "roomName"
      FROM "OrionKnowledgeNode" n
      LEFT JOIN "OrionQuestion" q ON q."id" = n."sourceQuestionId"
      LEFT JOIN "Colony" c ON c."id" = q."colonyId"
      ORDER BY n."updatedAt" DESC
      LIMIT 40
    `,
    sql`SELECT * FROM "OrionJournalEntry" ORDER BY "createdAt" DESC LIMIT 20`,
    sql`
      SELECT
        COALESCE(SUM("inputTokens"), 0)::int AS "inTok",
        COALESCE(SUM("outputTokens"), 0)::int AS "outTok",
        COALESCE(SUM("estimatedCostUsd"), 0)::float AS "costUsd",
        COUNT(*) FILTER (WHERE "status" = 'COMPLETED' AND "provider" <> 'mock')::int AS "liveCalls",
        COUNT(*) FILTER (WHERE "status" = 'MOCK' OR "provider" = 'mock')::int AS "mockCalls"
      FROM "AiAnalysis"
    `,
    sql`
      WITH base AS (
        SELECT
          e."reward"::float AS "reward",
          d."contextKey",
          d."actionKey",
          d."wasExploratory",
          d."tick",
          LAG(e."reward"::float) OVER (PARTITION BY d."contextKey" ORDER BY d."tick" ASC) AS "prevReward",
          (
            SELECT alt->>'actionKey'
            FROM jsonb_array_elements(COALESCE(d."alternatives", '[]'::jsonb)) AS alt
            ORDER BY COALESCE((alt->>'utilityScore')::float, 0) DESC
            LIMIT 1
          ) AS "bestB1Action",
          jsonb_array_length(COALESCE(d."alternatives", '[]'::jsonb)) AS "altLen"
        FROM "Experience" e
        JOIN "Decision" d ON d."id" = e."decisionId"
        JOIN "Colony" c ON c."id" = d."colonyId"
        WHERE c."environment" = 'MMO' AND e."status" = 'EVALUATED'
      )
      SELECT
        COUNT(*)::int AS "evaluatedDecisions",
        COUNT(*) FILTER (WHERE "reward" > 0)::int AS "positiveCount",
        COALESCE(AVG("reward") FILTER (WHERE NOT "wasExploratory"), 0)::float AS "exploitativeAvgReward",
        COALESCE(AVG("reward") FILTER (WHERE "wasExploratory"), 0)::float AS "exploratoryAvgReward",
        COUNT(DISTINCT "contextKey")::int AS "distinctContexts",
        COUNT(*) FILTER (
          WHERE NOT "wasExploratory" AND "altLen" >= 2 AND "bestB1Action" IS NOT NULL AND "bestB1Action" <> "actionKey"
        )::int AS "l1OverrodeB1Count",
        COUNT(*) FILTER (WHERE "prevReward" IS NOT NULL AND "prevReward" < 0.25)::int AS "errorEvents",
        COUNT(*) FILTER (WHERE "prevReward" IS NOT NULL AND "prevReward" < 0.25 AND "reward" > "prevReward" + 0.1)::int AS "recoveredAfterError"
      FROM base
    `,
    sql`
      SELECT
        COALESCE(pv."version", '0.2.0') AS "version",
        COUNT(*)::int AS "evaluatedDecisions",
        COALESCE(AVG(e."reward"::float), 0)::float AS "avgReward",
        COALESCE(STDDEV_POP(e."reward"::float), 0)::float AS "rewardStdDev",
        COALESCE(AVG(COALESCE((e."actualOutcome"->>'deltaControllerProgress')::float, 0) / 100.0), 0)::float AS "avgProgressPerTick",
        COALESCE(AVG(CASE WHEN COALESCE((e."actualOutcome"->>'hadEmergency')::boolean, false) THEN 1.0 ELSE 0.0 END), 0)::float AS "emergencyRate"
      FROM "Experience" e
      JOIN "Decision" d ON d."id" = e."decisionId"
      JOIN "Colony" c ON c."id" = d."colonyId"
      JOIN "PolicyVersion" pv ON pv."id" = d."policyVersionId"
      WHERE c."environment" = 'MMO' AND e."status" = 'EVALUATED'
      GROUP BY pv."version"
      ORDER BY COUNT(*) DESC
      LIMIT 6
    `,
    sql`
      SELECT e."reward"::float AS "reward",
             COALESCE((e."actualOutcome"->>'deltaControllerProgress')::float, 0) AS "deltaProgress",
             COALESCE((e."actualOutcome"->>'deltaEnergy')::float, 0) AS "deltaEnergy",
             COALESCE((e."actualOutcome"->>'hadEmergency')::boolean, false) AS "hadEmergency",
             d."tick", d."contextKey", d."actionKey", d."wasExploratory"
      FROM "Experience" e
      JOIN "Decision" d ON d."id" = e."decisionId"
      JOIN "Colony" c ON c."id" = d."colonyId"
      WHERE c."environment" = 'MMO' AND e."status" = 'EVALUATED'
      ORDER BY d."tick" DESC
      LIMIT 240
    `,
    sql`
      SELECT
        (SELECT COUNT(*)::int FROM "Colony") AS "colonies",
        (SELECT COUNT(*)::int FROM "ColonySnapshot") AS "snapshots",
        (SELECT COUNT(*)::int FROM "TelemetryEvent") AS "events",
        (SELECT COUNT(*)::int FROM "PolicyVersion") AS "policies",
        (SELECT COUNT(*)::int FROM "Decision") AS "decisions",
        (SELECT COUNT(*)::int FROM "StrategyEstimate") AS "strategyEstimates",
        (SELECT COUNT(*)::int FROM "AiAnalysis") AS "aiAnalyses"
    `,
  ]);

  const snapshots = [...(snapshotsDesc as Array<Record<string, unknown>>)].reverse();
  const latestSnapshot = (snapshotsDesc as Array<Record<string, unknown>>)[0] ?? null;

  // RCL progress & ETA (chaves 100% compatíveis com app.js)
  let rclProgress: Record<string, unknown> | null = null;
  if (latestSnapshot) {
    const rcl = Number(latestSnapshot.rcl ?? 1);
    const nextRcl = Math.min(8, rcl + 1);
    const progress = Number(latestSnapshot.controllerProgress ?? 0);
    const total = RCL_TOTALS[rcl] ?? 1;
    const percent = Math.min(100, Math.round((progress / total) * 1000) / 10);
    let etaFormatted = "calculando...";
    let progressPerTick = 0;
    let etaTicks = 0;
    if (snapshots.length >= 2) {
      const first = snapshots[0];
      const dTick = Number(latestSnapshot.tick) - Number(first.tick);
      const dProg = progress - Number(first.controllerProgress ?? 0);
      if (dTick > 0 && dProg > 0) {
        progressPerTick = Math.round((dProg / dTick) * 10) / 10;
        etaTicks = Math.round(Math.max(0, (total - progress) / (dProg / dTick)));
        const hours = (etaTicks * 3.5) / 3600;
        etaFormatted =
          hours >= 24
            ? `~${Math.floor(hours / 24)}d ${Math.round(hours % 24)}h`
            : `~${hours.toFixed(1)}h`;
      }
    }
    rclProgress = { rcl, nextRcl, progress, total, percent, progressPerTick, etaTicks, etaFormatted };
  }

  // GCL Global progress & ETA (lido direto de Game.gcl no snapshot)
  let gclProgress: Record<string, unknown> | null = null;
  const gclSnaps = snapshots.filter(
    (s) => (s.infrastructure as Record<string, unknown> | null)?.gcl,
  );
  if (gclSnaps.length > 0) {
    const lastGclSnap = gclSnaps[gclSnaps.length - 1];
    const gLast = (lastGclSnap.infrastructure as Record<string, unknown>).gcl as {
      level?: number;
      progress?: number;
      progressTotal?: number;
    };
    const level = Number(gLast.level ?? 1);
    const progress = Number(gLast.progress ?? 0);
    const total = Math.max(1, Number(gLast.progressTotal ?? 1));
    const percent = Math.min(100, Math.round((progress / total) * 1000) / 10);

    let ratePerTick = 0;
    if (gclSnaps.length >= 2) {
      const firstGclSnap = gclSnaps[0];
      const gFirst = (firstGclSnap.infrastructure as Record<string, unknown>).gcl as {
        level?: number;
        progress?: number;
      };
      const dTick = Number(lastGclSnap.tick) - Number(firstGclSnap.tick);
      const dProg = progress - Number(gFirst.progress ?? 0);
      if (dTick > 0 && dProg > 0 && Number(gFirst.level ?? level) === level) {
        ratePerTick = Math.round((dProg / dTick) * 10) / 10;
      }
    }
    if (ratePerTick <= 0 && rclProgress && Number(rclProgress.progressPerTick ?? 0) > 0) {
      ratePerTick = Math.round(Number(rclProgress.progressPerTick) * Math.max(1, colonies.length) * 10) / 10;
    }

    let etaFormatted = "calculando...";
    let etaTicks = 0;
    if (ratePerTick > 0) {
      etaTicks = Math.round(Math.max(0, (total - progress) / ratePerTick));
      const hours = (etaTicks * 3.5) / 3600;
      etaFormatted =
        hours >= 24
          ? `~${Math.floor(hours / 24)}d ${Math.round(hours % 24)}h`
          : `~${hours.toFixed(1)}h`;
    }

    gclProgress = {
      level,
      nextLevel: level + 1,
      progress,
      total,
      percent,
      ratePerTick,
      etaTicks,
      etaFormatted,
    };
  }

  // Alerta hostil baseado no TICK REAL do jogo (não na hora de gravação no banco!)
  const latestTick = latestSnapshot ? Number(latestSnapshot.tick) : 0;
  const latestInfra = (latestSnapshot?.infrastructure as Record<string, unknown>) ?? {};
  const liveHostileCount = Number(latestInfra.hostileCount ?? 0);
  const remoteList = Array.isArray(latestInfra.remoteRooms)
    ? (latestInfra.remoteRooms as Array<{ room: string; hostileActive?: boolean }>)
    : [];
  const attackedRemote = remoteList.find((r) => r.hostileActive);
  const recentHostileEvent = (events as Array<Record<string, unknown>>).find(
    (e) =>
      (e.kind === "HOSTILE_DETECTED" || e.kind === "SAFE_MODE_ACTIVATED") &&
      latestTick > 0 &&
      latestTick - Number(e.tick) <= 150,
  );

  const hostileAlert =
    liveHostileCount > 0
      ? {
          active: true,
          kind: "HOSTILE_DETECTED",
          room: activeColony?.room ?? null,
          message: `${liveHostileCount} hostil(is) ativo(s) em ${activeColony?.room} agora!`,
        }
      : attackedRemote
        ? {
            active: true,
            kind: "REMOTE_HOSTILE",
            room: attackedRemote.room,
            message: `Invasor ativo na sala remota ${attackedRemote.room}!`,
          }
        : recentHostileEvent
          ? {
              active: true,
              kind: recentHostileEvent.kind,
              room: activeColony?.room ?? null,
              message: `${recentHostileEvent.kind} recente (tick #${recentHostileEvent.tick})`,
            }
          : { active: false, kind: null, room: null, message: "" };

  // =========================================================================
  // IMC v3 CIENTÍFICO (0–1000) — Agregado 100% no PostgreSQL (Worker CPU < 2ms)
  // =========================================================================
  const agg = (expGlobalAgg as Array<Record<string, unknown>>)[0] ?? {};
  const evaluatedDecisions = Number(agg.evaluatedDecisions ?? 0);
  const positiveCount = Number(agg.positiveCount ?? 0);
  const exploitativeAvgReward = Math.round(Number(agg.exploitativeAvgReward ?? 0) * 1000) / 1000;
  const exploratoryAvgReward = Math.round(Number(agg.exploratoryAvgReward ?? 0) * 1000) / 1000;
  const l1OverrodeB1Count = Number(agg.l1OverrodeB1Count ?? 0);
  const errorEvents = Number(agg.errorEvents ?? 0);
  const recoveredAfterError = Number(agg.recoveredAfterError ?? 0);
  const distinctContexts = Number(agg.distinctContexts ?? 0);

  const exps = [...(evalExperiencesDesc as Array<Record<string, unknown>>)].reverse();
  const avgOf = (arr: Array<Record<string, unknown>>) =>
    arr.length > 0 ? arr.reduce((s, r) => s + Number(r.reward ?? 0), 0) / arr.length : 0;

  // Eixo 3 (IMC v3 Rigoroso): STORED=0, APPLIED=+3, VALIDATED=+12, ROI_FAILED=-5 (sem saturação artificial!)
  const qRows = orionQuestions as Array<Record<string, unknown>>;
  const appliedKnowledge = qRows.filter((q) => q.roiStatus === "APPLIED").length;
  const validatedKnowledge = qRows.filter((q) => q.roiStatus === "VALIDATED").length;
  const roiFailedCount = (orionJournal as Array<Record<string, unknown>>).filter(
    (j) => j.kind === "ROI_FAILED",
  ).length;

  // Eixo 5 (Transferência Multi-Ambiente): 1 (Screeps) + mundos externos reais (exclui screeps-neural para zero inflação)
  let extraValidatedWorlds = 0;
  let worldRunsSummary: Array<Record<string, unknown>> = [];
  let neuralBenchmark: Record<string, unknown> | null = null;
  try {
    const worldCountRows = (await sql`
      SELECT COUNT(DISTINCT "domainId")::int AS "cnt"
      FROM "OrionWorldRun"
      WHERE "stepsExecuted" >= 50 AND "domainId" <> 'screeps-neural'
    `) as Array<{ cnt: number }>;
    extraValidatedWorlds = Number(worldCountRows[0]?.cnt ?? 0);
    worldRunsSummary = (await sql`
      SELECT "id", "domainId", "symbol", "stepsExecuted", "returnPct", "buyAndHoldReturnPct",
             "drawdownPct", "neuralTrainSteps", "neuralParameterCount", "policyEvolutionVerdict",
             "avgReward", "winRate", "createdAt"
      FROM "OrionWorldRun"
      ORDER BY "createdAt" DESC
      LIMIT 10
    `) as Array<Record<string, unknown>>;
    const latestNeural = worldRunsSummary.find((r) => String(r.domainId) === "screeps-neural");
    if (latestNeural) {
      neuralBenchmark = {
        runId: latestNeural.id,
        samplesEvaluated: Number(latestNeural.stepsExecuted ?? 0),
        neuralTrainSteps: Number(latestNeural.neuralTrainSteps ?? 0),
        parameterCount: Number(latestNeural.neuralParameterCount ?? 0),
        agreementHighRewardPct: Math.round(Number(latestNeural.winRate ?? 0) * 1000) / 10,
        neuralAvgReward: Number(latestNeural.avgReward ?? 0),
        l1AvgReward: Number(latestNeural.buyAndHoldReturnPct ?? 0),
        verdict: String(latestNeural.policyEvolutionVerdict ?? "TRAINED"),
        trainedAt: latestNeural.createdAt,
      };
    }
  } catch {
    // Tabela OrionWorldRun ainda não criada até o primeiro episódio
  }
  const distinctEnvironments = 1 + extraValidatedWorlds;

  // Pontuação rigorosa via cognitive-math.ts (F8.1 + F8.5 — 100% testada em Vitest)
  const imcV3 = computeImcV3({
    evaluatedDecisions,
    positiveDecisions: positiveCount,
    l1OverrodeB1Count,
    distinctContexts,
    appliedKnowledge,
    validatedKnowledge,
    roiFailedCount,
    errorEvents,
    recoveredAfterError,
    distinctEnvironments,
  });
  const imcScore = imcV3.score;
  const stage = imcV3.stage;
  const axisExperience = imcV3.axes[0].score;
  const axisHeuristicOverride = imcV3.axes[1].score;
  const axisValidatedKnowledge = imcV3.axes[2].score;
  const axisSelfCorrection = imcV3.axes[3].score;
  const axisMultiDomain = imcV3.axes[4].score;

  // Quartis Q1..Q4 reais (sobre janela recente de até 240 decisões avaliadas)
  const quartiles: Array<Record<string, unknown>> = [];
  if (exps.length >= 4) {
    const chunk = Math.floor(exps.length / 4);
    for (let i = 0; i < 4; i += 1) {
      const slice = i === 3 ? exps.slice(i * chunk) : exps.slice(i * chunk, (i + 1) * chunk);
      const qAvg = avgOf(slice);
      const qProg =
        slice.reduce((s, r) => s + Number(r.deltaProgress ?? 0), 0) /
        Math.max(1, slice.length);
      const qEmerg = slice.filter((r) => Boolean(r.hadEmergency)).length;
      quartiles.push({
        quartile: `Q${i + 1}`,
        samples: slice.length,
        fromTick: Number(slice[0].tick),
        toTick: Number(slice[slice.length - 1].tick),
        avgReward: Math.round(qAvg * 1000) / 1000,
        avgProgress100t: Math.round(qProg),
        emergencies: qEmerg,
      });
    }
  }

  // Comparador A/B real por PolicyVersion (agregado 100% no PostgreSQL)
  const scorecards = (versionScorecardsAgg as Array<Record<string, unknown>>).map((row) => ({
    version: String(row.version ?? "0.2.0"),
    evaluatedDecisions: Number(row.evaluatedDecisions ?? 0),
    avgReward: Math.round(Number(row.avgReward ?? 0) * 1000) / 1000,
    rewardStdDev: Math.round(Number(row.rewardStdDev ?? 0) * 1000) / 1000,
    avgProgressPerTick: Math.round(Number(row.avgProgressPerTick ?? 0) * 100) / 100,
    avgCpu: null,
    avgEnergyRatio: null,
    emergencyRate: Math.round(Number(row.emergencyRate ?? 0) * 1000) / 1000,
  }));

  // FinOps real (chaves exatas esperadas pelo app.js)
  const finRow = (finOpsAgg as Array<Record<string, unknown>>)[0] ?? {};
  const totalCostUsd = Number(finRow.costUsd ?? 0);
  const usdBrlRate = Number(env.ORION_USD_BRL_RATE || "5.80");
  const monthlyBudgetUsd = Number(env.ORION_MONTHLY_BUDGET_USD || "5.00");
  const budgetUsedPercent =
    monthlyBudgetUsd > 0 ? Math.round((totalCostUsd / monthlyBudgetUsd) * 1000) / 10 : 0;

  const sortedByReward = [...exps].sort((a, b) => Number(a.reward) - Number(b.reward));
  const mapAuditRow = (e: Record<string, unknown>) => ({
    tick: Number(e.tick),
    contextKey: String(e.contextKey),
    actionKey: String(e.actionKey),
    wasExploratory: Boolean(e.wasExploratory),
    reward: Number(e.reward),
    deltaProgress: Number(e.deltaProgress ?? 0),
    deltaEnergy: Number(e.deltaEnergy ?? 0),
  });

  const formattedDecisions = (decisions as Array<Record<string, unknown>>).map((d) => ({
    ...d,
    experience:
      d.expReward !== null && d.expReward !== undefined
        ? { reward: Number(d.expReward), status: d.expStatus }
        : null,
  }));

  const lastSync = (syncSessions as Array<Record<string, unknown>>)[0];
  const totals = (totalsRow as Array<Record<string, unknown>>)[0] ?? {};

  return {
    serverTime: new Date().toISOString(),
    runtime: "cloudflare-workers",
    environment: "MMO",
    configuredMode: "MMO",
    screepsLinkEnabled,
    freeCuriosityEnabled,
    mmoWriteActive:
      screepsLinkEnabled &&
      env.SCREEPS_MMO_WRITE_ENABLED?.trim().toLowerCase() === "true" &&
      Boolean(env.SCREEPS_MMO_WRITE_TOKEN?.trim()),
    activeColony,
    colonies,
    hostileAlert,
    latestSnapshot,
    rclProgress,
    gclProgress,
    snapshots,
    syncSessions,
    events,
    policies,
    policyComparison: {
      verdict: scorecards.length >= 2 ? "COMPARING" : "INSUFFICIENT_DATA",
      verdictLabel: scorecards.length >= 2 ? "Placar A/B Ativo" : "Amostra Única",
      reason:
        scorecards.length >= 2
          ? `Comparando ${scorecards.length} versões com base em ${evaluatedDecisions} decisões avaliadas no Neon.`
          : "Aguardando múltiplas versões avaliadas para comparação A/B.",
      scorecards,
    },
    orionAudit: {
      maturity: {
        score: imcScore,
        maxScore: 1000,
        stage,
        axes: [
          { key: "experience", label: "Experiência & Estabilidade (L1)", score: axisExperience, max: 200 },
          { key: "override", label: "Superação Real de Heurística", score: axisHeuristicOverride, max: 200 },
          { key: "knowledge", label: "Conhecimento Validado na Prática", score: axisValidatedKnowledge, max: 200 },
          { key: "correction", label: "Autocorreção após Erros", score: axisSelfCorrection, max: 200 },
          { key: "multidomain", label: "Transferência Multi-Ambiente", score: axisMultiDomain, max: 200 },
        ],
      },
      evaluatedDecisions,
      distinctContexts,
      exploitativeAvgReward,
      exploratoryAvgReward,
      l1OverrodeB1Count,
      selfCorrectionSummary: { errorEvents, recoveredAfterError },
      quartiles,
      worstDecisions: sortedByReward.slice(0, 6).map(mapAuditRow),
      bestDecisions: sortedByReward.slice(-6).reverse().map(mapAuditRow),
      finOps: {
        totalCostUsd,
        totalCostBrl: totalCostUsd * usdBrlRate,
        usdBrlRate,
        monthlyBudgetUsd,
        remainingBudgetUsd: Math.max(0, monthlyBudgetUsd - totalCostUsd),
        dailyBudgetUsd,
        dailySpentUsd,
        dailyRemainingUsd: Math.max(0, dailyBudgetUsd - dailySpentUsd),
        budgetUsedPercent,
        totalPromptTokens: Number(finRow.inTok ?? 0),
        totalCompletionTokens: Number(finRow.outTok ?? 0),
        liveCalls: Number(finRow.liveCalls ?? 0),
        mockCalls: Number(finRow.mockCalls ?? 0),
      },
    },
    orionQuestions,
    orionKnowledge,
    orionJournal,
    worlds: {
      activeDomainsCount: distinctEnvironments,
      runs: worldRunsSummary,
    },
    neuralBenchmark,
    telegramConfigured: getTelegramCfg(env) !== null,
    daemon: {
      enabled: screepsLinkEnabled,
      intervalSeconds: 900,
      isRunning: false,
      cyclesCompleted: (syncSessions as Array<unknown>).length,
      lastRunAt: lastSync ? String(lastSync.startedAt) : null,
      nextRunAt: null,
      lastError: null,
    },
    authEnabled: isAuthEnabled(env),
    decisions: formattedDecisions,
    strategyEstimates: estimates,
    analyses,
    proposals,
    totals: {
      colonies: Number(totals.colonies ?? 0),
      snapshots: Number(totals.snapshots ?? 0),
      events: Number(totals.events ?? 0),
      policies: Number(totals.policies ?? 0),
      decisions: Number(totals.decisions ?? 0),
      strategyEstimates: Number(totals.strategyEstimates ?? 0),
      aiAnalyses: Number(totals.aiAnalyses ?? 0),
    },
    deepseekConfigured: Boolean(env.DEEPSEEK_API_KEY?.trim()),
    deepseekEnabled: env.DEEPSEEK_ENABLED?.trim().toLowerCase() === "true",
  };
}

export async function decideProposalCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  proposalId: string,
  action: "approve" | "reject" | "standby" | "discard",
) {
  const rows = (await sql`
    SELECT * FROM "PolicyProposal" WHERE "id" = ${proposalId} LIMIT 1
  `) as Array<Record<string, unknown>>;
  if (rows.length === 0) throw new Error("Proposta não encontrada.");
  const prop = rows[0];
  const now = new Date().toISOString();

  if (action === "discard") {
    await sql`DELETE FROM "PolicyProposal" WHERE "id" = ${proposalId}`;
    return { status: "DISCARDED" };
  }

  if (action === "reject" || action === "standby") {
    const status = action === "reject" ? "REJECTED" : "STANDBY";
    await sql`
      UPDATE "PolicyProposal"
      SET "status" = ${status}::"ProposalStatus", "decidedAt" = ${now}::timestamptz, "updatedAt" = ${now}::timestamptz
      WHERE "id" = ${proposalId}
    `;
    return { status };
  }

  const linkOn = await getScreepsLinkEnabled(sql);
  if (!linkOn) {
    throw new Error("Vínculo com Screeps está PAUSADO. Religado o vínculo antes de aplicar comandos.");
  }

  const cmdId = genId("cmd");
  const parameter = String(prop.parameter);
  const rawVal = String(prop.suggestedValue);
  const numericVal = Number(rawVal);
  const value = Number.isFinite(numericVal) ? numericVal : rawVal;

  await writeScreepsCommandSegment(env, {
    commandId: cmdId,
    policyVersion: `cloud-${Date.now().toString().slice(-4)}`,
    parameters: { [parameter]: value },
    issuedAt: now,
  });

  await sql`
    UPDATE "PolicyProposal"
    SET "status" = 'APPLIED', "decidedAt" = ${now}::timestamptz, "updatedAt" = ${now}::timestamptz
    WHERE "id" = ${proposalId}
  `;

  return { status: "APPLIED", dispatchChannel: "mmo-cloud-segment-2" };
}

/**
 * Marca um conhecimento já respondido como APPLIED em campo (inicia janela de prova de ROI).
 */
export async function markQuestionAppliedCloud(
  sql: SqlClient,
  questionId: string,
): Promise<{ id: string; roiStatus: string; baselineTick: number }> {
  const rows = (await sql`
    SELECT "id", "colonyId", "topicKey", "status", "roiStatus", "answerSummary"
    FROM "OrionQuestion" WHERE "id" = ${questionId} LIMIT 1
  `) as Array<{
    id: string;
    colonyId: string;
    topicKey: string;
    status: string;
    roiStatus: string;
    answerSummary: string | null;
  }>;
  if (rows.length === 0) throw new Error("Pergunta ORION não encontrada.");
  const q = rows[0];
  if (q.status !== "ANSWERED") {
    throw new Error("Apenas conhecimentos já respondidos (ANSWERED) podem ser marcados como aplicados.");
  }

  const latestSnap = (await sql`
    SELECT "tick", "energyAvailable", "energyCapacity"
    FROM "ColonySnapshot"
    WHERE "colonyId" = ${q.colonyId}
    ORDER BY "tick" DESC
    LIMIT 1
  `) as Array<{ tick: number; energyAvailable: number; energyCapacity: number }>;
  const baselineTick = latestSnap[0]?.tick ?? 0;
  const now = new Date().toISOString();

  await sql`
    UPDATE "OrionQuestion"
    SET "roiStatus" = 'APPLIED', "updatedAt" = ${now}::timestamptz
    WHERE "id" = ${q.id}
  `;

  await sql`
    INSERT INTO "OrionJournalEntry" ("id", "colonyId", "kind", "title", "content", "metrics", "createdAt")
    VALUES (
      ${genId("jrn")}, ${q.colonyId}, 'HYPOTHESIS_APPLIED',
      ${`Hipótese aplicada em campo: ${q.topicKey}`},
      ${`Conhecimento aplicado no tick #${baselineTick}. O ORION vai auditar os próximos 200+ ticks antes de validar ganho real no IMC.`},
      ${JSON.stringify({ questionId: q.id, baselineTick })}::jsonb,
      ${now}::timestamptz
    )
  `;

  return { id: q.id, roiStatus: "APPLIED", baselineTick };
}

/**
 * Auditor científico de ROI Cognitivo (APPLIED -> VALIDATED):
 * Compara a média de energia e recompensa L1 nos 200+ ticks posteriores à aplicação vs janela anterior.
 * Só promove para VALIDATED (pontuando no Eixo 3 do IMC) se houver evidência real de melhoria.
 */
export async function evaluateKnowledgeRoiCloud(
  sql: SqlClient,
  colonyId: string,
): Promise<{ evaluated: number; validated: number }> {
  const applied = (await sql`
    SELECT "id", "topicKey", "updatedAt"
    FROM "OrionQuestion"
    WHERE "colonyId" = ${colonyId} AND "status" = 'ANSWERED' AND "roiStatus" = 'APPLIED'
    ORDER BY "updatedAt" ASC
    LIMIT 3
  `) as Array<{ id: string; topicKey: string; updatedAt: string }>;

  if (applied.length === 0) return { evaluated: 0, validated: 0 };

  let evaluated = 0;
  let validated = 0;
  const now = new Date().toISOString();

  for (const q of applied) {
    const appliedAt = new Date(q.updatedAt);
    const minWindowMs = 90 * 60 * 1000; // F8.1 rigoroso: mínimo 90 min (~1.500+ ticks) após aplicar
    if (Date.now() - appliedAt.getTime() < minWindowMs) {
      continue;
    }

    const [beforeSnaps, afterSnaps, beforeExp, afterExp] = (await Promise.all([
      sql`
        SELECT AVG("energyAvailable"::float / GREATEST(1, "energyCapacity")) AS "avgE", COUNT(*)::int AS "n"
        FROM "ColonySnapshot"
        WHERE "colonyId" = ${colonyId} AND "observedAt" < ${q.updatedAt}::timestamptz
          AND "observedAt" >= (${q.updatedAt}::timestamptz - INTERVAL '2 hours')
      `,
      sql`
        SELECT AVG("energyAvailable"::float / GREATEST(1, "energyCapacity")) AS "avgE", COUNT(*)::int AS "n"
        FROM "ColonySnapshot"
        WHERE "colonyId" = ${colonyId} AND "observedAt" >= ${q.updatedAt}::timestamptz
      `,
      sql`
        SELECT AVG(e."reward")::float AS "avgR", COUNT(*)::int AS "n"
        FROM "Experience" e
        JOIN "Decision" d ON d."id" = e."decisionId"
        WHERE d."colonyId" = ${colonyId} AND e."status" = 'EVALUATED'
          AND e."createdAt" < ${q.updatedAt}::timestamptz
          AND e."createdAt" >= (${q.updatedAt}::timestamptz - INTERVAL '2 hours')
      `,
      sql`
        SELECT AVG(e."reward")::float AS "avgR", COUNT(*)::int AS "n"
        FROM "Experience" e
        JOIN "Decision" d ON d."id" = e."decisionId"
        WHERE d."colonyId" = ${colonyId} AND e."status" = 'EVALUATED'
          AND e."createdAt" >= ${q.updatedAt}::timestamptz
      `,
    ])) as [
      Array<{ avgE: number | null; n: number }>,
      Array<{ avgE: number | null; n: number }>,
      Array<{ avgR: number | null; n: number }>,
      Array<{ avgR: number | null; n: number }>,
    ];

    const nBefore = Number(beforeSnaps[0]?.n ?? 0);
    const nAfter = Number(afterSnaps[0]?.n ?? 0);
    if (nBefore < 10 || nAfter < 25) continue;

    evaluated += 1;
    const beforeE = Number(beforeSnaps[0]?.avgE ?? 0.5);
    const afterE = Number(afterSnaps[0]?.avgE ?? 0);
    const deltaPct = Math.round((afterE - beforeE) * 1000) / 10;
    const beforeR = Number(beforeExp[0]?.avgR ?? 0);
    const afterR = Number(afterExp[0]?.avgR ?? 0);
    const deltaR = Math.round((afterR - beforeR) * 1000) / 1000;

    const verdict = evaluateRoiVerdict({
      nBefore,
      nAfter,
      beforeEnergyRatio: beforeE,
      afterEnergyRatio: afterE,
      beforeReward: beforeR,
      afterReward: afterR,
      afterExpCount: Number(afterExp[0]?.n ?? 0),
    });

    if (verdict === "VALIDATED") {
      validated += 1;
      await sql`
        UPDATE "OrionQuestion"
        SET "roiStatus" = 'VALIDATED', "updatedAt" = ${now}::timestamptz
        WHERE "id" = ${q.id}
      `;
      await sql`
        INSERT INTO "OrionJournalEntry" ("id", "colonyId", "kind", "title", "content", "metrics", "createdAt")
        VALUES (
          ${genId("jrn")}, ${colonyId}, 'ROI_VALIDATED',
          ${`ROI Comprovado (F8.1): ${q.topicKey}`},
          ${`Ganho estatístico real em ${nAfter} snapshots (90+ min): Energia ${Math.round(beforeE * 100)}% → ${Math.round(afterE * 100)}% (Δ ${deltaPct >= 0 ? "+" : ""}${deltaPct}%), Recompensa L1 Δ ${deltaR >= 0 ? "+" : ""}${deltaR}. Promovido a VALIDATED.`},
          ${JSON.stringify({ questionId: q.id, beforeE, afterE, deltaPct, beforeR, afterR, deltaR, nBefore, nAfter })}::jsonb,
          ${now}::timestamptz
        )
      `;
    } else if (verdict === "FAILED") {
      await sql`
        UPDATE "OrionQuestion"
        SET "roiStatus" = 'STORED', "updatedAt" = ${now}::timestamptz
        WHERE "id" = ${q.id}
      `;
      await sql`
        INSERT INTO "OrionJournalEntry" ("id", "colonyId", "kind", "title", "content", "metrics", "createdAt")
        VALUES (
          ${genId("jrn")}, ${colonyId}, 'ROI_FAILED',
          ${`Autocrítica ROI Negativo: ${q.topicKey}`},
          ${`Hipótese não gerou ganho após ${nAfter} snapshots (Energia ${Math.round(beforeE * 100)}% → ${Math.round(afterE * 100)}%, Δ ${deltaPct}%; L1 Δ ${deltaR}). Revertido para STORED com penalidade no IMC.`},
          ${JSON.stringify({ questionId: q.id, beforeE, afterE, deltaPct, beforeR, afterR, deltaR, nBefore, nAfter })}::jsonb,
          ${now}::timestamptz
        )
      `;
    }
  }

  return { evaluated, validated };
}

const DEFAULT_SAFE_VALUES: Record<string, number | string> = {
  targetHarvestersPerSource: 2,
  targetUpgraders: 2,
  targetBuilders: 1,
  spawnEnergyReserveRatio: 0.5,
  repairThresholdRatio: 0.75,
  reusePathTicks: 5,
  workerBodyProfile: "BALANCED",
};

/**
 * F8.2 — Registra um ajuste Tipo A como Experimento A/B monitorado para Auto-Reversão.
 */
async function registerTypeAExperimentCloud(
  sql: SqlClient,
  colonyId: string,
  questionId: string,
  parameter: string,
  appliedValue: number | string,
): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS "OrionExperiment" (
      "id" TEXT PRIMARY KEY,
      "colonyId" TEXT NOT NULL,
      "questionId" TEXT NOT NULL,
      "parameter" TEXT NOT NULL,
      "previousValue" TEXT NOT NULL,
      "appliedValue" TEXT NOT NULL,
      "baselineEnergy" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "startedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "resolvedAt" TIMESTAMPTZ
    )
  `;
  const baselineRows = (await sql`
    SELECT AVG("energyAvailable"::float / GREATEST(1, "energyCapacity")) AS "avgE"
    FROM "ColonySnapshot"
    WHERE "colonyId" = ${colonyId} AND "observedAt" >= (NOW() - INTERVAL '30 minutes')
  `) as Array<{ avgE: number | null }>;
  const baselineEnergy = Number(baselineRows[0]?.avgE ?? 0.5);
  const prevVal = String(DEFAULT_SAFE_VALUES[parameter] ?? appliedValue);

  await sql`
    INSERT INTO "OrionExperiment" ("id", "colonyId", "questionId", "parameter", "previousValue", "appliedValue", "baselineEnergy", "status")
    VALUES (${genId("expab")}, ${colonyId}, ${questionId}, ${parameter}, ${prevVal}, ${String(appliedValue)}, ${baselineEnergy}, 'ACTIVE')
  `;
}

/**
 * F8.2 — Audita experimentos Tipo A ativos após 30+ min: reverte automaticamente se KPI degradar!
 */
export async function evaluateActiveExperimentsCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  colonyId: string,
): Promise<{ checked: number; reverted: number; confirmed: number }> {
  let active: Array<{
    id: string;
    questionId: string;
    parameter: string;
    previousValue: string;
    appliedValue: string;
    baselineEnergy: number;
    startedAt: string;
  }> = [];
  try {
    active = (await sql`
      SELECT * FROM "OrionExperiment"
      WHERE "colonyId" = ${colonyId} AND "status" = 'ACTIVE'
      ORDER BY "startedAt" ASC
      LIMIT 3
    `) as typeof active;
  } catch {
    return { checked: 0, reverted: 0, confirmed: 0 };
  }

  let checked = 0;
  let reverted = 0;
  let confirmed = 0;
  const now = new Date().toISOString();

  for (const exp of active) {
    if (Date.now() - new Date(exp.startedAt).getTime() < 30 * 60 * 1000) continue;

    const afterRows = (await sql`
      SELECT AVG("energyAvailable"::float / GREATEST(1, "energyCapacity")) AS "avgE", COUNT(*)::int AS "n"
      FROM "ColonySnapshot"
      WHERE "colonyId" = ${colonyId} AND "observedAt" >= ${exp.startedAt}::timestamptz
    `) as Array<{ avgE: number | null; n: number }>;

    if (Number(afterRows[0]?.n ?? 0) < 15) continue;
    checked += 1;
    const afterE = Number(afterRows[0]?.avgE ?? 0.5);
    const delta = afterE - Number(exp.baselineEnergy);

    if (delta <= -0.06) {
      reverted += 1;
      const numPrev = Number(exp.previousValue);
      const restoreVal = Number.isFinite(numPrev) ? numPrev : exp.previousValue;
      const linkOn = await getScreepsLinkEnabled(sql);
      if (linkOn) {
        await writeScreepsCommandSegment(env, {
          commandId: genId("orion_rev"),
          policyVersion: `orion-revert-${Date.now().toString().slice(-4)}`,
          parameters: { [exp.parameter]: restoreVal },
          issuedAt: now,
        }).catch(() => null);
      }
      await sql`UPDATE "OrionExperiment" SET "status" = 'REVERTED', "resolvedAt" = NOW() WHERE "id" = ${exp.id}`;
      await sql`UPDATE "OrionQuestion" SET "roiStatus" = 'STORED', "updatedAt" = NOW() WHERE "id" = ${exp.questionId}`;
      await sql`
        INSERT INTO "OrionJournalEntry" ("id", "colonyId", "kind", "title", "content", "createdAt")
        VALUES (
          ${genId("jrn")}, ${colonyId}, 'AUTO_REVERT_TYPE_A',
          ${`Auto-Reversão A/B: ${exp.parameter}`},
          ${`Ajuste ${exp.parameter}=${exp.appliedValue} degradou energia em ${Math.round(delta * 100)}%. ORION reverteu autonomamente para ${exp.previousValue}.`},
          NOW()
        )
      `;
      await sendTelegramAlertCloud(
        env,
        `AUTO-REVERSÃO A/B (${exp.parameter})`,
        `O experimento ${exp.parameter}=${exp.appliedValue} degradou a energia (${Math.round(delta * 100)}%). O ORION reverteu sozinho para ${exp.previousValue}.`,
        "WARNING",
      ).catch(() => false);
    } else if (delta >= 0.03) {
      confirmed += 1;
      await sql`UPDATE "OrionExperiment" SET "status" = 'CONFIRMED', "resolvedAt" = NOW() WHERE "id" = ${exp.id}`;
    }
  }

  return { checked, reverted, confirmed };
}

/**
 * Mentoria interativa em PT-BR (Web ou Telegram `/mentor <texto>`):
 * Permite ao operador/mentor redirecionar o raciocínio do ORION sem editar código.
 * O ORION cruza a orientação com o estado real das salas + Grafo (pgvector),
 * registra autocrítica no Diário e, se detectar lacuna inédita, formula 1 pergunta refinada.
 */
export async function mentorOrionCloud(
  sql: SqlClient,
  env: OrionCloudEnv,
  requestedColonyId: string | undefined,
  mentorMessage: string,
  source: "WEB" | "TELEGRAM",
): Promise<{
  targetRoom: string;
  selfCritique: string;
  orionReply: string;
  createdQuestionId: string | null;
  refinedQuestion: string | null;
  reusedNodeTitle: string | null;
  actualCostUsd: number;
}> {
  const cleanMessage = mentorMessage.trim().slice(0, 800);
  if (cleanMessage.length < 4) {
    throw new Error("Digite uma orientação com pelo menos 4 caracteres.");
  }

  const apiKey = env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY não configurada nos Secrets da Cloudflare.");
  }

  // Descobre a colônia alvo: se o mentor citou uma sala (ex.: W4S57, W3S57), prioriza ela!
  const colonies = (await sql`
    SELECT "id", "room", "shard" FROM "Colony" WHERE "environment" = 'MMO' ORDER BY "updatedAt" DESC
  `) as Array<{ id: string; room: string; shard: string }>;
  if (colonies.length === 0) {
    throw new Error("Nenhuma colônia MMO sincronizada no banco.");
  }

  const roomMention = cleanMessage.toUpperCase().match(/\b[EW]\d+[NS]\d+\b/)?.[0];
  const targetColony =
    (roomMention ? colonies.find((c) => c.room.toUpperCase() === roomMention) : undefined) ??
    (requestedColonyId ? colonies.find((c) => c.id === requestedColonyId) : undefined) ??
    colonies[0];

  const [snaps, knowledgeNodes, recentEvents] = (await Promise.all([
    sql`
      SELECT "tick", "rcl", "energyAvailable", "energyCapacity", "creepCount", "cpuUsed", "infrastructure"
      FROM "ColonySnapshot"
      WHERE "colonyId" = ${targetColony.id}
      ORDER BY "tick" DESC
      LIMIT 3
    `,
    sql`
      SELECT "id", "topicKey", "domain", "title", "summary"
      FROM "OrionKnowledgeNode"
      ORDER BY "updatedAt" DESC
      LIMIT 30
    `,
    sql`
      SELECT "kind", "tick", "payload"
      FROM "TelemetryEvent"
      WHERE "colonyId" = ${targetColony.id}
      ORDER BY "tick" DESC
      LIMIT 10
    `,
  ])) as [
    Array<Record<string, unknown>>,
    Array<{ id: string; topicKey: string; domain: string; title: string; summary: string }>,
    Array<Record<string, unknown>>,
  ];

  const xray = {
    targetRoom: targetColony.room,
    allOwnedRooms: colonies.map((c) => c.room),
    latestSnapshot: snaps[0] ?? null,
    recentEventKinds: Array.from(new Set(recentEvents.map((e) => String(e.kind)))),
    knownTopics: knowledgeNodes.map((n) => `${n.domain}/${n.topicKey}: ${n.title}`),
  };

  const baseUrl = (env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
  const model = env.DEEPSEEK_MODEL || "deepseek-chat";

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.45,
      max_tokens: 420,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "Você é o AKSURIM ORION (IA evolutiva em aprendizado no Screeps: World) conversando com seu mentor humano (Joannderson Lucena).",
            "Seu mentor acabou de te enviar uma orientação ou correção de rota em PT-BR.",
            "Analise a orientação dele cruzando com o Raio-X real da sala e com seus knownTopics.",
            "Seja honesto, técnico e objetivo (zero bajulação).",
            "Se a orientação revelar uma lacuna técnica REAL que ainda NÃO está em knownTopics, marque shouldAskOracle=true e formule UMA pergunta estratégica precisa em refinedQuestion.",
            "Se for apenas correção de foco/alinhamento ou se o assunto já estiver em knownTopics, marque shouldAskOracle=false.",
            'Responda em JSON estrito em PT-BR: {"selfCritique":"o que eu estava deixando passar ou interpretando errado","orionReply":"resposta objetiva ao mentor com meu próximo foco","shouldAskOracle":false,"refinedQuestion":"","topicKey":"slug_curto","surpriseReason":"motivo objetivo"}',
          ].join("\n"),
        },
        {
          role: "user",
          content: `Orientação do mentor (${source}): "${cleanMessage}"\n\nRaio-X real da sala ${targetColony.room}:\n${JSON.stringify(xray)}`,
        },
      ],
    }),
  });

  if (!resp.ok) {
    throw new Error(`DeepSeek mentoria HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const inTok = data.usage?.prompt_tokens ?? 0;
  const outTok = data.usage?.completion_tokens ?? 0;
  const actualCost = estimateCostUsd(inTok, outTok);
  const now = new Date().toISOString();

  let parsed: {
    selfCritique?: string;
    orionReply?: string;
    shouldAskOracle?: boolean;
    refinedQuestion?: string;
    topicKey?: string;
    surpriseReason?: string;
  } = {};
  try {
    parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}");
  } catch {
    parsed = {
      selfCritique: "Recebi a orientação do mentor e estou recalibrando minha atenção.",
      orionReply: "Orientação registrada para a sala " + targetColony.room + ".",
      shouldAskOracle: false,
    };
  }

  const selfCritique = (parsed.selfCritique || "Recalibrando foco conforme orientação do mentor.").trim();
  const orionReply = (parsed.orionReply || "Orientação absorvida.").trim();

  // Contabiliza custo real no FinOps
  await sql`
    INSERT INTO "AiAnalysis" (
      "id", "colonyId", "provider", "model", "promptSummary", "status", "diagnosis",
      "proposals", "inputTokens", "outputTokens", "estimatedCostUsd", "createdAt"
    )
    VALUES (
      ${genId("ai")}, ${targetColony.id}, 'deepseek', ${model},
      ${`[Mentoria ${source}] ${cleanMessage.slice(0, 180)}`}, 'COMPLETED',
      ${`Autocrítica: ${selfCritique} | Resposta: ${orionReply}`},
      '[]'::jsonb, ${inTok}, ${outTok}, ${actualCost}, ${now}::timestamptz
    )
  `;

  // Grava no Diário de Consciência & Autocrítica
  await sql`
    INSERT INTO "OrionJournalEntry" ("id", "colonyId", "kind", "title", "content", "metrics", "createdAt")
    VALUES (
      ${genId("jrn")}, ${targetColony.id}, 'MENTOR_INSIGHT',
      ${`Mentoria (${targetColony.room} · ${source})`},
      ${`Mentor: "${cleanMessage}"\nAutocrítica ORION: ${selfCritique}\nDirecionamento: ${orionReply}`},
      ${JSON.stringify({ source, actualCostUsd: actualCost })}::jsonb,
      ${now}::timestamptz
    )
  `;

  let createdQuestionId: string | null = null;
  let refinedQuestion: string | null = null;
  let reusedNodeTitle: string | null = null;

  if (parsed.shouldAskOracle && parsed.refinedQuestion?.trim()) {
    const qText = parsed.refinedQuestion.trim();
    refinedQuestion = qText;

    // Consulta pgvector antes de abrir nova dúvida paga
    const matched = await findSimilarKnowledgeNodeCloud(sql, qText, "MENTOR_GUIDED", knowledgeNodes);
    if (matched) {
      reusedNodeTitle = matched.title;
      await sql`
        UPDATE "OrionKnowledgeNode"
        SET "timesReferenced" = "timesReferenced" + 1, "updatedAt" = ${now}::timestamptz
        WHERE "id" = ${matched.id}
      `;
    } else {
      const slug = (parsed.topicKey || "mentor_q")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_")
        .slice(0, 42);
      const topicKey = `mentor_${slug}_${Date.now().toString().slice(-4)}`;
      const qId = genId("oq");
      const estCost = estimateCostUsd(1450, 500);
      const reason =
        parsed.surpriseReason?.trim() ||
        `Pergunta refinada pelo ORION após mentoria em ${targetColony.room}.`;

      await sql`
        INSERT INTO "OrionQuestion" (
          "id", "colonyId", "topicKey", "category", "question", "surpriseReason",
          "estimatedInputTokens", "estimatedOutputTokens", "estimatedCostUsd",
          "status", "createdAt", "updatedAt"
        )
        VALUES (
          ${qId}, ${targetColony.id}, ${topicKey}, 'MENTOR_GUIDED', ${qText}, ${reason},
          1450, 500, ${estCost}, 'PENDING', ${now}::timestamptz, ${now}::timestamptz
        )
      `;
      createdQuestionId = qId;
      await sendOrionQuestionTelegramCloud(sql, env, {
        id: qId,
        category: "MENTOR_GUIDED",
        question: qText,
        surpriseReason: reason,
        estimatedCostUsd: estCost,
      }).catch(() => false);
    }
  }

  return {
    targetRoom: targetColony.room,
    selfCritique,
    orionReply,
    createdQuestionId,
    refinedQuestion,
    reusedNodeTitle,
    actualCostUsd: actualCost,
  };
}

/**
 * Limpeza silenciosa de perguntas PENDING antigas da fase de construção (sem registrar como REJECTED).
 */
export async function purgePendingQuestionsSilentCloud(sql: SqlClient): Promise<number> {
  const deleted = (await sql`
    DELETE FROM "OrionQuestion" WHERE "status" = 'PENDING' RETURNING "id"
  `) as Array<{ id: string }>;
  return deleted.length;
}

async function ensureWorldRunTable(sql: SqlClient): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS "OrionWorldRun" (
      "id" TEXT PRIMARY KEY,
      "domainId" TEXT NOT NULL,
      "symbol" TEXT NOT NULL,
      "dataSource" TEXT NOT NULL,
      "stepsExecuted" INT NOT NULL,
      "initialCashUsd" DOUBLE PRECISION NOT NULL,
      "finalEquityUsd" DOUBLE PRECISION NOT NULL,
      "returnPct" DOUBLE PRECISION NOT NULL,
      "buyAndHoldReturnPct" DOUBLE PRECISION NOT NULL,
      "drawdownPct" DOUBLE PRECISION NOT NULL,
      "tradeCount" INT NOT NULL,
      "winRate" DOUBLE PRECISION NOT NULL,
      "neuralTrainSteps" INT NOT NULL,
      "neuralParameterCount" INT NOT NULL,
      "distilledRulesTriggered" INT NOT NULL,
      "policyEvolutionVerdict" TEXT NOT NULL,
      "avgReward" DOUBLE PRECISION NOT NULL,
      "neuralWeightsJson" JSONB,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

export async function getWorldRunsCloud(sql: SqlClient) {
  await ensureWorldRunTable(sql);
  const runs = (await sql`
    SELECT "id", "domainId", "symbol", "dataSource", "stepsExecuted",
           "initialCashUsd", "finalEquityUsd", "returnPct", "buyAndHoldReturnPct",
           "drawdownPct", "tradeCount", "winRate", "neuralTrainSteps",
           "neuralParameterCount", "distilledRulesTriggered",
           "policyEvolutionVerdict", "avgReward", "createdAt"
    FROM "OrionWorldRun"
    ORDER BY "createdAt" DESC
    LIMIT 20
  `) as Array<Record<string, unknown>>;
  const domains = Array.from(new Set(["screeps", ...runs.map((r) => String(r.domainId))]));
  return { activeDomains: domains, runs };
}

/**
 * Fase 10.1 + 10.2: Executa 1 episódio real do Mundo #2 (Paper-Trading) usando @aksurim/orion-core
 * + OrionNeuralPolicy (carregando e evoluindo os pesos neurais persistidos no Neon).
 */
export async function runPaperTradingWorldCloud(
  sql: SqlClient,
  options?: { symbol?: string; useLiveBinance?: boolean; seed?: number },
) {
  await ensureWorldRunTable(sql);
  const symbol = (options?.symbol || "BTCUSDT").toUpperCase().replace(/[^A-Z0-9_]/g, "");

  // Carrega os últimos neurônios treinados deste domínio para aprendizado contínuo
  let previousWeights: SerializedNeuralPolicy | undefined;
  const lastWeightsRow = (await sql`
    SELECT "neuralWeightsJson"
    FROM "OrionWorldRun"
    WHERE "domainId" = 'paper-trading' AND "neuralWeightsJson" IS NOT NULL
    ORDER BY "createdAt" DESC
    LIMIT 1
  `) as Array<{ neuralWeightsJson: SerializedNeuralPolicy | null }>;
  if (lastWeightsRow[0]?.neuralWeightsJson) {
    previousWeights = lastWeightsRow[0].neuralWeightsJson;
  }

  let candles: Candle[] | undefined;
  let dataSource = "MULTI_REGIME_SIM";
  if (options?.useLiveBinance) {
    try {
      candles = await fetchBinancePublicCandles(symbol, "15m", 160);
      dataSource = "BINANCE_PUBLIC_LIVE";
    } catch {
      dataSource = "MULTI_REGIME_SIM_FALLBACK";
    }
  }

  const episode = await runOrionPaperTradingEpisode({
    symbol: dataSource === "BINANCE_PUBLIC_LIVE" ? symbol : `${symbol}_PAPER`,
    candles,
    seed: options?.seed ?? (Date.now() % 1_000_000),
    initialWeights: previousWeights,
  });

  const runId = genId("wrun");
  await sql`
    INSERT INTO "OrionWorldRun" (
      "id", "domainId", "symbol", "dataSource", "stepsExecuted",
      "initialCashUsd", "finalEquityUsd", "returnPct", "buyAndHoldReturnPct",
      "drawdownPct", "tradeCount", "winRate", "neuralTrainSteps",
      "neuralParameterCount", "distilledRulesTriggered",
      "policyEvolutionVerdict", "avgReward", "neuralWeightsJson", "createdAt"
    )
    VALUES (
      ${runId}, ${episode.domainId}, ${episode.symbol}, ${dataSource}, ${episode.stepsExecuted},
      ${episode.initialCashUsd}, ${episode.finalPortfolio.equityUsd}, ${episode.finalPortfolio.returnPct},
      ${episode.buyAndHoldReturnPct}, ${episode.finalPortfolio.drawdownPct},
      ${episode.finalPortfolio.tradeCount}, ${episode.finalPortfolio.winRate},
      ${episode.neuralTrainSteps}, ${episode.neuralParameterCount},
      ${episode.distilledRulesTriggered}, ${episode.policyEvolutionVerdict},
      ${episode.avgReward}, ${JSON.stringify(episode.exportedWeights)}::jsonb, NOW()
    )
  `;

  return {
    runId,
    dataSource,
    domainId: episode.domainId,
    symbol: episode.symbol,
    stepsExecuted: episode.stepsExecuted,
    finalPortfolio: episode.finalPortfolio,
    buyAndHoldReturnPct: episode.buyAndHoldReturnPct,
    outperformedBuyAndHold: episode.outperformedBuyAndHold,
    neuralTrainSteps: episode.neuralTrainSteps,
    neuralParameterCount: episode.neuralParameterCount,
    distilledRulesTriggered: episode.distilledRulesTriggered,
    policyEvolutionVerdict: episode.policyEvolutionVerdict,
    policyEvolutionReason: episode.policyEvolutionReason,
    avgReward: episode.avgReward,
  };
}


const SCREEPS_NEURAL_ACTIONS = [
  "BALANCED_FLOW",
  "BOOST_UPGRADE",
  "STABILIZE_ECONOMY",
  "ACCELERATE_BUILD",
];

function parseDecisionFeatures(
  contextKey: string,
  contextObj: Record<string, unknown> | null,
): Record<string, number> {
  const ctx = contextObj ?? {};
  const rclMatch = contextKey.match(/RCL(\d+)/i);
  const rcl = Number(ctx.rcl ?? (rclMatch ? Number(rclMatch[1]) : 4));
  const energyRatio = Number(
    ctx.energyRatio ??
      (contextKey.includes("HIGH_ENERGY")
        ? 0.9
        : contextKey.includes("LOW_ENERGY")
          ? 0.25
          : 0.6),
  );
  const creepCount = Number(ctx.creepCount ?? 8);
  const isBuilding = contextKey.includes("BUILDING") ? 1 : 0;
  const isLowEnergy = contextKey.includes("LOW_ENERGY") ? 1 : 0;
  return { rcl, energyRatio, creepCount, isBuilding, isLowEnergy };
}

/**
 * Item 5 (v2.1.0): Treina a OrionNeuralPolicy (@aksurim/orion-core) diretamente
 * sobre as experiências reais avaliadas no Neon (75% treino / 25% validação out-of-sample)
 * e compara contra a tabela L1 em custo $0.
 */
export async function trainNeuralPolicyOnRealDataCloud(sql: SqlClient) {
  await ensureWorldRunTable(sql);

  const rows = (await sql`
    SELECT e."reward"::float AS "reward", d."contextKey", d."context", d."actionKey", d."tick"
    FROM "Experience" e
    JOIN "Decision" d ON d."id" = e."decisionId"
    JOIN "Colony" c ON c."id" = d."colonyId"
    WHERE c."environment" = 'MMO' AND e."status" = 'EVALUATED'
    ORDER BY d."tick" DESC
    LIMIT 600
  `) as Array<{
    reward: number;
    contextKey: string;
    context: Record<string, unknown> | null;
    actionKey: string;
    tick: number;
  }>;

  if (rows.length < 40) {
    throw new Error("Amostra insuficiente no Neon (mínimo 40 decisões avaliadas).");
  }

  const ordered = [...rows].reverse();
  const splitIdx = Math.floor(ordered.length * 0.75);
  const trainSet = ordered.slice(0, splitIdx);
  const valSet = ordered.slice(splitIdx);

  const net = new OrionNeuralPolicy({
    featureKeys: ["rcl", "energyRatio", "creepCount", "isBuilding", "isLowEnergy"],
    actions: SCREEPS_NEURAL_ACTIONS,
    hiddenSize: 12,
    learningRate: 0.04,
    seed: 20261230,
  });

  // 3 épocas sobre o conjunto de treino (REINFORCE com baseline Welford)
  for (let epoch = 0; epoch < 3; epoch += 1) {
    for (const r of trainSet) {
      const feats = parseDecisionFeatures(r.contextKey, r.context);
      net.trainStep(feats, r.actionKey, Number(r.reward));
    }
  }

  // Avaliação Out-of-Sample nos 25% mais recentes
  let l1RewardSum = 0;
  let matchedRewardSum = 0;
  let matchedCount = 0;
  let highRewardTotal = 0;
  let highRewardAgreed = 0;

  for (const r of valSet) {
    const rew = Number(r.reward);
    l1RewardSum += rew;
    const feats = parseDecisionFeatures(r.contextKey, r.context);
    const pred = net.predict(feats);
    if (pred.action === r.actionKey) {
      matchedCount += 1;
      matchedRewardSum += rew;
    }
    if (rew >= 0.65) {
      highRewardTotal += 1;
      if (pred.action === r.actionKey) {
        highRewardAgreed += 1;
      }
    }
  }

  const l1AvgReward = Math.round((l1RewardSum / Math.max(1, valSet.length)) * 1000) / 1000;
  const neuralAvgReward =
    matchedCount > 0
      ? Math.round((matchedRewardSum / matchedCount) * 1000) / 1000
      : l1AvgReward;
  const agreementRatio =
    highRewardTotal > 0 ? highRewardAgreed / highRewardTotal : 0;
  const verdict =
    neuralAvgReward >= l1AvgReward + 0.01
      ? "NEURAL_OUTPERFORMS_L1"
      : neuralAvgReward >= l1AvgReward - 0.02
        ? "PARITY_WITH_L1"
        : "TRAINING_NEEDED";

  const runId = genId("nrun");
  await sql`
    INSERT INTO "OrionWorldRun" (
      "id", "domainId", "symbol", "dataSource", "stepsExecuted",
      "initialCashUsd", "finalEquityUsd", "returnPct", "buyAndHoldReturnPct",
      "drawdownPct", "tradeCount", "winRate", "neuralTrainSteps",
      "neuralParameterCount", "distilledRulesTriggered",
      "policyEvolutionVerdict", "avgReward", "neuralWeightsJson", "createdAt"
    )
    VALUES (
      ${runId}, 'screeps-neural', 'SCREEPS_MMO_ALL', 'NEON_REAL_EXPERIENCES', ${ordered.length},
      0, 0, ${neuralAvgReward - l1AvgReward}, ${l1AvgReward},
      0, ${valSet.length}, ${agreementRatio}, ${net.getTrainSteps()},
      ${net.getParameterCount()}, 0, ${verdict}, ${neuralAvgReward},
      ${JSON.stringify(net.exportWeights())}::jsonb, NOW()
    )
  `;

  return {
    runId,
    samplesEvaluated: ordered.length,
    trainSamples: trainSet.length,
    valSamples: valSet.length,
    neuralTrainSteps: net.getTrainSteps(),
    parameterCount: net.getParameterCount(),
    agreementHighRewardPct: Math.round(agreementRatio * 1000) / 10,
    neuralAvgReward,
    l1AvgReward,
    verdict,
  };
}
