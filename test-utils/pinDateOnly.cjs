// Fija SOLO la fecha (Date y Date.now); los temporizadores siguen reales.
function pinDate(iso) {
  const FIXED = Date.parse(iso)
  const RealDate = Date
  class PinnedDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(FIXED); else super(...args) }
    static now() { return FIXED }
  }
  global.Date = PinnedDate
  return () => { global.Date = RealDate }
}
module.exports = { pinDate }
