import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import { SCREEPS_ADVISOR_KNOWLEDGE } from "./knowledge.js";
import { AUTO_APPLICABLE_PARAMETERS } from "./proposal-service.js";

export interface ParameterProposal {
  parameter: string;
  currentValue: string;
  suggestedValue: string;
  rationale: string;
}

export interface AdvisorStructuredOutput {
  diagnosis: string;
  proposals: ParameterProposal[];
}

export interface RunAnalysisOptions {
  mode?: "mock" | "live";
}

const ALLOWED_PARAMETERS = new Set([
  "targetHarvestersPerSource",
  "targetUpgraders",
  "targetBuilders",
  "workerBodyProfile",
  "spawnEnergyReserveRatio",
  "repairThresholdRatio",
  "reusePathTicks",
  "snapshotIntervalTicks",
  "roomInfrastructure",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateStructuredOutput(raw: unknown): AdvisorStructuredOutput {
  if (!isRecord(raw) || typeof raw.diagnosis !== "string" || !raw.diagnosis.trim()) {
    throw new Error("Resposta da IA sem campo 'diagnosis' válido.");
  }

  const rawProposals = Array.isArray(raw.proposals) ? raw.proposals : [];
  const proposals: ParameterProposal[] = [];

  for (const item of rawProposals.slice(0, 5)) {
    if (!isRecord(item)) continue;
    const parameter = typeof item.parameter === "string" ? item.parameter.trim() : "";
    const currentValue = String(item.currentValue ?? "--");
    const suggestedValue = String(item.suggestedValue ?? "--");
    const rationale = typeof item.rationale === "string" ? item.rationale.trim() : "";

    if (!parameter || !rationale) continue;
    if (!ALLOWED_PARAMETERS.has(parameter)) {
      continue;
    }

    proposals.push({
      parameter,
      currentValue,
      suggestedValue,
      rationale,
    });
  }

  return {
    diagnosis: raw.diagnosis.trim(),
    proposals,
  };
}

function buildMockDiagnosis(summary: {
  room: string;
  rcl: number;
  energyCapacity: number;
  avgEnergy: number;
  avgCpu: number;
  maxCpu: number;
  totalCreeps: number;
  emergencies: number;
  estimates: Array<{ contextKey: string; actionKey: string; samples: number; meanValue: number }>;
}): AdvisorStructuredOutput {
  const proposals: ParameterProposal[] = [];
  const highlights: string[] = [];

  highlights.push(
    `Sala ${summary.room} está em RCL ${summary.rcl} com ${summary.totalCreeps} creeps ativos, energia média de ${summary.avgEnergy.toFixed(0)}/${summary.energyCapacity} e CPU média de ${summary.avgCpu.toFixed(2)} (pico ${summary.maxCpu.toFixed(2)}).`,
  );

  if (summary.rcl >= 2 && summary.energyCapacity <= 300) {
    highlights.push(
      "Gargalo principal identificado: a sala já atingiu RCL 2+, mas ainda opera com capacidade de 300 energia (0 extensions construídas).",
    );
    proposals.push({
      parameter: "roomInfrastructure",
      currentValue: "0 extensions (cap 300)",
      suggestedValue: "5 extensions + 2 containers (cap 550)",
      rationale:
        "Liberar capacidade de 550 energia permite spawnar Static Miners de 5 WORK (10 energia/tick por source) e multiplicar a eficiência da colônia.",
    });
  }

  if (summary.emergencies > 0) {
    proposals.push({
      parameter: "spawnEnergyReserveRatio",
      currentValue: "0.50",
      suggestedValue: "0.40",
      rationale: `Foram detectados ${summary.emergencies} eventos de emergência no histórico; reduzir levemente a reserva acelera reposição preventiva de creeps.`,
    });
  }

  if (summary.estimates.length > 0) {
    const best = summary.estimates[0];
    highlights.push(
      `Aprendizado L1 observou melhor retorno até agora em ${best.contextKey} -> ${best.actionKey} (Q=${best.meanValue.toFixed(3)}, n=${best.samples}).`,
    );
  } else {
    highlights.push(
      "Ainda há poucas amostras avaliadas no L1; manter o ciclo de exploração controlada (1/5) para comparar alternativas.",
    );
  }

  if (summary.avgCpu < 4.0) {
    proposals.push({
      parameter: "reusePathTicks",
      currentValue: "5",
      suggestedValue: "7",
      rationale:
        "CPU está muito saudável; aumentar reusePathTicks para 7 suaviza ainda mais o custo de pathfinding conforme a população crescer.",
    });
  }

  return {
    diagnosis: highlights.join(" "),
    proposals,
  };
}

export async function runOfflineAiAnalysis(
  prisma: PrismaClient,
  options: RunAnalysisOptions = {},
) {
  const configuredMode =
    process.env.SCREEPS_SOURCE_MODE?.trim().toLowerCase() === "mmo"
      ? "MMO"
      : "PRIVATE";

  const colony =
    (await prisma.colony.findFirst({
      where: { environment: configuredMode },
      orderBy: { updatedAt: "desc" },
    })) ??
    (await prisma.colony.findFirst({
      orderBy: { updatedAt: "desc" },
    }));

  if (!colony) {
    throw new Error("Nenhuma colônia encontrada no banco. Sincronize primeiro.");
  }

  const [snapshots, events, colonyDecisions, lastSync, previousAnalyses, recentProposals] =
    await Promise.all([
      prisma.colonySnapshot.findMany({
        where: { colonyId: colony.id },
        orderBy: { tick: "desc" },
        take: 40,
      }),
      prisma.telemetryEvent.findMany({
        where: { colonyId: colony.id },
        orderBy: { tick: "desc" },
        take: 40,
      }),
      prisma.decision.findMany({
        where: { colonyId: colony.id },
        select: { contextKey: true },
        distinct: ["contextKey"],
      }),
      prisma.syncSession.findFirst({
        where: { colonyId: colony.id },
        orderBy: { startedAt: "desc" },
      }),
      prisma.aiAnalysis.findMany({
        where: {
          colonyId: colony.id,
          status: { in: ["COMPLETED", "MOCK"] },
        },
        orderBy: { createdAt: "desc" },
        take: 3,
        select: {
          status: true,
          createdAt: true,
          diagnosis: true,
          proposals: true,
        },
      }),
      prisma.policyProposal.findMany({
        where: {
          colonyId: colony.id,
          status: { in: ["APPLIED", "REJECTED", "STANDBY"] },
        },
        orderBy: { updatedAt: "desc" },
        take: 6,
        select: {
          parameter: true,
          suggestedValue: true,
          status: true,
        },
      }),
    ]);

  const observedContexts = colonyDecisions.map((d) => d.contextKey);
  const estimates =
    observedContexts.length > 0
      ? await prisma.strategyEstimate.findMany({
          where: { contextKey: { in: observedContexts } },
          orderBy: [{ meanValue: "desc" }, { samples: "desc" }],
          take: 15,
        })
      : [];

  if (snapshots.length === 0) {
    throw new Error("Sem snapshots suficientes para análise.");
  }

  const latest = snapshots[0];
  const avgEnergy =
    snapshots.reduce((acc, s) => acc + s.energyAvailable, 0) / snapshots.length;
  const cpuList = snapshots.map((s) => s.cpuUsed ?? 0);
  const avgCpu = cpuList.reduce((acc, v) => acc + v, 0) / cpuList.length;
  const maxCpu = Math.max(...cpuList);
  const emergencies = events.filter((e) => e.kind === "EMERGENCY_RECOVERY").length;

  const digest = {
    room: colony.room,
    environment: colony.environment,
    latestTick: latest.tick,
    rcl: latest.rcl,
    controllerProgress: latest.controllerProgress,
    energyCapacity: latest.energyCapacity,
    infrastructure: latest.infrastructure ?? null,
    avgEnergy: Math.round(avgEnergy * 10) / 10,
    avgCpu: Math.round(avgCpu * 100) / 100,
    maxCpu: Math.round(maxCpu * 100) / 100,
    totalCreeps: latest.creepCount,
    snapshotsAnalyzed: snapshots.length,
    emergencies,
    estimates: estimates.map((e) => ({
      contextKey: e.contextKey,
      actionKey: e.actionKey,
      samples: e.samples,
      meanValue: e.meanValue,
    })),
    previousAnalyses: previousAnalyses.map((a) => ({
      status: a.status,
      at: a.createdAt.toISOString(),
      diagnosis: a.diagnosis.slice(0, 260),
    })),
    proposalHistory: recentProposals,
  };

  const promptSummary = `Room=${digest.room} RCL=${digest.rcl} Tick=${digest.latestTick} Snaps=${digest.snapshotsAnalyzed} AvgEnergy=${digest.avgEnergy}/${digest.energyCapacity} AvgCPU=${digest.avgCpu}`;

  const requestedMode = options.mode ?? "mock";
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() ?? "";
  const deepseekEnabled =
    process.env.DEEPSEEK_ENABLED?.trim().toLowerCase() === "true";

  if (requestedMode === "mock") {
    const structured = buildMockDiagnosis(digest);
    const created = await prisma.aiAnalysis.create({
      data: {
        colonyId: colony.id,
        syncSessionId: lastSync?.id ?? null,
        provider: "deepseek",
        model: "mock-local-rules",
        promptSummary,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        status: "MOCK",
        diagnosis: structured.diagnosis,
        proposals: structured.proposals as unknown as Prisma.InputJsonValue,
      },
    });

    if (structured.proposals.length > 0) {
      await prisma.policyProposal.createMany({
        data: structured.proposals.map((p) => ({
          aiAnalysisId: created.id,
          colonyId: colony.id,
          parameter: p.parameter,
          currentValue: p.currentValue,
          suggestedValue: p.suggestedValue,
          rationale: p.rationale,
          status: "PENDING",
          isAutoApplicable: AUTO_APPLICABLE_PARAMETERS.has(p.parameter),
        })),
      });
    }

    return created;
  }

  // Modo LIVE: exige chave no .env local e opt-in explícito DEEPSEEK_ENABLED="true"
  if (!deepseekEnabled || !apiKey) {
    throw new Error(
      "DeepSeek real bloqueado: configure DEEPSEEK_API_KEY e DEEPSEEK_ENABLED=true em apps/lab-server/.env e reinicie o servidor.",
    );
  }

  const baseUrl = (process.env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com").replace(
    /\/+$/,
    "",
  );
  const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-chat";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 1600,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: SCREEPS_ADVISOR_KNOWLEDGE,
          },
          {
            role: "user",
            content: `Analise o resumo real mais recente da colônia no PostgreSQL (incluindo previousAnalyses para evitar repetir recomendações já feitas sem evolução):\n${JSON.stringify(digest)}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      await prisma.aiAnalysis.create({
        data: {
          colonyId: colony.id,
          syncSessionId: lastSync?.id ?? null,
          provider: "deepseek",
          model,
          promptSummary,
          status: "FAILED",
          diagnosis: `Erro HTTP ${response.status} na chamada DeepSeek: ${errText.slice(0, 240)}`,
        },
      });
      throw new Error(`DeepSeek retornou HTTP ${response.status}.`);
    }

    const body = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const finishReason = body.choices?.[0]?.finish_reason ?? "";
    const content = body.choices?.[0]?.message?.content ?? "";
    const inputTokens = body.usage?.prompt_tokens ?? 0;
    const outputTokens = body.usage?.completion_tokens ?? 0;
    // Estimativa conservadora de referência (USD) baseada na tabela pública DeepSeek
    const estimatedCostUsd =
      Math.round(((inputTokens * 0.27 + outputTokens * 1.1) / 1_000_000) * 1_000_000) /
      1_000_000;

    if (finishReason === "length") {
      await prisma.aiAnalysis.create({
        data: {
          colonyId: colony.id,
          syncSessionId: lastSync?.id ?? null,
          provider: "deepseek",
          model,
          promptSummary,
          inputTokens,
          outputTokens,
          estimatedCostUsd,
          status: "REJECTED",
          diagnosis:
            "Resposta truncada por limite de tokens (finish_reason=length). Tente novamente.",
        },
      });
      throw new Error(
        "Resposta DeepSeek truncada por limite de tokens (finish_reason=length). Tente novamente.",
      );
    }

    let structured: AdvisorStructuredOutput;
    try {
      structured = validateStructuredOutput(JSON.parse(content));
    } catch (validationErr) {
      const reason =
        validationErr instanceof Error ? validationErr.message : String(validationErr);
      await prisma.aiAnalysis.create({
        data: {
          colonyId: colony.id,
          syncSessionId: lastSync?.id ?? null,
          provider: "deepseek",
          model,
          promptSummary,
          inputTokens,
          outputTokens,
          estimatedCostUsd,
          status: "REJECTED",
          diagnosis: `Resposta rejeitada na validação de schema: ${reason}`,
        },
      });
      throw new Error(`Resposta DeepSeek rejeitada pela validação de schema: ${reason}`);
    }

    const created = await prisma.aiAnalysis.create({
      data: {
        colonyId: colony.id,
        syncSessionId: lastSync?.id ?? null,
        provider: "deepseek",
        model,
        promptSummary,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        status: "COMPLETED",
        diagnosis: structured.diagnosis,
        proposals: structured.proposals as unknown as Prisma.InputJsonValue,
      },
    });

    if (structured.proposals.length > 0) {
      await prisma.policyProposal.createMany({
        data: structured.proposals.map((p) => ({
          aiAnalysisId: created.id,
          colonyId: colony.id,
          parameter: p.parameter,
          currentValue: p.currentValue,
          suggestedValue: p.suggestedValue,
          rationale: p.rationale,
          status: "PENDING",
          isAutoApplicable: AUTO_APPLICABLE_PARAMETERS.has(p.parameter),
        })),
      });
    }

    return created;
  } finally {
    clearTimeout(timeout);
  }
}
