/**
 * The universities a student picks from on the career fair's form (0079). The
 * database stores the key (lower-case letters only); the names are in
 * `careerFair.universities` in both catalogs, and the form sorts by them.
 *
 * Longer than the interviews' UNIVERSITIES on purpose, and with the same keys
 * where they overlap. Never rename or remove a key: registrations hold it.
 */
export const FAIR_UNIVERSITIES = [
  'ksu',
  'imamu',
  'pnu',
  'psu',
  'psau',
  'alfaisal',
  'iau',
  'ksauhs',
  'seu',
  'aou',
  'yamamah',
  'dau',
  'elm',
  'almaarefa',
  'shaqra',
  'majmaah',
  'kfupm',
  'kfu',
  'pmu',
  'uhb',
  'kau',
  'kaust',
  'uj',
  'effat',
  'hekma',
  'ubt',
  'uqu',
  'taif',
  'iu',
  'taibah',
  'upm',
  'qu',
  'sulaiman',
  'mustaqbal',
  'kku',
  'bisha',
  'albaha',
  'jazan',
  'najran',
  'uoh',
  'tabuk',
  'fbsu',
  'jouf',
  'nbu',
  'other',
] as const;

export type FairUniversity = (typeof FAIR_UNIVERSITIES)[number];
