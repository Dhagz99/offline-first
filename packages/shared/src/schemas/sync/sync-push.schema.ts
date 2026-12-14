import { z } from "zod";

import {
    businessRecordPayloadSchema,
    businessRecordVersionSchema,
} from "./business-record.schema";

/* =========================
   PUSH CONFIGURATION
========================= */

export const SYNC_PUSH_MAX_BATCH_SIZE = 100;

export const SYNC_PUSH_SCHEMA_VERSION = 1;

/* =========================
   SYNCHRONIZATION OPERATION
========================= */

export const syncPushOperationSchema = z.enum([
    "CREATE",
    "UPDATE",
    "DELETE",
]);

/* =========================
   BUSINESS RECORD EVENT
========================= */

export const businessRecordPushEventSchema = z
    .object({
        eventId: z.uuid(),

        branchId: z.uuid(),

        entityType: z.literal("BUSINESS_RECORD"),

        entityId: z.uuid(),

        operation: syncPushOperationSchema,

        schemaVersion: z.literal(
            SYNC_PUSH_SCHEMA_VERSION
        ),

        baseVersion: businessRecordVersionSchema
            .nullable(),

        payload: businessRecordPayloadSchema,

        createdAt: z.iso.datetime(),
    })
    .strict()
    .superRefine((event, ctx) => {
        /* =========================
           ENTITY ID VALIDATION
        ========================= */

        if (event.entityId !== event.payload.id) {
            ctx.addIssue({
                code: "custom",
                path: ["entityId"],
                message:
                    "Entity ID must match the payload record ID",
            });
        }

        /* =========================
           BRANCH ID VALIDATION
        ========================= */

        if (
            event.branchId !==
            event.payload.branchId
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["branchId"],
                message:
                    "Branch ID must match the payload branch ID",
            });
        }

        /* =========================
           CREATE VALIDATION
        ========================= */

        if (event.operation === "CREATE") {
            if (event.baseVersion !== null) {
                ctx.addIssue({
                    code: "custom",
                    path: ["baseVersion"],
                    message:
                        "CREATE events must have a null base version",
                });
            }

            if (event.payload.version !== 1) {
                ctx.addIssue({
                    code: "custom",
                    path: ["payload", "version"],
                    message:
                        "CREATE events must start at version 1",
                });
            }

            if (event.payload.isDeleted) {
                ctx.addIssue({
                    code: "custom",
                    path: ["payload", "isDeleted"],
                    message:
                        "CREATE events cannot contain deleted records",
                });
            }
        }

        /* =========================
           UPDATE / DELETE VERSION
        ========================= */

        if (
            event.operation === "UPDATE" ||
            event.operation === "DELETE"
        ) {
            if (event.baseVersion === null) {
                ctx.addIssue({
                    code: "custom",
                    path: ["baseVersion"],
                    message:
                        "UPDATE and DELETE events require a base version",
                });
            } else if (
                event.payload.version !==
                event.baseVersion + 1
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: ["payload", "version"],
                    message:
                        "Entity version must equal base version plus one",
                });
            }
        }

        /* =========================
           UPDATE VALIDATION
        ========================= */

        if (
            event.operation === "UPDATE" &&
            event.payload.isDeleted
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["payload", "isDeleted"],
                message:
                    "UPDATE events cannot contain deleted records",
            });
        }

        /* =========================
           DELETE VALIDATION
        ========================= */

        if (
            event.operation === "DELETE" &&
            !event.payload.isDeleted
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["payload", "isDeleted"],
                message:
                    "DELETE events must contain a deleted record",
            });
        }
    });

/* =========================
   PUSH EVENT SCHEMA
========================= */

export const syncPushEventSchema =
    businessRecordPushEventSchema;

/* =========================
   PUSH REQUEST SCHEMA
========================= */

export const syncPushRequestSchema = z
    .object({
        branchId: z.uuid(),

        events: z
            .array(syncPushEventSchema)
            .min(1)
            .max(SYNC_PUSH_MAX_BATCH_SIZE),
    })
    .strict()
    .superRefine((request, ctx) => {
        const eventIds = new Set<string>();

        request.events.forEach((event, index) => {
            /* =========================
               BATCH BRANCH VALIDATION
            ========================= */

            if (
                event.branchId !==
                request.branchId
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: [
                        "events",
                        index,
                        "branchId",
                    ],
                    message:
                        "Event branch ID must match the request branch ID",
                });
            }

            /* =========================
               DUPLICATE EVENT VALIDATION
            ========================= */

            const eventId =
                event.eventId.toLowerCase();

            if (eventIds.has(eventId)) {
                ctx.addIssue({
                    code: "custom",
                    path: [
                        "events",
                        index,
                        "eventId",
                    ],
                    message:
                        "Duplicate event ID in push request",
                });
            }

            eventIds.add(eventId);
        });
    });

/* =========================
   TYPES
========================= */

export type SyncPushOperation = z.infer<
    typeof syncPushOperationSchema
>;

export type BusinessRecordPushEvent = z.infer<
    typeof businessRecordPushEventSchema
>;

export type SyncPushEvent = z.infer<
    typeof syncPushEventSchema
>;

export type SyncPushRequest = z.infer<
    typeof syncPushRequestSchema
>;