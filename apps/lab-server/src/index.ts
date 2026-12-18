import { createPrismaClient } from "./db/prisma.js";

async function main(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    await prisma.$queryRaw`SELECT 1`;
    const [colonies, snapshots, events, policies] = await Promise.all([
      prisma.colony.count(),
      prisma.colonySnapshot.count(),
      prisma.telemetryEvent.count(),
      prisma.policyVersion.count(),
    ]);

    console.log(
      `[SCREEPS_WORLD] Lab server conectado ao PostgreSQL | colonies=${colonies} snapshots=${snapshots} events=${events} policies=${policies}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[SCREEPS_WORLD] Falha ao conectar ao PostgreSQL: ${message}`);
  process.exitCode = 1;
});
