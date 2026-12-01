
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

export async function authenticate(
    req: Request,
    res: Response,
    next: NextFunction
) {
    const token =
        req.cookies?.[authConfig.accessTokenCookie];

    if (!token || typeof token !== "string") {
        return res.status(401).json({
            success: false,
            message: "Unauthorized",
        });
    }

    let payload: ReturnType<typeof verifyToken>;

    try {
        payload = verifyToken(token);
    } catch {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired session",
        });
    }

    try {
        // Always retrieve current local account information.
        const user = await getAuthenticatedUser(
            payload.id
        );

        req.user = user;

        return next();
    } catch (error) {
        if (
            error instanceof AppError &&
            [401, 403, 404].includes(error.statusCode)
        ) {
            return res.status(401).json({
                success: false,
                message: "Account access is no longer available",
            });
        }

        // Database and unexpected server errors should
        // be handled by the global error handler.
        return next(error);
    }
}
