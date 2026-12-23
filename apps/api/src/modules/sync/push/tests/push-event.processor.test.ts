import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import type {
    SyncPushEvent,
    SyncPushConflictAck,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    processPushEvent,
} from "../push-event.processor";

import {
    persistPushEvent,
} from "../push-persistence.service";

import {
    createAppliedAck,
    createDuplicateAck,
    createRejectedAck,
    createConflictAck,
    createRetryableAck,
} from "../push-response.builder";

/* ==========================================
   MOCK DEPENDENCIES
========================================== */

vi.mock(
    "../push-persistence.service",
    () => ({
        persistPushEvent: vi.fn(),
    })
);

const persistence =
    vi.mocked(persistPushEvent);

/* ==========================================
   TEST CONSTANTS
========================================== */

const BRANCH: AuthenticatedBranch = {
    id:
        "edaa44df-ab43-4d85-8c4a-8ea1ef048e82",

    branchCode: "EMB-MAIN",

    branchName: "EMB MAIN",

    credentialId:
        "75c693c4-9f3b-4ab0-9c92-22a7fd748b81",
};

const EVENT: SyncPushEvent = {
    eventId:
        "b32c8a23-419d-4bc2-9191-31d248938702",

    branchId: BRANCH.id,

    entityType: "BUSINESS_RECORD",

    entityId:
        "d12c7d3e-8231-4b39-8dc4-2ea32794e381",

    operation: "CREATE",

    schemaVersion: 1,

    baseVersion: null,

    createdAt:
        "2026-12-16T01:00:00.000Z",

    payload: {
        id:
            "d12c7d3e-8231-4b39-8dc4-2ea32794e381",

        branchId: BRANCH.id,

        referenceNumber: "TEST-PROCESSOR",

        description: "Processor test",

        amount: "1500.00",

        version: 1,

        isDeleted: false,

        deletedAt: null,

        createdAt:
            "2026-12-16T01:00:00.000Z",

        updatedAt:
            "2026-12-16T01:00:00.000Z",
    },
};

/* ==========================================
   CONFLICT ACKNOWLEDGMENT FIXTURE
========================================== */

const CONFLICT_ID =
    "3d75b14c-f2a9-4c61-9a70-8f214fe632c1";

const CONFLICT_CASES: Array<{
    code: SyncPushConflictAck["code"];
    message: string;
    centralVersion: number;
}> = [
    {
        code: "VERSION_CONFLICT",

        message:
            "Incoming event is based on an outdated business record version",

        centralVersion: 3,
    },
    {
        code: "REFERENCE_CONFLICT",

        message:
            "Reference number belongs to another business record",

        centralVersion: 5,
    },
    {
        code: "ENTITY_ALREADY_EXISTS",

        message:
            "Business record already exists",

        centralVersion: 1,
    },
    {
        code: "ENTITY_DELETED",

        message:
            "Business record has already been deleted",

        centralVersion: 2,
    },
];

/* ==========================================
   GLOBAL TEST SETUP

   Reset all mocks before every test,
   regardless of the describe block.
========================================== */

beforeEach(() => {
    vi.resetAllMocks();
});

/* ==========================================
   PUSH EVENT PROCESSOR TESTS
========================================== */

describe("Push event processor", () => {

    /* ==========================================
       1. SUCCESSFUL PERSISTENCE
    ========================================== */

    it(
        "returns APPLIED after successful persistence",
        async () => {

            persistence.mockResolvedValue(
                createAppliedAck(EVENT, 1)
            );

            const result =
                await processPushEvent(
                    BRANCH,
                    EVENT
                );

            expect(result).toMatchObject({
                status: "APPLIED",

                appliedVersion: 1,
            });
        }
    );

    /* ==========================================
       2. DUPLICATE ACKNOWLEDGMENT
    ========================================== */

    it(
        "preserves DUPLICATE acknowledgments",
        async () => {

            persistence.mockResolvedValue(
                createDuplicateAck(EVENT)
            );

            const result =
                await processPushEvent(
                    BRANCH,
                    EVENT
                );

            expect(result.status)
                .toBe("DUPLICATE");
        }
    );

    /* ==========================================
       3. REJECTED ACKNOWLEDGMENT
    ========================================== */

    it(
        "preserves REJECTED acknowledgments",
        async () => {

            persistence.mockResolvedValue(
                createRejectedAck(
                    EVENT,
                    {
                        code: "EVENT_ID_CONFLICT",

                        message:
                            "Event identity mismatch",
                    }
                )
            );

            const result =
                await processPushEvent(
                    BRANCH,
                    EVENT
                );

            expect(result).toMatchObject({
                status: "REJECTED",

                code: "EVENT_ID_CONFLICT",
            });
        }
    );

    /* ==========================================
       4. SAFE TRANSACTION FAILURE
    ========================================== */

    it(
        "returns a safe retryable acknowledgment on failure",
        async () => {

            const logger = vi.spyOn(
                console,
                "error"
            ).mockImplementation(() => {});

            try {

                persistence.mockRejectedValue(
                    new Error(
                        "Internal database connection details"
                    )
                );

                const result =
                    await processPushEvent(
                        BRANCH,
                        EVENT
                    );

                expect(result).toMatchObject({
                    status: "RETRYABLE_ERROR",

                    code: "TRANSACTION_FAILED",
                });

                expect(
                    JSON.stringify(result)
                ).not.toContain(
                    "Internal database connection details"
                );

            } finally {

                logger.mockRestore();
            }
        }
    );
});

/* ==========================================
   CONFLICT ACKNOWLEDGMENT PROPAGATION
========================================== */

describe("Conflict acknowledgment propagation", () => {

    /* ==========================================
       5-8. PRESERVE ALL CONFLICT TYPES

       VERSION_CONFLICT
       REFERENCE_CONFLICT
       ENTITY_ALREADY_EXISTS
       ENTITY_DELETED
    ========================================== */

    it.each(CONFLICT_CASES)(
        "preserves $code acknowledgment without modification",

        async ({
            code,
            message,
            centralVersion,
        }) => {

            const expectedAck =
                createConflictAck(
                    EVENT,
                    {
                        conflictId:
                            CONFLICT_ID,

                        centralVersion,

                        code,

                        message,
                    }
                );

            persistence.mockResolvedValue(
                expectedAck
            );

            const result =
                await processPushEvent(
                    BRANCH,
                    EVENT
                );

            /* ==========================================
               VERIFY COMPLETE ACKNOWLEDGMENT
            ========================================== */

            expect(result)
                .toEqual(expectedAck);

            expect(result).toMatchObject({
                eventId:
                    EVENT.eventId,

                entityType:
                    EVENT.entityType,

                entityId:
                    EVENT.entityId,

                status: "CONFLICT",

                conflictId:
                    CONFLICT_ID,

                centralVersion,

                code,

                message,
            });

            /* ==========================================
               VERIFY SINGLE PERSISTENCE CALL
            ========================================== */

            expect(persistence)
                .toHaveBeenCalledExactlyOnceWith(
                    BRANCH,
                    EVENT
                );
        }
    );

    /* ==========================================
       9. PRESERVE RETRYABLE DEPENDENCIES
    ========================================== */

    it(
        "preserves a retryable dependency acknowledgment",
        async () => {

            const expectedAck =
                createRetryableAck(
                    EVENT,
                    {
                        code:
                            "DEPENDENCY_NOT_READY",

                        message:
                            "Required business record is not yet available",
                    }
                );

            persistence.mockResolvedValue(
                expectedAck
            );

            const result =
                await processPushEvent(
                    BRANCH,
                    EVENT
                );

            /* ==========================================
               VERIFY RETRYABLE ACKNOWLEDGMENT
            ========================================== */

            expect(result)
                .toEqual(expectedAck);

            expect(result).toMatchObject({
                status:
                    "RETRYABLE_ERROR",

                code:
                    "DEPENDENCY_NOT_READY",
            });

            /* ==========================================
               VERIFY SINGLE PERSISTENCE CALL
            ========================================== */

            expect(persistence)
                .toHaveBeenCalledExactlyOnceWith(
                    BRANCH,
                    EVENT
                );
        }
    );

    /* ==========================================
       10. SAFE CONFLICT PERSISTENCE FAILURE
    ========================================== */

    it(
        "returns a safe retryable acknowledgment when conflict persistence fails",
        async () => {

            const logger =
                vi.spyOn(
                    console,
                    "error"
                ).mockImplementation(() => {});

            const sensitiveMessage =
                "Internal conflict insertion failure";

            const error =
                new Error(
                    sensitiveMessage
                );

            error.name =
                "PrismaClientKnownRequestError";

            try {

                persistence.mockRejectedValue(
                    error
                );

                const result =
                    await processPushEvent(
                        BRANCH,
                        EVENT
                    );

                /* ==========================================
                   VERIFY SAFE RETRYABLE ACKNOWLEDGMENT
                ========================================== */

                expect(result).toMatchObject({
                    eventId:
                        EVENT.eventId,

                    entityType:
                        EVENT.entityType,

                    entityId:
                        EVENT.entityId,

                    status:
                        "RETRYABLE_ERROR",

                    code:
                        "TRANSACTION_FAILED",

                    message:
                        "Central synchronization transaction failed. Retry the event later.",
                });

                /* ==========================================
                   VERIFY NO FALSE SUCCESS OR CONFLICT
                ========================================== */

                expect(result)
                    .not.toHaveProperty(
                        "conflictId"
                    );

                expect(result)
                    .not.toHaveProperty(
                        "centralVersion"
                    );

                expect(result)
                    .not.toHaveProperty(
                        "appliedVersion"
                    );

                /* ==========================================
                   VERIFY NO INTERNAL ERROR EXPOSURE
                ========================================== */

                expect(
                    JSON.stringify(result)
                ).not.toContain(
                    sensitiveMessage
                );

                /* ==========================================
                   VERIFY SAFE ERROR LOGGING
                ========================================== */

                expect(logger)
                    .toHaveBeenCalledExactlyOnceWith(
                        "[SYNC PUSH] Transaction failed",
                        {
                            eventId:
                                EVENT.eventId,

                            entityId:
                                EVENT.entityId,

                            branchId:
                                BRANCH.id,

                            errorType:
                                "PrismaClientKnownRequestError",
                        }
                    );

                expect(
                    JSON.stringify(
                        logger.mock.calls
                    )
                ).not.toContain(
                    sensitiveMessage
                );

                /* ==========================================
                   VERIFY SINGLE PERSISTENCE CALL
                ========================================== */

                expect(persistence)
                    .toHaveBeenCalledExactlyOnceWith(
                        BRANCH,
                        EVENT
                    );

            } finally {

                logger.mockRestore();
            }
        }
    );
});