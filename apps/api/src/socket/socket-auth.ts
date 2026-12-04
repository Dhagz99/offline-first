
import type { ExtendedError } from "socket.io";

import { parseCookie } from "cookie";

import { authConfig } from "@/config/auth.config";

import {
    verifyToken,
} from "@/modules/auth/internal/token.service";

import {
    getAuthenticatedUser,
} from "@/modules/auth/auth.service";

import type { AppSocket } from "./socket.types";

/* ==========================================
   SOCKET AUTHENTICATION
========================================== */

export async function authenticateSocket(
    socket: AppSocket,

    next: (err?: ExtendedError) => void
): Promise<void> {

    try {

        const cookieHeader =
            socket.handshake.headers.cookie;

        if (!cookieHeader) {

            return next(
                new Error("Unauthorized")
            );
        }

        const cookies =
            parseCookie(cookieHeader);

        const token =
            cookies[authConfig.accessTokenCookie];

        if (!token) {

            return next(
                new Error("Unauthorized")
            );
        }

        /* ==================================
           VERIFY INSTALLATION TOKEN
        ================================== */

        const payload =
            verifyToken(token);

        /* ==================================
           VALIDATE SESSION AND LOCAL ACCOUNT
        ================================== */

        const user =
            await getAuthenticatedUser(
                payload.id,
                payload.jti
            );

        /* ==================================
           STORE AUTHENTICATED SOCKET DATA
        ================================== */

        socket.data.user = user;

        socket.data.session = {

            jti: payload.jti,

            expiresAt:
                payload.exp * 1000,

            mode: payload.mode,

            branchId: payload.branchId,
        };

        return next();

    } catch {

        return next(
            new Error("Unauthorized")
        );
    }
}
