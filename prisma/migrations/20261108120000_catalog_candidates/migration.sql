-- CreateEnum
CREATE TYPE "CatalogCandidateStatus" AS ENUM ('NEW', 'ANALYZED', 'DISCARDED', 'IMPORTED');

-- CreateEnum
CREATE TYPE "CandidateVerdict" AS ENUM ('GANADOR', 'PROMETEDOR', 'DESCARTAR');

-- CreateEnum
CREATE TYPE "CatalogAuthHeader" AS ENUM ('INTEGRATION_KEY', 'BEARER');

-- CreateTable
CREATE TABLE "CatalogConnection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "tokenLast4" VARCHAR(4) NOT NULL,
    "authHeader" "CatalogAuthHeader" NOT NULL DEFAULT 'INTEGRATION_KEY',
    "status" "IntegrationStatus" NOT NULL DEFAULT 'CONFIGURED',
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" VARCHAR(300),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductScoutSettings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "shippingCostAssumption" DECIMAL(14,2),
    "returnRatePct" DECIMAL(5,2),
    "returnCostAssumption" DECIMAL(14,2),
    "autoImportWinners" BOOLEAN NOT NULL DEFAULT false,
    "autoLaunchFunnel" BOOLEAN NOT NULL DEFAULT false,
    "minScoreForAutoImport" INTEGER NOT NULL DEFAULT 70,
    "maxAutoImportsPerRun" INTEGER NOT NULL DEFAULT 5,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductScoutSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogCandidate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "externalId" VARCHAR(120) NOT NULL,
    "dataOrigin" "DataOrigin" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "imageUrls" TEXT[],
    "supplierCost" DECIMAL(14,2),
    "suggestedPrice" DECIMAL(14,2),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'COP',
    "stock" INTEGER,
    "category" TEXT,
    "supplierName" TEXT,
    "raw" JSONB NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL,
    "status" "CatalogCandidateStatus" NOT NULL DEFAULT 'NEW',
    "score" INTEGER,
    "verdict" "CandidateVerdict",
    "scoreBreakdown" JSONB,
    "missingData" JSONB,
    "assumptionsSnapshot" JSONB,
    "lastAgentRunId" TEXT,
    "analyzedAt" TIMESTAMP(3),
    "discardedAt" TIMESTAMP(3),
    "importedProductId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogConnection_organizationId_provider_key" ON "CatalogConnection"("organizationId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "ProductScoutSettings_organizationId_key" ON "ProductScoutSettings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogCandidate_importedProductId_key" ON "CatalogCandidate"("importedProductId");

-- CreateIndex
CREATE INDEX "CatalogCandidate_organizationId_status_idx" ON "CatalogCandidate"("organizationId", "status");

-- CreateIndex
CREATE INDEX "CatalogCandidate_organizationId_verdict_idx" ON "CatalogCandidate"("organizationId", "verdict");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogCandidate_organizationId_source_externalId_key" ON "CatalogCandidate"("organizationId", "source", "externalId");

-- AddForeignKey
ALTER TABLE "CatalogConnection" ADD CONSTRAINT "CatalogConnection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductScoutSettings" ADD CONSTRAINT "ProductScoutSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogCandidate" ADD CONSTRAINT "CatalogCandidate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogCandidate" ADD CONSTRAINT "CatalogCandidate_importedProductId_fkey" FOREIGN KEY ("importedProductId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

