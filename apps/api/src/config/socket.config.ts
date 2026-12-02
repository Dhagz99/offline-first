
import type { Server as HttpServer } from "http";

import {
    Server as SocketIOServer,
} from "socket.io";

import { env } from "./env";

import {
    registerSocketHandlers,
} from "@/socket";

import type {
    ServerToClientEvents,
    ClientToServerEvents,
} from "@repo/shared";

import type {
    AppSocketServer,
    AppSocketData,
    InterServerEvents,
} from "@/socket/socket.types";

/* ==========================================
   ALLOWED ORIGINS
========================================== */

const allowedOrigins = [
    env.FRONTEND_URL,
    env.FRONTEND_LAN_URL,
];

/* ==========================================
   INITIALIZE SOCKET.IO
========================================== */

export function initializeSocket(
    server: HttpServer
): AppSocketServer {

    const io = new SocketIOServer<
        ClientToServerEvents,
        ServerToClientEvents,
        InterServerEvents,
        AppSocketData
    >(server, {
        cors: {
            origin: allowedOrigins,
            credentials: true,
        },
    });

    registerSocketHandlers(io);

    return io;
}
