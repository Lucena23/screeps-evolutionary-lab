import { loadLocalEnv } from "./ai/env-loader.js";
import { createLabHttpServer, getServerAddress } from "./api/server.js";
import { createPrismaClient } from "./db/prisma.js";

async function main(): Promise<void> {
  loadLocalEnv();
  const prisma = createPrismaClient();
  await prisma.$queryRaw`SELECT 1`;

  const server = createLabHttpServer(prisma);
  const { host, port } = getServerAddress();
  const candidatePorts = Array.from(new Set([port, 4810, 4820, 8787]));

  await new Promise<void>((resolve, reject) => {
    let idx = 0;

    const tryListen = () => {
      const currentPort = candidatePorts[idx];
      const onError = (err: NodeJS.ErrnoException) => {
        server.off("listening", onListening);
        if (
          (err.code === "EACCES" || err.code === "EADDRINUSE") &&
          idx + 1 < candidatePorts.length
        ) {
          console.warn(
            `[AKSURIM ORION] Porta ${currentPort} indisponível (${err.code}). Tentando porta ${candidatePorts[idx + 1]}...`,
          );
          idx += 1;
          tryListen();
          return;
        }
        reject(err);
      };

      const onListening = () => {
        server.off("error", onError);
        console.log(
          `[AKSURIM ORION] Centro de Comando ativo em http://${host}:${currentPort} (PostgreSQL conectado)`,
        );
        resolve();
      };

      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(currentPort, host);
    };

    tryListen();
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
