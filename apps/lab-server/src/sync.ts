import { createPrismaClient } from "./db/prisma.js";
import { ingestTelemetry } from "./telemetry/ingest-service.js";
import { PrivateDbJsonAdapter } from "./telemetry/private-db-adapter.js";

const DEFAULT_PRIVATE_DB_PATH =
  "F:\\SteamLibrary\\steamapps\\common\\Screeps\\server\\db.json";
const DEFAULT_USERNAME = "AksurimLab";

async function main(): Promise<void> {
  const dbJsonPath =
    process.env.SCREEPS_PRIVATE_DB_PATH?.trim() || DEFAULT_PRIVATE_DB_PATH;
  const username =
    process.env.SCREEPS_PRIVATE_USERNAME?.trim() || DEFAULT_USERNAME;

  const adapter = new PrivateDbJsonAdapter({
    dbJsonPath,
    username,
    shard: "private-local",
  });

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
