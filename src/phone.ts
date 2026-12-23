// Sans SMS : le numéro devient un identifiant interne (non vérifié)
export const PHONE_DOMAIN = '@numero.issoufservice.app'
export function toEmail(value: string): string | null {
  const v = value.trim()
  if (v.includes('@')) return v.toLowerCase()
  let d = v.replace(/[\s.\-()]/g, '').replace(/^\+/, '').replace(/^00/, '')
  if (!/^\d{8,15}$/.test(d)) return null
  if (d.length === 8) d = '226' + d
  return d + PHONE_DOMAIN
}

