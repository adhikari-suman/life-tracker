#!/usr/bin/env node
//
// Seed three demo Books with three years of plausible history, so nobody has to click through
// onboarding and a hundred transactions to see what the product looks like with data in it.
//
//   node scripts/seed.mjs
//
// Environment:
//   API_BASE       default http://localhost:8080/v1
//   SEED_PASSWORD  default "DemoPassw0rd!2026" (the spec's minimum is 12 characters)
//   SEED_YEARS     default 3
//   SEED_SUFFIX    appended to every email, e.g. SEED_SUFFIX=2 makes ana+2@example.com
//
// WHY THIS DRIVES THE HTTP API RATHER THAN INSERTING ROWS
//
// A Liquibase changeset full of INSERTs would be faster and completely wrong. The ledger's
// invariants — debits equal credits, a posting's currency matches its account, a label may only
// land on a boundary leg — live in the domain and the application layer, not in database
// constraints. Seed data written underneath them can be unbalanced, mislabelled, or in the wrong
// currency, and nothing would say so until a report disagreed with itself. Going over the wire
// means every row here was accepted by the same code path a user's transaction goes through, so
// the demo data is legal by construction. It also keeps demo users out of production migrations
// and avoids reimplementing password hashing in SQL.
//
// The data is DETERMINISTIC: a fixed PRNG seed per persona, so the same command produces the
// same history every time and a screenshot taken today still matches next month.

const API_BASE = process.env.API_BASE ?? 'http://localhost:8080/v1'
const PASSWORD = process.env.SEED_PASSWORD ?? 'DemoPassw0rd!2026'
const YEARS = Number(process.env.SEED_YEARS ?? 3)
const SUFFIX = process.env.SEED_SUFFIX ?? ''

// ---------------------------------------------------------------------------------------------
// Money. Integer minor units everywhere; a decimal STRING only at the wire, never a JS number.
// This is the money rule from CLAUDE.md, and the reason it exists: a JSON number is an IEEE 754
// double and is corrupted before any client reads it.
// ---------------------------------------------------------------------------------------------

// Sign-safe: posting amounts are always non-negative, but a BALANCE may be negative and this is
// also used to format one in an error. Naive `minor % 100` on a negative yields "-1964.-93".
const money = (minor, currency) => {
  const abs = Math.abs(minor)
  return {
    amount: `${minor < 0 ? '-' : ''}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`,
    currency,
  }
}

// Fixed cross-currency rates as integer ratios, so a converted leg is integer arithmetic and
// never a float. Both legs of a cross-currency transaction are real amounts (ADR-0002) — the
// rate is derived by the server from the two figures, never used to compute one.
const RATES = {
  'USD:EUR': [92, 100], 'EUR:USD': [109, 100],
  'USD:GBP': [79, 100], 'GBP:USD': [127, 100],
  'EUR:GBP': [86, 100], 'GBP:EUR': [116, 100],
}
const convert = (minor, from, to) => {
  if (from === to) return minor
  const ratio = RATES[`${from}:${to}`]
  if (ratio === undefined) throw new Error(`No seed rate for ${from}->${to}`)
  return Math.round((minor * ratio[0]) / ratio[1])
}

// ---------------------------------------------------------------------------------------------
// Deterministic PRNG (mulberry32). Math.random would make every run a different Book.
// ---------------------------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (rnd, xs) => xs[Math.floor(rnd() * xs.length)]
const between = (rnd, lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1))

// ---------------------------------------------------------------------------------------------
// Dates. Built and formatted in UTC throughout. A transaction's date and time are a WALL CLOCK
// reading (ADR-0018), not an instant — so we format the parts by hand rather than going anywhere
// near toISOString on a local-zone Date, which is exactly how a late-evening purchase drifts into
// the next day.
// ---------------------------------------------------------------------------------------------

const DAY = 86400000
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10)
const hhmm = (rnd, lo = 7, hi = 22) =>
  `${String(between(rnd, lo, hi)).padStart(2, '0')}:${String(between(rnd, 0, 59)).padStart(2, '0')}`
const dayOfMonth = (ms) => new Date(ms).getUTCDate()

// ---------------------------------------------------------------------------------------------
// The blueprint. Applied identically to all three personas so each Book carries the same shape
// and roughly the same volume — only the names, the home currency and the amounts differ.
//
// Accounts stay COARSE on purpose. The glossary is explicit that accounts exist to make
// transactions balance, not to categorize spending — that is labels' job. Hence three expense
// accounts and twenty-five labels rather than the reverse.
// ---------------------------------------------------------------------------------------------

const ACCOUNTS = [
  { key: 'current', name: 'Current account', kind: 'ASSET', ccy: 'home' },
  { key: 'savings', name: 'Savings', kind: 'ASSET', ccy: 'home' },
  { key: 'cash', name: 'Cash', kind: 'ASSET', ccy: 'home' },
  { key: 'travel', name: 'Travel account', kind: 'ASSET', ccy: 'foreign' },
  { key: 'lending', name: 'Owed by Sam', kind: 'ASSET', ccy: 'home' },
  { key: 'card', name: 'Credit card', kind: 'LIABILITY', ccy: 'home' },
  { key: 'loan', name: 'Car loan', kind: 'LIABILITY', ccy: 'home' },
  { key: 'salary', name: 'Salary', kind: 'INCOME', ccy: 'home' },
  { key: 'freelance', name: 'Freelance', kind: 'INCOME', ccy: 'home' },
  { key: 'interest', name: 'Interest', kind: 'INCOME', ccy: 'home' },
  { key: 'everyday', name: 'Everyday spending', kind: 'EXPENSE', ccy: 'home' },
  { key: 'housing', name: 'Housing', kind: 'EXPENSE', ccy: 'home' },
  { key: 'health', name: 'Health', kind: 'EXPENSE', ccy: 'home' },
  { key: 'capital', name: 'Opening balances', kind: 'EQUITY', ccy: 'home' },
]

// At most three levels deep, no cycles — the tree the spec allows and no deeper.
const LABEL_TREE = {
  food: { groceries: {}, 'eating out': { 'fast food': {}, restaurants: {} } },
  transport: { fuel: {}, 'public transport': {}, taxi: {} },
  home: { rent: {}, utilities: { electricity: {}, internet: {} } },
  health: { pharmacy: {}, dentist: {} },
  leisure: { subscriptions: {}, travel: {}, hobbies: {} },
  earnings: { salary: {}, freelance: {}, interest: {} },
}

// Discretionary spending. Every one of these has exactly ONE boundary leg (the expense account),
// which is what makes it legal to carry a label at all (ADR-0014).
const SPENDS = [
  { label: 'groceries', to: 'everyday', from: ['current', 'card'], lo: 1800, hi: 13500, weight: 5 },
  { label: 'fast food', to: 'everyday', from: ['card', 'cash'], lo: 550, hi: 2400, weight: 3 },
  { label: 'restaurants', to: 'everyday', from: ['card', 'current'], lo: 2200, hi: 9800, weight: 2 },
  { label: 'fuel', to: 'everyday', from: ['card', 'current'], lo: 3000, hi: 8500, weight: 2 },
  { label: 'public transport', to: 'everyday', from: ['cash', 'current'], lo: 250, hi: 1400, weight: 2 },
  { label: 'taxi', to: 'everyday', from: ['card', 'cash'], lo: 900, hi: 4200, weight: 1 },
  { label: 'subscriptions', to: 'leisure_x', from: ['card'], lo: 499, hi: 1999, weight: 2 },
  { label: 'hobbies', to: 'everyday', from: ['current', 'card'], lo: 1200, hi: 7500, weight: 1 },
  { label: 'pharmacy', to: 'health', from: ['cash', 'card'], lo: 600, hi: 4500, weight: 1 },
  { label: 'dentist', to: 'health', from: ['current'], lo: 4000, hi: 22000, weight: 1 },
  { label: 'electricity', to: 'housing', from: ['current'], lo: 4500, hi: 14000, weight: 1 },
  { label: 'internet', to: 'housing', from: ['current'], lo: 2500, hi: 5500, weight: 1 },
]
// `leisure_x` is not an account — subscriptions are everyday spending. Kept as a distinct key
// only so the weighting table reads naturally; resolved here.
const spendAccount = (key) => (key === 'leisure_x' ? 'everyday' : key)

const WEIGHTED_SPENDS = SPENDS.flatMap((s) => Array(s.weight).fill(s))

// Pay is set so the monthly surplus is modest. Too generous a salary and three years of history
// ends with a five-figure current account that nobody believes.
const PERSONAS = [
  { key: 'ana', email: 'ana@example.com', home: 'USD', foreign: 'EUR', seed: 20260726, pay: 340000 },
  { key: 'ben', email: 'ben@example.com', home: 'EUR', foreign: 'USD', seed: 19981217, pay: 312000 },
  { key: 'cleo', email: 'cleo@example.com', home: 'GBP', foreign: 'USD', seed: 20240401, pay: 328000 },
]

// Which side each kind's balance grows on (ADR-0001), so the generator can keep a running balance
// and derive amounts from it. Paying a card down by a random figure is how you end up with a
// liability paid past zero; paying it down by what is actually owed is how you do not.
const DEBIT_NORMAL = new Set(['ASSET', 'EXPENSE'])
const KIND_OF = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a.kind]))

// ---------------------------------------------------------------------------------------------
// HTTP. One session per persona, with a transparent refresh — three years of history is a few
// thousand calls and the access token is good for only fifteen minutes.
// ---------------------------------------------------------------------------------------------

class Session {
  constructor(label) {
    this.label = label
    this.access = null
    this.refreshToken = null
  }

  async call(method, path, body, { retry = true } = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(this.access ? { authorization: `Bearer ${this.access}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

    if (res.status === 401 && retry && this.refreshToken) {
      await this.refresh()
      return this.call(method, path, body, { retry: false })
    }
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`${this.label}: ${method} ${path} -> ${res.status}\n${text}`)
    }
    return res.status === 204 ? null : res.json()
  }

  adopt(tokens) {
    this.access = tokens.accessToken
    this.refreshToken = tokens.refreshToken
  }

  async refresh() {
    const was = this.refreshToken
    this.access = null
    this.refreshToken = null
    this.adopt(await this.call('POST', '/auth/refresh', { refreshToken: was }, { retry: false }))
  }
}

// ---------------------------------------------------------------------------------------------
// Seeding one Book.
// ---------------------------------------------------------------------------------------------

async function seedPersona(persona) {
  const email = SUFFIX ? persona.email.replace('@', `+${SUFFIX}@`) : persona.email
  const s = new Session(persona.key)
  const rnd = mulberry32(persona.seed)
  const ccy = { home: persona.home, foreign: persona.foreign }

  // Register. A 409 means this Book already exists — log in and stop rather than doubling its
  // history, which there is no delete endpoint to undo.
  let fresh = true
  try {
    s.adopt(await s.call('POST', '/auth/register', { email, password: PASSWORD }))
  } catch (err) {
    if (!String(err.message).includes('-> 409')) throw err
    fresh = false
    s.adopt(await s.call('POST', '/auth/login', { email, password: PASSWORD, deviceLabel: 'seed script' }))
  }
  if (!fresh) {
    const existing = await s.call('GET', '/accounts')
    if (existing.length > 0) {
      return { email, skipped: true, accounts: existing.length }
    }
  }

  // Accounts.
  const acct = {}
  for (const plan of ACCOUNTS) {
    acct[plan.key] = await s.call('POST', '/accounts', {
      name: plan.name,
      kind: plan.kind,
      currency: ccy[plan.ccy],
    })
  }

  // Labels, parents before children so parentId always resolves.
  const label = {}
  const parentOf = {}
  const createLevel = async (nodes, parentId, parentName) => {
    for (const [name, children] of Object.entries(nodes)) {
      const created = await s.call('POST', '/labels', {
        name,
        ...(parentId === undefined ? {} : { parentId }),
      })
      label[name] = created
      if (parentName !== undefined) parentOf[name] = parentName
      await createLevel(children, created.id, name)
    }
  }
  await createLevel(LABEL_TREE, undefined, undefined)

  // The transaction queue, plus a running balance per account in minor units, kept in each
  // account's normal direction. Every derived amount below reads this rather than guessing, which
  // is what stops cash going negative and a credit card being paid past zero.
  const queue = []
  const bal = Object.fromEntries(ACCOUNTS.map((a) => [a.key, 0]))

  const push = (date, time, fromKey, toKey, minor, labelId) => {
    const from = acct[fromKey]
    const to = acct[toKey]
    const toMinor = convert(minor, from.currency, to.currency)

    // `from` is the credited leg, `to` the debited one (ADR-0012).
    bal[fromKey] += DEBIT_NORMAL.has(KIND_OF[fromKey]) ? -minor : minor
    bal[toKey] += DEBIT_NORMAL.has(KIND_OF[toKey]) ? toMinor : -toMinor

    queue.push({
      date,
      time,
      from: from.id,
      to: to.id,
      amount: money(minor, from.currency),
      ...(from.currency === to.currency ? {} : { toAmount: money(toMinor, to.currency) }),
      ...(labelId === undefined ? {} : { labelId }),
    })
  }

  const end = Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  )
  // Aligned to a Monday. A generated "week" has to BE a calendar week, or the 5–10 guarantee is
  // meaningless: arbitrary 7-day buckets straddle two ISO weeks and smear their counts across
  // both, which reads as 2 transactions one week and 16 the next in any weekly report.
  const startRaw = end - Math.round(YEARS * 365.25) * DAY
  const start = startRaw - ((new Date(startRaw).getUTCDay() + 6) % 7) * DAY

  // Opening balances, on day one. Money you walked in with, against Equity — neither earned nor
  // owed, and never labelled (an Equity leg is not a boundary leg).
  const open = isoDate(start)
  push(open, '09:00', 'capital', 'current', 320000 + between(rnd, 0, 90000))
  push(open, '09:01', 'capital', 'savings', 800000 + between(rnd, 0, 250000))
  push(open, '09:02', 'capital', 'cash', 15000 + between(rnd, 0, 20000))
  push(open, '09:03', 'capital', 'travel', 60000 + between(rnd, 0, 40000))
  // A debt you walked in with is the mirror: credit the liability, debit Equity. `from` is the
  // credited leg, so the liability goes on `from` and Equity on `to`.
  push(open, '09:04', 'card', 'capital', 45000 + between(rnd, 0, 40000))
  push(open, '09:05', 'loan', 'capital', 1200000 + between(rnd, 0, 400000))

  // How much to leave in the current account before sweeping the rest into savings. Without a
  // sweep, three years of surplus simply accumulates and the demo ends on an unbelievable number.
  const FLOAT = Math.round(persona.pay * 1.5)
  const rentFor = () => Math.round(persona.pay * 0.3) + between(rnd, -5000, 5000)

  // Discretionary spending. The source falls back to the card when the chosen account cannot
  // cover it — which is what a person does, and what keeps cash from going negative.
  const emitSpend = (day) => {
    const spend = pick(rnd, WEIGHTED_SPENDS)
    const amount = between(rnd, spend.lo, spend.hi)
    let fromKey = pick(rnd, spend.from)
    if (fromKey !== 'card' && bal[fromKey] < amount) fromKey = 'card'

    // Sometimes tag the parent instead of the leaf. The glossary is explicit that any node may be
    // used directly — "tag a posting `food` when you don't know or don't care which kind" — and
    // without this every intermediate label stays empty and the report roll-up is never exercised
    // by the demo data.
    const chosen = rnd() < 0.15 && parentOf[spend.label] ? parentOf[spend.label] : spend.label
    push(isoDate(day), hhmm(rnd), fromKey, spendAccount(spend.to), amount, label[chosen].id)
  }

  // Each calendar event resolves its amount against the balances AT THAT MOMENT, which is why the
  // intents below are sorted by day before any of them fire. An event that turns out to have
  // nothing to do — a card with nothing owed, a sweep with no surplus — becomes an ordinary spend
  // instead, so the week still lands inside the 5–10 band.
  const emit = (it) => {
    const date = isoDate(it.day)
    switch (it.type) {
      case 'salary':
        push(date, '08:05', 'salary', 'current', persona.pay + between(rnd, -8000, 12000), label.salary.id)
        return
      case 'rent':
        push(date, '10:00', 'current', 'housing', rentFor(), label.rent.id)
        return
      case 'cardPayment': {
        // Asset -> Liability touches no boundary account, so it is not spending and carries NO
        // label — the spending was recognised when the card was swiped, not when the bill is paid.
        const owed = bal.card
        const affordable = bal.current - 20000
        const pay = Math.min(owed, affordable)
        if (pay <= 0) return emitSpend(it.day)
        push(date, '10:05', 'current', 'card', pay)
        return
      }
      case 'loanPayment': {
        const pay = Math.min(bal.loan, Math.max(0, bal.current - FLOAT), between(rnd, 30000, 70000))
        if (pay <= 0) return emitSpend(it.day)
        push(date, '11:15', 'current', 'loan', pay)
        return
      }
      case 'withdraw': {
        // Top up to a wallet-sized float rather than withdrawing a fixed sum every month —
        // otherwise cash only ever grows, and the Book ends up claiming you carry thousands in
        // notes. Skip the withdrawal entirely when the wallet is still full.
        const wallet = between(rnd, 18000, 32000)
        if (bal.cash >= wallet) return emitSpend(it.day)
        const take = Math.min(wallet - bal.cash, Math.max(0, bal.current - 20000))
        if (take <= 0) return emitSpend(it.day)
        push(date, '12:20', 'current', 'cash', take)
        return
      }
      case 'sweep': {
        const excess = bal.current - FLOAT
        if (excess <= 10000) return emitSpend(it.day)
        push(date, '19:30', 'current', 'savings', Math.round(excess / 2))
        return
      }
      case 'interest':
        push(date, '23:10', 'interest', 'savings', between(rnd, 300, 4200), label.interest.id)
        return
      case 'freelance':
        push(date, hhmm(rnd, 9, 18), 'freelance', 'current', between(rnd, 25000, 180000), label.freelance.id)
        return
      case 'lend': {
        const amount = between(rnd, 2000, 15000)
        if (bal.current < amount + FLOAT) return emitSpend(it.day)
        push(date, hhmm(rnd, 12, 21), 'current', 'lending', amount)
        return
      }
      case 'repaid': {
        if (bal.lending <= 0) return emitSpend(it.day)
        push(date, hhmm(rnd, 12, 21), 'lending', 'current', Math.min(bal.lending, between(rnd, 2000, 12000)))
        return
      }
      case 'fx': {
        const amount = between(rnd, 10000, 70000)
        if (bal.current < amount + FLOAT) return emitSpend(it.day)
        push(date, hhmm(rnd, 9, 17), 'current', 'travel', amount)
        return
      }
      case 'travelSpend': {
        // Foreign account into a home-currency expense: cross-currency AND labelled, which is
        // legal — the expense leg is the single boundary leg.
        const amount = between(rnd, 2000, 18000)
        if (bal.travel < amount) return emitSpend(it.day)
        push(date, hhmm(rnd), 'travel', 'everyday', amount, label.travel.id)
        return
      }
      default:
        emitSpend(it.day)
    }
  }

  // Three years, week by week, from the Monday AFTER the opening balances — those six are week
  // one's entire content, which sits inside the 5–10 band on its own.
  let weeks = 1
  for (let ms = start + 7 * DAY; ms < end; ms += 7 * DAY) {
    weeks += 1
    const intents = []
    // The final week is partial (today is rarely a Sunday). Confine its random days to the days
    // that actually exist, so the week still fills its quota instead of silently dropping them.
    const lastDay = Math.min(6, Math.floor((end - DAY - ms) / DAY))

    for (let d = 0; d < 7; d += 1) {
      const day = ms + d * DAY
      if (day >= end) break
      const dom = dayOfMonth(day)

      if (dom === 25) intents.push({ day, type: 'salary' })
      if (dom === 1) intents.push({ day, type: 'rent' }, { day, type: 'cardPayment' })
      if (dom === 5) intents.push({ day, type: 'withdraw' })
      if (dom === 15) intents.push({ day, type: 'sweep' })
      if (dom === 8 && [0, 3, 6, 9].includes(new Date(day).getUTCMonth())) {
        intents.push({ day, type: 'loanPayment' })
      }
      if (dom === 28 && rnd() < 0.4) intents.push({ day, type: 'interest' })
      if (rnd() < 0.02) intents.push({ day, type: 'freelance' })
      if (rnd() < 0.012) intents.push({ day, type: 'lend' })
      if (rnd() < 0.01) intents.push({ day, type: 'repaid' })
      if (rnd() < 0.015) intents.push({ day, type: 'fx' })
      if (rnd() < 0.02) intents.push({ day, type: 'travelSpend' })
    }

    // 5–10 transactions a week, INCLUDING whatever the calendar already put there.
    const target = between(rnd, 5, 10)
    while (intents.length < target) {
      intents.push({ day: ms + between(rnd, 0, lastDay) * DAY, type: 'spend' })
    }

    // Date order matters: every amount above is derived from the balance at the time, so firing
    // these out of order would read balances that do not yet exist.
    intents.sort((a, b) => a.day - b.day)
    for (const it of intents) {
      if (it.day >= end) continue
      emit(it)
    }
  }
  // Refuse to seed impossible history. The API would accept all of this happily — an unspendable
  // cash balance and an overpaid credit card are both perfectly balanced double entries — so
  // nothing but this check stands between a generator bug and a demo Book that discredits the
  // product it is demonstrating.
  for (const key of ['cash', 'current', 'savings', 'travel', 'lending', 'card', 'loan']) {
    if (bal[key] < 0) {
      throw new Error(
        `${persona.key}: generated an impossible balance — ${acct[key].name} ends at ` +
          `${money(bal[key], acct[key].currency).amount}. Nothing was seeded for this Book.`,
      )
    }
  }

  for (const txn of queue) await s.call('POST', '/transactions', txn)

  const accounts = await s.call('GET', '/accounts')
  return {
    email,
    skipped: false,
    weeks,
    accounts: accounts.length,
    labels: Object.keys(label).length,
    transactions: queue.length,
    balances: accounts
      .filter((a) => ['ASSET', 'LIABILITY'].includes(a.kind))
      .map((a) => `${a.name} ${a.balance.amount} ${a.balance.currency}`),
  }
}

// ---------------------------------------------------------------------------------------------

async function main() {
  process.stdout.write(`Seeding ${PERSONAS.length} Books with ${YEARS} years of history at ${API_BASE}\n`)

  // One health probe with a clear message, because "fetch failed" three times over is not a
  // useful thing to hand someone who simply has not started the stack.
  try {
    await fetch(`${API_BASE}/accounts`)
  } catch {
    process.stderr.write(
      `\nCannot reach ${API_BASE}.\n` +
        `Start the stack first:  docker compose up -d --build --scale app=1\n`,
    )
    process.exit(1)
  }

  const results = await Promise.all(PERSONAS.map(seedPersona))

  process.stdout.write('\n')
  for (const r of results) {
    if (r.skipped) {
      process.stdout.write(`  ${r.email.padEnd(24)} already has ${r.accounts} accounts — skipped\n`)
      continue
    }
    process.stdout.write(
      `  ${r.email.padEnd(24)} ${String(r.transactions).padStart(5)} transactions · ` +
        `${r.accounts} accounts · ${r.labels} labels · ${r.weeks} weeks\n`,
    )
    for (const b of r.balances) process.stdout.write(`      ${b}\n`)
  }
  process.stdout.write(`\nPassword for every demo user: ${PASSWORD}\n`)
}

await main()
