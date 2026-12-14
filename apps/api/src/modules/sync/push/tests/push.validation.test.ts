import {
    describe,
    expect,
    it,
} from "vitest";

import {
    randomUUID,
} from "node:crypto";

import {
    SYNC_PUSH_MAX_BATCH_SIZE,
    SYNC_PUSH_SCHEMA_VERSION,
    type BusinessRecordPayload,
    type SyncPushEvent,
    type SyncPushRequest,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    AppError,
} from "@/errors/app-error";

import {
    ErrorCodes,
    type ErrorCode,
} from "@/errors/error-codes";

import {
    validatePushRequest,
} from "../push.validation";

/* ==========================================
   TEST CONSTANTS
========================================== */

const MAIN_BRANCH_ID =
    "edaa44df-ab43-4d85-8c4a-8ea1ef048e82";

const ILOILO_BRANCH_ID =
    "3d207487-e536-480f-bd90-9c91236c84de";

const RECORD_ID =
    "d12c7d3e-8231-4b39-8dc4-2ea32794e381";

const EVENT_ID =
    "b32c8a23-419d-4bc2-9191-31d248938702";

const SECOND_EVENT_ID =
    "9b7d0f51-2e5a-4d88-95f0-8b491e45aa01";

const CREATED_AT =
    "2026-12-10T02:00:00.000Z";

const UPDATED_AT =
    "2026-12-10T03:00:00.000Z";

const DELETED_AT =
    "2026-12-10T04:00:00.000Z";

/* ==========================================
   AUTHENTICATED BRANCH FIXTURES
========================================== */

const MAIN_BRANCH: AuthenticatedBranch = {
    id: MAIN_BRANCH_ID,

    branchCode: "EMB-MAIN",

    branchName: "EMB MAIN",

    credentialId:
        "75c693c4-9f3b-4ab0-9c92-22a7fd748b81",
};

const ILOILO_BRANCH: AuthenticatedBranch = {
    id: ILOILO_BRANCH_ID,

    branchCode: "EMB-ILOILO",

    branchName: "EMB ILOILO",

    credentialId:
        "c4f37b3c-6d31-4a25-9bd1-293b567c42a9",
};

/* ==========================================
   PAYLOAD FIXTURE
========================================== */

function createPayload(
    overrides: Partial<BusinessRecordPayload> = {}
): BusinessRecordPayload {
    return {
        id: RECORD_ID,

        branchId: MAIN_BRANCH_ID,

        referenceNumber: "TEST-PUSH-001",

        description: "Push validation test",

        amount: "1500.00",

        version: 1,

        isDeleted: false,

        deletedAt: null,

        createdAt: CREATED_AT,

        updatedAt: CREATED_AT,

        ...overrides,
    };
}

/* ==========================================
   EVENT FIXTURE
========================================== */

function createEvent(
    overrides: Partial<SyncPushEvent> = {}
): SyncPushEvent {
    return {
        eventId: EVENT_ID,

        branchId: MAIN_BRANCH_ID,

        entityType: "BUSINESS_RECORD",

        entityId: RECORD_ID,

        operation: "CREATE",

        schemaVersion:
            SYNC_PUSH_SCHEMA_VERSION,

        baseVersion: null,

        payload: createPayload(),

        createdAt: CREATED_AT,

        ...overrides,
    };
}

/* ==========================================
   REQUEST FIXTURE
========================================== */

function createRequest(
    overrides: Partial<SyncPushRequest> = {}
): SyncPushRequest {
    return {
        branchId: MAIN_BRANCH_ID,

        events: [
            createEvent(),
        ],

        ...overrides,
    };
}

/* ==========================================
   ASSERT APPLICATION ERROR
========================================== */

function expectAppError(
    callback: () => unknown,

    statusCode: number,

    code: ErrorCode
): void {
    let caughtError: unknown;

    try {
        callback();
    } catch (error) {
        caughtError = error;
    }

    expect(caughtError)
        .toBeInstanceOf(AppError);

    expect(caughtError)
        .toMatchObject({
            statusCode,
            code,
        });
}

/* ==========================================
   VALID PUSH REQUESTS
========================================== */

describe("Push request validation", () => {

    describe("Valid requests", () => {

        it("accepts a valid EMB-MAIN request", () => {
            const request = createRequest();

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(result.branch)
                .toEqual(MAIN_BRANCH);

            expect(result.request)
                .toEqual(request);
        });

        it("accepts a valid EMB-ILOILO request", () => {
            const request = createRequest({
                branchId: ILOILO_BRANCH_ID,

                events: [
                    createEvent({
                        branchId: ILOILO_BRANCH_ID,

                        payload: createPayload({
                            branchId:
                                ILOILO_BRANCH_ID,
                        }),
                    }),
                ],
            });

            const result =
                validatePushRequest(
                    ILOILO_BRANCH,
                    request
                );

            expect(result.branch.id)
                .toBe(ILOILO_BRANCH_ID);

            expect(result.request)
                .toEqual(request);
        });

        it("accepts a valid UPDATE event", () => {
            const request = createRequest({
                events: [
                    createEvent({
                        operation: "UPDATE",

                        baseVersion: 1,

                        payload: createPayload({
                            version: 2,

                            amount: "2500.00",

                            updatedAt: UPDATED_AT,
                        }),

                        createdAt: UPDATED_AT,
                    }),
                ],
            });

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(result.request)
                .toEqual(request);
        });

        it("accepts a valid DELETE event", () => {
            const request = createRequest({
                events: [
                    createEvent({
                        operation: "DELETE",

                        baseVersion: 2,

                        payload: createPayload({
                            version: 3,

                            isDeleted: true,

                            deletedAt: DELETED_AT,

                            updatedAt: DELETED_AT,
                        }),

                        createdAt: DELETED_AT,
                    }),
                ],
            });

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(result.request)
                .toEqual(request);
        });

        it("accepts a batch of 100 events", () => {
            const events = Array.from(
                {
                    length:
                        SYNC_PUSH_MAX_BATCH_SIZE,
                },
                (_, index) => {
                    const entityId =
                        randomUUID();

                    return createEvent({
                        eventId: randomUUID(),

                        entityId,

                        payload: createPayload({
                            id: entityId,

                            referenceNumber:
                                `TEST-PUSH-${index + 1}`,
                        }),
                    });
                }
            );

            const request = createRequest({
                events,
            });

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(result.request.events)
                .toHaveLength(100);
        });
    });

    /* ==========================================
       AUTHENTICATION VALIDATION
    ========================================== */

    describe("Authenticated branch validation", () => {

        it("rejects a missing authenticated branch", () => {
            expectAppError(
                () => validatePushRequest(
                    undefined,
                    createRequest()
                ),

                401,

                ErrorCodes.INVALID_BRANCH_CREDENTIAL
            );
        });

        it("checks authentication before request validation", () => {
            expectAppError(
                () => validatePushRequest(
                    undefined,
                    null
                ),

                401,

                ErrorCodes.INVALID_BRANCH_CREDENTIAL
            );
        });

        it("rejects EMB-ILOILO submitting EMB-MAIN events", () => {
            expectAppError(
                () => validatePushRequest(
                    ILOILO_BRANCH,
                    createRequest()
                ),

                403,

                ErrorCodes.BRANCH_ACCESS_DENIED
            );
        });

        it("rejects EMB-MAIN submitting EMB-ILOILO events", () => {
            const request = createRequest({
                branchId: ILOILO_BRANCH_ID,

                events: [
                    createEvent({
                        branchId: ILOILO_BRANCH_ID,

                        payload: createPayload({
                            branchId:
                                ILOILO_BRANCH_ID,
                        }),
                    }),
                ],
            });

            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,
                    request
                ),

                403,

                ErrorCodes.BRANCH_ACCESS_DENIED
            );
        });

        it("rejects a mismatched authenticated UUID even with the same branch code", () => {
            const branch: AuthenticatedBranch = {
                ...MAIN_BRANCH,

                id: ILOILO_BRANCH_ID,
            };

            expectAppError(
                () => validatePushRequest(
                    branch,
                    createRequest()
                ),

                403,

                ErrorCodes.BRANCH_ACCESS_DENIED
            );
        });
    });

    /* ==========================================
       REQUEST BODY VALIDATION
    ========================================== */

    describe("Invalid request bodies", () => {

        it.each([
            undefined,
            null,
            {},
            [],
            "",
            "invalid request",
            123,
            true,
        ])("rejects invalid request body %j", (input) => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,
                    input
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects an invalid branch UUID", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        branchId: "invalid-uuid",
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects an empty event batch", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects more than 100 events", () => {
            const events = Array.from(
                {
                    length:
                        SYNC_PUSH_MAX_BATCH_SIZE + 1,
                },
                (_, index) => {
                    const entityId =
                        randomUUID();

                    return createEvent({
                        eventId: randomUUID(),

                        entityId,

                        payload: createPayload({
                            id: entityId,

                            referenceNumber:
                                `TEST-PUSH-${index + 1}`,
                        }),
                    });
                }
            );

            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events,
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects unexpected request fields", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,
                    {
                        ...createRequest(),

                        isAdmin: true,
                    }
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });
    });

    /* ==========================================
       EVENT VALIDATION
    ========================================== */

    describe("Invalid synchronization events", () => {

        it("rejects duplicate event IDs", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent(),
                            createEvent(),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects duplicate event IDs with different letter casing", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent(),

                            createEvent({
                                eventId:
                                    EVENT_ID.toUpperCase(),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects an event belonging to another branch", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                branchId:
                                    ILOILO_BRANCH_ID,

                                payload: createPayload({
                                    branchId:
                                        ILOILO_BRANCH_ID,
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects a mixed-branch batch", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent(),

                            createEvent({
                                eventId:
                                    SECOND_EVENT_ID,

                                branchId:
                                    ILOILO_BRANCH_ID,

                                payload: createPayload({
                                    branchId:
                                        ILOILO_BRANCH_ID,
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects a payload belonging to another branch", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                payload: createPayload({
                                    branchId:
                                        ILOILO_BRANCH_ID,
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects mismatched entity and payload IDs", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                entityId:
                                    randomUUID(),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects unsupported schema versions", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,
                    {
                        ...createRequest(),

                        events: [
                            {
                                ...createEvent(),

                                schemaVersion: 999,
                            },
                        ],
                    }
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects unsupported entity types", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,
                    {
                        ...createRequest(),

                        events: [
                            {
                                ...createEvent(),

                                entityType: "USER",
                            },
                        ],
                    }
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects an invalid CREATE version", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                payload: createPayload({
                                    version: 2,
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects an invalid UPDATE version", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                operation: "UPDATE",

                                baseVersion: 1,

                                payload: createPayload({
                                    version: 3,
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects a DELETE event with an active payload", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                operation: "DELETE",

                                baseVersion: 1,

                                payload: createPayload({
                                    version: 2,

                                    isDeleted: false,
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects unexpected event fields", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,
                    {
                        ...createRequest(),

                        events: [
                            {
                                ...createEvent(),

                                bypassValidation: true,
                            },
                        ],
                    }
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });

        it("rejects an invalid business record amount", () => {
            expectAppError(
                () => validatePushRequest(
                    MAIN_BRANCH,

                    createRequest({
                        events: [
                            createEvent({
                                payload: createPayload({
                                    amount: "-100.00",
                                }),
                            }),
                        ],
                    })
                ),

                400,

                ErrorCodes.VALIDATION_ERROR
            );
        });
    });

    /* ==========================================
       EVENT INTEGRITY
    ========================================== */

    describe("Event integrity preservation", () => {

        it("preserves original event IDs and payloads", () => {
            const request = createRequest();

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(result.request.events)
                .toEqual(request.events);

            expect(result.request.events[0]?.eventId)
                .toBe(EVENT_ID);

            expect(result.request.events[0]?.createdAt)
                .toBe(CREATED_AT);
        });

        it("preserves the submitted event order", () => {
            const request = createRequest({
                events: [
                    createEvent(),

                    createEvent({
                        eventId: SECOND_EVENT_ID,

                        operation: "UPDATE",

                        baseVersion: 1,

                        payload: createPayload({
                            version: 2,

                            amount: "2500.00",

                            updatedAt: UPDATED_AT,
                        }),

                        createdAt: UPDATED_AT,
                    }),
                ],
            });

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(
                result.request.events.map(
                    (event) => event.eventId
                )
            ).toEqual([
                EVENT_ID,
                SECOND_EVENT_ID,
            ]);
        });

        it("does not mutate the original request", () => {
            const request = createRequest();

            const original =
                structuredClone(request);

            validatePushRequest(
                MAIN_BRANCH,
                request
            );

            expect(request)
                .toEqual(original);
        });

        it("returns parsed data independently of the original request", () => {
            const request = createRequest();

            const result =
                validatePushRequest(
                    MAIN_BRANCH,
                    request
                );

            expect(result.request)
                .not.toBe(request);

            expect(result.request.events)
                .not.toBe(request.events);

            expect(result.request.events[0]?.payload)
                .not.toBe(request.events[0]?.payload);
        });
    });
});