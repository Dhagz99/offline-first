import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import { randomUUID } from "node:crypto";

import {
    SYNC_PUSH_SCHEMA_VERSION,
    SYNC_PUSH_MAX_BATCH_SIZE,
    syncPushResponseSchema,

    type SyncPushEvent,
    type SyncPushRequest,
    type SyncPushAck,
    type SyncPushConflictAck,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    ErrorCodes,
} from "@/errors/error-codes";

import { env } from "@/config/env";

import {
    pushChangesService,
} from "../push.service";

import {
    processPushEvent,
} from "../push-event.processor";

import {
    createAppliedAck,
    createDuplicateAck,
    createConflictAck,
    createRejectedAck,
    createRetryableAck,
} from "../push-response.builder";

/* ==========================================
   MOCK ENVIRONMENT
========================================== */

vi.mock("@/config/env", () => ({
    env: {
        APP_MODE: "CENTRAL",
    },
}));

/* ==========================================
   MOCK EVENT PROCESSOR
========================================== */

vi.mock(
    "../push-event.processor",
    () => ({
        processPushEvent: vi.fn(),
    })
);

const processor =
    vi.mocked(processPushEvent);

/* ==========================================
   TEST CONSTANTS
========================================== */

const BRANCH_ID =
    "edaa44df-ab43-4d85-8c4a-8ea1ef048e82";

const CREATED_AT =
    "2026-12-10T02:00:00.000Z";

const BRANCH: AuthenticatedBranch = {
    id: BRANCH_ID,

    branchCode: "EMB-MAIN",

    branchName: "EMB MAIN",

    credentialId:
        "75c693c4-9f3b-4ab0-9c92-22a7fd748b81",
};

/* ==========================================
   EVENT FIXTURE
========================================== */

function createEvent(): SyncPushEvent {

    const recordId = randomUUID();

    return {
        eventId: randomUUID(),

        branchId: BRANCH_ID,

        entityType: "BUSINESS_RECORD",

        entityId: recordId,

        operation: "CREATE",

        schemaVersion:
            SYNC_PUSH_SCHEMA_VERSION,

        baseVersion: null,

        payload: {
            id: recordId,

            branchId: BRANCH_ID,

            referenceNumber:
                `TEST-${recordId.slice(0, 8)}`,

            description:
                "Central push service test",

            amount: "1500.00",

            version: 1,

            isDeleted: false,

            deletedAt: null,

            createdAt: CREATED_AT,

            updatedAt: CREATED_AT,
        },

        createdAt: CREATED_AT,
    };
}

/* ==========================================
   REQUEST FIXTURE
========================================== */

function createRequest(
    count = 1
): SyncPushRequest {

    return {
        branchId: BRANCH_ID,

        events: Array.from(
            { length: count },
            () => createEvent()
        ),
    };
}

/* ==========================================
   CONFLICT ACKNOWLEDGMENT FIXTURE
========================================== */

function createConflictFixture(
    event: SyncPushEvent,

    code: SyncPushConflictAck["code"] =
        "VERSION_CONFLICT",

    centralVersion = 3

): SyncPushConflictAck {

    const messages: Record<
        SyncPushConflictAck["code"],
        string
    > = {
        VERSION_CONFLICT:
            "Incoming event is based on an outdated business record version",

        REFERENCE_CONFLICT:
            "Reference number belongs to another business record",

        ENTITY_ALREADY_EXISTS:
            "Business record already exists",

        ENTITY_DELETED:
            "Business record has already been deleted",
    };

    return createConflictAck(
        event,
        {
            conflictId:
                randomUUID(),

            centralVersion,

            code,

            message:
                messages[code],
        }
    );
}

/* ==========================================
   GLOBAL TEST SETUP

   Applies to both test groups.
========================================== */

beforeEach(() => {

    vi.resetAllMocks();

    env.APP_MODE = "CENTRAL";

    /*
     * Preserve the default behavior required
     * by the original 14 service tests.
     */

    processor.mockImplementation(
        async (_branch, event) => {

            return createRetryableAck(
                event,
                {
                    code:
                        "DEPENDENCY_NOT_READY",

                    message:
                        "Mocked event processor",
                }
            );
        }
    );
});

/* ==========================================
   CENTRAL PUSH SERVICE TESTS
========================================== */

describe("Central push service", () => {

    /* ==========================================
       1. APPLICATION MODE
    ========================================== */

    it("rejects requests in BRANCH mode", async () => {

        env.APP_MODE = "BRANCH";

        await expect(
            pushChangesService(
                BRANCH,
                createRequest()
            )
        ).rejects.toMatchObject({
            statusCode: 403,

            code:
                ErrorCodes.CENTRAL_MODE_REQUIRED,
        });

        expect(processor)
            .not.toHaveBeenCalled();
    });

    /* ==========================================
       2. AUTHENTICATION
    ========================================== */

    it("rejects unauthenticated requests", async () => {

        await expect(
            pushChangesService(
                undefined,
                createRequest()
            )
        ).rejects.toMatchObject({
            statusCode: 401,

            code:
                ErrorCodes.INVALID_BRANCH_CREDENTIAL,
        });

        expect(processor)
            .not.toHaveBeenCalled();
    });

    /* ==========================================
       3. BRANCH AUTHORIZATION
    ========================================== */

    it("rejects requests from another branch", async () => {

        const anotherBranch: AuthenticatedBranch = {
            ...BRANCH,

            id: randomUUID(),
        };

        await expect(
            pushChangesService(
                anotherBranch,
                createRequest()
            )
        ).rejects.toMatchObject({
            statusCode: 403,

            code:
                ErrorCodes.BRANCH_ACCESS_DENIED,
        });

        expect(processor)
            .not.toHaveBeenCalled();
    });

    /* ==========================================
       4. INVALID REQUEST BODY
    ========================================== */

    it("rejects invalid request bodies", async () => {

        await expect(
            pushChangesService(
                BRANCH,
                {}
            )
        ).rejects.toMatchObject({
            statusCode: 400,

            code:
                ErrorCodes.VALIDATION_ERROR,
        });

        expect(processor)
            .not.toHaveBeenCalled();
    });

    /* ==========================================
       5. EMPTY EVENT BATCH
    ========================================== */

    it("rejects empty event batches", async () => {

        await expect(
            pushChangesService(
                BRANCH,
                createRequest(0)
            )
        ).rejects.toMatchObject({
            statusCode: 400,

            code:
                ErrorCodes.VALIDATION_ERROR,
        });

        expect(processor)
            .not.toHaveBeenCalled();
    });

    /* ==========================================
       6. OVERSIZED EVENT BATCH
    ========================================== */

    it("rejects oversized event batches", async () => {

        await expect(
            pushChangesService(
                BRANCH,
                createRequest(
                    SYNC_PUSH_MAX_BATCH_SIZE + 1
                )
            )
        ).rejects.toMatchObject({
            statusCode: 400,

            code:
                ErrorCodes.VALIDATION_ERROR,
        });

        expect(processor)
            .not.toHaveBeenCalled();
    });

    /* ==========================================
       7. SINGLE EVENT PROCESSING
    ========================================== */

    it("processes a valid single event", async () => {

        const request = createRequest();

        const response =
            await pushChangesService(
                BRANCH,
                request
            );

        expect(response.branchId)
            .toBe(BRANCH_ID);

        expect(response.acknowledgments)
            .toHaveLength(1);

        expect(response.acknowledgments[0])
            .toMatchObject({
                eventId:
                    request.events[0]!.eventId,

                entityId:
                    request.events[0]!.entityId,

                entityType:
                    "BUSINESS_RECORD",

                status:
                    "RETRYABLE_ERROR",

                code:
                    "DEPENDENCY_NOT_READY",
            });

        expect(processor)
            .toHaveBeenCalledExactlyOnceWith(
                BRANCH,
                request.events[0]!
            );
    });

    /* ==========================================
       8. MULTIPLE EVENT PROCESSING
    ========================================== */

    it("processes multiple events", async () => {

        const response =
            await pushChangesService(
                BRANCH,
                createRequest(5)
            );

        expect(response.acknowledgments)
            .toHaveLength(5);

        for (
            const acknowledgment
            of response.acknowledgments
        ) {
            expect(acknowledgment.status)
                .toBe("RETRYABLE_ERROR");
        }

        expect(processor)
            .toHaveBeenCalledTimes(5);
    });

    /* ==========================================
       9. MAXIMUM BATCH SIZE
    ========================================== */

    it("supports the maximum batch size", async () => {

        const response =
            await pushChangesService(
                BRANCH,
                createRequest(
                    SYNC_PUSH_MAX_BATCH_SIZE
                )
            );

        expect(response.acknowledgments)
            .toHaveLength(
                SYNC_PUSH_MAX_BATCH_SIZE
            );

        expect(processor)
            .toHaveBeenCalledTimes(
                SYNC_PUSH_MAX_BATCH_SIZE
            );
    });

    /* ==========================================
       10. EVENT ORDER
    ========================================== */

    it("preserves the submitted event order", async () => {

        const request = createRequest(5);

        const response =
            await pushChangesService(
                BRANCH,
                request
            );

        expect(
            response.acknowledgments.map(
                (ack) => ack.eventId
            )
        ).toEqual(
            request.events.map(
                (event) => event.eventId
            )
        );

        request.events.forEach(
            (event, index) => {

                expect(processor)
                    .toHaveBeenNthCalledWith(
                        index + 1,
                        BRANCH,
                        event
                    );
            }
        );
    });

    /* ==========================================
       11. RESPONSE SUMMARY
    ========================================== */

    it("generates an accurate summary", async () => {

        const response =
            await pushChangesService(
                BRANCH,
                createRequest(5)
            );

        expect(response.summary)
            .toEqual({
                total: 5,

                applied: 0,

                duplicate: 0,

                conflict: 0,

                rejected: 0,

                retryable: 5,
            });
    });

    /* ==========================================
       12. RESPONSE SCHEMA
    ========================================== */

    it("passes the shared response schema", async () => {

        const response =
            await pushChangesService(
                BRANCH,
                createRequest()
            );

        expect(
            syncPushResponseSchema
                .safeParse(response)
                .success
        ).toBe(true);
    });

    /* ==========================================
       13. REQUEST IMMUTABILITY
    ========================================== */

    it("does not mutate the original request", async () => {

        const request = createRequest(3);

        const original =
            structuredClone(request);

        await pushChangesService(
            BRANCH,
            request
        );

        expect(request)
            .toEqual(original);
    });

    /* ==========================================
       14. PREVENT FALSE SUCCESS
    ========================================== */

    it("does not acknowledge unpersisted events as applied", async () => {

        const response =
            await pushChangesService(
                BRANCH,
                createRequest(3)
            );

        expect(response.summary.applied)
            .toBe(0);

        expect(response.summary.duplicate)
            .toBe(0);

        expect(response.summary.retryable)
            .toBe(3);
    });
});

/* ==========================================
   CONFLICT ACKNOWLEDGMENT HANDLING
========================================== */

describe("Conflict acknowledgment handling", () => {

    /* ==========================================
       15. SINGLE CONFLICT RESPONSE
    ========================================== */

    it(
        "preserves a single conflict acknowledgment and summary",
        async () => {

            const request =
                createRequest();

            const event =
                request.events[0]!;

            const conflict =
                createConflictFixture(
                    event
                );

            processor.mockResolvedValue(
                conflict
            );

            const response =
                await pushChangesService(
                    BRANCH,
                    request
                );

            expect(response.branchId)
                .toBe(BRANCH_ID);

            expect(response.acknowledgments)
                .toEqual([conflict]);

            expect(response.summary)
                .toEqual({
                    total: 1,

                    applied: 0,

                    duplicate: 0,

                    conflict: 1,

                    rejected: 0,

                    retryable: 0,
                });

            expect(processor)
                .toHaveBeenCalledExactlyOnceWith(
                    BRANCH,
                    event
                );

            expect(
                syncPushResponseSchema
                    .safeParse(response)
                    .success
            ).toBe(true);
        }
    );

    /* ==========================================
       16. MIXED ACKNOWLEDGMENT BATCH

       APPLIED
       CONFLICT
       DUPLICATE
       REJECTED
       RETRYABLE_ERROR
    ========================================== */

    it(
        "processes a mixed batch containing every acknowledgment status",
        async () => {

            const request =
                createRequest(5);

            const expectedAcks: SyncPushAck[] = [

                createAppliedAck(
                    request.events[0]!,
                    1
                ),

                createConflictFixture(
                    request.events[1]!,
                    "REFERENCE_CONFLICT",
                    5
                ),

                createDuplicateAck(
                    request.events[2]!
                ),

                createRejectedAck(
                    request.events[3]!,
                    {
                        code:
                            "EVENT_ID_CONFLICT",

                        message:
                            "Synchronization event identity does not match",
                    }
                ),

                createRetryableAck(
                    request.events[4]!,
                    {
                        code:
                            "DEPENDENCY_NOT_READY",

                        message:
                            "Required business record is not yet available",
                    }
                ),
            ];

            for (const ack of expectedAcks) {

                processor.mockResolvedValueOnce(
                    ack
                );
            }

            const originalRequest =
                structuredClone(request);

            const response =
                await pushChangesService(
                    BRANCH,
                    request
                );

            expect(response.acknowledgments)
                .toEqual(expectedAcks);

            expect(response.summary)
                .toEqual({
                    total: 5,

                    applied: 1,

                    duplicate: 1,

                    conflict: 1,

                    rejected: 1,

                    retryable: 1,
                });

            expect(processor)
                .toHaveBeenCalledTimes(5);

            request.events.forEach(
                (event, index) => {

                    expect(processor)
                        .toHaveBeenNthCalledWith(
                            index + 1,
                            BRANCH,
                            event
                        );
                }
            );

            expect(request)
                .toEqual(originalRequest);

            expect(
                syncPushResponseSchema
                    .safeParse(response)
                    .success
            ).toBe(true);
        }
    );

    /* ==========================================
       17. CONTINUE AFTER CONFLICT
    ========================================== */

    it(
        "continues processing independent events after a conflict",
        async () => {

            const request =
                createRequest(3);

            const firstEvent =
                request.events[0]!;

            const secondEvent =
                request.events[1]!;

            const thirdEvent =
                request.events[2]!;

            const conflict =
                createConflictFixture(
                    firstEvent,
                    "ENTITY_ALREADY_EXISTS",
                    1
                );

            const secondAck =
                createAppliedAck(
                    secondEvent,
                    1
                );

            const thirdAck =
                createAppliedAck(
                    thirdEvent,
                    1
                );

            processor
                .mockResolvedValueOnce(
                    conflict
                )
                .mockResolvedValueOnce(
                    secondAck
                )
                .mockResolvedValueOnce(
                    thirdAck
                );

            const response =
                await pushChangesService(
                    BRANCH,
                    request
                );

            expect(response.acknowledgments)
                .toEqual([
                    conflict,
                    secondAck,
                    thirdAck,
                ]);

            expect(response.summary)
                .toEqual({
                    total: 3,

                    applied: 2,

                    duplicate: 0,

                    conflict: 1,

                    rejected: 0,

                    retryable: 0,
                });

            expect(processor)
                .toHaveBeenCalledTimes(3);

            expect(processor)
                .toHaveBeenNthCalledWith(
                    1,
                    BRANCH,
                    firstEvent
                );

            expect(processor)
                .toHaveBeenNthCalledWith(
                    2,
                    BRANCH,
                    secondEvent
                );

            expect(processor)
                .toHaveBeenNthCalledWith(
                    3,
                    BRANCH,
                    thirdEvent
                );
        }
    );

    /* ==========================================
       18. ALL SUPPORTED CONFLICT TYPES
    ========================================== */

    it(
        "preserves every supported conflict code in the same batch",
        async () => {

            const request =
                createRequest(4);

            const conflicts = [

                createConflictFixture(
                    request.events[0]!,
                    "VERSION_CONFLICT",
                    3
                ),

                createConflictFixture(
                    request.events[1]!,
                    "REFERENCE_CONFLICT",
                    5
                ),

                createConflictFixture(
                    request.events[2]!,
                    "ENTITY_ALREADY_EXISTS",
                    1
                ),

                createConflictFixture(
                    request.events[3]!,
                    "ENTITY_DELETED",
                    2
                ),
            ];

            for (const conflict of conflicts) {

                processor.mockResolvedValueOnce(
                    conflict
                );
            }

            const response =
                await pushChangesService(
                    BRANCH,
                    request
                );

            expect(response.acknowledgments)
                .toEqual(conflicts);

            expect(response.summary)
                .toEqual({
                    total: 4,

                    applied: 0,

                    duplicate: 0,

                    conflict: 4,

                    rejected: 0,

                    retryable: 0,
                });

            expect(processor)
                .toHaveBeenCalledTimes(4);

            expect(
                syncPushResponseSchema
                    .safeParse(response)
                    .success
            ).toBe(true);
        }
    );

    /* ==========================================
       19. REPEATED CONFLICT ACROSS REQUESTS
    ========================================== */

    it(
        "preserves persisted conflict information across repeated push requests",
        async () => {

            const request =
                createRequest();

            const event =
                request.events[0]!;

            const conflict =
                createConflictFixture(
                    event,
                    "VERSION_CONFLICT",
                    3
                );

            const originalConflict =
                structuredClone(conflict);

            const originalRequest =
                structuredClone(request);

            processor.mockResolvedValue(
                conflict
            );

            for (
                let index = 0;
                index < 5;
                index++
            ) {

                const response =
                    await pushChangesService(
                        BRANCH,
                        request
                    );

                expect(
                    response.acknowledgments
                ).toEqual([
                    originalConflict,
                ]);

                expect(response.summary)
                    .toEqual({
                        total: 1,

                        applied: 0,

                        duplicate: 0,

                        conflict: 1,

                        rejected: 0,

                        retryable: 0,
                    });

                expect(
                    syncPushResponseSchema
                        .safeParse(response)
                        .success
                ).toBe(true);
            }

            expect(processor)
                .toHaveBeenCalledTimes(5);

            expect(conflict)
                .toEqual(originalConflict);

            expect(request)
                .toEqual(originalRequest);
        }
    );

    /* ==========================================
       20. TRANSACTION FAILURE WITHIN BATCH
    ========================================== */

    it(
        "continues processing after a retryable transaction failure",
        async () => {

            const request =
                createRequest(3);

            const firstEvent =
                request.events[0]!;

            const secondEvent =
                request.events[1]!;

            const thirdEvent =
                request.events[2]!;

            const failure =
                createRetryableAck(
                    firstEvent,
                    {
                        code:
                            "TRANSACTION_FAILED",

                        message:
                            "Central synchronization transaction failed. Retry the event later.",
                    }
                );

            const conflict =
                createConflictFixture(
                    secondEvent,
                    "ENTITY_DELETED",
                    2
                );

            const applied =
                createAppliedAck(
                    thirdEvent,
                    1
                );

            processor
                .mockResolvedValueOnce(
                    failure
                )
                .mockResolvedValueOnce(
                    conflict
                )
                .mockResolvedValueOnce(
                    applied
                );

            const response =
                await pushChangesService(
                    BRANCH,
                    request
                );

            expect(response.acknowledgments)
                .toEqual([
                    failure,
                    conflict,
                    applied,
                ]);

            expect(response.summary)
                .toEqual({
                    total: 3,

                    applied: 1,

                    duplicate: 0,

                    conflict: 1,

                    rejected: 0,

                    retryable: 1,
                });

            expect(
                response.acknowledgments[0]
            ).not.toHaveProperty(
                "appliedVersion"
            );

            expect(
                response.acknowledgments[0]
            ).not.toHaveProperty(
                "conflictId"
            );

            expect(processor)
                .toHaveBeenCalledTimes(3);

            request.events.forEach(
                (event, index) => {

                    expect(processor)
                        .toHaveBeenNthCalledWith(
                            index + 1,
                            BRANCH,
                            event
                        );
                }
            );

            expect(
                syncPushResponseSchema
                    .safeParse(response)
                    .success
            ).toBe(true);
        }
    );
});