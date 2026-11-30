const { chromium } = require('playwright');
const PAD = 'file://' + require('path').join(__dirname, '..', 'verba', 'index.html');
const checks = [];
const check = (naam, ok, detail) => {
  checks.push({naam, ok});
  console.log((ok ? '  ✓ ' : '  ✗ FAIL ') + naam + (ok ? '' : ' — ' + JSON.stringify(detail)));
};

/* §4.4a — doorstromen. Wie vlot gaat, laat een woord dat hij meteen en snel juist
   heeft doorschuiven naar box 3, en krijgt voor de vormvraag geen tweede kaart.
   Een woord met een fout erop stroomt nooit door. Gespeeld door de echte UI, met
   een virtuele klok zodat "snel" niet van de testmachine afhangt. */
(async () => {
  const b = await chromium.launch({executablePath:'/home/john/.cache/ms-playwright/chromium-1223/chrome-linux64/chrome'});
  try{
    const p = await b.newPage({viewport:{width:1280, height:900}});
    const fouten = [];
    p.on('pageerror', e => fouten.push(e.message));
    p.on('console', m => { if(m.type()==='error') fouten.push(m.text()); });
    await p.goto(PAD); await p.waitForTimeout(300);

    // 1. de schakelaar: auto volgt T, snel staat altijd aan, rustig/normaal nooit
    const aan = await p.evaluate(() => {
      const uit = {};
      S.settings.tempo = "auto";
      S.profiel.tempo = 0.69; uit.autoLaag = doorstroomAan();
      S.profiel.tempo = 0.70; uit.autoHoog = doorstroomAan();
      S.profiel.tempo = 0.2;
      for(const k of ["rustig","normaal","snel"]){ S.settings.tempo = k; uit[k] = doorstroomAan(); }
      S.profiel.tempo = 1;
      for(const k of ["rustig","normaal"]){ S.settings.tempo = k; uit[k + "Hoog"] = doorstroomAan(); }
      S.settings.tempo = "auto";
      return uit;
    });
    console.log('AAN', JSON.stringify(aan));
    check('auto: pas vanaf T = 0,7', !aan.autoLaag && aan.autoHoog, aan);
    check('snel altijd, rustig en normaal nooit',
          aan.snel && !aan.rustig && !aan.normaal && !aan.rustigHoog && !aan.normaalHoog, aan);

    // 2. de regel per item
    const regel = await p.evaluate(() => {
      S.settings.tempo = "snel";
      const it = (box, fout) => ({box, fout});
      return {
        box1snel:  magDoorstromen(it(1,0), 1, 1),
        box2snel:  magDoorstromen(it(2,0), 2, 0.95),
        box3:      magDoorstromen(it(3,0), 3, 1),     // zit al op 3: gewoon +1
        box0:      magDoorstromen(it(0,0), 0, 1),
        traag:     magDoorstromen(it(1,0), 1, 0.8),
        tikfout:   magDoorstromen(it(1,0), 1, 0.9),
        ooitFout:  magDoorstromen(it(1,1), 1, 1),
      };
    });
    console.log('REGEL', JSON.stringify(regel));
    check('box 1 en 2, snel juist, nooit fout: doorstromen', regel.box1snel && regel.box2snel, regel);
    check('niet vanaf box 0 of 3, niet traag, niet na een fout',
          !regel.box3 && !regel.box0 && !regel.traag && !regel.ooitFout, regel);
    check('een snelle tikfout telt nog als vlot', regel.tikfout, regel);

    // 3. echte ronden door de UI, virtuele klok: snel en foutloos
    const speel = async (opties) => await p.evaluate(async (o) => {
      const OD = Date; let klok = OD.parse("2026-11-30T15:00:00Z");
      window.Date = class extends OD { constructor(...a){ super(...(a.length ? a : [klok])); } static now(){ return klok; } };
      try{
        zetSave(leegProfiel()); S.settings.tempo = o.tempo; S.profiel.tempo = o.T;
        S.settings.pakket = [CAPUTS[0].secties[0].key]; herbouwPak(); bewaar();
        const stats = {kaartL2N:0, kaartL2V:0, doorFb:0, vragen:0, alGekend:0};
        const foutOp = new Set();          // nrs die bewust fout gaan
        for(let ronde = 0; ronde < o.rondes; ronde++){
          document.querySelector('#btnLeer').click();
          let stap = 0;
          while(document.querySelector('#scr-quiz.on') && stap++ < 4000){
            const io = document.querySelector('#introOk');
            const opt = document.querySelector('#opts .optie:not([disabled])');
            const inp = document.querySelector('#tIn');
            const nx  = document.querySelector('#fbNext');
            if(nx){ nx.click(); }
            else if(io){
              if(Q.huidig.r === "L2N") stats.kaartL2N++; else stats.kaartL2V++;
              io.click();
            }
            else if((opt || inp) && !Q.beantwoord){
              const h = Q.huidig; stats.vragen++;
              if(!h.it.nieuwGeintroduceerd && (h.it.opRij|0) >= 1) stats.alGekend++;
              const fout = o.foutNr && h.nr === o.foutNr && !foutOp.has(h.nr) && h.r === "L2N";
              if(fout) foutOp.add(h.nr);
              klok += o.ms;
              if(opt){
                const g = norm(juisteTekst(BY_NR[h.nr], h.r));
                const i = Q.opts.findIndex(x => norm(x) === g);
                document.querySelectorAll('#opts .optie')[fout ? (i+1) % 4 : i].click();
              } else {
                inp.value = fout ? 'zzzz' : juisteTekst(BY_NR[h.nr], h.r);
                document.querySelector('#tOk').click();
              }
              await new Promise(r => setTimeout(r, 5));
              if(/morgen terug/.test(document.querySelector('#qFb').textContent)) stats.doorFb++;
            }
            klok += 1000;
            await new Promise(r => setTimeout(r, 15));
          }
          await new Promise(r => setTimeout(r, 700));
          const bt = document.querySelector('#resHome'); if(bt) bt.click();
          await new Promise(r => setTimeout(r, 100));
        }
        const boxen = {};
        for(const nr of PAK) for(const r of RICHTINGEN(BY_NR[nr])){
          const bx = item(nr, r).box; boxen[bx] = (boxen[bx] || 0) + 1;
        }
        const fi = o.foutNr ? {L2N:item(o.foutNr,"L2N").box, fout:item(o.foutNr,"L2N").fout} : null;
        return {...stats, boxen, woorden:PAK.filter(n => item(n,"L2N").box > 0).length,
                lucht:inLucht(), T:+S.profiel.tempo.toFixed(2), foutItem:fi};
      } finally { window.Date = OD; }
    }, opties);

    const vlot = await speel({tempo:"auto", T:0.9, ms:2000, rondes:3});
    console.log('VLOT', JSON.stringify(vlot));
    const rustig = await speel({tempo:"normaal", T:0.9, ms:2000, rondes:3});
    console.log('NORMAAL', JSON.stringify(rustig));
    check('vlot: meer nieuwe woorden dan met doorstromen uit',
          vlot.woorden > rustig.woorden, {vlot:vlot.woorden, normaal:rustig.woorden});
    check('vlot: items stromen door naar box 3, met een feedbackregel',
          (vlot.boxen[3] || 0) > 0 && vlot.doorFb > 0, vlot);
    check('vlot: de vormvraag krijgt geen tweede kaart', vlot.kaartL2V === 0, vlot);
    check('vlot: veel minder vragen over een item dat hij net al juist had',
          vlot.alGekend * 2 < rustig.alGekend, {vlot:vlot.alGekend, normaal:rustig.alGekend});
    check('normaal: alles zoals vroeger (kaart per richting, geen doorstroom)',
          rustig.kaartL2V > 0 && rustig.doorFb === 0, rustig);

    // 4. traag maar juist: T zakt onder 0,7, dan geen doorstroom meer
    const traag = await speel({tempo:"auto", T:0.5, ms:25000, rondes:2});
    console.log('TRAAG', JSON.stringify(traag));
    check('traag juist: geen doorstroom', traag.vragen > 10 && traag.doorFb === 0, traag);

    // 5. een woord met een fout erop stroomt niet door en blijft terugkomen
    const metFout = await p.evaluate(() => CAPUTS[0].secties[0].nrs[0]);
    const f = await speel({tempo:"auto", T:0.9, ms:2000, rondes:3, foutNr:metFout});
    console.log('MET FOUT', JSON.stringify(f));
    check('het fout beantwoorde woord blijft onder box 3', f.foutItem && f.foutItem.fout === 1 && f.foutItem.L2N < 3, f.foutItem);

    console.log('FOUTEN', fouten.length); fouten.slice(0,5).forEach(x => console.log('  !', x));
    check('nul console/pageerrors', fouten.length === 0, fouten.slice(0,3));
  } finally {
    await b.close();
  }
  const mis = checks.filter(c => !c.ok).length;
  console.log(`SAMENVATTING smoke-18: ${checks.length - mis}/${checks.length} checks OK`);
  process.exit(mis ? 1 : 0);
})();
