import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase, FUNCTIONS_KEY } from './supabase'
import { toEmail, PHONE_DOMAIN } from './phone'
import Admin from './Admin'
import ChangePassword from './Password'
import ChatView, { Chat } from './Chat'
import Statuses from './Statuses'
import NewClient from './NewClient'
import { time } from './time'
import Accueil, { AgentCard, useAgents, OpenChat } from './Home'
import { useCalls, CallHistory, StartCall } from './Calls'
import Avatar from './Avatar'
import Icon from './Icon'
import Wallpaper from './Wallpaper'
import { RecoveryEmail, Forgot } from './Recovery'
import { shrink, safeName } from './files'

type Profile = { id: string; full_name: string; avatar_path: string | null; role: 'client' | 'agent' | 'admin'; is_active: boolean }
type Conv = { id: string; other: Profile | undefined; last: string | null }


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
  const [show, setShow] = useState(false)
  const [forgot, setForgot] = useState(false)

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

  if (forgot) return <Forgot onBack={() => setForgot(false)} />

  return (
    <form className="auth" onSubmit={submit}>
      <img className="logo" src="./logo.png" alt="ISSOUF SERVICE, rapide, fiable et sécurisé" />
      {signup && <input placeholder="Nom complet" value={name} maxLength={80} onChange={e => setName(e.target.value)} required />}
      <input placeholder="Numéro de téléphone ou e-mail" value={login} autoCapitalize="none" onChange={e => setLogin(e.target.value)} required />
      <input type={show ? 'text' : 'password'} placeholder="Mot de passe" autoCapitalize="none" minLength={6} value={password} onChange={e => setPassword(e.target.value)} required />
      <label><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Afficher le mot de passe</label>
      <button disabled={busy}>{signup ? 'Créer mon compte' : 'Se connecter'}</button>
      <button type="button" className="link" onClick={() => setSignup(!signup)}>{signup ? "J'ai déjà un compte" : 'Créer un compte'}</button>
      {!signup && <button type="button" className="link" onClick={() => setForgot(true)}>Mot de passe oublié ?</button>}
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

function Home({ userId }: { userId: string }) {
  useDelivery(userId)
  const [tab, setTab] = useState<'accueil' | 'messages' | 'agents' | 'statuts' | 'appels' | 'profil'>('accueil')
  const calls = useCalls(userId)
  const [me, setMe] = useState<Profile | null>(null)
  const [chat, setChat] = useState<Chat | null>(null)
  const [error, setError] = useState('')

  const loadMe = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('id,full_name,avatar_path,role,is_active').eq('id', userId).single()
    if (error) setError(error.message); else setMe(data as Profile)
  }, [userId])
  useEffect(() => { loadMe() }, [loadMe])

  async function open(other: string, name: string) {
    const { data, error } = await supabase.rpc('start_conversation', { other })
    if (error) setError(error.message); else { setError(''); setChat({ id: data as string, name, peerId: other }) }
  }

  if (!me) return <p className="center">{error || 'Chargement…'}</p>
  if (!me.is_active) return <div className="center"><p>Compte désactivé.</p><button onClick={() => supabase.auth.signOut()}>Se déconnecter</button></div>
  if (me.role === 'admin') return <Admin />
  if (chat) return <><ChatView chat={chat} userId={userId} onBack={() => setChat(null)} onCall={calls.start} />{calls.view}</>

  return (
    <div className="screen">
      <header><img src="./icon.png" alt="" /><span>ISSOUF <em>SERVICE</em></span></header>
      <main>
        {(tab === 'agents' || tab === 'statuts' || tab === 'profil') && <Wallpaper name={tab} />}
        {error && <p role="alert">{error}</p>}
        {tab === 'accueil' && <Accueil userId={userId} name={me.full_name} onOpen={open} onCall={calls.start} go={setTab} />}
        {tab === 'appels' && <CallHistory userId={userId} onCall={calls.start} />}
        {tab === 'messages' && <Conversations userId={userId} onOpen={setChat} />}
        {tab === 'agents' && <Agents userId={userId} onOpen={open} onCall={calls.start} />}
        {tab === 'statuts' && <Statuses userId={userId} />}
        {tab === 'profil' && <ProfileView me={me} onSaved={loadMe} />}
      </main>
      <nav>
        {(['accueil', 'messages', 'agents', 'statuts', 'appels', 'profil'] as const).map(t => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}><Icon name={t} />{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </nav>
      {calls.view}
    </div>
  )
}

function Conversations({ userId, onOpen }: { userId: string; onOpen: (c: Chat) => void }) {
  const [list, setList] = useState<Conv[] | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('conversations').select('id,user_a,user_b,last_message_at').order('last_message_at', { ascending: false, nullsFirst: false })
    const rows = data ?? []
    const ids = rows.map(r => (r.user_a === userId ? r.user_b : r.user_a))
    const { data: people } = await supabase.from('profiles').select('id,full_name,avatar_path,role,is_active').in('id', ids)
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
    <button key={c.id} className="item plain" onClick={() => onOpen({ id: c.id, name: c.other?.full_name || 'Utilisateur', peerId: c.other?.id })}>
      <Avatar name={c.other?.full_name || '?'} path={c.other?.avatar_path} />
      <span>
        <b>{c.other?.full_name || 'Utilisateur'}</b>
        <small>{c.other?.role === 'agent' ? 'Agent' : 'Client'}{c.last ? ' · ' + time(c.last) : ''}</small>
      </span>
    </button>
  ))}</>
}

function Agents({ userId, onOpen, onCall }: { userId: string; onOpen: OpenChat; onCall: StartCall }) {
  const agents = useAgents(userId)
  const [q, setQ] = useState('')
  if (!agents) return <p>Chargement…</p>
  const shown = agents.filter(a => `${a.profiles.full_name} ${a.agent_number}`.toLowerCase().includes(q.toLowerCase()))
  return <>
    <input className="search" placeholder="Rechercher un agent" value={q} onChange={e => setQ(e.target.value)} />
    {!shown.length && <p>Aucun agent.</p>}
    {shown.map(a => <AgentCard key={a.user_id} agent={a} onOpen={onOpen} onCall={onCall} />)}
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

  async function photo(file: File | undefined) {
    if (!file) return
    const small = await shrink(file)
    const path = `${me.id}/${safeName(small.name)}`
    const up = await supabase.storage.from('avatars').upload(path, small, { contentType: small.type })
    const res = up.error ? up : await supabase.from('profiles').update({ avatar_path: path }).eq('id', me.id)
    setInfo(res.error ? res.error.message : 'Photo enregistrée')
    if (!res.error) onSaved()
  }

  return <div className="auth">
    <div className="photo"><Avatar name={me.full_name || '?'} path={me.avatar_path} size={96} />
      <label className="link">Changer ma photo<input type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={e => photo(e.target.files?.[0])} /></label></div>
    <input value={name} maxLength={80} onChange={e => setName(e.target.value)} />
    <button onClick={save}>Enregistrer</button>
    {me.role === 'agent' && <button onClick={toggle}>{available ? 'Disponible (toucher pour changer)' : 'Indisponible (toucher pour changer)'}</button>}
    {me.role === 'agent' && <NewClient />}
    <RecoveryEmail />
    <ChangePassword />
    <button className="link" onClick={() => supabase.auth.signOut()}>Se déconnecter</button>
    {info && <p>{info}</p>}
  </div>
}

