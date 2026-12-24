-- CreateEnum
CREATE TYPE "OrionQuestionStatus" AS ENUM ('PENDING', 'APPROVED', 'ANSWERED', 'REJECTED', 'DEFERRED', 'RESOLVED_BY_MEMORY');

-- CreateEnum
CREATE TYPE "OrionRoiStatus" AS ENUM ('STORED', 'APPLIED', 'VALIDATED');

-- CreateTable
CREATE TABLE "OrionQuestion" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "topicKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "surpriseReason" TEXT NOT NULL,
    "surpriseScore" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "estimatedInputTokens" INTEGER NOT NULL DEFAULT 1400,
    "estimatedOutputTokens" INTEGER NOT NULL DEFAULT 450,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.0008,
    "status" "OrionQuestionStatus" NOT NULL DEFAULT 'PENDING',
    "telegramMessageId" TEXT,
    "answerSummary" TEXT,
    "actualInputTokens" INTEGER NOT NULL DEFAULT 0,
    "actualOutputTokens" INTEGER NOT NULL DEFAULT 0,
    "actualCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "roiStatus" "OrionRoiStatus" NOT NULL DEFAULT 'STORED',
    "decidedAt" TIMESTAMP(3),
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrionQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrionKnowledgeNode" (
    "id" TEXT NOT NULL,
    "topicKey" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "actionableRules" JSONB,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.75,
    "timesReferenced" INTEGER NOT NULL DEFAULT 0,
    "sourceQuestionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrionKnowledgeNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrionJournalEntry" (
    "id" TEXT NOT NULL,
    "colonyId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "metrics" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrionJournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrionQuestion_colonyId_status_createdAt_idx" ON "OrionQuestion"("colonyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OrionQuestion_topicKey_idx" ON "OrionQuestion"("topicKey");

-- CreateIndex
CREATE UNIQUE INDEX "OrionKnowledgeNode_topicKey_key" ON "OrionKnowledgeNode"("topicKey");

-- CreateIndex
CREATE INDEX "OrionKnowledgeNode_domain_updatedAt_idx" ON "OrionKnowledgeNode"("domain", "updatedAt");

-- CreateIndex
CREATE INDEX "OrionJournalEntry_colonyId_createdAt_idx" ON "OrionJournalEntry"("colonyId", "createdAt");

-- AddForeignKey
ALTER TABLE "OrionQuestion" ADD CONSTRAINT "OrionQuestion_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrionJournalEntry" ADD CONSTRAINT "OrionJournalEntry_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE SET NULL ON UPDATE CASCADE;
