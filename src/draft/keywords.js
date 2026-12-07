// Shared tag vocabulary. Tags must come from the data dictionary's allowed
// list. Patterns are word-bounded to avoid substring surprises
// ("play" is not PLA, "fabrication" is not fabric).

export const ALLOWED_TAGS = ['woodworking', 'electronics', '3d_printing', 'laser_cutting',
  'textiles', 'metalwork', 'software', 'repair'];

export const TAG_PATTERNS = {
  woodworking: [/\bwood\w*/, /carpentr/, /joiner/, /timber/, /cabinet/, /\bsaws?\b/, /veneer/, /plywood/,
    /\bshel(f|ves)\b/, /bookshelf/, /furnitures?/, /workbench/, /hand tools/],
  electronics: [/electronics?/, /circuit/, /solder/, /arduino/, /\bpcbs?\b/, /raspberry/, /resistor/,
    /microcontroller/, /\bleds?\b/, /\bradios?\b/],
  '3d_printing': [/\b3[\s-]?d\b/, /print(er|ing|s)?\b/, /filament/, /\bpla\b/, /\bpetg\b/, /\bcad\b/],
  laser_cutting: [/laser/, /acrylic/, /engrav/, /vinyl[\s-]?cut/],
  textiles: [/\bsew/, /\bfabrics?\b/, /textile/, /embroider/, /knit/, /crochet/, /quilt/, /leather/, /t-?shirts?/, /\bjackets?\b/, /pattern cutting/, /clothes/, /clothing/],
  metalwork: [/weld/, /\bmetals?\b/, /\bmills?\b/, /lathe/, /forge/, /steel/, /fabrication/, /\bmig\b/, /\btig\b/, /barbecue/, /grill/],
  software: [/\bcode[drs]?\b|coding/, /python/, /scripts?/, /programs?|programming/, /software/, /developer/, /\bapps?\b/, /javascript/, /\bapi\b/, /dashboard/, /automation/, /home-?automation/],
  repair: [/repair/, /\bfix(es|ed)?\b/, /broken/, /\bmend/, /appliances?/, /troubleshoot/, /reparar/, /toaster/],
};

export function tagHits(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  const hits = [];
  for (const [tag, pats] of Object.entries(TAG_PATTERNS)) {
    for (const p of pats) if (p.test(t)) { hits.push(tag); break; }
  }
  return hits;
}
