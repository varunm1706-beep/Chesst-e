import { useRef } from 'react'
import { Settings2, X } from 'lucide-react'
import { change, useSettings } from './audio'

export function Preferences() {
  const dialog = useRef<HTMLDialogElement>(null)
  const prefs = useSettings()
  return <>
    <button className="icon-button help-button" aria-label="Sound and motion" onClick={() => dialog.current?.showModal()}><Settings2 size={21}/></button>
    <dialog ref={dialog} className="help-dialog">
      <form method="dialog" className="help-inner preferences">
        <button className="icon-button" aria-label="Close settings"><X size={19}/></button>
        <h2>Sound & motion</h2>
        {([['mute','Mute all'],['cinema','Cinematic Effects'],['reduced','Reduced Motion']] as const).map(([id,label]) =>
          <label key={id}>{label}<input type="checkbox" checked={prefs[id]} onChange={e=>change({[id]:e.target.checked})}/></label>)}
        {([['moves','Chess moves'],['effects','Gameplay & UI'],['music','Cinematic music']] as const).map(([id,label]) =>
          <label key={id}>{label}<input type="range" min="0" max="1" step=".01" value={prefs[id]} onChange={e=>change({[id]:+e.target.value})}/></label>)}
      </form>
    </dialog>
  </>
}
