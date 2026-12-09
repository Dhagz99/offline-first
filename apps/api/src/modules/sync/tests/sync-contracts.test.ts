import {
    describe,
    expect,
    it,
} from "vitest";

import {
    businessRecordPayloadSchema,
    syncPushEventSchema,
    syncPushRequestSchema,
    syncPushAckSchema,
    syncPushResponseSchema,
    SYNC_PUSH_MAX_BATCH_SIZE,
    type BusinessRecordPayload,
    type SyncPushEvent,
    type SyncPushRequest,
    type SyncPushAck,
    type SyncPushResponse,
} from "@repo/shared";

/* =========================
   TEST CONSTANTS
========================= */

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

const CONFLICT_ID =
    "e0b44fa7-48de-49db-91ab-b394ba88df22";

const CREATED_AT =
    "2026-12-09T02:00:00.000Z";

const UPDATED_AT =
    "2026-12-09T03:00:00.000Z";

/* =========================
   TEST FIXTURES
========================= */

function createPayload(
    overrides: Partial<BusinessRecordPayload> = {}
): BusinessRecordPayload {
    return {
        id: RECORD_ID,

        branchId: MAIN_BRANCH_ID,

        referenceNumber: "BR-00001",

        description: "Test business record",

        amount: "1500.00",

        version: 1,

        isDeleted: false,

        deletedAt: null,

        createdAt: CREATED_AT,

        updatedAt: CREATED_AT,

        ...overrides,
    };
}

function createEvent(
    overrides: Partial<SyncPushEvent> = {}
): SyncPushEvent {
    return {
        eventId: EVENT_ID,

        branchId: MAIN_BRANCH_ID,

        entityType: "BUSINESS_RECORD",

        entityId: RECORD_ID,

        operation: "CREATE",

        schemaVersion: 1,

        baseVersion: null,

        payload: createPayload(),

        createdAt: CREATED_AT,

        ...overrides,
    };
}

function createRequest(
    overrides: Partial<SyncPushRequest> = {}
): SyncPushRequest {
    return {
        branchId: MAIN_BRANCH_ID,

        events: [createEvent()],

        ...overrides,
    };
}

function createAppliedAck(): SyncPushAck {
    return {
        eventId: EVENT_ID,

        entityType: "BUSINESS_RECORD",

        entityId: RECORD_ID,

        status: "APPLIED",

        appliedVersion: 1,

        processedAt: UPDATED_AT,
    };
}

function createResponse(
    overrides: Partial<SyncPushResponse> = {}
): SyncPushResponse {
    return {
        branchId: MAIN_BRANCH_ID,

        acknowledgments: [
            createAppliedAck(),
        ],

        summary: {
            total: 1,

            applied: 1,

            duplicate: 0,

            conflict: 0,

            rejected: 0,

            retryable: 0,
        },

        serverTime: UPDATED_AT,

        ...overrides,
    };
}

/* =========================
   BUSINESS RECORD PAYLOAD
========================= */

describe("Business record payload contract", () => {

    it("accepts a valid business record", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload()
            );

        expect(result.success).toBe(true);
    });

    it.each([
        "0.00",
        "1.00",
        "1500.00",
        "9999999999999.99",
    ])("accepts valid amount %s", (amount) => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({ amount })
            );

        expect(result.success).toBe(true);
    });

    it.each([
        "-100.00",
        "1500",
        "1500.0",
        "1500.123",
        "10000000000000.00",
        "1,500.00",
        "NaN",
        "Infinity",
        "",
    ])("rejects invalid amount %s", (amount) => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({ amount })
            );

        expect(result.success).toBe(false);
    });

    it("rejects a numeric amount", () => {
        const result =
            businessRecordPayloadSchema.safeParse({
                ...createPayload(),
                amount: 1500,
            });

        expect(result.success).toBe(false);
    });

    it("rejects an invalid record UUID", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    id: "invalid-uuid",
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects an invalid branch UUID", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    branchId: "invalid-branch",
                })
            );

        expect(result.success).toBe(false);
    });

    it.each([
        0,
        -1,
        1.5,
        2147483648,
    ])("rejects invalid version %s", (version) => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({ version })
            );

        expect(result.success).toBe(false);
    });

    it("rejects an empty reference number", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    referenceNumber: "",
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects reference number whitespace", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    referenceNumber: " BR-00001 ",
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects an oversized description", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    description: "A".repeat(5001),
                })
            );

        expect(result.success).toBe(false);
    });

    it("accepts a valid deleted record", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    version: 2,

                    isDeleted: true,

                    deletedAt: UPDATED_AT,

                    updatedAt: UPDATED_AT,
                })
            );

        expect(result.success).toBe(true);
    });

    it("rejects deletion without deletedAt", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    isDeleted: true,

                    deletedAt: null,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects active record with deletedAt", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    isDeleted: false,

                    deletedAt: UPDATED_AT,

                    updatedAt: UPDATED_AT,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects invalid timestamps", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    createdAt: "invalid-date",
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects updatedAt before createdAt", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    createdAt: UPDATED_AT,

                    updatedAt: CREATED_AT,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects deletedAt after updatedAt", () => {
        const result =
            businessRecordPayloadSchema.safeParse(
                createPayload({
                    isDeleted: true,

                    deletedAt: UPDATED_AT,

                    updatedAt: CREATED_AT,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects unexpected payload fields", () => {
        const result =
            businessRecordPayloadSchema.safeParse({
                ...createPayload(),

                unexpectedField: true,
            });

        expect(result.success).toBe(false);
    });
});

/* =========================
   PUSH EVENT CONTRACT
========================= */

describe("Push event contract", () => {

    it("accepts a valid CREATE event", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent()
            );

        expect(result.success).toBe(true);
    });

    it("rejects CREATE with a base version", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    baseVersion: 1,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects CREATE starting at version 2", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    payload: createPayload({
                        version: 2,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects CREATE containing a deleted record", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    payload: createPayload({
                        isDeleted: true,

                        deletedAt: CREATED_AT,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("accepts a valid UPDATE event", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "UPDATE",

                    baseVersion: 1,

                    payload: createPayload({
                        version: 2,

                        amount: "2000.00",

                        updatedAt: UPDATED_AT,
                    }),
                })
            );

        expect(result.success).toBe(true);
    });

    it("rejects UPDATE without base version", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "UPDATE",

                    baseVersion: null,

                    payload: createPayload({
                        version: 2,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects UPDATE skipping entity versions", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "UPDATE",

                    baseVersion: 1,

                    payload: createPayload({
                        version: 3,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects UPDATE containing a deleted record", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "UPDATE",

                    baseVersion: 1,

                    payload: createPayload({
                        version: 2,

                        isDeleted: true,

                        deletedAt: UPDATED_AT,

                        updatedAt: UPDATED_AT,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("accepts a valid DELETE event", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "DELETE",

                    baseVersion: 1,

                    payload: createPayload({
                        version: 2,

                        isDeleted: true,

                        deletedAt: UPDATED_AT,

                        updatedAt: UPDATED_AT,
                    }),
                })
            );

        expect(result.success).toBe(true);
    });

    it("rejects DELETE containing an active record", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "DELETE",

                    baseVersion: 1,

                    payload: createPayload({
                        version: 2,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects DELETE without base version", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    operation: "DELETE",

                    baseVersion: null,

                    payload: createPayload({
                        version: 2,

                        isDeleted: true,

                        deletedAt: UPDATED_AT,

                        updatedAt: UPDATED_AT,
                    }),
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects mismatched entity IDs", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    entityId: SECOND_EVENT_ID,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects mismatched branch IDs", () => {
        const result =
            syncPushEventSchema.safeParse(
                createEvent({
                    branchId: ILOILO_BRANCH_ID,
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects unsupported schema versions", () => {
        const result =
            syncPushEventSchema.safeParse({
                ...createEvent(),

                schemaVersion: 2,
            });

        expect(result.success).toBe(false);
    });

    it("rejects unsupported entity types", () => {
        const result =
            syncPushEventSchema.safeParse({
                ...createEvent(),

                entityType: "UNKNOWN_ENTITY",
            });

        expect(result.success).toBe(false);
    });

    it("rejects unsupported operations", () => {
        const result =
            syncPushEventSchema.safeParse({
                ...createEvent(),

                operation: "UPSERT",
            });

        expect(result.success).toBe(false);
    });
});

/* =========================
   PUSH REQUEST CONTRACT
========================= */

describe("Push request contract", () => {

    it("accepts a valid push request", () => {
        const result =
            syncPushRequestSchema.safeParse(
                createRequest()
            );

        expect(result.success).toBe(true);
    });

    it("rejects an empty event batch", () => {
        const result =
            syncPushRequestSchema.safeParse(
                createRequest({
                    events: [],
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects duplicate event IDs", () => {
        const result =
            syncPushRequestSchema.safeParse(
                createRequest({
                    events: [
                        createEvent(),
                        createEvent(),
                    ],
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects case-insensitive duplicate event IDs", () => {
        const result =
            syncPushRequestSchema.safeParse(
                createRequest({
                    events: [
                        createEvent(),

                        createEvent({
                            eventId:
                                EVENT_ID.toUpperCase(),
                        }),
                    ],
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects events belonging to another branch", () => {
        const result =
            syncPushRequestSchema.safeParse(
                createRequest({
                    events: [
                        createEvent({
                            branchId: ILOILO_BRANCH_ID,

                            payload: createPayload({
                                branchId: ILOILO_BRANCH_ID,
                            }),
                        }),
                    ],
                })
            );

        expect(result.success).toBe(false);
    });

    it("accepts the maximum allowed batch size", () => {
        const events = Array.from(
            {
                length: SYNC_PUSH_MAX_BATCH_SIZE,
            },
            (_, index) =>
                createEvent({
                    eventId:
                        `10000000-0000-4000-8000-${String(
                            index + 1
                        ).padStart(12, "0")}`,
                })
        );

        const result =
            syncPushRequestSchema.safeParse(
                createRequest({ events })
            );

        expect(result.success).toBe(true);
    });

    it("rejects batches exceeding the maximum size", () => {
        const events = Array.from(
            {
                length: SYNC_PUSH_MAX_BATCH_SIZE + 1,
            },
            (_, index) =>
                createEvent({
                    eventId:
                        `10000000-0000-4000-8000-${String(
                            index + 1
                        ).padStart(12, "0")}`,
                })
        );

        const result =
            syncPushRequestSchema.safeParse(
                createRequest({ events })
            );

        expect(result.success).toBe(false);
    });

    it("rejects unexpected request fields", () => {
        const result =
            syncPushRequestSchema.safeParse({
                ...createRequest(),

                unexpectedField: true,
            });

        expect(result.success).toBe(false);
    });
});

/* =========================
   ACKNOWLEDGMENT CONTRACT
========================= */

describe("Push acknowledgment contract", () => {

    const baseAck = {
        eventId: EVENT_ID,

        entityType: "BUSINESS_RECORD",

        entityId: RECORD_ID,

        processedAt: UPDATED_AT,
    } as const;

    it("accepts APPLIED acknowledgment", () => {
        expect(
            syncPushAckSchema.safeParse(
                createAppliedAck()
            ).success
        ).toBe(true);
    });

    it("accepts DUPLICATE acknowledgment", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "DUPLICATE",
            }).success
        ).toBe(true);
    });

    it("accepts CONFLICT acknowledgment", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "CONFLICT",

                conflictId: CONFLICT_ID,

                centralVersion: 2,

                code: "VERSION_CONFLICT",

                message: "Version mismatch",
            }).success
        ).toBe(true);
    });

    it("accepts REJECTED acknowledgment", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "REJECTED",

                code: "ENTITY_OWNERSHIP_MISMATCH",

                message: "Invalid record ownership",
            }).success
        ).toBe(true);
    });

    it("accepts RETRYABLE_ERROR acknowledgment", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "RETRYABLE_ERROR",

                code: "DATABASE_UNAVAILABLE",

                message: "Database unavailable",
            }).success
        ).toBe(true);
    });

    it("rejects APPLIED without appliedVersion", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "APPLIED",
            }).success
        ).toBe(false);
    });

    it("rejects CONFLICT without conflictId", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "CONFLICT",

                centralVersion: 2,

                code: "VERSION_CONFLICT",

                message: "Version mismatch",
            }).success
        ).toBe(false);
    });

    it("rejects REJECTED with retryable error code", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "REJECTED",

                code: "DATABASE_UNAVAILABLE",

                message: "Database unavailable",
            }).success
        ).toBe(false);
    });

    it("rejects RETRYABLE_ERROR with permanent code", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "RETRYABLE_ERROR",

                code: "ENTITY_OWNERSHIP_MISMATCH",

                message: "Invalid ownership",
            }).success
        ).toBe(false);
    });

    it("rejects unsupported acknowledgment statuses", () => {
        expect(
            syncPushAckSchema.safeParse({
                ...baseAck,

                status: "UNKNOWN",
            }).success
        ).toBe(false);
    });
});

/* =========================
   PUSH RESPONSE CONTRACT
========================= */

describe("Push response contract", () => {

    it("accepts a valid push response", () => {
        const result =
            syncPushResponseSchema.safeParse(
                createResponse()
            );

        expect(result.success).toBe(true);
    });

    it("accepts a mixed acknowledgment response", () => {
        const result =
            syncPushResponseSchema.safeParse(
                createResponse({
                    acknowledgments: [
                        createAppliedAck(),

                        {
                            eventId: SECOND_EVENT_ID,

                            entityType: "BUSINESS_RECORD",

                            entityId: RECORD_ID,

                            status: "DUPLICATE",

                            processedAt: UPDATED_AT,
                        },
                    ],

                    summary: {
                        total: 2,

                        applied: 1,

                        duplicate: 1,

                        conflict: 0,

                        rejected: 0,

                        retryable: 0,
                    },
                })
            );

        expect(result.success).toBe(true);
    });

    it("rejects an incorrect summary total", () => {
        const response = createResponse();

        response.summary.total = 2;

        expect(
            syncPushResponseSchema.safeParse(
                response
            ).success
        ).toBe(false);
    });

    it("rejects incorrect status counters", () => {
        const response = createResponse();

        response.summary.applied = 0;

        response.summary.duplicate = 1;

        expect(
            syncPushResponseSchema.safeParse(
                response
            ).success
        ).toBe(false);
    });

    it("rejects duplicate acknowledgment IDs", () => {
        const result =
            syncPushResponseSchema.safeParse(
                createResponse({
                    acknowledgments: [
                        createAppliedAck(),

                        createAppliedAck(),
                    ],

                    summary: {
                        total: 2,

                        applied: 2,

                        duplicate: 0,

                        conflict: 0,

                        rejected: 0,

                        retryable: 0,
                    },
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects an empty acknowledgment batch", () => {
        const result =
            syncPushResponseSchema.safeParse(
                createResponse({
                    acknowledgments: [],
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects an invalid server timestamp", () => {
        const result =
            syncPushResponseSchema.safeParse(
                createResponse({
                    serverTime: "invalid-date",
                })
            );

        expect(result.success).toBe(false);
    });

    it("rejects an invalid response branch ID", () => {
        const result =
            syncPushResponseSchema.safeParse(
                createResponse({
                    branchId: "invalid-branch",
                })
            );

        expect(result.success).toBe(false);
    });
});