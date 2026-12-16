import { Router } from "express";

import {
    branchAuthMiddleware,
} from "@/middleware/branch-auth.middleware";

import {
    centralOnly,
} from "@/middleware/central-only.middleware";

import {
    testConnectionController,
} from "./sync.controller";

import {
    getProvisioningSnapshotController,
} from "./provisioning/provisioning.controller";

import {
    pullChangesController,
} from "./pull/pull.controller";

import {
    saveHeartbeatController,
} from "./hearbeat/heartbeat.controller";

import {
    pushChangesController,
} from "./push/push.controller";

const router = Router();

/* ==========================================
   CENTRAL SYNC MIDDLEWARE
========================================== */

router.use(centralOnly);

router.use(branchAuthMiddleware);

/* ==========================================
   CONNECTION TEST
========================================== */

router.get(
    "/connection",

    testConnectionController
);

/* ==========================================
   INITIAL PROVISIONING
========================================== */

router.get(
    "/provision",

    getProvisioningSnapshotController
);

/* ==========================================
   PULL SYNCHRONIZATION EVENTS
========================================== */

router.get(
    "/pull",

    pullChangesController
);

/* ==========================================
   PUSH SYNCHRONIZATION EVENTS
========================================== */

router.post(
    "/push",

    pushChangesController
);

/* ==========================================
   BRANCH HEARTBEAT
========================================== */

router.post(
    "/heartbeat",

    saveHeartbeatController
);

export default router;