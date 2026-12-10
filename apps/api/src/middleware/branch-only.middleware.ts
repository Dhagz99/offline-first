import type {
    Request,
    Response,
    NextFunction,
} from "express";

import { appConfig } from "@/config/app.config";

import { AppError } from "@/errors/app-error";

import { ErrorCodes } from "@/errors/error-codes";

/* ==========================================
   BRANCH MODE ACCESS CONTROL
========================================== */

export function branchOnly(
    _req: Request,
    _res: Response,
    next: NextFunction
): void {
    if (!appConfig.isBranch) {
        return next(
            new AppError(
                "This operation is only available in BRANCH mode",
                403,
                ErrorCodes.BRANCH_MODE_REQUIRED
            )
        );
    }

    next();
}