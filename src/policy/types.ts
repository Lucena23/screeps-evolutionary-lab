export type CreepRole =
  | "harvester"
  | "upgrader"
  | "builder"
  | "miner"
  | "hauler"
  | "defender"
  | "reserver"
  | "remoteMiner"
  | "remoteHauler"
  | "remoteDefender"
  | "claimer"
  | "pioneer"
  | "mineralMiner"
  | "scout";

export type WorkerBodyProfile = "BALANCED" | "WORK_HEAVY" | "CARRY_HEAVY";

export type PolicyKind = "B0_BASELINE" | "B1_UTILITY" | "L1_ADAPTIVE";

export type StrategicActionKey =
  | "BALANCED_FLOW"
  | "BOOST_UPGRADE"
  | "STABILIZE_ECONOMY"
  | "ACCELERATE_BUILD";

export interface ColonyPolicyConfig {
  readonly name: string;
  readonly version: string;
  readonly kind: PolicyKind;
  readonly parentName?: string;
  readonly parentVersion?: string;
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
  | "LOW_BUCKET_MODE"
  | "DECISION_MADE"
  | "EXPERIENCE_EVALUATED"
  | "CONSTRUCTION_PLANNED"
  | "SAFE_MODE_ACTIVATED"
  | "CREEP_RECYCLED"
  | "POLICY_PROMOTED"
  | "POLICY_ROLLED_BACK"
  | "ROOM_RESERVED"
  | "ROOM_CLAIMED"
  | "MARKET_DEAL_EXECUTED"
  | "TERMINAL_TRANSFER"
  | "ROOM_SCOUTED";

export interface TelemetryEventRecord {
  readonly seq: number;
  readonly tick: number;
  readonly room: string;
  readonly kind: TelemetryEventKind;
  readonly payload: Record<string, unknown>;
}

export interface RemoteRoomSummary {
  readonly room: string;
  readonly reservationTicks: number;
  readonly hostileActive: boolean;
}

export interface ColonyInfrastructureSummary {
  readonly extensions: number;
  readonly containers: number;
  readonly towers: number;
  readonly links: number;
  readonly linkEnergyTotal: number;
  readonly hasStorage: boolean;
  readonly storageEnergy: number;
  readonly hasTerminal?: boolean;
  readonly terminalEnergy?: number;
  readonly mineralType?: string;
  readonly mineralStored?: number;
  readonly marketCredits?: number;
  readonly gcl?: {
    readonly level: number;
    readonly progress: number;
    readonly progressTotal: number;
  };
  readonly labs?: number;
  readonly scoutTopCandidate?: {
    readonly room: string;
    readonly score: number;
    readonly sources: number;
    readonly mineral: string;
    readonly exits: number;
  };
  readonly staticMiningActive: boolean;
  readonly remoteRooms: RemoteRoomSummary[];
  readonly constructionSites?: number;
  readonly creepCounts?: Partial<Record<CreepRole, number>>;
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
  readonly infrastructure: ColonyInfrastructureSummary;
  readonly cpuUsed: number;
  readonly cpuLimit: number;
  readonly bucket: number;
  readonly policyName: string;
  readonly policyVersion: string;
  readonly policyKind: PolicyKind;
  readonly activeAction: StrategicActionKey;
  readonly emergencyMode: boolean;
}

export interface TelemetryEventsEnvelope {
  readonly schemaVersion: 1;
  readonly streamEpoch: number;
  readonly lastSeq: number;
  readonly updatedTick: number;
  readonly events: TelemetryEventRecord[];
}

export interface ColonyContextSnapshot {
  readonly contextKey: string;
  readonly rcl: number;
  readonly energyRatio: number;
  readonly creepCount: number;
  readonly constructionSites: number;
  readonly emergencyMode: boolean;
}

export interface ActionAlternativeScore {
  readonly actionKey: StrategicActionKey;
  readonly utilityScore: number;
  readonly learnedValue: number;
  readonly finalScore: number;
  readonly samples: number;
}

export interface StrategyEstimateMemory {
  samples: number;
  meanValue: number;
  lastUpdatedTick: number;
}

export interface PendingDecisionState {
  externalDecisionId: string;
  tick: number;
  evaluateAtTick: number;
  room: string;
  contextKey: string;
  actionKey: StrategicActionKey;
  baselineControllerProgress: number;
  baselineEnergyAvailable: number;
  baselineCreepCount: number;
  hadEmergency: boolean;
}

export interface PolicyOverrideState {
  commandId: string;
  policyVersion: string;
  parameters: Partial<ColonyPolicyConfig>;
  appliedAtTick: number;
  emergenciesObserved: number;
}

export interface AksurimMemoryState {
  streamEpoch: number;
  lastSeq: number;
  eventsBuffer: TelemetryEventRecord[];
  lastHostileAlertTick: number;
  lastHostileSeenTick: number;
  lastBucketAlertTick: number;
  lastSnapshotTick: number;
  activeAction: StrategicActionKey;
  activeActionByRoom?: Record<string, StrategicActionKey>;
  decisionCounter: number;
  pendingDecision: PendingDecisionState | null;
  pendingDecisionsByRoom?: Record<string, PendingDecisionState | null>;
  estimates: Record<string, StrategyEstimateMemory>;
  policyOverride?: PolicyOverrideState | null;
  lastAppliedCommandId?: string;
  roomReservations?: Record<
    string,
    { ticksRemaining: number; observedAtTick: number }
  >;
  remoteRooms?: Record<
    string,
    { lastHostileTick: number; hostileActive?: boolean; sourceIds: string[] }
  >;
  marketStats?: Record<
    string,
    {
      samples: number;
      mean: number;
      m2: number;
      lastPrice: number;
      updatedTick: number;
    }
  >;
  scoutedRooms?: Record<
    string,
    {
      room: string;
      sources: number;
      mineral: string;
      exits: number;
      owner: string | null;
      hasInvaderCore: boolean;
      score: number;
      scannedAtTick: number;
    }
  >;
}

declare global {
  interface CreepMemory {
    role?: CreepRole;
    working?: boolean;
    homeRoom?: string;
    sourceId?: Id<Source>;
    targetRoom?: string;
    idleSinceTick?: number;
  }

  interface Memory {
    aksurim?: AksurimMemoryState;
  }
}
