-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('UNKNOWN', 'PENDING', 'ACCEPTED', 'REFUSED', 'OPTED_OUT');

-- CreateEnum
CREATE TYPE "ConsentSource" AS ENUM ('BUTTON', 'LINK', 'OWNER', 'SYSTEM');

-- CreateTable
CREATE TABLE "PartyConsent" (
    "partyId" TEXT NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "status" "ConsentStatus" NOT NULL,
    "source" "ConsentSource" NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorUserId" TEXT,

    CONSTRAINT "PartyConsent_pkey" PRIMARY KEY ("partyId","channel")
);

-- AddForeignKey
ALTER TABLE "PartyConsent" ADD CONSTRAINT "PartyConsent_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

