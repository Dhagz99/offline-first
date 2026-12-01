
import jwt, { type SignOptions } from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { env } from "@/config/env";
import { tokenConfig } from "@/config/token.config";

import type {
    AccessTokenInput,
    AccessTokenPayload,
} from "../auth.types";

const accessTokenPayloadSchema = z.object({
    id: z.uuid(),

    mode: z.enum(["CENTRAL", "BRANCH"]),

    branchId: z.uuid().nullable(),

    jti: z.uuid(),

    iat: z.number().int(),

    exp: z.number().int(),

    iss: z.string(),

    aud: z.string(),
});

export function generateAccessToken(
    user: AccessTokenInput
): string {
    const payload = {
        id: user.id,
        mode: tokenConfig.mode,
        branchId: tokenConfig.branchId,
    };

    const options: SignOptions = {
        algorithm: tokenConfig.algorithm,

        expiresIn:
            env.JWT_EXPIRES_IN as SignOptions["expiresIn"],

        issuer: tokenConfig.issuer,

        audience: tokenConfig.audience,

        jwtid: randomUUID(),
    };

    return jwt.sign(
        payload,
        env.JWT_SECRET,
        options
    );
}

export function verifyToken(
    token: string
): AccessTokenPayload {
    const decoded = jwt.verify(
        token,
        env.JWT_SECRET,
        {
            algorithms: [
                tokenConfig.algorithm,
            ],

            issuer: tokenConfig.issuer,

            audience: tokenConfig.audience,
        }
    );

    const payload =
        accessTokenPayloadSchema.parse(decoded);

    if (payload.mode !== tokenConfig.mode) {
        throw new Error(
            "Invalid authentication mode"
        );
    }

    if (payload.branchId !== tokenConfig.branchId) {
        throw new Error(
            "Invalid authentication branch"
        );
    }

    return payload;
}
