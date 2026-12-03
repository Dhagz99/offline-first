
import { getIO } from "@/socket";

import type { User } from "@repo/shared";

import { socketRooms } from "../socket-rooms";

/* ==========================================
   USER CREATED
========================================== */

export function emitUserCreated(
    user: User
): void {

    getIO()
        .to(
            socketRooms.centralPermission(
                "USER_MANAGE"
            )
        )
        .emit("user:created", user);
}

/* ==========================================
   USER UPDATED
========================================== */

export function emitUserUpdated(
    user: User
): void {

    getIO()
        .to(
            socketRooms.centralPermission(
                "USER_MANAGE"
            )
        )
        .emit("user:updated", user);
}
