import {
    syncPushEventSchema,

    type SyncPushEvent,
    type SyncPushAck,
} from "@repo/shared";

import type {
    BusinessRecord,
    Prisma,
} from "../../../../generated/prisma/client";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    withChangeLogTransaction,
} from "../change-log/change-log.service";

import {
    findPushInboxEventRepo,
    findPushBusinessRecordRepo,
    findPushBusinessRecordIdentityRepo,
    findPushBusinessRecordByReferenceRepo,
    findPushConflictRepo,

    createPushConflictRepo,

    createPushBusinessRecordRepo,
    updatePushBusinessRecordRepo,
    deletePushBusinessRecordRepo,

    createPushInboxEventRepo,
    createPushChangeLogRepo,
} from "./push.repository";

import {
    createAppliedAck,
    createDuplicateAck,
    createConflictAck,
    createRejectedAck,
    createRetryableAck,
} from "./push-response.builder";

import {
    hashPushEvent,
} from "./push-event.hash";

import {
    classifyPushOperation,
    classifyPushReference,
} from "./push-conflict.classifier";

import type {
    PushConflictDecision,
} from "./push-conflict.types";

/* ==========================================
   PERSIST CLASSIFIED SYNCHRONIZATION CONFLICT
========================================== */

async function persistClassifiedConflict(

    tx: Prisma.TransactionClient,

    event: SyncPushEvent,

    payloadHash: string,

    decision: PushConflictDecision,

    centralRecord: BusinessRecord

): Promise<SyncPushAck> {

    const conflict =
        await createPushConflictRepo(

            tx,

            {
                event,

                payloadHash,

                decision,

                centralRecord,
            }
        );

    return createConflictAck(

        event,

        {
            conflictId:
                conflict.id,

            centralVersion:
                conflict.centralVersion,

            code:
                conflict.code,

            message:
                conflict.reason,
        }
    );
}

/* ==========================================
   TRANSACTIONAL EVENT PROCESSING
========================================== */

async function persistEvent(

    tx: Prisma.TransactionClient,

    event: SyncPushEvent,

    payloadHash: string

): Promise<SyncPushAck> {

    /* ==========================================
       1. CHECK EXISTING INBOX EVENT
    ========================================== */

    const existingInbox =
        await findPushInboxEventRepo(

            tx,

            event.eventId
        );

    if (existingInbox) {

        const isSameEvent =

            existingInbox.branchId.toLowerCase() ===
                event.branchId.toLowerCase() &&

            existingInbox.entityType ===
                event.entityType &&

            existingInbox.entityId.toLowerCase() ===
                event.entityId.toLowerCase() &&

            existingInbox.operation ===
                event.operation &&

            existingInbox.payloadHash ===
                payloadHash;

        if (!isSameEvent) {

            return createRejectedAck(

                event,

                {
                    code: "EVENT_ID_CONFLICT",

                    message:
                        "Synchronization event identity does not match",
                }
            );
        }

        return createDuplicateAck(event);
    }

    /* ==========================================
       2. CHECK PREVIOUS CONFLICT

       Full conflict acknowledgment replay
       will be implemented in Phase 6.4.9.5.
    ========================================== */

    const existingConflict =
        await findPushConflictRepo(

            tx,

            event.eventId
        );

    if (existingConflict) {

        const isSameEvent =

            existingConflict.branchId.toLowerCase() ===
                event.branchId.toLowerCase() &&

            existingConflict.entityType ===
                event.entityType &&

            existingConflict.entityId.toLowerCase() ===
                event.entityId.toLowerCase() &&

            existingConflict.operation ===
                event.operation &&

            existingConflict.payloadHash ===
                payloadHash;

        if (!isSameEvent) {

            return createRejectedAck(

                event,

                {
                    code: "EVENT_ID_CONFLICT",

                    message:
                        "Synchronization event identity does not match",
                }
            );
        }

        return createRetryableAck(

            event,

            {
                code: "DEPENDENCY_NOT_READY",

                message:
                    "Existing synchronization conflict requires resolution",
            }
        );
    }

    /* ==========================================
       3. VERIFY GLOBAL RECORD OWNERSHIP
    ========================================== */

    const identity =
        await findPushBusinessRecordIdentityRepo(

            tx,

            event.entityId
        );

    if (

        identity &&

        identity.branchId.toLowerCase() !==
            event.branchId.toLowerCase()

    ) {

        return createRejectedAck(

            event,

            {
                code:
                    "ENTITY_OWNERSHIP_MISMATCH",

                message:
                    "Business record ownership does not match",
            }
        );
    }

    /* ==========================================
       4. FIND CURRENT BUSINESS RECORD
    ========================================== */

    const currentRecord =
        await findPushBusinessRecordRepo(

            tx,

            {
                branchId:
                    event.branchId,

                entityId:
                    event.entityId,
            }
        );

    /* ==========================================
       5. CLASSIFY OPERATION PRECONDITIONS
    ========================================== */

    const operationDecision =
        classifyPushOperation({

            event,

            currentRecord,
        });

    /* ==========================================
       5.1 RETRYABLE DEPENDENCY
    ========================================== */

    if (
        operationDecision.status ===
        "RETRYABLE_ERROR"
    ) {

        return createRetryableAck(

            event,

            {
                code:
                    operationDecision.code,

                message:
                    operationDecision.message,
            }
        );
    }

    /* ==========================================
       5.2 PERSIST OPERATION CONFLICT
    ========================================== */

    if (
        operationDecision.status ===
        "CONFLICT"
    ) {

        if (!currentRecord) {

            throw new Error(
                "Operation conflict requires a Central record"
            );
        }

        return persistClassifiedConflict(

            tx,

            event,

            payloadHash,

            operationDecision,

            currentRecord
        );
    }

    /* ==========================================
       5.3 VERIFY IMMUTABLE CREATION TIMESTAMP
    ========================================== */

    if (event.operation !== "CREATE") {

        if (!currentRecord) {

            throw new Error(
                "UPDATE and DELETE require an existing Central record"
            );
        }

        if (

            currentRecord.createdAt.getTime() !==
                Date.parse(
                    event.payload.createdAt
                )

        ) {

            return createRejectedAck(

                event,

                {
                    code: "INVALID_PAYLOAD",

                    message:
                        "Business record creation timestamp cannot be changed",
                }
            );
        }
    }

    /* ==========================================
       6. CLASSIFY REFERENCE NUMBER
    ========================================== */

    if (event.operation !== "DELETE") {

        const existingReference =
            await findPushBusinessRecordByReferenceRepo(

                tx,

                {
                    branchId:
                        event.branchId,

                    referenceNumber:
                        event.payload.referenceNumber,
                }
            );

        const referenceDecision =
            classifyPushReference({

                event,

                currentRecord,

                existingReference,
            });

        /* ==========================================
           6.1 PERSIST REFERENCE CONFLICT
        ========================================== */

        if (
            referenceDecision.status ===
            "CONFLICT"
        ) {

            if (!existingReference) {

                throw new Error(
                    "Reference conflict requires a Central record"
                );
            }

            return persistClassifiedConflict(

                tx,

                event,

                payloadHash,

                referenceDecision,

                existingReference
            );
        }

        /* ==========================================
           6.2 HANDLE RETRYABLE CLASSIFICATION
        ========================================== */

        if (
            referenceDecision.status ===
            "RETRYABLE_ERROR"
        ) {

            return createRetryableAck(

                event,

                {
                    code:
                        referenceDecision.code,

                    message:
                        referenceDecision.message,
                }
            );
        }
    }

    /* ==========================================
       7. APPLY BUSINESS RECORD MUTATION
    ========================================== */

    let persistedRecord:
        BusinessRecord | null;

    switch (event.operation) {

        case "CREATE": {

            if (event.baseVersion !== null) {

                throw new Error(
                    "Invalid CREATE base version"
                );
            }

            persistedRecord =
                await createPushBusinessRecordRepo(

                    tx,

                    {
                        ...event,

                        operation: "CREATE",

                        baseVersion: null,
                    }
                );

            break;
        }

        case "UPDATE": {

            if (event.baseVersion === null) {

                throw new Error(
                    "UPDATE requires a base version"
                );
            }

            persistedRecord =
                await updatePushBusinessRecordRepo(

                    tx,

                    {
                        ...event,

                        operation: "UPDATE",

                        baseVersion:
                            event.baseVersion,
                    }
                );

            break;
        }

        case "DELETE": {

            if (event.baseVersion === null) {

                throw new Error(
                    "DELETE requires a base version"
                );
            }

            persistedRecord =
                await deletePushBusinessRecordRepo(

                    tx,

                    {
                        ...event,

                        operation: "DELETE",

                        baseVersion:
                            event.baseVersion,
                    }
                );

            break;
        }
    }

    /* ==========================================
       8. VERIFY SUCCESSFUL MUTATION
    ========================================== */

    if (!persistedRecord) {

        throw new Error(
            "Business record mutation did not complete"
        );
    }

    if (

        persistedRecord.version !==
            event.payload.version

    ) {

        throw new Error(
            "Persisted business record version mismatch"
        );
    }

    /* ==========================================
       9. INSERT SYNCHRONIZATION INBOX
    ========================================== */

    await createPushInboxEventRepo(

        tx,

        {
            event,

            payloadHash,
        }
    );

    /* ==========================================
       10. INSERT CENTRAL CHANGE LOG
    ========================================== */

    await createPushChangeLogRepo(

        tx,

        event,

        persistedRecord
    );

    /* ==========================================
       11. BUILD APPLIED ACKNOWLEDGMENT
    ========================================== */

    return createAppliedAck(

        event,

        persistedRecord.version
    );
}

/* ==========================================
   PUBLIC TRANSACTIONAL PERSISTENCE SERVICE
========================================== */

export async function persistPushEvent(

    branch: AuthenticatedBranch,

    event: SyncPushEvent

): Promise<SyncPushAck> {

    /* ==========================================
       VERIFY AUTHENTICATED BRANCH
    ========================================== */

    if (

        branch.id.toLowerCase() !==
            event.branchId.toLowerCase()

    ) {

        return createRejectedAck(

            event,

            {
                code: "BRANCH_ACCESS_DENIED",

                message:
                    "Event branch does not match authenticated branch",
            }
        );
    }

    /* ==========================================
       VALIDATE EVENT
    ========================================== */

    const validation =
        syncPushEventSchema.safeParse(event);

    if (!validation.success) {

        return createRejectedAck(

            event,

            {
                code: "INVALID_PAYLOAD",

                message:
                    "Invalid synchronization event",
            }
        );
    }

    const validatedEvent =
        validation.data;

    const payloadHash =
        hashPushEvent(validatedEvent);

    /* ==========================================
       EXECUTE ATOMIC TRANSACTION
    ========================================== */

    return withChangeLogTransaction(

        async (tx) => {

            return persistEvent(

                tx,

                validatedEvent,

                payloadHash
            );
        }
    );
}