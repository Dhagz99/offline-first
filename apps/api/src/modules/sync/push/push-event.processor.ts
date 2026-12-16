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

/* ==========================================
   PROCESS PUSH EVENT
========================================== */

export function processPushEvent(
    _branch: AuthenticatedBranch,

    event: SyncPushEvent
): Promise<SyncPushAck> {

    return Promise.resolve(
        createRetryableAck(
            event,
            {
                code: "DEPENDENCY_NOT_READY",

                message:
                    "Central event persistence is not yet available",
            }  
        )
    );
} 