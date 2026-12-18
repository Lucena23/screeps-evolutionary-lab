import fs from "node:fs";
import {
  parseEventsSegment,
  parseSnapshotSegment,
  type TelemetryReadResult,
  type TelemetrySourceAdapter,
} from "./contracts.js";

interface LokiCollection {
  name: string;
  data: Array<Record<string, unknown>>;
}

interface ScreepsPrivateDbJson {
  collections?: LokiCollection[];
}

export interface PrivateDbAdapterOptions {
  dbJsonPath: string;
  username: string;
  shard?: string;
}

function readJsonWithRetry(filePath: string, retries = 3): ScreepsPrivateDbJson {
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const content = fs.readFileSync(filePath, "utf8");
      return JSON.parse(content) as ScreepsPrivateDbJson;
    } catch (error) {
      lastError = error;
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Falha ao ler db.json do servidor privado (${filePath}): ${message}`);
}

/**
 * Adaptador estritamente SOMENTE-LEITURA para o servidor privado Steam do Screeps.
 * Lê os segmentos RawMemory (0 e 1) diretamente do db.json local, funcionando inclusive
 * após o servidor privado ser fechado (análise de histórico offline).
 */
export class PrivateDbJsonAdapter implements TelemetrySourceAdapter {
  public readonly name = "private-db-json";
  private readonly dbJsonPath: string;
  private readonly username: string;
  private readonly shard: string;

  public constructor(options: PrivateDbAdapterOptions) {
    this.dbJsonPath = options.dbJsonPath;
    this.username = options.username;
    this.shard = options.shard ?? "private-local";
  }

  public async readTelemetry(): Promise<TelemetryReadResult> {
    if (!fs.existsSync(this.dbJsonPath)) {
      throw new Error(`Arquivo db.json não encontrado em: ${this.dbJsonPath}`);
    }

    const db = readJsonWithRetry(this.dbJsonPath);
    const collections = db.collections ?? [];

    const usersCollection = collections.find((c) => c.name === "users");
    const user = usersCollection?.data.find(
      (entry) => entry.username === this.username,
    );

    if (!user || typeof user._id !== "string") {
      throw new Error(
        `Usuário '${this.username}' não encontrado na coleção users do servidor privado.`,
      );
    }

    const envCollection = collections.find((c) => c.name === "env");
    const envData = envCollection?.data[0]?.data;
    const envRecord =
      typeof envData === "object" && envData !== null
        ? (envData as Record<string, unknown>)
        : {};

    const segmentsKey = `memorySegments:${user._id}`;
    const rawSegments = envRecord[segmentsKey];
    const segments =
      typeof rawSegments === "object" && rawSegments !== null
        ? (rawSegments as Record<string, string | undefined>)
        : {};

    return {
      environment: "PRIVATE",
      shard: this.shard,
      username: this.username,
      snapshot: parseSnapshotSegment(segments["0"]),
      eventsEnvelope: parseEventsSegment(segments["1"]),
      readAt: new Date(),
    };
  }
}
