import { randomUUID } from "node:crypto";

import {
    businessRecordPayloadSchema,
} from "@repo/shared";

import { prisma } from "@/lib/database/prisma";

import { appConfig } from "@/config/app.config";

import { AppError } from "@/errors/app-error";

import { ErrorCodes } from "@/errors/error-codes";

import {
    createBusinessRecordService,
    updateBusinessRecordService,
    deleteBusinessRecordService,
} from "@/modules/business-record/business-record.service";

/* =========================
   TEST ASSERTION
========================= */

function assert(
    condition: unknown,
    message: string
): asserts condition {
    if (!condition) {
        throw new Error(message);
    }
}

/* =========================
   EXPECT APPLICATION ERROR
========================= */

async function expectAppError(
    operation: () => Promise<unknown>,
    expectedCode: string
): Promise<void> {
    try {
        await operation();
    } catch (error) {
        if (
            error instanceof AppError &&
            error.code === expectedCode
        ) {
            console.log(
                `Correctly rejected: ${expectedCode}`
            );

            return;
        }

        throw error;
    }

    throw new Error(
        `Expected application error: ${expectedCode}`
    );
}

/* =========================
   TEST BUSINESS RECORD DELETE
========================= */

async function main(): Promise<void> {
    console.log(
        "========================================"
    );

    console.log(
        "BUSINESS RECORD DELETE TEST"
    );

    console.log(
        "========================================"
    );

    console.log(
        "Application mode:",
        appConfig.mode
    );

    console.log(
        "Branch ID:",
        appConfig.branch.id
    );

    /* =========================
       CREATE INITIAL RECORD
    ========================= */

    const originalRecord =
        await createBusinessRecordService({
            referenceNumber:
                `TEST-DELETE-${randomUUID()}`,

            description:
                "Original business record",

            amount: "1500.00",
        });

    assert(
        originalRecord.version === 1,
        "Original version must be 1"
    );

    console.log(
        "\nCREATE completed:",
        JSON.stringify(originalRecord, null, 2)
    );

    /* =========================
       UPDATE RECORD
    ========================= */

    const updatedRecord =
        await updateBusinessRecordService(
            originalRecord.id,
            {
                description:
                    "Updated business record",

                amount: "2500.00",

                expectedVersion: 1,
            }
        );

    assert(
        updatedRecord.version === 2,
        "Updated version must be 2"
    );

    console.log(
        "\nUPDATE completed:",
        JSON.stringify(updatedRecord, null, 2)
    );

    /* =========================
       REJECT STALE DELETE
    ========================= */

    await expectAppError(
        () =>
            deleteBusinessRecordService(
                originalRecord.id,
                {
                    expectedVersion: 1,
                }
            ),

        ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT
    );

    /* =========================
       DELETE RECORD
    ========================= */

    const deletedRecord =
        await deleteBusinessRecordService(
            originalRecord.id,
            {
                expectedVersion: 2,
            }
        );

    console.log(
        "\nDELETE completed:",
        JSON.stringify(deletedRecord, null, 2)
    );

    /* =========================
       VERIFY DELETED PAYLOAD
    ========================= */

    assert(
        deletedRecord.id === originalRecord.id,
        "Record ID must remain unchanged"
    );

    assert(
        deletedRecord.branchId ===
            originalRecord.branchId,
        "Branch ID must remain unchanged"
    );

    assert(
        deletedRecord.referenceNumber ===
            originalRecord.referenceNumber,
        "Reference number must remain unchanged"
    );

    assert(
        deletedRecord.version === 3,
        "Deleted record version must be 3"
    );

    assert(
        deletedRecord.isDeleted === true,
        "Record must be marked as deleted"
    );

    assert(
        deletedRecord.deletedAt !== null,
        "Deletion timestamp is required"
    );

    assert(
        deletedRecord.deletedAt ===
            deletedRecord.updatedAt,
        "Deletion and update timestamps must match"
    );

    assert(
        deletedRecord.amount === "2500.00",
        "Deletion must preserve the amount"
    );

    assert(
        deletedRecord.description ===
            updatedRecord.description,
        "Deletion must preserve the description"
    );

    assert(
        deletedRecord.createdAt ===
            originalRecord.createdAt,
        "Creation timestamp must remain unchanged"
    );

    /* =========================
       REJECT REPEATED DELETE
    ========================= */

    await expectAppError(
        () =>
            deleteBusinessRecordService(
                originalRecord.id,
                {
                    expectedVersion: 3,
                }
            ),

        ErrorCodes.BUSINESS_RECORD_DELETED
    );

    /* =========================
       REJECT UPDATE AFTER DELETE
    ========================= */

    await expectAppError(
        () =>
            updateBusinessRecordService(
                originalRecord.id,
                {
                    amount: "9999.00",

                    expectedVersion: 3,
                }
            ),

        ErrorCodes.BUSINESS_RECORD_DELETED
    );

    /* =========================
       REJECT REFERENCE REUSE
    ========================= */

    await expectAppError(
        () =>
            createBusinessRecordService({
                referenceNumber:
                    originalRecord.referenceNumber,

                description:
                    "Attempted reference reuse",

                amount: "100.00",
            }),

        ErrorCodes.BUSINESS_RECORD_ALREADY_EXISTS
    );

    /* =========================
       VERIFY PHYSICAL RECORD
    ========================= */

    const savedRecord =
        await prisma.businessRecord.findUnique({
            where: {
                id: originalRecord.id,
            },
        });

    assert(
        savedRecord,
        "Soft-deleted record must remain in database"
    );

    assert(
        savedRecord.isDeleted,
        "Database record must be marked deleted"
    );

    assert(
        savedRecord.version === 3,
        "Database version must remain 3"
    );

    assert(
        savedRecord.deletedAt?.toISOString() ===
            deletedRecord.deletedAt,
        "Database deletion timestamp mismatch"
    );

    assert(
        savedRecord.amount.toFixed(2) === "2500.00",
        "Rejected operations must not change the amount"
    );

    /* =========================
       VERIFY OUTBOX EVENTS
    ========================= */

    const events =
        await prisma.syncOutbox.findMany({
            where: {
                branchId: originalRecord.branchId,

                entityType: "BUSINESS_RECORD",

                entityId: originalRecord.id,
            },
        });

    assert(
        events.length === 3,
        "Expected exactly three outbox events"
    );

    const createEvent =
        events.find(
            (event) =>
                event.operation === "CREATE"
        );

    const updateEvent =
        events.find(
            (event) =>
                event.operation === "UPDATE"
        );

    const deleteEvent =
        events.find(
            (event) =>
                event.operation === "DELETE"
        );

    assert(
        createEvent,
        "CREATE event was not found"
    );

    assert(
        updateEvent,
        "UPDATE event was not found"
    );

    assert(
        deleteEvent,
        "DELETE event was not found"
    );

    /* =========================
       VERIFY BASE VERSIONS
    ========================= */

    assert(
        createEvent.baseVersion === null,
        "CREATE baseVersion must be null"
    );

    assert(
        updateEvent.baseVersion === 1,
        "UPDATE baseVersion must be 1"
    );

    assert(
        deleteEvent.baseVersion === 2,
        "DELETE baseVersion must be 2"
    );

    /* =========================
       VALIDATE EVENT PAYLOADS
    ========================= */

    const createPayload =
        businessRecordPayloadSchema.parse(
            createEvent.payload
        );

    const updatePayload =
        businessRecordPayloadSchema.parse(
            updateEvent.payload
        );

    const deletePayload =
        businessRecordPayloadSchema.parse(
            deleteEvent.payload
        );

    assert(
        createPayload.version === 1 &&
        createPayload.amount === "1500.00" &&
        !createPayload.isDeleted &&
        createPayload.deletedAt === null,

        "CREATE payload must remain unchanged"
    );

    assert(
        updatePayload.version === 2 &&
        updatePayload.amount === "2500.00" &&
        !updatePayload.isDeleted &&
        updatePayload.deletedAt === null,

        "UPDATE payload must remain unchanged"
    );

    assert(
        deletePayload.version === 3 &&
        deletePayload.amount === "2500.00" &&
        deletePayload.isDeleted &&
        deletePayload.deletedAt ===
            deletedRecord.deletedAt,

        "DELETE payload is invalid"
    );

    /* =========================
       VERIFY EVENT IDENTITY
    ========================= */

    const eventIds = new Set(
        events.map((event) => event.id)
    );

    assert(
        eventIds.size === 3,
        "Every event must have a unique ID"
    );

    for (const event of events) {
        assert(
            event.status === "PENDING",
            "All events must remain PENDING"
        );

        assert(
            event.attempts === 0,
            "Pending event attempts must be zero"
        );

        assert(
            event.syncedAt === null,
            "Pending events must not be synchronized"
        );
    }

    /* =========================
       DISPLAY EVENT HISTORY
    ========================= */

    console.table([
        {
            operation: createEvent.operation,

            baseVersion: createEvent.baseVersion,

            version: createPayload.version,

            amount: createPayload.amount,

            isDeleted: createPayload.isDeleted,

            status: createEvent.status,
        },
        {
            operation: updateEvent.operation,

            baseVersion: updateEvent.baseVersion,

            version: updatePayload.version,

            amount: updatePayload.amount,

            isDeleted: updatePayload.isDeleted,

            status: updateEvent.status,
        },
        {
            operation: deleteEvent.operation,

            baseVersion: deleteEvent.baseVersion,

            version: deletePayload.version,

            amount: deletePayload.amount,

            isDeleted: deletePayload.isDeleted,

            status: deleteEvent.status,
        },
    ]);

    console.log(
        "\n========================================"
    );

    console.log(
        "BUSINESS RECORD DELETE TEST PASSED"
    );

    console.log(
        "========================================"
    );
}

/* =========================
   EXECUTE TEST
========================= */

main()
    .catch((error: unknown) => {
        console.error(
            "Business record delete test failed:",
            error
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });