import { FormEvent, useState } from 'react'
import { createAccount } from './api'

export default function NewClient({ onDone }: { onDone?: () => void }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setInfo('')
    const res = await createAccount(phone, password, name)
    if (res.error) setInfo(res.error)
    else {
      setInfo(`Compte client créé pour ${name}. Numéro : ${phone}. Remettez-lui le mot de passe et demandez-lui de le changer.`)
      setName(''); setPhone(''); setPassword(''); onDone?.()
    }
    setBusy(false)
  }

  return (
    <form className="auth" onSubmit={submit}>
      <b>Créer un compte client</b>
      <input placeholder="Nom du client" value={name} maxLength={80} onChange={e => setName(e.target.value)} required />
      <input placeholder="Numéro de téléphone" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} required />
      <input placeholder="Mot de passe provisoire" autoCapitalize="none" minLength={6} value={password} onChange={e => setPassword(e.target.value)} required />
      <button disabled={busy}>Créer le compte</button>
      {info && <p role="alert">{info}</p>}
    </form>
  )
}
