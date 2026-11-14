-- CreateEnum
CREATE TYPE "AsaasEnvironment" AS ENUM ('SANDBOX', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "AsaasMethod" AS ENUM ('PIX', 'BOLETO', 'CREDIT_CARD');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('PENDING', 'CONFIRMED', 'RECEIVED', 'OVERDUE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PendingSettlementReason" AS ENUM ('MISSING_ROLE', 'PERIOD_CLOSED', 'TITLE_NOT_OPEN', 'OTHER');

-- CreateEnum
CREATE TYPE "PendingSettlementStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'SETTLEMENT_PENDING';

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'BOLETO';

-- AlterEnum
ALTER TYPE "WhatsAppTemplatePurpose" ADD VALUE 'charge';

-- CreateTable
CREATE TABLE "AsaasIntegration" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "environment" "AsaasEnvironment" NOT NULL,
    "apiKeyCiphertext" TEXT NOT NULL,
    "apiKeyLast4" TEXT NOT NULL,
    "webhookTokenHash" TEXT NOT NULL,
    "webhookId" TEXT,
    "webhookStatus" TEXT NOT NULL DEFAULT 'OK',
    "methods" "AsaasMethod"[],
    "chargeByDefault" BOOLEAN NOT NULL DEFAULT false,
    "cashAccountId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONNECTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AsaasIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TitleCharge" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "asaasPaymentId" TEXT NOT NULL,
    "asaasCustomerId" TEXT NOT NULL,
    "publicToken" TEXT NOT NULL,
    "methods" "AsaasMethod"[],
    "billingType" "AsaasMethod",
    "status" "ChargeStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(12,2) NOT NULL,
    "invoiceUrl" TEXT NOT NULL,
    "outdated" BOOLEAN NOT NULL DEFAULT false,
    "lastError" TEXT,
    "settledEntryId" TEXT,
    "paidMethod" "PaymentMethod",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TitleCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AsaasWebhookEvent" (
    "id" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "asaasPaymentId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "AsaasWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingSettlement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "reason" "PendingSettlementReason" NOT NULL,
    "missingRole" "PresetRole",
    "status" "PendingSettlementStatus" NOT NULL DEFAULT 'OPEN',
    "payload" JSONB NOT NULL,
    "lastNotifiedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AsaasIntegration_companyId_key" ON "AsaasIntegration"("companyId");

-- CreateIndex
CREATE INDEX "AsaasIntegration_cashAccountId_idx" ON "AsaasIntegration"("cashAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "TitleCharge_titleId_key" ON "TitleCharge"("titleId");

-- CreateIndex
CREATE UNIQUE INDEX "TitleCharge_publicToken_key" ON "TitleCharge"("publicToken");

-- CreateIndex
CREATE UNIQUE INDEX "TitleCharge_settledEntryId_key" ON "TitleCharge"("settledEntryId");

-- CreateIndex
CREATE INDEX "TitleCharge_companyId_status_idx" ON "TitleCharge"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TitleCharge_integrationId_asaasPaymentId_key" ON "TitleCharge"("integrationId", "asaasPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "AsaasWebhookEvent_integrationId_eventId_key" ON "AsaasWebhookEvent"("integrationId", "eventId");

-- CreateIndex
CREATE INDEX "PendingSettlement_companyId_status_idx" ON "PendingSettlement"("companyId", "status");

-- CreateIndex
CREATE INDEX "PendingSettlement_chargeId_idx" ON "PendingSettlement"("chargeId");

-- AddForeignKey
ALTER TABLE "AsaasIntegration" ADD CONSTRAINT "AsaasIntegration_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AsaasIntegration" ADD CONSTRAINT "AsaasIntegration_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "BillingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TitleCharge" ADD CONSTRAINT "TitleCharge_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TitleCharge" ADD CONSTRAINT "TitleCharge_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "AsaasIntegration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AsaasWebhookEvent" ADD CONSTRAINT "AsaasWebhookEvent_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "AsaasIntegration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingSettlement" ADD CONSTRAINT "PendingSettlement_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "TitleCharge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

