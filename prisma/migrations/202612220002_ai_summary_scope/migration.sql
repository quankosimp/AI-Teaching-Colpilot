ALTER TYPE "AIKind" ADD VALUE 'session_summary';

CREATE INDEX "AIRequest_studentId_kind_sessionId_createdAt_idx"
ON "AIRequest"("studentId", "kind", "sessionId", "createdAt");
