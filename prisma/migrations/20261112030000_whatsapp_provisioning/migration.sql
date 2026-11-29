-- CreateEnum
CREATE TYPE "WhatsAppAutoReplyKind" AS ENUM ('ACCEPTED', 'REFUSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsAppTemplatePurpose" ADD VALUE 'consent';
ALTER TYPE "WhatsAppTemplatePurpose" ADD VALUE 'reminder_due';
ALTER TYPE "WhatsAppTemplatePurpose" ADD VALUE 'reminder_overdue';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhatsAppVariableSource" ADD VALUE 'OWNER_FIRST_NAME';
ALTER TYPE "WhatsAppVariableSource" ADD VALUE 'COMPANY_NAME';
ALTER TYPE "WhatsAppVariableSource" ADD VALUE 'TITLE_DESCRIPTION';
ALTER TYPE "WhatsAppVariableSource" ADD VALUE 'TITLE_AMOUNT';
ALTER TYPE "WhatsAppVariableSource" ADD VALUE 'TITLE_DUE_DATE';

-- CreateTable
CREATE TABLE "WhatsAppAutoReply" (
    "companyId" TEXT NOT NULL,
    "kind" "WhatsAppAutoReplyKind" NOT NULL,
    "text" TEXT NOT NULL,
    "button" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppAutoReply_pkey" PRIMARY KEY ("companyId","kind")
);

-- AddForeignKey
ALTER TABLE "WhatsAppAutoReply" ADD CONSTRAINT "WhatsAppAutoReply_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

