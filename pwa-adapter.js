'use strict';
const pwaKey=(name,age)=>JSON.stringify([String(name),String(age)]);
const pwaInt=v=>v===null||v===''||v===undefined?null:Number.isInteger(Number(v))&&Number(v)>=0?Number(v):null;
const pwaDate=v=>{let s=String(v??'');if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(0,10);let m=s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);return m?m[3]+'-'+m[2]+'-'+m[1]:''};
function pwaAssert(ok,msg){if(!ok)throw Error('JSON: '+msg)}
async function decodePwa(raw,{demo=false}={}){
 const envelope=JSON.parse(raw),d=envelope.data,hash=envelope.checksum;
 pwaAssert(d?.schema_version==='1.0.0'&&hash?.algorithm==='sha256'&&/^[0-9a-f]{64}$/.test(hash.value),'схема или контрольная сумма не поддерживается');
 const body=raw.match(/"data"\s*:\s*([^\r\n]+)\r?\n\s*}\s*$/)?.[1];
 pwaAssert(body&&JSON.stringify(JSON.parse(body))===JSON.stringify(d),'формат контрольной суммы');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),x=>x.toString(16).padStart(2,'0')).join('');
 pwaAssert(digest===hash.value,'SHA-256 не совпадает');
 for(const k of ['matches','participations','scorers','standings','sheets','weeks'])pwaAssert(Array.isArray(d[k]),'нет массива '+k);
 pwaAssert(d.counts&&d.overview&&d.filters&&pwaDate(d.as_of)&&Number.isFinite(Date.parse(d.updated_at)),'неполные метаданные');
 const map=new Map(),official=new Set(),teams=new Map(),rows=[],participants=new Set(),confirmed=new Set();
 const regTeam=(name,age)=>{pwaAssert(typeof name==='string'&&name.trim()&&/^\d{4}(?:-\d{4})?$/.test(String(age)),'неверная команда');let id=pwaKey(name,age);if(!teams.has(id))teams.set(id,{id,name,age:String(age)});return id};
 for(const m of d.matches){let id=String(m.ID??'');pwaAssert(id&&!map.has(id),'повтор ID матча');map.set(id,m);let oid=String(m['Официальный ID ФХМО']??'');if(oid){pwaAssert(!official.has(oid),'повтор официального ID');official.add(oid)}}
 for(const p of d.participations){let mid=String(p.match_id),id=regTeam(p.team,p.age),key=JSON.stringify([mid,id]);pwaAssert(map.has(mid)&&!participants.has(key),'неверная ссылка или дубликат участия');participants.add(key);confirmed.add(mid);
  for(const k of ['games','wins','losses','draws','goals_for','goals_against','penalties','penalty_minutes'])pwaAssert(Number.isInteger(p[k])&&p[k]>=0,'некорректный показатель '+k);
  pwaAssert(p.games===1&&p.wins+p.losses+p.draws===1,'некорректный итог участия');
  const m=map.get(mid);pwaAssert(m['Учитывать в статистике']==='Да','неподтверждённое участие');
  const home=String(m['Хозяева']??''),away=String(m['Гости']??''),norm=v=>v.toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]/g,'');
  const side=norm(home)===norm(p.team)?'home':norm(away)===norm(p.team)?'away':null;
  rows.push({id:key,registryId:mid,teamId:id,opponent:side==='home'?away:side==='away'?home:home+' — '+away,competition:String(p.competition??''),date:pwaDate(m['Дата']),status:'finished',gf:p.goals_for,ga:p.goals_against,wins:p.wins,losses:p.losses,draws:p.draws,penalties:p.penalties,penaltyMinutes:p.penalty_minutes,week:p.week_start,raw:m});
 }
 for(const s of d.standings)regTeam(s.team,s.age);
 for(const m of d.matches){
   const mid=String(m.ID);if(confirmed.has(mid))continue;
   const age=String(m['Год рождения']??''), home=String(m['Хозяева']??''),away=String(m['Гости']??'');
   const norm=v=>v.toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]/g,'');
   const names=Array.isArray(d.filters.teams)?d.filters.teams.slice(1).map(String):[];
   for(const [name,opponent] of [[home,away],[away,home]]){
    const canonical=names.find(n=>norm(n)===norm(name))||(/^химик[\s-]*мособлспорт/i.test(name)?name:null);
    if(!canonical||!/^\d{4}(?:-\d{4})?$/.test(age))continue;
    let id=regTeam(canonical,age);if(rows.some(r=>r.registryId===mid&&r.teamId===id))continue;
    rows.push({id:JSON.stringify([mid,id]),registryId:mid,teamId:id,opponent,competition:String(m['Точное соревнование']??''),date:pwaDate(m['Дата']),status:/предстоящ/i.test(String(m['Статус результата']))?'scheduled':'review',gf:null,ga:null,raw:m});
   }
 }
 const sums={games:0,wins:0,losses:0,draws:0,goals_for:0,goals_against:0,penalties:0,penalty_minutes:0};
 for(const p of d.participations)for(const k in sums)sums[k]+=p[k];
 for(const k in sums)pwaAssert(sums[k]===d.overview[k],'итоги не совпадают: '+k);
 pwaAssert(d.counts.registry_rows===map.size&&d.counts.unique_official===official.size&&d.counts.confirmed_results===confirmed.size&&d.counts.confirmed_participations===participants.size,'не совпадают контрольные количества');
 for(const s of d.scorers)pwaAssert(participants.has(JSON.stringify([String(s.match_id),pwaKey(s.team,s.age)]))&&Number.isInteger(s.goals)&&s.goals>=0,'неверная строка снайперов');
 return {schemaVersion:1,demo,updatedAt:d.updated_at,teams:[...teams.values()],matches:rows,pwa:d,raw,checksum:hash.value};
}
if(typeof module!=='undefined')module.exports={decodePwa};
