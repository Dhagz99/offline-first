import {
    describe,
    expect,
    it,
} from "vitest";

import {
    randomUUID,
} from "node:crypto";

import {
    syncPushResponseSchema,

    type SyncPushEvent,
    type SyncPushRequest,
    type SyncPushAck,
} from "@repo/shared";

import {
    createAppliedAck,
    createDuplicateAck,
    createConflictAck,
    createRejectedAck,
    createRetryableAck,
    buildPushResponse,
} from "../push-response.builder";

/* ==========================================
   TEST CONSTANTS
========================================== */

const BRANCH_ID =
    "edaa44df-ab43-4d85-8c4a-8ea1ef048e82";

const RECORD_ID =
    "d12c7d3e-8231-4b39-8dc4-2ea32794e381";

const EVENT_ID =
    "b32c8a23-419d-4bc2-9191-31d248938702";

const CONFLICT_ID =
    "75c693c4-9f3b-4ab0-9c92-22a7fd748b81";

const CREATED_AT =
    "2026-12-10T02:00:00.000Z";

const PROCESSED_AT =
    new Date("2026-12-10T03:00:00.000Z");

const SERVER_TIME =
    new Date("2026-12-10T04:00:00.000Z");

/* ==========================================
   EVENT FIXTURE
========================================== */

function createEvent(
    overrides: Partial<SyncPushEvent> = {}
): SyncPushEvent {

    return {
        eventId: EVENT_ID,

        branchId: BRANCH_ID,

        entityType: "BUSINESS_RECORD",

        entityId: RECORD_ID,

        operation: "CREATE",

        schemaVersion: 1,

        baseVersion: null,

        payload: {
            id: RECORD_ID,

            branchId: BRANCH_ID,

            referenceNumber: "TEST-PUSH-ACK-001",

            description: "Acknowledgment test",

            amount: "1500.00",

            version: 1,

            isDeleted: false,

            deletedAt: null,

            createdAt: CREATED_AT,

            updatedAt: CREATED_AT,
        },

        createdAt: CREATED_AT,

        ...overrides,
    };
}

/* ==========================================
   REQUEST FIXTURE
========================================== */

function createRequest(
    events: SyncPushEvent[] = [
        createEvent(),
    ]
): SyncPushRequest {

    return {
        branchId: BRANCH_ID,

        events,
    };
}

/* ==========================================
   MULTIPLE EVENT FIXTURE
========================================== */

function createEvents(
    count: number
): SyncPushEvent[] {

    return Array.from(
        { length: count },

        (_, index) => {
            const entityId =
                randomUUID();

            const event =
                createEvent();

            return createEvent({
                eventId:
                    randomUUID(),

                entityId,

                payload: {
                    ...event.payload,

                    id: entityId,

                    referenceNumber:
                        `TEST-PUSH-ACK-${index + 1}`,
                },
            });
        }
    );
}

/* ==========================================
   ACKNOWLEDGMENT CONSTRUCTORS
========================================== */

describe("Push acknowledgment constructors", () => {

    describe("APPLIED acknowledgment", () => {

        it("creates a valid APPLIED acknowledgment", () => {
            const event = createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1,
                    PROCESSED_AT
                );

            expect(ack).toEqual({
                eventId: EVENT_ID,

                entityType: "BUSINESS_RECORD",

                entityId: RECORD_ID,

                status: "APPLIED",

                appliedVersion: 1,

                processedAt:
                    PROCESSED_AT.toISOString(),
            });
        });

        it("rejects an incorrect applied version", () => {
            expect(() =>
                createAppliedAck(
                    createEvent(),
                    2,
                    PROCESSED_AT
                )
            ).toThrow(
                "Applied version must match the event payload version"
            );
        });

        it("rejects an invalid applied version", () => {
            expect(() =>
                createAppliedAck(
                    createEvent(),
                    0,
                    PROCESSED_AT
                )
            ).toThrow();
        });

        it("supports an UPDATE event with version 2", () => {
            const original =
                createEvent();

            const event = createEvent({
                operation: "UPDATE",

                baseVersion: 1,

                payload: {
                    ...original.payload,

                    version: 2,

                    amount: "2500.00",

                    updatedAt:
                        PROCESSED_AT.toISOString(),
                },
            });

            const ack =
                createAppliedAck(
                    event,
                    2,
                    PROCESSED_AT
                );

            expect(ack.appliedVersion)
                .toBe(2);
        });
    });

    /* ==========================================
       DUPLICATE ACKNOWLEDGMENT
    ========================================== */

    describe("DUPLICATE acknowledgment", () => {

        it("creates a valid DUPLICATE acknowledgment", () => {
            const ack =
                createDuplicateAck(
                    createEvent(),
                    PROCESSED_AT
                );

            expect(ack).toEqual({
                eventId: EVENT_ID,

                entityType: "BUSINESS_RECORD",

                entityId: RECORD_ID,

                status: "DUPLICATE",

                processedAt:
                    PROCESSED_AT.toISOString(),
            });
        });

        it("does not include an applied version", () => {
            const ack =
                createDuplicateAck(
                    createEvent()
                );

            expect(ack)
                .not.toHaveProperty(
                    "appliedVersion"
                );
        });
    });

    /* ==========================================
       CONFLICT ACKNOWLEDGMENT
    ========================================== */

    describe("CONFLICT acknowledgment", () => {

        it("creates a valid CONFLICT acknowledgment", () => {
            const ack =
                createConflictAck(
                    createEvent(),
                    {
                        conflictId:
                            CONFLICT_ID,

                        centralVersion: 3,

                        code: "VERSION_CONFLICT",

                        message:
                            "Central version mismatch",
                    },
                    PROCESSED_AT
                );

            expect(ack).toEqual({
                eventId: EVENT_ID,

                entityType: "BUSINESS_RECORD",

                entityId: RECORD_ID,

                status: "CONFLICT",

                conflictId: CONFLICT_ID,

                centralVersion: 3,

                code: "VERSION_CONFLICT",

                message:
                    "Central version mismatch",

                processedAt:
                    PROCESSED_AT.toISOString(),
            });
        });

        it("accepts a null central version", () => {
            const ack =
                createConflictAck(
                    createEvent(),
                    {
                        conflictId:
                            CONFLICT_ID,

                        centralVersion: null,

                        code: "REFERENCE_CONFLICT",

                        message:
                            "Reference already exists",
                    }
                );

            expect(ack.centralVersion)
                .toBeNull();
        });

        it("rejects an invalid conflict UUID", () => {
            expect(() =>
                createConflictAck(
                    createEvent(),
                    {
                        conflictId: "invalid",

                        centralVersion: 1,

                        code: "VERSION_CONFLICT",

                        message:
                            "Version conflict",
                    }
                )
            ).toThrow();
        });

        it("rejects an invalid central version", () => {
            expect(() =>
                createConflictAck(
                    createEvent(),
                    {
                        conflictId:
                            CONFLICT_ID,

                        centralVersion: 0,

                        code: "VERSION_CONFLICT",

                        message:
                            "Version conflict",
                    }
                )
            ).toThrow();
        });
    });

    /* ==========================================
       REJECTED ACKNOWLEDGMENT
    ========================================== */

    describe("REJECTED acknowledgment", () => {

        it("creates a valid REJECTED acknowledgment", () => {
            const ack =
                createRejectedAck(
                    createEvent(),
                    {
                        code:
                            "ENTITY_OWNERSHIP_MISMATCH",

                        message:
                            "Record belongs to another branch",
                    },
                    PROCESSED_AT
                );

            expect(ack).toEqual({
                eventId: EVENT_ID,

                entityType: "BUSINESS_RECORD",

                entityId: RECORD_ID,

                status: "REJECTED",

                code:
                    "ENTITY_OWNERSHIP_MISMATCH",

                message:
                    "Record belongs to another branch",

                processedAt:
                    PROCESSED_AT.toISOString(),
            });
        });

        it("rejects an empty rejection message", () => {
            expect(() =>
                createRejectedAck(
                    createEvent(),
                    {
                        code: "INVALID_PAYLOAD",

                        message: "",
                    }
                )
            ).toThrow();
        });

        it("rejects a message exceeding 1000 characters", () => {
            expect(() =>
                createRejectedAck(
                    createEvent(),
                    {
                        code: "INVALID_PAYLOAD",

                        message:
                            "x".repeat(1001),
                    }
                )
            ).toThrow();
        });
    });

    /* ==========================================
       RETRYABLE ACKNOWLEDGMENT
    ========================================== */

    describe("RETRYABLE_ERROR acknowledgment", () => {

        it("creates a valid RETRYABLE_ERROR acknowledgment", () => {
            const ack =
                createRetryableAck(
                    createEvent(),
                    {
                        code:
                            "DEPENDENCY_NOT_READY",

                        message:
                            "Event processor is not available",
                    },
                    PROCESSED_AT
                );

            expect(ack).toEqual({
                eventId: EVENT_ID,

                entityType: "BUSINESS_RECORD",

                entityId: RECORD_ID,

                status: "RETRYABLE_ERROR",

                code:
                    "DEPENDENCY_NOT_READY",

                message:
                    "Event processor is not available",

                processedAt:
                    PROCESSED_AT.toISOString(),
            });
        });

        it("supports database unavailable errors", () => {
            const ack =
                createRetryableAck(
                    createEvent(),
                    {
                        code:
                            "DATABASE_UNAVAILABLE",

                        message:
                            "Database unavailable",
                    }
                );

            expect(ack.code)
                .toBe(
                    "DATABASE_UNAVAILABLE"
                );
        });

        it("rejects an empty retryable message", () => {
            expect(() =>
                createRetryableAck(
                    createEvent(),
                    {
                        code: "INTERNAL_ERROR",

                        message: "",
                    }
                )
            ).toThrow();
        });
    });

    /* ==========================================
       COMMON ACKNOWLEDGMENT INTEGRITY
    ========================================== */

    describe("Acknowledgment integrity", () => {

        it("preserves original event identities", () => {
            const event =
                createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1
                );

            expect(ack.eventId)
                .toBe(event.eventId);

            expect(ack.entityId)
                .toBe(event.entityId);

            expect(ack.entityType)
                .toBe(event.entityType);
        });

        it("does not mutate the original event", () => {
            const event =
                createEvent();

            const original =
                structuredClone(event);

            createAppliedAck(
                event,
                1
            );

            expect(event)
                .toEqual(original);
        });

        it("rejects an invalid processing timestamp", () => {
            expect(() =>
                createDuplicateAck(
                    createEvent(),
                    new Date("invalid")
                )
            ).toThrow();
        });

        it("generates a valid default processing timestamp", () => {
            const ack =
                createDuplicateAck(
                    createEvent()
                );

            expect(
                Number.isNaN(
                    Date.parse(
                        ack.processedAt
                    )
                )
            ).toBe(false);
        });
    });
});

/* ==========================================
   PUSH RESPONSE BUILDER
========================================== */

describe("Push response builder", () => {

    describe("Response generation", () => {

        it("builds a valid single-event response", () => {
            const request =
                createRequest();

            const event =
                request.events[0]!;

            const ack =
                createAppliedAck(
                    event,
                    1,
                    PROCESSED_AT
                );

            const response =
                buildPushResponse(
                    request,
                    [ack],
                    SERVER_TIME
                );

            expect(response).toEqual({
                branchId: BRANCH_ID,

                acknowledgments: [ack],

                summary: {
                    total: 1,

                    applied: 1,

                    duplicate: 0,

                    conflict: 0,

                    rejected: 0,

                    retryable: 0,
                },

                serverTime:
                    SERVER_TIME.toISOString(),
            });
        });

        it("generates a summary for all five statuses", () => {
            const events =
                createEvents(5);

            const request =
                createRequest(events);

            const acknowledgments:
                SyncPushAck[] = [
                    createAppliedAck(
                        events[0]!,
                        1
                    ),

                    createDuplicateAck(
                        events[1]!
                    ),

                    createConflictAck(
                        events[2]!,
                        {
                            conflictId:
                                CONFLICT_ID,

                            centralVersion: 3,

                            code:
                                "VERSION_CONFLICT",

                            message:
                                "Version mismatch",
                        }
                    ),

                    createRejectedAck(
                        events[3]!,
                        {
                            code:
                                "ENTITY_NOT_FOUND",

                            message:
                                "Record not found",
                        }
                    ),

                    createRetryableAck(
                        events[4]!,
                        {
                            code:
                                "DEPENDENCY_NOT_READY",

                            message:
                                "Processor unavailable",
                        }
                    ),
                ];

            const response =
                buildPushResponse(
                    request,
                    acknowledgments
                );

            expect(response.summary)
                .toEqual({
                    total: 5,

                    applied: 1,

                    duplicate: 1,

                    conflict: 1,

                    rejected: 1,

                    retryable: 1,
                });
        });

        it("supports a batch of 100 acknowledgments", () => {
            const events =
                createEvents(100);

            const request =
                createRequest(events);

            const acknowledgments =
                events.map(
                    (event) =>
                        createAppliedAck(
                            event,
                            1
                        )
                );

            const response =
                buildPushResponse(
                    request,
                    acknowledgments
                );

            expect(
                response.acknowledgments
            ).toHaveLength(100);

            expect(response.summary.total)
                .toBe(100);

            expect(response.summary.applied)
                .toBe(100);
        });

        it("passes the shared response schema", () => {
            const event =
                createEvent();

            const response =
                buildPushResponse(
                    createRequest([event]),
                    [
                        createDuplicateAck(
                            event
                        ),
                    ]
                );

            expect(
                syncPushResponseSchema
                    .safeParse(response)
                    .success
            ).toBe(true);
        });

        it("preserves the request branch ID", () => {
            const event =
                createEvent();

            const request =
                createRequest([event]);

            const response =
                buildPushResponse(
                    request,
                    [
                        createAppliedAck(
                            event,
                            1
                        ),
                    ]
                );

            expect(response.branchId)
                .toBe(request.branchId);
        });
    });

    /* ==========================================
       ACKNOWLEDGMENT ORDERING
    ========================================== */

    describe("Acknowledgment ordering", () => {

        it("restores the original event order", () => {
            const events =
                createEvents(3);

            const request =
                createRequest(events);

            const acknowledgments =
                events.map(
                    (event) =>
                        createAppliedAck(
                            event,
                            1
                        )
                ).reverse();

            const response =
                buildPushResponse(
                    request,
                    acknowledgments
                );

            expect(
                response.acknowledgments.map(
                    (ack) => ack.eventId
                )
            ).toEqual(
                events.map(
                    (event) => event.eventId
                )
            );
        });

        it("does not mutate the acknowledgment array", () => {
            const events =
                createEvents(3);

            const acknowledgments =
                events.map(
                    (event) =>
                        createAppliedAck(
                            event,
                            1
                        )
                ).reverse();

            const original =
                structuredClone(
                    acknowledgments
                );

            buildPushResponse(
                createRequest(events),
                acknowledgments
            );

            expect(acknowledgments)
                .toEqual(original);
        });

        it("does not mutate the original request", () => {
            const events =
                createEvents(2);

            const request =
                createRequest(events);

            const original =
                structuredClone(request);

            buildPushResponse(
                request,
                events.map(
                    (event) =>
                        createDuplicateAck(
                            event
                        )
                )
            );

            expect(request)
                .toEqual(original);
        });
    });

    /* ==========================================
       RESPONSE INTEGRITY
    ========================================== */

    describe("Response integrity validation", () => {

        it("rejects missing acknowledgments", () => {
            expect(() =>
                buildPushResponse(
                    createRequest(),
                    []
                )
            ).toThrow(
                "Acknowledgment count must match submitted event count"
            );
        });

        it("rejects excess acknowledgments", () => {
            const event =
                createEvent();

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        createAppliedAck(
                            event,
                            1
                        ),

                        createDuplicateAck(
                            event
                        ),
                    ]
                )
            ).toThrow(
                "Acknowledgment count must match submitted event count"
            );
        });

        it("rejects duplicate acknowledgment event IDs", () => {
            const events =
                createEvents(2);

            const ack =
                createAppliedAck(
                    events[0]!,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest(events),
                    [ack, ack]
                )
            ).toThrow(
                "Duplicate acknowledgment"
            );
        });

        it("rejects duplicate IDs with different casing", () => {
            const events =
                createEvents(2);

            const ack =
                createAppliedAck(
                    events[0]!,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest(events),
                    [
                        ack,
                        {
                            ...ack,

                            eventId:
                                ack.eventId.toUpperCase(),
                        },
                    ]
                )
            ).toThrow(
                "Duplicate acknowledgment"
            );
        });

        it("rejects an unknown acknowledgment event ID", () => {
            const event =
                createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        {
                            ...ack,

                            eventId:
                                randomUUID(),
                        },
                    ]
                )
            ).toThrow(
                "Missing acknowledgment"
            );
        });

        it("rejects a mismatched entity ID", () => {
            const event =
                createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        {
                            ...ack,

                            entityId:
                                randomUUID(),
                        },
                    ]
                )
            ).toThrow(
                "Acknowledgment identity mismatch"
            );
        });

        it("rejects an acknowledgment with changed event ID casing", () => {
            const event =
                createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        {
                            ...ack,

                            eventId:
                                ack.eventId.toUpperCase(),
                        },
                    ]
                )
            ).toThrow(
                "Acknowledgment identity mismatch"
            );
        });

        it("rejects an incorrect applied version", () => {
            const event =
                createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        {
                            ...ack,

                            appliedVersion: 2,
                        },
                    ]
                )
            ).toThrow(
                "Acknowledgment version mismatch"
            );
        });

        it("rejects an invalid acknowledgment timestamp", () => {
            const event =
                createEvent();

            const ack =
                createAppliedAck(
                    event,
                    1
                );

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        {
                            ...ack,

                            processedAt:
                                "invalid-date",
                        },
                    ]
                )
            ).toThrow();
        });

        it("rejects an empty response", () => {
            expect(() =>
                buildPushResponse(
                    createRequest([]),
                    []
                )
            ).toThrow();
        });

        it("rejects more than 100 acknowledgments", () => {
            const events =
                createEvents(101);

            const acknowledgments =
                events.map(
                    (event) =>
                        createAppliedAck(
                            event,
                            1
                        )
                );

            expect(() =>
                buildPushResponse(
                    createRequest(events),
                    acknowledgments
                )
            ).toThrow();
        });

        it("rejects an invalid server timestamp", () => {
            const event =
                createEvent();

            expect(() =>
                buildPushResponse(
                    createRequest([event]),
                    [
                        createAppliedAck(
                            event,
                            1
                        ),
                    ],
                    new Date("invalid")
                )
            ).toThrow();
        });
    });
});