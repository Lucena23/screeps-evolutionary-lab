import type { PrismaClient } from "../generated/prisma/client.js";
import { buildOrionAuditReport } from "../analytics/ai-audit.js";

const DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions";
const DEFAULT_MODEL = "deepseek-chat";

// Preços de referência DeepSeek (US$ por 1M tokens)
const INPUT_COST_PER_M = 0.27;
const OUTPUT_COST_PER_M = 1.1;

export type OrionQuestionDecisionAction = "approve" | "reject" | "defer";

export interface CuriosityCandidate {
  topicKey: string;
  category: string;
  question: string;
  surpriseReason: string;
  surpriseScore: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
}

function estimateCost(inputTokens: number, outputTokens: number): number {
  const cost =
    (inputTokens / 1_000_000) * INPUT_COST_PER_M +
    (outputTokens / 1_000_000) * OUTPUT_COST_PER_M;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/**
 * Motor de Surpresa Epistêmica (custo $0):
 * Inspeciona snapshots, inventário de utilização e eventos reais para detectar
 * anomalias, ativos ociosos ("peso morto") e novos marcos que o ORION ainda não domina.
 */
export async function scanForCuriosityQuestions(
  prisma: PrismaClient,
  colonyId: string | null,
): Promise<{
  created: Array<{
    id: string;
    topicKey: string;
    category: string;
    question: string;
    surpriseReason: string;
    estimatedCostUsd: number;
  }>;
  resolvedByMemory: number;
}> {
  if (!colonyId) {
    return { created: [], resolvedByMemory: 0 };
  }

  const [colony, snapshotsDesc, recentEvents] = await Promise.all([
    prisma.colony.findUnique({ where: { id: colonyId } }),
    prisma.colonySnapshot.findMany({
      where: { colonyId },
      orderBy: { tick: "desc" },
      take: 60,
    }),
    prisma.telemetryEvent.findMany({
      where: { colonyId },
      orderBy: { tick: "desc" },
      take: 80,
    }),
  ]);

  if (!colony || snapshotsDesc.length < 4) {
    return { created: [], resolvedByMemory: 0 };
  }

  const latest = snapshotsDesc[0];
  const candidates: CuriosityCandidate[] = [];

  // 1. Detector de Ativos Ociosos ("Peso Morto" — inventário x utilização real)
  const recent10 = snapshotsDesc.slice(0, 10);
  const linksIdleSnaps = recent10.filter((s) => {
    const inf = s.infrastructure as Record<string, unknown> | null;
    const links = typeof inf?.links === "number" ? inf.links : 0;
    const linkEnergy =
      typeof inf?.linkEnergyTotal === "number" ? inf.linkEnergyTotal : 0;
    return links >= 2 && linkEnergy === 0;
  }).length;

  if (linksIdleSnaps >= 4) {
    const estIn = 1450;
    const estOut = 480;
    candidates.push({
      topicKey: `idle_links_rcl${latest.rcl}`,
      category: "IDLE_ASSET",
      question: `Tenho 2 Links construídos em ${colony.room} (RCL ${latest.rcl}), mas eles ficaram com 0 energia nos últimos ${linksIdleSnaps} snapshots. Quais são as causas mais comuns de Links ociosos no Screeps e qual é o fluxo ideal Storage -> Link -> Controller?`,
      surpriseReason: `Inventário detectou 2 Links ativos com 0 energia em ${linksIdleSnaps}/${recent10.length} snapshots recentes (ativo construído sem retorno operacional).`,
      surpriseScore: 0.88,
      estimatedInputTokens: estIn,
      estimatedOutputTokens: estOut,
      estimatedCostUsd: estimateCost(estIn, estOut),
    });
  }

  // 2. Surpresa Estatística de Desempenho (queda súbita de energia ou progresso > 25%)
  if (snapshotsDesc.length >= 24) {
    const recentWin = snapshotsDesc.slice(0, 12);
    const prevWin = snapshotsDesc.slice(12, 36);
    const avgRatio = (arr: typeof snapshotsDesc) =>
      arr.reduce(
        (sum, s) => sum + s.energyAvailable / Math.max(1, s.energyCapacity),
        0,
      ) / arr.length;

    const recentEnergy = avgRatio(recentWin);
    const prevEnergy = avgRatio(prevWin);
    if (prevEnergy > 0.4 && recentEnergy < prevEnergy * 0.72) {
      const dropPct = Math.round(((prevEnergy - recentEnergy) / prevEnergy) * 100);
      const estIn = 1550;
      const estOut = 500;
      candidates.push({
        topicKey: `energy_drop_rcl${latest.rcl}_${Math.floor(latest.tick / 2000)}`,
        category: "ANOMALY",
        question: `Minha energia média em ${colony.room} (RCL ${latest.rcl}) caiu ${dropPct}% de repente (${Math.round(prevEnergy * 100)}% -> ${Math.round(recentEnergy * 100)}%) sem emergência de spawn. Quais gargalos logísticos ou de população costumam causar essa queda no RCL ${latest.rcl}?`,
        surpriseReason: `Desvio estatístico de -${dropPct}% na energia média recente vs janela anterior (ticks ${recentWin[recentWin.length - 1].tick}..${latest.tick}).`,
        surpriseScore: 0.82,
        estimatedInputTokens: estIn,
        estimatedOutputTokens: estOut,
        estimatedCostUsd: estimateCost(estIn, estOut),
      });
    }
  }

  // 3. Marco de Novo RCL (curiosidade sobre novas estruturas, limites e oportunidades)
  if (latest.rcl >= 5) {
    const estIn = 1400;
    const estOut = 520;
    candidates.push({
      topicKey: `rcl_milestone_${latest.rcl}_capabilities`,
      category: "MILESTONE",
      question: `Atingi o RCL ${latest.rcl} em ${colony.room} (capacidade ${latest.energyCapacity} E). Quais são as maiores alavancas técnicas exclusivas do RCL ${latest.rcl} (estruturas, limites de armazenamento, defesa e logística) que devo dominar antes do RCL ${latest.rcl + 1}?`,
      surpriseReason: `Novo patamar RCL ${latest.rcl} observado em ${colony.room} sem nó de conhecimento consolidado na memória interna do ORION.`,
      surpriseScore: 0.78,
      estimatedInputTokens: estIn,
      estimatedOutputTokens: estOut,
      estimatedCostUsd: estimateCost(estIn, estOut),
    });
  }

  // 4. Combate contra Jogador Real (não-NPC Invader)
  const playerHostile = recentEvents.find((e) => {
    if (e.kind !== "HOSTILE_DETECTED") return false;
    const p = e.payload as Record<string, unknown> | null;
    const owner = typeof p?.owner === "string" ? p.owner : "Invader";
    return owner !== "Invader" && owner !== "Source Keeper";
  });
  if (playerHostile) {
    const p = playerHostile.payload as Record<string, unknown> | null;
    const owner = typeof p?.owner === "string" ? p.owner : "Jogador";
    const estIn = 1500;
    const estOut = 550;
    candidates.push({
      topicKey: `pvp_defense_vs_${owner.toLowerCase()}`,
      category: "COMBAT",
      question: `Fui atacado pelo jogador "${owner}" em ${colony.room} (RCL ${latest.rcl}, Tick ${playerHostile.tick}). Quais regras e táticas de defesa ativa (Ramparts, Towers, Defenders com boost e Safe Mode) são mais efetivas contra ataques PvP reais?`,
      surpriseReason: `Hostil de jogador real ("${owner}") detectado no Tick ${playerHostile.tick} — cenário inédito de PvP.`,
      surpriseScore: 0.96,
      estimatedInputTokens: estIn,
      estimatedOutputTokens: estOut,
      estimatedCostUsd: estimateCost(estIn, estOut),
    });
  }

  const created: Array<{
    id: string;
    topicKey: string;
    category: string;
    question: string;
    surpriseReason: string;
    estimatedCostUsd: number;
  }> = [];
  let resolvedByMemory = 0;

  for (const cand of candidates) {
    // PASSO 1 (custo $0): Consulta o Grafo de Conhecimento interno antes de pedir créditos
    const existingKnowledge = await prisma.orionKnowledgeNode.findUnique({
      where: { topicKey: cand.topicKey },
    });

    if (existingKnowledge) {
      await prisma.orionKnowledgeNode.update({
        where: { id: existingKnowledge.id },
        data: { timesReferenced: { increment: 1 } },
      });
      resolvedByMemory += 1;
      continue;
    }

    // Evita duplicar pergunta já existente (pendente, adiada ou respondida)
    const existingQuestion = await prisma.orionQuestion.findFirst({
      where: {
        colonyId,
        topicKey: cand.topicKey,
        status: { in: ["PENDING", "DEFERRED", "APPROVED", "ANSWERED"] },
      },
    });
    if (existingQuestion) {
      continue;
    }

    const saved = await prisma.orionQuestion.create({
      data: {
        colonyId,
        topicKey: cand.topicKey,
        category: cand.category,
        question: cand.question,
        surpriseReason: cand.surpriseReason,
        surpriseScore: cand.surpriseScore,
        estimatedInputTokens: cand.estimatedInputTokens,
        estimatedOutputTokens: cand.estimatedOutputTokens,
        estimatedCostUsd: cand.estimatedCostUsd,
        status: "PENDING",
      },
    });

    created.push({
      id: saved.id,
      topicKey: saved.topicKey,
      category: saved.category,
      question: saved.question,
      surpriseReason: saved.surpriseReason,
      estimatedCostUsd: saved.estimatedCostUsd,
    });
  }

  if (resolvedByMemory > 0) {
    await prisma.orionJournalEntry.create({
      data: {
        colonyId,
        kind: "SELF_CRITIQUE",
        title: `Memória interna economizou ${resolvedByMemory} consulta(s) ao DeepSeek`,
        content: `Durante a varredura de curiosidade, ${resolvedByMemory} dúvida(s) já estavam consolidadas no Grafo de Conhecimento do ORION e foram resolvidas a custo $0.`,
      },
    });
  }

  return { created, resolvedByMemory };
}

/**
 * Executa a decisão do fundador (via Painel Web ou Bot Telegram) sobre uma dúvida do ORION.
 */
export async function decideOrionQuestion(
  prisma: PrismaClient,
  questionId: string,
  action: OrionQuestionDecisionAction,
) {
  const question = await prisma.orionQuestion.findUnique({
    where: { id: questionId },
  });
  if (!question) {
    throw new Error("Pergunta do ORION não encontrada.");
  }

  if (action === "reject") {
    const updated = await prisma.orionQuestion.update({
      where: { id: question.id },
      data: { status: "REJECTED", decidedAt: new Date() },
    });
    return { status: updated.status, question: updated, knowledgeNode: null };
  }

  if (action === "defer") {
    const updated = await prisma.orionQuestion.update({
      where: { id: question.id },
      data: { status: "DEFERRED", decidedAt: new Date() },
    });
    return { status: updated.status, question: updated, knowledgeNode: null };
  }

  // action === "approve": verifica teto mensal FinOps antes de chamar DeepSeek
  const audit = await buildOrionAuditReport(prisma, question.colonyId);
  if (audit.finOps.remainingBudgetUsd <= 0) {
    throw new Error(
      `Orçamento mensal FinOps atingido ($${audit.finOps.monthlyBudgetUsd}). Aumente ORION_MONTHLY_BUDGET_USD para liberar novas consultas.`,
    );
  }

  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  const deepseekEnabled =
    process.env.DEEPSEEK_ENABLED?.trim().toLowerCase() === "true";

  if (!apiKey || !deepseekEnabled) {
    throw new Error(
      "DeepSeek não está habilitado no .env (DEEPSEEK_ENABLED=true e DEEPSEEK_API_KEY).",
    );
  }

  const model = process.env.DEEPSEEK_MODEL?.trim() || DEFAULT_MODEL;
  const systemPrompt = `Você é o Oráculo Técnico consultado pelo AKSURIM ORION (uma IA evolutiva em Screeps: World).
Responda SEMPRE em JSON estrito em português do Brasil, de forma objetiva, crítica e acionável, sem bajulação.
Formato obrigatório:
{
  "title": "Título curto do conhecimento aprendido (máx. 8 palavras)",
  "domain": "ECONOMY | LOGISTICS | DEFENSE | EXPANSION | STRATEGY",
  "summary": "Explicação técnica direta em até 4 frases objetivas.",
  "actionableRules": ["regra prática 1", "regra prática 2", "regra prática 3"]
}`;

  const response = await fetch(DEEPSEEK_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 900,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `Pergunta do ORION: ${question.question}\nEvidência observada: ${question.surpriseReason}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erro DeepSeek HTTP ${response.status}: ${errText.slice(0, 200)}`);
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const rawContent = json.choices?.[0]?.message?.content?.trim() ?? "{}";
  const parsed = JSON.parse(rawContent) as {
    title?: string;
    domain?: string;
    summary?: string;
    actionableRules?: string[];
  };

  const inputTokens = json.usage?.prompt_tokens ?? question.estimatedInputTokens;
  const outputTokens =
    json.usage?.completion_tokens ?? question.estimatedOutputTokens;
  const actualCostUsd = estimateCost(inputTokens, outputTokens);

  const title = parsed.title?.trim() || `Aprendizado: ${question.topicKey}`;
  const domain = parsed.domain?.trim().toUpperCase() || "STRATEGY";
  const summary =
    parsed.summary?.trim() || "Conhecimento consolidado a partir do Oráculo DeepSeek.";
  const rules = Array.isArray(parsed.actionableRules)
    ? parsed.actionableRules
    : [];

  // Consolida no Grafo de Conhecimento permanente (evita pagar de novo pela mesma dúvida)
  const knowledgeNode = await prisma.orionKnowledgeNode.upsert({
    where: { topicKey: question.topicKey },
    update: {
      title,
      domain,
      summary,
      actionableRules: rules,
      sourceQuestionId: question.id,
      confidence: 0.85,
    },
    create: {
      topicKey: question.topicKey,
      domain,
      title,
      summary,
      actionableRules: rules,
      sourceQuestionId: question.id,
      confidence: 0.85,
    },
  });

  // Registra também em AiAnalysis para contabilizar automaticamente no FinOps global
  await prisma.aiAnalysis.create({
    data: {
      colonyId: question.colonyId,
      provider: "deepseek",
      model,
      promptSummary: `[ORION CURIOSITY] ${question.question.slice(0, 180)}`,
      inputTokens,
      outputTokens,
      estimatedCostUsd: actualCostUsd,
      status: "COMPLETED",
      diagnosis: summary,
      proposals: rules,
    },
  });

  const updated = await prisma.orionQuestion.update({
    where: { id: question.id },
    data: {
      status: "ANSWERED",
      answerSummary: summary,
      actualInputTokens: inputTokens,
      actualOutputTokens: outputTokens,
      actualCostUsd,
      roiStatus: "STORED",
      decidedAt: new Date(),
      answeredAt: new Date(),
    },
  });

  await prisma.orionJournalEntry.create({
    data: {
      colonyId: question.colonyId,
      kind: "DISCOVERY",
      title,
      content: summary,
      metrics: {
        topicKey: question.topicKey,
        actualCostUsd,
        rulesCount: rules.length,
      },
    },
  });

  return { status: updated.status, question: updated, knowledgeNode };
}
