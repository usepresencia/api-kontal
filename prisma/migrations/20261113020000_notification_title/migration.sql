-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "titleId" TEXT;

-- CreateIndex
CREATE INDEX "Notification_titleId_idx" ON "Notification"("titleId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE SET NULL ON UPDATE CASCADE;

