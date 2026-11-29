-- CreateTable
CREATE TABLE "PartyConsentRequest" (
    "id" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartyConsentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartyConsentRequest_partyId_createdAt_idx" ON "PartyConsentRequest"("partyId", "createdAt");

-- AddForeignKey
ALTER TABLE "PartyConsentRequest" ADD CONSTRAINT "PartyConsentRequest_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

