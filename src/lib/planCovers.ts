// Wordless paper-cut scenes for the short offline tales that have no painted plates yet.
// Title and prose never enter the SVG. Shared gradients and a 3:2 view keep the shelf consistent.
const sky = '<rect width="360" height="240" fill="url(#sky)"/>';
const sun = '<circle cx="268" cy="55" r="41" fill="#fff8ce" opacity=".25"/><circle cx="268" cy="55" r="31" fill="#fff5bf"/>';
const birds = '<path d="M54 44q10-3 18 7 4-11 16-12M89 62q8-2 13 5 4-8 11-8" fill="none" stroke="#24546b" stroke-width="3"/>';
const hills = '<path fill="#639d91" d="M0 120Q75 55 174 128Q272 80 360 102V240H0Z"/><path fill="#9dc461" d="M0 124Q115 109 205 152Q278 104 360 127V240H0Z"/><path fill="#67a765" d="M0 176Q76 120 208 174T360 144V240H0Z"/>';
const sea = '<path fill="#4bbbc4" d="M0 111H360V240H0Z"/><path fill="#29879f" d="M0 149q60-18 120 0t120 0t120 0V240H0Z"/><path stroke="#d9f5e6" stroke-width="4" d="M12 127h57m223-7h28m-55 13h37M27 157h50m149 12h65"/>';
const windowView = sky + sun + hills + '<path d="M26 0v202M334 0v202M0 64h360" stroke="#fff4da" stroke-width="17"/><path d="M0 183h360v57H0Z" fill="#bb6b40"/><path d="M0 183h360v18H0Z" fill="#f1b970"/>';
const shade = '<ellipse cx="180" cy="200" rx="106" ry="12" fill="#40213a" opacity=".24"/>';
const fir = (x: number, y: number, size: number) => `<path transform="translate(${x} ${y}) scale(${size})" d="M-3 0v-15h-20l13-26h-8l13-22h-8L0-92l13 29H5l13 22h-8l13 26H3V0Z"/>`;
const ball = '<circle r="43" fill="url(#paper)" stroke="#273d62" stroke-width="2"/><path fill="#273d62" d="M0-21l19 14-7 22h-24l-7-22Z M-36-24l13-12 5 12-12 9ZM36-24L23-36l-5 12 12 9ZM-40 15l10-2 7 9-4 10ZM40 15l-10-2-7 9 4 10ZM-12 41L0 31l12 10Z"/><path stroke="#273d62" stroke-width="2" fill="none" d="M-23-26L0-20l23-6M-18-8l-13-8-2 31m51-23 13-8 2 31M-28 20l16-6L0 32l12-18 16 6"/>';
const gradient = (id: string, from: string, to: string) =>
  `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;

function illustration(scene: string, top = "#68bee3", bottom = "#ffe497") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 240" stroke-linecap="round" stroke-linejoin="round"><defs>` +
    gradient("sky", top, bottom) + gradient("gold", "#ffcf58", "#eb743f") +
    gradient("paper", "#fffdf4", "#fbe1b1") + gradient("red", "#ff8250", "#c93b42") +
    gradient("green", "#a7da48", "#21825d") + gradient("blue", "#59d0d8", "#3564aa") +
    gradient("wood", "#dca268", "#8e482e") + "</defs>" + scene + "</svg>";
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const hat = (x: number, y: number, scale: number, color: string) =>
  `<g transform="translate(${x} ${y}) scale(${scale})"><circle r="13" cy="-51" fill="#fff0cb"/><path d="M-44 22Q-44-47 0-47T44 22" fill="url(#${color})"/><path d="M-37-11l12 10 12-13L0-3l13-11L25-1l12-10" fill="none" stroke="#fff3cf" stroke-width="6"/><rect x="-49" y="9" width="98" height="24" rx="9" fill="#fff0cb"/></g>`;
// The same paper-cut motif can span a short tale. Change props at the
// corresponding passage so a later discovery never gives away the answer.
const scenes: Record<string, (page?: number) => string> = {
  nest: () => windowView + birds + shade +
    '<path fill="url(#wood)" d="M77 130q103-62 206 0Q258 219 150 196 94 187 77 130Z"/><ellipse cx="180" cy="125" rx="89" ry="23" fill="#6b352a"/>' +
    '<path stroke="#f8c86f" stroke-width="6" fill="none" d="M78 121Q175 201 285 121M103 149q70 67 159 1M91 119q62-40 170-9M76 161l59 9m101-17 40 22m-87-1 54 12m-131-68-26-24"/>' +
    '<path fill="#67a348" d="M86 153q-2-47-51-54 4 46 51 54m168-7q26-48 65-40-19 41-65 40"/>',
  map: () => sky + sun + hills + '<g fill="#215b52">' + fir(37, 179, 1.6) + fir(329, 175, 1.2) + '</g>' +
    '<path fill="#69d3dc" d="M205 133Q366 151 205 240H99q218-96 106-107"/><g transform="rotate(-9 167 133)"><path fill="url(#paper)" stroke="#935d38" stroke-width="4" d="M61 61l68 13 61-15 65 15v129l-65-15-61 15-68-13Z"/><path d="M129 74v129m61-144v129" stroke="#dec694" stroke-width="3"/><path d="M219 70q-73 38-44 68t-22 56" fill="none" stroke="#54afc9" stroke-width="11"/><path d="M87 160Q99 89 148 121t77-13" fill="none" stroke="#9d6037" stroke-dasharray="5 9" stroke-width="5"/><path d="M210 98l24 24m0-24-24 24" stroke="#d84437" stroke-width="7"/></g>',
  hats: () => '<rect width="360" height="240" fill="url(#paper)"/><path d="M0 42h360" stroke="#b67645" stroke-width="24"/><path d="M64 40v56M181 40v43M293 40v81" stroke="#6b4c3d" stroke-width="7"/>' +
    hat(64, 130, .88, "green") + hat(181, 135, 1.24, "red") + hat(293, 146, .8, "blue") +
    '<path fill="#b37549" d="M0 196h360v44H0z"/><path d="M0 199h360" stroke="#f0b77d" stroke-width="7"/>',
  bench: () => sky + sun + hills + '<ellipse cx="180" cy="168" rx="148" ry="52" fill="#ead18b"/><ellipse cx="180" cy="165" rx="131" ry="42" fill="none" stroke-width="4" stroke="#fff4d1" stroke-dasharray="11 9"/>' +
    '<g fill="#204b60"><path d="M30 94h87v16H30zm9 15h8v25h-8zm61 0h8v25h-8z"/><ellipse cx="180" cy="189" rx="41" ry="7" opacity=".3"/></g><circle cx="180" cy="116" r="48" fill="url(#red)"/><path d="M137 99q52 44 85-7m-67-16q11 32 62 70m-79-8q29-16 66 19" fill="none" stroke="#ffe6a2" stroke-width="7"/>',
  kite: page => sky + sun + hills +
    (page === 1 ? '<path fill="none" stroke="#504469" stroke-width="4" d="M177 176q-141-27-90 4t-21-31q-45-31-13 5t-13 21"/><g transform="translate(44 119) scale(.76 .46)">' : "<g>") + '<path d="M176 162Q169 188 139 180T32 237" fill="none" stroke="#504469" stroke-width="3"/>' +
    '<g transform="rotate(16 199 83)"><path d="M199 10l66 54-66 102-66-102Z" fill="url(#red)"/><path d="M199 10l66 54h-66v102l-66-102h66Z" fill="url(#gold)"/><path d="M199 10v156M133 64h132" stroke="#ffeac4" stroke-width="4"/></g>' +
    '<path d="M131 165l11 32 11-29Zm-56 5 24 32-1-35Z" fill="#e84645"/></g>',
  seed: page => windowView + shade + (page === 0 ? '<ellipse cx="180" cy="120" rx="64" ry="13" fill="#724731"/>' :
    '<path d="M181 144q-19-59 5-105" stroke="#35784a" stroke-width="8" fill="none"/><path d="M177 112Q93 111 90 48q63-3 87 64m-4-28q15-63 98-57-11 56-98 57" fill="url(#green)"/><path d="M177 102l-51-38m50 11 62-31" stroke="#d9ef91" stroke-width="3"/>') +
    '<path d="M123 127l16 70h82l16-70" fill="url(#red)"/><rect x="114" y="119" width="132" height="22" rx="8" fill="#ff9650"/><path d="M139 159q39 18 82 0" stroke="#ffe69e" stroke-width="7" fill="none"/>',
  tracks: () => sky + sun + '<path d="M0 110q93-30 168 2t192-23v151H0Z" fill="#d5e9fa"/><g fill="#2a645f">' +
    fir(64, 140, 1.45) + fir(12, 118, .9) + fir(279, 133, 1.3) + fir(327, 158, 1.1) +
    '</g><path fill="#fff" d="M0 127q81 58 210 16t150 11v86H0Z"/>' +
    [[127, 216, 1.15], [193, 188, .96], [176, 142, .72], [221, 122, .6], [224, 92, .45]].map(([x,y,k]) =>
      `<g transform="translate(${x} ${y}) scale(${k}) rotate(18)" fill="#7098b9"><ellipse rx="10" ry="12"/><circle cx="-12" cy="-13" r="4"/><circle cx="-4" cy="-19" r="4"/><circle cx="5" cy="-18" r="4"/><circle cx="13" cy="-12" r="4"/></g>`).join(""),
  tide: page => sky + sun + birds + sea +
    (page === 1 || page === 2 ? '<path fill="#eab365" d="M0 126q80-30 180 3t180-8v120H0Z"/><path stroke="#fff0be" stroke-width="6" fill="none" d="M0 170q80-30 180 3t180-8"/>' : "") +
    '<path fill="#eab365" d="M0 176q80-30 180 15t180-6v55H0Z"/><path fill="#64798a" d="M29 185q8-42 54-40t59 45Z"/>' + (page === 3 ? "" : '<g transform="rotate(-8 200 154)"><path d="M204 155V35" stroke="#634339" stroke-width="6"/><path d="M195 47l-72 85h72Z" fill="url(#paper)"/><path fill="url(#gold)" d="M213 67l48 65h-48Z"/><path fill="url(#red)" d="M112 139h163l-26 35H143Z"/><path d="M204 31l46 12-46 12Z" fill="#dd3842"/></g>'),
  crab: () => sky + sun + sea +
    '<path d="M0 131q130 22 182 55t178-21v75H0Z" fill="#efc980"/><ellipse cx="177" cy="185" rx="143" ry="35" fill="#9fddd0"/>' + shade +
    '<g stroke="#ca3c39" stroke-width="10" fill="none"><path d="M143 134L94 104m43 55-32 2-18 22m70-12-31 9-9 17m100-63 49-30m-43 55 32 2 18 22m-70-12 31 9 9 17"/><path d="M156 128v-27m48 27v-27"/></g><g fill="url(#red)"><path d="M94 111Q49 112 55 62l28 20L77 49q58 5 34 50Zm172 0q45 1 39-49l-28 20 6-33q-58 5-34 50Z"/><ellipse cx="180" cy="146" rx="68" ry="43"/></g><g fill="#392c39"><circle cx="156" cy="97" r="9"/><circle cx="204" cy="97" r="9"/></g>',
  robot: () => '<path fill="url(#sky)" d="M0 0h360v240H0Z"/><path d="M0 124h360v116H0Z" fill="url(#wood)"/><g fill="#ffefca"><rect x="16" y="155" width="88" height="57" rx="8"/><rect x="258" y="155" width="88" height="57" rx="8"/></g><path d="M40 184h39l-15-14m15 14-15 14m211-3h26v-26l-12 11m12-11 14 11" stroke="#286c8e" stroke-width="7" fill="none"/>' +
    '<path stroke="#213752" stroke-width="7" d="M180 49V28"/><circle cx="180" cy="24" r="9" fill="#ec5b41"/><rect x="125" y="108" width="110" height="86" rx="21" fill="url(#blue)"/><path stroke="#243548" stroke-width="17" d="M135 186v14m90-14v14"/><rect x="109" y="43" width="142" height="91" rx="27" fill="url(#paper)"/><rect x="123" y="55" width="114" height="62" rx="22" fill="#293f58"/><path stroke="#8efce7" stroke-width="12" d="M154 80v13m52-13v13"/><circle cx="180" cy="159" r="11" fill="url(#gold)"/>',
  library: page => windowView + shade +
    '<path d="M45 125l188-14 76 77-205 26Z" fill="#693e38"/><path fill="url(#paper)" d="M51 128l57 59 197-24v20l-197 24-57-60Z"/><path fill="url(#blue)" d="M45 125l206-22 57 62-202 24Z"/><g transform="rotate(-12 176 120)"><rect x="104" y="41" width="146" height="114" rx="8" fill="url(#red)"/><rect x="106" y="116" width="143" height="31" rx="5" fill="url(#paper)"/><path fill="#d54232" d="M104 41h20v114h-20Z"/>' + (page !== undefined && page < 3 ? "" : '<path fill="#ffc74e" d="M172 130h29v58l-14-10-15 10Z"/>') + '<path fill="#ffe39c" d="M180 55l7 13 17 3-12 11 2 15-14-8-14 8 2-15-12-11 17-3Z"/></g>',
  echo: page => sky + sun + hills + (page === 2 ? birds : '<path d="M0 0h57l28 39 8 46 33 46 8 63L0 222Z" fill="url(#wood)"/><path d="M0 32l45 35L26 91l41 65-12 46L0 238Z" fill="#6c4861"/><path d="M360 12l-65 26-22 55-40 53-25 94h152Z" fill="#a95746"/><path d="M360 54l-45 21-5 60-39 42-11 63h100Z" fill="#72465b"/><path d="M134 79q28 24 0 53m28-72q50 42 0 90m31-106q65 54 0 121" fill="none" stroke="#fff5cb" stroke-width="7"/>'),
  dino: () => sky + sun + '<path fill="#89605b" d="M0 164L104 40h66l162 125Z"/><path fill="#f8723b" d="M71 80l33-40h66l40 32-53-16-6 37-18-29-41 37 11-36Z"/><path d="M0 149q112-42 204-7t156-16v114H0Z" fill="#76865e"/><path fill="#d9b07d" d="M69 183l84-85 126-8 42 73-43 64-133-7Z"/><path fill="#75463c" d="M191 193l-48-55q-4-13 11-5l37 25 10-48q7-13 12 4l3 41 46-26q18-4 7 12l-43 43q-16 33-35 9Z"/>',
  bread: page => windowView + shade + (page === 3 ?
    '<path d="M72 122q3-67 101-67t111 56v54q-14 30-108 30t-104-29Z" fill="url(#gold)"/><path d="M89 119q22-61 92-50t84 48v47q-70 26-176-2Z" fill="url(#paper)"/><path d="M132 110h1m42 26h1m17-38h1m34 46h1m-90 9h1" stroke="#e5b071" stroke-width="12"/>' : '<path d="M82 121h195Q274 208 180 208T82 121Z" fill="url(#blue)"/><path d="M84 121Q78 56 149 49T270 120Z" fill="url(#paper)"/><path d="M75 83q80-49 169-17l51 66-62 57-102-76-68 20Z" fill="#fff4e3"/><path d="M89 91l31 5 112 80 47-46M72 113l47-2 112 80" stroke="#ce4b3b" fill="none" stroke-width="5"/>' +
    (page === 2 ? '<rect x="138" y="156" width="78" height="13" rx="4" fill="#fff5ad"/>' : "")),
  goal: () => sky + sun + hills + '<path stroke="#fff8d1" stroke-width="4" d="M0 185h360"/><g fill="url(#red)"><path d="M28 131l19-19 14 8 16-6 29 45-17 8-13-19 7 32H35l6-32-14 18-18-7Z"/><path transform="translate(251 0)" d="M28 131l19-19 14 8 16-6 29 45-17 8-13-19 7 32H35l6-32-14 18-18-7Z"/></g>' + shade + '<g transform="translate(180 148) scale(1.3)">' + ball + '</g>',
  photo: page => '<rect width="360" height="240" fill="url(#wood)"/><g transform="rotate(-8 153 117)"><rect x="41" y="27" width="207" height="185" fill="#fff7da"/><rect x="53" y="39" width="183" height="147" fill="#9a7764"/><rect x="68" y="50" width="153" height="118" fill="#e0bd8a"/><path d="M144 52v109M68 97h153" stroke="#8d6543" stroke-width="6"/><path d="M100 116q9-64 57-42 29 11 24 53l22 42H83Z" fill="#5f4235"/><circle cx="143" cy="113" r="28" fill="#d89f68"/><path d="M109 109q20-57 59-18l9 19-33-18-31 20Z" fill="#5f4235"/><path stroke="#4f3527" stroke-width="6" d="M135 118h.5m17 0h.5"/></g>' +
    (page === 0 ? "" : '<g stroke="#fde5ba" fill="none" stroke-width="10"><ellipse cx="304" cy="150" rx="22" ry="21"/></g><path fill="url(#paper)" d="M213 110h87v67q-9 35-43 35t-44-35Z"/><ellipse cx="256" cy="112" rx="43" ry="11" fill="#764631" stroke="#ffeccb" stroke-width="6"/><path d="M217 142h79m-78 20h79" stroke="#338493" stroke-width="11"/>'),
};

export function planCover(id: string, page?: number): string | undefined {
  return Object.prototype.hasOwnProperty.call(scenes, id) ? illustration(scenes[id](page)) : undefined;
}

const skies = [["#494280", "#ffb578"], ["#367c99", "#ffe89b"], ["#475a9a", "#ee8f78"], ["#277c87", "#cce691"]];
/** Local, font-independent last resort, even if every external picture failed. */
export function landscapeCover(hash: number): string {
  const [top, bottom] = skies[hash % skies.length];
  const shift = (hash >>> 4) % 74;
  const world = '<g transform="' + (hash & 256 ? "translate(360) scale(-1 1)" : "") + '">' +
    '<g transform="translate(-' + shift + ' 0)">' + sun + '</g>' + birds +
    '<path fill="#435678" d="M0 157 87 56 131 103 162 74 263 156 320 100 360 134V240H0Z"/>' +
    '<path fill="#ffe5c2" d="M56 92 87 56 117 88 91 79 78 88 81 74ZM137 103 162 74 191 97 164 87 162 94 155 90Z"/>' +
    '<path fill="#29766c" d="M0 118q56-34 146 28T360 119V240H0Z"/><path fill="#94ddcf" d="M31 160H320L208 240H144Z"/>' +
    '<path d="M114 179h119m-72 20h45m-16 22h16" stroke="#fff2c9" stroke-width="3"/><g fill="#193d49">' +
    fir(10, 221, 1.75) + fir(62, 219, 1.2) + fir(97, 223, .9) + fir(306, 196, 1.17) + fir(355, 212, 1.87) +
    '<path d="M0 165q69 4 156 75H0Zm360 1q-72 13-151 74h151Z"/></g></g>';
  return illustration(sky + world, top, bottom);
}
