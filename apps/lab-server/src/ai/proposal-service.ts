import fs from "node:fs";
import path from "node:path";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";

export type ProposalDecisionAction = "approve" | "reject" | "standby" | "discard";

export const AUTO_APPLICABLE_PARAMETERS = new Set([
  "targetHarvestersPerSource",
  "targetUpgraders",
  "targetBuilders",
  "workerBodyProfile",
  "spawnEnergyReserveRatio",
  "repairThresholdRatio",
  "reusePathTicks",
  "snapshotIntervalTicks",
]);

const NUMERIC_BOUNDS: Record<string, { min: number; max: number; integer: boolean }> = {
  targetHarvestersPerSource: { min: 1, max: 3, integer: true },
  targetUpgraders: { min: 1, max: 5, integer: true },
  targetBuilders: { min: 0, max: 3, integer: true },
  spawnEnergyReserveRatio: { min: 0.2, max: 0.8, integer: false },
  repairThresholdRatio: { min: 0.4, max: 0.9, integer: false },
  reusePathTicks: { min: 3, max: 15, integer: true },
  snapshotIntervalTicks: { min: 10, max: 100, integer: true },
};

const VALID_BODY_PROFILES = new Set(["BALANCED", "WORK_HEAVY", "CARRY_HEAVY"]);

export function parseAndClampParameterValue(
  parameter: string,
  rawSuggested: string,
): number | string {
  if (parameter === "workerBodyProfile") {
    const upper = rawSuggested.trim().toUpperCase();
    for (const profile of VALID_BODY_PROFILES) {
      if (upper.includes(profile)) {
        return profile;
      }
    }
    throw new Error(
      `Valor '${rawSuggested}' inválido para workerBodyProfile (permitidos: BALANCED, WORK_HEAVY, CARRY_HEAVY).`,
    );
  }

  const bounds = NUMERIC_BOUNDS[parameter];
  if (!bounds) {
    throw new Error(`Parâmetro '${parameter}' não suporta aplicação automática.`);
  }

  // Extrai o primeiro número válido do texto sugerido (ex.: "3" ou "0.60" ou "0.6 (480)")
  const match = rawSuggested.replace(",", ".").match(/-?\d+(\.\d+)?/);
  if (!match) {
    throw new Error(
      `Não foi possível extrair valor numérico de '${rawSuggested}' para '${parameter}'.`,
    );
  }

  let parsed = Number(match[0]);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Valor numérico inválido para '${parameter}'.`);
  }

  if (bounds.integer) {
    parsed = Math.round(parsed);
  } else {
    parsed = Math.round(parsed * 100) / 100;
  }

  return Math.max(bounds.min, Math.min(bounds.max, parsed));
}

function nextPatchVersion(currentVersion: string): string {
  const parts = currentVersion.split(".").map((n) => Number(n));
  if (parts.length === 3 && parts.every((n) => Number.isInteger(n) && n >= 0)) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return `0.2.${Date.now() % 10000}`;
}

export interface PolicyCommandEnvelope {
  commandId: string;
  schemaVersion: 1;
  policyName: string;
  policyVersion: string;
  parameters: Record<string, number | string>;
  issuedAt: string;
}

/**
 * Grava o envelope de comando aprovado em disco (.local-data/policy-command.json)
 * e, se configurado para o MMO com permissão explícita de escrita, envia ao segment 2.
 */
async function dispatchPolicyCommand(
  envelope: PolicyCommandEnvelope,
): Promise<{ channel: string }> {
  const localDataDir = path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    ".local-data",
  );
  if (!fs.existsSync(localDataDir)) {
    fs.mkdirSync(localDataDir, { recursive: true });
  }
  const commandFilePath = path.join(localDataDir, "policy-command.json");
  fs.writeFileSync(commandFilePath, JSON.stringify(envelope, null, 2), "utf8");

  // Canal MMO (POST segment 2) — somente se explicitamente autorizado no .env
  const mode = process.env.SCREEPS_SOURCE_MODE?.trim().toLowerCase() ?? "private";
  const writeEnabled =
    process.env.SCREEPS_MMO_WRITE_ENABLED?.trim().toLowerCase() === "true";
  const writeToken = process.env.SCREEPS_MMO_WRITE_TOKEN?.trim() ?? "";

  if (mode === "mmo" && writeEnabled && writeToken && writeToken !== "CHANGE_ME") {
    const baseUrl = (
      process.env.SCREEPS_MMO_BASE_URL?.trim() || "https://screeps.com"
    ).replace(/\/+$/, "");
    const shard = process.env.SCREEPS_MMO_SHARD?.trim() || "shard3";

    const response = await fetch(`${baseUrl}/api/user/memory-segment`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Token": writeToken,
      },
      body: JSON.stringify({
        segment: 2,
        shard,
        data: JSON.stringify(envelope),
      }),
    });

    if (!response.ok) {
      throw new Error(
        `Falha ao enviar PolicyVersion ao segment 2 do MMO (HTTP ${response.status}).`,
      );
    }

    const body = (await response.json().catch(() => ({}))) as {
      ok?: number;
      error?: string;
    };

    if (body.ok !== 1) {
      throw new Error(
        `API Screeps MMO recusou gravação no segment 2: ${body.error ?? "resposta sem ok=1"} (verifique se o token POST permite o segmento 2 em 'Memory segments').`,
      );
    }

    return { channel: "mmo-segment-2" };
  }

  return { channel: "local-policy-command-json" };
}

export async function decidePolicyProposal(
  prisma: PrismaClient,
  proposalId: string,
  action: ProposalDecisionAction,
) {
  const proposal = await prisma.policyProposal.findUnique({
    where: { id: proposalId },
  });

  if (!proposal) {
    throw new Error("Proposta não encontrada.");
  }

  const now = new Date();

  if (action === "reject") {
    return prisma.policyProposal.update({
      where: { id: proposalId },
      data: { status: "REJECTED", decidedAt: now },
    });
  }

  if (action === "standby") {
    return prisma.policyProposal.update({
      where: { id: proposalId },
      data: { status: "STANDBY", decidedAt: now },
    });
  }

  if (action === "discard") {
    return prisma.policyProposal.update({
      where: { id: proposalId },
      data: { status: "DISCARDED", decidedAt: now },
    });
  }

  // action === "approve": valida faixa segura, cria nova PolicyVersion e despacha envelope
  if (!proposal.isAutoApplicable || !AUTO_APPLICABLE_PARAMETERS.has(proposal.parameter)) {
    throw new Error(
      `A proposta '${proposal.parameter}' é estrutural (Backlog de Engenharia) e exige implementação de código, não apenas ajuste de parâmetro.`,
    );
  }

  const safeValue = parseAndClampParameterValue(
    proposal.parameter,
    proposal.suggestedValue,
  );

  const currentPolicy = await prisma.policyVersion.findFirst({
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
  });

  const baseParams =
    currentPolicy &&
    typeof currentPolicy.parameters === "object" &&
    currentPolicy.parameters !== null &&
    !Array.isArray(currentPolicy.parameters)
      ? { ...(currentPolicy.parameters as Record<string, unknown>) }
      : {};

  // Preserva apenas parâmetros numéricos/string válidos no envelope final
  const cleanParams: Record<string, number | string> = {};
  for (const [k, v] of Object.entries(baseParams)) {
    if (
      AUTO_APPLICABLE_PARAMETERS.has(k) &&
      (typeof v === "number" || typeof v === "string")
    ) {
      cleanParams[k] = v;
    }
  }
  cleanParams[proposal.parameter] = safeValue;

  const newVersion = nextPatchVersion(currentPolicy?.version ?? "0.2.0");
  const policyName = "l1-contextual-adaptive";

  const createdPolicy = await prisma.policyVersion.create({
    data: {
      parentId: currentPolicy?.id ?? null,
      name: policyName,
      version: newVersion,
      kind: "EVOLUTIONARY",
      status: "ACTIVE",
      activatedAt: now,
      parameters: cleanParams as Prisma.InputJsonValue,
      notes: `Promovida via aprovação de proposta DeepSeek: ${proposal.parameter} -> ${String(safeValue)}`,
    },
  });

  const envelope: PolicyCommandEnvelope = {
    commandId: `cmd_${createdPolicy.id}`,
    schemaVersion: 1,
    policyName: createdPolicy.name,
    policyVersion: createdPolicy.version,
    parameters: cleanParams,
    issuedAt: now.toISOString(),
  };

  const dispatch = await dispatchPolicyCommand(envelope);

  const updatedProposal = await prisma.policyProposal.update({
    where: { id: proposalId },
    data: {
      status: "APPLIED",
      appliedPolicyVersionId: createdPolicy.id,
      decidedAt: now,
    },
  });

  return {
    proposal: updatedProposal,
    policyVersion: createdPolicy,
    envelope,
    dispatchChannel: dispatch.channel,
  };
}
