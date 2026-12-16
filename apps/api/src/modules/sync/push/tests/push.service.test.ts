import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    randomUUID,
} from "node:crypto";

import {
    SYNC_PUSH_SCHEMA_VERSION,
    SYNC_PUSH_MAX_BATCH_SIZE,
    syncPushResponseSchema,

    type SyncPushEvent,
    type SyncPushRequest,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    ErrorCodes,
} from "@/errors/error-codes";

import {
    env,
} from "@/config/env";

import {
    pushChangesService,
} from "../push.service";

/* ==========================================
   MOCK ENVIRONMENT
========================================== */

vi.mock("@/config/env", () => ({
    env: {
        APP_MODE: "CENTRAL",
    },
}));

vi.mock("../push-event.processor", async () => {

    const {
        createRetryableAck,
    } = await import(
        "../push-response.builder"
    );

    return {
        processPushEvent: vi.fn(
            (
                _branch: AuthenticatedBranch,

                event: SyncPushEvent
            ) => {

                return Promise.resolve(
                    createRetryableAck(
                        event,
                        {
                            code:
                                "DEPENDENCY_NOT_READY",

                            message:
                                "Mocked event processor",
                        }
                    )
                );
            }
        ),
    };
});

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
   CENTRAL PUSH SERVICE TESTS
========================================== */

describe("Central push service", () => {

    beforeEach(() => {
        env.APP_MODE = "CENTRAL";
    });

    /* ==========================================
       APPLICATION MODE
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
    });

    /* ==========================================
       AUTHENTICATION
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
    });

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
    });

    /* ==========================================
       REQUEST VALIDATION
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
    });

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
    });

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
    });

    /* ==========================================
       EVENT PROCESSING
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
    });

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
    });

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
    });

    /* ==========================================
       RESPONSE INTEGRITY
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
    });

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