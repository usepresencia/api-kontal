-- AlterEnum
ALTER TYPE "BankMovementPendingReason" ADD VALUE 'NO_DEFAULT_PRESET';

-- AlterTable
ALTER TABLE "BankMovement" ADD COLUMN     "notifiedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedById" TEXT,
ADD COLUMN     "suggestions" JSONB;

