-- CreateEnum
CREATE TYPE "SalesPageFlowStatus" AS ENUM ('QUEUED', 'RUNNING', 'WAITING_APPROVAL', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "SalesPageFlow" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "offerId" TEXT,
    "salesPageId" TEXT,
    "status" "SalesPageFlowStatus" NOT NULL DEFAULT 'QUEUED',
    "steps" JSONB NOT NULL,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SalesPageFlow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesPageFlow_organizationId_productId_idx" ON "SalesPageFlow"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "SalesPageFlow_organizationId_status_idx" ON "SalesPageFlow"("organizationId", "status");

-- AddForeignKey
ALTER TABLE "SalesPageFlow" ADD CONSTRAINT "SalesPageFlow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesPageFlow" ADD CONSTRAINT "SalesPageFlow_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesPageFlow" ADD CONSTRAINT "SalesPageFlow_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesPageFlow" ADD CONSTRAINT "SalesPageFlow_salesPageId_fkey" FOREIGN KEY ("salesPageId") REFERENCES "SalesPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

