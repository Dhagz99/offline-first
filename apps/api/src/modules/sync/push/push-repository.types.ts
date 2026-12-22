import type {
    SyncPushEvent,
} from "@repo/shared";

import type {
    BusinessRecord,
} from "../../../../generated/prisma/client";

import type {
    PushConflictDecision,
} from "./push-conflict.types";

/* ==========================================
   PUSH EVENT OPERATION TYPES
========================================== */

export type CreatePushBusinessRecordEvent =
    SyncPushEvent & {
        operation: "CREATE";

        baseVersion: null;
    };

export type UpdatePushBusinessRecordEvent =
    SyncPushEvent & {
        operation: "UPDATE";

        baseVersion: number;
    };

export type DeletePushBusinessRecordEvent =
    SyncPushEvent & {
        operation: "DELETE";

        baseVersion: number;
    };

/* ==========================================
   BUSINESS RECORD LOOKUP
========================================== */

export interface PushBusinessRecordLookup {

    branchId: string;

    entityId: string;
}

/* ==========================================
   BUSINESS RECORD REFERENCE LOOKUP
========================================== */

export interface PushBusinessRecordReferenceLookup {

    branchId: string;

    referenceNumber: string;
}

/* ==========================================
   CREATE INBOX EVENT
========================================== */

export interface CreatePushInboxEventInput {

    event: SyncPushEvent;

    payloadHash: string;
}

/* ==========================================
   CREATE SYNCHRONIZATION CONFLICT
========================================== */

export interface CreatePushConflictInput {

    event: SyncPushEvent;

    payloadHash: string;

    decision: PushConflictDecision;

    centralRecord: BusinessRecord;
}