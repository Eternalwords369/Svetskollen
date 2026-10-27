import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { PdfData, PdfRecord } from '../pdf-data'

// Ingen avstavning: ID:n, chargenummer och WPS-referenser ska aldrig brytas.
Font.registerHyphenationCallback((word) => [word])

export type PdfImages = Map<string, { data: Buffer; format: 'jpg' | 'png' }>

const ink = '#17191c'
const muted = '#5d6470'
const line = '#d9dde3'
const soft = '#f4f5f7'
const accent = '#c2410c'

// Status som text och färg. Bakgrunden är en ljus ton av samma färg.
const tone: Record<string, { fg: string; bg: string }> = {
  approved: { fg: '#15803d', bg: '#e7f4ec' },
  resolved: { fg: '#15803d', bg: '#e7f4ec' },
  closed: { fg: ink, bg: '#eceef1' },
  rework: { fg: '#a16207', bg: '#fbf1dc' },
  in_progress: { fg: '#a16207', bg: '#fbf1dc' },
  deviation: { fg: '#b91c1c', bg: '#fbe9e9' },
  open: { fg: '#b91c1c', bg: '#fbe9e9' },
  pending: { fg: muted, bg: '#eceef1' },
}
const toneFor = (key: string) => tone[key] ?? tone.pending

const s = StyleSheet.create({
  // Obs: lineHeight på Page döljer fasta sidfötter i react-pdf 4 – sätt det inte här.
  page: { paddingTop: 76, paddingBottom: 60, paddingHorizontal: 44, fontFamily: 'Helvetica', fontSize: 9, color: ink },
  header: { position: 'absolute', top: 26, left: 44, right: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: line, paddingBottom: 8 },
  logo: { height: 26, maxWidth: 140, objectFit: 'contain' },
  company: { fontSize: 11, fontFamily: 'Helvetica-Bold' },
  small: { fontSize: 8, color: muted },
  footer: { position: 'absolute', bottom: 26, left: 44, right: 44, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5, color: muted, borderTopWidth: 1, borderTopColor: line, paddingTop: 6 },
  eyebrow: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: accent, letterSpacing: 1.2 },
  title: { fontSize: 22, fontFamily: 'Helvetica-Bold', marginTop: 6, lineHeight: 1.2 },
  subtitle: { fontSize: 11, color: muted, marginTop: 4 },
  banner: { marginTop: 18, borderRadius: 4, padding: 12, borderLeftWidth: 4 },
  bannerTitle: { fontSize: 12, fontFamily: 'Helvetica-Bold' },
  bannerText: { marginTop: 3 },
  kpis: { flexDirection: 'row', marginTop: 14, gap: 8 },
  kpi: { flex: 1, borderWidth: 1, borderColor: line, borderRadius: 4, padding: 10 },
  kpiValue: { fontSize: 20, fontFamily: 'Helvetica-Bold' },
  kpiLabel: { marginTop: 2, fontFamily: 'Helvetica-Bold' },
  kpiDetail: { marginTop: 2, fontSize: 8, color: muted },
  h2: { fontSize: 13, fontFamily: 'Helvetica-Bold', marginTop: 20, marginBottom: 8, paddingBottom: 5, borderBottomWidth: 1.5, borderBottomColor: ink },
  h3: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 18, marginBottom: 6 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 16 },
  fact: { width: '50%', flexDirection: 'row', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: line },
  key: { width: 100, color: muted },
  value: { flex: 1, paddingRight: 8 },
  th: { flexDirection: 'row', backgroundColor: soft, paddingVertical: 5, paddingHorizontal: 6, fontFamily: 'Helvetica-Bold', fontSize: 8, color: muted },
  tr: { flexDirection: 'row', paddingVertical: 5, paddingHorizontal: 6, borderBottomWidth: 0.5, borderBottomColor: line },
  colType: { width: 82 },
  colItem: { flex: 1, paddingRight: 8 },
  colStatus: { width: 112 },
  colSign: { width: 110 },
  pill: { alignSelf: 'flex-start', borderRadius: 8, paddingVertical: 2, paddingHorizontal: 6, fontSize: 7.5, fontFamily: 'Helvetica-Bold' },
  record: { borderWidth: 1, borderColor: line, borderRadius: 4, marginBottom: 10 },
  recordHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: soft, paddingVertical: 7, paddingHorizontal: 10, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  recordTitle: { fontFamily: 'Helvetica-Bold', fontSize: 10, flex: 1, paddingRight: 8 },
  recordBody: { paddingHorizontal: 10, paddingTop: 4, paddingBottom: 8 },
  row: { flexDirection: 'row', paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: line },
  rowKey: { width: 130, color: muted },
  photos: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  photo: { width: 120, height: 90, objectFit: 'cover', marginRight: 6, marginBottom: 6, borderRadius: 2 },
  sigs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  sig: { width: 160, marginRight: 12, borderTopWidth: 0.5, borderTopColor: line, paddingTop: 4 },
  sigImage: { height: 34, width: 120, objectFit: 'contain' },
  empty: { color: muted, fontStyle: 'italic', marginBottom: 6 },
  handover: { marginTop: 24, borderWidth: 1, borderColor: ink, borderRadius: 4, padding: 14 },
  signCols: { flexDirection: 'row', gap: 24, marginTop: 14 },
  signCol: { flex: 1 },
  signLine: { borderBottomWidth: 0.75, borderBottomColor: ink, height: 26, marginBottom: 3 },
})

function Pill({ statusKey, children }: { statusKey: string; children: string }) {
  const t = toneFor(statusKey)
  return <Text style={[s.pill, { color: t.fg, backgroundColor: t.bg }]}>{children}</Text>
}

// En post bryts bara över sidor när den har många foton; annars flyttas den hel till nästa sida.
const breaks = (r: PdfRecord, images: PdfImages) => r.photos.filter((p) => images.has(p)).length > 4

function Record({ r, images }: { r: PdfRecord; images: PdfImages }) {
  const photos = r.photos.filter((p) => images.has(p))
  return (
    <View style={s.record} wrap={breaks(r, images)}>
      <View style={s.recordHead} minPresenceAhead={40}>
        <Text style={s.recordTitle}>{r.heading}</Text>
        <Pill statusKey={r.statusKey}>{r.status}</Pill>
      </View>
      <View style={s.recordBody}>
        {r.rows.map(([k, v]) => (
          <View key={k} style={s.row} wrap={false}>
            <Text style={s.rowKey}>{k}</Text>
            <Text style={k === 'Inom WPS' && v.startsWith('Nej') ? [s.value, { color: toneFor('deviation').fg }] : s.value}>{v}</Text>
          </View>
        ))}
        {photos.length > 0 && (
          <View style={s.photos}>
            {photos.map((p) => (
              <Image key={p} style={s.photo} src={images.get(p)!} />
            ))}
          </View>
        )}
        {r.signatures.length > 0 && (
          <View style={s.sigs} wrap={false}>
            {r.signatures.map((sig, i) => (
              <View key={i} style={s.sig}>
                {images.has(sig.imagePath) && <Image style={s.sigImage} src={images.get(sig.imagePath)!} />}
                <Text style={{ fontFamily: 'Helvetica-Bold' }}>{sig.name}</Text>
                <Text style={s.small}>Signerad {sig.signedAt}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  )
}

function Section({ title, records, images, empty }: { title: string; records: PdfRecord[]; images: PdfImages; empty: string }) {
  const [first, ...rest] = records
  // Rubriken hålls ihop med första posten så att den aldrig blir ensam längst ner på en sida.
  return (
    <View>
      <View wrap={first ? breaks(first, images) : false}>
        <Text style={s.h2} minPresenceAhead={80}>
          {title} ({records.length})
        </Text>
        {first ? <Record r={first} images={images} /> : <Text style={s.empty}>{empty}</Text>}
      </View>
      {rest.map((r, i) => (
        <Record key={i} r={r} images={images} />
      ))}
    </View>
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function StatusBanner({ data }: { data: PdfData }) {
  const { pendingControls, openDeviations, activeHotWork } = data.open
  const total = data.materials.length + data.weldReports.length
  const remaining = [
    pendingControls && `${plural(pendingControls, 'kontroll', 'kontroller')} väntar på godkännande`,
    openDeviations && `${plural(openDeviations, 'avvikelse är', 'avvikelser är')} inte avslutade`,
    activeHotWork && `${plural(activeHotWork, 'tillstånd för heta arbeten', 'tillstånd för heta arbeten')} saknar avslutad efterbevakning`,
  ].filter(Boolean) as string[]
  const ready = total > 0 && remaining.length === 0
  const color = ready ? '#15803d' : '#a16207'
  return (
    <View style={[s.banner, { borderLeftColor: color, backgroundColor: ready ? '#e7f4ec' : '#fbf1dc' }]} wrap={false}>
      <Text style={[s.bannerTitle, { color }]}>{ready ? 'Klar för överlämning' : total === 0 ? 'Inga kontroller registrerade' : 'Pågående'}</Text>
      <Text style={s.bannerText}>
        {ready
          ? 'Alla kontroller är godkända och signerade, och inga avvikelser är öppna.'
          : total === 0
            ? 'Rapporten innehåller ännu inga material- eller svetskontroller.'
            : `Återstår: ${remaining.join(', ')}.`}
      </Text>
    </View>
  )
}

function Kpis({ data }: { data: PdfData }) {
  const approved = (rows: PdfRecord[]) => rows.filter((r) => r.statusKey === 'approved').length
  const tiles: [string, string, string][] = [
    [String(data.materials.length), 'Materialkontroller', `${approved(data.materials)} godkända`],
    [String(data.weldReports.length), 'Svetsprotokoll', `${approved(data.weldReports)} godkända`],
    [String(data.deviations.length), 'Avvikelser', `${data.open.openDeviations} öppna`],
  ]
  if (data.hotWorkPermits.length) {
    tiles.push([String(data.hotWorkPermits.length), 'Heta arbeten', `${data.hotWorkPermits.length - data.open.activeHotWork - data.hotWorkPermits.filter((h) => h.statusKey === 'deviation').length} avslutade`])
  }
  return (
    <View style={s.kpis}>
      {tiles.map(([value, label, detail]) => (
        <View key={label} style={s.kpi}>
          <Text style={s.kpiValue}>{value}</Text>
          <Text style={s.kpiLabel}>{label}</Text>
          <Text style={s.kpiDetail}>{detail}</Text>
        </View>
      ))}
    </View>
  )
}

// Spårbarhetsmatris: alla poster på en rad var, med status och vem som signerat.
function Overview({ data }: { data: PdfData }) {
  const rows: [string, PdfRecord][] = [
    ...data.materials.map((r): [string, PdfRecord] => ['Material', r]),
    ...data.weldReports.map((r): [string, PdfRecord] => ['Svets', r]),
    ...data.deviations.map((r): [string, PdfRecord] => ['Avvikelse', r]),
    ...data.hotWorkPermits.map((r): [string, PdfRecord] => ['Heta arbeten', r]),
  ]
  if (!rows.length) return null
  return (
    <View>
      <Text style={s.h3} minPresenceAhead={60}>
        Sammanställning
      </Text>
      <View style={s.th}>
        <Text style={s.colType}>Typ</Text>
        <Text style={s.colItem}>Post</Text>
        <Text style={s.colStatus}>Status</Text>
        <Text style={s.colSign}>Signerad av</Text>
      </View>
      {rows.map(([type, r], i) => (
        <View key={i} style={s.tr} wrap={false}>
          <Text style={[s.colType, { color: muted }]}>{type}</Text>
          <Text style={s.colItem}>{r.heading}</Text>
          <View style={s.colStatus}>
            <Pill statusKey={r.statusKey}>{r.status}</Pill>
          </View>
          <Text style={s.colSign}>{r.signatures.map((x) => x.name).join(', ') || '–'}</Text>
        </View>
      ))}
    </View>
  )
}

function Handover({ data }: { data: PdfData }) {
  const party = (title: string) => (
    <View style={s.signCol}>
      <Text style={{ fontFamily: 'Helvetica-Bold' }}>{title}</Text>
      {['Namnförtydligande', 'Datum', 'Underskrift'].map((label) => (
        <View key={label} style={{ marginTop: 10 }}>
          <View style={s.signLine} />
          <Text style={s.small}>{label}</Text>
        </View>
      ))}
    </View>
  )
  return (
    <View style={s.handover} wrap={false}>
      <Text style={{ fontSize: 12, fontFamily: 'Helvetica-Bold' }}>Slutkontroll och överlämning</Text>
      <Text style={{ marginTop: 4, color: muted }}>
        Egenkontrollen för projekt {data.project.number} är genomförd enligt rapporten ovan. Redovisade avvikelser
        är hanterade eller överenskomna med beställaren.
      </Text>
      <View style={s.signCols}>
        {party(`För ${data.company.name}`)}
        {party(`För ${data.project.customer}`)}
      </View>
    </View>
  )
}

const singleTitle = (data: PdfData) =>
  data.materials.length
    ? 'Materialkontroll'
    : data.weldReports.length
      ? 'Svetsprotokoll'
      : data.deviations.length
        ? 'Avvikelse och åtgärd'
        : 'Tillstånd för heta arbeten'

export function ProjectReport({ data, images }: { data: PdfData; images: PdfImages }) {
  const logo = data.company.logoPath ? images.get(data.company.logoPath) : undefined
  const docTitle = data.single ? singleTitle(data) : 'Egenkontroll'
  const facts: [string, string][] = [
    ['Kund', data.project.customer],
    ['Projektnummer', data.project.number],
    ['Projektstatus', data.project.status],
    ['Projekt skapat', data.project.created],
    ['Rapport skapad', data.generatedAt],
    ['Skapad av', data.generatedBy],
  ]

  return (
    <Document
      title={`${docTitle} ${data.project.number} – ${data.project.title}`}
      author={data.company.name}
      subject={`Dokument-ID ${data.documentId}`}
      creator="Svetskollen"
      language="sv-SE"
    >
      <Page size="A4" style={s.page}>
        <View style={s.header} fixed>
          {logo ? <Image style={s.logo} src={logo} /> : <Text style={s.company}>{data.company.name}</Text>}
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: 'Helvetica-Bold' }}>
              {docTitle} · {data.project.number}
            </Text>
            <Text style={s.small}>
              {data.company.name}
              {data.company.orgNumber ? ` · Org.nr ${data.company.orgNumber}` : ''}
            </Text>
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text>
            Dokument-ID {data.documentId} · Skapad {data.generatedAt}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Sida ${pageNumber} av ${totalPages}`} />
        </View>

        <Text style={s.eyebrow}>{data.single ? docTitle.toUpperCase() : 'EGENKONTROLL – PROJEKTRAPPORT'}</Text>
        <Text style={s.title}>{data.project.title}</Text>
        <Text style={s.subtitle}>
          Projekt {data.project.number} · {data.project.customer}
        </Text>

        {!data.single && (
          <>
            <StatusBanner data={data} />
            <Kpis data={data} />
          </>
        )}

        <View style={s.facts}>
          {facts.map(([k, v]) => (
            <View key={k} style={s.fact}>
              <Text style={s.key}>{k}</Text>
              <Text style={s.value}>{v}</Text>
            </View>
          ))}
          <View style={[s.fact, { width: '100%' }]}>
            <Text style={s.key}>Dokument-ID</Text>
            <Text style={[s.value, { fontFamily: 'Courier' }]}>{data.documentId}</Text>
          </View>
        </View>

        {!data.single && <Overview data={data} />}

        {data.single ? (
          <View style={{ marginTop: 16 }}>
            {[...data.materials, ...data.weldReports, ...data.deviations, ...data.hotWorkPermits].map((r, i) => (
              <Record key={i} r={r} images={images} />
            ))}
          </View>
        ) : (
          <>
            <View break>
              <Section title="Materialkontroller" records={data.materials} images={images} empty="Inga materialkontroller registrerade." />
            </View>
            <Section title="Svetsprotokoll" records={data.weldReports} images={images} empty="Inga svetsprotokoll registrerade." />
            <Section title="Avvikelser och åtgärder" records={data.deviations} images={images} empty="Inga avvikelser registrerade." />
            {data.hotWorkPermits.length > 0 && (
              <Section
                title="Tillstånd för heta arbeten (SBF 2023)"
                records={data.hotWorkPermits}
                images={images}
                empty="Inga tillstånd för heta arbeten registrerade."
              />
            )}
            <Handover data={data} />
          </>
        )}
      </Page>
    </Document>
  )
}
