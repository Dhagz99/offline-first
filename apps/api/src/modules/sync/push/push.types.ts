import type {
    SyncPushRequest,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

/* ==========================================
   VALIDATED PUSH REQUEST
========================================== */

export interface ValidatedPushRequest {
    branch: AuthenticatedBranch;

    request: SyncPushRequest;
}