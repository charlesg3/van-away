// Van web page. One script, two transports:
// - In the van: served from flash by ESPHome (js_include). State from /events, commands by POST.
// - Away: loaded from the public page with window.VAN_AWAY set. State and commands over MQTT
//   (mqtt.js, WebSocket over TLS) through the hosted broker.
// Entity ids are "<domain>/<name>", matching the names in main-unit.yaml.
const S = {};                       // latest state per entity id
const $ = (q) => document.querySelector(q);
// Bank wiring (specs.md): 2 x 320 Ah in parallel at 12 V now; 320 Ah at 24 V after the change to 2S.
const BANK_AH = 320;
const BANK_V = 24;
const BANK_KWH = 8.2;              // nominal, the same figure as the galley screen (bank_kwh)
const C1K_WH = 1024;  // Anker SOLIX C1000 Gen 2 rated capacity (Anker spec page)
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const ICON = {
  light: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
  energy: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  env: '<path d="M14 14.76V4a2 2 0 0 0-4 0v10.76a4 4 0 1 0 4 0z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.5 4.3 4.3 0 0 0 7 15zM9 18l-1 3M13 18l-1 3M17 18l-1 3"/>',
  snow: '<path d="M12 2v20M4 7l16 10M4 17 20 7"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>',
  van: '<path d="M2 16V8a2 2 0 0 1 2-2h11l5 5v5h-2M2 16h2M9 16h6M15 6v5h5"/><circle cx="6.5" cy="16.5" r="2"/><circle cx="17.5" cy="16.5" r="2"/>',
  flame: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 0 2 1 3 2 3 0-3-1-6 .5-9z"/>',
  floor: '<path d="M3 20h18M5 16h14M8 12h8"/>',
  awning: '<path d="M3 6h18l-2 5H5zM5 11v9M19 11v9"/>',
  valve: '<path d="M4 12h16M12 12V5M8 5h8M6 9v6M18 9v6"/>',
  level: '<rect x="2" y="8" width="20" height="8" rx="4"/><circle cx="12" cy="12" r="2"/><path d="M8 8v8M16 8v8"/>',
  graph: '<path d="M3 17l5-5 4 4 8-8M15 8h5v5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3 2 6M19 3l3 3"/>',
  fridge: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M12 7v12M8 4h8M7 11h2M15 11h2"/>',
  diag: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
};
// Battery outline filled to the state of charge. A bolt shows while charging.
function battery(soc, charging) {
  const v = isNaN(soc) ? 0 : Math.max(0, Math.min(100, soc));
  const col = isNaN(soc) ? 'var(--muted)' : v < 15 ? 'var(--red)' : v < 30 ? 'var(--amber)' : 'var(--teal)';
  const w = (16 * v) / 100;
  return `<svg class="batt" viewBox="0 0 26 14" aria-hidden="true"><rect x="1" y="1" width="21" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/>`
    + `<rect x="23.5" y="4.5" width="2" height="5" rx="1" fill="currentColor"/><rect x="3.5" y="3.5" width="${w}" height="7" rx="1.5" fill="${col}"/>`
    + (charging ? `<path d="M12.5 2.5 9 7.5h3l-1 4 3.8-5.2h-3z" fill="#f2f4f3" stroke="var(--bg)" stroke-width=".6"/>` : '') + '</svg>';
}
const svg = (k, color) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${color || 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

// History graphs (main unit component van_history). Key, name, unit, decimals, live value from the page state.
const HINT = `<svg class="hint" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON.graph}</svg>`;
const HRANGES = [['24h', '24 h'], ['7d', '7 d'], ['30d', '30 d'], ['1y', '1 y']];
const HKEYS = {
  soc: ['Battery', '%', 0, () => num('sensor/Battery'), [0, 100]],
  solar: ['Solar', 'W', 0, () => num('sensor/Solar')],
  alt: ['Alternator', 'W', 0, () => num('sensor/Alternator')],
  loads: ['Loads', 'W', 0, () => num('sensor/Loads')],
  cabin: ['Cabin', '°F', 0, () => { const c = fnum((S['climate/Heater'] || {}).current_temperature); return isNaN(c) ? NaN : cToF(c); }],
  outside: ['Outside', '°F', 0, () => outsideF()],
  fresh: ['Fresh tank', '%', 0, () => num('sensor/Fresh tank'), [0, 100]],
  grey: ['Grey tank', '%', 0, () => num('sensor/Grey tank'), [0, 100]],
  c1k: ['C1000', '%', 0, () => num('sensor/C1000 battery'), [0, 100]],
  // Compressor duty (main unit history key comp, 0 to 100 % of each point). Live value for the 24 h tail: the
  // compressor state, 100 or 0 (in the van only; not on MQTT). Now: duty of the last hour.
  comp: ['Fridge compressor', '%', 0, () => { const c = S['binary_sensor/Fridge compressor']; return !c || !bon('binary_sensor/Fridge connected') || typeof c.value !== 'boolean' ? NaN : c.value ? 100 : 0; }, [0, 100], () => num('sensor/Fridge compressor duty 1h')],
};
// Duty shade behind a graph: history key, colour, words for the subtitle. One faint block over the full height per
// point with a duty above 0, more opaque for more duty. heat (Heater heating) stays empty while the handheld owns
// the heater (main unit substitution heater_on_handheld).
const HDUTY = { cabin: ['heat', 'var(--red)', 'shade: heating'], comp: ['comp', 'var(--blue)', 'shade: running'] };

// Heater run modes (main unit, README "Heater run modes"). Power: T = thermostat (Auto), 1 to 5 = fixed gear.
// Run for: minutes from now. Start at: run time after the start, 0 = until turned off.
const PW = [['T', 'Auto'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']];
const RT = [[30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h']];
const SD = [[0, 'Until off'], [30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h']];
const durTxt = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

const PAGES = [
  ['light', 'Lights', 'light'], ['energy', 'Energy', 'energy'],
  ['water', 'Water', 'water'], ['env', 'Temp', 'env'], ['van', 'Van', 'van'],
];

// ESPHome's index has no viewport tag. Without it phones render at desktop width.
function addViewport() {
  if (document.querySelector('meta[name=viewport]')) return;
  const vp = document.createElement('meta');
  vp.name = 'viewport'; vp.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
  document.head.append(vp);
}
function shell() {
  document.title = 'Vincent';
  addViewport();
  const root = document.createElement('div');
  root.id = 'van';
  root.innerHTML = `
  <header><div class="brand"><div class="name">Vincent</div><h1 id="title">Lights</h1></div><div class="meta"><span id="clock" class="chip" title="Vincent's local time">--:--</span><span id="hbatt" class="chip"></span><span id="htemp" class="chip"></span><button id="bDiag" class="ghost hicon" aria-label="Diagnostics" title="Diagnostics">${svg('diag')}</button><span id="link" class="dot" title="Connection"></span></div></header>
  <div id="banner" class="banner" hidden></div>
  <div id="fuelBanner" class="banner warn" role="status" hidden></div>
  <main id="pages">
    <section id="p-light">
      <div class="card">
        <div class="row"><div><div class="caps ic">${svg('light')}Roof</div><div id="modeLbl" style="color:var(--soft)">Warm white</div></div>
          <div id="lvlLbl" class="big" style="color:var(--amber)">--%</div></div>
        <input id="lvl" type="range" min="0" max="100" value="0" aria-label="Roof light brightness">
        <div class="grid2 modes"><button id="bWhite">White</button><button id="bRed" class="red">Red</button></div>
      </div>
      <div class="grid3"><button id="bFloor" class="zone">${svg('floor')}Floor</button><button id="bAwn" class="zone">${svg('awning')}Awning</button><button id="bOff" class="ghost">All off</button></div>
    </section>
    <section id="p-energy" hidden>
      <div class="card tap" data-h="soc" role="button" tabindex="0" aria-label="Battery history">
        <div class="row"><div><div class="caps ic">${svg('energy')}Battery, ${BANK_AH} Ah, ${BANK_V} V${HINT}</div><div id="chg" style="color:var(--teal);font-weight:600">--</div></div>
          <div id="soc" class="big">--%</div></div>
        <div class="bar"><i id="socBar"></i></div>
        <div class="row" style="align-items:center"><div id="ttl" style="color:var(--soft)"></div><div id="bank" class="sub" style="text-align:right"></div></div>
      </div>
      <div class="grid3">
        <div class="card tap" data-h="solar" role="button" tabindex="0" aria-label="Solar history"><div class="sub ic">${svg('sun', 'var(--amber)')}Solar${HINT}</div><div id="sol" class="mid" style="color:var(--amber)">-- W</div><div class="sub">MPPT</div></div>
        <div class="card tap" data-h="alt" role="button" tabindex="0" aria-label="Alternator history"><div class="sub ic">${svg('van')}Alternator${HINT}</div><div id="alt" class="mid">-- W</div><div class="sub">Orion XS</div></div>
        <div class="card tap" data-h="loads" role="button" tabindex="0" aria-label="Loads history"><div class="sub ic">${svg('plug')}Loads${HINT}</div><div id="load" class="mid">-- W</div><div class="sub">estimated</div></div>
      </div>
      <div class="grid3 btrow">${[1, 0, 2].map((i) => (i ? `<div class="card"><div class="sub ic">${svg('env')}Battery ${i}</div><div id="bt${i}" class="mid">--°F</div><div id="bt${i}s" class="sub">No data</div></div>`
        : `<div class="card" id="balCard"><div class="sub ic">${svg('energy')}Balance</div><div id="imb" class="mid">-- V</div><div id="imbs" class="sub">No data</div></div>`)).join('')}</div>
      <div class="card tap" id="c1kCard" data-h="c1k" role="button" tabindex="0" aria-label="C1000 history">
        <div class="row" style="align-items:center"><div><div class="sub ic">${svg('plug')}Anker C1000${HINT}</div><div id="c1kSub" class="sub">No data</div></div>
          <div id="c1kSoc" class="mid">--%</div></div>
      </div>
    </section>
    <section id="p-water" hidden>
      <div class="card" id="waterCard">
        <div class="wtanks">
          <div class="tank tap" data-h="fresh" role="button" tabindex="0" aria-label="Fresh tank history"><div class="vbar"><i id="frBar" style="background:var(--blue)"></i></div><div><div class="caps ic">Fresh${HINT}</div><div id="fr" class="mid">--%</div></div></div>
          <div class="tank tap" data-h="grey" role="button" tabindex="0" aria-label="Grey tank history"><div class="vbar"><i id="grBar" style="background:var(--greyw)"></i></div><div><div class="caps ic">Grey${HINT}</div><div id="gr" class="mid">--%</div></div></div>
          <div class="dumpw"><button id="bDump" class="dumpb"></button><div class="sub" id="dumpNote"></div></div>
        </div>
        <div class="dbar" id="dumpBar" hidden role="progressbar" aria-label="Dump time left"><i id="dumpFill"></i></div></div>
    </section>
    <section id="p-env" hidden>
      <div class="col" id="heatCol"><div class="card">
        <div class="row" style="align-items:center"><div class="tap" data-h="cabin" role="button" tabindex="0" aria-label="Cabin temperature history"><div class="caps ic">${svg('env')}Cabin${HINT}</div><div id="cab" class="big">--°F</div><div class="sub ic"><span id="heatIc"></span><span id="heatSt">heater sensor</span></div></div>
          <div class="hcol"><button id="bHeat" style="padding:0 22px;border-radius:28px">Heater off</button>
            <button id="runTog" class="advlink" aria-expanded="false" aria-controls="runCard" hidden>Advanced<span id="runChev" class="chev">${svg('chev')}</span></button>
            <div id="runSum" class="sub advsum"></div></div></div>
        <div class="tap outrow" data-h="outside" role="button" tabindex="0" aria-label="Outside temperature history"><span class="caps ic">Outside${HINT}</span><b id="outT">--°F</b></div>
        <div class="set"><button id="bDown" aria-label="Lower set point">−</button>
          <div style="text-align:center"><div class="sub">Set to</div><div id="sp" class="mid" style="color:var(--amber)">--°</div></div>
          <button id="bUp" aria-label="Raise set point">+</button></div>
        <button id="bPrime" class="zone ghost" hidden>Prime fuel</button>
        <div id="hIdle" class="idlewarn" role="status" hidden></div>
      </div>
      <div class="card" id="runCard" hidden>
        <div class="row" style="align-items:center"><div class="caps ic">${svg('flame')}Power</div><div id="pwLbl" class="sub"></div></div>
        <div class="seg s6" role="group" aria-label="Heater power" id="pwSeg">${PW.map(([p, l]) => `<button data-pw="${p}" aria-label="${p === 'T' ? 'Auto, thermostat' : 'Fixed power ' + p}">${l}</button>`).join('')}</div>
        <div class="sub">Auto holds the set point. 1 to 5 run at a fixed power, 5 is high.</div>
        <div class="row" style="align-items:center"><div class="caps ic">${svg('timer')}Run for</div><div id="rtLbl" class="sub"></div></div>
        <div class="seg" role="group" aria-label="Run the heater for" id="rtSeg">${RT.map(([m, l]) => `<button data-rt="${m}">${l}</button>`).join('')}</div>
        <button id="bRtOff" class="zone ghost" hidden>Cancel timer, keep heating</button>
        <div class="row" style="align-items:center"><div class="caps ic">${svg('alarm')}Start at</div><div id="ssLbl" class="sub"></div></div>
        <div class="grid2"><input id="ssTime" class="tin" type="time" value="06:00" aria-label="Start time, Vincent's local time"><button id="bSs" class="zone">Set start</button></div>
        <div class="seg s5" role="group" aria-label="Run time after the start" id="ssSeg">${SD.map(([m, l]) => `<button data-sd="${m}">${l}</button>`).join('')}</div>
        <button id="bSsOff" class="zone ghost" hidden>Cancel start</button>
      </div>
      <div class="card" id="frCard" hidden>
        <div class="row frhd"><div class="caps ic">${svg('fridge')}Fridge<span id="frRun" class="sub frrun tap" data-h="comp" role="button" tabindex="0" aria-label="Compressor history" title="Compressor run, last 24 h"></span></div><div class="lvr"><span id="frA" class="sub frcl" title="Fridge current, last hour average"></span><span id="frSt" class="sub frcl"></span><button id="bFrG" class="frgb ghost" aria-expanded="false" aria-label="24 h graph">${svg('graph')}</button><button id="bFridge" class="pill" aria-pressed="false">--</button></div></div>
        <div id="frD" class="frd">${[1, 2].map((i) => `<div class="frc" id="frc${i}"><svg viewBox="0 0 100 70" preserveAspectRatio="none" aria-hidden="true"><path d="${i === 1 ? 'M1,1H99V69H1Z' : 'M1,1H99V59H72V69H1Z'}" vector-effect="non-scaling-stroke"/></svg>
          <div class="frr"><span class="frl">Zone ${i}</span><button class="frsw" id="frsw${i}" role="switch" aria-checked="false" aria-label="Zone ${i} power"></button></div>
          <div class="frr"><span id="fz${i}" class="frt">--°F</span><span id="fof${i}" class="sub frof" hidden>off</span><div class="fset" id="fst${i}"><button data-fz="${i}" data-fd="-1" aria-label="Lower zone ${i} set point">−</button><span id="fsv${i}" class="sub">--°</span><button data-fz="${i}" data-fd="1" aria-label="Raise zone ${i} set point">+</button></div></div>${i === 2 ? '<span class="fra">aft</span>' : ''}</div>`).join('')}</div>
        <div id="frG" hidden></div>
      </div></div>
      <div class="card" id="fhCard"><div class="row" style="align-items:center"><div class="caps">Next 24 hours</div><div class="caps" style="color:var(--blue)">Rain chance</div></div><div id="fh"></div></div>
      <div class="col" id="fcCol"><div class="card days" id="fc"></div>
      <div class="col locrow"><div class="sub" id="loc"></div>
      <button id="bSignOut" class="ghost" hidden>Sign out<span class="long"> of the away page</span></button></div></div>
    </section>
    <section id="p-van" hidden>
      <div class="card" id="lvlCard">
        <div class="row" style="align-items:center"><div class="caps ic">${svg('level')}Level</div><div class="lvr"><div id="tiltAge" class="sub"></div><button id="bLive" class="pill" hidden aria-pressed="false" title="Read the tilt about once a second for 15 min">Live</button></div></div>
        <div id="tiltMsg" class="sub" hidden style="text-align:center"></div>
        <div class="grid2 rd"><div><svg id="tP" class="inst" viewBox="0 0 200 200" role="img" aria-label="Front to back tilt"></svg><div class="sub">Front / back</div><b id="pTxt">--</b></div>
          <div><svg id="tR" class="inst" viewBox="0 0 200 200" role="img" aria-label="Left to right tilt"></svg><div class="sub">Left / right</div><b id="rTxt">--</b></div></div>
        <div class="grid2" id="lvlBtns" hidden><button id="bLvlSet" class="zone ghost">Set as level</button><button id="bLvlClr" class="zone ghost">Clear</button></div>
      </div>
      <div class="card" id="engCard">
        <div class="row" style="align-items:center"><div class="caps ic">${svg('van')}Engine</div><div id="vehAge" class="sub">--</div></div>
        <div class="grid2"><svg id="gFuel" class="inst" viewBox="0 0 200 200" role="img" aria-label="Fuel"></svg><svg id="gVolt" class="inst" viewBox="0 0 200 200" role="img" aria-label="Starter battery"></svg></div>
        <div id="vehLast" class="sub" style="text-align:center" hidden></div>
        <div class="row" style="align-items:center"><div id="eng" class="annun" role="status">Engine<br>run</div>
          <div class="odow"><div id="odo" class="odo" role="img" aria-label="Odometer"></div><span class="sub">Miles</span></div></div>
        <div id="eIdle" class="idlewarn" role="status" hidden></div>
      </div>
      <div class="card map" id="map">
        <div class="row" style="align-items:center">
          <div><div class="caps">Location</div><div class="place" id="mapPlace"></div></div>
          <a class="glink" id="mapNav" target="_blank" rel="noopener" aria-label="Directions in Google Maps" title="Directions in Google Maps" hidden>G</a>
        </div>
        <div class="coord" id="mapLbl">--</div>
        <a class="mapbox" id="mapOpen" target="_blank" rel="noopener" aria-label="Open the map" hidden><iframe id="mapFrame" title="Map of Vincent's location" loading="lazy" referrerpolicy="no-referrer" tabindex="-1"></iframe></a>
        <a class="mlink" id="mapApple" target="_blank" rel="noopener" hidden>Open in Maps</a>
      </div>
    </section>
  </main>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <radialGradient id="gBez" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#4a524f"/><stop offset=".8" stop-color="#1d2221"/><stop offset="1" stop-color="#0d100f"/></radialGradient>
  </defs></svg>
  <nav aria-label="Pages"><div class="in">${PAGES.map(([id, name, ic]) => `<a href="#${id}" data-p="${id}">${svg(ic)}${name}</a>`).join('')}</div></nav>
  <div id="sheet" class="sheet" hidden><div class="scrim" id="hScrim"></div>
    <div class="panel" role="dialog" aria-modal="true" aria-labelledby="hTitle">
      <div class="row" style="align-items:center"><div><div class="caps" id="hSub">History</div><h2 id="hTitle">--</h2></div>
        <button id="hClose" class="ghost icon" aria-label="Close">${svg('close')}</button></div>
      <div class="hstats"><div><div class="sub">Now</div><b id="hNow">--</b></div><div><div class="sub">Low</div><b id="hMin">--</b></div><div><div class="sub">High</div><b id="hMax">--</b></div></div>
      <div class="hbox"><svg id="hGraph" class="hgraph" viewBox="0 0 340 196" role="img" aria-label="History graph"></svg><div id="hMsg" class="hmsg" hidden></div></div>
      <div class="seg" role="group" aria-label="Range">${HRANGES.map(([r, l]) => `<button data-r="${r}">${l}</button>`).join('')}</div>
    </div></div>
  <div id="diag" class="sheet" hidden><div class="scrim" id="dScrim"></div>
    <div class="panel dpanel" role="dialog" aria-modal="true" aria-labelledby="dTitle">
      <div class="row" style="align-items:center"><div><div class="caps">Main unit</div><h2 id="dTitle">Diagnostics</h2></div>
        <button id="dClose" class="ghost icon" aria-label="Close">${svg('close')}</button></div>
      <div id="dBody"></div>
    </div></div>`;
  document.body.prepend(root);
}

// Wide layout (laptop or large screen): every page shows at once in a 3 by 3 grid and the tab bar is hidden.
// Keep this query the same as the one in van-ui.css.
const WIDE = window.matchMedia('(min-width: 1100px) and (min-height: 600px)');
// Wide: the 9 blocks move into 3 column stacks (.wcol), so a tall block makes only its own column longer (shared grid
// rows left gaps under the shorter blocks). The Fridge card goes to the third column, which has the room. Narrow: each block goes back to its place in its page section.
const WCOLS = [['p-light', 'heatCol', 'lvlCard'], ['p-energy', 'fhCard', 'engCard'], ['p-water', 'fcCol', 'frCard', 'map']];
const wHome = {};   // block id -> placeholder comment at its narrow place
function arrange() {
  const pages = $('#pages'), wide = WIDE.matches, have = !!pages.querySelector(':scope > .wcol');
  if (wide === have) return;
  if (wide) {
    for (const ids of WCOLS) {
      const col = document.createElement('div');
      col.className = 'wcol';
      pages.append(col);   // first, so a block inside an already moved one (frCard in heatCol) is still found
      for (const id of ids) {
        const el = $('#' + id);
        if (!wHome[id]) wHome[id] = document.createComment(id);
        el.before(wHome[id]);
        col.append(el);
      }
    }
  } else {
    for (const ids of WCOLS) for (const id of ids) wHome[id].replaceWith($('#' + id));
    pages.querySelectorAll(':scope > .wcol').forEach((c) => c.remove());
  }
}
function show() {
  arrange();
  // A home screen app opens without a hash, so fall back to the last page shown on this phone.
  let id = location.hash.slice(1);
  if (!PAGES.some((p) => p[0] === id)) { try { id = localStorage.getItem('van.page') || ''; } catch (_) { id = ''; } }
  const page = PAGES.find((p) => p[0] === id) || PAGES[0];
  try { localStorage.setItem('van.page', page[0]); } catch (_) {}
  for (const [p] of PAGES) $('#p-' + p).hidden = !WIDE.matches && p !== page[0];
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.dataset.p === page[0]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('#title').textContent = WIDE.matches ? 'Overview' : page[1];
  render();
}

// ESPHome web_server v3 sends sensor values as numbers, but number values and climate temperatures as strings
// ("120", "21.5", "NA"). MQTT payloads arrive as text too. fnum takes either.
const fnum = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return typeof n === 'number' && isFinite(n) ? n : NaN; };
const num = (id) => fnum(S[id] && S[id].value);
const on = (id) => !!S[id] && S[id].state === 'ON';
const bon = (id) => !!S[id] && S[id].value === true;   // binary sensor
const bri = (id) => (S[id] && typeof S[id].brightness === 'number' ? S[id].brightness : 0);
const fmt = (v, d = 0) => (isNaN(v) ? '--' : v.toFixed(d));
const cToF = (c) => c * 1.8 + 32;
const fToC = (f) => (f - 32) / 1.8;
// Outside, °F: the main unit's value (the van's air temperature while the WiCAN sends it, else the forecast for this
// hour). Older main unit builds have only the forecast.
const heaterOn = () => { const h = S['climate/Heater'] || {}; return !!h.mode && h.mode !== 'OFF'; };
const outsideF = () => { const o = num('sensor/Outside temperature'); return isNaN(o) ? num('sensor/Hourly 1 temperature') : o; };

// ---- Transports. Each has start(), light(name, on, brightness), toggle(name), heater({mode} or {target}). ----
const AWAY = window.VAN_AWAY || null;

function localTransport() {
  const post = (path) => fetch(path, { method: 'POST' }).catch(() => {});
  const L = (name, action, q = '') => post(`/light/${encodeURIComponent(name)}/${action}${q}`);
  return {
    start() {
      const es = new EventSource('/events');
      es.addEventListener('open', () => setLink('ok'));
      es.addEventListener('error', () => setLink('bad'));
      es.addEventListener('state', (e) => {
        try { const d = JSON.parse(e.data); if (d.id) update(d.id, d); } catch (_) {}
      });
    },
    light: (name, onOff, b) => (onOff ? L(name, 'turn_on', b ? `?brightness=${b}` : '') : L(name, 'turn_off')),
    toggle: (name) => L(name, 'toggle'),
    dump: (open) => post(`/switch/Grey%20dump/${open ? 'turn_on' : 'turn_off'}`),
    prime: () => post('/button/Heater%20prime%20fuel/press'),
    level: (set) => post('/button/' + encodeURIComponent(set ? 'Level: set here' : 'Level: clear') + '/press'),
    live: (on) => post(`/switch/Leveling%20fast%20poll/${on ? 'turn_on' : 'turn_off'}`),
    fridge: (on) => post(`/switch/Fridge/${on ? 'turn_on' : 'turn_off'}`),
    fridgeSet: (i, v) => post(`/number/Fridge%20zone%20${i}%20set/set?value=${v}`),
    fridgeZone: (i, on) => post(`/switch/Fridge%20zone%20${i}%20power/${on ? 'turn_on' : 'turn_off'}`),
    heater: (o) => post('/climate/Heater/set?' + (o.mode ? 'mode=' + o.mode : 'target_temperature=' + o.target.toFixed(2))),
    // Heater run modes (main unit: Heater time left, Heater start time, Heater start run for, Heater scheduled start).
    run: (m) => post(`/number/Heater%20time%20left/set?value=${m}`),
    startAt: async (hhmm, m) => {
      await post(`/time/Heater%20start%20time/set?value=${hhmm}:00`);
      await post(`/number/Heater%20start%20run%20for/set?value=${m}`);
      await post('/switch/Heater%20scheduled%20start/turn_on');
    },
    startOff: () => post('/switch/Heater%20scheduled%20start/turn_off'),
    // Power: climate preset and fan mode (gear). Heat: one more request after the power one has been taken.
    power: async (p, heat) => {
      await post('/climate/Heater/set?' + (p === 'T' ? 'preset=Thermostat' : `preset=Manual&fan_mode=${p}`));
      if (heat) await post('/climate/Heater/set?mode=HEAT');
    },
    // GET /history on the main unit. null when it does not answer.
    history: async (k, r) => {
      try {
        const res = await fetch(`/history?k=${k}&range=${r}`, { cache: 'no-store' });
        return res.ok ? await res.json() : null;
      } catch (_) { return null; }
    },
  };
}

// ESPHome MQTT topics: <prefix>/<domain>/<object_id>/state and .../command. object_id is the
// name in snake case with anything outside [a-zA-Z0-9_-] replaced (esphome/helpers.py).
const NAMES = {
  light: ['Roof white', 'Roof red', 'Floor', 'Awning'],
  sensor: ['Battery', 'Battery voltage', 'Battery current', 'Battery power', 'Time to empty', 'Solar', 'Alternator', 'Loads',
    'Fresh tank', 'Grey tank', 'Cabin temperature', 'Grey dump time left', 'Van UTC offset',
    'Fuel level', 'Starter battery', 'Fuel level (estimated)', 'Heater days since run', 'Engine days since run',
    'Odometer', 'Outside temperature', 'Outside temperature (van)',
    'Pitch', 'Roll', 'Battery 1 temperature', 'Battery 2 temperature', 'Battery imbalance',
    'Fridge zone 1', 'Fridge zone 2', 'Fridge current (hour avg)', 'Fridge compressor duty 1h', 'Fridge compressor duty 24h',
    'C1000 battery', 'C1000 in', 'C1000 out',
    ...[1, 2, 3, 4, 5].flatMap((i) => [`Forecast ${i} high`, `Forecast ${i} low`, `Forecast ${i} sky`, `Forecast ${i} rain chance`]),
    'Forecast day of week', 'Forecast night', 'Hourly first hour',
    ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => [`Hourly ${i} temperature`, `Hourly ${i} rain chance`])],
  binary_sensor: ['Grey dump open', 'Engine running', 'Fuel level estimated', 'Heater low fuel lock', 'Heater run due', 'Engine run due',
    'Fridge zone 1 lid', 'Fridge zone 2 lid', 'Fridge connected', 'C1000 car socket on', 'C1000 AC on'],
  text_sensor: ['Heater low fuel stop', 'Vehicle data time', 'Heater fault', 'Heater state', 'Tilt time', 'Level state',
    'Heater next start', 'Fridge history'],
  number: ['Van latitude', 'Van longitude', 'Dump time', 'Heater time left', 'Fridge zone 1 set', 'Fridge zone 2 set'],
  switch: ['Heater scheduled start', 'Fridge', 'Fridge zone 1 power', 'Fridge zone 2 power'],
  climate: ['Heater'],
};
const CMD = 'command';   // main unit: van-main/command (heater climate mode topic and script van_cmd)
const oid = (name) => name.replace(/ /g, '_').toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_');

function mqttTransport(cfg) {
  const byOid = {};
  // ESPHome publishes text sensors under the sensor domain (<prefix>/sensor/<object_id>/state).
  for (const [dom, list] of Object.entries(NAMES)) for (const n of list) byOid[`${dom === 'text_sensor' ? 'sensor' : dom}/${oid(n)}`] = `${dom}/${n}`;
  const P = cfg.prefix;
  let client = null, vanOnline = false;
  const pub = (t, m) => client && client.publish(`${P}/${t}`, m, { qos: 0, retain: false });
  const link = () => setLink(!client || !client.connected ? 'bad' : vanOnline ? 'ok' : 'off');
  return {
    start() {
      client = window.mqtt.connect(cfg.url, {
        username: cfg.username, password: cfg.password, clean: true, reconnectPeriod: 5000, connectTimeout: 10000,
        clientId: 'van-away-' + Math.random().toString(16).slice(2, 10),
      });
      client.on('connect', () => { client.subscribe(`${P}/#`); link(); });
      client.on('close', link);
      client.on('error', (e) => { if (/auth|not authorized|bad user/i.test(String(e && e.message))) signOut('Wrong user name or password.'); });
      client.on('message', (topic, buf) => {
        const msg = buf.toString();
        if (topic === `${P}/status`) { vanOnline = msg === 'online'; link(); return; }
        const t = topic.slice(P.length + 1).split('/');      // domain, object_id, ...rest
        // History summaries, retained: <prefix>/history/<key>/<range>, the same JSON as GET /history. The full 24 h
        // comes every 6 h; <key>/recent (every hour) has the 24 h points since 1 h before the last full one.
        if (t[0] === 'history' && t.length === 3) {
          try { HIST[`${t[1]}/${t[2]}`] = JSON.parse(msg); } catch (_) { return; }
          const hit = hOpen && (hOpen.r === t[2] || (t[2] === 'recent' && hOpen.r === '24h'));
          if (hit && hOpen.k === t[1]) {
            hOpen.data = T.historyNow(hOpen.k, hOpen.r); hOpen.state = hOpen.data ? 'ok' : 'wait'; drawHist();
          }
          if (hit && HDUTY[hOpen.k] && HDUTY[hOpen.k][0] === t[1]) { hOpen.duty = T.historyNow(t[1], hOpen.r); drawHist(); }
          return;
        }
        const id = byOid[`${t[0]}/${t[1]}`];
        if (!id) return;
        const rest = t.slice(2).join('/');
        if (id.startsWith('text_sensor/') && rest === 'state') {
          update(id, { value: msg, state: msg });
        } else if (t[0] === 'light' && rest === 'state') {
          try { const j = JSON.parse(msg); update(id, { state: j.state, brightness: j.brightness }); } catch (_) {}
        } else if ((t[0] === 'sensor' || t[0] === 'number') && rest === 'state') {
          update(id, { value: parseFloat(msg) });
        } else if (t[0] === 'binary_sensor' && rest === 'state') {
          update(id, { value: msg === 'ON' });
        } else if (t[0] === 'switch' && rest === 'state') {
          update(id, { state: msg });
        } else if (t[0] === 'climate') {
          if (rest === 'mode/state') update(id, { mode: msg.toUpperCase() });
          else if (rest === 'current_temperature/state') update(id, { current_temperature: parseFloat(msg) });
          else if (rest === 'target_temperature/state') update(id, { target_temperature: parseFloat(msg) });
          else if (rest === 'action/state') update(id, { action: msg.toUpperCase() });
          else if (rest === 'preset/state') update(id, { custom_preset: msg });       // Manual or Thermostat
          else if (rest === 'fan_mode/state') update(id, { custom_fan_mode: msg });   // gear 1 to 5
        }
      });
    },
    light: (name, onOff, b) => pub(`light/${oid(name)}/command`, JSON.stringify(onOff ? (b ? { state: 'ON', brightness: b } : { state: 'ON' }) : { state: 'OFF' })),
    toggle: (name) => pub(`light/${oid(name)}/command`, JSON.stringify({ state: on('light/' + name) ? 'OFF' : 'ON' })),
    dump: (open) => pub('switch/grey_dump/command', open ? 'ON' : 'OFF'),
    prime: () => {},   // no command topic away (the button is hidden there)
    live: () => {},    // no command topic away (the Live toggle is hidden there)
    level: () => {},   // the same: in the van only
    // Away heater and fridge commands go on one topic, CMD (main unit: the heater climate's mode topic and script
    // van_cmd). The set point goes as "TARGET <°C>".
    fridge: (on) => pub(CMD, on ? 'FRIDGE ON' : 'FRIDGE OFF'),
    fridgeSet: (i, v) => pub(CMD, `FRIDGE${i} SET ${Math.round(v)}`),   // whole °F
    fridgeZone: (i, on) => pub(CMD, `FRIDGE${i} ${on ? 'ON' : 'OFF'}`),
    heater: (o) => pub(CMD, o.mode ? o.mode : `TARGET ${o.target.toFixed(2)}`),
    run: (m) => pub(CMD, `RUN ${m}`),
    startAt: (hhmm, m) => pub(CMD, `START ${hhmm} ${m}`),
    startOff: () => pub(CMD, 'START OFF'),
    power: (p, heat) => pub(CMD, `${heat ? 'HEAT' : 'POWER'} ${p}`),
    history: async (k, r) => histAway(k, r),
    historyNow: (k, r) => histAway(k, r),
  };
}

let linkSt = '';                  // 'ok' while the van's values are live
function setLink(st) {
  linkSt = st;
  const dot = $('#link');
  dot.className = 'dot ' + (st === 'ok' ? 'ok' : st === 'bad' ? 'bad' : '');
  dot.title = st === 'ok' ? 'Connected' : st === 'off' ? 'Vincent is offline' : 'Not connected';
  const b = $('#banner');
  if (!AWAY) { b.hidden = true; return; }
  b.hidden = st === 'ok';
  b.textContent = st === 'off' ? 'Vincent is offline. Last values shown.' : 'Connecting to the broker…';
}
function update(id, d) { S[id] = Object.assign(S[id] || {}, d); schedule(); }

// Away sign-in: broker user name and password, kept on this phone only (localStorage).
const CRED_KEY = 'van-away-login';
function loadCreds() { try { return JSON.parse(localStorage.getItem(CRED_KEY) || 'null'); } catch (_) { return null; } }
function signOut(why) {
  try { localStorage.removeItem(CRED_KEY); } catch (_) {}
  location.hash = why ? '#signin-' + encodeURIComponent(why) : '';
  location.reload();
}
function signIn() {
  const why = decodeURIComponent((location.hash.match(/^#signin-(.*)$/) || [])[1] || '');
  const box = document.createElement('div');
  box.id = 'van';
  box.innerHTML = `<header><div class="brand"><div class="name">Vincent</div><h1>Sign in</h1></div></header><main>
    <form class="card" id="login" autocomplete="on">
      <div class="caps">Sign in to Vincent</div>
      ${why ? `<div style="color:var(--red)">${why}</div>` : ''}
      <label class="fld">User name<input name="username" autocomplete="username" required></label>
      <label class="fld">Password<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="on" type="submit">Sign in</button>
      <div class="sub" style="overflow-wrap:anywhere">Saved on this phone only. The broker address is ${(() => { try { return new URL(AWAY.url).hostname; } catch (_) { return AWAY.url; } })()}.</div>
    </form></main>`;
  document.body.prepend(box);
  $('#login').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { localStorage.setItem(CRED_KEY, JSON.stringify({ username: f.get('username'), password: f.get('password') })); } catch (_) {}
    location.hash = ''; location.reload();
  });
}

function render() {
  // Lighting
  const red = on('light/Roof red');
  const act = red ? 'light/Roof red' : 'light/Roof white';
  const lvl = on(act) ? Math.round(bri(act) / 2.55) : 0;
  const accent = red ? 'var(--red)' : 'var(--amber)';
  // After a slider release the page shows the new level until the state agrees or 5 s pass (the MQTT round trip).
  if (lvlHold && (Date.now() > lvlHold.until || Math.abs(lvl - lvlHold.v) <= 1)) lvlHold = null;
  const want = lvlHold ? lvlHold.v : lvl;
  if (!dragging) $('#lvl').value = want;
  const shown = dragging ? $('#lvl').value : want;
  $('#lvlLbl').textContent = shown + '%';
  $('#lvlLbl').style.color = accent;
  // The thumb centre moves from 28px to (width - 28px). End the fill there, under the thumb.
  const stop = `calc(28px + (100% - 56px) * ${shown / 100})`;
  $('#lvl').style.background = `linear-gradient(90deg, ${accent} ${stop}, var(--line) ${stop})`;
  $('#modeLbl').textContent = red ? 'Red, night mode' : 'Warm white';
  $('#bWhite').classList.toggle('on', !red); $('#bRed').classList.toggle('on', red);
  $('#bWhite').setAttribute('aria-pressed', !red); $('#bRed').setAttribute('aria-pressed', red);
  for (const [b, id] of [['#bFloor', 'light/Floor'], ['#bAwn', 'light/Awning']]) {
    $(b).classList.toggle('on', on(id)); $(b).setAttribute('aria-pressed', on(id));
  }
  const soc = num('sensor/Battery');

  // Energy
  const cur = num('sensor/Battery current');
  $('#hbatt').innerHTML = battery(soc, cur > 0.2) + `<span>${fmt(soc)}%</span>`;
  $('#hbatt').title = 'Battery';
  const hc = fnum((S['climate/Heater'] || {}).current_temperature);
  $('#htemp').innerHTML = svg('env') + `<span>${isNaN(hc) ? '--' : Math.round(cToF(hc))}°F</span>`;
  // Van local time: this phone's clock plus the van's UTC offset (from the forecast), as on the screens.
  const off = num('sensor/Van UTC offset');
  $('#clock').textContent = isNaN(off) ? '--:--' : (() => {
    const d = new Date(Date.now() + off * 60000), h = d.getUTCHours(), m = d.getUTCMinutes();
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  })();
  $('#htemp').title = 'Cabin';
  $('#soc').textContent = fmt(soc) + '%';
  $('#socBar').style.width = (isNaN(soc) ? 0 : soc) + '%';
  $('#chg').textContent = isNaN(cur) ? '--' : cur > 0.2 ? `Charging +${cur.toFixed(1)} A` : cur < -0.2 ? `Using ${(-cur).toFixed(1)} A` : 'Resting';
  let ttl = '';
  if (!isNaN(soc) && !isNaN(cur) && Math.abs(cur) >= 0.2) {
    const h = cur > 0 ? ((100 - soc) / 100) * BANK_AH / cur : (soc / 100) * BANK_AH / -cur;
    ttl = (cur > 0 ? 'Full in about ' : 'Empty in about ') + Math.round(h) + ' h';
  }
  $('#ttl').textContent = ttl;
  const sol = num('sensor/Solar'), alt = num('sensor/Alternator');
  $('#sol').textContent = fmt(sol) + ' W'; $('#alt').textContent = fmt(alt) + ' W';
  $('#load').textContent = fmt(num('sensor/Loads')) + ' W';   // main unit sensor Loads, NAN until MPPT and battery are fresh
  // Battery temperatures (main unit: Battery 1 temperature, Battery 2 temperature, in °C). LiTime blocks charging
  // below 32 °F and lets it start again above 41 °F (specs.md). NAN when the battery has not answered for 90 s.
  for (const i of [1, 2]) {
    const f = cToF(num(`sensor/Battery ${i} temperature`));
    const [txt, col] = isNaN(f) ? ['No data', ''] : f < 32 ? ['Too cold', 'var(--red)']
      : f <= 41 ? ['May not charge', 'var(--amber)'] : ['OK to charge', ''];
    $(`#bt${i}`).textContent = fmt(f) + '°F'; $(`#bt${i}`).style.color = col;
    $(`#bt${i}s`).textContent = txt; $(`#bt${i}s`).style.color = col;
  }
  // Battery imbalance (main unit): top half minus bottom half of the 2S bank, from the SmartShunt midpoint. Amber over
  // 0.2 V (ESTIMATE: about 1.5% of a 13.2 V half; Victron's default midpoint alarm is 2%).
  const imb = num('sensor/Battery imbalance');
  $('#imb').textContent = isNaN(imb) ? '-- V' : Math.abs(imb).toFixed(2) + ' V';
  $('#imb').style.color = !isNaN(imb) && Math.abs(imb) > 0.2 ? 'var(--amber)' : '';
  $('#imbs').textContent = isNaN(imb) ? 'No data' : Math.abs(imb) > 0.2 ? 'Check' : 'OK';
  $('#imbs').style.color = $('#imb').style.color;
  // Anker C1000 Gen 2 over Bluetooth (component anker_solix): battery %, total in and out, the car socket and AC
  // outputs. NAN when it has not answered for 3 polls (out of range, off, or the Anker app holds the link).
  const cS = num('sensor/C1000 battery'), cI = num('sensor/C1000 in'), cO = num('sensor/C1000 out');
  $('#c1kSoc').textContent = fmt(cS) + '%';
  const cOn = [bon('binary_sensor/C1000 car socket on') && 'car socket', bon('binary_sensor/C1000 AC on') && 'AC'].filter(Boolean);
  // Time to empty or full: the C1000 sends none, so it is worked out here from the rated 1,024 Wh (Anker spec page)
  // and the net power. Rough: no conversion losses, no app charge limits, and the load changes (heater, compressor).
  const cNet = cI - cO;
  const cHrs = isNaN(cS) || isNaN(cNet) || Math.abs(cNet) < 3 ? NaN
    : cNet < 0 ? (cS / 100 * C1K_WH) / -cNet : ((100 - cS) / 100 * C1K_WH) / cNet;
  const cDur = (h) => h >= 48 ? `${Math.round(h / 24)} d` : h >= 1 ? `${Math.round(h)} h` : `${Math.max(1, Math.round(h * 60))} min`;
  $('#c1kSub').textContent = isNaN(cS) ? 'No data'
    : `In ${fmt(cI)} W, out ${fmt(cO)} W` + (cOn.length ? `, ${cOn.join(' and ')} on` : '')
      + (isNaN(cHrs) ? '' : `. About ${cDur(cHrs)} to ${cNet < 0 ? 'empty' : 'full'}`);
  const bv = num('sensor/Battery voltage');
  $('#bank').textContent = (isNaN(soc) ? '-- kWh' : `${(soc / 100 * BANK_KWH).toFixed(1)} kWh`) + ` of ${BANK_KWH} kWh, ` + (isNaN(bv) ? '-- V' : bv.toFixed(1) + ' V');
  // Van data from the WiCAN PRO: only while the van is awake and Starlink is up, so show how old it is.
  // Fuel: "Fuel level (estimated)" is the real reading while fresh, else the last reading less the heater fuel
  // since it ("Fuel level estimated" true). Older main unit builds have only "Fuel level".
  const fEst = num('sensor/Fuel level (estimated)'), isEst = bon('binary_sensor/Fuel level estimated');
  const fuel = isNaN(fEst) ? num('sensor/Fuel level') : fEst, sv = num('sensor/Starter battery');
  // Vehicle data time: UTC, ISO 8601 text ("2026-12-22T17:09:32Z").
  const seen = Date.parse((S['text_sensor/Vehicle data time'] || {}).value || '') / 1000;
  // Over 5 min old (the WiCAN sleeps about 5 min after the engine stops): the gauges are dimmed and a line says
  // these are the last values, so an old charging voltage does not look live.
  const vAge = Date.now() / 1000 - seen, stale = !isNaN(seen) && vAge > 300;
  // Fuel gauge: red band at or under the heater low fuel cutoff (number "Heater fuel cutoff", web page only, not
  // on MQTT; the away page uses the default 20 %).
  const cut = num('number/Heater fuel cutoff');
  $('#gFuel').innerHTML = dial({ min: 0, max: 100, v: fuel, bands: [[0, isNaN(cut) ? 20 : cut, 'r']],
    majors: [[0, 'E'], [25, '¼'], [50, '½'], [75, '¾'], [100, 'F']], minor: 12.5,
    label: isEst ? 'Fuel est.' : 'Fuel', read: isNaN(fuel) ? '' : Math.round(fuel) + '%' });
  $('#gFuel').setAttribute('aria-label', isNaN(fuel) ? 'Fuel: no data' : `Fuel ${Math.round(fuel)}%${isEst ? ', estimated: last reading less the heater fuel since it' : ''}`);
  // Starter battery voltmeter, 10 to 16 V. Bands: typical lead-acid ranges (README, "Van tab").
  $('#gVolt').innerHTML = dial({ min: 10, max: 16, v: sv, bands: [[10, 11.8, 'r'], [11.8, 12.2, 'a'], [12.4, 14.8, 'g'], [15, 16, 'r']],
    majors: [10, 11, 12, 13, 14, 15, 16].map((v) => [v, String(v)]), minor: 0.5, label: 'Starter V', read: isNaN(sv) ? '' : sv.toFixed(2) + ' V' });
  $('#gVolt').setAttribute('aria-label', isNaN(sv) ? 'Starter battery: no data' : `Starter battery ${sv.toFixed(2)} V`);
  for (const q of ['#gFuel', '#gVolt']) $(q).classList.toggle('stale', stale);
  const last = [isNaN(fuel) ? '' : Math.round(fuel) + '% fuel', isNaN(sv) ? '' : sv.toFixed(1) + ' V'].filter(Boolean).join(', ');
  $('#vehLast').hidden = !stale || !last;
  $('#vehLast').textContent = `Last: ${last}, ${ago(vAge).replace(/^Read /, '')}.`;
  const eng = S['binary_sensor/Engine running'];
  const run = !!eng && eng.value === true;
  $('#eng').classList.toggle('lit', run);
  $('#eng').title = !eng ? 'Engine running: no data' : run ? 'Engine running' : 'Engine off';
  // Low fuel stop (main unit guard) and the monthly heater run reminder.
  const stopTxt = (S['text_sensor/Heater low fuel stop'] || {}).value || '';
  const lowLock = bon('binary_sensor/Heater low fuel lock');
  $('#fuelBanner').hidden = !stopTxt && !lowLock;
  $('#fuelBanner').textContent = (stopTxt ? stopTxt + '.' : 'Low fuel, engine off.') + ' To start the heater anyway, tap Heater off twice within 10 s.';
  // Idle reminders (owner, 2027-01-01): a line on the card only past the interval (main unit "... run due"), nothing
  // otherwise.
  const due = bon('binary_sensor/Heater run due'), rd = num('sensor/Heater days since run');
  $('#hIdle').hidden = !due;
  $('#hIdle').textContent = `Heater not run in ${isNaN(rd) ? 'over a month' : Math.round(rd) + ' days'}. Run it for 15 min to keep the pump and fuel line moving.`;
  const edue = bon('binary_sensor/Engine run due'), ed = num('sensor/Engine days since run');
  $('#eIdle').hidden = !edue;
  $('#eIdle').textContent = `Engine not run in ${isNaN(ed) ? 'a while' : Math.round(ed) + ' days'}.`;
  $('#vehAge').textContent = isNaN(seen) ? 'No reading yet' : ago(Date.now() / 1000 - seen);
  const odo = num('sensor/Odometer');
  // Odometer: 6 drums of whole miles and a white tenths drum.
  const od = isNaN(odo) ? '------' : String(Math.floor(odo) % 1e6).padStart(6, '0');
  $('#odo').innerHTML = [...od].map((c) => `<i>${c}</i>`).join('') + `<i class="t">${isNaN(odo) ? '-' : Math.floor(odo * 10) % 10}</i>`;
  $('#odo').classList.toggle('na', isNaN(odo));
  $('#odo').setAttribute('aria-label', isNaN(odo) ? 'Odometer: no data' : `Odometer ${odo.toFixed(1)} miles`);

  // Plumbing
  for (const [n, id] of [['fr', 'sensor/Fresh tank'], ['gr', 'sensor/Grey tank']]) {
    const v = num(id); $('#' + n).textContent = fmt(v) + '%'; $('#' + n + 'Bar').style.height = (isNaN(v) ? 0 : v) + '%';
  }
  const dump = S['binary_sensor/Grey dump open'];
  const open = !!dump && dump.value === true;
  // Remote dump: tap twice to open (the first tap arms for 4 s), one tap to close.
  // The main unit closes the valve after "Dump time" by itself and sends the seconds left
  // (sensor "Grey dump time left"). Between its updates the page counts down on its own.
  const leftNow = num('sensor/Grey dump time left');
  if (open && !isNaN(leftNow) && leftNow !== leftSeen) { leftSeen = leftNow; leftAt = Date.now(); }
  if (!open) { leftSeen = NaN; leftAt = 0; }
  const bD = $('#bDump');
  const left = leftAt ? Math.max(0, leftSeen - Math.floor((Date.now() - leftAt) / 1000)) : NaN;
  const mmss = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  const dt = num('number/Dump time');
  bD.className = 'dumpb ' + (open ? 'on' : armed ? 'zone on' : 'zone');
  bD.textContent = !dump ? 'No dump' : open ? 'Close dump' : armed ? 'Tap again' : 'Open dump';
  bD.setAttribute('aria-label', !dump ? 'Grey dump unavailable' : open ? 'Grey dump open, close it now' : armed ? 'Tap again to open the grey dump' : 'Open the grey dump');
  bD.disabled = !dump;
  // Under the button: the open time (Dump time), or the time left while open. It closes by itself.
  $('#dumpNote').textContent = open ? (isNaN(left) ? 'Closing by itself' : `Closes in ${mmss(left)}`)
    : isNaN(dt) || !dump ? '' : `Opens for ${mmss(Math.round(dt))}`;
  // Countdown bar while open: time left of "Dump time" (the main unit's total), full at the start.
  const showBar = open && !isNaN(left) && dt > 0;
  $('#dumpBar').hidden = !showBar;
  if (showBar) {
    $('#dumpFill').style.width = `${Math.max(0, Math.min(100, (left / dt) * 100)).toFixed(1)}%`;
    $('#dumpBar').setAttribute('aria-valuenow', Math.round(left));
    $('#dumpBar').setAttribute('aria-valuemax', Math.round(dt));
  }

  // Environment
  const h = S['climate/Heater'] || {};
  const heating = heaterOn();
  const ct = fnum(h.current_temperature), tt = fnum(h.target_temperature);
  $('#cab').textContent = isNaN(ct) ? '--°F' : Math.round(cToF(ct)) + '°F';
  // Set point: the value tapped in (spF) while the van's value agrees with it (within 1 °F: older main unit builds
  // send whole °C), else the van's value. A tapped value the van has not taken 10 s after the send is dropped.
  if (!isNaN(spF) && spSent && Date.now() - spSent > SP_HOLD && !(Math.abs(cToF(tt) - spF) < 1)) spF = NaN;
  const spv = setPoint();
  $('#sp').textContent = isNaN(spv) ? '--°F' : spv + '°F';
  const outT = outsideF();
  $('#outT').textContent = isNaN(outT) ? '--°F' : Math.round(outT) + '°F';
  if (hOpen) $('#hNow').textContent = hFmt((HKEYS[hOpen.k][5] || HKEYS[hOpen.k][3])(), hOpen.k);
  // Status line: what the heater does now (climate action, main unit "Heater state"). The button shows the switch.
  // On: Heating while the burner runs, Cooling in the fan run after a burn, Idle when on and not burning (in
  // Thermostat mode the heater stops when the cabin is warm enough and starts again by itself when it cools).
  // Off: low fuel and fault texts first, then Cooling (fan run after an Off), then Off.
  // Heater fault (main unit "Heater fault"): "Fault: ..." after a failed start (red), "Last fault: ..." for a code
  // the heater still holds with no failed start (amber), "No fault", or empty with no heater status.
  const hf = (S['text_sensor/Heater fault'] || {}).value || '';
  const fNow = /^Fault|locked out/.test(hf), fOld = /^Last fault/.test(hf);
  const hst = ((S['text_sensor/Heater state'] || {}).value || '').toLowerCase();
  const burning = h.action === 'HEATING', cooling = h.action === 'FAN' || hst.startsWith('cooling');
  $('#heatSt').textContent = !heating ? (lowLock ? (heatTap ? 'Low fuel. Tap again to start anyway' : 'Low fuel')
      : fNow ? (/locked out/.test(hf) ? hf : `${hf}. Prime fuel, then start`)
      : fOld ? hf : cooling ? 'Cooling' : due ? 'Run 15 min' : h.mode ? 'Off' : '')
    : burning ? 'Heating' : cooling ? 'Cooling' : h.action ? 'Idle' : '';
  // Flame: amber while burning, dim while on and not burning, none while off.
  $('#heatIc').innerHTML = heating ? svg('flame', burning ? 'var(--amber)' : '') : '';
  $('#heatIc').className = heating && !burning ? 'dim' : '';
  $('#heatIc').hidden = !heating;
  $('#heatSt').style.color = heating ? '' : lowLock || fNow ? 'var(--red)' : fOld ? 'var(--amber)' : '';
  // Fuel prime: in the van only (the away page has no command topic for it), while the heater is off.
  // First tap arms for 4 s, the second sends. The heater pumps for 30 s, then the main unit stops it.
  const bP = $('#bPrime'), priming = primeUntil > Date.now();
  bP.hidden = !!AWAY || (heating && !priming);
  bP.className = primeArmed ? 'zone on' : 'zone ghost';
  bP.disabled = priming;
  bP.textContent = priming ? `Priming fuel, ${Math.ceil((primeUntil - Date.now()) / 1000)} s` : primeArmed ? 'Tap again to prime fuel for 30 s' : 'Prime fuel';
  $('#bHeat').innerHTML = svg('flame') + (heating ? 'Heater on' : 'Heater off');
  renderRun(h, heating, lowLock);
  renderFridge();
  $('#bHeat').classList.toggle('on', !!heating); $('#bHeat').setAttribute('aria-pressed', !!heating);
  // 5 days, as on the screens' forecast page: Today (Tonight from sunset to 1 h before sunrise), Tomorrow, weekdays.
  const dow = num('sensor/Forecast day of week');
  const names = [num('sensor/Forecast night') === 1 ? 'Tonight' : 'Today', 'Tomorrow',
    ...[2, 3, 4].map((i) => (isNaN(dow) ? '--' : WD[(dow + i) % 7]))];
  $('#fc').innerHTML = names.map((d, i) => {
    const hi = num(`sensor/Forecast ${i + 1} high`), lo = num(`sensor/Forecast ${i + 1} low`), c = num(`sensor/Forecast ${i + 1} sky`);
    const pop = num(`sensor/Forecast ${i + 1} rain chance`);
    const [ic, col] = [['sun', 'var(--amber)'], ['cloud', '#9aa6a1'], ['rain', 'var(--blue)'], ['snow', 'var(--blue)']][isNaN(c) ? 1 : c] || ['cloud', '#9aa6a1'];
    return `<div class="dayrow"><span class="dn">${d}</span><span class="di">${svg(ic, col)}</span><b>${fmt(hi)}°</b><b class="lo">${fmt(lo)}°</b><span class="dp">${fmt(pop)}%</span></div>`;
  }).join('');
  // Hourly: 8 slots 3 h apart from the current hour. Temperature at the slot's first hour, highest rain chance of its 3 hours.
  const fh = num('sensor/Hourly first hour');
  // Hourly graph as on the screens' forecast page: temperature line with the value above each point,
  // rain chance as blue bars with the % above each bar (10% or more). 8 slots, 3 h apart.
  {
    const W = 320, cw = W / 8, T0 = 34, T1 = 58, B0 = 74, B1 = 122;
    const ts = [], ps = [], hs = [];
    for (let k = 0; k < 8; k++) {
      ts.push(num(`sensor/Hourly ${k + 1} temperature`)); ps.push(num(`sensor/Hourly ${k + 1} rain chance`));
      const hr = isNaN(fh) ? NaN : (fh + k * 3) % 24;
      hs.push(k === 0 ? 'Now' : isNaN(hr) ? '--' : `${hr % 12 || 12}${hr < 12 ? 'a' : 'p'}`);
    }
    const ok = ts.filter((t) => !isNaN(t)), tmin = Math.min(...ok), tmax = Math.max(...ok);
    const ty = (t) => (tmax > tmin ? T1 - ((t - tmin) / (tmax - tmin)) * (T1 - T0) : (T0 + T1) / 2);
    let g = '';
    for (let k = 0; k < 8; k++) {
      const x = cw * k + cw / 2, p = ps[k], v = isNaN(p) ? 0 : Math.max(0, Math.min(100, p));
      const top = B1 - ((B1 - B0) * v) / 100;
      if (v > 0) g += `<rect x="${x - 9}" y="${top}" width="18" height="${B1 - top}" rx="3" fill="var(--blue)" fill-opacity=".7"/>`;
      if (v >= 10) g += `<text x="${x}" y="${top - 4}" class="gp">${Math.round(v)}%</text>`;
      g += `<text x="${x}" y="${B1 + 18}" class="gh">${hs[k]}</text>`;
    }
    const pts = ts.map((t, k) => (isNaN(t) ? null : [cw * k + cw / 2, ty(t), t])).filter(Boolean);
    if (pts.length >= 2) g += `<polyline points="${pts.map((p) => p[0] + ',' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="var(--amber)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
    for (const [x, y, t] of pts) g += `<circle cx="${x}" cy="${y.toFixed(1)}" r="3" fill="var(--amber)"/><text x="${x}" y="${(y - 9).toFixed(1)}" class="gt">${Math.round(t)}°</text>`;
    $('#fh').innerHTML = `<svg class="hgraph" viewBox="0 0 ${W} 146" role="img" aria-label="Temperature and rain chance, next 24 hours">${g}</svg>`;
  }
  renderLevel();
  const la = num('number/Van latitude'), lo = num('number/Van longitude');
  $('#loc').textContent = isNaN(la) ? 'No location yet. Run the "Van location" shortcut.' : `Forecast for ${la.toFixed(2)}, ${lo.toFixed(2)} (Open-Meteo)`;
  // Location card (Van tab): place name, coordinates as degrees and minutes, a small OpenStreetMap view (no key,
  // no login; needs internet) and links to the map apps. Reload the map only when the spot moves.
  const map = $('#map'), have = !isNaN(la) && !isNaN(lo);
  for (const q of ['#mapNav', '#mapApple']) $(q).hidden = !have;
  // The map box shows only when openstreetmap.org answered (no empty frame with Starlink off).
  $('#mapOpen').hidden = !have || mapNet !== 'ok';
  if (have && !$('#p-van').hidden && mapNet !== 'ok' && mapNet !== 'wait' && Date.now() - mapTry > 60000) probeMap();
  $('#mapLbl').classList.toggle('na', !have);
  if (!have) { map.dataset.at = ''; $('#mapPlace').textContent = ''; $('#mapLbl').textContent = 'No location yet. Run the "Van location" shortcut.'; }
  else {
    const key = `${la.toFixed(4)},${lo.toFixed(4)}`;
    // The map loads when the Van tab first shows (its size is known then) and again when the spot moves.
    if (mapNet === 'ok' && !$('#p-van').hidden && $('#mapFrame').dataset.at !== key) {
      $('#mapFrame').dataset.at = key;
      const dx = 0.03, dy = 0.018;
      $('#mapFrame').src = `https://www.openstreetmap.org/export/embed.html?bbox=${lo - dx},${la - dy},${lo + dx},${la + dy}&layer=mapnik&marker=${la},${lo}`;
    }
    if (map.dataset.at !== key) {
      map.dataset.at = key;
      $('#mapOpen').href = `https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=14/${la}/${lo}`;
      $('#mapNav').href = `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}`;
      $('#mapApple').href = `https://maps.apple.com/?ll=${la},${lo}`;
      $('#mapLbl').innerHTML = `<span>${dm(la, 'N', 'S')}</span><span>${dm(lo, 'E', 'W')}</span>`;
      $('#mapLbl').title = key;
      placeName(la, lo).then((n) => { if (map.dataset.at === key) $('#mapPlace').textContent = n; });
    }
  }
}

// Map reachability: one small no-cors request to openstreetmap.org, 6 s timeout. 'ok', 'down', or 'wait' while
// it runs. Tried again at most once a minute while the Van tab shows.
let mapNet = '', mapTry = 0;
function probeMap() {
  mapNet = 'wait'; mapTry = Date.now();
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000);
  fetch('https://www.openstreetmap.org/favicon.ico', { mode: 'no-cors', cache: 'no-store', signal: ac.signal })
    .then(() => { mapNet = 'ok'; }, () => { mapNet = 'down'; })
    .finally(() => { clearTimeout(t); schedule(); });
}

// 40.0159 -> "N 40°00.95′"
function dm(v, pos, neg) {
  const m = Math.round(Math.abs(v) * 6000) / 100, d = Math.floor(m / 60);
  return `${v < 0 ? neg : pos} ${d}°${(m - d * 60).toFixed(2).padStart(5, '0')}′`;
}

// Town or city for a location: OpenStreetMap Nominatim reverse lookup (free, no key). One lookup per spot,
// kept on this phone, so the 1 request a second limit is never near.
async function placeName(la, lo) {
  const k = `place:${la.toFixed(3)},${lo.toFixed(3)}`;
  try { const c = localStorage.getItem(k); if (c) return c; } catch (_) {}
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${la}&lon=${lo}`);
    const a = (await r.json()).address || {};
    const town = a.city || a.town || a.village || a.hamlet;
    const st = (a['ISO3166-2-lvl4'] || '').split('-')[1] || a.state || '';
    const n = town ? `${town}${st ? ', ' + st : ''}` : a.county ? `Near ${a.county}${st ? ', ' + st : ''}` : (a.state || '');
    try { localStorage.setItem(k, n); } catch (_) {}
    return n;
  } catch (_) { return ''; }
}

// ---- History sheet. Tap a value with the graph mark to open it. Data: T.history (GET /history in the van,
// retained MQTT summaries away). JSON: {s: first bucket start, d: bucket seconds, v: [average], lo, hi}, null = no data.
const HIST = {};                  // away: summaries by "key/range"
// Away 24 h graph: the full 24 h message with the newer points of the recent message laid over it, the window moved
// on to the end of the recent message. Either one alone also works.
function histAway(k, r) {
  const base = HIST[`${k}/${r}`] || null, rec = r === '24h' ? HIST[`${k}/recent`] : null;
  if (!rec || !rec.v || (base && base.d !== rec.d)) return base;
  const d = rec.d, n = base ? base.v.length : Math.round(86400 / d);
  const end = Math.max(base ? base.s + base.v.length * d : 0, rec.s + rec.v.length * d), s = end - n * d;
  const v = new Array(n).fill(null);
  for (const src of base ? [base, rec] : [rec]) {
    src.v.forEach((x, i) => { const j = Math.round((src.s + i * d - s) / d); if (x != null && j >= 0 && j < n) v[j] = x; });
  }
  return Object.assign({}, base || rec, { s, d, v, t: Math.max(base ? base.t : 0, rec.t) });
}
// Live tail for the 24 h graph: the page samples each graph's live value every 30 s while the van's values are live
// (the value holds until the next change, as on the main unit) and fills the 5 min points after the newest history
// point with their mean. So the graph runs to now between the history messages (away: every 10 min, hourly on
// older main unit builds) and between fetches (in the van).
const LIVE = {};                  // key -> [[epoch s, value]], last 24 h
function liveTick() {
  if (linkSt !== 'ok') return;
  const now = Date.now() / 1000;
  for (const k of Object.keys(HKEYS)) {
    const x = HKEYS[k][3]();
    if (isNaN(x)) continue;
    const L = LIVE[k] || (LIVE[k] = []);
    L.push([now, x]);
    while (L.length && L[0][0] < now - 86400) L.shift();
  }
  if (hOpen && hOpen.r === '24h') drawHist();
}
function withLive(k, r, data) {
  const L = LIVE[k];
  if (r !== '24h' || !L || !L.length || (data && !data.v)) return data;
  const d = data ? data.d : 300, n = data ? data.v.length : Math.round(86400 / d), now = Date.now() / 1000;
  const end = Math.max(data ? data.s + n * d : 0, (Math.floor(now / d) + 1) * d), s = end - n * d;
  const v = new Array(n).fill(null), sum = new Array(n).fill(0), cnt = new Array(n).fill(0);
  if (data) data.v.forEach((x, i) => { const j = Math.round((data.s + i * d - s) / d); if (x != null && j >= 0 && j < n) v[j] = x; });
  for (const [t, x] of L) { const j = Math.floor((t - s) / d); if (j >= 0 && j < n) { sum[j] += x; cnt[j]++; } }
  for (let j = 0; j < n; j++) if (cnt[j]) v[j] = sum[j] / cnt[j];   // live readings win: they are newer than the samples
  return Object.assign({}, data || { k }, { s, d, v, t: now, lo: undefined, hi: undefined });
}
// In the van: fetch the open 24 h graph again each minute (the main unit's 1 min samples), with no Loading flash.
async function refreshHist() {
  if (!hOpen || AWAY || hOpen.r !== '24h' || hOpen.state !== 'ok') return;
  const my = hSeq, du = HDUTY[hOpen.k];
  const [d, dd] = await Promise.all([T.history(hOpen.k, hOpen.r), du ? T.history(du[0], hOpen.r) : null]);
  if (d && hOpen && my === hSeq) { hOpen.data = d; if (dd) hOpen.duty = dd; drawHist(); }
}
setInterval(liveTick, 30000);
setInterval(refreshHist, 60000);
let hOpen = null;                 // {k, r} while the sheet is open
let hSeq = 0;
const hFmt = (v, k) => (v == null || isNaN(v) ? '--' : Math.round(v) + (HKEYS[k][1] === 'W' ? ' W' : HKEYS[k][1]));
function openHist(k) {
  if (!HKEYS[k]) return;
  hOpen = { k, r: (hOpen && hOpen.r) || '24h', data: null, duty: null, state: 'load' };
  $('#hTitle').textContent = HKEYS[k][0];
  $('#sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  loadHist();
  $('#hClose').focus();
  liveTick();
}
function closeHist() {
  hOpen = null;
  $('#sheet').hidden = true;
  document.body.style.overflow = '';
}
async function loadHist() {
  if (!hOpen) return;
  const my = ++hSeq, { k, r } = hOpen;
  hOpen.state = 'load';
  hOpen.duty = null;
  drawHist();
  const du = HDUTY[k];
  const [d, dd] = await Promise.all([T.history(k, r), du ? T.history(du[0], r) : null]);
  if (!hOpen || my !== hSeq) return;
  hOpen.data = d;
  hOpen.duty = dd;
  hOpen.state = d ? 'ok' : AWAY ? 'wait' : 'down';
  drawHist();
}
// Van local time parts for a UTC epoch (the van's UTC offset when known, else this phone's zone).
function vanTime(ts) {
  const off = num('sensor/Van UTC offset');
  if (isNaN(off)) { const d = new Date(ts * 1000); return { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), wd: d.getDay(), shift: -d.getTimezoneOffset() * 60 }; }
  const d = new Date((ts + off * 60) * 1000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), wd: d.getUTCDay(), shift: off * 60 };
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Time ticks for the x axis: [epoch, label].
function hTicks(r, t0, t1) {
  const out = [], shift = vanTime(t1).shift;
  const local0 = t0 + shift;
  if (r === '24h' || r === '7d') {
    const step = r === '24h' ? 6 * 3600 : 86400;
    for (let l = Math.ceil(local0 / step) * step; l - shift <= t1; l += step) {
      const t = l - shift, v = vanTime(t);
      out.push([t, r === '24h' ? (v.h === 0 ? WD[v.wd] : `${v.h % 12 || 12}${v.h < 12 ? 'a' : 'p'}`) : WD[v.wd]]);
    }
  } else if (r === '30d') {
    for (let l = Math.ceil(local0 / 86400) * 86400; l - shift <= t1; l += 7 * 86400) {
      const v = vanTime(l - shift); out.push([l - shift, `${MON[v.mo]} ${v.d}`]);
    }
  } else {
    const v0 = vanTime(t0);
    for (let y = v0.y, m = v0.mo + 1; ; m++) {
      if (m > 11) { m = 0; y++; }
      const t = Date.UTC(y, m, 1) / 1000 - shift;
      if (t > t1) break;
      if (m % 2 === 0) out.push([t, m === 0 ? String(y) : MON[m]]);
    }
  }
  return out;
}
function drawHist() {
  if (!hOpen) return;
  const { k, r } = hOpen, data = withLive(k, r, hOpen.data);
  const state = hOpen.state !== 'load' && data && data.v ? 'ok' : hOpen.state;
  const [, unit, , live, fixed, nowFn] = HKEYS[k];
  document.querySelectorAll('#sheet .seg button').forEach((b) => {
    const on = b.dataset.r === r; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  });
  const label = HRANGES.find((x) => x[0] === r)[1].replace(' ', '\u00a0');
  $('#hSub').textContent = `Last ${label}${HDUTY[k] ? ', ' + HDUTY[k][2] : ''}`;
  $('#hNow').textContent = hFmt((nowFn || live)(), k);
  const W = 340, H = 196, X0 = 36, X1 = 332, Y0 = 12, Y1 = 158;
  const v = (data && data.v) || [], lo = (data && data.lo) || v, hi = (data && data.hi) || v;
  const vals = [...lo, ...hi, ...v].filter((x) => x != null);
  const msg = $('#hMsg');
  msg.hidden = !(state !== 'ok' || vals.length === 0);
  msg.textContent = state === 'load' ? 'Loading…' : state === 'down' ? 'Main unit not reachable' : state === 'wait'
    ? 'No history from Vincent yet. He sends it while online.' : 'No history yet';
  // Low and High include the Now value: every range ends now, so Now can never be outside them.
  const nowV = (nowFn || live)(), ext = isNaN(nowV) ? [] : [nowV];
  $('#hMin').textContent = vals.length ? hFmt(Math.min(...lo.filter((x) => x != null), ...ext), k) : '--';
  $('#hMax').textContent = vals.length ? hFmt(Math.max(...hi.filter((x) => x != null), ...ext), k) : '--';
  if (!data || !vals.length) { $('#hGraph').innerHTML = ''; return; }
  // Y scale: 0 to 100 for %, else the data range with a margin; watts start at 0.
  let ymin, ymax;
  if (fixed) [ymin, ymax] = fixed;
  else {
    ymin = Math.min(...vals); ymax = Math.max(...vals);
    if (unit === 'W') ymin = Math.min(0, ymin);
    const pad = Math.max((ymax - ymin) * 0.1, unit === 'W' ? 10 : 2);
    ymax += pad; if (unit !== 'W' || ymin < 0) ymin -= pad;
    const step = (ymax - ymin) / 2, p10 = Math.pow(10, Math.floor(Math.log10(step))), nice = [1, 2, 2.5, 5, 10].map((m) => m * p10).find((m) => m >= step);
    ymin = Math.floor(ymin / nice) * nice; ymax = ymin + 2 * nice;
    while (ymax < Math.max(...vals)) ymax += nice;
  }
  const n = v.length, t0 = data.s, t1 = data.s + n * data.d;
  const xs = (t) => X0 + ((t - t0) / (t1 - t0)) * (X1 - X0);
  const ys = (y) => Y1 - ((y - ymin) / (ymax - ymin)) * (Y1 - Y0);
  let g = '';
  for (let i = 0; i <= 2; i++) {
    const yv = ymin + ((ymax - ymin) * i) / 2, y = ys(yv).toFixed(1);
    g += `<line x1="${X0}" x2="${X1}" y1="${y}" y2="${y}" class="grid"/><text x="${X0 - 6}" y="${(+y + 4).toFixed(1)}" class="ya">${Math.round(yv)}${unit === '°F' ? '°' : ''}</text>`;
  }
  for (const [t, l] of hTicks(r, t0, t1)) {
    const x = xs(t).toFixed(1);
    g += `<line x1="${x}" x2="${x}" y1="${Y0}" y2="${Y1}" class="grid v"/><text x="${x}" y="${Y1 + 18}" class="gh">${l}</text>`;
  }
  // Duty shade (HDUTY), behind the band and the line, clipped to the graph.
  const du = HDUTY[k], dd = hOpen.duty;
  if (du && dd && dd.v && dd.d) dd.v.forEach((x, i) => {
    if (x == null || !(x > 0)) return;
    const a = Math.max(X0, xs(dd.s + i * dd.d)), b = Math.min(X1, xs(dd.s + (i + 1) * dd.d));
    if (b > a) g += `<rect x="${a.toFixed(1)}" y="${Y0}" width="${(b - a).toFixed(2)}" height="${Y1 - Y0}" fill="${du[1]}" fill-opacity="${(0.04 + 0.16 * Math.min(100, x) / 100).toFixed(3)}"/>`;
  });
  // Runs of buckets with data: a band from low to high (when the range has them), then the average line.
  const runs = [];
  let cur = [];
  v.forEach((y, i) => { if (y == null) { if (cur.length) runs.push(cur); cur = []; } else cur.push(i); });
  if (cur.length) runs.push(cur);
  const xc = (i) => xs(t0 + (i + 0.5) * data.d);
  if (data.lo && data.hi) for (const run of runs) {
    const top = run.map((i) => `${xc(i).toFixed(1)},${ys(hi[i]).toFixed(1)}`), bot = run.slice().reverse().map((i) => `${xc(i).toFixed(1)},${ys(lo[i]).toFixed(1)}`);
    if (run.length === 1) continue;
    g += `<polygon points="${top.concat(bot).join(' ')}" fill="var(--amber)" fill-opacity=".16"/>`;
  }
  for (const run of runs) {
    if (run.length === 1) { g += `<circle cx="${xc(run[0]).toFixed(1)}" cy="${ys(v[run[0]]).toFixed(1)}" r="2.5" fill="var(--amber)"/>`; continue; }
    g += `<polyline points="${run.map((i) => `${xc(i).toFixed(1)},${ys(v[i]).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--amber)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  $('#hGraph').innerHTML = g;
  $('#hGraph').setAttribute('aria-label', `${HKEYS[k][0]} over the last ${label}, low ${$('#hMin').textContent}, high ${$('#hMax').textContent}`);
}

// ---- Van tab instruments, inline SVG on a 200 x 200 box: square case with 4 screws, bezel, black face.
// Angles in degrees, 0 = straight up, clockwise.
const pt = (r, a) => { const t = (a * Math.PI) / 180; return [(100 + r * Math.sin(t)).toFixed(1), (100 - r * Math.cos(t)).toFixed(1)]; };
const arc = (r, a, b) => { const [x0, y0] = pt(r, a), [x1, y1] = pt(r, b); return `M${x0} ${y0}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1} ${y1}`; };
const tick = (a, r0, r1, c) => { const [x0, y0] = pt(r0, a), [x1, y1] = pt(r1, a); return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="${c}"/>`; };
// Plain round bezel and black face.
function instCase() {
  return '<circle cx="100" cy="100" r="96" fill="url(#gBez)"/><circle cx="100" cy="100" r="86" class="iface"/>';
}
const naFlag = (y) => `<rect x="58" y="${y}" width="84" height="22" rx="3" class="iflag"/><text x="100" y="${y + 16}" class="iflagt">No data</text>`;
// Round gauge with a 240° sweep. o: min, max, v (NaN = no data), bands [[from, to, 'r'|'a'|'g']], majors [[value, label]],
// minor step, label on the face, read (text in the window).
function dial(o) {
  const A0 = -120, A1 = 120, na = isNaN(o.v);
  const ang = (v) => A0 + ((Math.max(o.min, Math.min(o.max, v)) - o.min) / (o.max - o.min)) * (A1 - A0);
  let g = instCase() + `<g class="${na ? 'dim' : ''}">`;
  for (const [f, t, c] of o.bands) if (t > f) g += `<path d="${arc(78, ang(f), ang(t))}" class="iband ${c}"/>`;
  for (let v = o.min; v <= o.max + 1e-9; v += o.minor) g += tick(ang(v), 83, 74, 'imin');
  for (const [v, l] of o.majors) {
    const [x, y] = pt(58, ang(v));
    g += tick(ang(v), 83, 68, 'imaj') + `<text x="${x}" y="${(+y + 6).toFixed(1)}" class="inum">${l}</text>`;
  }
  g += `<text x="100" y="140" class="ilbl">${o.label}</text></g>`;
  if (na) return g + naFlag(150) + '<circle cx="100" cy="100" r="8" class="icap"/>';
  g += `<rect x="64" y="149" width="72" height="26" rx="4" class="iwin"/><text x="100" y="169" class="ival">${o.read}</text>`;
  return g + `<g transform="rotate(${ang(o.v).toFixed(1)} 100 100)"><path d="M97.4 114 L99 32 L100 24 L101 32 L102.6 114 Z" class="ineedle"/></g>`
    + '<circle cx="100" cy="100" r="9" class="icap"/>';
}
// Tilt dial: a van that tilts with the angle and an amber line along its own axis (nose to tail in the side view,
// side to side in the rear view) through the van to both edges. Each end reads against a ±10° scale at 9 and 3
// o'clock (ticks every 1°, labels at 5 and 10, the 0 mark amber). Drawn 5 times steeper than the real angle (2°
// shows as 10°), so small tilts are easy to see. kind 'p': side view, front to the right; nose up turns it
// counterclockwise. kind 'r': rear view; leaning right (right side lower) turns it clockwise.
const VAN_SIDE = '<path d="M56 116 V88 Q56 80 64 80 H122 Q130 80 134 88 L140 100 Q146 102 146 108 V116 Z" class="ivb"/>'
  + '<path d="M124 86 H129 Q131 86 132 89 L137 99 H124 Z M64 86 H90 V97 H64 Z M96 86 H116 V97 H96 Z" class="ivw"/>'
  + '<circle cx="72" cy="117" r="8" class="ivt"/><circle cx="128" cy="117" r="8" class="ivt"/>';
const VAN_REAR = '<path d="M74 116 V86 Q74 78 82 78 H118 Q126 78 126 86 V116 Z" class="ivb"/>'
  + '<path d="M79 84 H97 V98 H79 Z M103 84 H121 V98 H103 Z" class="ivw"/><path d="M71 116 H129" class="ivl"/>'
  + '<rect x="77" y="116" width="11" height="9" rx="2" class="ivt"/><rect x="112" y="116" width="11" height="9" rx="2" class="ivt"/>';
function tiltDial(v, kind) {
  const na = isNaN(v), X = 5, dir = kind === 'p' ? -1 : 1;
  const a = na ? 0 : dir * X * Math.max(-10, Math.min(10, v));
  let g = instCase() + `<g class="${na ? 'dim' : ''}">`;
  // Colour bands under each scale, the same guide as the readout: green under 2°, amber 2 to 3°, red 3 to 10° (owner 2027-01-01: 2° is not felt).
  const TB = [[-10, -3, 'r'], [-3, -2, 'a'], [-2, 2, 'g'], [2, 3, 'a'], [3, 10, 'r']];
  for (const side of [90, -90]) for (const [f, t, c] of TB) g += `<path d="${arc(80, side + f * X, side + t * X)}" class="iband ${c}"/>`;
  for (const side of [90, -90]) {
    for (let d = -10; d <= 10; d++) if (d) g += tick(side + d * X, 84, d % 5 ? 78 : 72, d % 5 ? 'imin' : 'imaj');
    for (const d of [-10, -5, 5, 10]) { const [x, y] = pt(63, side + d * X); g += `<text x="${x}" y="${(+y + 5).toFixed(1)}" class="inum s">${Math.abs(d)}</text>`; }
    g += tick(side, 86, 70, 'izero');
  }
  // Side words where the low or high end of the line points: front end up or down; the low side for left and right.
  const words = kind === 'p' ? [[22, 'Up'], [158, 'Down']] : [[-158, 'Left'], [158, 'Right']];
  if (!na) for (const [w, t] of words) { const [x, y] = pt(76, w); g += `<text x="${x}" y="${(+y + 4).toFixed(1)}" class="ilbl s">${t}</text>`; }
  g += `<g transform="rotate(${a.toFixed(1)} 100 100)">${kind === 'p' ? VAN_SIDE : VAN_REAR}`
    + '<path d="M15 100 H185" class="iaxis"/><path d="M15 100 l9 -5 v10 z M185 100 l-9 -5 v10 z" class="iaxt"/></g></g>';
  return g + (na ? naFlag(140) : '');
}
function renderLevel() {
  const p = num('sensor/Pitch'), r = num('sensor/Roll');
  const st = (S['text_sensor/Level state'] || {}).value || '';
  const calib = st === 'level' || st === 'measuring';
  $('#tP').innerHTML = tiltDial(p, 'p');
  $('#tR').innerHTML = tiltDial(r, 'r');
  // Readout: "Level" under 0.3°. Colour as a guide only: green under 2°, amber 2 to 3°, red over 3°.
  const word = (v, pos, neg) => (isNaN(v) ? '--' : Math.abs(v) < 0.3 ? 'Level' : `${v > 0 ? pos : neg} ${Math.abs(v).toFixed(1)}°`);
  const col = (v) => (isNaN(v) ? '' : Math.abs(v) < 2 ? 'g' : Math.abs(v) <= 3 ? 'a' : 'r');
  $('#pTxt').textContent = word(p, 'Nose up', 'Nose down'); $('#pTxt').className = col(p);
  $('#rTxt').textContent = word(r, 'Leaning right', 'Leaning left'); $('#rTxt').className = col(r);
  $('#tP').setAttribute('aria-label', 'Front to back: ' + $('#pTxt').textContent);
  $('#tR').setAttribute('aria-label', 'Left to right: ' + $('#rTxt').textContent);
  const msg = calib ? 'Calibrating: drive to finish.' : st === 'none' ? 'Not set up.' : '';
  $('#tiltMsg').hidden = !msg; $('#tiltMsg').textContent = msg;
  const t = Date.parse((S['text_sensor/Tilt time'] || {}).value || '') / 1000, age = Date.now() / 1000 - t;
  $('#tiltAge').textContent = isNaN(t) ? (isNaN(p) ? 'No reading yet' : '') : age >= 90 ? 'Last r' + ago(age).slice(1) : '';
  // Live (switch "Leveling fast poll": tilt read about once a second, off after 15 min). In the van only: the switch
  // has no MQTT topics, and the away login could not send its command. Shown once the switch is in the state.
  const lv = S['switch/Leveling fast poll'], live = on('switch/Leveling fast poll');
  $('#bLive').hidden = !!AWAY || !lv;
  $('#bLive').classList.toggle('on', live); $('#bLive').setAttribute('aria-pressed', live);
  // Set as level: in the van only. First tap arms for 4 s, the second sends.
  $('#lvlBtns').hidden = !!AWAY || isNaN(p);
  $('#bLvlSet').className = lvlArm === 'set' ? 'zone on' : 'zone ghost';
  $('#bLvlSet').textContent = lvlArm === 'set' ? 'Tap again: this is level' : 'Set as level';
  $('#bLvlClr').className = lvlArm === 'clr' ? 'zone on' : 'zone ghost';
  $('#bLvlClr').textContent = lvlArm === 'clr' ? 'Tap again to clear' : 'Clear';
}

// "Read 5 min ago" for the WiCAN values.
function ago(s) {
  if (!(s >= 0)) return 'Read now';
  if (s < 90) return 'Read now';
  if (s < 5400) return `Read ${Math.round(s / 60)} min ago`;
  if (s < 172800) return `Read ${Math.round(s / 3600)} h ago`;
  return `Read ${Math.round(s / 86400)} days ago`;
}

// Heater run modes card. Shown once the main unit sends "Heater time left" (builds from 2026-12-23 on).
// A tapped power or start shows at once and holds until the van's state agrees or 10 s pass.
// Fridge card (main unit dometic_cfx_ble, Dometic CFX3 75DZ over Bluetooth). Shown once the Fridge switch state
// arrives. Away page: everything but the compressor comes over MQTT, so "Cooling" shows on the van page only.
// "x.x A": Fridge current (hour avg), the mean of
// the last hour, new every 10 min.
// Values are °F. Off takes two taps (the first arms for 4 s), On one. Set point steppers (away page: text commands
// on van-main/command, see mqttTransport): 1 °F a tap, clamped to the number's range; a run of taps sends one value 600 ms
// after the last tap, and the card shows the tapped value until the fridge agrees or 10 s pass.
let frArmed = false, frTimer = 0;
// Zone diagram (#frD): the two compartments as the fridge's own panel draws them (CFX3 manual, fig. 3 and 19):
// zone 1 the large one, zone 2 the small one with the cut-away corner over the compressor. Widths are not to scale.
// Zone 1 is on the left as in the rest of the card, so the compressor end (aft in the van) is on the right. Each
// compartment has its temperature, set point stepper and a power switch. The switch turns a zone on with one tap;
// off takes two (the first shows "Off?" for 4 s). A sent state shows at once, and the switch takes no taps until the
// fridge agrees or 10 s pass (2026-12-29: a quick extra tap after "off" turned zone 2 straight back on). Off zones
// are grey. An off zone keeps its temperature (the sensor still reports) and shows "off" in place of the set point
// stepper (owner request 2026-12-29). No taps while the fridge is off or offline.
let frZArmed = 0, frZTimer = 0;
const frZWant = {};   // zone -> { on, at }
const frZOn = (i) => {
  const st = (S[`switch/Fridge zone ${i} power`] || {}).state, w = frZWant[i];
  if (w && ((st === 'ON') === w.on || Date.now() - w.at > 10000)) delete frZWant[i];
  return frZWant[i] ? frZWant[i].on : st === 'ON' ? true : st === 'OFF' ? false : null;
};
function frZTap(i) {
  const sw = S['switch/Fridge'] || {}, lk = S['binary_sensor/Fridge connected'];
  if ((lk && lk.value !== true) || sw.state !== 'ON') return;
  const on = frZOn(i);
  if (on === null || frZWant[i]) return;
  if (on && frZArmed !== i) { frZArmed = i; clearTimeout(frZTimer); frZTimer = setTimeout(() => { frZArmed = 0; render(); }, 4000); render(); return; }
  frZArmed = 0; clearTimeout(frZTimer);
  frZWant[i] = { on: !on, at: Date.now() };
  T.fridgeZone(i, !on);
  setTimeout(render, 10100);
  render();
}
function renderFridgeZones(live) {
  for (const i of [1, 2]) {
    const on = frZOn(i), arm = frZArmed === i, b = $(`#frsw${i}`), grey = on === false || !live;
    $(`#frc${i}`).classList.toggle('zoff', grey);
    b.disabled = !live || on === null || !!frZWant[i];
    b.classList.toggle('on', !!on && !arm);
    b.classList.toggle('arm', arm);
    b.setAttribute('aria-checked', !!on);
    b.textContent = arm ? 'Off?' : '';
    const sp = frSet(i), step = live && on !== false && !isNaN(sp);
    $(`#fz${i}`).textContent = fmt(num(`sensor/Fridge zone ${i}`)) + '°F';
    $(`#fst${i}`).hidden = on === false;
    $(`#fof${i}`).hidden = on !== false;
    $(`#fsv${i}`).textContent = isNaN(sp) ? '--°' : `${fmt(sp)}°`;
    $(`#fst${i}`).querySelectorAll('button').forEach((x) => { x.disabled = !step; });
  }
}
// 24 h graph: text sensor Fridge history (main unit interval, every 15 min, on MQTT retained for the away page):
// per zone 2 hex digits a point, (°F + 20) x 2, ff = no value, oldest first, zones split by "|". The main unit
// keeps the rings in flash across a reboot (fridge_rings.h); the time it was off is empty. The newest point is up to 15 min
// old; the graph puts it at "now". Shown only when opened with the graph button in the card header (remembered per
// browser, van.frg); under 2 points it says "collecting". Faint dashed lines: the current set
// points. A third part (main units from 2026-12-29) has the compressor duty of each 15 min, 0 to 100, ff = no
// value: amber shade behind the lines. Card title: "run N%", Fridge compressor duty 24h (the main unit counts only
// time with the Bluetooth link up; no value under 15 min of known time). Fridge compressor duty 1h is not shown.
const FRC = ['var(--teal)', 'var(--blue)'];
let frGOpen = false;
try { frGOpen = localStorage.getItem('van.frg') === '1'; } catch (_) {}
function renderFridgeGraph() {
  const h = S['text_sensor/Fridge history'], raw = h ? String(h.state != null ? h.state : h.value || '') : '';
  const parts = raw.split('|').map((z) => (z.match(/../g) || []).map((b) => { const v = parseInt(b, 16); return v === 255 || isNaN(v) ? NaN : v; }));
  const zs = parts.slice(0, 2).map((z) => z.map((v) => v / 2 - 20)), cmp = parts[2] || [];
  const n = Math.max(0, ...zs.map((z) => z.length));
  $('#bFrG').setAttribute('aria-expanded', frGOpen);
  $('#bFrG').classList.toggle('on', frGOpen);
  $('#frG').hidden = !frGOpen;
  if (!frGOpen) return;
  if (n < 2) { $('#frG').innerHTML = '<div class="sub frgn">24 h graph: collecting</div>'; return; }
  const W = 400, H = 52, X0 = 26, Y0 = 6, Y1 = 37, sps = [1, 2].map((i) => num(`number/Fridge zone ${i} set`));
  const all = [...zs.flat(), ...sps].filter((v) => !isNaN(v));
  let lo = Math.floor(Math.min(...all)) - 1, hi = Math.ceil(Math.max(...all)) + 1;
  const x = (k) => X0 + ((W - X0) * (k + 96 - n)) / 95, y = (v) => Y1 - ((v - lo) / (hi - lo)) * (Y1 - Y0);
  let g = `<line class="grid" x1="${X0}" x2="${W}" y1="${Y1}" y2="${Y1}"/><text class="ya" x="${X0 - 4}" y="${Y0 + 4}">${hi}°</text><text class="ya" x="${X0 - 4}" y="${Y1}">${lo}°</text>`;
  cmp.forEach((v, k) => {   // compressor duty of the 15 min up to point k: amber shade, darker = more
    if (isNaN(v) || v <= 0) return;
    const k0 = k + n - cmp.length, x0 = Math.max(X0, x(k0 - 1));
    g += `<rect x="${x0.toFixed(1)}" y="${Y0}" width="${(x(k0) - x0).toFixed(1)}" height="${Y1 - Y0}" fill="var(--amber)" fill-opacity="${(0.06 + 0.24 * Math.min(100, v) / 100).toFixed(2)}"/>`;
  });
  sps.forEach((v, z) => { if (!isNaN(v)) g += `<line x1="${X0}" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${FRC[z]}" stroke-opacity=".4" stroke-dasharray="3 4"/>`; });
  zs.forEach((z, zi) => {
    let d = '', pen = false;
    z.forEach((v, k) => { if (isNaN(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(k + n - z.length).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
    if (d) g += `<path d="${d}" fill="none" stroke="${FRC[zi]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  });
  g += `<text class="gh" x="${X0}" y="${H - 2}" style="text-anchor:start">24 h ago</text><text class="gh" x="${W}" y="${H - 2}" style="text-anchor:end">Now</text>`;
  $('#frG').innerHTML = `<svg class="hgraph" viewBox="0 0 ${W} ${H}" role="img" aria-label="Fridge zone temperatures, last 24 hours">${g}</svg>`;
}
const frWant = {};   // zone -> { v, sent, timer }
const frSet = (i) => {
  const w = frWant[i], sp = num(`number/Fridge zone ${i} set`);
  if (w && w.sent && (Math.abs(sp - w.v) < 0.6 || Date.now() - w.sent > 10000)) delete frWant[i];
  return frWant[i] ? frWant[i].v : isNaN(sp) ? NaN : Math.round(sp);
};
function frStep(i, d) {
  const n = S[`number/Fridge zone ${i} set`] || {}, base = frSet(i);
  if (isNaN(base)) return;
  const lo = isNaN(fnum(n.min_value)) ? -8 : fnum(n.min_value), hi = isNaN(fnum(n.max_value)) ? 50 : fnum(n.max_value);
  const w = frWant[i] = { v: Math.max(lo, Math.min(hi, base + d)), sent: 0, timer: frWant[i] && frWant[i].timer };
  clearTimeout(w.timer);
  w.timer = setTimeout(() => { w.sent = Date.now(); T.fridgeSet(i, w.v); setTimeout(render, 10100); }, 600);
  render();
}
// Offline: "Fridge connected" (main unit, the Bluetooth link) is off, for example with the fridge switched off at its
// rocker. The last values stay dimmed and the controls are disabled. Main unit builds without it count as online.
function renderFridge() {
  const sw = S['switch/Fridge'] || {}, lk = S['binary_sensor/Fridge connected'];
  $('#frCard').hidden = !S['switch/Fridge'] && !lk;
  if ($('#frCard').hidden) return;
  const off = !!lk && lk.value !== true;
  if (off) frArmed = frZArmed = 0;
  $('#frCard').classList.toggle('off', off);
  const pw = sw.state === 'ON', known = !off && (sw.state === 'ON' || sw.state === 'OFF');
  const b = $('#bFridge');
  b.disabled = !known;
  b.classList.toggle('on', known && pw && !frArmed);
  b.setAttribute('aria-pressed', known && pw);
  b.textContent = !known ? '--' : frArmed ? 'Tap again' : pw ? 'On' : 'Off';
  renderFridgeZones(!off && pw);
  const lid = bon('binary_sensor/Fridge zone 1 lid') || bon('binary_sensor/Fridge zone 2 lid');
  $('#frSt').textContent = off ? 'Offline' : !known ? 'No data' : lid ? 'Lid open' : pw && bon('binary_sensor/Fridge compressor') ? 'Cooling' : '';
  $('#frSt').style.color = !off && lid ? 'var(--amber)' : '';
  renderFridgeGraph();
  const d24 = num('sensor/Fridge compressor duty 24h');
  $('#frRun').textContent = isNaN(d24) ? '' : `run ${Math.round(d24)}%`;
  const amp = num('sensor/Fridge current (hour avg)');   // the last hour of the fridge's own history
  $('#frA').textContent = isNaN(amp) ? '' : `${fmt(amp, 1)} A`;
}

let pwWant = null, sdWant = 120, ssEdit = false;
let advOpen = false;
try { advOpen = localStorage.getItem('van.adv') === '1'; } catch (_) {}
function renderRun(h, heating, lowLock) {
  const card = $('#runCard'), have = !!S['number/Heater time left'];
  $('#runTog').hidden = !have;
  card.hidden = !have || !advOpen;
  if (!have) { $('#runSum').textContent = ''; return; }
  const pv = !h.custom_preset ? '' : h.custom_preset === 'Thermostat' ? 'T' : h.custom_fan_mode || '';
  if (pwWant && (pwWant.p === pv || Date.now() > pwWant.until)) pwWant = null;
  const pw = pwWant ? pwWant.p : pv;
  document.querySelectorAll('#pwSeg button').forEach((b) => {
    const sel = b.dataset.pw === pw; b.classList.toggle('on', sel); b.setAttribute('aria-pressed', sel);
  });
  $('#pwLbl').textContent = !pw ? '' : pw === 'T' ? 'Thermostat' : `Fixed power ${pw} of 5`;
  // The set point is used only in Auto.
  document.querySelector('#heatCol .set').style.opacity = pw && pw !== 'T' ? '.45' : '';
  const left = num('number/Heater time left');
  const timing = left > 0;
  $('#rtLbl').textContent = timing ? `Turns off in ${durTxt(Math.round(left))}` : !heating && lowLock ? 'Low fuel: turn the heater on first' : '';
  $('#rtLbl').style.color = timing ? 'var(--amber)' : '';
  $('#bRtOff').hidden = !timing;
  const sOn = on('switch/Heater scheduled start');
  const nx = (S['text_sensor/Heater next start'] || {}).value || '';
  $('#ssLbl').textContent = nx || 'Off';
  // Collapsed summary: only what is set away from normal, so a timer or a fixed power is never hidden.
  const sum = [pw && pw !== 'T' ? `Power ${pw}` : '', timing ? `Off in ${durTxt(Math.round(left))}` : '', sOn ? 'Start set' : ''].filter(Boolean).join(' · ');
  $('#runSum').textContent = sum;
  $('#runTog').setAttribute('aria-expanded', advOpen);
  $('#runChev').classList.toggle('open', advOpen);
  $('#ssLbl').style.color = sOn ? 'var(--amber)' : /^Skipped/.test(nx) ? 'var(--red)' : '';
  $('#bSsOff').hidden = !sOn;
  // In the van the page has the set time and run time; away it keeps the last ones tapped here.
  const tv = (S['time/Heater start time'] || {}).value;
  if (!ssEdit && typeof tv === 'string' && /^\d\d:\d\d/.test(tv)) $('#ssTime').value = tv.slice(0, 5);
  const dv = num('number/Heater start run for');
  if (!AWAY && !isNaN(dv) && !ssEdit) sdWant = Math.round(dv);
  document.querySelectorAll('#ssSeg button').forEach((b) => {
    const sel = +b.dataset.sd === sdWant; b.classList.toggle('on', sel); b.setAttribute('aria-pressed', sel);
  });
  $('#bSs').textContent = sOn ? 'Change start' : 'Set start';
}

let heatTap = false, heatTapTimer = 0;
// Heater set point taps: the page shows the new value at once and sends it 400 ms after the last tap, so a run of
// taps is one publish (EMQX takes at most 10 publishes/s from one client). spSent: when it went out, 0 = waiting.
const SP_HOLD = 10000;
let spF = NaN, spSent = 0, spTimer = 0;
const setPoint = () => { if (!isNaN(spF)) return spF; const tt = fnum((S['climate/Heater'] || {}).target_temperature); return isNaN(tt) ? NaN : Math.round(cToF(tt)); };
let lvlHold = null;               // {v: roof level %, until: ms} after a slider release
let primeArmed = false, primeTimer = 0, primeUntil = 0;
let lvlArm = '', lvlTimer = 0;
let dragging = false, armed = false, armTimer = 0, leftSeen = NaN, leftAt = 0, lastMin = -1;
// Dump countdown each second; clock and "read ... ago" each minute.
setInterval(() => { const m = Math.floor(Date.now() / 60000); if (leftAt || primeUntil > Date.now() - 1500 || m !== lastMin) { lastMin = m; schedule(); } }, 1000);
function wire() {
  const lvl = $('#lvl');
  lvl.addEventListener('input', () => { dragging = true; render(); });
  lvl.addEventListener('change', () => {
    dragging = false;
    const v = +lvl.value, name = on('light/Roof red') ? 'Roof red' : 'Roof white';
    lvlHold = { v, until: Date.now() + 5000 }; setTimeout(schedule, 5100); schedule();
    v <= 0 ? T.light(name, false) : T.light(name, true, Math.round(v * 2.55));
  });
  const level = () => Math.max(1, Math.round(bri(on('light/Roof red') ? 'light/Roof red' : 'light/Roof white') || 128));
  $('#bWhite').onclick = () => T.light('Roof white', true, level());
  $('#bRed').onclick = () => T.light('Roof red', true, level());
  $('#bFloor').onclick = () => T.toggle('Floor');
  $('#bAwn').onclick = () => T.toggle('Awning');
  $('#bOff').onclick = () => ['Roof white', 'Roof red', 'Floor', 'Awning'].forEach((n) => T.light(n, false));
  // Low fuel lock: the main unit drops the first Heat request and takes a second one within 10 s. The page sends
  // each tap and shows the hint for 10 s after the first.
  $('#bHeat').onclick = () => {
    const isOn = heaterOn();
    if (!isOn && bon('binary_sensor/Heater low fuel lock')) {
      heatTap = !heatTap; clearTimeout(heatTapTimer);
      if (heatTap) heatTapTimer = setTimeout(() => { heatTap = false; render(); }, 10000);
      render();
    }
    T.heater({ mode: isOn ? 'OFF' : 'HEAT' });
  };
  // Heater limits 40 to 99 °F (velit_heater.h).
  const step = (d) => {
    const base = setPoint(); if (isNaN(base)) return;
    spF = Math.max(40, Math.min(99, base + d)); spSent = 0;
    clearTimeout(spTimer);
    spTimer = setTimeout(() => { spSent = Date.now(); T.heater({ target: fToC(spF) }); setTimeout(schedule, SP_HOLD + 100); }, 400);
    render();
  };
  $('#bDump').onclick = () => {
    const isOpen = !!S['binary_sensor/Grey dump open'] && S['binary_sensor/Grey dump open'].value === true;
    if (isOpen) { T.dump(false); return; }
    if (!armed) { armed = true; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = false; render(); }, 4000); render(); return; }
    armed = false; clearTimeout(armTimer); T.dump(true); render();
  };
  document.querySelectorAll('.fset button').forEach((b) => { b.onclick = () => frStep(+b.dataset.fz, +b.dataset.fd); });
  for (const i of [1, 2]) $(`#frsw${i}`).onclick = () => frZTap(i);
  $('#bFrG').onclick = () => { frGOpen = !frGOpen; try { localStorage.setItem('van.frg', frGOpen ? '1' : '0'); } catch (_) {} render(); };
  $('#bFridge').onclick = () => {
    const sw = S['switch/Fridge'];
    if (!sw || (sw.state !== 'ON' && sw.state !== 'OFF')) return;
    if (sw.state === 'OFF') { T.fridge(true); return; }
    if (!frArmed) { frArmed = true; clearTimeout(frTimer); frTimer = setTimeout(() => { frArmed = false; render(); }, 4000); render(); return; }
    frArmed = false; clearTimeout(frTimer); T.fridge(false); render();
  };
  if (AWAY) { $('#bSignOut').hidden = false; $('#bSignOut').onclick = () => signOut(); }
  $('#bPrime').onclick = () => {
    if (primeUntil > Date.now()) return;
    if (!primeArmed) { primeArmed = true; clearTimeout(primeTimer); primeTimer = setTimeout(() => { primeArmed = false; render(); }, 4000); render(); return; }
    primeArmed = false; clearTimeout(primeTimer); primeUntil = Date.now() + 30000; T.prime(); render();
  };
  const lvlTap = (k) => {
    if (lvlArm !== k) { lvlArm = k; clearTimeout(lvlTimer); lvlTimer = setTimeout(() => { lvlArm = ''; render(); }, 4000); render(); return; }
    lvlArm = ''; clearTimeout(lvlTimer); T.level(k === 'set'); render();
  };
  $('#bLvlSet').onclick = () => lvlTap('set');
  $('#bLvlClr').onclick = () => lvlTap('clr');
  $('#bLive').onclick = () => T.live(!on('switch/Leveling fast poll'));
  $('#bDown').onclick = () => step(-1);
  $('#bUp').onclick = () => step(1);
  // Heater run modes, behind "Advanced" (owner, 2026-12-23). Open or closed is remembered on this device.
  $('#runTog').onclick = () => { advOpen = !advOpen; try { localStorage.setItem('van.adv', advOpen ? '1' : ''); } catch (_) {} render(); };
  document.querySelectorAll('#pwSeg button').forEach((b) => {
    b.onclick = () => { pwWant = { p: b.dataset.pw, until: Date.now() + 10000 }; T.power(b.dataset.pw, false); render(); setTimeout(schedule, 10100); };
  });
  document.querySelectorAll('#rtSeg button').forEach((b) => { b.onclick = () => T.run(+b.dataset.rt); });
  $('#bRtOff').onclick = () => T.run(0);
  document.querySelectorAll('#ssSeg button').forEach((b) => { b.onclick = () => { sdWant = +b.dataset.sd; ssEdit = true; render(); }; });
  $('#ssTime').addEventListener('input', () => { ssEdit = true; });
  $('#bSs').onclick = () => {
    const v = $('#ssTime').value;
    if (!/^\d\d:\d\d$/.test(v)) return;
    ssEdit = false;
    T.startAt(v, sdWant);
  };
  $('#bSsOff').onclick = () => T.startOff();
  window.addEventListener('hashchange', show);
  if (WIDE.addEventListener) WIDE.addEventListener('change', show); else WIDE.addListener(show);
  document.querySelectorAll('[data-h]').forEach((el) => {
    el.addEventListener('click', () => openHist(el.dataset.h));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHist(el.dataset.h); } });
  });
  $('#hClose').onclick = closeHist;
  $('#hScrim').onclick = closeHist;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && hOpen) closeHist(); else if (e.key === 'Escape' && dOpen) closeDiag(); });
  $('#bDiag').hidden = !!AWAY;
  $('#bDiag').onclick = openDiag;
  $('#dClose').onclick = closeDiag;
  $('#dScrim').onclick = closeDiag;
  document.querySelectorAll('#sheet .seg button').forEach((b) => { b.onclick = () => { if (hOpen) { hOpen.r = b.dataset.r; loadHist(); } }; });
}

// ---- Diagnostics sheet (owner, 2026-12-30). The header icon opens it. In the van only: most of these entities have
// no MQTT state topic. NA when the entity has no value (battery not answering, sensor not in this build).
let dOpen = false;
const dEsc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dNum = (id, d, u) => { const v = num(id); return isNaN(v) ? '' : v.toFixed(d) + u; };
const dF = (id) => { const c = num(id); return isNaN(c) ? '' : `${Math.round(cToF(c))}°F`; };   // LiTime and chip in °C
const dTxt = (id) => { const e = S[id]; const t = e ? String(e.state != null ? e.state : e.value != null ? e.value : '') : ''; return t === 'NA' ? '' : t; };
const dUp = (id) => {   // seconds to "3d 4h", "5h 12m" or "7m"
  const v = num(id); if (isNaN(v)) return '';
  const m = Math.floor(v / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
};
const dVal = (v) => (v === '' ? '<span class="na">NA</span>' : dEsc(v));
// Wi-Fi watchdog step log (2026-12-31): one entry a line in the text sensor, shown as a short list.
const dLog = (t) => (t === '' ? '<div><span class="na">NA</span></div>' : `<ol class="dlog">${t.split('\n').map((l) => `<li>${dEsc(l)}</li>`).join('')}</ol>`);
const DBAT = [['Voltage', (i) => dNum(`sensor/Battery ${i} voltage`, 2, ' V')], ['Current', (i) => dNum(`sensor/Battery ${i} current`, 1, ' A')],
  ['Charge', (i) => dNum(`sensor/Battery ${i}`, 0, '%')], ['Temp', (i) => dF(`sensor/Battery ${i} temperature`)],
  ['Cell min', (i) => dNum(`sensor/Battery ${i} cell min`, 3, ' V')], ['Cell max', (i) => dNum(`sensor/Battery ${i} cell max`, 3, ' V')]];
function renderDiag() {
  if (!dOpen) return;
  const imb = num('sensor/Battery imbalance');
  const row = (l, v) => `<div class="drow"><span>${l}</span><b>${dVal(v)}</b></div>`;
  $('#dBody').innerHTML = `
    <div class="dsec"><div class="caps ic">${svg('energy')}Batteries</div>
      <div class="dbat"><span></span><span class="sub">Battery 1</span><span class="sub">Battery 2</span>
        ${DBAT.map(([l, f]) => `<span>${l}</span><b>${dVal(f(1))}</b><b>${dVal(f(2))}</b>`).join('')}</div>
      ${row('Imbalance', isNaN(imb) ? '' : imb.toFixed(2) + ' V')}</div>
    <div class="dsec"><div class="caps ic">${svg('diag')}Board</div>
      ${row('Chip temp', dF('sensor/Chip temperature'))}
      ${row('Heap free', dNum('sensor/Heap internal free', 1, ' kB'))}
      ${row('Heap min', dNum('sensor/Heap internal minimum free', 1, ' kB'))}
      ${row('Largest block', dNum('sensor/Heap internal largest block', 1, ' kB'))}
      ${row('PSRAM free', dNum('sensor/PSRAM free', 0, ' kB'))}
      ${row('Uptime', dUp('sensor/Uptime'))}
      ${row('Reset reason', dTxt('text_sensor/Reset reason'))}</div>
    <div class="dsec"><div class="caps ic">Wi-Fi</div>
      <div class="dtxt"><span>Watchdog</span><div>${dVal(dTxt('text_sensor/Wi-Fi watchdog'))}</div></div>
      <div class="dtxt"><span>Last restart</span><div>${dVal(dTxt('text_sensor/Wi-Fi watchdog last restart'))}</div></div>
      <div class="dtxt"><span>Step log, newest first</span>${dLog(dTxt('text_sensor/Wi-Fi watchdog log'))}</div></div>`;
}
function openDiag() {
  dOpen = true;
  $('#diag').hidden = false;
  document.body.style.overflow = 'hidden';
  renderDiag();
  $('#dClose').focus();
}
function closeDiag() {
  dOpen = false;
  $('#diag').hidden = true;
  document.body.style.overflow = '';
}

let pending = false;
function schedule() { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; render(); renderDiag(); }); } }

let T;
if (AWAY) {
  const c = loadCreds();
  if (!c) { addViewport(); signIn(); }
  else { T = mqttTransport({ ...AWAY, ...c }); shell(); wire(); show(); setLink('bad'); T.start(); }
} else {
  T = localTransport(); shell(); wire(); show(); T.start();
}
