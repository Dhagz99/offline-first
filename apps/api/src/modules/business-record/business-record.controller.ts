import type {
    Request,
    Response,
    NextFunction,
} from "express";

import {
    businessRecordQuerySchema,
    businessRecordParamsSchema,
    createBusinessRecordSchema,
    updateBusinessRecordSchema,
    deleteBusinessRecordSchema,
} from "@repo/shared";

import { sendSuccess } from "@/lib/http/response";

import {
    listBusinessRecordsService,
    getBusinessRecordByIdService,
    createBusinessRecordService,
    updateBusinessRecordService,
    deleteBusinessRecordService,
} from "./business-record.service";

/* ==========================================
   LIST BUSINESS RECORDS
========================================== */

export async function listBusinessRecordsController(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    try {
        /* =========================
           VALIDATE QUERY PARAMETERS
        ========================= */

        const query =
            businessRecordQuerySchema.parse(
                req.query
            );

        /* =========================
           RETRIEVE BUSINESS RECORDS
        ========================= */

        const result =
            await listBusinessRecordsService(
                query
            );

        /* =========================
           RETURN PAGINATED RESPONSE
        ========================= */

        sendSuccess(res, result.data, {
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
}

/* ==========================================
   GET BUSINESS RECORD BY ID
========================================== */

export async function getBusinessRecordByIdController(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    try {
        /* =========================
           VALIDATE ROUTE PARAMETERS
        ========================= */

        const { id } =
            businessRecordParamsSchema.parse(
                req.params
            );

        /* =========================
           RETRIEVE BUSINESS RECORD
        ========================= */

        const result =
            await getBusinessRecordByIdService(
                id
            );

        /* =========================
           RETURN RESPONSE
        ========================= */

        sendSuccess(res, result);
    } catch (error) {
        next(error);
    }
}

/* ==========================================
   CREATE BUSINESS RECORD
========================================== */

export async function createBusinessRecordController(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    try {
        /* =========================
           VALIDATE REQUEST BODY
        ========================= */

        const body =
            createBusinessRecordSchema.parse(
                req.body
            );

        /* =========================
           CREATE BUSINESS RECORD
        ========================= */

        const result =
            await createBusinessRecordService(
                body
            );

        /* =========================
           RETURN CREATED RESPONSE
        ========================= */

        sendSuccess(res, result, {
            statusCode: 201,

            message:
                "Business record created successfully",
        });
    } catch (error) {
        next(error);
    }
}

/* ==========================================
   UPDATE BUSINESS RECORD
========================================== */

export async function updateBusinessRecordController(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    try {
        /* =========================
           VALIDATE ROUTE PARAMETERS
        ========================= */

        const { id } =
            businessRecordParamsSchema.parse(
                req.params
            );

        /* =========================
           VALIDATE REQUEST BODY
        ========================= */

        const body =
            updateBusinessRecordSchema.parse(
                req.body
            );

        /* =========================
           UPDATE BUSINESS RECORD
        ========================= */

        const result =
            await updateBusinessRecordService(
                id,
                body
            );

        /* =========================
           RETURN UPDATED RESPONSE
        ========================= */

        sendSuccess(res, result, {
            message:
                "Business record updated successfully",
        });
    } catch (error) {
        next(error);
    }
}

/* ==========================================
   DELETE BUSINESS RECORD
========================================== */

export async function deleteBusinessRecordController(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    try {
        /* =========================
           VALIDATE ROUTE PARAMETERS
        ========================= */

        const { id } =
            businessRecordParamsSchema.parse(
                req.params
            );

        /* =========================
           VALIDATE REQUEST BODY
        ========================= */

        const body =
            deleteBusinessRecordSchema.parse(
                req.body
            );

        /* =========================
           SOFT DELETE BUSINESS RECORD
        ========================= */

        const result =
            await deleteBusinessRecordService(
                id,
                body
            );

        /* =========================
           RETURN DELETED RESPONSE
        ========================= */

        sendSuccess(res, result, {
            message:
                "Business record deleted successfully",
        });
    } catch (error) {
        next(error);
    }
}