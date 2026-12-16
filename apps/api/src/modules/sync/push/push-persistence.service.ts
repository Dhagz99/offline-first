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

    createPushBusinessRecordRepo,
    updatePushBusinessRecordRepo,
    deletePushBusinessRecordRepo,

    createPushInboxEventRepo,
    createPushChangeLogRepo,
} from "./push.repository";

import {
    createAppliedAck,
    createDuplicateAck,
    createRejectedAck,
    createRetryableAck,
} from "./push-response.builder";

import {
    hashPushEvent,
} from "./push-event.hash";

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
    ========================================== */

    const existingConflict =
        await findPushConflictRepo(
            tx,
            event.eventId
        );

    if (existingConflict) {

        if (
            existingConflict.branchId.toLowerCase() !==
                event.branchId.toLowerCase()
        ) {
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
                branchId: event.branchId,

                entityId: event.entityId,
            }
        );

    /* ==========================================
       5. VERIFY OPERATION PRECONDITIONS
    ========================================== */

    if (event.operation === "CREATE") {

        if (currentRecord) {
            return createRetryableAck(
                event,
                {
                    code: "DEPENDENCY_NOT_READY",

                    message:
                        "Existing business record requires conflict handling",
                }
            );
        }

    } else {

        if (!currentRecord) {
            return createRetryableAck(
                event,
                {
                    code: "DEPENDENCY_NOT_READY",

                    message:
                        "Required business record is not yet available",
                }
            );
        }

        if (currentRecord.isDeleted) {
            return createRetryableAck(
                event,
                {
                    code: "DEPENDENCY_NOT_READY",

                    message:
                        "Deleted business record requires conflict handling",
                }
            );
        }

        if (
            currentRecord.version !==
                event.baseVersion
        ) {
            return createRetryableAck(
                event,
                {
                    code: "DEPENDENCY_NOT_READY",

                    message:
                        "Business record version does not match",
                }
            );
        }

        if (
            currentRecord.createdAt.getTime() !==
                Date.parse(event.payload.createdAt)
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
       6. VERIFY REFERENCE NUMBER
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

        if (
            existingReference &&

            existingReference.id.toLowerCase() !==
                event.entityId.toLowerCase()
        ) {
            return createRetryableAck(
                event,
                {
                    code: "DEPENDENCY_NOT_READY",

                    message:
                        "Reference number requires conflict handling",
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