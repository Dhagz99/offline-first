
import type { AppSocket } from "../socket.types";

import { socketRooms } from "../socket-rooms";

/* ==========================================
   MANAGED ROOM PREFIXES
========================================== */

const MANAGED_ROOM_PREFIXES = [
    "user:",
    "branch:",
    "permission:",
    "central:permission:",
] as const;

/* ==========================================
   RESOLVE AUTHORIZED ROOMS
========================================== */

function resolveAuthorizedRooms(
    socket: AppSocket
): Set<string> {

    const { user, session } = socket.data;

    const rooms = new Set<string>();

    /* ======================================
       PERSONAL ROOM
    ====================================== */

    rooms.add(
        socketRooms.user(user.id)
    );

    /* ======================================
       BRANCH ROOM
    ====================================== */

    if (
        session.mode === "BRANCH" &&
        session.branchId
    ) {
        rooms.add(
            socketRooms.branch(
                session.branchId
            )
        );
    }

    /* ======================================
       PERMISSION ROOMS
    ====================================== */

    for (const permission of user.permissions) {

        rooms.add(
            socketRooms.permission(permission)
        );

        if (session.mode === "CENTRAL") {
            rooms.add(
                socketRooms.centralPermission(
                    permission
                )
            );
        }
    }

    return rooms;
}

/* ==========================================
   IDENTIFY MANAGED ROOMS
========================================== */

function isManagedRoom(
    room: string
): boolean {

    return MANAGED_ROOM_PREFIXES.some(
        (prefix) => room.startsWith(prefix)
    );
}

/* ==========================================
   SYNCHRONIZE SOCKET ROOMS
========================================== */

export async function syncSocketRooms(
    socket: AppSocket
): Promise<void> {

    if (!socket.connected) {
        return;
    }

    const authorizedRooms =
        resolveAuthorizedRooms(socket);

    /* ======================================
       REMOVE UNAUTHORIZED ROOMS FIRST
    ====================================== */

    for (const room of socket.rooms) {

        if (room === socket.id) {
            continue;
        }

        if (!isManagedRoom(room)) {
            continue;
        }

        if (!authorizedRooms.has(room)) {

            await socket.leave(room);

            console.info("[SOCKET ROOM] Left", {
                socketId: socket.id,
                room,
            });
        }
    }

    /* ======================================
       JOIN NEWLY AUTHORIZED ROOMS
    ====================================== */

    for (const room of authorizedRooms) {

        if (!socket.connected) {
            return;
        }

        if (!socket.rooms.has(room)) {

            await socket.join(room);

            console.info("[SOCKET ROOM] Joined", {
                socketId: socket.id,
                room,
            });
        }
    }
}
