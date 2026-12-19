import { loadLocalEnv } from "./ai/env-loader.js";
import { createLabHttpServer, getServerAddress } from "./api/server.js";
import { createPrismaClient } from "./db/prisma.js";

async function main(): Promise<void> {
  loadLocalEnv();
  const prisma = createPrismaClient();
  await prisma.$queryRaw`SELECT 1`;

  const server = createLabHttpServer(prisma);
  const { host, port } = getServerAddress();

  server.listen(port, host, () => {
    console.log(
      `[SCREEPS_WORLD] Centro de Comando ativo em http://${host}:${port} (PostgreSQL conectado)`,
    );
  });

  const shutdown = async (): Promise<void> => {
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[SCREEPS_WORLD] Falha ao iniciar servidor local: ${message}`);
  process.exitCode = 1;
});
