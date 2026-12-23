import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { supabase, FUNCTIONS_KEY } from './supabase'

type Profile = { id: string; full_name: string; role: 'client' | 'agent' | 'admin'; is_active: boolean }
type Agent = { user_id: string; agent_number: string; is_available: boolean; profiles: { full_name: string }; platforms: { name: string } | null }
type Conv = { id: string; other: Profile | undefined; last: string | null }
type Msg = { id: string; sender_id: string; body: string; created_at: string }
type Chat = { id: string; name: string }

const time = (d: string) => new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

// Sans SMS : le numéro devient un identifiant interne (non vérifié)
const PHONE_DOMAIN = '@numero.issoufservice.app'
function toEmail(value: string): string | null {
  const v = value.trim()
  if (v.includes('@')) return v.toLowerCase()
  let d = v.replace(/[\s.\-()]/g, '').replace(/^\+/, '').replace(/^00/, '')
  if (!/^\d{8,15}$/.test(d)) return null
  if (d.length === 8) d = '226' + d
  return d + PHONE_DOMAIN
}

async function signupPhone(phone: string, password: string, full_name: string): Promise<string | null> {
  const { error } = await supabase.functions.invoke('signup-numero', {
    body: { phone, password, full_name },
    headers: { Authorization: 'Bearer ' + FUNCTIONS_KEY },
  })
  if (!error) return null
  const detail = await (error as { context?: Response }).context?.json?.().catch(() => null)
  return detail?.error ?? error.message
}

export default function App() {
  const [userId, setUserId] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setUserId(data.session?.user.id ?? null); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUserId(s?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!ready) return <p className="center">Chargement…</p>
  return userId ? <Home userId={userId} /> : <Auth />
}

function Auth() {
  const [signup, setSignup] = useState(false)
  const [name, setName] = useState('')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const email = toEmail(login)
    if (!email) { setInfo('Saisissez un numéro (8 chiffres ou avec indicatif) ou un e-mail.'); return }
    setBusy(true); setInfo('')
    if (signup && email.endsWith(PHONE_DOMAIN)) {
      const failed = await signupPhone(email.split('@')[0], password, name)
      if (failed) { setInfo('Erreur : ' + failed); setBusy(false); return }
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setInfo('Erreur : ' + error.message)
      setBusy(false)
      return
    }
    const { data, error } = signup
      ? await supabase.auth.signUp({ email, password, options: { data: { full_name: name.trim() } } })
      : await supabase.auth.signInWithPassword({ email, password })
    if (error) setInfo('Erreur : ' + error.message)
    else if (signup && !data.session) setInfo('Compte créé. Confirmez votre e-mail puis connectez-vous.')
    setBusy(false)
  }

  return (
    <form className="auth" onSubmit={submit}>
      <h1>ISSOUF SERVICE APK</h1>
      {signup && <input placeholder="Nom complet" value={name} maxLength={80} onChange={e => setName(e.target.value)} required />}
      <input placeholder="Numéro de téléphone ou e-mail" value={login} autoCapitalize="none" onChange={e => setLogin(e.target.value)} required />
      <input type="password" placeholder="Mot de passe" minLength={6} value={password} onChange={e => setPassword(e.target.value)} required />
      <button disabled={busy}>{signup ? 'Créer mon compte' : 'Se connecter'}</button>
      <button type="button" className="link" onClick={() => setSignup(!signup)}>{signup ? "J'ai déjà un compte" : 'Créer un compte'}</button>
      {info && <p role="alert">{info}</p>}
    </form>
  )
}

// Accusé de réception : l'application du destinataire est ouverte et a reçu les messages
async function markDelivered(userId: string) {
  const { data } = await supabase.from('conversations').select('id,last_message_at').not('last_message_at', 'is', null)
  for (const c of data ?? []) {
    await supabase.from('conversation_members').update({ last_delivered_at: c.last_message_at })
      .eq('conversation_id', c.id).eq('user_id', userId)
      .or(`last_delivered_at.is.null,last_delivered_at.lt."${c.last_message_at}"`)
  }
}

function useDelivery(userId: string) {
  useEffect(() => {
    const run = () => { markDelivered(userId) }
    const ch = supabase.channel('delivery')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, run)
      .subscribe(status => { if (status === 'SUBSCRIBED') run() })
    window.addEventListener('online', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      window.removeEventListener('online', run)
      document.removeEventListener('visibilitychange', run)
      supabase.removeChannel(ch)
    }
  }, [userId])
}

function Ticks({ at, delivered, read }: { at: string; delivered: string | null; read: string | null }) {
  const sent = Date.parse(at)
  if (read && Date.parse(read) >= sent) return <span className="ticks read" aria-label="Lu">✓✓</span>
  if (delivered && Date.parse(delivered) >= sent) return <span className="ticks" aria-label="Reçu">✓✓</span>
  return <span className="ticks" aria-label="Envoyé">✓</span>
}

function Home({ userId }: { userId: string }) {
  useDelivery(userId)
  const [tab, setTab] = useState<'messages' | 'agents' | 'profil'>('messages')
  const [me, setMe] = useState<Profile | null>(null)
  const [chat, setChat] = useState<Chat | null>(null)
  const [error, setError] = useState('')

  const loadMe = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('id,full_name,role,is_active').eq('id', userId).single()
    if (error) setError(error.message); else setMe(data as Profile)
  }, [userId])
  useEffect(() => { loadMe() }, [loadMe])

  async function open(other: string, name: string) {
    const { data, error } = await supabase.rpc('start_conversation', { other })
    if (error) setError(error.message); else { setError(''); setChat({ id: data as string, name }) }
  }

  if (!me) return <p className="center">{error || 'Chargement…'}</p>
  if (!me.is_active) return <div className="center"><p>Compte désactivé.</p><button onClick={() => supabase.auth.signOut()}>Se déconnecter</button></div>
  if (chat) return <ChatView chat={chat} userId={userId} onBack={() => setChat(null)} />

  return (
    <div className="screen">
      <header>ISSOUF SERVICE APK</header>
      <main>
        {error && <p role="alert">{error}</p>}
        {tab === 'messages' && <Conversations userId={userId} onOpen={setChat} />}
        {tab === 'agents' && <Agents userId={userId} onOpen={open} />}
        {tab === 'profil' && <ProfileView me={me} onSaved={loadMe} />}
      </main>
      <nav>
        {(['messages', 'agents', 'profil'] as const).map(t => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t.toUpperCase()}</button>
        ))}
      </nav>
    </div>
  )
}

function Conversations({ userId, onOpen }: { userId: string; onOpen: (c: Chat) => void }) {
  const [list, setList] = useState<Conv[] | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('conversations').select('id,user_a,user_b,last_message_at').order('last_message_at', { ascending: false, nullsFirst: false })
    const rows = data ?? []
    const ids = rows.map(r => (r.user_a === userId ? r.user_b : r.user_a))
    const { data: people } = await supabase.from('profiles').select('id,full_name,role,is_active').in('id', ids)
    setList(rows.map((r, i) => ({ id: r.id, last: r.last_message_at, other: (people as Profile[] | null)?.find(p => p.id === ids[i]) })))
  }, [userId])

  useEffect(() => {
    load()
    const ch = supabase.channel('list').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  if (!list) return <p>Chargement…</p>
  if (!list.length) return <p>Aucune conversation. Ouvrez l'onglet Agents pour commencer.</p>
  return <>{list.map(c => (
    <button key={c.id} className="row" onClick={() => onOpen({ id: c.id, name: c.other?.full_name || 'Utilisateur' })}>
      <b>{c.other?.full_name || 'Utilisateur'}</b>
      <small>{c.other?.role === 'agent' ? 'Agent' : 'Client'}{c.last ? ' · ' + time(c.last) : ''}</small>
    </button>
  ))}</>
}

function Agents({ userId, onOpen }: { userId: string; onOpen: (id: string, name: string) => void }) {
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    supabase.from('agents').select('user_id,agent_number,is_available,profiles(full_name),platforms(name)')
      .then(({ data }) => setAgents((data ?? []) as unknown as Agent[]))
  }, [])

  if (!agents) return <p>Chargement…</p>
  const shown = agents.filter(a => a.user_id !== userId && `${a.profiles?.full_name} ${a.agent_number}`.toLowerCase().includes(q.toLowerCase()))
  return <>
    <input placeholder="Rechercher un agent" value={q} onChange={e => setQ(e.target.value)} />
    {!shown.length && <p>Aucun agent.</p>}
    {shown.map(a => (
      <button key={a.user_id} className="row" onClick={() => onOpen(a.user_id, a.profiles.full_name)}>
        <b>{a.profiles?.full_name}</b>
        <small>{a.agent_number} · {a.platforms?.name ?? 'Sans catégorie'} · {a.is_available ? 'Disponible' : 'Indisponible'}</small>
      </button>
    ))}
  </>
}

function ProfileView({ me, onSaved }: { me: Profile; onSaved: () => void }) {
  const [name, setName] = useState(me.full_name)
  const [available, setAvailable] = useState(false)
  const [info, setInfo] = useState('')

  useEffect(() => {
    if (me.role === 'agent') supabase.from('agents').select('is_available').eq('user_id', me.id).single()
      .then(({ data }) => setAvailable(!!data?.is_available))
  }, [me])

  async function save() {
    const { error } = await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', me.id)
    setInfo(error ? error.message : 'Enregistré')
    if (!error) onSaved()
  }
  async function toggle() {
    const { error } = await supabase.from('agents').update({ is_available: !available }).eq('user_id', me.id)
    if (error) setInfo(error.message); else setAvailable(!available)
  }

  return <div className="auth">
    <input value={name} maxLength={80} onChange={e => setName(e.target.value)} />
    <button onClick={save}>Enregistrer</button>
    {me.role === 'agent' && <button onClick={toggle}>{available ? 'Disponible (toucher pour changer)' : 'Indisponible (toucher pour changer)'}</button>}
    <button className="link" onClick={() => supabase.auth.signOut()}>Se déconnecter</button>
    {info && <p>{info}</p>}
  </div>
}

function ChatView({ chat, userId, onBack }: { chat: Chat; userId: string; onBack: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<{ body: string; uid: string } | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const [receipt, setReceipt] = useState<{ last_delivered_at: string | null; last_read_at: string | null }>({ last_delivered_at: null, last_read_at: null })

  const loadReceipt = useCallback(async () => {
    const { data } = await supabase.from('conversation_members').select('last_delivered_at,last_read_at')
      .eq('conversation_id', chat.id).neq('user_id', userId).maybeSingle()
    if (data) setReceipt(data)
  }, [chat.id, userId])

  useEffect(() => {
    const ch = supabase.channel('receipt-' + chat.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${chat.id}` }, loadReceipt)
      .subscribe(status => { if (status === 'SUBSCRIBED') loadReceipt() })
    return () => { supabase.removeChannel(ch) }
  }, [chat.id, loadReceipt])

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

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('messages').select('id,sender_id,body,created_at')
      .eq('conversation_id', chat.id).order('created_at', { ascending: false }).limit(100)
    if (error) setError(error.message); else setMsgs((data as Msg[]).reverse())
  }, [chat.id])

  useEffect(() => {
    const ch = supabase.channel('chat-' + chat.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${chat.id}` }, load)
      .subscribe(status => { if (status === 'SUBSCRIBED') load() })
    load()
    window.addEventListener('online', load)
    return () => { window.removeEventListener('online', load); supabase.removeChannel(ch) }
  }, [chat.id, load])

  useEffect(() => { end.current?.scrollIntoView() }, [msgs])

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

  return (
    <div className="screen">
      <header><button onClick={onBack}>←</button> {chat.name}</header>
      <main className="chat">
        {msgs.map(m => <div key={m.id} className={'bubble' + (m.sender_id === userId ? ' mine' : '')}>{m.body}<small>{time(m.created_at)}{m.sender_id === userId && <Ticks at={m.created_at} delivered={receipt.last_delivered_at} read={receipt.last_read_at} />}</small></div>)}
        <div ref={end} />
      </main>
      {error && <p role="alert">{error}</p>}
      <form className="composer" onSubmit={send}>
        <input placeholder="Message" value={text} maxLength={4000} onChange={e => setText(e.target.value)} />
        <button disabled={busy}>Envoyer</button>
      </form>
    </div>
  )
}
