
import type { CookieOptions } from "express";

import { env } from "@/config/env";
import { tokenConfig } from "@/config/token.config";

const isProduction =
    env.NODE_ENV === "production";

const cookieNamespace =
    tokenConfig.mode === "CENTRAL"
        ? "central"
        : `branch_${tokenConfig.branchId}`;

const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
};

export const authConfig = {
    accessTokenCookie:
        `access_token_${cookieNamespace}`,

    refreshTokenCookie:
        `refresh_token_${cookieNamespace}`,

    accessTokenOptions: {
        ...cookieOptions,
        maxAge: 8 * 60 * 60 * 1000,
    } satisfies CookieOptions,

    refreshTokenOptions: {
        ...cookieOptions,
        maxAge: 30 * 24 * 60 * 60 * 1000,
    } satisfies CookieOptions,
};
