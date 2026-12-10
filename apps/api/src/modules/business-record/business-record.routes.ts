import { Router } from "express";

import {
    authenticate,
} from "@/middleware/authenticate.middleware";

import {
    authorize,
} from "@/middleware/authorize.middleware";

import {
    branchOnly,
} from "@/middleware/branch-only.middleware";

import {
    listBusinessRecordsController,
    getBusinessRecordByIdController,
    createBusinessRecordController,
    updateBusinessRecordController,
    deleteBusinessRecordController,
} from "./business-record.controller";

const router = Router();

/* ==========================================
   GLOBAL BUSINESS RECORD MIDDLEWARE
========================================== */

router.use(authenticate);

router.use(branchOnly);

/* ==========================================
   LIST BUSINESS RECORDS
========================================== */

router.get(
    "/",

    authorize({
        permissions: [
            "BUSINESS_RECORD_VIEW",
        ],
    }),

    listBusinessRecordsController
);

/* ==========================================
   GET BUSINESS RECORD BY ID
========================================== */

router.get(
    "/:id",

    authorize({
        permissions: [
            "BUSINESS_RECORD_VIEW",
        ],
    }),

    getBusinessRecordByIdController
);

/* ==========================================
   CREATE BUSINESS RECORD
========================================== */

router.post(
    "/",

    authorize({
        permissions: [
            "BUSINESS_RECORD_CREATE",
        ],
    }),

    createBusinessRecordController
);

/* ==========================================
   UPDATE BUSINESS RECORD
========================================== */

router.patch(
    "/:id",

    authorize({
        permissions: [
            "BUSINESS_RECORD_UPDATE",
        ],
    }),

    updateBusinessRecordController
);

/* ==========================================
   DELETE BUSINESS RECORD
========================================== */

router.delete(
    "/:id",

    authorize({
        permissions: [
            "BUSINESS_RECORD_DELETE",
        ],
    }),

    deleteBusinessRecordController
);

export default router;