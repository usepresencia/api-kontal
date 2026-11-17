CREATE TABLE "EmailAccessGrant" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    CONSTRAINT "EmailAccessGrant_pkey" PRIMARY KEY ("tokenHash")
);
CREATE INDEX "EmailAccessGrant_expiresAt_idx" ON "EmailAccessGrant"("expiresAt");
ALTER TABLE "EmailAccessGrant" ADD CONSTRAINT "EmailAccessGrant_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
