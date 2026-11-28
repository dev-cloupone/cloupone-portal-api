UPDATE "time_entries"
SET "adjusted_start_time" = "start_time",
    "adjusted_end_time" = "end_time",
    "adjusted_hours" = "hours"
WHERE "adjusted_hours" <> "hours";
