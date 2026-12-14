import {
    syncPushRequestSchema,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    AppError,
} from "@/errors/app-error";

import {
    ErrorCodes,
} from "@/errors/error-codes";

import type {
    ValidatedPushRequest,
} from "./push.types";

/* ==========================================
   VALIDATE PUSH REQUEST
========================================== */

export function validatePushRequest(
    authenticatedBranch:
        AuthenticatedBranch | undefined,

    input: unknown
): ValidatedPushRequest {

    /* ==========================================
       1. REQUIRE AUTHENTICATED BRANCH
    ========================================== */

    if (!authenticatedBranch) {
        throw new AppError(
            "Invalid branch credentials",
            401,
            ErrorCodes.INVALID_BRANCH_CREDENTIAL
        );
    }

    /* ==========================================
       2. VALIDATE REQUEST CONTRACT
    ========================================== */

    const validation =
        syncPushRequestSchema.safeParse(input);

    if (!validation.success) {
        throw new AppError(
            "Invalid synchronization push request",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const request = validation.data;

    /* ==========================================
       3. VERIFY AUTHENTICATED BRANCH IDENTITY
    ========================================== */

    if (
        authenticatedBranch.id !==
        request.branchId
    ) {
        throw new AppError(
            "Branch is not authorized to submit these synchronization events",
            403,
            ErrorCodes.BRANCH_ACCESS_DENIED
        );
    }

    /* ==========================================
       4. RETURN VALIDATED REQUEST
    ========================================== */

    return {
        branch: authenticatedBranch,

        request,
    };
}