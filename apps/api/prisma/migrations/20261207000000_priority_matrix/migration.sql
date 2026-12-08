-- Eisenhower matrix: additive only (nullable columns, new enum).
CREATE TYPE "Quadrant" AS ENUM ('DO', 'SCHEDULE', 'DELEGATE', 'ELIMINATE');

ALTER TABLE "Task" ADD COLUMN "quadrant" "Quadrant";
ALTER TABLE "Task" ADD COLUMN "delegatedTo" TEXT;
