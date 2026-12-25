export interface IconCatalogEntry {
  id: string;
  label: string;
  path: string;
  classGroup?: string;
}

export interface IconCatalog {
  currencies: IconCatalogEntry[];
  ascendancies: IconCatalogEntry[];
  weapons: IconCatalogEntry[];
  armours: IconCatalogEntry[];
  mechanics: IconCatalogEntry[];
  tablets: IconCatalogEntry[];
  misc: IconCatalogEntry[];
}

export interface MatchedItemIcon {
  src: string;
  isUnique: boolean;
  label: string;
}

export interface DecodedQueryHint {
  name: string;
  type: string;
  category: string;
}

const MAX_LOAD_RETRIES = 3;
const RETRY_BASE_DELAY_MS = 1200;

let uniquesCache: Map<string, string> | null = null;
let uniquesPromise: Promise<Map<string, string> | null> | null = null;
let uniquesAttempts = 0;
let uniquesNextRetryAt = 0;

let catalogCache: IconCatalog | null = null;
let catalogPromise: Promise<IconCatalog | null> | null = null;
let catalogAttempts = 0;
let catalogNextRetryAt = 0;

const slugHintCache = new Map<string, DecodedQueryHint | null>();

const CATEGORY_OPTION_LABELS: Record<string, string> = {
  "accessory.ring": "ring",
  "accessory.amulet": "amulet",
  "accessory.belt": "belt",
  "armour.helmet": "helmet",
  "armour.chest": "body armour",
  "armour.gloves": "gloves",
  "armour.boots": "boots",
  "armour.shield": "tower shield",
  "armour.towershield": "tower shield",
  "armour.targe": "targe",
  "armour.crestshield": "crest shield",
  "armour.buckler": "buckler",
  "armour.focus": "focus",
  "armour.quiver": "quiver",
  "weapon.claw": "claw",
  "weapon.dagger": "dagger",
  "weapon.runedagger": "dagger",
  "weapon.onesword": "one-hand sword",
  "weapon.twosword": "two-hand sword",
  "weapon.oneaxe": "one-hand axe",
  "weapon.twoaxe": "two-hand axe",
  "weapon.onemace": "one-hand mace",
  "weapon.twomace": "two-hand mace",
  "weapon.spear": "spear",
  "weapon.flail": "flail",
  "weapon.warstaff": "quarterstaff",
  "weapon.talisman": "talisman",
  "weapon.bow": "bow",
  "weapon.crossbow": "crossbow",
  "weapon.wand": "wand",
  "weapon.sceptre": "sceptre",
  "weapon.staff": "staff",
  "weapon.trap": "trap",
  flask: "life flask",
  "flask.life": "life flask",
  "flask.mana": "mana flask",
  "flask.charm": "charm",
  charm: "charm",
  jewel: "jewel",
  map: "waystone",
  "map.waystone": "waystone",
  "map.tablet": "tablet",
  "map.fragment": "fragment",
  gem: "gem",
  currency: "currency",
  "currency.rune": "rune",
  "currency.soulcore": "soul core"
};

/** Legacy stored bundled paths redirected to their new canonical locations (lowercase keys). */
const LEGACY_BUNDLED_ICON_REDIRECTS: Record<string, string> = {
  // Moved from mechanics/ -> currencies/
  "icons/poe2/mechanics/runes.webp": "icons/poe2/currencies/runes.webp",
  "icons/poe2/mechanics/forgemarks.webp": "icons/poe2/currencies/forgemarks.webp",
  "icons/poe2/mechanics/verisium.webp": "icons/poe2/currencies/verisium.webp",

  // Moved from mechanics/ -> misc/
  "icons/poe2/mechanics/gems.webp": "icons/poe2/misc/gems.webp",
  "icons/poe2/mechanics/waystones.webp": "icons/poe2/misc/waystones.webp",
  "icons/poe2/mechanics/fragments.webp": "icons/poe2/misc/fragments.webp",

  // All 27 obsolete categories/ paths -> canonical group folders
  "icons/poe2/categories/ring.webp": "icons/poe2/misc/ring.webp",
  "icons/poe2/categories/amulet.webp": "icons/poe2/misc/amulet.webp",
  "icons/poe2/categories/belt.webp": "icons/poe2/misc/belt.webp",
  "icons/poe2/categories/charm.webp": "icons/poe2/misc/charm.webp",
  "icons/poe2/categories/jewel.webp": "icons/poe2/misc/jewel.webp",
  "icons/poe2/categories/flask.webp": "icons/poe2/misc/life-flask.webp",
  "icons/poe2/categories/gem.webp": "icons/poe2/misc/gems.webp",
  "icons/poe2/categories/waystone.webp": "icons/poe2/misc/waystones.webp",
  "icons/poe2/categories/rune.webp": "icons/poe2/currencies/runes.webp",
  "icons/poe2/categories/essence.webp": "icons/poe2/mechanics/essence.webp",
  "icons/poe2/categories/currency.webp": "icons/poe2/currencies/exalted-orb.webp",
  "icons/poe2/categories/helmet.webp": "icons/poe2/armours/helmet.webp",
  "icons/poe2/categories/body-armour.webp": "icons/poe2/armours/body-armour.webp",
  "icons/poe2/categories/gloves.webp": "icons/poe2/armours/gloves.webp",
  "icons/poe2/categories/boots.webp": "icons/poe2/armours/boots.webp",
  "icons/poe2/categories/focus.webp": "icons/poe2/armours/focus.webp",
  "icons/poe2/categories/quiver.webp": "icons/poe2/armours/quiver.webp",
  "icons/poe2/categories/shield.webp": "icons/poe2/armours/tower-shield.webp",
  "icons/poe2/categories/bow.webp": "icons/poe2/weapons/bow.webp",
  "icons/poe2/categories/crossbow.webp": "icons/poe2/weapons/crossbow.webp",
  "icons/poe2/categories/dagger.webp": "icons/poe2/weapons/dagger.webp",
  "icons/poe2/categories/quarterstaff.webp": "icons/poe2/weapons/quarterstaff.webp",
  "icons/poe2/categories/sceptre.webp": "icons/poe2/weapons/sceptre.webp",
  "icons/poe2/categories/spear.webp": "icons/poe2/weapons/spear.webp",
  "icons/poe2/categories/staff.webp": "icons/poe2/weapons/staff.webp",
  "icons/poe2/categories/wand.webp": "icons/poe2/weapons/wand.webp",
  "icons/poe2/categories/mace.webp": "icons/poe2/weapons/one-hand-mace.webp"
};

/** Folder icon slug / filename / alias -> bundled icons/poe2/*.webp path */
const FOLDER_ICON_ALIASES: Record<string, string> = {
  // Ascendancies (all 27 PoE 2 ascendancies + shorthand aliases)
  oracle: "icons/poe2/ascendancies/druid1.webp",
  druid1: "icons/poe2/ascendancies/druid1.webp",
  shaman: "icons/poe2/ascendancies/druid2.webp",
  druid2: "icons/poe2/ascendancies/druid2.webp",
  knight: "icons/poe2/ascendancies/duelist2.webp",
  duelist2: "icons/poe2/ascendancies/duelist2.webp",
  masteratarms: "icons/poe2/ascendancies/duelist1.webp",
  duelist1: "icons/poe2/ascendancies/duelist1.webp",
  amazon: "icons/poe2/ascendancies/huntress1.webp",
  huntress1: "icons/poe2/ascendancies/huntress1.webp",
  ritualist: "icons/poe2/ascendancies/huntress3.webp",
  huntress3: "icons/poe2/ascendancies/huntress3.webp",
  spiritwalker: "icons/poe2/ascendancies/huntress2.webp",
  huntress2: "icons/poe2/ascendancies/huntress2.webp",
  gemlinglegionnaire: "icons/poe2/ascendancies/mercenary3.webp",
  gemling: "icons/poe2/ascendancies/mercenary3.webp",
  mercenary3: "icons/poe2/ascendancies/mercenary3.webp",
  tactician: "icons/poe2/ascendancies/mercenary1.webp",
  mercenary1: "icons/poe2/ascendancies/mercenary1.webp",
  witchhunter: "icons/poe2/ascendancies/mercenary2.webp",
  mercenary2: "icons/poe2/ascendancies/mercenary2.webp",
  acolyteofchayula: "icons/poe2/ascendancies/monk3.webp",
  acolyte: "icons/poe2/ascendancies/monk3.webp",
  monk3: "icons/poe2/ascendancies/monk3.webp",
  invoker: "icons/poe2/ascendancies/monk2.webp",
  monk2: "icons/poe2/ascendancies/monk2.webp",
  martialartist: "icons/poe2/ascendancies/monk1.webp",
  monk1: "icons/poe2/ascendancies/monk1.webp",
  deadeye: "icons/poe2/ascendancies/ranger1.webp",
  ranger1: "icons/poe2/ascendancies/ranger1.webp",
  pathfinder: "icons/poe2/ascendancies/ranger3.webp",
  ranger3: "icons/poe2/ascendancies/ranger3.webp",
  assassin: "icons/poe2/ascendancies/shadow1.webp",
  shadow1: "icons/poe2/ascendancies/shadow1.webp",
  infiltrator: "icons/poe2/ascendancies/shadow2.webp",
  shadow2: "icons/poe2/ascendancies/shadow2.webp",
  chronomancer: "icons/poe2/ascendancies/sorceress2.webp",
  sorceress2: "icons/poe2/ascendancies/sorceress2.webp",
  discipleofvarashta: "icons/poe2/ascendancies/sorceress3.webp",
  varashta: "icons/poe2/ascendancies/sorceress3.webp",
  sorceress3: "icons/poe2/ascendancies/sorceress3.webp",
  stormweaver: "icons/poe2/ascendancies/sorceress1.webp",
  sorceress1: "icons/poe2/ascendancies/sorceress1.webp",
  smithofkitava: "icons/poe2/ascendancies/warrior3.webp",
  smith: "icons/poe2/ascendancies/warrior3.webp",
  warrior3: "icons/poe2/ascendancies/warrior3.webp",
  titan: "icons/poe2/ascendancies/warrior1.webp",
  warrior1: "icons/poe2/ascendancies/warrior1.webp",
  warbringer: "icons/poe2/ascendancies/warrior2.webp",
  warrior2: "icons/poe2/ascendancies/warrior2.webp",
  abyssallich: "icons/poe2/ascendancies/witch3b.webp",
  witch3b: "icons/poe2/ascendancies/witch3b.webp",
  bloodmage: "icons/poe2/ascendancies/witch2.webp",
  witch2: "icons/poe2/ascendancies/witch2.webp",
  infernalist: "icons/poe2/ascendancies/witch1.webp",
  witch1: "icons/poe2/ascendancies/witch1.webp",
  lich: "icons/poe2/ascendancies/witch3.webp",
  witch3: "icons/poe2/ascendancies/witch3.webp",

  // Currencies
  exalted: "icons/poe2/currencies/exalted-orb.webp",
  exaltedorb: "icons/poe2/currencies/exalted-orb.webp",
  chaos: "icons/poe2/currencies/chaos-orb.webp",
  chaosorb: "icons/poe2/currencies/chaos-orb.webp",
  divine: "icons/poe2/currencies/divine-orb.webp",
  divineorb: "icons/poe2/currencies/divine-orb.webp",
  mirror: "icons/poe2/currencies/mirror-of-kalandra.webp",
  mirrorofkalandra: "icons/poe2/currencies/mirror-of-kalandra.webp",
  annul: "icons/poe2/currencies/orb-of-annulment.webp",
  orbofannulment: "icons/poe2/currencies/orb-of-annulment.webp",
  alchemy: "icons/poe2/currencies/orb-of-alchemy.webp",
  orbofalchemy: "icons/poe2/currencies/orb-of-alchemy.webp",
  alch: "icons/poe2/currencies/orb-of-alchemy.webp",
  regal: "icons/poe2/currencies/regal-orb.webp",
  regalorb: "icons/poe2/currencies/regal-orb.webp",
  vaal: "icons/poe2/currencies/vaal-orb.webp",
  vaalorb: "icons/poe2/currencies/vaal-orb.webp",
  chance: "icons/poe2/currencies/orb-of-chance.webp",
  orbofchance: "icons/poe2/currencies/orb-of-chance.webp",
  fracturing: "icons/poe2/currencies/fracturing-orb.webp",
  fracturingorb: "icons/poe2/currencies/fracturing-orb.webp",
  transmute: "icons/poe2/currencies/orb-of-transmutation.webp",
  orboftransmutation: "icons/poe2/currencies/orb-of-transmutation.webp",
  augmentation: "icons/poe2/currencies/orb-of-augmentation.webp",
  orbofaugmentation: "icons/poe2/currencies/orb-of-augmentation.webp",
  artificer: "icons/poe2/currencies/artificer-s-orb.webp",
  artificersorb: "icons/poe2/currencies/artificer-s-orb.webp",
  gemcutter: "icons/poe2/currencies/gemcutter-s-prism.webp",
  gemcuttersprism: "icons/poe2/currencies/gemcutter-s-prism.webp",
  bauble: "icons/poe2/currencies/glassblower-s-bauble.webp",
  glassblowersbauble: "icons/poe2/currencies/glassblower-s-bauble.webp",
  scrap: "icons/poe2/currencies/armourer-s-scrap.webp",
  armourersscrap: "icons/poe2/currencies/armourer-s-scrap.webp",
  whetstone: "icons/poe2/currencies/blacksmith-s-whetstone.webp",
  blacksmithswhetstone: "icons/poe2/currencies/blacksmith-s-whetstone.webp",
  etcher: "icons/poe2/currencies/arcanist-s-etcher.webp",
  arcanistsetcher: "icons/poe2/currencies/arcanist-s-etcher.webp",
  wisdom: "icons/poe2/currencies/scroll-of-wisdom.webp",
  scrollofwisdom: "icons/poe2/currencies/scroll-of-wisdom.webp",
  hinekora: "icons/poe2/currencies/hinekora-s-lock.webp",
  hinekoraslock: "icons/poe2/currencies/hinekora-s-lock.webp",

  // Moved currency-adjacent icons
  rune: "icons/poe2/currencies/runes.webp",
  runes: "icons/poe2/currencies/runes.webp",
  forgemark: "icons/poe2/currencies/forgemarks.webp",
  forgemarks: "icons/poe2/currencies/forgemarks.webp",
  verisium: "icons/poe2/currencies/verisium.webp",

  // League mechanics (7 true PoE 2 mechanics)
  breach: "icons/poe2/mechanics/breach.webp",
  delirium: "icons/poe2/mechanics/delirium.webp",
  ritual: "icons/poe2/mechanics/ritual.webp",
  expedition: "icons/poe2/mechanics/expedition.webp",
  abyss: "icons/poe2/mechanics/abyss.webp",
  essence: "icons/poe2/mechanics/essence.webp",
  essences: "icons/poe2/mechanics/essence.webp",

  // Weapons (18 PoE 2 weapon classes)
  claw: "icons/poe2/weapons/claw.webp",
  claws: "icons/poe2/weapons/claw.webp",
  dagger: "icons/poe2/weapons/dagger.webp",
  daggers: "icons/poe2/weapons/dagger.webp",
  onehandsword: "icons/poe2/weapons/one-hand-sword.webp",
  onesword: "icons/poe2/weapons/one-hand-sword.webp",
  sword: "icons/poe2/weapons/one-hand-sword.webp",
  onehandaxe: "icons/poe2/weapons/one-hand-axe.webp",
  oneaxe: "icons/poe2/weapons/one-hand-axe.webp",
  axe: "icons/poe2/weapons/one-hand-axe.webp",
  onehandmace: "icons/poe2/weapons/one-hand-mace.webp",
  onemace: "icons/poe2/weapons/one-hand-mace.webp",
  mace: "icons/poe2/weapons/one-hand-mace.webp",
  spear: "icons/poe2/weapons/spear.webp",
  spears: "icons/poe2/weapons/spear.webp",
  flail: "icons/poe2/weapons/flail.webp",
  flails: "icons/poe2/weapons/flail.webp",
  twohandsword: "icons/poe2/weapons/two-hand-sword.webp",
  twosword: "icons/poe2/weapons/two-hand-sword.webp",
  twohandaxe: "icons/poe2/weapons/two-hand-axe.webp",
  twoaxe: "icons/poe2/weapons/two-hand-axe.webp",
  twohandmace: "icons/poe2/weapons/two-hand-mace.webp",
  twomace: "icons/poe2/weapons/two-hand-mace.webp",
  quarterstaff: "icons/poe2/weapons/quarterstaff.webp",
  quarterstaves: "icons/poe2/weapons/quarterstaff.webp",
  warstaff: "icons/poe2/weapons/quarterstaff.webp",
  talisman: "icons/poe2/weapons/talisman.webp",
  talismans: "icons/poe2/weapons/talisman.webp",
  bow: "icons/poe2/weapons/bow.webp",
  bows: "icons/poe2/weapons/bow.webp",
  crossbow: "icons/poe2/weapons/crossbow.webp",
  crossbows: "icons/poe2/weapons/crossbow.webp",
  wand: "icons/poe2/weapons/wand.webp",
  wands: "icons/poe2/weapons/wand.webp",
  sceptre: "icons/poe2/weapons/sceptre.webp",
  sceptres: "icons/poe2/weapons/sceptre.webp",
  staff: "icons/poe2/weapons/staff.webp",
  staves: "icons/poe2/weapons/staff.webp",
  trap: "icons/poe2/weapons/trap.webp",
  traps: "icons/poe2/weapons/trap.webp",

  // Armours & off-hands (10 PoE 2 classes)
  helmet: "icons/poe2/armours/helmet.webp",
  helmets: "icons/poe2/armours/helmet.webp",
  bodyarmour: "icons/poe2/armours/body-armour.webp",
  chest: "icons/poe2/armours/body-armour.webp",
  gloves: "icons/poe2/armours/gloves.webp",
  boots: "icons/poe2/armours/boots.webp",
  towershield: "icons/poe2/armours/tower-shield.webp",
  shield: "icons/poe2/armours/tower-shield.webp",
  shields: "icons/poe2/armours/tower-shield.webp",
  targe: "icons/poe2/armours/targe.webp",
  targes: "icons/poe2/armours/targe.webp",
  crestshield: "icons/poe2/armours/crest-shield.webp",
  buckler: "icons/poe2/armours/buckler.webp",
  bucklers: "icons/poe2/armours/buckler.webp",
  focus: "icons/poe2/armours/focus.webp",
  foci: "icons/poe2/armours/focus.webp",
  quiver: "icons/poe2/armours/quiver.webp",
  quivers: "icons/poe2/armours/quiver.webp",

  // Miscellaneous (10 items)
  gem: "icons/poe2/misc/gems.webp",
  gems: "icons/poe2/misc/gems.webp",
  waystone: "icons/poe2/misc/waystones.webp",
  waystones: "icons/poe2/misc/waystones.webp",
  fragment: "icons/poe2/misc/fragments.webp",
  fragments: "icons/poe2/misc/fragments.webp",
  ring: "icons/poe2/misc/ring.webp",
  rings: "icons/poe2/misc/ring.webp",
  amulet: "icons/poe2/misc/amulet.webp",
  amulets: "icons/poe2/misc/amulet.webp",
  belt: "icons/poe2/misc/belt.webp",
  belts: "icons/poe2/misc/belt.webp",
  jewel: "icons/poe2/misc/jewel.webp",
  jewels: "icons/poe2/misc/jewel.webp",
  lifeflask: "icons/poe2/misc/life-flask.webp",
  flask: "icons/poe2/misc/life-flask.webp",
  manaflask: "icons/poe2/misc/mana-flask.webp",
  charm: "icons/poe2/misc/charm.webp",
  charms: "icons/poe2/misc/charm.webp",

  // Tablets & semantic folder shortcuts
  tablet: "icons/poe2/tablets/precursortabletgeneric.webp",
  tablets: "icons/poe2/tablets/precursortabletgeneric.webp",
  precursortablet: "icons/poe2/tablets/precursortabletgeneric.webp",
  irradiated: "icons/poe2/tablets/precursortabletgeneric.webp",
  juicing: "icons/poe2/tablets/precursortabletgeneric.webp",
  crafting: "icons/poe2/currencies/chaos-orb.webp",
  precursortabletbreach: "icons/poe2/tablets/precursortabletbreach.webp",
  breachtablet: "icons/poe2/tablets/precursortabletbreach.webp",
  precursortabletdelirium: "icons/poe2/tablets/precursortabletdelirium.webp",
  deliriumtablet: "icons/poe2/tablets/precursortabletdelirium.webp",
  precursortabletexpedition: "icons/poe2/tablets/precursortabletexpedition.webp",
  expeditiontablet: "icons/poe2/tablets/precursortabletexpedition.webp",
  precursortabletritual: "icons/poe2/tablets/precursortabletritual.webp",
  ritualtablet: "icons/poe2/tablets/precursortabletritual.webp",
  precursortabletabyssunique1: "icons/poe2/tablets/precursortabletabyssunique1.webp",
  abysstablet: "icons/poe2/tablets/precursortabletabyssunique1.webp",
  precursortabletboss: "icons/poe2/tablets/precursortabletboss.webp",
  bosstablet: "icons/poe2/tablets/precursortabletboss.webp",
  overseertablet: "icons/poe2/tablets/precursortabletboss.webp",
  precursortabletgeneric: "icons/poe2/tablets/precursortabletgeneric.webp",
  precursortabletgenericunique1: "icons/poe2/tablets/precursortabletgenericunique1.webp",
  precursortabletgenericunique3: "icons/poe2/tablets/precursortabletgenericunique3.webp",
  precursortabletmastereddomain: "icons/poe2/tablets/precursortabletmastereddomain.webp",
  precursortabletoverseerunique1: "icons/poe2/tablets/precursortabletoverseerunique1.webp",
  precursortabletoverseerunique2: "icons/poe2/tablets/precursortabletoverseerunique2.webp",
  precursortabletbreachunique1: "icons/poe2/tablets/precursortabletbreachunique1.webp",
  precursortabletdeliriumunique1: "icons/poe2/tablets/precursortabletdeliriumunique1.webp",
  precursortabletritualunique1: "icons/poe2/tablets/precursortabletritualunique1.webp",
  precursortabletvampireunique1: "icons/poe2/tablets/precursortabletvampireunique1.webp"
};

const FOLDER_KEYWORD_FALLBACKS: Array<{ pattern: RegExp; path: string }> = [
  { pattern: /\bmaster at arms\b/i, path: "icons/poe2/ascendancies/duelist1.webp" },
  { pattern: /\bknight\b/i, path: "icons/poe2/ascendancies/duelist2.webp" },
  { pattern: /\binfiltrator\b/i, path: "icons/poe2/ascendancies/shadow2.webp" },
  { pattern: /\bassassin\b/i, path: "icons/poe2/ascendancies/shadow1.webp" },
  { pattern: /\bshaman\b/i, path: "icons/poe2/ascendancies/druid2.webp" },
  { pattern: /\boracle\b/i, path: "icons/poe2/ascendancies/druid1.webp" },
  { pattern: /\bamazon\b/i, path: "icons/poe2/ascendancies/huntress1.webp" },
  { pattern: /\britualist\b/i, path: "icons/poe2/ascendancies/huntress3.webp" },
  { pattern: /\bspirit walker\b/i, path: "icons/poe2/ascendancies/huntress2.webp" },
  { pattern: /\bgemling\b/i, path: "icons/poe2/ascendancies/mercenary3.webp" },
  { pattern: /\btactician\b/i, path: "icons/poe2/ascendancies/mercenary1.webp" },
  { pattern: /\bwitchhunter\b/i, path: "icons/poe2/ascendancies/mercenary2.webp" },
  { pattern: /\bacolyte\b/i, path: "icons/poe2/ascendancies/monk3.webp" },
  { pattern: /\binvoker\b/i, path: "icons/poe2/ascendancies/monk2.webp" },
  { pattern: /\bmartial artist\b/i, path: "icons/poe2/ascendancies/monk1.webp" },
  { pattern: /\bdeadeye\b/i, path: "icons/poe2/ascendancies/ranger1.webp" },
  { pattern: /\bpathfinder\b/i, path: "icons/poe2/ascendancies/ranger3.webp" },
  { pattern: /\bchronomancer\b/i, path: "icons/poe2/ascendancies/sorceress2.webp" },
  { pattern: /\bvarashta\b/i, path: "icons/poe2/ascendancies/sorceress3.webp" },
  { pattern: /\bstormweaver\b/i, path: "icons/poe2/ascendancies/sorceress1.webp" },
  { pattern: /\bsmith of kitava\b/i, path: "icons/poe2/ascendancies/warrior3.webp" },
  { pattern: /\btitan\b/i, path: "icons/poe2/ascendancies/warrior1.webp" },
  { pattern: /\bwarbringer\b/i, path: "icons/poe2/ascendancies/warrior2.webp" },
  { pattern: /\babyssal lich\b/i, path: "icons/poe2/ascendancies/witch3b.webp" },
  { pattern: /\bblood mage\b/i, path: "icons/poe2/ascendancies/witch2.webp" },
  { pattern: /\binfernalist\b/i, path: "icons/poe2/ascendancies/witch1.webp" },
  { pattern: /\blich\b/i, path: "icons/poe2/ascendancies/witch3.webp" },
  { pattern: /\bjuic(?:e|ing)\b|\btablets?\b|\birradiated\b|\bprecursor\b/i, path: "icons/poe2/tablets/precursortabletgeneric.webp" },
  { pattern: /\bcraft(?:ing)?\b|\bchaos\b/i, path: "icons/poe2/currencies/chaos-orb.webp" },
  { pattern: /\bdivine\b/i, path: "icons/poe2/currencies/divine-orb.webp" },
  { pattern: /\bexalted\b/i, path: "icons/poe2/currencies/exalted-orb.webp" },
  { pattern: /\bbreach\b/i, path: "icons/poe2/mechanics/breach.webp" },
  { pattern: /\bdelirium\b/i, path: "icons/poe2/mechanics/delirium.webp" },
  { pattern: /\britual\b/i, path: "icons/poe2/mechanics/ritual.webp" },
  { pattern: /\bexpedition\b/i, path: "icons/poe2/mechanics/expedition.webp" },
  { pattern: /\babyss\b/i, path: "icons/poe2/mechanics/abyss.webp" },
  { pattern: /\bessences?\b/i, path: "icons/poe2/mechanics/essence.webp" },
  { pattern: /\brunes?\b/i, path: "icons/poe2/currencies/runes.webp" },
  { pattern: /\bforgemarks?\b/i, path: "icons/poe2/currencies/forgemarks.webp" },
  { pattern: /\bverisium\b/i, path: "icons/poe2/currencies/verisium.webp" },
  { pattern: /\bgems?\b/i, path: "icons/poe2/misc/gems.webp" },
  { pattern: /\bwaystones?\b/i, path: "icons/poe2/misc/waystones.webp" },
  { pattern: /\bfragments?\b/i, path: "icons/poe2/misc/fragments.webp" }
];

export const TRUSTED_ICON_HOSTS = new Set([
  "web.poecdn.com",
  "assets.poe.ninja",
  "poe.ninja"
]);

const BUNDLED_ICON_PATH_RE = /^icons\/poe2\/[a-z0-9/_-]+\.webp$/i;
const BUNDLED_ASSET_PATH_RE = /^icons\/poe2\/[a-z0-9/_-]+\.(?:webp|json)$/i;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

function compactKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function sanitizeIconUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("..") || trimmed.includes("\\")) return null;
  if (!trimmed.startsWith("//")) {
    const rel = trimmed.replace(/^\/+/, "");
    if (BUNDLED_ICON_PATH_RE.test(rel)) return rel;
  }
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === "https:" &&
        !parsed.username &&
        !parsed.password &&
        TRUSTED_ICON_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        return parsed.href;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function resolveExtensionAssetUrl(relPath: string): string {
  if (typeof relPath !== "string") return "";
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.includes("..") || trimmed.includes("\\") || trimmed.startsWith("//")) {
    return "";
  }
  if (SCHEME_RE.test(trimmed)) {
    return sanitizeIconUrl(trimmed) ?? "";
  }
  const clean = trimmed.replace(/^\/+/, "");
  if (!BUNDLED_ASSET_PATH_RE.test(clean)) return "";
  if (typeof chrome !== "undefined" && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(clean);
  }
  return `/${clean}`;
}

/**
 * Resolve any stored folder icon identifier (current `icons/poe2/...`, bare slug
 * like `"infiltrator"` or `"chaos-orb"`, or keyword fallback across icon key and
 * folder title) to a canonical bundled `.webp` path.
 */
export function resolveFolderIconPath(
  rawIcon: string | null | undefined,
  folderTitle?: string
): string | null {
  const raw = typeof rawIcon === "string" ? rawIcon.trim() : "";
  if (!raw) return null;
  if (raw.includes("..") || raw.includes("\\")) return null;
  if (SCHEME_RE.test(raw) || raw.startsWith("//")) {
    return sanitizeIconUrl(raw);
  }

  const stripped = raw.replace(/^\/+/, "");

  // Already a valid bundled PoE 2 relative path (redirect legacy paths)
  if (BUNDLED_ICON_PATH_RE.test(stripped)) {
    return LEGACY_BUNDLED_ICON_REDIRECTS[stripped.toLowerCase()] ?? stripped;
  }

  // Match by filename stem (ignoring directory & extension)
  const fileStem = stripped.replace(/\.(?:webp|png|jpg|jpeg|svg)$/i, "").split("/").pop() ?? "";
  const aliasHit =
    FOLDER_ICON_ALIASES[compactKey(fileStem)] ?? FOLDER_ICON_ALIASES[compactKey(stripped)];
  if (aliasHit) return aliasHit;

  // Fallback keyword scan across icon key + folder title
  const combined = `${stripped.replace(/[-_/]+/g, " ")} ${folderTitle ?? ""}`;
  for (const rule of FOLDER_KEYWORD_FALLBACKS) {
    if (rule.pattern.test(combined)) return rule.path;
  }
  return null;
}

export function resolveFolderIconUrl(
  rawIcon: string | null | undefined,
  folderTitle?: string
): string | null {
  const path = resolveFolderIconPath(rawIcon, folderTitle);
  return path ? resolveExtensionAssetUrl(path) : null;
}

export function resetIconMatcherCacheForTests(): void {
  uniquesCache = null;
  uniquesPromise = null;
  uniquesAttempts = 0;
  uniquesNextRetryAt = 0;
  catalogCache = null;
  catalogPromise = null;
  catalogAttempts = 0;
  catalogNextRetryAt = 0;
  slugHintCache.clear();
}

export async function loadUniquesCatalog(
  fetchImpl: typeof fetch = fetch
): Promise<Map<string, string> | null> {
  if (uniquesCache) return uniquesCache;
  if (uniquesPromise) return uniquesPromise;
  if (uniquesAttempts >= MAX_LOAD_RETRIES) return null;
  if (Date.now() < uniquesNextRetryAt) return null;

  uniquesAttempts += 1;
  const url = resolveExtensionAssetUrl("icons/poe2/uniques.json");
  uniquesPromise = fetchImpl(url)
    .then(async (resp) => {
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as Record<string, string>;
      const map = new Map<string, string>();
      for (const [name, img] of Object.entries(json)) {
        if (typeof name !== "string" || typeof img !== "string") continue;
        const clean = sanitizeIconUrl(img);
        if (clean) {
          map.set(name.trim().toLowerCase(), clean);
        }
      }
      uniquesCache = map;
      return map;
    })
    .catch(() => {
      uniquesNextRetryAt = Date.now() + RETRY_BASE_DELAY_MS * uniquesAttempts;
      return null;
    })
    .finally(() => {
      uniquesPromise = null;
    });

  return uniquesPromise;
}

export async function loadIconCatalog(
  fetchImpl: typeof fetch = fetch
): Promise<IconCatalog | null> {
  if (catalogCache) return catalogCache;
  if (catalogPromise) return catalogPromise;
  if (catalogAttempts >= MAX_LOAD_RETRIES) return null;
  if (Date.now() < catalogNextRetryAt) return null;

  catalogAttempts += 1;
  const url = resolveExtensionAssetUrl("icons/poe2/catalog.json");
  catalogPromise = fetchImpl(url)
    .then(async (resp) => {
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as IconCatalog;
      catalogCache = json;
      return json;
    })
    .catch(() => {
      catalogNextRetryAt = Date.now() + RETRY_BASE_DELAY_MS * catalogAttempts;
      return null;
    })
    .finally(() => {
      catalogPromise = null;
    });

  return catalogPromise;
}

/**
 * Ordering rule: explicit equipment slot patterns (rings, amulets, belts, charms, flasks)
 * MUST be evaluated BEFORE gemstone jewel words (ruby, sapphire, emerald, diamond) so
 * "Ruby Ring", "Sapphire Ring", "Emerald Ring", and "Diamond Ring" always get Ring icon!
 * Two-handed/specific weapons precede generic 1H fallbacks; specific shields precede generic
 * shield; mana flask precedes generic flask; per-mechanic tablets precede generic tablet.
 */
const CATEGORY_KEYWORD_RULES: Array<{ pattern: RegExp; path: string; label: string }> = [
  // Equipment slots FIRST
  { pattern: /\brings?\b/i, path: "icons/poe2/misc/ring.webp", label: "Ring" },
  { pattern: /\bamulets?\b/i, path: "icons/poe2/misc/amulet.webp", label: "Amulet" },
  { pattern: /\bbelts?\b|\bsash\b/i, path: "icons/poe2/misc/belt.webp", label: "Belt" },
  { pattern: /\bcharms?\b/i, path: "icons/poe2/misc/charm.webp", label: "Charm" },
  { pattern: /\bmana\s+flasks?\b/i, path: "icons/poe2/misc/mana-flask.webp", label: "Mana Flask" },
  { pattern: /\b(?:life\s+)?flasks?\b/i, path: "icons/poe2/misc/life-flask.webp", label: "Life Flask" },
  { pattern: /\bhelmets?\b|\bhelms?\b|\bcrowns?\b|\bcirclets?\b|\bhoods?\b/i, path: "icons/poe2/armours/helmet.webp", label: "Helmet" },
  { pattern: /\bbody armours?\b|\bchest\b|\brobes?\b|\bvests?\b|\bcuirass\b|\bcoats?\b/i, path: "icons/poe2/armours/body-armour.webp", label: "Body Armour" },
  { pattern: /\bgloves?\b|\bgauntlets?\b|\bmitts?\b|\bbracers?\b/i, path: "icons/poe2/armours/gloves.webp", label: "Gloves" },
  { pattern: /\bboots?\b|\bgreaves?\b|\bslippers?\b/i, path: "icons/poe2/armours/boots.webp", label: "Boots" },
  { pattern: /\btarges?\b/i, path: "icons/poe2/armours/targe.webp", label: "Targe" },
  { pattern: /\bcrest\s+shields?\b/i, path: "icons/poe2/armours/crest-shield.webp", label: "Crest Shield" },
  { pattern: /\bbucklers?\b/i, path: "icons/poe2/armours/buckler.webp", label: "Buckler" },
  { pattern: /\b(?:tower\s+)?shields?\b/i, path: "icons/poe2/armours/tower-shield.webp", label: "Tower Shield" },
  { pattern: /\bfocus\b|\bfoci\b/i, path: "icons/poe2/armours/focus.webp", label: "Focus" },
  { pattern: /\bquivers?\b/i, path: "icons/poe2/armours/quiver.webp", label: "Quiver" },

  // Weapons (specific / two-handed BEFORE generic 1H fallbacks)
  { pattern: /\bcrossbows?\b/i, path: "icons/poe2/weapons/crossbow.webp", label: "Crossbow" },
  { pattern: /\bbows?\b/i, path: "icons/poe2/weapons/bow.webp", label: "Bow" },
  { pattern: /\bquarterstav(?:es|f)\b/i, path: "icons/poe2/weapons/quarterstaff.webp", label: "Quarterstaff" },
  { pattern: /\bstav(?:es|f)\b/i, path: "icons/poe2/weapons/staff.webp", label: "Staff" },
  { pattern: /\bwands?\b/i, path: "icons/poe2/weapons/wand.webp", label: "Wand" },
  { pattern: /\bsceptres?\b/i, path: "icons/poe2/weapons/sceptre.webp", label: "Sceptre" },
  { pattern: /\bspears?\b/i, path: "icons/poe2/weapons/spear.webp", label: "Spear" },
  { pattern: /\bflails?\b/i, path: "icons/poe2/weapons/flail.webp", label: "Flail" },
  { pattern: /\bclaws?\b/i, path: "icons/poe2/weapons/claw.webp", label: "Claw" },
  { pattern: /\bdaggers?\b|\bkris\b/i, path: "icons/poe2/weapons/dagger.webp", label: "Dagger" },
  { pattern: /\btalismans?\b/i, path: "icons/poe2/weapons/talisman.webp", label: "Talisman" },
  { pattern: /\btraps?\b/i, path: "icons/poe2/weapons/trap.webp", label: "Trap" },
  { pattern: /\b(?:two[\s-]?hand(?:ed)?|2h)\s+swords?\b/i, path: "icons/poe2/weapons/two-hand-sword.webp", label: "Two-Hand Sword" },
  { pattern: /\b(?:one[\s-]?hand(?:ed)?|1h)\s+swords?\b|\bswords?\b/i, path: "icons/poe2/weapons/one-hand-sword.webp", label: "One-Hand Sword" },
  { pattern: /\b(?:two[\s-]?hand(?:ed)?|2h)\s+axes?\b/i, path: "icons/poe2/weapons/two-hand-axe.webp", label: "Two-Hand Axe" },
  { pattern: /\b(?:one[\s-]?hand(?:ed)?|1h)\s+axes?\b|\baxes?\b/i, path: "icons/poe2/weapons/one-hand-axe.webp", label: "One-Hand Axe" },
  { pattern: /\b(?:two[\s-]?hand(?:ed)?|2h)\s+(?:maces?|hammers?)\b/i, path: "icons/poe2/weapons/two-hand-mace.webp", label: "Two-Hand Mace" },
  { pattern: /\b(?:one[\s-]?hand(?:ed)?|1h)\s+(?:maces?|hammers?)\b|\bmaces?\b|\bhammers?\b/i, path: "icons/poe2/weapons/one-hand-mace.webp", label: "One-Hand Mace" },

  // Per-mechanic tablets BEFORE generic tablet rule
  { pattern: /\bexpedition\b.*\btablets?\b|\btablets?\b.*\bexpedition\b/i, path: "icons/poe2/tablets/precursortabletexpedition.webp", label: "Expedition Tablet" },
  { pattern: /\babyss\b.*\btablets?\b|\btablets?\b.*\babyss\b/i, path: "icons/poe2/tablets/precursortabletabyssunique1.webp", label: "Abyss Tablet" },
  { pattern: /\bbreach\b.*\btablets?\b|\btablets?\b.*\bbreach\b/i, path: "icons/poe2/tablets/precursortabletbreach.webp", label: "Breach Tablet" },
  { pattern: /\bdelirium\b.*\btablets?\b|\btablets?\b.*\bdelirium\b/i, path: "icons/poe2/tablets/precursortabletdelirium.webp", label: "Delirium Tablet" },
  { pattern: /\britual\b.*\btablets?\b|\btablets?\b.*\britual\b/i, path: "icons/poe2/tablets/precursortabletritual.webp", label: "Ritual Tablet" },
  { pattern: /\b(?:boss|overseer)\b.*\btablets?\b|\btablets?\b.*\b(?:boss|overseer)\b/i, path: "icons/poe2/tablets/precursortabletboss.webp", label: "Boss Tablet" },
  { pattern: /\birradiated\b.*\btablets?\b|\btablets?\b|\bprecursor\b/i, path: "icons/poe2/tablets/precursortabletgeneric.webp", label: "Tablet" },

  // Endgame & miscellaneous
  { pattern: /\bfragments?\b/i, path: "icons/poe2/misc/fragments.webp", label: "Fragment" },
  { pattern: /\bwaystones?\b|\bmaps?\b/i, path: "icons/poe2/misc/waystones.webp", label: "Waystone" },
  { pattern: /\brunes?\b|\bsoul core\b/i, path: "icons/poe2/currencies/runes.webp", label: "Rune" },
  { pattern: /\bessences?\b/i, path: "icons/poe2/mechanics/essence.webp", label: "Essence" },
  { pattern: /\bgems?\b/i, path: "icons/poe2/misc/gems.webp", label: "Gem" },
  { pattern: /\bcurrency\b|\borbs?\b|\bdivine\b|\bexalted\b|\bchaos\b/i, path: "icons/poe2/currencies/exalted-orb.webp", label: "Currency" },

  // Jewels & gemstone jewel words AFTER equipment slots
  { pattern: /\bjewels?\b|\bruby\b|\bsapphire\b|\bemerald\b|\bdiamond\b/i, path: "icons/poe2/misc/jewel.webp", label: "Jewel" }
];

export function matchCategoryIconByText(text: string): MatchedItemIcon | null {
  const clean = text.trim();
  if (!clean) return null;
  for (const rule of CATEGORY_KEYWORD_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        src: resolveExtensionAssetUrl(rule.path),
        isUnique: false,
        label: rule.label
      };
    }
  }
  return null;
}

export function matchUniqueIconSync(
  title: string,
  uniques: Map<string, string> | null
): MatchedItemIcon | null {
  if (!uniques || uniques.size === 0) return null;
  const lower = title.trim().toLowerCase();
  if (!lower) return null;

  const exact = uniques.get(lower);
  if (exact) {
    const src = resolveExtensionAssetUrl(exact);
    return src ? { src, isUnique: true, label: title.trim() } : null;
  }

  // Check if title contains a known unique name (prefer longest match)
  let bestName = "";
  let bestUrl = "";
  for (const [name, url] of uniques.entries()) {
    if (name.length < 4) continue;
    if (lower.includes(name) && name.length > bestName.length) {
      bestName = name;
      bestUrl = url;
    }
  }
  if (bestUrl) {
    const src = resolveExtensionAssetUrl(bestUrl);
    return src ? { src, isUnique: true, label: bestName } : null;
  }
  return null;
}

export function matchItemIconSync(
  title: string,
  uniques: Map<string, string> | null
): MatchedItemIcon | null {
  const uniqueMatch = matchUniqueIconSync(title, uniques);
  if (uniqueMatch) return uniqueMatch;
  return matchCategoryIconByText(title);
}

/**
 * Decode a compressed PoE 2 trade query slug (`H4sI...` = base64url gzip JSON)
 * into item name, base type, and mapped category hint.
 */
export async function decodeCompressedQueryHint(slug: string): Promise<DecodedQueryHint | null> {
  if (!slug || !slug.startsWith("H4sI")) return null;
  if (slugHintCache.has(slug)) return slugHintCache.get(slug) ?? null;
  if (typeof DecompressionStream === "undefined") return null;

  try {
    const normalized = slug.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);

    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    const jsonText = await new Response(stream).text();
    const parsed = JSON.parse(jsonText) as
      | {
          query?: {
            name?: unknown;
            type?: unknown;
            filters?: {
              type_filters?: {
                filters?: {
                  category?: { option?: unknown };
                };
              };
            };
          };
          name?: unknown;
          type?: unknown;
          filters?: {
            type_filters?: {
              filters?: {
                category?: { option?: unknown };
              };
            };
          };
        }
      | null;

    if (!parsed || typeof parsed !== "object") {
      slugHintCache.set(slug, null);
      return null;
    }

    const q = parsed.query && typeof parsed.query === "object" ? parsed.query : parsed;
    const name = typeof q.name === "string" ? q.name.trim() : "";
    const type = typeof q.type === "string" ? q.type.trim() : "";
    const rawCat =
      typeof q.filters?.type_filters?.filters?.category?.option === "string"
        ? q.filters.type_filters.filters.category.option.trim().toLowerCase()
        : "";
    const category = rawCat
      ? CATEGORY_OPTION_LABELS[rawCat] ?? rawCat.replace(/\./g, " ")
      : "";

    const hint: DecodedQueryHint | null =
      name || type || category ? { name, type, category } : null;
    slugHintCache.set(slug, hint);
    return hint;
  } catch {
    slugHintCache.set(slug, null);
    return null;
  }
}

export async function matchBookmarkIconWithSlug(
  title: string,
  slug: string,
  uniquesOverride?: Map<string, string> | null
): Promise<MatchedItemIcon | null> {
  const uniques = uniquesOverride ?? (await loadUniquesCatalog());

  // 1) Exact unique name from title first
  const titleUnique = matchUniqueIconSync(title, uniques);
  if (titleUnique) return titleUnique;

  // 2) Compressed H4sI query slug hints (name -> type -> category)
  if (slug && slug.startsWith("H4sI")) {
    const hint = await decodeCompressedQueryHint(slug);
    if (hint) {
      if (hint.name) {
        const slugUnique = matchUniqueIconSync(hint.name, uniques);
        if (slugUnique) return slugUnique;
      }
      if (hint.type) {
        const typeMatch = matchCategoryIconByText(hint.type);
        if (typeMatch) return typeMatch;
      }
      if (hint.category) {
        const catMatch = matchCategoryIconByText(hint.category);
        if (catMatch) return catMatch;
      }
    }
  }

  // 3) Fallback to title category keywords
  return matchCategoryIconByText(title);
}

export async function matchItemIcon(title: string): Promise<MatchedItemIcon | null> {
  const uniques = await loadUniquesCatalog();
  return matchItemIconSync(title, uniques);
}
