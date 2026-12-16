export const PRODUCT_CATEGORIES = [
  { dbValue: "ភេសជ្ជៈ", en: "Beverages", km: "ភេសជ្ជៈ", tone: "sky" },
  { dbValue: "ជម្រើសល្អៗបំផុត", en: "Best Picks", km: "ជម្រើសល្អៗបំផុត", tone: "rose" },
  { dbValue: "ការ៉េម", en: "Ice Cream", km: "ការ៉េម", tone: "cyan" },
  { dbValue: "គ្រឿងផ្សំ", en: "Ingredients", km: "គ្រឿងផ្សំ", tone: "amber" },
  { dbValue: "អាហារសម្រន់", en: "Snacks", km: "អាហារសម្រន់", tone: "orange" },
  { dbValue: "សម្ភារៈទារក", en: "Baby Needs", km: "សម្ភារៈទារក", tone: "pink" },
  { dbValue: "ឱសថស្ថាន", en: "Pharmacy", km: "ឱសថស្ថាន", tone: "emerald" },
  { dbValue: "ការថែទាំខ្លួនប្រាណ", en: "Body Care", km: "ការថែទាំខ្លួនប្រាណ", tone: "teal" },
  { dbValue: "ថែរក្សាសម្រស់", en: "Beauty Care", km: "ថែរក្សាសម្រស់", tone: "fuchsia" },
  { dbValue: "គ្រឿងក្រអូប", en: "Fragrances", km: "គ្រឿងក្រអូប", tone: "purple" },
  { dbValue: "សាប៊ូកក់សក់", en: "Shampoo", km: "សាប៊ូកក់សក់", tone: "indigo" },
  { dbValue: "គ្រឿងសម្អាង", en: "Cosmetics", km: "គ្រឿងសម្អាង", tone: "pink" },
  { dbValue: "ផលិតផលថែរក្សាស្បែក", en: "Skincare", km: "ផលិតផលថែរក្សាស្បែក", tone: "violet" },
  { dbValue: "គ្រឿងតុបតែងសក់", en: "Hair Accessories", km: "គ្រឿងតុបតែងសក់", tone: "rose" },
  { dbValue: "អេឡិចត្រូនិក", en: "Electronics", km: "អេឡិចត្រូនិក", tone: "blue" },
  { dbValue: "គ្រឿងសំណង់", en: "Tools & Hardware", km: "គ្រឿងសំណង់", tone: "slate" },
  { dbValue: "ផលិតផលលក់ដុំ", en: "Wholesale", km: "ផលិតផលលក់ដុំ", tone: "indigo" },
  { dbValue: "ម្សៅ", en: "Flour & Powder", km: "ម្សៅ", tone: "amber" },
  { dbValue: "បរិក្ខារផ្ទះបាយ", en: "Kitchenware", km: "បរិក្ខារផ្ទះបាយ", tone: "teal" },
  { dbValue: "កាហ្វេ និងតែ", en: "Coffee & Tea", km: "កាហ្វេ និងតែ", tone: "amber" },
  { dbValue: "ឧបករណ៍ចាំបាច់នានា", en: "Daily Essentials", km: "ឧបករណ៍ចាំបាច់នានា", tone: "blue" },
  { dbValue: "សម្លៀកបំពាក់", en: "Clothing", km: "សម្លៀកបំពាក់", tone: "violet" },
  { dbValue: "ទឹកដោះគោ", en: "Milk & Dairy", km: "ទឹកដោះគោ", tone: "sky" },
  { dbValue: "សាប៊ូបោកខោអាវ", en: "Laundry Detergent", km: "សាប៊ូបោកខោអាវ", tone: "cyan" },
  { dbValue: "សាប៊ូលាងចាន", en: "Dishwashing Soap", km: "សាប៊ូលាងចាន", tone: "emerald" },
  { dbValue: "មី និង គុយទាវ", en: "Noodles & Pasta", km: "មី និង គុយទាវ", tone: "orange" },
  { dbValue: "ស្បែកជើង", en: "Footwear", km: "ស្បែកជើង", tone: "slate" },
  { dbValue: "ប្រេងឆា", en: "Cooking Oil", km: "ប្រេងឆា", tone: "amber" },
  { dbValue: "សាប៊ូដុះខ្លួន", en: "Body Wash", km: "សាប៊ូដុសខ្លួន", tone: "teal" },
  { dbValue: "អាហារកំប៉ុង", en: "Canned Food", km: "អាហារកំប៉ុង", tone: "orange" },
  { dbValue: "សម្ភារៈទូទៅ", en: "General Items", km: "សម្ភារៈទូទៅ", tone: "slate" },
];

const CATEGORY_MAP = new Map(
  PRODUCT_CATEGORIES.map((c) => [c.dbValue.trim(), c]),
);

const TONE_CLASSES = {
  sky: "bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
  rose: "bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30",
  cyan: "bg-cyan-50 text-cyan-700 ring-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-500/30",
  amber: "bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
  orange: "bg-orange-50 text-orange-700 ring-orange-200/80 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30",
  pink: "bg-pink-50 text-pink-700 ring-pink-200/80 dark:bg-pink-500/15 dark:text-pink-300 dark:ring-pink-500/30",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
  teal: "bg-teal-50 text-teal-700 ring-teal-200/80 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30",
  fuchsia: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200/80 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-500/30",
  purple: "bg-purple-50 text-purple-700 ring-purple-200/80 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-500/30",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30",
  violet: "bg-violet-50 text-violet-700 ring-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30",
  blue: "bg-blue-50 text-blue-700 ring-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30",
  slate: "bg-slate-100 text-slate-700 ring-slate-200/80 dark:bg-slate-700/40 dark:text-slate-300 dark:ring-slate-600/40",
};

export function getCategoryMeta(dbValue) {
  const clean = String(dbValue || "").trim();
  const match = CATEGORY_MAP.get(clean);
  if (match) return match;
  // Also handle slight spacing differences (e.g. zero-width spaces in Khmer)
  const normalized = clean.replace(/\u200b/g, "").replace(/\s+/g, " ");
  for (const cat of PRODUCT_CATEGORIES) {
    if (cat.dbValue.replace(/\u200b/g, "").replace(/\s+/g, " ") === normalized) {
      return cat;
    }
  }
  return { dbValue: clean, en: clean || "Uncategorized", km: clean || "គ្មានប្រភេទ", tone: "slate" };
}

export function getCategoryLabel(dbValue, lang = "en") {
  const meta = getCategoryMeta(dbValue);
  if (!dbValue) return lang?.startsWith("km") ? "គ្មានប្រភេទ" : "Uncategorized";
  if (lang?.startsWith("km")) return meta.km;
  return meta.en === meta.km ? meta.en : `${meta.en}`;
}

export function getCategorySearchString(dbValue) {
  const meta = getCategoryMeta(dbValue);
  return `${meta.dbValue} ${meta.en} ${meta.km}`.toLowerCase();
}

export function getCategoryBadgeClass(dbValue) {
  const meta = getCategoryMeta(dbValue);
  return TONE_CLASSES[meta.tone] || TONE_CLASSES.slate;
}
