import { ArrowRight, BookOpen, Check, CheckCheck, Star, X } from 'lucide-react'
import type { CSSProperties } from 'react'

const symbols: Record<string, React.ReactNode> = {
  Brilliant: '!!', Great: '!', Best: <Star fill="currentColor"/>, Excellent: <CheckCheck/>, Good: <Check/>,
  Inaccuracy: '?!', Mistake: '?', Blunder: '??', Miss: <X/>, Forced: <ArrowRight/>, Book: <BookOpen/>,
}
export function Badge({ label, style }: {label: string; style?: CSSProperties}) {
  return <span role="img" title={label} aria-label={label} data-rating={label}
    className={style ? 'symbol on-board' : 'symbol'} style={style}>{symbols[label]}</span>
}
