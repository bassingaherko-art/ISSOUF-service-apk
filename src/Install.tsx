import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'

const SITE = 'https://issouf-service-apk.netlify.app'
const APK = '/telechargement/issouf-service.apk'
const BUILD = Number((import.meta as any).env.VITE_BUILD ?? 0)

// Sur le Web : bouton d'installation Android
export function InstallLink() {
  if (Capacitor.isNativePlatform()) return null
  return <a className="install" href={APK} download="issouf-service.apk">⬇ Installer l'application Android</a>
}

// Dans l'application : signale qu'une version plus récente existe
export function UpdateBanner() {
  const [newer, setNewer] = useState(false)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    fetch(SITE + '/telechargement/version.json', { cache: 'no-store' }).then(r => r.json())
      .then(d => setNewer(Number(d.version) > BUILD)).catch(() => {})
  }, [])
  if (!newer) return null
  return <a className="install" href={SITE + APK} target="_blank" rel="noreferrer">Mise à jour disponible : toucher pour installer</a>
}
