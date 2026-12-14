'use client';
import { asScience, units, type Settings, type Detail, type Reading, type Comparison, type Science } from './model';
import { useState } from 'react';

export function valueText(row?:Reading) {
  return !row||row.value===''?'Not recorded':String(row.value)+' '+(units[row.unit]||row.unit);
}
function summarize(data:Science,config:Settings) {
  const values:Record<string,string>={};
  for(const [k,v] of Object.entries(data.fields)) {
    if(v!=null && v!=='') values[k.replaceAll('_',' ')]=String(v).replace('T00:00',' 00:00');
  }
  for(const p of config.params) {
    const item=data.readings[p.code];
    if(item) {
      values[p.name]=valueText(item);
      const info=[item.method,item.stage,item.analyzed?.replace('T',' '),item.instrument,item.notes,item.exception].filter(Boolean);
      if(info.length)values[p.name+' details']=info.join(' · ');
    }
  }
  return values;
}
export function History({detail,config,current}:{detail:Detail;config:Settings;current:Science}) {
  const options=detail.history;
  const [version,setVersion]=useState(detail.draft?0:Math.min(1,options.length-1));
  const [changesOnly,setChangesOnly]=useState(true);
  const old=options[version];
  if(!old)return <p>No revision has been submitted yet.</p>;
  const previous=summarize(asScience(old.data),config),active=summarize(current,config);
  const keys=[...new Set([...Object.keys(active), ...Object.keys(previous)])];
  const changed=keys.filter(k=>active[k]!==previous[k]);
  return <section className="cw-section"><h2>Revision history</h2>
    <div className="cw-row cw-history">
      <label>Compare with<select value={version} onChange={e=>setVersion(Number(e.target.value))}>
        {options.map((h,i)=><option key={h.number} value={i}>Revision {h.number} · {h.submitted.replace('T',' ')}</option>)}
      </select></label>
      {changed.length>0&&<button className="cw-link" type="button" aria-pressed={changesOnly} onClick={()=>setChangesOnly(v=>!v)}>{changesOnly?'Show all fields':'Show '+changed.length+' changes'}</button>}
    </div>
    <div className="cw-compare" tabIndex={0} role="region" aria-label="Revision comparison"><table><thead><tr><th>Observation</th><th>Revision {old.number}</th><th>{detail.draft?'Draft':'Current'}</th></tr></thead>
      <tbody>{(changed.length&&changesOnly?changed:keys).map(key=><tr key={key} className={active[key]===previous[key]?'':'cw-changed'}>
        <th>{key}</th><td>{previous[key]??'Not recorded'}</td><td>{active[key]??'Not recorded'}</td>
      </tr>)}</tbody></table></div>
  </section>;
}

export function CompareSheet({comparison,science,config,apply}:{comparison:Comparison;science:Science;config:Settings;apply:(science:Science)=>void}) {
  const [selection,set]=useState<string[]>([]);
  const {incoming,source}=comparison;
  const rows=config.params.filter(p=>incoming.readings[p.code]).map(p=>({code:p.code,name:p.name,old:valueText(science.readings[p.code]),next:valueText(incoming.readings[p.code])}));
  if(incoming.temp!=null)rows.unshift({code:'temp',name:'Water temperature',old:science.fields.temp_entered_value==null?'Not recorded':science.fields.temp_entered_value+' °'+science.fields.temp_entered_unit,next:incoming.temp+' °C'});
  const changed=rows.filter(row=>row.old!==row.next);
  function merge(){
    const next=structuredClone(science);
    for(const code of selection) {
      if(code==='temp'){next.fields.temp_entered_value=incoming.temp;next.fields.temp_entered_unit='C';}
      else next.readings[code]=incoming.readings[code];
    }
    next.fields.revision_note='Compared with '+source+'. Updated '+changed.filter(r=>selection.includes(r.code)).map(r=>r.name).join(', ')+'.';
    apply(next);
  }
  return <section className="cw-section">
    <h2>Compare spreadsheet</h2><p>{source}. Blanks never replace a reading. Selected values bring their source method and need their own analysis details.</p>
    {changed.length?<><div className="cw-compare" tabIndex={0} role="region" aria-label="Workbook comparison"><table><thead><tr><th>Use</th><th>Parameter</th><th>Saved</th><th>Spreadsheet</th></tr></thead>
      <tbody>{changed.map(r=><tr key={r.code}><td><input type="checkbox" aria-label={'Use '+r.name} checked={selection.includes(r.code)} onChange={e=>set(e.target.checked?[...selection,r.code]:selection.filter(k=>k!==r.code))}/></td><th>{r.name}</th><td>{r.old}</td><td>{r.next}</td></tr>)}</tbody></table></div>
      <button type="button" className="btn btn-primary" disabled={!selection.length} onClick={merge}>Use selected in draft</button></>:<p>No different numeric readings.</p>}
  </section>;
}
