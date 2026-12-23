import { randomUUID } from "node:crypto";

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
    type SyncPushConflictAck,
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
   CAPTURE COMPLETE BRANCH DATABASE STATE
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

        entityType: event.entityType,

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
   CONFLICT EXPECTATION TYPE
========================================== */

type ExpectedConflict = {
    code: SyncPushConflictAck["code"];

    message: string;

    centralEvent: SyncPushEvent;
};

/* ==========================================
   VERIFY PERSISTED CONFLICT

   Ensures that conflict processing:

   1. Persists exactly one conflict.
   2. Preserves the incoming payload.
   3. Preserves the Central payload.
   4. Does not modify business records.
   5. Does not insert an inbox record.
   6. Does not insert a change log.
   7. Does not allocate a global version.
========================================== */

async function expectPersistedConflict(
    branch: AuthenticatedBranch,

    event: SyncPushEvent,

    expected: ExpectedConflict

): Promise<SyncPushConflictAck> {

    /* ==========================================
       CAPTURE DATABASE STATE BEFORE CONFLICT
    ========================================== */

    const stateBefore =
        await captureBranchState(
            branch.id
        );

    const originalEvent =
        structuredClone(event);

    /* ==========================================
       PROCESS CONFLICTING EVENT
    ========================================== */

    const acknowledgment =
        await processPushEvent(
            branch,

            event
        );

    expect(acknowledgment).toMatchObject({
        eventId: event.eventId,

        entityType: event.entityType,

        entityId: event.entityId,

        status: "CONFLICT",

        code: expected.code,

        message: expected.message,

        centralVersion:
            expected.centralEvent.payload.version,
    });

    if (acknowledgment.status !== "CONFLICT") {

        throw new Error(
            "Expected a conflict acknowledgment"
        );
    }

    expect(acknowledgment)
        .not.toHaveProperty(
            "appliedVersion"
        );

    /* ==========================================
       FIND ACTUAL PERSISTED CONFLICT
    ========================================== */

    const conflict =
        await prisma.syncConflict.findUniqueOrThrow({
            where: {
                eventId: event.eventId,
            },
        });

    /* ==========================================
       VERIFY CONFLICT IDENTITY
    ========================================== */

    expect(conflict).toMatchObject({
        id: acknowledgment.conflictId,

        eventId: event.eventId,

        branchId: branch.id,

        entityType: event.entityType,

        entityId: event.entityId,

        operation: event.operation,

        payloadHash:
            hashPushEvent(event),

        code: expected.code,

        reason: expected.message,

        localVersion:
            event.payload.version,

        centralVersion:
            expected.centralEvent.payload.version,

        status: "PENDING",

        resolution: null,

        resolvedBy: null,

        resolvedAt: null,
    });

    /* ==========================================
       VERIFY INCOMING PAYLOAD SNAPSHOT
    ========================================== */

    expect(conflict.localPayload)
        .toEqual(event.payload);

    /* ==========================================
       VERIFY CENTRAL PAYLOAD SNAPSHOT
    ========================================== */

    expect(conflict.centralPayload)
        .toEqual(
            expected.centralEvent.payload
        );

    /* ==========================================
       VERIFY CONFLICT TIMESTAMPS
    ========================================== */

    expect(conflict.createdAt)
        .toBeInstanceOf(Date);

    expect(conflict.updatedAt)
        .toBeInstanceOf(Date);

    /* ==========================================
       CAPTURE DATABASE STATE AFTER CONFLICT
    ========================================== */

    const stateAfter =
        await captureBranchState(
            branch.id
        );

    /* ==========================================
       VERIFY NO BUSINESS RECORD MUTATION
    ========================================== */

    expect(stateAfter.businessRecords)
        .toEqual(
            stateBefore.businessRecords
        );

    /* ==========================================
       VERIFY NO INBOX MUTATION
    ========================================== */

    expect(stateAfter.inboxRecords)
        .toEqual(
            stateBefore.inboxRecords
        );

    /* ==========================================
       VERIFY NO CHANGE LOG MUTATION
    ========================================== */

    expect(stateAfter.changeLogs)
        .toEqual(
            stateBefore.changeLogs
        );

    /* ==========================================
       VERIFY EXACTLY ONE NEW CONFLICT
    ========================================== */

    expect(stateAfter.conflicts)
        .toHaveLength(
            stateBefore.conflicts.length + 1
        );

    expect(stateAfter.conflicts)
        .toContainEqual(conflict);

    for (
        const previousConflict
        of stateBefore.conflicts
    ) {

        expect(stateAfter.conflicts)
            .toContainEqual(
                previousConflict
            );
    }

    /* ==========================================
       VERIFY GLOBAL VERSION DID NOT CHANGE
    ========================================== */

    expect(stateAfter.globalVersion)
        .toBe(
            stateBefore.globalVersion
        );

    /* ==========================================
       VERIFY EVENT IS NOT IN INBOX
    ========================================== */

    const inboxRecord =
        await prisma.syncInbox.findUnique({
            where: {
                id: event.eventId,
            },
        });

    expect(inboxRecord)
        .toBeNull();

    /* ==========================================
       VERIFY EVENT HAS NO CHANGE LOG
    ========================================== */

    const changeLog =
        await prisma.syncChangeLog.findUnique({
            where: {
                eventId: event.eventId,
            },
        });

    expect(changeLog)
        .toBeNull();

    /* ==========================================
       VERIFY REQUEST IMMUTABILITY
    ========================================== */

    expect(event)
        .toEqual(originalEvent);

    return acknowledgment;
}
/* ==========================================
   VERIFY CONFLICT ACKNOWLEDGMENT REPLAY
========================================== */

// async function expectConflictReplay(
//     branch: AuthenticatedBranch,

//     event: SyncPushEvent,

//     originalAck: SyncPushConflictAck

// ): Promise<void> {

//     /* ==========================================
//        CAPTURE DATABASE STATE BEFORE REPLAY
//     ========================================== */

//     const stateBefore =
//         await captureBranchState(
//             branch.id
//         );

//     const originalEvent =
//         structuredClone(event);

//     /* ==========================================
//        REPLAY ORIGINAL CONFLICT EVENT
//     ========================================== */

//     const acknowledgment =
//         await processPushEvent(
//             branch,

//             event
//         );

//     /* ==========================================
//        VERIFY ORIGINAL CONFLICT INFORMATION
//     ========================================== */

//     expect(acknowledgment).toMatchObject({

//         eventId:
//             originalAck.eventId,

//         entityType:
//             originalAck.entityType,

//         entityId:
//             originalAck.entityId,

//         status: "CONFLICT",

//         conflictId:
//             originalAck.conflictId,

//         centralVersion:
//             originalAck.centralVersion,

//         code:
//             originalAck.code,

//         message:
//             originalAck.message,
//     });

//     if (acknowledgment.status !== "CONFLICT") {

//         throw new Error(
//             "Expected conflict replay acknowledgment"
//         );
//     }

//     expect(
//         Number.isFinite(
//             Date.parse(
//                 acknowledgment.processedAt
//             )
//         )
//     ).toBe(true);

//     expect(acknowledgment)
//         .not.toHaveProperty(
//             "appliedVersion"
//         );

//     /* ==========================================
//        VERIFY NO DATABASE MUTATION
//     ========================================== */

//     const stateAfter =
//         await captureBranchState(
//             branch.id
//         );

//     expect(stateAfter)
//         .toEqual(stateBefore);

//     /* ==========================================
//        VERIFY ORIGINAL REQUEST IMMUTABILITY
//     ========================================== */

//     expect(event)
//         .toEqual(originalEvent);
// }

/* ==========================================
   CREATE VERSION CONFLICT SCENARIO

   Central:
       CREATE v1
       UPDATE v2

   Incoming:
       UPDATE based on v1
========================================== */

// async function createVersionConflictScenario(
//     branch: AuthenticatedBranch
// ) {

//     const initialVersion =
//         await getIntegrationGlobalVersion();

//     /* ==========================================
//        CREATE ORIGINAL CENTRAL RECORD
//     ========================================== */

//     const createEvent =
//         createIntegrationPushEvent(
//             branch
//         );

//     await applyEvent(
//         branch,

//         createEvent
//     );

//     /* ==========================================
//        ADVANCE CENTRAL RECORD TO VERSION 2
//     ========================================== */

//     const centralUpdate =
//         createIntegrationUpdateEvent(
//             createEvent
//         );

//     await applyEvent(
//         branch,

//         centralUpdate
//     );

//     /* ==========================================
//        CREATE STALE BRANCH UPDATE
//     ========================================== */

//     const localUpdate =
//         createIntegrationUpdateEvent(
//             createEvent
//         );

//     const staleUpdate =
//         syncPushEventSchema.parse({

//             ...localUpdate,

//             payload: {

//                 ...localUpdate.payload,

//                 description:
//                     "Conflicting local update",

//                 amount: "7500.00",
//             },
//         });

//     /* ==========================================
//        VERIFY SCENARIO PRECONDITIONS
//     ========================================== */

//     expect(staleUpdate.baseVersion)
//         .toBe(1);

//     expect(centralUpdate.payload.version)
//         .toBe(2);

//     expect(
//         await getIntegrationGlobalVersion()
//     ).toBe(
//         initialVersion + 2n
//     );

//     const expectedConflict: ExpectedConflict = {

//         code: "VERSION_CONFLICT",

//         message:
//             "Incoming event is based on an outdated business record version",

//         centralEvent:
//             centralUpdate,
//     };

//     return {

//         initialVersion,

//         createEvent,

//         centralUpdate,

//         staleUpdate,

//         expectedConflict,
//     };
// }

/* ==========================================
   CENTRAL CONFLICT INTEGRATION TESTS
========================================== */

describe("Central push conflict persistence", () => {

    let branch:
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
       TEST 1: VERSION CONFLICT

       Central:
           CREATE v1
           UPDATE v2

       Incoming:
           UPDATE based on v1

       Expected:
           VERSION_CONFLICT
    ========================================== */

    it(
        "persists a stale version conflict with complete payload snapshots",
        async () => {

            const currentBranch =
                branch!;

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               CREATE CENTRAL RECORD VERSION 1
            ========================================== */

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            await applyEvent(
                currentBranch,

                createEvent
            );

            /* ==========================================
               ADVANCE CENTRAL RECORD TO VERSION 2
            ========================================== */

            const centralUpdate =
                createIntegrationUpdateEvent(
                    createEvent
                );

            await applyEvent(
                currentBranch,

                centralUpdate
            );

            /* ==========================================
               GENERATE STALE LOCAL UPDATE
            ========================================== */

            const staleUpdate =
                syncPushEventSchema.parse({

                    ...createIntegrationUpdateEvent(
                        createEvent
                    ),

                    payload: {

                        ...createIntegrationUpdateEvent(
                            createEvent
                        ).payload,

                        description:
                            "Stale branch update",

                        amount: "3500.00",
                    },
                });

            expect(staleUpdate.baseVersion)
                .toBe(1);

            expect(centralUpdate.payload.version)
                .toBe(2);

            /* ==========================================
               VERIFY VERSION CONFLICT
            ========================================== */

            await expectPersistedConflict(
                currentBranch,

                staleUpdate,

                {
                    code: "VERSION_CONFLICT",

                    message:
                        "Incoming event is based on an outdated business record version",

                    centralEvent:
                        centralUpdate,
                }
            );

            /* ==========================================
               VERIFY FINAL GLOBAL VERSION
            ========================================== */

            expect(
                await getIntegrationGlobalVersion()
            ).toBe(
                initialVersion + 2n
            );
        }
    );

    /* ==========================================
       TEST 2: REFERENCE CONFLICT

       Central:
           Existing record A

       Incoming:
           New record B with reference of A

       Expected:
           REFERENCE_CONFLICT
    ========================================== */

    it(
        "persists a reference conflict using the actual reference owner snapshot",
        async () => {

            const currentBranch =
                branch!;

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               CREATE EXISTING REFERENCE OWNER
            ========================================== */

            const referenceOwner =
                createIntegrationPushEvent(
                    currentBranch
                );

            await applyEvent(
                currentBranch,

                referenceOwner
            );

            /* ==========================================
               GENERATE DIFFERENT BUSINESS RECORD
            ========================================== */

            const incomingRecord =
                createIntegrationPushEvent(
                    currentBranch
                );

            const conflictingEvent =
                syncPushEventSchema.parse({

                    ...incomingRecord,

                    payload: {

                        ...incomingRecord.payload,

                        referenceNumber:
                            referenceOwner.payload.referenceNumber,

                        description:
                            "Conflicting reference record",

                        amount: "4500.00",
                    },
                });

            expect(conflictingEvent.entityId)
                .not.toBe(
                    referenceOwner.entityId
                );

            /* ==========================================
               VERIFY REFERENCE CONFLICT
            ========================================== */

            const acknowledgment =
                await expectPersistedConflict(
                    currentBranch,

                    conflictingEvent,

                    {
                        code: "REFERENCE_CONFLICT",

                        message:
                            "Reference number belongs to another business record",

                        centralEvent:
                            referenceOwner,
                    }
                );

            const conflict =
                await prisma.syncConflict.findUniqueOrThrow({
                    where: {
                        id:
                            acknowledgment.conflictId,
                    },
                });

            /* ==========================================
               VERIFY INCOMING ENTITY ID
            ========================================== */

            expect(conflict.entityId)
                .toBe(
                    conflictingEvent.entityId
                );

            /* ==========================================
               VERIFY ACTUAL REFERENCE OWNER
            ========================================== */

            expect(conflict.centralPayload)
                .toMatchObject({
                    id:
                        referenceOwner.entityId,

                    referenceNumber:
                        referenceOwner.payload.referenceNumber,
                });

            /* ==========================================
               VERIFY CONFLICTING RECORD NOT CREATED
            ========================================== */

            const record =
                await prisma.businessRecord.findUnique({
                    where: {
                        id:
                            conflictingEvent.entityId,
                    },
                });

            expect(record)
                .toBeNull();

            expect(
                await getIntegrationGlobalVersion()
            ).toBe(
                initialVersion + 1n
            );
        }
    );

    /* ==========================================
       TEST 3: ENTITY ALREADY EXISTS

       Central:
           Existing active record

       Incoming:
           New CREATE event for same entity

       Expected:
           ENTITY_ALREADY_EXISTS
    ========================================== */

    it(
        "persists an entity already exists conflict without overwriting the record",
        async () => {

            const currentBranch =
                branch!;

            const initialVersion =
                await getIntegrationGlobalVersion();

            const originalEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            await applyEvent(
                currentBranch,

                originalEvent
            );

            /* ==========================================
               CREATE NEW EVENT FOR SAME ENTITY
            ========================================== */

            const conflictingEvent =
                syncPushEventSchema.parse({

                    ...structuredClone(
                        originalEvent
                    ),

                    eventId: randomUUID(),

                    payload: {

                        ...originalEvent.payload,

                        description:
                            "Attempted replacement record",

                        amount: "5500.00",
                    },
                });

            expect(conflictingEvent.eventId)
                .not.toBe(
                    originalEvent.eventId
                );

            expect(conflictingEvent.entityId)
                .toBe(
                    originalEvent.entityId
                );

            /* ==========================================
               VERIFY ENTITY ALREADY EXISTS
            ========================================== */

            await expectPersistedConflict(
                currentBranch,

                conflictingEvent,

                {
                    code: "ENTITY_ALREADY_EXISTS",

                    message:
                        "Business record already exists",

                    centralEvent:
                        originalEvent,
                }
            );

            expect(
                await getIntegrationGlobalVersion()
            ).toBe(
                initialVersion + 1n
            );
        }
    );

    /* ==========================================
       TEST 4: ENTITY DELETED

       Central:
           CREATE v1
           DELETE v2

       Incoming:
           UPDATE based on v1

       Expected:
           ENTITY_DELETED
    ========================================== */

    it(
        "persists an entity deleted conflict without resurrecting the record",
        async () => {

            const currentBranch =
                branch!;

            const initialVersion =
                await getIntegrationGlobalVersion();

            /* ==========================================
               CREATE ORIGINAL BUSINESS RECORD
            ========================================== */

            const createEvent =
                createIntegrationPushEvent(
                    currentBranch
                );

            await applyEvent(
                currentBranch,

                createEvent
            );

            /* ==========================================
               DELETE CENTRAL BUSINESS RECORD
            ========================================== */

            const deleteEvent =
                createIntegrationDeleteEvent(
                    createEvent
                );

            await applyEvent(
                currentBranch,

                deleteEvent
            );

            /* ==========================================
               GENERATE UPDATE FROM STALE LOCAL STATE
            ========================================== */

            const staleUpdate =
                createIntegrationUpdateEvent(
                    createEvent
                );

            /* ==========================================
               VERIFY ENTITY DELETED CONFLICT
            ========================================== */

            await expectPersistedConflict(
                currentBranch,

                staleUpdate,

                {
                    code: "ENTITY_DELETED",

                    message:
                        "Business record has already been deleted",

                    centralEvent:
                        deleteEvent,
                }
            );

            /* ==========================================
               VERIFY RECORD REMAINS DELETED
            ========================================== */

            const record =
                await prisma.businessRecord.findUniqueOrThrow({
                    where: {
                        id: createEvent.entityId,
                    },
                });

            expect(record.isDeleted)
                .toBe(true);

            expect(record.version)
                .toBe(2);

            expect(
                record.deletedAt?.toISOString()
            ).toBe(
                deleteEvent.payload.deletedAt
            );

            expect(
                await getIntegrationGlobalVersion()
            ).toBe(
                initialVersion + 2n
            );
        }
    );
});