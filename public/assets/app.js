'use strict';

// ---------------------------------------------------------------------------
// API-Helfer
// ---------------------------------------------------------------------------

const rollen = window.KLAUSURPLAN_ROLLEN ?? [];

// Daten von GET /me (Name, Rollen, eigene Stufen): beim Seitenaufruf von layout.php eingebettet,
// damit die Übersichten keine zusätzliche Anfrage brauchen. Jede ändernde Anfrage (nicht GET)
// verwirft den Zwischenstand – z.B. „Meine Stufen“ oder GOMSTH-Import ändern die Stufen.
let meCache = window.KLAUSURPLAN_ME ?? null;

async function holeMe() {
    if (!meCache) meCache = await apiFetch('/me');
    return meCache;
}

async function apiFetch(path, options = {}) {
    if ((options.method ?? 'GET') !== 'GET') meCache = null;
    const isDateiUpload = options.body instanceof FormData;
    const headers = isDateiUpload ? {} : { 'Content-Type': 'application/json', ...(options.headers ?? {}) };

    const res = await fetch('/api' + path, { headers, ...options });
    if (!res.ok) {
        const err = await res.json().catch(() => ({ fehler: res.statusText }));
        throw new Error(err.fehler ?? `HTTP ${res.status}`);
    }
    return res.json();
}

function hatRolle(...gesucht) {
    return gesucht.some(r => rollen.includes(r));
}

/** Macht ein Overlay-Element durch Backdrop-Klick und Escape schließbar. */
function schliessbar(overlay) {
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    const onEsc = e => {
        if (e.key === 'Escape' && overlay.isConnected) {
            overlay.remove();
            document.removeEventListener('keydown', onEsc);
        }
    };
    document.addEventListener('keydown', onEsc);
}

// ---------------------------------------------------------------------------
// Navigation & Routing (Hash-basiert)
// ---------------------------------------------------------------------------

const VIEWS = {
    start:               viewStart,
    import:              viewImport,
    zuordnungen:         viewZuordnungen,
    halbjahre:           viewHalbjahre,
    klausuren:           viewKlausuren,
    nachschreibtermine:  viewNachschreibtermine,
    admin:               viewAdmin,
    schueler:            viewSchueler,
};

window.addEventListener('hashchange', render);

/**
 * Hinweisbalken für Admins: ausstehende Datenbank-Migrationen (nach einem Update der Dateien) mit Button zum Einspielen.
 * Läuft einmal je Seitenaufruf.
 */
async function pruefeDatenbankUpdate() {
    if (!hatRolle('admin')) return;
    let ausstehend;
    try {
        ausstehend = (await apiFetch('/admin/migrationen')).ausstehend;
    } catch {
        return; // kein Hinweis ist besser als ein Fehler beim Seitenaufbau
    }
    if (!ausstehend.length) return;

    const balken = document.createElement('div');
    balken.className = 'db-update-balken';
    balken.innerHTML = `
        <span><strong>Datenbank-Update nötig:</strong> ${ausstehend.map(escHtml).join(', ')}</span>
        <button type="button" class="btn btn-klein" id="db-update-btn">Jetzt aktualisieren</button>
        <span id="db-update-meldung"></span>`;
    document.getElementById('app').before(balken);

    balken.querySelector('#db-update-btn').addEventListener('click', async e => {
        const btn = e.currentTarget;
        const meldung = balken.querySelector('#db-update-meldung');
        btn.disabled = true;
        meldung.textContent = '';
        try {
            await apiFetch('/admin/migrationen', { method: 'POST' });
            balken.remove();
            render();
        } catch (err) {
            meldung.textContent = err.message;
            meldung.className = 'fehler';
            btn.disabled = false;
        }
    });
}

function render() {
    const app = document.getElementById('app');

    // Reine Schüler*innen sehen immer direkt die Klausurliste
    if (hatRolle('schueler') && !hatRolle('admin', 'stufenleitung', 'lehrkraft')) {
        app.innerHTML = '<p class="lade-text">Wird geladen…</p>';
        viewSchueler(app).catch(err => {
            app.innerHTML = `<p class="fehler">Fehler: ${err.message}</p>`;
        });
        return;
    }

    const hash = location.hash.replace('#', '') || 'start';
    const view = VIEWS[hash] ?? viewStart;

    renderNav();
    app.innerHTML = '<p class="lade-text">Wird geladen…</p>';
    view(app).catch(err => {
        app.innerHTML = `<p class="fehler">Fehler: ${err.message}</p>`;
    });
}

function renderNav() {
    const nav = document.getElementById('nav');
    if (!nav) return;

    const links = [
        { hash: 'start', label: 'Übersicht' },
    ];

    if (hatRolle('schueler') && !hatRolle('admin', 'stufenleitung', 'lehrkraft')) {
        links.push({ hash: 'schueler', label: 'Meine Klausuren' });
    }

    if (hatRolle('admin', 'stufenleitung', 'lehrkraft')) {
        links.push({ hash: 'klausuren', label: 'Klausuren' });
        links.push({ hash: 'nachschreibtermine', label: 'Nachschreibtermine' });
    }

    if (hatRolle('admin', 'stufenleitung')) {
        links.push(
            { hash: 'import',      label: 'Import' },
            { hash: 'zuordnungen', label: 'Zuordnungen' },
            { hash: 'halbjahre',   label: 'Halbjahre & Kurse' },
        );
    }

    if (hatRolle('admin')) {
        links.push({ hash: 'admin', label: 'Administration' });
    }

    const aktiv = location.hash.replace('#', '') || 'start';
    nav.innerHTML = links.map(l =>
        `<a href="#${l.hash}" class="${l.hash === aktiv ? 'aktiv' : ''}">${l.label}</a>`
    ).join('');
}

// ---------------------------------------------------------------------------
// View: Start
// ---------------------------------------------------------------------------

async function viewStart(el) {
    const me = await holeMe();
    el.innerHTML = `
        <div class="karte">
            <h2>Willkommen, ${me.vorname} ${me.nachname}</h2>
            <p>Rollen: <strong>${me.rollen.length ? me.rollen.join(', ') : '–'}</strong></p>
        </div>
        ${hatRolle('stufenleitung') ? '<div class="karte" id="meine-stufen-karte"></div>' : ''}
        <div class="kacheln">
            ${hatRolle('schueler') && !hatRolle('admin', 'stufenleitung', 'lehrkraft') ? `
            <a href="#schueler" class="kachel">
                <span class="kachel-icon">📅</span>
                <span>Meine Klausuren</span>
            </a>` : ''}
            ${hatRolle('admin', 'stufenleitung', 'lehrkraft') ? `
            <a href="#klausuren" class="kachel">
                <span class="kachel-icon">📝</span>
                <span>Klausuren</span>
            </a>
            <a href="#nachschreibtermine" class="kachel">
                <span class="kachel-icon">🔄</span>
                <span>Nachschreibtermine</span>
            </a>` : ''}
            ${hatRolle('admin', 'stufenleitung') ? `
            <a href="#import" class="kachel">
                <span class="kachel-icon">📥</span>
                <span>Import</span>
            </a>
            <a href="#zuordnungen" class="kachel">
                <span class="kachel-icon">🔗</span>
                <span>Zuordnungen</span>
            </a>
            <a href="#halbjahre" class="kachel">
                <span class="kachel-icon">📋</span>
                <span>Halbjahre & Kurse</span>
            </a>` : ''}
            ${hatRolle('admin') ? `
            <a href="#admin" class="kachel">
                <span class="kachel-icon">⚙️</span>
                <span>Administration</span>
            </a>` : ''}
        </div>
    `;

    const stufenKarte = el.querySelector('#meine-stufen-karte');
    if (stufenKarte) {
        renderMeineStufenKarte(stufenKarte, me.stufen ?? [], () => viewStart(el));
    }
}

// ---------------------------------------------------------------------------
// Meine Stufen (Self-Service der Stufenleitung)
// ---------------------------------------------------------------------------

function sortiereStufen(stufen) {
    return [...stufen].sort((a, b) =>
        b.schuljahr.localeCompare(a.schuljahr) || a.name.localeCompare(b.name, 'de'));
}

function renderMeineStufenKarte(karte, stufen, nachAenderung) {
    const chips = sortiereStufen(stufen).map(s =>
        `<span class="stufe-chip">${escHtml(s.name)} <small>${escHtml(s.schuljahr)}</small></span>`
    ).join(' ');

    karte.innerHTML = `
        <h3 class="karte-titel">Meine Stufen (Stufenleitung)</h3>
        ${stufen.length
            ? `<p>${chips}</p>`
            : '<p class="hinweis">Du bist derzeit für keine Stufe zuständig.</p>'}
        <p class="hinweis">
            Die Zuständigkeit bestimmt, welche Klausuren standardmäßig in deiner Liste erscheinen.
            Du verwaltest sie selbst.
        </p>
        <button class="btn btn-sekundaer" type="button">Stufen verwalten</button>`;
    karte.querySelector('button').addEventListener('click', () => zeigeMeineStufenDialog(nachAenderung));
}

/** Dialog zum Übernehmen/Abgeben der Zuständigkeit für Stufen. Änderungen wirken sofort. */
async function zeigeMeineStufenDialog(nachAenderung) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog" style="max-width:520px">
            <h3>Meine Stufen</h3>
            <p class="hinweis">
                Setze einen Haken, um für eine Stufe zuständig zu sein. Änderungen gelten sofort.
            </p>
            <div id="ms-liste"><p class="lade-text">Wird geladen…</p></div>
            <p id="ms-fehler" class="fehler" style="display:none"></p>
            <div class="dialog-aktionen">
                <button class="btn" type="button" id="ms-fertig">Fertig</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);

    let geaendert = false;
    const onEsc = e => { if (e.key === 'Escape') schliessen(); };
    function schliessen() {
        document.removeEventListener('keydown', onEsc);
        if (!overlay.isConnected) return;
        overlay.remove();
        if (geaendert) nachAenderung?.();
    }
    document.addEventListener('keydown', onEsc);
    overlay.addEventListener('click', e => { if (e.target === overlay) schliessen(); });
    overlay.querySelector('#ms-fertig').addEventListener('click', schliessen);

    const listeEl  = overlay.querySelector('#ms-liste');
    const fehlerEl = overlay.querySelector('#ms-fehler');

    let stufen;
    try {
        stufen = await apiFetch('/stufenleitung/meine-stufen');
    } catch (err) {
        listeEl.innerHTML = '';
        fehlerEl.textContent = err.message;
        fehlerEl.style.display = '';
        return;
    }

    if (stufen.length === 0) {
        listeEl.innerHTML = '<p class="hinweis">Es gibt noch keine Stufen. Importiere zuerst die Datei SchuelerLeistungsdaten.dat (Menüpunkt „Import“).</p>';
        return;
    }

    const nachJahr = {};
    for (const st of stufen) (nachJahr[st.schuljahr] ??= []).push(st);

    listeEl.innerHTML = Object.keys(nachJahr).sort().reverse().map(jahr => `
        <div class="ms-jahr">
            <div class="ms-jahr-titel">Schuljahr ${escHtml(jahr)}</div>
            ${nachJahr[jahr].map(st => `
                <label class="ms-stufe">
                    <input type="checkbox" data-stufe-id="${st.id}" ${st.ist_meine == 1 ? 'checked' : ''}>
                    ${escHtml(st.name)}
                </label>`).join('')}
        </div>`).join('');

    listeEl.addEventListener('change', async e => {
        const cb = e.target.closest('input[type="checkbox"]');
        if (!cb) return;
        const soll = cb.checked;
        cb.disabled = true;
        fehlerEl.style.display = 'none';
        try {
            await apiFetch(`/stufenleitung/meine-stufen/${cb.dataset.stufeId}`, {
                method: soll ? 'PUT' : 'DELETE',
            });
            geaendert = true;
        } catch (err) {
            cb.checked = !soll;
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
        } finally {
            cb.disabled = false;
        }
    });
}

// ---------------------------------------------------------------------------
// View: Import (SchuelerLeistungsdaten.dat aus GOMSTH)
// ---------------------------------------------------------------------------

async function viewImport(el) {
    if (!hatRolle('admin', 'stufenleitung')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = `
        <h2>Import</h2>
        <div class="karte">
            <p>
                Bitte lade die Datei SchuelerLeistungsdaten.dat hoch.
                Es werden nur klausurrelevante Kursarten importiert
                (GKS, LK1, LK2, AB3, AB4). GKM und ZK werden übersprungen.
            </p>
            <div class="formular-zeile">
                <label for="gomsth-datei" class="btn btn-sekundaer">Datei auswählen</label>
                <input type="file" id="gomsth-datei" accept=".dat,.txt,.csv" style="display:none">
                <span id="datei-name" class="datei-name-text">Keine Datei ausgewählt</span>
            </div>
            <button id="import-btn" class="btn" disabled>Importieren</button>
            <div id="import-ergebnis"></div>
        </div>
    `;

    const dateiInput = el.querySelector('#gomsth-datei');
    const dateiNameEl = el.querySelector('#datei-name');
    const importBtn = el.querySelector('#import-btn');
    const ergebnisEl = el.querySelector('#import-ergebnis');

    dateiInput.addEventListener('change', () => {
        const datei = dateiInput.files[0];
        dateiNameEl.textContent = datei ? datei.name : 'Keine Datei ausgewählt';
        importBtn.disabled = !datei;
    });

    importBtn.addEventListener('click', async () => {
        const datei = dateiInput.files[0];
        if (!datei) return;

        importBtn.disabled = true;
        importBtn.textContent = 'Wird importiert…';
        ergebnisEl.innerHTML = '';

        try {
            const formData = new FormData();
            formData.append('datei', datei);

            const res = await apiFetch('/stufenleitung/gomsth-import', {
                method: 'POST',
                body: formData,
            });

            const neueStufen = res.stufenleitung_neu ?? [];
            const stufenleitungHtml = neueStufen.length ? `
                <div class="hinweis-box hinweis-info" style="margin-top:1rem">
                    <strong>Du bist jetzt Stufenleitung für:</strong>
                    <ul class="sl-neu-liste">
                        ${neueStufen.map(st => `
                        <li>
                            <span>${escHtml(st.name)} <small>(${escHtml(st.schuljahr)})</small></span>
                            <button type="button" class="btn btn-klein btn-sekundaer btn-sl-abgeben"
                                    data-stufe-id="${st.id}">Zuständigkeit abgeben</button>
                        </li>`).join('')}
                    </ul>
                    <p class="hinweis" style="margin:0">
                        Das geschieht automatisch beim Import. Die Zuständigkeit kannst du
                        jederzeit unter „Meine Stufen“ auf der Übersichtsseite ändern.
                    </p>
                </div>` : '';

            ergebnisEl.innerHTML = `
                <div class="ergebnis-box ergebnis-ok">
                    <strong>Import erfolgreich</strong>
                    <ul>
                        <li>${res.halbjahre} Halbjahr(e) angelegt/aktualisiert</li>
                        <li>${res.kurse} Kurs(e) verarbeitet</li>
                        <li>${res.schueler} Schüler*innen importiert</li>
                        <li>${res.entfernt} Schüler*innen entfernt (nicht mehr in Datei)</li>
                    </ul>
                    <a href="#zuordnungen" class="btn btn-sekundaer">Zu den Zuordnungen →</a>
                </div>
                ${stufenleitungHtml}
            `;

            ergebnisEl.querySelectorAll('.btn-sl-abgeben').forEach(btn => {
                btn.addEventListener('click', async () => {
                    btn.disabled = true;
                    try {
                        await apiFetch(`/stufenleitung/meine-stufen/${btn.dataset.stufeId}`, { method: 'DELETE' });
                        btn.replaceWith(Object.assign(document.createElement('span'), {
                            className: 'ok-text',
                            textContent: '✓ Zuständigkeit abgegeben',
                        }));
                    } catch (err) {
                        alert('Fehler: ' + err.message);
                        btn.disabled = false;
                    }
                });
            });
        } catch (err) {
            ergebnisEl.innerHTML = `<p class="fehler">${err.message}</p>`;
        } finally {
            importBtn.disabled = false;
            importBtn.textContent = 'Importieren';
        }
    });
}

// ---------------------------------------------------------------------------
// View: Zuordnungen
// ---------------------------------------------------------------------------

// Zustand, der ein Neuladen der Ansicht überdauert (aktiver Tab, Suchfelder)
const zuordnungenZustand = { tab: 'schueler', filter: { schueler: '', lehrkraefte: '' } };
let moodleSchuelerAlle = null; // Cache für das Korrigieren einer Zuordnung

async function viewZuordnungen(el) {
    if (!hatRolle('admin', 'stufenleitung')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = '<p class="lade-text">Zuordnungen werden geladen…</p>';
    moodleSchuelerAlle = null;
    await ladeZuordnungen(el);
}

/** Lädt die Daten neu und zeichnet die Ansicht an derselben Scroll-Position neu. */
async function ladeZuordnungen(el) {
    const y = window.scrollY;
    const daten = await apiFetch('/stufenleitung/zuordnungen');
    renderZuordnungenView(el, daten);
    window.scrollTo(0, y);
}

/**
 * Prüft ob ein Moodle-Nutzer zur Stufe eines GOMSTH-Eintrags passt.
 * - Kein Moodle-Stufe → immer anzeigen (unbekannt = nicht ausschließen)
 * - "Koop" (Gäste anderer Schulen) → immer anzeigen
 * - GOMSTH-Stufe beginnt mit Zahl (z.B. "9a", "10b") → Moodle-Stufe muss mit
 *   derselben führenden Zahl beginnen (z.B. "9b", "10c" passen auch)
 * - Sonst (z.B. "Q2", "EF") → exakter Vergleich
 */
function matchesStufe(moodleStufe, gomsthStufen) {
    if (!moodleStufe || /koop/i.test(moodleStufe)) return true;
    const stufen = (gomsthStufen ?? '').split(',').map(s => s.trim()).filter(Boolean);
    if (stufen.length === 0) return true;
    for (const stufe of stufen) {
        const numPräfix = stufe.match(/^(\d+)/);
        if (numPräfix) {
            if (moodleStufe.startsWith(numPräfix[1])) return true;
        } else {
            if (moodleStufe === stufe) return true;
        }
    }
    return false;
}

/** Moodle speichert das Kürzel im Nachnamen: „Gebauer (GB)“ → „Gebauer“. */
function nachnameOhneKuerzel(nachname, kuerzel) {
    return kuerzel ? nachname.replace(/\s*\([^)]+\)$/, '') : nachname;
}

/** Klartext (kein HTML) – für <option>-Texte und escHtml()-Aufrufe durch den Aufrufer. */
function lehrkraftAnzeige(l, mitVergeben = false) {
    const nachname   = nachnameOhneKuerzel(l.nachname, l.kuerzel);
    const vorname    = l.vorname ? `, ${l.vorname}` : '';
    const kuerzel    = l.kuerzel ? ` (${l.kuerzel})` : '';
    const extern     = l.extern == 1 ? ' – extern' : '';
    const vergeben   = mitVergeben && l.vergeben == 1 ? ' – bereits zugeordnet' : '';
    const keineEmail = !l.email ? ' – keine E-Mail' : '';
    return `${nachname}${vorname}${kuerzel}${extern}${vergeben}${keineEmail}`;
}

function renderZuordnungenView(el, daten) {
    const {
        schueler_gomsth:         sGomsth,
        schueler_moodle:        sMoodle,
        schueler_zugeordnet:    sZugeordnet,
        lehrkraefte_kurse:      lKurseRaw,
        lehrkraefte_moodle:     lMoodle,
        lehrkraefte_zugeordnet: lZugeordnet,
        externe_lehrkraefte:    externe,
    } = daten;

    // Kürzels, die mit einer Ziffer enden, sind keine echten Lehrkraft-Kürzels
    const lKurse = lKurseRaw.filter(k => !/\d$/.test(k.lehrer_kuerzel));
    const lFrei  = lMoodle.filter(l => l.vergeben != 1);

    const anzUnzugeordnetS = sGomsth.length;
    const anzUnzugeordnetL = lKurse.filter(k => !lFrei.some(l => l.kuerzel === k.lehrer_kuerzel)).length;

    const aktiv = zuordnungenZustand.tab;

    el.innerHTML = `
        <h2>Zuordnungen</h2>
        <p class="hinweis">
            Zuordnungen werden dauerhaft gespeichert – auch wenn Kurse oder Halbjahre gelöscht
            und später erneut importiert werden.
        </p>

        <div class="tabs">
            <button class="tab ${aktiv === 'schueler' ? 'aktiv' : ''}" data-tab="schueler">
                Schüler*innen
                ${anzUnzugeordnetS > 0 ? `<span class="badge">${anzUnzugeordnetS}</span>` : ''}
            </button>
            <button class="tab ${aktiv === 'lehrkraefte' ? 'aktiv' : ''}" data-tab="lehrkraefte">
                Lehrkräfte
                ${anzUnzugeordnetL > 0 ? `<span class="badge">${anzUnzugeordnetL}</span>` : ''}
            </button>
        </div>

        <div id="tab-schueler" class="tab-inhalt ${aktiv === 'schueler' ? '' : 'versteckt'}">
            ${renderSchuelerZuordnung(sGomsth, sMoodle)}
            ${renderSchuelerZugeordnet(sZugeordnet)}
        </div>
        <div id="tab-lehrkraefte" class="tab-inhalt ${aktiv === 'lehrkraefte' ? '' : 'versteckt'}">
            ${renderLehrkraefte(lKurse, lFrei)}
            ${renderLehrkraefteZugeordnet(lZugeordnet)}
            ${renderExterneLehrkraefte(externe)}
        </div>
    `;

    // Tab-Wechsel
    el.querySelectorAll('.tab').forEach(btn => {
        btn.addEventListener('click', () => {
            zuordnungenZustand.tab = btn.dataset.tab;
            el.querySelectorAll('.tab').forEach(b => b.classList.remove('aktiv'));
            el.querySelectorAll('.tab-inhalt').forEach(t => t.classList.add('versteckt'));
            btn.classList.add('aktiv');
            el.querySelector(`#tab-${btn.dataset.tab}`).classList.remove('versteckt');
        });
    });

    const neuLaden = () => ladeZuordnungen(el);

    // Suchfelder der „Bereits zugeordnet“-Listen
    el.querySelectorAll('.filter-zugeordnet').forEach(input => {
        const liste = input.dataset.liste;
        const anwenden = () => {
            const q = input.value.trim().toLowerCase();
            zuordnungenZustand.filter[liste] = input.value;
            input.closest('.zugeordnet-block').querySelectorAll('tbody tr').forEach(tr => {
                tr.classList.toggle('versteckt', q !== '' && !(tr.dataset.suche ?? '').includes(q));
            });
        };
        input.value = zuordnungenZustand.filter[liste] ?? '';
        input.addEventListener('input', anwenden);
        anwenden();
    });

    // --- Schüler*innen: neu zuordnen -------------------------------------------------
    const tabS = el.querySelector('#tab-schueler');
    tabS.addEventListener('click', async ev => {
        const btn = ev.target.closest('button');
        if (!btn) return;

        if (btn.classList.contains('btn-zuordnen-s')) {
            const nameRoh    = btn.dataset.nameRoh;
            const select     = btn.closest('tr').querySelector('select');
            const benutzerId = select?.value ? parseInt(select.value) : null;
            if (!benutzerId) return;
            await speichereZuordnung(btn, { typ: 'schueler', name_roh: nameRoh, benutzer_id: benutzerId }, neuLaden);
        } else if (btn.classList.contains('btn-korrigieren-s')) {
            await starteKorrekturSchueler(btn.closest('tr'), neuLaden);
        } else if (btn.classList.contains('btn-aufheben-s')) {
            const zeile = btn.closest('tr');
            const name  = zeile.querySelector('td').textContent;
            if (!confirm(`Zuordnung für „${name}" wirklich aufheben?\n\nDie Person wird danach auch bei künftigen Importen nicht mehr automatisch zugeordnet.`)) return;
            await speichereZuordnung(btn, { typ: 'schueler', name_roh: zeile.dataset.nameRoh, benutzer_id: null }, neuLaden);
        }
    });

    // --- Lehrkräfte ---------------------------------------------------------------
    const tabL = el.querySelector('#tab-lehrkraefte');
    tabL.addEventListener('click', async ev => {
        const btn = ev.target.closest('button');
        if (!btn) return;

        if (btn.classList.contains('btn-zuordnen-l')) {
            const kuerzel    = btn.dataset.kuerzel;
            const select     = btn.closest('tr').querySelector('select');
            const benutzerId = select?.value ? parseInt(select.value) : null;
            if (!benutzerId) return;
            await speichereZuordnung(btn, { typ: 'lehrkraft', lehrer_kuerzel: kuerzel, benutzer_id: benutzerId }, neuLaden);
        } else if (btn.classList.contains('btn-korrigieren-l')) {
            starteKorrekturLehrkraft(btn.closest('tr'), lMoodle, neuLaden);
        } else if (btn.classList.contains('btn-aufheben-l')) {
            const zeile = btn.closest('tr');
            if (!confirm(`Zuordnung für Kürzel „${zeile.dataset.kuerzel}" wirklich aufheben?\n\nDie Kurse haben danach keine Lehrkraft mehr, und das Kürzel wird bei künftigen Importen nicht mehr automatisch zugeordnet.`)) return;
            await speichereZuordnung(btn, { typ: 'lehrkraft', lehrer_kuerzel: zeile.dataset.kuerzel, benutzer_id: null }, neuLaden);
        } else if (btn.classList.contains('btn-extern-anlegen')) {
            zeigeExterneLehrkraftDialog(null, btn.dataset.kuerzel, neuLaden);
        } else if (btn.id === 'btn-extern-neu') {
            zeigeExterneLehrkraftDialog(null, '', neuLaden);
        } else if (btn.classList.contains('btn-extern-bearbeiten')) {
            zeigeExterneLehrkraftDialog(externe.find(x => x.id == btn.dataset.id), '', neuLaden);
        } else if (btn.classList.contains('btn-extern-loeschen')) {
            const ext = externe.find(x => x.id == btn.dataset.id);
            const kurse = parseInt(ext?.anzahl_kurse) || 0;
            const extName = [ext.vorname, ext.nachname].filter(Boolean).join(' ');
            if (!confirm(`Externe Lehrkraft „${extName}" wirklich löschen?` +
                (kurse > 0 ? `\n\n${kurse} Kurs(e) haben danach keine Lehrkraft mehr.` : ''))) return;
            btn.disabled = true;
            try {
                await apiFetch(`/stufenleitung/externe-lehrkraefte/${ext.id}`, { method: 'DELETE' });
                await neuLaden();
            } catch (err) {
                alert('Fehler: ' + err.message);
                btn.disabled = false;
            }
        }
    });
}

/** Speichert eine Zuordnung und lädt die Ansicht neu. */
async function speichereZuordnung(btn, body, nachSpeichern) {
    btn.disabled = true;
    try {
        await apiFetch('/stufenleitung/zuordnungen', { method: 'POST', body: JSON.stringify(body) });
        await nachSpeichern();
    } catch (err) {
        alert('Fehler: ' + err.message);
        btn.disabled = false;
    }
}

/** Ersetzt in einer „zugeordnet“-Zeile das Konto durch ein Auswahlfeld (Korrektur). */
async function starteKorrekturSchueler(zeile, neuLaden) {
    const zelleKonto  = zeile.querySelector('.zelle-konto');
    const zelleAktion = zeile.querySelector('.zelle-aktion');
    const aktuelleId  = parseInt(zelleKonto.dataset.benutzerId);

    // Ursprungszustand merken (für „Abbrechen“), bevor die Buttons deaktiviert werden
    const alteKonto  = zelleKonto.innerHTML;
    const alteAktion = zelleAktion.innerHTML;
    zelleAktion.querySelectorAll('button').forEach(b => { b.disabled = true; });

    try {
        moodleSchuelerAlle ??= await apiFetch('/stufenleitung/moodle-schueler');
    } catch (err) {
        alert('Fehler: ' + err.message);
        zelleAktion.querySelectorAll('button').forEach(b => { b.disabled = false; });
        return;
    }

    const stufen = zeile.dataset.stufen;
    const optionen = alleStufen => moodleSchuelerAlle
        .filter(m => alleStufen || m.id === aktuelleId || matchesStufe(m.stufe, stufen))
        .map(m => {
            const stufe    = m.stufe ? ` (${m.stufe})` : '';
            const vergeben = m.vergeben == 1 && m.id !== aktuelleId ? ' – bereits zugeordnet' : '';
            return `<option value="${m.id}"${m.id === aktuelleId ? ' selected' : ''}>${escHtml(`${m.nachname}, ${m.vorname}${stufe}${vergeben}`)}</option>`;
        }).join('');

    zelleKonto.innerHTML = `
        <select class="select-zuordnung">${optionen(false)}</select>
        <label class="checkbox-klein"><input type="checkbox" class="cb-alle-stufen"> Alle Stufen anzeigen</label>`;
    zelleAktion.innerHTML = `
        <button class="btn btn-klein btn-korrektur-speichern" type="button">Speichern</button>
        <button class="btn btn-klein btn-sekundaer btn-korrektur-abbrechen" type="button">Abbrechen</button>`;

    const select = zelleKonto.querySelector('select');
    zelleKonto.querySelector('.cb-alle-stufen').addEventListener('change', e => {
        const gewaehlt = select.value;
        select.innerHTML = optionen(e.target.checked);
        select.value = gewaehlt;
    });

    zelleAktion.querySelector('.btn-korrektur-abbrechen').addEventListener('click', ev => {
        ev.stopPropagation();
        zelleKonto.innerHTML  = alteKonto;
        zelleAktion.innerHTML = alteAktion;
    });
    zelleAktion.querySelector('.btn-korrektur-speichern').addEventListener('click', async ev => {
        ev.stopPropagation();
        const neueId = parseInt(select.value);
        if (!neueId || neueId === aktuelleId) {
            zelleAktion.querySelector('.btn-korrektur-abbrechen').click();
            return;
        }
        await speichereZuordnung(ev.currentTarget,
            { typ: 'schueler', name_roh: zeile.dataset.nameRoh, benutzer_id: neueId }, neuLaden);
    });
}

/** Wie starteKorrekturSchueler, für Lehrkräfte (kleine Liste, alle direkt auswählbar). */
function starteKorrekturLehrkraft(zeile, lehrkraefte, neuLaden) {
    const zelleKonto  = zeile.querySelector('.zelle-konto');
    const zelleAktion = zeile.querySelector('.zelle-aktion');
    const aktuelleId  = parseInt(zelleKonto.dataset.benutzerId);

    const optionen = lehrkraefte.map(l =>
        `<option value="${l.id}"${l.id === aktuelleId ? ' selected' : ''}>${escHtml(lehrkraftAnzeige(l, l.id !== aktuelleId))}</option>`
    ).join('');

    const alteKonto  = zelleKonto.innerHTML;
    const alteAktion = zelleAktion.innerHTML;

    zelleKonto.innerHTML = `<select class="select-zuordnung">${optionen}</select>`;
    zelleAktion.innerHTML = `
        <button class="btn btn-klein btn-korrektur-speichern" type="button">Speichern</button>
        <button class="btn btn-klein btn-sekundaer btn-korrektur-abbrechen" type="button">Abbrechen</button>`;

    const select = zelleKonto.querySelector('select');
    zelleAktion.querySelector('.btn-korrektur-abbrechen').addEventListener('click', ev => {
        ev.stopPropagation();
        zelleKonto.innerHTML  = alteKonto;
        zelleAktion.innerHTML = alteAktion;
    });
    zelleAktion.querySelector('.btn-korrektur-speichern').addEventListener('click', async ev => {
        ev.stopPropagation();
        const neueId = parseInt(select.value);
        if (!neueId || neueId === aktuelleId) {
            zelleAktion.querySelector('.btn-korrektur-abbrechen').click();
            return;
        }
        await speichereZuordnung(ev.currentTarget,
            { typ: 'lehrkraft', lehrer_kuerzel: zeile.dataset.kuerzel, benutzer_id: neueId }, neuLaden);
    });
}

function renderSchuelerZuordnung(sGomsth, sMoodle) {
    if (sGomsth.length === 0) {
        return '<div class="karte"><p class="ok-text">✓ Alle Schüler*innen sind zugeordnet.</p></div>';
    }

    const zeilen = sGomsth.map(ks => {
        const nameAnzeige = parseZeigeNameRoh(ks.name_roh);
        const nameRohAttr = escHtml(ks.name_roh);

        // Nur Moodle-Konten mit passender Stufe anzeigen
        const passende = sMoodle.filter(m => matchesStufe(m.stufe, ks.stufen));
        const moodleOptionen = passende.map(m =>
            `<option value="${m.id}">${escHtml(m.nachname)}, ${escHtml(m.vorname)}${m.stufe ? ` (${escHtml(m.stufe)})` : ''}</option>`
        ).join('');

        return `
        <tr>
            <td>${nameAnzeige}</td>
            <td>${escHtml(ks.stufen)}</td>
            <td>${ks.anzahl_kurse}</td>
            <td>
                <select data-name-roh="${nameRohAttr}" class="select-zuordnung">
                    <option value="">– Moodle-Konto wählen –</option>
                    ${moodleOptionen}
                </select>
            </td>
            <td>
                <button class="btn btn-klein btn-zuordnen-s" data-name-roh="${nameRohAttr}">Zuordnen</button>
            </td>
        </tr>`;
    }).join('');

    return `
        <div class="tabelle-wrapper">
            <p class="tabelle-hinweis">
                ${sGomsth.length} Schüler*innen aus dem Import ohne Moodle-Konto-Zuordnung.
                Wähle das passende Moodle-Konto aus – die Zuordnung gilt für alle Kurse der Person.
            </p>
            <table class="zuordnungs-tabelle">
                <thead>
                    <tr>
                        <th>Name im Import</th>
                        <th>Stufe(n)</th>
                        <th>Kurse</th>
                        <th>Moodle-Konto</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>
    `;
}

function renderSchuelerZugeordnet(liste) {
    if (liste.length === 0) return '';

    const zeilen = liste.map(z => {
        const konto = `${z.nachname}, ${z.vorname}`;
        const suche = `${z.name_roh.replace('|', ' ')} ${konto}`.toLowerCase();
        return `
        <tr data-name-roh="${escHtml(z.name_roh)}" data-stufen="${escHtml(z.stufen ?? '')}" data-suche="${escHtml(suche)}">
            <td>${parseZeigeNameRoh(z.name_roh)}</td>
            <td>${escHtml(z.stufen ?? '')}</td>
            <td>${z.anzahl_kurse}</td>
            <td class="zelle-konto" data-benutzer-id="${z.schueler_id}">
                ${escHtml(konto)}${z.moodle_stufe ? ` <small>(${escHtml(z.moodle_stufe)})</small>` : ''}
            </td>
            <td>${z.manuell == 1 ? 'manuell' : 'automatisch'}</td>
            <td class="zelle-aktion">
                <button class="btn btn-klein btn-sekundaer btn-korrigieren-s" type="button">Ändern</button>
                <button class="btn btn-klein btn-sekundaer btn-aufheben-s" type="button">Aufheben</button>
            </td>
        </tr>`;
    }).join('');

    return `
        <div class="tabelle-wrapper zugeordnet-block" style="margin-top:2rem">
            <h3>Bereits zugeordnet (${liste.length})</h3>
            <p class="tabelle-hinweis">
                Hier kannst du fehlerhafte Zuordnungen – auch automatisch erkannte – korrigieren.
                „Aufheben“ verhindert außerdem, dass die Person bei künftigen Importen wieder automatisch zugeordnet wird.
            </p>
            <input type="search" class="filter-zugeordnet" data-liste="schueler"
                   placeholder="Nach Name filtern…" aria-label="Zugeordnete Schüler*innen filtern">
            <table class="zuordnungs-tabelle">
                <thead>
                    <tr>
                        <th>Name im Import</th>
                        <th>Stufe(n)</th>
                        <th>Kurse</th>
                        <th>Moodle-Konto</th>
                        <th>Art</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>
    `;
}

function renderLehrkraefte(lKurse, lFrei) {
    if (lKurse.length === 0) {
        return '<div class="karte"><p class="ok-text">✓ Alle Lehrkräfte sind zugeordnet.</p></div>';
    }

    const moodleOptionen = lFrei.map(l =>
        `<option value="${l.id}">${escHtml(lehrkraftAnzeige(l))}</option>`
    ).join('');

    const zeilen = lKurse.map(k => {
        const kuerzelAttr = escHtml(k.lehrer_kuerzel);
        return `
        <tr>
            <td>${kuerzelAttr}</td>
            <td>${k.anzahl_kurse}</td>
            <td>
                <select data-kuerzel="${kuerzelAttr}" class="select-zuordnung">
                    <option value="">– Lehrkraft wählen –</option>
                    ${moodleOptionen}
                </select>
            </td>
            <td>
                <button class="btn btn-klein btn-zuordnen-l" data-kuerzel="${kuerzelAttr}">Zuordnen</button>
                <button class="btn btn-klein btn-sekundaer btn-extern-anlegen" data-kuerzel="${kuerzelAttr}"
                        title="Für Lehrkräfte ohne Moodle-Konto">Extern anlegen…</button>
            </td>
        </tr>`;
    }).join('');

    return `
        <div class="tabelle-wrapper">
            <p class="tabelle-hinweis">
                ${lKurse.length} Kürzel ohne Lehrkraft-Zuordnung.
                Die Zuordnung gilt für alle Kurse mit dem jeweiligen Kürzel.
                Lehrkräfte ohne Moodle-Konto legst du mit „Extern anlegen…“ an.
            </p>
            <table class="zuordnungs-tabelle">
                <thead>
                    <tr>
                        <th>Kürzel</th>
                        <th>Kurse</th>
                        <th>Lehrkraft</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>
    `;
}

function renderLehrkraefteZugeordnet(liste) {
    if (liste.length === 0) return '';

    const zeilen = liste.map(z => {
        const anzeige = lehrkraftAnzeige(z);
        return `
        <tr data-kuerzel="${escHtml(z.lehrer_kuerzel)}" data-suche="${escHtml(`${z.lehrer_kuerzel} ${anzeige}`.toLowerCase())}">
            <td>${escHtml(z.lehrer_kuerzel)}</td>
            <td>${z.anzahl_kurse}</td>
            <td class="zelle-konto" data-benutzer-id="${z.lehrer_id}">${escHtml(anzeige)}</td>
            <td>${z.manuell == 1 ? 'manuell' : 'automatisch'}</td>
            <td class="zelle-aktion">
                <button class="btn btn-klein btn-sekundaer btn-korrigieren-l" type="button">Ändern</button>
                <button class="btn btn-klein btn-sekundaer btn-aufheben-l" type="button">Aufheben</button>
            </td>
        </tr>`;
    }).join('');

    return `
        <div class="tabelle-wrapper zugeordnet-block" style="margin-top:2rem">
            <h3>Bereits zugeordnet (${liste.length})</h3>
            <input type="search" class="filter-zugeordnet" data-liste="lehrkraefte"
                   placeholder="Nach Kürzel oder Name filtern…" aria-label="Zugeordnete Lehrkräfte filtern">
            <table class="zuordnungs-tabelle">
                <thead>
                    <tr>
                        <th>Kürzel</th>
                        <th>Kurse</th>
                        <th>Lehrkraft</th>
                        <th>Art</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>
    `;
}

function renderExterneLehrkraefte(externe) {
    const zeilen = externe.map(x => `
        <tr>
            <td>${nameKommaFormat(x.nachname, x.vorname)}</td>
            <td>${escHtml(x.kuerzel ?? '')}</td>
            <td>${x.email ? escHtml(x.email) : '<span class="fehlend">–</span>'}${emailFehltHinweis(x.email)}</td>
            <td>${x.anzahl_kurse}</td>
            <td>
                <button class="btn-icon btn-extern-bearbeiten" data-id="${x.id}" title="Bearbeiten" type="button">✏️</button>
                <button class="btn-icon btn-icon-gefahr btn-extern-loeschen" data-id="${x.id}" title="Löschen" type="button">🗑️</button>
            </td>
        </tr>`).join('');

    return `
        <div class="tabelle-wrapper" style="margin-top:2rem">
            <h3>Externe Lehrkräfte</h3>
            <p class="tabelle-hinweis">
                Lehrkräfte ohne Moodle-Konto, z.B. weil die Klausur an einer anderen Schule geschrieben wird.
                Sie können sich nicht anmelden, erhalten aber die Anwesenheits-E-Mails und tragen
                die Anwesenheit über die Links darin ein.
            </p>
            ${externe.length ? `
            <table class="zuordnungs-tabelle">
                <thead><tr><th>Name</th><th>Kürzel</th><th>E-Mail</th><th>Kurse</th><th></th></tr></thead>
                <tbody>${zeilen}</tbody>
            </table>` : '<p class="hinweis">Noch keine externen Lehrkräfte angelegt.</p>'}
            <div style="margin-top:.75rem">
                <button class="btn" id="btn-extern-neu" type="button">+ Externe Lehrkraft anlegen</button>
            </div>
        </div>
    `;
}

/**
 * Dialog zum Anlegen (vorhandene = null) bzw. Bearbeiten einer externen Lehrkraft.
 * Das Kürzel lässt sich nur beim Anlegen festlegen (Kurse werden darüber zugeordnet).
 */
function zeigeExterneLehrkraftDialog(vorhandene, kuerzelVorbelegung, nachSpeichern) {
    const bearbeiten = vorhandene !== null;
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog">
            <h3>${bearbeiten ? 'Externe Lehrkraft bearbeiten' : 'Externe Lehrkraft anlegen'}</h3>
            <p class="hinweis">
                Für Lehrkräfte ohne Moodle-Konto. Ohne E-Mail-Adresse werden keine Anwesenheits-Mails
                verschickt, der Name erscheint aber wie gewohnt in den Listen.
            </p>
            <div class="formular-gruppe">
                <label for="ext-vorname">Vorname</label>
                <input type="text" id="ext-vorname" maxlength="100" value="${escHtml(vorhandene?.vorname ?? '')}">
            </div>
            <div class="formular-gruppe">
                <label for="ext-nachname">Nachname *</label>
                <input type="text" id="ext-nachname" maxlength="100" value="${escHtml(vorhandene?.nachname ?? '')}">
            </div>
            <div class="formular-gruppe">
                <label for="ext-kuerzel">Kürzel * <span style="font-weight:normal;font-size:.85em">(wie in den Leistungsdaten, z.B. „SZ“)</span></label>
                <input type="text" id="ext-kuerzel" maxlength="20"
                       value="${escHtml(vorhandene?.kuerzel ?? kuerzelVorbelegung ?? '')}"
                       ${bearbeiten ? 'disabled' : ''}>
            </div>
            <div class="formular-gruppe">
                <label for="ext-email">E-Mail-Adresse</label>
                <input type="email" id="ext-email" maxlength="255" value="${escHtml(vorhandene?.email ?? '')}">
            </div>
            <div class="dialog-aktionen">
                <button class="btn" type="button" id="ext-speichern">${bearbeiten ? 'Speichern' : 'Anlegen'}</button>
                <button class="btn btn-sekundaer" type="button" id="ext-abbrechen">Abbrechen</button>
            </div>
            <p id="ext-fehler" class="fehler" style="display:none"></p>
        </div>`;
    document.body.appendChild(overlay);
    schliessbar(overlay);
    overlay.querySelector('#ext-abbrechen').addEventListener('click', () => overlay.remove());
    overlay.querySelector('#ext-vorname').focus();

    overlay.querySelector('#ext-speichern').addEventListener('click', async () => {
        const btn      = overlay.querySelector('#ext-speichern');
        const fehlerEl = overlay.querySelector('#ext-fehler');
        const body = {
            vorname:  overlay.querySelector('#ext-vorname').value.trim(),
            nachname: overlay.querySelector('#ext-nachname').value.trim(),
            kuerzel:  overlay.querySelector('#ext-kuerzel').value.trim(),
            email:    overlay.querySelector('#ext-email').value.trim(),
        };

        btn.disabled = true;
        fehlerEl.style.display = 'none';
        try {
            await apiFetch(
                bearbeiten ? `/stufenleitung/externe-lehrkraefte/${vorhandene.id}` : '/stufenleitung/externe-lehrkraefte',
                { method: bearbeiten ? 'PUT' : 'POST', body: JSON.stringify(body) },
            );
            overlay.remove();
            await nachSpeichern();
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

// ---------------------------------------------------------------------------
// View: Halbjahre & Kurse
// ---------------------------------------------------------------------------

async function viewHalbjahre(el) {
    if (!hatRolle('admin', 'stufenleitung')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = '<p class="lade-text">Halbjahre werden geladen…</p>';
    const halbjahre = await apiFetch('/stufenleitung/halbjahre');

    const anlegenBtn = hatRolle('admin', 'stufenleitung')
        ? `<button class="btn" id="btn-hj-anlegen">+ Stufen und Halbjahr anlegen</button>`
        : '';

    if (halbjahre.length === 0) {
        el.innerHTML = `
            <h2>Halbjahre & Kurse</h2>
            ${anlegenBtn ? `<div style="margin-bottom:1rem">${anlegenBtn}</div>` : ''}
            <div class="karte">
                <p>Noch keine Daten importiert. <a href="#import">Leistungsdaten importieren →</a></p>
            </div>`;
        el.querySelector('#btn-hj-anlegen')?.addEventListener('click', () => zeigeHalbjahrAnlegenDialog(el));
        return;
    }

    // Nach Schuljahr + Abschnitt gruppieren (jedes Halbjahr ist eine Sektion)
    const nachHalbjahr = {};
    for (const hj of halbjahre) {
        const key = `${hj.schuljahr}|${hj.abschnitt}`;
        if (!nachHalbjahr[key]) {
            nachHalbjahr[key] = { schuljahr: hj.schuljahr, abschnitt: hj.abschnitt, stufen: [] };
        }
        nachHalbjahr[key].stufen.push(hj);
    }

    const sortiert = Object.values(nachHalbjahr).sort((a, b) =>
        b.schuljahr.localeCompare(a.schuljahr) || b.abschnitt - a.abschnitt
    );

    const accordion = sortiert.map((gruppe, idx) => `
        <div class="accordion-item">
            <button class="accordion-kopf" type="button">
                ${escHtml(gruppe.schuljahr)}, ${gruppe.abschnitt}. Halbjahr
                <span class="accordion-anzahl">${gruppe.stufen.length} Stufe${gruppe.stufen.length !== 1 ? 'n' : ''}</span>
            </button>
            <div class="accordion-body${idx === 0 ? '' : ' versteckt'}">
                ${gruppe.stufen.map(hj => {
                const hatZugriff = hj.ist_eigene_stufe == 1;
                const hjLabel    = escHtml(hj.stufe + ', ' + hj.abschnitt + '. HJ ' + hj.schuljahr);
                const slNamen    = hj.stufenleitungen
                    ? `<div class="hj-sl-namen">${escHtml(hj.stufenleitungen)}</div>`
                    : '<div class="hj-sl-namen fehlend">Keine Stufenleitung eingetragen</div>';
                const buttons = hatZugriff ? `
                    <button class="btn btn-klein btn-kurs-laden" data-hj-id="${hj.id}">Kurse anzeigen</button>
                    <button class="btn btn-klein btn-kurs-hinzufuegen"
                            data-hj-id="${hj.id}" data-hj-label="${hjLabel}">+ Kurs</button>
                    <button class="btn-icon btn-icon-gefahr btn-hj-loeschen"
                            data-hj-id="${hj.id}" data-hj-label="${hjLabel}"
                            title="Löschen">🗑️</button>` : '';
                return `
                    <div class="hj-block" data-hj-id="${hj.id}">
                        <div class="hj-kopf">
                            <div>
                                <h4 style="margin:0">${escHtml(hj.stufe)}
                                    <span class="hj-meta">${hj.kurs_anzahl} Kurs(e)</span>
                                </h4>
                                ${slNamen}
                            </div>
                            <div style="display:flex;gap:.5rem;align-items:center">${buttons}</div>
                        </div>
                        <div id="kurse-${hj.id}" class="kurs-liste versteckt"></div>
                    </div>`;
            }).join('')}
            </div>
        </div>
    `).join('');

    el.innerHTML = `
        <h2>Halbjahre & Kurse</h2>
        ${anlegenBtn ? `<div style="margin-bottom:1rem">${anlegenBtn}</div>` : ''}
        <div class="accordion">${accordion}</div>`;

    // Accordion (erstes ist bereits aufgeklappt per Klasse)
    el.querySelectorAll('.accordion-kopf').forEach(btn => {
        btn.addEventListener('click', () => {
            const body = btn.nextElementSibling;
            const offen = !body.classList.contains('versteckt');
            body.classList.toggle('versteckt', offen);
            btn.classList.toggle('offen', !offen);
        });
        if (!btn.nextElementSibling.classList.contains('versteckt')) {
            btn.classList.add('offen');
        }
    });

    // Kurse lazy laden
    el.querySelectorAll('.btn-kurs-laden').forEach(btn => {
        btn.addEventListener('click', async () => {
            const hjId = parseInt(btn.dataset.hjId);
            const ziel = el.querySelector(`#kurse-${hjId}`);
            btn.disabled = true;
            btn.textContent = 'Wird geladen…';
            try {
                let kurseListe = await apiFetch(`/stufenleitung/halbjahre/${hjId}/kurse`);
                ziel.innerHTML = renderKursTabelle(kurseListe);
                ziel.classList.remove('versteckt');
                btn.remove();

                // Event delegation: Teilnehmende + Kurs löschen
                ziel.addEventListener('click', async ev => {
                    const tnBtn = ev.target.closest('.btn-kurs-teilnehmer');
                    if (tnBtn) {
                        zeigeKursTeilnehmerDialog(parseInt(tnBtn.dataset.kursId), tnBtn.dataset.kursName);
                        return;
                    }

                    const lkBtn = ev.target.closest('.btn-kurs-lehrkraft');
                    if (lkBtn) {
                        const kurs = kurseListe.find(x => x.id === parseInt(lkBtn.dataset.kursId));
                        if (kurs) {
                            zeigeKursLehrkraftDialog(kurs, async () => {
                                kurseListe = await apiFetch(`/stufenleitung/halbjahre/${hjId}/kurse`);
                                ziel.innerHTML = renderKursTabelle(kurseListe);
                            });
                        }
                        return;
                    }

                    const loeschBtn = ev.target.closest('.btn-kurs-loeschen');
                    if (loeschBtn) {
                        const kursId   = parseInt(loeschBtn.dataset.kursId);
                        const kursName = loeschBtn.dataset.kursName;
                        if (!confirm(`Kurs „${kursName}" wirklich löschen?\n\nDabei werden alle Klausuren und Anwesenheitsdaten dieses Kurses unwiderruflich gelöscht.`)) return;
                        loeschBtn.disabled = true;
                        try {
                            await apiFetch(`/stufenleitung/kurse/${kursId}`, { method: 'DELETE' });
                            ziel.querySelector(`tr[data-kurs-id="${kursId}"]`)?.remove();
                            const tbody = ziel.querySelector('tbody');
                            if (tbody && tbody.querySelectorAll('tr[data-kurs-id]').length === 0) {
                                const cols = hatRolle('admin', 'stufenleitung') ? 5 : 4;
                                tbody.innerHTML = `<tr><td colspan="${cols}" class="hinweis" style="padding:.5rem">Noch keine Kurse.</td></tr>`;
                            }
                        } catch (err) {
                            alert(`Fehler: ${err.message}`);
                            loeschBtn.disabled = false;
                        }
                    }
                });
            } catch (err) {
                btn.disabled = false;
                btn.textContent = 'Kurse anzeigen';
                ziel.innerHTML = `<p class="fehler">${err.message}</p>`;
                ziel.classList.remove('versteckt');
            }
        });
    });

    // Stufen und Halbjahr anlegen
    el.querySelector('#btn-hj-anlegen')?.addEventListener('click', () => {
        zeigeHalbjahrAnlegenDialog(el);
    });

    // Kurs hinzufügen (pro Stufe/Halbjahr-Block)
    el.querySelectorAll('.btn-kurs-hinzufuegen').forEach(btn => {
        btn.addEventListener('click', () => {
            zeigeKursHinzufuegenDialog(el, parseInt(btn.dataset.hjId), btn.dataset.hjLabel);
        });
    });

    // Halbjahr löschen
    el.querySelectorAll('.btn-hj-loeschen').forEach(btn => {
        btn.addEventListener('click', async () => {
            const hjId  = btn.dataset.hjId;
            const label = btn.dataset.hjLabel;
            if (!confirm(`Stufe „${label}" wirklich löschen?\n\nDabei werden alle Kurse, Klausuren und Anwesenheitsdaten unwiderruflich gelöscht.`)) return;

            btn.disabled = true;
            try {
                await apiFetch(`/stufenleitung/daten/${hjId}`, { method: 'DELETE' });
                const block = btn.closest('.hj-block');
                const accordionBody = block.closest('.accordion-body');
                block.remove();
                // Wenn Sektion leer → Accordion-Item entfernen
                if (!accordionBody.querySelector('.hj-block')) {
                    accordionBody.closest('.accordion-item').remove();
                }
            } catch (err) {
                alert(`Fehler: ${err.message}`);
                btn.disabled = false;
            }
        });
    });
}

async function zeigeHalbjahrAnlegenDialog(el) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog">
            <h3>Halbjahr anlegen</h3>
            <div class="formular-gruppe">
                <label>Stufe <span style="font-weight:normal;font-size:.85em">(kommagetrennt für mehrere)</span></label>
                <input type="text" id="dlg-hj-stufe" placeholder="z.B. EF, Q1, Q2"
                       maxlength="100" autocomplete="off">
            </div>
            <div class="formular-gruppe">
                <label>Schuljahr</label>
                <input type="text" id="dlg-hj-schuljahr" placeholder="z.B. 2024/2025" maxlength="9">
            </div>
            <div class="formular-gruppe">
                <label>Halbjahr</label>
                <select id="dlg-hj-abschnitt">
                    <option value="1">1. Halbjahr</option>
                    <option value="2">2. Halbjahr</option>
                </select>
            </div>
            <div class="dialog-aktionen">
                <button class="btn" id="dlg-hj-speichern">Anlegen</button>
                <button class="btn btn-sekundaer" id="dlg-hj-abbrechen">Abbrechen</button>
            </div>
            <p id="dlg-hj-fehler" class="fehler" style="display:none"></p>
        </div>`;
    document.body.appendChild(overlay);

    overlay.querySelector('#dlg-hj-abbrechen').addEventListener('click', () => overlay.remove());
    schliessbar(overlay);

    // Vorschlag laden und Felder vorausfüllen
    try {
        const vorschlag = await apiFetch('/stufenleitung/halbjahr-vorschlag');
        overlay.querySelector('#dlg-hj-schuljahr').value = vorschlag.schuljahr ?? '';
        overlay.querySelector('#dlg-hj-abschnitt').value = String(vorschlag.abschnitt ?? 1);
        if (vorschlag.fehlende_stufen && vorschlag.fehlende_stufen.length > 0) {
            overlay.querySelector('#dlg-hj-stufe').value = vorschlag.fehlende_stufen.join(', ');
        }
    } catch {
        // Vorschlag optional – kein Fehler anzeigen
    }
    overlay.querySelector('#dlg-hj-stufe').focus();

    overlay.querySelector('#dlg-hj-speichern').addEventListener('click', async () => {
        const btn       = overlay.querySelector('#dlg-hj-speichern');
        const fehlerEl  = overlay.querySelector('#dlg-hj-fehler');
        const stufe     = overlay.querySelector('#dlg-hj-stufe').value.trim();
        const schuljahr = overlay.querySelector('#dlg-hj-schuljahr').value.trim();
        const abschnitt = parseInt(overlay.querySelector('#dlg-hj-abschnitt').value);

        if (!stufe) {
            fehlerEl.textContent = 'Bitte eine Stufe eingeben.';
            fehlerEl.style.display = '';
            return;
        }
        if (!schuljahr) {
            fehlerEl.textContent = 'Bitte ein Schuljahr eingeben.';
            fehlerEl.style.display = '';
            return;
        }

        btn.disabled = true;
        fehlerEl.style.display = 'none';
        try {
            const res = await apiFetch('/stufenleitung/halbjahre', {
                method: 'POST',
                body: JSON.stringify({ stufe_name: stufe, schuljahr, abschnitt }),
            });

            // Bei Mehrfach-Anlage: Fehler anzeigen, aber trotzdem neu laden
            if (res.fehler && res.fehler.length > 0) {
                const fehlermeldungen = res.fehler.map(f => `${f.stufe}: ${f.meldung}`).join('\n');
                const erstelltAnzahl = res.erstellt?.length ?? 0;
                const meldung = erstelltAnzahl > 0
                    ? `${erstelltAnzahl} Halbjahr(e) angelegt.\n\nFehler:\n${fehlermeldungen}`
                    : `Fehler:\n${fehlermeldungen}`;
                alert(meldung);
            }

            if (!res.fehler || res.erstellt?.length > 0) {
                overlay.remove();
                viewHalbjahre(el);
            } else {
                btn.disabled = false;
            }
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

async function zeigeKursHinzufuegenDialog(viewEl, hjId, hjLabel) {
    let lehrkraefte = [];
    try {
        lehrkraefte = await apiFetch('/stufenleitung/lehrkraefte');
    } catch {}

    const lkOptionen = `<option value="">– keine –</option>` + lehrkraefte.map(lk => {
        const nachname = lk.nachname.replace(/\s*\([^)]+\)$/, '');
        const kuerzel  = lk.kuerzel ? ` (${escHtml(lk.kuerzel)})` : '';
        const extern   = lk.extern == 1 ? ' – extern' : '';
        return `<option value="${lk.id}">${nameKommaFormat(nachname, lk.vorname)}${kuerzel}${extern}</option>`;
    }).join('');

    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog">
            <h3>Kurs hinzufügen</h3>
            ${hjLabel ? `<p class="dialog-kursname">${escHtml(hjLabel)}</p>` : ''}
            <div class="formular-gruppe">
                <label>Kursbezeichnung</label>
                <input type="text" id="dlg-kurs-bezeichnung" placeholder="z.B. SP_Q2_GK1_SZ" maxlength="50">
            </div>
            <div class="formular-gruppe">
                <label>Kursart</label>
                <select id="dlg-kursart">
                    <option value="GK">GK</option>
                    <option value="LK">LK</option>
                </select>
            </div>
            <div class="formular-gruppe">
                <label>Lehrkraft</label>
                <select id="dlg-lk-id">${lkOptionen}</select>
            </div>
            <div class="dialog-aktionen">
                <button class="btn" id="dlg-kurs-speichern">Hinzufügen</button>
                <button class="btn btn-sekundaer" id="dlg-kurs-abbrechen">Abbrechen</button>
            </div>
            <p id="dlg-kurs-fehler" class="fehler" style="display:none"></p>
        </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#dlg-kurs-bezeichnung').focus();

    overlay.querySelector('#dlg-kurs-abbrechen').addEventListener('click', () => overlay.remove());
    schliessbar(overlay);

    overlay.querySelector('#dlg-kurs-speichern').addEventListener('click', async () => {
        const btn         = overlay.querySelector('#dlg-kurs-speichern');
        const fehlerEl    = overlay.querySelector('#dlg-kurs-fehler');
        const bezeichnung = overlay.querySelector('#dlg-kurs-bezeichnung').value.trim();
        const kursart     = overlay.querySelector('#dlg-kursart').value;
        const lehrerId    = parseInt(overlay.querySelector('#dlg-lk-id').value) || null;

        if (!bezeichnung) {
            fehlerEl.textContent = 'Bitte eine Kursbezeichnung eingeben.';
            fehlerEl.style.display = '';
            return;
        }

        btn.disabled = true;
        fehlerEl.style.display = 'none';
        try {
            const neuerKurs = await apiFetch(`/stufenleitung/halbjahre/${hjId}/kurse`, {
                method: 'POST',
                body: JSON.stringify({ bezeichnung, kursart, lehrer_id: lehrerId }),
            });

            // Kurs in sichtbare Kursliste einfügen, falls bereits geladen
            const ziel = viewEl.querySelector(`#kurse-${hjId}`);
            if (ziel && !ziel.classList.contains('versteckt')) {
                const tbody = ziel.querySelector('tbody');
                if (tbody) {
                    tbody.querySelector('tr td[colspan]')?.closest('tr')?.remove();
                    tbody.insertAdjacentHTML('beforeend', renderKursZeile(neuerKurs));
                }
            }

            // Kurs-Anzahl im Stufen-Kopf aktualisieren
            const hjBlock = viewEl.querySelector(`.hj-block[data-hj-id="${hjId}"]`);
            const meta = hjBlock?.querySelector('.hj-meta');
            if (meta) {
                const n = (parseInt(meta.textContent) || 0) + 1;
                meta.textContent = `${n} Kurs(e)`;
            }

            overlay.remove();
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

function renderKursZeile(k) {
    const lehrkraft = k.lehrer_id
        ? `${nameKommaFormat(k.lehrer_nachname, k.lehrer_vorname)}${k.lehrer_extern == 1 ? ' <small>(extern)</small>' : ''}`
        : k.lehrer_kuerzel
        ? `<span class="fehlend">${escHtml(k.lehrer_kuerzel)} (nicht zugeordnet)</span>`
        : '<span class="fehlend">–</span>';

    const zugeordnetProzent = k.schueler_gesamt > 0
        ? Math.round((k.schueler_zugeordnet / k.schueler_gesamt) * 100) : 0;
    const ampel = k.schueler_gesamt === 0 ? 'grau'
        : zugeordnetProzent === 100 ? 'gruen'
        : zugeordnetProzent > 0 ? 'gelb' : 'rot';

    const loeschTd = hatRolle('admin', 'stufenleitung')
        ? `<td><button class="btn-icon btn-icon-gefahr btn-kurs-loeschen"
                       data-kurs-id="${k.id}" data-kurs-name="${escHtml(k.anzeigename)}"
                       title="Kurs löschen">🗑️</button></td>`
        : '';

    const lehrkraftBtn = hatRolle('admin', 'stufenleitung')
        ? ` <button class="btn-icon btn-kurs-lehrkraft" data-kurs-id="${k.id}" title="Lehrkraft dieses Kurses ändern">✏️</button>`
        : '';
    const manuell = k.lehrer_manuell == 1 ? ' <small title="Für diesen Kurs manuell festgelegt">(manuell)</small>' : '';

    return `
    <tr data-kurs-id="${k.id}">
        <td>${escHtml(k.anzeigename)}</td>
        <td>${escHtml(k.kursart)}</td>
        <td>${lehrkraft}${manuell}${lehrkraftBtn}</td>
        <td><button class="link-btn btn-kurs-teilnehmer"
                    data-kurs-id="${k.id}" data-kurs-name="${escHtml(k.anzeigename)}"
                    title="Teilnehmendenliste öffnen">
            <span class="ampel ampel-${ampel}"></span>${k.schueler_zugeordnet}/${k.schueler_gesamt}
        </button></td>
        ${loeschTd}
    </tr>`;
}

function renderKursTabelle(kurse) {
    const loeschTh = hatRolle('admin', 'stufenleitung') ? '<th></th>' : '';
    const cols = hatRolle('admin', 'stufenleitung') ? 5 : 4;
    const tbody = kurse.length > 0
        ? kurse.map(renderKursZeile).join('')
        : `<tr><td colspan="${cols}" class="hinweis" style="padding:.5rem">Noch keine Kurse.</td></tr>`;

    return `
        <table class="kurs-tabelle">
            <thead>
                <tr><th>Kurs</th><th>Art</th><th>Lehrkraft</th><th>Schüler*innen</th>${loeschTh}</tr>
            </thead>
            <tbody>${tbody}</tbody>
        </table>`;
}

// ---------------------------------------------------------------------------
// Dialog: Teilnehmendenliste eines Kurses
// ---------------------------------------------------------------------------

async function zeigeKursTeilnehmerDialog(kursId, kursName) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog dialog-teilnehmer">
            <h3>Teilnehmende</h3>
            <p class="dialog-kursname">${escHtml(kursName)}</p>
            <div id="tn-inhalt"><p class="lade-text">Wird geladen…</p></div>
            ${hatRolle('admin', 'stufenleitung') ? `
            <div style="margin-top:1rem;border-top:1px solid #e5e7eb;padding-top:.75rem">
                <p style="font-size:.8rem;font-weight:600;margin:0 0 .4rem">Zusätzliche Prüflinge hinzufügen</p>
                <div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">
                    <input type="text" id="tn-zusatz-name"
                           placeholder="Name – mehrere Zeilen mit Strg+V möglich"
                           style="flex:1;min-width:180px;padding:.3rem .5rem;border:1px solid #ccc;border-radius:3px;font-size:.875rem">
                    <button class="btn btn-klein" id="tn-zusatz-btn">Hinzufügen</button>
                </div>
                <p id="tn-zusatz-info" style="font-size:.8rem;margin:.4rem 0 0;color:#555"></p>
            </div>` : ''}
            <div class="dialog-aktionen" style="margin-top:.75rem">
                <button class="btn btn-sekundaer" id="tn-schliessen">Schließen</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#tn-schliessen').addEventListener('click', () => overlay.remove());
    schliessbar(overlay);

    async function ladeTeilnehmer(stille = false) {
        const inhaltEl = overlay.querySelector('#tn-inhalt');
        if (!stille) {
            inhaltEl.innerHTML = '<p class="lade-text">Wird geladen…</p>';
        }
        try {
            const eintraege = await apiFetch(`/stufenleitung/kurse/${kursId}/schueler`);
            renderTeilnehmerListe(inhaltEl, eintraege);
        } catch (err) {
            inhaltEl.innerHTML = `<p class="fehler">${escHtml(err.message)}</p>`;
        }
    }

    function renderTeilnehmerListe(el, eintraege) {
        if (eintraege.length === 0) {
            el.innerHTML = '<p class="hinweis">Keine Prüflinge in diesem Kurs.</p>';
            return;
        }

        const zeilen = eintraege.map(e => {
            const name = e.nachname
                ? `${escHtml(e.nachname)}, ${escHtml(e.vorname ?? '')}`
                : parseZeigeNameRoh(e.name_roh);

            const kursart = e.kursart ? escHtml(e.kursart) : '<span class="fehlend">–</span>';
            const istZusatz = e.ist_zusatz == 1;
            const loeschBtn = (hatRolle('admin', 'stufenleitung') && istZusatz)
                ? `<button class="btn-icon btn-icon-gefahr btn-tn-loeschen" data-ks-id="${e.id}" title="Löschen">🗑️</button>`
                : '';

            return `<tr>
                <td>${name}</td>
                <td>${kursart}</td>
                <td>${loeschBtn}</td>
            </tr>`;
        }).join('');

        el.innerHTML = `
            <div class="tabelle-wrapper">
                <table class="data-tabelle">
                    <thead><tr><th>Name</th><th>Kursart</th><th></th></tr></thead>
                    <tbody>${zeilen}</tbody>
                </table>
            </div>`;

        if (hatRolle('admin', 'stufenleitung')) {
            el.querySelectorAll('.btn-tn-loeschen').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const ksId = parseInt(btn.dataset.ksId);
                    const name = btn.closest('tr').querySelector('td').textContent;
                    if (!confirm(`„${name}" wirklich entfernen?`)) return;
                    btn.disabled = true;
                    try {
                        await apiFetch(`/stufenleitung/kurse/${kursId}/zusatz-schueler/${ksId}`, { method: 'DELETE' });
                        await ladeTeilnehmer(true);
                    } catch (err) {
                        alert(err.message);
                        btn.disabled = false;
                    }
                });
            });
        }
    }

    if (hatRolle('admin', 'stufenleitung')) {
        const input  = overlay.querySelector('#tn-zusatz-name');
        const infoEl = overlay.querySelector('#tn-zusatz-info');

        async function addZusatz(name) {
            await apiFetch(`/stufenleitung/kurse/${kursId}/zusatz-schueler`, {
                method: 'POST',
                body: JSON.stringify({ name }),
            });
        }

        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                overlay.querySelector('#tn-zusatz-btn').click();
            }
        });

        overlay.querySelector('#tn-zusatz-btn').addEventListener('click', async () => {
            const name = input.value.trim();
            if (!name) return;
            try {
                await addZusatz(name);
                infoEl.style.color = '#27ae60';
                infoEl.textContent = `✓ „${name}" hinzugefügt.`;
                input.value = '';
                await ladeTeilnehmer(true);
            } catch (err) {
                infoEl.style.color = '#c0392b';
                infoEl.textContent = err.message;
            }
        });

        input.addEventListener('paste', async e => {
            const text = (e.clipboardData ?? window.clipboardData)?.getData('text') ?? '';
            if (!text.includes('\n')) return;
            e.preventDefault();
            const namen = text.split('\n').map(n => n.trim()).filter(n => n !== '');
            if (namen.length === 0) return;

            infoEl.style.color = '#555';
            infoEl.textContent = `Füge ${namen.length} Einträge hinzu…`;
            input.value = '';

            let hinzugefuegt = 0;
            const fehler = [];
            for (const name of namen) {
                try { await addZusatz(name); hinzugefuegt++; }
                catch (err) { fehler.push(`„${name}": ${err.message}`); }
            }

            if (fehler.length === 0) {
                infoEl.style.color = '#27ae60';
                infoEl.textContent = `✓ ${hinzugefuegt} Einträge hinzugefügt.`;
            } else {
                infoEl.style.color = '#c0392b';
                infoEl.textContent = `${hinzugefuegt} hinzugefügt, ${fehler.length} Fehler: ${fehler[0]}`;
            }
            await ladeTeilnehmer(true);
        });
    }

    await ladeTeilnehmer();
}

// ---------------------------------------------------------------------------
// View: Klausuren
// ---------------------------------------------------------------------------

async function viewKlausuren(el) {
    if (!hatRolle('admin', 'stufenleitung', 'lehrkraft')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = `
        <h2>Klausuren</h2>
        <div class="tabs">
            <button class="tab aktiv" data-tab="uebersicht">Übersicht</button>
            ${hatRolle('admin', 'stufenleitung') ? `
            <button class="tab" data-tab="neu">Einzeln anlegen</button>
            <button class="tab" data-tab="paste">Excel-Import</button>` : ''}
        </div>
        <div id="tab-uebersicht" class="tab-inhalt">
            <p class="lade-text">Wird geladen…</p>
        </div>
        ${hatRolle('admin', 'stufenleitung') ? `
        <div id="tab-neu" class="tab-inhalt versteckt"></div>
        <div id="tab-paste" class="tab-inhalt versteckt"></div>` : ''}
    `;

    el.querySelectorAll('.tab').forEach(btn => {
        btn.addEventListener('click', () => {
            el.querySelectorAll('.tab').forEach(b => b.classList.remove('aktiv'));
            el.querySelectorAll('.tab-inhalt').forEach(t => t.classList.add('versteckt'));
            btn.classList.add('aktiv');
            const ziel = el.querySelector(`#tab-${btn.dataset.tab}`);
            ziel.classList.remove('versteckt');

            if (btn.dataset.tab === 'uebersicht') {
                ladeKlausurenUebersicht(ziel);
            } else if (btn.dataset.tab === 'neu' && ziel.children.length === 0) {
                ladeKlausurNeuFormular(ziel, () => {
                    el.querySelector('[data-tab="uebersicht"]').click();
                });
            } else if (btn.dataset.tab === 'paste' && ziel.children.length === 0) {
                ladePasteImport(ziel, () => {
                    el.querySelector('[data-tab="uebersicht"]').click();
                });
            }
        });
    });

    // Übersicht sofort laden
    ladeKlausurenUebersicht(el.querySelector('#tab-uebersicht'));
}

// „Alle Stufen anzeigen“ in der Klausurübersicht (gilt, bis die Seite neu geladen wird)
let klausurenAlleStufen = false;
// „Nur meine Kurse“: Admin/Stufenleitung sehen nur die Klausuren, die sie selbst als Lehrkraft stellen
let klausurenNurEigene = false;

// Zwischenspeicher der geladenen Daten: der Filter „Nur meine Kurse“ arbeitet rein im Browser
let klausurenDaten = null;

async function ladeKlausurenUebersicht(el) {
    el.innerHTML = '<p class="lade-text">Wird geladen…</p>';
    try {
        const istSL        = hatRolle('stufenleitung');
        const nurLehrkraft = hatRolle('lehrkraft') && !hatRolle('admin', 'stufenleitung');
        const [klausuren, nachschreibtermine, me] = await Promise.all([
            apiFetch('/klausuren' + (istSL && klausurenAlleStufen ? '?alle=1' : '')),
            // Eigene Nachschreibtermine immer mitladen, damit das Umschalten des Filters ohne Anfrage geht
            nurLehrkraft || hatRolle('admin', 'stufenleitung') ? apiFetch('/klausuren/meine-nachschreibtermine') : null,
            istSL ? holeMe() : null,
        ]);
        klausurenDaten = { klausuren, nachschreibtermine: nachschreibtermine ?? [], me, nurLehrkraft };
        zeigeKlausurenUebersicht(el);
    } catch (err) {
        el.innerHTML = `<p class="fehler">${escHtml(err.message)}</p>`;
    }
}

/** Rendert die Übersicht aus dem Zwischenspeicher (Filter „Nur meine Kurse“ wirkt hier, ohne Server). */
function zeigeKlausurenUebersicht(el) {
    const { klausuren, nachschreibtermine, me, nurLehrkraft } = klausurenDaten;
    // Eigene Kurse sind in jeder Liste enthalten, deshalb reicht Filtern im Browser
    const sichtbar = klausurenNurEigene
        ? klausuren.filter(k => Number(k.lehrer_id) === window.KLAUSURPLAN_ME_ID)
        : klausuren;
    const zeigeNT = nurLehrkraft || klausurenNurEigene;
    renderKlausurenUebersicht(el, sichtbar, zeigeNT ? nachschreibtermine : [], me);
}

/**
 * Kopfzeile für Admin/Stufenleitung: Filter auf die eigenen Kurse; für Stufenleitungen (me gesetzt)
 * zusätzlich die eigenen Stufen und die Möglichkeit, alle Stufen einzublenden.
 */
function renderKlausurenKopf(me) {
    if (!hatRolle('admin', 'stufenleitung')) return '';

    const stufen = sortiereStufen(me?.stufen ?? []);
    const info = klausurenNurEigene
        ? 'Angezeigt werden nur die Klausuren <strong>deiner eigenen Kurse</strong>.'
        : !me || klausurenAlleStufen
            ? 'Angezeigt werden die Klausuren <strong>aller Stufen</strong>.'
            : stufen.length
                ? `Angezeigt werden die Klausuren deiner Stufen (${stufen.map(s =>
                    `<strong>${escHtml(s.name)}</strong> <small>${escHtml(s.schuljahr)}</small>`).join(', ')}) und deiner eigenen Kurse.`
                : 'Du bist für keine Stufe zuständig – angezeigt werden nur die Klausuren deiner eigenen Kurse.';

    return `
        <div class="filter-leiste">
            <span>${info}</span>
            <label class="checkbox-klein">
                <input type="checkbox" id="kl-nur-eigene" ${klausurenNurEigene ? 'checked' : ''}> Nur meine Kurse
            </label>
            ${me ? `
            <label class="checkbox-klein">
                <input type="checkbox" id="kl-alle-stufen" ${klausurenAlleStufen ? 'checked' : ''} ${klausurenNurEigene ? 'disabled' : ''}> Alle Stufen anzeigen
            </label>
            <button type="button" class="btn btn-klein btn-sekundaer" id="kl-meine-stufen">Meine Stufen verwalten</button>` : ''}
        </div>`;
}

function bindeKlausurenKopf(el) {
    el.querySelector('#kl-nur-eigene')?.addEventListener('change', e => {
        klausurenNurEigene = e.target.checked;
        if (klausurenDaten) zeigeKlausurenUebersicht(el); else ladeKlausurenUebersicht(el);
    });
    el.querySelector('#kl-alle-stufen')?.addEventListener('change', e => {
        klausurenAlleStufen = e.target.checked;
        ladeKlausurenUebersicht(el);
    });
    el.querySelector('#kl-meine-stufen')?.addEventListener('click', () => {
        zeigeMeineStufenDialog(() => ladeKlausurenUebersicht(el));
    });
}

function renderKlausurenUebersicht(el, klausuren, nachschreibtermine = [], me = null) {
    const kopf = renderKlausurenKopf(me);

    if (klausuren.length === 0) {
        const hinweis = klausurenNurEigene
            ? 'Keine Klausuren in deinen eigenen Kursen.'
            : `Keine Klausuren vorhanden.${hatRolle('admin', 'stufenleitung') ? ' Nutze "Einzeln anlegen" oder "Excel-Import".' : ''}`;
        el.innerHTML = `${kopf}<div class="karte"><p>${hinweis}</p></div>`;
        bindeKlausurenKopf(el);
        renderLehrkraftNachschreibtermine(el, nachschreibtermine);
        return;
    }

    // Nach Halbjahr gruppieren
    const gruppen = {};
    for (const k of klausuren) {
        const key = `${k.schuljahr}|${k.halbjahr_id}`;
        if (!gruppen[key]) {
            gruppen[key] = {
                label: `${k.stufe} – ${k.schuljahr}, ${k.abschnitt}. Halbjahr`,
                schuljahr: k.schuljahr,
                abschnitt: k.abschnitt,
                items: [],
            };
        }
        gruppen[key].items.push(k);
    }

    const sortiert = Object.values(gruppen).sort((a, b) =>
        b.schuljahr.localeCompare(a.schuljahr) || b.abschnitt - a.abschnitt
    );

    el.innerHTML = kopf + sortiert.map(g => `
        <div class="karte">
            <h3 class="karte-titel">${escHtml(g.label)}</h3>
            <table class="klausur-tabelle klausur-karten">
                <thead>
                    <tr>
                        <th>Kurs</th>
                        <th>Art</th>
                        <th>Lehrkraft</th>
                        <th>Datum</th>
                        <th>Uhrzeit</th>
                        <th>Dauer</th>
                        <th>TN</th>
                        <th>Anwesenheit</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>
                    ${g.items.map(k => renderKlausurZeile(k)).join('')}
                </tbody>
            </table>
        </div>
    `).join('');

    bindeKlausurenKopf(el);

    // Bearbeiten-Buttons (Admin/Stufenleitung, für alle Stufen)
    el.querySelectorAll('.btn-klausur-bearbeiten').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = parseInt(btn.dataset.id);
            const k  = klausuren.find(x => x.id === id);
            if (k) zeigeKlausurBearbeitenDialog(k, () => ladeKlausurenUebersicht(el));
        });
    });

    // Anwesenheits-Buttons
    el.querySelectorAll('.btn-anwesenheit').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = parseInt(btn.dataset.id);
            const k  = klausuren.find(x => x.id === id);
            if (k) zeigeAnwesenheitDialog(k);
        });
    });

    // Klausur löschen (admin/SL)
    el.querySelectorAll('.btn-klausur-loeschen').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id   = parseInt(btn.dataset.id);
            const name = btn.dataset.name;
            if (!confirm(`Klausur „${name}" wirklich löschen?\nAlle Anwesenheitsdaten dieser Klausur werden ebenfalls gelöscht.`)) return;
            btn.disabled = true;
            try {
                await apiFetch(`/klausuren/${id}`, { method: 'DELETE' });
                btn.closest('tr').remove();
            } catch (err) {
                alert(`Fehler: ${err.message}`);
                btn.disabled = false;
            }
        });
    });

    // E-Mail-Buttons (admin/SL)
    el.querySelectorAll('.btn-email-ausloesen').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = parseInt(btn.dataset.id);
            const k  = klausuren.find(x => x.id === id);
            const kursname = k ? k.kurs_anzeigename : `Klausur ${id}`;

            if (!confirm(`Anwesenheits-E-Mail für „${kursname}" jetzt senden?`)) return;

            btn.disabled    = true;
            btn.textContent = '…';
            try {
                const res = await apiFetch(`/stufenleitung/email-ausloesen/${id}`, { method: 'POST' });
                alert(`E-Mail wurde gesendet an: ${res.empfaenger}`);
            } catch (err) {
                alert(`Fehler: ${err.message}`);
            } finally {
                btn.disabled    = false;
                btn.textContent = 'E-Mail';
            }
        });
    });

    renderLehrkraftNachschreibtermine(el, nachschreibtermine);
}

function renderLehrkraftNachschreibtermine(el, nachschreibtermine) {
    if (!nachschreibtermine || nachschreibtermine.length === 0) return;

    const zeilen = nachschreibtermine.map(nt => {
        const datum   = nt.termin_datum   ? formatDatum(nt.termin_datum)      : '<span class="fehlend">–</span>';
        const uhrzeit = nt.termin_uhrzeit ? nt.termin_uhrzeit.substring(0, 5) : '–';
        const anzahl  = parseInt(nt.nachschreiber_anzahl) || 0;
        const nr      = nt.klausur_nr > 1 ? ` <span class="klausur-nr">(Nr. ${nt.klausur_nr})</span>` : '';
        return `
        <tr${!nt.termin_datum ? ' class="fehlend"' : ''}>
            <td>${escHtml(nt.kurs_anzeigename)}${nr}</td>
            <td>${datum}</td>
            <td>${uhrzeit}</td>
            <td>${anzahl > 0 ? anzahl : '–'}</td>
            <td>${nt.bemerkung ? escHtml(nt.bemerkung) : '–'}</td>
        </tr>`;
    }).join('');

    const div = document.createElement('div');
    div.innerHTML = `
        <h3 style="margin-top:1.5rem">Meine Nachschreibtermine</h3>
        <div class="karte" style="padding:0;overflow:hidden">
            <div class="tabelle-wrapper">
                <table class="data-tabelle">
                    <thead>
                        <tr>
                            <th>Kurs</th>
                            <th>Datum</th>
                            <th>Uhrzeit</th>
                            <th>Nachschreiber*innen</th>
                            <th>Bemerkung</th>
                        </tr>
                    </thead>
                    <tbody>${zeilen}</tbody>
                </table>
            </div>
        </div>`;
    el.appendChild(div);
}

function renderKlausurZeile(k) {
    const datum   = k.termin_datum    ? formatDatum(k.termin_datum)       : '<span class="fehlend">–</span>';
    const uhrzeit = k.termin_uhrzeit  ? k.termin_uhrzeit.substring(0, 5)  : '–';
    const dauer   = k.dauer_minuten   ? `${k.dauer_minuten} min`          : '–';
    const lk = k.lehrer_id
        ? `${nameKommaFormat(k.lehrer_nachname, k.lehrer_vorname)}${k.lehrer_extern == 1 ? ' <small>(extern)</small>' : ''}`
        : `<span class="fehlend">${escHtml(k.lehrer_kuerzel ?? '–')}</span>`;
    const lkManuell = k.lehrer_manuell == 1 ? ' <small title="Lehrkraft für diesen Kurs manuell festgelegt">(manuell)</small>' : '';

    const aktionen = [];
    if (hatRolle('admin', 'stufenleitung')) {
        aktionen.push(`<button class="btn-icon btn-klausur-bearbeiten" data-id="${k.id}" title="Bearbeiten">✏️</button>`);
        // Die Anwesenheits-Mail löst nur die Stufenleitung der jeweiligen Stufe manuell aus
        if (k.lehrer_id && k.ist_eigene_sl == 1) {
            aktionen.push(`<button class="btn-icon btn-email-ausloesen" data-id="${k.id}" title="Anwesenheits-E-Mail senden">✉️</button>`);
        }
        aktionen.push(`<button class="btn-icon btn-icon-gefahr btn-klausur-loeschen" data-id="${k.id}" data-name="${escHtml(k.kurs_anzeigename)}" title="Löschen">🗑️</button>`);
    }
    aktionen.push(`<button class="btn btn-klein btn-anwesenheit" data-id="${k.id}">Anwesenheit</button>`);

    return `
        <tr data-klausur-id="${k.id}">
            <td class="td-kurs">${escHtml(k.kurs_anzeigename)}${k.klausur_nr > 1 ? ` <span class="klausur-nr">(Nr. ${k.klausur_nr})</span>` : ''}</td>
            <td data-label="Art">${escHtml(k.kursart)}</td>
            <td data-label="Lehrkraft">${lk}${lkManuell}</td>
            <td data-label="Datum">${datum}${k.quartal ? `<br><small class="hinweis">${quartalText(k.quartal)}</small>` : ''}</td>
            <td data-label="Uhrzeit">${uhrzeit}</td>
            <td data-label="Dauer">${dauer}</td>
            <td data-label="TN">${k.schueler_anzahl}</td>
            <td class="td-aw-status" data-label="Anwesenheit">${renderAnwesenheitStatus(k)}</td>
            <td class="td-aktionen">${aktionen.join(' ')}</td>
        </tr>`;
}

/**
 * Füllt das Auswahlfeld „Lehrkraft des Kurses“ (auto = nach Kürzel, keine = bewusst keine, sonst Lehrkraft-ID).
 * @returns {string} der Startwert, an dem sich später erkennen lässt, ob etwas geändert wurde
 */
function fuelleLehrkraftAuswahl(select, lehrerId, lehrerManuell) {
    const start = lehrerManuell == 1 ? (lehrerId ? String(lehrerId) : 'keine') : 'auto';
    apiFetch('/stufenleitung/lehrkraefte').then(lehrkraefte => {
        select.innerHTML =
            '<option value="auto">Automatisch (nach Kürzel)</option>' +
            '<option value="keine">Keine Lehrkraft</option>' +
            lehrkraefte.map(l => `<option value="${l.id}">${nameKommaFormat(l.nachname, l.vorname)}${l.kuerzel ? ` (${escHtml(l.kuerzel)})` : ''}${l.extern == 1 ? ' – extern' : ''}</option>`).join('');
        select.value = start;
        select.disabled = false;
    }).catch(() => { select.innerHTML = '<option>Nicht verfügbar</option>'; });
    return start;
}

function speichereKursLehrkraft(kursId, wahl) {
    return apiFetch(`/stufenleitung/kurse/${kursId}/lehrkraft`, {
        method: 'PUT',
        body: JSON.stringify(wahl === 'auto' || wahl === 'keine'
            ? { modus: wahl }
            : { modus: 'konto', lehrer_id: parseInt(wahl) }),
    });
}

/** Kleiner Dialog „Lehrkraft des Kurses“ (aus der Kursliste). */
function zeigeKursLehrkraftDialog(kurs, nachSpeichern) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog">
            <h3>Lehrkraft des Kurses</h3>
            <p class="dialog-kursname">${escHtml(kurs.anzeigename)}${kurs.lehrer_kuerzel ? ` <small>(Kürzel ${escHtml(kurs.lehrer_kuerzel)})</small>` : ''}</p>
            <div class="formular-gruppe">
                <select id="dlg-lehrkraft" disabled><option>Wird geladen…</option></select>
            </div>
            <div class="dialog-aktionen">
                <button class="btn" id="dlg-speichern">Speichern</button>
                <button class="btn btn-sekundaer" id="dlg-abbrechen">Abbrechen</button>
            </div>
            <p id="dlg-fehler" class="fehler" style="display:none"></p>
        </div>`;
    document.body.appendChild(overlay);
    schliessbar(overlay);
    overlay.querySelector('#dlg-abbrechen').addEventListener('click', () => overlay.remove());

    const select = overlay.querySelector('#dlg-lehrkraft');
    const start  = fuelleLehrkraftAuswahl(select, kurs.lehrer_id, kurs.lehrer_manuell);

    overlay.querySelector('#dlg-speichern').addEventListener('click', async e => {
        const btn = e.currentTarget;
        const fehlerEl = overlay.querySelector('#dlg-fehler');
        if (select.disabled || select.value === start) { overlay.remove(); return; }
        btn.disabled = true;
        fehlerEl.style.display = 'none';
        try {
            await speichereKursLehrkraft(kurs.id, select.value);
            overlay.remove();
            nachSpeichern();
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

function zeigeKlausurBearbeitenDialog(k, nachSpeichern) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog">
            <h3>Klausur bearbeiten</h3>
            <p class="dialog-kursname">${escHtml(k.kurs_anzeigename)}</p>
            <div class="formular-gruppe">
                <label>Datum</label>
                <input type="date" id="dlg-datum" value="${k.termin_datum ?? ''}">
            </div>
            <div class="formular-gruppe">
                <label>Uhrzeit</label>
                <input type="time" id="dlg-uhrzeit" value="${k.termin_uhrzeit ? k.termin_uhrzeit.substring(0,5) : ''}">
            </div>
            <div class="formular-gruppe">
                <label>Dauer (Minuten)</label>
                <input type="number" id="dlg-dauer" min="1" max="600" value="${k.dauer_minuten ?? ''}">
            </div>
            <div class="formular-gruppe">
                <label for="dlg-quartal">Quartal</label>
                <select id="dlg-quartal">${quartalOptionen(k.abschnitt, k.quartal)}</select>
            </div>
            <div class="formular-gruppe">
                <label for="dlg-lehrkraft">Lehrkraft des Kurses</label>
                <select id="dlg-lehrkraft" disabled><option>Wird geladen…</option></select>
            </div>
            <div class="dialog-aktionen">
                <button class="btn" id="dlg-speichern">Speichern</button>
                <button class="btn btn-sekundaer" id="dlg-abbrechen">Abbrechen</button>
            </div>
            <p id="dlg-fehler" class="fehler" style="display:none"></p>
        </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelector('#dlg-abbrechen').addEventListener('click', () => overlay.remove());
    schliessbar(overlay);

    // Lehrkraft-Auswahl (Startwert merken, um Änderungen zu erkennen)
    const lkSelect = overlay.querySelector('#dlg-lehrkraft');
    const lkStart  = fuelleLehrkraftAuswahl(lkSelect, k.lehrer_id, k.lehrer_manuell);

    overlay.querySelector('#dlg-speichern').addEventListener('click', async () => {
        const btn = overlay.querySelector('#dlg-speichern');
        const fehlerEl = overlay.querySelector('#dlg-fehler');
        btn.disabled = true;
        fehlerEl.style.display = 'none';

        try {
            // Lehrkraft nur ändern, wenn die Auswahl geladen und verändert wurde
            if (!lkSelect.disabled && lkSelect.value !== lkStart) {
                await speichereKursLehrkraft(k.kurs_id, lkSelect.value);
            }
            await apiFetch(`/klausuren/${k.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    termin_datum:    overlay.querySelector('#dlg-datum').value   || null,
                    termin_uhrzeit:  overlay.querySelector('#dlg-uhrzeit').value || null,
                    dauer_minuten:   parseInt(overlay.querySelector('#dlg-dauer').value) || null,
                    quartal:         parseInt(overlay.querySelector('#dlg-quartal').value) || null,
                }),
            });
            overlay.remove();
            nachSpeichern();
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

async function ladeKlausurNeuFormular(el, nachSpeichern) {
    el.innerHTML = '<p class="lade-text">Kursliste wird geladen…</p>';
    try {
        const kurse = await apiFetch('/kurse');
        renderKlausurNeuFormular(el, kurse, nachSpeichern);
    } catch (err) {
        el.innerHTML = `<p class="fehler">${err.message}</p>`;
    }
}

function renderKlausurNeuFormular(el, kurse, nachSpeichern) {
    if (kurse.length === 0) {
        el.innerHTML = '<div class="karte"><p>Es sind noch keine Kurse vorhanden. <a href="#import">Leistungsdaten importieren →</a></p></div>';
        return;
    }

    // Stufen (Name + Schuljahr) aus den Kursen ableiten; Klausuren gibt es für alle Stufen
    const stufenMap = new Map();
    for (const k of kurse) {
        if (!stufenMap.has(k.stufe_id)) {
            stufenMap.set(k.stufe_id, { id: k.stufe_id, name: k.stufe, schuljahr: k.schuljahr, eigene: k.ist_eigene_sl == 1 });
        }
    }
    const stufen = sortiereStufen([...stufenMap.values()]);

    // Vorauswahl: die neueste Stufe, für die man selbst zuständig ist – sonst die neueste überhaupt
    const vorauswahl = stufen.find(st => st.eigene) ?? stufen[0];

    const stufenOptionen = stufen.map(st =>
        `<option value="${st.id}"${st.id === vorauswahl.id ? ' selected' : ''}>${escHtml(st.name)} (${escHtml(st.schuljahr)})${st.eigene ? ' – meine Stufe' : ''}</option>`
    ).join('');

    // Kursoptionen einer Stufe, nach Halbjahr gruppiert
    const kursOptionen = stufeId => {
        const nachHalbjahr = {};
        for (const k of kurse.filter(x => x.stufe_id == stufeId)) {
            (nachHalbjahr[k.abschnitt] ??= []).push(k);
        }
        return Object.keys(nachHalbjahr).sort((a, b) => b - a).map(abschnitt =>
            `<optgroup label="${escHtml(abschnitt)}. Halbjahr">
                ${nachHalbjahr[abschnitt].map(k => `<option value="${k.id}">${escHtml(k.anzeigename)}</option>`).join('')}
            </optgroup>`
        ).join('');
    };

    el.innerHTML = `
        <div class="karte" style="max-width:520px">
            <h3>Neue Klausur anlegen</h3>
            <div class="formular-gruppe">
                <label for="neu-stufe">Stufe *</label>
                <select id="neu-stufe" class="select-zuordnung" style="max-width:100%">${stufenOptionen}</select>
            </div>
            <div class="formular-gruppe">
                <label for="neu-kurs">Kurs *</label>
                <select id="neu-kurs" class="select-zuordnung" style="max-width:100%">
                    <option value="">– Kurs wählen –</option>
                    ${kursOptionen(vorauswahl.id)}
                </select>
            </div>
            <div class="formular-gruppe">
                <label for="neu-datum">Datum</label>
                <input type="date" id="neu-datum">
            </div>
            <div class="formular-gruppe">
                <label for="neu-uhrzeit">Uhrzeit</label>
                <input type="time" id="neu-uhrzeit">
            </div>
            <div class="formular-gruppe">
                <label for="neu-dauer">Dauer (Minuten)</label>
                <input type="number" id="neu-dauer" min="1" max="600" placeholder="z.B. 90">
            </div>
            <div class="formular-gruppe">
                <label for="neu-quartal">Quartal</label>
                <select id="neu-quartal">${quartalOptionen(null, null)}</select>
            </div>
            <div class="formular-zeile">
                <button class="btn" id="neu-speichern">Klausur anlegen</button>
            </div>
            <p id="neu-fehler" class="fehler" style="display:none"></p>
            <p id="neu-ok" class="ok-text" style="display:none"></p>
        </div>
    `;

    // Quartal-Auswahl passend zum Halbjahr des gewählten Kurses (Auswahl bleibt erhalten, wenn sie passt)
    const aktualisiereQuartale = () => {
        const kurs = kurse.find(k => k.id == el.querySelector('#neu-kurs').value);
        const sel  = el.querySelector('#neu-quartal');
        sel.innerHTML = quartalOptionen(kurs?.abschnitt ?? null, parseInt(sel.value) || null);
    };

    el.querySelector('#neu-stufe').addEventListener('change', e => {
        el.querySelector('#neu-kurs').innerHTML =
            `<option value="">– Kurs wählen –</option>${kursOptionen(e.target.value)}`;
        aktualisiereQuartale();
    });
    el.querySelector('#neu-kurs').addEventListener('change', aktualisiereQuartale);

    el.querySelector('#neu-speichern').addEventListener('click', async () => {
        const btn     = el.querySelector('#neu-speichern');
        const fehlerEl = el.querySelector('#neu-fehler');
        const okEl    = el.querySelector('#neu-ok');
        const kursId  = parseInt(el.querySelector('#neu-kurs').value);

        fehlerEl.style.display = 'none';
        okEl.style.display = 'none';

        if (!kursId) {
            fehlerEl.textContent = 'Bitte einen Kurs auswählen.';
            fehlerEl.style.display = '';
            return;
        }

        btn.disabled = true;
        try {
            await apiFetch('/klausuren', {
                method: 'POST',
                body: JSON.stringify({
                    kurs_id:        kursId,
                    termin_datum:   el.querySelector('#neu-datum').value   || null,
                    termin_uhrzeit: el.querySelector('#neu-uhrzeit').value || null,
                    dauer_minuten:  parseInt(el.querySelector('#neu-dauer').value) || null,
                    quartal:        parseInt(el.querySelector('#neu-quartal').value) || null,
                }),
            });
            okEl.textContent = '✓ Klausur angelegt.';
            okEl.style.display = '';
            // Formular zurücksetzen
            el.querySelector('#neu-kurs').value   = '';
            el.querySelector('#neu-datum').value  = '';
            el.querySelector('#neu-uhrzeit').value = '';
            el.querySelector('#neu-dauer').value  = '';
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
        } finally {
            btn.disabled = false;
        }
    });
}

async function ladePasteImport(el, nachImport) {
    el.innerHTML = '<p class="lade-text">Wird geladen…</p>';

    let kurse;
    try {
        kurse = await apiFetch('/kurse');
    } catch (err) {
        el.innerHTML = `<p class="fehler">${escHtml(err.message)}</p>`;
        return;
    }

    if (kurse.length === 0) {
        el.innerHTML = '<div class="karte"><p>Es sind noch keine Kurse vorhanden. <a href="#import">Leistungsdaten importieren →</a></p></div>';
        return;
    }

    // Halbjahre (Stufe + Schuljahr + Halbjahr) aus den Kursen ableiten: neueste zuerst
    const halbjahrMap = new Map();
    for (const k of kurse) {
        if (!halbjahrMap.has(k.halbjahr_id)) {
            halbjahrMap.set(k.halbjahr_id, {
                id: k.halbjahr_id, stufe: k.stufe, schuljahr: k.schuljahr,
                abschnitt: k.abschnitt, eigene: k.ist_eigene_sl == 1,
            });
        }
    }
    const halbjahre = [...halbjahrMap.values()].sort((a, b) =>
        b.schuljahr.localeCompare(a.schuljahr) || b.abschnitt - a.abschnitt || a.stufe.localeCompare(b.stufe, 'de'));

    // Vorauswahl: neuestes Halbjahr einer eigenen Stufe, sonst das neueste überhaupt
    const vorauswahl = halbjahre.find(h => h.eigene) ?? halbjahre[0];

    const optionen = halbjahre.map(h =>
        `<option value="${h.id}"${h.id === vorauswahl.id ? ' selected' : ''}>${escHtml(h.stufe)} – ${escHtml(h.schuljahr)}, ${h.abschnitt}. Halbjahr${h.eigene ? ' – meine Stufe' : ''}</option>`
    ).join('');

    el.innerHTML = `
        <div class="karte">
            <h3>Excel-Import</h3>
            <p>
                Wähle zuerst die Stufe (mit Halbjahr) aus, für die du Klausurtermine einträgst.
                Die Vorlage enthält dann alle Kurse dieser Stufe.
                Öffne sie in Excel, trage Datum, Uhrzeit, Dauer und optional das Quartal (1–4) ein.
                Dann alles markieren (Strg+A), kopieren (Strg+C), in das Textfeld unten klicken und einfügen (Strg+V).
            </p>
            <p class="hinweis">
                Datum im Format <strong>TT.MM.JJJJ</strong> als Text eingeben
                (Zellen ggf. als Text formatieren, damit Excel das Datum nicht umwandelt).
                Die Spalten "Anzeigename" und "TN" werden beim Import ignoriert.
                Das Quartal zählt im Schuljahr (1./2. im ersten, 3./4. im zweiten Halbjahr); ist es leer, bleibt ein schon gesetztes Quartal erhalten.
                Der Import gilt für die oben ausgewählte Stufe.
            </p>
            <div class="formular-gruppe" style="max-width:420px">
                <label for="paste-halbjahr">Stufe / Halbjahr</label>
                <select id="paste-halbjahr" class="select-zuordnung" style="max-width:100%">${optionen}</select>
            </div>
            <div style="margin-bottom:1rem">
                <a href="/api/klausuren/vorlage?halbjahr_id=${vorauswahl.id}" id="paste-vorlage" class="btn btn-sekundaer">Vorlage herunterladen (.csv)</a>
            </div>
            <textarea id="paste-feld" class="paste-textarea" placeholder="Hier einfügen (Strg+V)…" rows="10"></textarea>
            <div id="paste-vorschau"></div>
        </div>
    `;

    const halbjahrSelect = el.querySelector('#paste-halbjahr');
    halbjahrSelect.addEventListener('change', () => {
        el.querySelector('#paste-vorlage').href = `/api/klausuren/vorlage?halbjahr_id=${halbjahrSelect.value}`;
    });

    el.querySelector('#paste-feld').addEventListener('input', () => {
        const text = el.querySelector('#paste-feld').value.trim();
        if (text) parsePasteVorschau(text, el.querySelector('#paste-vorschau'), nachImport, () => parseInt(halbjahrSelect.value));
        else el.querySelector('#paste-vorschau').innerHTML = '';
    });
}

function parsePasteVorschau(text, vorschauEl, nachImport, holeHalbjahrId) {
    const zeilen = text.split('\n').filter(z => z.trim() !== '');
    if (zeilen.length < 2) {
        vorschauEl.innerHTML = '<p class="hinweis">Mindestens eine Kopfzeile und eine Datenzeile erforderlich.</p>';
        return;
    }

    const header = zeilen[0].split('\t').map(h => h.trim().toLowerCase());
    const fehlendeFelder = ['kurs'].filter(f => !header.includes(f));

    if (fehlendeFelder.length > 0) {
        vorschauEl.innerHTML = `<p class="fehler">Pflichtfeld fehlt: ${fehlendeFelder.join(', ')}</p>`;
        return;
    }

    const daten = zeilen.slice(1).map(z => {
        const werte = z.split('\t');
        const obj = {};
        header.forEach((h, i) => { obj[h] = (werte[i] ?? '').trim(); });
        return obj;
    });

    // Vorschau-Tabelle
    const zeileHtml = daten.map((d, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>${escHtml(d.kurs ?? '')}</td>
            <td>${escHtml(d.datum ?? '')}</td>
            <td>${escHtml(d.uhrzeit ?? '')}</td>
            <td>${escHtml(d.dauer ?? '')}</td>
            <td>${escHtml(d.quartal ?? '')}</td>
        </tr>`).join('');

    vorschauEl.innerHTML = `
        <div class="tabelle-wrapper" style="margin-top:1rem">
            <p class="tabelle-hinweis">${daten.length} Zeile(n) erkannt. Vorschau:</p>
            <table class="klausur-tabelle">
                <thead><tr><th>#</th><th>Kurs</th><th>Datum</th><th>Uhrzeit</th><th>Dauer</th><th>Quartal</th></tr></thead>
                <tbody>${zeileHtml}</tbody>
            </table>
        </div>
        <div style="margin-top:1rem">
            <button class="btn" id="paste-importieren">Importieren</button>
        </div>
        <div id="paste-ergebnis"></div>
    `;

    vorschauEl.querySelector('#paste-importieren').addEventListener('click', async () => {
        const btn = vorschauEl.querySelector('#paste-importieren');
        const ergebnisEl = vorschauEl.querySelector('#paste-ergebnis');
        btn.disabled = true;
        btn.textContent = 'Wird importiert…';
        ergebnisEl.innerHTML = '';

        try {
            const res = await apiFetch(`/klausuren/paste-import?halbjahr_id=${holeHalbjahrId()}`, {
                method: 'POST',
                body: JSON.stringify(daten),
            });

            let html = `<div class="ergebnis-box ergebnis-ok">
                <strong>Import abgeschlossen</strong>
                <ul>
                    <li>${res.erstellt} Klausur(en) neu angelegt</li>
                    <li>${res.aktualisiert} Klausur(en) aktualisiert</li>
                </ul>`;

            if (res.fehler?.length > 0) {
                html += `<p><strong>${res.fehler.length} Fehler:</strong></p><ul>`;
                res.fehler.forEach(f => {
                    html += `<li>Zeile ${f.zeile}: ${escHtml(f.meldung)}</li>`;
                });
                html += '</ul>';
            }

            // Kein Link auf #klausuren: Wir sind schon dort, ein Klick würde kein hashchange auslösen.
            html += `<button type="button" class="btn btn-sekundaer" id="paste-zur-uebersicht" style="margin-top:.5rem">Zur Übersicht →</button></div>`;
            ergebnisEl.innerHTML = html;
            ergebnisEl.querySelector('#paste-zur-uebersicht').addEventListener('click', () => nachImport?.());
        } catch (err) {
            ergebnisEl.innerHTML = `<p class="fehler">${err.message}</p>`;
        } finally {
            btn.disabled = false;
            btn.textContent = 'Importieren';
        }
    });
}

// ---------------------------------------------------------------------------
// Anwesenheits-Dialog
// ---------------------------------------------------------------------------

/** nachSpeichern: optional, wird nach erfolgreichem Speichern aufgerufen (z.B. Liste neu laden). */
async function zeigeAnwesenheitDialog(klausur, nachSpeichern = null) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog dialog-anwesenheit">
            <h3>Anwesenheit</h3>
            <p class="dialog-kursname">
                ${escHtml(klausur.kurs_anzeigename)}
                ${klausur.klausur_nr > 1 ? ` <span class="klausur-nr">(Nr. ${klausur.klausur_nr})</span>` : ''}
                ${klausur.termin_datum ? ' – ' + formatDatum(klausur.termin_datum) : ''}
            </p>
            <div id="aw-inhalt"><p class="lade-text">Wird geladen…</p></div>
            <div class="dialog-aktionen" style="margin-top:1rem">
                <button class="btn" id="aw-speichern" disabled>Speichern</button>
                <button class="btn btn-sekundaer" id="aw-schliessen">Schließen</button>
            </div>
            <p id="aw-fehler" class="fehler" style="display:none"></p>
            <p id="aw-ok" class="ok-text" style="display:none"></p>
        </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelector('#aw-schliessen').addEventListener('click', () => overlay.remove());
    schliessbar(overlay);

    // Anwesenheitsdaten laden
    let eintraege = [];
    try {
        eintraege = await apiFetch(`/anwesenheit/${klausur.id}`);
    } catch (err) {
        overlay.querySelector('#aw-inhalt').innerHTML = `<p class="fehler">${err.message}</p>`;
        return;
    }

    if (eintraege.length === 0) {
        overlay.querySelector('#aw-inhalt').innerHTML =
            '<p class="hinweis">Keine Prüflinge diesem Kurs zugeordnet.</p>';
        return;
    }

    const status = {}; // kurs_schueler_id → { status, kommentar }
    for (const e of eintraege) {
        status[e.kurs_schueler_id] = {
            status:       e.status,
            kommentar:    e.kommentar ?? '',
            entschuldigt: e.entschuldigt == null ? null : !!e.entschuldigt,
        };
    }

    const zeilen = eintraege.map(e => {
        const name = e.nachname
            ? `${escHtml(e.nachname)}, ${escHtml(e.vorname ?? '')}`
            : parseZeigeNameRoh(e.name_roh);

        return `
        <tr class="aw-zeile" data-id="${e.kurs_schueler_id}" data-aid="${e.anwesenheit_id ?? ''}">
            <td class="aw-name">${name}</td>
            <td class="td-status">
                <div class="status-gruppe">
                    <button type="button" class="btn-status ${e.status === 'anwesend' ? 'aktiv status-anwesend' : ''}"
                            data-status="anwesend">Anwesend</button>
                    <button type="button" class="btn-status ${e.status === 'fehlend' ? 'aktiv status-fehlend' : ''}"
                            data-status="fehlend">Fehlend</button>
                    <button type="button" class="btn-status ${e.status === 'ausstehend' ? 'aktiv status-ausstehend' : ''}"
                            data-status="ausstehend">?</button>
                </div>
            </td>
            <td class="aw-td-kommentar">
                <input type="text" class="aw-kommentar" placeholder="Kommentar"
                       value="${escHtml(e.kommentar ?? '')}">
            </td>
            ${hatRolle('admin', 'stufenleitung') ? `
            <td>
                <select class="aw-entschuldigt" ${e.status !== 'fehlend' ? 'disabled' : ''}>
                    <option value=""  ${e.entschuldigt === null  ? 'selected' : ''}>Offen</option>
                    <option value="1" ${e.entschuldigt == 1      ? 'selected' : ''}>Entschuldigt</option>
                    <option value="0" ${e.entschuldigt == 0 && e.entschuldigt !== null ? 'selected' : ''}>Unentschuldigt</option>
                </select>
            </td>` : ''}
        </tr>`;
    }).join('');

    overlay.querySelector('#aw-inhalt').innerHTML = `
        <div style="margin-bottom:.5rem">
            <button class="btn btn-klein btn-sekundaer" id="aw-alle-anwesend">Alle anwesend</button>
        </div>
        <div class="tabelle-wrapper aw-tabelle-wrapper">
            <table class="aw-tabelle">
                <thead>
                    <tr>
                        <th>Name</th>
                        <th>Status</th>
                        <th>Kommentar</th>
                        ${hatRolle('admin', 'stufenleitung') ? '<th>Entschuldigt</th>' : ''}
                    </tr>
                </thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>
    `;

    overlay.querySelector('#aw-speichern').disabled = false;

    // Alle anwesend
    overlay.querySelector('#aw-alle-anwesend').addEventListener('click', () => {
        overlay.querySelectorAll('.aw-zeile').forEach(zeile => {
            setzeStatus(zeile, 'anwesend', status);
        });
    });

    // Status-Toggle
    overlay.querySelectorAll('.btn-status').forEach(btn => {
        btn.addEventListener('click', () => {
            const zeile = btn.closest('.aw-zeile');
            setzeStatus(zeile, btn.dataset.status, status);
        });
    });

    // Kommentar-Änderung tracken
    overlay.querySelectorAll('.aw-kommentar').forEach(input => {
        input.addEventListener('input', () => {
            const id = parseInt(input.closest('.aw-zeile').dataset.id);
            status[id].kommentar = input.value;
        });
    });

    // Entschuldigungsstatus tracken (nur admin/SL)
    if (hatRolle('admin', 'stufenleitung')) {
        overlay.querySelectorAll('.aw-entschuldigt').forEach(sel => {
            sel.addEventListener('change', () => {
                const id = parseInt(sel.closest('.aw-zeile').dataset.id);
                status[id].entschuldigt = sel.value === '' ? null
                    : sel.value === '1' ? true : false;
            });
        });
    }

    // Speichern
    overlay.querySelector('#aw-speichern').addEventListener('click', async () => {
        const btn     = overlay.querySelector('#aw-speichern');
        const fehlerEl = overlay.querySelector('#aw-fehler');
        const okEl    = overlay.querySelector('#aw-ok');
        btn.disabled  = true;
        fehlerEl.style.display = 'none';
        okEl.style.display     = 'none';

        const eintraegePut = Object.entries(status).map(([id, s]) => ({
            kurs_schueler_id: parseInt(id),
            status:           s.status,
            kommentar:        s.kommentar || '',
            ...(hatRolle('admin', 'stufenleitung') ? { entschuldigt: s.entschuldigt } : {}),
        }));

        try {
            const res = await apiFetch(`/anwesenheit/${klausur.id}`, {
                method:  'POST',
                body:    JSON.stringify(eintraegePut),
            });
            okEl.textContent   = `✓ ${res.gespeichert} Eintrag/Einträge gespeichert.`;
            okEl.style.display = '';

            // Anwesenheits-Status in der Übersichtstabelle aktualisieren
            const werte = Object.values(status);
            klausur.schueler_anzahl     = werte.length;
            klausur.anwesenheit_erfasst = werte.filter(s => s.status !== 'ausstehend').length;
            klausur.anwesenheit_fehlend = werte.filter(s => s.status === 'fehlend').length;
            klausur.entschuldigung_offen = werte.filter(s => s.status === 'fehlend' && s.entschuldigt === null).length;
            const tr = document.querySelector(`tr[data-klausur-id="${klausur.id}"]`);
            if (tr) {
                tr.querySelector('.td-aw-status').innerHTML = renderAnwesenheitStatus(klausur);
            }
            nachSpeichern?.();
        } catch (err) {
            fehlerEl.textContent  = err.message;
            fehlerEl.style.display = '';
        } finally {
            btn.disabled = false;
        }
    });
}

function setzeStatus(zeile, neuerStatus, statusObj) {
    const id = parseInt(zeile.dataset.id);
    statusObj[id].status = neuerStatus;
    zeile.querySelectorAll('.btn-status').forEach(b => {
        b.classList.remove('aktiv', 'status-anwesend', 'status-fehlend', 'status-ausstehend');
        if (b.dataset.status === neuerStatus) {
            b.classList.add('aktiv', `status-${neuerStatus}`);
        }
    });

    // Entschuldigungs-Select nur bei 'fehlend' aktiv
    const entschSel = zeile.querySelector('.aw-entschuldigt');
    if (entschSel) {
        entschSel.disabled = neuerStatus !== 'fehlend';
        if (neuerStatus !== 'fehlend') {
            entschSel.value = '';
            statusObj[id].entschuldigt = null;
        }
    }
}

// ---------------------------------------------------------------------------
// View: Nachschreibtermine
// ---------------------------------------------------------------------------

async function viewNachschreibtermine(el) {
    if (!hatRolle('admin', 'stufenleitung', 'lehrkraft')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = `
        <h2>Nachschreibtermine</h2>
        ${hatRolle('admin', 'stufenleitung') ? `
        <div style="margin-bottom:1rem">
            <button class="btn" id="nt-neu-btn">+ Neuer Nachschreibtermin</button>
        </div>
        <div id="nt-neu-formular" class="versteckt"></div>` : ''}
        <div id="nt-liste"><p class="lade-text">Wird geladen…</p></div>
    `;

    ladeNachschreibtermine(el.querySelector('#nt-liste'));

    if (hatRolle('admin', 'stufenleitung')) {
        el.querySelector('#nt-neu-btn').addEventListener('click', () => {
            const formEl = el.querySelector('#nt-neu-formular');
            formEl.classList.toggle('versteckt');
            if (!formEl.classList.contains('versteckt') && formEl.children.length === 0) {
                renderNachschreibterminFormular(formEl, null, () => {
                    formEl.classList.add('versteckt');
                    formEl.innerHTML = '';
                    ladeNachschreibtermine(el.querySelector('#nt-liste'));
                });
            }
        });
    }
}

async function ladeNachschreibtermine(el) {
    el.innerHTML = '<p class="lade-text">Wird geladen…</p>';
    try {
        const termine = await apiFetch('/nachschreibtermine');
        renderNachschreibtermineList(el, termine);
    } catch (err) {
        el.innerHTML = `<p class="fehler">${err.message}</p>`;
    }
}

function renderNachschreibtermineList(el, termine) {
    if (termine.length === 0) {
        el.innerHTML = '<div class="karte"><p>Noch keine Nachschreibtermine angelegt.</p></div>';
        return;
    }

    el.innerHTML = termine.map(t => {
        const datum   = t.termin_datum   ? formatDatum(t.termin_datum)        : '–';
        const uhrzeit = t.termin_uhrzeit ? t.termin_uhrzeit.substring(0, 5)   : '–';

        const anzahl = zaehleNachschreiber(t.klausuren);
        const anzahlHtml = `<span class="nt-anzahl${anzahl === 0 ? ' nt-anzahl-leer' : ''}">${
            anzahl === 0 ? 'Keine Nachschreiber*innen' : `${anzahl} Nachschreiber*in${anzahl === 1 ? '' : 'nen'}`}</span>`;

        const klausurenHtml = t.klausuren.length > 0
            ? t.klausuren.map(k => renderNachschreibKlausurBlock(k)).join('')
            : '<span class="hinweis">Keine Klausuren verknüpft</span>';

        return `
        <div class="karte nt-karte" data-id="${t.id}">
            <div class="nt-kopf">
                <span class="nt-datum">${datum}, ${uhrzeit} Uhr ${anzahlHtml}</span>
                <div class="nt-aktionen">
                    ${hatRolle('admin', 'stufenleitung', 'lehrkraft') ? `
                    <button class="btn btn-klein btn-sekundaer btn-nt-anwesenheit" data-id="${t.id}">Anwesenheit</button>
                    <a class="btn btn-klein btn-sekundaer btn-nt-export" href="/api/nachschreibtermine/${t.id}/export"
                       title="Teilnehmende als Tabelle (CSV, öffnet in Excel): Kurs, Lehrkraft, Schüler*in, Dauer">Export (.csv)</a>` : ''}
                    ${hatRolle('admin', 'stufenleitung') ? `
                    <button class="btn-icon btn-nt-bearbeiten" data-id="${t.id}" title="Bearbeiten">✏️</button>
                    <button class="btn-icon btn-icon-gefahr btn-nt-loeschen" data-id="${t.id}" title="Löschen">🗑️</button>
                    <button class="btn btn-klein btn-sekundaer btn-nt-klausuren" data-id="${t.id}">Klausuren verknüpfen</button>` : ''}
                </div>
            </div>
            ${t.bemerkung ? `<p class="nt-bemerkung">${escHtml(t.bemerkung)}</p>` : ''}
            <div class="nt-klausuren">${klausurenHtml}</div>
            <div class="nt-edit-bereich-bearbeiten versteckt"></div>
        </div>`;
    }).join('');

    // Bearbeiten (eigener Bereich, unabhängig von Klausuren verknüpfen)
    el.querySelectorAll('.btn-nt-bearbeiten').forEach(btn => {
        btn.addEventListener('click', () => {
            const id      = parseInt(btn.dataset.id);
            const karte   = el.querySelector(`.nt-karte[data-id="${id}"]`);
            const bereich = karte.querySelector('.nt-edit-bereich-bearbeiten');
            bereich.classList.toggle('versteckt');
            if (!bereich.classList.contains('versteckt')) {
                bereich.innerHTML = '';
                const t = termine.find(x => x.id === id);
                renderNachschreibterminFormular(bereich, t, () => {
                    bereich.classList.add('versteckt');
                    ladeNachschreibtermine(el);
                });
            }
        });
    });

    // Klausuren verknüpfen (Dialog)
    el.querySelectorAll('.btn-nt-klausuren').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = parseInt(btn.dataset.id);
            const t  = termine.find(x => x.id === id);
            if (t) zeigeKlausurVerknuepfungDialog(t, () => ladeNachschreibtermine(el));
        });
    });

    // Löschen
    el.querySelectorAll('.btn-nt-loeschen').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id    = parseInt(btn.dataset.id);
            const t     = termine.find(x => x.id === id);
            const label = t ? formatDatum(t.termin_datum) : `Termin ${id}`;
            if (!confirm(`Nachschreibtermin vom ${label} wirklich löschen?\nAlle verknüpften Daten werden gelöscht.`)) return;
            btn.disabled = true;
            try {
                await apiFetch(`/nachschreibtermine/${id}`, { method: 'DELETE' });
                el.querySelector(`.nt-karte[data-id="${id}"]`).remove();
            } catch (err) {
                alert(`Fehler: ${err.message}`);
                btn.disabled = false;
            }
        });
    });

    // Anwesenheit
    el.querySelectorAll('.btn-nt-anwesenheit').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = parseInt(btn.dataset.id);
            const t  = termine.find(x => x.id === id);
            if (t) zeigeNachschreibAnwesenheitDialog(t);
        });
    });

    // Kurs-Tag → Anwesenheitsdialog der ursprünglichen Klausur; nach dem Speichern Liste neu laden
    el.querySelectorAll('.btn-nt-klausur-anwesenheit').forEach(btn => {
        btn.addEventListener('click', () => {
            const kid = parseInt(btn.dataset.klausurId);
            const k   = termine.flatMap(t => t.klausuren).find(x => x.id === kid);
            if (k) zeigeAnwesenheitDialog(k, () => ladeNachschreibtermine(el));
        });
    });
}

/** Eindeutiger Schlüssel pro Nachschreiber*in (bevorzugt benutzer_id, sonst name_roh). */
function nsKey(ns) {
    return ns.benutzer_id ? `b_${ns.benutzer_id}` : `r_${ns.name_roh}`;
}

/** Anzahl verschiedener Nachschreiber*innen über mehrere Klausuren (Personen in mehreren Klausuren zählen einmal). */
function zaehleNachschreiber(klausuren) {
    return new Set(klausuren.flatMap(k => (k.nachschreiber ?? []).map(nsKey))).size;
}

/** Gibt ein Badge für den Entschuldigungsstatus zurück. */
function entschuldigungsBadge(entschuldigt) {
    if (entschuldigt == 1)     return ' <span class="vk-entsch">entsch.</span>';
    if (entschuldigt === null) return ' <span class="vk-offen">offen</span>';
    return '';
}

function renderNachschreibKlausurBlock(k) {
    const ns = k.nachschreiber ?? [];
    let nsHtml = '';
    if (ns.length > 0) {
        const items = ns.map(s => {
            const name = s.nachname
                ? `${escHtml(s.nachname)}, ${escHtml(s.vorname ?? '')}`
                : parseZeigeNameRoh(s.name_roh);
            return `<li>${name}${entschuldigungsBadge(s.entschuldigt)}</li>`;
        }).join('');
        nsHtml = `<ul class="nt-ns-liste">${items}</ul>`;
    }
    // Admin/Stufenleitung: Kurs anklickbar → Anwesenheitsdialog der Klausur (z.B. Entschuldigungen nachtragen)
    const nr  = k.klausur_nr > 1 ? ` (Nr. ${k.klausur_nr})` : '';
    const tag = hatRolle('admin', 'stufenleitung')
        ? `<button type="button" class="klausur-tag klausur-tag-klickbar btn-nt-klausur-anwesenheit" data-klausur-id="${k.id}"
                   title="Anwesenheit und Entschuldigungen bearbeiten">${escHtml(k.kurs_anzeigename)}${nr}</button>`
        : `<span class="klausur-tag">${escHtml(k.kurs_anzeigename)}${nr}</span>`;
    return `<div class="nt-klausur-block">${tag}${nsHtml}</div>`;
}

function renderNachschreibterminFormular(el, vorhandener, nachSpeichern) {
    const istNeu = vorhandener === null;
    el.innerHTML = `
        <div class="nt-formular">
            <div class="formular-gruppe">
                <label>Datum</label>
                <input type="date" class="nt-datum" value="${vorhandener?.termin_datum ?? ''}">
            </div>
            <div class="formular-gruppe">
                <label>Uhrzeit</label>
                <input type="time" class="nt-uhrzeit" value="${vorhandener?.termin_uhrzeit ? vorhandener.termin_uhrzeit.substring(0,5) : ''}">
            </div>
            <div class="formular-gruppe">
                <label>Bemerkung</label>
                <input type="text" class="nt-bemerkung" value="${escHtml(vorhandener?.bemerkung ?? '')}">
            </div>
            <div class="formular-zeile">
                <button class="btn nt-speichern">${istNeu ? 'Anlegen' : 'Speichern'}</button>
                <button class="btn btn-sekundaer nt-abbrechen">Abbrechen</button>
            </div>
            <p class="nt-fehler fehler" style="display:none"></p>
        </div>
    `;

    el.querySelector('.nt-abbrechen').addEventListener('click', () => nachSpeichern());

    el.querySelector('.nt-speichern').addEventListener('click', async () => {
        const btn     = el.querySelector('.nt-speichern');
        const fehlerEl = el.querySelector('.nt-fehler');
        btn.disabled = true;
        fehlerEl.style.display = 'none';

        const body = {
            termin_datum:    el.querySelector('.nt-datum').value    || null,
            termin_uhrzeit:  el.querySelector('.nt-uhrzeit').value  || null,
            bemerkung:       el.querySelector('.nt-bemerkung').value || null,
        };

        try {
            if (istNeu) {
                await apiFetch('/nachschreibtermine', { method: 'POST', body: JSON.stringify(body) });
            } else {
                await apiFetch(`/nachschreibtermine/${vorhandener.id}`, { method: 'PUT', body: JSON.stringify(body) });
            }
            nachSpeichern();
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

/** Dialog „Klausuren verknüpfen“ für einen Nachschreibtermin. */
async function zeigeKlausurVerknuepfungDialog(termin, nachSpeichern) {
    const datum = termin.termin_datum ? formatDatum(termin.termin_datum) : 'ohne Datum';
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog dialog-verknuepfung">
            <h3>Klausuren verknüpfen</h3>
            <p class="dialog-kursname">Nachschreibtermin ${escHtml(datum)}${termin.termin_uhrzeit ? `, ${escHtml(termin.termin_uhrzeit.substring(0, 5))} Uhr` : ''}</p>
            <div class="vk-container"><p class="lade-text">Klausuren werden geladen…</p></div>
        </div>`;
    document.body.appendChild(overlay);
    schliessbar(overlay);

    const container = overlay.querySelector('.vk-container');
    try {
        const alleKlausuren = await apiFetch('/klausuren?nachschreiber=1');
        renderKlausurVerknuepfung(container, termin.id, alleKlausuren, termin.klausuren, () => {
            overlay.remove();
            nachSpeichern();
        }, () => overlay.remove());
    } catch (err) {
        container.innerHTML = `<p class="fehler">${escHtml(err.message)}</p>
            <div class="dialog-aktionen"><button class="btn btn-sekundaer" id="vk-zu">Schließen</button></div>`;
        container.querySelector('#vk-zu').addEventListener('click', () => overlay.remove());
    }
}

function renderKlausurVerknuepfung(el, ntId, alleKlausuren, bereitsVerknuepft, nachSpeichern, nachAbbrechen = nachSpeichern) {
    const bereitsIds  = new Set(bereitsVerknuepft.map(k => k.id));
    const ausgewaehlt = new Set(bereitsIds);

    // Berechnet Konflikte: Schlüssel aller Nachschreiber*innen, die in >1 gewählter Klausur fehlten
    function berechneKonflikte() {
        const schuelerKlausuren = {}; // key → Set of klausur_ids
        for (const k of alleKlausuren) {
            if (!ausgewaehlt.has(k.id)) continue;
            for (const ns of (k.nachschreiber ?? [])) {
                const key = nsKey(ns);
                (schuelerKlausuren[key] ??= new Set()).add(k.id);
            }
        }
        return new Set(
            Object.entries(schuelerKlausuren)
                .filter(([, ids]) => ids.size > 1)
                .map(([key]) => key)
        );
    }

    function schuelerAnzeigename(ns) {
        const name = ns.nachname
            ? `${escHtml(ns.nachname)}, ${escHtml(ns.vorname ?? '')}`
            : parseZeigeNameRoh(ns.name_roh);
        return name + entschuldigungsBadge(ns.entschuldigt);
    }

    // Zusammenfassung und Konflikt-Hervorhebungen aktualisieren
    function aktualisiereAnzeige() {
        const konflikte = berechneKonflikte();

        // Gesamtzahl eindeutiger Nachschreiber*innen
        const alleKeys = new Set();
        for (const k of alleKlausuren) {
            if (!ausgewaehlt.has(k.id)) continue;
            for (const ns of (k.nachschreiber ?? [])) alleKeys.add(nsKey(ns));
        }

        const summaryEl = el.querySelector('.vk-summary');
        if (alleKeys.size === 0) {
            summaryEl.innerHTML = '<span class="hinweis">Keine Nachschreiber*innen ausgewählt.</span>';
        } else if (konflikte.size === 0) {
            summaryEl.innerHTML =
                `<span class="ok-text">${alleKeys.size} Nachschreiber*in(nen) ausgewählt</span>`;
        } else {
            summaryEl.innerHTML =
                `<span class="warn-text">${alleKeys.size} Nachschreiber*in(nen) ausgewählt – `
                + `${konflikte.size} Konflikt(e): dieselbe Person in mehreren Klausuren</span>`;
        }

        // Namens-Spans ein-/ausblenden Konfliktfarbe
        el.querySelectorAll('.vk-schueler').forEach(span => {
            span.classList.toggle('vk-konflikt', konflikte.has(span.dataset.key));
        });

        el.dataset.hatKonflikte = konflikte.size > 0 ? '1' : '0';
    }

    // Filter: Quartal (Schuljahr + Quartal) und „anderweitig verknüpfte ausblenden“, beides in localStorage gemerkt
    const quartalSchluessel = k => k.quartal ? `${k.schuljahr}|${k.quartal}` : 'ohne';
    const quartale = [...new Set(alleKlausuren.filter(k => k.quartal).map(quartalSchluessel))].sort();
    const hatOhneQuartal = alleKlausuren.some(k => !k.quartal);
    const gemerktesQuartal = ladeEinstellung(EINSTELLUNG_VK_QUARTAL, 'alle');
    const quartalWahl = quartale.includes(gemerktesQuartal) || (gemerktesQuartal === 'ohne' && hatOhneQuartal)
        ? gemerktesQuartal : 'alle';
    const quartalOptionenHtml = [
        `<option value="alle">Alle Quartale</option>`,
        ...quartale.map(q => {
            const [schuljahr, nr] = q.split('|');
            return `<option value="${escHtml(q)}"${q === quartalWahl ? ' selected' : ''}>${quartalText(nr)} ${escHtml(schuljahr)}</option>`;
        }),
        hatOhneQuartal ? `<option value="ohne"${quartalWahl === 'ohne' ? ' selected' : ''}>Ohne Quartal</option>` : '',
    ].join('');
    const anderswoAusblenden = ladeEinstellung(EINSTELLUNG_VK_AUSBLENDEN, '0') === '1';

    // Andere Nachschreibtermine, mit denen eine Klausur schon verknüpft ist
    const andereTermine = k => (k.nachschreibtermine ?? []).filter(t => t.id !== ntId);

    // HTML bauen
    const zeilen = alleKlausuren.map(k => {
        const nachschreiber = k.nachschreiber ?? [];
        const datumStr = k.termin_datum ? formatDatum(k.termin_datum) : '';
        const dauerStr = k.dauer_minuten ? `${k.dauer_minuten} min` : '';
        const meta = [datumStr, dauerStr, k.quartal ? quartalText(k.quartal) : ''].filter(Boolean).join(', ');
        const anderswo = andereTermine(k);
        const anderswoHtml = anderswo.length > 0
            ? `<span class="vk-anderswo-hinweis">🔗 bereits verknüpft: ${anderswo.map(t => t.termin_datum ? formatDatum(t.termin_datum) : 'Termin ohne Datum').join(', ')}</span>`
            : '';
        const nsSpans = nachschreiber.map(ns => {
            const key = escHtml(nsKey(ns));
            return `<span class="vk-schueler" data-key="${key}">${schuelerAnzeigename(ns)}</span>`;
        });
        const nsHtml = nsSpans.length > 0
            ? nsSpans.join('<span class="vk-trenner"> · </span>')
            : '<span class="vk-keine-ns">–</span>';

        return `
        <label class="check-zeile vk-zeile${anderswo.length > 0 ? ' vk-anderswo' : ''}" data-quartal="${escHtml(quartalSchluessel(k))}">
            <input type="checkbox" value="${k.id}" ${bereitsIds.has(k.id) ? 'checked' : ''}>
            <span class="vk-kursblock">
                <span class="vk-kursname">${escHtml(k.kurs_anzeigename)}${k.klausur_nr > 1 ? ` <span class="klausur-nr">(Nr. ${k.klausur_nr})</span>` : ''}${meta ? ` <span class="hinweis">– ${meta}</span>` : ''}</span>
                ${anderswoHtml}
                <span class="vk-nachschreiber">${nsHtml}</span>
            </span>
        </label>`;
    }).join('');

    el.innerHTML = `
        <div class="nt-formular">
            <p class="vk-summary"></p>
            <div class="vk-filter">
                <label>Quartal <select class="vk-quartal">${quartalOptionenHtml}</select></label>
                <label class="vk-filter-check"><input type="checkbox" class="vk-anderswo-ausblenden"${anderswoAusblenden ? ' checked' : ''}>
                    Bereits mit anderen Terminen verknüpfte ausblenden</label>
            </div>
            <p><strong>Klausuren für diesen Nachschreibtermin:</strong></p>
            <div class="check-liste vk-liste">${zeilen || '<p class="hinweis">Keine Klausuren vorhanden.</p>'}<p class="hinweis vk-nichts-sichtbar versteckt">Keine Klausuren für diese Auswahl.</p></div>
            <div class="formular-zeile" style="margin-top:.75rem">
                <button class="btn nt-kl-speichern">Speichern</button>
                <button class="btn btn-sekundaer nt-kl-abbrechen">Abbrechen</button>
            </div>
            <p class="nt-fehler fehler" style="display:none"></p>
        </div>
    `;

    // Ausgewählte Klausuren bleiben immer sichtbar, damit nichts unbemerkt verknüpft bleibt
    function wendeFilterAn() {
        const quartal   = el.querySelector('.vk-quartal').value;
        const ausblenden = el.querySelector('.vk-anderswo-ausblenden').checked;
        let sichtbar = 0;
        el.querySelectorAll('.vk-zeile').forEach(zeile => {
            const gewaehlt = zeile.querySelector('input').checked;
            const passt = (quartal === 'alle' || zeile.dataset.quartal === quartal)
                && !(ausblenden && zeile.classList.contains('vk-anderswo'));
            zeile.classList.toggle('versteckt', !gewaehlt && !passt);
            if (gewaehlt || passt) sichtbar++;
        });
        el.querySelector('.vk-nichts-sichtbar').classList.toggle('versteckt', sichtbar > 0 || alleKlausuren.length === 0);
    }

    aktualisiereAnzeige();
    wendeFilterAn();

    el.querySelector('.vk-quartal').addEventListener('change', e => {
        speichereEinstellung(EINSTELLUNG_VK_QUARTAL, e.target.value);
        wendeFilterAn();
    });
    el.querySelector('.vk-anderswo-ausblenden').addEventListener('change', e => {
        speichereEinstellung(EINSTELLUNG_VK_AUSBLENDEN, e.target.checked ? '1' : '0');
        wendeFilterAn();
    });

    el.querySelectorAll('.vk-liste input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', () => {
            const id = parseInt(cb.value);
            cb.checked ? ausgewaehlt.add(id) : ausgewaehlt.delete(id);
            aktualisiereAnzeige();
        });
    });

    el.querySelector('.nt-kl-abbrechen').addEventListener('click', () => nachAbbrechen());

    el.querySelector('.nt-kl-speichern').addEventListener('click', async () => {
        const btn     = el.querySelector('.nt-kl-speichern');
        const fehlerEl = el.querySelector('.nt-fehler');

        if (el.dataset.hatKonflikte === '1') {
            if (!confirm(
                'Achtung: Es gibt Konflikte – dieselbe Nachschreiberin bzw. derselbe Nachschreiber '
                + 'erscheint in mehreren ausgewählten Klausuren.\n\nTrotzdem speichern?'
            )) return;
        }

        btn.disabled = true;
        fehlerEl.style.display = 'none';

        try {
            await apiFetch(`/nachschreibtermine/${ntId}/klausuren`, {
                method: 'POST',
                body: JSON.stringify({ klausur_ids: [...ausgewaehlt] }),
            });
            nachSpeichern();
        } catch (err) {
            fehlerEl.textContent = err.message;
            fehlerEl.style.display = '';
            btn.disabled = false;
        }
    });
}

// ---------------------------------------------------------------------------
// Hilfs­funktionen
// ---------------------------------------------------------------------------

/** „3. Quartal“ */
function quartalText(q) {
    return `${parseInt(q)}. Quartal`;
}

/**
 * <option>-Liste für die Quartal-Auswahl einer Klausur: im 1. Halbjahr Quartal 1/2, im 2. Halbjahr 3/4
 * (ohne bekanntes Halbjahr alle vier). Ein bereits gesetzter Wert bleibt wählbar.
 */
function quartalOptionen(abschnitt, aktuell) {
    const a = parseInt(abschnitt);
    const moeglich = a === 1 || a === 2 ? [2 * a - 1, 2 * a] : [1, 2, 3, 4];
    const akt = parseInt(aktuell) || null;
    return `<option value="">– kein Quartal –</option>` + moeglich.map(q =>
        `<option value="${q}"${q === akt ? ' selected' : ''}>${quartalText(q)}</option>`).join('');
}

// Einstellungen im Browser merken (localStorage kann im Moodle-iframe gesperrt sein → dann eben nicht)
const EINSTELLUNG_VK_QUARTAL    = 'klausurplan.verknuepfung.quartal';
const EINSTELLUNG_VK_AUSBLENDEN = 'klausurplan.verknuepfung.anderswoAusblenden';

function ladeEinstellung(schluessel, standard) {
    try {
        return localStorage.getItem(schluessel) ?? standard;
    } catch {
        return standard;
    }
}

function speichereEinstellung(schluessel, wert) {
    try {
        localStorage.setItem(schluessel, wert);
    } catch {
        // ohne Speicher: Auswahl gilt nur bis zum Schließen
    }
}

/**
 * Ist der Klausurtermin vorbei? Ohne Uhrzeit gilt – wie im Cronjob – 12 Uhr.
 * Ohne Datum: nie.
 */
function klausurIstVorbei(k, jetzt = new Date()) {
    if (!k.termin_datum) return false;
    const zeit = (k.termin_uhrzeit || '12:00').substring(0, 5);
    return new Date(`${k.termin_datum}T${zeit}:00`) < jetzt;
}

/**
 * Anwesenheitsspalte der Klausurübersicht. Unterscheidet klar, ob noch Rückmeldungen
 * fehlen und ob alle anwesend waren:
 *   „–“ (noch nicht fällig) | „⏳ Rückmeldung fehlt“ | „⏳ 2 von 5 offen“ |
 *   „✓ alle anwesend“ | „✗ 1 von 5 gefehlt“
 * Erwartet die Felder schueler_anzahl, anwesenheit_erfasst, anwesenheit_fehlend, termin_datum, termin_uhrzeit.
 */
function renderAnwesenheitStatus(k) {
    const gesamt  = parseInt(k.schueler_anzahl) || 0;
    const erfasst = parseInt(k.anwesenheit_erfasst) || 0;
    const fehlend = parseInt(k.anwesenheit_fehlend) || 0;
    if (gesamt === 0) return '<span class="aw-status-offen">–</span>';

    // Offene Entschuldigungen nur für die, die entschuldigen dürfen (Admin/Stufenleitung)
    const entschOffen = hatRolle('admin', 'stufenleitung') ? (parseInt(k.entschuldigung_offen) || 0) : 0;
    const entschText  = entschOffen > 0
        ? `<br><small class="aw-status-entsch" title="Für ${entschOffen} fehlende Prüflinge ist noch nicht entschieden, ob entschuldigt">❔ ${entschOffen} ${entschOffen === 1 ? 'Entschuldigung' : 'Entschuldigungen'} offen</small>`
        : '';
    const fehltText = fehlend > 0
        ? `<span class="aw-status-fehlt" title="${fehlend} von ${gesamt} Prüflingen haben gefehlt">✗ ${fehlend} von ${gesamt} gefehlt</span>${entschText}`
        : '';

    if (erfasst >= gesamt) {
        return fehltText || `<span class="aw-status-voll" title="Alle ${gesamt} Prüflinge waren anwesend">✓ alle anwesend</span>`;
    }
    if (erfasst === 0) {
        return klausurIstVorbei(k)
            ? '<span class="aw-status-teil" title="Die Lehrkraft hat die Anwesenheit noch nicht eingetragen">⏳ Rückmeldung fehlt</span>'
            : '<span class="aw-status-offen" title="Die Klausur hat noch nicht stattgefunden">–</span>';
    }
    const offen = gesamt - erfasst;
    return `<span class="aw-status-teil" title="Für ${offen} von ${gesamt} Prüflingen fehlt die Rückmeldung">⏳ ${offen} von ${gesamt} offen</span>`
        + (fehltText ? `<br>${fehltText}` : '');
}

/** YYYY-MM-DD → TT.MM.JJJJ */
function formatDatum(str) {
    if (!str) return '–';
    const [y, m, d] = str.split('-');
    return `${d}.${m}.${y}`;
}

/**
 * Parst einen name_roh-Wert für die Anzeige und gibt "Nachname, Vorname" zurück.
 * Formate: "Nachname|Vorname" (GOMSTH), "Nachname, Vorname" (manuelle Eingabe),
 *          "Vorname Nachname" (ohne Komma → erstes Wort = Vorname).
 */
function parseZeigeNameRoh(nameRoh) {
    const s = nameRoh ?? '';
    if (s.includes('|')) {
        const [n, v] = s.split('|');
        return `${escHtml(n.trim())}, ${escHtml((v ?? '').trim())}`;
    }
    if (s.includes(',')) {
        const i = s.indexOf(',');
        return `${escHtml(s.substring(0, i).trim())}, ${escHtml(s.substring(i + 1).trim())}`;
    }
    const j = s.indexOf(' ');
    if (j > 0) {
        return `${escHtml(s.substring(j + 1).trim())}, ${escHtml(s.substring(0, j).trim())}`;
    }
    return escHtml(s);
}

function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** "Nachname, Vorname" – ohne Komma, wenn kein Vorname hinterlegt ist (z.B. externe Lehrkraft ohne Vornamen). */
function nameKommaFormat(nachname, vorname) {
    const n = escHtml(nachname ?? '');
    const v = (vorname ?? '').trim();
    return v ? `${n}, ${escHtml(v)}` : n;
}

/** Kleiner Warnhinweis, wenn keine E-Mail-Adresse hinterlegt ist (z.B. an einer Lehrkraft in einer Liste). */
function emailFehltHinweis(email) {
    return email ? '' : ' <span class="fehlend" title="Keine E-Mail-Adresse hinterlegt – kann keine Anwesenheits-Mails erhalten">✉️ fehlt</span>';
}

// ---------------------------------------------------------------------------
// View: Administration (nur Admin)
// ---------------------------------------------------------------------------

async function viewAdmin(el) {
    if (!hatRolle('admin')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = `
        <h2>Administration</h2>
        <div class="karte">
            <h3>Benutzerverwaltung</h3>
            <p>Rollen und Stufenzuordnungen der angemeldeten Nutzer*innen verwalten.</p>
            <div id="benutzer-container"></div>
        </div>
        <div class="karte">
            <h3>Moodle-Nutzer synchronisieren</h3>
            <p>
                Liest alle aktiven Nutzer*innen aus Moodle und aktualisiert
                die lokale Benutzertabelle (Namen, E-Mail-Adressen, Kürzel).
                Bereits zugewiesene Rollen werden nicht verändert.
            </p>
            <button id="sync-btn" class="btn">Jetzt synchronisieren</button>
            <div id="sync-ergebnis" style="margin-top: 1rem;"></div>
        </div>
        <div class="karte">
            <h3>Fächerbezeichnungen</h3>
            <p>Zuordnung von Fachkürzeln (wie in den Leistungsdaten) zu lesbaren Bezeichnungen.</p>
            <div id="faecher-container"></div>
        </div>
    `;

    el.querySelector('#sync-btn').addEventListener('click', async () => {
        const btn      = el.querySelector('#sync-btn');
        const ergebnis = el.querySelector('#sync-ergebnis');
        btn.disabled   = true;
        btn.textContent = 'Synchronisiere…';
        ergebnis.innerHTML = '';

        try {
            const res = await apiFetch('/admin/moodle-sync', { method: 'POST' });
            ergebnis.innerHTML = `
                <div class="hinweis-box hinweis-ok">
                    Synchronisation abgeschlossen:
                    <strong>${res.neu}</strong> neue Nutzer*innen,
                    <strong>${res.aktualisiert}</strong> aktualisiert,
                    <strong>${res.geloescht}</strong> gelöscht,
                    <strong>${res.gesamt}</strong> gesamt verarbeitet.
                </div>`;
            // Benutzertabelle still aktualisieren – kein Flackern, kein Scroll-Sprung
            await ladeBenutzerAbschnitt(el, { stille: true });
        } catch (err) {
            ergebnis.innerHTML = `<p class="fehler">Fehler: ${escHtml(err.message)}</p>`;
        } finally {
            btn.disabled    = false;
            btn.textContent = 'Jetzt synchronisieren';
        }
    });

    // Benutzer- und Fächerliste laden
    await Promise.all([
        ladeBenutzerAbschnitt(el),
        ladeFaecherAbschnitt(el),
    ]);
}

async function ladeFaecherAbschnitt(el) {
    const container = el.querySelector('#faecher-container');
    container.innerHTML = '<p class="lade-text">Wird geladen…</p>';

    let faecher;
    try {
        faecher = await apiFetch('/admin/faecher');
    } catch (err) {
        container.innerHTML = `<p class="fehler">${escHtml(err.message)}</p>`;
        return;
    }

    const zeilen = faecher.map(f => `
        <tr data-kuerzel="${escHtml(f.kuerzel)}">
            <td class="fach-kuerzel-zelle">${escHtml(f.kuerzel)}</td>
            <td>
                <input type="text" class="fach-bezeichnung-input" value="${escHtml(f.bezeichnung)}"
                       style="width:100%;max-width:260px;padding:.25rem .4rem;border:1px solid #ccc;border-radius:3px;font-size:.875rem">
            </td>
            <td>
                <button class="btn btn-klein btn-fach-speichern">Speichern</button>
                <span class="fach-ok" style="display:none;color:#27ae60;font-size:.8rem;margin-left:.4rem">✓</span>
                <button class="btn-icon btn-icon-gefahr btn-fach-loeschen" style="margin-left:.25rem" title="Löschen">🗑️</button>
            </td>
        </tr>`).join('');

    container.innerHTML = `
        <div class="tabelle-wrapper" style="margin-bottom:.75rem">
            <table class="data-tabelle">
                <thead><tr><th>Kürzel</th><th>Bezeichnung</th><th></th></tr></thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>
        <details class="fach-neu-details">
            <summary style="cursor:pointer;font-weight:600;font-size:.875rem">+ Neues Fach hinzufügen</summary>
            <div style="display:flex;gap:.5rem;align-items:flex-end;margin-top:.5rem;flex-wrap:wrap">
                <div>
                    <label style="display:block;font-size:.8rem;margin-bottom:.2rem">Kürzel</label>
                    <input type="text" id="fach-neu-kuerzel" placeholder="z.B. PS" maxlength="10"
                           style="width:80px;padding:.3rem .4rem;border:1px solid #ccc;border-radius:3px;font-size:.875rem">
                </div>
                <div>
                    <label style="display:block;font-size:.8rem;margin-bottom:.2rem">Bezeichnung</label>
                    <input type="text" id="fach-neu-bezeichnung" placeholder="z.B. Psychologie" maxlength="100"
                           style="width:200px;padding:.3rem .4rem;border:1px solid #ccc;border-radius:3px;font-size:.875rem">
                </div>
                <button class="btn" id="fach-neu-btn">Hinzufügen</button>
                <span id="fach-neu-info" style="font-size:.85rem"></span>
            </div>
        </details>`;

    container.querySelectorAll('.btn-fach-speichern').forEach(btn => {
        btn.addEventListener('click', async () => {
            const tr          = btn.closest('tr');
            const kuerzel     = tr.dataset.kuerzel;
            const bezeichnung = tr.querySelector('.fach-bezeichnung-input').value.trim();
            const okEl        = tr.querySelector('.fach-ok');
            if (!bezeichnung) return;

            btn.disabled = true;
            try {
                await apiFetch(`/admin/faecher/${encodeURIComponent(kuerzel)}`, {
                    method: 'PUT',
                    body:   JSON.stringify({ bezeichnung }),
                });
                okEl.style.display = '';
                setTimeout(() => { okEl.style.display = 'none'; }, 2000);
            } catch (err) {
                alert(`Fehler: ${err.message}`);
            } finally {
                btn.disabled = false;
            }
        });
    });

    container.querySelectorAll('.btn-fach-loeschen').forEach(btn => {
        btn.addEventListener('click', async () => {
            const tr      = btn.closest('tr');
            const kuerzel = tr.dataset.kuerzel;
            if (!confirm(`Fach „${kuerzel}" wirklich löschen?`)) return;
            btn.disabled = true;
            try {
                await apiFetch(`/admin/faecher/${encodeURIComponent(kuerzel)}`, { method: 'DELETE' });
                tr.remove();
            } catch (err) {
                alert(`Fehler: ${err.message}`);
                btn.disabled = false;
            }
        });
    });

    container.querySelector('#fach-neu-btn').addEventListener('click', async () => {
        const kuerzelInput     = container.querySelector('#fach-neu-kuerzel');
        const bezeichnungInput = container.querySelector('#fach-neu-bezeichnung');
        const infoEl           = container.querySelector('#fach-neu-info');
        const kuerzel          = kuerzelInput.value.trim().toUpperCase();
        const bezeichnung      = bezeichnungInput.value.trim();
        if (!kuerzel || !bezeichnung) {
            infoEl.style.color = '#c0392b';
            infoEl.textContent = 'Kürzel und Bezeichnung erforderlich.';
            return;
        }

        try {
            await apiFetch('/admin/faecher', {
                method: 'POST',
                body:   JSON.stringify({ kuerzel, bezeichnung }),
            });
            infoEl.style.color  = '#27ae60';
            infoEl.textContent  = `✓ „${kuerzel}" hinzugefügt.`;
            kuerzelInput.value  = '';
            bezeichnungInput.value = '';
            // Tabelle neu laden
            await ladeFaecherAbschnitt(document);
        } catch (err) {
            infoEl.style.color = '#c0392b';
            infoEl.textContent = err.message;
        }
    });
}

// ---------------------------------------------------------------------------
// View: Schüler*innen
// ---------------------------------------------------------------------------

async function viewSchueler(el) {
    if (!hatRolle('schueler')) {
        el.innerHTML = '<p class="fehler">Kein Zugriff.</p>';
        return;
    }

    el.innerHTML = '<p class="lade-text">Klausurtermine werden geladen…</p>';

    let klausuren, nachschreibtermine;
    try {
        [klausuren, nachschreibtermine] = await Promise.all([
            apiFetch('/schueler/meine-klausuren'),
            apiFetch('/schueler/meine-nachschreibtermine'),
        ]);
    } catch (err) {
        el.innerHTML = `<p class="fehler">Fehler: ${escHtml(err.message)}</p>`;
        return;
    }

    const klausurenHtml = klausuren.length === 0
        ? '<div class="karte"><p>Es wurden noch keine Klausurtermine für dich eingetragen.</p></div>'
        : `<div class="karte" style="padding:0;overflow:hidden">
            <div class="tabelle-wrapper">
                <table class="data-tabelle">
                    <thead>
                        <tr>
                            <th>Kurs</th>
                            <th>Datum</th>
                            <th>Uhrzeit</th>
                            <th>Dauer</th>
                        </tr>
                    </thead>
                    <tbody>${klausuren.map(k => {
                        const datum   = k.termin_datum   ? formatDatum(k.termin_datum)      : '<span class="fehlend">–</span>';
                        const uhrzeit = k.termin_uhrzeit ? k.termin_uhrzeit.substring(0, 5) : '–';
                        const dauer   = k.dauer_minuten  ? `${k.dauer_minuten} min`         : '–';
                        const nr      = k.klausur_nr > 1 ? ` <span class="klausur-nr">(Nr. ${k.klausur_nr})</span>` : '';
                        return `
                        <tr${!k.termin_datum ? ' class="fehlend"' : ''}>
                            <td>${escHtml(k.kurs_anzeigename)}${nr}</td>
                            <td>${datum}</td>
                            <td>${uhrzeit}</td>
                            <td>${dauer}</td>
                        </tr>`;
                    }).join('')}</tbody>
                </table>
            </div>
        </div>`;

    const ntHtml = nachschreibtermine.length === 0 ? '' : `
        <h2>Meine Nachschreibtermine</h2>
        <div class="karte" style="padding:0;overflow:hidden">
            <div class="tabelle-wrapper">
                <table class="data-tabelle">
                    <thead>
                        <tr>
                            <th>Kurs</th>
                            <th>Datum</th>
                            <th>Uhrzeit</th>
                            <th>Bemerkung</th>
                        </tr>
                    </thead>
                    <tbody>${nachschreibtermine.map(nt => {
                        const datum   = nt.termin_datum   ? formatDatum(nt.termin_datum)      : '<span class="fehlend">–</span>';
                        const uhrzeit = nt.termin_uhrzeit ? nt.termin_uhrzeit.substring(0, 5) : '–';
                        return `
                        <tr${!nt.termin_datum ? ' class="fehlend"' : ''}>
                            <td>${escHtml(nt.kurs_anzeigename)}</td>
                            <td>${datum}</td>
                            <td>${uhrzeit}</td>
                            <td>${nt.bemerkung ? escHtml(nt.bemerkung) : '–'}</td>
                        </tr>`;
                    }).join('')}</tbody>
                </table>
            </div>
        </div>`;

    el.innerHTML = `<h2>Meine Klausuren</h2>${klausurenHtml}${ntHtml}`;
}

// ---------------------------------------------------------------------------
// Nachschreib-Anwesenheit Dialog
// ---------------------------------------------------------------------------

async function zeigeNachschreibAnwesenheitDialog(termin) {
    const datumStr = termin.termin_datum ? formatDatum(termin.termin_datum) : '–';
    const overlay  = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.innerHTML = `
        <div class="dialog dialog-anwesenheit">
            <h3>Anwesenheit Nachschreibtermin</h3>
            <p class="dialog-kursname">${datumStr}</p>
            <div id="ns-aw-inhalt"><p class="lade-text">Wird geladen…</p></div>
            <div class="dialog-aktionen" style="margin-top:.75rem">
                <button class="btn" id="ns-aw-speichern" disabled>Speichern</button>
                <button class="btn btn-sekundaer" id="ns-aw-schliessen">Schließen</button>
            </div>
            <p id="ns-aw-fehler" class="fehler" style="display:none"></p>
            <p id="ns-aw-ok" class="ok-text" style="display:none"></p>
        </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('#ns-aw-schliessen').addEventListener('click', () => overlay.remove());
    schliessbar(overlay);

    let eintraege = [];
    try {
        eintraege = await apiFetch(`/nachschreib-anwesenheit/${termin.id}`);
    } catch (err) {
        overlay.querySelector('#ns-aw-inhalt').innerHTML = `<p class="fehler">${escHtml(err.message)}</p>`;
        return;
    }

    if (eintraege.length === 0) {
        overlay.querySelector('#ns-aw-inhalt').innerHTML =
            '<p class="hinweis">Keine Nachschreiber*innen für diesen Termin.</p>';
        return;
    }

    const status = {};
    for (const e of eintraege) {
        status[e.kurs_schueler_id] = { status: e.status, kommentar: e.kommentar ?? '' };
    }

    const zeilen = eintraege.map(e => {
        const name = e.nachname
            ? `${escHtml(e.nachname)}, ${escHtml(e.vorname ?? '')}`
            : parseZeigeNameRoh(e.name_roh);
        const kursTag = e.kurs_anzeigename
            ? ` <span class="klausur-tag" style="font-size:.75rem">${escHtml(e.kurs_anzeigename)}</span>`
            : '';
        return `
        <tr class="aw-zeile" data-id="${e.kurs_schueler_id}">
            <td>${name}${kursTag}</td>
            <td class="td-status">
                <div class="status-gruppe">
                    <button type="button" class="btn-status ${e.status === 'anwesend'   ? 'aktiv status-anwesend'   : ''}" data-status="anwesend">Anwesend</button>
                    <button type="button" class="btn-status ${e.status === 'fehlend'    ? 'aktiv status-fehlend'    : ''}" data-status="fehlend">Fehlend</button>
                    <button type="button" class="btn-status ${e.status === 'ausstehend' ? 'aktiv status-ausstehend' : ''}" data-status="ausstehend">?</button>
                </div>
            </td>
            <td>
                <input type="text" class="aw-kommentar" placeholder="Kommentar" value="${escHtml(e.kommentar ?? '')}"
                       style="width:100%;max-width:200px;padding:.25rem .4rem;border:1px solid #ccc;border-radius:3px;font-size:.875rem">
            </td>
        </tr>`;
    }).join('');

    overlay.querySelector('#ns-aw-inhalt').innerHTML = `
        <div style="margin-bottom:.5rem">
            <button class="btn btn-klein btn-sekundaer" id="ns-alle-anwesend">Alle anwesend</button>
        </div>
        <div class="tabelle-wrapper aw-tabelle-wrapper">
            <table class="aw-tabelle">
                <thead><tr><th>Name</th><th>Status</th><th>Kommentar</th></tr></thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>`;

    overlay.querySelector('#ns-aw-speichern').disabled = false;

    overlay.querySelector('#ns-alle-anwesend').addEventListener('click', () => {
        overlay.querySelectorAll('.aw-zeile').forEach(z => setzeStatus(z, 'anwesend', status));
    });

    overlay.querySelectorAll('.btn-status').forEach(btn => {
        btn.addEventListener('click', () => setzeStatus(btn.closest('.aw-zeile'), btn.dataset.status, status));
    });

    overlay.querySelectorAll('.aw-kommentar').forEach(input => {
        input.addEventListener('input', () => {
            status[parseInt(input.closest('.aw-zeile').dataset.id)].kommentar = input.value;
        });
    });

    overlay.querySelector('#ns-aw-speichern').addEventListener('click', async () => {
        const btn      = overlay.querySelector('#ns-aw-speichern');
        const fehlerEl = overlay.querySelector('#ns-aw-fehler');
        const okEl     = overlay.querySelector('#ns-aw-ok');
        btn.disabled   = true;
        fehlerEl.style.display = okEl.style.display = 'none';

        const payload = Object.entries(status).map(([id, s]) => ({
            kurs_schueler_id: parseInt(id),
            status:           s.status,
            kommentar:        s.kommentar || '',
        }));

        try {
            const res = await apiFetch(`/nachschreib-anwesenheit/${termin.id}`, {
                method: 'POST',
                body:   JSON.stringify(payload),
            });
            okEl.textContent   = `✓ ${res.gespeichert} Eintrag/Einträge gespeichert.`;
            okEl.style.display = '';
        } catch (err) {
            fehlerEl.textContent   = err.message;
            fehlerEl.style.display = '';
        } finally {
            btn.disabled = false;
        }
    });
}

// ---------------------------------------------------------------------------
// Admin: Benutzerverwaltung (Rollenzuweisung)
// ---------------------------------------------------------------------------

async function ladeBenutzerAbschnitt(el, { stille = false } = {}) {
    const container = el.querySelector('#benutzer-container');
    if (!stille) {
        container.innerHTML = '<p class="lade-text">Wird geladen…</p>';
    }

    const benutzer = await apiFetch('/admin/benutzer');

    if (benutzer.length === 0) {
        container.innerHTML = '<p>Keine Benutzer*innen gefunden.</p>';
        return;
    }

    const zeilen = benutzer.map(b => {
        const rArr   = b.rollen ?? [];
        const badges = rArr.length
            ? rArr.map(r => `<span class="rolle-badge rolle-${r}">${r}</span>`).join(' ')
            : '<span class="fehlend">–</span>';
        // Externe Lehrkräfte haben kein Moodle-Konto und können keine Rollen erhalten
        const extern = b.extern == 1;
        return `
        <tr data-id="${b.id}">
            <td>${nameKommaFormat(b.nachname, b.vorname)}${extern ? ' <small>(extern)</small>' : ''}</td>
            <td class="td-rollen">${badges}</td>
            <td>
                ${extern ? '' : `<button class="btn-icon btn-rollen-bearbeiten"
                        data-id="${b.id}" title="Rollen bearbeiten">✏️</button>`}
            </td>
        </tr>`;
    }).join('');

    container.innerHTML = `
        <div class="tabelle-wrapper">
            <table class="data-tabelle">
                <thead><tr><th>Name</th><th>Rollen</th><th></th></tr></thead>
                <tbody>${zeilen}</tbody>
            </table>
        </div>`;

    container.querySelectorAll('.btn-rollen-bearbeiten').forEach(btn => {
        btn.addEventListener('click', async () => {
            const bid  = parseInt(btn.dataset.id);
            const row  = container.querySelector(`tr[data-id="${bid}"]`);
            const b    = benutzer.find(x => x.id === bid);
            const rArr = b.rollen ?? [];

            const ichSelbst = bid === window.KLAUSURPLAN_ME_ID;

            const rollenZeilen = ['admin', 'stufenleitung', 'lehrkraft'].map(r => {
                const checked  = rArr.includes(r) ? 'checked' : '';
                // lehrkraft ist immer aktiv (Nutzer sind Lehrkräfte)
                // admin kann sich selbst nicht entziehen
                const disabled = (r === 'lehrkraft' || (r === 'admin' && ichSelbst)) ? 'disabled' : '';
                const hinweis  = r === 'lehrkraft'             ? ' <span style="color:#888;font-size:.8em">(immer)</span>'
                               : r === 'admin' && ichSelbst    ? ' <span style="color:#888;font-size:.8em">(eigene Rolle)</span>'
                               : '';
                return `
                <label style="display:flex;align-items:center;gap:.5rem;margin-bottom:.4rem">
                    <input type="checkbox" class="cb-rolle" value="${r}" ${checked} ${disabled}>
                    ${r}${hinweis}
                </label>`;
            }).join('');

            const overlay = document.createElement('div');
            overlay.className = 'dialog-overlay';
            overlay.innerHTML = `
                <div class="dialog">
                    <h3>Rollen: ${escHtml(b.vorname)} ${escHtml(b.nachname)}</h3>
                    <div class="formular-gruppe">
                        ${rollenZeilen}
                    </div>
                    <p class="hinweis" id="sl-stufen-hinweis" style="${rArr.includes('stufenleitung') ? '' : 'display:none'}">
                        Für welche Stufen eine Stufenleitung zuständig ist, verwaltet sie selbst
                        (auf der Übersichtsseite unter „Meine Stufen“ und automatisch beim Import).
                    </p>
                    <div class="dialog-aktionen">
                        <button class="btn" id="rollen-speichern">Speichern</button>
                        <button class="btn btn-sekundaer" id="rollen-abbrechen">Abbrechen</button>
                    </div>
                    <p id="rollen-fehler" class="fehler" style="display:none"></p>
                </div>`;
            document.body.appendChild(overlay);
            schliessbar(overlay);
            overlay.querySelector('#rollen-abbrechen').addEventListener('click', () => overlay.remove());

            // Hinweis zur Selbstverwaltung der Stufen nur bei aktiver Stufenleitung-Rolle
            overlay.querySelector('.cb-rolle[value="stufenleitung"]').addEventListener('change', e => {
                overlay.querySelector('#sl-stufen-hinweis').style.display = e.target.checked ? '' : 'none';
            });

            overlay.querySelector('#rollen-speichern').addEventListener('click', async () => {
                const saveBtn  = overlay.querySelector('#rollen-speichern');
                const fehlerEl = overlay.querySelector('#rollen-fehler');
                saveBtn.disabled = true;
                fehlerEl.style.display = 'none';

                // Disabled checkboxes liefert der Browser nicht als :checked → Wert aus dem HTML-Attribut lesen
                const neueRollen = [...overlay.querySelectorAll('.cb-rolle')].filter(cb =>
                    cb.disabled ? cb.hasAttribute('checked') : cb.checked
                ).map(cb => cb.value);
                try {
                    await apiFetch(`/admin/benutzer/${bid}/rollen`, {
                        method: 'POST',
                        body: JSON.stringify({ rollen: neueRollen }),
                    });
                    b.rollen = neueRollen;
                    const badges = neueRollen.length
                        ? neueRollen.map(r => `<span class="rolle-badge rolle-${r}">${r}</span>`).join(' ')
                        : '<span class="fehlend">–</span>';
                    row.querySelector('.td-rollen').innerHTML = badges;
                    overlay.remove();
                } catch (err) {
                    fehlerEl.textContent   = err.message;
                    fehlerEl.style.display = '';
                    saveBtn.disabled = false;
                }
            });
        });
    });
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

render();
pruefeDatenbankUpdate();
