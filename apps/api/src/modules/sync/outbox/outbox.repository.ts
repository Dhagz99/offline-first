import type {
    Prisma,
    SyncOutbox,
} from "../../../../generated/prisma/client";

import type {
    SyncPushEvent,
} from "@repo/shared";

/* =========================
   CREATE OUTBOX EVENT
========================= */

export async function createOutboxEventRepo(
    tx: Prisma.TransactionClient,
    event: SyncPushEvent
): Promise<SyncOutbox> {
    return tx.syncOutbox.create({
        data: {
            id: event.eventId,

            branchId: event.branchId,

            entityType: event.entityType,

            entityId: event.entityId,

            operation: event.operation,

            payload: event.payload,

            schemaVersion: event.schemaVersion,

            baseVersion: event.baseVersion,

            status: "PENDING",

            attempts: 0,

            lastError: null,

            nextRetryAt: null,

            lockedAt: null,

            lockedBy: null,

            lockToken: null,

            syncedAt: null,

            createdAt: new Date(event.createdAt),
        },
    });
}