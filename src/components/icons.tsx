// One small icon set, drawn with the same 2px stroke.
const PATHS = {
  today: 'M4 11 12 4l8 7M6 10v10h12V10',
  penalties: 'M6 21V4M6 5h12l-3 4 3 4H6',
  feed: 'M4 10v4h3l8 5V5l-8 5H4zM18 9a4 4 0 0 1 0 6',
  ranks: 'M4 20v-6h5v6M9 20V8h6v12M15 20v-9h5v9M3 20h18',
  me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
}

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>
  )
}
