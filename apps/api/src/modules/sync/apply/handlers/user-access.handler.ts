
import type {
    Prisma,
} from "../../../../../generated/prisma/client";

import type {
    UserAccessPayload,
    UserAccessDeletePayload,
} from "@repo/shared";

import {
    SyncApplyError,
} from "../sync-apply.types";

/* ==========================================
   REVOKED USER CONFIGURATION
========================================== */

const REVOKED_USERNAME_PREFIX = "__revoked__";

function generateRevokedUsername(
    userId: string
): string {

    return `${REVOKED_USERNAME_PREFIX}${userId}`;
}

/* ==========================================
   ARCHIVE REVOKED USER
========================================== */

async function archiveRevokedUser(
    tx: Prisma.TransactionClient,

    userId: string
): Promise<void> {

    await tx.user.updateMany({
        where: {
            id: userId,

            isActive: false,

            branches: {
                none: {},
            },

            roles: {
                none: {},
            },
        },

        data: {
            username:
                generateRevokedUsername(userId),

            email: null,

            isActive: false,
        },
    });
}

/* ==========================================
   RESOLVE LEGACY USER IDENTITY CONFLICTS
========================================== */

async function resolveUserIdentityConflicts(
    tx: Prisma.TransactionClient,

    user: UserAccessPayload["user"]
): Promise<void> {

    const identityConditions: Prisma.UserWhereInput[] = [
        {
            username: user.username,
        },
    ];

    if (user.email !== null && user.email !== undefined) {

        identityConditions.push({
            email: user.email,
        });
    }

    const conflictingUsers =
        await tx.user.findMany({
            where: {
                id: {
                    not: user.id,
                },

                OR: identityConditions,
            },

            select: {
                id: true,

                isActive: true,

                _count: {
                    select: {
                        branches: true,

                        roles: true,
                    },
                },
            },
        });

    for (const conflictingUser of conflictingUsers) {

        /* ==================================
           NEVER ARCHIVE AN AUTHORIZED USER
        ================================== */

        if (
            conflictingUser.isActive ||
            conflictingUser._count.branches > 0 ||
            conflictingUser._count.roles > 0
        ) {

            throw new SyncApplyError(
                "DATABASE_CONFLICT",
                "Incoming user identity conflicts with an existing local account that has not been fully revoked"
            );
        }

        /* ==================================
           ARCHIVE LEGACY REVOKED ACCOUNT
        ================================== */

        await archiveRevokedUser(
            tx,

            conflictingUser.id
        );

        console.info(
            "[SYNC USER] Revoked identity archived",
            {
                archivedUserId:
                    conflictingUser.id,

                incomingUserId:
                    user.id,
            }
        );
    }
}

/* ==========================================
   UPSERT USER ACCESS
========================================== */

export async function applyUserAccessUpsert(
    tx: Prisma.TransactionClient,

    payload: UserAccessPayload
) {

    /* ======================================
       RESOLVE USER IDENTITY CONFLICTS
    ====================================== */

    await resolveUserIdentityConflicts(
        tx,

        payload.user
    );

    /* ======================================
       UPSERT PERMISSIONS
    ====================================== */

    for (const permission of payload.permissions) {

        const {
            id,
            createdAt,
            updatedAt,
            ...fields
        } = permission;

        const data = {
            ...fields,

            createdAt: new Date(createdAt),

            updatedAt: new Date(updatedAt),
        };

        await tx.permission.upsert({
            where: {
                id,
            },

            create: {
                id,
                ...data,
            },

            update: data,
        });
    }

    /* ======================================
       UPSERT ROLES
    ====================================== */

    for (const role of payload.roles) {

        const {
            id,
            createdAt,
            updatedAt,
            ...fields
        } = role;

        const data = {
            ...fields,

            createdAt: new Date(createdAt),

            updatedAt: new Date(updatedAt),
        };

        await tx.role.upsert({
            where: {
                id,
            },

            create: {
                id,
                ...data,
            },

            update: data,
        });
    }

    /* ======================================
       REPLACE ROLE PERMISSIONS
    ====================================== */

    for (const role of payload.roles) {

        const assignments =
            payload.rolePermissions.filter(
                (item) => item.roleId === role.id
            );

        await tx.rolePermission.deleteMany({
            where: {
                roleId: role.id,
            },
        });

        if (assignments.length > 0) {

            await tx.rolePermission.createMany({
                data: assignments,
            });
        }
    }

    /* ======================================
       UPSERT USER
    ====================================== */

    const {
        id: userId,
        createdAt,
        updatedAt,
        ...userFields
    } = payload.user;

    const userData = {
        ...userFields,

        createdAt: new Date(createdAt),

        updatedAt: new Date(updatedAt),
    };

    await tx.user.upsert({
        where: {
            id: userId,
        },

        create: {
            id: userId,

            ...userData,
        },

        update: userData,
    });

    /* ======================================
       REPLACE USER ROLES
    ====================================== */

    await tx.userRole.deleteMany({
        where: {
            userId,
        },
    });

    if (payload.userRoles.length > 0) {

        await tx.userRole.createMany({
            data: payload.userRoles.map(
                (assignment) => ({
                    userId:
                        assignment.userId,

                    roleId:
                        assignment.roleId,

                    assignedAt:
                        new Date(
                            assignment.assignedAt
                        ),
                })
            ),
        });
    }

    /* ======================================
       REPLACE BRANCH ASSIGNMENT
    ====================================== */

    await tx.userBranch.deleteMany({
        where: {
            userId,
        },
    });

    if (payload.userBranches.length > 0) {

        await tx.userBranch.createMany({
            data: payload.userBranches.map(
                (assignment) => ({
                    userId:
                        assignment.userId,

                    branchId:
                        assignment.branchId,

                    assignedAt:
                        new Date(
                            assignment.assignedAt
                        ),
                })
            ),
        });
    }
}

/* ==========================================
   REMOVE USER ACCESS
========================================== */

export async function applyUserAccessDelete(
    tx: Prisma.TransactionClient,

    payload: UserAccessDeletePayload
) {

    const {
        userId,
        branchId,
    } = payload;

    /* ======================================
       REMOVE BRANCH ASSIGNMENT
    ====================================== */

    await tx.userBranch.deleteMany({
        where: {
            userId,
            branchId,
        },
    });

    /* ======================================
       REMOVE USER ROLES
    ====================================== */

    await tx.userRole.deleteMany({
        where: {
            userId,
        },
    });

    /* ======================================
       DEACTIVATE USER
    ====================================== */

    await tx.user.updateMany({
        where: {
            id: userId,
        },

        data: {
            isActive: false,
        },
    });

    /* ======================================
       RELEASE REVOKED LOGIN IDENTITY
    ====================================== */

    await archiveRevokedUser(
        tx,

        userId
    );
}
