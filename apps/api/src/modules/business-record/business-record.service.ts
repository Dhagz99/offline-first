import {
    Prisma,
} from "../../../generated/prisma/client";

import {
    createBusinessRecordSchema,
    type CreateBusinessRecordInput,
    type BusinessRecordPayload,
    businessRecordParamsSchema,
    updateBusinessRecordSchema,
    deleteBusinessRecordSchema,
    businessRecordListResultSchema,
    BusinessRecordListResult,
    businessRecordQuerySchema,
    BUSINESS_RECORD_MAX_OFFSET,
} from "@repo/shared";

import { prisma } from "@/lib/database/prisma";

import { appConfig } from "@/config/app.config";

import { AppError } from "@/errors/app-error";

import { ErrorCodes } from "@/errors/error-codes";

import {
    createOutboxEvent,
} from "@/modules/sync/outbox/outbox.service";

import {
    createBusinessRecordRepo,
    deleteBusinessRecordRepo,
    findBusinessRecordByIdRepo,
    findBusinessRecordByReferenceRepo,
    listBusinessRecordsRepo,
    updateBusinessRecordRepo,
} from "./business-record.repository";

import {
    mapBusinessRecordPayload,
    mapBusinessRecordPayloadList,
} from "./business-record.mapper";
import { UpdateBusinessRecordInput } from "@repo/shared";
import { DeleteBusinessRecordInput } from "@repo/shared";
import { BusinessRecordQueryInput } from "../../../../../packages/shared/dist";

/* =========================
   BRANCH MODE VALIDATION
========================= */

function getBusinessRecordBranchId(): string {
    if (!appConfig.isBranch) {
        throw new AppError(
            "Business record operations require BRANCH mode",
            403,
            ErrorCodes.BRANCH_MODE_REQUIRED
        );
    }

    const branchId = appConfig.branch.id;

    if (!branchId) {
        throw new AppError(
            "Local branch ID is not configured",
            500,
            ErrorCodes.INVALID_BRANCH
        );
    }

    return branchId;
}

/* =========================
   LOCAL BRANCH VALIDATION
========================= */

async function validateLocalBranch(
    tx: Prisma.TransactionClient,
    branchId: string
): Promise<void> {
    const branch = await tx.branch.findUnique({
        where: {
            id: branchId,
        },

        select: {
            id: true,

            isActive: true,
        },
    });

    if (!branch) {
        throw new AppError(
            "Local branch was not found",
            404,
            ErrorCodes.BRANCH_NOT_FOUND
        );
    }

    if (!branch.isActive) {
        throw new AppError(
            "Local branch is inactive",
            403,
            ErrorCodes.BRANCH_INACTIVE
        );
    }
}

/* =========================
   CREATE BUSINESS RECORD
========================= */

export async function createBusinessRecordService(
    input: CreateBusinessRecordInput
): Promise<BusinessRecordPayload> {
    /* =========================
       VALIDATE APPLICATION MODE
    ========================= */

    const branchId = getBusinessRecordBranchId();

    /* =========================
       VALIDATE INPUT
    ========================= */

    const parsed =
        createBusinessRecordSchema.safeParse(input);

    if (!parsed.success) {
        throw new AppError(
            parsed.error.issues[0]?.message
                ?? "Invalid business record input",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const data = parsed.data;

    try {
        return await prisma.$transaction(
            async (tx) => {
                /* =========================
                   VALIDATE LOCAL BRANCH
                ========================= */

                await validateLocalBranch(
                    tx,
                    branchId
                );

                /* =========================
                   CHECK DUPLICATE REFERENCE
                ========================= */

                const existingRecord =
                    await findBusinessRecordByReferenceRepo(
                        tx,
                        branchId,
                        data.referenceNumber
                    );

                if (existingRecord) {
                    throw new AppError(
                        "Business record reference already exists",
                        409,
                        ErrorCodes.BUSINESS_RECORD_ALREADY_EXISTS
                    );
                }

                /* =========================
                   CREATE BUSINESS RECORD
                ========================= */

                const record =
                    await createBusinessRecordRepo(
                        tx,
                        {
                            branchId,

                            referenceNumber:
                                data.referenceNumber,

                            description:
                                data.description,

                            amount:
                                data.amount,
                        }
                    );

                /* =========================
                   MAP SYNC PAYLOAD
                ========================= */

                const payload =
                    mapBusinessRecordPayload(record);

                /* =========================
                   CREATE OUTBOX EVENT
                ========================= */

                await createOutboxEvent(tx, {
                    entityType: "BUSINESS_RECORD",

                    entityId: record.id,

                    operation: "CREATE",

                    baseVersion: null,

                    payload,
                });

                /* =========================
                   RETURN CREATED RECORD
                ========================= */

                return payload;
            },

            {
                isolationLevel: "ReadCommitted",

                maxWait: 10_000,

                timeout: 30_000,
            }
        );
    } catch (error) {
        /* =========================
           CONCURRENT DUPLICATE
        ========================= */

        if (
            error instanceof
                Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
        ) {
            const existingRecord =
                await prisma.businessRecord.findUnique({
                    where: {
                        branchId_referenceNumber: {
                            branchId,

                            referenceNumber:
                                data.referenceNumber,
                        },
                    },

                    select: {
                        id: true,
                    },
                });

            if (existingRecord) {
                throw new AppError(
                    "Business record reference already exists",
                    409,
                    ErrorCodes.BUSINESS_RECORD_ALREADY_EXISTS
                );
            }
        }

        throw error;
    }
}


/* =========================
   UPDATE BUSINESS RECORD
========================= */

export async function updateBusinessRecordService(
    id: string,
    input: UpdateBusinessRecordInput
): Promise<BusinessRecordPayload> {
    /* =========================
       VALIDATE APPLICATION MODE
    ========================= */

    const branchId = getBusinessRecordBranchId();

    /* =========================
       VALIDATE RECORD ID
    ========================= */

    const parsedParams =
        businessRecordParamsSchema.safeParse({
            id,
        });

    if (!parsedParams.success) {
        throw new AppError(
            "Invalid business record ID",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const recordId = parsedParams.data.id;

    /* =========================
       VALIDATE UPDATE INPUT
    ========================= */

    const parsed =
        updateBusinessRecordSchema.safeParse(input);

    if (!parsed.success) {
        throw new AppError(
            parsed.error.issues[0]?.message
                ?? "Invalid business record input",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const data = parsed.data;

    try {
        return await prisma.$transaction(
            async (tx) => {
                /* =========================
                   VALIDATE LOCAL BRANCH
                ========================= */

                await validateLocalBranch(
                    tx,
                    branchId
                );

                /* =========================
                   FIND EXISTING RECORD
                ========================= */

                const existingRecord =
                    await findBusinessRecordByIdRepo(
                        tx,
                        recordId,
                        branchId
                    );

                if (!existingRecord) {
                    throw new AppError(
                        "Business record was not found",
                        404,
                        ErrorCodes.BUSINESS_RECORD_NOT_FOUND
                    );
                }

                /* =========================
                   VALIDATE RECORD STATUS
                ========================= */

                if (existingRecord.isDeleted) {
                    throw new AppError(
                        "Deleted business records cannot be updated",
                        409,
                        ErrorCodes.BUSINESS_RECORD_DELETED
                    );
                }

                /* =========================
                   VALIDATE EXPECTED VERSION
                ========================= */

                if (
                    existingRecord.version !==
                    data.expectedVersion
                ) {
                    throw new AppError(
                        "Business record has been modified. Refresh the record and try again.",
                        409,
                        ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT
                    );
                }

                /* =========================
                   PREVENT VERSION OVERFLOW
                ========================= */

                if (
                    existingRecord.version >=
                    2_147_483_647
                ) {
                    throw new AppError(
                        "Business record version limit has been reached",
                        409,
                        ErrorCodes.BUSINESS_RECORD_VERSION_LIMIT
                    );
                }

                /* =========================
                   CHECK DUPLICATE REFERENCE
                ========================= */

                if (
                    data.referenceNumber !== undefined &&
                    data.referenceNumber !==
                        existingRecord.referenceNumber
                ) {
                    const duplicateRecord =
                        await findBusinessRecordByReferenceRepo(
                            tx,
                            branchId,
                            data.referenceNumber
                        );

                    if (
                        duplicateRecord &&
                        duplicateRecord.id !== recordId
                    ) {
                        throw new AppError(
                            "Business record reference already exists",
                            409,
                            ErrorCodes.BUSINESS_RECORD_ALREADY_EXISTS
                        );
                    }
                }

                /* =========================
                   ATOMIC RECORD UPDATE
                ========================= */

                const updatedRecord =
                    await updateBusinessRecordRepo(
                        tx,
                        {
                            id: recordId,

                            branchId,

                            ...data,
                        }
                    );

                if (!updatedRecord) {
                    throw new AppError(
                        "Business record has been modified by another transaction. Refresh and try again.",
                        409,
                        ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT
                    );
                }

                /* =========================
                   MAP SYNC PAYLOAD
                ========================= */

                const payload =
                    mapBusinessRecordPayload(
                        updatedRecord
                    );

                /* =========================
                   CREATE UPDATE EVENT
                ========================= */

                await createOutboxEvent(tx, {
                    entityType: "BUSINESS_RECORD",

                    entityId: updatedRecord.id,

                    operation: "UPDATE",

                    baseVersion:
                        existingRecord.version,

                    payload,
                });

                /* =========================
                   RETURN UPDATED RECORD
                ========================= */

                return payload;
            },

            {
                isolationLevel: "ReadCommitted",

                maxWait: 10_000,

                timeout: 30_000,
            }
        );
    } catch (error) {
        /* =========================
           CONCURRENT DUPLICATE
        ========================= */

        if (
            error instanceof
                Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002" &&
            data.referenceNumber !== undefined
        ) {
            const duplicateRecord =
                await prisma.businessRecord.findUnique({
                    where: {
                        branchId_referenceNumber: {
                            branchId,

                            referenceNumber:
                                data.referenceNumber,
                        },
                    },

                    select: {
                        id: true,
                    },
                });

            if (
                duplicateRecord &&
                duplicateRecord.id !== recordId
            ) {
                throw new AppError(
                    "Business record reference already exists",
                    409,
                    ErrorCodes.BUSINESS_RECORD_ALREADY_EXISTS
                );
            }
        }

        throw error;
    }
}

/* =========================
   DELETE BUSINESS RECORD
========================= */

export async function deleteBusinessRecordService(
    id: string,
    input: DeleteBusinessRecordInput
): Promise<BusinessRecordPayload> {
    /* =========================
       VALIDATE APPLICATION MODE
    ========================= */

    const branchId = getBusinessRecordBranchId();

    /* =========================
       VALIDATE RECORD ID
    ========================= */

    const parsedParams =
        businessRecordParamsSchema.safeParse({
            id,
        });

    if (!parsedParams.success) {
        throw new AppError(
            "Invalid business record ID",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const recordId = parsedParams.data.id;

    /* =========================
       VALIDATE DELETE INPUT
    ========================= */

    const parsed =
        deleteBusinessRecordSchema.safeParse(input);

    if (!parsed.success) {
        throw new AppError(
            parsed.error.issues[0]?.message
                ?? "Invalid business record deletion input",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const data = parsed.data;

    /* =========================
       TRANSACTIONAL SOFT DELETE
    ========================= */

    return prisma.$transaction(
        async (tx) => {
            /* =========================
               VALIDATE LOCAL BRANCH
            ========================= */

            await validateLocalBranch(
                tx,
                branchId
            );

            /* =========================
               FIND EXISTING RECORD
            ========================= */

            const existingRecord =
                await findBusinessRecordByIdRepo(
                    tx,
                    recordId,
                    branchId
                );

            if (!existingRecord) {
                throw new AppError(
                    "Business record was not found",
                    404,
                    ErrorCodes.BUSINESS_RECORD_NOT_FOUND
                );
            }

            /* =========================
               PREVENT REPEATED DELETION
            ========================= */

            if (existingRecord.isDeleted) {
                throw new AppError(
                    "Business record has already been deleted",
                    409,
                    ErrorCodes.BUSINESS_RECORD_DELETED
                );
            }

            /* =========================
               VALIDATE EXPECTED VERSION
            ========================= */

            if (
                existingRecord.version !==
                data.expectedVersion
            ) {
                throw new AppError(
                    "Business record has been modified. Refresh the record and try again.",
                    409,
                    ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT
                );
            }

            /* =========================
               PREVENT VERSION OVERFLOW
            ========================= */

            if (
                existingRecord.version >=
                2_147_483_647
            ) {
                throw new AppError(
                    "Business record version limit has been reached",
                    409,
                    ErrorCodes.BUSINESS_RECORD_VERSION_LIMIT
                );
            }

            /* =========================
               ATOMIC SOFT DELETE
            ========================= */

            const deletedRecord =
                await deleteBusinessRecordRepo(
                    tx,
                    {
                        id: recordId,

                        branchId,

                        expectedVersion:
                            data.expectedVersion,
                    }
                );

            if (!deletedRecord) {
                throw new AppError(
                    "Business record has been modified by another transaction. Refresh and try again.",
                    409,
                    ErrorCodes.BUSINESS_RECORD_VERSION_CONFLICT
                );
            }

            /* =========================
               MAP SYNC PAYLOAD
            ========================= */

            const payload =
                mapBusinessRecordPayload(
                    deletedRecord
                );

            /* =========================
               CREATE DELETE EVENT
            ========================= */

            await createOutboxEvent(tx, {
                entityType: "BUSINESS_RECORD",

                entityId: deletedRecord.id,

                operation: "DELETE",

                baseVersion:
                    existingRecord.version,

                payload,
            });

            /* =========================
               RETURN DELETED RECORD
            ========================= */

            return payload;
        },

        {
            isolationLevel: "ReadCommitted",

            maxWait: 10_000,

            timeout: 30_000,
        }
    );
}


/* =========================
   LIST BUSINESS RECORDS
========================= */

export async function listBusinessRecordsService(
    input: BusinessRecordQueryInput = {}
): Promise<BusinessRecordListResult> {
    /* =========================
       VALIDATE APPLICATION MODE
    ========================= */

    const branchId = getBusinessRecordBranchId();

    /* =========================
       VALIDATE QUERY PARAMETERS
    ========================= */

    const parsed =
        businessRecordQuerySchema.safeParse(input);

    if (!parsed.success) {
        throw new AppError(
            parsed.error.issues[0]?.message
                ?? "Invalid business record query",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const query = parsed.data;

    /* =========================
       VALIDATE PAGINATION OFFSET
    ========================= */

    const offset =
        (query.page - 1) * query.limit;

    if (
        !Number.isSafeInteger(offset) ||
        offset > BUSINESS_RECORD_MAX_OFFSET
    ) {
        throw new AppError(
            "Requested pagination offset exceeds the allowed limit",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    /* =========================
       CONSISTENT READ TRANSACTION
    ========================= */

    return prisma.$transaction(
        async (tx) => {
            /* =========================
               VALIDATE LOCAL BRANCH
            ========================= */

            await validateLocalBranch(
                tx,
                branchId
            );

            /* =========================
               RETRIEVE BUSINESS RECORDS
            ========================= */

            const { records, total } =
                await listBusinessRecordsRepo(
                    tx,
                    {
                        ...query,

                        branchId,
                    }
                );

            /* =========================
               MAP BUSINESS RECORDS
            ========================= */

            const data =
                mapBusinessRecordPayloadList(
                    records
                );

            /* =========================
               PAGINATION METADATA
            ========================= */

            const totalPages = Math.ceil(
                total / query.limit
            );

            /* =========================
               VALIDATE RESPONSE
            ========================= */

            return businessRecordListResultSchema.parse({
                data,

                pagination: {
                    page: query.page,

                    limit: query.limit,

                    total,

                    totalPages,

                    hasNextPage:
                        query.page < totalPages,

                    hasPreviousPage:
                        totalPages > 0 &&
                        query.page > 1,
                },
            });
        },

        {
            isolationLevel: "RepeatableRead",

            maxWait: 10_000,

            timeout: 30_000,
        }
    );
}

/* =========================
   GET BUSINESS RECORD BY ID
========================= */

export async function getBusinessRecordByIdService(
    id: string
): Promise<BusinessRecordPayload> {
    /* =========================
       VALIDATE APPLICATION MODE
    ========================= */

    const branchId = getBusinessRecordBranchId();

    /* =========================
       VALIDATE RECORD ID
    ========================= */

    const parsedParams =
        businessRecordParamsSchema.safeParse({
            id,
        });

    if (!parsedParams.success) {
        throw new AppError(
            "Invalid business record ID",
            400,
            ErrorCodes.VALIDATION_ERROR
        );
    }

    const recordId = parsedParams.data.id;

    /* =========================
       READ BUSINESS RECORD
    ========================= */

    return prisma.$transaction(
        async (tx) => {
            /* =========================
               VALIDATE LOCAL BRANCH
            ========================= */

            await validateLocalBranch(
                tx,
                branchId
            );

            /* =========================
               FIND BUSINESS RECORD
            ========================= */

            const record =
                await findBusinessRecordByIdRepo(
                    tx,
                    recordId,
                    branchId
                );

            /* =========================
               VALIDATE RECORD EXISTENCE
            ========================= */

            if (!record) {
                throw new AppError(
                    "Business record was not found",
                    404,
                    ErrorCodes.BUSINESS_RECORD_NOT_FOUND
                );
            }

            /* =========================
               RETURN BUSINESS RECORD
            ========================= */

            return mapBusinessRecordPayload(
                record
            );
        },

        {
            isolationLevel: "RepeatableRead",

            maxWait: 10_000,

            timeout: 30_000,
        }
    );
}