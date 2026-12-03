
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

        const handleDisconnect = (reason: string) => {
            setIsConnected(false);

            console.info("[SOCKET] Disconnected", {
                reason,
                reconnecting: client.active,
            });
        };

        /* ======================================
           CONNECTION ERROR
        ====================================== */

   const handleConnectError = (error: Error) => {
    setIsConnected(false);

    console.warn(
        "[SOCKET] Connection failed",
        {
            message: error.message,
            reconnecting: client.active,
        }
    );
};

        /* ======================================
        RECONNECT
        ====================================== */

const handleReconnectAttempt = (attempt: number) => {
    console.info(
        "[SOCKET] Reconnection attempt:",
        attempt
    );
};

const handleReconnect = (attempt: number) => {
    console.info(
        "[SOCKET] Reconnected after attempts:",
        attempt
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

        client.io.on(
            "reconnect_attempt",
            handleReconnectAttempt
        );

        client.io.on(
            "reconnect",
            handleReconnect
        );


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
            client.io.off(
                "reconnect_attempt",
                handleReconnectAttempt
            );

            client.io.off(
                "reconnect",
                handleReconnect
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
