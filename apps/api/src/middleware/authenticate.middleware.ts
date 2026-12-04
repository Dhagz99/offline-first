
import type {
    Request,
    Response,
    NextFunction,
} from "express";

import {
    verifyToken,
} from "@/modules/auth/internal/token.service";

import {
    authConfig,
} from "@/config/auth.config";

import {
    getAuthenticatedUser,
} from "@/modules/auth/auth.service";

import { AppError } from "@/errors/app-error";

/* ==========================================
   HTTP AUTHENTICATION
========================================== */

export async function authenticate(
    req: Request,
    res: Response,
    next: NextFunction
) {

    const token =
        req.cookies?.[authConfig.accessTokenCookie];

    /* ======================================
       VALIDATE AUTHENTICATION COOKIE
    ====================================== */

    if (!token || typeof token !== "string") {

        return res.status(401).json({
            success: false,
            message: "Unauthorized",
        });
    }

    let payload: ReturnType<typeof verifyToken>;

    /* ======================================
       VERIFY INSTALLATION JWT
    ====================================== */

    try {

        payload = verifyToken(token);

    } catch {

        return res.status(401).json({
            success: false,
            message: "Invalid or expired session",
        });
    }

    /* ======================================
       VALIDATE SESSION AND LOCAL ACCOUNT
    ====================================== */

    try {

        const user =
            await getAuthenticatedUser(
                payload.id,
                payload.jti
            );

        req.user = user;

        return next();

    } catch (error) {

        if (
            error instanceof AppError &&
            [401, 403, 404].includes(
                error.statusCode
            )
        ) {

            return res.status(401).json({
                success: false,
                message:
                    "Session or account access is no longer available",
            });
        }

        // Preserve existing global error handling
        // for database and unexpected failures.

        return next(error);
    }
}
