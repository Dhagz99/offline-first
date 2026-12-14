import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

import {
    businessRecordPayloadSchema,
    type BusinessRecordPayload,
} from "@repo/shared";

import { prisma } from "@/lib/database/prisma";
import { appConfig } from "@/config/app.config";

import { AppError } from "@/errors/app-error";
import { ErrorCodes } from "@/errors/error-codes";

import {
    createBusinessRecordService,
    updateBusinessRecordService,
    deleteBusinessRecordService,
    getBusinessRecordByIdService,
} from "@/modules/business-record/business-record.service";

/* ==========================================
   TEST CONFIGURATION
========================================== */

const testId = randomUUID();

const prefix =
    `TEST-CONCURRENCY-${testId}`;

type Operation =
    "CREATE" | "UPDATE" | "DELETE";

type RaceResult = {
    winner: BusinessRecordPayload;
    winnerIndex: number;
    rejectedCount: number;
};

/* ==========================================
   TEST LOGGER
========================================== */

function pass(message: string): void {
    console.log(`[PASS] ${message}`);
}

/* ==========================================
   VALIDATE DEVELOPMENT ENVIRONMENT
========================================== */

async function validateEnvironment(): Promise<string> {
    assert.equal(
        appConfig.isBranch,
        true,
        "Concurrency tests require BRANCH mode"
    );

    const branchId = appConfig.branch.id;

    assert.ok(
        branchId,
        "Branch ID is required"
    );

    const databases =
        await prisma.$queryRaw<
            { database_name: string }[]
        >`
            SELECT current_database()
                AS database_name
        `;

    const databaseName =
        databases[0]?.database_name;

    assert.ok(
        databaseName === "branch_a_db" ||
        databaseName === "branch_b_db",
        `Unsafe test database: ${databaseName}`
    );

    console.log("Mode:", appConfig.mode);
    console.log("Branch:", appConfig.branch.code);
    console.log("Branch ID:", branchId);
    console.log("Database:", databaseName);

    pass("Development environment validated");

    return branchId;
}

/* ==========================================
   CREATE TEST FIXTURE
========================================== */

async function createFixture(
    suffix: string
): Promise<BusinessRecordPayload> {
    return createBusinessRecordService({
        referenceNumber:
            `${prefix}-${suffix}`,

        description:
            `Concurrency test fixture: ${suffix}`,

        amount: "1500.00",
    });
}

/* ==========================================
   EXECUTE CONCURRENT OPERATIONS
========================================== */

async function runRace(
    operations: Array<
        () => Promise<BusinessRecordPayload>
    >,

    allowedErrorCodes: readonly string[]
): Promise<RaceResult> {
    /*
     * Release all operations from the same
     * starting gate.
     */

    let release!: () => void;

    const gate = new Promise<void>(
        (resolve) => {
            release = resolve;
        }
    );

    const pending = operations.map(
        async (operation) => {
            await gate;

            return operation();
        }
    );

    release();

    const results =
        await Promise.allSettled(pending);

    const successful = results.flatMap(
        (result, index) =>
            result.status === "fulfilled"
                ? [{
                    index,
                    value: result.value,
                }]
                : []
    );

    const rejected = results.filter(
        (result) =>
            result.status === "rejected"
    );

    assert.equal(
        successful.length,
        1,
        "Exactly one concurrent operation must succeed"
    );

    assert.equal(
        rejected.length,
        operations.length - 1,
        "All remaining operations must be rejected"
    );

    /* ======================================
       VERIFY REJECTION REASONS
    ====================================== */

    for (const result of rejected) {
        const error: unknown = result.reason;

        assert.ok(
            error instanceof AppError,
            `Unexpected error: ${String(error)}`
        );

        assert.equal(
            error.statusCode,
            409,
            "Concurrent rejection must return 409"
        );

        assert.ok(
            allowedErrorCodes.includes(
                error.code
            ),

            `Unexpected error code: ${error.code}`
        );

        console.log(
            `[REJECTED] ${error.code}`
        );
    }

    const winner = successful[0];

    assert.ok(winner);

    console.log(
        `[WINNER] Operation ${winner.index + 1}`
    );

    return {
        winner: winner.value,

        winnerIndex: winner.index,

        rejectedCount: rejected.length,
    };
}

/* ==========================================
   VERIFY PERSISTED BUSINESS RECORD
========================================== */

async function verifyRecord(
    expected: BusinessRecordPayload
): Promise<void> {
    const record =
        await prisma.businessRecord.findUniqueOrThrow({
            where: {
                id: expected.id,
            },
        });

    assert.deepEqual(
        {
            id: record.id,
            branchId: record.branchId,
            referenceNumber: record.referenceNumber,
            description: record.description,
            amount: record.amount.toFixed(2),
            version: record.version,
            isDeleted: record.isDeleted,

            deletedAt:
                record.deletedAt?.toISOString()
                ?? null,

            createdAt:
                record.createdAt.toISOString(),

            updatedAt:
                record.updatedAt.toISOString(),
        },

        expected,

        "Persisted record must match successful operation"
    );
}

/* ==========================================
   VERIFY OUTBOX EVENT HISTORY
========================================== */

async function verifyEvents(
    branchId: string,
    entityId: string,

    expectedHistory: Array<{
        operation: Operation;
        payload: BusinessRecordPayload;
    }>
): Promise<void> {
    const events =
        await prisma.syncOutbox.findMany({
            where: {
                branchId,

                entityType: "BUSINESS_RECORD",

                entityId,
            },
        });

    assert.equal(
        events.length,
        expectedHistory.length,

        "Unexpected number of outbox events"
    );

    const orderedEvents = events
        .map((event) => ({
            event,

            payload:
                businessRecordPayloadSchema.parse(
                    event.payload
                ),
        }))
        .sort(
            (a, b) =>
                a.payload.version -
                b.payload.version
        );

    for (
        let index = 0;
        index < expectedHistory.length;
        index++
    ) {
        const actual =
            orderedEvents[index];

        const expected =
            expectedHistory[index];

        assert.ok(actual);
        assert.ok(expected);

        const version = index + 1;

        assert.equal(
            actual.event.operation,
            expected.operation
        );

        assert.equal(
            actual.payload.version,
            version
        );

        assert.equal(
            actual.event.baseVersion,

            version === 1
                ? null
                : version - 1
        );

        assert.deepEqual(
            actual.payload,
            expected.payload
        );

        assert.equal(
            actual.event.status,
            "PENDING"
        );

        assert.equal(
            actual.event.attempts,
            0
        );

        assert.equal(
            actual.event.syncedAt,
            null
        );

        assert.equal(
            actual.payload.branchId,
            branchId
        );

        assert.equal(
            actual.payload.id,
            entityId
        );
    }

    assert.equal(
        new Set(
            events.map(
                (event) => event.id
            )
        ).size,

        events.length,

        "Outbox event IDs must be unique"
    );

    console.table(
        orderedEvents.map(
            ({ event, payload }) => ({
                operation: event.operation,
                baseVersion: event.baseVersion,
                version: payload.version,
                amount: payload.amount,
                isDeleted: payload.isDeleted,
                status: event.status,
            })
        )
    );
}

/* ==========================================
   MAIN CONCURRENCY TEST
========================================== */

async function main(): Promise<void> {
    console.log(
        "========================================"
    );

    console.log(
        "BUSINESS RECORD CONCURRENCY TEST"
    );

    console.log(
        "========================================"
    );

    const branchId =
        await validateEnvironment();

    const versionConflict =
        ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT;

    const recordDeleted =
        ErrorCodes.BUSINESS_RECORD_DELETED;

    /* ======================================
       TEST 1: CONCURRENT DUPLICATE CREATE
    ====================================== */

    console.log(
        "\n--- TEST 1: CREATE VS CREATE ---"
    );

    const duplicateReference =
        `${prefix}-DUPLICATE`;

    const duplicateRace = await runRace(
        [
            () =>
                createBusinessRecordService({
                    referenceNumber:
                        duplicateReference,

                    description:
                        "Concurrent create A",

                    amount: "1000.00",
                }),

            () =>
                createBusinessRecordService({
                    referenceNumber:
                        duplicateReference,

                    description:
                        "Concurrent create B",

                    amount: "2000.00",
                }),
        ],

        [
            ErrorCodes.BUSINESS_RECORD_ALREADY_EXISTS,
        ]
    );

    assert.equal(
        duplicateRace.winner.version,
        1
    );

    const duplicateCount =
        await prisma.businessRecord.count({
            where: {
                branchId,

                referenceNumber:
                    duplicateReference,
            },
        });

    assert.equal(
        duplicateCount,
        1
    );

    await verifyRecord(
        duplicateRace.winner
    );

    await verifyEvents(
        branchId,

        duplicateRace.winner.id,

        [
            {
                operation: "CREATE",

                payload:
                    duplicateRace.winner,
            },
        ]
    );

    const duplicateEventCount =
        await prisma.syncOutbox.count({
            where: {
                branchId,

                entityType: "BUSINESS_RECORD",

                payload: {
                    path: ["referenceNumber"],

                    equals: duplicateReference,
                },
            },
        });

    assert.equal(duplicateEventCount, 1);

    pass("Concurrent duplicate CREATE rejected");
    pass("Only one business record persisted");
    pass("Only one CREATE event persisted");

    /* ======================================
       TEST 2: CONCURRENT UPDATE
    ====================================== */

    console.log(
        "\n--- TEST 2: UPDATE VS UPDATE ---"
    );

    const updateFixture =
        await createFixture("UPDATE");

    const updateAmounts = [
        "2500.00",
        "3500.00",
    ];

    const updateRace = await runRace(
        updateAmounts.map(
            (amount) =>
                () =>
                    updateBusinessRecordService(
                        updateFixture.id,
                        {
                            amount,

                            expectedVersion: 1,
                        }
                    )
        ),

        [versionConflict]
    );

    assert.equal(
        updateRace.winner.version,
        2
    );

    assert.equal(
        updateRace.winner.amount,

        updateAmounts[
            updateRace.winnerIndex
        ]
    );

    await verifyRecord(
        updateRace.winner
    );

    await verifyEvents(
        branchId,

        updateFixture.id,

        [
            {
                operation: "CREATE",
                payload: updateFixture,
            },
            {
                operation: "UPDATE",
                payload: updateRace.winner,
            },
        ]
    );

    pass("Exactly one UPDATE succeeded");
    pass("Losing UPDATE rejected");
    pass("Winning amount preserved");
    pass("Version incremented only once");
    pass("No duplicate UPDATE event");

    /* ======================================
       TEST 3: CONCURRENT DELETE
    ====================================== */

    console.log(
        "\n--- TEST 3: DELETE VS DELETE ---"
    );

    const deleteFixture =
        await createFixture("DELETE");

    const deleteRace = await runRace(
        [
            () =>
                deleteBusinessRecordService(
                    deleteFixture.id,
                    {
                        expectedVersion: 1,
                    }
                ),

            () =>
                deleteBusinessRecordService(
                    deleteFixture.id,
                    {
                        expectedVersion: 1,
                    }
                ),
        ],

        [
            versionConflict,
            recordDeleted,
        ]
    );

    assert.equal(
        deleteRace.winner.version,
        2
    );

    assert.equal(
        deleteRace.winner.isDeleted,
        true
    );

    assert.ok(
        deleteRace.winner.deletedAt
    );

    await verifyRecord(
        deleteRace.winner
    );

    await verifyEvents(
        branchId,

        deleteFixture.id,

        [
            {
                operation: "CREATE",
                payload: deleteFixture,
            },
            {
                operation: "DELETE",
                payload: deleteRace.winner,
            },
        ]
    );

    pass("Exactly one DELETE succeeded");
    pass("Repeated concurrent DELETE rejected");
    pass("Only one DELETE event persisted");

    /* ======================================
       TEST 4: UPDATE VS DELETE
    ====================================== */

    console.log(
        "\n--- TEST 4: UPDATE VS DELETE ---"
    );

    const mixedFixture =
        await createFixture("MIXED");

    const mixedRace = await runRace(
        [
            () =>
                updateBusinessRecordService(
                    mixedFixture.id,
                    {
                        amount: "4500.00",

                        expectedVersion: 1,
                    }
                ),

            () =>
                deleteBusinessRecordService(
                    mixedFixture.id,
                    {
                        expectedVersion: 1,
                    }
                ),
        ],

        [
            versionConflict,
            recordDeleted,
        ]
    );

    const winningOperation: Operation =
        mixedRace.winnerIndex === 0
            ? "UPDATE"
            : "DELETE";

    assert.equal(
        mixedRace.winner.version,
        2
    );

    if (winningOperation === "UPDATE") {
        assert.equal(
            mixedRace.winner.isDeleted,
            false
        );

        assert.equal(
            mixedRace.winner.amount,
            "4500.00"
        );

        assert.equal(
            mixedRace.winner.deletedAt,
            null
        );
    } else {
        assert.equal(
            mixedRace.winner.isDeleted,
            true
        );

        assert.equal(
            mixedRace.winner.amount,
            "1500.00"
        );

        assert.ok(
            mixedRace.winner.deletedAt
        );
    }

    await verifyRecord(
        mixedRace.winner
    );

    await verifyEvents(
        branchId,

        mixedFixture.id,

        [
            {
                operation: "CREATE",
                payload: mixedFixture,
            },
            {
                operation: winningOperation,
                payload: mixedRace.winner,
            },
        ]
    );

    pass(`Winning operation: ${winningOperation}`);
    pass("Losing operation rejected");
    pass("No inconsistent record state");

    /* ======================================
       TEST 5: TEN CONCURRENT UPDATES
    ====================================== */

    console.log(
        "\n--- TEST 5: TEN CONCURRENT UPDATES ---"
    );

    const stressFixture =
        await createFixture("STRESS");

    const stressAmounts = Array.from(
        { length: 10 },

        (_, index) =>
            (2000 + index * 100)
                .toFixed(2)
    );

    const stressRace = await runRace(
        stressAmounts.map(
            (amount) =>
                () =>
                    updateBusinessRecordService(
                        stressFixture.id,
                        {
                            amount,

                            expectedVersion: 1,
                        }
                    )
        ),

        [versionConflict]
    );

    assert.equal(
        stressRace.rejectedCount,
        9
    );

    assert.equal(
        stressRace.winner.version,
        2
    );

    assert.equal(
        stressRace.winner.amount,

        stressAmounts[
            stressRace.winnerIndex
        ]
    );

    await verifyRecord(
        stressRace.winner
    );

    await verifyEvents(
        branchId,

        stressFixture.id,

        [
            {
                operation: "CREATE",
                payload: stressFixture,
            },
            {
                operation: "UPDATE",
                payload: stressRace.winner,
            },
        ]
    );

    pass("One of ten UPDATE operations succeeded");
    pass("Nine stale UPDATE operations rejected");
    pass("Version incremented only once");
    pass("Only one UPDATE event persisted");

    /* ======================================
       TEST 6: DIFFERENT RECORDS
    ====================================== */

    console.log(
        "\n--- TEST 6: INDEPENDENT RECORDS ---"
    );

    const independentA =
        await createFixture("INDEPENDENT-A");

    const independentB =
        await createFixture("INDEPENDENT-B");

    const independentResults =
        await Promise.allSettled([
            updateBusinessRecordService(
                independentA.id,
                {
                    amount: "6000.00",

                    expectedVersion: 1,
                }
            ),

            updateBusinessRecordService(
                independentB.id,
                {
                    amount: "7000.00",

                    expectedVersion: 1,
                }
            ),
        ]);

    const resultA =
        independentResults[0];

    const resultB =
        independentResults[1];

    assert.ok(
        resultA?.status === "fulfilled",
        "Independent record A must succeed"
    );

    assert.ok(
        resultB?.status === "fulfilled",
        "Independent record B must succeed"
    );

    const updatedA = resultA.value;
    const updatedB = resultB.value;

    assert.equal(updatedA.version, 2);
    assert.equal(updatedB.version, 2);

    assert.equal(updatedA.amount, "6000.00");
    assert.equal(updatedB.amount, "7000.00");

    await verifyRecord(updatedA);
    await verifyRecord(updatedB);

    await verifyEvents(
        branchId,

        independentA.id,

        [
            {
                operation: "CREATE",
                payload: independentA,
            },
            {
                operation: "UPDATE",
                payload: updatedA,
            },
        ]
    );

    await verifyEvents(
        branchId,

        independentB.id,

        [
            {
                operation: "CREATE",
                payload: independentB,
            },
            {
                operation: "UPDATE",
                payload: updatedB,
            },
        ]
    );

    pass("Both independent UPDATE operations succeeded");
    pass("No false version conflicts");
    pass("Independent outbox histories verified");

    /* ======================================
       TEST 7: RETRY WITH LATEST VERSION
    ====================================== */

    console.log(
        "\n--- TEST 7: RETRY AFTER CONFLICT ---"
    );

    const latest =
        await getBusinessRecordByIdService(
            updateFixture.id
        );

    assert.equal(latest.version, 2);

    const retried =
        await updateBusinessRecordService(
            latest.id,
            {
                amount: "8500.00",

                expectedVersion:
                    latest.version,
            }
        );

    assert.equal(retried.version, 3);
    assert.equal(retried.amount, "8500.00");

    await verifyRecord(retried);

    await verifyEvents(
        branchId,

        updateFixture.id,

        [
            {
                operation: "CREATE",
                payload: updateFixture,
            },
            {
                operation: "UPDATE",
                payload: updateRace.winner,
            },
            {
                operation: "UPDATE",
                payload: retried,
            },
        ]
    );

    pass("Latest version retrieved");
    pass("Retry with latest version succeeded");
    pass("Version incremented to 3");
    pass("Complete outbox history preserved");

    /* ======================================
       FINAL DATABASE VERIFICATION
    ====================================== */

    console.log(
        "\n--- FINAL VERIFICATION ---"
    );

    const records =
        await prisma.businessRecord.findMany({
            where: {
                branchId,

                referenceNumber: {
                    startsWith: prefix,
                },
            },
        });

    assert.equal(
        records.length,
        7,
        "Expected seven test records"
    );

    const events =
        await prisma.syncOutbox.findMany({
            where: {
                branchId,

                entityType: "BUSINESS_RECORD",

                payload: {
                    path: ["referenceNumber"],

                    string_starts_with: prefix,
                },
            },
        });

    assert.equal(
        events.length,
        14,
        "Expected fourteen successful outbox events"
    );

    const recordIds = new Set(
        records.map(
            (record) => record.id
        )
    );

    for (const event of events) {
        assert.ok(
            recordIds.has(event.entityId),

            "Orphaned outbox event detected"
        );
    }

    const createCount = events.filter(
        (event) =>
            event.operation === "CREATE"
    ).length;

    const updateCount = events.filter(
        (event) =>
            event.operation === "UPDATE"
    ).length;

    const deleteCount = events.filter(
        (event) =>
            event.operation === "DELETE"
    ).length;

    assert.equal(createCount, 7);

    assert.equal(
        updateCount,

        winningOperation === "UPDATE"
            ? 6
            : 5
    );

    assert.equal(
        deleteCount,

        winningOperation === "DELETE"
            ? 2
            : 1
    );

    pass("Exactly seven business records persisted");
    pass("Exactly fourteen outbox events persisted");
    pass("No orphaned outbox events");
    pass("Final operation counts verified");

    console.table(
        records.map((record) => ({
            referenceNumber:
                record.referenceNumber,

            amount:
                record.amount.toFixed(2),

            version: record.version,

            isDeleted: record.isDeleted,
        }))
    );

    console.log(
        "\n========================================"
    );

    console.log(
        "BUSINESS RECORD CONCURRENCY TEST PASSED"
    );

    console.log(
        "========================================"
    );

    console.log(
        JSON.stringify(
            {
                branchId,

                prefix,

                businessRecords:
                    records.length,

                outboxEvents:
                    events.length,

                createEvents: createCount,

                updateEvents: updateCount,

                deleteEvents: deleteCount,

                rejectedConcurrentOperations: 13,

                mixedRaceWinner:
                    winningOperation,

                stressTest: {
                    attempted: 10,
                    successful: 1,
                    rejected: 9,
                },
            },
            null,
            2
        )
    );
}

/* ==========================================
   EXECUTE TEST
========================================== */

main()
    .catch((error: unknown) => {
        console.error(
            "\nBusiness record concurrency test failed:",
            error
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });