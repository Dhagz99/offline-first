import type {
    BusinessRecord,
} from "../../../generated/prisma/client";

import {
    businessRecordPayloadSchema,
    type BusinessRecordPayload,
} from "@repo/shared";

/* =========================
   MAP BUSINESS RECORD
========================= */

export function mapBusinessRecordPayload(
    record: BusinessRecord
): BusinessRecordPayload {
    return businessRecordPayloadSchema.parse({
        id: record.id,

        branchId: record.branchId,

        referenceNumber: record.referenceNumber,

        description: record.description,

        amount: record.amount.toFixed(2),

        version: record.version,

        isDeleted: record.isDeleted,

        deletedAt:
            record.deletedAt?.toISOString() ?? null,

        createdAt:
            record.createdAt.toISOString(),

        updatedAt:
            record.updatedAt.toISOString(),
    });
}

/* =========================
   MAP BUSINESS RECORD LIST
========================= */

export function mapBusinessRecordPayloadList(
    records: BusinessRecord[]
): BusinessRecordPayload[] {
    return records.map(mapBusinessRecordPayload);
}