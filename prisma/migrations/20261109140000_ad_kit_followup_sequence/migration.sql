-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "cashOnDelivery" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "adKit" JSONB;

-- CreateTable
CREATE TABLE "FollowUpSequence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "offerId" TEXT,
    "flowId" TEXT,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "productType" "ProductType" NOT NULL,
    "cashOnDelivery" BOOLEAN NOT NULL DEFAULT false,
    "messages" JSONB NOT NULL,
    "estimates" JSONB NOT NULL DEFAULT '[]',
    "agentRunId" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpSequence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FollowUpSequence_organizationId_productId_createdAt_idx" ON "FollowUpSequence"("organizationId", "productId", "createdAt");

-- CreateIndex
CREATE INDEX "FollowUpSequence_organizationId_flowId_idx" ON "FollowUpSequence"("organizationId", "flowId");

-- AddForeignKey
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT "FollowUpSequence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT "FollowUpSequence_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT "FollowUpSequence_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT "FollowUpSequence_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "SalesPageFlow"("id") ON DELETE SET NULL ON UPDATE CASCADE;
