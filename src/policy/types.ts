export type CreepRole = "harvester" | "upgrader" | "builder";

export type WorkerBodyProfile = "BALANCED" | "WORK_HEAVY" | "CARRY_HEAVY";

export interface ColonyPolicyConfig {
  readonly name: string;
  readonly version: string;
  readonly kind: "B0_BASELINE";
  readonly targetHarvestersPerSource: number;
  readonly targetUpgraders: number;
  readonly targetBuilders: number;
  readonly workerBodyProfile: WorkerBodyProfile;
  readonly spawnEnergyReserveRatio: number;
  readonly repairThresholdRatio: number;
  readonly reusePathTicks: number;
  readonly snapshotIntervalTicks: number;
  readonly controllerEmergencyTicks: number;
  readonly lowBucketThreshold: number;
}

export type TelemetryEventKind =
  | "CREEP_SPAWNED"
  | "EMERGENCY_RECOVERY"
  | "HOSTILE_DETECTED"
  | "CONTROLLER_EMERGENCY"
  | "LOW_BUCKET_MODE";

export interface TelemetryEventRecord {
  readonly seq: number;
  readonly tick: number;
  readonly room: string;
  readonly kind: TelemetryEventKind;
  readonly payload: Record<string, string | number | boolean>;
}

export interface ColonySnapshotPayload {
  readonly schemaVersion: 1;
  readonly streamEpoch: number;
  readonly tick: number;
  readonly room: string;
  readonly rcl: number;
  readonly energyAvailable: number;
  readonly energyCapacity: number;
  readonly controllerProgress: number;
  readonly controllerProgressTotal: number;
  readonly ticksToDowngrade: number;
  readonly creepCounts: Record<CreepRole, number>;
  readonly totalCreeps: number;
  readonly hostileCount: number;
  readonly constructionSites: number;
  readonly cpuUsed: number;
  readonly cpuLimit: number;
  readonly bucket: number;
  readonly policyName: string;
  readonly policyVersion: string;
  readonly emergencyMode: boolean;
}

export interface TelemetryEventsEnvelope {
  readonly schemaVersion: 1;
  readonly streamEpoch: number;
  readonly lastSeq: number;
  readonly updatedTick: number;
  readonly events: TelemetryEventRecord[];
}

export interface AksurimCreepMemory {
  role: CreepRole;
  working: boolean;
  homeRoom: string;
}

export interface AksurimMemoryState {
  streamEpoch: number;
  lastSeq: number;
  eventsBuffer: TelemetryEventRecord[];
  lastHostileAlertTick: number;
  lastBucketAlertTick: number;
  lastSnapshotTick: number;
}

declare global {
  interface CreepMemory {
    role?: CreepRole;
    working?: boolean;
    homeRoom?: string;
  }

  interface Memory {
    aksurim?: AksurimMemoryState;
  }
}
