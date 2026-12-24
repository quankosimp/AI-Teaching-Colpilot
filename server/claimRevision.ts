import type { Prisma } from "@prisma/client";

/** Keep an existing snapshot intact when an already recorded revision is superseded. */
export async function saveClaimRevision(
  tx: Prisma.TransactionClient,
  claim: { id: string } & Pick<Prisma.ClaimRevisionUncheckedCreateInput,
    "revision" | "text" | "status" | "evidenceIds">,
  actorId: string,
  reason: string,
  createdAt?: Date,
) {
  await tx.claimRevision.createMany({
    data: [{
      claimId: claim.id,
      revision: claim.revision,
      text: claim.text,
      evidenceIds: claim.evidenceIds,
      status: claim.status,
      actorId,
      reason,
      createdAt,
    }],
    skipDuplicates: true,
  });
}
