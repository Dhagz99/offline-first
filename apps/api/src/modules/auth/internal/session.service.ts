
import { z } from "zod";

import { AppError } from "@/errors/app-error";
import { ErrorCodes } from "@/errors/error-codes";

import type {
    Prisma,
    SessionRevocationReason,
} from "../../../../generated/prisma/client";

import * as sessionRepository from "./session.repository";

/* ==========================================
   SESSION CONFIGURATION
========================================== */

const SESSION_ACTIVITY_INTERVAL_MS =
    5 * 60 * 1000;

const SESSION_RETENTION_DAYS = 30;

const sessionIdentitySchema = z.object({
    sessionId: z.uuid(),
    userId: z.uuid(),
});

/* ==========================================
   CREATE AUTHENTICATION SESSION
========================================== */

export async function createAuthSession(
    params: {
        sessionId: string;
        userId: string;
        expiresAt: Date;
    },

    tx?: Prisma.TransactionClient
) {

    const identity =
        sessionIdentitySchema.safeParse({
            sessionId: params.sessionId,
            userId: params.userId,
        });

    if (!identity.success) {
        throw new AppError(
            "Invalid session identity",
            401,
            ErrorCodes.INVALID_SESSION
        );
    }

    const expiresAtMs =
        params.expiresAt.getTime();

    if (
        !Number.isFinite(expiresAtMs) ||
        expiresAtMs <= Date.now()
    ) {
        throw new AppError(
            "Invalid session expiration",
            401,
            ErrorCodes.SESSION_EXPIRED
        );
    }

    return sessionRepository.createSessionRepo(
        {
            id: params.sessionId,
            userId: params.userId,
            expiresAt: params.expiresAt,
        },
        tx
    );
}

/* ==========================================
   VALIDATE AUTHENTICATION SESSION
========================================== */

export async function validateAuthSession(
    sessionId: string,

    userId: string,

    tx?: Prisma.TransactionClient
) {

    const identity =
        sessionIdentitySchema.safeParse({
            sessionId,
            userId,
        });

    if (!identity.success) {
        throw new AppError(
            "Invalid authentication session",
            401,
            ErrorCodes.INVALID_SESSION
        );
    }

    const session =
        await sessionRepository.findSessionByIdRepo(
            sessionId,
            tx
        );

    /* ======================================
       SESSION EXISTENCE AND OWNERSHIP
    ====================================== */

    if (
        !session ||
        session.userId !== userId
    ) {
        throw new AppError(
            "Invalid authentication session",
            401,
            ErrorCodes.INVALID_SESSION
        );
    }

    /* ======================================
       REVOCATION CHECK
    ====================================== */

    if (session.revokedAt !== null) {
        throw new AppError(
            "Authentication session revoked",
            401,
            ErrorCodes.SESSION_REVOKED
        );
    }

    /* ======================================
       EXPIRATION CHECK
    ====================================== */

    if (
        session.expiresAt.getTime() <=
        Date.now()
    ) {
        throw new AppError(
            "Authentication session expired",
            401,
            ErrorCodes.SESSION_EXPIRED
        );
    }

    /* ======================================
       UPDATE ACTIVITY IF NECESSARY
    ====================================== */

    const elapsed =
        Date.now() -
        session.lastSeenAt.getTime();

    if (
        elapsed >=
        SESSION_ACTIVITY_INTERVAL_MS
    ) {
        await sessionRepository.touchSessionRepo(
            sessionId,
            userId,
            SESSION_ACTIVITY_INTERVAL_MS,
            tx
        );
    }

    return session;
}

/* ==========================================
   REVOKE CURRENT SESSION
========================================== */

export async function revokeAuthSession(
    sessionId: string,

    userId: string,

    reason: SessionRevocationReason = "LOGOUT",

    tx?: Prisma.TransactionClient
): Promise<number> {

    const identity =
        sessionIdentitySchema.safeParse({
            sessionId,
            userId,
        });

    if (!identity.success) {
        throw new AppError(
            "Invalid authentication session",
            401,
            ErrorCodes.INVALID_SESSION
        );
    }

    return sessionRepository.revokeSessionRepo(
        sessionId,
        userId,
        reason,
        tx
    );
}

/* ==========================================
   REVOKE ALL USER SESSIONS
========================================== */

export async function revokeAllUserSessions(
    userId: string,

    reason: SessionRevocationReason,

    tx?: Prisma.TransactionClient
): Promise<number> {

    const parsedUserId =
        z.uuid().safeParse(userId);

    if (!parsedUserId.success) {
        throw new AppError(
            "Invalid user identity",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    return sessionRepository.revokeUserSessionsRepo(
        userId,
        reason,
        tx
    );
}

/* ==========================================
   GET ACTIVE USER SESSIONS
========================================== */

export async function getActiveUserSessions(
    userId: string
) {

    const parsedUserId =
        z.uuid().safeParse(userId);

    if (!parsedUserId.success) {
        throw new AppError(
            "Invalid user identity",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    return sessionRepository.findActiveUserSessionsRepo(
        userId
    );
}

/* ==========================================
   CLEANUP OLD SESSIONS
========================================== */

export async function cleanupExpiredSessions():
    Promise<number> {

    const retentionMs =
        SESSION_RETENTION_DAYS *
        24 *
        60 *
        60 *
        1000;

    const cutoff = new Date(
        Date.now() - retentionMs
    );

    return sessionRepository.cleanupSessionsRepo(
        cutoff
    );
}
