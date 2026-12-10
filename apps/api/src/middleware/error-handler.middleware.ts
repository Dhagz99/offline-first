import type {
    Request,
    Response,
    NextFunction,
} from "express";

import { ZodError } from "zod";

import { AppError } from "@/errors/app-error";
import { ErrorCodes } from "@/errors/error-codes";

/* ==========================================
   GLOBAL ERROR HANDLER
========================================== */

export function errorHandler(
    error: unknown,
    req: Request,
    res: Response,
    _next: NextFunction
) {
    /* ======================================
       APPLICATION ERRORS
    ====================================== */

    if (error instanceof AppError) {
        req.log.warn(
            {
                code: error.code,
                statusCode: error.statusCode,
                requestId: req.id,
                path: req.originalUrl,
            },
            error.message
        );

        return res.status(error.statusCode).json({
            success: false,
            code: error.code,
            message: error.message,
        });
    }

    /* ======================================
       ZOD VALIDATION ERRORS
    ====================================== */

    if (error instanceof ZodError) {
        req.log.warn(
            {
                code: ErrorCodes.VALIDATION_ERROR,
                statusCode: 400,
                requestId: req.id,
                path: req.originalUrl,
            },
            "Request validation failed"
        );

        return res.status(400).json({
            success: false,

            code: ErrorCodes.VALIDATION_ERROR,

            message:
                error.issues[0]?.message ??
                "Validation failed",

            errors: error.issues.map((issue) => ({
                path: issue.path.map(String).join("."),
                message: issue.message,
            })),
        });
    }

    /* ======================================
       UNEXPECTED APPLICATION ERRORS
    ====================================== */

    req.log.error(
        {
            err: error,
            requestId: req.id,
            userId: req.user?.id,
            method: req.method,
            path: req.originalUrl,
        },
        "Unhandled application error"
    );

    return res.status(500).json({
        success: false,

        code: ErrorCodes.INTERNAL_SERVER_ERROR,

        message: "Internal server error",
    });
}