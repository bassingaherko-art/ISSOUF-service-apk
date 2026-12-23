import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { shrink, safeName, signedUrls } from './files'
import { time } from './time'

type Status = { id: string; author_id: string; kind: string; body: string | null; media_path: string | null; created_at: string; expires_at: string; profiles: { full_name: string } | null; status_views: { viewer_id: string }[] }
const LABELS: Record<string, string> = { text: 'Texte', image: 'Image', video: 'Vidéo', pronostic: 'Pronostic', coupon: 'Coupon', info: 'Information' }
const isVideo = (p: string) => /\.(mp4|webm|mov|3gp|m4v)$/i.test(p)

export default function Statuses({ userId, admin = false }: { userId: string; admin?: boolean }) {
  const [list, setList] = useState<Status[] | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [canPublish, setCanPublish] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('statuses')
      .select('id,author_id,kind,body,media_path,created_at,expires_at,profiles!statuses_author_id_fkey(full_name),status_views(viewer_id)')
      .order('created_at', { ascending: false }).limit(50)
    if (error) return setError(error.message)
    const rows = data as unknown as Status[]
    setList(rows)
    const fresh = await signedUrls('statuses', rows.flatMap(r => r.media_path ? [r.media_path] : []))
    setUrls(old => ({ ...fresh, ...old }))
    // Enregistre les vues
    const unseen = rows.filter(r => !admin && r.author_id !== userId && !r.status_views.some(v => v.viewer_id === userId))
    for (const r of unseen) await supabase.from('status_views').insert({ status_id: r.id, viewer_id: userId })
  }, [userId, admin])

  useEffect(() => {
    load()
    supabase.from('agents').select('can_publish').eq('user_id', userId).maybeSingle().then(({ data }) => setCanPublish(!!data?.can_publish))
    const ch = supabase.channel('statuses').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'statuses' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load, userId])

  async function remove(s: Status) {
    if (!window.confirm('Supprimer cette publication ?')) return
    if (s.media_path) await supabase.storage.from('statuses').remove([s.media_path])
    const { error } = await supabase.from('statuses').delete().eq('id', s.id)
    if (error) setError(error.message); else load()
  }

  return <>
    {error && <p role="alert">{error}</p>}
    {canPublish && !admin && <Publish userId={userId} onDone={load} />}
    {!list ? <p>Chargement…</p> : !list.length ? <p>Aucune publication pour le moment.</p> : list.map(s => (
      <article key={s.id} className="status">
        <b>{s.profiles?.full_name ?? 'Agent'}</b>
        <small>{time(s.created_at)} · {LABELS[s.kind]}{admin && Date.parse(s.expires_at) < Date.now() ? ' · expiré' : ''}</small>
        {s.body && <p>{s.body}</p>}
        {s.media_path && urls[s.media_path] && (isVideo(s.media_path)
          ? <video controls preload="metadata" src={urls[s.media_path]} />
          : <img src={urls[s.media_path]} alt="" />)}
        {s.kind === 'pronostic' && <small>⚠️ Aucun gain n'est garanti.</small>}
        {(s.author_id === userId || admin) && <small>{s.status_views.length} vue(s) <button className="danger" onClick={() => remove(s)}>Supprimer</button></small>}
      </article>
    ))}
  </>
}

function Publish({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [kind, setKind] = useState('text')
  const [body, setBody] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!body.trim() && !file) return setInfo('Écrivez un texte ou choisissez une image ou une vidéo.')
    setBusy(true); setInfo('')
    let media_path: string | null = null
    if (file) {
      if (!/^(image|video)\//.test(file.type)) { setBusy(false); return setInfo('Image ou vidéo uniquement.') }
      const small = await shrink(file)
      if (small.size > 20 * 1024 * 1024) { setBusy(false); return setInfo('Fichier trop gros (20 Mo maximum).') }
      media_path = `${userId}/${safeName(small.name)}`
      const up = await supabase.storage.from('statuses').upload(media_path, small, { contentType: small.type })
      if (up.error) { setBusy(false); return setInfo(up.error.message) }
    }
    const { error } = await supabase.from('statuses').insert({ author_id: userId, kind, body: body.trim() || null, media_path })
    if (error) setInfo(error.message)
    else { setBody(''); setFile(null); setRound(round + 1); onDone() }
    setBusy(false)
  }

  return (
    <form className="auth" onSubmit={submit}>
      <select value={kind} onChange={e => setKind(e.target.value)}>
        {Object.entries(LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <textarea placeholder="Votre texte" maxLength={2000} value={body} onChange={e => setBody(e.target.value)} />
      <input key={round} type="file" accept="image/*,video/*" onChange={e => setFile(e.target.files?.[0] ?? null)} />
      <button disabled={busy}>{busy ? 'Publication…' : 'Publier (24 h)'}</button>
      {info && <p role="alert">{info}</p>}
    </form>
  )
}
