import {
    afterAll,
    afterEach,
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

import {
    prisma,
} from "@/lib/database/prisma";

import {
    processPushEvent,
} from "../push-event.processor";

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

import {
    installPushChangeLogFailure,
    type PushFailureFixture,
} from "./fixtures/push-failure.fixture";

/* ==========================================
   VERIFY COMPLETE ROLLBACK
========================================== */

async function expectRolledBackEvent(
    branch: AuthenticatedBranch,
    event: SyncPushEvent,
    versionBefore: bigint
): Promise<void> {

    /* ==========================================
       VERIFY BUSINESS RECORD DOES NOT EXIST
    ========================================== */

    const record =
        await prisma.businessRecord.findUnique({
            where: {
                id: event.entityId,
            },
        });

    expect(record).toBeNull();

    /* ==========================================
       VERIFY INBOX DOES NOT EXIST
    ========================================== */

    const inbox =
        await prisma.syncInbox.findUnique({
            where: {
                id: event.eventId,
            },
        });

    expect(inbox).toBeNull();

    /* ==========================================
       VERIFY CHANGE LOG DOES NOT EXIST
    ========================================== */

    const changeLog =
        await prisma.syncChangeLog.findUnique({
            where: {
                eventId: event.eventId,
            },
        });

    expect(changeLog).toBeNull();

    /* ==========================================
       VERIFY NO PARTIAL BRANCH RECORDS
    ========================================== */

    const [
        businessRecordCount,
        inboxCount,
        changeLogCount,
        conflictCount,
    ] = await Promise.all([

        prisma.businessRecord.count({
            where: {
                branchId: branch.id,
            },
        }),

        prisma.syncInbox.count({
            where: {
                branchId: branch.id,
            },
        }),

        prisma.syncChangeLog.count({
            where: {
                branchId: branch.id,
            },
        }),

        prisma.syncConflict.count({
            where: {
                branchId: branch.id,
            },
        }),
    ]);

    expect(businessRecordCount).toBe(0);

    expect(inboxCount).toBe(0);

    expect(changeLogCount).toBe(0);

    expect(conflictCount).toBe(0);

    /* ==========================================
       VERIFY GLOBAL VERSION WAS ROLLED BACK
    ========================================== */

    const versionAfter =
        await getIntegrationGlobalVersion();

    expect(versionAfter).toBe(
        versionBefore
    );
}

/* ==========================================
   VERIFY SUCCESSFUL RETRY
========================================== */

async function expectSuccessfullyAppliedEvent(
    branch: AuthenticatedBranch,
    event: SyncPushEvent,
    versionBefore: bigint
): Promise<void> {

    /* ==========================================
       VERIFY BUSINESS RECORD
    ========================================== */

    const record =
        await prisma.businessRecord.findUniqueOrThrow({
            where: {
                id: event.entityId,
            },
        });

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
       VERIFY INBOX
    ========================================== */

    const inbox =
        await prisma.syncInbox.findUniqueOrThrow({
            where: {
                id: event.eventId,
            },
        });

    expect(inbox).toMatchObject({
        id: event.eventId,

        branchId: branch.id,

        entityType: event.entityType,

        entityId: event.entityId,

        operation: event.operation,

        payloadHash: hashPushEvent(event),
    });

    /* ==========================================
       VERIFY CHANGE LOG
    ========================================== */

    const changeLog =
        await prisma.syncChangeLog.findUniqueOrThrow({
            where: {
                eventId: event.eventId,
            },
        });

    expect(changeLog).toMatchObject({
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
       VERIFY EXACT DATABASE COUNTS
    ========================================== */

    const [
        businessRecordCount,
        inboxCount,
        changeLogCount,
        conflictCount,
    ] = await Promise.all([

        prisma.businessRecord.count({
            where: {
                branchId: branch.id,
            },
        }),

        prisma.syncInbox.count({
            where: {
                branchId: branch.id,
            },
        }),

        prisma.syncChangeLog.count({
            where: {
                branchId: branch.id,
            },
        }),

        prisma.syncConflict.count({
            where: {
                branchId: branch.id,
            },
        }),
    ]);

    expect(businessRecordCount).toBe(1);

    expect(inboxCount).toBe(1);

    expect(changeLogCount).toBe(1);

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
   CENTRAL PUSH ROLLBACK INTEGRATION TESTS
========================================== */

describe("Central push transaction rollback", () => {

    let branch:
        AuthenticatedBranch | undefined;

    let failureFixture:
        PushFailureFixture | undefined;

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

            if (failureFixture) {

                await failureFixture.remove();

                failureFixture = undefined;
            }

        } finally {

            try {

                if (branch) {

                    await cleanupIntegrationBranch(
                        branch.id
                    );

                    branch = undefined;
                }

            } finally {

                vi.restoreAllMocks();
            }
        }
    });

    afterAll(async () => {

        await prisma.$disconnect();
    });

    /* ==========================================
       TEST 1:
       COMPLETE TRANSACTION ROLLBACK
    ========================================== */

    it(
        "rolls back all database writes when change log insertion fails",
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
               INSTALL CONTROLLED DATABASE FAILURE
            ========================================== */

            failureFixture =
                await installPushChangeLogFailure(
                    event.eventId
                );

            /* ==========================================
               EXECUTE PERSISTENCE
            ========================================== */

            await expect(
                persistPushEvent(
                    currentBranch,
                    structuredClone(event)
                )
            ).rejects.toThrow(
                "Integration test: forced push change log failure"
            );

            /* ==========================================
               VERIFY COMPLETE ROLLBACK
            ========================================== */

            await expectRolledBackEvent(
                currentBranch,
                event,
                versionBefore
            );
        }
    );

    /* ==========================================
       TEST 2:
       RETRYABLE ERROR ACKNOWLEDGMENT
    ========================================== */

    it(
        "returns a safe retryable acknowledgment when the transaction fails",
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
               INSTALL CONTROLLED DATABASE FAILURE
            ========================================== */

            failureFixture =
                await installPushChangeLogFailure(
                    event.eventId
                );

            /* ==========================================
               CAPTURE EXPECTED ERROR LOG
            ========================================== */

            const errorSpy =
                vi.spyOn(
                    console,
                    "error"
                ).mockImplementation(() => {});

            /* ==========================================
               PROCESS EVENT THROUGH PROCESSOR
            ========================================== */

            const acknowledgment =
                await processPushEvent(
                    currentBranch,
                    structuredClone(event)
                );

            /* ==========================================
               VERIFY RETRYABLE ACKNOWLEDGMENT
            ========================================== */

            expect(acknowledgment).toMatchObject({
                eventId: event.eventId,

                entityId: event.entityId,

                status: "RETRYABLE_ERROR",

                code: "TRANSACTION_FAILED",

                message:
                    "Central synchronization transaction failed. Retry the event later.",
            });

            /* ==========================================
               VERIFY DATABASE ERROR IS NOT EXPOSED
            ========================================== */

            const serializedAcknowledgment =
                JSON.stringify(acknowledgment);

            expect(serializedAcknowledgment)
                .not.toContain(
                    "Integration test: forced push change log failure"
                );

            expect(serializedAcknowledgment)
                .not.toContain(
                    "P0001"
                );

            /* ==========================================
               VERIFY SAFE ERROR LOGGING
            ========================================== */

            expect(errorSpy).toHaveBeenCalledTimes(1);

            expect(errorSpy).toHaveBeenCalledWith(
                "[SYNC PUSH] Transaction failed",

                {
                    eventId: event.eventId,

                    entityId: event.entityId,

                    branchId: currentBranch.id,

                    errorType: expect.any(String),
                }
            );

            /* ==========================================
               VERIFY COMPLETE ROLLBACK
            ========================================== */

            await expectRolledBackEvent(
                currentBranch,
                event,
                versionBefore
            );
        }
    );

    /* ==========================================
       TEST 3:
       SUCCESSFUL RETRY AFTER ROLLBACK
    ========================================== */

    it(
        "successfully retries the same event after the transaction failure is removed",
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
               INSTALL CONTROLLED DATABASE FAILURE
            ========================================== */

            failureFixture =
                await installPushChangeLogFailure(
                    event.eventId
                );

            vi.spyOn(
                console,
                "error"
            ).mockImplementation(() => {});

            /* ==========================================
               FIRST ATTEMPT MUST FAIL
            ========================================== */

            const failedAcknowledgment =
                await processPushEvent(
                    currentBranch,
                    structuredClone(event)
                );

            expect(failedAcknowledgment)
                .toMatchObject({
                    eventId: event.eventId,

                    status: "RETRYABLE_ERROR",

                    code: "TRANSACTION_FAILED",
                });

            /* ==========================================
               VERIFY FIRST ATTEMPT WAS ROLLED BACK
            ========================================== */

            await expectRolledBackEvent(
                currentBranch,
                event,
                versionBefore
            );

            /* ==========================================
               REMOVE DATABASE FAILURE
            ========================================== */

            await failureFixture.remove();

            failureFixture = undefined;

            /* ==========================================
               RETRY THE EXACT SAME EVENT
            ========================================== */

            const retryAcknowledgment =
                await processPushEvent(
                    currentBranch,
                    structuredClone(event)
                );

            expect(retryAcknowledgment)
                .toMatchObject({
                    eventId: event.eventId,

                    entityId: event.entityId,

                    status: "APPLIED",

                    appliedVersion: 1,
                });

            /* ==========================================
               VERIFY SUCCESSFUL PERSISTENCE
            ========================================== */

            await expectSuccessfullyAppliedEvent(
                currentBranch,
                event,
                versionBefore
            );

            /* ==========================================
               CAPTURE DATABASE STATE BEFORE REPLAY
            ========================================== */

            const recordBeforeReplay =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: event.entityId,
                    },
                });

            const inboxBeforeReplay =
                await prisma.syncInbox.findUniqueOrThrow({
                    where: {
                        id: event.eventId,
                    },
                });

            const changeLogBeforeReplay =
                await prisma.syncChangeLog.findUniqueOrThrow({
                    where: {
                        eventId: event.eventId,
                    },
                });

            const versionBeforeReplay =
                await getIntegrationGlobalVersion();

            /* ==========================================
               REPLAY THE SUCCESSFULLY APPLIED EVENT
            ========================================== */

            const duplicateAcknowledgment =
                await processPushEvent(
                    currentBranch,
                    structuredClone(event)
                );

            expect(duplicateAcknowledgment)
                .toMatchObject({
                    eventId: event.eventId,

                    status: "DUPLICATE",
                });

            /* ==========================================
               VERIFY REPLAY DID NOT MODIFY RECORDS
            ========================================== */

            const recordAfterReplay =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: event.entityId,
                    },
                });

            const inboxAfterReplay =
                await prisma.syncInbox.findUniqueOrThrow({
                    where: {
                        id: event.eventId,
                    },
                });

            const changeLogAfterReplay =
                await prisma.syncChangeLog.findUniqueOrThrow({
                    where: {
                        eventId: event.eventId,
                    },
                });

            expect(recordAfterReplay).toEqual(
                recordBeforeReplay
            );

            expect(inboxAfterReplay).toEqual(
                inboxBeforeReplay
            );

            expect(changeLogAfterReplay).toEqual(
                changeLogBeforeReplay
            );

            /* ==========================================
               VERIFY REPLAY DID NOT INCREMENT VERSION
            ========================================== */

            const versionAfterReplay =
                await getIntegrationGlobalVersion();

            expect(versionAfterReplay).toBe(
                versionBeforeReplay
            );

            /* ==========================================
               FINAL PERSISTENCE VERIFICATION
            ========================================== */

            await expectSuccessfullyAppliedEvent(
                currentBranch,
                event,
                versionBefore
            );
        }
    );
});