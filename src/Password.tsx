import { FormEvent, useState } from 'react'
import { supabase } from './supabase'

export default function ChangePassword() {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (next !== confirm) return setInfo('Les deux nouveaux mots de passe sont différents.')
    setBusy(true); setInfo('')
    const { data } = await supabase.auth.getUser()
    const email = data.user?.email
    const check = email ? await supabase.auth.signInWithPassword({ email, password: current }) : null
    if (!check || check.error) setInfo('Mot de passe actuel incorrect ou connexion indisponible.')
    else {
      const { error } = await supabase.auth.updateUser({ password: next })
      if (error) setInfo('Erreur : ' + error.message)
      else { setInfo('Mot de passe modifié.'); setCurrent(''); setNext(''); setConfirm('') }
    }
    setBusy(false)
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)}>Changer mon mot de passe</button>
  const type = show ? 'text' : 'password'
  return (
    <form className="auth" onSubmit={submit}>
      <input type={type} placeholder="Mot de passe actuel" autoCapitalize="none" value={current} onChange={e => setCurrent(e.target.value)} required />
      <input type={type} placeholder="Nouveau mot de passe" autoCapitalize="none" minLength={6} value={next} onChange={e => setNext(e.target.value)} required />
      <input type={type} placeholder="Confirmer le nouveau" autoCapitalize="none" minLength={6} value={confirm} onChange={e => setConfirm(e.target.value)} required />
      <label><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Afficher les mots de passe</label>
      <button disabled={busy}>Valider</button>
      {info && <p role="alert">{info}</p>}
    </form>
  )
}
