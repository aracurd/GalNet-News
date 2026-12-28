// The Profit page of My Empire: what the player's own trade earned, by quarter, station and ware.
import {clock, span} from './feed.mjs'
import {money, rate} from './station.mjs'

const SALES = '#3d9bd6', PURCHASES = '#c98500'
const SHOWN = 6
const counted = (n, one) => n.toLocaleString('en-US') + ' ' + one + (n === 1 ? '' : 's')

/** The largest wares, and one entry for all others. */
export function top(entries, limit = SHOWN) {
  if (entries.length <= limit) return entries
  const rest = entries.slice(limit - 1)
  return [...entries.slice(0, limit - 1), ['Other', rest.reduce((n, [, credits]) => n + credits, 0)]]
}

export function profitPage({el, button, section, rows, gauge, facts}, profit, hours) {
  if (!profit?.covered) return {title: 'No trade recorded yet', rows: [],
    lines: ['GalNet News records your sales and purchases while you play. It needs the current game scripts, so restart X4 after an update.']}
  const minutes = Math.floor(profit.covered / 60), whole = minutes >= hours * 60, {columns, begin, step} = profit
  const peak = Math.max(1, ...columns.flat()), readout = el('output', '', 'Top of the chart: ' + money(peak) + ' Cr. Select a column for its values.')
  const chart = el('div', 'earned', ...columns.map(([sales, purchases], i) => {
    const words = clock(begin + i * step) + ' to ' + clock(begin + (i + 1) * step) + ': sales ' + money(sales) + ' Cr, purchases ' + money(purchases) + ' Cr'
    const show = () => { readout.textContent = words }
    const node = button('', show, ...[[sales, SALES], [purchases, PURCHASES]].map(([n, tint]) => {
      const bar = el('i')
      bar.style.height = 100 * n / peak + '%'
      bar.style.background = tint
      return bar
    }))
    node.onpointerenter = node.onfocus = show
    node.dataset.key = 'earned/' + i
    node.setAttribute('aria-label', words)
    return node
  }))
  const swatch = (tint, text) => {
    const mark = el('i')
    mark.style.background = tint
    return el('span', '', mark, text)
  }
  const sites = Object.entries(profit.sites).map(([code, site]) => [code ? profit.names[code] ?? code : 'Ships without a station', site.rate ?? site.profit]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
  const list = (entries, tint) => {
    const most = Math.max(1, ...entries.map(([, n]) => Math.abs(n)))
    return entries.length ? rows(entries.map(([name, n]) => gauge(name, Math.abs(n) / most, money(n), n < 0 ? PURCHASES : tint))) : el('p', 'muted', 'None')
  }
  return {title: profit.rate == null ? 'Measuring your profit' : rate(profit.rate),
    lines: [money(profit.sales) + ' Cr sold and ' + money(profit.purchases) + ' Cr bought in ' + (whole ? span(hours) : 'the last ' + counted(minutes, 'minute')) + '.',
      whole ? null : profit.rate == null ? 'The profit per hour appears after 10 minutes of recorded trade.' : 'Your trade has been recorded for ' + counted(minutes, 'minute') + '.'],
    about: ['Profit is sales minus purchases of all your stations and ships, at the prices that were paid. Deliveries between your own stations earn nothing.',
      'Wages, repairs, missions and other income are not included. Trade while GalNet News was not running is missing.'],
    rows: [],
    body: [section('Sales and purchases, every ' + counted(Math.round(step / 60 * 10) / 10, 'minute'), el('p', 'earnedKey', swatch(SALES, 'Sales'), swatch(PURCHASES, 'Purchases'), readout), chart,
        el('div', 'earnedTimes', ...columns.map((_, i) => el('span', '', clock(begin + (i + 1) * step))))),
      section('Not part of the profit', facts([['Station building', money(profit.building) + ' Cr'],
        ['Ships bought', profit.ships.count ? counted(profit.ships.count, 'ship') + ', ' + money(profit.ships.credits) + ' Cr' : 'None'],
        ['Ships lost', profit.lost.count ? counted(profit.lost.count, 'ship') + ', ' + money(profit.lost.credits) + ' Cr' : 'None']]))],
    rest: [section('Profit by station, ' + (profit.rate == null ? 'Cr' : 'Cr/h'), list(sites, SALES)), section('Best sellers, Cr', list(top(profit.sold), SALES)), section('Biggest purchases, Cr', list(top(profit.bought), PURCHASES))]}
}
