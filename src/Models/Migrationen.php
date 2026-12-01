<?php

declare(strict_types=1);

namespace Klausurplan\Models;

use PDO;
use RuntimeException;

/**
 * Spielt die Delta-Migrationen (`migrations/00N_*.sql`, ab 002) für bestehende Installationen ein.
 * Gedacht für den Button in der Administration (kein Shell-Zugriff auf dem Server nötig).
 *
 * Welche Migration schon lief, steht in `schema_migrationen`. Bei der ersten Benutzung ist die Tabelle
 * leer; deshalb müssen alle Deltas mehrfach ausführbar sein (siehe README). Die einzige Ausnahme, 002,
 * wird nur ausgeführt, solange sie etwas zu tun hat (BEDINGUNGEN).
 * 001_schema.sql ist die Neuinstallation und wird hier nie ausgeführt.
 */
final class Migrationen
{
    /** Migration → SQL, das 1 liefert, wenn sie noch auszuführen ist (sonst gilt sie als erledigt). */
    private const BEDINGUNGEN = [
        '002_remove_raum.sql' => "SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'klausuren' AND COLUMN_NAME = 'raum'",
    ];

    public function __construct(
        private readonly PDO $db,
        private readonly string $verzeichnis = __DIR__ . '/../../migrations',
    ) {
    }

    /** @return list<string> Dateinamen aller Deltas (ab 002), aufsteigend */
    public function alle(): array
    {
        $dateien = [];
        foreach (glob(rtrim($this->verzeichnis, '/') . '/*.sql') ?: [] as $pfad) {
            $name = basename($pfad);
            if (preg_match('/^(\d{3})_/', $name, $m) === 1 && (int) $m[1] >= 2) {
                $dateien[] = $name;
            }
        }
        sort($dateien);
        return $dateien;
    }

    /** @return list<string> Deltas, die noch nicht eingespielt sind */
    public function ausstehend(): array
    {
        // Rein lesend (läuft bei jedem Seitenaufruf der Admins): fehlt die Tabelle, ist noch nichts vermerkt
        $vorhanden = (int) $this->db->query(
            "SELECT COUNT(*) FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'schema_migrationen'"
        )->fetchColumn() > 0;
        $erledigt = $vorhanden
            ? $this->db->query('SELECT dateiname FROM schema_migrationen')->fetchAll(PDO::FETCH_COLUMN)
            : [];
        return array_values(array_diff($this->alle(), $erledigt));
    }

    /**
     * Spielt alle ausstehenden Deltas der Reihe nach ein und merkt sie sich. Bei einem Fehler wird abgebrochen
     * (bereits erfolgreiche Deltas bleiben vermerkt, die fehlerhafte nicht → nächster Versuch beginnt dort).
     *
     * @return list<string> die eingespielten Deltas
     */
    public function anwenden(): array
    {
        $this->stelleTabelleSicher();
        $angewendet = [];
        foreach ($this->ausstehend() as $name) {
            $this->fuehreAus($name);
            $this->db->prepare('INSERT INTO schema_migrationen (dateiname) VALUES (?)')->execute([$name]);
            $angewendet[] = $name;
        }
        return $angewendet;
    }

    private function stelleTabelleSicher(): void
    {
        $this->db->exec(
            'CREATE TABLE IF NOT EXISTS schema_migrationen (
                dateiname    VARCHAR(100) NOT NULL PRIMARY KEY,
                angewendet_am DATETIME DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
    }

    private function fuehreAus(string $name): void
    {
        if (isset(self::BEDINGUNGEN[$name]) && (int) $this->db->query(self::BEDINGUNGEN[$name])->fetchColumn() === 0) {
            return; // nichts zu tun (z.B. Spalte schon entfernt)
        }

        $sql = file_get_contents(rtrim($this->verzeichnis, '/') . '/' . $name);
        if ($sql === false) {
            throw new RuntimeException("Migration $name nicht lesbar.");
        }

        foreach (self::anweisungen($sql) as $anweisung) {
            try {
                $this->db->exec($anweisung);
            } catch (\PDOException $e) {
                throw new RuntimeException("Migration $name fehlgeschlagen: " . $e->getMessage(), 0, $e);
            }
        }
    }

    /**
     * Zerlegt eine SQL-Datei in einzelne Anweisungen (Kommentarzeilen entfallen, Trenner ist „;“ am Zeilenende).
     * Einzeln ausgeführt, damit ein Fehler nicht in einer Mehrfachanweisung untergeht.
     *
     * @return list<string>
     */
    public static function anweisungen(string $sql): array
    {
        $zeilen = array_filter(
            preg_split('/\R/', $sql) ?: [],
            static fn (string $z): bool => !str_starts_with(ltrim($z), '--'),
        );
        $teile = preg_split('/;[ \t]*(?:\R|$)/', implode("\n", $zeilen)) ?: [];
        return array_values(array_filter(array_map('trim', $teile), static fn (string $s): bool => $s !== ''));
    }
}
