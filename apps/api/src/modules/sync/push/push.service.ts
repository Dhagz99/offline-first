import type {
    SyncPushAck,
    SyncPushResponse,
} from "@repo/shared";

import { env } from "@/config/env";

import {
    AppError,
} from "@/errors/app-error";

import {
    ErrorCodes,
} from "@/errors/error-codes";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    validatePushRequest,
} from "./push.validation";

import {
    processPushEvent,
} from "./push-event.processor";

import {
    buildPushResponse,
} from "./push-response.builder";

/* ==========================================
   CENTRAL PUSH SERVICE
========================================== */

export async function pushChangesService(
    authenticatedBranch:
        AuthenticatedBranch | undefined,

    input: unknown
): Promise<SyncPushResponse> {

    /* ==========================================
       1. REQUIRE CENTRAL MODE
    ========================================== */

    if (env.APP_MODE !== "CENTRAL") {
        throw new AppError(
            "Synchronization push is only available in CENTRAL mode",
            403,
            ErrorCodes.CENTRAL_MODE_REQUIRED
        );
    }

    /* ==========================================
       2. VALIDATE PUSH REQUEST
    ========================================== */

    const {
        branch,
        request,
    } = validatePushRequest(
        authenticatedBranch,
        input
    );

    /* ==========================================
       3. PROCESS EVENTS SEQUENTIALLY
    ========================================== */

    const acknowledgments:
        SyncPushAck[] = [];

    for (const event of request.events) {

        const acknowledgment =
            await processPushEvent(
                branch,
                event
            );

        acknowledgments.push(
            acknowledgment
        );
    }

    /* ==========================================
       4. BUILD VALIDATED RESPONSE
    ========================================== */

    return buildPushResponse(
        request,
        acknowledgments
    );
}