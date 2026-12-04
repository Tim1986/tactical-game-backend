-- Owner ruling 2026-12-04: class unlocking is retired; all classes are always available.
ALTER TABLE unit_definitions DROP COLUMN IF EXISTS unlock_level;
