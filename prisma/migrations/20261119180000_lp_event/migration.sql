-- Landing-page behaviour: section reach, dwell, clicks, FAQ, video, exit.
-- Additive only. Nothing existing is read or changed.

-- CreateTable
CREATE TABLE "LpEvent" (
    "id" BIGSERIAL NOT NULL,
    "page" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "pageviewId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "section" TEXT,
    "target" TEXT,
    "value" INTEGER,
    "at" INTEGER,
    "src" TEXT,
    "device" TEXT,
    "path" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LpEvent_page_createdAt_idx" ON "LpEvent"("page", "createdAt");

-- CreateIndex
CREATE INDEX "LpEvent_page_event_createdAt_idx" ON "LpEvent"("page", "event", "createdAt");

-- CreateIndex
CREATE INDEX "LpEvent_visitorId_idx" ON "LpEvent"("visitorId");

-- CreateIndex
CREATE INDEX "LpEvent_pageviewId_idx" ON "LpEvent"("pageviewId");
