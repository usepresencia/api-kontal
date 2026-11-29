-- CreateEnum
CREATE TYPE "ReminderKind" AS ENUM ('PAYABLE', 'RECEIVABLE');

-- CreateEnum
CREATE TYPE "ReminderTiming" AS ENUM ('BEFORE', 'ON_DUE', 'AFTER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PAYABLE_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'PAYABLE_OVERDUE';
ALTER TYPE "NotificationType" ADD VALUE 'RECEIVABLE_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'RECEIVABLE_OVERDUE';

-- AlterTable
ALTER TABLE "NotificationDelivery" ADD COLUMN     "expirationSnapshot" DATE,
ADD COLUMN     "partyId" TEXT,
ADD COLUMN     "ruleId" TEXT,
ADD COLUMN     "titleId" TEXT;

-- CreateTable
CREATE TABLE "ReminderRule" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "timing" "ReminderTiming" NOT NULL,
    "days" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "templateId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReminderRule_companyId_kind_idx" ON "ReminderRule"("companyId", "kind");

-- CreateIndex
CREATE INDEX "NotificationDelivery_companyId_createdAt_idx" ON "NotificationDelivery"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "ReminderRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderRule" ADD CONSTRAINT "ReminderRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "ReminderRule" ADD CONSTRAINT "ReminderRule_timing_days_check"
  CHECK (("timing" = 'ON_DUE' AND "days" = 0) OR ("timing" <> 'ON_DUE' AND "days" BETWEEN 1 AND 30));
