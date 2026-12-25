// Authentic Cambodian Construction Materials Depot Categories & Units

export const DEPOT_CATEGORIES = [
  { dbValue: "ស៊ីម៉ង់ត៍ & កំបោរ", en: "Cement & Mortar", km: "ស៊ីម៉ង់ត៍ & កំបោរ", tone: "slate" },
  { dbValue: "ដែកសំណង់ & ដែកទីប", en: "Rebar & Steel", km: "ដែកសំណង់ & ដែកទីប", tone: "blue" },
  { dbValue: "ខ្សាច់ & ថ្ម", en: "Sand & Gravel", km: "ខ្សាច់ & ថ្ម", tone: "amber" },
  { dbValue: "ឥដ្ឋ & ក្បឿង", en: "Bricks & Roof Tiles", km: "ឥដ្ឋ & ក្បឿង", tone: "orange" },
  { dbValue: "ស័ង្កសី & ដំបូល", en: "Roofing Sheets", km: "ស័ង្កសី & ដំបូល", tone: "cyan" },
  { dbValue: "ទុយោ & ប្រព័ន្ធទឹក", en: "PVC Pipes & Plumbing", km: "ទុយោ & ប្រព័ន្ធទឹក", tone: "sky" },
  { dbValue: "សម្ភារៈអគ្គិសនី", en: "Electrical & Wiring", km: "សម្ភារៈអគ្គិសនី", tone: "indigo" },
  { dbValue: "ថ្នាំលាប & គីមីសំណង់", en: "Paint & Waterproofing", km: "ថ្នាំលាប & គីមីសំណង់", tone: "emerald" },
  { dbValue: "ការ៉ូ & ថ្មម៉ាប", en: "Floor & Wall Tiles", km: "ការ៉ូ & ថ្មម៉ាប", tone: "violet" },
  { dbValue: "ឈើ & ក្តារបន្ទះ", en: "Timber & Plywood", km: "ឈើ & ក្តារបន្ទះ", tone: "teal" },
  { dbValue: "សោ វីស & ដែកគោល", en: "Hardware, Nails & Locks", km: "សោ វីស & ដែកគោល", tone: "rose" },
  { dbValue: "ឧបករណ៍ជាង & ទូទៅ", en: "Tools & General Construction", km: "ឧបករណ៍ជាង & ទូទៅ", tone: "slate" },
  // Agricultural, Seeds, Crop Protection & Livestock Feed (Prey Veng Rural Depot)
  { dbValue: "ពូជស្រូវ & គ្រាប់ពូជ", en: "Rice Seeds & Crop Seeds", km: "ពូជស្រូវ & គ្រាប់ពូជ", tone: "emerald" },
  { dbValue: "ជីកសិកម្ម & ជីបំប៉ន", en: "Fertilizers & Foliar Boosters", km: "ជីកសិកម្ម & ជីបំប៉ន", tone: "teal" },
  { dbValue: "ថ្នាំស្មៅ & ថ្នាំសម្លាប់សត្វល្អិត", en: "Herbicides & Insecticides", km: "ថ្នាំស្មៅ & ថ្នាំសម្លាប់សត្វល្អិត", tone: "rose" },
  { dbValue: "ចំណីសត្វ (មាន់ ទា ជ្រូក ត្រី)", en: "Animal & Poultry Feed", km: "ចំណីសត្វ (មាន់ ទា ជ្រូក ត្រី)", tone: "amber" },
  { dbValue: "ឧបករណ៍កសិកម្ម & ធុងបាញ់ថ្នាំ", en: "Farming Tools & Sprayers", km: "ឧបករណ៍កសិកម្ម & ធុងបាញ់ថ្នាំ", tone: "cyan" },
];

export const DEPOT_BASE_UNITS = [
  { value: "បាវ", km: "បាវ (Bag 25-50kg)", en: "Bag (បាវ)" },
  { value: "ដើម", km: "ដើម (Bar / Pipe)", en: "Bar / Length (ដើម)" },
  { value: "ម៉ែត្រគូប", km: "ម៉ែត្រគូប (m³)", en: "Cubic Meter (m³)" },
  { value: "ដុំ", km: "ដុំ (Piece / Brick)", en: "Piece (ដុំ)" },
  { value: "សន្លឹក", km: "សន្លឹក (Sheet)", en: "Sheet (សន្លឹក)" },
  { value: "ម៉ែត្រ", km: "ម៉ែត្រ (Meter)", en: "Meter (ម៉ែត្រ)" },
  { value: "ម៉ែត្រការ៉េ", km: "ម៉ែត្រការ៉េ (m²)", en: "Sq. Meter (m²)" },
  { value: "គីឡូ", km: "គីឡូក្រាម (Kg)", en: "Kg (គីឡូ)" },
  { value: "ដប", km: "ដប (Bottle 100ml-1L)", en: "Bottle (ដប)" },
  { value: "កញ្ចប់", km: "កញ្ចប់ (Pack / Sachet)", en: "Pack / Sachet (កញ្ចប់)" },
  { value: "ធុង", km: "ធុង (Bucket)", en: "Bucket (ធុង)" },
  { value: "លីត្រ", km: "លីត្រ (Liter)", en: "Liter (លីត្រ)" },
  { value: "កេស", km: "កេស / ប្រអប់ (Box)", en: "Box (កេស)" },
  { value: "ដុំ/ឈុត", km: "ឈុត (Set)", en: "Set (ឈុត)" },
  { value: "រមូរ", km: "រមូរ (Roll)", en: "Roll (រមូរ)" },
];

export const DEPOT_BULK_UNITS = [
  { value: "", km: "-- គ្មានឯកតាដុំ --", en: "-- No Bulk Unit --" },
  { value: "តោន", km: "តោន (Ton — ឧ. 20 បាវ)", en: "Ton (តោន)" },
  { value: "ឡានតូច", km: "ឡានតូច (Small Truck 2–3m³)", en: "Small Truck (ឡានតូច)" },
  { value: "ឡានធំ", km: "ឡានធំ / បែន (Dump Truck 5–10m³)", en: "Dump Truck (ឡានធំ)" },
  { value: "១,០០០ ដុំ", km: "១,០០០ ដុំ (Per 1,000 Bricks)", en: "Per 1,000 pcs (១,០០០ ដុំ)" },
  { value: "បាច់", km: "បាច់ (Bundle)", en: "Bundle (បាច់)" },
  { value: "ប៉ាឡែត", km: "ប៉ាឡែត (Pallet)", en: "Pallet (ប៉ាឡែត)" },
  { value: "កេស", km: "កេស (Case / Box)", en: "Case / Box (កេស)" },
];

export const DEPOT_VEHICLES = [
  { value: "កង់បី", km: "កង់បី (PassApp / Motor Trailer)", en: "Motor Trailer (កង់បី)" },
  { value: "ឡាន 1.5T", km: "ឡានដឹក 1.5 តោន", en: "1.5T Pickup Truck" },
  { value: "ឡាន 2.5T", km: "ឡានដឹក 2.5 តោន", en: "2.5T Light Truck" },
  { value: "ឡានបែន 5T", km: "ឡានបែន 5 តោន (ដឹកខ្សាច់/ថ្ម)", en: "5T Dump Truck" },
  { value: "ឡានធំ 10T+", km: "ឡានធំ 10 តោន+", en: "10T+ Heavy Truck" },
  { value: "អតិថិជនដឹកខ្លួនឯង", km: "អតិថិជនមកយកខ្លួនឯង", en: "Customer Self-Pickup" },
];

const DEPOT_CAT_MAP = new Map(DEPOT_CATEGORIES.map((c) => [c.dbValue, c]));

const DEPOT_TONES = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  blue: "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30",
  amber: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
  orange: "bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30",
  cyan: "bg-cyan-50 text-cyan-700 ring-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-500/30",
  sky: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
  violet: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30",
  teal: "bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30",
  rose: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30",
};

export const DEPOT_CATEGORY_PRESETS = {
  "ស៊ីម៉ង់ត៍ & កំបោរ": {
    base_unit: "បាវ",
    bulk_unit: "តោន",
    units_per_bulk: 20,
    spec_hint: "50kg",
    sections: [
      { label: "១ បាវ (50kg)", factor: 1 },
      { label: "១០ បាវ (កន្លះតោន)", factor: 10 },
      { label: "១ តោន (20 បាវ)", factor: 20 },
    ],
  },
  "ដែកសំណង់ & ដែកទីប": {
    base_unit: "ដើម",
    bulk_unit: "តោន",
    units_per_bulk: 96,
    spec_hint: "12mm × 11.7m",
    sections: [
      { label: "១ ដើម (11.7m)", factor: 1 },
      { label: "១ បាច់ (10 ដើម)", factor: 10 },
      { label: "១ តោន (96 ដើម)", factor: 96 },
    ],
  },
  "ខ្សាច់ & ថ្ម": {
    base_unit: "ម៉ែត្រគូប",
    bulk_unit: "ឡានតូច",
    units_per_bulk: 2.5,
    spec_hint: "ខ្សាច់គ្រើម / ថ្ម 1×2",
    sections: [
      { label: "១ បាវ (ច្រក)", factor: 0.04 },
      { label: "១ ម៉ែត្រគូប (1 m³)", factor: 1 },
      { label: "កន្លះឡាន (1.5 m³)", factor: 1.5 },
      { label: "១ ឡានតូច (2.5 m³)", factor: 2.5 },
      { label: "១ ឡានបែន (5 m³)", factor: 5 },
    ],
  },
  "ឥដ្ឋ & ក្បឿង": {
    base_unit: "ដុំ",
    bulk_unit: "១,០០០ ដុំ",
    units_per_bulk: 1000,
    spec_hint: "8×8×18 cm",
    sections: [
      { label: "១ ដុំ", factor: 1 },
      { label: "១០០ ដុំ", factor: 100 },
      { label: "៥០០ ដុំ", factor: 500 },
      { label: "១,០០០ ដុំ", factor: 1000 },
    ],
  },
  "ស័ង្កសី & ដំបូល": {
    base_unit: "ម៉ែត្រ",
    bulk_unit: "សន្លឹក",
    units_per_bulk: 6,
    spec_hint: "0.35mm × 1.07m",
    sections: [
      { label: "១ ម៉ែត្រ (1m)", factor: 1 },
      { label: "សន្លឹក 3m", factor: 3 },
      { label: "សន្លឹក 4m", factor: 4 },
      { label: "សន្លឹក 5m", factor: 5 },
      { label: "សន្លឹក 6m", factor: 6 },
    ],
  },
  "ថ្នាំលាប & គីមីសំណង់": {
    base_unit: "លីត្រ",
    bulk_unit: "ធុង",
    units_per_bulk: 18,
    spec_hint: "1L / 3.5L / 5L / 18L",
    sections: [
      { label: "កំប៉ុងតូច (1L)", factor: 1 },
      { label: "កំប៉ុង 3.5L (1 Gal)", factor: 3.5 },
      { label: "ធុងកណ្តាល (5L)", factor: 5 },
      { label: "ធុងធំ (18L)", factor: 18 },
    ],
  },
  "ការ៉ូ & ថ្មម៉ាប": {
    base_unit: "ម៉ែត្រការ៉េ",
    bulk_unit: "កេស",
    units_per_bulk: 1.44,
    spec_hint: "60×60 cm",
    sections: [
      { label: "១ ម៉ែត្រការ៉េ (1 m²)", factor: 1 },
      { label: "១ កេស 60×60 (1.44 m²)", factor: 1.44 },
      { label: "១ កេស 30×60 (1.08 m²)", factor: 1.08 },
      { label: "១ កេស 80×80 (1.92 m²)", factor: 1.92 },
    ],
  },
  "ទុយោ & ប្រព័ន្ធទឹក": {
    base_unit: "ម៉ែត្រ",
    bulk_unit: "ដើម",
    units_per_bulk: 4,
    spec_hint: "Ø21 / Ø27 / Ø34 / Ø90 (កាត់ម៉ែត្រ ឬដើម 4m)",
    sections: [
      { label: "កន្លះម៉ែត្រ (0.5m)", factor: 0.5 },
      { label: "១ ម៉ែត្រ (1m)", factor: 1 },
      { label: "១ ដើម (4m)", factor: 4 },
      { label: "៥ ម៉ែត្រ (5m)", factor: 5 },
      { label: "១០ ម៉ែត្រ (10m)", factor: 10 },
      { label: "២០ ម៉ែត្រ (20m)", factor: 20 },
    ],
  },
  "សម្ភារៈអគ្គិសនី": {
    base_unit: "ម៉ែត្រ",
    bulk_unit: "បាច់",
    units_per_bulk: 100,
    spec_hint: "2×1.5 / 2×2.5 mm",
    sections: [
      { label: "១ ម៉ែត្រ (1m)", factor: 1 },
      { label: "៥ ម៉ែត្រ (5m)", factor: 5 },
      { label: "១០ ម៉ែត្រ (10m)", factor: 10 },
      { label: "១ រមូរ (100m)", factor: 100 },
    ],
  },
  "ឈើ & ក្តារបន្ទះ": {
    base_unit: "សន្លឹក",
    bulk_unit: "ប៉ាឡែត",
    units_per_bulk: 50,
    spec_hint: "4×8 ft • 12mm / 18mm",
    sections: [
      { label: "កន្លះសន្លឹក (0.5)", factor: 0.5 },
      { label: "១ សន្លឹក (4×8)", factor: 1 },
      { label: "១០ សន្លឹក", factor: 10 },
    ],
  },
  "សោ វីស & ដែកគោល": {
    base_unit: "គីឡូ",
    bulk_unit: "កេស",
    units_per_bulk: 25,
    spec_hint: "ដែកគោល 5ហ៊ុន / 7ហ៊ុន / 1តឹក / លួស",
    sections: [
      { label: "១ ខាំ (100g)", factor: 0.1 },
      { label: "២.៥ ខាំ (250g)", factor: 0.25 },
      { label: "កន្លះគីឡូ (0.5 Kg)", factor: 0.5 },
      { label: "១ គីឡូ (1 Kg)", factor: 1 },
      { label: "៥ គីឡូ (5 Kg)", factor: 5 },
      { label: "១ កេស (25 Kg)", factor: 25 },
    ],
  },
  "ឧបករណ៍ជាង & ទូទៅ": {
    base_unit: "ដុំ",
    bulk_unit: "កេស",
    units_per_bulk: 12,
    spec_hint: "ទំហំ / ម៉ូដែល",
    sections: [
      { label: "១ ដុំ / គ្រឿង", factor: 1 },
      { label: "១ ប្រអប់ / ១២ ដុំ", factor: 12 },
    ],
  },
  "ពូជស្រូវ & គ្រាប់ពូជ": {
    base_unit: "បាវ",
    bulk_unit: "តោន",
    units_per_bulk: 25,
    spec_hint: "OM5451 / សែនក្រអូប / ផ្ការំដួល (40kg)",
    sections: [
      { label: "១ គីឡូ (1 Kg)", factor: 0.025 },
      { label: "១០ គីឡូ (10 Kg)", factor: 0.25 },
      { label: "១ បាវ (40 Kg)", factor: 1 },
      { label: "១០ បាវ", factor: 10 },
      { label: "១ តោន (25 បាវ)", factor: 25 },
    ],
  },
  "ជីកសិកម្ម & ជីបំប៉ន": {
    base_unit: "បាវ",
    bulk_unit: "តោន",
    units_per_bulk: 20,
    spec_hint: "Urea 46-0-0 / DAP 18-46-0 / NPK (50kg)",
    sections: [
      { label: "១ គីឡូ (1 Kg)", factor: 0.02 },
      { label: "៥ គីឡូ (5 Kg)", factor: 0.1 },
      { label: "១ បាវ (50 Kg)", factor: 1 },
      { label: "១០ បាវ (កន្លះតោន)", factor: 10 },
      { label: "១ តោន (20 បាវ)", factor: 20 },
    ],
  },
  "ថ្នាំស្មៅ & ថ្នាំសម្លាប់សត្វល្អិត": {
    base_unit: "ដប",
    bulk_unit: "កេស",
    units_per_bulk: 20,
    spec_hint: "100ml / 500ml / 1L / កញ្ចប់",
    sections: [
      { label: "១ ដប / កញ្ចប់", factor: 1 },
      { label: "៥ ដប", factor: 5 },
      { label: "១០ ដប", factor: 10 },
      { label: "១ កេស (20 ដប)", factor: 20 },
    ],
  },
  "ចំណីសត្វ (មាន់ ទា ជ្រូក ត្រី)": {
    base_unit: "បាវ",
    bulk_unit: "តោន",
    units_per_bulk: 33,
    spec_hint: "មាន់ / ទា / ជ្រូក / ត្រី (30kg / 25kg)",
    sections: [
      { label: "១ គីឡូ (1 Kg)", factor: 0.0333 },
      { label: "៥ គីឡូ (5 Kg)", factor: 0.1667 },
      { label: "១០ គីឡូ (10 Kg)", factor: 0.3333 },
      { label: "១ បាវ (30 Kg)", factor: 1 },
      { label: "១០ បាវ", factor: 10 },
    ],
  },
  "ឧបករណ៍កសិកម្ម & ធុងបាញ់ថ្នាំ": {
    base_unit: "ដុំ",
    bulk_unit: "កេស",
    units_per_bulk: 10,
    spec_hint: "ធុងបាញ់ថ្នាំ 16L / តង់ហាលស្រូវ / សំណាញ់",
    sections: [
      { label: "១ ដុំ / គ្រឿង", factor: 1 },
      { label: "៥ ដុំ", factor: 5 },
      { label: "១ កេស (10 ដុំ)", factor: 10 },
    ],
  },
};

// Reusable 1-Click Fractional Weight Template (1 Kham / 0.5 Kg / 1 Kg / 5 Kg)
// Note: In Cambodia hardware shops, small weights carry a higher retail markup than 1kg full!
export const KH_WEIGHT_SECTION_TEMPLATE = [
  { label: "១ ខាំ (100g)", factor: 0.1, markup: 1.35 },
  { label: "កន្លះគីឡូ (0.5 Kg)", factor: 0.5, markup: 1.12 },
  { label: "១ គីឡូ (1 Kg)", factor: 1, markup: 1.0 },
  { label: "៥ គីឡូ (5 Kg)", factor: 5, markup: 0.96 },
];

// Universal 1-Tap Measurement & Fraction Pricing Templates for ALL Depot Item Types
export const DEPOT_QUICK_SECTION_TEMPLATES = {
  weight: {
    id: "weight",
    km: "ទម្ងន់ (1ខាំ / 0.5kg / 1kg)",
    en: "Weight (100g / 0.5kg / 1kg)",
    base_unit: "គីឡូ",
    sections: KH_WEIGHT_SECTION_TEMPLATE,
  },
  length: {
    id: "length",
    km: "ប្រវែង (0.5m / 1m / 5m / 10m / 20m)",
    en: "Length (0.5m / 1m / 5m / 10m / 20m)",
    base_unit: "ម៉ែត្រ",
    sections: [
      { label: "កន្លះម៉ែត្រ (0.5m)", factor: 0.5, markup: 1.15 },
      { label: "១ ម៉ែត្រ (1m)", factor: 1, markup: 1.0 },
      { label: "២ ម៉ែត្រ (2m)", factor: 2, markup: 1.0 },
      { label: "៥ ម៉ែត្រ (5m)", factor: 5, markup: 0.98 },
      { label: "១០ ម៉ែត្រ (10m)", factor: 10, markup: 0.95 },
      { label: "២០ ម៉ែត្រ (20m)", factor: 20, markup: 0.92 },
    ],
  },
  liquid: {
    id: "liquid",
    km: "លីត្រ / ធុង (1L / 3.5L / 5L / 18L)",
    en: "Paint/Liquid (1L / 3.5L / 5L / 18L)",
    base_unit: "លីត្រ",
    sections: [
      { label: "កំប៉ុង 1L", factor: 1, markup: 1.1 },
      { label: "កំប៉ុង 3.5L (1 Gal)", factor: 3.5, markup: 1.0 },
      { label: "ធុង 5L", factor: 5, markup: 0.98 },
      { label: "ធុងធំ 18L", factor: 18, markup: 0.92 },
    ],
  },
  volume: {
    id: "volume",
    km: "ម៉ែត្រគូប (1m³ / 2.5m³ / 5m³)",
    en: "Volume (1m³ / 2.5m³ / 5m³)",
    base_unit: "ម៉ែត្រគូប",
    sections: [
      { label: "១ បាវ (ច្រក)", factor: 0.04, markup: 1.6 },
      { label: "១ ម៉ែត្រគូប (1m³)", factor: 1, markup: 1.0 },
      { label: "កន្លះឡាន (1.5m³)", factor: 1.5, markup: 0.98 },
      { label: "១ ឡានតូច (2.5m³)", factor: 2.5, markup: 0.96 },
      { label: "១ ឡានបែន (5m³)", factor: 5, markup: 0.93 },
    ],
  },
  count: {
    id: "count",
    km: "ដុំ / ចំនួន (1 / 10 / 100 / 1,000)",
    en: "Pieces (1 / 10 / 100 / 1,000)",
    base_unit: "ដុំ",
    sections: [
      { label: "១ ដុំ", factor: 1, markup: 1.0 },
      { label: "១០ ដុំ", factor: 10, markup: 0.97 },
      { label: "១០០ ដុំ", factor: 100, markup: 0.95 },
      { label: "១,០០០ ដុំ", factor: 1000, markup: 0.92 },
    ],
  },
  feed_bag: {
    id: "feed_bag",
    km: "បាវចំណីសត្វ 30kg (1kg / 5kg / 10kg / 1បាវ)",
    en: "Animal Feed Bag 30kg (1kg / 5kg / 10kg / Bag)",
    base_unit: "បាវ",
    sections: [
      { label: "១ គីឡូ (1 Kg)", factor: 0.0333, markup: 1.18 },
      { label: "៥ គីឡូ (5 Kg)", factor: 0.1667, markup: 1.1 },
      { label: "១០ គីឡូ (10 Kg)", factor: 0.3333, markup: 1.05 },
      { label: "១ បាវ (30 Kg)", factor: 1, markup: 1.0 },
      { label: "១០ បាវ", factor: 10, markup: 0.97 },
    ],
  },
  agri_bottle: {
    id: "agri_bottle",
    km: "ថ្នាំកសិកម្ម (1ដប / 5ដប / 10ដប / 1កេស)",
    en: "Agrochemical (1 / 5 / 10 / Case 20)",
    base_unit: "ដប",
    sections: [
      { label: "១ ដប / កញ្ចប់", factor: 1, markup: 1.0 },
      { label: "៥ ដប", factor: 5, markup: 0.97 },
      { label: "១០ ដប", factor: 10, markup: 0.95 },
      { label: "១ កេស (20 ដប)", factor: 20, markup: 0.92 },
    ],
  },
};

export function getDepotCategoryPreset(dbValue) {
  return DEPOT_CATEGORY_PRESETS[dbValue] || DEPOT_CATEGORY_PRESETS["ឧបករណ៍ជាង & ទូទៅ"];
}

export function getDepotCategoryLabel(dbValue, lang = "en") {
  const clean = String(dbValue || "").trim();
  if (!clean) return lang?.startsWith("km") ? "គ្មានប្រភេទ" : "General";
  const match = DEPOT_CAT_MAP.get(clean);
  if (!match) return clean;
  return lang?.startsWith("km") ? match.km : match.en;
}

const DEPOT_NEUTRAL_PILL =
  "bg-slate-100 text-slate-700 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700";

export function getDepotCategoryClasses() {
  return DEPOT_NEUTRAL_PILL;
}

export function getDepotCategorySearchString(dbValue) {
  const clean = String(dbValue || "").trim();
  const match = DEPOT_CAT_MAP.get(clean);
  return match ? `${match.dbValue} ${match.en} ${match.km}`.toLowerCase() : clean.toLowerCase();
}
