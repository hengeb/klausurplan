-- Quartal je Klausur (1–4 im Schuljahr: 1./2. im ersten, 3./4. im zweiten Halbjahr; NULL = nicht zugeordnet).
-- Dient u.a. als Filter beim Verknüpfen von Klausuren mit Nachschreibterminen.
-- Für bestehende Installationen; mehrfaches Ausführen ist unbedenklich.
-- (Neuinstallationen: bereits in 001_schema.sql enthalten.)

SET NAMES utf8mb4;

SET @sql = IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'klausuren' AND COLUMN_NAME = 'quartal') = 0,
    'ALTER TABLE klausuren ADD COLUMN quartal TINYINT NULL AFTER dauer_minuten',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
