-- CreateTable
CREATE TABLE "business_records" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "reference_number" VARCHAR(100) NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_records_branch_id_is_deleted_idx" ON "business_records"("branch_id", "is_deleted");

-- CreateIndex
CREATE INDEX "business_records_branch_id_updated_at_idx" ON "business_records"("branch_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "business_records_branch_id_reference_number_key" ON "business_records"("branch_id", "reference_number");

-- AddForeignKey
ALTER TABLE "business_records" ADD CONSTRAINT "business_records_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
