ALTER TABLE "time_entries" ADD COLUMN "adjusted_start_time" time;
ALTER TABLE "time_entries" ADD COLUMN "adjusted_end_time" time;

UPDATE "time_entries"
SET "adjusted_start_time" = "start_time",
    "adjusted_end_time" = CASE
      WHEN "adjusted_hours" = "hours" THEN "end_time"
      ELSE (
        "start_time" + (
          LEAST(
            "adjusted_hours"::float8 * 60,
            1439 - (EXTRACT(HOUR FROM "start_time") * 60 + EXTRACT(MINUTE FROM "start_time"))
          ) * interval '1 minute'
        )
      )::time
    END
WHERE "adjusted_start_time" IS NULL;

ALTER TABLE "time_entries" ALTER COLUMN "adjusted_start_time" SET NOT NULL;
ALTER TABLE "time_entries" ALTER COLUMN "adjusted_end_time" SET NOT NULL;
