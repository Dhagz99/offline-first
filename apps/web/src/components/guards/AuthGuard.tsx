
"use client";

import {
    useEffect,
    type ReactNode,
} from "react";

import { useRouter } from "next/navigation";

import {
    LayoutGrid,
    ShieldCheck,
    LockKeyhole,
    ArrowRight,
} from "lucide-react";

import {
    useAuth,
} from "@/modules/authentication/hooks/useAuth";

/* ==========================================
   TYPES
========================================== */

type AuthGuardProps = {
    children: ReactNode;
};

type AuthLoadingScreenProps = {
    redirecting?: boolean;
};

/* ==========================================
   AUTHENTICATION LOADING SCREEN
========================================== */

function AuthLoadingScreen({
    redirecting = false,
}: AuthLoadingScreenProps) {
    const StatusIcon = redirecting
        ? ArrowRight
        : ShieldCheck;

    return (
        <div
            role="status"
            aria-live="polite"
            className="
                relative isolate
                flex min-h-dvh w-full
                items-center justify-center
                overflow-hidden
                bg-[#F8FAFC]
                px-5 py-10
            "
        >
            {/* STATIC BACKGROUND */}

            <div
                aria-hidden="true"
                className="
                    pointer-events-none
                    absolute inset-0 -z-10
                    bg-[radial-gradient(ellipse_at_top_left,#E0F2FE_0%,transparent_45%),radial-gradient(ellipse_at_bottom_right,#DBEAFE_0%,transparent_40%)]
                "
            />

            {/* MAIN CONTAINER */}

            <div className="
                w-full max-w-[380px]
                auth-screen-enter
            ">

                {/* WORKSPACE BRANDING */}

                <div className="
                    mb-8 flex items-center
                    justify-center gap-3
                ">
                    <div className="
                        flex h-12 w-12 shrink-0
                        items-center justify-center
                        rounded-2xl bg-[#17283E]
                        shadow-sm
                    ">
                        <LayoutGrid
                            size={25}
                            strokeWidth={1.8}
                            className="text-sky-400"
                            aria-hidden="true"
                        />
                    </div>

                    <div>
                        <h1 className="
                            text-xl font-bold
                            leading-tight
                            tracking-tight
                            text-[#17283E]
                        ">
                            Workspace
                        </h1>

                        <p className="
                            mt-0.5 text-xs
                            font-medium text-slate-500
                        ">
                            Management System
                        </p>
                    </div>
                </div>

                {/* AUTHENTICATION CARD */}

                <div className="
                    relative overflow-hidden
                    rounded-2xl
                    border border-slate-200
                    bg-white px-7 py-9
                    shadow-[0_8px_32px_-12px_rgba(15,23,42,0.12)]
                    sm:px-9
                ">

                    {/* TOP ACCENT */}

                    <div
                        aria-hidden="true"
                        className="
                            absolute inset-x-0 top-0
                            h-px bg-linear-to-r
                            from-transparent
                            via-sky-300
                            to-transparent
                        "
                    />

                    {/* SESSION INDICATOR */}

                    <div className="
                        relative mx-auto mb-7
                        flex h-20 w-20
                        items-center justify-center
                    ">

                        {/* STATIC RING */}

                        <div
                            aria-hidden="true"
                            className="
                                absolute inset-0
                                rounded-full
                                border-2
                                border-slate-100
                            "
                        />

                        {/* ROTATING RING */}

                        <div
                            aria-hidden="true"
                            className="
                                absolute inset-0
                                rounded-full
                                border-2
                                border-transparent
                                border-t-sky-600
                                border-r-sky-400
                                auth-spinner
                            "
                        />

                        {/* CENTER ICON */}

                        <div className="
                            flex h-14 w-14
                            items-center justify-center
                            rounded-full bg-sky-50
                            text-sky-700
                        ">
                            <StatusIcon
                                size={28}
                                strokeWidth={1.8}
                                aria-hidden="true"
                            />
                        </div>

                    </div>

                    {/* STATUS MESSAGE */}

                    <div className="
                        min-h-[100px]
                        text-center
                    ">
                        <h2 className="
                            text-lg font-semibold
                            tracking-tight
                            text-slate-900
                        ">
                            {redirecting
                                ? "Redirecting to sign in"
                                : "Verifying your session"}
                        </h2>

                        <p className="
                            mx-auto mt-2.5
                            max-w-[280px]
                            text-sm leading-relaxed
                            text-slate-500
                        ">
                            {redirecting
                                ? "Please sign in to continue accessing your workspace."
                                : "We're securely checking your account and workspace access."}
                        </p>
                    </div>

                    {/* PROGRESS INDICATOR */}

                    <div
                        aria-hidden="true"
                        className="
                            relative mt-3
                            h-1 w-full
                            overflow-hidden
                            rounded-full
                            bg-slate-100
                        "
                    >
                        <div className="
                            absolute inset-y-0 left-0
                            w-2/5 rounded-full
                            bg-sky-500
                            auth-progress
                        " />
                    </div>

                    {/* SECURITY STATUS */}

                    <div className="
                        mt-7 flex items-center
                        justify-center gap-2
                        border-t border-slate-100
                        pt-5
                    ">
                        <LockKeyhole
                            size={13}
                            strokeWidth={1.8}
                            className="text-slate-500"
                            aria-hidden="true"
                        />

                        <span className="
                            text-xs font-medium
                            text-slate-500
                        ">
                            {redirecting
                                ? "Authentication required"
                                : "Secure session validation"}
                        </span>
                    </div>

                </div>

                {/* FOOTER */}

                <p className="
                    mt-6 text-center
                    text-xs text-slate-500
                ">
                    Workspace Management System
                </p>

            </div>
        </div>
    );
}

/* ==========================================
   AUTHENTICATION GUARD
========================================== */

export default function AuthGuard({
    children,
}: AuthGuardProps) {
    const router = useRouter();

    const {
        user,
        isAuthenticated,
        isAuthReady,
    } = useAuth();

    const hasValidSession =
        isAuthenticated && Boolean(user);

    const shouldRedirect =
        isAuthReady && !hasValidSession;

    /* ==========================================
       AUTHENTICATION REDIRECT
    ========================================== */

    useEffect(() => {
        if (shouldRedirect) {
            router.replace("/login");
        }
    }, [shouldRedirect, router]);

    /* ==========================================
       SESSION VALIDATION
    ========================================== */

    if (!isAuthReady || !hasValidSession) {
        return (
            <AuthLoadingScreen
                redirecting={shouldRedirect}
            />
        );
    }

    /* ==========================================
       AUTHENTICATED WORKSPACE
    ========================================== */

    return <>{children}</>;
}
