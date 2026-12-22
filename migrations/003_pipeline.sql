-- Reconstruction pipeline version that built each 3D job (2 = turntable pipeline v2).
ALTER TABLE assets ADD COLUMN IF NOT EXISTS pipeline INTEGER DEFAULT 1;
