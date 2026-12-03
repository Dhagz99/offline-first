
"use client";

import {
    useCallback,
    useMemo,
    type ReactNode,
} from "react";

import { useRouter } from "next/navigation";

import {
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";

import { isAxiosError } from "axios";

import type {
    AuthenticatedUser,
    PermissionName,
} from "@repo/shared";

import { AuthContext } from "../context/AuthContext";

import {
    Authme,
    LogoutService,
} from "../services/auth.service";

/* ==========================================
   AUTH CONFIGURATION
========================================== */

const AUTH_USER_QUERY_KEY = ["auth", "me"] as const;

const SESSION_REVALIDATION_INTERVAL = 30_000;

/* ==========================================
   AUTH PROVIDER
========================================== */

export function AuthProvider({
    children,
}: {
    children: ReactNode;
}) {

    const router = useRouter();

    const queryClient = useQueryClient();

    /* ======================================
       AUTHENTICATED USER QUERY
    ====================================== */

    const {
        data: user = null,
        isPending,
        refetch,
    } = useQuery({

        queryKey: AUTH_USER_QUERY_KEY,

        queryFn: async (): Promise<AuthenticatedUser | null> => {

            try {

                const response = await Authme();

                return response.data;

            } catch (error) {

                if (isAxiosError(error)) {

                    const status = error.response?.status;

                    if (
                        status === 401 ||
                        status === 403
                    ) {
                        return null;
                    }
                }

                // Network and server failures are not
                // treated as account revocation.

                throw error;
            }
        },

        retry: false,

        staleTime: 15_000,

        refetchInterval: (query) => {

            return query.state.data
                ? SESSION_REVALIDATION_INTERVAL
                : false;
        },

        refetchIntervalInBackground: true,

        refetchOnWindowFocus: true,

        refetchOnReconnect: true,
    });

    /* ======================================
       AUTHENTICATION STATE
    ====================================== */

    const isAuthenticated = user !== null;

    const isAuthReady = !isPending;

    /* ======================================
       REFRESH AUTHENTICATED USER
    ====================================== */

    const refreshUser = useCallback(async () => {

        await refetch({
            cancelRefetch: false,
        });

    }, [refetch]);

    /* ======================================
       LOGIN
    ====================================== */

    const login = useCallback(

        (authenticatedUser: AuthenticatedUser) => {

            void queryClient.cancelQueries({
                queryKey: AUTH_USER_QUERY_KEY,
                exact: true,
            });

            queryClient.setQueryData(
                AUTH_USER_QUERY_KEY,
                authenticatedUser
            );

            const roles =
                authenticatedUser.roles.map(
                    (role) => role.toUpperCase()
                );

            if (roles.includes("ADMIN")) {

                router.replace("/admin/access-control");

                return;
            }

            if (roles.includes("BRANCH")) {

                router.replace("/branch/dashboard");

                return;
            }

            if (roles.includes("USER")) {

                router.replace("/user/dashboard");

                return;
            }

            router.replace("/");
        },

        [queryClient, router]
    );

    /* ======================================
       LOGOUT
    ====================================== */

    const logout = useCallback(async () => {

        try {

            await LogoutService();

        } catch (error) {

            console.error(
                "[AUTH] Logout failed",
                error
            );

        } finally {

            await queryClient.cancelQueries({
                queryKey: AUTH_USER_QUERY_KEY,
                exact: true,
            });

            queryClient.setQueryData(
                AUTH_USER_QUERY_KEY,
                null
            );

            router.replace("/login");
        }

    }, [queryClient, router]);

    /* ======================================
       ROLE VALIDATION
    ====================================== */

    const hasRole = useCallback(

        (role: string): boolean => {

            if (!user) {
                return false;
            }

            return user.roles.some(
                (userRole) =>
                    userRole.toUpperCase() ===
                    role.toUpperCase()
            );
        },

        [user]
    );

    /* ======================================
       PERMISSION VALIDATION
    ====================================== */

    const hasPermission = useCallback(

        (permission: PermissionName): boolean => {

            return user?.permissions.includes(
                permission
            ) ?? false;
        },

        [user]
    );

    /* ======================================
       CONTEXT VALUE
    ====================================== */

    const value = useMemo(

        () => ({
            user,
            isAuthenticated,
            isAuthReady,
            login,
            logout,
            hasRole,
            refreshUser,
            hasPermission,
        }),

        [
            user,
            isAuthenticated,
            isAuthReady,
            login,
            logout,
            hasRole,
            refreshUser,
            hasPermission,
        ]
    );

    /* ======================================
       PROVIDER
    ====================================== */

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}
