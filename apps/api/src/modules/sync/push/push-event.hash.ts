import { createHash } from "node:crypto";

import type {
    SyncPushEvent,
} from "@repo/shared";

/* ==========================================
   GENERATE DETERMINISTIC EVENT HASH
========================================== */

export function hashPushEvent(
    event: SyncPushEvent
): string {

    const payload = event.payload;

    const canonicalEvent = {
        eventId: event.eventId.toLowerCase(),

        branchId: event.branchId.toLowerCase(),

        entityType: event.entityType,

        entityId: event.entityId.toLowerCase(),

        operation: event.operation,

        schemaVersion: event.schemaVersion,

        baseVersion: event.baseVersion,

        createdAt: event.createdAt,

        payload: {
            id: payload.id.toLowerCase(),

            branchId: payload.branchId.toLowerCase(),

            referenceNumber:
                payload.referenceNumber,

            description:
                payload.description,

            amount:
                payload.amount,

            version:
                payload.version,

            isDeleted:
                payload.isDeleted,

            deletedAt:
                payload.deletedAt,

            createdAt:
                payload.createdAt,

            updatedAt:
                payload.updatedAt,
        },
    };

    return createHash("sha256")
        .update(
            JSON.stringify(canonicalEvent),
            "utf8"
        )
        .digest("hex");
}