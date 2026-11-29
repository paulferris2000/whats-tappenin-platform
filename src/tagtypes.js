// Tag (product) types used across the admin and customer portals.
// Only what we can source right now: stick-on tags (tables, walls, counters) and cards.
const TAG_TYPES = ['Table tag', 'Wall tag', 'Counter tag', 'Card', 'Hotel room tag', 'Sticker', 'Business card', 'Custom'];
// Old names, renamed on start-up (see db.js).
const RENAMED = { 'Review stand': 'Table tag', 'Counter stand': 'Counter tag', 'Welcome plaque': 'Wall tag', 'Receipt card': 'Card' };
const LOW_STOCK = 5;

// Status of a tag, given its owner's access result.
function tagStatus(t, ownerAccessOk) {
  if (!t.user_id) return 'stock';
  if (!t.enabled) return 'off';
  if (!ownerAccessOk) return 'frozen';
  const hasDest = t.mode === 'page' ? !!t.page_id : !!t.target_url;
  return hasDest ? 'live' : 'setup';
}
const STATUS = {
  live: { label: 'Live', cls: 'b-ok', desc: 'Assigned, switched on and working' },
  setup: { label: 'Needs setup', cls: 'b-warn', desc: "Assigned but not pointed anywhere yet" },
  stock: { label: 'In stock', cls: 'b-mute', desc: 'Not assigned to a customer' },
  frozen: { label: 'Frozen', cls: 'b-bad', desc: "Owner unpaid or frozen, so the tag shows 'unavailable'" },
  off: { label: 'Switched off', cls: 'b-mute', desc: 'Turned off by you or the customer' },
};
module.exports = { RENAMED, TAG_TYPES, LOW_STOCK, tagStatus, STATUS };
