import type { PrismaClient } from "../generated/prisma/client.js";
import type { TelemetryReadResult } from "./contracts.js";

export interface IngestSummary {
  colonyId: string;
  room: string;
  syncSessionId: string;
  snapshotTick: number | null;
  eventsIngested: number;
  eventsSkippedDuplicates: number;
  gapsDetected: number;
  lastSeqSynced: number | null;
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

  // Garante o registro da PolicyVersion ativa observada no snapshot
  await prisma.policyVersion.upsert({
    where: {
      name_version: {
        name: snapshot.policyName,
        version: snapshot.policyVersion,
      },
    },
    update: {},
    create: {
      name: snapshot.policyName,
      version: snapshot.policyVersion,
      kind: "B0_BASELINE",
      status: "ACTIVE",
      activatedAt: data.readAt,
      parameters: {
        source: "observed-from-runtime-snapshot",
      },
      notes: "Política registrada automaticamente a partir da telemetria da colônia.",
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

    // Detecção de lacunas caso o buffer rotativo do jogo tenha descartado eventos enquanto offline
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
            payload: ev.payload,
          })),
          skipDuplicates: true,
        });
        eventsIngested = created.count;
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
