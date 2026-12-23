import { randomUUID } from "node:crypto";

import {
    syncPushEventSchema,
    type SyncPushEvent,
} from "@repo/shared";

/* ==========================================
   GENERATE NEXT EVENT TIMESTAMP
========================================== */

function getNextEventTimestamp(
    previousEvent: SyncPushEvent
): string {

    const previousTimestamp = Math.max(
        Date.parse(previousEvent.createdAt),

        Date.parse(previousEvent.payload.updatedAt)
    );

    return new Date(
        previousTimestamp + 1000
    ).toISOString();
}

/* ==========================================
   CREATE UPDATE EVENT
========================================== */

export function createIntegrationUpdateEvent(
    previousEvent: SyncPushEvent
): SyncPushEvent {

    if (previousEvent.payload.isDeleted) {

        throw new Error(
            "Cannot generate UPDATE for a deleted business record"
        );
    }

    const timestamp =
        getNextEventTimestamp(
            previousEvent
        );

    return syncPushEventSchema.parse({

        ...structuredClone(previousEvent),

        eventId: randomUUID(),

        operation: "UPDATE",

        baseVersion:
            previousEvent.payload.version,

        createdAt: timestamp,

        payload: {

            ...previousEvent.payload,

            description:
                "Updated integration business record",

            amount: "2500.00",

            version:
                previousEvent.payload.version + 1,

            isDeleted: false,

            deletedAt: null,

            updatedAt: timestamp,
        },
    });
}

/* ==========================================
   CREATE DELETE EVENT
========================================== */

export function createIntegrationDeleteEvent(
    previousEvent: SyncPushEvent
): SyncPushEvent {

    if (previousEvent.payload.isDeleted) {

        throw new Error(
            "Cannot generate DELETE for an already deleted business record"
        );
    }

    const timestamp =
        getNextEventTimestamp(
            previousEvent
        );

    return syncPushEventSchema.parse({

        ...structuredClone(previousEvent),

        eventId: randomUUID(),

        operation: "DELETE",

        baseVersion:
            previousEvent.payload.version,

        createdAt: timestamp,

        payload: {

            ...previousEvent.payload,

            version:
                previousEvent.payload.version + 1,

            isDeleted: true,

            deletedAt: timestamp,

            updatedAt: timestamp,
        },
    });
}