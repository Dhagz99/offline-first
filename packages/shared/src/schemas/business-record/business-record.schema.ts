import { z } from "zod";

import {
    businessRecordAmountSchema,
    businessRecordPayloadSchema,
    businessRecordVersionSchema,
} from "../sync/business-record.schema";

/* =========================
   CONFIGURATION
========================= */

export const BUSINESS_RECORD_MAX_PAGE_SIZE = 100;

export const BUSINESS_RECORD_DEFAULT_PAGE_SIZE = 10;

export const BUSINESS_RECORD_MAX_OFFSET = 1_000_000;

/* =========================
   REFERENCE NUMBER
========================= */

export const businessRecordReferenceNumberSchema = z
    .string()
    .trim()
    .min(1, "Reference number is required")
    .max(
        100,
        "Reference number must not exceed 100 characters"
    );

/* =========================
   DESCRIPTION
========================= */

export const businessRecordDescriptionSchema = z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(
        5000,
        "Description must not exceed 5000 characters"
    );

/* =========================
   ROUTE PARAMETER
========================= */

export const businessRecordParamsSchema = z
    .object({
        id: z.uuid(),
    })
    .strict();

/* =========================
   CREATE BUSINESS RECORD
========================= */

export const createBusinessRecordSchema = z
    .object({
        referenceNumber:
            businessRecordReferenceNumberSchema,

        description:
            businessRecordDescriptionSchema,

        amount:
            businessRecordAmountSchema,
    })
    .strict();

/* =========================
   UPDATE BUSINESS RECORD
========================= */

export const updateBusinessRecordSchema = z
    .object({
        referenceNumber:
            businessRecordReferenceNumberSchema
                .optional(),

        description:
            businessRecordDescriptionSchema
                .optional(),

        amount:
            businessRecordAmountSchema
                .optional(),

        expectedVersion:
            businessRecordVersionSchema,
    })
    .strict()
    .superRefine((data, ctx) => {
        const hasChanges =
            data.referenceNumber !== undefined ||
            data.description !== undefined ||
            data.amount !== undefined;

        if (!hasChanges) {
            ctx.addIssue({
                code: "custom",

                path: [],

                message:
                    "At least one field must be provided for update",
            });
        }
    });

/* =========================
   DELETE BUSINESS RECORD
========================= */

export const deleteBusinessRecordSchema = z
    .object({
        expectedVersion:
            businessRecordVersionSchema,
    })
    .strict();

/* =========================
   RECORD STATUS FILTER
========================= */

export const businessRecordStatusFilterSchema =
    z.enum([
        "ALL",
        "ACTIVE",
        "DELETED",
    ]);

/* =========================
   SORT CONFIGURATION
========================= */

export const businessRecordSortBySchema =
    z.enum([
        "createdAt",
        "updatedAt",
        "referenceNumber",
        "amount",
    ]);

export const businessRecordSortOrderSchema =
    z.enum([
        "asc",
        "desc",
    ]);

/* =========================
   LIST BUSINESS RECORDS
========================= */

export const businessRecordQuerySchema = z
    .object({
        page: z.coerce
            .number()
            .int()
            .min(1)
            .max(Number.MAX_SAFE_INTEGER)
            .default(1),

        limit: z.coerce
            .number()
            .int()
            .min(1)
            .max(BUSINESS_RECORD_MAX_PAGE_SIZE)
            .default(
                BUSINESS_RECORD_DEFAULT_PAGE_SIZE
            ),

        search: z
            .string()
            .trim()
            .max(100)
            .optional(),

        status:
            businessRecordStatusFilterSchema
                .default("ACTIVE"),

        sortBy:
            businessRecordSortBySchema
                .default("createdAt"),

        sortOrder:
            businessRecordSortOrderSchema
                .default("desc"),
    })
    .strict();


    /* =========================
   PAGINATION METADATA
========================= */

export const businessRecordPaginationSchema = z
    .object({
        page: z
            .number()
            .int()
            .min(1),

        limit: z
            .number()
            .int()
            .min(1)
            .max(BUSINESS_RECORD_MAX_PAGE_SIZE),

        total: z
            .number()
            .int()
            .nonnegative(),

        totalPages: z
            .number()
            .int()
            .nonnegative(),

        hasNextPage: z.boolean(),

        hasPreviousPage: z.boolean(),
    })
    .strict();

/* =========================
   LIST BUSINESS RECORD RESULT
========================= */

export const businessRecordListResultSchema = z
    .object({
        data: z.array(
            businessRecordPayloadSchema
        ),

        pagination:
            businessRecordPaginationSchema,
    })
    .strict();

/* =========================
   TYPES
========================= */

export type BusinessRecordParams = z.infer<
    typeof businessRecordParamsSchema
>;

export type CreateBusinessRecordInput = z.infer<
    typeof createBusinessRecordSchema
>;

export type UpdateBusinessRecordInput = z.infer<
    typeof updateBusinessRecordSchema
>;

export type DeleteBusinessRecordInput = z.infer<
    typeof deleteBusinessRecordSchema
>;

export type BusinessRecordStatusFilter = z.infer<
    typeof businessRecordStatusFilterSchema
>;

export type BusinessRecordSortBy = z.infer<
    typeof businessRecordSortBySchema
>;

export type BusinessRecordSortOrder = z.infer<
    typeof businessRecordSortOrderSchema
>;

export type BusinessRecordQuery = z.infer<
    typeof businessRecordQuerySchema
>;

export type BusinessRecordQueryInput = z.input<
    typeof businessRecordQuerySchema
>;


export type BusinessRecordPagination = z.infer<
    typeof businessRecordPaginationSchema
>;

export type BusinessRecordListResult = z.infer<
    typeof businessRecordListResultSchema
>;