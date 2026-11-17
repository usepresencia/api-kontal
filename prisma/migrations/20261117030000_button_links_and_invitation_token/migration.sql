-- AlterTable
ALTER TABLE "CompanyInvitation" ADD COLUMN     "claimTokenCiphertext" TEXT,
ADD COLUMN     "claimTokenHash" TEXT;

-- CreateTable
CREATE TABLE "WhatsAppTemplateButtonLink" (
    "companyId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "buttonIndex" INTEGER NOT NULL,
    "source" "WhatsAppVariableSource" NOT NULL,

    CONSTRAINT "WhatsAppTemplateButtonLink_pkey" PRIMARY KEY ("companyId","templateId","buttonIndex")
);

-- CreateIndex
CREATE UNIQUE INDEX "CompanyInvitation_claimTokenHash_key" ON "CompanyInvitation"("claimTokenHash");

-- AddForeignKey
ALTER TABLE "WhatsAppTemplateButtonLink" ADD CONSTRAINT "WhatsAppTemplateButtonLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

