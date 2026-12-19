import type { TelemetrySourceAdapter } from "./contracts.js";
import { PrivateDbJsonAdapter } from "./private-db-adapter.js";
import { ScreepsHttpAdapter } from "./screeps-http-adapter.js";

const DEFAULT_PRIVATE_DB_PATH =
  "F:\\SteamLibrary\\steamapps\\common\\Screeps\\server\\db.json";
const DEFAULT_USERNAME = "AksurimLab";
const DEFAULT_MMO_SHARD = "shard3";

export function createTelemetryAdapterFromEnv(): TelemetrySourceAdapter {
  const mode = (process.env.SCREEPS_SOURCE_MODE?.trim().toLowerCase() || "private");

  if (mode === "mmo") {
    const token = process.env.SCREEPS_MMO_TOKEN?.trim() ?? "";
    const username = process.env.SCREEPS_MMO_USERNAME?.trim() ?? "";
    const shard = process.env.SCREEPS_MMO_SHARD?.trim() || DEFAULT_MMO_SHARD;
    const baseUrl = process.env.SCREEPS_MMO_BASE_URL?.trim() || "https://screeps.com";

    if (!token || token === "CHANGE_ME") {
      throw new Error(
        "SCREEPS_SOURCE_MODE=mmo exige SCREEPS_MMO_TOKEN válido em apps/lab-server/.env.",
      );
    }
    if (!username || username === "CHANGE_ME") {
      throw new Error(
        "SCREEPS_SOURCE_MODE=mmo exige SCREEPS_MMO_USERNAME em apps/lab-server/.env.",
      );
    }

    return new ScreepsHttpAdapter({
      baseUrl,
      token,
      shard,
      username,
    });
  }

  const dbJsonPath =
    process.env.SCREEPS_PRIVATE_DB_PATH?.trim() || DEFAULT_PRIVATE_DB_PATH;
  const username =
    process.env.SCREEPS_PRIVATE_USERNAME?.trim() || DEFAULT_USERNAME;

  return new PrivateDbJsonAdapter({
    dbJsonPath,
    username,
    shard: "private-local",
  });
}
