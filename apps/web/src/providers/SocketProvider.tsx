
"use client";

import {
    createContext,
    useContext,
    useEffect,
    useState,
    type ReactNode,
} from "react";

import type { Socket } from "socket.io-client";

import { createSocket } from "@/lib/socket/socket-client";
import { useAuth } from "@/modules/authentication/hooks/useAuth";

/* ==========================================
   SOCKET CONTEXT
========================================== */

type SocketContextType = {
    socket: Socket | null;
    isConnected: boolean;
};

const SocketContext = createContext<SocketContextType>({
    socket: null,
    isConnected: false,
});

/* ==========================================
   SOCKET PROVIDER
========================================== */

export default function SocketProvider({
    children,
}: {
    children: ReactNode;
}) {
    const {
        user,
        isAuthenticated,
        isAuthReady,
    } = useAuth();

    const userId = user?.id;

    const [socket, setSocket] =
        useState<Socket | null>(null);

    const [isConnected, setIsConnected] =
        useState(false);

    /* ==========================================
       SOCKET CONNECTION LIFECYCLE
    ========================================== */

    useEffect(() => {
        if (
            !isAuthReady ||
            !isAuthenticated ||
            !userId
        ) {
            return;
        }

        const client = createSocket();

        /* ======================================
           CONNECTION SUCCESS
        ====================================== */

        const handleConnect = () => {
            setSocket(client);
            setIsConnected(true);

            console.info(
                "[SOCKET] Connected:",
                client.id
            );
        };

        /* ======================================
           DISCONNECTED
        ====================================== */

        const handleDisconnect = (
            reason: string
        ) => {
            setIsConnected(false);

            console.warn(
                "[SOCKET] Disconnected:",
                reason
            );
        };

        /* ======================================
           CONNECTION ERROR
        ====================================== */

        const handleConnectError = (
            error: Error
        ) => {
            setIsConnected(false);

            console.error(
                "[SOCKET] Connection failed:",
                error.message
            );
        };

        /* ======================================
           REGISTER LISTENERS
        ====================================== */

        client.on("connect", handleConnect);

        client.on(
            "disconnect",
            handleDisconnect
        );

        client.on(
            "connect_error",
            handleConnectError
        );

        /* ======================================
           ESTABLISH CONNECTION
        ====================================== */

        client.connect();

        /* ======================================
           CLEANUP
        ====================================== */

        return () => {
            client.off("connect", handleConnect);

            client.off(
                "disconnect",
                handleDisconnect
            );

            client.off(
                "connect_error",
                handleConnectError
            );

            client.disconnect();

            setSocket(null);
            setIsConnected(false);
        };

    }, [
        isAuthReady,
        isAuthenticated,
        userId,
    ]);

    return (
        <SocketContext.Provider
            value={{
                socket,
                isConnected,
            }}
        >
            {children}
        </SocketContext.Provider>
    );
}

/* ==========================================
   SOCKET HOOK
========================================== */

export function useSocket() {
    return useContext(SocketContext);
}
