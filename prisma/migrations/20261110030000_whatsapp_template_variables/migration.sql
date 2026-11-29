CREATE TYPE "WhatsAppVariableSource" AS ENUM ('MANUAL', 'RECIPIENT_NAME', 'RECIPIENT_PHONE', 'REQUEST_TITLE', 'REQUEST_DETAIL');

CREATE TABLE "WhatsAppTemplateVariable" (
    "companyId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "source" "WhatsAppVariableSource" NOT NULL,
    CONSTRAINT "WhatsAppTemplateVariable_pkey" PRIMARY KEY ("companyId", "templateId", "position")
);

ALTER TABLE "WhatsAppTemplateVariable" ADD CONSTRAINT "WhatsAppTemplateVariable_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
