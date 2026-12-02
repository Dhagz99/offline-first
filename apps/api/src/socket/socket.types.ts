
import type {
    Server,
    Socket,
} from "socket.io";

import type {
    ClientToServerEvents,
    ServerToClientEvents,
} from "@repo/shared";

import type {
    AuthUser,
    AuthenticationMode,
} from "@/modules/auth/auth.types";

/* ==========================================
   SOCKET SESSION
========================================== */

export interface SocketSession {
    jti: string;

    expiresAt: number;

    mode: AuthenticationMode;

    branchId: string | null;
}

/* ==========================================
   AUTHENTICATED SOCKET DATA
========================================== */

export interface AppSocketData {
    user: AuthUser;

    session: SocketSession;
}

/* ==========================================
   INTER-SERVER EVENTS
========================================== */

export interface InterServerEvents {
    ping: () => void;
}

/* ==========================================
   SOCKET SERVER
========================================== */

export type AppSocketServer = Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    AppSocketData
>;

/* ==========================================
   SOCKET CONNECTION
========================================== */

export type AppSocket = Socket<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    AppSocketData
>;
