import { useEffect, useRef, useState } from 'react'
import { buildDocketSheetBody, docketSheetCss, DOCKET_SHEET_WIDTH, DOCKET_SHEET_HEIGHT, COPY_OPTIONS } from './docketSheetHtml.js'

// The physical LT consignment note — one A4 half (210 × 148.5 mm landscape), drawn at its natural
// 1000px width. Same markup/styles as the console's docket (docketSheetHtml.js is a straight copy),
// so the phone preview can never drift from what ops sees and prints.
//   zoom omitted → scaled down to fit the width it's given (a thumbnail of the whole sheet);
//   zoom = number → fixed scale, the sheet scrolls inside its box so it can be read at size.
export default function DocketSheet({ docket, copy = COPY_OPTIONS[0], zoom }) {
  const wrapRef = useRef(null)
  const [fit, setFit] = useState(0.4)

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const measure = () => setFit(Math.min(1, wrap.clientWidth / DOCKET_SHEET_WIDTH))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [])

  const scale = zoom ?? fit
  return (
    <div ref={wrapRef} className={`w-full min-w-0 ${zoom ? 'overflow-auto' : 'overflow-hidden'}`} style={{ contain: 'inline-size' }}>
      <style>{docketSheetCss}</style>
      <div style={{ width: DOCKET_SHEET_WIDTH * scale, height: DOCKET_SHEET_HEIGHT * scale }}>
        <div
          style={{ width: DOCKET_SHEET_WIDTH, transform: `scale(${scale})`, transformOrigin: 'top left' }}
          dangerouslySetInnerHTML={{ __html: buildDocketSheetBody(docket, copy) }}
        />
      </div>
    </div>
  )
}
