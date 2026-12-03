
import { prisma } from "@/lib/database/prisma";

import type {
    Prisma,
    SessionRevocationReason,
} from "../../../../generated/prisma/client";

/* ==========================================
   TYPES
========================================== */

type DatabaseClient = Prisma.TransactionClient;

type CreateSessionInput = {
    id: string;
    userId: string;
    expiresAt: Date;
};

/* ==========================================
   SESSION SELECT
========================================== */

const sessionSelect = {
    id: true,
    userId: true,
    expiresAt: true,
    revokedAt: true,
    revocationReason: true,
    lastSeenAt: true,
    createdAt: true,
    updatedAt: true,
} satisfies Prisma.AuthSessionSelect;

/* ==========================================
   CREATE SESSION
========================================== */

export async function createSessionRepo(
    data: CreateSessionInput,
    db: DatabaseClient = prisma
) {
    return db.authSession.create({
        data: {
            id: data.id,
            userId: data.userId,
            expiresAt: data.expiresAt,
        },

        select: sessionSelect,
    });
}

/* ==========================================
   FIND SESSION
========================================== */

export async function findSessionByIdRepo(
    sessionId: string,
    db: DatabaseClient = prisma
) {
    return db.authSession.findUnique({
        where: {
            id: sessionId,
        },

        select: sessionSelect,
    });
}

/* ==========================================
   REVOKE INDIVIDUAL SESSION
========================================== */

export async function revokeSessionRepo(
    sessionId: string,
    userId: string,
    reason: SessionRevocationReason,
    db: DatabaseClient = prisma
): Promise<number> {

    const result = await db.authSession.updateMany({
        where: {
            id: sessionId,
            userId,
            revokedAt: null,
        },

        data: {
            revokedAt: new Date(),
            revocationReason: reason,
        },
    });

    return result.count;
}

/* ==========================================
   REVOKE ALL USER SESSIONS
========================================== */

export async function revokeUserSessionsRepo(
    userId: string,
    reason: SessionRevocationReason,
    db: DatabaseClient = prisma
): Promise<number> {

    const result = await db.authSession.updateMany({
        where: {
            userId,
            revokedAt: null,
        },

        data: {
            revokedAt: new Date(),
            revocationReason: reason,
        },
    });

    return result.count;
}

/* ==========================================
   UPDATE SESSION ACTIVITY
========================================== */

export async function touchSessionRepo(
    sessionId: string,
    userId: string,
    minimumIntervalMs: number,
    db: DatabaseClient = prisma
): Promise<number> {

    const now = new Date();

    const threshold = new Date(
        now.getTime() - minimumIntervalMs
    );

    const result = await db.authSession.updateMany({
        where: {
            id: sessionId,
            userId,
            revokedAt: null,

            expiresAt: {
                gt: now,
            },

            lastSeenAt: {
                lte: threshold,
            },
        },

        data: {
            lastSeenAt: now,
        },
    });

    return result.count;
}

/* ==========================================
   FIND ACTIVE USER SESSIONS
========================================== */

export async function findActiveUserSessionsRepo(
    userId: string,
    db: DatabaseClient = prisma
) {
    return db.authSession.findMany({
        where: {
            userId,
            revokedAt: null,

            expiresAt: {
                gt: new Date(),
            },
        },

        select: sessionSelect,

        orderBy: {
            createdAt: "desc",
        },
    });
}

/* ==========================================
   CLEANUP EXPIRED SESSIONS
========================================== */

export async function cleanupSessionsRepo(
    cutoff: Date,
    db: DatabaseClient = prisma
): Promise<number> {

    const result = await db.authSession.deleteMany({
        where: {
            expiresAt: {
                lte: cutoff,
            },
        },
    });

    return result.count;
}

/* ==========================================
   SESSION RECORD TYPE
========================================== */

export type AuthSessionRecord = NonNullable<
    Awaited<
        ReturnType<typeof findSessionByIdRepo>
    >
>;
