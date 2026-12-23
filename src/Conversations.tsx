import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import Avatar from './Avatar'
import type { Chat } from './Chat'

export type Conv = { id: string; peer_id: string; full_name: string; avatar_path: string | null; role: string; last_kind: string | null; last_body: string | null; last_sender: string | null; last_at: string | null; last_deleted: boolean; unread: number }

export function useConversations(userId: string) {
  const [list, setList] = useState<Conv[] | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('conversation_list')
    if (data) setList(data as Conv[])
  }, [])
  useEffect(() => {
    load()
    const ch = supabase.channel('conv-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${userId}` }, load)
      .subscribe(s => { if (s === 'SUBSCRIBED') load() })
    window.addEventListener('online', load)
    return () => { window.removeEventListener('online', load); supabase.removeChannel(ch) }
  }, [userId, load])
  return { list, load }
}

function when(d: string) {
  const date = new Date(d)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })
}

function preview(c: Conv, userId: string) {
  if (!c.last_at) return 'Aucun message'
  const text = c.last_deleted ? 'Message supprimé' : c.last_kind === 'image' ? '📷 Photo' : c.last_kind === 'voice' ? '🎤 Message vocal' : c.last_kind === 'document' ? '📄 Document' : c.last_body ?? ''
  return (c.last_sender === userId ? 'Vous : ' : `${c.full_name.split(' ')[0] || 'Contact'} : `) + text
}

export default function Conversations({ userId, isAgent, list, reload, onOpen }: { isAgent: boolean; userId: string; list: Conv[] | null; reload: () => void; onOpen: (c: Chat) => void }) {
  const [error, setError] = useState('')

  async function remove(c: Conv) {
    if (!window.confirm(`Supprimer la discussion avec ${c.full_name || 'ce contact'} de votre liste ?`)) return
    const now = new Date().toISOString()
    const { error } = await supabase.from('conversation_members').update({ hidden_at: now, cleared_at: now, last_read_at: now }).eq('conversation_id', c.id).eq('user_id', userId)
    if (error) setError(error.message); else reload()
  }

  if (!list) return <p>Chargement…</p>
  if (!list.length) return <p>Aucune conversation. Ouvrez l'onglet Agents pour commencer.</p>
  return <>
    {error && <p role="alert">{error}</p>}
    {list.map(c => (
      <div key={c.id} className="conv">
        <button className="plain open" onClick={() => onOpen({ id: c.id, name: c.full_name || 'Utilisateur', peerId: c.peer_id })}>
          <Avatar name={c.full_name || '?'} path={c.avatar_path} size={52} />
          <span className="grow">
            <span className="line"><b>{c.full_name || 'Utilisateur'}</b><small className={c.unread ? 'ok' : ''}>{c.last_at ? when(c.last_at) : ''}</small></span>
            <span className="line"><span className="last">{preview(c, userId)}</span>{c.unread > 0 && <em className="badge">{c.unread}</em>}</span>
          </span>
        </button>
        {isAgent && <button className="plain bin" onClick={() => remove(c)} aria-label="Supprimer la discussion">🗑</button>}
      </div>
    ))}
  </>
}
