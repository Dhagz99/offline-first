import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import type {
    SyncPushEvent,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import type {
    BusinessRecord,
    Prisma,
    SyncConflict,
} from "../../../../../generated/prisma/client";

import type {
    CreatePushConflictInput,
} from "../push-repository.types";

import {
    persistPushEvent,
} from "../push-persistence.service";

import {
    hashPushEvent,
} from "../push-event.hash";

import {
    withChangeLogTransaction,
} from "../../change-log/change-log.service";

import * as repository from "../push.repository";

/* ==========================================
   MOCK DEPENDENCIES
========================================== */

vi.mock(
    "../../change-log/change-log.service",
    () => ({
        withChangeLogTransaction: vi.fn(),
    })
);

vi.mock("../push.repository", () => ({

    findPushInboxEventRepo: vi.fn(),

    findPushConflictRepo: vi.fn(),

    findPushBusinessRecordRepo: vi.fn(),

    findPushBusinessRecordIdentityRepo:
        vi.fn(),

    findPushBusinessRecordByReferenceRepo:
        vi.fn(),

    createPushConflictRepo: vi.fn(),

    createPushBusinessRecordRepo: vi.fn(),

    updatePushBusinessRecordRepo: vi.fn(),

    deletePushBusinessRecordRepo: vi.fn(),

    createPushInboxEventRepo: vi.fn(),

    createPushChangeLogRepo: vi.fn(),
}));

const repo = vi.mocked(repository);

const transaction =
    vi.mocked(withChangeLogTransaction);

const TX =
    {} as Prisma.TransactionClient;

/* ==========================================
   FIXTURES
========================================== */

const BRANCH: AuthenticatedBranch = {
    id:
        "edaa44df-ab43-4d85-8c4a-8ea1ef048e82",

    branchCode: "EMB-MAIN",

    branchName: "EMB MAIN",

    credentialId:
        "75c693c4-9f3b-4ab0-9c92-22a7fd748b81",
};

const ENTITY_ID =
    "d12c7d3e-8231-4b39-8dc4-2ea32794e381";

const EVENT_ID =
    "b32c8a23-419d-4bc2-9191-31d248938702";

const CONFLICT_ID =
    "3d75b14c-f2a9-4c61-9a70-8f214fe632c1";

const OTHER_ENTITY_ID =
    "91bd6c2e-6e04-4f82-a745-7d8a12ce5379";

const CREATED_AT =
    "2026-12-16T01:00:00.000Z";

const UPDATED_AT =
    "2026-12-16T02:00:00.000Z";

    /* ==========================================
   IDEMPOTENCY TEST HELPERS
========================================== */

function createInboxFixture(
    event: SyncPushEvent
) {
    return {
        id: event.eventId,

        branchId: event.branchId,

        entityType: event.entityType,

        entityId: event.entityId,

        operation: event.operation,

        payloadHash: hashPushEvent(event),

        receivedAt: new Date(),
    };
}

/* ==========================================
   VERIFY NO BUSINESS MUTATION
========================================== */

function expectNoBusinessPersistenceWrites() {

    expect(
        repo.createPushBusinessRecordRepo
    ).not.toHaveBeenCalled();

    expect(
        repo.updatePushBusinessRecordRepo
    ).not.toHaveBeenCalled();

    expect(
        repo.deletePushBusinessRecordRepo
    ).not.toHaveBeenCalled();

    expect(
        repo.createPushInboxEventRepo
    ).not.toHaveBeenCalled();

    expect(
        repo.createPushChangeLogRepo
    ).not.toHaveBeenCalled();
}

/* ==========================================
   VERIFY NO PERSISTENCE WRITES
========================================== */

function expectNoPersistenceWrites() {

    expectNoBusinessPersistenceWrites();

    expect(
        repo.createPushConflictRepo
    ).not.toHaveBeenCalled();
}

function createEvent(): SyncPushEvent {

    return {
        eventId: EVENT_ID,

        branchId: BRANCH.id,

        entityType: "BUSINESS_RECORD",

        entityId: ENTITY_ID,

        operation: "CREATE",

        schemaVersion: 1,

        baseVersion: null,

        createdAt: CREATED_AT,

        payload: {
            id: ENTITY_ID,

            branchId: BRANCH.id,

            referenceNumber:
                "TEST-PERSIST-001",

            description:
                "Persistence test",

            amount: "1500.00",

            version: 1,

            isDeleted: false,

            deletedAt: null,

            createdAt: CREATED_AT,

            updatedAt: CREATED_AT,
        },
    };
}

function createRecord(
    event: SyncPushEvent
): BusinessRecord {

    return {
        ...event.payload,

        amount: {
            toFixed: () =>
                event.payload.amount,
        },

        createdAt:
            new Date(event.payload.createdAt),

        updatedAt:
            new Date(event.payload.updatedAt),

        deletedAt:
            event.payload.deletedAt
                ? new Date(event.payload.deletedAt)
                : null,
    } as unknown as BusinessRecord;
}

function createUpdateEvent(): SyncPushEvent {

    const event = createEvent();

    return {
        ...event,

        operation: "UPDATE",

        baseVersion: 1,

        createdAt: UPDATED_AT,

        payload: {
            ...event.payload,

            amount: "2000.00",

            version: 2,

            updatedAt: UPDATED_AT,
        },
    };
}

function createDeleteEvent(): SyncPushEvent {

    const event = createEvent();

    return {
        ...event,

        operation: "DELETE",

        baseVersion: 1,

        createdAt: UPDATED_AT,

        payload: {
            ...event.payload,

            version: 2,

            isDeleted: true,

            deletedAt: UPDATED_AT,

            updatedAt: UPDATED_AT,
        },
    };
}

/* ==========================================
   PERSISTED CONFLICT FIXTURE
========================================== */

function createConflictFixture(

    input: CreatePushConflictInput

): SyncConflict {

    const {
        event,

        payloadHash,

        decision,

        centralRecord,
    } = input;

    return {

        id: CONFLICT_ID,

        branchId:
            event.branchId,

        eventId:
            event.eventId,

        entityType:
            event.entityType,

        entityId:
            event.entityId,

        operation:
            event.operation,

        payloadHash,

        code:
            decision.code,

        localPayload:
            event.payload,

        centralPayload: {

            id:
                centralRecord.id,

            branchId:
                centralRecord.branchId,

            referenceNumber:
                centralRecord.referenceNumber,

            description:
                centralRecord.description,

            amount:
                centralRecord.amount.toFixed(2),

            version:
                centralRecord.version,

            isDeleted:
                centralRecord.isDeleted,

            deletedAt:
                centralRecord.deletedAt
                    ?.toISOString() ?? null,

            createdAt:
                centralRecord.createdAt.toISOString(),

            updatedAt:
                centralRecord.updatedAt.toISOString(),
        },

        localVersion:
            event.payload.version,

        centralVersion:
            centralRecord.version,

        reason:
            decision.message,

        status: "PENDING",

        resolution: null,

        resolvedBy: null,

        resolvedAt: null,

        createdAt:
            new Date(),

        updatedAt:
            new Date(),
    };
}

/* ==========================================
   TESTS
========================================== */

function createVersionConflictReplayFixture() {
    const event = createUpdateEvent();
    const centralRecord = { ...createRecord(createEvent()), version: 3 };
    const conflict = createConflictFixture({
        event,
        payloadHash: hashPushEvent(event),
        centralRecord,
        decision: {
            status: "CONFLICT",
            code: "VERSION_CONFLICT",
            message: "Incoming event is based on an outdated business record version",
            centralVersion: 3,
            conflictingRecordId: ENTITY_ID,
        },
    });
    return { event, centralRecord, conflict };
}

describe("Transactional push persistence", () => {

    beforeEach(() => {

        vi.resetAllMocks();

        transaction.mockImplementation(

            async (callback) =>
                callback(TX)
        );

        repo.findPushInboxEventRepo
            .mockResolvedValue(null);

        repo.findPushConflictRepo
            .mockResolvedValue(null);

        repo.findPushBusinessRecordIdentityRepo
            .mockResolvedValue(null);

        repo.findPushBusinessRecordRepo
            .mockResolvedValue(null);

        repo.findPushBusinessRecordByReferenceRepo
            .mockResolvedValue(null);

        repo.createPushBusinessRecordRepo
            .mockResolvedValue(

                createRecord(
                    createEvent()
                )
            );

        repo.createPushConflictRepo
            .mockImplementation(

                async (_tx, input) =>

                    createConflictFixture(
                        input
                    )
            );
    });

    it("persists CREATE, inbox and change log", async () => {

        const event = createEvent();

        const ack =
            await persistPushEvent(
                BRANCH,
                event
            );

        expect(ack).toMatchObject({
            status: "APPLIED",

            appliedVersion: 1,
        });

        expect(
            repo.createPushBusinessRecordRepo
        ).toHaveBeenCalledWith(
            TX,
            event
        );

        expect(
            repo.createPushInboxEventRepo
        ).toHaveBeenCalledWith(
            TX,
            {
                event,

                payloadHash:
                    hashPushEvent(event),
            }
        );

        expect(
            repo.createPushChangeLogRepo
        ).toHaveBeenCalledWith(
            TX,

            event,

            expect.objectContaining({
                id: ENTITY_ID,

                version: 1,
            })
        );
    });

    it("persists an UPDATE with matching base version", async () => {

        const event = createUpdateEvent();

        repo.findPushBusinessRecordRepo
            .mockResolvedValue(
                createRecord(createEvent())
            );

        repo.updatePushBusinessRecordRepo
            .mockResolvedValue(
                createRecord(event)
            );

        const ack =
            await persistPushEvent(
                BRANCH,
                event
            );

        expect(ack).toMatchObject({
            status: "APPLIED",

            appliedVersion: 2,
        });

        expect(
            repo.updatePushBusinessRecordRepo
        ).toHaveBeenCalledWith(
            TX,
            event
        );
    });

    it("persists a soft DELETE", async () => {

        const event = createDeleteEvent();

        repo.findPushBusinessRecordRepo
            .mockResolvedValue(
                createRecord(createEvent())
            );

        repo.deletePushBusinessRecordRepo
            .mockResolvedValue(
                createRecord(event)
            );

        const ack =
            await persistPushEvent(
                BRANCH,
                event
            );

        expect(ack).toMatchObject({
            status: "APPLIED",

            appliedVersion: 2,
        });

        expect(
            repo.deletePushBusinessRecordRepo
        ).toHaveBeenCalledWith(
            TX,
            event
        );
    });

    it("returns DUPLICATE for an identical inbox event", async () => {

        const event = createEvent();

        repo.findPushInboxEventRepo
            .mockResolvedValue({
                id: event.eventId,

                branchId: event.branchId,

                entityType: event.entityType,

                entityId: event.entityId,

                operation: event.operation,

                payloadHash:
                    hashPushEvent(event),

                receivedAt: new Date(),
            });

        const ack =
            await persistPushEvent(
                BRANCH,
                event
            );

        expect(ack.status)
            .toBe("DUPLICATE");

        expect(
            repo.createPushBusinessRecordRepo
        ).not.toHaveBeenCalled();

        expect(
            repo.createPushChangeLogRepo
        ).not.toHaveBeenCalled();
    });

    it("rejects reused event IDs with modified content", async () => {

        const event = createEvent();

        repo.findPushInboxEventRepo
            .mockResolvedValue({
                id: event.eventId,

                branchId: event.branchId,

                entityType: event.entityType,

                entityId: event.entityId,

                operation: event.operation,

                payloadHash: "a".repeat(64),

                receivedAt: new Date(),
            });

        const ack =
            await persistPushEvent(
                BRANCH,
                event
            );

        expect(ack).toMatchObject({
            status: "REJECTED",

            code: "EVENT_ID_CONFLICT",
        });

        expect(
            repo.createPushBusinessRecordRepo
        ).not.toHaveBeenCalled();
    });

    it("rejects a different authenticated branch", async () => {

        const ack =
            await persistPushEvent(
                {
                    ...BRANCH,

                    id:
                        "cdaa44df-ab43-4d85-8c4a-8ea1ef048e82",
                },

                createEvent()
            );

        expect(ack).toMatchObject({
            status: "REJECTED",

            code: "BRANCH_ACCESS_DENIED",
        });

        expect(transaction)
            .not.toHaveBeenCalled();
    });

    it("rejects a record owned by another branch", async () => {

        repo.findPushBusinessRecordIdentityRepo
            .mockResolvedValue({
                id: ENTITY_ID,

                branchId:
                    "cdaa44df-ab43-4d85-8c4a-8ea1ef048e82",
            });

        const ack =
            await persistPushEvent(
                BRANCH,

                createEvent()
            );

        expect(ack).toMatchObject({
            status: "REJECTED",

            code:
                "ENTITY_OWNERSHIP_MISMATCH",
        });
    });

it(
    "persists ENTITY_ALREADY_EXISTS without overwriting an existing record",
    async () => {

        const event =
            createEvent();

        const currentRecord =
            createRecord(event);

        repo.findPushBusinessRecordRepo
            .mockResolvedValue(
                currentRecord
            );

        const ack =
            await persistPushEvent(

                BRANCH,

                event
            );

        expect(ack).toMatchObject({

            status: "CONFLICT",

            conflictId:
                CONFLICT_ID,

            code:
                "ENTITY_ALREADY_EXISTS",

            centralVersion: 1,
        });

        expect(
            repo.createPushConflictRepo
        ).toHaveBeenCalledExactlyOnceWith(

            TX,

            {
                event,

                payloadHash:
                    hashPushEvent(event),

                centralRecord:
                    currentRecord,

                decision: {

                    status: "CONFLICT",

                    code:
                        "ENTITY_ALREADY_EXISTS",

                    message:
                        "Business record already exists",

                    centralVersion: 1,

                    conflictingRecordId:
                        ENTITY_ID,
                },
            }
        );

        expectNoBusinessPersistenceWrites();

        expect(
            repo.findPushBusinessRecordByReferenceRepo
        ).not.toHaveBeenCalled();
    }
);
    it("waits for a missing UPDATE dependency", async () => {

        const ack =
            await persistPushEvent(
                BRANCH,

                createUpdateEvent()
            );

        expect(ack).toMatchObject({
            status: "RETRYABLE_ERROR",

            code: "DEPENDENCY_NOT_READY",
        });

        expect(
            repo.updatePushBusinessRecordRepo
        ).not.toHaveBeenCalled();
    });

   it(
    "persists VERSION_CONFLICT for an outdated UPDATE base version",
    async () => {

        const event =
            createUpdateEvent();

        const currentRecord = {

            ...createRecord(
                createEvent()
            ),

            version: 3,
        };

        repo.findPushBusinessRecordRepo
            .mockResolvedValue(
                currentRecord
            );

        const ack =
            await persistPushEvent(

                BRANCH,

                event
            );

        expect(ack).toMatchObject({

            status: "CONFLICT",

            conflictId:
                CONFLICT_ID,

            code:
                "VERSION_CONFLICT",

            centralVersion: 3,
        });

        expect(
            repo.createPushConflictRepo
        ).toHaveBeenCalledExactlyOnceWith(

            TX,

            {
                event,

                payloadHash:
                    hashPushEvent(event),

                centralRecord:
                    currentRecord,

                decision: {

                    status: "CONFLICT",

                    code:
                        "VERSION_CONFLICT",

                    message:
                        "Incoming event is based on an outdated business record version",

                    centralVersion: 3,

                    conflictingRecordId:
                        ENTITY_ID,
                },
            }
        );

        expectNoBusinessPersistenceWrites();
    }
);

it(
    "persists REFERENCE_CONFLICT using the existing reference owner",
    async () => {

        const event =
            createEvent();

        const existingReference = {

            ...createRecord(event),

            id:
                OTHER_ENTITY_ID,

            version: 5,
        };

        repo.findPushBusinessRecordByReferenceRepo
            .mockResolvedValue(
                existingReference
            );

        const ack =
            await persistPushEvent(

                BRANCH,

                event
            );

        expect(ack).toMatchObject({

            status: "CONFLICT",

            conflictId:
                CONFLICT_ID,

            entityId:
                ENTITY_ID,

            code:
                "REFERENCE_CONFLICT",

            centralVersion: 5,
        });

        expect(
            repo.createPushConflictRepo
        ).toHaveBeenCalledExactlyOnceWith(

            TX,

            {
                event,

                payloadHash:
                    hashPushEvent(event),

                centralRecord:
                    existingReference,

                decision: {

                    status: "CONFLICT",

                    code:
                        "REFERENCE_CONFLICT",

                    message:
                        "Reference number belongs to another business record",

                    centralVersion: 5,

                    conflictingRecordId:
                        OTHER_ENTITY_ID,
                },
            }
        );

        expectNoBusinessPersistenceWrites();
    }
);

    it("propagates inbox failures to the transaction", async () => {

        repo.createPushInboxEventRepo
            .mockRejectedValue(
                new Error("Inbox insertion failed")
            );

        await expect(
            persistPushEvent(
                BRANCH,

                createEvent()
            )
        ).rejects.toThrow(
            "Inbox insertion failed"
        );

        expect(
            repo.createPushChangeLogRepo
        ).not.toHaveBeenCalled();
    });

    it("propagates change-log failures to the transaction", async () => {

        repo.createPushChangeLogRepo
            .mockRejectedValue(
                new Error("Change log failed")
            );

        await expect(
            persistPushEvent(
                BRANCH,

                createEvent()
            )
        ).rejects.toThrow(
            "Change log failed"
        );
    });

    it("does not return APPLIED when the transaction rejects", async () => {

        transaction.mockRejectedValue(
            new Error("Transaction commit failed")
        );

        await expect(
            persistPushEvent(
                BRANCH,

                createEvent()
            )
        ).rejects.toThrow(
            "Transaction commit failed"
        );
    });

    
/* ==========================================
   EXTENDED IDEMPOTENCY TESTS
========================================== */

it("does not execute any persistence writes for a duplicate CREATE", async () => {

    const event = createEvent();

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(event)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            event
        );

    expect(ack.status)
        .toBe("DUPLICATE");

    expectNoPersistenceWrites();

    expect(
        repo.findPushBusinessRecordRepo
    ).not.toHaveBeenCalled();

    expect(
        repo.findPushConflictRepo
    ).not.toHaveBeenCalled();
});


it("does not execute any persistence writes for a duplicate UPDATE", async () => {

    const event = createUpdateEvent();

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(event)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            event
        );

    expect(ack.status)
        .toBe("DUPLICATE");

    expectNoPersistenceWrites();
});


it("does not execute any persistence writes for a duplicate DELETE", async () => {

    const event = createDeleteEvent();

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(event)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            event
        );

    expect(ack.status)
        .toBe("DUPLICATE");

    expectNoPersistenceWrites();
});


it("rejects the same event ID with a modified amount", async () => {

    const originalEvent = createEvent();

    const modifiedEvent: SyncPushEvent = {
        ...originalEvent,

        payload: {
            ...originalEvent.payload,

            amount: "9999.00",
        },
    };

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(originalEvent)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            modifiedEvent
        );

    expect(ack).toMatchObject({
        status: "REJECTED",

        code: "EVENT_ID_CONFLICT",
    });

    expectNoPersistenceWrites();
});


it("rejects an event ID already owned by another branch", async () => {

    const event = createEvent();

    const otherBranchId =
        "cdaa44df-ab43-4d85-8c4a-8ea1ef048e82";

    const originalEvent: SyncPushEvent = {
        ...event,

        branchId: otherBranchId,

        payload: {
            ...event.payload,

            branchId: otherBranchId,
        },
    };

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(originalEvent)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            event
        );

    expect(ack).toMatchObject({
        status: "REJECTED",

        code: "EVENT_ID_CONFLICT",
    });

    expectNoPersistenceWrites();
});


it("rejects an event ID reused for another entity", async () => {

    const originalEvent = createEvent();

    const entityId =
        "e12c7d3e-8231-4b39-8dc4-2ea32794e381";

    const modifiedEvent: SyncPushEvent = {
        ...originalEvent,

        entityId,

        payload: {
            ...originalEvent.payload,

            id: entityId,
        },
    };

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(originalEvent)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            modifiedEvent
        );

    expect(ack).toMatchObject({
        status: "REJECTED",

        code: "EVENT_ID_CONFLICT",
    });

    expectNoPersistenceWrites();
});


it("rejects an event ID reused for another operation", async () => {

    const originalEvent = createEvent();

    const modifiedEvent = createUpdateEvent();

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(originalEvent)
        );

    const ack =
        await persistPushEvent(
            BRANCH,
            modifiedEvent
        );

    expect(ack).toMatchObject({
        status: "REJECTED",

        code: "EVENT_ID_CONFLICT",
    });

    expectNoPersistenceWrites();
});


it("returns DUPLICATE even when the entity version has advanced", async () => {

    const originalEvent = createEvent();

    const currentRecord = {
        ...createRecord(originalEvent),

        version: 5,
    };

    repo.findPushInboxEventRepo
        .mockResolvedValue(
            createInboxFixture(originalEvent)
        );

    repo.findPushBusinessRecordRepo
        .mockResolvedValue(currentRecord);

    const ack =
        await persistPushEvent(
            BRANCH,
            originalEvent
        );

    expect(ack.status)
        .toBe("DUPLICATE");

    expect(
        repo.findPushBusinessRecordRepo
    ).not.toHaveBeenCalled();

    expectNoPersistenceWrites();
});

/* ==========================================
   CONFLICT PERSISTENCE INTEGRATION
========================================== */

describe("Conflict persistence integration", () => {

    /* ==========================================
       1. DELETED RECORD CONFLICT
    ========================================== */

    it(
        "persists ENTITY_DELETED for an UPDATE against a deleted record",
        async () => {

            const event =
                createUpdateEvent();

            const currentRecord =
                createRecord(
                    createDeleteEvent()
                );

            repo.findPushBusinessRecordRepo
                .mockResolvedValue(
                    currentRecord
                );

            const ack =
                await persistPushEvent(

                    BRANCH,

                    event
                );

            expect(ack).toMatchObject({

                status: "CONFLICT",

                conflictId:
                    CONFLICT_ID,

                code:
                    "ENTITY_DELETED",

                centralVersion: 2,
            });

            expect(
                repo.createPushConflictRepo
            ).toHaveBeenCalledExactlyOnceWith(

                TX,

                expect.objectContaining({

                    event,

                    centralRecord:
                        currentRecord,

                    decision:
                        expect.objectContaining({

                            code:
                                "ENTITY_DELETED",

                            conflictingRecordId:
                                ENTITY_ID,
                        }),
                })
            );

            expectNoBusinessPersistenceWrites();
        }
    );

    /* ==========================================
       2. STALE DELETE CONFLICT
    ========================================== */

    it(
        "persists VERSION_CONFLICT for a stale DELETE",
        async () => {

            const event =
                createDeleteEvent();

            const currentRecord = {

                ...createRecord(
                    createEvent()
                ),

                version: 3,
            };

            repo.findPushBusinessRecordRepo
                .mockResolvedValue(
                    currentRecord
                );

            const ack =
                await persistPushEvent(

                    BRANCH,

                    event
                );

            expect(ack).toMatchObject({

                status: "CONFLICT",

                code:
                    "VERSION_CONFLICT",

                centralVersion: 3,
            });

            expect(
                repo.createPushConflictRepo
            ).toHaveBeenCalledTimes(1);

            expect(
                repo.findPushBusinessRecordByReferenceRepo
            ).not.toHaveBeenCalled();

            expectNoBusinessPersistenceWrites();
        }
    );

    /* ==========================================
       3. FUTURE VERSION DEPENDENCY
    ========================================== */

    it(
        "keeps a future base version retryable without persisting a conflict",
        async () => {

            const originalEvent =
                createUpdateEvent();

            const event: SyncPushEvent = {

                ...originalEvent,

                baseVersion: 3,

                payload: {

                    ...originalEvent.payload,

                    version: 4,
                },
            };

            repo.findPushBusinessRecordRepo
                .mockResolvedValue(

                    createRecord(
                        createEvent()
                    )
                );

            const ack =
                await persistPushEvent(

                    BRANCH,

                    event
                );

            expect(ack).toMatchObject({

                status: "RETRYABLE_ERROR",

                code:
                    "DEPENDENCY_NOT_READY",
            });

            expectNoPersistenceWrites();

            expect(
                repo.findPushBusinessRecordByReferenceRepo
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       4. IMMUTABLE TIMESTAMP PROTECTION
    ========================================== */

    it(
        "rejects a modified creation timestamp before reference classification",
        async () => {

            const originalEvent =
                createUpdateEvent();

            const event: SyncPushEvent = {

                ...originalEvent,

                payload: {

                    ...originalEvent.payload,

                    createdAt:
                        "2026-12-15T01:00:00.000Z",
                },
            };

            repo.findPushBusinessRecordRepo
                .mockResolvedValue(

                    createRecord(
                        createEvent()
                    )
                );

            const ack =
                await persistPushEvent(

                    BRANCH,

                    event
                );

            expect(ack).toMatchObject({

                status: "REJECTED",

                code:
                    "INVALID_PAYLOAD",

                message:
                    "Business record creation timestamp cannot be changed",
            });

            expect(
                repo.findPushBusinessRecordByReferenceRepo
            ).not.toHaveBeenCalled();

            expectNoPersistenceWrites();
        }
    );

    /* ==========================================
       5. OPERATION CONFLICT PRIORITY
    ========================================== */

    it(
        "prioritizes an operation conflict over a reference collision",
        async () => {

            const event =
                createUpdateEvent();

            const currentRecord = {

                ...createRecord(
                    createEvent()
                ),

                version: 4,
            };

            repo.findPushBusinessRecordRepo
                .mockResolvedValue(
                    currentRecord
                );

            repo.findPushBusinessRecordByReferenceRepo
                .mockResolvedValue({

                    ...createRecord(event),

                    id:
                        OTHER_ENTITY_ID,
                });

            const ack =
                await persistPushEvent(

                    BRANCH,

                    event
                );

            expect(ack).toMatchObject({

                status: "CONFLICT",

                code:
                    "VERSION_CONFLICT",

                centralVersion: 4,
            });

            expect(
                repo.findPushBusinessRecordByReferenceRepo
            ).not.toHaveBeenCalled();

            expect(
                repo.createPushConflictRepo
            ).toHaveBeenCalledTimes(1);

            expectNoBusinessPersistenceWrites();
        }
    );

    /* ==========================================
       6. CONFLICT PERSISTENCE FAILURE
    ========================================== */

    it(
        "propagates conflict persistence errors to the transaction caller",
        async () => {

            const event =
                createEvent();

            repo.findPushBusinessRecordRepo
                .mockResolvedValue(
                    createRecord(event)
                );

            const error =
                new Error(
                    "Conflict persistence failed"
                );

            repo.createPushConflictRepo
                .mockRejectedValue(error);

            await expect(

                persistPushEvent(

                    BRANCH,

                    event
                )

            ).rejects.toBe(error);

            expect(
                repo.createPushConflictRepo
            ).toHaveBeenCalledTimes(1);

            expectNoBusinessPersistenceWrites();
        }
    );

    /* ==========================================
       7. EXISTING CONFLICT ID PROTECTION
    ========================================== */

    it(
        "rejects an existing conflict event ID with modified content",
        async () => {

            const originalEvent =
                createEvent();

            const currentRecord =
                createRecord(
                    originalEvent
                );

            const conflict =
                createConflictFixture({

                    event:
                        originalEvent,

                    payloadHash:
                        hashPushEvent(
                            originalEvent
                        ),

                    centralRecord:
                        currentRecord,

                    decision: {

                        status: "CONFLICT",

                        code:
                            "ENTITY_ALREADY_EXISTS",

                        message:
                            "Business record already exists",

                        centralVersion: 1,

                        conflictingRecordId:
                            ENTITY_ID,
                    },
                });

            repo.findPushConflictRepo
                .mockResolvedValue(
                    conflict
                );

            const modifiedEvent: SyncPushEvent = {

                ...originalEvent,

                payload: {

                    ...originalEvent.payload,

                    amount: "9999.00",
                },
            };

            const ack =
                await persistPushEvent(

                    BRANCH,

                    modifiedEvent
                );

            expect(ack).toMatchObject({

                status: "REJECTED",

                code:
                    "EVENT_ID_CONFLICT",
            });

            expect(
                repo.findPushBusinessRecordIdentityRepo
            ).not.toHaveBeenCalled();

            expectNoPersistenceWrites();
        }
    );

    /* ==========================================
   8. IDENTICAL CONFLICT ACKNOWLEDGMENT REPLAY
========================================== */

it(
    "replays the original conflict acknowledgment without additional persistence writes",
    async () => {

        const event =
            createEvent();

        const currentRecord =
            createRecord(event);

        const conflict =
            createConflictFixture({
                event,

                payloadHash:
                    hashPushEvent(event),

                centralRecord:
                    currentRecord,

                decision: {
                    status: "CONFLICT",

                    code:
                        "ENTITY_ALREADY_EXISTS",

                    message:
                        "Business record already exists",

                    centralVersion: 1,

                    conflictingRecordId:
                        ENTITY_ID,
                },
            });

        repo.findPushConflictRepo
            .mockResolvedValue(conflict);

        const ack =
            await persistPushEvent(
                BRANCH,
                event
            );

        /* ==========================================
           VERIFY ORIGINAL CONFLICT ACKNOWLEDGMENT
        ========================================== */

        expect(ack).toMatchObject({
            eventId:
                event.eventId,

            entityType:
                event.entityType,

            entityId:
                event.entityId,

            status: "CONFLICT",

            conflictId:
                conflict.id,

            centralVersion:
                conflict.centralVersion,

            code:
                conflict.code,

            message:
                conflict.reason,
        });

        /* ==========================================
           VERIFY EXISTING CONFLICT LOOKUP
        ========================================== */

        expect(
            repo.findPushConflictRepo
        ).toHaveBeenCalledExactlyOnceWith(
            TX,
            event.eventId
        );

        /* ==========================================
           VERIFY NO BUSINESS RECORD LOOKUPS
        ========================================== */

        expect(
            repo.findPushBusinessRecordIdentityRepo
        ).not.toHaveBeenCalled();

        expect(
            repo.findPushBusinessRecordRepo
        ).not.toHaveBeenCalled();

        expect(
            repo.findPushBusinessRecordByReferenceRepo
        ).not.toHaveBeenCalled();

        /* ==========================================
           VERIFY NO ADDITIONAL PERSISTENCE WRITES
        ========================================== */

        expectNoPersistenceWrites();
    }
);
});

    describe("Conflict acknowledgment replay", () => {
        function expectNoRecordLookups() {
            expect(repo.findPushBusinessRecordIdentityRepo).not.toHaveBeenCalled();
            expect(repo.findPushBusinessRecordRepo).not.toHaveBeenCalled();
            expect(repo.findPushBusinessRecordByReferenceRepo).not.toHaveBeenCalled();
        }

        async function expectReplay(event: SyncPushEvent, conflict: SyncConflict) {
            const ack = await persistPushEvent(BRANCH, event);
            expect(ack).toMatchObject({
                eventId: event.eventId,
                entityType: event.entityType,
                entityId: event.entityId,
                status: "CONFLICT",
                conflictId: conflict.id,
                centralVersion: conflict.centralVersion,
                code: conflict.code,
                message: conflict.reason,
            });
            expectNoRecordLookups();
            expectNoPersistenceWrites();
        }

        async function expectRejectedReplay(branch: AuthenticatedBranch, event: SyncPushEvent) {
            const ack = await persistPushEvent(branch, event);
            expect(ack).toMatchObject({ status: "REJECTED", code: "EVENT_ID_CONFLICT" });
            expect(ack).not.toHaveProperty("conflictId");
            expect(ack).not.toHaveProperty("centralVersion");
            expectNoRecordLookups();
            expectNoPersistenceWrites();
        }

        it("replays the persisted Central version even when the business record has advanced", async () => {
            const { event, centralRecord, conflict } = createVersionConflictReplayFixture();
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            repo.findPushBusinessRecordRepo.mockResolvedValue({ ...centralRecord, version: 10 });
            await expectReplay(event, conflict);
        });

        it("returns the same conflict information for repeated identical events", async () => {
            const { event, conflict } = createVersionConflictReplayFixture();
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            for (let attempt = 0; attempt < 5; attempt++) {
                await expectReplay(event, conflict);
            }
            expect(repo.findPushConflictRepo).toHaveBeenCalledTimes(5);
        });

        it("rejects replay of a conflict event ID owned by another branch", async () => {
            const { event, conflict } = createVersionConflictReplayFixture();
            const otherBranchId = "a46c92c1-6f4b-4f22-8d19-f1386a7e12a0";
            const otherBranch = { ...BRANCH, id: otherBranchId, branchCode: "OTHER-BRANCH" };
            const modifiedEvent: SyncPushEvent = {
                ...event,
                branchId: otherBranchId,
                payload: { ...event.payload, branchId: otherBranchId },
            };
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            await expectRejectedReplay(otherBranch, modifiedEvent);
        });

        it("rejects an existing conflict event ID reused for another entity", async () => {
            const { event, conflict } = createVersionConflictReplayFixture();
            const modifiedEvent: SyncPushEvent = {
                ...event,
                entityId: OTHER_ENTITY_ID,
                payload: { ...event.payload, id: OTHER_ENTITY_ID },
            };
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            await expectRejectedReplay(BRANCH, modifiedEvent);
        });

        it("rejects an existing conflict event ID reused for another operation", async () => {
            const { event, conflict } = createVersionConflictReplayFixture();
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            await expectRejectedReplay(BRANCH, { ...createDeleteEvent(), eventId: event.eventId });
        });

        it("replays a conflict when UUID casing differs but event content is identical", async () => {
            const { event, conflict } = createVersionConflictReplayFixture();
            const uppercaseEvent: SyncPushEvent = {
                ...event,
                eventId: event.eventId.toUpperCase(),
                branchId: event.branchId.toUpperCase(),
                entityId: event.entityId.toUpperCase(),
                payload: {
                    ...event.payload,
                    id: event.payload.id.toUpperCase(),
                    branchId: event.payload.branchId.toUpperCase(),
                },
            };
            expect(hashPushEvent(uppercaseEvent)).toBe(hashPushEvent(event));
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            const ack = await persistPushEvent(BRANCH, uppercaseEvent);
            expect(ack).toMatchObject({
                status: "CONFLICT",
                conflictId: conflict.id,
                centralVersion: conflict.centralVersion,
                code: conflict.code,
                message: conflict.reason,
            });
            expectNoRecordLookups();
            expectNoPersistenceWrites();
        });

        it("replays a reference conflict using the original reference owner version", async () => {
            const event = createEvent();
            const centralRecord = { ...createRecord(event), id: OTHER_ENTITY_ID, version: 6 };
            const conflict = createConflictFixture({
                event,
                payloadHash: hashPushEvent(event),
                centralRecord,
                decision: {
                    status: "CONFLICT",
                    code: "REFERENCE_CONFLICT",
                    message: "Reference number belongs to another business record",
                    centralVersion: 6,
                    conflictingRecordId: OTHER_ENTITY_ID,
                },
            });
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            await expectReplay(event, conflict);
        });

        it("replays an ENTITY_DELETED conflict without attempting to restore the record", async () => {
            const event = createUpdateEvent();
            const centralRecord = createRecord(createDeleteEvent());
            const conflict = createConflictFixture({
                event,
                payloadHash: hashPushEvent(event),
                centralRecord,
                decision: {
                    status: "CONFLICT",
                    code: "ENTITY_DELETED",
                    message: "Business record has already been deleted",
                    centralVersion: centralRecord.version,
                    conflictingRecordId: ENTITY_ID,
                },
            });
            repo.findPushConflictRepo.mockResolvedValue(conflict);
            await expectReplay(event, conflict);
        });
    });
});
