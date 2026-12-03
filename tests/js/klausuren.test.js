'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { starte, warten, ereignis, SL } = require('./helfer');

const kurse = [
    { id: 1, kurs_kuerzel: 'A', anzeigename: 'Q2 Sport', kursart: 'GK', stufe_id: 1, stufe: 'Q2', schuljahr: '2025/2026', abschnitt: 1, halbjahr_id: 1, ist_eigene_sl: 1 },
    { id: 2, kurs_kuerzel: 'B', anzeigename: 'Q2 Mathe HJ2', kursart: 'GK', stufe_id: 1, stufe: 'Q2', schuljahr: '2025/2026', abschnitt: 2, halbjahr_id: 2, ist_eigene_sl: 1 },
    { id: 3, kurs_kuerzel: 'C', anzeigename: 'Q1 Englisch', kursart: 'GK', stufe_id: 2, stufe: 'Q1', schuljahr: '2025/2026', abschnitt: 1, halbjahr_id: 3, ist_eigene_sl: 0 },
    { id: 4, kurs_kuerzel: 'D', anzeigename: 'EF Bio', kursart: 'GK', stufe_id: 3, stufe: 'EF', schuljahr: '2026/2027', abschnitt: 1, halbjahr_id: 4, ist_eigene_sl: 0 },
];

const klausur = (id, extra) => ({
    id, klausur_nr: 1, termin_datum: '2026-10-01', termin_uhrzeit: '08:00:00', dauer_minuten: 90, kurs_kuerzel: 'A',
    kurs_anzeigename: 'Q2 Sport', kursart: 'GK', stufe: 'Q2', schuljahr: '2025/2026', halbjahr_id: 1, abschnitt: 1,
    lehrer_id: 2, lehrer_vorname: 'Anna', lehrer_nachname: 'L', lehrer_extern: 0, schueler_anzahl: 5, anwesenheit_erfasst: 0, ist_eigene_sl: 1,
    ...extra,
});

const fixtures = () => ({
    'GET /me': { id: 2, vorname: 'Anna', nachname: 'L', rollen: SL, stufen: [{ id: 1, name: 'Q2', schuljahr: '2025/2026' }] },
    'GET /kurse': kurse,
    'GET /klausuren': [
        klausur(1),
        klausur(2, { termin_datum: null, termin_uhrzeit: null, dauer_minuten: null, kurs_anzeigename: 'Q1 Englisch', stufe: 'Q1', halbjahr_id: 3, lehrer_id: 5, lehrer_vorname: 'Ex', lehrer_nachname: 'Tern', lehrer_extern: 1, ist_eigene_sl: 0 }),
    ],
    'GET /klausuren?alle=1': [],
    'GET /klausuren/meine-nachschreibtermine': [],
    'POST /klausuren': { id: 9, klausur_nr: 1 },
    'POST /klausuren/paste-import*': { erstellt: 1, aktualisiert: 0, fehler: [] },
    'PUT /klausuren/*': { ok: true },
    'DELETE /klausuren/*': { ok: true },
    'POST /stufenleitung/email-ausloesen/*': { gesendet: true, empfaenger: 'a@x.de' },
});

test('Klausurübersicht: eine Liste je Stufe/Halbjahr, Kopfzeile nennt die eigenen Stufen', async () => {
    const { d } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });

    assert.match(d.querySelector('.filter-leiste').textContent, /Q2/);
    assert.equal(d.querySelectorAll('#tab-uebersicht .karte').length, 2, 'Q2 und Q1 getrennt');
    assert.match(d.body.textContent, /\(extern\)/, 'externe Lehrkraft gekennzeichnet');
});

test('Bearbeiten/Löschen für alle Stufen, E-Mail-Button nur für die eigene', async () => {
    const { d } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });

    assert.equal(d.querySelectorAll('.btn-klausur-bearbeiten').length, 2);
    assert.equal(d.querySelectorAll('.btn-klausur-loeschen').length, 2);
    assert.equal(d.querySelectorAll('.btn-email-ausloesen').length, 1);
});

test('Reine Lehrkraft sieht keine Verwaltungsknöpfe und keine Kopfzeile', async () => {
    const { d } = await starte('klausuren', ['lehrkraft'], fixtures(), { warteMs: 60 });

    assert.equal(d.querySelector('.filter-leiste'), null);
    assert.equal(d.querySelectorAll('.btn-klausur-bearbeiten').length, 0);
    assert.equal(d.querySelector('.tab[data-tab="neu"]'), null);
    assert.equal(d.querySelectorAll('.btn-anwesenheit').length, 2);
});

test('„Alle Stufen anzeigen“ ruft die Liste mit ?alle=1 ab', async () => {
    const { w, d, calls } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });
    calls.length = 0;

    const box = d.querySelector('#kl-alle-stufen');
    box.checked = true;
    ereignis(w, box, 'change');
    await warten();

    assert.ok(calls.includes('GET /klausuren?alle=1'));
    assert.match(d.querySelector('.filter-leiste').textContent, /aller Stufen/);
});

test('„Nur meine Kurse“ filtert auf die eigenen Klausuren und zeigt eigene Nachschreibtermine', async () => {
    const fx = fixtures();
    fx['GET /klausuren/meine-nachschreibtermine'] = [
        { kurs_anzeigename: 'Q2 Sport GK 1', termin_datum: '2026-12-10', termin_uhrzeit: '08:00:00', nachschreiber_anzahl: 1 },
    ];
    const { w, d, calls } = await starte('klausuren', SL, fx, { warteMs: 60 });
    calls.length = 0;

    const schalte = async an => {
        const box = d.querySelector('#kl-nur-eigene');
        box.checked = an;
        ereignis(w, box, 'change');
        await warten();
    };

    await schalte(true);
    assert.equal(d.querySelectorAll('.btn-anwesenheit').length, 1);
    assert.doesNotMatch(d.querySelector('#tab-uebersicht').textContent, /Englisch/);
    assert.ok(d.querySelector('#kl-alle-stufen').disabled);
    assert.match(d.querySelector('#tab-uebersicht').textContent, /Meine Nachschreibtermine/);

    await schalte(false);
    assert.equal(d.querySelectorAll('.btn-anwesenheit').length, 2);
    assert.doesNotMatch(d.querySelector('#tab-uebersicht').textContent, /Meine Nachschreibtermine/);
    // Der Filter wirkt nur im Browser: keine Anfrage an den Server
    assert.deepEqual(calls, []);
});

test('Klausur bearbeiten: Lehrkraft des Kurses lässt sich festlegen, auch „keine“', async () => {
    const fx = fixtures();
    fx['GET /klausuren'] = [klausur(1, { kurs_id: 11 })];
    fx['GET /stufenleitung/lehrkraefte'] = [{ id: 2, vorname: 'Anna', nachname: 'L', kuerzel: 'AL', extern: 0 }];
    fx['PUT /stufenleitung/kurse/*'] = { ok: true };
    const { w, d, calls } = await starte('klausuren', SL, fx, { warteMs: 60 });

    d.querySelector('.btn-klausur-bearbeiten').click();
    await warten();
    const sel = d.querySelector('#dlg-lehrkraft');
    assert.equal(sel.disabled, false);
    assert.equal(sel.value, 'auto');
    assert.deepEqual([...sel.options].map(o => o.value), ['auto', 'keine', '2']);

    sel.value = 'keine';
    d.querySelector('#dlg-speichern').click();
    await warten();
    assert.ok(calls.includes('PUT /stufenleitung/kurse/11/lehrkraft {"modus":"keine"}'), calls.join('\n'));
});

test('Klausur bearbeiten ohne Änderung der Lehrkraft sendet keine Lehrkraft-Anfrage', async () => {
    const fx = fixtures();
    fx['GET /klausuren'] = [klausur(1, { kurs_id: 11, lehrer_manuell: 1 })];
    fx['GET /stufenleitung/lehrkraefte'] = [{ id: 2, vorname: 'Anna', nachname: 'L', kuerzel: 'AL', extern: 0 }];
    const { d, calls } = await starte('klausuren', SL, fx, { warteMs: 60 });
    assert.match(d.body.textContent, /\(manuell\)/);

    d.querySelector('.btn-klausur-bearbeiten').click();
    await warten();
    assert.equal(d.querySelector('#dlg-lehrkraft').value, '2');
    d.querySelector('#dlg-speichern').click();
    await warten();

    assert.equal(calls.filter(c => /lehrkraft/.test(c) && c.startsWith('PUT')).length, 0);
});

test('Admin ohne Stufenleitung kann ebenfalls auf eigene Kurse filtern', async () => {
    const { w, d } = await starte('klausuren', ['admin'], fixtures(), { warteMs: 60, meId: 99 });
    assert.equal(d.querySelector('#kl-alle-stufen'), null);

    const box = d.querySelector('#kl-nur-eigene');
    box.checked = true;
    ereignis(w, box, 'change');
    await warten();

    assert.match(d.querySelector('#tab-uebersicht').textContent, /Keine Klausuren in deinen eigenen Kursen/);
});

test('Stufenleitung ohne Stufe bekommt einen Hinweis', async () => {
    const fx = fixtures();
    fx['GET /me'] = { id: 2, vorname: 'A', nachname: 'B', rollen: ['stufenleitung'], stufen: [] };
    const { d } = await starte('klausuren', ['stufenleitung'], fx, { warteMs: 60 });

    assert.match(d.querySelector('.filter-leiste').textContent, /für keine Stufe zuständig/);
});

test('Ohne Klausuren erscheint ein Hinweis mit dem Weg zum Anlegen', async () => {
    const fx = fixtures();
    fx['GET /klausuren'] = [];
    const { d } = await starte('klausuren', SL, fx, { warteMs: 60 });

    assert.match(d.querySelector('#tab-uebersicht').textContent, /Keine Klausuren vorhanden/);
});

test('Klausur löschen und E-Mail auslösen fragen nach und rufen die API', async () => {
    const { w, d, calls } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });
    calls.length = 0;

    w.confirm = () => false;
    d.querySelector('.btn-klausur-loeschen').click();
    d.querySelector('.btn-email-ausloesen').click();
    await warten();
    assert.equal(calls.length, 0);

    w.confirm = () => true;
    d.querySelector('.btn-klausur-loeschen').click();
    d.querySelector('.btn-email-ausloesen').click();
    await warten();
    assert.ok(calls.includes('DELETE /klausuren/1'));
    assert.ok(calls.includes('POST /stufenleitung/email-ausloesen/1'));
    assert.ok(calls.some(c => c.startsWith('ALERT E-Mail wurde gesendet an: a@x.de')));
});

test('Klausur bearbeiten sendet die geänderten Werte', async () => {
    const { d, calls } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });

    d.querySelector('.btn-klausur-bearbeiten').click();
    d.querySelector('#dlg-datum').value = '2026-11-02';
    d.querySelector('#dlg-uhrzeit').value = '09:15';
    d.querySelector('#dlg-dauer').value = '45';
    // Klausur im 1. Halbjahr: nur 1./2. Quartal wählbar
    const quartal = d.querySelector('#dlg-quartal');
    assert.deepEqual([...quartal.options].map(o => o.value), ['', '1', '2']);
    quartal.value = '2';
    calls.length = 0;
    d.querySelector('#dlg-speichern').click();
    await warten();

    const put = calls.find(c => c.startsWith('PUT /klausuren/1'));
    assert.deepEqual(JSON.parse(put.slice('PUT /klausuren/1 '.length)), { termin_datum: '2026-11-02', termin_uhrzeit: '09:15', dauer_minuten: 45, quartal: 2 });
    assert.equal(d.querySelector('.dialog-overlay'), null);
});

test('Einzeln anlegen: Stufen-Vorauswahl, Kursliste je Stufe, Halbjahresgruppen', async () => {
    const { w, d, calls } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });
    d.querySelector('.tab[data-tab="neu"]').click();
    await warten();

    const stufe = d.querySelector('#neu-stufe');
    assert.equal(stufe.value, '1', 'eigene Stufe Q2 – nicht die neueste (EF)');
    assert.match(stufe.options[stufe.selectedIndex].textContent, /meine Stufe/);
    assert.deepEqual([...d.querySelectorAll('#neu-kurs optgroup')].map(g => g.label), ['2. Halbjahr', '1. Halbjahr']);
    assert.ok(![...d.querySelectorAll('#neu-kurs option')].some(o => /Englisch|Bio/.test(o.textContent)), 'auf die Stufe vorgefiltert');

    stufe.value = '2';
    ereignis(w, stufe, 'change');
    assert.ok([...d.querySelectorAll('#neu-kurs option')].some(o => /Englisch/.test(o.textContent)), 'auch fremde Stufen wählbar');

    // Speichern ohne Kurs → Fehler; mit Kurs → POST
    d.querySelector('#neu-speichern').click();
    await warten();
    assert.match(d.querySelector('#neu-fehler').textContent, /Kurs auswählen/);

    d.querySelector('#neu-kurs').value = '3';
    ereignis(w, d.querySelector('#neu-kurs'), 'change');
    assert.deepEqual([...d.querySelectorAll('#neu-quartal option')].map(o => o.value), ['', '1', '2'], 'Quartale passend zum Halbjahr');
    d.querySelector('#neu-quartal').value = '1';
    d.querySelector('#neu-datum').value = '2026-10-05';
    calls.length = 0;
    d.querySelector('#neu-speichern').click();
    await warten();
    assert.ok(calls.some(c => c.startsWith('POST /klausuren ') && c.includes('"kurs_id":3') && c.includes('2026-10-05') && c.includes('"quartal":1')));
    assert.match(d.querySelector('#neu-ok').textContent, /angelegt/);
});

test('Einzeln anlegen ohne Kurse verweist auf den Import', async () => {
    const fx = fixtures();
    fx['GET /kurse'] = [];
    const { d } = await starte('klausuren', SL, fx, { warteMs: 60 });
    d.querySelector('.tab[data-tab="neu"]').click();
    await warten();

    assert.match(d.querySelector('#tab-neu').textContent, /noch keine Kurse/);
});

test('Excel-Import: Halbjahr vorausgewählt, Vorlage-Link und Import folgen der Auswahl', async () => {
    const { w, d, calls } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });
    d.querySelector('.tab[data-tab="paste"]').click();
    await warten();

    const halbjahr = d.querySelector('#paste-halbjahr');
    assert.equal(halbjahr.value, '2', 'neuestes Halbjahr einer eigenen Stufe (Q2, 2. HJ)');
    assert.equal(d.querySelector('#paste-vorlage').getAttribute('href'), '/api/klausuren/vorlage?halbjahr_id=2');

    halbjahr.value = '3';
    ereignis(w, halbjahr, 'change');
    assert.equal(d.querySelector('#paste-vorlage').getAttribute('href'), '/api/klausuren/vorlage?halbjahr_id=3', 'auch für fremde Stufen');

    const feld = d.querySelector('#paste-feld');
    feld.value = 'Kurs\tDatum\tUhrzeit\tDauer\nC\t01.10.2026\t8:00\t90';
    ereignis(w, feld, 'input');
    assert.match(d.querySelector('#paste-vorschau').textContent, /1 Zeile\(n\) erkannt/);

    calls.length = 0;
    d.querySelector('#paste-importieren').click();
    await warten();
    assert.ok(calls.some(c => c.startsWith('POST /klausuren/paste-import?halbjahr_id=3')));
    assert.match(d.querySelector('#paste-ergebnis').textContent, /1 Klausur\(en\) neu angelegt/);

    // „Zur Übersicht“ wechselt auf den Übersicht-Tab (ein Link auf #klausuren täte nichts)
    calls.length = 0;
    d.querySelector('#paste-zur-uebersicht').click();
    await warten();
    assert.ok(!d.querySelector('#tab-uebersicht').classList.contains('versteckt'));
    assert.ok(d.querySelector('#tab-paste').classList.contains('versteckt'));
    assert.ok(d.querySelector('.tab[data-tab="uebersicht"]').classList.contains('aktiv'));
    assert.ok(calls.some(c => c.startsWith('GET /klausuren')), 'Übersicht neu geladen');
});

test('Anwesenheitsspalte: offene Rückmeldungen und Fehlende sind klar unterscheidbar', async () => {
    const fx = fixtures();
    const morgen = new Date(Date.now() + 86400000).toISOString().substring(0, 10);
    fx['GET /klausuren'] = [
        klausur(1, { schueler_anzahl: 3, anwesenheit_erfasst: 3, anwesenheit_fehlend: 0 }),
        klausur(2, { schueler_anzahl: 3, anwesenheit_erfasst: 3, anwesenheit_fehlend: 1 }),
        klausur(3, { schueler_anzahl: 3, anwesenheit_erfasst: 0, anwesenheit_fehlend: 0 }),
        klausur(4, { schueler_anzahl: 5, anwesenheit_erfasst: 2, anwesenheit_fehlend: 1 }),
        klausur(5, { schueler_anzahl: 3, anwesenheit_erfasst: 0, termin_datum: morgen }),
        klausur(6, { schueler_anzahl: 3, anwesenheit_erfasst: 0, termin_datum: '2026-01-05', termin_uhrzeit: null }),
    ];
    const { d } = await starte('klausuren', SL, fx, { warteMs: 60 });
    const zelle = id => d.querySelector(`tr[data-klausur-id="${id}"] .td-aw-status`).textContent.trim();

    assert.equal(zelle(1), '✓ alle anwesend');
    assert.equal(zelle(2), '✗ 1 von 3 gefehlt');
    assert.equal(zelle(3), '⏳ Rückmeldung fehlt');
    assert.match(zelle(4), /⏳ 3 von 5 offen\s*✗ 1 von 5 gefehlt/);
    assert.equal(zelle(5), '–', 'Zukunft: noch keine Rückmeldung erwartet');
    assert.equal(zelle(6), '⏳ Rückmeldung fehlt', 'ohne Uhrzeit: ab 12 Uhr fällig');
});

test('Excel-Import: Vorschau meldet fehlende Spalte „Kurs“ und zu wenige Zeilen', async () => {
    const { w, d } = await starte('klausuren', SL, fixtures(), { warteMs: 60 });
    d.querySelector('.tab[data-tab="paste"]').click();
    await warten();
    const feld = d.querySelector('#paste-feld');

    feld.value = 'nur eine Zeile';
    ereignis(w, feld, 'input');
    assert.match(d.querySelector('#paste-vorschau').textContent, /Mindestens eine Kopfzeile/);

    feld.value = 'Datum\tUhrzeit\n01.10.2026\t8:00';
    ereignis(w, feld, 'input');
    assert.match(d.querySelector('#paste-vorschau').textContent, /Pflichtfeld fehlt: kurs/);

    feld.value = '';
    ereignis(w, feld, 'input');
    assert.equal(d.querySelector('#paste-vorschau').innerHTML, '');
});

test('Excel-Import zeigt Fehlermeldungen des Servers zeilenweise', async () => {
    const fx = fixtures();
    fx['POST /klausuren/paste-import*'] = { erstellt: 0, aktualisiert: 0, fehler: [{ zeile: 2, meldung: 'Kurs "X" nicht gefunden.' }] };
    const { w, d } = await starte('klausuren', SL, fx, { warteMs: 60 });
    d.querySelector('.tab[data-tab="paste"]').click();
    await warten();
    const feld = d.querySelector('#paste-feld');
    feld.value = 'Kurs\tDatum\nX\t01.10.2026';
    ereignis(w, feld, 'input');

    d.querySelector('#paste-importieren').click();
    await warten();

    assert.match(d.querySelector('#paste-ergebnis').textContent, /Zeile 2: Kurs "X" nicht gefunden/);
});

test('Anwesenheitsspalte: offene Entschuldigungen nur für Admin/Stufenleitung', async () => {
    const fx = fixtures();
    fx['GET /klausuren'] = [
        klausur(1, { schueler_anzahl: 3, anwesenheit_erfasst: 3, anwesenheit_fehlend: 2, entschuldigung_offen: 2 }),
        klausur(2, { schueler_anzahl: 3, anwesenheit_erfasst: 3, anwesenheit_fehlend: 1, entschuldigung_offen: 0 }),
    ];
    const zelle = (d, id) => d.querySelector(`tr[data-klausur-id="${id}"] .td-aw-status`).textContent.replace(/\s+/g, ' ').trim();

    const { d } = await starte('klausuren', SL, fx, { warteMs: 60 });
    assert.equal(zelle(d, 1), '✗ 2 von 3 gefehlt❔ 2 Entschuldigungen offen');
    assert.equal(zelle(d, 2), '✗ 1 von 3 gefehlt');

    const { d: d2 } = await starte('klausuren', ['lehrkraft'], fx, { warteMs: 60 });
    assert.equal(zelle(d2, 1), '✗ 2 von 3 gefehlt', 'Lehrkräfte entschuldigen nicht');
});

const nachschreibFixtures = () => ({
    ...fixtures(),
    'GET /nachschreibtermine': [{
        id: 7, termin_datum: '2026-11-20', termin_uhrzeit: '14:00:00', bemerkung: null,
        klausuren: [{ id: 1, klausur_nr: 1, termin_datum: '2026-10-01', kurs_anzeigename: 'Q2 Sport',
            nachschreiber: [{ kurs_schueler_id: 5, name_roh: 'Muster|Max', vorname: null, nachname: null, entschuldigt: null }] }],
    }],
    'GET /anwesenheit/1': [{ kurs_schueler_id: 5, anwesenheit_id: 9, name_roh: 'Muster|Max', status: 'fehlend', kommentar: '', entschuldigt: null }],
    'POST /anwesenheit/1': { gespeichert: 1 },
});

test('Nachschreibtermine: Kurs anklicken öffnet den Anwesenheitsdialog, Speichern lädt die Liste neu', async () => {
    const { d, calls } = await starte('nachschreibtermine', SL, nachschreibFixtures(), { warteMs: 60 });

    const tag = d.querySelector('.btn-nt-klausur-anwesenheit');
    assert.ok(tag, 'Kurs-Tag ist klickbar');
    tag.click();
    await warten();

    const dialog = d.querySelector('.dialog-anwesenheit');
    assert.ok(dialog);
    assert.match(dialog.querySelector('.dialog-kursname').textContent, /Q2 Sport\s+– 01\.10\.2026/);
    assert.ok(dialog.querySelector('.aw-entschuldigt'), 'Entschuldigung auswählbar');

    calls.length = 0;
    dialog.querySelector('#aw-speichern').click();
    await warten();
    assert.ok(calls.some(c => c.startsWith('POST /anwesenheit/1')));
    assert.ok(calls.some(c => c === 'GET /nachschreibtermine'), 'Liste neu geladen');
});

test('Nachschreibtermine: Übersicht zeigt die Zahl der Nachschreiber*innen (Personen mehrfach gezählt: einmal)', async () => {
    const fx = nachschreibFixtures();
    const ns = (id, name) => ({ kurs_schueler_id: id, benutzer_id: id, name_roh: name, entschuldigt: null });
    fx['GET /nachschreibtermine'] = [
        { id: 7, termin_datum: '2026-11-20', termin_uhrzeit: '14:00:00', bemerkung: null, klausuren: [
            { id: 1, klausur_nr: 1, kurs_anzeigename: 'A', nachschreiber: [ns(1, 'A|a'), ns(2, 'B|b')] },
            { id: 2, klausur_nr: 1, kurs_anzeigename: 'B', nachschreiber: [ns(2, 'B|b'), ns(3, 'C|c')] },
        ] },
        { id: 8, termin_datum: '2026-11-21', termin_uhrzeit: null, bemerkung: null, klausuren: [] },
    ];
    const { d } = await starte('nachschreibtermine', SL, fx, { warteMs: 60 });

    const zahlen = [...d.querySelectorAll('.nt-anzahl')].map(e => e.textContent);
    assert.deepEqual(zahlen, ['3 Nachschreiber*innen', 'Keine Nachschreiber*innen']);
});

test('Nachschreibtermine: „Klausuren verknüpfen“ öffnet einen Dialog und speichert daraus', async () => {
    const fx = nachschreibFixtures();
    fx['GET /klausuren?nachschreiber=1'] = [
        { id: 1, klausur_nr: 1, kurs_anzeigename: 'Q2 Sport', termin_datum: '2026-10-01',
          nachschreiber: [{ kurs_schueler_id: 5, name_roh: 'Muster|Max', entschuldigt: null }] },
        { id: 3, klausur_nr: 1, kurs_anzeigename: 'Q2 Mathe', nachschreiber: [] },
    ];
    fx['POST /nachschreibtermine/7/klausuren'] = { ok: true };
    const { d, calls } = await starte('nachschreibtermine', SL, fx, { warteMs: 60 });

    d.querySelector('.btn-nt-klausuren').click();
    await warten();
    const dialog = d.querySelector('.dialog-verknuepfung');
    assert.ok(dialog, 'Dialog statt ausgeklapptem Bereich');
    assert.equal(d.querySelector('.nt-edit-bereich-klausuren'), null);
    assert.match(dialog.querySelector('.vk-summary').textContent, /1 Nachschreiber\*in\(nen\) ausgewählt/);

    // Abbrechen schließt ohne Speichern
    dialog.querySelector('.nt-kl-abbrechen').click();
    assert.equal(d.querySelector('.dialog-verknuepfung'), null);

    d.querySelector('.btn-nt-klausuren').click();
    await warten();
    d.querySelector('.vk-liste input[value="3"]').checked = true;
    ereignis(d.defaultView, d.querySelector('.vk-liste input[value="3"]'), 'change');
    calls.length = 0;
    d.querySelector('.nt-kl-speichern').click();
    await warten();

    assert.ok(calls.includes('POST /nachschreibtermine/7/klausuren {"klausur_ids":[1,3]}'), calls.join('\n'));
    assert.equal(d.querySelector('.dialog-verknuepfung'), null, 'Dialog geschlossen');
    assert.ok(calls.includes('GET /nachschreibtermine'), 'Liste neu geladen');
});

test('Klausuren verknüpfen: Quartalsfilter (gemerkt) und anderweitig verknüpfte Klausuren', async () => {
    const fx = nachschreibFixtures();
    fx['GET /klausuren?nachschreiber=1'] = [
        { id: 1, klausur_nr: 1, kurs_anzeigename: 'Q2 Sport', schuljahr: '2026/2027', quartal: 1, nachschreiber: [], nachschreibtermine: [{ id: 7, termin_datum: '2026-11-20' }] },
        { id: 2, klausur_nr: 1, kurs_anzeigename: 'Q2 Bio', schuljahr: '2026/2027', quartal: 1, nachschreiber: [], nachschreibtermine: [{ id: 8, termin_datum: '2026-11-27' }] },
        { id: 3, klausur_nr: 1, kurs_anzeigename: 'Q2 Mathe', schuljahr: '2026/2027', quartal: 2, nachschreiber: [], nachschreibtermine: [] },
        { id: 4, klausur_nr: 1, kurs_anzeigename: 'Q2 Kunst', schuljahr: '2026/2027', quartal: null, nachschreiber: [], nachschreibtermine: [] },
    ];
    const { w, d } = await starte('nachschreibtermine', SL, fx, { warteMs: 60 });
    const sichtbar = () => [...d.querySelectorAll('.vk-zeile:not(.versteckt) input')].map(i => i.value);
    const oeffne = async () => { d.querySelector('.btn-nt-klausuren').click(); await warten(); };

    await oeffne();
    const quartal = d.querySelector('.vk-quartal');
    assert.deepEqual([...quartal.options].map(o => o.textContent),
        ['Alle Quartale', '1. Quartal 2026/2027', '2. Quartal 2026/2027', 'Ohne Quartal']);
    assert.equal(quartal.value, 'alle', 'ohne gemerkte Wahl: alle');
    assert.deepEqual(sichtbar(), ['1', '2', '3', '4']);

    // Mit einem anderen Termin verknüpft: ausgegraut + Hinweis; der eigene Termin zählt nicht
    const bio = d.querySelector('.vk-liste input[value="2"]').closest('.vk-zeile');
    assert.ok(bio.classList.contains('vk-anderswo'));
    assert.match(bio.textContent, /bereits verknüpft: 27\.11\.2026/);
    assert.ok(!d.querySelector('.vk-liste input[value="1"]').closest('.vk-zeile').classList.contains('vk-anderswo'));

    // Quartal 2 wählen: die bereits gewählte Klausur 1 bleibt sichtbar
    quartal.value = '2026/2027|2';
    ereignis(w, quartal, 'change');
    assert.deepEqual(sichtbar(), ['1', '3']);

    // Anderweitig verknüpfte ausblenden
    quartal.value = 'alle';
    ereignis(w, quartal, 'change');
    const ausblenden = d.querySelector('.vk-anderswo-ausblenden');
    ausblenden.checked = true;
    ereignis(w, ausblenden, 'change');
    assert.deepEqual(sichtbar(), ['1', '3', '4']);

    // Beides wird gemerkt
    quartal.value = 'ohne';
    ereignis(w, quartal, 'change');
    d.querySelector('.nt-kl-abbrechen').click();
    await oeffne();
    assert.equal(d.querySelector('.vk-quartal').value, 'ohne');
    assert.ok(d.querySelector('.vk-anderswo-ausblenden').checked);
    assert.deepEqual(sichtbar(), ['1', '4']);
});

test('Nachschreibtermine: Export-Link je Termin', async () => {
    const { d } = await starte('nachschreibtermine', SL, nachschreibFixtures(), { warteMs: 60 });

    assert.equal(d.querySelector('.btn-nt-export').getAttribute('href'), '/api/nachschreibtermine/7/export');
});

test('Nachschreibtermine: für Lehrkräfte bleibt der Kurs ein reines Etikett', async () => {
    const { d } = await starte('nachschreibtermine', ['lehrkraft'], nachschreibFixtures(), { warteMs: 60 });

    assert.equal(d.querySelector('.btn-nt-klausur-anwesenheit'), null);
    assert.match(d.querySelector('.klausur-tag').textContent, /Q2 Sport/);
});

test('Eingebettete /me-Daten ersparen die Anfrage; nach einer Änderung wird neu geladen', async () => {
    const fx = fixtures();
    const me = fx['GET /me'];
    const { d, calls } = await starte('klausuren', SL, fx, { warteMs: 60, me });

    assert.ok(!calls.includes('GET /me'), 'keine /me-Anfrage beim Seitenaufbau');
    assert.ok(calls.includes('GET /klausuren'));
    assert.match(d.querySelector('.filter-leiste').textContent, /Q2/, 'Stufen aus den eingebetteten Daten');

    // Ändernde Anfrage (hier: Klausur löschen) verwirft den Zwischenstand → nächste Übersicht holt /me neu
    d.querySelector('.btn-klausur-loeschen').click();
    await warten();
    calls.length = 0;
    d.querySelector('#kl-alle-stufen').click();
    await warten();
    assert.ok(calls.includes('GET /me'));
});
