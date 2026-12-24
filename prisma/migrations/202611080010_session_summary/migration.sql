-- AddColumn: Session.summary
-- Stores the AI-generated recap of a teaching session, shown on the student learning-path tab.
-- Nullable: existing sessions have no summary until one is generated on demand.
ALTER TABLE "Session" ADD COLUMN "summary" TEXT;
