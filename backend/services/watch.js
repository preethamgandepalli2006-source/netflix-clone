// "Watch Now" decision for a title. Order of preference (as specified):
//   1. a verified, licensed full-length source we may stream  -> internal player
//   2. an official streaming provider in the region            -> provider chooser, then the official page
//   3. a verified public-domain / openly licensed source       -> internal player (licence shown)
//   4. otherwise                                               -> "Currently unavailable for streaming"
// Trailers are never a "watch" option; they are returned separately and labelled as trailers.
const sources = require('./sources');
const availability = require('./availability');

function decide(type, id, raw) {
  const s = sources.summary(type, id);
  const av = availability.get(type, id);
  const base = { providers: av.offers, trailerKey: raw?.trailer_key || null, alsoInternal: !!(s.licensed || s.open) };
  if (s.licensed) return { ...base, mode: 'internal', via: 'licensed', license: s.licensedInfo, label: 'Watch Now' };
  if (av.offers.length) return { ...base, mode: 'providers', label: 'Watch Now' };
  if (s.open) return { ...base, mode: 'internal', via: s.openInfo?.type || 'open_license', license: s.openInfo, label: 'Watch Now' };
  return { ...base, mode: 'unavailable', label: 'Currently unavailable for streaming', message: 'Currently unavailable for streaming' };
}

module.exports = { decide };
