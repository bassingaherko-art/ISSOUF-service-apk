import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { signedUrls } from './files'
import { time } from './time'
import Avatar from './Avatar'
import Icon from './Icon'
import type { StartCall } from './Calls'

export type Agent = { user_id: string; agent_number: string; is_available: boolean; profiles: { full_name: string; avatar_path: string | null }; platforms: { name: string } | null }
export type OpenChat = (id: string, name: string) => void

export function useAgents(userId: string) {
  const [agents, setAgents] = useState<Agent[] | null>(null)
  useEffect(() => {
    supabase.from('agents').select('user_id,agent_number,is_available,profiles(full_name,avatar_path),platforms(name)')
      .then(({ data }) => setAgents(((data ?? []) as unknown as Agent[])
        .filter(a => a.user_id !== userId && a.profiles)
        .sort((a, b) => Number(b.is_available) - Number(a.is_available))))
  }, [userId])
  return agents
}

export function AgentCard({ agent, onOpen, onCall }: { agent: Agent; onOpen: OpenChat; onCall: StartCall }) {
  const name = agent.profiles.full_name
  // La discussion doit exister pour que l'agent puisse voir le nom du client qui appelle
  async function call(kind: 'audio' | 'video') {
    await supabase.rpc('start_conversation', { other: agent.user_id })
    onCall(agent.user_id, name, kind)
  }
  return (
    <div className="item card">
      <button className="plain grow" onClick={() => onOpen(agent.user_id, name)}>
        <Avatar name={name} path={agent.profiles.avatar_path} />
        <span>
          <b>{name}</b>
          <small>{agent.platforms?.name ?? 'Agent'} · {agent.agent_number}</small>
          <small className={agent.is_available ? 'ok' : ''}>{agent.is_available ? '● Disponible' : 'Indisponible'}</small>
        </span>
      </button>
      <button className="round" onClick={() => call('audio')} aria-label="Appel audio"><Icon name="appels" /></button>
      <button className="round" onClick={() => call('video')} aria-label="Appel vidéo"><Icon name="video" /></button>
    </div>
  )
}

type News = { id: string; body: string | null; media_path: string | null; created_at: string; profiles: { full_name: string } | null }

export default function Accueil({ userId, name, onOpen, onCall, go }: { userId: string; name: string; onOpen: OpenChat; onCall: StartCall; go: (tab: 'agents' | 'messages' | 'statuts') => void }) {
  const agents = useAgents(userId)
  const [news, setNews] = useState<News[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})

  useEffect(() => {
    supabase.from('statuses').select('id,body,media_path,created_at,profiles!statuses_author_id_fkey(full_name)').order('created_at', { ascending: false }).limit(3)
      .then(async ({ data }) => {
        const rows = (data ?? []) as unknown as News[]
        setNews(rows)
        setUrls(await signedUrls('statuses', rows.flatMap(r => r.media_path ? [r.media_path] : [])))
      })
  }, [])

  return <>
    <section className="hero">
      <small>Bonjour {name}</small>
      <h2>Comment peut-on vous aider ?</h2>
      <button onClick={() => go('agents')}>Contacter un agent</button>
      <button className="soft" onClick={() => go('messages')}>Mes messages</button>
    </section>
    <h3>Agents disponibles <button className="link" onClick={() => go('agents')}>Tout voir</button></h3>
    {!agents ? <p>Chargement…</p> : !agents.length ? <p>Aucun agent pour le moment.</p>
      : agents.slice(0, 3).map(a => <AgentCard key={a.user_id} agent={a} onOpen={onOpen} onCall={onCall} />)}
    {news.length > 0 && <h3>À la une <button className="link" onClick={() => go('statuts')}>Tout voir</button></h3>}
    {news.map(n => (
      <button key={n.id} className="news card" onClick={() => go('statuts')}>
        {n.media_path && urls[n.media_path] && !/\.(mp4|webm|mov|3gp|m4v)$/i.test(n.media_path) && <img src={urls[n.media_path]} alt="" />}
        <b>{n.profiles?.full_name ?? 'Agent'}</b>
        <span>{n.body ?? 'Nouvelle publication'}</span>
        <small>{time(n.created_at)}</small>
      </button>
    ))}
    <h3>Besoin d'aide ? Appelez-nous</h3>
    {['71077111', '44000063', '55555696'].map(n => (
      <a key={n} className="item card helpline" href={`tel:+226${n}`}>
        <Icon name="appels" /><b>{n.replace(/(\d{2})(?=\d)/g, '$1 ')}</b><span>Appeler</span>
      </a>
    ))}
  </>
}
