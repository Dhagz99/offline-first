import type {
    SyncPushEvent,
} from "@repo/shared";

/* =========================
   OUTBOX EVENT INPUT
========================= */

export type CreateOutboxEventInput = Pick<
    SyncPushEvent,
    | "entityType"
    | "entityId"
    | "operation"
    | "baseVersion"
    | "payload"
>;