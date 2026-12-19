-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'STANDBY', 'APPROVED', 'APPLIED', 'REJECTED', 'DISCARDED');

-- CreateTable
CREATE TABLE "PolicyProposal" (
    "id" TEXT NOT NULL,
    "aiAnalysisId" TEXT NOT NULL,
    "colonyId" TEXT NOT NULL,
    "parameter" TEXT NOT NULL,
    "currentValue" TEXT NOT NULL,
    "suggestedValue" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "isAutoApplicable" BOOLEAN NOT NULL DEFAULT true,
    "appliedPolicyVersionId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PolicyProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PolicyProposal_colonyId_status_createdAt_idx" ON "PolicyProposal"("colonyId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "PolicyProposal" ADD CONSTRAINT "PolicyProposal_aiAnalysisId_fkey" FOREIGN KEY ("aiAnalysisId") REFERENCES "AiAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyProposal" ADD CONSTRAINT "PolicyProposal_colonyId_fkey" FOREIGN KEY ("colonyId") REFERENCES "Colony"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyProposal" ADD CONSTRAINT "PolicyProposal_appliedPolicyVersionId_fkey" FOREIGN KEY ("appliedPolicyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
