// Einstellungen, Netz, Laden und Speichern über GitHub (aus dem Buchregister übernommen)
'use strict';
var SPEICHER = 'rezepte:';
var DATEN_REPO = 'edjasrepos/rezepte-daten';
var MODELLE = [
  ['gemini-helium', 'Gemini Helium (empfohlen)'],
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen (Ausweichmodell)'],
  ['gemini-3.5-flash', 'Gemini 3.5 Flash (langsam)']
];
var WARNTAGE = 30;
function lies(name) { try { return localStorage.getItem(SPEICHER + name) || ''; } catch (e) { return ''; } }
function schreib(name, wert) {
  if (wert) localStorage.setItem(SPEICHER + name, wert); else localStorage.removeItem(SPEICHER + name);
}
function modell() {
  var m = lies('modell');
  return MODELLE.some(function (x) { return x[0] === m; }) ? m : MODELLE[0][0];
}
// ganze Tage bis zum eingetragenen Ablaufdatum (JJJJ-MM-TT), null ohne Datum
function tageBisAblauf(datum) {
  var t = /^(\d{4})-(\d\d)-(\d\d)$/.exec(datum);
  if (!t) return null;
  var h = new Date();
  return Math.round((Date.UTC(+t[1], t[2] - 1, +t[3]) - Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())) / 864e5);
}

// ---------- Netz ----------
// Fehler tragen nur eigene Texte, nie Schlüssel oder rohe Antworten.
// senden: Inhalt; opt: { methode (sonst PUT), zeit (ms), signal (Abbruch durch den Nutzer) }
var Netz = { offen: 0, zuletzt: 0 }; // laufende Anfragen: solange lädt sich die App nicht selbst neu
function hole(url, kopf, senden, opt) {
  Netz.offen++;
  opt = opt || {};
  var abbruch = new AbortController(), ab = function () { abbruch.abort(); };
  var uhr = setTimeout(ab, opt.zeit || (senden ? 60000 : 20000));
  if (opt.signal) { if (opt.signal.aborted) ab(); opt.signal.addEventListener('abort', ab); }
  var o = { headers: kopf, cache: 'no-store', signal: abbruch.signal };
  if (senden) { o.method = opt.methode || 'PUT'; o.body = JSON.stringify(senden); }
  return fetch(url, o)
    .then(function (r) { return r.text().then(function (t) { return { status: r.status, ok: r.ok, json: alsJson(t) }; }); })
    .catch(function () { throw fehler('netz', 'keine Verbindung'); }) // auch wenn die Antwort mittendrin abreißt
    .finally(function () { Netz.offen--; Netz.zuletzt = Date.now(); clearTimeout(uhr); if (opt.signal) opt.signal.removeEventListener('abort', ab); });
}
function alsJson(t) { try { return JSON.parse(t); } catch (e) { return null; } }
function bytesInBase64(b) {
  var s = '';
  for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return btoa(s);
}
function fehler(art, text) { var e = new Error(text); e.art = art; return e; }

// ---------- Rezepte laden und speichern (GitHub, daten/rezepte.json) ----------
// Nichts davon bleibt auf dem Gerät. jeder Eintrag wird einzeln gespeichert (ein Commit). GitHub nimmt eine Änderung nur mit
// der SHA des letzten Stands an; hat ein anderes Gerät inzwischen gespeichert, wird neu geladen, nur das eigene Buch
// eingesetzt und noch einmal geschrieben. Wurde dasselbe Buch geändert, wird nie still überschrieben (art 'konflikt').
// o: { datei, dies: Bezeichnung in Meldungen, name(buch): Text im Verlauf, pruefe(buch): Eintrag brauchbar?, darfFehlen: Datei entsteht beim ersten Speichern }
function macheSpeicher(o) {
  var API = 'https://api.github.com/repos/' + DATEN_REPO + '/', DATEI = API + 'contents/' + o.datei, KAPUTT = o.datei.split('/').pop() + ' ist beschädigt';
  var VERSUCHE = 4;
  var stand = null;                    // { sha, eintraege }
  var reihe = Promise.resolve();       // Änderungen nacheinander
  var eigene = {};                     // id → geaendert_am eigener Fassungen, bei denen unklar blieb, ob sie ankamen

  function kopf(art) { return { Authorization: 'Bearer ' + lies('pat'), Accept: art || 'application/vnd.github+json' }; }
  function pruefe(a) {
    if (a.status === 401) throw fehler('zugang', 'PAT ungültig oder abgelaufen');
    if (a.status === 429 || (a.status === 403 && /rate limit/i.test(a.json && a.json.message))) throw fehler('grenze', 'GitHub bremst gerade, später noch einmal');
    if (a.status === 403) throw fehler('zugang', 'Zugriff verweigert (Rechte des PAT prüfen: Contents)');
    if (a.status === 404) throw fehler('zugang', 'Datei nicht gefunden – gilt der PAT für rezepte-daten?');
    if (!a.ok) throw fehler('github', 'GitHub antwortet mit Fehler ' + a.status);
    return a.json;
  }
  function ausBase64(t) {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(t.replace(/\s/g, '')), function (c) { return c.charCodeAt(0); }));
  }
  function inBase64(t) { return bytesInBase64(new TextEncoder().encode(t)); }
  // eine Zeile je Buch: klein, und im Verlauf sieht man, welches Buch sich geändert hat
  function alsText(eintraege) { return eintraege.length ? '[\n' + eintraege.map(function (b) { return JSON.stringify(b); }).join(',\n') + '\n]\n' : '[]\n'; }
  // Beschädigte Datei nie annehmen, sonst würde das nächste Speichern sie überschreiben
  function gueltig(l) {
    var ids = {};
    return Array.isArray(l) && l.every(function (b) {
      if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !b.id || ids['_' + b.id]) return false;
      return ids['_' + b.id] = true;
    });
  }
  function holeStand() {
    if (!lies('pat')) return Promise.reject(fehler('zugang', 'kein PAT gespeichert'));
    return hole(DATEI, kopf()).then(function (a) { return o.darfFehlen && a.status === 404 ? null : pruefe(a); }).then(function (d) {
      if (!d && o.darfFehlen) return { sha: null, eintraege: [] };
      if (!d || typeof d.sha !== 'string') throw fehler('daten', 'Antwort von GitHub unvollständig');
      if (d.encoding === 'base64') {
        try { return { sha: d.sha, eintraege: JSON.parse(ausBase64(d.content)) }; } catch (e) { throw fehler('daten', KAPUTT); }
      }
      // über 1 MB liefert GitHub den Inhalt nur über die Blob-Adresse
      return hole(API + 'git/blobs/' + d.sha, kopf('application/vnd.github.raw+json')).then(pruefe).then(function (l) { return { sha: d.sha, eintraege: l }; });
    }).then(function (s) {
      if (!gueltig(s.eintraege) || !s.eintraege.every(o.pruefe || Boolean)) throw fehler('daten', KAPUTT);
      return s;
    });
  }
  function lade() { return holeStand().then(function (s) { stand = s; return s.eintraege; }); }
  function sende(sha, eintraege, text) { var x = { message: text, content: inBase64(alsText(eintraege)) }; if (sha) x.sha = sha; return hole(DATEI, kopf(), x); }

  // id: Buch; basis: geaendert_am beim Öffnen (null = neues Buch); neu: Buch oder null zum Löschen
  function aendere(id, basis, neu, text) {
    var finde = function (l) { return l.find(function (b) { return b.id === id; }); };
    // Steht die eigene Änderung schon drin (Antwort ging verloren)? Nur nach einem unklaren Versuch von Belang.
    var steht = function (l) { var b = finde(l); return neu ? !!b && JSON.stringify(b) === JSON.stringify(neu) : !b; };
    function versuch(n, unklar) {
      if (unklar && steht(stand.eintraege)) return stand.eintraege;
      var alt = finde(stand.eintraege);
      if (!alt && basis !== null) {
        if (!neu) return stand.eintraege; // schon gelöscht
        throw fehler('konflikt', o.dies + ' wurde inzwischen auf einem anderen Gerät gelöscht. Nichts gespeichert.');
      }
      // Neues Buch schon da: derselbe Entwurf nach einem unklaren Abbruch noch einmal gespeichert (die id ist einmalig)
      if (alt && basis !== null && alt.geaendert_am !== basis && alt.geaendert_am !== eigene[id]) throw fehler('konflikt', o.dies + ' wurde inzwischen auf einem anderen Gerät geändert. Nichts gespeichert.');
      var liste = !neu ? stand.eintraege.filter(function (b) { return b.id !== id; })
        : alt ? stand.eintraege.map(function (b) { return b.id === id ? neu : b; }) : stand.eintraege.concat([neu]);
      return sende(stand.sha, liste, text).then(function (a) {
        if (a.ok && a.json && a.json.content && a.json.content.sha) { stand = { sha: a.json.content.sha, eintraege: liste }; return liste; }
        // 422: Die Datei hat inzwischen ein anderes Gerät angelegt (ohne SHA geschickt)
        if (a.status === 409 || (a.status === 422 && !stand.sha)) return nochmal(n, false, fehler('konflikt', 'Es wird gerade von mehreren Geräten gespeichert. Nichts gespeichert, bitte noch einmal.'));
        if (a.ok || a.status >= 500) return nochmal(n, true, fehler('github', 'GitHub antwortet nicht richtig. Nichts gespeichert.'));
        if (a.status === 403 && !/rate limit/i.test(a.json && a.json.message) || a.status === 404) throw fehler('zugang', 'Der PAT darf nicht schreiben (Contents: Read and write nötig). Nichts gespeichert.');
        pruefe(a);
      }, function () { return nochmal(n, true, fehler('netz', 'Keine Verbindung. Nichts gespeichert.')); });
    }
    function nochmal(n, unklar, letzter) {
      return new Promise(function (w) { setTimeout(w, n * 400); }).then(lade).catch(function (e) {
        if (unklar && neu) eigene[id] = neu.geaendert_am;
        if (unklar) throw fehler('unklar', 'Verbindung unterbrochen. Unklar, ob gespeichert wurde – bitte neu laden und nachsehen.');
        throw e;
      }).then(function () {
        if (unklar && steht(stand.eintraege)) return stand.eintraege;
        if (n >= VERSUCHE) throw letzter;
        return versuch(n + 1, unklar);
      });
    }
    var lauf = reihe.then(function () { return stand ? null : lade(); }).then(function () { return versuch(1, false); });
    reihe = lauf.catch(function () {});
    return lauf;
  }
  // geaendert_am muss sich bei jedem Speichern ändern, auch bei falsch gehender Uhr
  function zeit(vorher) {
    var t = new Date().toISOString();
    return t !== vorher ? t : new Date(Date.parse(t) + 1).toISOString();
  }

  return {
    werkzeug: { kopf: kopf, pruefe: pruefe, ausBase64: ausBase64, inBase64: inBase64, alsText: alsText, gueltig: gueltig },
    lade: function () { var l = reihe.then(lade); reihe = l.catch(function () {}); return l; },
    vergiss: function () { stand = null; },
    eintraege: function () { return stand && stand.eintraege; },
    // buch wie geladen und dann geändert (geaendert_am nicht anfassen), oder ohne geaendert_am = neues Buch
    // (mit eigener id lässt es sich gefahrlos noch einmal speichern). Ergebnis: gespeichertes Buch
    speichere: function (buch) {
      var neu = JSON.parse(JSON.stringify(buch)), basis = buch.geaendert_am || null;
      if (!neu.id) neu.id = crypto.randomUUID();
      if (basis === null) neu.erstellt_am = zeit();
      neu.geaendert_am = zeit(basis);
      return aendere(neu.id, basis, neu, (basis === null ? 'Neu: ' : 'Geändert: ') + o.name(neu)).then(function () { return neu; });
    },
    loesche: function (buch) { return aendere(buch.id, buch.geaendert_am, null, 'Gelöscht: ' + o.name(buch)); },
    // Schreibrecht prüfen, ohne zu schreiben: Mit falscher SHA lehnt GitHub immer ab – mit 409, wenn der PAT schreiben darf,
    // sonst mit 403/404. Mitgeschickt wird der unveränderte Inhalt.
    test: function () {
      return holeStand().then(function (s) {
        return sende('0'.repeat(40), s.eintraege, 'Schreibprobe').then(function (a) {
          var text = 'Lesen klappt (Rezepte: ' + s.eintraege.length + '), ';
          if (a.status === 409) return text + 'Schreiben erlaubt.';
          if (a.status === 403 || a.status === 404) throw fehler('zugang', text + 'aber der PAT darf nicht schreiben (Contents: Read and write nötig).');
          return text + 'Schreibrecht nicht feststellbar (' + a.status + ').';
        });
      });
    }
  };
}
