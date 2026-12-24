-- Birth date and gender for the personal section. Age is worked out from the
-- birth date when a question is asked, so it never goes out of date.
ALTER TABLE personal_info ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE personal_info ADD COLUMN IF NOT EXISTS gender TEXT;
