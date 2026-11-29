-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('INFO', 'INVITATION_RECEIVED', 'INVITATION_ACCEPTED');

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "type" "NotificationType" NOT NULL DEFAULT 'INFO';
UPDATE "Notification" SET "type" = CASE
 WHEN "href"='/convites' THEN 'INVITATION_RECEIVED'::"NotificationType"
 WHEN "title"='Convite aceito' THEN 'INVITATION_ACCEPTED'::"NotificationType"
 ELSE 'INFO'::"NotificationType" END;
ALTER TABLE "Notification" DROP COLUMN "href";

-- CreateTable
CREATE TABLE "InvitationSendAttempt" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitationSendAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvitationSendAttempt_companyId_createdAt_idx" ON "InvitationSendAttempt"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "InvitationSendAttempt_actorId_createdAt_idx" ON "InvitationSendAttempt"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "InvitationSendAttempt" ADD CONSTRAINT "InvitationSendAttempt_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "CompanyInvitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitationSendAttempt" ADD CONSTRAINT "InvitationSendAttempt_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitationSendAttempt" ADD CONSTRAINT "InvitationSendAttempt_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


INSERT INTO "InvitationSendAttempt" (id,"invitationId","companyId","actorId","createdAt")
SELECT id,id,"companyId","invitedById","lastSentAt" FROM "CompanyInvitation";
