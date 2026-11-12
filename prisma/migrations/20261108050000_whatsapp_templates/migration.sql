CREATE TYPE "WhatsAppTemplatePurpose" AS ENUM ('invitation', 'notification');
CREATE TABLE "WhatsAppTemplateBinding" (
    "connectionId" TEXT NOT NULL,
    "purpose" "WhatsAppTemplatePurpose" NOT NULL,
    "templateId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    CONSTRAINT "WhatsAppTemplateBinding_pkey" PRIMARY KEY ("connectionId", "purpose")
);
CREATE TABLE "WhatsAppTemplateMedia" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WhatsAppTemplateMedia_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WhatsAppTemplateMedia_connectionId_createdAt_idx" ON "WhatsAppTemplateMedia"("connectionId", "createdAt");
ALTER TABLE "WhatsAppTemplateBinding" ADD CONSTRAINT "WhatsAppTemplateBinding_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppTemplateMedia" ADD CONSTRAINT "WhatsAppTemplateMedia_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "WhatsAppConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
