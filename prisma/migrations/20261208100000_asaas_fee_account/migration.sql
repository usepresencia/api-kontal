-- AlterTable
ALTER TABLE "AsaasIntegration" ADD COLUMN     "feeAccountId" TEXT;

-- CreateIndex
CREATE INDEX "AsaasIntegration_feeAccountId_idx" ON "AsaasIntegration"("feeAccountId");

-- AddForeignKey
ALTER TABLE "AsaasIntegration" ADD CONSTRAINT "AsaasIntegration_feeAccountId_fkey" FOREIGN KEY ("feeAccountId") REFERENCES "BillingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

