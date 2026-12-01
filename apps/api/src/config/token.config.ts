import { appConfig } from "@/config/app.config";

function getTokenIdentity() {
    if (appConfig.isCentral) {
        return {
            mode: "CENTRAL" as const,
            branchId: null,
            issuer: "offline-first:central",
            audience: "offline-first:central:api",
        };
    }

    const branchId = appConfig.branch.id;

    if (!branchId) {
        throw new Error(
            "BRANCH_ID is required for branch authentication"
        );
    }

    return {
        mode: "BRANCH" as const,
        branchId,
        issuer: `offline-first:branch:${branchId}`,
        audience: `offline-first:branch:${branchId}:api`,
    };
}

export const tokenConfig = Object.freeze({
    ...getTokenIdentity(),
    algorithm: "HS256" as const,
});