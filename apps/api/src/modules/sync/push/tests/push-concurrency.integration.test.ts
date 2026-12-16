import {
    afterAll,
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";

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
       CONCURRENT IDENTICAL CREATE EVENTS
    ========================================== */

    it(
        "applies concurrent identical CREATE events exactly once",
        async () => {

            if (!branch) {
                throw new Error(
                    "Integration branch was not initialized"
                );
            }

            const event =
                createIntegrationPushEvent(branch);

            const versionBefore =
                await getIntegrationGlobalVersion();

            /* ==========================================
               EXECUTE CONCURRENT REQUESTS
            ========================================== */

            const results = await Promise.allSettled([
                persistPushEvent(
                    branch,
                    structuredClone(event)
                ),

                persistPushEvent(
                    branch,
                    structuredClone(event)
                ),
            ]);

            /* ==========================================
               VERIFY BOTH TRANSACTIONS COMPLETED
            ========================================== */

            const acknowledgments = results.map(
                (result) => {

                    if (result.status === "rejected") {
                        throw result.reason;
                    }

                    return result.value;
                }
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
               VERIFY BUSINESS RECORD
            ========================================== */

            const businessRecords =
                await prisma.businessRecord.findMany({
                    where: {
                        branchId: branch.id,
                    },
                });

            expect(businessRecords).toHaveLength(1);

            const record = businessRecords[0]!;

            expect(record).toMatchObject({
                id: event.entityId,

                branchId: branch.id,

                referenceNumber:
                    event.payload.referenceNumber,

                description:
                    event.payload.description,

                version: 1,

                isDeleted: false,

                deletedAt: null,
            });

            expect(record.amount.toFixed(2)).toBe(
                event.payload.amount
            );

            expect(
                record.createdAt.toISOString()
            ).toBe(event.payload.createdAt);

            expect(
                record.updatedAt.toISOString()
            ).toBe(event.payload.updatedAt);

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

                entityType: "BUSINESS_RECORD",

                entityId: event.entityId,

                operation: "CREATE",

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

                entityType: "BUSINESS_RECORD",

                entityId: event.entityId,

                operation: "CREATE",

                schemaVersion: 1,

                entityVersion: 1,

                version: versionBefore + 1n,

                payload: event.payload,
            });

            /* ==========================================
               VERIFY GLOBAL VERSION INCREMENT
            ========================================== */

            const versionAfter =
                await getIntegrationGlobalVersion();

            expect(versionAfter).toBe(
                versionBefore + 1n
            );
        }
    );

    /* ==========================================
       TEST 2:
       MULTIPLE CONCURRENT IDENTICAL EVENTS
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
                createIntegrationPushEvent(currentBranch);

            const versionBefore =
                await getIntegrationGlobalVersion();

            const concurrentRequests = 5;

            /* ==========================================
               EXECUTE FIVE CONCURRENT REQUESTS
            ========================================== */

            const results = await Promise.allSettled(
                Array.from(
                    {
                        length: concurrentRequests,
                    },

                    () => persistPushEvent(
                        currentBranch,
                        structuredClone(event)
                    )
                )
            );

            const acknowledgments = results.map(
                (result) => {

                    if (result.status === "rejected") {
                        throw result.reason;
                    }

                    return result.value;
                }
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

                appliedVersion: 1,
            });

            for (const ack of acknowledgments) {

                expect(ack.eventId).toBe(
                    event.eventId
                );
            }

            /* ==========================================
               VERIFY DATABASE COUNTS
            ========================================== */

            const [
                businessRecordCount,
                inboxCount,
                changeLogCount,
            ] = await Promise.all([

                prisma.businessRecord.count({
                    where: {
                        branchId: currentBranch.id,
                    },
                }),

                prisma.syncInbox.count({
                    where: {
                        branchId: currentBranch.id,
                    },
                }),

                prisma.syncChangeLog.count({
                    where: {
                        branchId: currentBranch.id,
                    },
                }),
            ]);

            expect(businessRecordCount).toBe(1);

            expect(inboxCount).toBe(1);

            expect(changeLogCount).toBe(1);

            /* ==========================================
               VERIFY PERSISTED RECORD
            ========================================== */

            const record =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: event.entityId,
                    },
                });

            expect(record.version).toBe(1);

            expect(record.amount.toFixed(2)).toBe(
                event.payload.amount
            );

            const inbox =
                await prisma.syncInbox.findUniqueOrThrow({
                    where: {
                        id: event.eventId,
                    },
                });

            expect(inbox.payloadHash).toBe(
                hashPushEvent(event)
            );

            const changeLog =
                await prisma.syncChangeLog.findUniqueOrThrow({
                    where: {
                        eventId: event.eventId,
                    },
                });

            expect(changeLog.entityVersion).toBe(1);

            expect(changeLog.version).toBe(
                versionBefore + 1n
            );

            /* ==========================================
               VERIFY GLOBAL VERSION INCREMENT
            ========================================== */

            const versionAfter =
                await getIntegrationGlobalVersion();

            expect(versionAfter).toBe(
                versionBefore + 1n
            );
        }
    );
});