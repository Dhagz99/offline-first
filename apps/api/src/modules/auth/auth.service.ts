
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

    const user =
        await authRepository.findByUsernameWithRoles(
            username
        );

    if (!user || !user.isActive) {

        throw new AppError(
            "Invalid username or password",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    /* ======================================
       VERIFY PASSWORD
    ====================================== */

    const isPasswordValid =
        await verifyPassword(
            password,
            user.password
        );

    if (!isPasswordValid) {

        throw new AppError(
            "Invalid username or password",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    /* ======================================
       VALIDATE ACCOUNT AND BRANCH ACCESS
    ====================================== */

    if (!canAuthenticateUser(user)) {

        throw new AppError(
            "Authentication failed",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    /* ======================================
       MAP AUTHENTICATED USER
    ====================================== */

    const authenticatedUser =
        mapAuthenticatedUser(user);

    /* ======================================
       GENERATE INSTALLATION-SPECIFIC JWT
    ====================================== */

    const token =
        generateAccessToken({
            id: user.id,
        });

    /* ======================================
       EXTRACT VERIFIED TOKEN PAYLOAD
    ====================================== */

    const tokenPayload =
        verifyToken(token);

    /* ======================================
       CREATE LOCAL AUTHENTICATION SESSION
    ====================================== */

    await createAuthSession({
        sessionId:
            tokenPayload.jti,

        userId:
            tokenPayload.id,

        expiresAt:
            new Date(
                tokenPayload.exp * 1000
            ),
    });

    /* ======================================
       RETURN AUTHENTICATION RESULT
    ====================================== */

    return {
        token,

        user: authenticatedUser,
    };
}


/* ==========================================
   LOGOUT USER
========================================== */

/* ==========================================
   LOGOUT USER
========================================== */

export async function logoutUser(
    token: string
): Promise<void> {

    const payload = verifyToken(token);

    await revokeAuthSession(
        payload.jti,
        payload.id,
        "LOGOUT"
    );
}


