-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "BankMovementPendingReason" ADD VALUE 'TRANSFER_ACCOUNT_NEEDED';
ALTER TYPE "BankMovementPendingReason" ADD VALUE 'REFUND';

-- AlterTable
ALTER TABLE "BankMovement" ADD COLUMN     "journalId" TEXT,
ADD COLUMN     "transferAccountId" TEXT;

