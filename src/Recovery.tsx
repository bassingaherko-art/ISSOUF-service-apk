import { FormEvent, useEffect, useState } from 'react'
import { supabase, FUNCTIONS_KEY } from './supabase'
import { functionError } from './api'
import { toEmail } from './phone'

async function call(body: object, anonymous = false): Promise<any> {
  const { data, error } = await supabase.functions.invoke('recuperation', { body, ...(anonymous ? { headers: { Authorization: 'Bearer ' + FUNCTIONS_KEY } } : {}) })
  if (error) throw new Error(await functionError(error))
  return data
}

// Ajout de l'adresse de récupération (utilisateur connecté)
export function RecoveryEmail() {
  const [saved, setSaved] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [current, setCurrent] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'closed' | 'email' | 'code'>('closed')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { call({ action: 'etat' }).then(d => setSaved(d.email)).catch(() => {}) }, [])

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setInfo('')
    try {
      if (step === 'email') {
        await call({ action: 'ajouter', email, current })
        setStep('code'); setInfo('Code envoyé. Regardez aussi les spams.')
      } else {
        const d = await call({ action: 'confirmer', code })
        setSaved(d.email); setStep('closed'); setCurrent(''); setCode(''); setInfo('Adresse enregistrée.')
      }
    } catch (err) { setInfo((err as Error).message) }
    setBusy(false)
  }

  if (step === 'closed') return <>
    <button type="button" className="soft" onClick={() => { setInfo(''); setStep('email') }}>{saved ? 'E-mail de récupération : ' + saved : 'Ajouter un e-mail de récupération'}</button>
    {info && <p role="alert">{info}</p>}
  </>
  return (
    <form className="auth" onSubmit={submit}>
      {step === 'email' ? <>
        <input type="email" placeholder="Votre adresse e-mail" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} required />
        <input type="password" placeholder="Votre mot de passe actuel" value={current} onChange={e => setCurrent(e.target.value)} required />
      </> : <input inputMode="numeric" placeholder="Code à 6 chiffres" maxLength={6} value={code} onChange={e => setCode(e.target.value.trim())} required />}
      <button disabled={busy}>{step === 'email' ? 'Recevoir le code' : 'Confirmer'}</button>
      <button type="button" className="link" onClick={() => setStep('closed')}>Annuler</button>
      {info && <p role="alert">{info}</p>}
    </form>
  )
}

// Mot de passe oublié (utilisateur non connecté)
export function Forgot({ onBack }: { onBack: () => void }) {
  const [login, setLogin] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [sent, setSent] = useState(false)
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const id = toEmail(login)
    if (!id) return setInfo('Saisissez votre numéro ou votre e-mail.')
    setBusy(true); setInfo('')
    try {
      if (!sent) {
        await call({ action: 'demander', login: id }, true)
        setSent(true); setInfo('Si un e-mail de récupération est enregistré pour ce compte, un code vient d\'être envoyé. Regardez aussi les spams.')
      } else {
        const d = await call({ action: 'reinitialiser', login: id, code, password }, true)
        const { error } = await supabase.auth.signInWithPassword({ email: d.login, password })
        if (error) setInfo('Mot de passe modifié. Connectez-vous.')
      }
    } catch (err) { setInfo((err as Error).message) }
    setBusy(false)
  }

  return (
    <form className="auth" onSubmit={submit}>
      <img className="logo" src="./logo.png" alt="ISSOUF SERVICE" />
      <b>Mot de passe oublié</b>
      <input placeholder="Numéro ou e-mail de récupération" autoCapitalize="none" value={login} disabled={sent} onChange={e => setLogin(e.target.value)} required />
      {sent && <>
        <input inputMode="numeric" placeholder="Code à 6 chiffres" maxLength={6} value={code} onChange={e => setCode(e.target.value.trim())} required />
        <input type="text" placeholder="Nouveau mot de passe" autoCapitalize="none" minLength={6} value={password} onChange={e => setPassword(e.target.value)} required />
      </>}
      <button disabled={busy}>{sent ? 'Changer le mot de passe' : 'Recevoir un code'}</button>
      <button type="button" className="link" onClick={onBack}>Retour</button>
      {info && <p role="alert">{info}</p>}
    </form>
  )
}
