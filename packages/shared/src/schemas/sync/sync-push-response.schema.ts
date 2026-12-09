import { z } from "zod";

import {
    businessRecordVersionSchema,
} from "./business-record.schema";

import {
    SYNC_PUSH_MAX_BATCH_SIZE,
} from "./sync-push.schema";

/* =========================
   ACKNOWLEDGMENT STATUS
========================= */

export const syncPushAckStatusSchema = z.enum([
    "APPLIED",
    "DUPLICATE",
    "CONFLICT",
    "REJECTED",
    "RETRYABLE_ERROR",
]);

/* =========================
   ACKNOWLEDGMENT ERROR CODES
========================= */

export const syncPushErrorCodeSchema = z.enum([
    "INVALID_PAYLOAD",
    "UNSUPPORTED_SCHEMA_VERSION",
    "UNSUPPORTED_ENTITY_TYPE",

    "BRANCH_ACCESS_DENIED",
    "ENTITY_OWNERSHIP_MISMATCH",

    "ENTITY_NOT_FOUND",
    "ENTITY_ALREADY_EXISTS",
    "ENTITY_DELETED",

    "VERSION_CONFLICT",
    "REFERENCE_CONFLICT",
    "EVENT_ID_CONFLICT",

    "DEPENDENCY_NOT_READY",
    "DATABASE_UNAVAILABLE",
    "TRANSACTION_FAILED",
    "INTERNAL_ERROR",
]);

/* =========================
   BASE ACKNOWLEDGMENT
========================= */

const syncPushAckBaseSchema = z.object({
    eventId: z.uuid(),

    entityType: z.literal("BUSINESS_RECORD"),

    entityId: z.uuid(),
});

/* =========================
   APPLIED ACKNOWLEDGMENT
========================= */

export const syncPushAppliedAckSchema =
    syncPushAckBaseSchema.extend({
        status: z.literal("APPLIED"),

        appliedVersion:
            businessRecordVersionSchema,

        processedAt: z.iso.datetime(),
    }).strict();

/* =========================
   DUPLICATE ACKNOWLEDGMENT
========================= */

export const syncPushDuplicateAckSchema =
    syncPushAckBaseSchema.extend({
        status: z.literal("DUPLICATE"),

        processedAt: z.iso.datetime(),
    }).strict();

/* =========================
   CONFLICT ACKNOWLEDGMENT
========================= */

export const syncPushConflictAckSchema =
    syncPushAckBaseSchema.extend({
        status: z.literal("CONFLICT"),

        conflictId: z.uuid(),

        centralVersion:
            businessRecordVersionSchema.nullable(),

        code: z.enum([
            "VERSION_CONFLICT",
            "REFERENCE_CONFLICT",
            "ENTITY_ALREADY_EXISTS",
            "ENTITY_DELETED",
        ]),

        message: z.string().min(1).max(1000),

        processedAt: z.iso.datetime(),
    }).strict();

/* =========================
   REJECTED ACKNOWLEDGMENT
========================= */

export const syncPushRejectedAckSchema =
    syncPushAckBaseSchema.extend({
        status: z.literal("REJECTED"),

        code: z.enum([
            "INVALID_PAYLOAD",
            "UNSUPPORTED_SCHEMA_VERSION",
            "UNSUPPORTED_ENTITY_TYPE",
            "BRANCH_ACCESS_DENIED",
            "ENTITY_OWNERSHIP_MISMATCH",
            "EVENT_ID_CONFLICT",
            "ENTITY_NOT_FOUND",
        ]),

        message: z.string().min(1).max(1000),

        processedAt: z.iso.datetime(),
    }).strict();

/* =========================
   RETRYABLE ACKNOWLEDGMENT
========================= */

export const syncPushRetryableAckSchema =
    syncPushAckBaseSchema.extend({
        status: z.literal("RETRYABLE_ERROR"),

        code: z.enum([
            "DEPENDENCY_NOT_READY",
            "DATABASE_UNAVAILABLE",
            "TRANSACTION_FAILED",
            "INTERNAL_ERROR",
        ]),

        message: z.string().min(1).max(1000),

        processedAt: z.iso.datetime(),
    }).strict();

/* =========================
   ACKNOWLEDGMENT UNION
========================= */

export const syncPushAckSchema =
    z.discriminatedUnion("status", [
        syncPushAppliedAckSchema,
        syncPushDuplicateAckSchema,
        syncPushConflictAckSchema,
        syncPushRejectedAckSchema,
        syncPushRetryableAckSchema,
    ]);

/* =========================
   PUSH RESPONSE SUMMARY
========================= */

export const syncPushSummarySchema = z.object({
    total: z.number().int()
        .min(1)
        .max(SYNC_PUSH_MAX_BATCH_SIZE),

    applied: z.number().int().nonnegative(),

    duplicate: z.number().int().nonnegative(),

    conflict: z.number().int().nonnegative(),

    rejected: z.number().int().nonnegative(),

    retryable: z.number().int().nonnegative(),
}).strict();

/* =========================
   PUSH RESPONSE
========================= */

export const syncPushResponseSchema = z
    .object({
        branchId: z.uuid(),

        acknowledgments: z
            .array(syncPushAckSchema)
            .min(1)
            .max(SYNC_PUSH_MAX_BATCH_SIZE),

        summary: syncPushSummarySchema,

        serverTime: z.iso.datetime(),
    })
    .strict()
    .superRefine((response, ctx) => {
        const eventIds = new Set<string>();

        const actualSummary = {
            total: response.acknowledgments.length,

            applied: 0,
            duplicate: 0,
            conflict: 0,
            rejected: 0,
            retryable: 0,
        };

        response.acknowledgments.forEach(
            (ack, index) => {
                const eventId =
                    ack.eventId.toLowerCase();

                if (eventIds.has(eventId)) {
                    ctx.addIssue({
                        code: "custom",
                        path: [
                            "acknowledgments",
                            index,
                            "eventId",
                        ],
                        message:
                            "Duplicate acknowledgment event ID",
                    });
                }

                eventIds.add(eventId);

                switch (ack.status) {
                    case "APPLIED":
                        actualSummary.applied++;
                        break;

                    case "DUPLICATE":
                        actualSummary.duplicate++;
                        break;

                    case "CONFLICT":
                        actualSummary.conflict++;
                        break;

                    case "REJECTED":
                        actualSummary.rejected++;
                        break;

                    case "RETRYABLE_ERROR":
                        actualSummary.retryable++;
                        break;
                }
            }
        );

        /* =========================
           SUMMARY VALIDATION
        ========================= */

        const summaryKeys = [
            "total",
            "applied",
            "duplicate",
            "conflict",
            "rejected",
            "retryable",
        ] as const;

        for (const key of summaryKeys) {
            if (
                response.summary[key] !==
                actualSummary[key]
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: ["summary", key],
                    message:
                        `Summary ${key} does not match acknowledgments`,
                });
            }
        }
    });

/* =========================
   TYPES
========================= */

export type SyncPushAckStatus = z.infer<
    typeof syncPushAckStatusSchema
>;

export type SyncPushErrorCode = z.infer<
    typeof syncPushErrorCodeSchema
>;

export type SyncPushAppliedAck = z.infer<
    typeof syncPushAppliedAckSchema
>;

export type SyncPushDuplicateAck = z.infer<
    typeof syncPushDuplicateAckSchema
>;

export type SyncPushConflictAck = z.infer<
    typeof syncPushConflictAckSchema
>;

export type SyncPushRejectedAck = z.infer<
    typeof syncPushRejectedAckSchema
>;

export type SyncPushRetryableAck = z.infer<
    typeof syncPushRetryableAckSchema
>;

export type SyncPushAck = z.infer<
    typeof syncPushAckSchema
>;

export type SyncPushSummary = z.infer<
    typeof syncPushSummarySchema
>;

export type SyncPushResponse = z.infer<
    typeof syncPushResponseSchema
>;