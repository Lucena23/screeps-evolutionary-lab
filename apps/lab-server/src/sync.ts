import { loadLocalEnv } from "./ai/env-loader.js";
import { createPrismaClient } from "./db/prisma.js";
import { createTelemetryAdapterFromEnv } from "./telemetry/adapter-factory.js";
import { ingestTelemetry } from "./telemetry/ingest-service.js";

async function main(): Promise<void> {
  loadLocalEnv();
  const adapter = createTelemetryAdapterFromEnv();

  const prisma = createPrismaClient();
  try {
    const telemetry = await adapter.readTelemetry();
    const summary = await ingestTelemetry(prisma, telemetry);

    console.log(
      `[SCREEPS_WORLD] Sync concluído (${adapter.name}) | Room=${summary.room} Tick=${summary.snapshotTick} EventosNovos=${summary.eventsIngested} DuplicadosIgnorados=${summary.eventsSkippedDuplicates} Lacunas=${summary.gapsDetected} LastSeq=${summary.lastSeqSynced}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[SCREEPS_WORLD] Erro na sincronização: ${message}`);
  process.exitCode = 1;
});
