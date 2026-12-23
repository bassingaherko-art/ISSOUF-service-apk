import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import ChangePassword from './Password'
import NewClient from './NewClient'
import Wallpaper from './Wallpaper'
import { RecoveryEmail } from './Recovery'
import Statuses from './Statuses'
import { createAccount } from './api'

type User = { id: string; full_name: string; login: string; role: 'client' | 'agent' | 'admin'; is_active: boolean; agent_number: string | null; platform_id: string | null; can_publish: boolean }
type Platform = { id: string; name: string }
const shownLogin = (l: string) => l.replace('@numero.issoufservice.app', '')
const SHOWN = 100

// Le serveur renvoie 1000 lignes au maximum : on lit page par page
async function allUsers() {
  const data: User[] = []
  for (let from = 0; ; from += 1000) {
    const res = await supabase.rpc('admin_list_users').range(from, from + 999)
    if (res.error) return { data, error: res.error }
    data.push(...(res.data as User[]))
    if (res.data.length < 1000) return { data, error: null }
  }
}

export default function Admin() {
  const [tab, setTab] = useState<'stats' | 'comptes' | 'nouvel agent' | 'categories' | 'mots de passe' | 'statuts'>('stats')
  const [stats, setStats] = useState<Record<string, number>>({})
  const [users, setUsers] = useState<User[]>([])
  const [platforms, setPlatforms] = useState<Platform[]>([])
  const [info, setInfo] = useState('')

  const load = useCallback(async () => {
    const [s, u, p] = await Promise.all([
      supabase.rpc('admin_stats'), allUsers(),
      supabase.from('platforms').select('id,name').order('name'),
    ])
    const error = s.error || u.error || p.error
    if (error) setInfo(error.message)
    setStats((s.data ?? {}) as Record<string, number>)
    setUsers((u.data ?? []) as User[])
    setPlatforms((p.data ?? []) as Platform[])
  }, [])
  useEffect(() => { load() }, [load])

  return (
    <div className="screen">
      <header>Administration</header>
      <main>
        {tab === 'stats' && <Wallpaper name="stats" />}
        {tab === 'statuts' && <Wallpaper name="statuts" />}
        {info && <p role="alert">{info}</p>}
        {tab === 'stats' && <>
          {Object.entries(stats).map(([k, v]) => <p key={k} className="row"><b>{v}</b><small>{k}</small></p>)}
          <RecoveryEmail />
          <ChangePassword />
          <button className="link" onClick={() => supabase.auth.signOut()}>Se déconnecter</button>
        </>}
        {tab === 'comptes' && <Users users={users} platforms={platforms} onDone={load} setInfo={setInfo} />}
        {tab === 'nouvel agent' && <><NewAgent platforms={platforms} onDone={load} setInfo={setInfo} /><NewClient onDone={load} /></>}
        {tab === 'statuts' && <Statuses userId="" admin />}
        {tab === 'categories' && <Categories platforms={platforms} onDone={load} setInfo={setInfo} />}
        {tab === 'mots de passe' && <Passwords users={users} setInfo={setInfo} />}
      </main>
      <nav>
        {(['stats', 'comptes', 'nouvel agent', 'categories', 'mots de passe', 'statuts'] as const).map(t => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setInfo(''); setTab(t) }}>{t.toUpperCase()}</button>
        ))}
      </nav>
    </div>
  )
}

type Common = { platforms: Platform[]; onDone: () => void; setInfo: (s: string) => void }

function Users({ users, platforms, onDone, setInfo }: Common & { users: User[] }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const shown = users.filter(u => `${u.full_name} ${shownLogin(u.login)}`.toLowerCase().includes(q.toLowerCase()))
  return <>
    <input placeholder="Rechercher un nom ou un numéro" value={q} onChange={e => setQ(e.target.value)} />
    {shown.length > SHOWN && <p>{shown.length} comptes : {SHOWN} affichés. Utilisez la recherche.</p>}
    {shown.slice(0, SHOWN).map(u => <div key={u.id}>
      <button className="row" onClick={() => setOpen(open === u.id ? null : u.id)}>
        <b>{u.full_name || 'Sans nom'}</b>
        <small>{shownLogin(u.login)} · {u.role}{u.agent_number ? ' ' + u.agent_number : ''}{u.is_active ? '' : ' · désactivé'}</small>
      </button>
      {open === u.id && u.role !== 'admin' && <UserEditor user={u} platforms={platforms} onDone={onDone} setInfo={setInfo} />}
    </div>)}
  </>
}

function UserEditor({ user, platforms, onDone, setInfo }: Common & { user: User }) {
  const [num, setNum] = useState(user.agent_number ?? '')
  const [platform, setPlatform] = useState(user.platform_id ?? '')
  const [publish, setPublish] = useState(user.can_publish)

  async function run(fn: string, args: object, done: string) {
    const { error } = await supabase.rpc(fn, args)
    setInfo(error ? error.message : done)
    if (!error) onDone()
  }

  return <div className="auth">
    <input placeholder="Numéro d'agent (ex. AG-002)" value={num} onChange={e => setNum(e.target.value)} />
    <select value={platform} onChange={e => setPlatform(e.target.value)}>
      <option value="">Sans catégorie</option>
      {platforms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
    <label><input type="checkbox" checked={publish} onChange={e => setPublish(e.target.checked)} /> Peut publier des statuts</label>
    <button onClick={() => run('admin_set_agent', { target: user.id, num, platform: platform || null, publish }, 'Agent enregistré')}>
      {user.role === 'agent' ? 'Enregistrer' : 'Nommer agent'}</button>
    {user.role === 'agent' && <button onClick={() => window.confirm('Retirer le rôle d\'agent ?') && run('admin_remove_agent', { target: user.id }, 'Rôle retiré')}>Retirer le rôle d'agent</button>}
    <button className="danger" onClick={() => window.confirm(user.is_active ? 'Désactiver ce compte ?' : 'Réactiver ce compte ?') && run('admin_set_active', { target: user.id, active: !user.is_active }, 'Compte mis à jour')}>
      {user.is_active ? 'Désactiver le compte' : 'Réactiver le compte'}</button>
  </div>
}

function Passwords({ users, setInfo }: { users: User[]; setInfo: (s: string) => void }) {
  const [q, setQ] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = users.filter(u => u.role !== 'admin' && `${u.full_name} ${shownLogin(u.login)}`.toLowerCase().includes(q.toLowerCase()))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!user || !window.confirm(`Changer le mot de passe de ${user.full_name} (${shownLogin(user.login)}) ?`)) return
    setBusy(true); setInfo('')
    const { error } = await supabase.functions.invoke('admin-mot-de-passe', { body: { target: user.id, password } })
    if (error) {
      const detail = await (error as { context?: Response }).context?.json?.().catch(() => null)
      setInfo(detail?.error ?? error.message)
    } else { setInfo('Mot de passe modifié.'); setUser(null); setPassword('') }
    setBusy(false)
  }

  if (user) return <form className="auth" onSubmit={submit}>
    <p><b>{user.full_name}</b> · {shownLogin(user.login)} · {user.role}</p>
    <input placeholder="Nouveau mot de passe provisoire" autoCapitalize="none" minLength={6} value={password} onChange={e => setPassword(e.target.value)} required />
    <button disabled={busy}>Changer le mot de passe</button>
    <button type="button" className="link" onClick={() => { setUser(null); setPassword('') }}>Annuler</button>
  </form>

  return <>
    <p>Urgence uniquement. Vérifiez que la demande vient bien de la personne. Chaque changement est enregistré.</p>
    <input placeholder="Rechercher un nom ou un numéro" value={q} onChange={e => setQ(e.target.value)} />
    {shown.length > SHOWN && <p>{shown.length} comptes : {SHOWN} affichés. Utilisez la recherche.</p>}
    {shown.slice(0, SHOWN).map(u => <button key={u.id} className="row" onClick={() => { setInfo(''); setUser(u) }}>
      <b>{u.full_name || 'Sans nom'}</b><small>{shownLogin(u.login)} · {u.role}</small>
    </button>)}
  </>
}

function NewAgent({ platforms, onDone, setInfo }: Common) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [num, setNum] = useState('')
  const [platform, setPlatform] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setInfo('')
    const made = await createAccount(phone, password, name)
    if (made.error) setInfo(made.error)
    else {
      const res = await supabase.rpc('admin_set_agent', { target: made.id, num, platform: platform || null, publish: false })
      setInfo(res.error ? 'Compte créé, mais non nommé agent : ' + res.error.message : 'Agent créé')
      if (!res.error) { setName(''); setPhone(''); setPassword(''); setNum('') }
      onDone()
    }
    setBusy(false)
  }

  return <form className="auth" onSubmit={submit}>
    <input placeholder="Nom de l'agent" value={name} maxLength={80} onChange={e => setName(e.target.value)} required />
    <input placeholder="Numéro de téléphone" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} required />
    <input placeholder="Mot de passe provisoire" minLength={6} value={password} onChange={e => setPassword(e.target.value)} required />
    <input placeholder="Numéro d'agent (ex. AG-002)" value={num} onChange={e => setNum(e.target.value)} required />
    <select value={platform} onChange={e => setPlatform(e.target.value)}>
      <option value="">Sans catégorie</option>
      {platforms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
    <button disabled={busy}>Créer l'agent</button>
  </form>
}

function Categories({ platforms, onDone, setInfo }: Common) {
  const [name, setName] = useState('')
  async function add(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('platforms').insert({ name: name.trim() })
    setInfo(error ? error.message : 'Catégorie ajoutée')
    if (!error) { setName(''); onDone() }
  }
  return <>
    {platforms.map(p => <p key={p.id} className="row"><b>{p.name}</b></p>)}
    <form className="auth" onSubmit={add}>
      <input placeholder="Nouvelle catégorie" value={name} onChange={e => setName(e.target.value)} required />
      <button>Ajouter</button>
    </form>
  </>
}
