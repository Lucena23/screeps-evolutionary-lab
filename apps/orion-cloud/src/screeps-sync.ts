import type { NeonQueryFunction } from "@neondatabase/serverless";
import type { OrionCloudEnv } from "./env.js";

export type SqlClient = NeonQueryFunction<false, false>;

interface RawSnapshot {
  tick: number;
  room: string;
  rcl: number;
  controllerProgress: number;
  energyAvailable: number;
  energyCapacity: number;
  totalCreeps?: number;
  creepsTotal?: number;
  creepCount?: number;
  creepCounts?: Record<string, number>;
  hostileCount?: number;
  cpuUsed?: number;
  cpuLimit?: number;
  cpuBucket?: number;
  bucket?: number;
  memoryBytes?: number;
  policyName?: string;
  policyVersion?: string;
  policyKind?: string;
  infrastructure?: Record<string, unknown>;
}

interface RawEvent {
  seq: number;
  tick: number;
  room: string;
  kind: string;
  payload?: Record<string, unknown>;
}

interface RawEventsEnvelope {
  schemaVersion?: number;
  streamEpoch: number;
  lastSeq: number;
  updatedTick: number;
  events: RawEvent[];
}

export interface CloudSyncSummary {
  colonyId: string;
  room: string;
  snapshotTick: number | null;
  eventsIngested: number;
  eventsSkippedDuplicates: number;
  gapsDetected: number;
  criticalEvents: Array<{ kind: string; tick: number; payload: Record<string, unknown> }>;
}

const CRITICAL_KINDS = new Set([
  "HOSTILE_DETECTED",
  "EMERGENCY_RECOVERY",
  "SAFE_MODE_ACTIVATED",
  "POLICY_ROLLED_BACK",
  "CONTROLLER_EMERGENCY",
]);

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

async function fetchScreepsSegment(
  env: OrionCloudEnv,
  segment: number,
): Promise<string | null> {
  const token = env.SCREEPS_MMO_TOKEN?.trim();
  if (!token || token === "CHANGE_ME") {
    throw new Error("SCREEPS_MMO_TOKEN não configurado nos Secrets da Cloudflare.");
  }
  const baseUrl = (env.SCREEPS_MMO_BASE_URL || "https://screeps.com").replace(/\/+$/, "");
  const shard = env.SCREEPS_MMO_SHARD || "shard3";
  const url = `${baseUrl}/api/user/memory-segment?segment=${segment}&shard=${encodeURIComponent(shard)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: { "X-Token": token, Accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error(`Screeps API HTTP ${res.status} ao ler segmento ${segment}`);
  }
  const json = (await res.json()) as { ok?: number; data?: string; error?: string };
  if (json.ok !== 1) {
    throw new Error(json.error || `Screeps API retornou erro no segmento ${segment}`);
  }
  return typeof json.data === "string" && json.data.trim() ? json.data : null;
}

export async function writeScreepsCommandSegment(
  env: OrionCloudEnv,
  payload: Record<string, unknown>,
): Promise<void> {
  const enabled = env.SCREEPS_MMO_WRITE_ENABLED?.trim().toLowerCase() === "true";
  const token = env.SCREEPS_MMO_WRITE_TOKEN?.trim();
  if (!enabled || !token || token === "CHANGE_ME") {
    throw new Error("Canal de escrita MMO (SCREEPS_MMO_WRITE_ENABLED/TOKEN) não habilitado.");
  }
  const baseUrl = (env.SCREEPS_MMO_BASE_URL || "https://screeps.com").replace(/\/+$/, "");
  const shard = env.SCREEPS_MMO_SHARD || "shard3";

  const res = await fetch(`${baseUrl}/api/user/memory-segment`, {
    method: "POST",
    headers: { "X-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ segment: 2, shard, data: JSON.stringify(payload) }),
  });
  if (!res.ok) {
    throw new Error(`Falha ao gravar segmento 2 no Screeps MMO (HTTP ${res.status})`);
  }
}

export async function syncScreepsToNeon(
  sql: SqlClient,
  env: OrionCloudEnv,
): Promise<CloudSyncSummary> {
  const [rawSnap, rawEv] = await Promise.all([
    fetchScreepsSegment(env, 0),
    fetchScreepsSegment(env, 1),
  ]);

  const snapshot = rawSnap ? (JSON.parse(rawSnap) as RawSnapshot) : null;
  const envelope = rawEv ? (JSON.parse(rawEv) as RawEventsEnvelope) : null;

  if (!snapshot) {
    throw new Error("Segmento 0 (snapshot) vazio no Screeps MMO.");
  }

  const shard = env.SCREEPS_MMO_SHARD || "shard3";
  const username = env.SCREEPS_MMO_USERNAME?.trim() || "Lucena";
  const room = snapshot.room;
  const now = new Date().toISOString();

  // 1. Upsert Colony (colunas exatas: id, environment, shard, room, name, createdAt, updatedAt)
  const existingColonies = (await sql`
    SELECT "id" FROM "Colony"
    WHERE "environment" = 'MMO' AND "shard" = ${shard} AND "room" = ${room}
    LIMIT 1
  `) as Array<{ id: string }>;

  let colonyId: string;
  if (existingColonies.length > 0) {
    colonyId = existingColonies[0].id;
    await sql`UPDATE "Colony" SET "updatedAt" = ${now}::timestamptz WHERE "id" = ${colonyId}`;
  } else {
    colonyId = genId("col");
    await sql`
      INSERT INTO "Colony" ("id", "name", "environment", "shard", "room", "createdAt", "updatedAt")
      VALUES (${colonyId}, ${`Colônia ${username} - Sala ${room}`}, 'MMO', ${shard}, ${room}, ${now}::timestamptz, ${now}::timestamptz)
    `;
  }

  // 2. Ensure PolicyVersion (colunas exatas: parameters, kind, status)
  const policyName = snapshot.policyName || "l1-contextual-adaptive";
  const policyVersion = snapshot.policyVersion || "0.2.0";
  const policyKind = snapshot.policyKind || "L1_ADAPTIVE";

  const existingPol = (await sql`
    SELECT "id" FROM "PolicyVersion"
    WHERE "name" = ${policyName} AND "version" = ${policyVersion}
    LIMIT 1
  `) as Array<{ id: string }>;

  let policyVersionId: string;
  if (existingPol.length > 0) {
    policyVersionId = existingPol[0].id;
  } else {
    policyVersionId = genId("pol");
    await sql`
      INSERT INTO "PolicyVersion" ("id", "name", "version", "kind", "parameters", "status", "createdAt")
      VALUES (${policyVersionId}, ${policyName}, ${policyVersion}, ${policyKind}::"PolicyKind", '{}'::jsonb, 'ACTIVE', ${now}::timestamptz)
    `;
  }

  // 3. Criar SyncSession
  const syncSessionId = genId("sync");
  const streamEpoch = envelope?.streamEpoch ?? 1;
  await sql`
    INSERT INTO "SyncSession" ("id", "colonyId", "streamEpoch", "startedAt", "status")
    VALUES (${syncSessionId}, ${colonyId}, ${streamEpoch}, ${now}::timestamptz, 'RUNNING')
  `;

  // 4. Upsert ColonySnapshot (colunas exatas do schema.prisma + totalCreeps real)
  const summedRoles = snapshot.creepCounts
    ? Object.values(snapshot.creepCounts).reduce((acc, n) => acc + Number(n || 0), 0)
    : 0;
  const creepCount =
    snapshot.totalCreeps ?? snapshot.creepCount ?? snapshot.creepsTotal ?? summedRoles;
  const bucket = snapshot.bucket ?? snapshot.cpuBucket ?? 10000;
  const infraPayload = {
    ...(snapshot.infrastructure ?? {}),
    ...(typeof snapshot.hostileCount === "number"
      ? { hostileCount: snapshot.hostileCount }
      : {}),
  };
  await sql`
    INSERT INTO "ColonySnapshot" (
      "id", "colonyId", "syncSessionId", "tick", "rcl",
      "energyAvailable", "energyCapacity", "controllerProgress", "creepCount",
      "cpuUsed", "cpuLimit", "bucket", "memoryBytes", "infrastructure",
      "observedAt", "capturedAt"
    )
    VALUES (
      ${genId("snp")}, ${colonyId}, ${syncSessionId}, ${snapshot.tick}, ${snapshot.rcl},
      ${snapshot.energyAvailable ?? 0}, ${snapshot.energyCapacity ?? 0},
      ${snapshot.controllerProgress ?? 0}, ${creepCount},
      ${snapshot.cpuUsed ?? 0}, ${snapshot.cpuLimit ?? 20}, ${bucket},
      ${snapshot.memoryBytes ?? 0}, ${JSON.stringify(infraPayload)}::jsonb,
      ${now}::timestamptz, ${now}::timestamptz
    )
    ON CONFLICT ("colonyId", "tick") DO UPDATE SET
      "rcl" = EXCLUDED."rcl",
      "energyAvailable" = EXCLUDED."energyAvailable",
      "energyCapacity" = EXCLUDED."energyCapacity",
      "controllerProgress" = EXCLUDED."controllerProgress",
      "creepCount" = EXCLUDED."creepCount",
      "cpuUsed" = EXCLUDED."cpuUsed",
      "bucket" = EXCLUDED."bucket",
      "infrastructure" = EXCLUDED."infrastructure",
      "observedAt" = EXCLUDED."observedAt"
  `;

  // 5. Filtrar em memória apenas eventos com seq > último seq já salvo (economiza subrequests na Cloudflare)
  const maxSeqRows = (await sql`
    SELECT COALESCE(MAX("seq"), 0)::int AS "maxSeq"
    FROM "TelemetryEvent"
    WHERE "colonyId" = ${colonyId} AND "streamEpoch" = ${streamEpoch}
  `) as Array<{ maxSeq: number }>;
  const lastSavedSeq = Number(maxSeqRows[0]?.maxSeq ?? 0);

  let eventsIngested = 0;
  let eventsSkippedDuplicates = 0;
  const criticalEvents: Array<{ kind: string; tick: number; payload: Record<string, unknown> }> = [];
  const allEvents = Array.isArray(envelope?.events) ? envelope.events : [];
  const newEvents = allEvents.filter((ev) => ev.seq > lastSavedSeq);
  eventsSkippedDuplicates = allEvents.length - newEvents.length;

  // Limita a 6 novos eventos por invocação para ficar sempre abaixo do limite de 50 subrequests do plano Free
  for (const ev of newEvents.slice(0, 6)) {
    const payload = ev.payload ?? {};
    const inserted = (await sql`
      INSERT INTO "TelemetryEvent" (
        "id", "colonyId", "syncSessionId", "schemaVersion", "streamEpoch", "seq", "tick", "kind", "payload", "receivedAt"
      )
      VALUES (
        ${genId("ev")}, ${colonyId}, ${syncSessionId}, ${envelope?.schemaVersion ?? 1},
        ${streamEpoch}, ${ev.seq}, ${ev.tick}, ${ev.kind}, ${JSON.stringify(payload)}::jsonb, ${now}::timestamptz
      )
      ON CONFLICT ("colonyId", "streamEpoch", "seq") DO NOTHING
      RETURNING "id"
    `) as Array<{ id: string }>;

    if (inserted.length === 0) {
      eventsSkippedDuplicates += 1;
      continue;
    }

    eventsIngested += 1;
    if (CRITICAL_KINDS.has(ev.kind)) {
      criticalEvents.push({ kind: ev.kind, tick: ev.tick, payload });
    }

    if (ev.kind === "DECISION_MADE" && typeof payload.externalDecisionId === "string") {
      const existingDec = (await sql`
        SELECT "id" FROM "Decision" WHERE "externalDecisionId" = ${payload.externalDecisionId} LIMIT 1
      `) as Array<{ id: string }>;
      if (existingDec.length === 0) {
        await sql`
          INSERT INTO "Decision" (
            "id", "colonyId", "policyVersionId", "externalDecisionId", "tick",
            "contextKey", "context", "actionKey", "score", "reason", "alternatives", "wasExploratory", "createdAt"
          )
          VALUES (
            ${genId("dec")}, ${colonyId}, ${policyVersionId}, ${payload.externalDecisionId},
            ${ev.tick}, ${String(payload.contextKey ?? "UNKNOWN")},
            ${JSON.stringify(payload.context ?? {})}::jsonb,
            ${String(payload.actionKey ?? "BALANCED_FLOW")},
            ${Number(payload.score ?? 0)},
            ${String(payload.reason ?? "")},
            ${JSON.stringify(payload.alternatives ?? [])}::jsonb,
            ${Boolean(payload.wasExploratory)},
            ${now}::timestamptz
          )
        `;
      }
    } else if (
      ev.kind === "EXPERIENCE_EVALUATED" &&
      typeof payload.externalDecisionId === "string"
    ) {
      const decRows = (await sql`
        SELECT "id" FROM "Decision" WHERE "externalDecisionId" = ${payload.externalDecisionId} LIMIT 1
      `) as Array<{ id: string }>;
      if (decRows.length > 0) {
        await sql`
          INSERT INTO "Experience" (
            "id", "decisionId", "evaluationTick", "reward",
            "actualOutcome", "status", "createdAt", "updatedAt"
          )
          VALUES (
            ${genId("exp")}, ${decRows[0].id}, ${ev.tick},
            ${Number(payload.reward ?? 0)},
            ${JSON.stringify({
              deltaControllerProgress: Number(payload.deltaControllerProgress ?? 0),
              deltaEnergy: Number(payload.deltaEnergy ?? 0),
              hadEmergency: Boolean(payload.hadEmergency),
            })}::jsonb,
            'EVALUATED', ${now}::timestamptz, ${now}::timestamptz
          )
          ON CONFLICT ("decisionId") DO UPDATE SET
            "reward" = EXCLUDED."reward",
            "actualOutcome" = EXCLUDED."actualOutcome",
            "evaluationTick" = EXCLUDED."evaluationTick",
            "status" = 'EVALUATED',
            "updatedAt" = EXCLUDED."updatedAt"
        `;
      }

      if (typeof payload.contextKey === "string" && typeof payload.actionKey === "string") {
        await sql`
          INSERT INTO "StrategyEstimate" (
            "id", "policyVersionId", "contextKey", "actionKey", "samples", "meanValue", "variance", "lastUpdatedTick", "updatedAt"
          )
          VALUES (
            ${genId("est")}, ${policyVersionId}, ${payload.contextKey}, ${payload.actionKey},
            ${Number(payload.samples ?? 1)}, ${Number(payload.meanValue ?? 0)}, 0,
            ${ev.tick}, ${now}::timestamptz
          )
          ON CONFLICT ("policyVersionId", "contextKey", "actionKey") DO UPDATE SET
            "samples" = EXCLUDED."samples",
            "meanValue" = EXCLUDED."meanValue",
            "lastUpdatedTick" = EXCLUDED."lastUpdatedTick",
            "updatedAt" = EXCLUDED."updatedAt"
        `;
      }
    }
  }

  // 6. Finalizar SyncSession
  await sql`
    UPDATE "SyncSession"
    SET "status" = 'COMPLETED',
        "finishedAt" = ${now}::timestamptz,
        "lastTickSynced" = ${snapshot.tick},
        "lastSeqSynced" = ${envelope?.lastSeq ?? 0},
        "eventsIngested" = ${eventsIngested},
        "gapsDetected" = 0
    WHERE "id" = ${syncSessionId}
  `;

  return {
    colonyId,
    room,
    snapshotTick: snapshot.tick,
    eventsIngested,
    eventsSkippedDuplicates,
    gapsDetected: 0,
    criticalEvents,
  };
}
