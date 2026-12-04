
import { AppError } from "@/errors/app-error";

import { ErrorCodes } from "@/errors/error-codes";

import {
    socketSessionConfig,
} from "@/config/socket-session.config";

import {
    getAuthenticatedUser,
} from "@/modules/auth/auth.service";

import type {
    AppSocket,
} from "../socket.types";

import {
    syncSocketRooms,
} from "./socket-room.service";

/* ==========================================
   SESSION VALIDATION RESULT
========================================== */

type SessionValidationResult =
    | {
        valid: true;
    }
    | {
        valid: false;

        reason:
            | "SESSION_EXPIRED"
            | "SESSION_REVOKED"
            | "INVALID_SESSION"
            | "ACCOUNT_ACCESS_REVOKED"
            | "VALIDATION_FAILED";
    };

/* ==========================================
   VALIDATE SOCKET SESSION
========================================== */

export async function validateSocketSession(
    socket: AppSocket
): Promise<SessionValidationResult> {

    const {
        user,
        session,
    } = socket.data;

    /* ======================================
       CHECK JWT EXPIRATION
    ====================================== */

    if (Date.now() >= session.expiresAt) {

        return {
            valid: false,
            reason: "SESSION_EXPIRED",
        };
    }

    try {

        /* ==================================
           VALIDATE DATABASE SESSION
           AND RETRIEVE CURRENT LOCAL USER
        ================================== */

        const currentUser =
            await getAuthenticatedUser(
                user.id,
                session.jti
            );

        /* ==================================
           CHECK JWT EXPIRATION AGAIN
        ================================== */

        if (Date.now() >= session.expiresAt) {

            return {
                valid: false,
                reason: "SESSION_EXPIRED",
            };
        }

        /* ==================================
           REFRESH SOCKET USER DATA
        ================================== */

        socket.data.user = currentUser;

        /* ==================================
           SYNCHRONIZE AUTHORIZED ROOMS
        ================================== */

        await syncSocketRooms(socket);

        return {
            valid: true,
        };

    } catch (error) {

        /* ==================================
           HANDLE AUTHENTICATION ERRORS
        ================================== */

        if (error instanceof AppError) {


            if (
                error.code ===
                ErrorCodes.SESSION_REVOKED
            ) {

                return {
                    valid: false,
                    reason: "SESSION_REVOKED",
                };
            }

            if (
                error.code ===
                ErrorCodes.SESSION_EXPIRED
            ) {

                return {
                    valid: false,
                    reason: "SESSION_EXPIRED",
                };
            }

            if (
                error.code ===
                ErrorCodes.INVALID_SESSION
            ) {

                return {
                    valid: false,
                    reason: "INVALID_SESSION",
                };
            }

            if (
                [401, 403, 404].includes(
                    error.statusCode
                )
            ) {

                return {
                    valid: false,
                    reason: "ACCOUNT_ACCESS_REVOKED",
                };
            }
        }

        /* ==================================
           HANDLE UNEXPECTED ERRORS
        ================================== */

        console.error(
            "[SOCKET SESSION] Validation failed",
            {
                socketId: socket.id,
                userId: user.id,
            }
        );

        return {
            valid: false,
            reason: "VALIDATION_FAILED",
        };
    }
}

/* ==========================================
   DISCONNECT INVALID SESSION
========================================== */

function disconnectInvalidSession(
    socket: AppSocket,

    reason: string
): void {

    if (!socket.connected) {
        return;
    }

    console.warn(
        "[SOCKET SESSION] Disconnected",
        {
            socketId: socket.id,

            userId:
                socket.data.user.id,

            username:
                socket.data.user.username,

            reason,
        }
    );

    socket.disconnect(true);
}

/* ==========================================
   REGISTER SESSION VALIDATION
========================================== */

export function registerSocketSessionValidation(
    socket: AppSocket
): void {

    let stopped = false;

    let pendingValidation:
        Promise<SessionValidationResult> | null = null;

    /* ======================================
       PREVENT OVERLAPPING VALIDATIONS
    ====================================== */

    function validate():
        Promise<SessionValidationResult> {

        if (pendingValidation) {

            return pendingValidation;
        }

        pendingValidation =
            validateSocketSession(socket)
                .finally(() => {

                    pendingValidation = null;
                });

        return pendingValidation;
    }

    /* ======================================
       PERIODIC VALIDATION
    ====================================== */

    const interval = setInterval(async () => {

        if (stopped || !socket.connected) {

            return;
        }

        const result =
            await validate();

        if (stopped || !socket.connected) {

            return;
        }

        if (!result.valid) {

            disconnectInvalidSession(
                socket,
                result.reason
            );
        }

    }, socketSessionConfig.validationIntervalMs);

    interval.unref();

    /* ======================================
       JWT EXPIRATION TIMER
    ====================================== */

    let expirationTimer:
        ReturnType<typeof setTimeout> | undefined;

    function scheduleExpiration(): void {

        if (stopped) {

            return;
        }

        const remaining =
            socket.data.session.expiresAt -
            Date.now();

        if (remaining <= 0) {

            disconnectInvalidSession(
                socket,
                "SESSION_EXPIRED"
            );

            return;
        }

        expirationTimer = setTimeout(
            scheduleExpiration,

            Math.min(
                remaining,
                2_147_483_647
            )
        );

        expirationTimer.unref();
    }

    /* ======================================
       INCOMING EVENT VALIDATION
    ====================================== */

    socket.use(async (_packet, next) => {

        if (stopped || !socket.connected) {

            return next(
                new Error("Unauthorized")
            );
        }

        const result =
            await validate();

        if (stopped || !socket.connected) {

            return next(
                new Error("Unauthorized")
            );
        }

        if (!result.valid) {

            next(
                new Error("Unauthorized")
            );

            disconnectInvalidSession(
                socket,
                result.reason
            );

            return;
        }

        return next();
    });

    /* ======================================
       CLEANUP
    ====================================== */

    socket.once("disconnect", () => {

        stopped = true;

        clearInterval(interval);

        if (expirationTimer) {

            clearTimeout(expirationTimer);
        }
    });

    scheduleExpiration();
}
