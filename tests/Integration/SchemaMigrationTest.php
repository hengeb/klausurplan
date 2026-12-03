<?php

declare(strict_types=1);

namespace Klausurplan\Tests\Integration;

use Klausurplan\Tests\Support\IntegrationTestCase;

final class SchemaMigrationTest extends IntegrationTestCase
{
    private function tabellen(): array
    {
        return $this->db->query(
            "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY 1"
        )->fetchAll(\PDO::FETCH_COLUMN);
    }

    private function spalten(string $tabelle): array
    {
        $stmt = $this->db->prepare(
            'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
        );
        $stmt->execute([$tabelle]);
        return $stmt->fetchAll(\PDO::FETCH_COLUMN);
    }

    public function testNeuinstallationLegtAlleAnwendungstabellenAn(): void
    {
        $erwartet = [
            'benutzer', 'rollen', 'stufen', 'stufenleitungen', 'halbjahre', 'kurse', 'kurs_schueler', 'klausuren',
            'nachschreibtermine', 'nachschreib_zuordnungen', 'anwesenheiten', 'nachschreib_anwesenheiten',
            'email_benachrichtigungen', 'fach_bezeichnungen', 'schueler_zuordnungen', 'lehrer_zuordnungen',
            'moodle_sync_status', 'lti2_consumer', 'lti2_nonce',
        ];

        $this->assertEmpty(array_diff($erwartet, $this->tabellen()));
        $this->assertNotContains('stufenleitung_erinnerungen', $this->tabellen(), 'entfernte Funktion (Migration 005) – bei Neuinstallationen entsteht sie gar nicht erst');
        $this->assertContains('extern', $this->spalten('benutzer'));
        $this->assertGreaterThan(20, $this->fx->zaehle('SELECT COUNT(*) FROM fach_bezeichnungen'), 'Fächer-Stammdaten');
    }

    /** Baut den Zustand vor Migration 003 nach (ohne die neuen Tabellen/Spalte). */
    private function alterStand(): void
    {
        $this->db->exec('DROP TABLE IF EXISTS stufenleitung_erinnerungen, lehrer_zuordnungen, schueler_zuordnungen');
        $this->db->exec('ALTER TABLE benutzer DROP COLUMN extern');
    }

    private function migration003(): void
    {
        $this->db->exec((string) file_get_contents(__DIR__ . '/../../migrations/003_zuordnungen_extern.sql'));
    }

    public function testMigration003ErgaenztBestehendeInstallationenUndUebernimmtZuordnungen(): void
    {
        $lehrer = $this->fx->benutzer('Anna', 'Lehrer (SZ)', ['lehrkraft'], 'SZ');
        $schueler = $this->fx->benutzer('Max', 'Mustermann');
        $kurs = $this->fx->kurs($this->fx->halbjahr($this->fx->stufe('Q2')), 'SP_Q2_GK1_SZ', $lehrer, 'SZ');
        $this->fx->kursSchueler($kurs, 'Mustermann|Max', $schueler);
        $this->fx->kursSchueler($kurs, 'Offen|Otto');
        $this->alterStand();

        $this->migration003();

        $this->assertContains('extern', $this->spalten('benutzer'));
        $this->assertEmpty(array_diff(['schueler_zuordnungen', 'lehrer_zuordnungen', 'stufenleitung_erinnerungen'], $this->tabellen()));
        $this->assertSame(0, $this->fx->zaehle('SELECT extern FROM benutzer WHERE id = ?', [$lehrer]), 'Bestandsnutzer sind nicht extern');
        $this->assertSame([['name_roh' => 'Mustermann|Max', 'benutzer_id' => $schueler]],
            $this->fx->zeilen('SELECT name_roh, benutzer_id FROM schueler_zuordnungen'), 'nur echte Zuordnungen werden übernommen');
        $this->assertSame([['lehrer_kuerzel' => 'SZ', 'benutzer_id' => $lehrer]],
            $this->fx->zeilen('SELECT lehrer_kuerzel, benutzer_id FROM lehrer_zuordnungen'));
    }

    public function testMigration003IstMehrfachAusfuehrbar(): void
    {
        $this->alterStand();

        $this->migration003();
        $this->migration003();

        $this->assertContains('extern', $this->spalten('benutzer'));
    }

    public function testMigrationUndNeuinstallationErgebenDasselbeSchema(): void
    {
        $vorher = [];
        foreach (['benutzer', 'schueler_zuordnungen', 'lehrer_zuordnungen', 'stufenleitung_erinnerungen'] as $t) {
            $vorher[$t] = $this->spalten($t);
            sort($vorher[$t]);
        }

        $this->alterStand();
        $this->migration003();

        foreach ($vorher as $tabelle => $spalten) {
            $nachher = $this->spalten($tabelle);
            sort($nachher);
            $this->assertSame($spalten, $nachher, $tabelle);
        }
    }

    public function testFremdschluesselSchuetzenDieNeuenTabellen(): void
    {
        $lehrer = $this->fx->benutzer('Anna', 'L', ['lehrkraft']);
        $this->db->prepare('INSERT INTO lehrer_zuordnungen (lehrer_kuerzel, benutzer_id) VALUES (?, ?)')->execute(['SZ', $lehrer]);
        $this->db->prepare('INSERT INTO schueler_zuordnungen (name_roh, benutzer_id) VALUES (?, ?)')->execute(['A|B', $lehrer]);

        $this->db->prepare('DELETE FROM benutzer WHERE id = ?')->execute([$lehrer]);

        $this->assertSame(0, $this->fx->zaehle('SELECT COUNT(*) FROM lehrer_zuordnungen'), 'Zuordnungen verschwinden mit dem Konto');
        $this->assertSame(0, $this->fx->zaehle('SELECT COUNT(*) FROM schueler_zuordnungen'));

        $this->expectException(\PDOException::class);
        $this->db->prepare('INSERT INTO lehrer_zuordnungen (lehrer_kuerzel, benutzer_id) VALUES (?, ?)')->execute(['XX', 99999]);
    }

    // ------------------------------------------------------------------ Migration 005: SL-Erinnerungen entfernt

    public function testMigration005EntferntDieStufenleitungErinnerungenTabelle(): void
    {
        $this->migration003(); // legt die Tabelle an (historischer Stand)
        $this->assertContains('stufenleitung_erinnerungen', $this->tabellen());

        $sql = (string) file_get_contents(__DIR__ . '/../../migrations/005_entferne_stufenleitung_erinnerungen.sql');
        $this->db->exec($sql);
        $this->db->exec($sql); // mehrfach ausführbar

        $this->assertNotContains('stufenleitung_erinnerungen', $this->tabellen());
    }

    public function testMigration005OhneVorherigeTabelleTutNichts(): void
    {
        $sql = (string) file_get_contents(__DIR__ . '/../../migrations/005_entferne_stufenleitung_erinnerungen.sql');

        $this->db->exec($sql);

        $this->assertNotContains('stufenleitung_erinnerungen', $this->tabellen());
    }

    // ------------------------------------------------------------------ Migration 007: Lehrkraft je Kurs

    public function testMigration007LegtSpalteAnUndIstMehrfachAusfuehrbar(): void
    {
        $this->db->exec('ALTER TABLE kurse DROP COLUMN lehrer_manuell'); // Stand vor der Migration

        $sql = (string) file_get_contents(__DIR__ . '/../../migrations/007_kurs_lehrer_manuell.sql');
        $this->db->exec($sql);
        $this->db->exec($sql);

        $this->assertContains('lehrer_manuell', $this->spalten('kurse'));
    }

    // ------------------------------------------------------------------ Migration 008: Quartal je Klausur

    public function testMigration008LegtSpalteAnUndIstMehrfachAusfuehrbar(): void
    {
        $this->db->exec('ALTER TABLE klausuren DROP COLUMN quartal'); // Stand vor der Migration

        $sql = (string) file_get_contents(__DIR__ . '/../../migrations/008_klausur_quartal.sql');
        $this->db->exec($sql);
        $this->db->exec($sql);

        $this->assertContains('quartal', $this->spalten('klausuren'));
    }

    // ------------------------------------------------------------------ Migrations-Runner (Setup-Seite)

    public function testRunnerSpieltAusstehendeDeltasEinOhneBereitsErledigtes(): void
    {
        // Stand vor 007 und vor 002: Spalte lehrer_manuell fehlt, „raum“ ist noch da
        $this->db->exec('DROP TABLE IF EXISTS schema_migrationen');
        $this->db->exec('ALTER TABLE kurse DROP COLUMN lehrer_manuell');
        $this->db->exec('ALTER TABLE klausuren DROP COLUMN quartal');
        $this->db->exec('ALTER TABLE klausuren ADD COLUMN raum VARCHAR(50)');
        $this->db->exec('ALTER TABLE nachschreibtermine ADD COLUMN raum VARCHAR(50)');
        $runner = new \Klausurplan\Models\Migrationen($this->db);

        $this->assertSame(['002_remove_raum.sql', '003_zuordnungen_extern.sql'], array_slice($runner->ausstehend(), 0, 2));

        $angewendet = $runner->anwenden();

        $this->assertContains('007_kurs_lehrer_manuell.sql', $angewendet);
        $this->assertContains('lehrer_manuell', $this->spalten('kurse'));
        $this->assertContains('quartal', $this->spalten('klausuren'));
        $this->assertNotContains('raum', $this->spalten('klausuren'));
        $this->assertNotContains('raum', $this->spalten('nachschreibtermine'));
        $this->assertSame([], $runner->ausstehend());
        $this->assertSame([], $runner->anwenden(), 'zweiter Lauf tut nichts');
    }

    public function testRunnerUeberspringtEinmaligeMigrationOhneArbeit(): void
    {
        // Frische Installation: „raum“ existiert nicht → 002 darf nicht fehlschlagen
        $this->db->exec('DROP TABLE IF EXISTS schema_migrationen');

        $angewendet = (new \Klausurplan\Models\Migrationen($this->db))->anwenden();

        $this->assertContains('002_remove_raum.sql', $angewendet);
        $this->assertContains('lehrer_manuell', $this->spalten('kurse'));
    }

    public function testRunnerBrichtBeiFehlerAbUndMerktSichDieFehlerhafteNicht(): void
    {
        $dir = sys_get_temp_dir() . '/migr_' . bin2hex(random_bytes(4));
        mkdir($dir);
        file_put_contents("$dir/002_ok.sql", "-- ok\nDO 0;\n");
        file_put_contents("$dir/003_kaputt.sql", "SELECT * FROM gibt_es_nicht;\n");
        file_put_contents("$dir/004_spaeter.sql", "DO 0;\n");
        $this->db->exec('DROP TABLE IF EXISTS schema_migrationen');
        $runner = new \Klausurplan\Models\Migrationen($this->db, $dir);

        try {
            $runner->anwenden();
            $this->fail('Fehler erwartet');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('003_kaputt.sql fehlgeschlagen', $e->getMessage());
        } finally {
            $uebrig = $runner->ausstehend();
            array_map('unlink', glob("$dir/*") ?: []);
            rmdir($dir);
        }

        $this->assertSame(['003_kaputt.sql', '004_spaeter.sql'], $uebrig);
    }

    // ------------------------------------------------------------------ Migration 006: Moodle-Sync-Status

    public function testMigration006IstMehrfachAusfuehrbar(): void
    {
        $this->db->exec('DROP TABLE IF EXISTS moodle_sync_status'); // Neuinstallation (001) hat sie schon

        $sql = (string) file_get_contents(__DIR__ . '/../../migrations/006_moodle_sync_status.sql');
        $this->db->exec($sql);
        $this->db->exec($sql);

        $this->assertContains('moodle_sync_status', $this->tabellen());
    }
}
