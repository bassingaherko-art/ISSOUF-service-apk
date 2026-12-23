import { supabase } from './supabase'
import { toEmail, PHONE_DOMAIN } from './phone'

export async function functionError(error: { message: string; context?: Response }) {
  const detail = await error.context?.json?.().catch(() => null)
  return (detail?.error as string) ?? error.message
}

export async function createAccount(phone: string, password: string, full_name: string): Promise<{ id?: string; error?: string }> {
  const email = toEmail(phone)
  if (!email || !email.endsWith(PHONE_DOMAIN)) return { error: 'Numéro invalide' }
  const { data, error } = await supabase.functions.invoke('admin-creer-compte', { body: { phone: email.split('@')[0], password, full_name } })
  return error ? { error: await functionError(error) } : { id: data.id }
}
