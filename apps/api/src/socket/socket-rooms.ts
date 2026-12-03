import type { PermissionName } from "@repo/shared";

export const socketRooms = {

    user: (userId: string) =>
        `user:${userId}`,

    branch: (branchId: string) =>
        `branch:${branchId}`,

    permission: (permission: PermissionName) =>
        `permission:${permission}`,

    centralPermission: (permission: PermissionName) =>
        `central:permission:${permission}`,

} as const;