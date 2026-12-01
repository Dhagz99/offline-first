export interface AuthUser {
    id: string;
    name: string;
    username: string;
    roles: string[];
    permissions: string[];
    positionId?: string | null;
}

export interface JwtPayload {
    id: string;
    username: string;
    roles: string[];
    permissions: string[];
}

export interface LoginDTO {
    username: string;
    password: string;
}


export type AuthenticationMode =
    | "CENTRAL"
    | "BRANCH";

export interface AccessTokenInput {
    id: string;
}

export interface AccessTokenPayload {
    id: string;

    mode: AuthenticationMode;

    branchId: string | null;

    jti: string;

    iat: number;

    exp: number;

    iss: string;

    aud: string;
}