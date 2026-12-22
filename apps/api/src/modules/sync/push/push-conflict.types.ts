import type {
    SyncPushEvent,
    SyncPushConflictAck,
    SyncPushRetryableAck,
} from "@repo/shared";

/* ==========================================
   CONFLICT CODE
========================================== */

export type PushConflictCode =
    SyncPushConflictAck["code"];

/* ==========================================
   RETRYABLE DEPENDENCY CODE
========================================== */

export type PushDependencyCode = Extract<
    SyncPushRetryableAck["code"],
    "DEPENDENCY_NOT_READY"
>;

/* ==========================================
   CURRENT BUSINESS RECORD STATE
========================================== */

export interface PushConflictRecordState {

    id: string;

    version: number;

    isDeleted: boolean;
}

/* ==========================================
   CLASSIFICATION INPUT
========================================== */

export interface PushConflictClassificationInput {

    event: SyncPushEvent;

    currentRecord:
        PushConflictRecordState | null;

    existingReference?:
        PushConflictRecordState | null;
}

/* ==========================================
   PROCEED DECISION
========================================== */

export interface PushProceedDecision {

    status: "PROCEED";
}

/* ==========================================
   CONFLICT DECISION
========================================== */

export interface PushConflictDecision {

    status: "CONFLICT";

    code: PushConflictCode;

    message: string;

    centralVersion: number;

    conflictingRecordId: string;
}

/* ==========================================
   RETRYABLE DECISION
========================================== */

export interface PushRetryableDecision {

    status: "RETRYABLE_ERROR";

    code: PushDependencyCode;

    message: string;
}

/* ==========================================
   CLASSIFICATION RESULT
========================================== */

export type PushConflictClassification =
    | PushProceedDecision
    | PushConflictDecision
    | PushRetryableDecision;