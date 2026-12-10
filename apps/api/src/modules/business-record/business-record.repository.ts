import { BusinessRecordQuery } from "../../../../../packages/shared/dist";
import type {
    Prisma,
    BusinessRecord,
} from "../../../generated/prisma/client";

import type {
    CreateBusinessRecordInput,
    UpdateBusinessRecordInput,
} from "@repo/shared";

/* =========================
   REPOSITORY TYPES
========================= */

type CreateBusinessRecordRepoInput =
    CreateBusinessRecordInput & {
        branchId: string;
    };

type UpdateBusinessRecordRepoInput =
    UpdateBusinessRecordInput & {
        id: string;

        branchId: string;
    };

type ListBusinessRecordsRepoInput =
    BusinessRecordQuery & {
        branchId: string;
    };

type ListBusinessRecordsRepoResult = {
    records: BusinessRecord[];
    total: number;
};

/* =========================
   CREATE BUSINESS RECORD
========================= */

export async function createBusinessRecordRepo(
    tx: Prisma.TransactionClient,
    input: CreateBusinessRecordRepoInput
): Promise<BusinessRecord> {
    return tx.businessRecord.create({
        data: {
            branchId: input.branchId,

            referenceNumber:
                input.referenceNumber,

            description:
                input.description,

            amount:
                input.amount,

            version: 1,

            isDeleted: false,

            deletedAt: null,
        },
    });
}

/* =========================
   FIND RECORD BY REFERENCE
========================= */

export async function findBusinessRecordByReferenceRepo(
    tx: Prisma.TransactionClient,
    branchId: string,
    referenceNumber: string
): Promise<BusinessRecord | null> {
    return tx.businessRecord.findUnique({
        where: {
            branchId_referenceNumber: {
                branchId,

                referenceNumber,
            },
        },
    });
}

/* =========================
   FIND RECORD BY ID
========================= */

export async function findBusinessRecordByIdRepo(
    tx: Prisma.TransactionClient,
    id: string,
    branchId: string
): Promise<BusinessRecord | null> {
    return tx.businessRecord.findFirst({
        where: {
            id,

            branchId,
        },
    });
}

/* =========================
   UPDATE BUSINESS RECORD
========================= */

export async function updateBusinessRecordRepo(
    tx: Prisma.TransactionClient,
    input: UpdateBusinessRecordRepoInput
): Promise<BusinessRecord | null> {
    const result =
        await tx.businessRecord.updateMany({
            where: {
                id: input.id,

                branchId: input.branchId,

                version: input.expectedVersion,

                isDeleted: false,
            },

            data: {
                ...(input.referenceNumber !== undefined
                    ? {
                        referenceNumber:
                            input.referenceNumber,
                    }
                    : {}),

                ...(input.description !== undefined
                    ? {
                        description:
                            input.description,
                    }
                    : {}),

                ...(input.amount !== undefined
                    ? {
                        amount: input.amount,
                    }
                    : {}),

                version: {
                    increment: 1,
                },
            },
        });

    if (result.count !== 1) {
        return null;
    }

    return findBusinessRecordByIdRepo(
        tx,
        input.id,
        input.branchId
    );
}


/* =========================
   SOFT DELETE BUSINESS RECORD
========================= */

type DeleteBusinessRecordRepoInput = {
    id: string;
    branchId: string;
    expectedVersion: number;
};

export async function deleteBusinessRecordRepo(
    tx: Prisma.TransactionClient,
    input: DeleteBusinessRecordRepoInput
): Promise<BusinessRecord | null> {
    const deletedAt = new Date();

    const result =
        await tx.businessRecord.updateMany({
            where: {
                id: input.id,

                branchId: input.branchId,

                version: input.expectedVersion,

                isDeleted: false,
            },

            data: {
                isDeleted: true,

                deletedAt,

                updatedAt: deletedAt,

                version: {
                    increment: 1,
                },
            },
        });

    if (result.count !== 1) {
        return null;
    }

    return findBusinessRecordByIdRepo(
        tx,
        input.id,
        input.branchId
    );
}



/* =========================
   LIST BUSINESS RECORDS
========================= */

export async function listBusinessRecordsRepo(
    tx: Prisma.TransactionClient,
    input: ListBusinessRecordsRepoInput
): Promise<ListBusinessRecordsRepoResult> {
    const {
        branchId,
        page,
        limit,
        search,
        status,
        sortBy,
        sortOrder,
    } = input;

    /* =========================
       PAGINATION
    ========================= */

    const skip = (page - 1) * limit;

    /* =========================
       BRANCH DATA ISOLATION
    ========================= */

    const where: Prisma.BusinessRecordWhereInput = {
        branchId,
    };

    /* =========================
       STATUS FILTER
    ========================= */

    if (status === "ACTIVE") {
        where.isDeleted = false;
    }

    if (status === "DELETED") {
        where.isDeleted = true;
    }

    /* =========================
       SEARCH FILTER
    ========================= */

    const keyword = search?.trim();

    if (keyword) {
        where.OR = [
            {
                referenceNumber: {
                    contains: keyword,
                    mode: "insensitive",
                },
            },
            {
                description: {
                    contains: keyword,
                    mode: "insensitive",
                },
            },
        ];
    }

    /* =========================
       SORT CONFIGURATION
    ========================= */

    const orderBy:
        Prisma.BusinessRecordOrderByWithRelationInput[] = [
            {
                [sortBy]: sortOrder,
            },
            {
                id: "asc",
            },
        ];

    /* =========================
       RETRIEVE RECORDS
    ========================= */

    const [records, total] = await Promise.all([
        tx.businessRecord.findMany({
            where,

            orderBy,

            skip,

            take: limit,
        }),

        tx.businessRecord.count({
            where,
        }),
    ]);

    return {
        records,
        total,
    };
}