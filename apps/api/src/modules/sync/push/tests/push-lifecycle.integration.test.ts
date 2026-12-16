import {
    afterAll,
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";

import {
    syncPushEventSchema,
    type SyncPushEvent,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    prisma,
} from "@/lib/database/prisma";

import {
    processPushEvent,
} from "../push-event.processor";

import {
    hashPushEvent,
} from "../push-event.hash";

import {
    cleanupIntegrationBranch,
    createIntegrationBranch,
    createIntegrationPushEvent,
    getIntegrationGlobalVersion,
} from "./fixtures/push-integration.fixture";

import {
    createIntegrationUpdateEvent,
    createIntegrationDeleteEvent,
} from "./fixtures/push-lifecycle.fixture";

/* ==========================================
   CAPTURE BRANCH DATABASE STATE
========================================== */

async function captureBranchState(
    branchId: string
) {

    const [
        businessRecords,
        inboxRecords,
        changeLogs,
        conflicts,
        globalVersion,
    ] = await Promise.all([

        prisma.businessRecord.findMany({
            where: {
                branchId,
            },

            orderBy: {
                id: "asc",
            },
        }),

        prisma.syncInbox.findMany({
            where: {
                branchId,
            },

            orderBy: {
                id: "asc",
            },
        }),

        prisma.syncChangeLog.findMany({
            where: {
                branchId,
            },

            orderBy: {
                version: "asc",
            },
        }),

        prisma.syncConflict.findMany({
            where: {
                branchId,
            },

            orderBy: {
                eventId: "asc",
            },
        }),

        getIntegrationGlobalVersion(),
    ]);

    return {
        businessRecords,

        inboxRecords,

        changeLogs,

        conflicts,

        globalVersion,
    };
}

/* ==========================================
   APPLY EVENT SUCCESSFULLY
========================================== */

async function applyEvent(
    branch: AuthenticatedBranch,
    event: SyncPushEvent
): Promise<void> {

    const versionBefore =
        await getIntegrationGlobalVersion();

    const acknowledgment =
        await processPushEvent(
            branch,

            structuredClone(event)
        );

    expect(acknowledgment).toMatchObject({

        eventId: event.eventId,

        entityId: event.entityId,

        status: "APPLIED",

        appliedVersion:
            event.payload.version,
    });

    const versionAfter =
        await getIntegrationGlobalVersion();

    expect(versionAfter).toBe(
        versionBefore + 1n
    );
}

/* ==========================================
   VERIFY CURRENT BUSINESS RECORD
========================================== */

async function expectCurrentBusinessRecord(
    branch: AuthenticatedBranch,
    event: SyncPushEvent
): Promise<void> {

    const records =
        await prisma.businessRecord.findMany({
            where: {
                branchId: branch.id,
            },
        });

    expect(records).toHaveLength(1);

    const record = records[0]!;

    expect(record).toMatchObject({

        id: event.entityId,

        branchId: branch.id,

        referenceNumber:
            event.payload.referenceNumber,

        description:
            event.payload.description,

        version:
            event.payload.version,

        isDeleted:
            event.payload.isDeleted,
    });

    expect(record.amount.toFixed(2)).toBe(
        event.payload.amount
    );

    expect(record.createdAt.toISOString()).toBe(
        event.payload.createdAt
    );

    expect(record.updatedAt.toISOString()).toBe(
        event.payload.updatedAt
    );

    expect(
        record.deletedAt?.toISOString() ?? null
    ).toBe(
        event.payload.deletedAt
    );
}

/* ==========================================
   VERIFY COMPLETE EVENT HISTORY
========================================== */

async function expectEventHistory(
    branch: AuthenticatedBranch,

    events: readonly SyncPushEvent[],

    initialVersion: bigint
): Promise<void> {

    if (events.length === 0) {

        throw new Error(
            "At least one applied event is required"
        );
    }

    const state =
        await captureBranchState(
            branch.id
        );

    /* ==========================================
       VERIFY EXACT DATABASE COUNTS
    ========================================== */

    expect(
        state.businessRecords
    ).toHaveLength(1);

    expect(
        state.inboxRecords
    ).toHaveLength(events.length);

    expect(
        state.changeLogs
    ).toHaveLength(events.length);

    expect(
        state.conflicts
    ).toHaveLength(0);

    /* ==========================================
       VERIFY EVERY APPLIED EVENT
    ========================================== */

    for (
        const [index, event]
        of events.entries()
    ) {

        const inbox =
            state.inboxRecords.find(
                (record) =>
                    record.id === event.eventId
            );

        expect(inbox).toMatchObject({

            id: event.eventId,

            branchId: branch.id,

            entityType: event.entityType,

            entityId: event.entityId,

            operation: event.operation,

            payloadHash:
                hashPushEvent(event),
        });

        const changeLog =
            state.changeLogs[index];

        expect(changeLog).toMatchObject({

            eventId: event.eventId,

            branchId: branch.id,

            entityType: event.entityType,

            entityId: event.entityId,

            operation: event.operation,

            schemaVersion:
                event.schemaVersion,

            entityVersion:
                event.payload.version,

            version:
                initialVersion + BigInt(index + 1),

            payload: event.payload,
        });
    }

    /* ==========================================
       VERIFY CURRENT BUSINESS RECORD
    ========================================== */

    const latestEvent =
        events[events.length - 1]!;

    await expectCurrentBusinessRecord(
        branch,

        latestEvent
    );

    /* ==========================================
       VERIFY GLOBAL VERSION
    ========================================== */

    expect(
        state.globalVersion
    ).toBe(

        initialVersion +
        BigInt(events.length)
    );
}

/* ==========================================
   VERIFY DUPLICATE EVENT DOES NOT MUTATE
========================================== */

async function expectDuplicateWithoutMutation(
    branch: AuthenticatedBranch,
    event: SyncPushEvent
): Promise<void> {

    /* ==========================================
       CAPTURE COMPLETE STATE BEFORE REPLAY
    ========================================== */

    const stateBefore =
        await captureBranchState(
            branch.id
        );

    /* ==========================================
       REPLAY THE EXACT SAME EVENT
    ========================================== */

    const acknowledgment =
        await processPushEvent(
            branch,

            structuredClone(event)
        );

    expect(acknowledgment).toMatchObject({

        eventId: event.eventId,

        entityId: event.entityId,

        status: "DUPLICATE",
    });

    /* ==========================================
       CAPTURE COMPLETE STATE AFTER REPLAY
    ========================================== */

    const stateAfter =
        await captureBranchState(
            branch.id
        );

    /* ==========================================
       VERIFY NOTHING WAS MODIFIED
    ========================================== */

    expect(stateAfter).toEqual(
        stateBefore
    );
}

/* ==========================================
   CENTRAL PUSH LIFECYCLE INTEGRATION TESTS
========================================== */

describe("Central push lifecycle idempotency", () => {

    let branch:
        AuthenticatedBranch | undefined;

    let secondaryBranch:
        AuthenticatedBranch | undefined;

    /* ==========================================
       SETUP
    ========================================== */

    beforeEach(async () => {

        branch =
            await createIntegrationBranch();
    });

    /* ==========================================
       CLEANUP
    ========================================== */

    afterEach(async () => {

        try {

            if (secondaryBranch) {

                await cleanupIntegrationBranch(
                    secondaryBranch.id
                );

                secondaryBranch = undefined;
            }

        } finally {

            if (branch) {

                await cleanupIntegrationBranch(
                    branch.id
                );

                branch = undefined;
            }
        }
    });

    afterAll(async () => {

        await prisma.$disconnect();
    });

    /* ==========================================
       TEST 1:
       DUPLICATE CREATE
    ========================================== */

    it(
        "does not mutate the database when a CREATE event is replayed",
        async () => {

            if (!branch) {

                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               APPLY CREATE
            ========================================== */

            await applyEvent(
                currentBranch,

                createEvent
            );

            /* ==========================================
               VERIFY INITIAL PERSISTENCE
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [createEvent],

                initialVersion
            );

            /* ==========================================
               REPLAY CREATE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                createEvent
            );

            /* ==========================================
               VERIFY FINAL STATE
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [createEvent],

                initialVersion
            );
        }
    );

    /* ==========================================
       TEST 2:
       DUPLICATE UPDATE
    ========================================== */

    it(
        "does not increment the entity or global version when an UPDATE event is replayed",
        async () => {

            if (!branch) {

                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const updateEvent =
                createIntegrationUpdateEvent(
                    createEvent
                );

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               APPLY CREATE AND UPDATE
            ========================================== */

            await applyEvent(
                currentBranch,

                createEvent
            );

            await applyEvent(
                currentBranch,

                updateEvent
            );

            /* ==========================================
               VERIFY UPDATE PERSISTENCE
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    updateEvent,
                ],

                initialVersion
            );

            /* ==========================================
               REPLAY UPDATE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                updateEvent
            );

            /* ==========================================
               VERIFY VERSION REMAINS TWO
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    updateEvent,
                ],

                initialVersion
            );
        }
    );

    /* ==========================================
       TEST 3:
       DUPLICATE DELETE
    ========================================== */

    it(
        "does not modify a soft-deleted record when a DELETE event is replayed",
        async () => {

            if (!branch) {

                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const deleteEvent =
                createIntegrationDeleteEvent(
                    createEvent
                );

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               APPLY CREATE AND DELETE
            ========================================== */

            await applyEvent(
                currentBranch,

                createEvent
            );

            await applyEvent(
                currentBranch,

                deleteEvent
            );

            /* ==========================================
               VERIFY SOFT DELETE
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    deleteEvent,
                ],

                initialVersion
            );

            /* ==========================================
               REPLAY DELETE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                deleteEvent
            );

            /* ==========================================
               VERIFY RECORD REMAINS DELETED
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    deleteEvent,
                ],

                initialVersion
            );
        }
    );

    /* ==========================================
       TEST 4:
       HISTORICAL CREATE AFTER UPDATE
    ========================================== */

    it(
        "returns DUPLICATE for an older CREATE event after the business record has been updated",
        async () => {

            if (!branch) {

                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const updateEvent =
                createIntegrationUpdateEvent(
                    createEvent
                );

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               APPLY CREATE AND UPDATE
            ========================================== */

            await applyEvent(
                currentBranch,

                createEvent
            );

            await applyEvent(
                currentBranch,

                updateEvent
            );

            /* ==========================================
               VERIFY CURRENT VERSION TWO
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    updateEvent,
                ],

                initialVersion
            );

            /* ==========================================
               REPLAY HISTORICAL CREATE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                createEvent
            );

            /* ==========================================
               VERIFY UPDATED VALUES WERE PRESERVED
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    updateEvent,
                ],

                initialVersion
            );
        }
    );

    /* ==========================================
       TEST 5:
       COMPLETE LIFECYCLE AND HISTORICAL REPLAY
    ========================================== */

    it(
        "preserves the complete CREATE UPDATE DELETE history and prevents record resurrection during replay",
        async () => {

            if (!branch) {

                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const updateEvent =
                createIntegrationUpdateEvent(
                    createEvent
                );

            const deleteEvent =
                createIntegrationDeleteEvent(
                    updateEvent
                );

            const events = [

                createEvent,

                updateEvent,

                deleteEvent,
            ];

            /* ==========================================
               VERIFY EVENT IDENTITIES
            ========================================== */

            expect(
                new Set(
                    events.map(
                        (event) => event.eventId
                    )
                ).size
            ).toBe(3);

            expect(
                new Set(
                    events.map(
                        (event) => event.entityId
                    )
                ).size
            ).toBe(1);

            expect(
                new Set(
                    events.map(
                        (event) => event.branchId
                    )
                ).size
            ).toBe(1);

            expect(
                events.map(
                    (event) =>
                        event.payload.version
                )
            ).toEqual([1, 2, 3]);

            expect(
                events.map(
                    (event) =>
                        event.baseVersion
                )
            ).toEqual([null, 1, 2]);

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               APPLY COMPLETE LIFECYCLE
            ========================================== */

            await applyEvent(
                currentBranch,

                createEvent
            );

            await expectEventHistory(
                currentBranch,

                [createEvent],

                initialVersion
            );

            await applyEvent(
                currentBranch,

                updateEvent
            );

            await expectEventHistory(
                currentBranch,

                [
                    createEvent,

                    updateEvent,
                ],

                initialVersion
            );

            await applyEvent(
                currentBranch,

                deleteEvent
            );

            await expectEventHistory(
                currentBranch,

                events,

                initialVersion
            );

            /* ==========================================
               CAPTURE FINAL DELETED STATE
            ========================================== */

            const stateBeforeReplay =
                await captureBranchState(
                    currentBranch.id
                );

            /* ==========================================
               REPLAY HISTORICAL CREATE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                createEvent
            );

            /* ==========================================
               REPLAY HISTORICAL UPDATE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                updateEvent
            );

            /* ==========================================
               REPLAY DELETE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                deleteEvent
            );

            /* ==========================================
               REPLAY ALL EVENTS CONCURRENTLY
            ========================================== */

            const results =
                await Promise.allSettled(

                    events.map(
                        (event) =>
                            processPushEvent(
                                currentBranch,

                                structuredClone(event)
                            )
                    )
                );

            const acknowledgments =
                results.map((result) => {

                    if (
                        result.status === "rejected"
                    ) {

                        throw result.reason;
                    }

                    return result.value;
                });

            expect(
                acknowledgments
            ).toHaveLength(3);

            for (
                const [index, acknowledgment]
                of acknowledgments.entries()
            ) {

                expect(
                    acknowledgment
                ).toMatchObject({

                    eventId:
                        events[index]!.eventId,

                    status: "DUPLICATE",
                });
            }

            /* ==========================================
               VERIFY NO RECORD RESURRECTION
            ========================================== */

            const stateAfterReplay =
                await captureBranchState(
                    currentBranch.id
                );

            expect(
                stateAfterReplay
            ).toEqual(
                stateBeforeReplay
            );

            /* ==========================================
               VERIFY COMPLETE FINAL HISTORY
            ========================================== */

            await expectEventHistory(
                currentBranch,

                events,

                initialVersion
            );

            const finalRecord =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: createEvent.entityId,
                    },
                });

            expect(finalRecord).toMatchObject({

                version: 3,

                isDeleted: true,
            });

            expect(
                finalRecord.deletedAt?.toISOString()
            ).toBe(
                deleteEvent.payload.deletedAt
            );
        }
    );

    /* ==========================================
       TEST 6:
       CROSS-BRANCH EVENT ID COLLISION
    ========================================== */

    it(
        "rejects an event ID already committed by another branch without modifying either branch",
        async () => {

            if (!branch) {

                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            secondaryBranch =
                await createIntegrationBranch();

            const otherBranch =
                secondaryBranch;

            /* ==========================================
               CREATE ORIGINAL BRANCH EVENT
            ========================================== */

            const originalEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            /* ==========================================
               CREATE VALID SECONDARY BRANCH EVENT
            ========================================== */

            const secondaryEvent =
                createIntegrationPushEvent(
                    otherBranch
                );

            /* ==========================================
               REUSE ORIGINAL EVENT ID
            ========================================== */

            const conflictingEvent =
                syncPushEventSchema.parse({

                    ...secondaryEvent,

                    eventId:
                        originalEvent.eventId,
                });

            /* ==========================================
               VERIFY COLLISION CONDITIONS
            ========================================== */

            expect(
                conflictingEvent.eventId
            ).toBe(
                originalEvent.eventId
            );

            expect(
                conflictingEvent.branchId
            ).not.toBe(
                originalEvent.branchId
            );

            expect(
                conflictingEvent.entityId
            ).not.toBe(
                originalEvent.entityId
            );

            expect(
                hashPushEvent(conflictingEvent)
            ).not.toBe(
                hashPushEvent(originalEvent)
            );

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               APPLY ORIGINAL EVENT
            ========================================== */

            await applyEvent(
                currentBranch,

                originalEvent
            );

            await expectEventHistory(
                currentBranch,

                [originalEvent],

                initialVersion
            );

            /* ==========================================
               CAPTURE BOTH BRANCHES
            ========================================== */

            const originalStateBefore =
                await captureBranchState(
                    currentBranch.id
                );

            const secondaryStateBefore =
                await captureBranchState(
                    otherBranch.id
                );

            expect(
                secondaryStateBefore.businessRecords
            ).toHaveLength(0);

            expect(
                secondaryStateBefore.inboxRecords
            ).toHaveLength(0);

            expect(
                secondaryStateBefore.changeLogs
            ).toHaveLength(0);

            expect(
                secondaryStateBefore.conflicts
            ).toHaveLength(0);

            /* ==========================================
               SUBMIT COLLIDING EVENT
            ========================================== */

            const acknowledgment =
                await processPushEvent(
                    otherBranch,

                    structuredClone(conflictingEvent)
                );

            expect(
                acknowledgment
            ).toMatchObject({

                eventId:
                    originalEvent.eventId,

                entityId:
                    conflictingEvent.entityId,

                status: "REJECTED",

                code: "EVENT_ID_CONFLICT",
            });

            /* ==========================================
               VERIFY ORIGINAL BRANCH UNCHANGED
            ========================================== */

            const originalStateAfter =
                await captureBranchState(
                    currentBranch.id
                );

            expect(
                originalStateAfter
            ).toEqual(
                originalStateBefore
            );

            /* ==========================================
               VERIFY SECONDARY BRANCH UNCHANGED
            ========================================== */

            const secondaryStateAfter =
                await captureBranchState(
                    otherBranch.id
                );

            expect(
                secondaryStateAfter
            ).toEqual(
                secondaryStateBefore
            );

            /* ==========================================
               VERIFY ORIGINAL EVENT STILL REPLAYABLE
            ========================================== */

            await expectDuplicateWithoutMutation(
                currentBranch,

                originalEvent
            );

            /* ==========================================
               VERIFY ORIGINAL EVENT HISTORY
            ========================================== */

            await expectEventHistory(
                currentBranch,

                [originalEvent],

                initialVersion
            );

            /* ==========================================
               VERIFY COLLIDING RECORD DOES NOT EXIST
            ========================================== */

            const conflictingRecord =
                await prisma.businessRecord.findUnique({
                    where: {
                        id: conflictingEvent.entityId,
                    },
                });

            expect(
                conflictingRecord
            ).toBeNull();
        }
    );
});