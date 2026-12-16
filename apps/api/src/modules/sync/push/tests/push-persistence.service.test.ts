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
} from "../../../../../generated/prisma/client";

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

function expectNoPersistenceWrites() {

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
   TESTS
========================================== */

describe("Transactional push persistence", () => {

    beforeEach(() => {

        vi.resetAllMocks();

        transaction.mockImplementation(
            async (callback) => callback(TX)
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
                createRecord(createEvent())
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

    it("does not overwrite an existing record on CREATE", async () => {

        repo.findPushBusinessRecordRepo
            .mockResolvedValue(
                createRecord(createEvent())
            );

        const ack =
            await persistPushEvent(
                BRANCH,

                createEvent()
            );

        expect(ack.status)
            .toBe("RETRYABLE_ERROR");

        expect(
            repo.createPushBusinessRecordRepo
        ).not.toHaveBeenCalled();
    });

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

    it("does not update a mismatched entity version", async () => {

        repo.findPushBusinessRecordRepo
            .mockResolvedValue({
                ...createRecord(createEvent()),

                version: 3,
            });

        const ack =
            await persistPushEvent(
                BRANCH,

                createUpdateEvent()
            );

        expect(ack.status)
            .toBe("RETRYABLE_ERROR");

        expect(
            repo.updatePushBusinessRecordRepo
        ).not.toHaveBeenCalled();
    });

    it("does not create duplicate reference numbers", async () => {

        repo.findPushBusinessRecordByReferenceRepo
            .mockResolvedValue({
                ...createRecord(createEvent()),

                id:
                    "e12c7d3e-8231-4b39-8dc4-2ea32794e381",
            });

        const ack =
            await persistPushEvent(
                BRANCH,

                createEvent()
            );

        expect(ack.status)
            .toBe("RETRYABLE_ERROR");

        expect(
            repo.createPushBusinessRecordRepo
        ).not.toHaveBeenCalled();
    });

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
});