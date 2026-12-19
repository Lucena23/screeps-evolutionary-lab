import {
  parseEventsSegment,
  parseSnapshotSegment,
  type TelemetryReadResult,
  type TelemetrySourceAdapter,
} from "./contracts.js";

export interface ScreepsHttpAdapterOptions {
  baseUrl?: string;
  token: string;
  shard: string;
  username: string;
}

interface ScreepsSegmentResponse {
  ok?: number;
  data?: string;
  error?: string;
}

/**
 * Adaptador estritamente SOMENTE-LEITURA (GET) para o Screeps World MMO.
 * Lê os segmentos RawMemory 0 e 1 via X-Token com timeout e detecção de rate-limit (429).
 * Nunca envia comandos POST nem altera estado no servidor remoto.
 */
export class ScreepsHttpAdapter implements TelemetrySourceAdapter {
  public readonly name = "screeps-mmo-http-readonly";
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly shard: string;
  private readonly username: string;

  public constructor(options: ScreepsHttpAdapterOptions) {
    this.baseUrl = (options.baseUrl ?? "https://screeps.com").replace(/\/+$/, "");
    this.token = options.token;
    this.shard = options.shard;
    this.username = options.username;
  }

  private async fetchSegment(segment: number): Promise<string | undefined> {
    const url = `${this.baseUrl}/api/user/memory-segment?segment=${segment}&shard=${encodeURIComponent(this.shard)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "X-Token": this.token,
          Accept: "application/json",
        },
        signal: controller.signal,
      });

      if (response.status === 429) {
        throw new Error(
          "Rate limit atingido no Screeps MMO (HTTP 429). Aguarde antes de sincronizar novamente.",
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new Error(
          "Token Screeps MMO inválido ou sem permissão de leitura em GET /api/user/memory-segment.",
        );
      }

      if (!response.ok) {
        throw new Error(
          `Erro HTTP ${response.status} ao ler memory-segment=${segment} no shard ${this.shard}.`,
        );
      }

      const body = (await response.json()) as ScreepsSegmentResponse;
      if (body.ok !== 1) {
        throw new Error(
          `API Screeps retornou erro ao ler segment ${segment}: ${body.error ?? "desconhecido"}`,
        );
      }

      return typeof body.data === "string" ? body.data : undefined;
    } finally {
      clearTimeout(timeout);
    }
  }

  public async readTelemetry(): Promise<TelemetryReadResult> {
    const [rawSnapshot, rawEvents] = await Promise.all([
      this.fetchSegment(0),
      this.fetchSegment(1),
    ]);

    return {
      environment: "MMO",
      shard: this.shard,
      username: this.username,
      snapshot: parseSnapshotSegment(rawSnapshot),
      eventsEnvelope: parseEventsSegment(rawEvents),
      readAt: new Date(),
    };
  }
}
