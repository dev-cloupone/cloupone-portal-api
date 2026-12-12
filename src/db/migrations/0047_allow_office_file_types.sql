UPDATE "platform_settings"
SET "value" = 'image/jpeg,image/png,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv'
WHERE "key" = 'allowed_file_types'
  AND "value" = 'image/jpeg,image/png,image/webp,application/pdf';
