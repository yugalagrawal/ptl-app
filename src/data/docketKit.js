// Everything the mobile Create Docket needs from the console's Docket Module, in one place. Mock data
// only — no backend. Each block below is a trimmed port of a console file (named in its comment); when
// the console's rules change, mirror them here so the two flows keep matching.

// ---- Enums (console: data/dockets.js) --------------------------------------------------------
export const MODE = { SURFACE: 'surface', AIR: 'air', RAIL: 'rail', SEA: 'sea' }
export const MODE_LABEL = { surface: 'Surface', air: 'Air', rail: 'Rail', sea: 'Sea' }
export const PAYMENT_TERM = { PAID: 'paid', TO_PAY: 'to_pay', TBB: 'tbb' }
export const PAYMENT_TERM_LABEL = { paid: 'Paid', to_pay: 'To-Pay', tbb: 'TBB' }
export const RISK_COVER = { OWNERS_RISK: 'owners_risk', CARRIERS_RISK: 'carriers_risk' }
export const RISK_COVER_LABEL = { owners_risk: 'Owner', carriers_risk: 'Carrier' }
export const POD_TYPE = { EPOD: 'epod', HARDCOPY: 'hardcopy', CONSIGNOR_DC: 'consignor_dc' }
export const POD_TYPE_LABEL = { epod: 'ePOD', hardcopy: 'Hardcopy', consignor_dc: 'Consignor DC' }

export const CONTENT_TYPES = ['General Cargo', 'Cosmetics', 'Electronics', 'Pharmaceuticals', 'Perishables (Non-Frozen)', 'Textiles & Apparel', 'Documents', 'Furniture', 'Other']
export const HAZARD_CLASSES = [
  'Class 1 — Explosives', 'Class 2 — Gases', 'Class 3 — Flammable Liquids', 'Class 4 — Flammable Solids',
  'Class 5 — Oxidizing Substances', 'Class 6 — Toxic & Infectious Substances', 'Class 7 — Radioactive Material',
  'Class 8 — Corrosives', 'Class 9 — Miscellaneous Dangerous Goods',
]

// ---- Docket number (console: data/docketNumber.js + auto numbering in data/dockets.js) ------------
// 9-digit body + weighted mod-11 check digit; bodies whose remainder is 10 are never issued (Option B).
// Auto numbering runs one sequence per mode, each in its own block, so a number always tells its mode.
const doubled = (d) => (d * 2 > 9 ? d * 2 - 9 : d * 2)
function remainderOf(body) {
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const pos = 9 - i
    const d = Number(body[i])
    sum += pos % 2 === 1 ? doubled(d) : d
  }
  return sum % 11
}
const bodyStr = (n) => String(n).padStart(9, '0')
const docketOfBody = (n) => { const b = bodyStr(n); return b + String(remainderOf(b) === 10 ? 0 : remainderOf(b)) }
const AUTO_START = { surface: 100000000, air: 600000000, rail: 650000000, sea: 675000000 }
const nextBody = Object.fromEntries(Object.entries(AUTO_START).map(([m, v]) => [m, v + 4821]))
function skipUnissuable(m) { while (remainderOf(bodyStr(nextBody[m])) === 10) nextBody[m]++ }

export function peekNextDocketNumber(mode = 'surface') { skipUnissuable(mode); return docketOfBody(nextBody[mode]) }
export function allocateDocketNumber(mode = 'surface') { const n = peekNextDocketNumber(mode); nextBody[mode]++; return n }

// 1000000014 → 100 0000 014 (display only).
export function fmtDocket(n) {
  const s = String(n ?? '')
  return /^\d{10}$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3, 7)} ${s.slice(7)}` : s
}

// ---- Box master (console: data/boxMaster.js) -----------------------------------------------------
export const BOX_MASTER = [
  { id: 'box-s', name: 'S', l: 30, b: 20, h: 15 },
  { id: 'box-m', name: 'M', l: 40, b: 30, h: 25 },
  { id: 'box-l', name: 'L', l: 50, b: 40, h: 35 },
  { id: 'box-xl', name: 'XL', l: 60, b: 45, h: 45 },
  { id: 'box-xxl', name: 'XXL', l: 75, b: 55, h: 50 },
]
export function addBoxToMaster({ l, b, h }) {
  const box = { id: `box-${Date.now()}`, name: 'Custom', l: Number(l), b: Number(b), h: Number(h) }
  BOX_MASTER.push(box)
  return box
}
export const emptyPackageRow = () => ({ id: `pk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, boxId: '', label: '', l: '', b: '', h: '', qty: 1 })
export function packageVolumeCft(row) {
  const l = Number(row.l) || 0, b = Number(row.b) || 0, h = Number(row.h) || 0, qty = Number(row.qty) || 0
  return (l * b * h * qty) / 28317 // cm³ per cubic foot
}

// ---- Goods catalog + e-way exemptions (console: goodsCatalog.js, ewayExemptGoods.js) -----------------
export const EWAY_EXEMPT_GOODS = [
  { hsn: '71', label: 'Pearls, precious & semi-precious stones, precious metals, jewellery (Chapter 71)' },
  { hsn: '0508', label: 'Coral, unworked' },
  { hsn: '9601', label: 'Coral, worked' },
  { hsn: '4907', label: 'Currency notes / banknotes' },
  { hsn: '0401', label: 'Milk', note: 'Fresh, unbranded, un-concentrated milk only.' },
  { hsn: '0407', label: "Birds' eggs in shell", note: 'Fresh eggs only.' },
  { hsn: '0701', label: 'Fresh vegetables — potatoes' },
  { hsn: '0702', label: 'Fresh vegetables — tomatoes' },
  { hsn: '0703', label: 'Fresh vegetables — onions, garlic' },
  { hsn: '0704', label: 'Fresh vegetables — cabbages, cauliflower' },
  { hsn: '0709', label: 'Fresh vegetables — other' },
  { hsn: '271113', label: 'LPG for household / exempted-category supply', note: 'Only when supplied to households or non-domestic exempted customers.' },
  { hsn: '271019', label: 'Kerosene sold under PDS', note: 'Only kerosene supplied under the Public Distribution System.' },
]
export function exemptGoodsFor(hsn) {
  const code = String(hsn ?? '').replace(/\D/g, '')
  if (!code) return null
  let best = null
  for (const e of EWAY_EXEMPT_GOODS) if (code.startsWith(e.hsn) && (!best || e.hsn.length > best.hsn.length)) best = e
  return best
}
export const GOODS_CATALOG = [
  { hsn: '3304', name: 'Cosmetics & beauty products', unit: 'BOX' },
  { hsn: '3305', name: 'Hair care products', unit: 'BOX' },
  { hsn: '3307', name: 'Fragrances & toiletries', unit: 'BOX' },
  { hsn: '3401', name: 'Soaps & body wash', unit: 'BOX' },
  { hsn: '3005', name: 'Medical consumables', unit: 'CTN' },
  { hsn: '2106', name: 'Nutrition supplements & food preparations', unit: 'BOX' },
  { hsn: '0402', name: 'Dairy products (packed)', unit: 'CTN' },
  { hsn: '1905', name: 'Bakery & packaged snacks', unit: 'CTN' },
  { hsn: '9004', name: 'Eyewear & frames', unit: 'PCS' },
  { hsn: '6403', name: 'Footwear', unit: 'PCS' },
  { hsn: '6109', name: 'Apparel — knitwear', unit: 'PCS' },
  { hsn: '6204', name: 'Apparel — woven', unit: 'PCS' },
  { hsn: '4202', name: 'Bags & luggage', unit: 'PCS' },
  { hsn: '8517', name: 'Mobile phones & accessories', unit: 'PCS' },
  { hsn: '8471', name: 'Laptops & computers', unit: 'PCS' },
  { hsn: '8504', name: 'Electrical equipment', unit: 'PCS' },
  { hsn: '9503', name: 'Toys & games', unit: 'PCS' },
  ...EWAY_EXEMPT_GOODS.map((g) => ({ hsn: g.hsn, name: g.label.replace(/\s*\(.*\)\s*$/, ''), unit: 'KGS' })),
]
export const goodsByHsn = (hsn) => GOODS_CATALOG.find((g) => g.hsn === String(hsn ?? '').trim()) ?? null
export function searchGoods(q, limit = 6) {
  const t = String(q ?? '').trim().toLowerCase()
  if (!t) return GOODS_CATALOG.slice(0, limit)
  return GOODS_CATALOG.filter((g) => g.name.toLowerCase().includes(t) || g.hsn.startsWith(t)).slice(0, limit)
}

// ---- E-way bill (console: data/ewayBill.js, simulated NIC API) ------------------------------------
const SAMPLE_CONSIGNEES = [
  { name: 'Reliance Retail Ltd', gstin: '27AABCR1718J1ZL', city: 'Mumbai', state: 'Maharashtra', pincode: '400051' },
  { name: 'Apollo Pharmacies Ltd', gstin: '29AAACA1234B1Z7', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
  { name: 'Vishal Mega Mart Pvt Ltd', gstin: '07AAECV5678C1Z2', city: 'New Delhi', state: 'Delhi', pincode: '110001' },
]
const SAMPLE_GOODS = [
  { description: 'Cosmetics & personal care', hsn: '3304', unit: 'BOX' },
  { description: 'Medical consumables', hsn: '3005', unit: 'CTN' },
  { description: 'Footwear', hsn: '6403', unit: 'PCS' },
]
export const OUR_GSTIN = '07AAFCD3098K1ZB'
export const isPlausibleEwayBillNumber = (v) => /^\d{12}$/.test(String(v ?? '').trim())
export const TEST_EWAY_BILLS = [
  { no: '123456789001', label: 'Fetched · no vehicle on Part B' },
  { no: '123456789002', label: 'Fetched · other vehicle on Part B' },
  { no: '123456789003', label: 'Not assigned to LetsTransport' },
  { no: '123456789004', label: 'Expired' },
]
export function fetchEwayBill(number) {
  const clean = String(number ?? '').trim()
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (!isPlausibleEwayBillNumber(clean)) return reject(new Error('Enter a valid 12-digit e-Way Bill number.'))
      if (clean === '123456789003') {
        const err = new Error(`E-Way Bill ${clean} exists but isn't assigned to LetsTransport, so we can't read or update it.`)
        err.code = 'NOT_ASSIGNED'
        return reject(err)
      }
      if (!TEST_EWAY_BILLS.some((t) => t.no === clean)) return reject(new Error(`E-Way Bill ${clean} was not found. In this prototype only the listed test numbers resolve.`))
      if (clean === '123456789004') return reject(new Error(`E-Way Bill ${clean} was found but has expired. Ask the consignor to regenerate it.`))
      const seed = clean.split('').reduce((s, d) => s + Number(d), 0)
      const validUntil = new Date(Date.now() + (3 + (seed % 5)) * 86400000)
      const generatedOn = new Date(Date.now() - 86400000)
      resolve({
        ewayBillNo: clean,
        generatedOn: generatedOn.toISOString().slice(0, 10),
        invoiceNo: `INV/26-27/${String(1000 + (seed % 9000))}`,
        invoiceDate: generatedOn.toISOString().slice(0, 10),
        invoiceValue: 15000 + (seed % 90) * 1250,
        consignee: SAMPLE_CONSIGNEES[seed % SAMPLE_CONSIGNEES.length],
        goods: { ...SAMPLE_GOODS[seed % SAMPLE_GOODS.length], quantity: 4 + (seed % 20) },
        distanceKm: 50 + (seed % 900),
        validUntil: validUntil.toISOString().slice(0, 10),
        partB: clean === '123456789002' ? { vehicleNo: 'MH12 ZZ 9999' } : null,
      })
    }, 700)
  })
}
export const updateEwayPartB = (number, vehicleNo) => new Promise((resolve) => setTimeout(() => resolve({ ewayBillNo: number, vehicleNo }), 600))
export function generateEwayBill(input) {
  return new Promise((resolve) => {
    setTimeout(() => {
      const distanceKm = Number(input.distanceKm) || 0
      const days = Math.max(1, Math.ceil(distanceKm / 200))
      const today = new Date()
      resolve({
        ewayBillNo: String(Math.floor(1e11 + Math.random() * 9e11)),
        generatedOn: today.toISOString().slice(0, 10),
        generatedBy: 'LetsTransport',
        invoiceNo: input.invoiceNo,
        invoiceDate: input.invoiceDate,
        invoiceValue: Number(input.invoiceValue),
        consignee: { name: input.consigneeName, gstin: input.consigneeGstin || 'URP', city: input.consigneeCity, state: input.consigneeState, pincode: input.consigneePincode },
        goods: { description: input.goodsDescription, hsn: input.hsn, quantity: Number(input.quantity), unit: input.unit },
        distanceKm,
        validUntil: new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10),
      })
    }, 900)
  })
}
export const INDIAN_STATES = ['Andhra Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal']

export const EWAY_VALUE_LIMIT = 50000
export function ewayNeedCheck({ value, hsn, exempt, special }) {
  if (!hsn) return { state: 'pending', msg: 'Enter the goods HSN to check' }
  if (exempt) return { state: 'ok', reason: `Exempt goods — ${exempt.label}`, note: exempt.note }
  if (!special) return { state: 'pending', msg: 'Answer the movement question to check' }
  if (special === 'jobwork') return { state: 'required', msg: 'Inter-state job-work — needed at any value' }
  if (special === 'handicraft') return { state: 'required', msg: 'Inter-state handicraft — needed at any value' }
  if (!(value > 0)) return { state: 'pending', msg: 'Enter the invoice value to check' }
  const rs = (n) => `₹${n.toLocaleString('en-IN')}`
  if (value > EWAY_VALUE_LIMIT) return { state: 'required', msg: `${rs(value)} is above ${rs(EWAY_VALUE_LIMIT)} — needed at any distance` }
  return { state: 'ok', reason: `Value ${rs(value)} is within ${rs(EWAY_VALUE_LIMIT)}` }
}

// ---- ODA (console: data/odaPincodes.js — full 9,912-pincode list there; a sample here) ----------------
const ODA_SAMPLE = new Set(['122505', '122413', '110043', '121101', '400601', '421302', '560064', '562110', '600130', '603202'])
export const odaRateFor = (pincode) => (ODA_SAMPLE.has(String(pincode).trim()) ? { perKg: 3, perAwb: 750 } : null)

// ---- Pricing (console: data/docketPricing.js) ------------------------------------------------------
// Pri Rule: Basic freight = MAX(client minimum, chargeable weight × client per-kg rate), then the docket
// charge table and 18% GST. Optional charges apply once ticked; basic freight, docket, appointment and
// ODA are automatic. The charge list is fixed — a charge that doesn't apply shows ₹0.
const DEFAULT_CHARGES = { docket: 50, exception: 50, fovOwnerRisk: 50, essPerKg: 3, essMin: 750, appointment: 750, handlingFreeUpToKg: 200, handlingPerKg: 0.75, handlingMin: 400 }
const DEFAULT_RATE_CARD = { perKgRate: 32, minCharge: 400, fuelSurchargePct: 5 }
const CLIENT_RATE_CARDS = {
  nykaa: { perKgRate: 28, minCharge: 400, fuelSurchargePct: 10 },
  lenskart: { perKgRate: 35, minCharge: 400, fuelSurchargePct: 11 },
}
const CLIENT_CFT_TO_KG = { nykaa: { Surface: 6, Air: 8 }, lenskart: { Surface: 7, Air: 10 } }
export const clientIdOf = (name) => String(name ?? '').trim().toLowerCase().split(/\s+/)[0] || ''
export const cftToKgFor = (clientId, mode) => ((mode === 'air' ? CLIENT_CFT_TO_KG[clientId]?.Air : CLIENT_CFT_TO_KG[clientId]?.Surface) ?? 6)
export const volumetricWeightKg = (totalVolumeCft, cftToKg = 6) => Math.round(totalVolumeCft * cftToKg * 10) / 10

export function priceDocket({ clientId, actualWeightKg, volumetricWeightKg: volKg, appointment = false, isOda = false, odaRate = null, apply }) {
  const card = CLIENT_RATE_CARDS[clientId] ?? DEFAULT_RATE_CARD
  const c = DEFAULT_CHARGES
  const cw = Math.max(Number(actualWeightKg) || 0, Number(volKg) || 0)
  const basicFreight = Math.max(card.minCharge, Math.round(cw * card.perKgRate))
  const exception = apply.exception ? c.exception : 0
  const fov = apply.fov ? c.fovOwnerRisk : 0
  const fsc = apply.fsc ? Math.round(basicFreight * (card.fuelSurchargePct / 100)) : 0
  const ess = apply.ess && cw > 0 ? Math.max(Math.round(cw * c.essPerKg), c.essMin) : 0
  const appt = appointment ? c.appointment : 0
  const handling = apply.handling && cw > c.handlingFreeUpToKg ? Math.max(Math.round(cw * c.handlingPerKg), c.handlingMin) : 0
  const oda = isOda && odaRate ? Math.round(Math.max(odaRate.perKg * cw, odaRate.perAwb)) : 0
  const subtotal = basicFreight + c.docket + exception + fov + fsc + ess + appt + handling + oda
  const gst = Math.round(subtotal * 0.18)
  return {
    chargeableWeight: cw,
    rate: card,
    lines: [
      { label: 'Basic freight', value: basicFreight },
      { label: 'Docket charges', value: c.docket },
      { label: 'Exception charges', value: exception, key: 'exception' },
      { label: 'FOV: Owner Risk', value: fov, key: 'fov' },
      { label: `FSC (${card.fuelSurchargePct}%)`, value: fsc, key: 'fsc' },
      { label: 'ESS (emergency)', value: ess, key: 'ess' },
      { label: 'Appointment', value: appt },
      { label: 'Handling', value: handling, key: 'handling' },
      { label: 'ODA', value: oda },
      { label: 'Others', value: 0, breakup: [], key: 'others' },
    ],
    subtotal, gst, total: subtotal + gst,
  }
}

// ---- Consignee / consignor master (console: data/consignees.js — demo parties) ---------------------
export const CONSIGNEE_MASTER = [
  { id: 'cne-1', partyName: 'Reliance Retail Ltd', sites: [{ id: 's1', label: 'Mumbai DC', address: 'Plot 22, MIDC Andheri East', city: 'Mumbai', pincode: '400093' }, { id: 's2', label: 'Delhi store', address: 'Select Citywalk, Saket', city: 'New Delhi', pincode: '110017' }] },
  { id: 'cne-2', partyName: 'Apollo Pharmacies Ltd', sites: [{ id: 's1', label: 'Main', address: '12 MG Road', city: 'Bengaluru', pincode: '560001' }] },
  { id: 'cne-3', partyName: 'Vishal Mega Mart Pvt Ltd', sites: [{ id: 's1', label: 'Main', address: 'Sector 63, Noida', city: 'Noida', pincode: '201301' }] },
  { id: 'cne-4', partyName: 'Croma Electronics', sites: [{ id: 's1', label: 'Main', address: 'Phoenix Mall, Lower Parel', city: 'Mumbai', pincode: '400013' }] },
  { id: 'cne-5', partyName: 'Max Lifestyle', sites: [{ id: 's1', label: 'Main', address: 'Ambience Mall, Vasant Kunj', city: 'New Delhi', pincode: '110070' }] },
]
export function addConsignee({ name, address, city, pincode }) {
  const party = { id: `cne-${Date.now()}`, partyName: name, sites: [{ id: 's1', label: 'Main', address, city, pincode }] }
  CONSIGNEE_MASTER.push(party)
  return party
}
