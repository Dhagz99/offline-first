import type {
    Request,
    Response,
    NextFunction,
} from "express";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    pushChangesService,
} from "./push.service";

/* ==========================================
   PUSH SYNCHRONIZATION EVENTS
========================================== */

export async function pushChangesController(
    req: Request,

    res: Response,

    next: NextFunction
) {
    try {

        /* ==========================================
           1. PREVENT RESPONSE CACHING
        ========================================== */

        res.setHeader(
            "Cache-Control",
            "no-store, private"
        );

        res.setHeader(
            "Pragma",
            "no-cache"
        );

        res.vary("x-branch-api-key");

        /* ==========================================
           2. AUTHENTICATED BRANCH
        ========================================== */

        const branch =
            res.locals.authenticatedBranch as
                AuthenticatedBranch | undefined;

        /* ==========================================
           3. PROCESS PUSH REQUEST
        ========================================== */

        const result =
            await pushChangesService(
                branch,
                req.body
            );

        /* ==========================================
           4. RETURN PUSH RESPONSE
        ========================================== */

        return res.status(200).json({
            success: true,

            message:
                "Synchronization push request processed",

            data: result,
        });

    } catch (error) {

        next(error);
    }
}