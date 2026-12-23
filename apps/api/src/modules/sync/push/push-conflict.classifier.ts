import type {
    PushConflictCode,
    PushConflictRecordState,
    PushConflictClassificationInput,
    PushConflictClassification,
    PushConflictDecision,
    PushProceedDecision,
    PushRetryableDecision,
} from "./push-conflict.types";

/* ==========================================
   CREATE PROCEED DECISION
========================================== */

function createProceedDecision():
    PushProceedDecision {

    return {
        status: "PROCEED",
    };
}

/* ==========================================
   CREATE CONFLICT DECISION
========================================== */

function createConflictDecision(
    code: PushConflictCode,

    message: string,

    record: PushConflictRecordState
): PushConflictDecision {

    return {

        status: "CONFLICT",

        code,

        message,

        centralVersion:
            record.version,

        conflictingRecordId:
            record.id,
    };
}

/* ==========================================
   CREATE RETRYABLE DECISION
========================================== */

function createDependencyDecision(
    message: string
): PushRetryableDecision {

    return {

        status: "RETRYABLE_ERROR",

        code: "DEPENDENCY_NOT_READY",

        message,
    };
}

/* ==========================================
   CLASSIFY REFERENCE COLLISION
========================================== */

export function classifyPushReference(
    input: PushConflictClassificationInput
): PushConflictClassification {

    const {
        event,

        existingReference,
    } = input;

    /* ==========================================
       DELETE DOES NOT CHANGE REFERENCE
    ========================================== */

    if (event.operation === "DELETE") {

        return createProceedDecision();
    }

    /* ==========================================
       NO EXISTING REFERENCE
    ========================================== */

    if (!existingReference) {

        return createProceedDecision();
    }

    /* ==========================================
       SAME BUSINESS RECORD
    ========================================== */

    if (
        existingReference.id.toLowerCase() ===
        event.entityId.toLowerCase()
    ) {

        return createProceedDecision();
    }

    /* ==========================================
       REFERENCE BELONGS TO ANOTHER RECORD
    ========================================== */

    return createConflictDecision(

        "REFERENCE_CONFLICT",

        "Reference number belongs to another business record",

        existingReference
    );
}

/* ==========================================
   CLASSIFY OPERATION PRECONDITIONS
========================================== */

export function classifyPushOperation(
    input: PushConflictClassificationInput
): PushConflictClassification {

    const {
        event,

        currentRecord,
    } = input;

    /* ==========================================
       CREATE OPERATION
    ========================================== */

    if (event.operation === "CREATE") {

        if (!currentRecord) {

            return createProceedDecision();
        }

        if (currentRecord.isDeleted) {

            return createConflictDecision(

                "ENTITY_DELETED",

                "Business record has already been deleted",

                currentRecord
            );
        }

        return createConflictDecision(

            "ENTITY_ALREADY_EXISTS",

            "Business record already exists",

            currentRecord
        );
    }

    /* ==========================================
       UPDATE / DELETE:
       VERIFY REQUIRED BUSINESS RECORD
    ========================================== */

    if (!currentRecord) {

        return createDependencyDecision(

            "Required business record is not yet available"
        );
    }

    /* ==========================================
       VERIFY RECORD IS NOT DELETED
    ========================================== */

    if (currentRecord.isDeleted) {

        return createConflictDecision(

            "ENTITY_DELETED",

            "Business record has already been deleted",

            currentRecord
        );
    }

    /* ==========================================
       VERIFY BASE VERSION
    ========================================== */

    if (event.baseVersion === null) {

        throw new Error(

            "UPDATE and DELETE require a valid base version"
        );
    }

    /* ==========================================
       OUTDATED BASE VERSION
    ========================================== */

    if (
        event.baseVersion <
        currentRecord.version
    ) {

        return createConflictDecision(

            "VERSION_CONFLICT",

            "Incoming event is based on an outdated business record version",

            currentRecord
        );
    }

    /* ==========================================
       FUTURE BASE VERSION
    ========================================== */

    if (
        event.baseVersion >
        currentRecord.version
    ) {

        return createDependencyDecision(

            "Required preceding business record version is not yet available"
        );
    }

    /* ==========================================
       MATCHING BASE VERSION
    ========================================== */

    return createProceedDecision();
}