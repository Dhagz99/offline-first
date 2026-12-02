import * as authRepository from "./auth.repository";

import { AppError } from "@/errors/app-error";
import { ErrorCodes } from "@/errors/error-codes";

import type { LoginDTO } from "./auth.types";
import {
    generateAccessToken,
} from "./internal/token.service";

import {
    verifyPassword,
} from "./internal/password.service";

import {
    mapAuthenticatedUser,
} from "./auth.mapper";

import {
    canAuthenticateUser,
} from "./internal/branch-access.policy";

/* =========================
   GET AUTHENTICATED USER
========================= */

export async function getAuthenticatedUser(
    userId: string
) {
    const user =
        await authRepository.findByIdWithRoles(
            userId
        );

    if (!user || !canAuthenticateUser(user)) {
        throw new AppError(
            "Authentication failed",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    return mapAuthenticatedUser(user);
}
/* =========================
   LOGIN USER
========================= */


export async function loginUser(
    params: LoginDTO
) {
    const { username, password } = params;

    // ==========================================
    // 1. RETRIEVE LOCAL USER
    // ==========================================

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

    // ==========================================
    // 2. VERIFY PASSWORD
    // ==========================================

    const isPasswordValid = await verifyPassword(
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

    // ==========================================
    // 3. VALIDATE BRANCH ACCESS
    // ==========================================

    if (!canAuthenticateUser(user)) {
        throw new AppError(
            "Authentication failed",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    // ==========================================
    // 4. MAP AUTHENTICATED USER
    // ==========================================

    const authenticatedUser =
        mapAuthenticatedUser(user);

    // ==========================================
    // 5. GENERATE INSTALLATION-SPECIFIC JWT
    // ==========================================

    const token = generateAccessToken({
        id: user.id,
    });

    // ==========================================
    // 6. RETURN AUTHENTICATION RESULT
    // ==========================================

    return {
        token,
        user: authenticatedUser,
    };
}