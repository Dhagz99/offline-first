import { SyncPushEvent } from "@repo/shared";
import type {
    Prisma,
    BusinessRecord,
    SyncInbox,
    SyncConflict,
} from "../../../../generated/prisma/client";

import type {
    CreatePushBusinessRecordEvent,
    UpdatePushBusinessRecordEvent,
    DeletePushBusinessRecordEvent,
    PushBusinessRecordLookup,
    PushBusinessRecordReferenceLookup,
    CreatePushInboxEventInput,
    CreatePushConflictInput,
} from "./push-repository.types";
import { mapBusinessRecordPayload } from "@/modules/business-record/business-record.mapper";
import { allocateNextVersion } from "../change-log/change-log.repository";

/* ==========================================
   FIND EXISTING INBOX EVENT
========================================== */

export async function findPushInboxEventRepo(
    tx: Prisma.TransactionClient,

    eventId: string
): Promise<SyncInbox | null> {

    return tx.syncInbox.findUnique({
        where: {
            id: eventId,
        },
    });
}

/* ==========================================
   FIND BRANCH-OWNED BUSINESS RECORD
========================================== */

export async function findPushBusinessRecordRepo(
    tx: Prisma.TransactionClient,

    input: PushBusinessRecordLookup
): Promise<BusinessRecord | null> {

    return tx.businessRecord.findFirst({
        where: {
            id: input.entityId,

            branchId: input.branchId,
        },
    });
}

/* ==========================================
   FIND GLOBAL BUSINESS RECORD IDENTITY
========================================== */

export async function findPushBusinessRecordIdentityRepo(
    tx: Prisma.TransactionClient,

    entityId: string
): Promise<{
    id: string;
    branchId: string;
} | null> {

    return tx.businessRecord.findUnique({
        where: {
            id: entityId,
        },

        select: {
            id: true,

            branchId: true,
        },
    });
}

/* ==========================================
   FIND BUSINESS RECORD BY REFERENCE
========================================== */

export async function findPushBusinessRecordByReferenceRepo(
    tx: Prisma.TransactionClient,

    input: PushBusinessRecordReferenceLookup
): Promise<BusinessRecord | null> {

    return tx.businessRecord.findUnique({
        where: {
            branchId_referenceNumber: {
                branchId:
                    input.branchId,

                referenceNumber:
                    input.referenceNumber,
            },
        },
    });
}

/* ==========================================
   FIND EXISTING SYNCHRONIZATION CONFLICT
========================================== */

export async function findPushConflictRepo(
    tx: Prisma.TransactionClient,

    eventId: string
): Promise<SyncConflict | null> {

    return tx.syncConflict.findUnique({
        where: {
            eventId,
        },
    });
}

/* ==========================================
   CREATE CENTRAL SYNCHRONIZATION CONFLICT
========================================== */

export async function createPushConflictRepo(

    tx: Prisma.TransactionClient,

    input: CreatePushConflictInput

): Promise<SyncConflict> {

    const {
        event,

        payloadHash,

        decision,

        centralRecord,
    } = input;

    /* ==========================================
       VERIFY EVENT HASH FORMAT
    ========================================== */

    if (!/^[a-f0-9]{64}$/.test(payloadHash)) {

        throw new Error(
            "Invalid synchronization event payload hash"
        );
    }

    /* ==========================================
       VERIFY BRANCH OWNERSHIP
    ========================================== */

    if (
        centralRecord.branchId.toLowerCase() !==
        event.branchId.toLowerCase()
    ) {

        throw new Error(
            "Conflict record does not belong to the event branch"
        );
    }

    /* ==========================================
       VERIFY CONFLICT RECORD IDENTITY
    ========================================== */

    if (
        centralRecord.id.toLowerCase() !==
        decision.conflictingRecordId.toLowerCase()
    ) {

        throw new Error(
            "Conflict record does not match the classification decision"
        );
    }

    /* ==========================================
       VERIFY CONFLICT RECORD VERSION
    ========================================== */

    if (
        centralRecord.version !==
        decision.centralVersion
    ) {

        throw new Error(
            "Conflict record version does not match the classification decision"
        );
    }

    /* ==========================================
       VERIFY CONFLICT TARGET
    ========================================== */

    const isSameEntity =

        centralRecord.id.toLowerCase() ===
        event.entityId.toLowerCase();

    if (decision.code === "REFERENCE_CONFLICT") {

        if (isSameEntity) {

            throw new Error(
                "Reference conflict must belong to another business record"
            );
        }

        if (
            centralRecord.referenceNumber !==
            event.payload.referenceNumber
        ) {

            throw new Error(
                "Conflict record reference does not match the incoming reference"
            );
        }

    } else {

        if (!isSameEntity) {

            throw new Error(
                "Conflict record does not match the event entity"
            );
        }
    }

    /* ==========================================
       MAP CENTRAL RECORD SNAPSHOT
    ========================================== */

    const centralPayload =
        mapBusinessRecordPayload(
            centralRecord
        );

    /* ==========================================
       PERSIST SYNCHRONIZATION CONFLICT
    ========================================== */

    return tx.syncConflict.create({

        data: {

            eventId:
                event.eventId,

            branchId:
                event.branchId,

            entityType:
                event.entityType,

            entityId:
                event.entityId,

            operation:
                event.operation,

            payloadHash,

            code:
                decision.code,

            localPayload:
                event.payload,

            centralPayload,

            localVersion:
                event.payload.version,

            centralVersion:
                centralRecord.version,

            reason:
                decision.message,

            status: "PENDING",
        },
    });
}

/* ==========================================
   CREATE CENTRAL BUSINESS RECORD
========================================== */

export async function createPushBusinessRecordRepo(
    tx: Prisma.TransactionClient,

    event: CreatePushBusinessRecordEvent
): Promise<BusinessRecord> {

    const payload = event.payload;

    return tx.businessRecord.create({
        data: {
            id: event.entityId,

            branchId: event.branchId,

            referenceNumber:
                payload.referenceNumber,

            description:
                payload.description,

            amount:
                payload.amount,

            version:
                payload.version,

            isDeleted: false,

            deletedAt: null,

            createdAt:
                new Date(payload.createdAt),

            updatedAt:
                new Date(payload.updatedAt),
        },
    });
}

/* ==========================================
   UPDATE CENTRAL BUSINESS RECORD
========================================== */

export async function updatePushBusinessRecordRepo(
    tx: Prisma.TransactionClient,

    event: UpdatePushBusinessRecordEvent
): Promise<BusinessRecord | null> {

    const payload = event.payload;

    const result =
        await tx.businessRecord.updateMany({
            where: {
                id: event.entityId,

                branchId: event.branchId,

                version: event.baseVersion,

                isDeleted: false,
            },

            data: {
                referenceNumber:
                    payload.referenceNumber,

                description:
                    payload.description,

                amount:
                    payload.amount,

                version:
                    payload.version,

                updatedAt:
                    new Date(payload.updatedAt),
            },
        });

    if (result.count !== 1) {
        return null;
    }

    return findPushBusinessRecordRepo(
        tx,
        {
            branchId: event.branchId,

            entityId: event.entityId,
        }
    );
}

/* ==========================================
   SOFT DELETE CENTRAL BUSINESS RECORD
========================================== */

export async function deletePushBusinessRecordRepo(
    tx: Prisma.TransactionClient,

    event: DeletePushBusinessRecordEvent
): Promise<BusinessRecord | null> {

    const payload = event.payload;

    if (!payload.deletedAt) {
        throw new Error(
            "DELETE synchronization event requires deletedAt"
        );
    }

    const result =
        await tx.businessRecord.updateMany({
            where: {
                id: event.entityId,

                branchId: event.branchId,

                version: event.baseVersion,

                isDeleted: false,
            },

            data: {
                isDeleted: true,

                deletedAt:
                    new Date(payload.deletedAt),

                version:
                    payload.version,

                updatedAt:
                    new Date(payload.updatedAt),
            },
        });

    if (result.count !== 1) {
        return null;
    }

    return findPushBusinessRecordRepo(
        tx,
        {
            branchId: event.branchId,

            entityId: event.entityId,
        }
    );
}

/* ==========================================
   CREATE SYNCHRONIZATION INBOX EVENT
========================================== */

export async function createPushInboxEventRepo(
    tx: Prisma.TransactionClient,

    input: CreatePushInboxEventInput
): Promise<SyncInbox> {

    const {
        event,
        payloadHash,
    } = input;

    return tx.syncInbox.create({
        data: {
            id: event.eventId,

            branchId: event.branchId,

            entityType: event.entityType,

            entityId: event.entityId,

            operation: event.operation,

            payloadHash,
        },
    });
}


/* ==========================================
   CREATE CENTRAL PUSH CHANGE LOG
========================================== */

export async function createPushChangeLogRepo(
    tx: Prisma.TransactionClient,

    event: SyncPushEvent,

    record: BusinessRecord
) {

    /* ==========================================
       VERIFY PERSISTED RECORD
    ========================================== */

    if (
        record.id.toLowerCase() !==
            event.entityId.toLowerCase() ||

        record.branchId.toLowerCase() !==
            event.branchId.toLowerCase() ||

        record.version !==
            event.payload.version
    ) {
        throw new Error(
            "Persisted business record does not match synchronization event"
        );
    }

    /* ==========================================
       MAP DATABASE RECORD
    ========================================== */

    const payload =
        mapBusinessRecordPayload(record);

    /* ==========================================
       ALLOCATE GLOBAL VERSION
    ========================================== */

    const version =
        await allocateNextVersion(tx);

    /* ==========================================
       INSERT CENTRAL CHANGE LOG
    ========================================== */

    return tx.syncChangeLog.create({
        data: {
            version,

            eventId: event.eventId,

            branchId: record.branchId,

            entityType: event.entityType,

            entityId: record.id,

            operation: event.operation,

            payload,

            schemaVersion:
                event.schemaVersion,

            entityVersion:
                record.version,
        },

        select: {
            version: true,

            eventId: true,

            branchId: true,

            entityType: true,

            entityId: true,

            operation: true,

            entityVersion: true,

            createdAt: true,
        },
    });
}