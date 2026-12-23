import { useEffect, useState } from 'react'
import { signedUrls } from './files'

export default function Avatar({ name, path, size = 46 }: { name: string; path?: string | null; size?: number }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    setUrl('')
    if (path) signedUrls('avatars', [path]).then(u => setUrl(u[path] ?? ''))
  }, [path])
  const style = { width: size, height: size }
  if (url) return <img className="avatar" style={style} src={url} alt="" />
  return <span className="avatar" style={style}>{(name.trim()[0] ?? '?').toUpperCase()}</span>
}
