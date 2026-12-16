// Cut-paper silhouettes shared by the playfield, practice rank and score sequence.
const cuts: Record<string, React.ReactNode> = {
  p: <><circle cx="32" cy="19" r="11"/><path d="M20 31h24v5h-4q0 8 7 12H17q7-4 7-12h-4z"/></>,
  r: <path d="M12 9h9v8h6V9h10v8h6V9h9v17l-7 5H19l-7-5zM20 34h24l3 14H17z"/>,
  n: <path fillRule="evenodd" d="M11 48q0-12 16-21l-1-3-15 9-6-7L21 9V2l10 6c18 0 25 16 26 40h-9q0-20-13-28l-2 2q11 9 11 26zM19 18a2.4 2.4 0 1 0 4.8 0 2.4 2.4 0 1 0-4.8 0Z"/>,
  b: <><circle cx="32" cy="6" r="4"/><path d="M23 38C12 30 19 20 32 11l5 4-10 13 4 3 10-13q12 12 0 20zM21 41h22l5 7H16z"/></>,
  q: <>{[8,24,40,56].map((x,i)=><circle key={x} cx={x} cy={i===0||i===3?16:9} r="4"/>)}
    <path d="m8 21 13 10 3-17 8 15 8-15 3 17 13-10-10 19H18zM18 43h28l2 5H16z"/></>,
  k: <path d="M29 3h6v6h6v5h-6v7h-6v-7h-6V9h6zM18 40C1 17 20 12 32 27c12-15 31-10 14 13zM18 43h28l2 5H16z"/>,
}

export function Figure({ piece }: { piece: string }) {
  return <svg viewBox="0 0 64 64" fill="currentColor" aria-hidden="true" className="figure">
    {cuts[piece]}
    <path d="M13 51h38l4 8H9z"/>
  </svg>
}
