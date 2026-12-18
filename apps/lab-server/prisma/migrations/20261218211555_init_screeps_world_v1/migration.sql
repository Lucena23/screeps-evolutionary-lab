-- CreateEnum
CREATE TYPE "EnvironmentKind" AS ENUM ('PRIVATE', 'PTR', 'MMO');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "PolicyKind" AS ENUM ('B0_BASELINE', 'B1_UTILITY', 'L1_ADAPTIVE', 'EVOLUTIONARY');

-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED', 'ROLLED_BACK');

-- CreateEnum
CREATE TYPE "ExperienceStatus" AS ENUM ('PENDING', 'EVALUATED', 'INCONCLUSIVE');

-- CreateEnum
CREATE TYPE "AiAnalysisStatus" AS ENUM ('MOCK', 'COMPLETED', 'FAILED', 'REJECTED');

-- CreateTable
CREATE TABLE "Colony" (
    "id" TEXT NOT NULL,
    "environment" "EnvironmentKind" NOT NULL DEFAULT 'PRIVATE',
    "shard" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Colony_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncSession" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "streamEpoch" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "lastSeqSynced" INTEGER,
    "lastTickSynced" INTEGER,
    "eventsIngested" INTEGER NOT NULL DEFAULT 0,
    "gapsDetected" INTEGER NOT NULL DEFAULT 0,
    "status" "SyncStatus" NOT NULL DEFAULT 'RUNNING',
    "errorMessage" TEXT,

    CONSTRAINT "SyncSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ColonySnapshot" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "syncSessionId" TEXT,
    "tick" INTEGER NOT NULL,
    "rcl" INTEGER NOT NULL,
    "energyAvailable" INTEGER NOT NULL,
    "energyCapacity" INTEGER NOT NULL,
    "controllerProgress" INTEGER NOT NULL DEFAULT 0,
    "creepCount" INTEGER NOT NULL DEFAULT 0,
    "cpuUsed" DOUBLE PRECISION,
    "cpuLimit" DOUBLE PRECISION,
    "bucket" INTEGER,
    "memoryBytes" INTEGER,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ColonySnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelemetryEvent" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "syncSessionId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "streamEpoch" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "tick" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelemetryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersion" (
    "id" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "kind" "PolicyKind" NOT NULL,
    "parameters" JSONB NOT NULL,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),

    CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Decision" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "externalDecisionId" TEXT,
    "tick" INTEGER NOT NULL,
    "contextKey" TEXT NOT NULL,
    "context" JSONB NOT NULL,
    "actionKey" TEXT NOT NULL,
    "alternatives" JSONB,
    "score" DOUBLE PRECISION,
    "reason" TEXT,
    "wasExploratory" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Experience" (
    "id" TEXT NOT NULL,
    "decisionId" TEXT NOT NULL,
    "expectedOutcome" JSONB,
    "actualOutcome" JSONB,
    "reward" DOUBLE PRECISION,
    "evaluationTick" INTEGER,
    "status" "ExperienceStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Experience_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StrategyEstimate" (
    "id" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "contextKey" TEXT NOT NULL,
    "actionKey" TEXT NOT NULL,
    "samples" INTEGER NOT NULL DEFAULT 0,
    "meanValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "variance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastUpdatedTick" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StrategyEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAnalysis" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "syncSessionId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'deepseek',
    "model" TEXT NOT NULL,
    "promptSummary" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "AiAnalysisStatus" NOT NULL DEFAULT 'MOCK',
    "diagnosis" TEXT NOT NULL,
    "proposals" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Colony_environment_shard_room_key" ON "Colony"("environment", "shard", "room");

-- CreateIndex
CREATE INDEX "SyncSession_colonyId_startedAt_idx" ON "SyncSession"("colonyId", "startedAt");

-- CreateIndex
CREATE INDEX "ColonySnapshot_colonyId_observedAt_idx" ON "ColonySnapshot"("colonyId", "observedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ColonySnapshot_colonyId_tick_key" ON "ColonySnapshot"("colonyId", "tick");

-- CreateIndex
CREATE INDEX "TelemetryEvent_colonyId_tick_idx" ON "TelemetryEvent"("colonyId", "tick");

-- CreateIndex
CREATE INDEX "TelemetryEvent_colonyId_kind_idx" ON "TelemetryEvent"("colonyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "TelemetryEvent_colonyId_streamEpoch_seq_key" ON "TelemetryEvent"("colonyId", "streamEpoch", "seq");

-- CreateIndex
CREATE INDEX "PolicyVersion_status_kind_idx" ON "PolicyVersion"("status", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_name_version_key" ON "PolicyVersion"("name", "version");

-- CreateIndex
CREATE INDEX "Decision_colonyId_tick_idx" ON "Decision"("colonyId", "tick");

-- CreateIndex
CREATE INDEX "Decision_policyVersionId_contextKey_actionKey_idx" ON "Decision"("policyVersionId", "contextKey", "actionKey");

-- CreateIndex
CREATE UNIQUE INDEX "Experience_decisionId_key" ON "Experience"("decisionId");

-- CreateIndex
CREATE INDEX "Experience_status_idx" ON "Experience"("status");

-- CreateIndex
CREATE UNIQUE INDEX "StrategyEstimate_policyVersionId_contextKey_actionKey_key" ON "StrategyEstimate"("policyVersionId", "contextKey", "actionKey");

-- CreateIndex
CREATE INDEX "AiAnalysis_colonyId_createdAt_idx" ON "AiAnalysis"("colonyId", "createdAt");

-- AddForeignKey
ALTER TABLE "SyncSession" ADD CONSTRAINT "SyncSession_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColonySnapshot" ADD CONSTRAINT "ColonySnapshot_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColonySnapshot" ADD CONSTRAINT "ColonySnapshot_syncSessionId_fkey" FOREIGN KEY ("syncSessionId") REFERENCES "SyncSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelemetryEvent" ADD CONSTRAINT "TelemetryEvent_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelemetryEvent" ADD CONSTRAINT "TelemetryEvent_syncSessionId_fkey" FOREIGN KEY ("syncSessionId") REFERENCES "SyncSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "PolicyVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Experience" ADD CONSTRAINT "Experience_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "Decision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StrategyEstimate" ADD CONSTRAINT "StrategyEstimate_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysis" ADD CONSTRAINT "AiAnalysis_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysis" ADD CONSTRAINT "AiAnalysis_syncSessionId_fkey" FOREIGN KEY ("syncSessionId") REFERENCES "SyncSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
