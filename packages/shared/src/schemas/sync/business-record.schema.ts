import { z } from "zod";

/* =========================
   BUSINESS RECORD AMOUNT
========================= */

export const businessRecordAmountSchema = z
    .string()
    .regex(
        /^(?:0|[1-9]\d{0,12})\.\d{2}$/,
        "Amount must be a valid decimal with two decimal places"
    );

/* =========================
   BUSINESS RECORD VERSION
========================= */

export const businessRecordVersionSchema = z
    .number()
    .int()
    .min(1)
    .max(2147483647);

/* =========================
   BUSINESS RECORD PAYLOAD
========================= */

export const businessRecordPayloadSchema = z
    .object({
        id: z.uuid(),

        branchId: z.uuid(),

        referenceNumber: z
            .string()
            .min(1)
            .max(100)
            .refine(
                (value) => value === value.trim(),
                "Reference number must not contain surrounding whitespace"
            ),

        description: z
            .string()
            .min(1)
            .max(5000),

        amount: businessRecordAmountSchema,

        version: businessRecordVersionSchema,

        isDeleted: z.boolean(),

        deletedAt: z.iso.datetime().nullable(),

        createdAt: z.iso.datetime(),

        updatedAt: z.iso.datetime(),
    })
    .strict()
    .superRefine((data, ctx) => {
        /* =========================
           DELETION VALIDATION
        ========================= */

        if (data.isDeleted && data.deletedAt === null) {
            ctx.addIssue({
                code: "custom",
                path: ["deletedAt"],
                message:
                    "Deleted records must have a deletion timestamp",
            });
        }

        if (!data.isDeleted && data.deletedAt !== null) {
            ctx.addIssue({
                code: "custom",
                path: ["deletedAt"],
                message:
                    "Active records must not have a deletion timestamp",
            });
        }

        /* =========================
           TIMESTAMP VALIDATION
        ========================= */

        const createdAt = Date.parse(data.createdAt);
        const updatedAt = Date.parse(data.updatedAt);

        if (updatedAt < createdAt) {
            ctx.addIssue({
                code: "custom",
                path: ["updatedAt"],
                message:
                    "Updated timestamp cannot precede creation timestamp",
            });
        }

        if (data.deletedAt !== null) {
            const deletedAt = Date.parse(data.deletedAt);

            if (
                deletedAt < createdAt ||
                deletedAt > updatedAt
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: ["deletedAt"],
                    message:
                        "Deletion timestamp must be between creation and update timestamps",
                });
            }
        }
    });

/* =========================
   TYPES
========================= */

export type BusinessRecordPayload = z.infer<
    typeof businessRecordPayloadSchema
>;

export type BusinessRecordAmount = z.infer<
    typeof businessRecordAmountSchema
>;

export type BusinessRecordVersion = z.infer<
    typeof businessRecordVersionSchema
>;