import { randomUUID } from "node:crypto";

import type {
    SyncPushEvent,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    prisma,
} from "@/lib/database/prisma";

/* ==========================================
   INTEGRATION BRANCH FIXTURE
========================================== */

export async function createIntegrationBranch():
    Promise<AuthenticatedBranch> {

    const branchId = randomUUID();

    const branch = await prisma.branch.create({
        data: {
            id: branchId,

            branchCode: `IT-${branchId}`,

            branchName: "Integration Test Branch",

            isActive: true,
        },
    });

    return {
        id: branch.id,

        branchCode: branch.branchCode,

        branchName: branch.branchName,

        credentialId: randomUUID(),
    };
}

/* ==========================================
   CREATE EVENT FIXTURE
========================================== */

export function createIntegrationPushEvent(
    branch: AuthenticatedBranch
): SyncPushEvent {

    const entityId = randomUUID();

    const eventId = randomUUID();

    const timestamp = new Date().toISOString();

    return {
        eventId,

        branchId: branch.id,

        entityType: "BUSINESS_RECORD",

        entityId,

        operation: "CREATE",

        schemaVersion: 1,

        baseVersion: null,

        createdAt: timestamp,

        payload: {
            id: entityId,

            branchId: branch.id,

            referenceNumber: `IT-${entityId}`,

            description: "Integration test business record",

            amount: "1500.00",

            version: 1,

            isDeleted: false,

            deletedAt: null,

            createdAt: timestamp,

            updatedAt: timestamp,
        },
    };
}

/* ==========================================
   GLOBAL VERSION COUNTER
========================================== */

export async function getIntegrationGlobalVersion():
    Promise<bigint> {

    const counter =
        await prisma.syncVersionCounter.findUniqueOrThrow({
            where: {
                id: 1,
            },

            select: {
                lastVersion: true,
            },
        });

    return counter.lastVersion;
}

/* ==========================================
   CLEANUP INTEGRATION FIXTURES
========================================== */

export async function cleanupIntegrationBranch(
    branchId: string
): Promise<void> {

    await prisma.$transaction(async (tx) => {

        const branch = await tx.branch.findUnique({
            where: {
                id: branchId,
            },

            select: {
                branchCode: true,
            },
        });

        if (!branch) {
            return;
        }

        if (branch.branchCode !== `IT-${branchId}`) {
            throw new Error(
                "Refusing to delete a non-integration branch"
            );
        }

        await tx.syncConflict.deleteMany({
            where: {
                branchId,
            },
        });

        await tx.syncInbox.deleteMany({
            where: {
                branchId,
            },
        });

        await tx.syncChangeLog.deleteMany({
            where: {
                branchId,
            },
        });

        await tx.businessRecord.deleteMany({
            where: {
                branchId,
            },
        });

        await tx.branch.delete({
            where: {
                id: branchId,
            },
        });
    });
}