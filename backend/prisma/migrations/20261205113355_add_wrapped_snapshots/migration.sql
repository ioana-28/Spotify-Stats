-- CreateTable
CREATE TABLE "WrappedSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "timeRange" TEXT NOT NULL,
    "archetype" TEXT NOT NULL,
    "aiStatus" TEXT NOT NULL DEFAULT 'disabled',
    "aiModel" TEXT,
    "payload" JSONB NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WrappedSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WrappedSnapshot_userId_timeRange_key" ON "WrappedSnapshot"("userId", "timeRange");

-- AddForeignKey
ALTER TABLE "WrappedSnapshot" ADD CONSTRAINT "WrappedSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
