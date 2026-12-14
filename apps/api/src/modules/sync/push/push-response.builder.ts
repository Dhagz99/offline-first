import {
    syncPushAppliedAckSchema,
    syncPushDuplicateAckSchema,
    syncPushConflictAckSchema,
    syncPushRejectedAckSchema,
    syncPushRetryableAckSchema,
    syncPushResponseSchema,

    type SyncPushEvent,
    type SyncPushRequest,
    type SyncPushAck,
    type SyncPushAppliedAck,
    type SyncPushDuplicateAck,
    type SyncPushConflictAck,
    type SyncPushRejectedAck,
    type SyncPushRetryableAck,
    type SyncPushSummary,
    type SyncPushResponse,
} from "@repo/shared";

/* ==========================================
   ACKNOWLEDGMENT INPUT TYPES
========================================== */

export type ConflictAckInput = Pick<
    SyncPushConflictAck,
    "conflictId" |
    "centralVersion" |
    "code" |
    "message"
>;

export type RejectedAckInput = Pick<
    SyncPushRejectedAck,
    "code" |
    "message"
>;

export type RetryableAckInput = Pick<
    SyncPushRetryableAck,
    "code" |
    "message"
>;

/* ==========================================
   BASE ACKNOWLEDGMENT
========================================== */

function createAckBase(
    event: SyncPushEvent,
    processedAt: Date
) {
    return {
        eventId: event.eventId,

        entityType: event.entityType,

        entityId: event.entityId,

        processedAt:
            processedAt.toISOString(),
    };
}

/* ==========================================
   APPLIED ACKNOWLEDGMENT
========================================== */

export function createAppliedAck(
    event: SyncPushEvent,

    appliedVersion: number,

    processedAt: Date = new Date()
): SyncPushAppliedAck {

    if (
        appliedVersion !==
        event.payload.version
    ) {
        throw new Error(
            "Applied version must match the event payload version"
        );
    }

    return syncPushAppliedAckSchema.parse({
        ...createAckBase(
            event,
            processedAt
        ),

        status: "APPLIED",

        appliedVersion,
    });
}

/* ==========================================
   DUPLICATE ACKNOWLEDGMENT
========================================== */

export function createDuplicateAck(
    event: SyncPushEvent,

    processedAt: Date = new Date()
): SyncPushDuplicateAck {

    return syncPushDuplicateAckSchema.parse({
        ...createAckBase(
            event,
            processedAt
        ),

        status: "DUPLICATE",
    });
}

/* ==========================================
   CONFLICT ACKNOWLEDGMENT
========================================== */

export function createConflictAck(
    event: SyncPushEvent,

    input: ConflictAckInput,

    processedAt: Date = new Date()
): SyncPushConflictAck {

    return syncPushConflictAckSchema.parse({
        ...createAckBase(
            event,
            processedAt
        ),

        status: "CONFLICT",

        conflictId:
            input.conflictId,

        centralVersion:
            input.centralVersion,

        code:
            input.code,

        message:
            input.message,
    });
}

/* ==========================================
   REJECTED ACKNOWLEDGMENT
========================================== */

export function createRejectedAck(
    event: SyncPushEvent,

    input: RejectedAckInput,

    processedAt: Date = new Date()
): SyncPushRejectedAck {

    return syncPushRejectedAckSchema.parse({
        ...createAckBase(
            event,
            processedAt
        ),

        status: "REJECTED",

        code:
            input.code,

        message:
            input.message,
    });
}

/* ==========================================
   RETRYABLE ACKNOWLEDGMENT
========================================== */

export function createRetryableAck(
    event: SyncPushEvent,

    input: RetryableAckInput,

    processedAt: Date = new Date()
): SyncPushRetryableAck {

    return syncPushRetryableAckSchema.parse({
        ...createAckBase(
            event,
            processedAt
        ),

        status: "RETRYABLE_ERROR",

        code:
            input.code,

        message:
            input.message,
    });
}

/* ==========================================
   RESPONSE SUMMARY
========================================== */

function buildPushSummary(
    acknowledgments: readonly SyncPushAck[]
): SyncPushSummary {

    const summary: SyncPushSummary = {
        total: acknowledgments.length,

        applied: 0,

        duplicate: 0,

        conflict: 0,

        rejected: 0,

        retryable: 0,
    };

    for (const ack of acknowledgments) {
        switch (ack.status) {
            case "APPLIED":
                summary.applied++;
                break;

            case "DUPLICATE":
                summary.duplicate++;
                break;

            case "CONFLICT":
                summary.conflict++;
                break;

            case "REJECTED":
                summary.rejected++;
                break;

            case "RETRYABLE_ERROR":
                summary.retryable++;
                break;
        }
    }

    return summary;
}

/* ==========================================
   VERIFY AND ORDER ACKNOWLEDGMENTS
========================================== */

function orderPushAcknowledgments(
    request: SyncPushRequest,

    acknowledgments: readonly SyncPushAck[]
): SyncPushAck[] {

    /* ==========================================
       1. VERIFY ACKNOWLEDGMENT COUNT
    ========================================== */

    if (
        acknowledgments.length !==
        request.events.length
    ) {
        throw new Error(
            "Acknowledgment count must match submitted event count"
        );
    }

    /* ==========================================
       2. INDEX ACKNOWLEDGMENTS
    ========================================== */

    const acknowledgmentMap =
        new Map<string, SyncPushAck>();

    for (const ack of acknowledgments) {
        const key =
            ack.eventId.toLowerCase();

        if (acknowledgmentMap.has(key)) {
            throw new Error(
                `Duplicate acknowledgment for event ${ack.eventId}`
            );
        }

        acknowledgmentMap.set(
            key,
            ack
        );
    }

    /* ==========================================
       3. MATCH ORIGINAL REQUEST EVENTS
    ========================================== */

    const orderedAcknowledgments:
        SyncPushAck[] = [];

    for (const event of request.events) {
        const key =
            event.eventId.toLowerCase();

        const ack =
            acknowledgmentMap.get(key);

        if (!ack) {
            throw new Error(
                `Missing acknowledgment for event ${event.eventId}`
            );
        }

        /* ==========================================
           4. VERIFY EVENT IDENTITY
        ========================================== */

        if (
            ack.eventId !== event.eventId ||
            ack.entityId !== event.entityId ||
            ack.entityType !== event.entityType
        ) {
            throw new Error(
                `Acknowledgment identity mismatch for event ${event.eventId}`
            );
        }

        /* ==========================================
           5. VERIFY APPLIED VERSION
        ========================================== */

        if (
            ack.status === "APPLIED" &&
            ack.appliedVersion !==
                event.payload.version
        ) {
            throw new Error(
                `Acknowledgment version mismatch for event ${event.eventId}`
            );
        }

        orderedAcknowledgments.push(ack);

        acknowledgmentMap.delete(key);
    }

    /* ==========================================
       6. REJECT UNEXPECTED ACKNOWLEDGMENTS
    ========================================== */

    if (acknowledgmentMap.size > 0) {
        throw new Error(
            "Unexpected synchronization acknowledgments"
        );
    }

    return orderedAcknowledgments;
}

/* ==========================================
   BUILD FINAL PUSH RESPONSE
========================================== */

export function buildPushResponse(
    request: SyncPushRequest,

    acknowledgments: readonly SyncPushAck[],

    serverTime: Date = new Date()
): SyncPushResponse {

    /* ==========================================
       1. VERIFY AND ORDER ACKNOWLEDGMENTS
    ========================================== */

    const orderedAcknowledgments =
        orderPushAcknowledgments(
            request,
            acknowledgments
        );

    /* ==========================================
       2. GENERATE RESPONSE SUMMARY
    ========================================== */

    const summary =
        buildPushSummary(
            orderedAcknowledgments
        );

    /* ==========================================
       3. VALIDATE FINAL RESPONSE
    ========================================== */

    return syncPushResponseSchema.parse({
        branchId:
            request.branchId,

        acknowledgments:
            orderedAcknowledgments,

        summary,

        serverTime:
            serverTime.toISOString(),
    });
}