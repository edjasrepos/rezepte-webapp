// Oberfläche der Rezepte-App
'use strict';
var Bestand = macheSpeicher({ datei: 'daten/rezepte.json', dies: 'Dieses Rezept', name: function (r) { return r.titel || 'ohne Namen'; },
  pruefe: function (r) { return typeof r.titel === 'string' && Array.isArray(r.zutaten) && Array.isArray(r.schritte); } });
// Letzter Abruf in eigener Datei, damit das Öffnen nie mit dem Bearbeiten zusammenstößt
var Abrufe = macheSpeicher({ datei: 'daten/abrufe.json', dies: 'Dieser Abruf', darfFehlen: true, name: function (a) { return 'Abruf ' + a.abruf; } });

(function () {
  var $ = function (id) { return document.getElementById(id); };
  var BEREICHE = ['liste', 'rezept', 'neu', 'maske', 'einstellungen'];
  var offen = null;            // id des geöffneten Rezepts
  var wahl = {};               // ausgewählte Zutaten (Stelle → true)
  var blatt = 'Zutaten';       // Zutaten, Schritte oder Mehr
  var sterne = 0;              // angetippte, noch nicht gespeicherte Bewertung
  var entwurf = null;          // Rezept in der Maske
  var dateien = [];            // gewählte Dateien unter „Neu“
  var abbruch = null, listeY = 0, fehlerText = '', geaendert = false;

  function neu(art, text, klasse) { var x = document.createElement(art); if (text) x.textContent = text; if (klasse) x.className = klasse; return x; }
  function knopf(text, tun, klasse) { var b = neu('button', text, klasse); b.type = 'button'; b.addEventListener('click', tun); return b; }
  function finde(l, id) { return (l || []).find(function (x) { return x.id === id; }); }
  function rezept() { return finde(Bestand.eintraege(), offen); }
  function abrufVon(id) { return finde(Abrufe.eintraege(), id); }
  function sterneText(n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }
  function kopie(x) { return JSON.parse(JSON.stringify(x)); }
  function gehe(h) { if (location.hash.slice(1) === h) zeige(); else location.hash = h; }

  // ---------- Bildschirm anlassen, nur solange ein Rezept geöffnet ist ----------
  var wach = null, wachWunsch = false;
  function bildschirm(an) {
    wachWunsch = an;
    if (!an) { if (wach) { wach.release().catch(function () {}); wach = null; } return; }
    if (wach || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (w) {
      if (!wachWunsch || wach) { w.release().catch(function () {}); return; }
      wach = w; w.addEventListener('release', function () { if (wach === w) wach = null; });
    }).catch(function () {}); // z. B. Energiesparmodus
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && wachWunsch) bildschirm(true); });

  // ---------- Ansichten ----------
  function zeige() {
    var h = location.hash.slice(1), t = h.split('/'), was = 'liste', name = 'Alle Rezepte';
    if (!$('liste').hidden) listeY = window.scrollY;
    if (t[0] === 'r' && t[1]) { was = 'rezept'; name = 'Rezept'; }
    else if (t[0] === 'neu') { was = 'neu'; name = 'Neues Rezept'; }
    else if (t[0] === 'maske') { was = 'maske'; name = 'Bearbeiten'; }
    else if (t[0] === 'einstellungen') { was = 'einstellungen'; name = 'Einstellungen'; }
    if (was === 'maske' && !entwurf) { location.replace('#'); return; }
    var netz = navigator.onLine !== false;
    $('offline').hidden = netz; $('inhalt').hidden = !netz;
    BEREICHE.forEach(function (b) { $(b).hidden = b !== was; });
    $('ortName').textContent = name; $('rHerz').hidden = true; $('zurueck').hidden = $('leiste').hidden = was === 'liste';
    document.body.classList.toggle('kochen', was === 'rezept' && netz); // mehr Platz: Kopf und Leiste unten weg
    bildschirm(was === 'rezept' && netz);
    if (was === 'rezept') { if (offen !== t[1]) { offen = t[1]; wahl = {}; sterne = 0; faktor = 1; $('zFaktor').value = '1'; $('zFrei').hidden = true; $('zFrei').value = ''; blatt = 'Zutaten'; $('zMeldung').textContent = $('rMeldung').textContent = ''; } oeffne(); }
    else offen = null;
    if (was === 'liste') { zeigeListe(); window.scrollTo(0, listeY); } else window.scrollTo(0, 0);
    if (was === 'einstellungen') zeigeEinstellungen();
  }

  // ---------- Laden ----------
  function lade() {
    var da = !!lies('pat');
    $('einrichten').hidden = da; $('suchTeil').hidden = !da; $('neuLaden').hidden = true;
    if (!da) { $('listenStand').textContent = ''; return Promise.resolve(); }
    fehlerText = ''; $('listenStand').textContent = 'Rezepte werden geladen …';
    return Promise.all([Bestand.lade(), Abrufe.lade().catch(function () {})]).then(function () { zeige(); }, function (e) {
      fehlerText = 'Laden nicht möglich: ' + e.message + '.'; $('listenStand').textContent = fehlerText; $('neuLaden').hidden = false;
    });
  }

  // ---------- Liste ----------
  var sicht = 'IntersectionObserver' in window ? new IntersectionObserver(function (l) {
    l.forEach(function (x) { if (x.isIntersecting) { sicht.unobserve(x.target); male(x.target, x.target.dataset.bild); } });
  }, { rootMargin: '200px' }) : null;
  function male(img, name) { Bilder.url(name).then(function (u) { img.src = u; }).catch(function () { img.alt = 'Bild fehlt'; }); }
  function titelbild(r) { return (r.bilder || [])[0]; }
  var zutatenStand = '';
  function fuelleZutaten(l) {
    var z = zutatenListe(l), neuerStand = z.alle.join('|') + '#' + z.oft.join('|'), s = $('fZutat'), wert = s.value; if (neuerStand === zutatenStand) return; zutatenStand = neuerStand;
    var gruppe = function (titel, namen) { var g = neu('optgroup'); g.label = titel; namen.forEach(function (n) { g.append(new Option(n, n)); }); return g; };
    s.replaceChildren(new Option('Alle Zutaten', '')); if (z.oft.length) s.append(gruppe('Häufig', z.oft)); s.append(gruppe('Von A bis Z', z.alle)); s.value = wert; if (s.selectedIndex < 0) s.value = '';
  }
  // Herz: steht als favorit im Rezept, gilt also auf allen Geräten
  var HERZ = $('zuFavoriten').firstElementChild, herzWill = {};
  function herzStand(b, r, an) { b.setAttribute('aria-pressed', String(an)); b.setAttribute('aria-label', r.titel + (an ? ': aus den Favoriten nehmen' : ': zu den Favoriten')); }
  function istFavorit(r) { return r.id in herzWill ? herzWill[r.id] : !!r.favorit; }
  var herzReihe = Promise.resolve();
  function herzUm(b, r) {
    var an = !istFavorit(r); herzWill[r.id] = an; herzStand(b, r, an);
    herzReihe = herzReihe.then(function () {
      var x = (Bestand.eintraege() || []).find(function (y) { return y.id === r.id; }); if (!x || herzWill[r.id] !== an || !!x.favorit === an) return;
      x = kopie(x); x.favorit = an; return Bestand.speichere(x);
    }).then(function () { if (herzWill[r.id] === an) delete herzWill[r.id]; }, function (e) { delete herzWill[r.id]; zeigeListe(); $('listenStand').textContent = 'Favorit nicht gespeichert: ' + e.message;
      if (offen === r.id && rezept()) { herzStand($('rHerz'), r, istFavorit(rezept())); $('zMeldung').textContent = 'Favorit nicht gespeichert: ' + e.message; } });
    if (nurFavoriten()) zeigeListe();
  }
  function nurFavoriten() { return $('zuFavoriten').getAttribute('aria-pressed') === 'true'; }
  function zeigeListe() {
    var l = Bestand.eintraege(); if (!l) return; fuelleZutaten(l);
    var kat = $('fKategorie').value, mit = {}, st = $('fSterne').value, frage = $('suchText').value, sort = $('fSort').value, zutat = $('fZutat').value, fav = nurFavoriten();
    var suche = suchworte(frage); if (suche.length < 2) suche = []; // mehrere Wörter: auch Rezepte, die nur einen Teil davon haben
    var treffer = l.filter(function (r) {
      var s = schnitt(r);
      return (!fav || istFavorit(r)) && (!zutat || restTrifft({ zutaten: r.zutaten, titel: '' }, zutat)) && (!kat || r.kategorie === kat) && (st === '' || (st === '0' ? !s : s >= +st)) && (!$('fPruefen').checked || r.unvollstaendig || r.pruefen) && (suche.length ? teilweise(r) : passt(r, frage) || restTrifft(r, frage));
    });
    function teilweise(r) { mit[r.id] = suche.filter(function (x) { return wortDrin(r, x); }); return mit[r.id].length > 0; }
    function abruf(r) { return (abrufVon(r.id) || {}).abruf || ''; }
    var nachName = function (a, b) { return a.titel.localeCompare(b.titel, 'de'); };
    treffer.sort({ titel: nachName,
      abruf: function (a, b) { return abruf(b).localeCompare(abruf(a)) || nachName(a, b); },
      lange: function (a, b) { return abruf(a).localeCompare(abruf(b)) || nachName(a, b); },
      sterne: function (a, b) { return schnitt(b) - schnitt(a) || nachName(a, b); },
      neu: function (a, b) { return String(b.erstellt_am).localeCompare(String(a.erstellt_am)) || nachName(a, b); } }[sort]);
    // Mehrere Zutaten: meiste Treffer zuerst, dann das Rezept, für das am wenigsten dazukommt
    if (suche.length) treffer.sort(function (a, b) { return mit[b.id].length - mit[a.id].length || a.zutaten.length - b.zutaten.length; });
    $('listenStand').textContent = fav && !l.some(istFavorit) ? 'Noch keine Favoriten. Tippe bei einem Rezept auf das Herz.' : fav ? treffer.length + (treffer.length === 1 ? ' Favorit' : ' Favoriten') : !l.length ? 'Noch keine Rezepte. Mit dem Plus oben geht es los.' : treffer.length === l.length ? l.length + ' Rezepte' : treffer.length + ' von ' + l.length + ' Rezepten';
    $('rezepte').replaceChildren.apply($('rezepte'), treffer.map(function (r) {
      var li = neu('li'), b = knopf('', function () { gehe('r/' + r.id); }, 'karte'), t = neu('span', '', 'text'), n = Math.round(schnitt(r)), a = abruf(r), bild = titelbild(r);
      if (bild) { var img = neu('img'); img.alt = ''; img.dataset.bild = Bilder.klein(bild.datei); if (sicht) sicht.observe(img); else male(img, img.dataset.bild); }
      t.append(neu('strong', r.titel), neu('span', [r.kategorie, n ? sterneText(n) : '', a ? 'Abruf ' + datumText(a) : ''].filter(Boolean).join(' · ')));
      if (suche.length) t.append(neu('span', mit[r.id].length + ' von ' + suche.length + ': ' + mit[r.id].join(', '), 'treffer'));
      var mangel = [r.unvollstaendig ? 'unvollständig' : '', r.pruefen ? 'bitte prüfen' : ''].filter(Boolean).join(', '); if (mangel) t.append(neu('span', mangel, 'fehlt'));
      b.append(t); if (img) b.append(img); var hz = knopf('', function () { herzUm(hz, r); }, 'herz'); hz.append(HERZ.cloneNode(true)); herzStand(hz, r, istFavorit(r)); li.append(b, hz); return li;
    }));
  }

  // ---------- Rezept ----------
  function merkeAbruf(id, felder) {
    var alt = abrufVon(id), x = Object.assign({}, alt || { id: id }, felder);
    if (alt && Object.keys(felder).every(function (k) { return alt[k] === felder[k]; })) return Promise.resolve();
    // Auf einem anderen Gerät zugleich geöffnet: dessen Stand genügt
    return Abrufe.speichere(x).then(function () { if (offen === id) zeigeZeiten(); }).catch(function () {});
  }
  function oeffne() {
    var r = rezept();
    if (!Bestand.eintraege()) { $('ortName').textContent = fehlerText || 'Wird geladen …'; return; }
    if (!r) { location.replace('#'); return; }
    zeigeRezept(r); merkeAbruf(r.id, { abruf: heute() });
  }
  function zeigeZeiten() {
    var r = rezept(); if (!r) return;
    var a = abrufVon(r.id), g = gekocht(r, a);
    $('rZeiten').textContent = [a ? 'Letzter Abruf: ' + datumText(a.abruf) : '', g ? (g.sicher ? 'Gekocht am ' : 'Vermutlich gekocht um den ') + datumText(g.datum) : ''].filter(Boolean).join(' · ');
  }
  function zeigeRezept(r) {
    var bild = titelbild(r), s = schnitt(r);
    $('ortName').textContent = r.titel; $('rHerz').hidden = false; herzStand($('rHerz'), r, istFavorit(r));
    $('rBild').replaceChildren(); $('rBild').classList.remove('ganz'); if (bild) { var img = neu('img'); img.alt = r.titel; $('rBild').append(img); male(img, bild.datei); }
    $('rKopf').textContent = [r.kategorie, r.portionen, r.zeit, s ? 'Schnitt ' + s.toFixed(1).replace('.', ',') + ' ★' : ''].filter(Boolean).join(' · ');
    $('rHinweis').textContent = [r.pruefen ? '⚠ Bitte prüfen:' : r.unvollstaendig ? '⚠ Angaben unvollständig.' : '', r.hinweis].filter(Boolean).join(' ');
    zeigeErgaenzen(r); zeigeZeiten(); zeigeZutaten(r);
    $('rSchritte').replaceChildren.apply($('rSchritte'), r.schritte.map(function (t) { return neu('li', inDeutsch(t, amerikanisch(r)), /:$/.test(t) && t.length < 60 ? 'zwischen' : ''); }));
    zeigeSterne();
    $('rBewertungen').replaceChildren.apply($('rBewertungen'), (r.bewertungen || []).map(function (b, i) {
      var li = neu('li', '', 'zeile'); li.append(neu('span', datumText(b.datum) + ' ' + sterneText(b.sterne) + ' ' + STERNE[b.sterne] + (b.notiz ? ' – ' + b.notiz : ''), 'text'));
      var w = knopf('×', function () { if (confirm('Diese Bewertung löschen?')) aendere(function (x) { x.bewertungen.splice(i, 1); }); }, 'weg'); w.setAttribute('aria-label', 'Bewertung löschen'); li.append(w); return li;
    }).reverse());
    $('rNotiz').value = r.notiz || ''; $('nSpeichern').hidden = true;
    $('rBilder').replaceChildren.apply($('rBilder'), (r.bilder || []).map(function (b, i) {
      var li = neu('li'), img = neu('img'); img.alt = b.aufgenommen ? 'Aufgenommen am ' + datumText(b.aufgenommen) : 'Bild'; male(img, Bilder.klein(b.datei));
      li.append(img, neu('small', b.aufgenommen ? datumText(b.aufgenommen) : 'aus der Quelle'));
      if (i) li.append(knopf('Titelbild', function () { aendere(function (x) { x.bilder.unshift(x.bilder.splice(i, 1)[0]); }); }));
      li.append(knopf('Löschen', function () {
        if (confirm('Dieses Bild löschen?')) aendere(function (x) { x.bilder.splice(i, 1); }).then(function (ok) { if (ok) Bilder.loesche(b.datei).catch(function () {}); });
      }));
      return li;
    }));
    $('rQuellen').replaceChildren.apply($('rQuellen'), (r.quellen || []).map(function (q) {
      var li = neu('li', '', 'quelle'), link = sichererLink(q.ort); li.append(neu('strong', q.art + (q.ort ? ': ' : '')));
      if (link) { var a = neu('a', q.ort); a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a); }
      else if (q.ort) li.append(neu('span', q.ort + ' '), knopf('Pfad kopieren', function () { kopiere(q.ort).then(function () { $('rMeldung').textContent = 'Pfad kopiert.'; }, function () { $('rMeldung').textContent = 'Kopieren hat nicht geklappt.'; }); }));
      return li;
    }));
    if (!(r.quellen || []).length) $('rQuellen').append(neu('li', 'keine Angabe', 'stand'));
    zeigeBlatt();
  }
  // ---------- Alles auf einen Bildschirm ----------
  // Größte Schrift suchen, bei der das Blatt ohne Scrollen passt; Zutaten notfalls in zwei Spalten. Geht es selbst klein
  // nicht, bleibt die Schrift gut lesbar und es wird gescrollt.
  var GROSS = 22, KLEIN = 14, LESBAR = 17;
  function passe() {
    if ($('rezept').hidden || blatt === 'Mehr') return;
    var b = $('rBild'), da = blatt === 'Zutaten' && !!b.firstChild, hoehen = [180, 130, 90, 60], i;
    if (!da) { b.hidden = true; passeText(); return; }
    // Das Bild bekommt nur den Platz, bei dem die Zutaten gut lesbar bleiben; bei sehr langen Listen steht es klein darüber
    b.hidden = false; if (b.classList.contains('ganz')) return;
    for (i = 0; i < hoehen.length; i++) { b.style.height = hoehen[i] + 'px'; if (passeText()) return; }
  }
  function passeText() {
    var el = $(blatt === 'Zutaten' ? 'rZutaten' : 'rSchritte'), px, sp;
    el.classList.remove('spalten'); el.style.fontSize = KLEIN + 'px';
    var platz = window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - (blatt === 'Zutaten' ? $('zLeiste').offsetHeight : $('sMenge').offsetHeight + $('rErgaenzen').offsetHeight + 30) - 10;
    function passtMit(n, spalten) { el.classList.toggle('spalten', spalten); el.style.fontSize = n + 'px'; return el.offsetHeight <= platz && el.scrollWidth <= el.clientWidth; }
    for (sp = 0; sp < (blatt === 'Zutaten' ? 2 : 1); sp++) {
      for (px = sp ? LESBAR + 1 : GROSS; px >= (sp || blatt !== 'Zutaten' ? KLEIN : LESBAR); px -= 0.5) if (passtMit(px, !!sp)) return px >= (blatt === 'Zutaten' && !$('rBild').hidden ? 16 : KLEIN);
    }
    passtMit(LESBAR, false); return false;
  }
  function zeigeBlatt(b) {
    if (b) { blatt = b; window.scrollTo(0, 0); $('zMeldung').textContent = ''; }
    ['Zutaten', 'Schritte', 'Mehr'].forEach(function (x) { $('blatt' + x).hidden = x !== blatt; $('t' + x).setAttribute('aria-pressed', String(x === blatt)); });
    var r = rezept(); $('rHinweis').hidden = !$('rHinweis').textContent || !(r && (r.unvollstaendig || r.pruefen) || blatt === 'Mehr'); // Fehler überall zeigen, bloße Hinweise nur unter „Mehr“
    passe();
  }
  // Mengen umrechnen: gilt, solange das Rezept geöffnet ist; gespeichert wird immer die Originalmenge
  var faktor = 1;
  function malFaktor(z) { return inDeutsch(zutatText({ menge: mengeMal(z.menge, faktor), name: z.name }), amerikanisch(rezept())); }
  function setzeFaktor() {
    var frei = $('zFaktor').value === 'frei'; if (frei && $('zFrei').hidden) { $('zFrei').hidden = false; $('zFrei').focus(); } if (!frei) $('zFrei').hidden = true;
    faktor = frei ? faktorAus($('zFrei').value) || 1 : +$('zFaktor').value; zeigeZutaten(rezept()); passe();
  }
  function zeigeZutaten(r) {
    $('sMenge').hidden = faktor === 1; $('sMenge').textContent = 'Zutaten × ' + String(faktor).replace('.', ',') + '. Mengen im Text der Zubereitung sind nicht umgerechnet.';
    var g = null, ziel = $('rZutaten'); ziel.replaceChildren();
    r.zutaten.forEach(function (z, i) {
      if ((z.gruppe || null) !== g) { g = z.gruppe || null; ziel.append(neu('h4', g || 'Weitere Zutaten')); }
      var b = knopf('', function () { wahl[i] = !wahl[i]; zeigeWahl(); }, 'zutat'); b.dataset.nr = i;
      b.append(neu('span', '', 'kasten'), neu('span', malFaktor(z))); ziel.append(b);
    });
    if (!r.zutaten.length) ziel.append(neu('p', 'Keine Zutaten angegeben.', 'stand'));
    zeigeWahl();
  }
  function gewaehlt() { var r = rezept(); return r ? r.zutaten.filter(function (z, i) { return wahl[i]; }) : []; }
  function zeigeWahl() {
    var n = gewaehlt().length;
    $('rZutaten').querySelectorAll('.zutat').forEach(function (b) { b.setAttribute('aria-pressed', String(!!wahl[b.dataset.nr])); });
    $('zKopieren').textContent = !n ? 'Alle auswählen' : (n === 1 ? '1 Zutat ' : n + ' Zutaten ') + 'kopieren'; $('zKeine').hidden = !n; $('zLeiste').hidden = !rezept().zutaten.length;
  }
  function kopiere(t) { return new Promise(function (ok) { ok(navigator.clipboard.writeText(t)); }); }
  // Google Notizen trennt eingefügte Zeilen je nach Handy unterschiedlich in Kästchen und dokumentiert das nicht: „Liste“ reichte
  // auf einem Handy nachweislich nicht. Darum ist die Art je Gerät wählbar; nicht entfernen, bevor eine Art auf allen Handys klappt.
  var UMBRUCH = [['liste', 'Liste (Standard)'], ['absatz', 'Absätze'], ['crlf', 'Windows-Umbruch'], ['ps', 'Absatzzeichen'], ['ls', 'Zeilenzeichen'], ['leer', 'Leerzeile dazwischen'], ['lf', 'Einfacher Umbruch']];
  var ZEICHEN = { crlf: '\r\n', ps: '\u2029', ls: '\u2028', leer: '\n\n', lf: '\n' };
  function umbruch() { var u = lies('umbruch'); return UMBRUCH.some(function (x) { return x[0] === u; }) ? u : 'liste'; }
  function kopiereZeilen(l) {
    var u = umbruch(); if (ZEICHEN[u]) return kopiere(l.join(ZEICHEN[u]));
    if (!window.ClipboardItem) return kopiere(l.join('\n'));
    var d = neu('div'), h = d.appendChild(neu(u === 'liste' ? 'ul' : 'section')); l.forEach(function (x) { h.append(neu(u === 'liste' ? 'li' : 'p', x)); });
    return new Promise(function (ok) { ok(navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([d.innerHTML], { type: 'text/html' }), 'text/plain': new Blob([l.join('\n')], { type: 'text/plain' }) })])); });
  }
  function einkauf() {
    var id = offen, l = gewaehlt().map(malFaktor);
    if (!l.length) { rezept().zutaten.forEach(function (z, i) { wahl[i] = true; }); zeigeWahl(); return; }
    kopiereZeilen(l).then(function () {
      var m = (l.length === 1 ? '1 Zutat' : l.length + ' Zutaten') + ' kopiert. Jetzt in Google Notizen einfügen.';
      $('zMeldung').textContent = m; setTimeout(function () { if ($('zMeldung').textContent === m) $('zMeldung').textContent = ''; }, 5000);
      merkeAbruf(id, { abruf: heute(), kopiert: heute() });
    }, function () { $('zMeldung').textContent = 'Das hat nicht geklappt. Bitte noch einmal tippen.'; });
  }
  // Änderung am geöffneten Rezept speichern; Ergebnis: true, wenn gespeichert
  function aendere(tu) {
    var id = offen; $('rMeldung').textContent = 'Wird gespeichert …';
    // erst ein noch laufendes Herz fertig speichern, sonst gälte das Rezept als woanders geändert
    return herzReihe.then(function () { var x = kopie((Bestand.eintraege() || []).find(function (y) { return y.id === id; })); tu(x); return Bestand.speichere(x); }).then(function (n) { if (offen === id) { zeigeRezept(n); $('rMeldung').textContent = 'Gespeichert.'; } return true; }, function (e) {
      $('rMeldung').textContent = e.message; if (e.art === 'konflikt' && offen === id && rezept()) zeigeRezept(rezept()); return false;
    });
  }
  function zeigeSterne() {
    $('rSterne').replaceChildren.apply($('rSterne'), [1, 2, 3, 4, 5].map(function (n) {
      var b = knopf(n <= sterne ? '★' : '☆', function () { sterne = sterne === n ? 0 : n; zeigeSterne(); }); b.setAttribute('aria-label', n + ' von 5: ' + STERNE[n]); b.setAttribute('aria-pressed', String(n === sterne)); return b;
    }).concat([neu('span', STERNE[sterne] || 'antippen')]));
    $('bewertenTeil').hidden = !sterne;
  }
  function bewerte() {
    var b = { datum: heute(), sterne: sterne, notiz: $('bNotiz').value.trim() || null }; $('bSpeichern').disabled = true;
    aendere(function (x) { x.bewertungen = (x.bewertungen || []).concat([b]); }).then(function (ok) { if (ok) { sterne = 0; $('bNotiz').value = ''; zeigeSterne(); } }).finally(function () { $('bSpeichern').disabled = false; });
  }
  async function bilderDazu(l) {
    l = Array.from(l); if (!l.length) return;
    var id = offen, fertig = [], knoepfe = ['bildNeu']; knoepfe.forEach(function (k) { $(k).disabled = true; });
    try {
      for (var i = 0; i < l.length; i++) { $('rMeldung').textContent = 'Bild ' + (i + 1) + ' von ' + l.length + ' wird gespeichert …'; fertig.push(await Bilder.neu(l[i])); }
    } catch (e) { $('rMeldung').textContent = e.message; }
    if (fertig.length) {
      var x = kopie(finde(Bestand.eintraege(), id)); x.bilder = (x.bilder || []).concat(fertig);
      try { var n = await Bestand.speichere(x); if (offen === id) { zeigeRezept(n); if (fertig.length === l.length) $('rMeldung').textContent = 'Gespeichert.'; } }
      catch (e) { $('rMeldung').textContent = e.message; fertig.forEach(function (b) { Bilder.loesche(b.datei).catch(function () {}); }); }
    }
    knoepfe.forEach(function (k) { $(k).disabled = false; });
  }
  function loesche() {
    var r = rezept(); if (!r || !confirm('„' + r.titel + '“ mit allen Bildern und Bewertungen löschen?')) return;
    $('rMeldung').textContent = 'Wird gelöscht …';
    Bestand.loesche(r).then(function () {
      var a = abrufVon(r.id); if (a) Abrufe.loesche(a).catch(function () {});
      (r.bilder || []).reduce(function (p, b) { return p.then(function () { return Bilder.loesche(b.datei); }).catch(function () {}); }, Promise.resolve());
      gehe('');
    }, function (e) { $('rMeldung').textContent = e.message; });
  }

  // ---------- Unvollständiges Rezept aus seinem Video ergänzen ----------
  var ergaenzt = null; // Rezept, dessen Video gerade gelesen wird
  function videoVon(r) { return (r.quellen || []).map(function (q) { return youtubeId(q.ort); }).filter(Boolean)[0]; }
  function zeigeErgaenzen(r) { $('rErgaenzen').hidden = !(r.unvollstaendig && videoVon(r)); $('rErgaenzen').disabled = !!ergaenzt; $('rErgaenzen').textContent = ergaenzt === r.id ? 'Video wird gelesen …' : 'Aus dem Video ergänzen'; }
  function ergaenze() {
    var r = rezept(), id = r.id; ergaenzt = id; zeigeErgaenzen(r);
    var teile = [{ fileData: { fileUri: 'https://www.youtube.com/watch?v=' + videoVon(r) } }];
    if (r.zutaten.length || r.schritte.length) teile.push({ text: 'Schon bekannte Angaben aus der Videobeschreibung (Mengen übernehmen, Fehlendes aus dem Video ergänzen):\n"""\n' + r.titel + '\n' + zutatenText(r.zutaten) + '\n' + r.schritte.join('\n') + '\n"""' });
    Gemini.rezept(teile, new AbortController().signal, function () {}).then(function (n) {
      ergaenzt = null; if (offen !== id) return;
      var x = kopie(rezept()); // Name, Kategorie, Quellen, Notiz, Bilder und Bewertungen bleiben
      if (n.zutaten.length) x.zutaten = n.zutaten; if (n.schritte.length) x.schritte = n.schritte;
      x.portionen = x.portionen || n.portionen; x.zeit = x.zeit || n.zeit; x.unvollstaendig = n.unvollstaendig; x.hinweis = n.hinweis; maske(x, true);
    }).catch(function (e) { ergaenzt = null; if (offen !== id) return; zeigeErgaenzen(rezept()); $('rHinweis').textContent = e.message; passe(); });
  }

  // ---------- Neues Rezept einlesen ----------
  function art(d) {
    var n = d.name.toLowerCase();
    return /\.docx$/.test(n) ? 'Word' : /\.pdf$/.test(n) || d.type === 'application/pdf' ? 'PDF' : /^image\//.test(d.type) || /\.(jpe?g|png|webp|heic)$/.test(n) ? (/screenshot|bildschirmfoto/.test(n) ? 'Screenshot' : 'Foto') : /\.(txt|md)$/.test(n) ? 'Text' : null;
  }
  function zeigeDateien() {
    $('nListe').replaceChildren.apply($('nListe'), dateien.map(function (d, i) {
      var li = neu('li', '', 'zeile'), w = knopf('×', function () { dateien.splice(i, 1); zeigeDateien(); }, 'weg'); w.setAttribute('aria-label', d.name + ' entfernen');
      li.append(neu('span', art(d) + ': ' + d.name, 'text'), w); return li;
    }));
  }
  function nimm(l) {
    var fremd = []; Array.from(l).forEach(function (d) { if (art(d)) dateien.push(d); else fremd.push(d.name); });
    $('nMeldung').textContent = fremd.length ? 'Nicht lesbar: ' + fremd.join(', ') + '. Alte .doc-Dateien bitte als .docx oder PDF speichern.' : ''; zeigeDateien();
  }
  function base64(b) { return b.arrayBuffer().then(function (p) { return bytesInBase64(new Uint8Array(p)); }); }
  function teilAus(d) {
    var a = art(d);
    if (a === 'Word') return d.arrayBuffer().then(docxText).then(function (t) { return { text: 'Datei „' + d.name + '“:\n"""\n' + t + '\n"""' }; });
    if (a === 'Text') return d.text().then(function (t) { return { text: 'Datei „' + d.name + '“:\n"""\n' + t + '\n"""' }; });
    if (a === 'PDF') { if (d.size > 14e6) return Promise.reject(fehler('datei', 'Die PDF ist zu groß (höchstens 14 MB).')); return base64(d).then(function (b) { return { inlineData: { mimeType: 'application/pdf', data: b } }; }); }
    return verkleinere(d, 2212, 0.85).then(base64).then(function (b) { return { inlineData: { mimeType: 'image/jpeg', data: b } }; });
  }
  // erste Adresse im Feld = Quelle, der Rest = Rezepttext
  function eingabe() { var t = $('nText').value, m = /https?:\/\/[^\s<>"“”]*[^\s<>"“”.,;:!?)]/i.exec(t); return { link: m ? m[0] : '', text: (m ? t.replace(m[0], '') : t).trim() }; }
  function leseNeu() {
    var e = eingabe(), link = e.link, text = e.text, yt = youtubeId(link), quellen = dateien.map(function (d) { return { art: art(d), ort: d.name }; });
    // Webseite öffnen, wenn das Rezept nicht schon dabei ist. Eine kurze Zeile neben dem Link ist nur der Titel vom Teilen.
    var seite = link && !yt && !dateien.length && text.length < 150 && !/\n/.test(text) ? link : '';
    if (!link && !text && !dateien.length) { $('nMeldung').textContent = 'Bitte Datei, Link oder Text angeben.'; return; }
    if (link) quellen.unshift({ art: yt ? 'Video' : 'Webseite', ort: yt ? 'https://youtu.be/' + yt : link });
    if (!quellen.length) quellen.push({ art: 'Text', ort: null });
    abbruch = new AbortController(); var signal = abbruch.signal; laeuft(true);
    $('nMeldung').textContent = 'Wird vorbereitet …';
    Promise.all(dateien.map(teilAus)).then(function (teile) {
      if (yt) teile.unshift({ fileData: { fileUri: 'https://www.youtube.com/watch?v=' + yt } });
      if (text) teile.push({ text: 'Eingefügter Text:\n"""\n' + text + '\n"""' });
      return Gemini.rezept(teile, signal, function (t) { $('nMeldung').textContent = t; }, seite);
    }).then(function (r) { if (signal.aborted) return; $('nMeldung').textContent = ''; if (seite) quellen[0].ort = quelleAus(link, r.seite); delete r.seite; r.quellen = quellen; maske(r, true); }, function (e) { $('nMeldung').textContent = e.message; }).finally(function () { laeuft(false); });
  }
  function laeuft(an) { ['nLesen', 'nHand', 'nDateien'].forEach(function (k) { $(k).disabled = an; }); $('nAbbrechen').hidden = !an; if (!an) abbruch = null; }
  function leereNeu() { dateien = []; zeigeDateien(); $('nText').value = ''; $('nMeldung').textContent = ''; }

  // ---------- Maske ----------
  function maske(r, frisch) {
    entwurf = kopie(r); geaendert = !!frisch;
    $('mTitel').value = r.titel || ''; $('mKategorie').value = r.kategorie || 'Sonstiges'; $('mPortionen').value = r.portionen || ''; $('mZeit').value = r.zeit || '';
    $('mZutaten').value = zutatenText(r.zutaten); $('mSchritte').value = (r.schritte || []).join('\n'); $('mNotiz').value = r.notiz || ''; $('mUnvoll').checked = !!r.unvollstaendig; $('mPruefen').checked = !!r.pruefen;
    $('mHinweis').hidden = !(frisch && r.titel || r.hinweis); $('mHinweis').textContent = [frisch && r.titel ? 'Von Gemini gelesen, bitte prüfen.' : '', r.hinweis].filter(Boolean).join(' ');
    $('mQuellen').replaceChildren(); ((r.quellen || []).length ? r.quellen : [{ art: 'Eigenes', ort: '' }]).forEach(quelleZeile); $('mMeldung').textContent = '';
    gehe('maske');
  }
  function quelleZeile(q) {
    var d = neu('div', '', 'quelleZeile'), s = neu('select'), o = neu('input'), w = knopf('×', function () { d.remove(); geaendert = true; }, 'weg');
    ARTEN.forEach(function (a) { s.add(new Option(a, a)); }); s.value = ARTEN.indexOf(q.art) >= 0 ? q.art : 'Eigenes'; s.setAttribute('aria-label', 'Art der Quelle');
    o.type = 'text'; o.value = q.ort || ''; o.placeholder = 'Link oder Pfad'; o.setAttribute('aria-label', 'Link oder Pfad'); w.setAttribute('aria-label', 'Quelle entfernen');
    d.append(s, o, w); $('mQuellen').append(d);
  }
  function speichereMaske() {
    var alt = entwurf, x = kopie(alt), wert = function (id) { return $(id).value.trim() || null; };
    x.titel = $('mTitel').value.trim(); if (!x.titel) { $('mMeldung').textContent = 'Bitte einen Namen eintragen.'; $('mTitel').focus(); return; }
    x.kategorie = $('mKategorie').value; x.portionen = wert('mPortionen'); x.zeit = wert('mZeit'); x.notiz = $('mNotiz').value.trim();
    x.zutaten = $('mZutaten').value === zutatenText(alt.zutaten) ? alt.zutaten || [] : zutatenAus($('mZutaten').value);
    x.schritte = $('mSchritte').value === (alt.schritte || []).join('\n') ? alt.schritte || [] : schritteAus($('mSchritte').value);
    x.quellen = Array.from($('mQuellen').children).map(function (d) { return { art: d.children[0].value, ort: d.children[1].value.trim() || null }; });
    x.unvollstaendig = $('mUnvoll').checked; x.pruefen = $('mPruefen').checked; if (!x.unvollstaendig && !x.pruefen && (alt.unvollstaendig || alt.pruefen)) x.hinweis = null;
    x.bewertungen = x.bewertungen || []; x.bilder = x.bilder || [];
    if (!x.geaendert_am) {
      var gleich = (Bestand.eintraege() || []).find(function (r) { return r.id !== x.id && angleichen(r.titel) === angleichen(x.titel); });
      if (gleich && !confirm('„' + gleich.titel + '“ gibt es schon. Trotzdem als eigenes Rezept speichern?')) return;
      if (!x.id) x.id = entwurf.id = crypto.randomUUID(); // gleiche id bei erneutem Speichern
    }
    $('mSpeichern').disabled = true; $('mMeldung').textContent = 'Wird gespeichert …';
    Bestand.speichere(x).then(function (n) { entwurf = null; geaendert = false; if (!alt.geaendert_am) leereNeu(); location.replace('#r/' + n.id); }, function (e) { $('mMeldung').textContent = e.message; })
      .finally(function () { $('mSpeichern').disabled = false; });
  }

  // ---------- Einstellungen ----------
  function zeigeEinstellungen() {
    var a = lies('patAblauf'), t = tageBisAblauf(a);
    $('patStand').textContent = lies('pat') ? 'Gespeichert' + (t === null ? '.' : t < 0 ? ', abgelaufen.' : ', noch ' + t + ' Tage gültig.') : 'Noch nicht gespeichert.';
    $('geminiStand').textContent = lies('gemini') ? 'Gespeichert.' : 'Noch nicht gespeichert.';
    $('patAblauf').value = a; $('modell').value = modell(); $('umbruch').value = umbruch(); $('probeMeldung').textContent = ''; $('pat').value = $('gemini').value = '';
  }
  function warnePat() { var t = lies('pat') ? tageBisAblauf(lies('patAblauf')) : null; $('patWarnung').hidden = t === null || t > WARNTAGE; $('patWarnung').textContent = t < 0 ? 'Der GitHub-Zugang ist abgelaufen.' : 'Der GitHub-Zugang läuft in ' + t + ' Tagen ab.'; }
  function speichereEinstellungen() {
    var p = $('pat').value.trim(), g = $('gemini').value.trim(); $('meldung').textContent = ''; $('testErgebnis').replaceChildren();
    if (p && !/^github_pat_\w+$/.test(p)) { $('meldung').textContent = 'Das ist kein Fine-grained PAT (beginnt mit github_pat_).'; return; }
    if (p) schreib('pat', p); if (g) schreib('gemini', g); schreib('patAblauf', $('patAblauf').value); schreib('modell', $('modell').value);
    zeigeEinstellungen(); warnePat(); $('speichern').disabled = true; $('meldung').textContent = 'Wird geprüft …';
    Promise.all([['GitHub', Bestand.test], ['Gemini', Gemini.test]].map(function (t) {
      return t[1]().then(function (x) { return [t[0] + ': ' + x, 'gut']; }, function (e) { return [t[0] + ': ' + e.message, 'schlecht']; });
    })).then(function (l) { $('testErgebnis').replaceChildren.apply($('testErgebnis'), l.map(function (x) { return neu('li', x[0], x[1]); })); $('meldung').textContent = ''; $('speichern').disabled = false; return lade(); });
  }
  function vergiss(name, frage) { if (!confirm(frage)) return; schreib(name, ''); if (name === 'pat') { schreib('patAblauf', ''); Bestand.vergiss(); Abrufe.vergiss(); $('rezepte').replaceChildren(); lade(); } zeigeEinstellungen(); warnePat(); }

  // ---------- Verdrahten ----------
  $('fKategorie').add(new Option('Alle Kategorien', '')); KATEGORIEN.forEach(function (k) { $('fKategorie').add(new Option(k, k)); $('mKategorie').add(new Option(k, k)); });
  MODELLE.forEach(function (m) { $('modell').add(new Option(m[1], m[0])); });
  UMBRUCH.forEach(function (u) { $('umbruch').add(new Option(u[1], u[0])); });
  function an(id, was, tu) { $(id).addEventListener(was, tu); }
  function klick(id, tu) { an(id, 'click', tu); }
  function datei(k, d, tu) { klick(k, function () { $(d).click(); }); an(d, 'change', function () { var l = Array.from($(d).files); $(d).value = ''; tu(l); }); }
  function sucheNeu() { zeigeListe(); window.scrollTo(0, 0); } // neue Ergebnisse stehen oben
  // Geöffnete Filter schließen: Griff antippen oder nach unten ziehen
  var ziehAb = null, gezogen = 0;
  function griffLos() { ziehAb = null; $('suchTeil').style.transform = ''; }
  an('filter', 'toggle', function () { $('griff').hidden = !$('filter').open; griffLos(); $('suchTeil').scrollTop = 0; });
  an('griff', 'pointerdown', function (e) { ziehAb = e.clientY; gezogen = 0; $('griff').setPointerCapture(e.pointerId); });
  an('griff', 'pointermove', function (e) { if (ziehAb === null) return; gezogen = Math.max(0, e.clientY - ziehAb); $('suchTeil').style.transform = 'translateY(' + gezogen + 'px)'; });
  an('griff', 'pointerup', function () { var zu = gezogen > 40; griffLos(); if (zu) $('filter').open = false; });
  an('griff', 'pointercancel', griffLos);
  klick('griff', function () { $('filter').open = false; });
  // Häuschen: von überall zurück zur vollständigen Liste, ohne Suche, Filter und Favoriten
  klick('zuListe', function () {
    if (!$('maske').hidden && !verwirf()) return;
    $('zuFavoriten').setAttribute('aria-pressed', 'false'); ['suchText', 'fKategorie', 'fZutat', 'fSterne'].forEach(function (k) { $(k).value = ''; });
    $('fPruefen').checked = false; $('filter').open = false; listeY = 0;
    if ($('liste').hidden) gehe(''); else sucheNeu();
  });
  klick('zuFavoriten', function () { $('zuFavoriten').setAttribute('aria-pressed', String(!nurFavoriten())); if ($('liste').hidden) gehe(''); sucheNeu(); });
  an('suchText', 'input', sucheNeu); ['fZutat', 'fKategorie', 'fSterne', 'fSort', 'fPruefen'].forEach(function (k) { an(k, 'change', sucheNeu); });
  [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].forEach(function (f) { $('zFaktor').add(new Option('× ' + String(f).replace('.', ','), f)); }); $('zFaktor').add(new Option('frei', 'frei')); $('zFaktor').value = '1';
  an('zFaktor', 'change', setzeFaktor); an('zFrei', 'input', setzeFaktor);
  klick('zuNeu', function () { gehe('neu'); }); klick('zuEinstellungen', function () { gehe('einstellungen'); }); klick('jetztEinrichten', function () { gehe('einstellungen'); });
  klick('zurueck', function () {
    if (!$('maske').hidden) { if (!verwirf()) return; }
    if (history.length > 1) history.back(); else gehe('');
  });
  function verwirf() { if (geaendert && !confirm('Änderungen verwerfen?')) return false; geaendert = false; return true; }
  klick('neuLaden', lade);
  ['Zutaten', 'Schritte', 'Mehr'].forEach(function (b) { klick('t' + b, function () { zeigeBlatt(b); }); }); window.addEventListener('resize', passe);
  klick('zKeine', function () { wahl = {}; zeigeWahl(); });
  $('rHerz').append(HERZ.cloneNode(true)); klick('rHerz', function () { var x = rezept(); if (x) herzUm($('rHerz'), x); });
  an('umbruch', 'change', function () { schreib('umbruch', $('umbruch').value); $('probeMeldung').textContent = ''; });
  klick('probe', function () { kopiereZeilen(['Probe 1', 'Probe 2', 'Probe 3']).then(function () { $('probeMeldung').textContent = 'Kopiert. Jetzt in die Liste einfügen.'; }, function () { $('probeMeldung').textContent = 'Das hat nicht geklappt. Bitte noch einmal tippen.'; }); });
  klick('zKopieren', einkauf); klick('rBild', function () { $('rBild').classList.toggle('ganz'); passe(); });
  klick('bSpeichern', bewerte);
  an('rNotiz', 'input', function () { $('nSpeichern').hidden = false; }); klick('nSpeichern', function () { var t = $('rNotiz').value.trim(); aendere(function (x) { x.notiz = t; }); });
  datei('bildNeu', 'bildDatei', bilderDazu);
  klick('rErgaenzen', ergaenze);
  klick('bearbeiten', function () { herzReihe.then(function () { maske(rezept(), false); }); }); klick('loeschen', loesche);
  datei('nDateien', 'nDatei', nimm);
  klick('nLesen', leseNeu); klick('nAbbrechen', function () { if (abbruch) abbruch.abort(); });
  klick('nHand', function () { var l = eingabe().link; maske({ titel: '', zutaten: [], schritte: [], quellen: l ? [{ art: youtubeId(l) ? 'Video' : 'Webseite', ort: l }] : dateien.map(function (d) { return { art: art(d), ort: d.name }; }) }, false); });
  an('maske', 'input', function () { geaendert = true; });
  klick('mQuelleNeu', function () { quelleZeile({ art: 'Webseite', ort: '' }); }); klick('mSpeichern', speichereMaske);
  klick('mVerwerfen', function () { if (verwirf()) { entwurf = null; history.back(); } });
  klick('speichern', speichereEinstellungen); klick('patLoeschen', function () { vergiss('pat', 'GitHub-Zugang aus diesem Browser löschen?'); }); klick('geminiLoeschen', function () { vergiss('gemini', 'Gemini-Schlüssel aus diesem Browser löschen?'); });
  window.addEventListener('hashchange', zeige); window.addEventListener('offline', zeige);
  window.addEventListener('online', function () { zeige(); if (!Bestand.eintraege()) lade(); });
  window.addEventListener('beforeunload', function (e) { if (geaendert) e.preventDefault(); });
  warnePat(); zeige(); lade();
})();

// ---------- Blaue Zeile „Web-App installieren“ ----------
// Wie im Bibelausleger: Bietet der Browser das Installieren an, geht gleich sein Fenster auf, sonst klappt die Anleitung auf. Nur am Handy im Browser.
// Sicher erkennbar ist nur, ob die Seite gerade als App läuft. Android teilt den Speicher mit dem Browser und merkt sich die Installation, das iPhone nicht (dort bleibt die Zeile bis zum ×).
(function () {
  var $ = function (id) { return document.getElementById(id); }, ua = navigator.userAgent, frage = null;
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  function merke(name, wert) { try { schreib(name, wert); } catch (e) { /* Speicher gesperrt */ } }
  if (matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches || navigator.standalone === true) { merke('installiert', '1'); return; }
  if (!ios && !android) return;
  function klappe(auf) { $('instAnleitung').hidden = !auf; $('instZu').setAttribute('aria-expanded', String(auf)); }
  function zeige() { $('instZeile').hidden = !!lies('installiert') || !!lies('instAus'); }
  $('instIos').hidden = !ios; $('instAndroid').hidden = ios; zeige();
  // kommt nur, solange nichts installiert ist: nach dem Entfernen der App erscheint die Zeile wieder
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); frage = e; merke('installiert', ''); zeige(); });
  window.addEventListener('appinstalled', function () { frage = null; merke('installiert', '1'); klappe(false); zeige(); });
  $('instZu').addEventListener('click', function () {
    var f = frage; frage = null; // das Fenster des Browsers geht je Ereignis nur einmal auf
    if (!f) { klappe($('instAnleitung').hidden); return; }
    klappe(false);
    try { Promise.resolve(f.prompt()).catch(function () { klappe(true); }); } catch (e) { klappe(true); }
  });
  $('instWeg').addEventListener('click', function () { merke('instAus', '1'); $('instZeile').hidden = true; });
})();

// ---------- Neue Fassung der App ----------
// Wie im Bibelausleger, aber ganz ohne Hinweis: Der Service Worker übernimmt eine neue Fassung selbst, spätestens das nächste Öffnen zeigt sie.
// Eine offene Seite lädt sich nur in der unberührten Liste neu, wenn nichts eingegeben ist und seit RUHE nichts getippt oder übertragen wurde.
(function () {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  var $ = function (id) { return document.getElementById(id); }, sw = navigator.serviceWorker;
  var RUHE = 10000, zuletzt = Date.now(), faellig = false, gesteuert = !!sw.controller; // die allererste Übernahme ist kein Update
  ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove', 'scroll'].forEach(function (n) { document.addEventListener(n, function () { zuletzt = Date.now(); }, { passive: true, capture: true }); });
  function frei() {
    return !$('liste').hidden && navigator.onLine !== false && !$('filter').open && $('zuFavoriten').getAttribute('aria-pressed') !== 'true'
      && !['suchText', 'fKategorie', 'fZutat', 'fSterne', 'nText'].some(function (k) { return $(k).value; }) && !$('fPruefen').checked
      && !$('nListe').firstChild && !Netz.offen && Date.now() - Math.max(zuletzt, Netz.zuletzt) >= RUHE;
  }
  sw.addEventListener('controllerchange', function () {
    if (!gesteuert) { gesteuert = true; return; }
    if (!faellig) { faellig = true; setInterval(function () { if (frei()) location.reload(); }, 2000); }
  });
  sw.register('sw.js').then(function (reg) {
    // lange offene Seite: beim Zurückkehren und jede Stunde nach einer neuen Fassung sehen
    function suche() { if (!faellig) reg.update().catch(function () {}); }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') suche(); });
    setInterval(suche, 3600000);
  }).catch(function () {});
})();
