// The 64 districts of Bangladesh, and common alternative spellings, so that
// "Chattogram" and "Chittagong" are treated as the same place.

export const DISTRICTS_BY_DIVISION: Record<string, string[]> = {
  Barishal: ["Barguna", "Barishal", "Bhola", "Jhalokati", "Patuakhali", "Pirojpur"],
  Chattogram: ["Bandarban", "Brahmanbaria", "Chandpur", "Chattogram", "Cox's Bazar", "Cumilla", "Feni", "Khagrachhari", "Lakshmipur", "Noakhali", "Rangamati"],
  Dhaka: ["Dhaka", "Faridpur", "Gazipur", "Gopalganj", "Kishoreganj", "Madaripur", "Manikganj", "Munshiganj", "Narayanganj", "Narsingdi", "Rajbari", "Shariatpur", "Tangail"],
  Khulna: ["Bagerhat", "Chuadanga", "Jashore", "Jhenaidah", "Khulna", "Kushtia", "Magura", "Meherpur", "Narail", "Satkhira"],
  Mymensingh: ["Jamalpur", "Mymensingh", "Netrokona", "Sherpur"],
  Rajshahi: ["Bogura", "Chapainawabganj", "Joypurhat", "Naogaon", "Natore", "Pabna", "Rajshahi", "Sirajganj"],
  Rangpur: ["Dinajpur", "Gaibandha", "Kurigram", "Lalmonirhat", "Nilphamari", "Panchagarh", "Rangpur", "Thakurgaon"],
  Sylhet: ["Habiganj", "Moulvibazar", "Sunamganj", "Sylhet"],
};

// alternative spelling (lowercase) -> canonical name (lowercase)
const ALIASES: Record<string, string> = {
  chittagong: "chattogram",
  chittagram: "chattogram",
  comilla: "cumilla",
  barisal: "barishal",
  jessore: "jashore",
  bogra: "bogura",
  "coxs bazar": "cox's bazar",
  "cox bazar": "cox's bazar",
  coxsbazar: "cox's bazar",
  narshingdi: "narsingdi",
  narsinghdi: "narsingdi",
  netrakona: "netrokona",
  jhalakathi: "jhalokati",
  jhalakati: "jhalokati",
  jhalokathi: "jhalokati",
  "chapai nawabganj": "chapainawabganj",
  "chapai-nawabganj": "chapainawabganj",
  nawabganj: "chapainawabganj",
  maulvibazar: "moulvibazar",
  maulavibazar: "moulvibazar",
  hobiganj: "habiganj",
  kishorganj: "kishoreganj",
  laxmipur: "lakshmipur",
  panchagar: "panchagarh",
  sirajgonj: "sirajganj",
  serajganj: "sirajganj",
  khagrachari: "khagrachhari",
  jhenidah: "jhenaidah",
  gaibanda: "gaibandha",
  nilphamary: "nilphamari",
  thakurgoan: "thakurgaon",
  munshigonj: "munshiganj",
  narayangonj: "narayanganj",
  gopalgonj: "gopalganj",
  jaipurhat: "joypurhat",
  noagaon: "naogaon",
  mymensing: "mymensingh",
  bagherhat: "bagerhat",
  shatkhira: "satkhira",
  perojpur: "pirojpur",
  sunamgonj: "sunamganj",
};

export const ALL_DISTRICTS = Object.values(DISTRICTS_BY_DIVISION).flat();

/** Lowercase canonical key for any spelling, e.g. "Chittagong District" -> "chattogram". */
export const canonicalDistrictKey = (value: string | null | undefined) => {
  const cleaned = (value ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*(district|zila|zilla)\s*$/i, "");
  return ALIASES[cleaned] ?? cleaned;
};

/**
 * Every spelling that should match a canonical key: itself plus its aliases.
 * The matching SQL compares these against the donor's saved district after it
 * has had case, spaces and a trailing "District" stripped.
 */
export const districtSpellings = (key: string) => {
  const spellings = new Set<string>([key]);
  for (const [alias, canonical] of Object.entries(ALIASES)) {
    if (canonical === key) spellings.add(alias);
  }
  return [...spellings];
};
