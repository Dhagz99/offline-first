import type {
    SyncPushEvent,
    SyncPushAck,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    createRetryableAck,
} from "./push-response.builder";

import {
    persistPushEvent,
} from "./push-persistence.service";

/* ==========================================
   PROCESS CENTRAL PUSH EVENT
========================================== */

export async function processPushEvent(
    branch: AuthenticatedBranch,

    event: SyncPushEvent
): Promise<SyncPushAck> {

    try {

        return await persistPushEvent(
            branch,

            event
        );

    } catch (error) {

        // Do not expose raw database errors
        // or credentials to the branch.

        console.error(
            "[SYNC PUSH] Transaction failed",
            {
                eventId: event.eventId,

                entityId: event.entityId,

                branchId: branch.id,

                errorType:
                    error instanceof Error
                        ? error.name
                        : "UnknownError",
            }
        );

        return createRetryableAck(
            event,
            {
                code: "TRANSACTION_FAILED",

                message:
                    "Central synchronization transaction failed. Retry the event later.",
            }
        );
    }
}