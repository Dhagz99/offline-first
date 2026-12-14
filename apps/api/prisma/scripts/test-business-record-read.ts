import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/database/prisma";

import { appConfig } from "@/config/app.config";

import { AppError } from "@/errors/app-error";

import { ErrorCodes } from "@/errors/error-codes";

import {
    createBusinessRecordService,
    deleteBusinessRecordService,
    listBusinessRecordsService,
    getBusinessRecordByIdService,
} from "@/modules/business-record/business-record.service";

import assert from "node:assert/strict";

async function main() {
    console.log("========================================");
    console.log("BUSINESS RECORD READ TEST");
    console.log("Mode:", appConfig.mode);
    console.log("Branch:", appConfig.branch.code);
    console.log("========================================");

    /* =========================
       VALIDATE BRANCH MODE
    ========================= */

    assert.equal(
        appConfig.isBranch,
        true,
        "Test requires BRANCH mode"
    );

    const branchId = appConfig.branch.id;

    assert.ok(
        branchId,
        "Branch ID must be configured"
    );

    const prefix = `TEST-READ-${randomUUID()}`;

    /* =========================
       CREATE TEST FIXTURES
    ========================= */

    const first =
        await createBusinessRecordService({
            referenceNumber: `${prefix}-001`,
            description: `${prefix} First record`,
            amount: "1000.00",
        });

    const second =
        await createBusinessRecordService({
            referenceNumber: `${prefix}-002`,
            description: `${prefix} Second record`,
            amount: "2000.00",
        });

    const third =
        await createBusinessRecordService({
            referenceNumber: `${prefix}-003`,
            description: `${prefix} Third record`,
            amount: "3000.00",
        });

    const fourth =
        await createBusinessRecordService({
            referenceNumber: `${prefix}-004`,
            description: `${prefix} Fourth record`,
            amount: "4000.00",
        });

    const deleted =
        await deleteBusinessRecordService(
            fourth.id,
            {
                expectedVersion: fourth.version,
            }
        );

    assert.equal(deleted.isDeleted, true);

    console.log("[PASS] Test fixtures created");

    const outboxBefore =
        await prisma.syncOutbox.count({
            where: {
                branchId,
            },
        });

    /* =========================
       TEST ACTIVE RECORDS
    ========================= */

    const active =
        await listBusinessRecordsService({
            search: prefix,
            status: "ACTIVE",
        });

    assert.equal(active.data.length, 3);
    assert.equal(active.pagination.total, 3);

    assert.ok(
        active.data.every(
            (record) => !record.isDeleted
        )
    );

    console.log("[PASS] Active record filtering");

    /* =========================
       TEST DELETED RECORDS
    ========================= */

    const deletedRecords =
        await listBusinessRecordsService({
            search: prefix,
            status: "DELETED",
        });

    assert.equal(deletedRecords.data.length, 1);
    assert.equal(deletedRecords.data[0]?.id, fourth.id);
    assert.equal(
        deletedRecords.data[0]?.isDeleted,
        true
    );

    console.log("[PASS] Deleted record filtering");

    /* =========================
       TEST ALL RECORDS
    ========================= */

    const all =
        await listBusinessRecordsService({
            search: prefix,
            status: "ALL",
        });

    assert.equal(all.pagination.total, 4);
    assert.equal(all.data.length, 4);

    console.log("[PASS] All record filtering");

    /* =========================
       TEST FIRST PAGE
    ========================= */

    const pageOne =
        await listBusinessRecordsService({
            search: prefix,
            status: "ALL",
            page: 1,
            limit: 2,
            sortBy: "amount",
            sortOrder: "asc",
        });

    assert.equal(pageOne.data.length, 2);
    assert.equal(pageOne.pagination.total, 4);
    assert.equal(pageOne.pagination.totalPages, 2);
    assert.equal(pageOne.pagination.hasNextPage, true);
    assert.equal(
        pageOne.pagination.hasPreviousPage,
        false
    );

    assert.equal(pageOne.data[0]?.id, first.id);
    assert.equal(pageOne.data[1]?.id, second.id);

    console.log("[PASS] First page pagination");

    /* =========================
       TEST SECOND PAGE
    ========================= */

    const pageTwo =
        await listBusinessRecordsService({
            search: prefix,
            status: "ALL",
            page: 2,
            limit: 2,
            sortBy: "amount",
            sortOrder: "asc",
        });

    assert.equal(pageTwo.data.length, 2);
    assert.equal(pageTwo.pagination.totalPages, 2);
    assert.equal(pageTwo.pagination.hasNextPage, false);
    assert.equal(
        pageTwo.pagination.hasPreviousPage,
        true
    );

    assert.equal(pageTwo.data[0]?.id, third.id);
    assert.equal(pageTwo.data[1]?.id, fourth.id);

    console.log("[PASS] Second page pagination");

    /* =========================
       TEST OUT OF RANGE PAGE
    ========================= */

    const outOfRange =
        await listBusinessRecordsService({
            search: prefix,
            status: "ALL",
            page: 3,
            limit: 2,
        });

    assert.equal(outOfRange.data.length, 0);
    assert.equal(outOfRange.pagination.total, 4);
    assert.equal(outOfRange.pagination.totalPages, 2);

    console.log("[PASS] Out-of-range page");

    /* =========================
       TEST DESCENDING SORT
    ========================= */

    const descending =
        await listBusinessRecordsService({
            search: prefix,
            status: "ALL",
            sortBy: "amount",
            sortOrder: "desc",
        });

    assert.equal(
        descending.data[0]?.amount,
        "4000.00"
    );

    assert.equal(
        descending.data[3]?.amount,
        "1000.00"
    );

    console.log("[PASS] Descending amount sorting");

    /* =========================
       TEST CASE INSENSITIVE SEARCH
    ========================= */

    const caseInsensitive =
        await listBusinessRecordsService({
            search: prefix.toLowerCase(),
            status: "ALL",
        });

    assert.equal(
        caseInsensitive.pagination.total,
        4
    );

    console.log("[PASS] Case-insensitive search");

    /* =========================
       TEST DESCRIPTION SEARCH
    ========================= */

    const descriptionSearch =
        await listBusinessRecordsService({
            search: `${prefix} Second record`,
        });

    assert.equal(
        descriptionSearch.pagination.total,
        1
    );

    assert.equal(
        descriptionSearch.data[0]?.id,
        second.id
    );

    console.log("[PASS] Description search");

    /* =========================
       TEST DEFAULT ACTIVE STATUS
    ========================= */

    const defaultStatus =
        await listBusinessRecordsService({
            search: prefix,
        });

    assert.equal(
        defaultStatus.pagination.total,
        3
    );

    assert.equal(
        defaultStatus.pagination.page,
        1
    );

    assert.equal(
        defaultStatus.pagination.limit,
        10
    );

    console.log("[PASS] Default query configuration");

    /* =========================
       TEST EMPTY SEARCH RESULT
    ========================= */

    const empty =
        await listBusinessRecordsService({
            search: randomUUID(),
        });

    assert.equal(empty.data.length, 0);
    assert.equal(empty.pagination.total, 0);
    assert.equal(empty.pagination.totalPages, 0);
    assert.equal(empty.pagination.hasNextPage, false);
    assert.equal(
        empty.pagination.hasPreviousPage,
        false
    );

    console.log("[PASS] Empty search result");

    /* =========================
       TEST RECORD DETAIL
    ========================= */

    const detail =
        await getBusinessRecordByIdService(
            first.id
        );

    assert.equal(detail.id, first.id);
    assert.equal(detail.branchId, branchId);
    assert.equal(detail.amount, "1000.00");
    assert.equal(detail.version, 1);

    console.log("[PASS] Business record detail");

    /* =========================
       TEST DELETED RECORD DETAIL
    ========================= */

    const deletedDetail =
        await getBusinessRecordByIdService(
            fourth.id
        );

    assert.equal(deletedDetail.isDeleted, true);
    assert.equal(deletedDetail.version, 2);
    assert.ok(deletedDetail.deletedAt);

    console.log("[PASS] Deleted record detail");

    /* =========================
       TEST INVALID RECORD ID
    ========================= */

    await assert.rejects(
        () =>
            getBusinessRecordByIdService(
                "invalid-uuid"
            ),

        (error: unknown) =>
            error instanceof AppError &&
            error.code === ErrorCodes.VALIDATION_ERROR
    );

    console.log("[PASS] Invalid record ID rejected");

    /* =========================
       TEST MISSING RECORD
    ========================= */

    await assert.rejects(
        () =>
            getBusinessRecordByIdService(
                randomUUID()
            ),

        (error: unknown) =>
            error instanceof AppError &&
            error.code ===
                ErrorCodes.BUSINESS_RECORD_NOT_FOUND
    );

    console.log("[PASS] Missing record rejected");

    /* =========================
       TEST INVALID PAGE
    ========================= */

    await assert.rejects(
        () =>
            listBusinessRecordsService({
                page: 0,
            }),

        (error: unknown) =>
            error instanceof AppError &&
            error.code === ErrorCodes.VALIDATION_ERROR
    );

    console.log("[PASS] Invalid page rejected");

    /* =========================
       TEST INVALID LIMIT
    ========================= */

    await assert.rejects(
        () =>
            listBusinessRecordsService({
                limit: 101,
            }),

        (error: unknown) =>
            error instanceof AppError &&
            error.code === ErrorCodes.VALIDATION_ERROR
    );

    console.log("[PASS] Invalid limit rejected");

    /* =========================
       TEST EXCESSIVE OFFSET
    ========================= */

    await assert.rejects(
        () =>
            listBusinessRecordsService({
                page: 1_000_001,
                limit: 100,
            }),

        (error: unknown) =>
            error instanceof AppError &&
            error.code === ErrorCodes.VALIDATION_ERROR
    );

    console.log("[PASS] Excessive offset rejected");

    /* =========================
       TEST BRANCH ISOLATION
    ========================= */

    assert.ok(
        all.data.every(
            (record) =>
                record.branchId === branchId
        )
    );

    console.log("[PASS] Returned branch ownership");

    /* =========================
       VERIFY NO NEW OUTBOX EVENTS
    ========================= */

    const outboxAfter =
        await prisma.syncOutbox.count({
            where: {
                branchId,
            },
        });

    assert.equal(
        outboxAfter,
        outboxBefore,
        "Read operations must not create outbox events"
    );

    console.log("[PASS] No additional outbox events");

    /* =========================
       DISPLAY TEST SUMMARY
    ========================= */

    console.log("========================================");
    console.log("BUSINESS RECORD READ TEST PASSED");
    console.log("========================================");

    console.log(
        JSON.stringify(
            {
                branchId,
                prefix,
                firstPage: pageOne.pagination,
                secondPage: pageTwo.pagination,
                outboxBefore,
                outboxAfter,
            },
            null,
            2
        )
    );
}

main()
    .catch((error: unknown) => {
        console.error(
            "Business record read test failed:",
            error
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });