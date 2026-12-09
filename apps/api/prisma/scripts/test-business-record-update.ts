import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/database/prisma";

import { appConfig } from "@/config/app.config";

import { AppError } from "@/errors/app-error";

import { ErrorCodes } from "@/errors/error-codes";

import {
    createBusinessRecordService,
    updateBusinessRecordService,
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
   TEST BUSINESS RECORD UPDATE
========================= */

async function main(): Promise<void> {
    console.log(
        "========================================"
    );

    console.log(
        "BUSINESS RECORD UPDATE TEST"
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
                `TEST-UPDATE-${randomUUID()}`,

            description:
                "Original business record",

            amount: "1500.00",
        });

    console.log(
        "\nOriginal record:",
        JSON.stringify(originalRecord, null, 2)
    );

    assert(
        originalRecord.version === 1,
        "Original record must have version 1"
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

                expectedVersion:
                    originalRecord.version,
            }
        );

    console.log(
        "\nUpdated record:",
        JSON.stringify(updatedRecord, null, 2)
    );

    assert(
        updatedRecord.id === originalRecord.id,
        "Record ID must remain unchanged"
    );

    assert(
        updatedRecord.branchId ===
            originalRecord.branchId,
        "Branch ID must remain unchanged"
    );

    assert(
        updatedRecord.version === 2,
        "Updated record must have version 2"
    );

    assert(
        updatedRecord.amount === "2500.00",
        "Updated amount is incorrect"
    );

    assert(
        updatedRecord.description ===
            "Updated business record",
        "Updated description is incorrect"
    );

    assert(
        updatedRecord.referenceNumber ===
            originalRecord.referenceNumber,
        "Reference number must remain unchanged"
    );

    assert(
        updatedRecord.createdAt ===
            originalRecord.createdAt,
        "Creation timestamp must remain unchanged"
    );

    assert(
        !updatedRecord.isDeleted,
        "Updated record must remain active"
    );

    /* =========================
       TEST STALE VERSION
    ========================= */

    let staleVersionRejected = false;

    try {
        await updateBusinessRecordService(
            originalRecord.id,
            {
                amount: "9999.00",

                expectedVersion: 1,
            }
        );
    } catch (error) {
        if (
            error instanceof AppError &&
            error.code ===
                ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT
        ) {
            staleVersionRejected = true;

            console.log(
                "\nStale version correctly rejected:",
                error.message
            );
        } else {
            throw error;
        }
    }

    assert(
        staleVersionRejected,
        "Stale version update must be rejected"
    );

    /* =========================
       VERIFY DATABASE RECORD
    ========================= */

    const savedRecord =
        await prisma.businessRecord.findUnique({
            where: {
                id: originalRecord.id,
            },
        });

    assert(
        savedRecord,
        "Business record was not found"
    );

    assert(
        savedRecord.version === 2,
        "Database version must remain 2"
    );

    assert(
        savedRecord.amount.toFixed(2) === "2500.00",
        "Rejected update must not change the amount"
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

            orderBy: {
                createdAt: "asc",
            },
        });

    assert(
        events.length === 2,
        "Expected exactly two outbox events"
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

    assert(
        createEvent,
        "CREATE event was not found"
    );

    assert(
        updateEvent,
        "UPDATE event was not found"
    );

    assert(
        createEvent.baseVersion === null,
        "CREATE baseVersion must be null"
    );

    assert(
        updateEvent.baseVersion === 1,
        "UPDATE baseVersion must be 1"
    );

    assert(
        createEvent.status === "PENDING",
        "CREATE event must remain PENDING"
    );

    assert(
        updateEvent.status === "PENDING",
        "UPDATE event must remain PENDING"
    );

    /* =========================
       VERIFY EVENT PAYLOADS
    ========================= */

    const createPayload =
        createEvent.payload;

    const updatePayload =
        updateEvent.payload;

    assert(
        createPayload !== null &&
        typeof createPayload === "object" &&
        !Array.isArray(createPayload),
        "Invalid CREATE payload"
    );

    assert(
        updatePayload !== null &&
        typeof updatePayload === "object" &&
        !Array.isArray(updatePayload),
        "Invalid UPDATE payload"
    );

    assert(
        createPayload.version === 1,
        "CREATE payload version must remain 1"
    );

    assert(
        createPayload.amount === "1500.00",
        "CREATE payload must retain its original amount"
    );

    assert(
        updatePayload.version === 2,
        "UPDATE payload version must be 2"
    );

    assert(
        updatePayload.amount === "2500.00",
        "UPDATE payload amount must be 2500.00"
    );

    assert(
        createEvent.id !== updateEvent.id,
        "Each operation must have a unique event ID"
    );

    console.log(
        "\nOutbox events:",
        JSON.stringify(events, null, 2)
    );

    console.log(
        "\n========================================"
    );

    console.log(
        "BUSINESS RECORD UPDATE TEST PASSED"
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
            "Business record update test failed:",
            error
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });