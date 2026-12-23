import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import type {
    BusinessRecord,
    Prisma,
} from "../../../../../generated/prisma/client";

import {
    SYNC_PUSH_SCHEMA_VERSION,
} from "@repo/shared";

import type {
    CreatePushBusinessRecordEvent,
    UpdatePushBusinessRecordEvent,
    DeletePushBusinessRecordEvent,
     CreatePushConflictInput,
} from "../push-repository.types";

import {
    findPushInboxEventRepo,
    findPushBusinessRecordRepo,
    findPushBusinessRecordIdentityRepo,
    findPushBusinessRecordByReferenceRepo,
    findPushConflictRepo,
    createPushBusinessRecordRepo,
    updatePushBusinessRecordRepo,
    deletePushBusinessRecordRepo,
    createPushInboxEventRepo,
    createPushChangeLogRepo,
    createPushConflictRepo,
} from "../push.repository";

/* ==========================================
   TEST CONSTANTS
========================================== */

const BRANCH_ID =
    "edaa44df-ab43-4d85-8c4a-8ea1ef048e82";

const ENTITY_ID =
    "d12c7d3e-8231-4b39-8dc4-2ea32794e381";

const EVENT_ID =
    "b32c8a23-419d-4bc2-9191-31d248938702";

const CREATED_AT =
    "2026-12-14T02:00:00.000Z";

const UPDATED_AT =
    "2026-12-14T03:00:00.000Z";

const DELETED_AT =
    "2026-12-14T04:00:00.000Z";

const PAYLOAD_HASH =
    "a".repeat(64);

const CONFLICT_ID =
    "3d75b14c-f2a9-4c61-9a70-8f214fe632c1";

const OTHER_ENTITY_ID =
    "91bd6c2e-6e04-4f82-a745-7d8a12ce5379";

const OTHER_BRANCH_ID =
    "8c6f1d52-31b7-4a09-98ef-c1b2d3e4f567";

/* ==========================================
   PRISMA TRANSACTION MOCK
========================================== */
function createTransactionMock() {

    const businessRecord = {

        findFirst: vi.fn(),

        findUnique: vi.fn(),

        create: vi.fn(),

        updateMany: vi.fn(),
    };

    const syncInbox = {

        findUnique: vi.fn(),

        create: vi.fn(),
    };

    const syncConflict = {

        findUnique: vi.fn(),

        create: vi.fn(),
    };

    const syncChangeLog = {

        create: vi.fn(),
    };

    const syncVersionCounter = {

        update: vi.fn(),
    };

    const tx = {

        businessRecord,

        syncInbox,

        syncConflict,

        syncChangeLog,

        syncVersionCounter,

    } as unknown as Prisma.TransactionClient;

    return {

        tx,

        businessRecord,

        syncInbox,

        syncConflict,

        syncChangeLog,

        syncVersionCounter,
    };
}

/* ==========================================
   CREATE EVENT FIXTURE
========================================== */

function createEvent():
    CreatePushBusinessRecordEvent {

    return {
        eventId: EVENT_ID,

        branchId: BRANCH_ID,

        entityType: "BUSINESS_RECORD",

        entityId: ENTITY_ID,

        operation: "CREATE",

        schemaVersion:
            SYNC_PUSH_SCHEMA_VERSION,

        baseVersion: null,

        payload: {
            id: ENTITY_ID,

            branchId: BRANCH_ID,

            referenceNumber:
                "TEST-PUSH-001",

            description:
                "Central push repository test",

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
   UPDATE EVENT FIXTURE
========================================== */

function createUpdateEvent():
    UpdatePushBusinessRecordEvent {

    const event = createEvent();

    return {
        ...event,

        operation: "UPDATE",

        baseVersion: 1,

        payload: {
            ...event.payload,

            description:
                "Updated business record",

            amount: "2000.00",

            version: 2,

            updatedAt: UPDATED_AT,
        },

        createdAt: UPDATED_AT,
    };
}

/* ==========================================
   DELETE EVENT FIXTURE
========================================== */

function createDeleteEvent():
    DeletePushBusinessRecordEvent {

    const event = createUpdateEvent();

    return {
        ...event,

        operation: "DELETE",

        baseVersion: 2,

        payload: {
            ...event.payload,

            version: 3,

            isDeleted: true,

            deletedAt: DELETED_AT,

            updatedAt: DELETED_AT,
        },

        createdAt: DELETED_AT,
    };
}
/* ==========================================
   CENTRAL RECORD FIXTURE
========================================== */

function createCentralRecord(

    overrides: Partial<BusinessRecord> = {}

): BusinessRecord {

    return {

        id: ENTITY_ID,

        branchId: BRANCH_ID,

        referenceNumber:
            "TEST-PUSH-001",

        description:
            "Committed Central business record",

        amount: {

            toFixed: () => "3500.00",

        } as unknown as BusinessRecord["amount"],

        version: 4,

        isDeleted: false,

        deletedAt: null,

        createdAt:
            new Date(CREATED_AT),

        updatedAt:
            new Date(UPDATED_AT),

        ...overrides,
    };
}

/* ==========================================
   CONFLICT INPUT FIXTURE
========================================== */

function createConflictInput():

    CreatePushConflictInput {

    const event =
        createUpdateEvent();

    const centralRecord =
        createCentralRecord();

    return {

        event,

        payloadHash: PAYLOAD_HASH,

        centralRecord,

        decision: {

            status: "CONFLICT",

            code: "VERSION_CONFLICT",

            message:
                "Incoming event is based on an outdated business record version",

            centralVersion:
                centralRecord.version,

            conflictingRecordId:
                centralRecord.id,
        },
    };
}

/* ==========================================
   CENTRAL PUSH REPOSITORY TESTS
========================================== */

describe("Central push repository", () => {

    let mocks:
        ReturnType<typeof createTransactionMock>;

    beforeEach(() => {
        mocks = createTransactionMock();
    });

    /* ==========================================
       INBOX LOOKUP
    ========================================== */

    it("finds an inbox event by event ID", async () => {

        const inbox = {
            id: EVENT_ID,

            branchId: BRANCH_ID,
        };

        mocks.syncInbox.findUnique
            .mockResolvedValue(inbox);

        const result =
            await findPushInboxEventRepo(
                mocks.tx,

                EVENT_ID
            );

        expect(
            mocks.syncInbox.findUnique
        ).toHaveBeenCalledWith({
            where: {
                id: EVENT_ID,
            },
        });

        expect(result).toEqual(inbox);
    });

    it("returns null when the inbox event does not exist", async () => {

        mocks.syncInbox.findUnique
            .mockResolvedValue(null);

        await expect(
            findPushInboxEventRepo(
                mocks.tx,

                EVENT_ID
            )
        ).resolves.toBeNull();
    });

    /* ==========================================
       BUSINESS RECORD LOOKUP
    ========================================== */

    it("looks up records using branch ownership", async () => {

        mocks.businessRecord.findFirst
            .mockResolvedValue(null);

        await findPushBusinessRecordRepo(
            mocks.tx,
            {
                branchId: BRANCH_ID,

                entityId: ENTITY_ID,
            }
        );

        expect(
            mocks.businessRecord.findFirst
        ).toHaveBeenCalledWith({
            where: {
                id: ENTITY_ID,

                branchId: BRANCH_ID,
            },
        });
    });

    it("returns only identity fields for global record lookup", async () => {

        mocks.businessRecord.findUnique
            .mockResolvedValue({
                id: ENTITY_ID,

                branchId: BRANCH_ID,
            });

        await findPushBusinessRecordIdentityRepo(
            mocks.tx,

            ENTITY_ID
        );

        expect(
            mocks.businessRecord.findUnique
        ).toHaveBeenCalledWith({
            where: {
                id: ENTITY_ID,
            },

            select: {
                id: true,

                branchId: true,
            },
        });
    });

    it("finds a record using branch and reference number", async () => {

        mocks.businessRecord.findUnique
            .mockResolvedValue(null);

        await findPushBusinessRecordByReferenceRepo(
            mocks.tx,
            {
                branchId: BRANCH_ID,

                referenceNumber:
                    "TEST-PUSH-001",
            }
        );

        expect(
            mocks.businessRecord.findUnique
        ).toHaveBeenCalledWith({
            where: {
                branchId_referenceNumber: {
                    branchId: BRANCH_ID,

                    referenceNumber:
                        "TEST-PUSH-001",
                },
            },
        });
    });

    /* ==========================================
       CONFLICT LOOKUP
    ========================================== */

    it("finds an existing conflict by event ID", async () => {

        mocks.syncConflict.findUnique
            .mockResolvedValue(null);

        await findPushConflictRepo(
            mocks.tx,

            EVENT_ID
        );

        expect(
            mocks.syncConflict.findUnique
        ).toHaveBeenCalledWith({
            where: {
                eventId: EVENT_ID,
            },
        });
    });
    
    /* ==========================================
   CREATE SYNCHRONIZATION CONFLICT
========================================== */

describe("Conflict persistence", () => {

    /* ==========================================
       1. VERSION CONFLICT
    ========================================== */

    it(
        "persists event identity, classification and record snapshots",
        async () => {

            const input =
                createConflictInput();

            const persistedConflict = {

                id: CONFLICT_ID,

                eventId: EVENT_ID,

                code: "VERSION_CONFLICT",

                status: "PENDING",
            };

            mocks.syncConflict.create
                .mockResolvedValue(
                    persistedConflict
                );

            const result =
                await createPushConflictRepo(

                    mocks.tx,

                    input
                );

            expect(
                mocks.syncConflict.create
            ).toHaveBeenCalledExactlyOnceWith({

                data: {

                    eventId: EVENT_ID,

                    branchId: BRANCH_ID,

                    entityType:
                        "BUSINESS_RECORD",

                    entityId: ENTITY_ID,

                    operation: "UPDATE",

                    payloadHash:
                        PAYLOAD_HASH,

                    code:
                        "VERSION_CONFLICT",

                    localPayload:
                        input.event.payload,

                    centralPayload: {

                        id: ENTITY_ID,

                        branchId: BRANCH_ID,

                        referenceNumber:
                            "TEST-PUSH-001",

                        description:
                            "Committed Central business record",

                        amount: "3500.00",

                        version: 4,

                        isDeleted: false,

                        deletedAt: null,

                        createdAt:
                            CREATED_AT,

                        updatedAt:
                            UPDATED_AT,
                    },

                    localVersion: 2,

                    centralVersion: 4,

                    reason:
                        input.decision.message,

                    status: "PENDING",
                },
            });

            expect(result)
                .toEqual(persistedConflict);
        }
    );

    /* ==========================================
       2. EXISTING ENTITY CONFLICT
    ========================================== */

    it(
        "persists ENTITY_ALREADY_EXISTS for a CREATE event",
        async () => {

            const input =
                createConflictInput();

            input.event =
                createEvent();

            input.decision = {

                ...input.decision,

                code:
                    "ENTITY_ALREADY_EXISTS",

                message:
                    "Business record already exists",
            };

            await createPushConflictRepo(

                mocks.tx,

                input
            );

            expect(
                mocks.syncConflict.create
            ).toHaveBeenCalledWith({

                data: expect.objectContaining({

                    operation: "CREATE",

                    code:
                        "ENTITY_ALREADY_EXISTS",

                    localVersion: 1,

                    centralVersion: 4,

                    status: "PENDING",
                }),
            });
        }
    );

    /* ==========================================
       3. DELETED ENTITY CONFLICT
    ========================================== */

    it(
        "preserves the soft-deleted Central record snapshot",
        async () => {

            const input =
                createConflictInput();

            input.centralRecord =
                createCentralRecord({

                    isDeleted: true,

                    deletedAt:
                        new Date(DELETED_AT),

                    updatedAt:
                        new Date(DELETED_AT),
                });

            input.decision = {

                ...input.decision,

                code: "ENTITY_DELETED",

                message:
                    "Business record has already been deleted",
            };

            await createPushConflictRepo(

                mocks.tx,

                input
            );

            expect(
                mocks.syncConflict.create
            ).toHaveBeenCalledWith({

                data: expect.objectContaining({

                    code: "ENTITY_DELETED",

                    centralPayload:
                        expect.objectContaining({

                            id: ENTITY_ID,

                            isDeleted: true,

                            deletedAt:
                                DELETED_AT,

                            updatedAt:
                                DELETED_AT,

                            version: 4,
                        }),
                }),
            });
        }
    );

    /* ==========================================
       4. REFERENCE CONFLICT
    ========================================== */

    it(
        "stores the reference owner snapshot without replacing the incoming entity ID",
        async () => {

            const input =
                createConflictInput();

            input.event =
                createEvent();

            input.centralRecord =
                createCentralRecord({

                    id: OTHER_ENTITY_ID,

                    version: 5,
                });

            input.decision = {

                status: "CONFLICT",

                code: "REFERENCE_CONFLICT",

                message:
                    "Reference number belongs to another business record",

                centralVersion: 5,

                conflictingRecordId:
                    OTHER_ENTITY_ID,
            };

            await createPushConflictRepo(

                mocks.tx,

                input
            );

            expect(
                mocks.syncConflict.create
            ).toHaveBeenCalledWith({

                data: expect.objectContaining({

                    entityId: ENTITY_ID,

                    code: "REFERENCE_CONFLICT",

                    localVersion: 1,

                    centralVersion: 5,

                    localPayload:
                        expect.objectContaining({

                            id: ENTITY_ID,
                        }),

                    centralPayload:
                        expect.objectContaining({

                            id: OTHER_ENTITY_ID,

                            version: 5,

                            referenceNumber:
                                "TEST-PUSH-001",
                        }),
                }),
            });
        }
    );

    /* ==========================================
       5. CROSS-BRANCH PROTECTION
    ========================================== */

    it(
        "rejects a Central snapshot belonging to another branch",
        async () => {

            const input =
                createConflictInput();

            input.centralRecord = {

                ...input.centralRecord,

                branchId:
                    OTHER_BRANCH_ID,
            };

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Conflict record does not belong to the event branch"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       6. CLASSIFICATION IDENTITY PROTECTION
    ========================================== */

    it(
        "rejects a record that does not match the classified conflict identity",
        async () => {

            const input =
                createConflictInput();

            input.decision = {

                ...input.decision,

                conflictingRecordId:
                    OTHER_ENTITY_ID,
            };

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Conflict record does not match the classification decision"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       7. CLASSIFICATION VERSION PROTECTION
    ========================================== */

    it(
        "rejects a Central snapshot with an unexpected version",
        async () => {

            const input =
                createConflictInput();

            input.decision = {

                ...input.decision,

                centralVersion: 3,
            };

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Conflict record version does not match the classification decision"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       8. ENTITY TARGET PROTECTION
    ========================================== */

    it(
        "rejects an unrelated entity for a non-reference conflict",
        async () => {

            const input =
                createConflictInput();

            input.centralRecord = {

                ...input.centralRecord,

                id: OTHER_ENTITY_ID,
            };

            input.decision = {

                ...input.decision,

                conflictingRecordId:
                    OTHER_ENTITY_ID,
            };

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Conflict record does not match the event entity"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       9. REFERENCE TARGET PROTECTION
    ========================================== */

    it(
        "rejects a reference conflict against the same entity",
        async () => {

            const input =
                createConflictInput();

            input.decision = {

                ...input.decision,

                code: "REFERENCE_CONFLICT",
            };

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Reference conflict must belong to another business record"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       10. REFERENCE NUMBER PROTECTION
    ========================================== */

    it(
        "rejects a reference snapshot with a different reference number",
        async () => {

            const input =
                createConflictInput();

            input.centralRecord = {

                ...input.centralRecord,

                id: OTHER_ENTITY_ID,

                referenceNumber:
                    "UNRELATED-REFERENCE",
            };

            input.decision = {

                ...input.decision,

                code: "REFERENCE_CONFLICT",

                conflictingRecordId:
                    OTHER_ENTITY_ID,
            };

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Conflict record reference does not match the incoming reference"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       11. EVENT HASH PROTECTION
    ========================================== */

    it(
        "rejects an invalid synchronization event hash",
        async () => {

            const input =
                createConflictInput();

            input.payloadHash =
                "invalid-hash";

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toThrow(

                "Invalid synchronization event payload hash"
            );

            expect(
                mocks.syncConflict.create
            ).not.toHaveBeenCalled();
        }
    );

    /* ==========================================
       12. TRANSACTION ISOLATION AND ERRORS
    ========================================== */

    it(
        "propagates database errors without mutating other synchronization tables",
        async () => {

            const input =
                createConflictInput();

            const error =
                new Error(
                    "Conflict persistence failed"
                );

            mocks.syncConflict.create
                .mockRejectedValue(error);

            await expect(

                createPushConflictRepo(

                    mocks.tx,

                    input
                )

            ).rejects.toBe(error);

            expect(
                mocks.syncConflict.create
            ).toHaveBeenCalledTimes(1);

            expect(
                mocks.businessRecord.create
            ).not.toHaveBeenCalled();

            expect(
                mocks.businessRecord.updateMany
            ).not.toHaveBeenCalled();

            expect(
                mocks.syncInbox.create
            ).not.toHaveBeenCalled();

            expect(
                mocks.syncChangeLog.create
            ).not.toHaveBeenCalled();

            expect(
                mocks.syncVersionCounter.update
            ).not.toHaveBeenCalled();
        }
    );
});

    /* ==========================================
       CREATE BUSINESS RECORD
    ========================================== */

    it("preserves the branch-generated UUID and timestamps", async () => {

        const event = createEvent();

        mocks.businessRecord.create
            .mockResolvedValue(event.payload);

        await createPushBusinessRecordRepo(
            mocks.tx,

            event
        );

        expect(
            mocks.businessRecord.create
        ).toHaveBeenCalledWith({
            data: {
                id: ENTITY_ID,

                branchId: BRANCH_ID,

                referenceNumber:
                    event.payload.referenceNumber,

                description:
                    event.payload.description,

                amount: "1500.00",

                version: 1,

                isDeleted: false,

                deletedAt: null,

                createdAt:
                    new Date(CREATED_AT),

                updatedAt:
                    new Date(CREATED_AT),
            },
        });
    });

    /* ==========================================
       UPDATE BUSINESS RECORD
    ========================================== */

    it("updates using branch ownership and optimistic concurrency", async () => {

        const event = createUpdateEvent();

        mocks.businessRecord.updateMany
            .mockResolvedValue({
                count: 1,
            });

        mocks.businessRecord.findFirst
            .mockResolvedValue(event.payload);

        const result =
            await updatePushBusinessRecordRepo(
                mocks.tx,

                event
            );

        expect(
            mocks.businessRecord.updateMany
        ).toHaveBeenCalledWith({
            where: {
                id: ENTITY_ID,

                branchId: BRANCH_ID,

                version: 1,

                isDeleted: false,
            },

            data: {
                referenceNumber:
                    event.payload.referenceNumber,

                description:
                    "Updated business record",

                amount: "2000.00",

                version: 2,

                updatedAt:
                    new Date(UPDATED_AT),
            },
        });

        expect(result)
            .toEqual(event.payload);
    });

    it("returns null when an update does not match the expected version or record", async () => {

        mocks.businessRecord.updateMany
            .mockResolvedValue({
                count: 0,
            });

        const result =
            await updatePushBusinessRecordRepo(
                mocks.tx,

                createUpdateEvent()
            );

        expect(result).toBeNull();

        expect(
            mocks.businessRecord.findFirst
        ).not.toHaveBeenCalled();
    });

    /* ==========================================
       DELETE BUSINESS RECORD
    ========================================== */

    it("soft deletes while preserving the incoming version and timestamps", async () => {

        const event = createDeleteEvent();

        mocks.businessRecord.updateMany
            .mockResolvedValue({
                count: 1,
            });

        mocks.businessRecord.findFirst
            .mockResolvedValue(event.payload);

        const result =
            await deletePushBusinessRecordRepo(
                mocks.tx,

                event
            );

        expect(
            mocks.businessRecord.updateMany
        ).toHaveBeenCalledWith({
            where: {
                id: ENTITY_ID,

                branchId: BRANCH_ID,

                version: 2,

                isDeleted: false,
            },

            data: {
                isDeleted: true,

                deletedAt:
                    new Date(DELETED_AT),

                version: 3,

                updatedAt:
                    new Date(DELETED_AT),
            },
        });

        expect(result)
            .toEqual(event.payload);
    });

    it("returns null when the delete condition does not match", async () => {

        mocks.businessRecord.updateMany
            .mockResolvedValue({
                count: 0,
            });

        const result =
            await deletePushBusinessRecordRepo(
                mocks.tx,

                createDeleteEvent()
            );

        expect(result).toBeNull();

        expect(
            mocks.businessRecord.findFirst
        ).not.toHaveBeenCalled();
    });

    it("rejects a DELETE event without deletedAt", async () => {

        const event = createDeleteEvent();

        await expect(
            deletePushBusinessRecordRepo(
                mocks.tx,
                {
                    ...event,

                    payload: {
                        ...event.payload,

                        deletedAt: null,
                    },
                }
            )
        ).rejects.toThrow(
            "DELETE synchronization event requires deletedAt"
        );

        expect(
            mocks.businessRecord.updateMany
        ).not.toHaveBeenCalled();
    });

    /* ==========================================
       CREATE INBOX EVENT
    ========================================== */

    it("stores the original event ID and payload hash", async () => {

        const event = createEvent();

        mocks.syncInbox.create
            .mockResolvedValue({
                id: EVENT_ID,

                payloadHash: PAYLOAD_HASH,
            });

        await createPushInboxEventRepo(
            mocks.tx,
            {
                event,

                payloadHash: PAYLOAD_HASH,
            }
        );

        expect(
            mocks.syncInbox.create
        ).toHaveBeenCalledWith({
            data: {
                id: EVENT_ID,

                branchId: BRANCH_ID,

                entityType:
                    "BUSINESS_RECORD",

                entityId: ENTITY_ID,

                operation: "CREATE",

                payloadHash: PAYLOAD_HASH,
            },
        });
    });

    /* ==========================================
       DATABASE ERROR PROPAGATION
    ========================================== */

    it("propagates database errors to the transaction caller", async () => {

        const error = new Error(
            "Database unavailable"
        );

        mocks.businessRecord.create
            .mockRejectedValue(error);

        await expect(
            createPushBusinessRecordRepo(
                mocks.tx,

                createEvent()
            )
        ).rejects.toThrow(
            "Database unavailable"
        );
    });

    it("preserves the original event ID and persisted entity version in the change log", async () => {

    const event = createEvent();

    const record = {
        ...event.payload,

        amount: {
            toFixed: () => "1500.00",
        },

        createdAt:
            new Date(CREATED_AT),

        updatedAt:
            new Date(CREATED_AT),

        deletedAt: null,
    } as unknown as BusinessRecord;

    const syncVersionCounter = {
        update: vi.fn().mockResolvedValue({
            lastVersion: 100n,
        }),
    };

    const syncChangeLog = {
        create: vi.fn().mockResolvedValue({
            version: 100n,

            eventId: EVENT_ID,

            entityVersion: 1,
        }),
    };

    const tx = {
        syncVersionCounter,

        syncChangeLog,
    } as unknown as Prisma.TransactionClient;

    await createPushChangeLogRepo(
        tx,

        event,

        record
    );

    expect(
        syncVersionCounter.update
    ).toHaveBeenCalledWith({
        where: {
            id: 1,
        },

        data: {
            lastVersion: {
                increment: 1n,
            },
        },

        select: {
            lastVersion: true,
        },
    });

    expect(
        syncChangeLog.create
    ).toHaveBeenCalledWith(
        expect.objectContaining({
            data: {
                version: 100n,

                eventId: EVENT_ID,

                branchId: BRANCH_ID,

                entityType:
                    "BUSINESS_RECORD",

                entityId: ENTITY_ID,

                operation: "CREATE",

                payload: event.payload,

                schemaVersion: 1,

                entityVersion: 1,
            },
        })
    );
});
});