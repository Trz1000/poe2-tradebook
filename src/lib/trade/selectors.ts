export const SELECTORS = {
  resultsContainer: ".resultset, .results",
  resultRow: ".results .row[data-id], .resultset .row[data-id]",
  rowLeft: ".left",
  rowMiddle: ".middle",
  rowRight: ".right",
  nativeCopy: "button.copy",
  nativeSearchBy: "button.searchBy",
  itemPopup: ".item-popup, .itemPopupContainer",
  itemHeaderLine: ".item-popup__header-line, .itemHeader .itemName, .itemHeader .itemName .lc",
  itemProperty: ".item-property, .property",
  itemRequirements: ".item-popup__property--requirements, .requirements",
  itemSockets: ".sockets .socket",
  itemMod: ".item-mod, .explicitMod, .implicitMod, .enchantMod, .runeMod, .fracturedMod, .craftedMod, .desecratedMod",
  itemSkillList: ".item-popup__skill-list, .item-popup__property--skill, .grantedSkills",
  priceContainer: ".price, .item-popup__price",
  multiselectInput: ".multiselect input.multiselect__input",
  liveSearchStatusBtn: ".livesearch-btn, .search-bar button.livesearch, .search-bar a.livesearch, button[data-livesearch], a[data-livesearch]"
} as const;
