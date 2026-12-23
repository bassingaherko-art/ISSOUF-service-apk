import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { shrink, safeName, signedUrls } from './files'
import { time } from './time'
import Icon from './Icon'
import Avatar from './Avatar'
import type { StartCall } from './Calls'

export type Chat = { id: string; name: string; peerId?: string }
type Attachment = { storage_path: string; file_name: string }
type Msg = { deleted_at: string | null; id: string; sender_id: string; kind: string; body: string | null; created_at: string; message_attachments: Attachment[] }

function Ticks({ at, delivered, read }: { at: string; delivered: string | null; read: string | null }) {
  const sent = Date.parse(at)
  if (read && Date.parse(read) >= sent) return <span className="ticks read" aria-label="Lu">✓✓</span>
  if (delivered && Date.parse(delivered) >= sent) return <span className="ticks" aria-label="Reçu">✓✓</span>
  return <span className="ticks" aria-label="Envoyé">✓</span>
}

export default function ChatView({ chat, userId, onBack, onCall }: { chat: Chat; userId: string; onBack: () => void; onCall: StartCall }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const [draft, setDraft] = useState<{ file: File; kind: 'image' | 'document' | 'voice'; url: string } | null>(null)
  const [emojis, setEmojis] = useState(false)
  const [isAgent, setIsAgent] = useState(false)
  const [selected, setSelected] = useState('')
  const [menu, setMenu] = useState(false)
  const [peer, setPeer] = useState<{ avatar_path: string | null; hasStatus: boolean }>({ avatar_path: null, hasStatus: false })

  useEffect(() => {
    const id = chat.peerId
    if (!id) return
    Promise.all([
      supabase.from('profiles').select('avatar_path').eq('id', id).maybeSingle(),
      supabase.from('statuses').select('id').eq('author_id', id).gt('expires_at', new Date().toISOString()).limit(1),
    ]).then(([p, s]) => setPeer({ avatar_path: p.data?.avatar_path ?? null, hasStatus: !!s.data?.length }))
  }, [chat.peerId])

  async function removeChat() {
    setMenu(false)
    if (!window.confirm('Supprimer cette discussion de votre liste ?')) return
    const now = new Date().toISOString()
    const { error } = await supabase.from('conversation_members').update({ hidden_at: now, cleared_at: now, last_read_at: now }).eq('conversation_id', chat.id).eq('user_id', userId)
    if (error) setError(error.message); else onBack()
  }
  const pending = useRef<{ body: string; uid: string } | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const cancelled = useRef(false)
  const end = useRef<HTMLDivElement>(null)
  const [receipt, setReceipt] = useState<{ last_delivered_at: string | null; last_read_at: string | null }>({ last_delivered_at: null, last_read_at: null })

  const load = useCallback(async () => {
    const { data: mine } = await supabase.from('conversation_members').select('cleared_at').eq('conversation_id', chat.id).eq('user_id', userId).maybeSingle()
    const { data, error } = await supabase.from('messages').select('id,sender_id,kind,body,created_at,deleted_at,message_attachments(storage_path,file_name)')
      .eq('conversation_id', chat.id).gt('created_at', mine?.cleared_at ?? '1970-01-01').order('created_at', { ascending: false }).limit(100)
    if (error) return setError(error.message)
    const list = (data as unknown as Msg[]).reverse()
    setMsgs(list)
    const fresh = await signedUrls('attachments', list.flatMap(m => m.message_attachments.map(a => a.storage_path)))
    // Conserve les liens déjà chargés pour ne pas couper un vocal en cours d'écoute
    setUrls(old => ({ ...fresh, ...old }))
  }, [chat.id, userId])

  useEffect(() => {
    supabase.from('profiles').select('role').eq('id', userId).single().then(({ data }) => setIsAgent(data?.role === 'agent'))
  }, [userId])

  const loadReceipt = useCallback(async () => {
    const { data } = await supabase.from('conversation_members').select('last_delivered_at,last_read_at')
      .eq('conversation_id', chat.id).neq('user_id', userId).maybeSingle()
    if (data) setReceipt(data)
  }, [chat.id, userId])

  useEffect(() => {
    const ch = supabase.channel('chat-' + chat.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${chat.id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${chat.id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${chat.id}` }, loadReceipt)
      .subscribe(status => { if (status === 'SUBSCRIBED') { load(); loadReceipt() } })
    load()
    window.addEventListener('online', load)
    return () => {
      window.removeEventListener('online', load)
      supabase.removeChannel(ch)
      if (recorder.current?.state === 'recording') { cancelled.current = true; recorder.current.stop() }
    }
  }, [chat.id, load, loadReceipt])

  useEffect(() => { end.current?.scrollIntoView() }, [msgs, urls])
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.url) }, [draft])

  // Aperçu : rien n'est envoyé avant confirmation
  const preview = (file: File, kind: 'image' | 'document' | 'voice') => { setError(''); setDraft({ file, kind, url: URL.createObjectURL(file) }) }

  // Marque comme lu seulement si la discussion est réellement à l'écran
  useEffect(() => {
    const mark = () => {
      const last = [...msgs].reverse().find(m => m.sender_id !== userId)
      if (!last || document.visibilityState !== 'visible') return
      supabase.from('conversation_members').update({ last_read_at: last.created_at, last_delivered_at: last.created_at })
        .eq('conversation_id', chat.id).eq('user_id', userId).then(() => {})
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [msgs, chat.id, userId])

  async function send(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    // Même identifiant en cas de nouvel essai : évite les doublons
    if (pending.current?.body !== body) pending.current = { body, uid: crypto.randomUUID() }
    const { error } = await supabase.from('messages').insert({ conversation_id: chat.id, sender_id: userId, client_uid: pending.current.uid, body })
    if (error && error.code !== '23505') setError('Message non envoyé. Réessayez. (' + error.message + ')')
    else { pending.current = null; setText(''); setError(''); load() }
    setBusy(false)
  }

  async function sendFile(file: File, kind: 'image' | 'document' | 'voice') {
    if (file.size > 10 * 1024 * 1024) return setError('Fichier trop gros (10 Mo maximum).')
    if (!file.size) return setError('Fichier vide.')
    setBusy(true); setError('')
    const path = `${chat.id}/${safeName(file.name)}`
    const type = file.type.split(';')[0] || 'application/octet-stream'
    const up = await supabase.storage.from('attachments').upload(path, file, { contentType: type })
    const res = up.error ? up : await supabase.rpc('send_file', { conv: chat.id, uid: crypto.randomUUID(), file_kind: kind, path, file_name: file.name, mime: type, size: file.size })
    if (res.error) setError('Envoi impossible : ' + res.error.message)
    else { setDraft(null); await load() }
    setBusy(false)
  }

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const image = /^image\/(jpeg|png|webp|gif)$/.test(file.type)
    preview(image ? await shrink(file) : file, image ? 'image' : 'document')
  }

  async function toggleRecord() {
    if (recording) return recorder.current?.stop()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const parts: Blob[] = []
      cancelled.current = false
      rec.ondataavailable = e => parts.push(e.data)
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        setRecording(false)
        if (cancelled.current) return
        const type = rec.mimeType.split(';')[0] || 'audio/webm'
        preview(new File(parts, 'vocal.' + (type.includes('mp4') ? 'm4a' : 'webm'), { type }), 'voice')
      }
      recorder.current = rec
      rec.start()
      setRecording(true); setError('')
    } catch { setError('Micro indisponible. Autorisez le micro pour l\'application.') }
  }

  async function remove(id: string) {
    if (!window.confirm('Supprimer ce message pour les deux personnes ? Action définitive.')) return
    const { data: path, error } = await supabase.rpc('delete_message', { msg: id })
    if (error) return setError(error.message)
    if (path) await supabase.storage.from('attachments').remove([path as string])
    setSelected(''); load()
  }

  function content(m: Msg) {
    if (m.deleted_at) return <i className="gone">🚫 Message supprimé</i>
    const a = m.message_attachments[0]
    if (!a) return m.body
    const url = urls[a.storage_path]
    if (!url) return 'Chargement du fichier…'
    if (m.kind === 'image') return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={a.file_name} /></a>
    if (m.kind === 'voice') return <audio controls preload="metadata" src={url} />
    return <a href={url} target="_blank" rel="noreferrer">📄 {a.file_name}</a>
  }

  return (
    <div className="screen">
      <header className="chathead">
        <button onClick={onBack} aria-label="Retour">←</button>
        <span className={peer.hasStatus ? 'ring on' : 'ring'}><Avatar name={chat.name} path={peer.avatar_path} size={40} /></span>
        <span className="grow title">{chat.name}</span>
        {chat.peerId && <>
          <button onClick={() => onCall(chat.peerId!, chat.name, 'video')} aria-label="Appel vidéo"><Icon name="video" /></button>
          <button onClick={() => onCall(chat.peerId!, chat.name, 'audio')} aria-label="Appel audio"><Icon name="appels" /></button>
        </>}
        {isAgent && <button onClick={() => setMenu(!menu)} aria-label="Plus d'options">⋮</button>}
        {menu && <div className="menu"><button className="plain" onClick={removeChat}>Supprimer la discussion</button></div>}
      </header>
      <main className="chat">
        {msgs.map(m => <div key={m.id} className={'bubble' + (m.sender_id === userId ? ' mine' : '')} onClick={() => isAgent && !m.deleted_at && setSelected(selected === m.id ? '' : m.id)}>{content(m)}{selected === m.id && !m.deleted_at && <button type="button" className="danger del" onClick={e => { e.stopPropagation(); remove(m.id) }}>Supprimer</button>}<small>{time(m.created_at)}{m.sender_id === userId && <Ticks at={m.created_at} delivered={receipt.last_delivered_at} read={receipt.last_read_at} />}</small></div>)}
        <div ref={end} />
      </main>
      {error && <p role="alert">{error}</p>}
      {draft && <div className="draft">
        {draft.kind === 'image' && <img src={draft.url} alt="Aperçu" />}
        {draft.kind === 'voice' && <audio controls src={draft.url} />}
        {draft.kind === 'document' && <p>📄 {draft.file.name} ({Math.ceil(draft.file.size / 1024)} Ko)</p>}
        <div>
          <button type="button" className="danger" disabled={busy} onClick={() => setDraft(null)}>Supprimer</button>
          <button type="button" disabled={busy} onClick={() => sendFile(draft.file, draft.kind)}>{busy ? 'Envoi…' : 'Envoyer'}</button>
        </div>
      </div>}
      {emojis && !draft && <div className="emojis">
        {['😀','😂','😊','😍','😎','🤔','😢','😡','👍','👎','🙏','👏','🤝','💪','❤️','🔥','✅','❌','💰','⚽','🎉','📞'].map(x =>
          <button key={x} type="button" className="plain" onClick={() => setText(t => t + x)}>{x}</button>)}
      </div>}
      {!draft && <form className="composer" onSubmit={send}>
        <div className="pill">
          {recording
            ? <><span className="rec">● Enregistrement…</span><button type="button" className="tool" onClick={() => { cancelled.current = true; recorder.current?.stop() }}>Annuler</button></>
            : <>
              <button type="button" className="tool" onClick={() => setEmojis(!emojis)} aria-label="Émojis"><Icon name="emoji" /></button>
              <input placeholder={busy ? 'Envoi…' : 'Message'} value={text} maxLength={4000} onChange={e => setText(e.target.value)} />
              <label className="tool" aria-label="Joindre un fichier"><Icon name="trombone" /><input type="file" hidden disabled={busy} onChange={pick} /></label>
              {!text.trim() && <label className="tool" aria-label="Prendre une photo"><Icon name="photo" /><input type="file" hidden accept="image/*" capture="environment" disabled={busy} onChange={pick} /></label>}
            </>}
        </div>
        {text.trim()
          ? <button className="fab" disabled={busy} aria-label="Envoyer"><Icon name="envoyer" /></button>
          : <button type="button" className="fab" disabled={busy} onClick={toggleRecord} aria-label={recording ? 'Terminer et écouter' : 'Message vocal'}><Icon name={recording ? 'stop' : 'micro'} /></button>}
      </form>}
    </div>
  )
}
