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
    persistPushEvent,
} from "../push-persistence.service";

import {
    hashPushEvent,
} from "../push-event.hash";

import {
    cleanupIntegrationBranch,
    createIntegrationBranch,
    createIntegrationPushEvent,
    getIntegrationGlobalVersion,
} from "./fixtures/push-integration.fixture";

/* ==========================================
   CONFLICTING EVENT FIXTURE
========================================== */

function createConflictingEvent(
    event: SyncPushEvent,
    amount: string
): SyncPushEvent {

    return syncPushEventSchema.parse({
        ...structuredClone(event),

        payload: {
            ...event.payload,
            amount,
        },
    });
}

/* ==========================================
   EXECUTE CONCURRENT EVENTS
========================================== */

async function executeConcurrentEvents(
    branch: AuthenticatedBranch,
    events: readonly SyncPushEvent[]
) {

    const results = await Promise.allSettled(
        events.map((event) =>
            persistPushEvent(
                branch,
                structuredClone(event)
            )
        )
    );

    return results.map((result) => {

        if (result.status === "rejected") {
            throw result.reason;
        }

        return result.value;
    });
}

/* ==========================================
   VERIFY PERSISTED WINNING EVENT
========================================== */

async function expectPersistedWinningEvent(
    branch: AuthenticatedBranch,
    event: SyncPushEvent,
    versionBefore: bigint
): Promise<void> {

    /* ==========================================
       VERIFY BUSINESS RECORD
    ========================================== */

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

        version: event.payload.version,

        isDeleted: false,

        deletedAt: null,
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

    /* ==========================================
       VERIFY SYNC INBOX
    ========================================== */

    const inboxRecords =
        await prisma.syncInbox.findMany({
            where: {
                branchId: branch.id,
            },
        });

    expect(inboxRecords).toHaveLength(1);

    expect(inboxRecords[0]).toMatchObject({
        id: event.eventId,

        branchId: branch.id,

        entityType: event.entityType,

        entityId: event.entityId,

        operation: event.operation,

        payloadHash: hashPushEvent(event),
    });

    /* ==========================================
       VERIFY CENTRAL CHANGE LOG
    ========================================== */

    const changeLogs =
        await prisma.syncChangeLog.findMany({
            where: {
                branchId: branch.id,
            },
        });

    expect(changeLogs).toHaveLength(1);

    expect(changeLogs[0]).toMatchObject({
        eventId: event.eventId,

        branchId: branch.id,

        entityType: event.entityType,

        entityId: event.entityId,

        operation: event.operation,

        schemaVersion: event.schemaVersion,

        entityVersion: event.payload.version,

        version: versionBefore + 1n,

        payload: event.payload,
    });

    /* ==========================================
       VERIFY NO BUSINESS CONFLICT RECORDS
    ========================================== */

    const conflictCount =
        await prisma.syncConflict.count({
            where: {
                branchId: branch.id,
            },
        });

    expect(conflictCount).toBe(0);

    /* ==========================================
       VERIFY GLOBAL VERSION
    ========================================== */

    const versionAfter =
        await getIntegrationGlobalVersion();

    expect(versionAfter).toBe(
        versionBefore + 1n
    );
}

/* ==========================================
   CONCURRENT PUSH INTEGRATION TESTS
========================================== */

describe("Central push concurrency", () => {

    let branch: AuthenticatedBranch | undefined;

    /* ==========================================
       SETUP
    ========================================== */

    beforeEach(async () => {

        branch = await createIntegrationBranch();
    });

    /* ==========================================
       CLEANUP
    ========================================== */

    afterEach(async () => {

        if (branch) {

            await cleanupIntegrationBranch(
                branch.id
            );

            branch = undefined;
        }
    });

    afterAll(async () => {

        await prisma.$disconnect();
    });

    /* ==========================================
       TEST 1:
       TWO CONCURRENT IDENTICAL CREATE EVENTS
    ========================================== */

    it(
        "applies concurrent identical CREATE events exactly once",
        async () => {

            if (!branch) {
                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const event =
                createIntegrationPushEvent(
                    currentBranch
                );

            const versionBefore =
                await getIntegrationGlobalVersion();

            /* ==========================================
               EXECUTE CONCURRENT REQUESTS
            ========================================== */

            const acknowledgments =
                await executeConcurrentEvents(
                    currentBranch,
                    [
                        event,
                        event,
                    ]
                );

            expect(acknowledgments).toHaveLength(2);

            /* ==========================================
               VERIFY ACKNOWLEDGMENTS
            ========================================== */

            const applied =
                acknowledgments.filter(
                    (ack) => ack.status === "APPLIED"
                );

            const duplicates =
                acknowledgments.filter(
                    (ack) => ack.status === "DUPLICATE"
                );

            expect(applied).toHaveLength(1);

            expect(duplicates).toHaveLength(1);

            expect(applied[0]).toMatchObject({
                eventId: event.eventId,

                status: "APPLIED",

                appliedVersion: 1,
            });

            expect(duplicates[0]).toMatchObject({
                eventId: event.eventId,

                status: "DUPLICATE",
            });

            /* ==========================================
               VERIFY PERSISTED MUTATION
            ========================================== */

            await expectPersistedWinningEvent(
                currentBranch,
                event,
                versionBefore
            );
        }
    );

    /* ==========================================
       TEST 2:
       FIVE CONCURRENT IDENTICAL EVENTS
    ========================================== */

    it(
        "applies one mutation when five identical events are submitted concurrently",
        async () => {

            if (!branch) {
                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const event =
                createIntegrationPushEvent(
                    currentBranch
                );

            const versionBefore =
                await getIntegrationGlobalVersion();

            const concurrentRequests = 5;

            const events = Array.from(
                {
                    length: concurrentRequests,
                },
                () => event
            );

            /* ==========================================
               EXECUTE FIVE CONCURRENT REQUESTS
            ========================================== */

            const acknowledgments =
                await executeConcurrentEvents(
                    currentBranch,
                    events
                );

            expect(acknowledgments).toHaveLength(
                concurrentRequests
            );

            /* ==========================================
               VERIFY ACKNOWLEDGMENTS
            ========================================== */

            const applied =
                acknowledgments.filter(
                    (ack) => ack.status === "APPLIED"
                );

            const duplicates =
                acknowledgments.filter(
                    (ack) => ack.status === "DUPLICATE"
                );

            expect(applied).toHaveLength(1);

            expect(duplicates).toHaveLength(4);

            expect(applied[0]).toMatchObject({
                eventId: event.eventId,

                status: "APPLIED",

                appliedVersion: 1,
            });

            for (const ack of acknowledgments) {

                expect(ack.eventId).toBe(
                    event.eventId
                );
            }

            /* ==========================================
               VERIFY PERSISTED MUTATION
            ========================================== */

            await expectPersistedWinningEvent(
                currentBranch,
                event,
                versionBefore
            );
        }
    );

    /* ==========================================
       TEST 3:
       TWO CONCURRENT CONFLICTING EVENTS
    ========================================== */

    it(
        "rejects one of two concurrent events with the same ID but different payloads",
        async () => {

            if (!branch) {
                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            /* ==========================================
               CREATE TWO CONFLICTING EVENTS
            ========================================== */

            const originalEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const conflictingEvent =
                createConflictingEvent(
                    originalEvent,
                    "2500.00"
                );

            const events = [
                originalEvent,
                conflictingEvent,
            ];

            /* ==========================================
               VERIFY EVENT IDENTITY
            ========================================== */

            expect(conflictingEvent.eventId).toBe(
                originalEvent.eventId
            );

            expect(conflictingEvent.entityId).toBe(
                originalEvent.entityId
            );

            expect(conflictingEvent.branchId).toBe(
                originalEvent.branchId
            );

            expect(conflictingEvent.payload.amount)
                .not.toBe(
                    originalEvent.payload.amount
                );

            expect(hashPushEvent(conflictingEvent))
                .not.toBe(
                    hashPushEvent(originalEvent)
                );

            const versionBefore =
                await getIntegrationGlobalVersion();

            /* ==========================================
               EXECUTE CONCURRENT EVENTS
            ========================================== */

            const acknowledgments =
                await executeConcurrentEvents(
                    currentBranch,
                    events
                );

            expect(acknowledgments).toHaveLength(2);

            /* ==========================================
               VERIFY ACKNOWLEDGMENTS
            ========================================== */

            const applied =
                acknowledgments.filter(
                    (ack) => ack.status === "APPLIED"
                );

            const rejected =
                acknowledgments.filter(
                    (ack) => ack.status === "REJECTED"
                );

            expect(applied).toHaveLength(1);

            expect(rejected).toHaveLength(1);

            expect(applied[0]).toMatchObject({
                eventId: originalEvent.eventId,

                entityId: originalEvent.entityId,

                status: "APPLIED",

                appliedVersion: 1,
            });

            expect(rejected[0]).toMatchObject({
                eventId: originalEvent.eventId,

                entityId: originalEvent.entityId,

                status: "REJECTED",

                code: "EVENT_ID_CONFLICT",
            });

            /* ==========================================
               IDENTIFY WINNING EVENT
            ========================================== */

            const winningIndex =
                acknowledgments.findIndex(
                    (ack) => ack.status === "APPLIED"
                );

            const winningEvent =
                events[winningIndex];

            if (!winningEvent) {
                throw new Error(
                    "Winning event could not be identified"
                );
            }

            /* ==========================================
               VERIFY WINNING EVENT PERSISTENCE
            ========================================== */

            await expectPersistedWinningEvent(
                currentBranch,
                winningEvent,
                versionBefore
            );
        }
    );

    /* ==========================================
       TEST 4:
       FIVE CONCURRENT CONFLICTING EVENTS
    ========================================== */

    it(
        "persists only one of five concurrent events sharing the same event ID",
        async () => {

            if (!branch) {
                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const originalEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            /* ==========================================
               CREATE FIVE DISTINCT PAYLOADS
            ========================================== */

            const events = [
                originalEvent,

                createConflictingEvent(
                    originalEvent,
                    "2500.00"
                ),

                createConflictingEvent(
                    originalEvent,
                    "3500.00"
                ),

                createConflictingEvent(
                    originalEvent,
                    "4500.00"
                ),

                createConflictingEvent(
                    originalEvent,
                    "5500.00"
                ),
            ];

            /* ==========================================
               VERIFY SAME EVENT ID
            ========================================== */

            const eventIds = new Set(
                events.map(
                    (event) => event.eventId
                )
            );

            expect(eventIds.size).toBe(1);

            /* ==========================================
               VERIFY DISTINCT EVENT HASHES
            ========================================== */

            const eventHashes = new Set(
                events.map(
                    (event) => hashPushEvent(event)
                )
            );

            expect(eventHashes.size).toBe(5);

            const versionBefore =
                await getIntegrationGlobalVersion();

            /* ==========================================
               EXECUTE CONCURRENT EVENTS
            ========================================== */

            const acknowledgments =
                await executeConcurrentEvents(
                    currentBranch,
                    events
                );

            expect(acknowledgments).toHaveLength(5);

            /* ==========================================
               VERIFY ACKNOWLEDGMENT COUNTS
            ========================================== */

            const applied =
                acknowledgments.filter(
                    (ack) => ack.status === "APPLIED"
                );

            const rejected =
                acknowledgments.filter(
                    (ack) => ack.status === "REJECTED"
                );

            expect(applied).toHaveLength(1);

            expect(rejected).toHaveLength(4);

            expect(applied[0]).toMatchObject({
                eventId: originalEvent.eventId,

                entityId: originalEvent.entityId,

                status: "APPLIED",

                appliedVersion: 1,
            });

            /* ==========================================
               VERIFY REJECTION REASONS
            ========================================== */

            for (const ack of rejected) {

                expect(ack).toMatchObject({
                    eventId: originalEvent.eventId,

                    entityId: originalEvent.entityId,

                    status: "REJECTED",

                    code: "EVENT_ID_CONFLICT",
                });
            }

            /* ==========================================
               IDENTIFY WINNING EVENT
            ========================================== */

            const winningIndex =
                acknowledgments.findIndex(
                    (ack) => ack.status === "APPLIED"
                );

            const winningEvent =
                events[winningIndex];

            if (!winningEvent) {
                throw new Error(
                    "Winning event could not be identified"
                );
            }

            /* ==========================================
               VERIFY EXACTLY ONE PERSISTED MUTATION
            ========================================== */

            await expectPersistedWinningEvent(
                currentBranch,
                winningEvent,
                versionBefore
            );
        }
    );

    /* ==========================================
       TEST 5:
       RETRY AFTER CONCURRENT EVENT CONFLICT
    ========================================== */

    it(
        "accepts the winning event as a duplicate and continues rejecting the conflicting event",
        async () => {

            if (!branch) {
                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const currentBranch = branch;

            const originalEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            const conflictingEvent =
                createConflictingEvent(
                    originalEvent,
                    "2500.00"
                );

            const events = [
                originalEvent,
                conflictingEvent,
            ];

            expect(hashPushEvent(originalEvent))
                .not.toBe(
                    hashPushEvent(conflictingEvent)
                );

            const versionBefore =
                await getIntegrationGlobalVersion();

            /* ==========================================
               FIRST CONCURRENT SUBMISSION
            ========================================== */

            const acknowledgments =
                await executeConcurrentEvents(
                    currentBranch,
                    events
                );

            expect(acknowledgments).toHaveLength(2);

            expect(
                acknowledgments.filter(
                    (ack) => ack.status === "APPLIED"
                )
            ).toHaveLength(1);

            expect(
                acknowledgments.filter(
                    (ack) => ack.status === "REJECTED"
                )
            ).toHaveLength(1);

            /* ==========================================
               IDENTIFY WINNING AND LOSING EVENTS
            ========================================== */

            const winningIndex =
                acknowledgments.findIndex(
                    (ack) => ack.status === "APPLIED"
                );

            const rejectedIndex =
                acknowledgments.findIndex(
                    (ack) => ack.status === "REJECTED"
                );

            const winningEvent =
                events[winningIndex];

            const rejectedEvent =
                events[rejectedIndex];

            if (!winningEvent || !rejectedEvent) {
                throw new Error(
                    "Unable to identify concurrent event results"
                );
            }

            expect(
                acknowledgments[winningIndex]
            ).toMatchObject({
                eventId: winningEvent.eventId,

                status: "APPLIED",

                appliedVersion: 1,
            });

            expect(
                acknowledgments[rejectedIndex]
            ).toMatchObject({
                eventId: rejectedEvent.eventId,

                status: "REJECTED",

                code: "EVENT_ID_CONFLICT",
            });

            /* ==========================================
               VERIFY INITIAL PERSISTENCE
            ========================================== */

            await expectPersistedWinningEvent(
                currentBranch,
                winningEvent,
                versionBefore
            );

            /* ==========================================
               CAPTURE DATABASE STATE BEFORE RETRY
            ========================================== */

            const recordBeforeRetry =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: winningEvent.entityId,
                    },
                });

            const inboxBeforeRetry =
                await prisma.syncInbox.findUniqueOrThrow({
                    where: {
                        id: winningEvent.eventId,
                    },
                });

            const changeLogBeforeRetry =
                await prisma.syncChangeLog.findUniqueOrThrow({
                    where: {
                        eventId: winningEvent.eventId,
                    },
                });

            const versionBeforeRetry =
                await getIntegrationGlobalVersion();

            /* ==========================================
               RETRY BOTH EVENTS CONCURRENTLY
            ========================================== */

            const retryAcknowledgments =
                await executeConcurrentEvents(
                    currentBranch,
                    [
                        winningEvent,
                        rejectedEvent,
                    ]
                );

            expect(retryAcknowledgments)
                .toHaveLength(2);

            /* ==========================================
               VERIFY WINNING EVENT RETRY
            ========================================== */

            expect(
                retryAcknowledgments[0]
            ).toMatchObject({
                eventId: winningEvent.eventId,

                status: "DUPLICATE",
            });

            /* ==========================================
               VERIFY REJECTED EVENT RETRY
            ========================================== */

            expect(
                retryAcknowledgments[1]
            ).toMatchObject({
                eventId: rejectedEvent.eventId,

                status: "REJECTED",

                code: "EVENT_ID_CONFLICT",
            });

            /* ==========================================
               VERIFY DATABASE STATE AFTER RETRY
            ========================================== */

            const recordAfterRetry =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: winningEvent.entityId,
                    },
                });

            const inboxAfterRetry =
                await prisma.syncInbox.findUniqueOrThrow({
                    where: {
                        id: winningEvent.eventId,
                    },
                });

            const changeLogAfterRetry =
                await prisma.syncChangeLog.findUniqueOrThrow({
                    where: {
                        eventId: winningEvent.eventId,
                    },
                });

            /* ==========================================
               VERIFY NO RECORD WAS MODIFIED
            ========================================== */

            expect(recordAfterRetry).toEqual(
                recordBeforeRetry
            );

            expect(inboxAfterRetry).toEqual(
                inboxBeforeRetry
            );

            expect(changeLogAfterRetry).toEqual(
                changeLogBeforeRetry
            );

            /* ==========================================
               VERIFY NO GLOBAL VERSION INCREMENT
            ========================================== */

            const versionAfterRetry =
                await getIntegrationGlobalVersion();

            expect(versionAfterRetry).toBe(
                versionBeforeRetry
            );

            /* ==========================================
               FINAL PERSISTENCE VERIFICATION
            ========================================== */

            await expectPersistedWinningEvent(
                currentBranch,
                winningEvent,
                versionBefore
            );
        }
    );
});