import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getPickup, saveFieldDetails } from '../data/prs'
import { getSession } from '../data/session'
import TopBar from '../components/TopBar'
import Icon from '../components/Icon'
import DocketSheet from '../components/DocketSheet'
import { Button, ActionBar, Card, Chip } from '../components/ui'
import {
  MODE, MODE_LABEL, PAYMENT_TERM, PAYMENT_TERM_LABEL, RISK_COVER, RISK_COVER_LABEL, POD_TYPE, POD_TYPE_LABEL,
  CONTENT_TYPES, HAZARD_CLASSES, BOX_MASTER, addBoxToMaster, emptyPackageRow, packageVolumeCft,
  peekNextDocketNumber, allocateDocketNumber, fmtDocket,
  exemptGoodsFor, goodsByHsn, searchGoods,
  fetchEwayBill, generateEwayBill, updateEwayPartB, isPlausibleEwayBillNumber, OUR_GSTIN, INDIAN_STATES, ewayNeedCheck,
  odaRateFor, priceDocket, clientIdOf, cftToKgFor, volumetricWeightKg,
  CONSIGNEE_MASTER, addConsignee,
} from '../data/docketKit'

// ---- Create Docket, mobile ----------------------------------------------------------------------
// The same flow as the console's Create Docket (src/pages/docket/CreateDocket.jsx), reshaped for a
// phone: Mode first (the docket number follows it) → vehicle + e-Way Bill → consignor & consignee →
// goods (weight, count, box sizes) → pricing → document → terms → Generate → full preview → Create.
// Once created the docket is locked and the driver carries on to Print Labels.

const INP = 'h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-orange focus:ring-2 focus:ring-brand-orange/20 disabled:bg-slate-50'
const SEL = `${INP} appearance-none pr-8`
const LBL = 'mb-1.5 block text-[13px] font-medium text-slate-700'

function Fld({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      {(label || hint) && (
        <span className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium text-slate-700">{label}</span>
          {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
        </span>
      )}
      {children}
    </label>
  )
}

function Input({ label, hint, className, ...props }) {
  return <Fld label={label} hint={hint} className={className}><input {...props} className={INP} /></Fld>
}

function Select({ label, value, onChange, children, className }) {
  return (
    <Fld label={label} className={className}>
      <span className="relative block">
        <select value={value} onChange={onChange} className={`${SEL} ${value ? '' : 'text-slate-400'}`}>{children}</select>
        <Icon name="chevronDown" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      </span>
    </Fld>
  )
}

function Sec({ title, action, children }) {
  return (
    <Card className="space-y-3.5 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
        {action}
      </div>
      {children}
    </Card>
  )
}

function Seg({ options, value, onChange, equal }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-[13px]">
      {options.map((o) => (
        <button
          key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`min-h-9 whitespace-nowrap rounded-lg px-3 font-medium transition ${equal ? 'flex-1' : ''} ${value === o.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Check({ checked, onChange, disabled, children, tone = 'orange' }) {
  const accent = { orange: 'accent-brand-orange', rose: 'accent-rose-500', amber: 'accent-amber-500', emerald: 'accent-emerald-600' }[tone]
  return (
    <label className={`flex min-h-9 items-center gap-2.5 text-sm text-slate-700 ${disabled ? 'opacity-60' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} className={`h-5 w-5 rounded border-slate-300 ${accent}`} />
      {children}
    </label>
  )
}

const rs = (n) => `₹${Number(n).toLocaleString('en-IN')}`
const normText = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const sameVehicle = (a, b) => String(a ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase() === String(b ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()

// ---- Box sizes ----------------------------------------------------------------------------------
function BoxSizeRows({ rows, setRows, totalBoxes, cftToKg }) {
  const [boxes, setBoxes] = useState(() => [...BOX_MASTER])
  const [unit, setUnit] = useState('cm')
  const [creatingFor, setCreatingFor] = useState(null)
  const [nb, setNb] = useState({ l: '', b: '', h: '' })
  const toUnit = (cm) => (unit === 'in' ? Math.round((Number(cm) / 2.54) * 10) / 10 : cm)
  const toCm = (v) => (unit === 'in' ? Math.round(Number(v) * 2.54 * 10) / 10 : Number(v))
  const dims = (x) => `${toUnit(x.l)}×${toUnit(x.b)}×${toUnit(x.h)}`
  const covered = rows.reduce((n, r) => n + (Number(r.qty) || 0), 0)
  const upd = (id, patch) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const addRow = () => setRows((prev) => {
    const left = totalBoxes - prev.reduce((n, r) => n + (Number(r.qty) || 0), 0)
    if (left > 0) return [...prev, { ...emptyPackageRow(), qty: left }]
    const donor = [...prev].reverse().find((r) => Number(r.qty) > 1)
    const next = donor ? prev.map((r) => (r.id === donor.id ? { ...r, qty: Number(r.qty) - 1 } : r)) : prev
    return [...next, { ...emptyPackageRow(), qty: 1 }]
  })
  const small = 'h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-[15px] tabular-nums focus:outline-none focus:border-brand-orange focus:ring-2 focus:ring-brand-orange/20'

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-slate-700">Box size <span className="font-normal text-slate-400">(L × B × H)</span></span>
        <span className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
          {['cm', 'in'].map((u) => (
            <button key={u} type="button" onClick={() => setUnit(u)} className={`rounded-md px-2.5 py-1 ${unit === u ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-400'}`}>{u}</button>
          ))}
        </span>
      </div>
      {rows.map((row) => (
        <div key={row.id} className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_2rem] items-center gap-2">
            <span className="relative block">
              <select
                aria-label="Box size" value={row.boxId}
                onChange={(e) => {
                  if (e.target.value === '__create') { setCreatingFor(row.id); setNb({ l: '', b: '', h: '' }); return }
                  const x = boxes.find((bx) => bx.id === e.target.value)
                  upd(row.id, x ? { boxId: x.id, label: x.name, l: x.l, b: x.b, h: x.h } : { boxId: '', label: '', l: '', b: '', h: '' })
                }}
                className={`${small} appearance-none pr-7 ${row.boxId ? '' : 'text-slate-400'}`}
              >
                <option value="">{`Select box (${unit})`}</option>
                {boxes.map((x) => <option key={x.id} value={x.id}>{x.name} — {dims(x)} {unit}</option>)}
                <option value="__create">+ Create new box…</option>
              </select>
              <Icon name="chevronDown" className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </span>
            <input aria-label="Quantity" type="number" inputMode="numeric" min="1" value={row.qty} onChange={(e) => upd(row.id, { qty: e.target.value })} className={small} />
            <button type="button" disabled={rows.length === 1} onClick={() => setRows((p) => (p.length > 1 ? p.filter((r) => r.id !== row.id) : p))} className="flex h-10 w-8 items-center justify-center text-slate-400 disabled:opacity-30" aria-label="Remove size">
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>
          {creatingFor === row.id && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="grid grid-cols-3 gap-2">
                {[['l', 'L'], ['b', 'B'], ['h', 'H']].map(([k, t]) => (
                  <label key={k} className="block"><span className="mb-1 block text-[11px] text-slate-500">{t} ({unit})</span>
                    <input type="number" inputMode="decimal" min="1" value={nb[k]} onChange={(e) => setNb({ ...nb, [k]: e.target.value })} className={small} />
                  </label>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <Button size="sm" disabled={!(Number(nb.l) > 0 && Number(nb.b) > 0 && Number(nb.h) > 0)} onClick={() => {
                  const x = addBoxToMaster({ l: toCm(nb.l), b: toCm(nb.b), h: toCm(nb.h) })
                  setBoxes([...BOX_MASTER])
                  upd(row.id, { boxId: x.id, label: x.name, l: x.l, b: x.b, h: x.h })
                  setCreatingFor(null)
                }}>Add box</Button>
                <button type="button" onClick={() => setCreatingFor(null)} className="text-xs font-medium text-slate-500">Cancel</button>
              </div>
            </div>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <button type="button" onClick={addRow} className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-brand-orange-dark">
          <Icon name="plus" className="h-4 w-4" /> Another size
        </button>
        {totalBoxes > 0 && (
          <span className={`text-xs font-medium ${covered === totalBoxes ? 'text-emerald-600' : covered > totalBoxes ? 'text-red-600' : 'text-amber-600'}`}>
            {covered === totalBoxes ? `✓ All ${totalBoxes} boxes sized` : covered > totalBoxes ? `${covered - totalBoxes} too many — ${totalBoxes} boxes` : `${covered} of ${totalBoxes} sized — ${totalBoxes - covered} left`}
          </span>
        )}
      </div>
      <p className="text-[11px] text-slate-400">Vol. weight = {volumetricWeightKg(rows.reduce((n, r) => n + packageVolumeCft(r), 0), cftToKg).toFixed(1)} kg · 1 CFT = {cftToKg} kg</p>
    </div>
  )
}

// ---- Goods picker (pick fills description + HSN together) ------------------------------------------
function GoodsPicker({ value, onChange, onPick }) {
  const [open, setOpen] = useState(false)
  const results = searchGoods(value)
  return (
    <div>
      <input
        value={value} aria-label="Goods description" placeholder="Search goods or type — e.g. Cosmetics" className={INP}
        onChange={(e) => { onChange(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && results.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-card">
          {results.map((g) => (
            <li key={g.hsn + g.name}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(g); setOpen(false) }} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left active:bg-slate-50">
                <span className="truncate text-sm text-slate-800">{g.name}</span>
                <span className="shrink-0 font-mono text-xs text-slate-400">{g.hsn}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---- Consignee picker: search the master, or create one inline ------------------------------------------
function PartyPicker({ value, onPick }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', address: '', city: '', pincode: '' })
  const needle = q.trim().toLowerCase()
  const options = CONSIGNEE_MASTER
    .flatMap((party) => party.sites.map((site) => ({ key: `${party.id}|${site.id}`, party, site })))
    .filter((o) => !needle || `${o.party.partyName} ${o.site.label} ${o.site.address} ${o.site.city} ${o.site.pincode}`.toLowerCase().includes(needle))
  const fill = (party, site) => onPick({
    name: party.sites.length > 1 && site.label && site.label !== 'Main' ? `${party.partyName} — ${site.label}` : party.partyName,
    address: site.address, city: site.city, pincode: site.pincode,
  })
  const formOk = form.name.trim() && form.city.trim() && /^\d{6}$/.test(form.pincode)

  return (
    <div>
      <input
        role="combobox" aria-expanded={open} aria-label="Choose consignee" autoComplete="off" className={INP}
        value={open ? q : value} placeholder="Search consignee…"
        onFocus={() => { setQ(''); setOpen(true) }}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card">
          <div className="max-h-52 overflow-y-auto">
            {options.map((o) => (
              <button key={o.key} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { fill(o.party, o.site); setOpen(false) }} className="block min-h-11 w-full px-3 py-2 text-left active:bg-slate-50">
                <span className="block truncate text-sm text-slate-800">{o.party.partyName}{o.party.sites.length > 1 ? ` · ${o.site.label}` : ''}</span>
                <span className="block truncate text-[11px] text-slate-400">{o.site.address}, {o.site.city} {o.site.pincode}</span>
              </button>
            ))}
            {options.length === 0 && <p className="px-3 py-3 text-xs text-slate-400">No consignee matches “{q}”</p>}
          </div>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setForm({ name: q, address: '', city: '', pincode: '' }); setOpen(false); setAdding(true) }} className="block min-h-11 w-full border-t border-slate-100 px-3 text-left text-[13px] font-semibold text-brand-orange-dark">+ Create consignee</button>
        </div>
      )}
      {adding && (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-sm font-semibold text-slate-900">New consignee</p>
          <Input label="Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="City *" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            <Input label="Pincode *" inputMode="numeric" maxLength={6} value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })} />
          </div>
          <div className="flex items-center gap-3">
            <Button size="md" disabled={!formOk} onClick={() => { const row = addConsignee(form); fill(row, row.sites[0]); setAdding(false) }}>Save consignee</Button>
            <button type="button" onClick={() => setAdding(false)} className="text-sm font-medium text-slate-500">Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---- e-Way Bill: generate on behalf of the consignor -------------------------------------------------------
function EwayGenerateForm({ initial, onGenerated, onCancel }) {
  const [v, setV] = useState({
    invoiceNo: initial.invoiceNo, invoiceDate: initial.invoiceDate || new Date().toISOString().slice(0, 10), invoiceValue: initial.invoiceValue,
    consigneeName: initial.consigneeName, consigneeGstin: initial.consigneeGstin,
    consigneeCity: initial.consigneeCity, consigneeState: '', consigneePincode: initial.consigneePincode,
    goodsDescription: initial.goodsDescription, hsn: initial.hsn || '', quantity: initial.quantity, unit: 'BOX', distanceKm: '',
  })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setV((p) => ({ ...p, [k]: e.target.value }))
  const valid = v.invoiceNo.trim() && v.invoiceValue && v.consigneeName.trim() && /^\d{6}$/.test(v.consigneePincode) &&
    v.consigneeCity.trim() && v.consigneeState && v.goodsDescription.trim() && /^\d{4,8}$/.test(v.hsn) && v.quantity && Number(v.distanceKm) > 0
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-[13px] font-semibold text-slate-700">Generate e-Way Bill for the consignor <span className="font-normal text-slate-400">— Part A from their invoice</span></p>
      <Input label="Invoice no. *" value={v.invoiceNo} onChange={set('invoiceNo')} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Invoice date *" type="date" value={v.invoiceDate} onChange={set('invoiceDate')} />
        <Input label="Value (₹) *" type="number" inputMode="decimal" value={v.invoiceValue} onChange={set('invoiceValue')} />
      </div>
      <Input label="Consignee name *" value={v.consigneeName} onChange={set('consigneeName')} />
      <Input label="Consignee GSTIN" value={v.consigneeGstin} onChange={set('consigneeGstin')} placeholder="Blank = URP" />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Pincode *" inputMode="numeric" maxLength={6} value={v.consigneePincode} onChange={set('consigneePincode')} />
        <Input label="City *" value={v.consigneeCity} onChange={set('consigneeCity')} />
      </div>
      <Select label="State *" value={v.consigneeState} onChange={set('consigneeState')}>
        <option value="">Select</option>
        {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
      </Select>
      <Input label="Goods description *" value={v.goodsDescription} onChange={set('goodsDescription')} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="HSN code *" inputMode="numeric" value={v.hsn} onChange={set('hsn')} placeholder="4–8 digits" />
        <Input label="Quantity *" type="number" inputMode="numeric" value={v.quantity} onChange={set('quantity')} />
      </div>
      <Input label="Distance (km) *" type="number" inputMode="numeric" value={v.distanceKm} onChange={set('distanceKm')} />
      <div className="flex items-center gap-3">
        <Button size="md" disabled={!valid || busy} onClick={async () => { setBusy(true); onGenerated(await generateEwayBill(v)) }}>{busy ? 'Generating…' : 'Generate e-Way Bill'}</Button>
        <button type="button" onClick={onCancel} className="text-sm font-medium text-slate-500">Cancel</button>
      </div>
    </div>
  )
}

const EWAY_CASES = [
  ['Bill is assigned to LetsTransport', 'Enter the number and Fetch & validate. Invoice, consignee, goods and validity fill in automatically.'],
  ['Bill exists but is not assigned to us', 'Ask the consignor to add our GSTIN as transporter, then Fetch again. Or Continue unverified — enter invoice, consignee and goods by hand; the docket is marked "not verified".'],
  ['No bill yet, but one is needed', 'Use Generate e-Way Bill — LetsTransport raises it from the invoice details, and the bill number fills in.'],
  ['Not needed — value up to ₹50,000', 'Switch E-Way Bill required to No and enter the invoice value. Distance never makes a small consignment need one.'],
  ['Not needed — exempt goods', 'Enter the goods HSN on the No tab, e.g. jewellery, currency, fresh milk. Exemption is decided by the goods, not by a tick.'],
  ['Needed at any value', 'Inter-state job-work and inter-state handicraft goods always need a bill — No is blocked for these.'],
  ['Value above ₹50,000', 'A bill is required whatever the distance. Several invoices to one consignee in one vehicle add up — enter the combined value.'],
]
function EwayInfoSheet({ onClose }) {
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-slate-900/40" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[80%] w-full overflow-y-auto rounded-t-3xl bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-slate-900">E-Way Bill — possible cases</h3>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center text-slate-400" aria-label="Close"><Icon name="x" className="h-5 w-5" /></button>
        </div>
        <ol className="mt-3 space-y-3.5">
          {EWAY_CASES.map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-orange/10 text-[11px] font-semibold text-brand-orange-dark">{i + 1}</span>
              <div><p className="text-sm font-medium text-slate-800">{t}</p><p className="mt-0.5 text-xs text-slate-500">{d}</p></div>
            </li>
          ))}
        </ol>
        <Button block variant="secondary" className="mt-5" onClick={onClose}>Got it</Button>
      </div>
    </div>
  )
}

// ---- Docket sheet viewer (fit vs readable-size) ------------------------------------------------------------
function SheetViewer({ docket }) {
  const [zoom, setZoom] = useState(false)
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">A4 half · 210 × 148.5 mm</p>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[12px] font-semibold">
          {[[false, 'Fit'], [true, 'Zoom']].map(([z, t]) => (
            <button key={t} type="button" onClick={() => setZoom(z)} className={`rounded-md px-3 py-1 ${zoom === z ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-400'}`}>{t}</button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-1.5">
        <DocketSheet docket={docket} zoom={zoom ? 0.85 : undefined} />
      </div>
      {zoom && <p className="text-center text-[11px] text-slate-400">Scroll sideways and down to read the whole sheet</p>}
    </div>
  )
}

export default function CreateDocket() {
  const { id } = useParams()
  const navigate = useNavigate()
  const pickup = getPickup(id)
  const session = getSession()
  if (!pickup) return null
  return <DocketFlow key={id} pickup={pickup} session={session} navigate={navigate} />
}

function DocketFlow({ pickup, session, navigate }) {
  const clientId = clientIdOf(pickup.client)
  const vehicleNo = session?.vehicle ?? ''

  const [mode, setMode] = useState('')
  const [step, setStep] = useState(0)
  const [showMore, setShowMore] = useState(false)
  const [showCharges, setShowCharges] = useState(false)
  const [showInsurance, setShowInsurance] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [generated, setGenerated] = useState(null)
  const [shareNote, setShareNote] = useState('')

  // Consignor = the pickup's own party (locked unless confirmed); consignee is picked from the master.
  const [consignorName, setConsignorName] = useState(pickup.client)
  const [consignorAddress, setConsignorAddress] = useState(pickup.address)
  const [consignorCity, setConsignorCity] = useState(pickup.city)
  const [consignorPincode, setConsignorPincode] = useState(pickup.pincode)
  const [consignorEditable, setConsignorEditable] = useState(false)
  const [confirmConsignorEdit, setConfirmConsignorEdit] = useState(false)
  const [consigneeName, setConsigneeName] = useState('')
  const [consigneeAddress, setConsigneeAddress] = useState('')
  const [consigneeCity, setConsigneeCity] = useState('')
  const [consigneePincode, setConsigneePincode] = useState('')
  const [consigneeGstin, setConsigneeGstin] = useState('')
  const [clientCode, setClientCode] = useState('')

  // e-Way Bill
  const [ewayBillNo, setEwayBillNo] = useState('')
  const [ewayStatus, setEwayStatus] = useState('idle') // idle | loading | done | error | notAssigned | unverified | generate | manual
  const [ewayError, setEwayError] = useState('')
  const [ewayData, setEwayData] = useState(null)
  const [ewayInfoOpen, setEwayInfoOpen] = useState(false)
  const [ewayDeclared, setEwayDeclared] = useState(false)
  const [ewayMandatorySpecial, setEwayMandatorySpecial] = useState('')
  const [partB, setPartB] = useState({ vehicleNo: null, by: null, busy: false, was: null })

  // Goods
  const [actualWeightKg, setActualWeightKg] = useState('')
  const [packagesCount, setPackagesCount] = useState('')
  const [contentType, setContentType] = useState('')
  const [contentDescription, setContentDescription] = useState('')
  const [packageRows, setPackageRows] = useState([emptyPackageRow()])
  const [handling, setHandling] = useState([])
  const [hazardClass, setHazardClass] = useState('')
  const [unNumber, setUnNumber] = useState('')

  // Document
  const [invoiceNo, setInvoiceNo] = useState('')
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10))
  const [invoiceValue, setInvoiceValue] = useState('')
  const [goodsDescription, setGoodsDescription] = useState('')
  const [hsnCode, setHsnCode] = useState('')

  // Terms
  const [paymentTerm, setPaymentTerm] = useState(PAYMENT_TERM.TO_PAY)
  const [riskCover, setRiskCover] = useState(RISK_COVER.CARRIERS_RISK)
  const [gstPayableBy, setGstPayableBy] = useState('')
  const [podType, setPodType] = useState(POD_TYPE.EPOD)
  const [policyNo, setPolicyNo] = useState('')
  const [insuredValue, setInsuredValue] = useState('')

  const [printPricing, setPrintPricing] = useState(true)
  const [chargeOverride, setChargeOverride] = useState({})

  const started = !!mode
  const locked = !!generated
  const docketNumber = generated?.docketNumber ?? (mode ? peekNextDocketNumber(mode) : null)

  const cftToKg = cftToKgFor(clientId, mode)
  const totalVolumeCft = useMemo(() => packageRows.reduce((s, r) => s + packageVolumeCft(r), 0), [packageRows])
  const volKg = useMemo(() => volumetricWeightKg(totalVolumeCft, cftToKg), [totalVolumeCft, cftToKg])
  const enteredActual = Number(actualWeightKg) || 0
  const chargeableWeight = Math.max(enteredActual, volKg)
  const totalBoxes = Number(packagesCount) || 0
  useEffect(() => {
    if (totalBoxes > 0) setPackageRows((rows) => (rows.length === 1 && Number(rows[0].qty) !== totalBoxes ? [{ ...rows[0], qty: totalBoxes }] : rows))
  }, [totalBoxes])

  const odaRate = odaRateFor(consigneePincode)
  const isOda = !!odaRate
  const appointment = false

  const chargesOn = {
    exception: false,
    fov: riskCover === RISK_COVER.OWNERS_RISK,
    fsc: true,
    ess: false,
    handling: chargeableWeight > 200,
    others: false,
    ...chargeOverride,
  }
  const pricing = useMemo(
    () => priceDocket({ clientId, actualWeightKg: enteredActual, volumetricWeightKg: volKg, appointment, isOda, odaRate, apply: chargesOn }),
    [JSON.stringify(chargesOn), clientId, enteredActual, volKg, isOda] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const ewayNeed = ewayNeedCheck({ value: Number(invoiceValue) || 0, hsn: hsnCode, exempt: exemptGoodsFor(hsnCode), special: ewayMandatorySpecial })
  useEffect(() => { if (ewayDeclared && ewayNeed.state !== 'ok') setEwayDeclared(false) }, [ewayDeclared, ewayNeed.state])
  const ewayReady = ewayStatus !== 'manual' ? ewayStatus === 'done' || ewayStatus === 'unverified' : ewayNeed.state === 'ok' && ewayDeclared
  const canSubmit = !generated && !!mode && !!actualWeightKg && !!packagesCount && packageRows.every((r) => r.boxId) && consigneeName.trim() && ewayReady

  function applyEwayResult(r) {
    setEwayData(r)
    setPartB(r.partB?.vehicleNo ? { vehicleNo: r.partB.vehicleNo, by: 'bill', busy: false, was: null } : { vehicleNo: null, by: null, busy: false, was: null })
    if (r.goods?.quantity != null) setPackagesCount(String(r.goods.quantity))
    setConsigneeGstin(r.consignee.gstin)
    setConsigneeName(r.consignee.name)
    setConsigneeCity(r.consignee.city)
    setConsigneePincode(r.consignee.pincode)
    setInvoiceNo(r.invoiceNo)
    if (r.invoiceDate) setInvoiceDate(r.invoiceDate)
    setInvoiceValue(String(r.invoiceValue))
    setGoodsDescription(r.goods.description)
    setHsnCode(r.goods.hsn ?? '')
    setEwayStatus('done')
  }
  // Back to blank when the e-Way Bill goes away — only the fields the bill filled.
  function restoreFromPickup() {
    if (!ewayData) return
    setConsigneeName(''); setConsigneeCity(''); setConsigneePincode(''); setConsigneeAddress(''); setConsigneeGstin('')
    setInvoiceNo((v) => (v === ewayData.invoiceNo ? '' : v))
    setInvoiceValue((v) => (v === String(ewayData.invoiceValue) ? '' : v))
    setGoodsDescription((v) => (v === ewayData.goods.description ? '' : v))
    setHsnCode((v) => (v === ewayData.goods.hsn ? '' : v))
    setEwayData(null)
  }
  async function handleFetch() {
    setEwayStatus('loading'); setEwayError('')
    try { applyEwayResult(await fetchEwayBill(ewayBillNo)) } catch (err) {
      if (err.code === 'NOT_ASSIGNED') { setEwayStatus('notAssigned'); setEwayError(err.message); return }
      setEwayStatus('error'); setEwayError(err.message)
    }
  }
  async function updatePartBVehicle() {
    const was = partB.vehicleNo
    setPartB((b) => ({ ...b, busy: true }))
    await updateEwayPartB(ewayBillNo, vehicleNo)
    setPartB({ vehicleNo, by: 'us', busy: false, was })
  }

  const draft = {
    docketNumber, status: 'pending', clientId, clientName: pickup.client, pickupId: pickup.id,
    consignee: { name: consigneeName, address: consigneeAddress, city: consigneeCity, pincode: consigneePincode },
    awbCount: totalBoxes, totalWeightKg: enteredActual,
    createdAt: generated ? 'Just now' : 'Draft — not yet generated',
    mode, ewayBillNo: ewayStatus === 'manual' ? '' : ewayBillNo,
    printPricing, chargesApplied: chargesOn, clientCode: clientCode.trim() || undefined,
    ewayExemptReason: ewayStatus === 'manual' ? ewayNeed.reason ?? '' : '',
    ewayUnverified: ewayStatus === 'unverified',
    vehicleNo, transporterGstin: OUR_GSTIN,
    paymentTerm, gstPayableBy, podType, pricing,
    consignor: { ...pickup.consignor, name: consignorName, address: consignorAddress, city: consignorCity, pincode: consignorPincode },
    consigneeGstin, invoiceNo, invoiceDate, invoiceValue: Number(invoiceValue) || 0, insuredValue: Number(insuredValue) || 0,
    goodsDescription, hsnCode, handling, contentType, contentDescription, hazardClass, unNumber, isOda, appointment,
    riskCover, policyNo, packageRows, volumetricWeightKg: volKg,
    documents: { declaration: true },
  }

  function handleCreate() {
    const number = allocateDocketNumber(mode)
    const docket = { ...draft, docketNumber: number, createdAt: 'Just now', generated: true }
    saveFieldDetails(pickup.id, {
      consignee: { company: consigneeName.trim(), name: consigneeName.trim(), phone: '', address: consigneeAddress.trim(), pincode: consigneePincode.trim(), city: consigneeCity.trim() },
      actualWeightKg, volumetricWeightKg: volKg, packagesCount, docketNumber: number, docket,
    })
    setGenerated(docket)
    setPreviewing(false)
    setStep(0)
  }

  async function handleShare() {
    const d = generated ?? draft
    const text = `Docket ${fmtDocket(d.docketNumber)} · ${pickup.client} → ${d.consignee.name}, ${d.consignee.city} · ${d.awbCount} pkg · ${d.totalWeightKg} kg`
    try {
      if (navigator.share) await navigator.share({ title: 'LetsTransport docket', text })
      else { await navigator.clipboard.writeText(text); setShareNote('Details copied') }
    } catch { setShareNote('') }
    setTimeout(() => setShareNote(''), 2200)
  }

  // ---- Preview (full screen) --------------------------------------------------------------------
  if (previewing) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <TopBar title="Preview docket" subtitle={`Docket ${fmtDocket(docketNumber)}`} right={<button type="button" onClick={() => setPreviewing(false)} className="px-2 text-sm font-medium text-slate-500">Edit</button>} />
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">Check everything — once the docket is created it can't be edited.</p>
          <SheetViewer docket={draft} />
        </div>
        <ActionBar>
          <Button block icon="check" onClick={handleCreate}>Create docket</Button>
          <Button block variant="secondary" size="md" onClick={() => setPreviewing(false)}>Back to edit</Button>
        </ActionBar>
      </div>
    )
  }

  // ---- Created ------------------------------------------------------------------------------------
  if (generated) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <TopBar title="Docket created" subtitle={`${pickup.id} · ${pickup.client}`} />
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><Icon name="checkCircle" className="h-5 w-5" /> Docket created — it can no longer be edited.</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{fmtDocket(generated.docketNumber)}</p>
            <p className="mt-0.5 text-xs text-slate-500">{MODE_LABEL[generated.mode]} · {generated.awbCount} package{generated.awbCount === 1 ? '' : 's'} · {generated.totalWeightKg} kg</p>
            <p className="mt-3 text-xs text-emerald-800">Next: put a label on every package — print system labels or link pre-printed stock.</p>
          </div>
          <SheetViewer docket={generated} />
        </div>
        <ActionBar>
          <Button block icon="printer" onClick={() => navigate(`/pickup/${pickup.id}/print-labels`, { replace: true })}>Continue to print labels</Button>
          <Button block variant="secondary" size="md" icon="navigate" onClick={handleShare}>{shareNote || 'Share docket details'}</Button>
        </ActionBar>
      </div>
    )
  }

  // ---- Wizard -------------------------------------------------------------------------------------
  const partBShown = !!vehicleNo || !!partB.vehicleNo ? (partB.by === 'us' || !sameVehicle(partB.vehicleNo, vehicleNo)) : true
  const consigneeSource = ewayStatus === 'done' ? 'e-way bill' : ''
  const STEPS = ['Shipment', 'Parties & goods', 'Charges']
  const weightOff = pickup.estWeightKg != null && enteredActual > 0 && Math.abs(enteredActual - pickup.estWeightKg) / pickup.estWeightKg > 0.1
  const goodsOk = !!actualWeightKg && !!packagesCount && packageRows.every((r) => r.boxId)
  // Everything the docket needs before it can be reviewed — each item jumps to the step that fixes it.
  const missing = [
    !mode && { label: 'Mode', step: 0 },
    !ewayReady && { label: 'E-way bill', step: 0 },
    !consigneeName.trim() && { label: 'Consignee', step: 1 },
    !goodsOk && { label: 'Weight & boxes', step: 1 },
  ].filter(Boolean)
  const stepDone = [!!mode && ewayReady, !!consigneeName.trim() && goodsOk, false]
  const last = step === STEPS.length - 1
  const card = 'space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4'
  const miniHd = 'text-[11px] font-semibold uppercase tracking-wide text-slate-400'

  const ewayBlock = ewayStatus !== 'manual' ? (
    <div className="space-y-3">
      <Fld label={<span className="inline-flex items-center gap-1.5">E-way bill number<button type="button" onClick={(e) => { e.preventDefault(); setEwayInfoOpen(true) }} className="text-slate-400" aria-label="E-way bill cases"><Icon name="info" className="h-4 w-4" /></button></span>}>
        <div className="flex gap-2">
          <input
            className={INP} inputMode="numeric" value={ewayBillNo} placeholder="12-digit number"
            onChange={(e) => { setEwayBillNo(e.target.value.replace(/\D/g, '').slice(0, 12)); setEwayStatus('idle'); setEwayError(''); restoreFromPickup() }}
          />
          <Button size="md" className="h-11 shrink-0" disabled={!isPlausibleEwayBillNumber(ewayBillNo) || ewayStatus === 'loading'} onClick={handleFetch}>
            {ewayStatus === 'loading' ? 'Fetching…' : 'Fetch'}
          </Button>
        </div>
      </Fld>
      {ewayStatus !== 'generate' && ewayStatus !== 'done' && (
        <button type="button" onClick={() => { setEwayStatus('generate'); setEwayError('') }} className="min-h-8 text-[13px] font-semibold text-brand-orange-dark">
          Don’t have one? Generate for the consignor
        </button>
      )}
      {ewayStatus === 'generate' && (
        <EwayGenerateForm
          initial={{ invoiceNo, invoiceDate, hsn: hsnCode, invoiceValue, consigneeName, consigneeGstin, consigneeCity, consigneePincode, goodsDescription, quantity: packagesCount || '' }}
          onGenerated={(r) => { setEwayBillNo(r.ewayBillNo); applyEwayResult(r) }}
          onCancel={() => setEwayStatus('idle')}
        />
      )}
      {ewayStatus === 'notAssigned' && (
        <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <p className="flex items-start gap-2 text-[13px] font-medium text-amber-900"><Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /><span>{ewayError}</span></p>
          {[
            { n: 1, title: 'Ask the consignor to assign us', body: <>Add LetsTransport as transporter: <span className="font-semibold tabular-nums text-slate-800">{OUR_GSTIN}</span></>, action: 'Fetch again', onClick: handleFetch },
            { n: 2, title: 'Enter details manually', body: 'Docket is tagged “e-way bill not verified”.', action: 'Continue unverified', onClick: () => setEwayStatus('unverified') },
            { n: 3, title: 'Generate a new bill', body: 'Raise a fresh bill under our GSTIN.', action: 'Generate', onClick: () => { setEwayStatus('generate'); setEwayBillNo(''); restoreFromPickup() } },
          ].map((o) => (
            <div key={o.n} className="flex items-center gap-3 rounded-xl border border-amber-200/80 bg-white p-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-800">{o.n}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-tight text-slate-900">{o.title}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{o.body}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={o.onClick}>{o.action}</Button>
            </div>
          ))}
        </div>
      )}
      {ewayStatus === 'unverified' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <p><span className="font-semibold">E-way bill {ewayBillNo} — not verified.</span> Enter invoice, consignee and goods details in the next steps.</p>
          <button type="button" onClick={() => setEwayStatus('notAssigned')} className="mt-1 min-h-8 font-semibold text-brand-orange-dark">Back to options</button>
        </div>
      )}
      {ewayStatus === 'error' && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{ewayError}</p>}
      {ewayStatus === 'done' && ewayData && (
        <div className="space-y-2.5">
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
            <Icon name="checkCircle" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div className="min-w-0 text-[13px] text-emerald-800">
              <p className="font-semibold">{ewayData.generatedBy ? 'Generated' : 'Verified'} · {ewayData.consignee.name}</p>
              <p className="text-xs text-emerald-700">Invoice, consignee and goods filled · valid until {ewayData.validUntil}</p>
            </div>
          </div>
          {partBShown && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">PART B</span>
                <span className="text-[13px] font-semibold text-slate-800">Vehicle on the bill</span>
              </div>
              {partB.by === 'us' && !partB.busy ? (
                <p className="mt-1.5 text-xs font-medium text-emerald-700">✓ Updated to <span className="font-semibold">{partB.vehicleNo}</span>{partB.was && <span className="font-normal text-slate-500"> (was {partB.was})</span>}</p>
              ) : (
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <p className="min-w-0 text-xs text-slate-500">Bill: <span className="font-medium text-slate-700">{partB.vehicleNo ?? 'none'}</span><br />Yours: <span className="font-medium text-slate-700">{vehicleNo || 'none'}</span></p>
                  <Button size="sm" disabled={!vehicleNo || partB.busy} onClick={updatePartBVehicle}>{partB.busy ? 'Updating…' : 'Update vehicle'}</Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  ) : (
    <div className="space-y-3">
      <p className={`rounded-lg px-3 py-2 text-[13px] font-medium ${ewayNeed.state === 'ok' ? 'bg-emerald-100 text-emerald-800' : ewayNeed.state === 'required' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-500'}`}>
        {ewayNeed.state === 'ok' ? `✓ Not required · ${ewayNeed.reason}` : ewayNeed.state === 'required' ? `Required · ${ewayNeed.msg}` : ewayNeed.msg}
      </p>
      {ewayNeed.note && <p className="text-xs text-amber-700">{ewayNeed.note}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Input label="Invoice value (₹) *" type="number" inputMode="decimal" min="0" value={invoiceValue} onChange={(e) => setInvoiceValue(e.target.value)} placeholder="0" />
        <Input
          label="Goods HSN *" inputMode="numeric" placeholder="3304" value={hsnCode}
          hint={hsnCode ? (exemptGoodsFor(hsnCode) ? 'Exempt' : '') : undefined}
          onChange={(e) => {
            const code = e.target.value.replace(/\D/g, '').slice(0, 8)
            setHsnCode(code)
            const hit = goodsByHsn(code)
            if (hit && (!goodsDescription.trim() || goodsByHsn(hsnCode)?.name === goodsDescription)) setGoodsDescription(hit.name)
          }}
        />
      </div>
      <Select label="Inter-state job-work or handicraft? *" value={ewayMandatorySpecial} onChange={(e) => setEwayMandatorySpecial(e.target.value)}>
        <option value="">Select</option>
        <option value="none">No — neither</option>
        <option value="jobwork">Inter-state job-work</option>
        <option value="handicraft">Inter-state handicraft</option>
      </Select>
      {ewayNeed.state === 'ok' && (
        <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] font-medium ${ewayDeclared ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700'}`}>
          <input type="checkbox" checked={ewayDeclared} onChange={(e) => setEwayDeclared(e.target.checked)} className="mt-0.5 h-5 w-5 rounded accent-emerald-600" />
          I declare no e-way bill is required for this docket.
        </label>
      )}
    </div>
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-slate-200 bg-white">
        <div className="flex min-h-[56px] items-center gap-1 px-4">
          <button type="button" onClick={() => (step > 0 ? setStep(step - 1) : navigate(-1))} className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 active:bg-slate-100" aria-label="Back">
            <Icon name="chevronLeft" className="h-6 w-6" />
          </button>
          <div className="min-w-0 flex-1 py-2">
            <h1 className="truncate text-[17px] font-semibold leading-tight text-slate-900">Create docket</h1>
            <p className="truncate text-xs text-slate-500">{pickup.client}</p>
          </div>
          {docketNumber && (
            <div className="shrink-0 text-right">
              <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{MODE_LABEL[mode]}</p>
              <p className="text-sm font-bold tabular-nums text-slate-900">{fmtDocket(docketNumber)}</p>
            </div>
          )}
        </div>
        <div className="flex px-2">
          {STEPS.map((t, i) => (
            <button key={t} type="button" onClick={() => setStep(i)} className={`relative flex min-h-11 flex-1 items-center justify-center gap-1.5 px-1 text-[13px] font-semibold transition ${step === i ? 'text-slate-900' : 'text-slate-400'}`}>
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${stepDone[i] ? 'bg-emerald-500 text-white' : step === i ? 'bg-brand-orange text-white' : 'bg-slate-200 text-slate-500'}`}>{stepDone[i] ? '✓' : i + 1}</span>
              <span className="truncate">{t}</span>
              {step === i && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brand-orange" />}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {step === 0 && (
          <>
            <div className={card}>
              <span className={miniHd}>Service mode</span>
              <div className="grid grid-cols-4 gap-2">
                {Object.values(MODE).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} className={`h-12 rounded-xl border text-sm font-semibold transition ${mode === m ? 'border-brand-orange bg-brand-orange/10 text-brand-orange-dark' : 'border-slate-200 bg-white text-slate-600 active:bg-slate-50'}`}>{MODE_LABEL[m]}</button>
                ))}
              </div>
              {!mode && <p className="text-xs text-slate-500">The docket number is generated from the mode.</p>}
            </div>
            {(
              <div className={card}>
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon name="truck" className="h-[18px] w-[18px]" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold tabular-nums text-slate-900">{vehicleNo || 'No vehicle'}</p>
                    <p className="truncate text-xs text-slate-500">{[session?.name, session?.org].filter(Boolean).join(' · ')}</p>
                  </div>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 text-[13px] font-medium">
                    {[['has', 'E-way bill'], ['none', 'None']].map(([k, label]) => {
                      const active = (k === 'none') === (ewayStatus === 'manual')
                      return (
                        <button key={k} type="button" onClick={() => {
                          if (active) return
                          if (k === 'none') { restoreFromPickup(); setEwayStatus('manual'); setEwayError('') }
                          else { setEwayStatus('idle'); setEwayMandatorySpecial(''); setEwayDeclared(false) }
                        }} className={`min-h-9 rounded-lg px-3 transition ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{label}</button>
                      )
                    })}
                  </div>
                </div>
                <div className="border-t border-slate-100 pt-3.5">{ewayBlock}</div>
              </div>
            )}
            <div className={card}>
              <span className={miniHd}>Invoice</span>
              <div className="grid grid-cols-2 gap-3">
                <Input label="Invoice no." value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="INV/26-27/001" />
                <Input label="Date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                {ewayStatus !== 'manual' && <Input label="Value incl. GST (₹)" type="number" inputMode="decimal" min="0" value={invoiceValue} onChange={(e) => setInvoiceValue(e.target.value)} placeholder="0" className="col-span-2" />}
              </div>
              <Fld label="Goods" hint="pick to fill HSN">
                <GoodsPicker value={goodsDescription} onChange={setGoodsDescription} onPick={(g) => { setGoodsDescription(g.name); setHsnCode(g.hsn) }} />
              </Fld>
              {ewayStatus !== 'manual' && (
                <Input
                  label="HSN" inputMode="numeric" placeholder="3304" value={hsnCode}
                  onChange={(e) => {
                    const code = e.target.value.replace(/\D/g, '').slice(0, 8)
                    setHsnCode(code)
                    const hit = goodsByHsn(code)
                    if (hit && (!goodsDescription.trim() || goodsByHsn(hsnCode)?.name === goodsDescription)) setGoodsDescription(hit.name)
                  }}
                />
              )}
            </div>

          </>
        )}

        {step === 1 && (
          <>
            <div className={card}>
              <div className="flex items-center justify-between">
                <span className={miniHd}>Consignee (deliver to) {consigneeSource && <span className="normal-case text-brand-orange-dark">· {consigneeSource}</span>}</span>
              </div>
              <PartyPicker value={consigneeName} onPick={(c) => { setConsigneeName(c.name); setConsigneeAddress(c.address ?? ''); setConsigneeCity(c.city ?? ''); setConsigneePincode(c.pincode ?? '') }} />
              {consigneeName && (
                <p className="text-xs text-slate-500">{[consigneeAddress, consigneeCity, consigneePincode].filter(Boolean).join(', ')}</p>
              )}
              {isOda && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">Pincode {consigneePincode} is an out-of-delivery area — ODA charge applies.</p>}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className={miniHd}>Consignor (pickup from)</p>
                  <p className="mt-0.5 truncate text-sm font-medium text-slate-800">{consignorName}</p>
                  <p className="truncate text-xs text-slate-500">{consignorCity} · {consignorPincode}</p>
                </div>
                {!consignorEditable && <button type="button" onClick={() => setConfirmConsignorEdit(true)} className="min-h-9 shrink-0 px-2 text-[13px] font-semibold text-slate-500">Edit</button>}
              </div>
              {confirmConsignorEdit && (
                <div className="mt-3 space-y-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs text-amber-800">The consignor comes from the pickup. Edit only if the pickup details are wrong.</p>
                  <div className="flex gap-2">
                    <Button size="md" variant="secondary" onClick={() => setConfirmConsignorEdit(false)}>Keep locked</Button>
                    <Button size="md" onClick={() => { setConsignorEditable(true); setConfirmConsignorEdit(false) }}>Edit anyway</Button>
                  </div>
                </div>
              )}
              {consignorEditable && (
                <div className="mt-3 space-y-2.5">
                  <input className={INP} aria-label="Consignor name" value={consignorName} onChange={(e) => setConsignorName(e.target.value)} />
                  <input className={INP} aria-label="Consignor address" value={consignorAddress} onChange={(e) => setConsignorAddress(e.target.value)} placeholder="Address" />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input className={INP} aria-label="Consignor city" value={consignorCity} onChange={(e) => setConsignorCity(e.target.value)} placeholder="City" />
                    <input className={INP} aria-label="Consignor pincode" inputMode="numeric" value={consignorPincode} onChange={(e) => setConsignorPincode(e.target.value)} placeholder="Pincode" />
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <div className={card}>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Input label="Actual weight (kg) *" type="number" inputMode="decimal" min="0" value={actualWeightKg} onChange={(e) => setActualWeightKg(e.target.value)} placeholder={pickup.estWeightKg != null ? String(pickup.estWeightKg) : '0.0'} />
                  {weightOff && <p className="mt-1 text-[11px] text-amber-600">Booked as {pickup.estWeightKg} kg</p>}
                </div>
                <div>
                  <Input label="Packages *" type="number" inputMode="numeric" min="1" value={packagesCount} onChange={(e) => setPackagesCount(e.target.value)} placeholder={pickup.packagesEstimate != null ? String(pickup.packagesEstimate) : '0'} />
                  {pickup.packagesEstimate != null && totalBoxes > 0 && totalBoxes !== pickup.packagesEstimate && <p className="mt-1 text-[11px] text-amber-600">Booked as {pickup.packagesEstimate}</p>}
                </div>
              </div>
              <BoxSizeRows rows={packageRows} setRows={setPackageRows} totalBoxes={totalBoxes} cftToKg={cftToKg} />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl bg-brand-navy px-4 py-3.5 text-white">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-white/60">Chargeable weight</p>
                <p className="text-[11px] text-white/60">{chargeableWeight > 0 ? `Actual ${enteredActual} kg · Volumetric ${volKg.toFixed(1)} kg` : 'Higher of actual and volumetric'}</p>
              </div>
              <p className="text-2xl font-semibold tabular-nums">{chargeableWeight.toFixed(1)}<span className="ml-1 text-sm font-medium text-white/70">kg</span></p>
            </div>

            <div className={card}>
              <span className={miniHd}>Handling</span>
              <div className="flex flex-wrap gap-2">
                {['Fragile', 'Hazardous'].map((f) => {
                  const on = handling.includes(f)
                  return (
                    <button key={f} type="button" onClick={() => setHandling((h) => (on ? h.filter((x) => x !== f) : [...h, f]))} className={`min-h-10 rounded-full border px-4 text-sm font-medium transition ${on ? (f === 'Hazardous' ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-amber-300 bg-amber-50 text-amber-700') : 'border-slate-200 text-slate-600'}`}>{on ? '✓ ' : ''}{f}</button>
                  )
                })}
              </div>
              {handling.includes('Hazardous') && (
                <div className="grid grid-cols-2 gap-3">
                  <Select label="Hazard class" value={hazardClass} onChange={(e) => setHazardClass(e.target.value)}>
                    <option value="">Select</option>
                    {HAZARD_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                  <Input label="UN number" value={unNumber} onChange={(e) => setUnNumber(e.target.value)} placeholder="UN3481" />
                </div>
              )}
              <button type="button" onClick={() => setShowMore((v) => !v)} className="flex min-h-9 items-center gap-1 text-[13px] font-semibold text-slate-600">
                Content details <Icon name="chevronDown" className={`h-4 w-4 transition-transform ${showMore ? 'rotate-180' : ''}`} />
              </button>
              {showMore && (
                <div className="space-y-3">
                  <Select label="Content type" value={contentType} onChange={(e) => setContentType(e.target.value)}>
                    <option value="">Select</option>
                    {CONTENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                  <Input label="Description" value={contentDescription} onChange={(e) => setContentDescription(e.target.value)} placeholder="e.g. Cosmetics" />
                </div>
              )}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <button type="button" onClick={() => setShowCharges((v) => !v)} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
                <span>
                  <span className={`block ${miniHd}`}>Estimated charges · incl. GST</span>
                  <span className="mt-0.5 block text-2xl font-semibold tabular-nums text-slate-900">{rs(pricing.total)}</span>
                </span>
                <span className="flex items-center gap-1 text-[13px] font-semibold text-brand-orange-dark">{showCharges ? 'Hide' : 'Breakup'}<Icon name="chevronDown" className={`h-4 w-4 transition-transform ${showCharges ? 'rotate-180' : ''}`} /></span>
              </button>
              {showCharges && (
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {pricing.lines.map((l) => {
                    const auto = { 'Basic freight': true, 'Docket charges': true, Appointment: appointment, ODA: isOda }
                    return (
                      <div key={l.label} className="flex min-h-10 items-center justify-between gap-3 px-4 text-sm">
                        <span className="flex items-center gap-2.5 text-slate-500">
                          {l.key
                            ? <input type="checkbox" aria-label={`Apply ${l.label}`} checked={!!chargesOn[l.key]} onChange={(e) => setChargeOverride((c) => ({ ...c, [l.key]: e.target.checked }))} className="h-5 w-5 rounded border-slate-300 accent-brand-orange" />
                            : <input type="checkbox" aria-label={`${l.label} (automatic)`} checked={!!auto[l.label]} disabled readOnly className="h-5 w-5 rounded border-slate-300 accent-brand-orange" />}
                          {l.label}
                        </span>
                        <span className={`font-medium tabular-nums ${l.value > 0 ? 'text-slate-800' : 'text-slate-300'}`}>{rs(l.value)}</span>
                      </div>
                    )
                  })}
                  <div className="flex min-h-10 items-center justify-between px-4 text-sm"><span className="text-slate-500">Subtotal</span><span className="font-medium tabular-nums">{rs(pricing.subtotal)}</span></div>
                  <div className="flex min-h-10 items-center justify-between px-4 text-sm"><span className="text-slate-500">GST @18%</span><span className="font-medium tabular-nums">{rs(pricing.gst)}</span></div>
                  <div className="px-4 py-1"><Check checked={printPricing} onChange={setPrintPricing}><span className="text-[13px] text-slate-600">Print charges on docket</span></Check></div>
                </div>
              )}
            </div>

            <div className={card}>
              <div><span className={LBL}>Payment term</span><Seg equal value={paymentTerm} onChange={setPaymentTerm} options={Object.values(PAYMENT_TERM).map((v) => ({ value: v, label: PAYMENT_TERM_LABEL[v] }))} /></div>
              <div><span className={LBL}>Risk cover</span><Seg equal value={riskCover} onChange={setRiskCover} options={Object.values(RISK_COVER).map((v) => ({ value: v, label: RISK_COVER_LABEL[v] }))} /></div>
              <div><span className={LBL}>Proof of delivery</span><Seg equal value={podType} onChange={setPodType} options={Object.values(POD_TYPE).map((v) => ({ value: v, label: POD_TYPE_LABEL[v] }))} /></div>
              <div><span className={LBL}>GST payable by</span><Seg equal value={gstPayableBy} onChange={setGstPayableBy} options={[{ value: 'consignor', label: 'Consignor' }, { value: 'consignee', label: 'Consignee' }, { value: 'lt', label: 'LT' }]} /></div>
              <button type="button" onClick={() => setShowInsurance((v) => !v)} className="flex min-h-9 items-center gap-1 text-[13px] font-semibold text-slate-600">
                Insurance &amp; client code <Icon name="chevronDown" className={`h-4 w-4 transition-transform ${showInsurance ? 'rotate-180' : ''}`} />
              </button>
              {showInsurance && (
                <div className="space-y-3">
                  <Input label="Policy name / no." value={policyNo} onChange={(e) => setPolicyNo(e.target.value)} placeholder="e.g. HDFC ERGO / P/123456" />
                  <Fld label="Amount covered (₹)" hint={<button type="button" disabled={!invoiceValue} onClick={() => setInsuredValue(invoiceValue)} className="font-semibold text-brand-orange-dark disabled:opacity-40">= invoice</button>}>
                    <input className={INP} type="number" inputMode="decimal" min="0" value={insuredValue} onChange={(e) => setInsuredValue(e.target.value)} placeholder="0" />
                  </Fld>
                  <Input label="Client code" value={clientCode} onChange={(e) => setClientCode(e.target.value.toUpperCase())} placeholder="Printed next to the consignor" />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ActionBar>
        {missing.length > 0 && (
          <button type="button" onClick={() => setStep(missing[0].step)} className="block w-full text-center text-xs font-medium text-amber-700">
            Still needed: {missing.map((x) => x.label).join(' · ')}
          </button>
        )}
        <div className="flex gap-2.5">
          {step > 0 && <Button variant="secondary" className="shrink-0 px-4" onClick={() => setStep(step - 1)}>Back</Button>}
          {!last && <Button variant={missing.length === 0 ? 'secondary' : 'primary'} className="flex-1" onClick={() => setStep(step + 1)}>Next</Button>}
          {(last || missing.length === 0) && <Button className="flex-1" icon="list" disabled={missing.length > 0} onClick={() => setPreviewing(true)}>{last ? 'Review docket' : 'Review'}</Button>}
        </div>
      </ActionBar>
      {ewayInfoOpen && <EwayInfoSheet onClose={() => setEwayInfoOpen(false)} />}
    </div>
  )
}
