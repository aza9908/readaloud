// Language-neutral diagrams for the paired Russian and Kazakh science books.
// Keep the direction of the gas separate from the direction of the vehicle.
const blue = "#127bba";
const gold = "#ffb640";

function diagram(sky: string, horizon: string, drawing: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640" stroke-linejoin="round" stroke-linecap="round">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient>
      <radialGradient id="lip" cx=".35" cy=".22" r=".8"><stop stop-color="#ffac73"/><stop offset=".58" stop-color="#ff5349"/><stop offset="1" stop-color="#bb2649"/></radialGradient>
      <radialGradient id="sea" cx=".32" cy=".25" r=".78"><stop stop-color="#7be5ed"/><stop offset=".7" stop-color="#259acb"/><stop offset="1" stop-color="#1753a1"/></radialGradient>
    </defs>
    <rect width="960" height="640" fill="url(#sky)"/>${drawing}</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function arrow(x: number, y: number, angle: number, fill: string) {
  return `<path transform="translate(${x} ${y}) rotate(${angle})" fill="${fill}" stroke="${fill}" stroke-width="10"
    d="M0 -9H119V-30L164 0L119 30V9H0Z"/>`;
}

const room = `<g opacity=".55">
  <rect x="70" y="76" width="290" height="360" rx="26" fill="#9ce5f4" stroke="#fff" stroke-width="20"/>
  <circle cx="278" cy="158" r="46" fill="#ffc34b"/>
  <path fill="none" stroke="#fff" stroke-width="14" d="M215 82V432M80 250H350"/>
  <path stroke="#edbe88" stroke-width="12" fill="#ffce93" d="M0 532H960V640H0"/>
  <ellipse cx="482" cy="580" rx="310" ry="36" fill="#ef957d"/>
</g>`;
const balloon = `<path fill="url(#lip)" d="M-164 -13C-84 -24 -80 -139 61 -139A139 139 0 0 1 61 139C-80 139 -84 24 -164 13Z"/>
  <rect x="-172" y="-23" width="21" height="46" rx="10" fill="#b3234d"/>
  <path d="M-20 -74Q17 -112 72 -103" stroke="#fff4df" stroke-width="20" opacity=".78" fill="none"/>
  <circle cx="104" cy="-93" r="10" fill="#fff4df"/>`;
const air = `<path d="M-196 0H-414M-216 -24Q-320 -32 -330 -73C-336 -104 -294 -111 -287 -88M-226 23Q-378 48 -366 89C-354 121 -318 110 -314 90"
    fill="none" stroke="${blue}" stroke-width="13"/>`;

function inRoom(x: number, angle: number, released: boolean, arrows = "") {
  return diagram("#ffdf9e", "#fff9e7", room +
    `<g transform="translate(${x} 302) rotate(${angle})">${balloon}${released ? air : ""}</g>` + arrows);
}

const rocket = `<g stroke="#1f3961" stroke-width="6">
  <path fill="#ff6642" d="M-41 16Q-125 50 -117 138L-50 101H50L117 138Q125 50 41 16Z"/>
  <path fill="#fff8e7" d="M0 -164Q-90 -101 -50 102H50Q90 -101 0 -164Z"/>
  <path fill="#ff6642" d="M-46 -94Q-30 -142 0 -164Q30 -142 46 -94Z"/>
  <path fill="#ec8d3a" d="M-37 102H37L47 128H-47Z"/>
  <circle r="34" cy="-17" fill="url(#sea)" stroke-width="11"/>
  <path d="M-13 -23L-3 -33" stroke="white" stroke-width="9"/>
</g>
<path d="M-38 134Q-63 189 0 283Q63 189 38 134" fill="#ff6642"/>
<path d="M-23 134Q-36 175 0 232Q36 175 23 134" fill="#ffdb53"/>`;
const clouds = `<path fill="#fff" opacity=".83" d="M0 360Q86 302 128 379Q219 371 227 444H0M960 82Q873 60 825 138Q713 122 701 198H960M960 508Q873 372 765 477Q677 448 618 538H960"/>`;

function launch(directions: boolean) {
  return diagram("#59bde5", "#e0f8ff", clouds +
    `<g transform="translate(480 ${directions ? 227 : 272})">${rocket}</g>` +
    (directions ? arrow(665, 295, -90, "#16628c") + arrow(312, 359, 90, "#d43e39") : ""));
}

const earth = `<circle r="157" fill="url(#sea)" stroke="#90edf6" stroke-width="7"/>
  <path fill="#a1dd76" d="M-140 -56Q-100 -151 -36 -142L-5 -122L-52 -100L-40 -62L-90 -30L-113 -40L-95 -3L-116 -7Z
  M-82 -8L-34 -3L-8 22L-48 80L-60 130L-80 83L-76 54L-100 30Z
  M5 -130Q115 -123 141 -49L100 -66L84 -19L67 -31L54 -9L80 12L38 91L17 56L10 28L-10 18L-16 -19L20 -47L40 -40L21 -65L-2 -63L-10 -99Z
  M79 69L112 57L124 78L89 112L68 90Z"/>
  <path fill="none" stroke="#fff" stroke-width="8" opacity=".71" d="M-103 -72Q-68 -80 -34 -72M62 -89L96 -89M-92 19L-18 19M5 67Q66 75 96 56"/>`;
const orbit = `<circle r="252" fill="none" stroke="#7df4fb" stroke-width="7" stroke-dasharray="14 15"/>`;
const satellite = `<g stroke="#fff8dc" stroke-width="6">
  <path fill="#347dde" d="M-110 -23H-46V23H-110ZM46 -23H110V23H46Z"/>
  <path d="M-78 -23V23M78 -23V23M-46 0H46"/>
  <rect x="-24" y="-30" width="48" height="60" rx="9" fill="${gold}"/>
</g>`;

function space(body: string) {
  const stars = Array.from({ length: 60 }, (_, i) =>
    `<circle cx="${i * 73 % 960}" cy="${i * i * 39 % 640}" r="${i % 4 + 1}" fill="#ffedd1" opacity=".64"/>`).join("");
  return diagram("#0f2045", "#225383", `${stars}<g transform="translate(480 320)">${body}</g>`);
}

export const scienceFigures = {
  balloon: [
    inRoom(455, -60, false),
    inRoom(564, -18, true),
    inRoom(508, 0, true, arrow(651, 136, 0, "#ab264b") + arrow(325, 478, 180, blue)),
    launch(false),
    launch(true),
    // The learner predicts where the balloon goes. Only show the outgoing air.
    inRoom(502, 0, true, arrow(341, 478, 180, blue)),
  ],
  orbit: [
    space(`<g transform="translate(48 -122) scale(.85)">${rocket}</g>
      <g transform="translate(-35 202) rotate(19)" fill="#ffe7be" stroke="#285078" stroke-width="6">
        <rect x="-43" y="-74" width="86" height="135" rx="12"/><path fill="#e7764d" d="M-43 -46H43V-22H-43ZM-26 61H26L39 83H-39Z"/>
      </g>` + arrow(212, -74, -90, gold)),
    space(orbit + earth + `<g transform="translate(0 -252)">${satellite}</g>` + arrow(138, -252, 0, gold)),
    space(orbit + earth + `<path d="M0 -252Q141 -252 150 -34" fill="none" stroke="${gold}" stroke-width="7" stroke-dasharray="10 14"/>
      <circle cy="-252" r="28" fill="url(#lip)" stroke="#fff8dc" stroke-width="5"/>
      <g transform="translate(-252 0) rotate(-90)">${satellite}</g>`),
  ],
};
