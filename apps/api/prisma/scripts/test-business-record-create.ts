import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/database/prisma";

import { appConfig } from "@/config/app.config";

import {
    createBusinessRecordService,
} from "@/modules/business-record/business-record.service";

/* =========================
   TEST BUSINESS RECORD CREATE
========================= */

async function main(): Promise<void> {
    console.log(
        "========================================"
    );

    console.log(
        "BUSINESS RECORD CREATION TEST"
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

    const referenceNumber =
        `TEST-BR-${randomUUID()}`;

    /* =========================
       CREATE RECORD
    ========================= */

    const record =
        await createBusinessRecordService({
            referenceNumber,

            description:
                "Transactional outbox creation test",

            amount: "1500.00",
        });

    console.log(
        "\nCreated business record:"
    );

    console.log(
        JSON.stringify(record, null, 2)
    );

    /* =========================
       VERIFY DATABASE RECORD
    ========================= */

    const savedRecord =
        await prisma.businessRecord.findUnique({
            where: {
                id: record.id,
            },
        });

    if (!savedRecord) {
        throw new Error(
            "Business record was not persisted"
        );
    }

    /* =========================
       VERIFY OUTBOX EVENT
    ========================= */

    const events =
        await prisma.syncOutbox.findMany({
            where: {
                entityType: "BUSINESS_RECORD",

                entityId: record.id,
            },
        });

    if (events.length !== 1) {
        throw new Error(
            "Expected exactly one outbox event"
        );
    }

    const event = events[0];

    if (!event) {
        throw new Error(
            "Outbox event was not found"
        );
    }

    if (event.status !== "PENDING") {
        throw new Error(
            "Outbox event must have PENDING status"
        );
    }

    if (event.operation !== "CREATE") {
        throw new Error(
            "Expected CREATE operation"
        );
    }

    if (event.baseVersion !== null) {
        throw new Error(
            "CREATE baseVersion must be null"
        );
    }

    if (event.branchId !== record.branchId) {
        throw new Error(
            "Outbox branch ID mismatch"
        );
    }

    console.log(
        "\nCreated outbox event:"
    );

    console.log(
        JSON.stringify(event, null, 2)
    );

    console.log(
        "\n========================================"
    );

    console.log(
        "BUSINESS RECORD CREATION TEST PASSED"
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
            "Business record creation test failed:",
            error
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });