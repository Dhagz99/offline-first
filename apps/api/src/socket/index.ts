
import {
    authenticateSocket,
} from "./socket-auth";

import {
    registerSocketSessionValidation,
} from "./services/socket-session.service";

import {
    syncSocketRooms,
} from "./services/socket-room.service";

import type {
    AppSocketServer,
} from "./socket.types";

let ioInstance: AppSocketServer | null = null;

/* ==========================================
   REGISTER SOCKET HANDLERS
========================================== */

export function registerSocketHandlers(
    io: AppSocketServer
): void {

    ioInstance = io;

    /* ======================================
       AUTHENTICATION MIDDLEWARE
    ====================================== */

    io.use(authenticateSocket);

    /* ======================================
       SOCKET CONNECTION
    ====================================== */

    io.on("connection", async (socket) => {

        const { user, session } = socket.data;

        /* ==================================
           ERROR HANDLING
        ================================== */

        socket.on("error", (error) => {

            console.warn("[SOCKET] Error", {
                socketId: socket.id,
                message: error.message,
            });

        });

        /* ==================================
           DISCONNECTION
        ================================== */

        socket.on("disconnect", (reason) => {

            console.info("[SOCKET] Disconnected", {
                socketId: socket.id,
                username: socket.data.user.username,
                reason,
            });

        });

        try {

            /* ==============================
               ASSIGN AUTHORIZED ROOMS
            ============================== */

            await syncSocketRooms(socket);

            if (!socket.connected) {
                return;
            }

            /* ==============================
               SESSION VALIDATION
            ============================== */

            registerSocketSessionValidation(socket);

            /* ==============================
               CONNECTION LOG
            ============================== */

            console.info("[SOCKET] Connected", {
                socketId: socket.id,
                userId: user.id,
                username: user.username,
                roles: user.roles,
                mode: session.mode,
                branchId: session.branchId,
                expiresAt: new Date(
                    session.expiresAt
                ).toISOString(),

                rooms: Array.from(socket.rooms)
                    .filter(
                        (room) => room !== socket.id
                    ),
            });

        } catch (error) {

            console.error(
                "[SOCKET] Initialization failed",
                {
                    socketId: socket.id,
                    userId: user.id,
                }
            );

            socket.disconnect(true);
        }
    });
}

/* ==========================================
   GET SOCKET INSTANCE
========================================== */

export function getIO(): AppSocketServer {

    if (!ioInstance) {
        throw new Error(
            "Socket.IO is not initialized"
        );
    }

    return ioInstance;
}
