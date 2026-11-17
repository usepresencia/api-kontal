-- CreateTable
CREATE TABLE "ScriptRun" (
    "name" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScriptRun_pkey" PRIMARY KEY ("name")
);
