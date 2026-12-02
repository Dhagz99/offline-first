import { authenticateSocket } from "./socket-auth";

import type {
    AppSocketServer,
} from "./socket.types";

let ioInstance: AppSocketServer | null = null;

/* ==========================================
   REGISTER SOCKET HANDLERS
========================================== */

export function registerSocketHandlers(
    io: AppSocketServer
) {
    ioInstance = io;

    /* ======================================
       AUTHENTICATION
    ====================================== */

    io.use(authenticateSocket);

    /* ======================================
       CONNECTION
    ====================================== */

    io.on("connection", (socket) => {
        const { user, session } = socket.data;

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
        });

        /* ==================================
           DISCONNECTION
        ================================== */

        socket.on("disconnect", (reason) => {
            console.info("[SOCKET] Disconnected", {
                socketId: socket.id,
                username: user.username,
                reason,
            });
        });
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