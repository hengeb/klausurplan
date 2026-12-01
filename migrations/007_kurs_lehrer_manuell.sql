-- Lehrkraft eines einzelnen Kurses manuell festlegen (z.B. gleiches Kürzel an Kooperationsschule).
-- lehrer_manuell = 1: Import und Kürzel-Zuordnungen lassen lehrer_id dieses Kurses in Ruhe;
-- lehrer_id NULL bedeutet dann „bewusst keine Lehrkraft“.
-- Für bestehende Installationen; mehrfaches Ausführen ist unbedenklich.
-- (Neuinstallationen: bereits in 001_schema.sql enthalten.)

SET NAMES utf8mb4;

SET @sql = IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'kurse' AND COLUMN_NAME = 'lehrer_manuell') = 0,
    'ALTER TABLE kurse ADD COLUMN lehrer_manuell TINYINT(1) NOT NULL DEFAULT 0 AFTER lehrer_id',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
