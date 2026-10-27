import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { PdfData, PdfRecord } from '../pdf-data'

// Ingen avstavning: ID:n, chargenummer och WPS-referenser ska aldrig brytas.
Font.registerHyphenationCallback((word) => [word])

export type PdfImages = Map<string, { data: Buffer; format: 'jpg' | 'png' }>

const ink = '#17191c'
const muted = '#5d6470'
const line = '#d9dde3'
const tone: Record<string, string> = {
  approved: '#15803d',
  resolved: '#15803d',
  closed: '#17191c',
  rework: '#a16207',
  in_progress: '#a16207',
  deviation: '#b91c1c',
  open: '#b91c1c',
  pending: '#5d6470',
}

const s = StyleSheet.create({
  // Obs: lineHeight på Page döljer fasta sidfötter i react-pdf 4 – sätt det inte här.
  page: { paddingTop: 72, paddingBottom: 56, paddingHorizontal: 40, fontFamily: 'Helvetica', fontSize: 9, color: ink },
  header: { position: 'absolute', top: 24, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: line, paddingBottom: 8 },
  logo: { height: 28, maxWidth: 140, objectFit: 'contain' },
  company: { fontSize: 11, fontFamily: 'Helvetica-Bold' },
  small: { fontSize: 8, color: muted },
  footer: { position: 'absolute', bottom: 24, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5, color: muted, borderTopWidth: 1, borderTopColor: line, paddingTop: 6 },
  title: { fontSize: 18, fontFamily: 'Helvetica-Bold', marginTop: 2, marginBottom: 4 },
  h2: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginTop: 18, marginBottom: 8, paddingBottom: 4, borderBottomWidth: 1.5, borderBottomColor: ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  cell: { width: '50%', flexDirection: 'row', paddingVertical: 2 },
  key: { width: 110, color: muted },
  value: { flex: 1 },
  record: { borderWidth: 1, borderColor: line, borderRadius: 3, padding: 10, marginBottom: 8 },
  recordHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  recordTitle: { fontFamily: 'Helvetica-Bold', fontSize: 10, flex: 1, paddingRight: 8 },
  status: { fontFamily: 'Helvetica-Bold', fontSize: 8.5 },
  row: { flexDirection: 'row', paddingVertical: 2 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  photo: { width: 120, height: 90, objectFit: 'cover', marginRight: 6, marginBottom: 6, borderRadius: 2 },
  sigs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, borderTopWidth: 1, borderTopColor: line, paddingTop: 6 },
  sig: { width: 160, marginRight: 12 },
  sigImage: { height: 36, width: 120, objectFit: 'contain' },
  empty: { color: muted, fontStyle: 'italic', marginBottom: 6 },
})

// En post bryts bara över sidor när den har många foton; annars flyttas den hel till nästa sida.
const breaks = (r: PdfRecord, images: PdfImages) => r.photos.filter((p) => images.has(p)).length > 4

function Record({ r, images }: { r: PdfRecord; images: PdfImages }) {
  const photos = r.photos.filter((p) => images.has(p))
  return (
    <View style={s.record} wrap={breaks(r, images)}>
      <View style={s.recordHead} minPresenceAhead={40}>
        <Text style={s.recordTitle}>{r.heading}</Text>
        <Text style={[s.status, { color: tone[r.statusKey] ?? ink }]}>{r.status}</Text>
      </View>
      {r.rows.map(([k, v]) => (
        <View key={k} style={s.row}>
          <Text style={s.key}>{k}</Text>
          <Text style={s.value}>{v}</Text>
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

export function ProjectReport({ data, images }: { data: PdfData; images: PdfImages }) {
  const logo = data.company.logoPath ? images.get(data.company.logoPath) : undefined
  return (
    <Document
      title={`Egenkontroll ${data.project.number} – ${data.project.title}`}
      author={data.company.name}
      subject={`Dokument-ID ${data.documentId}`}
      creator="Svetskollen"
      language="sv-SE"
    >
      <Page size="A4" style={s.page}>
        <View style={s.header} fixed>
          {logo ? <Image style={s.logo} src={logo} /> : <Text style={s.company}>{data.company.name}</Text>}
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontFamily: 'Helvetica-Bold' }}>{data.company.name}</Text>
            {data.company.orgNumber && <Text style={s.small}>Org.nr {data.company.orgNumber}</Text>}
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text>
            {data.project.number} · Dokument-ID {data.documentId} · Genererad {data.generatedAt}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Sida ${pageNumber} av ${totalPages}`} />
        </View>

        <Text style={s.small}>EGENKONTROLL – PROJEKTRAPPORT</Text>
        <Text style={s.title}>
          {data.project.number} · {data.project.title}
        </Text>

        <View style={s.grid}>
          {[
            ['Kund', data.project.customer],
            ['Projektstatus', data.project.status],
            ['Projekt skapat', data.project.created],
            ['Genererad', data.generatedAt],
            ['Genererad av', data.generatedBy],
            ...data.summary,
          ].map(([k, v]) => (
            <View key={k} style={s.cell}>
              <Text style={s.key}>{k}</Text>
              <Text style={s.value}>{v}</Text>
            </View>
          ))}
          <View style={[s.cell, { width: '100%' }]}>
            <Text style={s.key}>Dokument-ID</Text>
            <Text style={[s.value, { fontFamily: 'Courier' }]}>{data.documentId}</Text>
          </View>
        </View>

        <Section title="Materialkontroller" records={data.materials} images={images} empty="Inga materialkontroller registrerade." />
        <Section title="Svetsprotokoll" records={data.weldReports} images={images} empty="Inga svetsprotokoll registrerade." />
        <Section title="Avvikelser och åtgärder" records={data.deviations} images={images} empty="Inga avvikelser registrerade." />
        {data.hotWorkPermits.length > 0 && (
          <Section
            title="Heta Arbeten-tillstånd (SBF 2023)"
            records={data.hotWorkPermits}
            images={images}
            empty="Inga Heta Arbeten-tillstånd registrerade."
          />
        )}
      </Page>
    </Document>
  )
}
