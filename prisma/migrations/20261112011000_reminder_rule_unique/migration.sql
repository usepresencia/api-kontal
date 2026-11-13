-- CreateIndex
CREATE UNIQUE INDEX "ReminderRule_companyId_kind_timing_days_key" ON "ReminderRule"("companyId", "kind", "timing", "days");
