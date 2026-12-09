import { randomUUID } from "node:crypto";

import type {
    Prisma,
    SyncOutbox,
} from "../../../../generated/prisma/client";

import {
    syncPushEventSchema,
    SYNC_PUSH_SCHEMA_VERSION,
} from "@repo/shared";

import { appConfig } from "@/config/app.config";

import {
    createOutboxEventRepo,
} from "./outbox.repository";

import type {
    CreateOutboxEventInput,
} from "./outbox.types";

/* =========================
   BRANCH CONFIGURATION
========================= */

function getOutboxBranchId(): string {
    if (!appConfig.isBranch) {
        throw new Error(
            "Outbox events can only be created in BRANCH mode"
        );
    }

    const branchId = appConfig.branch.id;

    if (!branchId) {
        throw new Error(
            "Branch ID is required to create outbox events"
        );
    }

    return branchId;
}

/* =========================
   CREATE OUTBOX EVENT
========================= */

export async function createOutboxEvent(
    tx: Prisma.TransactionClient,
    input: CreateOutboxEventInput
): Promise<SyncOutbox> {
    const branchId = getOutboxBranchId();

    /* =========================
       VALIDATE EVENT
    ========================= */

    const event = syncPushEventSchema.parse({
        eventId: randomUUID(),

        branchId,

        entityType: input.entityType,

        entityId: input.entityId,

        operation: input.operation,

        schemaVersion: SYNC_PUSH_SCHEMA_VERSION,

        baseVersion: input.baseVersion,

        payload: input.payload,

        createdAt: new Date().toISOString(),
    });

    /* =========================
       PERSIST EVENT
    ========================= */

    return createOutboxEventRepo(
        tx,
        event
    );
}