import type { PolicyKind, Prisma, PrismaClient } from "../generated/prisma/client.js";
import type { TelemetryReadResult } from "./contracts.js";

export interface IngestSummary {
  colonyId: string;
  room: string;
  syncSessionId: string;
  snapshotTick: number | null;
  eventsIngested: number;
  eventsSkippedDuplicates: number;
  decisionsIngested: number;
  experiencesEvaluated: number;
  gapsDetected: number;
  lastSeqSynced: number | null;
}

function normalizePolicyKind(raw?: string): PolicyKind {
  if (
    raw === "B0_BASELINE" ||
    raw === "B1_UTILITY" ||
    raw === "L1_ADAPTIVE" ||
    raw === "EVOLUTIONARY"
  ) {
    return raw;
  }
  return "B0_BASELINE";
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return (value ?? {}) as Prisma.InputJsonValue;
}

export async function ingestTelemetry(
  prisma: PrismaClient,
  data: TelemetryReadResult,
): Promise<IngestSummary> {
  if (!data.snapshot) {
    throw new Error(
      "Nenhum snapshot encontrado no RawMemory.segments[0]. Aguarde o jogo rodar ao menos 20 ticks.",
    );
  }

  const snapshot = data.snapshot;
  const eventsEnvelope = data.eventsEnvelope;

  const colony = await prisma.colony.upsert({
    where: {
      environment_shard_room: {
        environment: data.environment,
        shard: data.shard,
        room: snapshot.room,
      },
    },
    update: {
      name: data.username,
    },
    create: {
      environment: data.environment,
      shard: data.shard,
      room: snapshot.room,
      name: data.username,
    },
  });

  const policyKind = normalizePolicyKind(snapshot.policyKind);

  // Vincula genealogia (parentId) quando evoluindo de B0 para L1
  let parentId: string | null = null;
  if (policyKind === "L1_ADAPTIVE") {
    const parent = await prisma.policyVersion.findUnique({
      where: {
        name_version: {
          name: "b0-survival-baseline",
          version: "0.1.0",
        },
      },
      select: { id: true },
    });
    parentId = parent?.id ?? null;
  }

  const policyVersion = await prisma.policyVersion.upsert({
    where: {
      name_version: {
        name: snapshot.policyName,
        version: snapshot.policyVersion,
      },
    },
    update: {
      status: "ACTIVE",
    },
    create: {
      parentId,
      name: snapshot.policyName,
      version: snapshot.policyVersion,
      kind: policyKind,
      status: "ACTIVE",
      activatedAt: data.readAt,
      parameters: {
        source: "observed-from-runtime-snapshot",
        activeAction: snapshot.activeAction ?? "BALANCED_FLOW",
      },
      notes:
        policyKind === "L1_ADAPTIVE"
          ? "Política adaptativa B1 (Utility AI) + L1 (Aprendizado Incremental) registrada a partir da telemetria."
          : "Política registrada automaticamente a partir da telemetria da colônia.",
    },
  });

  const streamEpoch = eventsEnvelope?.streamEpoch ?? snapshot.streamEpoch;

  const lastStoredEvent = await prisma.telemetryEvent.findFirst({
    where: {
      colonyId: colony.id,
      streamEpoch,
    },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });

  const previousLastSeq = lastStoredEvent?.seq ?? 0;

  const syncSession = await prisma.syncSession.create({
    data: {
      colonyId: colony.id,
      streamEpoch,
      status: "RUNNING",
    },
  });

  try {
    const incomingEvents = eventsEnvelope?.events ?? [];
    const sortedEvents = [...incomingEvents].sort((a, b) => a.seq - b.seq);

    let gapsDetected = 0;
    if (sortedEvents.length > 0 && previousLastSeq > 0) {
      const firstIncomingSeq = sortedEvents[0].seq;
      if (firstIncomingSeq > previousLastSeq + 1) {
        gapsDetected = firstIncomingSeq - (previousLastSeq + 1);
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.colonySnapshot.upsert({
        where: {
          colonyId_tick: {
            colonyId: colony.id,
            tick: snapshot.tick,
          },
        },
        update: {
          syncSessionId: syncSession.id,
          rcl: snapshot.rcl,
          energyAvailable: snapshot.energyAvailable,
          energyCapacity: snapshot.energyCapacity,
          controllerProgress: snapshot.controllerProgress,
          creepCount: snapshot.totalCreeps,
          cpuUsed: snapshot.cpuUsed,
          cpuLimit: snapshot.cpuLimit,
          bucket: snapshot.bucket,
          infrastructure: snapshot.infrastructure
            ? asJson(snapshot.infrastructure)
            : undefined,
          observedAt: data.readAt,
        },
        create: {
          colonyId: colony.id,
          syncSessionId: syncSession.id,
          tick: snapshot.tick,
          rcl: snapshot.rcl,
          energyAvailable: snapshot.energyAvailable,
          energyCapacity: snapshot.energyCapacity,
          controllerProgress: snapshot.controllerProgress,
          creepCount: snapshot.totalCreeps,
          cpuUsed: snapshot.cpuUsed,
          cpuLimit: snapshot.cpuLimit,
          bucket: snapshot.bucket,
          infrastructure: snapshot.infrastructure
            ? asJson(snapshot.infrastructure)
            : undefined,
          observedAt: data.readAt,
        },
      });

      let eventsIngested = 0;
      if (sortedEvents.length > 0) {
        const created = await tx.telemetryEvent.createMany({
          data: sortedEvents.map((ev) => ({
            colonyId: colony.id,
            syncSessionId: syncSession.id,
            schemaVersion: eventsEnvelope?.schemaVersion ?? 1,
            streamEpoch,
            seq: ev.seq,
            tick: ev.tick,
            kind: ev.kind,
            payload: asJson(ev.payload),
          })),
          skipDuplicates: true,
        });
        eventsIngested = created.count;
      }

      // Persiste decisões (B1) e experiências/estimativas (L1) de forma idempotente
      let decisionsIngested = 0;
      let experiencesEvaluated = 0;

      for (const ev of sortedEvents) {
        const p = ev.payload ?? {};

        if (ev.kind === "DECISION_MADE") {
          const externalDecisionId = asString(p.externalDecisionId);
          if (!externalDecisionId) continue;

          const existing = await tx.decision.findFirst({
            where: { colonyId: colony.id, externalDecisionId },
            select: { id: true },
          });

          if (!existing) {
            const decision = await tx.decision.create({
              data: {
                colonyId: colony.id,
                policyVersionId: policyVersion.id,
                externalDecisionId,
                tick: ev.tick,
                contextKey: asString(p.contextKey, "UNKNOWN"),
                context: asJson(p.context),
                actionKey: asString(p.actionKey, "BALANCED_FLOW"),
                alternatives: asJson(p.alternatives),
                score: asNumber(p.score, 0),
                reason: asString(p.reason, ""),
                wasExploratory: Boolean(p.wasExploratory),
              },
            });

            await tx.experience.create({
              data: {
                decisionId: decision.id,
                status: "PENDING",
              },
            });
            decisionsIngested += 1;
          }
        } else if (ev.kind === "EXPERIENCE_EVALUATED") {
          const externalDecisionId = asString(p.externalDecisionId);
          const contextKey = asString(p.contextKey, "UNKNOWN");
          const actionKey = asString(p.actionKey, "BALANCED_FLOW");
          const reward = asNumber(p.reward, 0);
          const samples = Math.max(1, Math.trunc(asNumber(p.samples, 1)));
          const meanValue = asNumber(p.meanValue, reward);

          if (externalDecisionId) {
            const decision = await tx.decision.findFirst({
              where: { colonyId: colony.id, externalDecisionId },
              select: { id: true },
            });

            if (decision) {
              const existingExp = await tx.experience.findUnique({
                where: { decisionId: decision.id },
                select: { status: true },
              });

              await tx.experience.upsert({
                where: { decisionId: decision.id },
                update: {
                  reward,
                  evaluationTick: ev.tick,
                  status: "EVALUATED",
                  actualOutcome: asJson({
                    deltaControllerProgress: asNumber(p.deltaControllerProgress, 0),
                    deltaEnergy: asNumber(p.deltaEnergy, 0),
                    hadEmergency: Boolean(p.hadEmergency),
                  }),
                },
                create: {
                  decisionId: decision.id,
                  reward,
                  evaluationTick: ev.tick,
                  status: "EVALUATED",
                  actualOutcome: asJson({
                    deltaControllerProgress: asNumber(p.deltaControllerProgress, 0),
                    deltaEnergy: asNumber(p.deltaEnergy, 0),
                    hadEmergency: Boolean(p.hadEmergency),
                  }),
                },
              });

              if (existingExp?.status !== "EVALUATED") {
                experiencesEvaluated += 1;
              }
            }
          }

          await tx.strategyEstimate.upsert({
            where: {
              policyVersionId_contextKey_actionKey: {
                policyVersionId: policyVersion.id,
                contextKey,
                actionKey,
              },
            },
            update: {
              samples,
              meanValue,
              lastUpdatedTick: ev.tick,
            },
            create: {
              policyVersionId: policyVersion.id,
              contextKey,
              actionKey,
              samples,
              meanValue,
              lastUpdatedTick: ev.tick,
            },
          });
        }
      }

      const lastSeqSynced =
        sortedEvents.length > 0
          ? sortedEvents[sortedEvents.length - 1].seq
          : previousLastSeq || null;

      await tx.syncSession.update({
        where: { id: syncSession.id },
        data: {
          status: "COMPLETED",
          finishedAt: new Date(),
          lastSeqSynced,
          lastTickSynced: snapshot.tick,
          eventsIngested,
          gapsDetected,
        },
      });

      return {
        eventsIngested,
        eventsSkippedDuplicates: sortedEvents.length - eventsIngested,
        decisionsIngested,
        experiencesEvaluated,
        lastSeqSynced,
      };
    });

    return {
      colonyId: colony.id,
      room: snapshot.room,
      syncSessionId: syncSession.id,
      snapshotTick: snapshot.tick,
      eventsIngested: result.eventsIngested,
      eventsSkippedDuplicates: result.eventsSkippedDuplicates,
      decisionsIngested: result.decisionsIngested,
      experiencesEvaluated: result.experiencesEvaluated,
      gapsDetected,
      lastSeqSynced: result.lastSeqSynced,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.syncSession.update({
      where: { id: syncSession.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorMessage: message,
      },
    });
    throw error;
  }
}
