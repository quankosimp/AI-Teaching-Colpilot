CREATE TABLE "AssignmentIntake" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "roomMemberId" UUID,
    "title" TEXT NOT NULL,
    "closesAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submissionId" UUID,
    "submittedUploadId" UUID,
    "claimId" UUID,

    CONSTRAINT "AssignmentIntake_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AssignmentIntake_submission_receipt_check"
        CHECK (("submissionId" IS NULL) = ("submittedUploadId" IS NULL)),
    CONSTRAINT "AssignmentIntake_review_requires_submission_check"
        CHECK ("claimId" IS NULL OR "submissionId" IS NOT NULL)
);

CREATE UNIQUE INDEX "AssignmentIntake_submissionId_key" ON "AssignmentIntake"("submissionId");
CREATE UNIQUE INDEX "AssignmentIntake_claimId_key" ON "AssignmentIntake"("claimId");
CREATE INDEX "AssignmentIntake_sessionId_createdAt_idx" ON "AssignmentIntake"("sessionId", "createdAt");
CREATE INDEX "AssignmentIntake_studentId_idx" ON "AssignmentIntake"("studentId");
CREATE INDEX "AssignmentIntake_roomMemberId_idx" ON "AssignmentIntake"("roomMemberId");

ALTER TABLE "AssignmentIntake" ADD CONSTRAINT "AssignmentIntake_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssignmentIntake" ADD CONSTRAINT "AssignmentIntake_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssignmentIntake" ADD CONSTRAINT "AssignmentIntake_roomMemberId_fkey"
    FOREIGN KEY ("roomMemberId") REFERENCES "RoomMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssignmentIntake" ADD CONSTRAINT "AssignmentIntake_submissionId_fkey"
    FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssignmentIntake" ADD CONSTRAINT "AssignmentIntake_claimId_fkey"
    FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "UploadIntent" ADD COLUMN "assignmentId" UUID;
CREATE INDEX "UploadIntent_assignmentId_expiresAt_idx" ON "UploadIntent"("assignmentId", "expiresAt");
ALTER TABLE "UploadIntent" ADD CONSTRAINT "UploadIntent_assignmentId_fkey"
    FOREIGN KEY ("assignmentId") REFERENCES "AssignmentIntake"("id") ON DELETE SET NULL ON UPDATE CASCADE;
