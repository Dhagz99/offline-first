/*
  Warnings:

  - Added the required column `code` to the `sync_conflicts` table without a default value. This is not possible if the table is not empty.
  - Added the required column `payload_hash` to the `sync_conflicts` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "SyncConflictCode" AS ENUM ('VERSION_CONFLICT', 'REFERENCE_CONFLICT', 'ENTITY_ALREADY_EXISTS', 'ENTITY_DELETED');

-- AlterTable
ALTER TABLE "sync_conflicts" ADD COLUMN     "code" "SyncConflictCode" NOT NULL,
ADD COLUMN     "payload_hash" VARCHAR(64) NOT NULL;
