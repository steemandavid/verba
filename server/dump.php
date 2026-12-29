<?php
declare(strict_types=1);
/* Databasedump voor de nachtelijke Borg-backup op john-ai (project john-ai-backup-strategy,
 * verba-db-dump.sh). POST met kop X-Dump-Sleutel (geen GET: de cache van de hosting
 * mag een dump nooit bewaren); antwoord = SQL die je zo kunt inlezen.
 *
 * Eigen sleutel, los van de beheersleutel: wie hem heeft kan lezen, niets wijzigen. In
 * config.php staat alleen de sha256 (dump_hash); de sleutel is 256 bits willekeurig, dus
 * een trage hash of een snelheidslimiet voegt niets toe. Zonder dump_hash staat dit uit.
 *
 * Alle tabellen gaan mee behalve inv_* (de inventaris-app deelt deze database en maakt
 * eigen dumps). Zo komt een nieuwe VERBA-tabel vanzelf in de backup terecht.
 */

require __DIR__ . '/db.php';

set_exception_handler(function (Throwable $e): void {
  error_log('VERBA dump: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
  antwoordFout('dump mislukt', 500);
});

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') antwoordFout('alleen POST', 405);
$sleutel = $_SERVER['HTTP_X_DUMP_SLEUTEL'] ?? '';
$hash = (string) (conf()['dump_hash'] ?? '');
if ($hash === '' || !is_string($sleutel) || !hash_equals($hash, hash('sha256', $sleutel))) {
  usleep(400000);
  antwoordFout('geen toegang', 403);
}

$pdo = db();
// Eén momentopname over alle tabellen heen, zonder iets te vergrendelen (InnoDB).
$pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
$pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');

$tabellen = $pdo->query("SELECT TABLE_NAME FROM information_schema.TABLES
                         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
                           AND TABLE_NAME NOT LIKE 'inv\\_%' ORDER BY TABLE_NAME")
                ->fetchAll(PDO::FETCH_COLUMN);

$uit = '-- VERBA databasedump ' . nuIso() . "\n"
     . "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n";
$totaal = 0;
foreach ($tabellen as $t) {
  $q = '`' . str_replace('`', '``', $t) . '`';
  $maak = $pdo->query("SHOW CREATE TABLE $q")->fetch(PDO::FETCH_NUM)[1];
  $uit .= "\nDROP TABLE IF EXISTS $q;\n$maak;\n";
  $n = 0;
  foreach ($pdo->query("SELECT * FROM $q", PDO::FETCH_NUM) as $rij) {
    $uit .= "INSERT INTO $q VALUES (" . implode(',', array_map(
      fn($w) => $w === null ? 'NULL' : (is_int($w) ? (string) $w : $pdo->quote((string) $w)), $rij)) . ");\n";
    $n++;
  }
  $uit .= "-- rijen $t: $n\n";
  $totaal += $n;
}
$pdo->exec('COMMIT');
// Laatste regel: verba-db-dump.sh weigert een dump waar hij ontbreekt (afgebroken antwoord).
$uit .= "\nSET FOREIGN_KEY_CHECKS=1;\n-- VERBA dump compleet: " . count($tabellen) . " tabellen, $totaal rijen\n";

header('Content-Type: application/sql; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
echo $uit;
