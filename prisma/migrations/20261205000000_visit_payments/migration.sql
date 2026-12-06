-- AlterTable: existing visits count as fully paid
ALTER TABLE "visits" ADD COLUMN "debt" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "visit_payments" (
    "id" SERIAL NOT NULL,
    "visit_id" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" INTEGER,

    CONSTRAINT "visit_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visit_payments_visit_id_idx" ON "visit_payments"("visit_id");

-- AddForeignKey
ALTER TABLE "visit_payments" ADD CONSTRAINT "visit_payments_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_payments" ADD CONSTRAINT "visit_payments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
