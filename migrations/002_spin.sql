-- Turntable photo frames for the 360° product view ("template|frames").
ALTER TABLE products ADD COLUMN IF NOT EXISTS spin TEXT;
