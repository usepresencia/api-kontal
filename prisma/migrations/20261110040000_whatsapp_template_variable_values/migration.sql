ALTER TYPE "WhatsAppVariableSource" ADD VALUE 'FIXED';

ALTER TABLE "WhatsAppTemplateVariable" ADD COLUMN "value" TEXT, ADD COLUMN "fallback" TEXT;
