import { appConfig } from "@/config/app.config";
import { AppError } from "@/errors/app-error";
import { ErrorCodes } from "@/errors/error-codes";

type BranchAccessUser = {
    isActive: boolean;

    branches: {
        branchId: string;
        branch: {
            isActive: boolean;
        };
    }[];
};

export function assertUserAccess(
    user: BranchAccessUser
): void {
    if (!user.isActive) {
        throw new AppError(
            "Account is inactive",
            401,
            ErrorCodes.INVALID_CREDENTIALS
        );
    }

    if (appConfig.isCentral) {
        return;
    }

    const branchId = appConfig.branch.id;

    if (!branchId) {
        throw new AppError(
            "Branch configuration is unavailable",
            503,
            ErrorCodes.BRANCH_ACCESS_DENIED
        );
    }

    const hasBranchAccess = user.branches.some(
        (assignment) =>
            assignment.branchId === branchId &&
            assignment.branch.isActive
    );

    if (!hasBranchAccess) {
        throw new AppError(
            "Account is not authorized for this branch",
            403,
            ErrorCodes.BRANCH_ACCESS_DENIED
        );
    }
}