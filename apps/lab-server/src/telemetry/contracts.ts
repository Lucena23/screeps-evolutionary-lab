export type ScreepsEnvironment = "PRIVATE" | "PTR" | "MMO";

export interface RawSnapshotPayload {
  schemaVersion: number;
  streamEpoch: number;
  tick: number;
  room: string;
  rcl: number;
  energyAvailable: number;
  energyCapacity: number;
  controllerProgress: number;
  controllerProgressTotal: number;
  ticksToDowngrade: number;
  creepCounts: {
    harvester: number;
    upgrader: number;
    builder: number;
  };
  totalCreeps: number;
  hostileCount: number;
  constructionSites: number;
  infrastructure?: {
    extensions: number;
    containers: number;
    towers: number;
    links?: number;
    linkEnergyTotal?: number;
    hasStorage: boolean;
    storageEnergy?: number;
    staticMiningActive: boolean;
    remoteRooms?: Array<{
      room: string;
      reservationTicks: number;
      hostileActive: boolean;
    }>;
  };
  cpuUsed: number;
  cpuLimit: number;
  bucket: number;
  policyName: string;
  policyVersion: string;
  policyKind?: string;
  activeAction?: string;
  emergencyMode: boolean;
}

export interface RawTelemetryEvent {
  seq: number;
  tick: number;
  room: string;
  kind: string;
  payload: Record<string, unknown>;
}

export interface RawEventsEnvelope {
  schemaVersion: number;
  streamEpoch: number;
  lastSeq: number;
  updatedTick: number;
  events: RawTelemetryEvent[];
}

export interface TelemetryReadResult {
  environment: ScreepsEnvironment;
  shard: string;
  username: string;
  snapshot: RawSnapshotPayload | null;
  eventsEnvelope: RawEventsEnvelope | null;
  readAt: Date;
}

export interface TelemetrySourceAdapter {
  readonly name: string;
  readTelemetry(): Promise<TelemetryReadResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSnapshotSegment(raw: string | undefined): RawSnapshotPayload | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) {
    throw new Error("Segmento 0 (snapshot) não é um objeto JSON válido.");
  }
  if (
    typeof parsed.tick !== "number" ||
    typeof parsed.room !== "string" ||
    typeof parsed.rcl !== "number"
  ) {
    throw new Error("Segmento 0 (snapshot) não contém campos obrigatórios (tick, room, rcl).");
  }
  return parsed as unknown as RawSnapshotPayload;
}

export function parseEventsSegment(raw: string | undefined): RawEventsEnvelope | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.events)) {
    throw new Error("Segmento 1 (events) não é um envelope JSON válido.");
  }
  if (typeof parsed.streamEpoch !== "number" || typeof parsed.lastSeq !== "number") {
    throw new Error("Segmento 1 (events) não contém streamEpoch/lastSeq válidos.");
  }
  return parsed as unknown as RawEventsEnvelope;
}
