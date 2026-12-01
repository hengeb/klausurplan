<?php

declare(strict_types=1);

namespace Klausurplan\Tests\Unit\Models;

use Klausurplan\Models\Migrationen;
use Klausurplan\Tests\Support\FakePdo;
use PHPUnit\Framework\TestCase;

final class MigrationenTest extends TestCase
{
    public function testAnweisungenOhneKommentareUndLeerteile(): void
    {
        $sql = "-- Kopf; mit Semikolon\nSET NAMES utf8mb4;\n\nSET @sql = IF(1 = 0,\n    'ALTER TABLE x',\n    'DO 0'\n);\n-- Ende\nPREPARE stmt FROM @sql;\nEXECUTE stmt;  \nDEALLOCATE PREPARE stmt;\n";

        $this->assertSame([
            'SET NAMES utf8mb4',
            "SET @sql = IF(1 = 0,\n    'ALTER TABLE x',\n    'DO 0'\n)",
            'PREPARE stmt FROM @sql',
            'EXECUTE stmt',
            'DEALLOCATE PREPARE stmt',
        ], Migrationen::anweisungen($sql));
    }

    public function testAlleListetNurDeltasAb002Sortiert(): void
    {
        $dir = sys_get_temp_dir() . '/migr_' . bin2hex(random_bytes(4));
        mkdir($dir);
        foreach (['001_schema.sql', '010_z.sql', '002_a.sql', '003_b.sql', 'notiz.txt', 'x_004.sql'] as $f) {
            file_put_contents("$dir/$f", '');
        }

        try {
            $this->assertSame(['002_a.sql', '003_b.sql', '010_z.sql'], (new Migrationen(new FakePdo(), $dir))->alle());
        } finally {
            array_map('unlink', glob("$dir/*") ?: []);
            rmdir($dir);
        }
    }
}
