import { prisma } from "@/lib/database/prisma";

import * as authRepository from "./auth.repository";

import { AppError } from "@/errors/app-error";
import { ErrorCodes } from "@/errors/error-codes";

import type { LoginDTO } from "./auth.types";

import {
    generateAccessToken,
    verifyToken,
} from "./internal/token.service";

import {
    verifyPassword,
} from "./internal/password.service";

import {
    createAuthSession,
    revokeAuthSession,
    validateAuthSession,
} from "./internal/session.service";

import {
    mapAuthenticatedUser,
} from "./auth.mapper";

import {
    canAuthenticateUser,
} from "./internal/branch-access.policy";

/* ==========================================
   GET AUTHENTICATED USER
========================================== */

export async function getAuthenticatedUser(
    userId: string,

    sessionId: string
) {

    /* ======================================
       VALIDATE LOCAL AUTHENTICATION SESSION
    ====================================== */

    await validateAuthSession(
        sessionId,
        userId
    );

    /* ======================================
       RETRIEVE CURRENT LOCAL USER
    ====================================== */

    const user =
        await authRepository.findByIdWithRoles(
            userId
        );

    /* ======================================
       VALIDATE ACCOUNT AND BRANCH ACCESS
    ====================================== */

    if (!user || !canAuthenticateUser(user)) {

        throw new AppError(
            "Authentication failed",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    return mapAuthenticatedUser(user);
}

/* ==========================================
   LOGIN USER
========================================== */

export async function loginUser(
    params: LoginDTO
) {

    const {
        username,
        password,
    } = params;

    /* ======================================
       FIND LOCAL USER
    ====================================== */

    const initialUser =
        await authRepository.findByUsernameWithRoles(
            username
        );

    if (
        !initialUser ||
        !initialUser.isActive
    ) {

        throw new AppError(
            "Invalid username or password",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    /* ======================================
       VERIFY PASSWORD OUTSIDE TRANSACTION
    ====================================== */

    const isPasswordValid =
        await verifyPassword(
            password,
            initialUser.password
        );

    if (!isPasswordValid) {

        throw new AppError(
            "Invalid username or password",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }


    /* ======================================
       TRANSACTIONAL AUTHENTICATION
    ====================================== */

    return prisma.$transaction(

        async (tx) => {

            /* ==============================
               LOCK LOCAL USER RECORD
            ============================== */

            const userLocked =
                await authRepository
                    .lockUserForAuthentication(
                        tx,
                        initialUser.id
                    );

            if (!userLocked) {

                throw new AppError(
                    "Invalid username or password",
                    401,
                    ErrorCodes.INVALID_CREDENTIALS
                );
            }

            /* ==============================
               RETRIEVE LATEST USER STATE
            ============================== */

            const currentUser =
                await authRepository
                    .findByIdWithRoles(
                        initialUser.id,
                        tx
                    );

            /* ==============================
               VALIDATE CURRENT ACCOUNT
            ============================== */

            if (
                !currentUser ||
                !currentUser.isActive
            ) {

                throw new AppError(
                    "Authentication failed",
                    401,
                    ErrorCodes.INVALID_CREDENTIALS
                );
            }

            /* ==============================
               DETECT CONCURRENT CHANGES
            ============================== */

            const credentialsChanged =
                currentUser.username !==
                    initialUser.username ||

                currentUser.password !==
                    initialUser.password;

            if (credentialsChanged) {

                throw new AppError(
                    "Invalid username or password",
                    401,
                    ErrorCodes.INVALID_CREDENTIALS
                );
            }

            /* ==============================
               VALIDATE LATEST BRANCH ACCESS
            ============================== */

            if (
                !canAuthenticateUser(
                    currentUser
                )
            ) {

                throw new AppError(
                    "Authentication failed",
                    401,
                    ErrorCodes.INVALID_CREDENTIALS
                );
            }

            /* ==============================
               MAP AUTHENTICATED USER
            ============================== */

            const authenticatedUser =
                mapAuthenticatedUser(
                    currentUser
                );

            /* ==============================
               GENERATE INSTALLATION JWT
            ============================== */

            const token =
                generateAccessToken({
                    id: currentUser.id,
                });

            /* ==============================
               VERIFY GENERATED TOKEN
            ============================== */

            const tokenPayload =
                verifyToken(token);

            /* ==============================
               CREATE LOCAL SESSION
            ============================== */

            await createAuthSession(
                {
                    sessionId:
                        tokenPayload.jti,

                    userId:
                        tokenPayload.id,

                    expiresAt:
                        new Date(
                            tokenPayload.exp * 1000
                        ),
                },

                tx
            );

            /* ==============================
               RETURN AUTHENTICATION RESULT
            ============================== */

            return {
                token,

                user: authenticatedUser,
            };
        },

        {
            isolationLevel: "ReadCommitted",

            maxWait: 10_000,

            timeout: 15_000,
        }
    );
}

/* ==========================================
   LOGOUT USER
========================================== */

export async function logoutUser(
    token: string
): Promise<void> {

    let payload:
        ReturnType<typeof verifyToken>;

    /* ======================================
       VERIFY AUTHENTICATION TOKEN
    ====================================== */

    try {

        payload = verifyToken(token);

    } catch {

        /*
         * Invalid or expired authentication
         * tokens cannot authenticate.
         *
         * Allow the controller to clear
         * the authentication cookie.
         */

        return;
    }

    /* ======================================
       PERMANENTLY REVOKE CURRENT SESSION
    ====================================== */

    await revokeAuthSession(
        payload.jti,
        payload.id,
        "LOGOUT"
    );
}