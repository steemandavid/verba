// Eigen reeks (§4.2a): een leerpakket "van woord X tot woord Y", per nummer of per woord,
// met recente reeksen als chips.
const { chromium } = require('playwright');
const path = require('path');
const PAD = 'file://' + path.join(__dirname, '..', 'verba', 'index.html');
const checks = [];
const check = (naam, ok, detail) => {
  checks.push({naam, ok});
  console.log((ok ? '  ✓ ' : '  ✗ FAIL ') + naam + (ok ? '' : ' — ' + JSON.stringify(detail)));
};

(async () => {
  const b = await chromium.launch({executablePath:'/home/john/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome'});
  try{
    const p = await b.newPage({viewport:{width:1280, height:900}});
    const fouten = [];
    p.on('pageerror', e => fouten.push(e.message));
    p.on('console', m => { if(m.type()==='error') fouten.push(m.text()); });
    await p.goto(PAD); await p.waitForTimeout(300);
    const vers = () => p.evaluate(() => { zetSave(leegProfiel()); bewaar(); renderHome(); });
    const typ = async (sel, tekst) => { await p.fill(sel, ''); await p.type(sel, tekst); };

    // --- zoeken op woord
    const z = await p.evaluate(() => ({
      cred: zoekReeksWoord("cred").map(w => w.kop)[0],
      credMacron: zoekReeksWoord("crēdere").map(w => w.kop)[0],
      cum: zoekReeksWoord("cum").slice(0, 3).map(w => [w.kop, w.nr]),
      cumAantal: W.filter(w => w.kop === "cum").length,
      nl: zoekReeksWoord("grootvader").map(w => w.nr),
      kort: zoekReeksWoord("gr").every(w => norm(w.kop).includes("gr") || norm(w.w).includes("gr"))
    }));
    check('"cred" vindt crēdere, ook met macron', z.cred === "crēdere" && z.credMacron === "crēdere", z);
    check('"cum" toont de drie cum\'s eerst, elk met eigen nummer',
          z.cumAantal === 3 && z.cum.every(x => x[0] === "cum") && new Set(z.cum.map(x => x[1])).size === 3, z.cum);
    check('Nederlands zoeken: "grootvader" vindt avus (nr 1)', z.nl.includes(1), z.nl);
    check('onder drie letters wordt niet in de vertaling gezocht', z.kort, z);

    // --- nummers in de velden, preview en "Alleen deze"
    await vers();
    await typ('#rVan', '214'); await typ('#rTot', '260');
    const pv = await p.evaluate(() => ({info: $("#rInfo").textContent, dis: $("#rAlleen").disabled}));
    check('preview: 47 woorden, knoppen actief', /47 woorden/.test(pv.info) && !pv.dis, pv);
    await p.click('#rAlleen');
    const a = await p.evaluate(() => ({
      reeks: S.settings.reeks, pakket: S.settings.pakket.length, n: PAK.length, eerste: PAK[0], laatste: PAK.at(-1),
      kop: $("#hPak").textContent, leeg: $("#rVan").value + $("#rTot").value,
      recent: S.settings.recenteReeksen, actief: $("#rActief").textContent,
      opgeslagen: JSON.parse(localStorage.getItem(KEY)).settings.reeks
    }));
    check('"Alleen deze": pakket = 214..260, vinkjes uit',
          a.reeks.join() === "214,260" && a.pakket === 0 && a.n === 47 && a.eerste === 214 && a.laatste === 260, a);
    check('header: "nr. 214–260 · 47 woorden"', a.kop === "nr. 214–260 · 47 woorden", a.kop);
    check('velden leeg na toepassen, actieve reeks getoond', a.leeg === "" && /214–260/.test(a.actief), a);
    check('reeks staat in de save en in de recente lijst',
          a.opgeslagen.join() === "214,260" && a.recent.length === 1, a);

    // --- omgekeerd ingevuld
    await typ('#rVan', '260'); await typ('#rTot', '214');
    const om = await p.evaluate(() => ({info: $("#rInfo").textContent, k: reeksKlaar}));
    check('omgekeerd ingevuld wordt omgedraaid', om.k && om.k.join() === "214,260" && /omgedraaid/.test(om.info), om);

    // --- foutieve invoer
    await typ('#rVan', '2000'); await typ('#rTot', 'qqqzzz');
    const fo = await p.evaluate(() => ({info: $("#rInfo").textContent, dis: $("#rAlleen").disabled}));
    check('nummer buiten 1–1051: duidelijke melding, knoppen uit', /bestaat niet/.test(fo.info) && fo.dis, fo);
    await typ('#rVan', '5');
    const fo2 = await p.evaluate(() => $("#rInfo").textContent);
    check('onbekend woord: melding', /Geen woord gevonden/.test(fo2), fo2);

    // --- woorden kiezen met het toetsenbord en met de muis
    await typ('#rVan', 'avus');
    const sug = await p.evaluate(() => ({open: !$("#rVanLijst").hidden, n: $("#rVanLijst").children.length,
                                          exp: $("#rVan").getAttribute("aria-expanded")}));
    check('suggestielijst opent bij een woord', sug.open && sug.n >= 1 && sug.exp === "true", sug);
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
    const gek = await p.evaluate(() => ({v: $("#rVan").value, nr: $("#rVan").dataset.nr, dicht: $("#rVanLijst").hidden}));
    check('pijltje + Enter kiest het woord', gek.nr === "1" && gek.v === "1 · avus" && gek.dicht, gek);
    await typ('#rTot', 'cum');
    const cumLi = await p.evaluate(() => [...$("#rTotLijst").children].map(li => li.textContent));
    await p.click('#rTotLijst li:nth-child(2)');
    const muis = await p.evaluate(() => ({nr: +$("#rTot").dataset.nr, k: reeksKlaar,
                                           cums: W.filter(w => w.kop === "cum").map(w => w.nr)}));
    check('klik op de tweede "cum" kiest de tweede cum', muis.nr === muis.cums[1] &&
          muis.k.join() === `1,${muis.cums[1]}`, {muis, cumLi});
    await p.keyboard.press('Escape');

    // --- "+ Erbij" naast de secties van Caput 1
    await vers();
    await typ('#rVan', '250'); await typ('#rTot', '275'); await p.click('#rErbij');
    const er = await p.evaluate(() => {
      const c1 = new Set(CAPUTS[0].nrs), verwacht = new Set(c1);
      for(let n = 250; n <= 275; n++) verwacht.add(n);
      return {n: PAK.length, verwacht: verwacht.size, uniek: new Set(PAK).size,
              gesorteerd: PAK.every((x, i) => !i || PAK[i-1] < x), sec: S.settings.pakket.length,
              kop: $("#hPak").textContent};
    });
    check('"+ Erbij": vereniging zonder dubbels, in boekvolgorde',
          er.n === er.verwacht && er.uniek === er.n && er.gesorteerd && er.sec > 0, er);
    check('header: "Caput I + reeks"', /^Caput I \+ reeks · \d+ woorden$/.test(er.kop), er.kop);

    // --- recente reeksen
    await vers();
    for(const [x, y] of [[10,20],[30,40],[50,60],[70,80],[90,100],[110,120],[30,40]]){
      await typ('#rVan', String(x)); await typ('#rTot', String(y)); await p.click('#rAlleen');
    }
    const rc = await p.evaluate(() => ({lijst: S.settings.recenteReeksen.map(r => r.join("-")),
                                         chips: document.querySelectorAll("#rRecent .rchip").length,
                                         aan: document.querySelector("#rRecent .rchip.aan button").textContent}));
    check('hoogstens 5 recente, nieuwste eerst, zonder dubbels',
          rc.lijst.join() === "30-40,110-120,90-100,70-80,50-60" && rc.chips === 5, rc);
    check('de actieve reeks is als chip gemarkeerd', /^30–40/.test(rc.aan), rc);
    await p.click('#rRecent .rchip >> nth=2 >> button >> nth=0');
    const kl = await p.evaluate(() => ({r: S.settings.reeks.join("-"), pak: PAK.length, eerste: S.settings.recenteReeksen[0].join("-")}));
    check('één tik op een chip zet die reeks actief', kl.r === "90-100" && kl.pak === 11 && kl.eerste === "90-100", kl);
    await p.click('#rRecent .rchip >> nth=-1 >> .weg');
    const wg = await p.evaluate(() => S.settings.recenteReeksen.length);
    check('× haalt een chip uit de lijst', wg === 4, wg);

    // --- de leermotor, Ontdek en het mozaïek volgen de reeks
    await vers();
    await typ('#rVan', '400'); await typ('#rTot', '420'); await p.click('#rAlleen');
    const lm = await p.evaluate(() => {
      startRonde({lengte: 20});
      const nrs = [Q.huidig.nr];
      for(let i = 0; i < 30; i++){ const v = kiesVraag(); if(v) nrs.push(v.nr); }
      toon("home"); renderHome();
      $("#oScope").value = "pak";
      const ontdek = ontdekLijst().map(w => w.nr);
      const cellen = [...document.querySelectorAll("#moz .cel")];
      return {nrs, ontdek: ontdek.length, oMin: Math.min(...ontdek), oMax: Math.max(...ontdek),
              binnen: cellen.filter(c => !c.classList.contains("buiten")).length, totaal: cellen.length};
    });
    check('vragen komen alleen uit de reeks', lm.nrs.every(n => n >= 400 && n <= 420), lm.nrs);
    check('Ontdek "Actief pakket" toont de 21 woorden', lm.ontdek === 21 && lm.oMin === 400 && lm.oMax === 420, lm);
    check('mozaïek: precies 21 cellen in het pakket', lm.binnen === 21 && lm.totaal === 1051, lm);

    // --- "Reeks weg", "Niets" en "Alles"
    await p.click('#rActief button');
    const rw = await p.evaluate(() => ({r: S.settings.reeks, n: PAK.length, kop: $("#hPak").textContent}));
    check('"Reeks weg": leeg pakket, melding', rw.r === null && rw.n === 0 && rw.kop === "geen pakket", rw);
    await typ('#rVan', '1'); await typ('#rTot', '5'); await p.click('#rErbij');
    await p.click('#pakNiets');
    const ni = await p.evaluate(() => ({r: S.settings.reeks, n: PAK.length}));
    check('"Niets" wist ook de reeks', ni.r === null && ni.n === 0, ni);
    await typ('#rVan', '1'); await typ('#rTot', '5'); await p.click('#rErbij');
    await p.click('#pakAlles');
    const al = await p.evaluate(() => ({r: S.settings.reeks, n: PAK.length}));
    check('"Alles" = 1051 woorden, reeks weg', al.r === null && al.n === 1051, al);

    // --- validatie van een save
    const va = await p.evaluate(() => {
      const uit = [];
      for(const [reeks, rec] of [[[300,200], [[5,1],[1,5],"x",[0,3],[2,2000],[7,8]]],
                                  [[0,5000], null], ["kapot", "ook kapot"], [[12.4, 15.6], []]]){
        const d = leegProfiel(); d.settings.reeks = reeks; d.settings.recenteReeksen = rec;
        zetSave(d); uit.push([S.settings.reeks, S.settings.recenteReeksen]);
      }
      // een save van vóór deze versie heeft geen van beide velden
      const oud = leegProfiel(); delete oud.settings.reeks; delete oud.settings.recenteReeksen;
      zetSave(oud); uit.push([S.settings.reeks, S.settings.recenteReeksen]);
      return uit;
    });
    check('omgekeerde reeks in de save wordt omgedraaid; recente gefilterd en ontdubbeld',
          va[0][0].join() === "200,300" && JSON.stringify(va[0][1]) === "[[1,5],[7,8]]", va[0]);
    check('reeks buiten 1–1051 of kapot valt weg',
          va[1][0] === null && va[2][0] === null && va[2][1].length === 0, [va[1], va[2]]);
    check('kommagetallen worden afgerond', va[3][0].join() === "12,16", va[3]);
    check('oude save zonder velden: geen reeks, lege lijst', va[4][0] === null && va[4][1].length === 0, va[4]);

    // --- smal scherm: niets steekt uit
    await p.setViewportSize({width:360, height:800});
    await vers();
    const br = await p.evaluate(() => ({doc: document.documentElement.scrollWidth,
                                         veld: $("#reeks").getBoundingClientRect().right}));
    check('op 360 px geen horizontale scroll', br.doc <= 360 && br.veld <= 360, br);

    check('geen JS-fouten', fouten.length === 0, fouten);
  } finally { await b.close(); }
  const rood = checks.filter(c => !c.ok).length;
  console.log(rood ? `\n${rood} van ${checks.length} checks ROOD` : `\nalle ${checks.length} checks groen`);
  process.exit(rood ? 1 : 0);
})();
