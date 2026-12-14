import assert from "node:assert/strict";

import {
    businessRecordPayloadSchema,
    type BusinessRecordPayload,
} from "@repo/shared";

import { prisma } from "@/lib/database/prisma";
import { appConfig } from "@/config/app.config";

import {
    createBusinessRecordService,
    updateBusinessRecordService,
    deleteBusinessRecordService,
    getBusinessRecordByIdService,
} from "@/modules/business-record/business-record.service";

/* ==========================================
   TEST CONFIGURATION
========================================== */

const PREFIX = "TEST-OFFLINE-PERSISTENCE-001";

const REFERENCES = {
    active: `${PREFIX}-ACTIVE`,
    deleted: `${PREFIX}-DELETED`,
    continued: `${PREFIX}-CONTINUED`,
} as const;

type TestMode =
    | "prepare"
    | "verify"
    | "continue";

type Operation =
    | "CREATE"
    | "UPDATE"
    | "DELETE";

type ExpectedEvent = {
    operation: Operation;
    version: number;
    baseVersion: number | null;
    amount: string;
    isDeleted: boolean;
};

/* ==========================================
   LOGGER
========================================== */

function pass(message: string): void {
    console.log(`[PASS] ${message}`);
}

/* ==========================================
   TEST MODE
========================================== */

function getTestMode(): TestMode {
    const mode = process.argv[2];

    if (
        mode !== "prepare" &&
        mode !== "verify" &&
        mode !== "continue"
    ) {
        throw new Error(
            "Invalid test mode. Use prepare, verify, or continue."
        );
    }

    return mode;
}

/* ==========================================
   VALIDATE DEVELOPMENT ENVIRONMENT
========================================== */

async function validateEnvironment(): Promise<string> {
    assert.equal(
        appConfig.isBranch,
        true,
        "Offline persistence tests require BRANCH mode"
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
   FIND EXISTING TEST RECORD
========================================== */

async function findTestRecord(
    branchId: string,
    referenceNumber: string
): Promise<BusinessRecordPayload> {
    const record =
        await prisma.businessRecord.findUnique({
            where: {
                branchId_referenceNumber: {
                    branchId,
                    referenceNumber,
                },
            },
        });

    assert.ok(
        record,
        `Missing test record: ${referenceNumber}`
    );

    return getBusinessRecordByIdService(
        record.id
    );
}

/* ==========================================
   VERIFY BUSINESS RECORD
========================================== */

function verifyRecord(
    record: BusinessRecordPayload,
    expected: {
        branchId: string;
        amount: string;
        version: number;
        isDeleted: boolean;
    }
): void {
    assert.equal(
        record.branchId,
        expected.branchId
    );

    assert.equal(
        record.amount,
        expected.amount
    );

    assert.equal(
        record.version,
        expected.version
    );

    assert.equal(
        record.isDeleted,
        expected.isDeleted
    );

    if (expected.isDeleted) {
        assert.ok(record.deletedAt);
    } else {
        assert.equal(
            record.deletedAt,
            null
        );
    }

    pass(
        `Record verified: ${record.referenceNumber}`
    );
}

/* ==========================================
   VERIFY OUTBOX HISTORY
========================================== */

async function verifyEvents(
    branchId: string,
    record: BusinessRecordPayload,
    expectedEvents: ExpectedEvent[]
): Promise<void> {
    const events =
        await prisma.syncOutbox.findMany({
            where: {
                branchId,

                entityType: "BUSINESS_RECORD",

                entityId: record.id,
            },
        });

    assert.equal(
        events.length,
        expectedEvents.length,
        "Unexpected outbox event count"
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
        index < expectedEvents.length;
        index++
    ) {
        const actual =
            orderedEvents[index];

        const expected =
            expectedEvents[index];

        assert.ok(actual);
        assert.ok(expected);

        assert.equal(
            actual.event.operation,
            expected.operation
        );

        assert.equal(
            actual.event.baseVersion,
            expected.baseVersion
        );

        assert.equal(
            actual.payload.version,
            expected.version
        );

        assert.equal(
            actual.payload.amount,
            expected.amount
        );

        assert.equal(
            actual.payload.isDeleted,
            expected.isDeleted
        );

        assert.equal(
            actual.payload.id,
            record.id
        );

        assert.equal(
            actual.payload.branchId,
            branchId
        );

        assert.equal(
            actual.payload.referenceNumber,
            record.referenceNumber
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
    }

    const latest =
        orderedEvents.at(-1);

    assert.ok(latest);

    assert.deepEqual(
        latest.payload,
        record,
        "Latest outbox payload must match persisted record"
    );

    assert.equal(
        new Set(
            events.map(
                (event) => event.id
            )
        ).size,
        events.length
    );

    console.table(
        orderedEvents.map(
            ({ event, payload }) => ({
                eventId: event.id,
                operation: event.operation,
                baseVersion: event.baseVersion,
                version: payload.version,
                amount: payload.amount,
                isDeleted: payload.isDeleted,
                status: event.status,
            })
        )
    );

    pass(
        `Outbox history verified: ${record.referenceNumber}`
    );
}

/* ==========================================
   PREPARE OFFLINE RECORDS
========================================== */

async function prepare(
    branchId: string
): Promise<void> {
    const existingCount =
        await prisma.businessRecord.count({
            where: {
                branchId,

                referenceNumber: {
                    in: Object.values(
                        REFERENCES
                    ),
                },
            },
        });

    assert.equal(
        existingCount,
        0,
        "Test records already exist. Use verify or a new test prefix."
    );

    /* CREATE ACTIVE RECORD */

    const active =
        await createBusinessRecordService({
            referenceNumber:
                REFERENCES.active,

            description:
                "Offline persistence active record",

            amount: "1000.00",
        });

    assert.equal(active.version, 1);

    pass("Offline CREATE succeeded");

    /* UPDATE ACTIVE RECORD */

    const updated =
        await updateBusinessRecordService(
            active.id,
            {
                amount: "2500.00",

                expectedVersion: 1,
            }
        );

    assert.equal(updated.version, 2);

    pass("Offline UPDATE succeeded");

    /* CREATE SECOND RECORD */

    const deletable =
        await createBusinessRecordService({
            referenceNumber:
                REFERENCES.deleted,

            description:
                "Offline persistence deleted record",

            amount: "1500.00",
        });

    /* SOFT DELETE SECOND RECORD */

    const deleted =
        await deleteBusinessRecordService(
            deletable.id,
            {
                expectedVersion: 1,
            }
        );

    assert.equal(deleted.version, 2);

    assert.equal(
        deleted.isDeleted,
        true
    );

    pass("Offline DELETE succeeded");

    await verify(branchId);
}

/* ==========================================
   VERIFY PERSISTED STATE
========================================== */

async function verify(
    branchId: string
): Promise<void> {
    const active =
        await findTestRecord(
            branchId,
            REFERENCES.active
        );

    const deleted =
        await findTestRecord(
            branchId,
            REFERENCES.deleted
        );

    const continuedExists =
        await prisma.businessRecord.findUnique({
            where: {
                branchId_referenceNumber: {
                    branchId,

                    referenceNumber:
                        REFERENCES.continued,
                },
            },
        });

    const hasContinued =
        continuedExists !== null;

    /* VERIFY ACTIVE RECORD */

    verifyRecord(active, {
        branchId,

        amount: hasContinued
            ? "3500.00"
            : "2500.00",

        version: hasContinued
            ? 3
            : 2,

        isDeleted: false,
    });

    const activeEvents: ExpectedEvent[] = [
        {
            operation: "CREATE",
            version: 1,
            baseVersion: null,
            amount: "1000.00",
            isDeleted: false,
        },
        {
            operation: "UPDATE",
            version: 2,
            baseVersion: 1,
            amount: "2500.00",
            isDeleted: false,
        },
    ];

    if (hasContinued) {
        activeEvents.push({
            operation: "UPDATE",
            version: 3,
            baseVersion: 2,
            amount: "3500.00",
            isDeleted: false,
        });
    }

    await verifyEvents(
        branchId,
        active,
        activeEvents
    );

    /* VERIFY DELETED RECORD */

    verifyRecord(deleted, {
        branchId,
        amount: "1500.00",
        version: 2,
        isDeleted: true,
    });

    await verifyEvents(
        branchId,
        deleted,
        [
            {
                operation: "CREATE",
                version: 1,
                baseVersion: null,
                amount: "1500.00",
                isDeleted: false,
            },
            {
                operation: "DELETE",
                version: 2,
                baseVersion: 1,
                amount: "1500.00",
                isDeleted: true,
            },
        ]
    );

    /* VERIFY POST-RESTART RECORD */

    if (hasContinued) {
        const continued =
            await findTestRecord(
                branchId,
                REFERENCES.continued
            );

        verifyRecord(continued, {
            branchId,
            amount: "5000.00",
            version: 1,
            isDeleted: false,
        });

        await verifyEvents(
            branchId,
            continued,
            [
                {
                    operation: "CREATE",
                    version: 1,
                    baseVersion: null,
                    amount: "5000.00",
                    isDeleted: false,
                },
            ]
        );
    }

    /* VERIFY TOTAL RECORD COUNT */

    const records =
        await prisma.businessRecord.findMany({
            where: {
                branchId,

                referenceNumber: {
                    in: Object.values(
                        REFERENCES
                    ),
                },
            },
        });

    assert.equal(
        records.length,
        hasContinued ? 3 : 2
    );

    /* VERIFY TOTAL EVENT COUNT */

    const events =
        await prisma.syncOutbox.findMany({
            where: {
                branchId,

                entityType: "BUSINESS_RECORD",

                payload: {
                    path: ["referenceNumber"],

                    string_starts_with: PREFIX,
                },
            },
        });

    assert.equal(
        events.length,
        hasContinued ? 6 : 4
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

    pass("Business record count verified");
    pass("Outbox event count verified");
    pass("Record versions verified");
    pass("No orphaned outbox events");
    pass("Pending events preserved");

    console.log(
        JSON.stringify(
            {
                branchId,

                prefix: PREFIX,

                stage: hasContinued
                    ? "CONTINUED"
                    : "PREPARED",

                businessRecords:
                    records.length,

                outboxEvents:
                    events.length,

                pendingEvents:
                    events.filter(
                        (event) =>
                            event.status === "PENDING"
                    ).length,

                activeRecords:
                    records.filter(
                        (record) =>
                            !record.isDeleted
                    ).length,

                deletedRecords:
                    records.filter(
                        (record) =>
                            record.isDeleted
                    ).length,
            },
            null,
            2
        )
    );
}

/* ==========================================
   CONTINUE AFTER RESTART
========================================== */

async function continueOffline(
    branchId: string
): Promise<void> {
    await verify(branchId);

    const existing =
        await prisma.businessRecord.findUnique({
            where: {
                branchId_referenceNumber: {
                    branchId,

                    referenceNumber:
                        REFERENCES.continued,
                },
            },
        });

    assert.equal(
        existing,
        null,
        "Continue stage already executed"
    );

    const active =
        await findTestRecord(
            branchId,
            REFERENCES.active
        );

    assert.equal(active.version, 2);

    const updated =
        await updateBusinessRecordService(
            active.id,
            {
                amount: "3500.00",

                expectedVersion:
                    active.version,
            }
        );

    assert.equal(updated.version, 3);

    pass("Post-restart offline UPDATE succeeded");

    const created =
        await createBusinessRecordService({
            referenceNumber:
                REFERENCES.continued,

            description:
                "Created after PostgreSQL restart",

            amount: "5000.00",
        });

    assert.equal(created.version, 1);

    pass("Post-restart offline CREATE succeeded");

    await verify(branchId);
}

/* ==========================================
   MAIN
========================================== */

async function main(): Promise<void> {
    const mode = getTestMode();

    console.log(
        "========================================"
    );

    console.log(
        "BUSINESS RECORD OFFLINE PERSISTENCE TEST"
    );

    console.log(
        "========================================"
    );

    console.log("Test mode:", mode);

    const branchId =
        await validateEnvironment();

    switch (mode) {
        case "prepare":
            await prepare(branchId);
            break;

        case "verify":
            await verify(branchId);
            break;

        case "continue":
            await continueOffline(branchId);
            break;
    }

    console.log(
        "========================================"
    );

    console.log(
        `OFFLINE PERSISTENCE ${mode.toUpperCase()} PASSED`
    );

    console.log(
        "========================================"
    );
}

/* ==========================================
   EXECUTE TEST
========================================== */

main()
    .catch((error: unknown) => {
        console.error(
            "Offline persistence test failed:",
            error
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });