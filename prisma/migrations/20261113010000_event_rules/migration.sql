-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('CREATED', 'SETTLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PAYABLE_CREATED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYABLE_PAID';
ALTER TYPE "NotificationType" ADD VALUE 'RECEIVABLE_CREATED';
ALTER TYPE "NotificationType" ADD VALUE 'RECEIVABLE_RECEIVED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsAppTemplatePurpose" ADD VALUE 'title_created';
ALTER TYPE "WhatsAppTemplatePurpose" ADD VALUE 'title_settled';

-- AlterTable
ALTER TABLE "NotificationDelivery" ADD COLUMN     "amount" DECIMAL(12,2),
ADD COLUMN     "templateId" TEXT;

-- CreateTable
CREATE TABLE "EventRule" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "event" "EventKind" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "templateId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventRule_companyId_kind_event_key" ON "EventRule"("companyId", "kind", "event");

-- AddForeignKey
ALTER TABLE "EventRule" ADD CONSTRAINT "EventRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

