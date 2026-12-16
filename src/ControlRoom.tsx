import { useEffect, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, LogOut } from 'lucide-react'
import { ApiError, request } from './api'
import { Board } from './Board'
import { makeFrames } from './chess'
import { DEFAULT_POSITION } from 'chess.js'
import { CLASSIFICATIONS, MODE, MODES, type ModeId, type Question, type Result } from './contracts'

type Edition = {id:number;day:string;version:number;attempts:number;finished:number;average:number|null; latest:number}
type Snapshot = {promoting:number|null;day:string;today:string;tomorrow:string;timezone:string;revision:number;version:number;attempts:number
  slots:Partial<Record<ModeId,string>>;history:Edition[];status:string;drafts:{day:string;revision:number}[]
  log:{id:number;stamp:string;action:string;detail:string}[]}
type Candidate = {id:string;question:Question;answer:Result;evidence:Record<string,unknown>;uses:number;last:string|null;actual?:number;delta?:number}
type Search = {candidates:Candidate[];alternatives:Candidate[];notice:string;history:{id:number;puzzle:string;filters:string;rejected:number}[]}
const side = ['White','Black']
const fields: Record<ModeId, [string,string,string[] | 'number' | 'checkbox' | 'text'][]>={
  evaluation:[['evaluation','Evaluation (White)','number'],['exact','Exact Match Only','checkbox'],['phase','Phase',['middlegame','endgame']],['side','Side to move',side]],
  elo:[['rating','Rating','number'],['range','Range ±','number'],['side','Target player',side]],
  mate:[['mate','Mate in (3–15)','number'],['side','Side to move',side]],
  hunter:[['label','Classification',CLASSIFICATIONS],['theme','Theme',['quiet','check','capture','sacrifice']]],
  judge:[['label','Classification',CLASSIFICATIONS],['theme','Theme',['quiet','check','capture','sacrifice']]],
  opening:[['opening','Opening family','text'],['variation','Variation','text'],['eco','ECO','text'],['visible','Visible plies (1–8)','number']],
}

function Preview({item}: {item:Candidate}) {
  const q=item.question
  const lines = q.mode==='elo' ? [q.moves] : item.answer.solutions ?? [item.answer.line ?? []]
  const [index,setIndex]=useState(0)
  const [ply,setPly]=useState(0)
  const frames=makeFrames(q.mode==='opening'?DEFAULT_POSITION:q.fen,lines[index])
  return <>
    <h2>Preview</h2>
    <div className="board-row"><Board frame={frames[ply]} fen={frames[ply].fen} black={q.orientation==='Black'}/></div>
    <div className="spread">
      <button aria-label="Previous move" className="icon-button" disabled={!ply} onClick={()=>setPly(ply-1)}><ChevronLeft/></button>
      <span>{ply}/{frames.length-1} {frames[ply].san}</span>
      <button aria-label="Next move" className="icon-button" disabled={ply===frames.length-1} onClick={()=>setPly(ply+1)}><ChevronRight/></button>
    </div>
    <input aria-label="Preview ply" type="range" min="0" max={frames.length-1} value={ply} onChange={e=>setPly(+e.target.value)}/>
    {lines.length>1 && <label>Continuation<select value={index} onChange={e=>{setIndex(+e.target.value);setPly(0)}}>
      {lines.map((l,i)=><option value={i} key={i}>{l[0]}</option>)}</select></label>}
    <h3>{q.mode==='hunter'? q.target+' · ':''}{String(item.answer.answer)} · {String(item.evidence.difficulty)} · Validated</h3>
    {item.actual!==undefined && <p>Displayed evaluation {item.actual.toFixed(1)} · Difference {item.delta?.toFixed(1)}</p>}
    <p>{item.answer.explanation}</p>
    <p>Used {item.uses} times {item.last && '· Last on '+item.last}</p>
    <details><summary>Evidence and source</summary><pre>{JSON.stringify(item,null,2)}</pre></details>
  </>
}

export default function ControlRoom() {
  const [data,setData]=useState<Snapshot|null>(null)
  const [mode,setMode]=useState<ModeId>('evaluation')
  const [filters,setFilters]=useState<Record<string,unknown>>({})
  const [results,setResults]=useState<Search|null>(null)
  const [past,setPast]=useState<Search['history']>([])
  const [index,setIndex]=useState(0)
  const [skip,setSkip]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [feedback,setFeedback]=useState('')
  const [override,setOverride]=useState(false)
  const selected=results?.candidates[index]
  function reset() {setResults(null);setSkip([]);setIndex(0)}
  function clear() {reset();setData(null);setPast([]);setFilters({});setOverride(false)}
  async function run(fn:()=>Promise<void>) {
    if (busy) return
    setBusy(true);setMessage('');setFeedback('')
    try { await fn() } catch(e) {
      if (e instanceof ApiError && e.status===401) clear()
      setMessage((e as Error).message)
    } finally {setBusy(false)}
  }
  async function manage(action:string,extra:object={}) {
    const next=await request<Snapshot>('/api/admin',{action,day:data?.day,revision:data?.revision,version:data?.version,...extra})
    if (action==='logout') {clear();return}
    if (next.day!==data?.day || action==='publish') {reset();setOverride(false)}
    setData(next)
    if (action==='accept') setFeedback('Saved '+MODE[mode].name+' · '+Object.keys(next.slots).length+' of 6 modes ready')
    if (action==='balance') setFeedback('Balanced daily draft saved for '+next.day)
    if (action==='publish') setFeedback((next.day===next.today?'Published':'Scheduled')+' version '+next.version+' for '+next.day)
  }
  useEffect(()=>{ void run(()=>manage('overview')) },[])
  useEffect(()=>{
    if (!data) return
    const timer=setInterval(()=>{void request<Snapshot>('/api/admin',{action:'overview',day:data.day}).catch(e=>{
      if (e instanceof ApiError && e.status===401) clear()
    })},60000)
    return ()=>clearInterval(timer)
  },[data])
  function login(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const key=new FormData(e.currentTarget).get('key')
    e.currentTarget.reset()
    void run(async()=>{await request('/api/admin/login',{key});await manage('overview')})
  }
  function search(next=false,recover?:string,reject?:string,which=mode) {
    void run(async()=>{
      const exclude=next ? [...skip,...(results?.candidates.map(c=>c.id) ?? [])].slice(-100) : []
      const response=await request<Search>('/api/admin/search',{mode:which,filters:recover?{}:filters,skip:exclude,recover,reject})
      if (response.notice) setFeedback('Search finished. Review the results beside the filters.')
      setSkip(exclude);setResults(response);setPast(response.history);setIndex(0)
      if (recover) {setMode(which);setFilters({})}
    })
  }
  if (!data) return <main className="login">
    <a className="back-link" href="/">Chesstle</a><h1>Control Room</h1>
    <form onSubmit={login}><label>Administrator key<input type="password" name="key" autoComplete="current-password" required/></label>
    <button className="button button--primary" disabled={busy}>Sign in</button></form>
    <p role="alert">{message}</p>
  </main>
  function publish() {
    if (!data) return
    const text = 'Create version '+(data.version+1)+' for '+data.day+'? '+data.attempts+' existing attempts on the current version will stay there. New attempts will use this edition.'+(data.promoting?' This will also retire tomorrow’s schedule.':'')
    if (window.confirm(text)) void run(()=>manage('publish',{confirm:true,attempts:data.attempts,override}))
  }
  const selectDay=(day:string)=>void run(()=>manage('overview',{day}))
  return <main className="control wide">
    <div className="spread"><h1>Control Room</h1><button className="text-button" disabled={busy} onClick={()=>run(()=>manage('logout'))}><LogOut size={17}/>Sign out</button></div>
    <div className="admin-feedback">
      {message && <p className="error" role="alert">{message}</p>}
      <span role="status">{busy ? 'Working… Engine generation may take a minute.' : feedback}</span>
    </div>
    <fieldset disabled={busy}>
      <div className="spread">
        {[data.today,data.tomorrow].map((day,i)=>{
          const edition=data.history.find(e=>e.day===day && e.latest)
          return <button className="text-button" key={day} onClick={()=>selectDay(day)}>{i?'Tomorrow':'Today'} · {edition?'v'+edition.version+' · '+edition.attempts+' attempts':'Unpublished'}</button>
        })}
        <label>Date · {data.timezone}<input type="date" value={data.day} onChange={e=>e.target.value && selectDay(e.target.value)}/></label>
        <button className="text-button" onClick={()=>selectDay(data.day)}>Refresh</button>
      </div>
      <div className="editor">
        <section>
          <h2>Mode</h2>
          {MODES.map(m=><div className="spread mode-edit" key={m.id}>
            <button className="text-button" aria-pressed={m.id===mode} onClick={()=>{setMode(m.id);reset();setPast([]);setFilters({})}}>{m.name}</button>
            {data.slots[m.id] && <button className="text-button" onClick={()=>search(false,data.slots[m.id],undefined,m.id)}>Preview</button>}
          </div>)}
          <h2>Search</h2>
          <form onSubmit={e=>{e.preventDefault();search()}}>
            {[...fields[mode],['difficulty','Difficulty',['easy','medium','hard']] as [string,string,string[]]].map(([key,label,type])=>{
              function update(v:unknown) {
                const copy={...filters,[key]:v}
                if (v==='') delete copy[key]
                setFilters(copy);reset()
              }
              return <label key={key}>{label}
                {Array.isArray(type) ? <select value={String(filters[key]??'')} onChange={e=>update(e.target.value)}>
                  <option value="">Any</option>{type.map(v=><option key={v}>{v}</option>)}</select>
                  : type==='checkbox' ? <input type="checkbox" checked={!!filters[key]} onChange={e=>update(e.target.checked)}/>
                  : <input type={type} step={key==='evaluation'?'.1':1} value={String(filters[key]??'')}
                    onChange={e=>update(type==='number' && e.target.value!==''?+e.target.value:e.target.value)}/>}
              </label>
            })}
            {mode==='evaluation' && <p>Exact first, then within ±0.1 unless exact only.</p>}
            <button className="button button--secondary">Find candidates</button>
          </form>
          <details><summary>Recent previews</summary>{past.map(h=><button className="text-button" key={h.id} onClick={()=>search(false,h.puzzle)}>
            {h.rejected?'Rejected · ':''}{h.puzzle.slice(0,8)} · {h.filters}</button>)}</details>
        </section>
        <section>
          {results?.notice && <p role="status">{results.notice}</p>}
          {!!results?.alternatives?.length && !selected && <button className="button button--secondary" onClick={()=>{
            setResults({...results,candidates:results.alternatives,alternatives:[]})
            setIndex(0)
          }}>Review alternatives ({results.alternatives.length})</button>}
          {selected ? <><Preview item={selected} key={selected.id}/>
            <div className="spread">{results!.candidates.map((c,i)=><button className="icon-button" key={c.id} aria-pressed={index===i} onClick={()=>setIndex(i)}>{i+1}</button>)}</div>
            <button className="button button--primary" onClick={()=>run(()=>manage('accept',{id:selected.id}))}>Accept & save draft</button>
            <div className="spread"><button className="text-button" onClick={()=>search(true)}>Regenerate</button>
            <button className="text-button" onClick={()=>search(true,undefined,selected.id)}>Reject & regenerate</button></div>
          </> : !results && <p>Select a saved puzzle or search to preview a position.</p>}
        </section>
      </div>
      <h2>Publication · {data.day}</h2>
      {data.promoting && <p>Publishing this promotion will retire tomorrow’s schedule. Prepare another edition for tomorrow.</p>}
      <p>{data.revision?'Draft '+data.revision:'No saved edits'} · {Object.keys(data.slots).length}/6 · {data.status} · {data.attempts} affected attempts</p>
      <div className="spread">
        <button className="text-button" onClick={()=>{if(confirm('Replace this draft with a balanced selection?')) void run(()=>manage('balance'))}}>Create balanced draft</button>
        {data.day===data.today && <button className="text-button" onClick={()=>{if(confirm('Copy tomorrow’s scheduled edition into today’s draft?')) void run(()=>manage('promote'))}}>Promote tomorrow to draft</button>}
        <label>Override difficulty<input type="checkbox" checked={override} onChange={e=>setOverride(e.target.checked)}/></label>
        <button disabled={!data.revision || data.day<data.today} className="button button--primary" onClick={publish}>{data.day>data.today?'Schedule':data.version?'Replace active challenge':'Publish'}</button>
      </div>
      <h2>Saved drafts</h2>
      {data.drafts.map(d=><button className="text-button" key={d.day} onClick={()=>selectDay(d.day)}>{d.day} · revision {d.revision}</button>)}
      <h2>Publication history</h2>
      {data.history.map(e=><div className="spread" key={e.id}>
        <span>{e.day} · v{e.version} · {e.latest ? e.day>data.today?'Scheduled':e.day===data.today?'Active':'Archived':'Superseded'} · {e.finished}/{e.attempts} finished · Mean {e.average??'—'}</span>
        <button className="text-button" onClick={()=>{if(confirm('Restore this version to the draft for '+data.day+'? Publish separately to apply.')) void run(()=>manage('restore',{source:e.id}))}}>Restore to draft</button>
      </div>)}
      <details><summary>Latest audit events · UTC</summary>{data.log.map(l=><p key={l.id}>{l.stamp} · {l.action} · {l.detail}</p>)}</details>
    </fieldset>
  </main>
}
