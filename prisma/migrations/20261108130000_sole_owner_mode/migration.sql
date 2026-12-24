-- AlterTable
ALTER TABLE "Approval" ADD COLUMN     "amount" DECIMAL(14,2),
ADD COLUMN     "autoApprovalRule" TEXT,
ADD COLUMN     "autoApproved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "currency" VARCHAR(3);

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "soleOwnerAutoApproveOffers" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "soleOwnerAutoPublish" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "soleOwnerAutoSend" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "soleOwnerAutoSpend" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "soleOwnerMode" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "soleOwnerSpendCapCop" DECIMAL(14,2);

