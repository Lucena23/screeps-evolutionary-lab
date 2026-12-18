import type { PrismaClient } from "../generated/prisma/client.js";

export interface RetentionPolicy {
  keepSnapshotsDays: number;
  keepEventsDays: number;
}

export interface RetentionReport {
  deletedSnapshots: number;
  deletedEvents: number;
  cutoffSnapshots: Date;
  cutoffEvents: Date;
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  keepSnapshotsDays: 30,
  keepEventsDays: 90,
};

/**
 * Política de retenção controlada: remove apenas telemetria bruta antiga
 * (snapshots e eventos), preservando integralmente o conhecimento aprendido
 * (PolicyVersion, StrategyEstimate, Decision/Experience e AiAnalysis).
 */
export async function applyTelemetryRetention(
  prisma: PrismaClient,
  policy: RetentionPolicy = DEFAULT_RETENTION_POLICY,
): Promise<RetentionReport> {
  const now = Date.now();
  const cutoffSnapshots = new Date(
    now - policy.keepSnapshotsDays * 24 * 60 * 60 * 1000,
  );
  const cutoffEvents = new Date(
    now - policy.keepEventsDays * 24 * 60 * 60 * 1000,
  );

  const [snapshotsRes, eventsRes] = await prisma.$transaction([
    prisma.colonySnapshot.deleteMany({
      where: { observedAt: { lt: cutoffSnapshots } },
    }),
    prisma.telemetryEvent.deleteMany({
      where: { receivedAt: { lt: cutoffEvents } },
    }),
  ]);

  return {
    deletedSnapshots: snapshotsRes.count,
    deletedEvents: eventsRes.count,
    cutoffSnapshots,
    cutoffEvents,
  };
}
