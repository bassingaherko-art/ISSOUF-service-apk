export default function Wallpaper({ name }: { name: 'agents' | 'statuts' | 'profil' | 'stats' }) {
  return <div className="wallpaper" style={{ backgroundImage: `url(./bg-${name}.jpg)` }} aria-hidden="true" />
}
