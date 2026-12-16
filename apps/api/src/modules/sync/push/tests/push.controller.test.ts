import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import type {
    Request,
    Response,
} from "express";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    pushChangesService,
} from "../push.service";

import {
    pushChangesController,
} from "../push.controller";

/* ==========================================
   MOCK PUSH SERVICE
========================================== */

vi.mock("../push.service", () => ({
    pushChangesService: vi.fn(),
}));

const mockedPushService =
    vi.mocked(pushChangesService);

/* ==========================================
   TEST FIXTURES
========================================== */

const BRANCH: AuthenticatedBranch = {
    id: "edaa44df-ab43-4d85-8c4a-8ea1ef048e82",

    branchCode: "EMB-MAIN",

    branchName: "EMB MAIN",

    credentialId:
        "75c693c4-9f3b-4ab0-9c92-22a7fd748b81",
};

const SERVER_TIME =
    "2026-12-14T02:00:00.000Z";

const EVENT_ID =
    "b32c8a23-419d-4bc2-9191-31d248938702";

const ENTITY_ID =
    "d12c7d3e-8231-4b39-8dc4-2ea32794e381";

/* ==========================================
   RESPONSE FIXTURE
========================================== */

function createPushResponse() {
    return {
        branchId: BRANCH.id,

        acknowledgments: [
            {
                eventId: EVENT_ID,

                entityType:
                    "BUSINESS_RECORD" as const,

                entityId: ENTITY_ID,

                status:
                    "RETRYABLE_ERROR" as const,

                code:
                    "DEPENDENCY_NOT_READY" as const,

                message:
                    "Central event persistence is not yet available",

                processedAt: SERVER_TIME,
            },
        ],

        summary: {
            total: 1,

            applied: 0,

            duplicate: 0,

            conflict: 0,

            rejected: 0,

            retryable: 1,
        },

        serverTime: SERVER_TIME,
    };
}

/* ==========================================
   EXPRESS FIXTURES
========================================== */

function createMocks(
    authenticatedBranch:
        AuthenticatedBranch | undefined = BRANCH
) {
    const body = {
        branchId: BRANCH.id,

        events: [],
    };

    const req = {
        body,
    } as Request;

    const status = vi.fn();

    const json = vi.fn();

    const setHeader = vi.fn();

    const vary = vi.fn();

    const res = {
        locals: {
            authenticatedBranch,
        },

        status,

        json,

        setHeader,

        vary,
    } as unknown as Response;

    status.mockReturnValue(res);

    json.mockReturnValue(res);

    setHeader.mockReturnValue(res);

    vary.mockReturnValue(res);

    const next = vi.fn();

    return {
        req,

        res,

        next,

        body,

        status,

        json,

        setHeader,

        vary,
    };
}

/* ==========================================
   CONTROLLER TESTS
========================================== */

describe("Central push controller", () => {

    beforeEach(() => {
        vi.resetAllMocks();
    });

    it("returns HTTP 200 for a processed push request", async () => {

        const mocks = createMocks();

        mockedPushService.mockResolvedValue(
            createPushResponse()
        );

        await pushChangesController(
            mocks.req,

            mocks.res,

            mocks.next
        );

        expect(mocks.status)
            .toHaveBeenCalledWith(200);

        expect(mocks.next)
            .not.toHaveBeenCalled();
    });

    it("passes the authenticated branch and request body to the service", async () => {

        const mocks = createMocks();

        mockedPushService.mockResolvedValue(
            createPushResponse()
        );

        await pushChangesController(
            mocks.req,

            mocks.res,

            mocks.next
        );

        expect(mockedPushService)
            .toHaveBeenCalledExactlyOnceWith(
                BRANCH,

                mocks.body
            );
    });

    it("returns the expected response envelope", async () => {

        const mocks = createMocks();

        const response =
            createPushResponse();

        mockedPushService.mockResolvedValue(
            response
        );

        await pushChangesController(
            mocks.req,

            mocks.res,

            mocks.next
        );

        expect(mocks.json)
            .toHaveBeenCalledWith({
                success: true,

                message:
                    "Synchronization push request processed",

                data: response,
            });
    });

    it("prevents response caching", async () => {

        const mocks = createMocks();

        mockedPushService.mockResolvedValue(
            createPushResponse()
        );

        await pushChangesController(
            mocks.req,

            mocks.res,

            mocks.next
        );

        expect(mocks.setHeader)
            .toHaveBeenCalledWith(
                "Cache-Control",

                "no-store, private"
            );

        expect(mocks.setHeader)
            .toHaveBeenCalledWith(
                "Pragma",

                "no-cache"
            );

        expect(mocks.vary)
            .toHaveBeenCalledWith(
                "x-branch-api-key"
            );
    });

    it("forwards service errors to the error handler", async () => {

        const mocks = createMocks();

        const error = new Error(
            "Synchronization service failed"
        );

        mockedPushService.mockRejectedValue(
            error
        );

        await pushChangesController(
            mocks.req,

            mocks.res,

            mocks.next
        );

        expect(mocks.next)
            .toHaveBeenCalledExactlyOnceWith(
                error
            );

        expect(mocks.status)
            .not.toHaveBeenCalled();

        expect(mocks.json)
            .not.toHaveBeenCalled();
    });

    it("does not bypass missing branch authentication", async () => {

        const mocks = createMocks();

        delete mocks.res.locals.authenticatedBranch;

        const error = new Error(
            "Invalid branch credentials"
        );

        mockedPushService.mockRejectedValue(
            error
        );

        await pushChangesController(
            mocks.req,

            mocks.res,

            mocks.next
        );

        expect(mockedPushService)
            .toHaveBeenCalledWith(
                undefined,

                mocks.body
            );

        expect(mocks.next)
            .toHaveBeenCalledWith(error);

        expect(mocks.json)
            .not.toHaveBeenCalled();
    });
});