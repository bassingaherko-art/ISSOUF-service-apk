import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './supabase'

let token = ''
let listening = false

// Notifications Android (le Web n'est pas concerné pour l'instant)
export async function startPush() {
  if (!Capacitor.isNativePlatform()) return
  try {
    if (!listening) {
      listening = true
      await PushNotifications.addListener('registration', t => { token = t.value; supabase.rpc('register_device', { device: token }).then(() => {}) })
      supabase.auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT' && token) setTimeout(() => supabase.rpc('remove_device', { device: token }).then(() => {}), 0)
      })
    }
    let permission = await PushNotifications.checkPermissions()
    if (permission.receive !== 'granted') permission = await PushNotifications.requestPermissions()
    if (permission.receive !== 'granted') return
    await PushNotifications.createChannel({ id: 'messages', name: 'Messages', importance: 4, visibility: 0, vibration: true })
    await PushNotifications.createChannel({ id: 'appels', name: 'Appels', importance: 5, visibility: 1, vibration: true })
    await PushNotifications.register()
  } catch (e) { console.error('Notifications indisponibles', e) }
}
