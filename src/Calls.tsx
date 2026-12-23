import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { time } from './time'
import Icon from './Icon'

// STUN public : suffisant sur beaucoup de réseaux, pas tous (un relais TURN pourra être ajouté ici)
const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]

export type CallKind = 'audio' | 'video'
type Row = { id: string; caller_id: string; callee_id: string; kind: CallKind; state: string; offer: string | null; answer: string | null; created_at: string; answered_at: string | null; ended_at: string | null }
type Current = { id: string; kind: CallKind; name: string; phase: 'incoming' | 'outgoing' | 'active'; offer?: string }
export type StartCall = (peerId: string, name: string, kind: CallKind) => void

async function gathered(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === 'complete') return
  await new Promise<void>(done => {
    const t = setTimeout(done, 4000)
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done() } })
  })
}
const nameOf = async (id: string) => (await supabase.from('profiles').select('full_name').eq('id', id).maybeSingle()).data?.full_name || 'Utilisateur'
const duration = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

export function useCalls(userId: string) {
  const [call, setCall] = useState<Current | null>(null)
  const [error, setError] = useState('')
  const [remote, setRemote] = useState<MediaStream | null>(null)
  const [local, setLocal] = useState<MediaStream | null>(null)
  const pc = useRef<RTCPeerConnection | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const ref = useRef<Current | null>(null)
  const busy = useRef(false)
  ref.current = call

  const cleanup = useCallback(() => {
    pc.current?.close(); pc.current = null
    stream.current?.getTracks().forEach(t => t.stop()); stream.current = null
    busy.current = false
    ref.current = null
    setCall(null); setRemote(null); setLocal(null)
  }, [])

  const finish = useCallback(async (state?: 'ended' | 'declined' | 'missed') => {
    const c = ref.current
    cleanup()
    if (c) await supabase.from('calls').update({ state: state ?? (c.phase === 'active' ? 'ended' : c.phase === 'incoming' ? 'declined' : 'missed'), ended_at: new Date().toISOString() }).eq('id', c.id)
  }, [cleanup])

  async function connect(kind: CallKind) {
    const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' ? { facingMode: 'user' } : false })
    const p = new RTCPeerConnection({ iceServers: ICE })
    media.getTracks().forEach(t => p.addTrack(t, media))
    p.ontrack = e => setRemote(e.streams[0])
    p.onconnectionstatechange = () => { if (p.connectionState === 'failed') { setError('Appel interrompu : la connexion entre les deux réseaux a échoué.'); finish('ended') } }
    pc.current = p; stream.current = media; setLocal(media)
    return p
  }

  const start: StartCall = async (peerId, name, kind) => {
    if (busy.current) return
    busy.current = true; setError('')
    try {
      const p = await connect(kind)
      await p.setLocalDescription(await p.createOffer())
      await gathered(p)
      const { data, error } = await supabase.from('calls').insert({ caller_id: userId, callee_id: peerId, kind, offer: p.localDescription!.sdp }).select('id').single()
      if (error) throw error
      const current: Current = { id: data.id, kind, name, phase: 'outgoing' }
      ref.current = current; setCall(current)
    } catch (e) { cleanup(); setError('Appel impossible. Vérifiez l\'autorisation du micro et de la caméra. (' + (e as Error).message + ')') }
  }

  async function accept() {
    const c = ref.current
    if (!c?.offer) return
    try {
      const p = await connect(c.kind)
      await p.setRemoteDescription({ type: 'offer', sdp: c.offer })
      await p.setLocalDescription(await p.createAnswer())
      await gathered(p)
      const { error } = await supabase.from('calls').update({ answer: p.localDescription!.sdp, state: 'accepted', answered_at: new Date().toISOString() }).eq('id', c.id)
      if (error) throw error
      setCall({ ...c, phase: 'active' })
    } catch (e) { setError('Impossible de répondre : ' + (e as Error).message); finish('ended') }
  }

  useEffect(() => {
    async function handle(id: string) {
      const { data } = await supabase.from('calls').select('*').eq('id', id).maybeSingle()
      const row = data as Row | null
      if (!row) return
      const c = ref.current
      if (c?.id === row.id) {
        if (['ended', 'declined', 'missed'].includes(row.state)) cleanup()
        else if (row.state === 'accepted' && c.phase === 'outgoing' && row.answer && pc.current?.signalingState === 'have-local-offer') {
          await pc.current.setRemoteDescription({ type: 'answer', sdp: row.answer })
          setCall({ ...c, phase: 'active' })
        } else if (row.state === 'accepted' && c.phase === 'incoming' && !pc.current) cleanup() // répondu sur un autre téléphone
      } else if (!busy.current && row.callee_id === userId && row.state === 'ringing' && row.offer && Date.now() - Date.parse(row.created_at) < 60000) {
        busy.current = true
        const current: Current = { id: row.id, kind: row.kind, name: await nameOf(row.caller_id), phase: 'incoming', offer: row.offer }
        ref.current = current; setCall(current)
      }
    }
    // Rattrape un appel déjà en train de sonner à l'ouverture de l'application
    const check = async () => {
      const id = ref.current?.id
      if (id) return handle(id)
      const { data } = await supabase.from('calls').select('id').eq('callee_id', userId).eq('state', 'ringing').order('created_at', { ascending: false }).limit(1)
      if (data?.[0]) handle(data[0].id)
    }
    const ch = supabase.channel('calls-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, p => handle((p.new as Row).id))
      .subscribe(s => { if (s === 'SUBSCRIBED') check() })
    // Le temps réel prévient des appels ; la vérification de secours est rapide seulement pendant un appel
    let ticks = 0
    const poll = setInterval(() => { ticks++; if (ref.current || (ticks % 6 === 0 && document.visibilityState === 'visible')) check() }, 5000)
    const resume = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    return () => {
      clearInterval(poll); supabase.removeChannel(ch)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [userId, cleanup])

  // Sans réponse après 45 secondes
  useEffect(() => {
    if (call?.phase !== 'outgoing' && call?.phase !== 'incoming') return
    const t = setTimeout(() => finish('missed'), 45000)
    return () => clearTimeout(t)
  }, [call?.id, call?.phase, finish])

  const view = <>
    {error && !call && <p className="toast" role="alert" onClick={() => setError('')}>{error} ✕</p>}
    {call && <CallScreen call={call} local={local} remote={remote} stream={stream.current} pc={pc.current} onAccept={accept} onEnd={() => finish()} />}
  </>
  return { start, view }
}

function Media({ stream, muted, className }: { stream: MediaStream | null; muted?: boolean; className: string }) {
  const el = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (el.current) el.current.srcObject = stream }, [stream])
  return <video ref={el} className={className} autoPlay playsInline muted={muted} />
}

function CallScreen({ call, local, remote, stream, pc, onAccept, onEnd }: { call: Current; local: MediaStream | null; remote: MediaStream | null; stream: MediaStream | null; pc: RTCPeerConnection | null; onAccept: () => void; onEnd: () => void }) {
  const [mic, setMic] = useState(true)
  const [cam, setCam] = useState(true)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [seconds, setSeconds] = useState(0)
  const [preview, setPreview] = useState<MediaStream | null>(null)
  const video = call.kind === 'video'

  useEffect(() => {
    if (call.phase !== 'active') return
    const t = setInterval(() => setSeconds(s => s + 1), 1000)
    return () => clearInterval(t)
  }, [call.phase])

  const toggle = (kind: 'audio' | 'video', on: boolean) => stream?.getTracks().filter(t => t.kind === kind).forEach(t => (t.enabled = on))

  async function flip() {
    const next = facing === 'user' ? 'environment' : 'user'
    const old = stream?.getVideoTracks()[0]
    if (!stream || !old) return
    old.stop()
    try {
      const track = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: next } })).getVideoTracks()[0]
      track.enabled = cam
      await pc?.getSenders().find(s => s.track?.kind === 'video')?.replaceTrack(track)
      stream.removeTrack(old); stream.addTrack(track)
      setFacing(next); setPreview(new MediaStream([track]))
    } catch { setCam(false) }
  }

  return (
    <div className="call">
      <Media stream={remote} className={video ? 'remote' : 'sound'} />
      {video && local && <Media stream={preview ?? local} muted className="local" />}
      <div className="who">
        <h2>{call.name}</h2>
        <p>{call.phase === 'incoming' ? `Appel ${video ? 'vidéo' : 'audio'} entrant` : call.phase === 'outgoing' ? 'Appel en cours…' : remote ? duration(seconds) : 'Connexion…'}</p>
      </div>
      <div className="controls">
        {call.phase === 'incoming'
          ? <><button onClick={onAccept}>Répondre</button><button className="danger" onClick={onEnd}>Refuser</button></>
          : <>
            <button className={mic ? 'soft' : 'off'} onClick={() => { toggle('audio', !mic); setMic(!mic) }}>{mic ? 'Micro' : 'Micro coupé'}</button>
            {video && <button className={cam ? 'soft' : 'off'} onClick={() => { toggle('video', !cam); setCam(!cam) }}>{cam ? 'Caméra' : 'Caméra coupée'}</button>}
            {video && <button className="soft" onClick={flip}>Retourner</button>}
            <button className="danger" onClick={onEnd}>Raccrocher</button>
          </>}
      </div>
    </div>
  )
}

export function CallHistory({ userId, onCall }: { userId: string; onCall: StartCall }) {
  const [list, setList] = useState<(Row & { peer: string; name: string })[] | null>(null)
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('calls').select('id,caller_id,callee_id,kind,state,created_at,answered_at,ended_at').order('created_at', { ascending: false }).limit(50)
      const rows = (data ?? []) as Row[]
      const peers = rows.map(r => (r.caller_id === userId ? r.callee_id : r.caller_id))
      const { data: people } = await supabase.from('profiles').select('id,full_name').in('id', peers)
      setList(rows.map((r, i) => ({ ...r, peer: peers[i], name: people?.find(p => p.id === peers[i])?.full_name || 'Utilisateur' })))
    })()
  }, [userId])

  if (!list) return <p>Chargement…</p>
  if (!list.length) return <p>Aucun appel. Lancez un appel depuis une discussion ou depuis la liste des agents.</p>
  return <>{list.map(c => {
    const out = c.caller_id === userId
    const answered = c.answered_at && c.ended_at ? duration(Math.max(0, Math.round((Date.parse(c.ended_at) - Date.parse(c.answered_at)) / 1000))) : null
    return <div key={c.id} className="item">
      <div className="grow">
        <b className={!out && !c.answered_at ? 'missed' : ''}>{c.name}</b>
        <small>{out ? '↗ Sortant' : c.answered_at ? '↙ Entrant' : '↙ Manqué'} · {time(c.created_at)}{answered ? ' · ' + answered : ''}</small>
      </div>
      <button className="round" onClick={() => onCall(c.peer, c.name, c.kind)} aria-label="Rappeler"><Icon name={c.kind === 'video' ? 'video' : 'appels'} /></button>
    </div>
  })}</>
}
