const PATHS = {
  accueil: 'M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
  messages: 'M4 4h16a1 1 0 011 1v11a1 1 0 01-1 1H9l-5 4V5a1 1 0 011-1z',
  agents: 'M9 11a4 4 0 100-8 4 4 0 000 8zm-7 9c0-4 3-6 7-6s7 2 7 6M17 4a4 4 0 010 7M18 14c2.5.5 4 2.5 4 6',
  statuts: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 5a4 4 0 100 8 4 4 0 000-8z',
  appels: 'M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4a2 2 0 01-2 2C10 21 3 14 3 5a2 2 0 012-2z',
  profil: 'M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm-8 9c0-4.500 3.500-6.500 8-6.500s8 2 8 6.500',
  emoji: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 14c1 2 2.500 3 4 3s3-1 4-3M9 9v1M15 9v1',
  trombone: 'M8 7v10a4 4 0 008 0V6a3 3 0 00-6 0v10a1 1 0 002 0V8',
  photo: 'M4 7h4l1.500-2h5L16 7h4a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zm8 9a3.500 3.500 0 100-7 3.500 3.500 0 000 7z',
  micro: 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3',
  envoyer: 'M4 4l17 8-17 8 3-8zm3 8h14',
  stop: 'M7 7h10v10H7z',
  video: 'M3 6h11a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V7a1 1 0 011-1zm12 4l7-4v12l-7-4',
}
export type IconName = keyof typeof PATHS
export default function Icon({ name }: { name: IconName }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
}
