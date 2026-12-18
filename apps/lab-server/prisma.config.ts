import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

function resolveDatabaseUrl(): string {
  const fromEnv = process.env.DATABASE_URL?.trim();
  if (fromEnv) {
    return fromEnv;
  }

  const passwordPath = path.resolve(
    import.meta.dirname,
    "..",
    "..",
    ".local-data",
    "postgres_password",
  );

  if (!fs.existsSync(passwordPath)) {
    throw new Error(
      "DATABASE_URL não definida e arquivo local .local-data/postgres_password não encontrado.",
    );
  }

  const password = fs.readFileSync(passwordPath, "utf8").trim();
  if (!password) {
    throw new Error("Arquivo local .local-data/postgres_password está vazio.");
  }

  const encodedPassword = encodeURIComponent(password);
  return `postgresql://screeps_admin:${encodedPassword}@127.0.0.1:15432/screeps_world_dev?schema=public`;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: resolveDatabaseUrl(),
  },
});
