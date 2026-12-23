import {
    describe,
    expect,
    it,
} from "vitest";

import {
    randomUUID,
} from "node:crypto";

import {
    syncPushEventSchema,

    type SyncPushEvent,
} from "@repo/shared";

import {
    classifyPushOperation,
    classifyPushReference,
} from "../push-conflict.classifier";

import type {
    PushConflictRecordState,
} from "../push-conflict.types";

/* ==========================================
   TEST EVENT FACTORY
========================================== */

function createEvent(

    operation: SyncPushEvent["operation"],

    baseVersion: number | null =
        operation === "CREATE" ? null : 1

): SyncPushEvent {

    const branchId = randomUUID();

    const entityId = randomUUID();

    const timestamp =
        "2026-12-16T00:00:00.000Z";

    const version =
        baseVersion === null
            ? 1
            : baseVersion + 1;

    return syncPushEventSchema.parse({

        eventId: randomUUID(),

        branchId,

        entityType: "BUSINESS_RECORD",

        entityId,

        operation,

        schemaVersion: 1,

        baseVersion,

        createdAt: timestamp,

        payload: {

            id: entityId,

            branchId,

            referenceNumber:
                `TEST-${entityId}`,

            description:
                "Conflict classifier test record",

            amount: "1500.00",

            version,

            isDeleted:
                operation === "DELETE",

            deletedAt:
                operation === "DELETE"
                    ? timestamp
                    : null,

            createdAt: timestamp,

            updatedAt: timestamp,
        },
    });
}

/* ==========================================
   RECORD STATE FACTORY
========================================== */

function createRecordState(

    event: SyncPushEvent,

    version = 1,

    isDeleted = false

): PushConflictRecordState {

    return {

        id: event.entityId,

        version,

        isDeleted,
    };
}

/* ==========================================
   CREATE OPERATION CLASSIFICATION
========================================== */

describe("CREATE conflict classification", () => {

    it(
        "allows CREATE when the record does not exist",
        () => {

            const event =
                createEvent("CREATE");

            const result =
                classifyPushOperation({

                    event,

                    currentRecord: null,
                });

            expect(result).toEqual({

                status: "PROCEED",
            });
        }
    );

    it(
        "classifies an existing active record as ENTITY_ALREADY_EXISTS",
        () => {

            const event =
                createEvent("CREATE");

            const currentRecord =
                createRecordState(
                    event,
                    3
                );

            const result =
                classifyPushOperation({

                    event,

                    currentRecord,
                });

            expect(result).toMatchObject({

                status: "CONFLICT",

                code: "ENTITY_ALREADY_EXISTS",

                centralVersion: 3,

                conflictingRecordId:
                    event.entityId,
            });
        }
    );

    it(
        "classifies an existing deleted record as ENTITY_DELETED",
        () => {

            const event =
                createEvent("CREATE");

            const currentRecord =
                createRecordState(
                    event,
                    4,
                    true
                );

            const result =
                classifyPushOperation({

                    event,

                    currentRecord,
                });

            expect(result).toMatchObject({

                status: "CONFLICT",

                code: "ENTITY_DELETED",

                centralVersion: 4,

                conflictingRecordId:
                    event.entityId,
            });
        }
    );
});

/* ==========================================
   UPDATE / DELETE CLASSIFICATION
========================================== */

describe.each(
    ["UPDATE", "DELETE"] as const
)(
    "%s conflict classification",
    (operation) => {

        it(
            "returns RETRYABLE_ERROR when the required record is missing",
            () => {

                const event =
                    createEvent(operation, 1);

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord: null,
                    });

                expect(result).toMatchObject({

                    status: "RETRYABLE_ERROR",

                    code: "DEPENDENCY_NOT_READY",
                });
            }
        );

        it(
            "allows mutation when the base version matches",
            () => {

                const event =
                    createEvent(operation, 3);

                const currentRecord =
                    createRecordState(
                        event,
                        3
                    );

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord,
                    });

                expect(result).toEqual({

                    status: "PROCEED",
                });
            }
        );

        it(
            "classifies an outdated base version as VERSION_CONFLICT",
            () => {

                const event =
                    createEvent(operation, 2);

                const currentRecord =
                    createRecordState(
                        event,
                        3
                    );

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord,
                    });

                expect(result).toMatchObject({

                    status: "CONFLICT",

                    code: "VERSION_CONFLICT",

                    centralVersion: 3,

                    conflictingRecordId:
                        event.entityId,
                });
            }
        );

        it(
            "returns RETRYABLE_ERROR when the base version is ahead",
            () => {

                const event =
                    createEvent(operation, 4);

                const currentRecord =
                    createRecordState(
                        event,
                        3
                    );

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord,
                    });

                expect(result).toMatchObject({

                    status: "RETRYABLE_ERROR",

                    code: "DEPENDENCY_NOT_READY",
                });
            }
        );

        it(
            "classifies a deleted record as ENTITY_DELETED",
            () => {

                const event =
                    createEvent(operation, 3);

                const currentRecord =
                    createRecordState(
                        event,
                        3,
                        true
                    );

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord,
                    });

                expect(result).toMatchObject({

                    status: "CONFLICT",

                    code: "ENTITY_DELETED",

                    centralVersion: 3,
                });
            }
        );

        it(
            "prioritizes deleted-record conflict over stale-version conflict",
            () => {

                const event =
                    createEvent(operation, 1);

                const currentRecord =
                    createRecordState(
                        event,
                        5,
                        true
                    );

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord,
                    });

                expect(result).toMatchObject({

                    status: "CONFLICT",

                    code: "ENTITY_DELETED",

                    centralVersion: 5,
                });
            }
        );

        it(
            "prioritizes deleted-record conflict over a future base version",
            () => {

                const event =
                    createEvent(operation, 6);

                const currentRecord =
                    createRecordState(
                        event,
                        5,
                        true
                    );

                const result =
                    classifyPushOperation({

                        event,

                        currentRecord,
                    });

                expect(result).toMatchObject({

                    status: "CONFLICT",

                    code: "ENTITY_DELETED",

                    centralVersion: 5,
                });
            }
        );
    }
);

/* ==========================================
   REFERENCE CLASSIFICATION
========================================== */

describe("Reference conflict classification", () => {

    it(
        "allows CREATE when the reference is available",
        () => {

            const event =
                createEvent("CREATE");

            const result =
                classifyPushReference({

                    event,

                    currentRecord: null,

                    existingReference: null,
                });

            expect(result).toEqual({

                status: "PROCEED",
            });
        }
    );

    it(
        "allows UPDATE when the reference is available",
        () => {

            const event =
                createEvent("UPDATE");

            const result =
                classifyPushReference({

                    event,

                    currentRecord:
                        createRecordState(event),

                    existingReference: null,
                });

            expect(result).toEqual({

                status: "PROCEED",
            });
        }
    );

    it(
        "allows UPDATE when the reference belongs to the same record",
        () => {

            const event =
                createEvent("UPDATE");

            const currentRecord =
                createRecordState(event);

            const result =
                classifyPushReference({

                    event,

                    currentRecord,

                    existingReference:
                        currentRecord,
                });

            expect(result).toEqual({

                status: "PROCEED",
            });
        }
    );

    it(
        "compares record UUIDs case-insensitively",
        () => {

            const event =
                createEvent("UPDATE");

            const currentRecord =
                createRecordState(event);

            const result =
                classifyPushReference({

                    event,

                    currentRecord,

                    existingReference: {

                        ...currentRecord,

                        id:
                            event.entityId.toUpperCase(),
                    },
                });

            expect(result).toEqual({

                status: "PROCEED",
            });
        }
    );

    it(
        "classifies a CREATE reference collision as REFERENCE_CONFLICT",
        () => {

            const event =
                createEvent("CREATE");

            const existingReference = {

                id: randomUUID(),

                version: 4,

                isDeleted: false,
            };

            const result =
                classifyPushReference({

                    event,

                    currentRecord: null,

                    existingReference,
                });

            expect(result).toMatchObject({

                status: "CONFLICT",

                code: "REFERENCE_CONFLICT",

                centralVersion: 4,

                conflictingRecordId:
                    existingReference.id,
            });
        }
    );

    it(
        "classifies an UPDATE reference collision as REFERENCE_CONFLICT",
        () => {

            const event =
                createEvent("UPDATE");

            const existingReference = {

                id: randomUUID(),

                version: 5,

                isDeleted: false,
            };

            const result =
                classifyPushReference({

                    event,

                    currentRecord:
                        createRecordState(event),

                    existingReference,
                });

            expect(result).toMatchObject({

                status: "CONFLICT",

                code: "REFERENCE_CONFLICT",

                centralVersion: 5,

                conflictingRecordId:
                    existingReference.id,
            });
        }
    );

    it(
        "rejects reference reuse when the reference belongs to a soft-deleted record",
        () => {

            const event =
                createEvent("CREATE");

            const existingReference = {

                id: randomUUID(),

                version: 6,

                isDeleted: true,
            };

            const result =
                classifyPushReference({

                    event,

                    currentRecord: null,

                    existingReference,
                });

            expect(result).toMatchObject({

                status: "CONFLICT",

                code: "REFERENCE_CONFLICT",

                centralVersion: 6,

                conflictingRecordId:
                    existingReference.id,
            });
        }
    );

    it(
        "ignores reference collisions for DELETE operations",
        () => {

            const event =
                createEvent("DELETE");

            const result =
                classifyPushReference({

                    event,

                    currentRecord:
                        createRecordState(event),

                    existingReference: {

                        id: randomUUID(),

                        version: 3,

                        isDeleted: false,
                    },
                });

            expect(result).toEqual({

                status: "PROCEED",
            });
        }
    );
});