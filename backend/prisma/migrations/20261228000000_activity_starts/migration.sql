CREATE TABLE "ActivityStart" (
    "studentId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "attemptId" UUID NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ActivityStart_pkey" PRIMARY KEY ("studentId", "activityId", "attemptId"),
    CONSTRAINT "ActivityStart_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ActivityStart_startedAt_idx" ON "ActivityStart"("startedAt");
CREATE INDEX "ActivityStart_studentId_startedAt_idx" ON "ActivityStart"("studentId", "startedAt");
ALTER TABLE "ActivityStart" ENABLE ROW LEVEL SECURITY;
