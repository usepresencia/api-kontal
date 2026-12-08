-- CreateEnum
CREATE TYPE "BankMovementStatus" AS ENUM ('RECEIVED', 'CONCILIATED', 'CREATED', 'JOURNALED', 'PENDING', 'IGNORED');

-- CreateEnum
CREATE TYPE "BankMovementKind" AS ENUM ('PAYMENT', 'TRANSFER', 'FEE', 'REFUND', 'OTHER');

-- CreateEnum
CREATE TYPE "BankMovementPendingReason" AS ENUM ('UNSUPPORTED_KIND', 'PAYER_UNKNOWN', 'NO_MATCH', 'AMBIGUOUS', 'PERIOD_CLOSED', 'SETTLEMENT_BLOCKED');

-- AlterTable
ALTER TABLE "AsaasIntegration" ADD COLUMN     "statementSyncedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "BankMovement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "kind" "BankMovementKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "occurredAt" DATE NOT NULL,
    "method" "PaymentMethod",
    "counterpartyName" TEXT,
    "counterpartyDoc" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "externalPaymentId" TEXT,
    "status" "BankMovementStatus" NOT NULL DEFAULT 'RECEIVED',
    "pendingReason" "BankMovementPendingReason",
    "titleId" TEXT,
    "entryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankMovement_companyId_status_idx" ON "BankMovement"("companyId", "status");

-- CreateIndex
CREATE INDEX "BankMovement_connectionId_externalPaymentId_idx" ON "BankMovement"("connectionId", "externalPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "BankMovement_connectionId_externalId_key" ON "BankMovement"("connectionId", "externalId");

-- AddForeignKey
ALTER TABLE "BankMovement" ADD CONSTRAINT "BankMovement_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "AsaasIntegration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

