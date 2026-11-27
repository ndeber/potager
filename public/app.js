import { placementConflictEdges } from '/placement-view.mjs';
import { isPlannedGroundMonth } from '/crop-square-view.mjs';
import { createPlanningContext, calculatedCycleRange, planningDate, periodBounds, suggestCycleDefaults, suggestPlacementCells, resolveCrop, assessPlacement, getWarnings, getPlanningTags, getPlanningProfile, getHeightProfiles, effectiveEvents, PLACEMENT_WARNING_CODES } from '/domain.mjs';
import { createCalendarView } from '/calendar-view.mjs';
import { renderPlantLayout } from '/plant-layout.mjs';
import { cropPhoto } from '/crop-photos.mjs';
const { buildAnnualCalendar, buildCycleCalendar } = createCalendarView({periodBounds,suggestCycleDefaults,resolveCrop,effectiveEvents});
const $ = (selector, node = document) => node.querySelector(selector);
const $$ = (selector, node = document) => [...node.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e = escapeHTML;
const MONTHS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const SHORT = ['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];
const TYPES = {feuille:'Feuille',racine:'Racine',fruit:'Fruit',fleur:'Fleur'};
const TYPE_ICONS = {feuille:'❧',racine:'♧',fruit:'●',fleur:'✺'};
const EVENTS = {rootLift:'Racines arrachées',forcingStart:'Forçage démarré',forcingHarvest:'Chicons récoltés',emergence:'Levée observée',establishment:'Établissement confirmé',soilPreparation:'Terre préparée',rectification:'Rectification',sowing:'Semis réalisé',germination:'Levée constatée',loss:'Perte de plants',repot:'Repiquage en godet',planting:'Mise en place',harvest:'Récolte',observation:'Observation',disease:'Maladie ou ravageur',care:'Intervention',end:'Fin de culture'};
const FAMILIES = {'Montiacées':['#a8c8b0','#345d40'],'Aizoacées':['#acd0bd','#335d4b'],'Rosacées':['#dfb1ad','#743e3a'],'Alliacées':['#8ec4cc','#24494e'],'Amaryllidacées':['#8ec4cc','#24494e'],'Apiacées':['#dea66e','#644222'],'Astéracées':['#c2d49b','#455c2a'],'Brassicacées':['#9ebd83','#354e28'],'Chénopodiacées':['#dfd77d','#635e26'],'Amaranthacées':['#dfd77d','#635e26'],'Cucurbitacées':['#ecc36d','#70511e'],'Fabacées':['#a9b4d7','#3a496b'],'Lamiacées':['#c6a8ca','#69486e'],'Poacées':['#e4d585','#68602d'],'Polygonacées':['#b3a2d0','#51446e'],'Solanacées':['#cb8da0','#67374b'],'Valérianacées':['#8bb3a1','#284f3e'],'Caprifoliacées':['#8bb3a1','#284f3e']};
const paths={sprout:'M12 21v-9M12 14C4 15 3 10 3 5c6 0 10 2 9 9ZM12 12c-1-6 3-9 9-9 0 6-3 10-9 9Z',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',book:'M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2V4ZM12 6v15',seed:'M12 21c-4-4-7-7-7-11a7 7 0 0 1 14 0c0 4-3 7-7 11ZM12 18V6M8 10l4 3 4-3',journal:'M5 3h14v18H5zM9 7h6M9 11h6M9 15h4M3 7h3M3 11h3M3 15h3',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',pin:'M12 22s8-8 8-14a8 8 0 0 0-16 0c0 6 8 14 8 14ZM12 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6',plus:'M12 5v14M5 12h14',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',close:'M6 6l12 12M18 6 6 18',search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM15 15l6 6',sun:'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 1v2M12 21v2M1 12h2M21 12h2M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',clock:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM12 6v6l4 3',check:'M5 12l4 4L19 6',warning:'m12 3 10 18H2L12 3ZM12 9v5M12 17h.01',photo:'M4 6h4l2-3h4l2 3h4a1 1 0 0 1 1 1v13H3V7a1 1 0 0 1 1-1ZM12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8',download:'M12 3v12M7 10l5 5 5-5M4 16v5h16v-5',upload:'M12 16V4M7 9l5-5 5 5M4 16v5h16v-5',edit:'m15 3 6 6-12 12H3v-6L15 3ZM12 6l6 6',leaf:'M20 3C8 1 0 8 5 16s16 6 15-13ZM5 19 16 8',arrow:'M4 12h16M14 6l6 6-6 6',lock:'M6 10h12v11H6zM8 10V6a4 4 0 0 1 8 0v4',link:'m9 15 6-6M8 17l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 7l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0',calendar:'M3 5h18v16H3zM3 10h18M7 2v6M17 2v6',drop:'M12 2S4 12 4 16a8 8 0 0 0 16 0C20 12 12 2 12 2Z'};
Object.assign(paths,{soil:'M3 20h18M4 16c3-3 5 3 8 0s5-3 8 0M8 2l8 8M11 5l-5 6 4 4 6-5M5 12l-2 4',seed:'M3 19h18M6 22h12M5 6c-2 0-2 4 0 5s4-3 2-4L5 6ZM14 3c-2 0-2 4 0 5s4-3 2-4l-2-1ZM17 11c-2 0-2 4 0 5s4-3 2-4l-2-1Z',plant:'M2 16h7M15 16h7M9 16l3 6 3-6M12 16V8M12 11C6 12 4 8 4 4c6 0 9 3 8 7ZM12 9c0-5 3-7 8-7 0 5-3 8-8 7Z',harvest:'M3 10h18l-2 11H5L3 10ZM2 10h20M7 10l3-8M17 10l-3-8M8 14v4M12 14v4M16 14v4'});
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.leaf}"/></svg>`;
let state=null, summary={tasks:[],warnings:[]}, plan={cells:[]}, selectedCell=null, boardId=null, month=null, view='plan', cropSearch='', journalMonth='', journalBoard='', semisBoard='', paintId=0;
let toastTimer;
const today=()=>new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=(s,precision='day')=>{if(!s)return 'À préciser'; if(precision==='half-start'||precision==='half-end')precision='month'; const d=new Date(s.slice(0,10)+'T12:00:00'); if(Number.isNaN(d.valueOf()))return s;return new Intl.DateTimeFormat('fr-FR',precision==='month'?{month:'long',year:'numeric'}:{day:'numeric',month:'short',year:'numeric'}).format(d)};
const monthLabel=m=>m?`${MONTHS[Number(m.slice(5,7))-1]} ${m.slice(0,4)}`:'';
const cellName=i=>`${'ABCDEF'[Math.floor(i/3)]}${i%3+1}`;
const familyColors=f=>FAMILIES[f]||['#c8cfbb','#495c3d'];
const familyStyle=f=>{const c=familyColors(f);return `--family:${c[0]};--family-ink:${c[1]}`};
const cropBy=id=>state?.crops.find(c=>c.id===id);
function resolvedCrop(id){return resolveCrop(state,id)||{}}
const cycleCrop=c=>c?.cropSnapshot?.name?c.cropSnapshot:resolvedCrop(c?.cropId);
const boardBy=id=>state?.boards.find(b=>b.id===id);
const cropName=id=>resolvedCrop(id).name||'Culture';
const rootCropId=id=>resolvedCrop(id).rootId||id;
const rangeLabel=(a,b,unit)=>a!=null?String(a)+(b!=null&&b!==a?'–'+b:'')+' '+unit:'À préciser';
function occupancyLabel(c){if(c.planningConflicts?.includes('occupancy'))return 'Durée à vérifier';let duration;if(c.perennial)return 'Vivace · plusieurs années';if(c.occupancyDurationPreference==='day')duration=rangeLabel(c.occupancyDaysMin,c.occupancyDaysMax,'jours');else if(c.occupancyDurationPreference==='month')duration=rangeLabel(c.occupancyMonthsMin,c.occupancyMonthsMax,'mois');else if(c.occupancyDurationPreference==='year'||c.occupancyYears)duration=rangeLabel(c.occupancyYears,c.occupancyYears,'ans');else duration=c.occupancyMonthsMin!=null?rangeLabel(c.occupancyMonthsMin,c.occupancyMonthsMax,'mois'):rangeLabel(c.occupancyDaysMin,c.occupancyDaysMax,'jours');return duration==='À préciser'?duration:duration+(c.occupancyReference==='sowing'?' depuis le semis':c.occupancyReference==='planting'?' après la mise en place':' · point de départ à préciser')}

function heightProfileLabel(profile){const min=profile.heightMinCm,max=profile.heightMaxCm??profile.heightCm;return profile.label+' : '+(profile.valueKind==='upper-bound'?'jusqu’à '+max+' cm':profile.valueKind==='approximate'?'≈ '+max+' cm':rangeLabel(min??max,max,'cm'));}
function heightLabel(c){const profiles=getHeightProfiles(c);if(profiles.length)return profiles.map(heightProfileLabel).join(' · ');const min=c.heightMinCm??c.heightCmMin;if(min!=null)return rangeLabel(min,c.heightMaxCm??c.heightCm,'cm');if(c.heightCm!=null)return c.heightCm+' cm';return c.heightMaxCm!=null?'Jusqu’à '+c.heightMaxCm+' cm':'À préciser';}
function rotationFact(c){
  if(Number.isFinite(c.rotationYears)&&c.rotationYears>=0)return {label:`${c.rotationYears} année${c.rotationYears>1?'s':''} suivante${c.rotationYears>1?'s':''}`,title:''};
  const recommendation=c.rotationRecommendation;
  if(!['none-prescribed','not-concerned'].includes(recommendation?.status))return {label:'—',title:''};
  const meaning=recommendation.status==='not-concerned'?'La rotation ne concerne pas la culture installée ; aucun délai de retour après retrait n’est défini.':'Aucun délai de retour chiffré n’est prescrit ; cette mention ne signifie pas un délai nul.';
  return {label:'Pas de délai prescrit',title:meaning};
}
function nurseryLabel(c){if(c.planningConflicts?.includes('nursery'))return 'Délai à vérifier';if(c.nurseryDurationPreference==='day-range')return rangeLabel(c.nurseryDaysMin,c.nurseryDaysMax,'jours');if(c.nurseryDurationPreference==='months')return c.nurseryMonths!=null?c.nurseryMonths+' mois':'Durée à préciser';return c.nurseryDays!=null?`${c.nurseryDaysApproximate?'≈ ':''}${c.nurseryDays} jours${c.nurseryDaysApproximate&&c.nurseryMonths!=null?' ('+c.nurseryMonths+' mois dans la source)':''}`:c.nurseryDaysMin!=null?rangeLabel(c.nurseryDaysMin,c.nurseryDaysMax,'jours'):c.nurseryMonths!=null?c.nurseryMonths+' mois':'Durée à préciser selon les conditions'}

function placementFlags(c){const text=[c.layout,...(Array.isArray(c.placementConstraints)?c.placementConstraints:[c.placementConstraints])].filter(Boolean).join(' ');return [[c.needsBorder||c.borderRequired,/bordure|bord d|allée/i,'Bordure nécessaire'],[c.needsTrellis||c.trellisRequired,/paliss|treill|rame/i,'Palissage à prévoir'],[c.needsStake,/tuteur/i,'Tuteur à prévoir']].filter(([needed,pattern])=>needed&&!pattern.test(text)).map(([, ,label])=>label)}

const cycleName=id=>{const c=state.cycles.find(x=>x.id===id);return c?`${cropName(c.cropId)} · ${boardBy(c.boardId)?.name||''}`:''};
const statusLabel=c=>c.cancelled?'Annulée':c.actualEnd?'Terminée':c.actualStart?'En place':c.actualSoilPreparation?'Terre préparée':'Planifiée';
function notify(message,error=false){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').className=`toast visible${error?' error':''}`;toastTimer=setTimeout(()=>$('#toast').className='toast',6500)}
async function api(path,options={}){const response=await fetch(path,{...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});const data=await response.json().catch(()=>({error:'Réponse illisible du serveur.'}));if(!response.ok){if(response.status===409){await loadState();notify('Les données ont changé. La vue a été actualisée ; recommence cette action.',true)}throw new Error(data.error||'Cette action n’a pas abouti.')}return data}
async function loadState(){const data=await api('/api/state');setPayload(data);return data}
function setPayload(data){state=data.state;summary=data.summary||{tasks:[],warnings:[]};summary.tasks||=[];summary.warnings||=[];if(!month)month=state.settings?.month||today().slice(0,7);if(!boardId||!boardBy(boardId))boardId=state.boards.find(b=>b.active)?.id||state.boards[0]?.id;}
async function action(type,data={},id){const payload=await api('/api/action',{method:'POST',body:JSON.stringify({revision:state.revision,action:{type,data,...(id?{id}:{})}})});setPayload(payload);return payload}
function navigate(target){location.hash=target;if(view===target)render()}
function button(text,act,cls='',extra=''){return `<button type="button" class="button ${cls}" data-action="${act}" ${extra}>${text}</button>`}
function cropOptions(selected='',blank='Choisir une culture'){const roots=state.crops.filter(c=>!c.parentId).sort((a,b)=>a.name.localeCompare(b.name,'fr'));return `<option value="">${blank}</option>`+roots.map(c=>`<option value="${e(c.id)}" ${selected===c.id?'selected':''}>${e(c.name)}</option>`+state.crops.filter(v=>v.parentId&&resolvedCrop(v.id).rootId===c.id).map(v=>`<option value="${e(v.id)}" ${selected===v.id?'selected':''}>↳ ${e(v.name)}</option>`).join('')).join('')}
function boardOptions(selected='',blank=false){return (blank?'<option value="">Tous les bacs</option>':'')+state.boards.map(b=>`<option value="${e(b.id)}" ${selected===b.id?'selected':''}>${e(b.name)}${b.active?'':' · inactive'}</option>`).join('')}
function emptyState(title,text,actionHtml='',symbol='sprout'){return `<div class="empty-state"><div class="empty-icon">${icon(symbol)}</div><h2>${title}</h2><p>${text}</p>${actionHtml}</div>`}
function shell(content){const nav=[['plan','grid','Mon potager'],['fiches','book','Les fiches'],['semis','seed','Semis & tâches'],['journal','journal','Événements'],['reglages','settings','Réglages']];return `<div class="shell"><aside class="sidebar"><a href="#plan" class="brand" aria-label="Carnet de potager, accueil"><svg class="brand-symbol" viewBox="0 0 40 50"><path d="M20 45V24M20 30C6 31 3 19 5 10c13 0 19 8 15 20ZM20 24C18 10 26 3 36 3c1 12-4 23-16 21" fill="none" stroke="currentColor" stroke-width="2"/></svg><div class="brand-word serif">Carnet<br>de potager<small>CULTIVER AU FIL DU TEMPS</small></div></a><nav class="navigation" aria-label="Navigation principale">${nav.map(([id,s,label])=>`<a href="#${id}" class="nav-item ${view===id?'active':''}" title="${label}" ${view===id?'aria-current="page"':''}>${icon(s)}<span>${label}</span></a>`).join('')}</nav><div class="sidebar-note"><span class="eyebrow">Un carré après l’autre</span><p>Préparer, observer,<br>et voir pousser.</p><small><span class="connection-dot"></span>Sur cet ordinateur</small></div></aside><main class="main ${view==='plan'?'plan-main':view==='fiches'?'fiches-main':view==='semis'?'semis-main':view==='culture'?'culture-main':''}"><header class="topbar"><span class="location">${icon('pin')}${e(state.settings?.location||'Mon potager')}</span><div class="topbar-right"><span class="muted">${e(new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Paris'}).format(new Date()))}</span><span class="avatar">${icon('leaf')}</span></div></header>${content}</main></div>`}
// Rotate the display only: physical square identifiers and history stay unchanged.
const CELL_DISPLAY_ORDER=Array.from({length:3},(_,row)=>Array.from({length:6},(_,col)=>col*3+2-row)).flat();
let bedPlans=new Map();
let cropFilters={family:[],type:[],sowing:[],planting:[],harvest:[],placement:[]},cropFilterOpen=null;
const monthKind=()=>month<today().slice(0,7)?'past':month>today().slice(0,7)?'future':'current';
const isPastView=()=>monthKind()==='past';
const isFutureView=()=>monthKind()==='future';
const effectiveMode=()=>isPastView()?'actual':'plan';
const lastOfMonth=m=>{const[y,n]=m.split('-').map(Number);return`${m}-${String(new Date(y,n,0).getDate()).padStart(2,'0')}`};
function plannedBounds(c){return calculatedCycleRange(state,c,today())}
function projectedCycles(bid,index){const cached=bedPlans.get(bid);if(!cached||cached.displayMonth!==month||cached.displayMode!==effectiveMode())return[];return(cached.cells?.find(c=>c.index===index)?.cycles||[]).map(c=>typeof c==='string'?state.cycles.find(x=>x.id===c):c).filter(Boolean)}
function planningButton(text='Planifier une culture',cls='primary'){const unavailable=isPastView()||!boardBy(boardId)?.active;return button(icon('plus')+' '+text,'new-cycle',cls,unavailable?`disabled title="${isPastView()?'Le passé se complète par une action réellement effectuée.':'Active ce bac dans les réglages avant de planifier.'}"`:'')}
function cycleActionLabel(c){return c.actualStart?'Enregistrer une action':c.method==='direct'?'Déclarer le semis réalisé':'Déclarer la plantation réalisée'}
function canRecordCycle(c){return!isFutureView()&&!c.cancelled&&!c.actualEnd&&(!c.plannedStart||c.actualStart||periodBounds(c.plannedStart,c.startPrecision).start<=today())}
function miniGarden(){const beds=[...state.boards].sort((a,b)=>Math.ceil(b.bed/2)-Math.ceil(a.bed/2)||a.bed-b.bed);return`<div class="mini-bed-nav" aria-label="Choisir un bac">${beds.map(b=>`<button class="mini-bed-button ${b.id===boardId?'selected':''} ${b.active?'':'inactive'}" data-board-nav="${e(b.id)}" aria-pressed="${b.id===boardId}" title="${e(b.name)}${b.active?'':' — inactif, à activer dans Réglages'}" ${b.active?'':'disabled'}>${b.bed}</button>`).join('')}</div>`}
function upcomingTasks(){
  const end=lastOfMonth(month),start=month+'-01';
  const concerned=t=>(t.cycleIds||[t.cycleId]).some(id=>state.cycles.some(c=>c.id===id&&c.boardId===boardId&&!c.cancelled));
  const tasks=summary.tasks.filter(t=>t.status!=='done'&&concerned(t)&&t.date&&t.date<=end&&(t.dateEnd||t.date)>=start);
  const calendar=buildAnnualCalendar(state,summary,Number(month.slice(0,4)),{today:today(),boardId});
  const harvests=(calendar.months.find(m=>m.month===month)?.items||[]).filter(item=>item.type==='harvest'&&item.kind==='planned').map(item=>({...item,date:item.start,dateEnd:item.end,status:'todo',note:item.note||'Période de récolte prévue ; à confirmer au jardin.'}));
  return [...tasks,...harvests].sort((a,b)=>a.date.localeCompare(b.date)||a.label.localeCompare(b.label,'fr')).map(t=>({...t,displayMonth:month}));
}
function upcomingAction(t){
  if(t.type!=='harvest')return taskAction(t).replace('Voir la prévision','Voir la culture').replace('Compléter la prévision','Préciser les dates');
  const c=state.cycles.find(c=>c.id===t.cycleId);
  return c?.actualStart&&canRecordCycle(c)?button('Noter une récolte','harvest-event','small',`data-id="${e(c.id)}"`):button('Voir la culture','edit-cycle','small',`data-id="${e(t.cycleId)}"`);
}
function renderUpcoming(){
 const calendar=buildAnnualCalendar(state,summary,Number(month.slice(0,4)),{today:today(),boardId});
 const items=(calendar.months.find(m=>m.month===month)?.items||[]).filter(item=>item.kind==='planned').sort((a,b)=>CULTURE_STEPS.findIndex(x=>x[0]===a.type)-CULTURE_STEPS.findIndex(x=>x[0]===b.type)||(a.start||'').localeCompare(b.start||''));
 return '<section class="surface section-pad"><div class="panel-head"><h3>Actions à prévoir · '+e(monthLabel(month))+'</h3><span class="badge">'+items.length+'</span></div>'+(items.length?compactActionRows(items,{allowRecord:false}):'<p class="muted no-margin">Aucune action prévue pour ce mois.</p>')+button('Tout le calendrier','semis','ghost small')+'</section>';
}
async function render(){
  if(!state)return;view=location.hash.replace(/^#/,'').split('/')[0]||'plan';if(!['plan','fiches','semis','journal','reglages','culture'].includes(view))view='plan';const id=++paintId;
  $('#app').innerHTML=shell(({plan:renderPlan,fiches:renderCrops,semis:renderSemis,journal:renderJournal,reglages:renderSettings,culture:renderCulturePage}[view])());bindPage();
  if(view==='culture')bindCulturePage();
  if(view==='plan'&&boardId){try{const targetBoard=boardId,targetMonth=month,targetMode=effectiveMode();const p=await api('/api/plan?boardId='+encodeURIComponent(targetBoard)+'&month='+encodeURIComponent(targetMonth)+'&mode='+targetMode);if(id!==paintId)return;bedPlans.set(targetBoard,{...p,displayMonth:targetMonth,displayMode:targetMode});plan=bedPlans.get(boardId);$('#plan-grid').innerHTML=renderCells();bindPlan()}catch(err){notify(err.message,true)}}
}
function renderPlan(){
  const b=boardBy(boardId)||{},active=state.boards.filter(b=>b.active).length;
  const date=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Paris'}).format(new Date());
  return `<section class="plan-dock plan-dock-v16 plan-dock-compact" aria-label="Navigation du potager">
    <div class="plan-topline"><div class="plan-title"><h1>Mon potager</h1><time datetime="${today()}">${e(date)}</time></div></div>
    <div class="plan-calendar">
      ${renderMonthSelector()}
    </div><div class="plan-bac-control">${miniGarden()}<div class="plan-bac-info"><strong>${e(b.name||'Choisir un bac')}</strong><small>2,40 × 1,20 m · 18 carrés</small><span class="small-compass horizontal-compass" aria-label="Mini-plan des bacs : est à gauche, ouest à droite"><b>E</b><i>↔</i><b>O</b></span></div></div>
  </section>
  ${!active?`<div class="banner"><p><strong>Aucun bac actif.</strong><br>Choisis les bacs à cultiver.</p>${button('Choisir mes bacs','settings')}</div>`:''}
  <div class="garden-layout single-bed-layout"><section class="surface garden-stage" aria-label="${e(b.name||'Mon bac')}"><div class="whole-bed"><div class="garden-grid" id="plan-grid">${renderCells()}</div></div></section><div class="bed-lower-panels"><aside class="bed-action-column">${renderUpcoming()}</aside></div></div>`;
}
function renderCycleTimeline(c){
  const calendar=buildCycleCalendar(state,c.id,Number(month.slice(0,4)),{today:today()});
  const labels={sowing:'Semis',planting:'Plant',harvest:'Récolte'};
  return `<section class="cycle-timeline"><div class="cycle-timeline-heading"><h4>Son calendrier · ${calendar.year}</h4><small>Selon la mise en place</small></div><div class="cycle-timeline-grid"><span></span>${SHORT.map(m=>`<span class="cycle-month-label">${m.slice(0,1)}</span>`).join('')}${Object.entries(labels).map(([type,label])=>`<span class="cycle-row-label">${label}</span>${calendar.months.map(m=>{const items=m.byType[type]||[];return `<span class="cycle-time-mark ${items.length?'on':''} ${items.some(x=>x.kind==='actual')?'actual':''} type-${type}" title="${e(`${label} · ${monthLabel(m.month)}${items.length?' : '+items.map(x=>x.kind==='actual'?'réalisé':'prévu').join(', '):''}`)}" aria-label="${e(`${label} · ${monthLabel(m.month)} : ${items.length?'période '+(items.some(x=>x.kind==='actual')?'réalisée':'prévue'):'aucune étape datée ce mois'}`)}"></span>`}).join('')}`).join('')}</div>${calendar.unknown.length?`<p class="timeline-unknown">À préciser : ${[...new Set(calendar.unknown.map(x=>labels[x.type]||x.type))].map(e).join(', ')}.</p>`:''}<p class="timeline-footnote">${c.actualStart?'Le réalisé conserve ses dates exactes.':'Les dates prévues suivent la mise en place choisie.'} La récolte ne libère pas le carré.</p></section>`;
}

function cropIllustration(crop,{fiche=false}={}){
  const photo=cropPhoto(crop);if(!photo)return '';
  const generated=photo.sourceType==='generated',frame=photo.frame;
  if(generated&&(!frame||![frame.column,frame.row,frame.columns,frame.rows].every(Number.isInteger)||frame.columns<1||frame.rows<1||frame.column<0||frame.row<0||frame.column>=frame.columns||frame.row>=frame.rows))return '';
  const photoClass=fiche?'fiche-crop-photo':'crop-square-illustration';
  const attributes=`src="${e(photo.url)}" alt="${e(photo.alt)}" loading="lazy" width="${photo.width||600}" height="${photo.height||600}"`;
  const img=generated?`<span class="${photoClass} crop-photo-frame"><img class="crop-photo-atlas" ${attributes} style="width:${frame.columns*100}%;height:${frame.rows*100}%;left:${-frame.column*100}%;top:${-frame.row*100}%"></span>`:`<img class="${photoClass}" ${attributes}>`;
  const credit=generated?'Illustration créée pour Potager avec l’IA':photo.sourceType==='supplier'?`Photo · <a href="${e(safeUrl(photo.source))}" target="_blank" rel="noopener noreferrer">${e(photo.credit)}</a>`:`Photo illustrative · <a href="${e(safeUrl(photo.source))}" target="_blank" rel="noopener noreferrer">${e(photo.credit)}</a> · <a href="${e(safeUrl(photo.licenseUrl))}" target="_blank" rel="noopener noreferrer">${e(photo.license)}</a>`;
  return fiche?`<figure class="fiche-illustration">${img}<figcaption>${credit}</figcaption></figure>`:img;
}
function renderCropSquare(c,{cellIndex=null,history=true,sequence=false}={}){
  const crop=cycleCrop(c),name=crop.name||'Culture',metadata=[(crop.botanicalFamilies?.length?crop.botanicalFamilies:[crop.family]).filter(Boolean).join(' / '),TYPES[crop.type]].filter(Boolean).join(' · ');
  return `<div class="cell-plant crop-square-card ${sequence?'sequence-crop-card':''} ${c.actualStart?'':'is-planned'} ${isPlannedGroundMonth(c,month)?'is-ground-month':''} ${c.actualSoilPreparation?'is-locked':''}" style="${familyStyle(crop.family)}">
    ${cellIndex!==null?`<span class="cell-number">${cellName(cellIndex)}</span>`:''}
    <div class="crop-square-title">${button(e(name),'crop-detail','crop-name crop-square-heading',`data-id="${e(c.cropId)}" aria-label="Fiche variété : ${e(name)}"`)}<span class="plant-meta">${e(metadata)}</span></div>
    <div class="crop-square-main">${cropIllustration(crop)}</div>
    <div class="crop-square-footer">${button(c.actualEnd?'Réalisé':c.actualStart?'En cours':'Planifié','open-culture','crop-square-open',`data-id="${e(c.id)}" aria-label="Culture : ${e(name)}"`)}${history&&cellIndex!==null?button('Historique','square-sequence','crop-square-history',`data-board="${e(c.boardId)}" data-cell="${cellIndex}" aria-label="Historique du carré ${cellName(cellIndex)}"`):''}</div>
  </div>`;
}
function renderCells(){return CELL_DISPLAY_ORDER.map(i=>{
  const cycles=projectedCycles(boardId,i),selected=selectedCell===i,label=`Carré ${cellName(i)} : ${cycles.length?cycles.map(c=>cycleCrop(c).name).join(', '):'libre'}`;
  if(!cycles.length)return `<button type="button" class="garden-cell ${selected?'selected':''}" data-cell="${i}" aria-label="${e(label)}"><span class="cell-number">${cellName(i)}</span><span class="cell-empty"><span class="cell-empty-add" aria-hidden="true">+</span><span>Libre</span></span></button>`;
  return `<article class="garden-cell occupied ${selected?'selected':''}" aria-label="${e(label)}">${cycles.map(c=>renderCropSquare(c,{cellIndex:i})).join('')}</article>`;
}).join('')}

function renderCellDetail(){
  if(selectedCell===null)return'<div class="surface section-pad cell-focus-empty"><h3>Le carré sélectionné</h3><p class="muted no-margin">Clique sur un carré pour consulter ses cultures et noter leur évolution.</p></div>';
  const cycles=projectedCycles(boardId,selectedCell);
  return cycles.map(c=>{const crop=cycleCrop(c);return `<article class="culture-focus" style="${familyStyle(crop.family)}"><header class="culture-focus-head"><div><small>Carré ${cellName(selectedCell)} · ${statusLabel(c)}</small><h3>${e(crop.name)}</h3><span>${e(crop.family||'')}</span></div><span class="focus-quantity">${c.actualStart?Math.max(0,(c.quantity||0)-(c.plantsLost||0)):c.quantity??'—'}<small>${crop.quantityKind==='area'?'série'+(c.quantity>1?'s':''):'plant'+(c.quantity>1?'s':'')}</small></span></header><div class="culture-focus-body"><p class="layout-guide-label">Disposition conseillée dans la fiche</p>${renderPlantLayout(crop,{compact:true})}<div class="details-pair"><span>${c.actualStart?(c.method==='direct'?'Semé le':'Planté le'):'Mise en place prévue'}</span><strong>${dateLabel(c.actualStart||c.plannedStart,c.actualStart?'day':c.startPrecision)}</strong></div>${renderCycleTimeline(c)}<dl class="culture-care"><div><dt>${icon('leaf')} Terre</dt><dd>${e(crop.soil||'À compléter')}</dd></div><div><dt>${icon('drop')} Arrosage</dt><dd>${e(crop.watering||'À compléter')}</dd></div><div><dt>${icon('clock')} Fréquence d’arrosage</dt><dd>${e(crop.wateringFrequency||'À compléter')}</dd></div><div><dt>${icon('sprout')} Entretien</dt><dd>${e(crop.maintenance||'À compléter')}</dd></div></dl>${crop.plantingRequirements?`<details class="focus-requirements"><summary>À la mise en place</summary><p>${e(crop.plantingRequirements)}</p></details>`:''}<div class="side-actions">${button(c.actualEnd?'Consulter':c.actualStart?'Ajuster la suite':'Modifier la prévision','edit-cycle','small',`data-id="${e(c.id)}"`)}${canRecordCycle(c)?button(cycleActionLabel(c),'cycle-event','small',`data-id="${e(c.id)}"`):''}${button('Fiche complète','crop-detail','ghost small',`data-id="${e(c.cropId)}"`)}</div></div></article>`}).join('')||'<div class="surface section-pad cell-focus-empty"><h3>Carré '+cellName(selectedCell)+'</h3><p class="muted">Aucune culture enregistrée pour cette période.</p>'+(!isFutureView()?button('Compléter l’historique','past-culture','small'):'')+'</div>';
}

function taskPreview(t){const dt=(t.displayMonth?t.displayMonth+'-01':t.date)?.split('-'),window=t.date&&t.dateEnd&&t.date.slice(0,7)!==t.dateEnd.slice(0,7)?periodRangeLabel({start:t.date,end:t.dateEnd}):'',symbols={sowing:'seed',planting:'plant',harvest:'harvest',end:'check'},labels={sowing:'Semis',planting:'Planter',harvest:'Récolter',end:'Fin de culture'};return `<div class="task-preview"><span class="task-kind-icon task-kind-${e(t.type)}" role="img" aria-label="${e(labels[t.type]||'Action')}">${icon(symbols[t.type]||'calendar')}</span><span class="task-date">${dt?`<strong>${t.status==='done'?Number(dt[2]):SHORT[Number(dt[1])-1]}</strong>${t.status==='done'?SHORT[Number(dt[1])-1]:dt[0]}`:'<strong>?</strong>date'}</span><div><h4>${e(t.label)}</h4>${window?`<p class="task-window">${e(window)}</p>`:''}<p>${e(t.note||'')} ${t.status==='missing'?'· À préciser':''}</p></div></div>`}


function diagramMarkup(id,style=''){const crop=resolvedCrop(id);return crop?.id?renderPlantLayout(crop,{compact:style==='compact'}):''}
function monthList(values){return values?.length?values.map(n=>SHORT[n-1]||'').join(' · '):'Période non renseignée'}
function comparisonValue(value){if(Array.isArray(value))return value.join(', ');if(value&&typeof value==='object')return Object.entries(value).map(([k,v])=>`${k} : ${v}`).join(' · ');return String(value??'Non renseigné')}
function sourceComparisonsMarkup(){return ''}
function missingCropInfo(c){
  const items=[];
  if(c.planningConflicts?.includes('nursery'))items.push('Délai semis → plantation à harmoniser.');
  else if(![c.nurseryDays,c.nurseryDaysMin,c.nurseryMonths,c.nurseryMonthsMin].some(v=>v!=null)&&c.sowingModes?.includes('nursery'))items.push('Délai semis → plantation à compléter pour calculer les semis.');
  if(c.planningConflicts?.includes('occupancy'))items.push('Durée d’occupation à harmoniser.');
  else if(![c.occupancyDaysMin,c.occupancyMonthsMin,c.occupancyYears].some(v=>v!=null)&&!c.perennial)items.push('Durée d’occupation à compléter.');
  if(!c.harvestDelay)items.push('Délai jusqu’à la première récolte à compléter.');
  if(!c.planningDefaults?.quantityPerSquare&&!c.planningDefaults?.quantityPerFootprint&&!c.density)items.push('Quantité à planter à compléter.');
  return items;
}
function cropCalendarMarkup(c,{compact=false}={}){
  const directOnly=c.sowingModes?.length===1&&c.sowingModes[0]==='direct';
  const plantingMonths=directOnly?c.sowingMonths:c.plantingMonths;
  const rows=[['Semis','sowing',c.sowingMonths],['Plantation','planting',plantingMonths],['Récolte','harvest',c.harvestMonths]];
  const description=rows.filter(([, ,values])=>values?.length).map(([label,key,values])=>`${label}${key==='planting'&&directOnly?' par semis direct':''} : ${values.map(n=>MONTHS[n-1]).join(', ')}`).join(' ; ');
  return `<span class="crop-calendar ${compact?'compact':''}" role="img" aria-label="${e(description||'Calendrier annuel de culture')}"><span class="crop-calendar-months" aria-hidden="true"><i></i>${SHORT.map((m,i)=>`<b title="${MONTHS[i]}">${m}</b>`).join('')}</span>${rows.map(([label,key,values])=>`<span class="crop-calendar-row ${key}" aria-hidden="true"><span class="crop-calendar-label" title="${e(key==='planting'&&directOnly?'Plantation par semis direct':label)}">${label}</span>${SHORT.map((_,i)=>`<i class="crop-calendar-slot ${values?.includes(i+1)?'on':''}" title="${e(label+' · '+MONTHS[i]+(values?.includes(i+1)?' : période possible':''))}"></i>`).join('')}</span>`).join('')}</span>`;
}
function cropListRow(c,isVariant=false,varietyButton=''){
  const r=resolvedCrop(c.id),tags=getPlanningTags(r),labels={first:'À placer en premier',center:'Au centre',corner:'Dans un coin',shade:'Supporte l’ombre des voisins'};
  return `<div class="crop-list-entry"><button type="button" class="crop-list-row ${isVariant?'variant-row':''}" data-crop="${e(c.id)}"><span class="crop-list-name"><strong>${isVariant?'↳ ':''}${e(c.name)}</strong><small>${isVariant?'Variété':e(TYPES[r.type]||'Culture')}${r.density?' · '+e(r.density):''}</small>${r.botanicalFamilies?.length>1?`<span class="crop-family-members">${r.botanicalFamilies.map(e).join(' · ')}</span>`:''}${tags.length?`<span class="crop-planning-chips">${tags.map(tag=>`<span>${labels[tag]}</span>`).join('')}</span>`:''}</span>${cropCalendarMarkup(r,{compact:true})}<span class="crop-list-arrow">${icon('right')}</span></button>${varietyButton}${r.planningRole==='reference'?button('Voir les variétés','crop-detail','small crop-place-button',`data-id="${e(c.id)}"`):r.planningBlocked?button('À compléter','crop-detail','small crop-place-button',`data-id="${e(c.id)}"`):button(icon('plus')+' Planifier','place-crop','small crop-place-button',`data-id="${e(c.id)}" aria-label="Planifier ${e(c.name)}"`)}</div>`;
}
function eligibleParentCrops(c={}){return state.crops.filter(x=>x.id!==c.id&&(!x.parentId||x.id===c.parentId));}
function nextCatalogueSelection(current,value,checked){
  if(value==='')return [];
  const selected=new Set(current.map(String));
  if(checked)selected.add(String(value));else selected.delete(String(value));
  return [...selected];
}
function catalogueMatches(c,filters=cropFilters,search=cropSearch){
  const r=resolvedCrop(c.id),selected=(key,values)=>!filters[key].length||filters[key].some(value=>values.map(String).includes(String(value)));
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/’/g,"'").toLocaleLowerCase('fr');
  const groupName=c.parentId ? state.crops.find(crop=>crop.id===r.rootId)?.name : '';
  const aliases=Array.isArray(c.aliases) ? c.aliases : [];
  const searchable=normalize([c.name,groupName,...aliases,...(r.botanicalFamilies||[r.family]),r.botanicalName,TYPES[r.type],...Object.values(r.cultureGuide||{})].filter(Boolean).join(' '));
  const plantingMonths=r.sowingModes?.length===1&&r.sowingModes[0]==='direct'?r.sowingMonths:r.plantingMonths;
  return selected('family',r.botanicalFamilies?.length?r.botanicalFamilies:[r.family])&&selected('type',[r.type])&&selected('sowing',r.sowingMonths||[])&&selected('planting',plantingMonths||[])&&selected('harvest',r.harvestMonths||[])&&selected('placement',getPlanningTags(r))&&normalize(search).split(/\s+/).filter(Boolean).every(word=>searchable.includes(word));
}
function catalogueFilterMarkup(key,label,allLabel,options){
  const selected=cropFilters[key],chosen=options.filter(([value])=>selected.includes(String(value))).map(([,name])=>name);
  const caption=chosen.length===0?allLabel:chosen.length===1?chosen[0]:chosen.length+' choix';
  const checkbox=(value,name,checked)=>`<label class="catalogue-check"><input type="checkbox" data-crop-filter="${key}" value="${e(value)}" ${checked?'checked':''}><span>${e(name)}</span></label>`;
  return `<details class="catalogue-multiselect" data-crop-filter-menu="${key}" ${cropFilterOpen===key?'open':''}><summary><span class="catalogue-filter-label">${e(label)}</span><span class="catalogue-filter-value">${e(caption)}</span>${icon('right')}</summary><fieldset class="catalogue-filter-options"><legend>${e(label)}</legend>${checkbox('',allLabel,selected.length===0)}<div class="catalogue-filter-divider"></div>${options.map(([value,name])=>checkbox(String(value),name,selected.includes(String(value)))).join('')}</fieldset></details>`;
}
function bindCropFilters(){
  const menus=$$('[data-crop-filter-menu]');
  menus.forEach(menu=>menu.addEventListener('toggle',()=>{if(menu.isConnected===false)return;const key=menu.dataset.cropFilterMenu;if(menu.open){cropFilterOpen=key;menus.filter(other=>other!==menu).forEach(other=>{other.open=false;});}else if(cropFilterOpen===key)cropFilterOpen=null;}));
  $$('[data-crop-filter]').forEach(input=>input.addEventListener('change',()=>{
    const key=input.dataset.cropFilter,value=input.value;
    cropFilters[key]=nextCatalogueSelection(cropFilters[key],value,input.checked);
    cropFilterOpen=key;render();
    $$('[data-crop-filter]').find(item=>item.dataset.cropFilter===key&&item.value===value)?.focus();
  }));
}
const expandedVegetables = new Set();
const expandedFamilies = new Set();

function catalogueIsFiltered(){
  return Boolean(cropSearch.trim()) || Object.values(cropFilters).some(values => values.length > 0);
}

function bindCatalogueGroups(){
  const filtered = catalogueIsFiltered();
  if(!filtered){
    for(const family of $$('[data-crop-family]')){
      family.addEventListener('toggle', () => {
        if(!family.isConnected) return;
        const name = family.dataset.cropFamily;
        if(family.open) expandedFamilies.add(name);
        else expandedFamilies.delete(name);
      });
    }
  }
  for(const button of $$('[data-varieties-for]')){
    button.addEventListener('click', () => {
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
      if(!filtered){
        const id = button.dataset.varietiesFor;
        if(panel.hidden) expandedVegetables.delete(id);
        else expandedVegetables.add(id);
      }
    });
  }
}

function cropGroupMarkup({crop, variants}, filtered){
  const count = variants.length;
  if(!count) return cropListRow(crop);
  const label = count === 1 ? '1 variété' : count + ' variétés';
  const open = filtered || expandedVegetables.has(crop.id);
  const id = e(crop.id);
  const toggle = `<button type="button" class="variety-toggle" data-varieties-for="${id}" aria-expanded="${open}" aria-controls="varieties-${id}" aria-label="${e(crop.name)} · ${label}">${icon('right')}${label}</button>`;
  return cropListRow(crop, false, toggle) + `<div class="variety-rows" id="varieties-${id}"${open ? '' : ' hidden'}>${variants.map(v => cropListRow(v, true)).join('')}</div>`;
}

function cropFamilyMarkup(family, groups, filtered){
  const open = filtered || expandedFamilies.has(family);
  const names = groups.slice(0, 3).map(({crop}) => crop.name).join(', ');
  const count = groups.length;
  return `<details class="catalogue-family" style="${familyStyle(family)}" data-crop-family="${e(family)}"${open ? ' open' : ''}>
    <summary>${icon('right')}<strong>${e(family || 'Famille à préciser')}</strong><span class="family-preview" aria-hidden="true">${e(names)}${count > 3 ? '…' : ''}</span><span class="family-count">${count} légume${count > 1 ? 's' : ''}</span></summary>
    ${groups.map(group => cropGroupMarkup(group, filtered)).join('')}
  </details>`;
}

function renderCrops(){
  const placementLabels={first:'À placer en premier',center:'À placer au centre',corner:'À placer dans un coin',shade:'Supporte l’ombre des voisins'};
  const filtered = catalogueIsFiltered();
  const matches = crop => !filtered || catalogueMatches(crop);
  const byName = (a,b) => a.name.localeCompare(b.name,'fr');
  const groups = state.crops.filter(c => !c.parentId)
    .sort((a,b) => (a.family || 'ZZZ').localeCompare(b.family || 'ZZZ','fr') || byName(a,b))
    .map(crop => ({crop, variants:[]}));
  const byRoot = new Map(groups.map(group => [group.crop.id, group]));
  for(const variant of state.crops.filter(c => c.parentId).sort(byName)){
    if(matches(variant)) byRoot.get(resolvedCrop(variant.id).rootId)?.variants.push(variant);
  }
  const families = [...new Set(groups.flatMap(({crop}) => crop.botanicalFamilies?.length?crop.botanicalFamilies:[crop.family]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
  const roots = groups.filter(group => group.variants.length || matches(group.crop));
  const byFamily = new Map();
  for(const group of roots){
    const family = group.crop.family || '';
    if(!byFamily.has(family)) byFamily.set(family, []);
    byFamily.get(family).push(group);
  }
  const months=MONTHS.map((name,i)=>[String(i+1),name]);
  return `<section class="page-title catalogue-title"><h1>Les fiches</h1><div class="title-actions">${button(icon('plus')+' Créer une fiche','new-crop','primary')}</div></section><div class="catalogue-controls fiche-controls catalogue-v15"><label class="catalogue-text-search"><span>Rechercher</span><div class="search">${icon('search')}<input id="crop-search" type="search" placeholder="Nom ou mot-clé…" value="${e(cropSearch)}" aria-label="Rechercher une fiche"></div></label><div class="catalogue-multi-filters" role="group" aria-label="Filtrer les fiches">${catalogueFilterMarkup('family','Famille','Toutes',families.map(name=>[name,name]))}${catalogueFilterMarkup('type','Type','Tous',Object.entries(TYPES))}${catalogueFilterMarkup('sowing','Semer en','Toute l’année',months)}${catalogueFilterMarkup('planting','Planter en','Toute l’année',months)}${catalogueFilterMarkup('harvest','Récolter en','Toute l’année',months)}${catalogueFilterMarkup('placement','Placement','Tous les repères',Object.entries(placementLabels))}</div></div>${cropFilters.placement.length?'<p class="planning-filter-note">Les fiches affichées correspondent à au moins un des repères choisis. Les conditions de saison restent à vérifier dans la fiche.</p>':''}<div class="count-line">${roots.length} légume${roots.length>1?'s':''} · ${byFamily.size} famille${byFamily.size>1?'s':''}</div><div class="crop-long-list">${roots.length?Array.from(byFamily, ([family,items])=>cropFamilyMarkup(family,items,filtered)).join(''):emptyState('Aucune fiche trouvée','Essaie un autre nom ou modifie les filtres.',button('Créer une fiche','new-crop','primary'),'book')}</div>`;
}
function renderMonthSelector(){
  const year=Number(month.slice(0,4)),current=today().slice(0,7);
  return `<div class="annual-heading"><h2>${year}</h2><button type="button" class="button ghost small current-month-button" data-current-month>Mois en cours</button></div><div class="annual-navigation"><button type="button" class="icon-button" data-month-step="-1" aria-label="Mois précédent">${icon('left')}</button><div class="annual-months" aria-label="Mois de ${year}">${SHORT.map((name,i)=>{const value=`${year}-${String(i+1).padStart(2,'0')}`,kind=value<current?'past':value>current?'future':'current',label=kind==='past'?'mois passé':kind==='future'?'mois à venir':'mois actuel';return `<button type="button" data-month="${value}" class="is-${kind} ${month===value?'active':''}" aria-label="${MONTHS[i]} ${year} · ${label}" ${kind==='current'?'aria-current="date"':''} aria-pressed="${month===value}" title="${MONTHS[i]} ${year} · ${label}">${name}${kind==='current'?'<span class="current-month-dot" aria-hidden="true"></span>':''}</button>`}).join('')}</div><button type="button" class="icon-button" data-month-step="1" aria-label="Mois suivant">${icon('right')}</button></div>`;
}
function semisCalendar(){return buildAnnualCalendar(state,summary,Number(month.slice(0,4)),{today:today(),...(semisBoard?{boardId:semisBoard}:{})});}
function renderSemisMonthOverview(calendar){
  const types=[['sowing','semis','seed'],['soilPreparation','préparation','soil'],['planting','plantation','plant'],['harvest','récolte','harvest'],...CULTURE_STEPS.filter(([type])=>!['sowing','soilPreparation','planting','harvest'].includes(type)&&calendar.entries.some(item=>item.type===type)).map(([type,label,symbol])=>[type,({rootLift:'arrachage',forcingStart:'forçage',forcingHarvest:'récolte de chicons',emergence:'levée',establishment:'établissement'})[type]||label,symbol])];
  return `<div class="semis-month-overview" role="group" aria-label="Actions à faire par mois : semis, préparation de la terre, plantations et récoltes estimées">${calendar.months.map(m=>{
    const labels=types.map(([type,label])=>{const count=m.counts[type]?.planned||0;return `${count} ${type!=='sowing'&&count!==1?label.replace(/^(\S+)/,'$1s'):label}`;});
    const description=`${monthLabel(m.month)} : ${labels.join(', ')}. Prévisions hors actions réalisées ; une fenêtre peut couvrir plusieurs mois.`;
    return `<button type="button" class="semis-month-summary ${m.month===month?'selected':''}" data-overview-month="${m.month}" aria-pressed="${m.month===month}" aria-label="${e(description)}" title="${e(description)}">${types.map(([type,label,symbol],i)=>{
      const count=m.counts[type]?.planned||0;
      return `<span class="month-action-count count-${type} ${count?'has-actions':'is-empty'}" data-task-count="${type}" data-count="${count}" title="${e(labels[i]+(type==='harvest'?' estimée'+(count!==1?'s':''):' à faire'))}"><span aria-hidden="true">${icon(symbol)}</span><strong>${count||'—'}</strong></span>`;
    }).join('')}</button>`;
  }).join('')}</div>`;
}
function semisBacSelector(){
  const beds=[...state.boards].sort((a,b)=>Math.ceil(b.bed/2)-Math.ceil(a.bed/2)||a.bed-b.bed);
  return `<div class="plan-bac-control"><div class="mini-bed-nav semis-bac-nav" role="group" aria-label="Filtrer les actions par bac"><button type="button" class="mini-bed-button all-bacs ${!semisBoard?'selected':''}" data-semis-bac="" aria-pressed="${!semisBoard}">Tous</button>${beds.map(b=>`<button type="button" class="mini-bed-button ${semisBoard===b.id?'selected':''}" data-semis-bac="${e(b.id)}" aria-pressed="${semisBoard===b.id}" aria-label="${e(b.name)}" title="${e(b.name)}">${b.bed}</button>`).join('')}</div><div class="plan-bac-info"><strong>${e(semisBoard?boardBy(semisBoard)?.name||'Bac':'Tous les bacs')}</strong><small aria-label="Est à gauche, ouest à droite">E ↔ O</small></div></div>`;
}
function semisEntryCanRecord(item){
  if(item.kind==='actual'||item.start&&item.start>today())return false;
  const c=state.cycles.find(c=>c.id===item.cycleId),lot=state.lots.find(l=>l.id===item.lotId);
  if(['rootLift','forcingStart','forcingHarvest','emergence','establishment'].includes(item.type))return canConfirmCultureType(c,item.type);
  if(item.type==='harvest')return !!c?.actualStart&&!c.actualEnd&&cultureDefaults(c).harvestReady!==false;
  if(item.type==='planting')return !!c&&!c.actualStart&&!c.cancelled&&!!item.start;
  if(item.type==='sowing')return !lot?.actualSow&&(item.kind==='missing-actual'&&!!c?.actualStart||!!item.start);
  return false;
}
function semisEntryActions(item){
  const record=semisEntryCanRecord(item)?button(item.type==='harvest'?'Noter une récolte':item.kind==='missing-actual'?'Renseigner le semis':'Déclarer réalisé','calendar-record','small',`data-id="${e(item.id)}"`):'';
  const consult=item.type==='sowing'&&item.lotId?button('Voir la série','edit-lot','ghost small',`data-id="${e(item.lotId)}"`):item.cycleId?button('Voir la culture','edit-cycle','ghost small',`data-id="${e(item.cycleId)}"`):item.lotId?button('Voir la série','edit-lot','ghost small',`data-id="${e(item.lotId)}"`):'';
  return `<div class="month-task-actions">${record}${consult}</div>`;
}
function recordCalendarEntry(id){
  const cal=semisCalendar(),item=[...cal.entries,...cal.unknown].find(item=>item.id===id);if(!item||!semisEntryCanRecord(item))return;
  if(['rootLift','forcingStart','forcingHarvest','emergence','establishment'].includes(item.type)){cultureEventDialog(item.cycleId,item.type);return;}
  const c=state.cycles.find(c=>c.id===item.cycleId);
  // One nursery sowing belongs to its series, even when several bacs receive its plants.
  // A direct sowing also establishes the culture in its actual square.
  const seriesSowing=item.type==='sowing'&&item.lotId&&c?.method!=='direct';
  eventDialog({type:item.type,lotId:item.lotId||null,cycleId:seriesSowing?null:item.cycleId||null,boardId:seriesSowing?null:c?.boardId||null,requireExactDate:item.kind==='missing-actual'});
}
function renderMonthCultureCards(items){
  const groups=new Map();
  for(const item of items){const key=item.cropId||'unassigned-harvest';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
  return `<div class="month-culture-grid">${[...groups.values()].sort((a,b)=>a[0].cropName.localeCompare(b[0].cropName,'fr')).map(entries=>{
    const first=entries[0],crop=resolvedCrop(first.cropId),ordered=[...entries].sort((a,b)=>(a.start||'9999').localeCompare(b.start||'9999')||a.id.localeCompare(b.id));
    return `<article class="month-culture-card" style="${familyStyle(first.family)}"><header class="month-culture-header"><span aria-hidden="true">${TYPE_ICONS[crop.type]||'❧'}</span><div><h4>${e(first.cropName||'Récolte')}</h4>${first.family?`<small>${e(first.family)}</small>`:''}</div></header>${ordered.map(item=>{
      const when=item.kind==='actual'?dateLabel(item.start):item.start?periodRangeLabel(item):'Date à renseigner';
      const status=item.kind==='actual'?'Réalisé':item.kind==='missing-actual'?'Historique à compléter':!item.start?'À préciser':item.end<today()?(item.type==='harvest'?'Estimation passée':'À reprogrammer'):item.type==='harvest'?'Première récolte estimée':'À faire';
      const where=item.locations?.length?item.locations.map(l=>`${l.boardName||'Bac'} · ${l.cells.map(cellName).join(', ')}`).join(' / '):(item.type==='harvest'?'Récolte sans bac attribué':'Série sans bac attribué');
      const lot=state.lots.find(l=>l.id===item.lotId),amount=item.kind==='actual'&&item.quantity!=null?`${item.quantity}${item.unit?' '+item.unit:''}`:'';
      return `<div class="month-task-entry" data-calendar-entry="${e(item.id)}"><div class="month-task-meta"><span>${e(when)}</span><span class="badge ${item.kind==='missing-actual'||!item.start||item.end<today()&&item.kind!=='actual'?'amber':''}">${e(status)}</span></div><p class="month-task-locations">${e(where)}</p>${lot?`<p class="month-task-series">${e(lot.name||'Série de '+item.cropName)}</p>`:''}${amount?`<p class="month-task-amount">${e(amount)}</p>`:''}${!item.start?`<p class="month-task-note">${e(item.reason||'Précise les dates pour afficher cette action dans le calendrier.')}</p>`:''}${semisEntryActions(item)}</div>`;
    }).join('')}</article>`;
  }).join('')}</div>`;
}
function renderSeedBatches(){
  const lots=state.lots.filter(l=>!semisBoard||state.cycles.some(c=>c.lotId===l.id&&!c.cancelled&&c.boardId===semisBoard));
  return `<details class="seed-batches-panel surface"><summary>Mes semis par série <span class="badge">${lots.length}</span></summary><div class="seed-batches-content"><div class="seed-batches-intro"><p>Une série, c’est une même variété semée ensemble. Par exemple : 12 graines de tomate semées en mars, dont on suit la levée, les pertes puis la plantation dans les bacs.</p><p>Tu peux planifier sans créer de série. Elle est créée quand tu déclares le premier semis depuis une culture. Pour répartir les mêmes plants entre plusieurs cultures, associe-leur cette série.</p>${button(icon('plus')+' Nouvelle série','new-lot','small')}</div><div class="lot-grid">${lots.length?lots.map(l=>{
    const crop=resolvedCrop(l.cropId),dest=state.cycles.filter(c=>c.lotId===l.id&&!c.cancelled),direct=dest.some(c=>c.method==='direct'),available=Math.max(0,(l.germinated||0)-(l.lost||0)-(l.transplanted||0));
    return `<article class="lot-card"><header><div><h3>${e(l.name||crop.name)}</h3><span class="muted">${e(crop.name)} · ${l.actualSow?'semé le '+dateLabel(l.actualSow):'semis prévu '+dateLabel(l.plannedSow,l.plannedSowPrecision)}</span></div><span class="crop-avatar" style="${familyStyle(crop.family)}">${TYPE_ICONS[crop.type]||'❧'}</span></header>${dest.length?`<div class="chip-list">${dest.map(c=>`<span class="chip">${e(boardBy(c.boardId)?.name)} · ${c.cells.map(cellName).join(', ')}</span>`).join('')}</div>`:'<p class="muted">Aucun bac attribué pour le moment.</p>'}<div class="lot-counts">${[['Graines semées',l.quantitySown],['Levées',l.germinated],['Pertes',l.lost],...(!direct?[['Au jardin',l.transplanted]]:[])].map(([lab,num])=>`<div><strong>${num||0}</strong><span>${lab}</span></div>`).join('')}</div><p class="seed-batches-available">${direct?'Semis directement au jardin.':`${available} plant${available>1?'s':''} encore en pépinière`}</p><div class="side-actions">${!l.actualSow&&l.plannedSow>today()?button('Voir le semis prévu','edit-lot','small',`data-id="${e(l.id)}"`):button('Enregistrer une étape','lot-event','small',`data-id="${e(l.id)}"`)}${button('Modifier','edit-lot','ghost small',`data-id="${e(l.id)}"`)}</div></article>`;
  }).join(''):'<p class="muted">Aucune série de semis'+(semisBoard?' associée à ce bac':' enregistrée')+'.</p>'}</div></div></details>`;
}
function renderSemis(){
  const calendar=semisCalendar(),items=calendar.months.find(m=>m.month===month)?.items||[];
  const types=CULTURE_STEPS.filter(([type])=>['sowing','soilPreparation','planting','harvest'].includes(type)||items.some(item=>item.type===type)||calendar.unknown.some(item=>item.type===type)).map(([type,label,symbol])=>[type,type==='planting'?'Plantations':label,symbol]);
  return `<section class="plan-dock plan-dock-v16 plan-dock-compact semis-calendar-dock" aria-label="Calendrier des semis et tâches"><div class="plan-topline"><div class="plan-title"><h1>Semis & tâches</h1></div></div><div class="plan-calendar">${renderMonthSelector()}</div>${semisBacSelector()}${renderSemisMonthOverview(calendar)}</section><section class="month-task-calendar"><h2>${e(monthLabel(month))}</h2>${types.map(([type,label,symbol])=>{const entries=items.filter(item=>item.type===type);return `<section class="task-kind-group task-kind-${type}" aria-label="${label} du mois"><header>${icon(symbol)}<h3>${label}</h3><span class="badge">${entries.length}</span></header>${entries.length?compactActionRows(entries):'<p class="month-task-empty">Aucune action ce mois-ci.</p>'}</section>`;}).join('')}${calendar.unknown.length?`<details class="month-undated"><summary>Dates à préciser <span class="badge">${calendar.unknown.length}</span></summary>${types.map(([type,label])=>{const entries=calendar.unknown.filter(item=>item.type===type);return entries.length?`<h3>${label}</h3>${compactActionRows(entries)}`:'';}).join('')}</details>`:''}</section>${renderSeedBatches()}`;
}

function renderJournal(){const events=effectiveEvents(state).filter(ev=>(!journalMonth||ev.date?.startsWith(journalMonth))&&(!journalBoard||ev.boardId===journalBoard||state.cycles.find(c=>c.id===ev.cycleId)?.boardId===journalBoard)).sort((a,b)=>b.date.localeCompare(a.date)),photos=state.photos.filter(p=>(!journalMonth||p.date?.startsWith(journalMonth))&&(!journalBoard||p.boardId===journalBoard||state.cycles.find(c=>c.id===p.cycleId)?.boardId===journalBoard)).sort((a,b)=>(b.date||'').localeCompare(a.date||''));return `<section class="page-title"><div><div class="eyebrow">La mémoire du jardin</div><h1>Événements</h1><p>Garder une trace de ce qui pousse, de ce qui change et de ce que tu récoltes.</p></div><div class="title-actions">${button(icon('photo')+' Ajouter des photos','new-photo')}${button(icon('plus')+' Noter une action','new-event','primary')}</div></section><div class="toolbar"><div class="controls"><input type="month" id="journal-month" value="${e(journalMonth)}" aria-label="Mois du journal"><select id="journal-board" aria-label="Bac du journal">${boardOptions(journalBoard,true)}</select>${journalMonth?button('Tous les mois','clear-journal','ghost small'):''}</div><a class="button small" href="/api/journal.csv" download>${icon('download')} Exporter le journal</a></div><div class="section-row"><h2>Les moments du potager</h2><small class="muted">${events.length} action${events.length>1?'s':''} réalisée${events.length>1?'s':''}</small></div><section class="surface">${events.length?`<div class="journal-list">${events.map(ev=>{const d=ev.date?.split('-')||[],cycle=state.cycles.find(c=>c.id===ev.cycleId),lot=state.lots.find(l=>l.id===ev.lotId),b=boardBy(ev.boardId||cycle?.boardId);return `<article class="journal-event"><div class="event-date"><strong>${d[2]||'—'}</strong>${SHORT[Number(d[1])-1]||''}<br>${d[0]||''}</div><div class="event-body"><div class="event-title">${icon(ev.type==='harvest'?'leaf':ev.type==='sowing'?'seed':ev.type==='planting'?'sprout':'journal')}${e(EVENTS[ev.type]||ev.type)}${ev.harvestType==='total'?' · récolte totale':''}${ev.corrected?' · rectifié':''}</div><p>${e(cycle?cycleCrop(cycle).name:lot?cropName(lot.cropId):'')}${['forcingStart','forcingHarvest'].includes(ev.type)?' · Hors bac'+(ev.location?' · '+e(ev.location):''):b?' · '+e(b.name):''}${lot?' · '+e(lot.name||'Lot'):''}</p>${ev.seedReference?`<p>Semence : ${e(ev.seedReference)}</p>`:''}${ev.layoutNote?`<p>Disposition : ${e(ev.layoutNote)}</p>`:''}${ev.note?`<p>${e(ev.note)}</p>`:''}${ev.quantity!=null?`<span class="event-quantity">${e(ev.quantity)} ${e(ev.unit||'')}</span>`:''}${cycle?button('Culture','open-culture','ghost small',`data-id="${e(cycle.id)}"`):''}${button(icon('photo')+' Photo','event-photo','ghost small',`data-id="${e(ev.id)}"`)}</div></article>`}).join('')}</div>`:emptyState('Les premières pages sont à écrire','Les actions réellement effectuées apparaîtront ici. Les plantations encore prévues restent dans le planning.',button('Noter une observation','new-event','primary'),'journal')}</section><div class="section-row"><h2>Le potager en images</h2><small class="muted">${photos.length} photo${photos.length>1?'s':''}</small></div>${photos.length?`<div class="photo-grid">${photos.map(p=>`<article class="photo-card"><a href="/api/photos/${encodeURIComponent(p.id)}" data-photo="${e(p.id)}"><img src="/api/photos/${encodeURIComponent(p.id)}" alt="${e(p.caption||'Photo du potager')}" loading="lazy"></a><div class="caption"><p>${e(p.caption||boardBy(p.boardId)?.name||'Au potager')}</p><small>${dateLabel(p.date)}</small></div></article>`).join('')}</div>`:`<div class="info-note">${icon('photo')}Ajoute une photo de récolte ou une vue d’un carré. Tu retrouveras son évolution au fil des semaines.</div>`}`}
function renderSettings(){return `<section class="page-title"><div><div class="eyebrow">À ta façon</div><h1>Mon potager, mes repères</h1><p>Choisir les bacs actifs et conserver une copie de ton carnet.</p></div></section><div class="settings-grid"><div><section class="surface settings-block"><h2>Les bacs en service</h2><p>Le mini-plan conserve les bacs 5–6, puis 3–4, puis 1–2. Le bac détaillé est horizontal, sud à gauche et nord à droite. Chaque bac comporte 18 carrés ; l’activation se décide ici.</p><form id="boards-form"><div class="board-options">${state.boards.map(b=>`<label class="board-option"><input type="checkbox" name="boards" value="${e(b.id)}" ${b.active?'checked':''}>${e(b.name)}</label>`).join('')}</div><div class="form-footer"><button class="button primary" type="submit">Enregistrer les bacs</button></div></form></section><section class="surface settings-block"><h2>Les règles de rotation</h2><p>Trois ans d’attente après une culture en 2027 correspondent à 2028, 2029 et 2030. Le retour est possible en 2031.</p><form id="settings-form" class="form-grid"><label class="field span2">Lieu du potager<input name="location" value="${e(state.settings.location||'')}" maxlength="100"></label><label class="field span2">Même culture signifie<select name="rotationScope"><option value="crop" ${state.settings.rotationScope!=='variety'?'selected':''}>Le légume, toutes variétés confondues</option><option value="variety" ${state.settings.rotationScope==='variety'?'selected':''}>La variété exacte</option></select></label><label class="field span2">Pour une culture passant l’hiver<select name="rotationAnchor"><option value="lastYear" ${state.settings.rotationAnchor!=='plantingYear'?'selected':''}>Compter après la dernière année de présence</option><option value="plantingYear" ${state.settings.rotationAnchor==='plantingYear'?'selected':''}>Compter après l’année de mise en place</option></select></label><div class="span2 info-note">Les règles donnent des avertissements expliqués. Les dates réellement enregistrées restent distinctes du planning.</div><div class="form-footer span2"><button class="button primary" type="submit">Enregistrer mes repères</button></div></form></section></div><div><section class="surface settings-block"><h2>Une copie à garder</h2><p>Une sauvegarde complète rassemble tes fiches, cultures, semis, événements et photos. Télécharge-la régulièrement dans un autre emplacement.</p><div class="settings-actions"><a class="button primary" href="/api/backup" download>${icon('download')} Télécharger une sauvegarde</a></div><div class="divider"></div><h3>Restaurer un carnet</h3><p class="muted" style="font-size:12px">Pour reprendre une sauvegarde précédente sur cet ordinateur. La restauration remplace le carnet actuel après confirmation.</p><label class="button">${icon('upload')} Choisir une sauvegarde<input id="restore-file" type="file" accept="application/json,.json" hidden></label></section><section class="surface settings-block"><h2>Chez toi, pour l’instant</h2><div class="setting-row"><span>Utilisation</span><strong>Sur cet ordinateur</strong></div><div class="setting-row"><span>Fiches enregistrées</span><strong>${state.crops.length}</strong></div><div class="setting-row"><span>Bacs actifs</span><strong>${state.boards.filter(b=>b.active).length} / ${state.boards.length}</strong></div><div class="setting-row"><span>Photos conservées</span><strong>${state.photos.length}</strong></div><div class="divider"></div><p class="muted no-margin" style="font-size:12px">Les photos et les cultures restent locales. Seul l’ajout d’une fiche depuis une adresse web nécessite Internet. Le passage à un hébergement en ligne viendra plus tard.</p></section></div></div>`}

function bindPage(){
  bindActions($('#app'));
  $('#board-select')?.addEventListener('change',ev=>{boardId=ev.target.value;selectedCell=null;plan=bedPlans.get(boardId)||{cells:[]};render()});
  $$('[data-month-step]').forEach(el=>el.onclick=()=>{const d=new Date(month+'-15T12:00:00');d.setMonth(d.getMonth()+Number(el.dataset.monthStep));month=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;render()});
  $$('[data-month]').forEach(el=>el.onclick=()=>{month=el.dataset.month;render()});
  $$('[data-current-month]').forEach(el=>el.onclick=()=>{month=today().slice(0,7);render()});
  $$('[data-overview-month]').forEach(el=>el.onclick=()=>{month=el.dataset.overviewMonth;render()});
  $$('[data-board-nav]').forEach(el=>el.onclick=()=>{if(!boardBy(el.dataset.boardNav)?.active)return;boardId=el.dataset.boardNav;selectedCell=null;render()});
  $$('[data-half]').forEach(el=>el.onclick=()=>{boardId=el.dataset.half;selectedCell=null;render()});
  $$('[data-cycle]:not([data-action])').forEach(el=>el.onclick=()=>openCulture(el.dataset.cycle));
  $$('[data-crop]').forEach(el=>el.onclick=()=>cropDetail(el.dataset.crop));
  $('#crop-search')?.addEventListener('input',ev=>{const pos=ev.target.selectionStart;cropSearch=ev.target.value;render();const input=$('#crop-search');input?.focus();input?.setSelectionRange?.(pos,pos)});
  bindCropFilters();
  bindCatalogueGroups();
  $$('[data-semis-bac]').forEach(el=>el.onclick=()=>{const next=el.dataset.semisBac;if(next&&!boardBy(next))return;semisBoard=next;render()});
  $('#journal-month')?.addEventListener('change',ev=>{journalMonth=ev.target.value;render()});$('#journal-board')?.addEventListener('change',ev=>{journalBoard=ev.target.value;render()});
  $$('[data-photo]').forEach(el=>el.onclick=ev=>{ev.preventDefault();photoDetail(el.dataset.photo)});
  $('#boards-form')?.addEventListener('submit',submitBoards);$('#settings-form')?.addEventListener('submit',submitSettings);$('#restore-file')?.addEventListener('change',restoreFile);
}
function bindPlan(){
  $$('[data-cell]:not([data-action])').forEach(el=>el.onclick=()=>squareAccess(Number(el.dataset.cell)));
  bindActions($('#plan-grid'));
}

function bindActions(node){if(!node)return;$$('[data-action]',node).forEach(el=>{el.onclick=()=>{const a=el.dataset.action,id=el.dataset.id;const handlers={'new-cycle':()=>openVarietyPicker({boardId,cells:selectedCell==null?[]:[selectedCell]}),'place-crop':()=>chooseCultureVariety(id),'past-culture':()=>{if(el.dataset.board)boardId=el.dataset.board;if(el.dataset.cell!=null)selectedCell=Number(el.dataset.cell);pastCultureDialog()},'edit-cycle':()=>openCulture(id),'open-culture':()=>openCulture(id),'culture-back':()=>{closeDialog();navigate(cultureOrigin||'plan')},'culture-save':saveCultureWorkspace,'culture-replace':()=>openVarietyPicker({...cultureDraft,replace:true}),'culture-delete':deleteCultureDialog,'culture-discard':()=>{cultureDraft=null;closeDialog();navigate(cultureOrigin||'plan')},'culture-event':()=>confirmCultureStep(id,el.dataset.type),'culture-rectify':()=>cultureEventDialog(el.dataset.cycle,null,id),'square-sequence':()=>squareSequence(el.dataset.board,Number(el.dataset.cell)),'square-plan':()=>openVarietyPicker({boardId:el.dataset.board,cells:[Number(el.dataset.cell)]}),'new-crop':()=>cropForm(),'crop-detail':()=>cropDetail(id),'edit-crop':()=>cropForm(id),'new-variant':()=>cropForm(null,{parentId:id}),'import-crop':importDialog,'new-lot':()=>lotDialog(),'edit-lot':()=>lotDialog(id),'new-event':()=>eventDialog(),'lot-event':()=>eventDialog({lotId:id,type:state.lots.find(l=>l.id===id)?.actualSow?'germination':'sowing'}),'cycle-event':()=>eventDialog({cycleId:id,boardId:state.cycles.find(c=>c.id===id)?.boardId,type:state.cycles.find(c=>c.id===id)?.actualStart?'observation':state.cycles.find(c=>c.id===id)?.method==='direct'?'sowing':'planting'}),'harvest-event':()=>{const c=state.cycles.find(c=>c.id===id);if(c?.actualStart&&canRecordCycle(c))eventDialog({cycleId:c.id,boardId:c.boardId,type:'harvest'});},'edit-board':()=>boardDialog(id||boardId),'new-photo':()=>photoDialog(),'event-photo':()=>photoDialog({eventId:id}),'calendar-record':()=>recordCalendarEntry(id),'task-event':()=>taskDialog(id),'task-plan':()=>taskPlan(id),'settings':()=>navigate('reglages'),'semis':()=>navigate('semis'),'clear-journal':()=>{journalMonth='';render()},'close':closeDialog};return handlers[a]?.()}})}
function openDialog(title,body,subtitle='',style=''){const dialog=$('#dialog');dialog.classList.remove('planning-dialog-v15');dialog.innerHTML=`<header class="dialog-head ${style?'colored':''}" ${style?`style="${style}"`:''}><div><h2 id="dialog-title">${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div><button class="icon-button" data-action="close" aria-label="Fermer">${icon('close')}</button></header><div class="dialog-body">${body}</div>`;bindActions(dialog);if(!dialog.open)dialog.showModal();dialog.scrollTop=0;dialog.onclick=backdropClose}
function backdropClose(ev){const d=$('#dialog'),r=d.getBoundingClientRect();if(ev.target===d&&(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom))closeDialog()}
function closeDialog(){$('#dialog').close();varietyPickerContext=null;}
function formError(message){const node=$('.form-error',$('#dialog'));if(node){node.textContent=message;node.classList.add('visible');node.scrollIntoView({block:'nearest'})}else notify(message,true)}
async function formSubmit(event,fn){event.preventDefault();const btn=$('[type=submit]',event.target);btn.disabled=true;$('.form-error',event.target)?.classList.remove('visible');try{await fn(new FormData(event.target));}catch(err){formError(err.message)}finally{btn.disabled=false}}
function extraNumeric(name,label,value,max=10000){return `<label class="field">${label}<input name="${name}" type="number" min="0" max="${max}" value="${e(value??'')}"></label>`}
function harvestPlanFields(c){
  const plan=c.harvestPlan||(c.parentId?resolvedCrop(c.parentId).harvestPlan:null)||{kind:c.perennial?'perennial':'single'};
  return `<div class="form-group-title">Période de récolte et fin prévue</div><label class="field span2">Type de récolte<select name="harvestPlanKind">${[['single','Récolte unique — fin à maturité'],['successive','Récoltes successives — durée limitée'],['perennial','Vivace — récoltes saisonnières']].map(([value,label])=>`<option value="${value}" ${plan.kind===value?'selected':''}>${label}</option>`).join('')}</select></label>${extraNumeric('harvestPlanDuration','Durée après la première récolte (récoltes successives)',plan.duration?.value,10000)}<label class="field">Unité<select name="harvestPlanUnit"><option value="day" ${plan.duration?.unit==='day'?'selected':''}>Jours</option><option value="month" ${plan.duration?.unit==='month'?'selected':''}>Mois</option></select></label><p class="info-note span2">${e(plan.note||'La fin est une prévision de libération du carré. Une culture réellement en place ne se termine qu’après confirmation de la récolte totale.')}</p>`;
}
function bindHarvestPlanFields(form,c){
  const show=(name,visible)=>{const label=form.elements[name]?.closest?.('label');if(label)label.hidden=!visible;};
  const update=()=>{
    const kind=form.elements.harvestPlanKind.value;
    for(const name of ['harvestPlanDuration','harvestPlanUnit'])show(name,kind==='successive');
    if(c.harvestPlan||(c.parentId&&resolvedCrop(c.parentId).harvestPlan)){
      for(const name of ['occupancyReference','occupancyDaysMin','occupancyDaysMax','occupancyMonthsMin','occupancyMonthsMax'])show(name,false);
      show('occupancyYears',kind==='perennial');
    }
  };
  form.elements.harvestPlanKind.onchange=update;update();
}
function readHarvestPlan(fd,c){
  const previous=c.harvestPlan||(c.parentId?resolvedCrop(c.parentId).harvestPlan:null),kind=fd.get('harvestPlanKind');
  const duration=kind==='successive'?{value:numberVal(fd,'harvestPlanDuration'),unit:fd.get('harvestPlanUnit')}:undefined;
  if(kind==='successive'&&(!Number.isFinite(duration.value)||duration.value<=0))throw Error('Indique une durée de récolte positive pour les récoltes successives.');
  if(previous?.kind===kind&&JSON.stringify(previous.duration)===JSON.stringify(duration))return structuredClone(previous);
  return {kind,...(duration?{duration}:{}),basis:'personal',note:kind==='successive'?'Durée de récolte choisie pour le planning.':kind==='perennial'?'Vivace conservée en place ; récoltes selon la saison.':'Récolte totale prévue à maturité, sans conservation supplémentaire dans le carré.'};
}
function cropTimingEditor(c){
  const inherited=c.parentId?resolvedCrop(c.parentId):{},effective=c.id?resolvedCrop(c.id):{...inherited,...Object.fromEntries(Object.entries(c).filter(([,value])=>value!==null&&value!==undefined&&value!==''))};
  const profile=getPlanningProfile(null,null,{cropSnapshot:effective}),presentation=fichePresentation(effective,profile);
  const origin=(key,ownFields)=>c.planningDurations?.[key]!=null?'Réglage personnel':c.parentId&&!ownFields.some(field=>c[field]!=null)?'Hérité de la fiche générale':'Repère de la fiche';
  const hasPersonal=Object.values(c.planningDurations||{}).some(value=>value!=null);
  let sowing=profile.labels?.sowingToPlanting||'Non renseigné',sowingOrigin=origin('nurseryDays',['nurseryDays','nurseryDaysMin','nurseryMonths','nurseryMonthsMin']);
  if(profile.method==='direct'){sowing='Semis en place · pas de pépinière';sowingOrigin='Même date que la mise en terre';}
  else if(profile.method==='vegetative'){sowing='Bulbe ou division · sans semis';sowingOrigin='Sans objet pour ce parcours';}
  else if(profile.method==='purchased'){sowing='Plant acheté · sans semis';sowingOrigin='Sans objet pour ce parcours';}
  let harvest=profile.labels?.plantingToHarvest||'Non renseigné',harvestOrigin=origin('harvestDays',['harvestDelay','harvestDelayByMethod','harvestDelayByPlantingMonth']),harvestTitle=profile.method==='direct'?'Semis → première récolte':'Plantation → première récolte';
  if(effective.cultivationProtocol==='endive-forcing'){harvest=presentation.delays.harvest.filter(text=>/^(Racines|Chicons)/.test(text)).join(' · ');harvestTitle='Racines puis chicons';harvestOrigin='Deux étapes distinctes';}
  else if(effective.cultivationProtocol==='wild-garlic'){harvest='Deuxième printemps après le semis, après établissement confirmé';harvestTitle='Première cueillette';harvestOrigin='Jalon de la fiche';}
  const soilTarget=profile.targetDurations?.soilPreparationDays;
  const soil=soilTarget?soilTarget.value===0?'À la mise en place':soilTarget.label+' avant la mise en place':presentation.delays.soilPreparation.join(' · ')||'Non renseigné';
  const soilOrigin=profile.targetBasis?.soilPreparationDays==='workflow-reminder'?'Rappel d’organisation':origin('soilPreparationDays',['soilPreparationDelay']);
  const rows=[['Semis → plantation',sowing,sowingOrigin],[harvestTitle,harvest,harvestOrigin],['Préparation de la terre',soil,soilOrigin]];
  const reference=effective.planningRole==='reference';
  return '<div class="form-group-title">Délais utilisés par le planning</div><section class="span2" aria-label="Délais utilisés">'+(reference?'<p class="info-note">Cette fiche de référence renvoie aux variétés ; leurs délais sont définis dans chaque fiche précise.</p>':rows.map(([label,value,basis])=>'<div class="details-pair"><span>'+e(label)+'</span><strong>'+e(value)+'<br><small class="muted">'+e(value==='Non renseigné'?'À documenter':basis)+'</small></strong></div>').join(''))+'</section><details class="advanced-settings span2"'+(hasPersonal?' open':'')+'><summary>Personnaliser les délais (facultatif)</summary><div class="form-grid"><p class="info-note span2">Laisse ces champs vides pour conserver les délais de la fiche, en jours ou en mois. Une valeur saisie ici devient un réglage personnel en jours. Le calendrier indique les saisons possibles.</p>'+extraNumeric('targetNurseryDays','Personnaliser la pépinière (jours)',c.planningDurations?.nurseryDays,10000)+(effective.cultivationProtocol==='wild-garlic'?'<input type="hidden" name="targetHarvestDays" value="'+e(c.planningDurations?.harvestDays??'')+'">':extraNumeric('targetHarvestDays',effective.cultivationProtocol==='endive-forcing'?'Personnaliser l’arrachage après semis (jours)':'Personnaliser la première récolte après mise en terre (jours)',c.planningDurations?.harvestDays,10000))+extraNumeric('targetSoilDays','Personnaliser la préparation avant mise en terre (jours)',c.planningDurations?.soilPreparationDays,10000)+(profile.method!=='nursery'?'<small class="span2 muted">Le parcours actuel ne demande pas de pépinière : son réglage personnel ne s’applique pas.</small>':'')+(effective.cultivationProtocol==='wild-garlic'?'<small class="span2 muted">La première cueillette dépend du printemps et de l’établissement des pieds ; un réglage en jours ne remplace pas ces conditions.</small>':'')+'</div></details>';
}
function cropExtraFields(c){const planningLabels={first:'À placer en premier',center:'À placer au centre',corner:'À placer dans un coin',shade:'Supporte l’ombre des voisins'},planningTags=getPlanningTags(c.id?resolvedCrop(c.id):c.parentId?{...resolvedCrop(c.parentId),...c}:c),timingBasis=c.planningTimingBasis||(c.parentId?resolvedCrop(c.parentId)?.planningTimingBasis:null);return `${c.planningBlocked?`<aside class="info-note span2"><strong>Fiche en préparation</strong><ul>${(c.planningBlockReasons||[]).map(reason=>`<li>${e(reason)}</li>`).join('')}</ul><label class="field-check"><input type="checkbox" name="completeReview">J’ai renseigné et vérifié ces repères pour autoriser la planification.</label></aside>`:''}<div class="form-group-title">Texte de la fiche</div>${[['summary','Résumé'],['sowing','Semis'],['soilPreparation','Préparation de la terre'],['planting','Plantation'],['maintenance','Entretien'],['harvest','Récolte']].map(([key,label])=>`<label class="field span2 culture-guide-editor">${label}<textarea name="guide_${key}" maxlength="10000" placeholder="${e(c.parentId?resolvedCrop(c.parentId)?.cultureGuide?.[key]||'':'')}">${e(c.cultureGuide?.[key]||'')}</textarea></label>`).join('')}${cropTimingEditor(c)}${harvestPlanFields(c)}<div class="form-group-title">Préremplissage du planning</div>${extraNumeric('quantityPerSquare','Plants par carré',c.planningDefaults?.quantityPerSquare,10000)}${extraNumeric('quantityPerFootprint','Plants pour l’emprise complète',c.planningDefaults?.quantityPerFootprint,10000)}<label class="field span2">Parcours par défaut<select name="defaultMethod"><option value="">À préciser / hériter</option>${[['nursery','Semis puis plantation'],['direct','Semis directement en place'],['vegetative','Bulbe ou division'],['purchased','Plant acheté']].map(([v,t])=>`<option value="${v}" ${c.planningDefaults?.method===v?'selected':''}>${t}</option>`).join('')}</select></label><div class="info-note span2">Renseigne une quantité par carré ou pour l’emprise complète. Ces valeurs servent aux propositions automatiques.</div><label class="field span2">La durée d’occupation se compte depuis<select name="occupancyReference"><option value="">Inconnu / hériter pour une variété</option><option value="sowing" ${c.occupancyReference==='sowing'?'selected':''}>Le semis</option><option value="planting" ${c.occupancyReference==='planting'?'selected':''}>La mise en place dans le bac</option></select><small>Sans ce point de départ, la fin ne peut pas être calculée de façon fiable.</small></label><div class="form-group-title">Préparer la terre avant la mise en place</div>${extraNumeric('soilPreparationReminderDays','Rappel si aucun délai applicable (jours)',c.soilPreparationReminderDays,730)}<small class="span2 muted">Rappel d’organisation avant la mise en terre. Un délai documenté applicable reste prioritaire.</small>${extraNumeric('soilPreparationMin','Délai minimal',c.soilPreparationDelay?.min,730)}${extraNumeric('soilPreparationMax','Délai maximal',c.soilPreparationDelay?.max,730)}<label class="field span2">Unité<select name="soilPreparationUnit"><option value="">À préciser / hériter</option><option value="day" ${c.soilPreparationDelay?.unit==='day'?'selected':''}>Jours avant la mise en place</option><option value="month" ${c.soilPreparationDelay?.unit==='month'?'selected':''}>Mois avant la mise en place</option></select><small>0 signifie une préparation au moment de la mise en place. Les actions à effectuer se décrivent dans la rubrique Préparation de la terre.</small></label><div class="form-group-title">Délai jusqu’à la première récolte</div>${extraNumeric('harvestMin','Délai minimal',c.harvestDelay?.min,10000)}${extraNumeric('harvestMax','Délai maximal',c.harvestDelay?.max,10000)}<label class="field">Unité<select name="harvestUnit"><option value="">À préciser</option><option value="day" ${c.harvestDelay?.unit==='day'?'selected':''}>Jours</option><option value="month" ${c.harvestDelay?.unit==='month'?'selected':''}>Mois</option></select></label><label class="field">Point de départ<select name="harvestReference"><option value="">À préciser / hériter</option><option value="sowing" ${c.harvestDelay?.reference==='sowing'?'selected':''}>Depuis le semis</option><option value="planting" ${c.harvestDelay?.reference==='planting'?'selected':''}>Depuis la mise en place</option></select></label><div class="info-note span2">Ce délai estime la première récolte. Il ne remplace ni le calendrier saisonnier ni la durée d’occupation du carré.</div>${extraNumeric('occupancyMonthsMin','Occupation minimale (mois)',c.occupancyMonthsMin,120)}${extraNumeric('occupancyMonthsMax','Occupation maximale (mois)',c.occupancyMonthsMax,120)}${extraNumeric('occupancyYears','Occupation (années)',c.occupancyYears,100)}${extraNumeric('nurseryMonths','Pépinière (mois)',c.nurseryMonths,24)}${extraNumeric('nurseryDaysMin','Pépinière minimum (jours)',c.nurseryDaysMin,730)}${extraNumeric('nurseryDaysMax','Pépinière maximum (jours)',c.nurseryDaysMax,730)}<div class="info-note span2">Choisis une durée en jours ou en mois. La dernière durée corrigée sera utilisée pour les calculs.</div><div class="form-group-title">Repères de planification</div><label class="field span2">Utiliser les repères<select name="planningTagsMode"><option value="auto" ${!Array.isArray(c.planningTags)?'selected':''}>Décrits dans la fiche / hérités</option><option value="custom" ${Array.isArray(c.planningTags)?'selected':''}>Mes choix pour cette fiche</option></select></label><div class="field span2 planning-tags-editor"><div class="inline-checks">${Object.entries(planningLabels).map(([value,label])=>`<label class="field-check"><input type="checkbox" name="planningTags" value="${value}" ${planningTags.includes(value)?'checked':''}>${label}</label>`).join('')}</div><small>Cocher un repère enregistre un choix personnel. Un repère absent n’est pas une incompatibilité ; il peut rester à préciser.</small></div><div class="form-group-title">Conditions et placement</div>${extraNumeric('heightMinCm','Hauteur minimale (cm)',c.heightMinCm??c.heightCmMin,1500)}${extraNumeric('heightMaxCm','Hauteur maximale (cm)',c.heightMaxCm,1500)}${extraNumeric('spacingCm','Espacement (cm)',c.spacingCm,500)}${[['needsBorder','Bordure nécessaire'],['needsTrellis','Palissage nécessaire'],['needsStake','Tuteur nécessaire'],['perennial','Plante vivace'],['biennial','Plante bisannuelle']].map(([key,label])=>`<label class="field">${label}<select name="${key}"><option value="">À préciser / hériter</option><option value="true" ${c[key]===true?'selected':''}>Oui</option><option value="false" ${c[key]===false?'selected':''}>Non</option></select></label>`).join('')}<label class="field span2">Sol<input name="soil" value="${e(c.soil||'')}"></label><label class="field span2">Arrosage<textarea name="watering" maxlength="5000" placeholder="Besoins en eau et manière d’arroser…">${e(c.watering||'')}</textarea></label><label class="field span2">Fréquence d’arrosage<input name="wateringFrequency" maxlength="5000" value="${e(c.wateringFrequency||'')}" placeholder="À adapter au sol, à la saison et à la météo"></label><label class="field span2">Entretien<textarea name="maintenance" maxlength="5000" placeholder="Paillage, taille, tuteurage et gestes utiles…">${e(c.maintenance||'')}</textarea></label><label class="field span2">Conditions de semis et plantation<textarea name="plantingRequirements">${e(c.plantingRequirements||'')}</textarea></label><label class="field span2">Conseils de placement — un par ligne<textarea name="placementConstraints">${e(Array.isArray(c.placementConstraints)?c.placementConstraints.join('\n'):c.placementConstraints||'')}</textarea></label>`}
function boardDialog(id){const b=boardBy(id);if(!b)return;openDialog('Les repères de le bac',`<form id="board-form" class="form-grid">${errorNode}<label class="field span2">Nom<input name="name" value="${e(b.name)}" required maxlength="150"></label><label class="field span2">Exposition<select name="exposure"><option value="">À préciser</option>${['soleil','mi-ombre','ombre'].map(v=>`<option value="${v}" ${b.exposure===v?'selected':''}>${v}</option>`).join('')}</select></label><p class="form-subtitle span2">L’exposition est déclarée, à confirmer par observation. Les ombres peuvent varier selon la saison.</p><label class="field span2">Notes sur la lumière et les conditions<textarea name="notes">${e(b.notes||'')}</textarea></label><label class="field-check span2"><input name="active" type="checkbox" ${b.active?'checked':''}>Utiliser ce bac cette saison</label>${formFooter()}</form>`,e(b.name));$('#board-form').onsubmit=ev=>formSubmit(ev,async fd=>{await action('saveBoard',{id,name:fd.get('name').trim(),exposure:fd.get('exposure'),notes:fd.get('notes').trim(),active:fd.has('active')});closeDialog();render();notify('Le bac est mise à jour.');})}
const errorNode='<div class="form-error span2" role="alert"></div>';
const formFooter=(label='Enregistrer')=>`<div class="form-footer span2">${button('Annuler','close')}<button class="button primary" type="submit">${label}</button></div>`;
function numberVal(fd,key){const v=fd.get(key);return v===''||v===null?null:Number(v)}
function checkedMonths(name,selected=[]){return `<div class="checkbox-months">${SHORT.map((m,i)=>`<label><input type="checkbox" name="${name}" value="${i+1}" ${selected?.includes(i+1)?'checked':''}>${m}</label>`).join('')}</div>`}
function fichePresentation(c,profile={}){
  const guide=c.cultureGuide||{},sections={sowing:[],soilPreparation:[],planting:[],maintenance:[],harvest:[]};
  const norm=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const clean=text=>String(text||'').trim();
  const add=(key,text)=>{text=clean(text);if(text&&!sections[key].some(existing=>norm(existing).includes(norm(text))))sections[key].push(text);};
  add('sowing',guide.sowing);add('soilPreparation',guide.soilPreparation||c.soil);add('planting',guide.planting);
  add('maintenance',guide.maintenance||c.maintenance);add('maintenance',c.watering);add('maintenance',c.wateringFrequency);add('harvest',guide.harvest);
  const route=(text,fallback='maintenance')=>{
    if(/récolt|cueill|premiers? fruits?|couper les (?:fruits|brins)/i.test(text))return 'harvest';
    if(/semis|semer|germ|pépini|godet|sous abri|démarrer|préparer les plants/i.test(text))return 'sowing';
    if(/ameubl|compost|fumier|prépar.*(?:terre|sol|carré)|paill.*avant/i.test(text))return 'soilPreparation';
    if(/planter|plantation|installer|repiqu|motte|association|voisin/i.test(text))return 'planting';
    return fallback;
  };
  const sentences=text=>clean(text).split(/\n+|(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Þ])/u).flatMap(sentence=>sentence.split(/(?:\s+et\s+|,\s+puis\s+)(?=(?:prévoir|attendre|récolter|cueillir|couper les (?:fruits|brins))\b)/i)).map(clean).filter(Boolean);
  if(!guide.planting)for(const sentence of sentences(c.plantingRequirements))add(route(sentence,'planting'),sentence);
  // Raw notes also hold source reviews and import diagnostics; only the reading guide is displayed here.
  for(const sentence of sentences(guide.summary)){
    if(c.perennial&&/^(?:vivace|plante vivace)\.?$/i.test(sentence)||c.biennial&&/^bisannuelle\.?$/i.test(sentence))continue;
    if(/(?:fiche|livre|source).*(?:ne (?:fixe|précise|donne)|non précisé|manquant)/i.test(sentence))continue;
    if(Object.values(sections).some(texts=>texts.some(text=>norm(text).includes(norm(sentence)))))continue;
    add(route(sentence),sentence.replace(/^([a-zà-öø-ÿ])/u,letter=>letter.toUpperCase()));
  }
  const number=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  const duration=value=>{
    if(!value||!number(value.min)||!number(value.max??value.min)||!['day','month','year'].includes(value.unit))return '';
    const max=value.max??value.min;if(max<value.min)return '';
    const format=n=>n.toLocaleString('fr-FR',{maximumFractionDigits:n>0&&n<.1?2:1});
    const unit=value.unit==='month'?'mois':value.unit==='year'?(max>1?'ans':'an'):(max>1?'jours':'jour');
    return `${value.approximate?'≈ ':''}${format(value.min)}${max===value.min?'':'–'+format(max)} ${unit}`;
  };
  const months=values=>{
    const list=[...new Set((values||[]).filter(value=>Number.isInteger(value)&&value>=1&&value<=12))].sort((a,b)=>a-b);
    if(list.length===12)return 'toute l’année';
    const groups=[];for(const value of list){const last=groups.at(-1);if(last&&last.at(-1)===value-1)last.push(value);else groups.push([value]);}
    return groups.map(group=>MONTHS[group[0]-1].toLowerCase()+(group.length>1?'–'+MONTHS[group.at(-1)-1].toLowerCase():'')).join(', ');
  };
  let occupation=c.perennial?'Vivace':'—',occupationTitle='';
  if(!c.planningConflicts?.includes('occupancy')){
    let unit=c.occupancyDurationPreference;
    if(!unit)unit=number(c.occupancyMonthsMin)?'month':number(c.occupancyYears)?'year':'day';
    const min=unit==='month'?c.occupancyMonthsMin:unit==='year'?c.occupancyYears:c.occupancyDaysMin;
    const max=(unit==='month'?c.occupancyMonthsMax:unit==='year'?c.occupancyYears:c.occupancyDaysMax)??min;
    if(number(min)&&number(max)&&max>=min){
      const factor=unit==='year'?12:unit==='day'?1/30:1;
      occupation=duration({min:min*factor,max:max*factor,unit:'month',approximate:unit==='day'});
      if(unit==='day')occupationTitle=`${duration({min,max,unit:'day'})} ; conversion indicative avec 1 mois ≈ 30 jours.`;
    }
  }
  if(c.harvestPlan){
    if(c.harvestPlan.kind==='perennial'){
      occupation='Vivace';occupationTitle='La touffe reste en place ; ses récoltes sont saisonnières.';
    }else{
      const first=profile.plantingToHarvest,personal=c.planningDurations?.harvestDays;
      const toMonths=d=>d.unit==='month'?d.value:d.value/30;
      const min=personal!=null?personal/30:first?toMonths({value:first.min,unit:first.unit}):null;
      const max=personal!=null?personal/30:first?toMonths({value:first.max,unit:first.unit}):null;
      const extra=c.harvestPlan.kind==='successive'&&c.harvestPlan.duration?toMonths(c.harvestPlan.duration):0;
      if(min!=null&&max!=null){
        occupation=duration({min:c.harvestPlan.kind==='single'?min:Math.max(max,min+extra),max:Math.max(max,min+extra),unit:'month',approximate:personal!=null||first.unit==='day'||c.harvestPlan.duration?.unit==='day'||c.harvestPlan.basis==='estimate'});
        occupationTitle='Occupation prévisionnelle depuis la mise en terre : maturité, puis éventuelle période de récoltes successives. Les jours sont convertis avec 1 mois ≈ 30 jours.';
      }
    }
  }
  const delays={sowing:[],soilPreparation:[],planting:[],maintenance:[],harvest:[]};
  const nursery=duration(profile.sowingToPlanting)||profile.sourceLabels?.sowingToPlanting||profile.labels?.sowingToPlanting||'';
  if(profile.method==='nursery'&&nursery)delays.sowing.push(`${nursery} avant plantation`);
  else if(profile.method==='direct')delays.sowing.push('Semis direct');
  const soil=c.soilPreparationDelay?{...c.soilPreparationDelay,approximate:c.soilPreparationDelay.approximate||c.soilPreparationTiming?.approximate}:null,soilText=duration(soil);
  if(soilText)delays.soilPreparation.push(soil.min===0&&(soil.max??soil.min)===0?'À la plantation':`${soilText} avant plantation`);
  else if(profile.targetDurations?.soilPreparationDays?.label&&profile.targetBasis?.soilPreparationDays!=='workflow-reminder')delays.soilPreparation.push(profile.targetDurations.soilPreparationDays.value===0?'À la plantation':`${profile.targetDurations.soilPreparationDays.label} avant plantation`);
  if(soil?.months?.length)delays.soilPreparation.push(`Période : ${months(soil.months)}`);
  if(Number.isFinite(c.soilPreparationReminderDays)&&(!soil||soil.months?.length))delays.soilPreparation.push(`${soil?.months?.length?'Autres périodes · ':''}Rappel : ${c.soilPreparationReminderDays} jours avant ${profile.method==='direct'?'semis en place':'plantation'}`);
  const harvest=c.harvestDelayByMethod?.[profile.method]||c.harvestDelay;
  const harvestText=duration(harvest);
  if(c.cultivationProtocol==='endive-forcing'){
    delays.harvest.push(`Racines : ${duration(c.rootLiftDelay||{min:5,max:6,unit:'month'})} après semis`);
    delays.harvest.push(`Chicons : ${duration(c.forcingHarvestDelay||{min:30,max:40,unit:'day'})} après démarrage du forçage`);
  }else if(c.cultivationProtocol==='wild-garlic')delays.harvest.push('Deuxième printemps après le semis · établissement confirmé');
  else if(harvestText&&['sowing','planting'].includes(harvest.reference))delays.harvest.push(`Début : ${harvestText} après ${harvest.reference==='sowing'?'semis':'plantation'}`);
  else {
    const fallback=profile.sourceLabels?.plantingToHarvest||profile.labels?.plantingToHarvest;
    if(fallback)delays.harvest.push(`Début : ${fallback} après ${profile.method==='direct'?'semis':'plantation'}`);
  }
  const harvestMonths=months(c.harvestMonths);if(harvestMonths)delays.harvest.push(`Période : ${harvestMonths}`);
  if(c.harvestSeasonStart)delays.harvest.push('Première cueillette reportée au printemps récoltable');
  if(c.harvestPlan){
    if(c.harvestPlan.kind==='successive'&&c.harvestPlan.duration)delays.harvest.push(`Récoltes successives : ${duration({min:c.harvestPlan.duration.value,max:c.harvestPlan.duration.value,unit:c.harvestPlan.duration.unit,approximate:c.harvestPlan.basis==='estimate'})}`);
    else if(c.harvestPlan.kind==='single')delays.harvest.push('Récolte unique à maturité');
    else if(c.harvestPlan.kind==='perennial')delays.harvest.push('Vivace · récoltes saisonnières');
    add('harvest',c.harvestPlan.note);
  }
  if(/(?:jusqu[’']?(?:à|aux?|’aux?)?|aux)\s+(?:premières?\s+)?gelées/i.test(sections.harvest.join(' ')))delays.harvest.push('Fin : aux gelées');
  return {occupation,occupationTitle,sections:Object.fromEntries(Object.entries(sections).map(([key,texts])=>[key,texts.join('\n\n')])),delays};
}
function cropDetail(id){
  const raw=cropBy(id),c=resolvedCrop(id);if(!raw)return;if(c.planningRole==='reference'){cropReferenceDetail(c);return;}
  const children=state.crops.filter(x=>x.parentId===id),profile=getPlanningProfile(state,id),presentation=fichePresentation(c,profile),rotation=rotationFact(c);
  const planningLabels={first:'À placer en premier',center:'À placer au centre',corner:'À placer dans un coin',shade:'Supporte l’ombre des voisins'};
  const placement=[...getPlanningTags(c).map(tag=>planningLabels[tag]),c.needsBorder||c.borderRequired?'Bordure nécessaire':null,c.needsTrellis||c.trellisRequired?'Palissage à prévoir':null,c.needsStake?'Tuteur à prévoir':null,...placementFlags(c),...(Array.isArray(c.placementConstraints)?c.placementConstraints:c.placementConstraints?[c.placementConstraints]:[])].filter(Boolean);
  const placementChips=[...new Set(placement)];
  const factValue=value=>!value||/à (?:compléter|préciser|vérifier)|inconnu/i.test(value)?'—':value;
  const sections=[['sowing','Semis'],['soilPreparation','Préparation de la terre'],['planting','Plantation'],['maintenance','Entretien'],['harvest','Récolte']];
  openDialog(e(c.name),`<article class="fiche-v14"><div class="fiche-overview">${cropIllustration(c,{fiche:true})}<div class="fiche-overview-info"><div class="detail-facts"><div class="fact"><small>Hauteur</small><strong>${e(factValue(heightLabel(c)))}</strong></div><div class="fact"><small>Exposition</small><strong>${e(factValue(c.exposure))}</strong></div><div class="fact"><small>Occupation</small><strong${presentation.occupationTitle?` title="${e(presentation.occupationTitle)}"`:''}>${e(presentation.occupation)}</strong></div><div class="fact"><small>Délai de retour</small><strong${rotation.title?` title="${e(rotation.title)}"`:''}>${e(rotation.label)}</strong></div></div>${placementChips.length?`<ul class="fiche-planning-tags" aria-label="Conseils de placement">${placementChips.map(label=>`<li class="chip">${e(label)}</li>`).join('')}</ul>`:''}</div></div>
    ${c.planningBlocked?`<aside class="info-note"><strong>À compléter avant de planifier</strong><ul>${(c.planningBlockReasons||[]).map(reason=>`<li>${e(reason)}</li>`).join('')}</ul></aside>`:''}<section class="fiche-calendar-section"><h3>Le calendrier de culture</h3>${cropCalendarMarkup(c)}</section>
    <div class="fiche-guide">${sections.map(([key,title])=>`<section class="fiche-guide-section" data-guide="${key}"><div class="fiche-guide-heading"><h3>${title}</h3>${presentation.delays[key].length?`<ul class="fiche-step-delays">${presentation.delays[key].map(label=>`<li>${e(label)}</li>`).join('')}</ul>`:''}</div>${presentation.sections[key]?`<div class="reading">${e(presentation.sections[key])}</div>`:''}</section>`).join('')}</div>
    ${children.length?`<section class="fiche-varieties"><h3>Variétés</h3><div class="variant-list">${children.map(v=>button(e(v.name),'crop-detail','small',`data-id="${e(v.id)}"`)).join('')}</div></section>`:''}
    <section class="fiche-layout-section"><h3>${c.quantityKind==='area'?'Surface semée':'Disposition des plants'}</h3>${diagramMarkup(id)}${c.layout?`<p class="detail-note">${e(c.layout)}</p>`:''}<p class="fiche-footprint">${c.cellsNeeded?`${c.cellsNeeded} carré${c.cellsNeeded>1?'s':''} occupé${c.cellsNeeded>1?'s':''}`:''}</p></section>
    <div class="form-footer">${!raw.parentId?button(icon('plus')+' Ajouter une variété','new-variant','',`data-id="${e(id)}"`):''}${button(icon('edit')+' Modifier la fiche','edit-crop','primary',`data-id="${e(id)}"`)}</div></article>`,`${e((c.botanicalFamilies?.length?c.botanicalFamilies:[c.family]).filter(Boolean).join(' / ')||'Fiche de culture')} · ${e(TYPES[c.type]||'Culture')}`,familyStyle(c.family));
  const dialog=$('#dialog'),header=$('.dialog-head',dialog);header.classList.add('fiche-header-v14');
  $('[data-action="close"]',header).insertAdjacentHTML('beforebegin',`<div class="fiche-header-actions">${button(icon('plus')+' Planifier','place-crop','fiche-place-button',`data-id="${e(id)}" ${c.planningBlocked?'disabled title="Fiche à compléter avant de planifier"':''}`)}</div>`);
  bindActions(dialog);
}
function cropReferenceDetail(c){
  const ids=new Set([...(c.referenceCropIds||[]),...state.crops.filter(x=>x.id!==c.id&&(x.parentId===c.id||resolvedCrop(x.id).rootId===c.id)).map(x=>x.id)]);
  const children=[...ids].map(id=>cropBy(id)).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,'fr'));
  openDialog(e(c.name),`<article class="fiche-reference"><p class="reference-status">Fiche de référence</p><p>${e(c.cultureGuide?.summary||'Choisis une fiche précise pour retrouver son calendrier, sa place et ses conseils de culture.')}</p><section><h3>Choisir une culture précise</h3><div class="reference-crop-list">${children.map(child=>{const crop=resolvedCrop(child.id);return `<article style="${familyStyle(crop.family)}"><div><strong>${e(crop.name)}</strong><small>${e(crop.density||'')}</small></div>${button('Fiche','crop-detail','small',`data-id="${e(crop.id)}"`)}${crop.planningBlocked||crop.planningRole==='reference'?'':button('Planifier','place-crop','small',`data-id="${e(crop.id)}"`)}</article>`;}).join('')||'<p>Aucune fiche liée pour le moment.</p>'}</div></section><div class="form-footer">${button(icon('plus')+' Ajouter une variété','new-variant','',`data-id="${e(c.id)}"`)}${button(icon('edit')+' Modifier la fiche','edit-crop','',`data-id="${e(c.id)}"`)}</div></article>`,e(c.family||''),familyStyle(c.family));
  bindActions($('#dialog'));
}
function safeUrl(url){try{const u=new URL(url);return ['https:','http:'].includes(u.protocol)?u.href:'#'}catch{return '#'}}
function cropForm(id=null,draft={}){const c=id?cropBy(id):draft,p=c?.parentId?resolvedCrop(c.parentId):null;const inheritance=!id&&!c.parentId?`<div class="new-fiche-import span2">${button(icon('link')+' Depuis une URL','import-crop','small')}</div>`:'';let nurseryDaysEdited=false,nurseryEdited=false,nurseryPreference=null,occupancyEdited=false,occupancyDurationEdited=false,occupancyPreference=null,harvestEdited=false;openDialog(id?'Modifier la fiche':c.parentId?'Nouvelle variété':'Nouvelle fiche',`<form id="crop-form" class="form-grid">${errorNode}${inheritance}<label class="field span2">Nom<input name="name" value="${e(c.name||'')}" required maxlength="150"></label><label class="field span2">Fiche générale<select name="parentId"><option value="">Cette fiche décrit un légume général</option>${eligibleParentCrops(c).map(x=>`<option value="${e(x.id)}" ${c.parentId===x.id?'selected':''}>${e(x.name)}</option>`).join('')}</select></label><label class="field">Famille botanique<input name="family" value="${e(c.family||'')}" list="families" placeholder="${e(p?.family||'Ex. Cucurbitacées')}"><datalist id="families">${Object.keys(FAMILIES).map(f=>`<option value="${e(f)}">`).join('')}</datalist></label><label class="field">Type de légume<select name="type"><option value="">${p?'Hérité : '+e(TYPES[p.type]||p.type):'À préciser'}</option>${Object.entries(TYPES).map(([v,label])=>`<option value="${v}" ${c.type===v?'selected':''}>${label}</option>`).join('')}</select></label><label class="field">Hauteur (cm)<input name="heightCm" type="number" min="0" max="1500" value="${e(c.heightCm??'')}" placeholder="${p?.heightCm??''}"></label><label class="field">Ensoleillement<input name="exposure" value="${e(c.exposure||'')}" placeholder="${e(p?.exposure||'Soleil, mi-ombre…')}"></label><label class="field">Quantité par carré<input name="density" value="${e(c.density||'')}" placeholder="${e(p?.density||'Ex. 5 plants puis 4')}"></label><label class="field">Nombre de carrés occupés<input name="cellsNeeded" type="number" min="1" max="18" value="${e(c.cellsNeeded??(p?'':1))}" placeholder="${p?.cellsNeeded??1}"></label><label class="field span2">Disposition, bordure, palissage<textarea name="layout" rows="2">${e(c.layout||'')}</textarea></label><div class="form-group-title">Calendrier et durées</div><div class="field span2"><label>Modes de semis</label><div class="inline-checks"><label class="field-check"><input type="checkbox" name="sowingModes" value="nursery" ${(c.sowingModes||[]).includes('nursery')?'checked':''}>En pépinière / godets</label><label class="field-check"><input type="checkbox" name="sowingModes" value="direct" ${(c.sowingModes||[]).includes('direct')?'checked':''}>Directement en place</label></div></div><div class="field span2"><label>Mois de semis</label>${checkedMonths('sowingMonths',c.sowingMonths)}</div><div class="field span2"><label>Mois de plantation</label>${checkedMonths('plantingMonths',c.plantingMonths)}</div><div class="field span2"><label>Mois de récolte</label>${checkedMonths('harvestMonths',c.harvestMonths)}</div><label class="field">Semis → plantation (jours)${c.nurseryDaysApproximate?' · ≈ estimation':''}<input name="nurseryDays" type="number" min="0" max="730" value="${e(c.nurseryDays??'')}" placeholder="${p?.nurseryDays??''}"><small>${c.nurseryDaysApproximate?'Cette durée en jours est approximative. En la modifiant, tu définis le délai à utiliser pour cette fiche.':'Laisse vide si le délai est défini en mois ou en fourchette plus bas. Le repère utilisé est récapitulé ci-dessous.'}</small></label><label class="field">Délai de retour (années suivantes)<input name="rotationYears" type="number" min="0" max="20" value="${e(c.rotationYears??'')}" placeholder="${p?.rotationYears??''}"></label><label class="field">Occupation minimale (jours)<input name="occupancyDaysMin" type="number" min="1" max="10000" value="${e(c.occupancyDaysMin??'')}" placeholder="${p?.occupancyDaysMin??''}"></label><label class="field">Occupation maximale (jours)<input name="occupancyDaysMax" type="number" min="1" max="10000" value="${e(c.occupancyDaysMax??'')}" placeholder="${p?.occupancyDaysMax??''}"></label>${cropExtraFields(c)}<label class="field span2">Notes et conditions de culture<textarea name="notes">${e(c.notes||'')}</textarea></label>${formFooter()}</form>`,id?'Les changements concernent la fiche ; les actions passées restent conservées.':'Les champs inconnus peuvent rester vides.');bindHarvestPlanFields($('#crop-form'),c);$$('input[name=planningTags]',$('#crop-form')).forEach(input=>input.onchange=()=>{$('#crop-form').elements.planningTagsMode.value='custom';});$('#crop-form').elements.nurseryDays.oninput=()=>{nurseryDaysEdited=true;nurseryEdited=true;nurseryPreference='days';};for(const field of ['nurseryDaysMin','nurseryDaysMax'])$('#crop-form').elements[field].oninput=()=>{nurseryEdited=true;nurseryPreference='day-range';};$('#crop-form').elements.nurseryMonths.oninput=()=>{nurseryEdited=true;nurseryPreference='months';};$('#crop-form').elements.occupancyReference.onchange=()=>{occupancyEdited=true;};for(const field of ['harvestMin','harvestMax','harvestUnit','harvestReference'])$('#crop-form').elements[field].onchange=()=>{harvestEdited=true;};for(const [field,preference] of [['occupancyDaysMin','day'],['occupancyDaysMax','day'],['occupancyMonthsMin','month'],['occupancyMonthsMax','month'],['occupancyYears','year']])$('#crop-form').elements[field].oninput=()=>{occupancyEdited=true;occupancyDurationEdited=true;occupancyPreference=preference;};$('#crop-form').onsubmit=ev=>formSubmit(ev,async fd=>{const data={...(id?{id}:{}),name:fd.get('name').trim(),parentId:fd.get('parentId')||null};for(const k of ['family','type','exposure','density','layout','notes','soil','watering','wateringFrequency','maintenance','plantingRequirements'])data[k]=fd.get(k).trim();for(const k of ['heightCm','cellsNeeded','nurseryDays','rotationYears','occupancyDaysMin','occupancyDaysMax','occupancyMonthsMin','occupancyMonthsMax','nurseryDaysMin','nurseryDaysMax','heightMinCm','heightMaxCm','spacingCm','nurseryMonths','occupancyYears','soilPreparationReminderDays'])data[k]=numberVal(fd,k);for(const k of ['sowingMonths','plantingMonths','harvestMonths']){const values=fd.getAll(k).map(Number);data[k]=data.parentId&&!values.length?null:values;}data.cultureGuide=Object.fromEntries(['summary','sowing','soilPreparation','planting','maintenance','harvest'].map(key=>{const value=String(fd.get('guide_'+key)||'').trim();return [key,value||(data.parentId?null:'')];}));const soilMin=numberVal(fd,'soilPreparationMin'),soilMax=numberVal(fd,'soilPreparationMax'),soilUnit=fd.get('soilPreparationUnit');data.soilPreparationDelay=soilMin===null&&soilMax===null&&!soilUnit?null:{...c.soilPreparationDelay,min:soilMin,max:soilMax,unit:soilUnit,reference:'planting'};if(data.soilPreparationDelay&&(soilMin===null||soilMax===null||!soilUnit))throw Error('Indique les deux bornes et l’unité du délai de préparation, ou laisse les trois champs vides.');if(c.fieldSources)data.fieldSources=structuredClone(c.fieldSources);data.planningTags=fd.get('planningTagsMode')==='custom'?fd.getAll('planningTags'):null;data.sowingModes=fd.getAll('sowingModes');if(data.parentId&&!data.sowingModes.length)data.sowingModes=null;data.placementConstraints=fd.get('placementConstraints').split('\n').map(x=>x.trim()).filter(Boolean);if(data.parentId&&!data.placementConstraints.length)data.placementConstraints=null;for(const key of ['needsBorder','needsTrellis','needsStake','perennial','biennial'])data[key]=fd.get(key)===''?null:fd.get(key)==='true';data.occupancyReference=fd.get('occupancyReference')||null;const harvestMin=numberVal(fd,'harvestMin'),harvestMax=numberVal(fd,'harvestMax'),harvestUnit=fd.get('harvestUnit'),harvestReference=fd.get('harvestReference');data.harvestDelay=harvestMin===null&&harvestMax===null&&!harvestUnit&&!harvestReference?null:{min:harvestMin,max:harvestMax,unit:harvestUnit||null,reference:harvestReference||null};if(data.harvestDelay&&(harvestMin===null||harvestMax===null||!harvestUnit||!harvestReference))throw new Error('Pour la première récolte, indique les deux bornes, l’unité et le point de départ, ou laisse les quatre champs vides.');if(harvestEdited){data.harvestDelayByMethod=null;data.harvestDelayByPlantingMonth=null;}data.harvestPlan=readHarvestPlan(fd,c);data.planningDurations={nurseryDays:numberVal(fd,'targetNurseryDays'),harvestDays:numberVal(fd,'targetHarvestDays'),soilPreparationDays:numberVal(fd,'targetSoilDays')};data.planningDefaults={quantityPerSquare:numberVal(fd,'quantityPerSquare'),quantityPerFootprint:numberVal(fd,'quantityPerFootprint'),method:fd.get('defaultMethod')||null};if(data.planningDefaults.quantityPerSquare&&data.planningDefaults.quantityPerFootprint)throw new Error('Choisis une seule base de quantité : par carré ou pour l’emprise complète.');if(data.parentId&&Object.values(data.planningDefaults).every(v=>v===null))data.planningDefaults=null;data.source=c.source?structuredClone(c.source):{type:'manual',title:'Fiche personnelle',verified:false};data.reviewNeeded=c.reviewNeeded||[];const nurseryComplete=nurseryPreference==='days'?data.nurseryDays!==null:nurseryPreference==='day-range'?data.nurseryDaysMin!==null&&data.nurseryDaysMax!==null:nurseryPreference==='months'?data.nurseryMonths!==null:false;if(nurseryEdited)data.nurseryDurationPreference=nurseryComplete?nurseryPreference:null;if(nurseryDaysEdited&&data.nurseryDays!==null){data.nurseryDaysApproximate=false;}else if(nurseryDaysEdited&&data.parentId)data.nurseryDaysApproximate=null;const occupancyComplete=occupancyPreference==='day'?data.occupancyDaysMin!==null&&data.occupancyDaysMax!==null:occupancyPreference==='month'?data.occupancyMonthsMin!==null&&data.occupancyMonthsMax!==null:occupancyPreference==='year'?data.occupancyYears!==null:false;if(occupancyDurationEdited)data.occupancyDurationPreference=occupancyComplete?occupancyPreference:null;if(nurseryEdited||occupancyEdited||harvestEdited)data.planningConflicts=(c.planningConflicts??(data.parentId?resolvedCrop(data.parentId).planningConflicts:[])??[]).filter(key=>!(key==='nursery'&&nurseryEdited&&nurseryComplete)&&!(key==='occupancy'&&occupancyDurationEdited&&occupancyComplete&&data.occupancyReference)&&!(key==='harvest'&&harvestEdited&&data.harvestDelay));if(c.planningBlocked&&fd.get('completeReview')){data.planningBlocked=false;data.planningBlockReasons=[];}await action('saveCrop',data);closeDialog();render();notify('La fiche est enregistrée.');})}
function periodFields(prefix,label,date,precision,options={}){return`<label class="field">${label}<input name="${prefix}Month" type="month" value="${e(date?.slice(0,7)||'')}" ${options.disabled?'disabled':`min="${today().slice(0,7)}"`} ${options.required?'required':''}></label><input type="hidden" name="${prefix}Precision" value="month" ${options.disabled?'disabled':''}>`}
function readPeriod(fd,prefix,originalDate=null,originalPrecision=null){const m=fd.get(prefix+'Month');if(m&&originalDate?.slice(0,7)===m)return{date:originalDate,precision:originalPrecision||'month'};return{date:m?m+'-01':null,precision:'month'}}
function periodRangeLabel(range){if(range?.actual)return dateLabel(range.start);return range?.start?dateLabel(range.start,'month')+(range.end&&range.end.slice(0,7)!==range.start.slice(0,7)?' → '+dateLabel(range.end,'month'):''):'Non calculable avec les informations disponibles'}
function bindPeriodFields(form,prefix){return()=>{}}

function cycleDialog(id=null){const c=id?state.cycles.find(x=>x.id===id):null;if(id&&!c)return;if(!id&&isPastView()){notify('Complète le passé avec une culture réellement effectuée.',true);return}if(!id&&!boardBy(boardId)?.active){notify('Active ce bac dans les réglages avant de planifier.',true);return}if(c?.actualStart)return actualCycleDialog(c);const past=c?.plannedStart&&periodBounds(c.plannedStart,c.startPrecision).end<today();if(past){openDialog('Ancienne prévision',`<p class="reading"><strong>${e(cropName(c.cropId))}</strong> était prévu ${dateLabel(c.plannedStart,c.startPrecision)}. Aucun réalisé n’est ajouté en consultant cette fiche.</p><form id="old-cycle-form" class="form-grid">${errorNode}<label class="field span2">Notes<textarea name="notes">${e(c.notes||'')}</textarea></label>${formFooter('Enregistrer les notes')}</form><div class="side-actions"><button class="button primary" id="reschedule-cycle">Reprogrammer la culture</button>${canRecordCycle(c)?button(cycleActionLabel(c),'cycle-event','',`data-id="${e(c.id)}"`):''}<button class="button danger ghost" id="cancel-cycle">Annuler la prévision</button></div>`);$('#old-cycle-form').onsubmit=ev=>formSubmit(ev,async fd=>{await action('saveCycle',{id:c.id,notes:fd.get('notes').trim()});closeDialog();render();notify('Les notes sont enregistrées ; les dates sont conservées.');});$('#reschedule-cycle').onclick=()=>placementDialog(c,true);bindCancelCycle(c);return}placementDialog(c)}
function bindCancelCycle(c){$('#cancel-cycle')?.addEventListener('click',async()=>{if(!confirm('Annuler cette prévision ? Aucun réalisé ne sera créé.'))return;try{await action('deleteCycle',{},c.id);closeDialog();render();notify('La prévision est annulée.')}catch(err){formError(err.message)}})}
function actualCycleDialog(c){const ended=!!c.actualEnd,overdue=c.plannedEnd&&periodBounds(c.plannedEnd,c.endPrecision).end<today();openDialog(ended?'Culture terminée':'Culture en place',`<div class="recorded-culture"><h3>${e(cycleCrop(c).name)}</h3><p>Mise en place réelle : ${dateLabel(c.actualStart)}${ended?'<br>Fin réelle : '+dateLabel(c.actualEnd):''}</p><small>L’identité, les carrés et les dates réalisées sont conservés.</small></div>${diagramMarkup(c.cropId,'compact')}<form id="actual-cycle-form" class="form-grid">${errorNode}${!ended?`<div class="form-group-title">La suite prévue</div>${periodFields('end','Fin d’occupation prévue',overdue?null:c.plannedEnd,c.endPrecision)}${overdue?`<p class="form-subtitle span2">Ancienne fin prévue : ${dateLabel(c.plannedEnd,c.endPrecision)}. Laisse vide pour la conserver.</p>`:''}`:''}<label class="field span2">Notes<textarea name="notes">${e(c.notes||'')}</textarea></label>${formFooter(ended?'Enregistrer les notes':'Enregistrer la suite prévue')}</form>${canRecordCycle(c)?`<div class="side-actions">${button('Enregistrer une action','cycle-event','',`data-id="${e(c.id)}"`)}</div>`:''}`);const form=$('#actual-cycle-form');if(!ended)bindPeriodFields(form,'end');form.onsubmit=ev=>formSubmit(ev,async fd=>{const data={id:c.id,notes:fd.get('notes').trim()};if(!ended){const end=readPeriod(fd,'end',overdue?null:c.plannedEnd,overdue?null:c.endPrecision);if(end.date){data.plannedEnd=end.date;data.endPrecision=end.precision;}}await action('saveCycle',data);closeDialog();render();notify('La suite prévue et les notes sont enregistrées.');});}
function placementDialog(c=null,reschedule=false,preset={}){
  const id=c?.id;
  let targetBoard=c?.boardId||preset.boardId||boardId;
  const fromFiche=!!preset.cropId;
  let anchor=c?.cells?.[0]??(fromFiche?null:selectedCell);
  let chosenCells=c?.cells?[...c.cells]:anchor===null?[]:[anchor];
  let selectedWarnings=[],latestAssessment=null,defaults=null;
  const edited=new Set(c?['quantity','method','end','trellis','nurseryDaysOverride']:[]);
  if(reschedule)edited.delete('end');
  const selectedCrop=c?.cropId||preset.cropId||'';
  const defaultMonth=month>=today().slice(0,7)?month:today().slice(0,7);
  const startDate=!reschedule&&c?.plannedStart?c.plannedStart:defaultMonth+'-01';
  const tags={first:'À planifier en premier',center:'Centre possible',corner:'Dans un coin',shade:'Supporte l’ombre des voisins'};
  openDialog('Planifier une culture',`<form id="placement-form" class="form-grid placement-form">${errorNode}
    <div class="planning-selectors span2">
      <label class="field">Variété<select name="cropId" required>${cropOptions(selectedCrop,'Choisir une variété')}</select></label>
      <div class="field planning-bac-field"><span>Bac</span><input type="hidden" name="boardId" value="${e(targetBoard)}"><div id="planning-bac-picker" class="planning-bac-picker" role="group" aria-label="Bac de la culture"></div></div>
      ${periodFields('start','Date de plant',startDate,c?.startPrecision,{required:true})}
    </div>
    <div id="planning-crop-banner" class="span2"></div>
    <section id="placement-map-panel" class="span2 placement-map-panel"><div class="placement-map-heading"><h3>Choisir un carré</h3><span>S ← · → N</span></div><div id="placement-map" class="placement-map"></div><div class="placement-map-legend"><span>Blanc · libre et compatible</span><span>Grisé · cliquer pour comprendre</span><span>Couleur · culture déjà prévue ou en place</span></div><div id="placement-feedback" aria-live="polite"></div></section>
    <div id="planning-duration-feedback" class="span2"></div>
    <details class="advanced-settings span2" id="placement-advanced"><summary>Préciser la culture</summary><div class="form-grid">
      <label class="field">Nombre de plants<input name="quantity" type="number" min="1" max="10000" value="${e(c?.quantity??'')}"></label>
      <label class="field">Parcours de culture<select name="method"><option value="">Selon la fiche</option>${[['nursery','Semis puis plantation'],['direct','Semis directement en place'],['vegetative','Bulbe ou division'],['purchased','Plant acheté']].map(([v,label])=>`<option value="${v}" ${c?.method===v?'selected':''}>${label}</option>`).join('')}</select></label>
      ${periodFields('end','Fin d’occupation prévue',!reschedule?c?.plannedEnd:null,c?.endPrecision)}
      <label class="field">Délai semis → plantation (jours)<input name="nurseryDaysOverride" type="number" min="0" max="730" value="${e(c?.nurseryDaysOverride??'')}" placeholder="Délai de la fiche"><small id="planning-nursery-label"></small></label>
      <label class="field-check span2"><input type="checkbox" name="trellis" ${c?.trellis?'checked':''}>Support ou palissage prévu</label>
      <label class="field span2">Série de semis<select name="lotId"><option value="">À associer plus tard</option>${state.lots.map(l=>`<option value="${e(l.id)}" ${c?.lotId===l.id?'selected':''}>${e(l.name||cropName(l.cropId))}</option>`).join('')}</select></label>
      <div id="planning-dates" class="span2 planning-dates"></div>
    </div></details>
    ${formFooter(id?'Enregistrer la prévision':'Planifier')}
  </form>${id?'<div class="side-actions"><button type="button" class="button danger ghost" id="cancel-cycle">Annuler la prévision</button></div>':''}`);
  $('#dialog').classList.add('planning-dialog-v15');
  const form=$('#placement-form');
  const startPeriod=()=>readPeriod(new FormData(form),'start',reschedule?null:c?.plannedStart,reschedule?null:c?.startPrecision);
  const endPeriod=()=>readPeriod(new FormData(form),'end',reschedule?null:c?.plannedEnd,reschedule?null:c?.endPrecision);
  const placementWarning=w=>PLACEMENT_WARNING_CODES.includes(w.code);
  function draft(cells=chosenCells){const start=startPeriod(),end=endPeriod();return{id:id||'__placement-preview__',cropId:form.elements.cropId.value,boardId:targetBoard,cells,method:form.elements.method.value||undefined,plannedStart:start.date,startPrecision:start.precision,plannedEnd:end.date,endPrecision:end.precision,trellis:form.elements.trellis.checked,lotId:form.elements.lotId.value||null,nurseryDaysOverride:form.elements.nurseryDaysOverride.value===''?null:Number(form.elements.nurseryDaysOverride.value)};}
  function paintBacs(){
    const beds=[...state.boards].sort((a,b)=>Math.ceil(b.bed/2)-Math.ceil(a.bed/2)||a.bed-b.bed);
    $('#planning-bac-picker').innerHTML=beds.map(b=>`<button type="button" data-planning-bac="${e(b.id)}" aria-pressed="${targetBoard===b.id}" aria-label="${e(b.name)}${b.active?'':' · inactif'}" title="${e(b.name)}" ${b.active?'':'disabled'}>${b.bed}</button>`).join('');
    $$('[data-planning-bac]',$('#planning-bac-picker')).forEach(el=>el.onclick=()=>{targetBoard=el.dataset.planningBac;form.elements.boardId.value=targetBoard;chosenCells=[];anchor=null;paintBacs();refresh();});
  }
  function paintBanner(crop){
    const flags=[...getPlanningTags(crop).map(tag=>tags[tag]),...(crop.needsBorder||crop.borderRequired?['Bordure nécessaire']:[]),...(crop.needsTrellis||crop.trellisRequired?['Palissage à prévoir']:[]),...(crop.needsStake?['Tuteur à prévoir']:[]),...(crop.prefersNorth?['Côté nord du bac']:[])];
    $('#planning-crop-banner').innerHTML=crop.id?`<div class="planning-crop-banner" style="${familyStyle(crop.family)}"><span class="planning-crop-symbol" aria-hidden="true">${TYPE_ICONS[crop.type]||'❧'}</span><div><small>${e(crop.family||'Culture')}</small><h3>${e(crop.name)}</h3>${flags.length?`<div class="planning-tags">${[...new Set(flags)].map(flag=>`<span>${e(flag)}</span>`).join('')}</div>`:''}</div></div>`:'<p class="choice-prompt">Choisis une variété, un bac et un mois, puis clique sur son emplacement.</p>';
  }
  function paintMap(crop){
    const candidate=draft(),start=startPeriod(),startBounds=periodBounds(start.date,start.precision);
    latestAssessment=crop.id&&start.date?assessPlacement(state,crop.id,{...candidate,excludeCycleId:id,today:today()}):null;
    selectedWarnings=crop.id&&chosenCells.length?getWarnings(state,candidate,today()):[];
    const edges=placementConflictEdges(chosenCells,selectedWarnings,state.cycles);
    const occupants=i=>state.cycles.filter(other=>other.id!==id&&!other.cancelled&&other.boardId===targetBoard&&other.cells.includes(i)).filter(other=>{const range=plannedBounds(other);return range.start&&startBounds.end&&range.start<=startBounds.end&&(!range.end||range.end>=startBounds.start||other.actualStart&&!other.actualEnd);});
    $('#placement-map').innerHTML=CELL_DISPLAY_ORDER.map(i=>{
      const option=latestAssessment?.candidates.find(p=>p.anchorCell===i),present=occupants(i),selected=chosenCells.includes(i),caution=option?.status==='caution';
      const shown=selected?crop:present.length?cycleCrop(present[0]):null;
      const reasons=(selected?selectedWarnings:option?.warnings||[]).map(w=>w.message).join('\n');
      const cellEdges=selected?edges.filter(item=>item.cell===i):[];
      const ownWarnings=selected?selectedWarnings.filter(w=>!w.code.startsWith('NEIGHBOR_')):[];
      const status=selected?'Emplacement choisi':present.length?'Déjà occupé':caution?'À vérifier':'Libre';
      return `<button type="button" class="placement-square ${present.length?'occupied':caution?'unavailable':'available'} ${selected?'selected':''}" ${shown?`style="${familyStyle(shown.family)}"`:''} data-placement-anchor="${i}" aria-pressed="${selected}" aria-label="Carré ${cellName(i)} · ${status}${shown?' · '+e(shown.name):''}${reasons?' : '+e(reasons):''}" title="${e(reasons||status)}" ${latestAssessment?'':'disabled'}><span class="placement-square-id">${cellName(i)}</span>${shown?`<span class="placement-crop-icon" aria-hidden="true">${TYPE_ICONS[shown.type]||'❧'}</span><strong class="placement-crop-name">${e(shown.name)}</strong>`:`<span class="placement-empty-mark" aria-hidden="true">${caution?'!':'+'}</span>`}${present.length?`<span class="placement-existing-crops">${present.map((other,index)=>`${selected?'Déjà : ':index?' + ':''}${selected||index?e(cycleCrop(other).name)+' · ':''}${other.actualStart?'En place':'Prévue'}`).join('<br>')}</span>`:''}${selected&&ownWarnings.length?`<span class="placement-cell-warning" title="${e(ownWarnings.map(w=>w.message).join('\n'))}" aria-label="${e(ownWarnings.map(w=>w.message).join('; '))}">!</span>`:''}${cellEdges.map(item=>`<span class="conflict-edge edge-${item.edge}" title="${e(item.messages.join('\n'))}" aria-label="Conflit de voisinage : ${e(item.messages.join('; '))}"></span>`).join('')}</button>`;
    }).join('');
    $$('[data-placement-anchor]',$('#placement-map')).forEach(el=>el.onclick=()=>{anchor=Number(el.dataset.placementAnchor);const option=latestAssessment?.candidates.find(p=>p.anchorCell===anchor);chosenCells=option?.cells?.length?[...option.cells]:[anchor];refresh();});
    const spatial=selectedWarnings.filter(placementWarning);
    $('#placement-feedback').innerHTML=!chosenCells.length?'<p>Clique sur un carré pour y positionner la culture et voir les éventuels conflits.</p>':`<p><strong>${chosenCells.map(cellName).join(', ')}</strong>${selectedWarnings.length?' · Points à vérifier':' · Aucun conflit détecté'}</p>${selectedWarnings.length?`<ul>${selectedWarnings.map(w=>`<li>${e(w.message)}</li>`).join('')}</ul>`:''}${spatial.length?'<label class="field-check"><input type="checkbox" id="placement-override">Je garde cet emplacement malgré ces avertissements.</label>':''}`;
  }
  function paintDates(crop){
    const profile=crop.id?getPlanningProfile(state,crop.id,draft()):null;
    $('#planning-dates').innerHTML=profile?`<dl><div><dt>Semis → mise en place</dt><dd>${e(profile.labels.sowingToPlanting||'À renseigner dans la fiche')}</dd></div><div><dt>Mise en place → première récolte</dt><dd>${e(profile.labels.plantingToHarvest||'À renseigner dans la fiche')}</dd></div>${defaults?.sowingRange?`<div><dt>${defaults.sowingRange.actual?'Semis réalisé':'Semis prévu'}</dt><dd>${e(periodRangeLabel(defaults.sowingRange))}</dd></div>`:''}${defaults?.harvestRange?`<div><dt>Première récolte prévue</dt><dd>${e(periodRangeLabel(defaults.harvestRange))}</dd></div>`:''}</dl>${crop.planningTimingNote?`<p>${e(crop.planningTimingNote)}</p>`:''}`:'';
    $('#planning-nursery-label').textContent=profile?.labels.sowingToPlanting?`Fiche : ${profile.labels.sowingToPlanting}`:'';
    $('#planning-duration-feedback').innerHTML=profile&&!profile.ready?'<div class="planning-duration-required"><p>Les délais du parcours choisi doivent être renseignés dans la fiche avant de planifier.</p><button type="button" class="button small" id="placement-edit-timing">Renseigner les délais</button></div>':'';
    if($('#placement-edit-timing'))$('#placement-edit-timing').onclick=()=>cropForm(crop.id);
  }
  function refresh(fromCrop=false){
    const crop=resolvedCrop(form.elements.cropId.value);
    if(fromCrop){edited.clear();form.elements.method.value='';form.elements.nurseryDaysOverride.value='';form.elements.lotId.value='';if(anchor!==null){const proposed=suggestPlacementCells(state,crop.id,{boardId:targetBoard,anchorCell:anchor,plannedStart:startPeriod().date,startPrecision:startPeriod().precision,excludeCycleId:id});chosenCells=proposed.cells||[anchor];}}
    if(crop.id){
      if(!edited.has('trellis'))form.elements.trellis.checked=!!(crop.needsTrellis||crop.trellisRequired);
      defaults=suggestCycleDefaults(state,crop.id,{...draft(),cells:chosenCells.length?chosenCells:Array.from({length:crop.cellsNeeded||1},(_,i)=>i)});
      if(!edited.has('quantity'))form.elements.quantity.value=defaults.quantity??'';
      if(!edited.has('method'))form.elements.method.value=defaults.method||'';
      if(!edited.has('end'))form.elements.endMonth.value=defaults.plannedEnd?.slice(0,7)||'';
    }else defaults=null;
    paintBanner(crop);paintMap(crop);paintDates(crop);
  }
  form.elements.cropId.onchange=()=>refresh(true);
  form.elements.startMonth.addEventListener('change',()=>{edited.delete('end');refresh();});
  for(const key of ['quantity','method','nurseryDaysOverride','lotId','trellis'])form.elements[key].addEventListener('change',()=>{edited.add(key);refresh();});
  form.elements.endMonth.addEventListener('change',()=>{edited.add('end');refresh();});
  paintBacs();refresh(!c&&!!selectedCrop);
  form.onsubmit=ev=>formSubmit(ev,async fd=>{
    const start=startPeriod(),end=endPeriod();
    if(!fd.get('cropId'))throw new Error('Choisis une variété.');
    if(!chosenCells.length)throw new Error('Choisis un carré dans le bac.');
    if(!Number(fd.get('quantity'))||!fd.get('method')){$('#placement-advanced').open=true;throw new Error('Précise le nombre de plants et le parcours de culture.');}
    if(!start.date||periodBounds(start.date,start.precision).end<today())throw new Error('Choisis le mois courant ou un mois à venir.');
    if(!boardBy(targetBoard)?.active)throw new Error('Choisis un bac actif.');
    const candidate=draft(),profile=getPlanningProfile(state,candidate.cropId,candidate);
    if(!profile.ready)throw new Error('Complète les délais du parcours choisi dans la fiche avant de planifier.');
    if(selectedWarnings.some(placementWarning)&&!$('#placement-override')?.checked)throw new Error('Choisis un autre carré ou confirme le placement malgré les avertissements.');
    const data={...(id?{id}:{}),...candidate,cells:[...chosenCells].sort((a,b)=>a-b),quantity:Number(fd.get('quantity')),method:fd.get('method')};
    if(!id)delete data.id;
    await action('saveCycle',data);boardId=targetBoard;month=start.date.slice(0,7);selectedCell=chosenCells[0];closeDialog();navigate('plan');render();notify('La culture est planifiée.');
  });
  if(c)bindCancelCycle(c);
}

function pastCultureDialog(){
  let targetBoard=boardId||state.boards[0]?.id,anchor=selectedCell??0,chosenCells=[anchor],edited=new Set();
  openDialog('Compléter l’historique',`<form id="past-culture-form" class="form-grid placement-form history-placement-form">${errorNode}<label class="field span2 crop-choice-label">Légume ou variété<select name="cropId" required>${cropOptions('','Choisis une fiche de culture')}</select></label><label class="field span2">Mise en place réellement effectuée<input name="actualStart" type="date" max="${today()}" required><small>${isPastView()?'Pour '+monthLabel(month).toLowerCase()+', choisis la date exacte de l’action.':'Aujourd’hui ou une date antérieure.'}</small></label><div id="history-summary" class="span2"><p class="choice-prompt">Choisis une culture pour retrouver sa disposition et les repères de sa fiche.</p></div><details class="advanced-settings span2" id="history-advanced"><summary>Ajuster les informations</summary><div class="form-grid"><label class="field">Quantité réellement mise en place<input name="quantity" type="number" min="1" max="10000" required><small>Le repère de la fiche est proposé ; confirme la quantité cultivée.</small></label><label class="field">Parcours<select name="method" required><option value="">À préciser</option><option value="nursery">Semis en pépinière puis plantation</option><option value="direct">Semis directement en place</option><option value="purchased">Plant acheté</option><option value="vegetative">Bulbe ou division</option></select></label><label class="field">Fin réellement effectuée, si terminée<input name="actualEnd" type="date" max="${today()}"><small>Laisse vide si la culture est encore en place.</small></label><label class="field">Lot connu, facultatif<select name="lotId"><option value="">Pas de lot connu</option>${state.lots.map(l=>`<option value="${e(l.id)}">${e(l.name||cropName(l.cropId))}</option>`).join('')}</select></label><label class="field span2">Bac<select name="boardId">${boardOptions(targetBoard)}</select></label><div class="field span2"><label>Carrés réellement occupés</label><div id="history-cells" class="footprint-grid"></div></div><label class="field span2">Notes<textarea name="notes"></textarea></label></div></details><p class="form-subtitle span2">Seules les dates et les quantités que tu confirmes seront enregistrées. Une date de semis inconnue reste inconnue.</p>${formFooter('Enregistrer dans l’historique')}</form>`,'Retrouve les repères de la fiche, puis confirme ce qui a réellement été cultivé.');
  const f=$('#past-culture-form');
  function paintCells(){
    $('#history-cells').innerHTML=CELL_DISPLAY_ORDER.map(i=>`<button type="button" class="footprint-cell ${chosenCells.includes(i)?'chosen':''}" data-history-cell="${i}" aria-label="${cellName(i)}" aria-pressed="${chosenCells.includes(i)}">${chosenCells.includes(i)?icon('check'):''}</button>`).join('');
    $$('[data-history-cell]',$('#history-cells')).forEach(el=>el.onclick=()=>{const cell=Number(el.dataset.historyCell);chosenCells=chosenCells.includes(cell)?chosenCells.filter(i=>i!==cell):[...chosenCells,cell];edited.add('cells');refresh();});
  }
  function paintSummary(){
    const crop=resolvedCrop(f.elements.cropId.value);if(!crop.id){$('#history-summary').innerHTML='<p class="choice-prompt">Choisis une culture pour retrouver sa disposition et les repères de sa fiche.</p>';return}
    const quantity=Number(f.elements.quantity.value),method=({nursery:'Semis puis plantation',direct:'Semis en place',purchased:'Plant acheté',vegetative:'Bulbe ou division'})[f.elements.method.value]||'Parcours à préciser';
    $('#history-summary').innerHTML=`<div class="placement-preview" style="${familyStyle(crop.family)}"><div class="placement-preview-head"><span>${e(crop.family||'Culture')}</span><strong>${e(crop.name)}</strong></div><div class="placement-preview-body">${diagramMarkup(crop.id)}<div class="placement-facts"><div><small>Quantité à confirmer</small><strong>${quantity?quantity+' plant'+(quantity>1?'s':''):'À préciser'}</strong></div><div><small>Parcours</small><strong>${method}</strong></div><div><small>Emprise</small><strong>${chosenCells.length} carré${chosenCells.length>1?'s':''}</strong></div><div><small>Fin de culture</small><strong>${f.elements.actualEnd.value?dateLabel(f.elements.actualEnd.value):'Encore en place'}</strong></div></div></div></div>`;
  }
  function refresh(fromCrop=false){
    const cropId=f.elements.cropId.value;targetBoard=f.elements.boardId.value;
    if(cropId){
      if(fromCrop){edited=new Set();f.elements.method.value='';const lot=state.lots.find(l=>l.id===f.elements.lotId.value);if(lot&&lot.cropId!==cropId)f.elements.lotId.value='';const proposal=suggestPlacementCells(state,cropId,{boardId:targetBoard,anchorCell:anchor,plannedStart:f.elements.actualStart.value||null,startPrecision:'day'});chosenCells=proposal.cells?.length?proposal.cells:[anchor];}
      const defaults=suggestCycleDefaults(state,cropId,{boardId:targetBoard,cells:chosenCells});
      if(!edited.has('quantity'))f.elements.quantity.value=defaults.quantity??'';
      if(!edited.has('method'))f.elements.method.value=defaults.method||'';
      if(!f.elements.quantity.value||!f.elements.method.value)$('#history-advanced').open=true;
    }
    f.elements.actualEnd.min=f.elements.actualStart.value;paintSummary();paintCells();
  }
  f.elements.cropId.onchange=()=>refresh(true);
  f.elements.boardId.onchange=()=>{targetBoard=f.elements.boardId.value;refresh();};
  for(const key of ['quantity','method'])f.elements[key].onchange=()=>{edited.add(key);paintSummary();};
  f.elements.actualStart.onchange=()=>{f.elements.actualEnd.min=f.elements.actualStart.value;paintSummary();};f.elements.actualEnd.onchange=paintSummary;
  f.onsubmit=ev=>formSubmit(ev,async fd=>{
    const data={cropId:fd.get('cropId'),boardId:fd.get('boardId'),cells:[...chosenCells].sort((a,b)=>a-b),quantity:Number(fd.get('quantity')),method:fd.get('method'),actualStart:fd.get('actualStart'),actualEnd:fd.get('actualEnd')||null,lotId:fd.get('lotId')||null,notes:fd.get('notes').trim()};
    if(!data.cropId)throw new Error('Choisis une culture.');if(!data.cells.length){$('#history-advanced').open=true;throw new Error('Choisis les carrés réellement occupés.');}if(!data.quantity||!data.method){$('#history-advanced').open=true;throw new Error('Confirme la quantité et le parcours dans les informations.');}if(!data.actualStart||data.actualStart>today()||data.actualEnd>today())throw new Error('Une action réalisée doit être datée d’aujourd’hui ou avant.');if(data.actualEnd&&data.actualEnd<data.actualStart)throw new Error('La fin réelle doit suivre la mise en place réelle.');
    await action('recordPastCulture',data);boardId=data.boardId;month=data.actualStart.slice(0,7);selectedCell=data.cells[0];closeDialog();navigate('plan');render();notify('La culture passée a été ajoutée à l’historique réel.');
  });paintCells();
}
function lotDialog(id=null){const l=id?state.lots.find(x=>x.id===id):{};if(!l)return;const pastDraft=!!(l.plannedSow&&!l.actualSow&&periodBounds(l.plannedSow,l.plannedSowPrecision).end<today());let preservePast=pastDraft;const locked=()=>!!l.actualSow||preservePast;openDialog(id?'Modifier la série':'Nouvelle série de semis',`<form id="lot-form" class="form-grid">${errorNode}${pastDraft?'<div class="warning span2"><div><strong>Prévision de semis passée.</strong><p>Conserve tes notes ou choisis une nouvelle période pour reprogrammer le semis.</p><button type="button" class="button small" id="reschedule-lot">Reprogrammer ce semis</button></div></div>':''}<label class="field span2">Culture<select name="cropId" required ${locked()?'disabled':''}>${cropOptions(l.cropId)}</select></label><label class="field span2">Nom de la série<input name="name" value="${e(l.name||'')}" maxlength="150" placeholder="Ex. première série de printemps"></label>${periodFields('sow','Période de semis prévue',l.plannedSow,l.plannedSowPrecision,{disabled:locked()})}<label class="field span2">Quantité à semer (prévue)<input name="quantityPlanned" type="number" min="0" max="100000" value="${e(l.quantityPlanned??'')}" ${pastDraft?'disabled':''}></label><label class="field span2">Notes<textarea name="notes">${e(l.notes||'')}</textarea></label>${l.actualSow?`<div class="info-note span2">Semis réalisé le ${dateLabel(l.actualSow)}. Sa culture et sa prévision d’origine sont conservées ; les étapes réelles restent datées au jour près.</div>`:''}${formFooter()}</form>`,'Une série peut fournir des plants à plusieurs carrés. Les dates réellement effectuées se notent ensuite dans le journal.');const f=$('#lot-form');if(!locked())bindPeriodFields(f,'sow');$('#reschedule-lot')?.addEventListener('click',ev=>{preservePast=false;for(const key of ['cropId','quantityPlanned','sowMonth','sowPrecision'])f.elements[key].disabled=false;f.elements.sowMonth.required=true;f.elements.sowMonth.value=today().slice(0,7);f.elements.sowPrecision.value='month';bindPeriodFields(f,'sow');ev.currentTarget.disabled=true;ev.currentTarget.textContent='Choisis la nouvelle période';});f.onsubmit=ev=>formSubmit(ev,async fd=>{const sow=readPeriod(fd,'sow',pastDraft&&!preservePast?null:l.plannedSow,pastDraft&&!preservePast?null:l.plannedSowPrecision);await action('saveLot',{...(id?{id}:{}),cropId:locked()?l.cropId:fd.get('cropId'),name:fd.get('name').trim(),plannedSow:locked()?l.plannedSow:sow.date,plannedSowPrecision:locked()?l.plannedSowPrecision:sow.precision,quantityPlanned:preservePast?l.quantityPlanned:numberVal(fd,'quantityPlanned'),notes:fd.get('notes').trim()});closeDialog();render();notify('La série est enregistrée.');});}

function latestSowingDate(cycleId,lotId){return state.cycles.filter(c=>!c.cancelled&&c.actualStart&&(c.id===cycleId||lotId&&c.lotId===lotId)).map(c=>c.actualStart).concat(today()).sort()[0];}
function eventDialog(preset={}){
  if(preset.date&&preset.date>today()){notify('Cette date est dans le futur. Consulte la prévision ; une action réelle doit être datée d’aujourd’hui ou avant.',true);return}
  const routeCultureAction=(type,cycleId)=>{
    if(!['sowing','soilPreparation','planting','harvest','end','rootLift','forcingStart','forcingHarvest','emergence','establishment'].includes(type)||!state.cycles.some(c=>c.id===cycleId))return false;
    cultureEventDialog(cycleId,type==='end'?'harvest':type);return true;
  };
  if(routeCultureAction(preset.type,preset.cycleId))return;
  const c=state.cycles.find(x=>x.id===preset.cycleId),l=state.lots.find(x=>x.id===(preset.lotId||c?.lotId));
  const defaultDate=preset.requireExactDate?'':preset.date||(view==='plan'&&isPastView()?'':today());
  const eventChoices=Object.entries(EVENTS).filter(([type])=>!['end','rectification'].includes(type)),initialType=eventChoices.some(([type])=>type===preset.type)?preset.type:'observation';
  openDialog('Enregistrer une action réellement effectuée',`<form id="event-form" class="form-grid">${errorNode}<label class="field">Action<select name="type">${eventChoices.map(([val,label])=>`<option value="${val}" ${initialType===val?'selected':''}>${label}</option>`).join('')}</select></label><label class="field">Date réelle<input name="date" type="date" value="${e(defaultDate)}" max="${today()}" required><small>Choisis la date de l’action effectuée. Aucune date future n’est admise.</small></label><label class="field span2">Culture concernée<select name="cycleId"><option value="">Aucune culture précise</option>${state.cycles.filter(x=>!x.cancelled).map(x=>`<option value="${e(x.id)}" ${preset.cycleId===x.id?'selected':''}>${e(cycleName(x.id))}${x.actualStart?' · en place depuis '+dateLabel(x.actualStart):' · prévue '+dateLabel(x.plannedStart,x.startPrecision)}</option>`).join('')}</select></label><label class="field span2">Série de semis<select name="lotId"><option value="">Aucune série / créer au premier semis</option>${state.lots.map(x=>`<option value="${e(x.id)}" ${l?.id===x.id?'selected':''}>${e(x.name||cropName(x.cropId))}</option>`).join('')}</select></label><label class="field span2">Bac<select name="boardId"><option value="">Sans bac précise</option>${boardOptions(preset.boardId||c?.boardId||'')}</select></label><label class="field">Quantité<input name="quantity" type="number" min="0" step="any" value="${e(preset.quantity??(preset.type==='planting'?c?.quantity??'':''))}"><small id="quantity-help">Facultative pour une observation ; nécessaire pour compter les plants.</small></label><label class="field">Unité<select name="unit"><option value="plants">Plants / graines</option><option value="kg">kg</option><option value="g">g</option><option value="pièces">Pièces</option><option value="">Sans unité</option></select></label><label class="field span2">Observation<textarea name="note" placeholder="Ce qui a réellement été fait ou observé…"></textarea></label><div class="info-note span2" id="event-help"></div>${formFooter('Enregistrer l’action réelle')}</form>`,'Ce bouton ajoute un fait au journal. Il ne sert pas à modifier une prévision.');
  const f=$('#event-form');
  const update=()=>{
    const t=f.elements.type.value,current=state.cycles.find(x=>x.id===f.elements.cycleId.value),lot=state.lots.find(x=>x.id===(f.elements.lotId.value||current?.lotId));
    if(routeCultureAction(t,current?.id))return;
    $('#event-help').textContent=t==='end'?'Confirmer la fin libère réellement les carrés. Une récolte partielle ne doit pas être notée comme une fin.':t==='planting'?'Déclare uniquement une plantation effectivement réalisée à la date choisie. La prévision ne suffit pas.':t==='sowing'?'Déclare uniquement un semis effectué. Une série sera créée si la culture n’en possède pas encore.':'Cette action sera enregistrée dans l’historique réel, à la date choisie.';
    const integer=['sowing','germination','loss','repot','planting'].includes(t);f.elements.quantity.required=integer;f.elements.quantity.step=integer?'1':'any';f.elements.quantity.min=integer?'1':'0';
    let min='';if(current?.actualStart&&['harvest','end','disease','care','observation','loss'].includes(t))min=current.actualStart;if(lot?.actualSow&&['germination','repot','planting','loss'].includes(t)&&(!min||lot.actualSow>min))min=lot.actualSow;f.elements.date.min=min;f.elements.date.max=t==='sowing'?latestSowingDate(current?.id,lot?.id):today();
    const submit=$('[type=submit]',f);submit.textContent=t==='planting'?'Déclarer la plantation réalisée':t==='sowing'?'Déclarer le semis réalisé':t==='end'?'Confirmer la fin réelle':'Enregistrer l’action réelle';
  };
  f.elements.type.onchange=update;f.elements.lotId.onchange=update;f.elements.cycleId.onchange=()=>{const x=state.cycles.find(x=>x.id===f.elements.cycleId.value);if(x){f.elements.boardId.value=x.boardId;f.elements.lotId.value=x.lotId||'';}update()};update();
  f.onsubmit=ev=>formSubmit(ev,async fd=>{const data={type:fd.get('type'),date:fd.get('date'),cycleId:fd.get('cycleId')||null,lotId:fd.get('lotId')||null,boardId:fd.get('boardId')||null,quantity:numberVal(fd,'quantity'),unit:fd.get('unit'),note:fd.get('note').trim(),photoIds:[]};const linked=state.cycles.find(x=>x.id===data.cycleId);if(routeCultureAction(data.type,linked?.id))return;if(['rectification','end'].includes(data.type))throw new Error('Utilise la page de la culture pour rectifier un événement ou noter une récolte totale.');if(data.date>today())throw new Error('Une action réelle ne peut pas être datée dans le futur.');if(data.type==='sowing'&&data.date>latestSowingDate(data.cycleId,data.lotId||linked?.lotId))throw new Error('Le semis doit précéder la plantation réalisée.');if(['soilPreparation','planting','harvest'].includes(data.type)&&!linked)throw new Error('Choisis la culture concernée.');if(['germination','repot'].includes(data.type)&&!data.lotId&&!linked?.lotId)throw new Error('Choisis un lot de semis pour cette étape.');if(data.type==='loss'&&!linked?.actualStart&&!data.lotId&&!linked?.lotId)throw new Error('Choisis un lot ou une culture déjà en place.');if(data.type==='sowing'&&!linked&&!data.lotId)throw new Error('Choisis un lot ou une culture pour le semis.');if(!data.lotId&&linked?.lotId)data.lotId=linked.lotId;await action('recordEvent',data);closeDialog();render();notify('L’action réellement effectuée est inscrite dans le journal.');});
}
function taskAction(t){if(t.status==='done')return icon('check');if(t.date&&t.date>today())return button('Voir la prévision','task-plan','small',`data-id="${e(t.id)}"`);if(t.status==='missing')return button('Compléter la prévision','task-plan','small',`data-id="${e(t.id)}"`);return button('Déclarer réalisé','task-event','small',`data-id="${e(t.id)}"`)}
function taskPlan(id){const t=summary.tasks.find(x=>x.id===id);if(!t)return;if(t.cycleId)cycleDialog(t.cycleId);else if(t.lotId)lotDialog(t.lotId)}
function taskDialog(id){const task=summary.tasks.find(t=>t.id===id);if(!task)return;if(task.status==='missing'||(task.date&&task.date>today())){taskPlan(id);return}const eventType=({sow:'sowing',sowing:'sowing',plant:'planting',planting:'planting',end:'end',harvest:'harvest',repot:'repot'})[task.type]||'observation';eventDialog({cycleId:task.cycleId,lotId:task.lotId,type:eventType,date:null,boardId:state.cycles.find(c=>c.id===task.cycleId)?.boardId})}

function importDialog(){openDialog('Ajouter une fiche depuis le site',`<form id="import-form" class="form-grid">${errorNode}<label class="field span2">Adresse de la fiche La Semence Bio<input name="url" type="url" required placeholder="https://www.lasemencebio.com/…"></label><div class="info-note span2">Les informations disponibles seront proposées dans une fiche modifiable. Les périodes et les durées non trouvées resteront à compléter.</div>${formFooter('Lire la fiche')}</form>`,'Une vérification avant d’ajouter la fiche à ton catalogue.');$('#import-form').onsubmit=ev=>formSubmit(ev,async fd=>{const data=await api('/api/import-url',{method:'POST',body:JSON.stringify({url:fd.get('url')})});cropForm(null,{...(data.draft||{}),reviewNeeded:[...(data.draft?.reviewNeeded||[]),...(data.notes||[])]})})}
function photoDialog(preset={}){const ev=state.events.find(x=>x.id===preset.eventId);openDialog('Garder une image du potager',`<form id="photo-form" class="form-grid">${errorNode}<div class="upload-zone span2">${icon('photo')}<p>Une récolte, un détail, un carré qui grandit.</p><small>JPEG, PNG ou WebP · plusieurs photos possibles</small><input id="photo-files" type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required></div><label class="field">Date de la photo<input name="date" type="date" value="${e(ev?.date||today())}" required max="${today()}"></label><label class="field">Bac<select name="boardId"><option value="">Sans bac précise</option>${boardOptions(preset.boardId||ev?.boardId||'')}</select></label><label class="field span2">Culture<select name="cycleId"><option value="">Sans culture précise</option>${state.cycles.filter(c=>!c.cancelled).map(c=>`<option value="${e(c.id)}" ${(preset.cycleId||ev?.cycleId)===c.id?'selected':''}>${e(cycleName(c.id))}</option>`).join('')}</select></label><label class="field span2">Légende<input name="caption" value="${e(preset.caption||'')}" maxlength="500" placeholder="Ex. première récolte ou état du carré cette semaine"></label>${formFooter('Conserver les photos')}</form>`,'Les photos sont conservées sur cet ordinateur et incluses dans la sauvegarde complète.');$('#photo-form').elements.cycleId.onchange=()=>{const cycle=state.cycles.find(c=>c.id===$('#photo-form').elements.cycleId.value);if(cycle)$('#photo-form').elements.boardId.value=cycle.boardId;};$('#photo-form').onsubmit=evnt=>formSubmit(evnt,async fd=>{const files=$('#photo-files').files;if(!files.length)throw new Error('Choisis au moins une photo.');for(const file of files){if(file.size>12*1024*1024)throw new Error(`${file.name} dépasse 12 Mo. Choisis une image plus légère.`);if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Utilise des photos JPEG, PNG ou WebP.');const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Impossible de lire cette photo.'));reader.readAsDataURL(file)});const response=await api('/api/photos',{method:'POST',body:JSON.stringify({revision:state.revision,originalName:file.name,mime:file.type,data,date:fd.get('date'),boardId:fd.get('boardId')||null,cycleId:fd.get('cycleId')||null,eventId:preset.eventId||null,caption:fd.get('caption').trim()})});setPayload(response);}closeDialog();render();notify(`${files.length} photo${files.length>1?'s':''} conservée${files.length>1?'s':''}.`);})}
function photoDetail(id){const p=state.photos.find(p=>p.id===id);if(!p)return;openDialog(e(p.caption||'Photo du potager'),`<img class="photo-full" src="/api/photos/${encodeURIComponent(id)}" alt="${e(p.caption||'Photo du potager')}"><div class="source-note">${e(boardBy(p.boardId)?.name||'')}${p.cycleId?' · '+e(cycleName(p.cycleId)):''}<br>${e(p.originalName||'')}</div>`,dateLabel(p.date))}
async function submitBoards(ev){ev.preventDefault();const btn=$('[type=submit]',ev.target);btn.disabled=true;try{const chosen=new Set(new FormData(ev.target).getAll('boards'));const changed=state.boards.filter(b=>Boolean(b.active)!==chosen.has(b.id)).map(b=>({id:b.id,active:chosen.has(b.id)}));for(const b of changed)await action('saveBoard',b);render();notify('Les bacs actifs sont enregistrées.')}catch(err){notify(err.message,true);btn.disabled=false}}
async function submitSettings(ev){ev.preventDefault();const btn=$('[type=submit]',ev.target);btn.disabled=true;try{const fd=new FormData(ev.target);await action('updateSettings',{location:fd.get('location').trim(),rotationScope:fd.get('rotationScope'),rotationAnchor:fd.get('rotationAnchor')});render();notify('Tes repères sont enregistrés.')}catch(err){notify(err.message,true);btn.disabled=false}}
async function restoreFile(ev){const file=ev.target.files[0];if(!file)return;try{const backup=JSON.parse(await file.text());openDialog('Restaurer cette sauvegarde',`<p>Tu as choisi <strong>${e(file.name)}</strong>.</p><p class="danger-note">Cette action remplacera le carnet actuel par le contenu de la sauvegarde. Télécharge une copie du carnet actuel si tu souhaites le conserver.</p><div class="form-error" role="alert"></div><div class="form-footer"><a class="button" href="/api/backup" download>Copier le carnet actuel</a>${button('Annuler','close')}<button class="button primary" id="confirm-restore">Restaurer</button></div>`);$('#confirm-restore').onclick=async function(){this.disabled=true;try{const data=await api('/api/restore',{method:'POST',body:JSON.stringify({backup,revision:state.revision})});setPayload(data);selectedCell=null;closeDialog();render();notify('La sauvegarde a été restaurée.')}catch(err){formError(err.message);this.disabled=false}}}catch(err){notify('Ce fichier n’est pas une sauvegarde JSON lisible.',true)}ev.target.value=''}

// One culture workspace, reached from the garden, a variety or a task.
let cultureDraft=null,cultureOrigin='plan',varietyPickerContext=null;
const CULTURE_STEPS=[['sowing','Semis','seed'],['soilPreparation','Préparation de la terre','soil'],['planting','Plantation','plant'],['emergence','Levée observée','sprout'],['establishment','Établissement','check'],['rootLift','Arrachage des racines','harvest'],['forcingStart','Démarrage du forçage','plant'],['forcingHarvest','Récolte des chicons','harvest'],['harvest','Récoltes','harvest']];
function cultureEvents(c){return effectiveEvents(state).filter(ev=>ev.cycleId===c.id||c.lotId&&ev.lotId===c.lotId&&['sowing','germination','repot'].includes(ev.type)).sort((a,b)=>a.date.localeCompare(b.date));}
function cultureLocked(c){return !!(c.actualStart||c.actualSoilPreparation||cultureEvents(c).some(ev=>ev.type==='soilPreparation'));}
function cultureChangeLockReason(c){
  if(c.cancelled||c.actualEnd)return 'Cette culture est terminée ou annulée.';
  if(c.actualStart)return 'La culture est déjà en terre. Son réalisé est conservé.';
  if(c.actualSoilPreparation)return 'La préparation de la terre verrouille cette culture.';
  if(state.lots.find(l=>l.id===c.lotId)?.actualSow)return 'Les semis sont déjà réalisés pour cette variété.';
  if(c.id&&cultureEvents(c).length)return 'Cette culture possède des actions réalisées, conservées dans son historique.';
  if(c.id&&state.photos?.some(p=>p.cycleId===c.id))return 'Cette culture possède des photos dans son historique.';
  return '';
}
async function returnToGarden(c){
  if(c?.boardId)boardId=c.boardId;
  const start=c?.actualStart||c?.plannedStart;if(start)month=start.slice(0,7);
  closeDialog();cultureDraft=null;location.hash='plan';await render();
}
function handleCultureEscape(ev){
  if(ev.key!=='Escape')return;
  if($('#dialog').open){ev.preventDefault();closeDialog();return;}
  if(view==='culture'){ev.preventDefault();cultureDraft=null;navigate(cultureOrigin||'plan');}
}
function chooseCultureVariety(id){
  const context=varietyPickerContext?{...varietyPickerContext}:null;
  if(context?.replace&&cultureDraft){
    const c=cultureDraft,reason=cultureChangeLockReason(c);if(reason){notify(reason,true);return;}
    const crop=resolvedCrop(id),cells=c.cells.length?suggestPlacementCells(state,id,{...c,cropId:id,method:undefined,anchorCell:c.cells[0],excludeCycleId:c.id}).cells||c.cells:[];
    const defaults=suggestCycleDefaults(state,id,{boardId:c.boardId,cells,plannedStart:c.plannedStart,startPrecision:c.startPrecision});
    cultureDraft={...c,cropId:id,cells,method:defaults.method,quantity:defaults.quantity,plannedEnd:defaults.plannedEnd,endPrecision:defaults.endPrecision,trellis:!!(crop.needsTrellis||crop.trellisRequired),lotId:null,cropSnapshot:null,nurseryDaysOverride:null,heightProfileId:null,pickerOpen:true,dirty:true};
    closeDialog();if(!c.id)location.hash='culture/new/'+encodeURIComponent(id);render();return;
  }
  const activeBoard=state.boards.find(b=>b.id===(context?.boardId||boardId)&&b.active)||state.boards.find(b=>b.active);
  if(!activeBoard){notify('Active un bac dans les réglages avant de planifier.',true);return;}
  openCulture({cropId:id,boardId:activeBoard.id,cells:context?.cells||[],plannedStart:context?.plannedStart});
}
function deleteCultureDialog(){
  const c=cultureDraft;if(!c?.id)return;
  const reason=cultureChangeLockReason(c);if(reason){notify(reason,true);return;}
  openDialog('Supprimer cette culture ?',`<p><strong>${e(cycleCrop(c).name)}</strong> · ${e(boardBy(c.boardId)?.name)} · ${c.cells.map(cellName).join(', ')}</p><p>Cette prévision sera retirée et ses carrés seront libérés.</p><form id="delete-culture-form">${errorNode}${formFooter('Supprimer la culture')}</form>`);
  $('#delete-culture-form').onsubmit=ev=>formSubmit(ev,async()=>{await action('deleteCycle',{},c.id);await returnToGarden(c);notify('Culture supprimée.');});
}
function editableCultureDraft(existing){
  const draft={...structuredClone(existing),pickerOpen:false,dirty:false},crop=cycleCrop(existing);
  if(!cultureChangeLockReason(existing)&&draft.method==='nursery'&&(crop.planningDefaults?.method==='vegetative'||crop.sowingModes?.includes('vegetative'))&&!(crop.sowingModes||[]).some(mode=>['nursery','direct'].includes(mode))){
    draft.method='vegetative';draft.methodAdjusted=true;draft.dirty=true;draft.lotId=null;draft.nurseryDaysOverride=null;
  }
  return draft;
}
async function confirmCultureStep(id,type){
  const existing=state.cycles.find(c=>c.id===id);
  if(existing&&editableCultureDraft(existing).methodAdjusted&&(view!=='culture'||cultureDraft?.id!==id)){openCulture(id);await render();}
  if(view==='culture'&&cultureDraft?.id===id&&cultureDraft.dirty){
    const saved=await saveCultureWorkspace({stay:true});if(!saved)return;
    if(type==='sowing'&&!['direct','nursery'].includes(saved.method))type='planting';
  }
  cultureEventDialog(id,type);
}

function openCulture(input){
  const options=typeof input==='string'?{id:input}:input||{},existing=state.cycles.find(c=>c.id===options.id);
  if(options.id&&!existing)return;
  if(view!=='culture')cultureOrigin=view;
  closeDialog();
  if(existing)cultureDraft=editableCultureDraft(existing);
  else{
    const crop=resolvedCrop(options.cropId);if(!crop.id)return;if(crop.planningRole==='reference'){cropDetail(crop.id);return;}if(crop.planningBlocked){cropDetail(crop.id);notify('Cette fiche est à compléter avant de planifier.',true);return;}
    const target=options.boardId||boardId||state.boards.find(b=>b.active)?.id;
    const suggestedDate=options.plannedStart||(month>=today().slice(0,7)?month:today().slice(0,7))+'-15',plannedStart=suggestedDate<today()?today():suggestedDate;
    const cells=options.cells?.length?suggestPlacementCells(state,crop.id,{boardId:target,anchorCell:options.cells[0],plannedStart,startPrecision:'day'}).cells||options.cells:[];
    const defaults=suggestCycleDefaults(state,crop.id,{boardId:target,cells,plannedStart,startPrecision:'day'});
    cultureDraft={cropId:crop.id,boardId:target,cells,plannedStart,startPrecision:'day',method:defaults.method,quantity:defaults.quantity,trellis:!!(crop.needsTrellis||crop.trellisRequired),pickerOpen:!cells.length,dirty:true};
  }
  const route='culture/'+(cultureDraft.id||'new/'+encodeURIComponent(cultureDraft.cropId));
  if(location.hash==='#'+route)render();else location.hash=route;
}
function ensureCultureDraft(){
  const parts=location.hash.replace(/^#/,'').split('/'),id=parts[1];
  if(id&&id!=='new'&&cultureDraft?.id!==id){const c=state.cycles.find(c=>c.id===id);cultureDraft=c?editableCultureDraft(c):null;}
  if(id==='new'&&(!cultureDraft||cultureDraft.id||cultureDraft.cropId!==decodeURIComponent(parts[2]||''))){const cropId=decodeURIComponent(parts[2]||'');if(cropBy(cropId)&&resolvedCrop(cropId).planningRole!=='reference'){const suggestedDate=(month>=today().slice(0,7)?month:today().slice(0,7))+'-15',start=suggestedDate<today()?today():suggestedDate,d=suggestCycleDefaults(state,cropId,{plannedStart:start,startPrecision:'day'});cultureDraft={cropId,boardId,cells:[],plannedStart:start,startPrecision:'day',method:d.method,quantity:d.quantity,pickerOpen:true,dirty:true};}}
  return cultureDraft;
}
function cultureDefaults(c){return suggestCycleDefaults(state,c.cropId,{...c,plannedStart:c.actualStart||c.plannedStart,startPrecision:c.actualStart?'day':c.startPrecision,cropSnapshot:c.cropSnapshot||undefined});}
function culturePlacementFlags(crop){const labels={first:'À placer en premier',center:'Centre possible',corner:'Dans un coin',shade:'Supporte l’ombre des voisins'};return [...new Set([...getPlanningTags(crop).map(tag=>labels[tag]),...placementFlags(crop)])];}
function cultureHeightProfilePicker(c,crop){
  const locked=cultureLocked(c)||c.actualEnd||c.cancelled;
  const profiles=getHeightProfiles(!locked&&c.cropId?resolvedCrop(c.cropId):crop);
  if(!profiles.length){const fixed=c.heightProfileSnapshot?.label||crop.heightProfileLabel;return locked&&fixed?`<p class="culture-help">Port : ${e(fixed)}</p>`:'';}
  return `<label class="field culture-height-choice">Port de la plante<select id="culture-height-profile" ${locked?'disabled':''}><option value="">Choisir le port pour vérifier les ombres</option>${profiles.map(profile=>`<option value="${e(profile.id)}" ${c.heightProfileId===profile.id?'selected':''}>${e(heightProfileLabel(profile))}</option>`).join('')}</select></label>`;
}
function renderCulturePage(){
  const c=ensureCultureDraft();if(!c)return emptyState('Culture introuvable','Reviens au potager pour choisir une culture.',button('Mon potager','culture-back'));
  const crop=cycleCrop(c),defaults=cultureDefaults(c),events=c.id?cultureEvents(c):[],locked=c.id&&cultureLocked(c),guide=crop.cultureGuide||{};
  const sow=events.find(ev=>ev.type==='sowing'),soil=events.find(ev=>ev.type==='soilPreparation'),plant=events.find(ev=>ev.type==='planting'),harvests=events.filter(ev=>ev.type==='harvest');
  const methodLocked=!!(c.actualStart||c.actualEnd||c.cancelled||sow||state.lots.find(l=>l.id===c.lotId)?.actualSow);
  const methods=[['nursery','Semis'],['direct','Semis en place'],['vegetative','Bulbe ou division'],['purchased','Plant']].filter(([value])=>value===c.method||value==='purchased'&&getPlanningProfile(state,c.cropId,{...c,method:value}).ready||(crop.sowingModes||[]).includes(value)||crop.planningDefaults?.method===value);
  const changeLockReason=cultureChangeLockReason(c);
  const location=c.cells.length?`${boardBy(c.boardId)?.name||'Bac'} · ${c.cells.map(cellName).join(', ')}`:'Emplacement à choisir';
  const tasks={sowing:guide.sowing||crop.plantingRequirements,soilPreparation:guide.soilPreparation||crop.soil,planting:guide.planting||crop.plantingRequirements,harvest:guide.harvest,rootLift:'Arracher les racines mûres. Cette action libère le carré ; les chicons seront produits hors du bac.',forcingStart:'Installer les racines dans leur contenant, à l’obscurité. La date de démarrage détermine la récolte des chicons.',forcingHarvest:'Récolter les chicons du lot hors bac. Une récolte totale termine ce lot.',emergence:'Observer les premières feuilles et noter la levée réelle.',establishment:'Vérifier la vigueur des pieds avant d’autoriser les premiers prélèvements.'};
  const row=(type,label,symbol,date,planned,done,actionType=type,editable=false,periodEnd=null,settings={})=>{
    const missingActual=c.actualStart&&!done&&['sowing','soilPreparation'].includes(type);
    const ended=settings.outside?c.forcing?.actualEnd:c.actualEnd;
    const status=done?'✓ Réalisé':settings.status|| (missingActual?'Historique à compléter':ended?'Non réalisé':c.cancelled?'Annulé':'Planifié');
    const text=date?dateLabel(date):missingActual?'Date réelle non renseignée':ended?'—':planned?dateLabel(planned)+(periodEnd&&periodEnd!==planned?' → '+dateLabel(periodEnd):''):type==='soilPreparation'&&defaults.soilPreparationNote?defaults.soilPreparationNote:settings.emptyText||'Délai à préciser dans la fiche';
    return `<div class="culture-date-row ${done?'is-done':''}"><div class="culture-date-copy"><h3>${icon(symbol)}${label}</h3></div><div class="culture-date-task">${e(tasks[type]||'')}</div><div class="culture-date-control">${editable?`<input id="culture-plant-date" aria-label="Date prévue de ${c.method==='direct'?'semis en place':'plantation'}" type="date" min="${today()}" value="${e(planningDate(c.plannedStart,c.startPrecision)||'')}">`:`<strong>${e(text)}</strong>`}${done?icon('lock'):''}</div><div class="culture-date-status"><span class="badge ${done?'done-badge':''}">${status}</span></div><div class="culture-date-action">${c.id&&!c.cancelled&&!done&&(settings.canRecord??(!ended&&(type!=='harvest'||c.actualStart||c.actualSoilPreparation)))?button('Confirmer','culture-event','small',`data-id="${e(c.id)}" data-type="${actionType}" aria-label="Confirmer : ${e(label)}"`):''}</div></div>`;
  };
  const direct=c.method==='direct',hasSowing=['direct','nursery'].includes(c.method),targets=defaults.targetDurations||{};
  const delays=[hasSowing&&!direct&&targets.nurseryDays?`Semis → plantation : ${targets.nurseryDays.label}`:'',targets.harvestDays?`${direct?'Semis':'Plantation'} → ${crop.cultivationProtocol==='endive-forcing'?'arrachage des racines':'première récolte'} : ${targets.harvestDays.label}`:''].filter(Boolean);
  return `<article class="culture-page"><div class="culture-toolbar">${button(icon('left')+' Retour','culture-back','ghost small')}<span class="culture-location">${e(location)}${locked?' · '+icon('lock')+' Emplacement verrouillé':''}</span>${c.cells.length?button('Historique du carré','square-sequence','small',`data-board="${e(c.boardId)}" data-cell="${c.cells[0]}"`):''}</div>
  <header class="culture-hero" style="${familyStyle(crop.family)}"><div class="culture-hero-title"><small>${e((crop.botanicalFamilies?.length?crop.botanicalFamilies:[crop.family]).filter(Boolean).join(' / '))} · ${e(TYPES[crop.type]||'Culture')} · ${c.cancelled?'Annulée':crop.cultivationProtocol==='endive-forcing'&&c.actualEnd?(c.forcing?.actualEnd?'Terminée':c.forcing?.actualStart?'Forçage en cours':'Racines hors bac'):c.actualEnd?'Terminée':c.actualStart?'En place':soil?'Terre préparée':'Planifiée'}</small><h1>${e(crop.name)}</h1><div class="planning-tags">${culturePlacementFlags(crop).map(label=>`<span>${e(label)}</span>`).join('')}</div></div><div class="culture-hero-actions">${button(icon('book')+' Fiche de la variété','crop-detail','',`data-id="${e(c.cropId)}"`)}${button('Changer de variété','culture-replace','',changeLockReason?`disabled title="${e(changeLockReason)}"`:'')}</div></header>
  ${cultureHeightProfilePicker(c,crop)}<div class="culture-tracking-layout"><section class="culture-dates surface"><div class="culture-dates-heading"><h2>Le parcours de cette culture</h2><div class="culture-method-picker" role="radiogroup" aria-label="Parcours de culture">${methods.map(([value,label])=>`<label class="culture-method-choice ${c.method===value?'selected':''}"><input type="radio" name="cultureMethod" value="${value}" ${c.method===value?'checked':''} ${methodLocked?'disabled':''}><span>${label}</span></label>`).join('')}</div></div>
  ${c.methodAdjusted?'<p class="culture-help">Le parcours est ajusté à la fiche : plantation de bulbes ou division. Il sera enregistré avec ta prochaine validation.</p>':''}
  ${delays.length?`<p class="culture-delay-summary">Délais de la fiche · ${delays.map(e).join(' · ')}</p>`:''}
  ${hasSowing?row('sowing',direct?'Semis en place':'Semis','seed',sow?.date||direct&&c.actualStart,defaults.sowingDate,!!(sow||direct&&c.actualStart),'sowing',direct&&!c.actualStart&&!c.actualEnd&&!c.cancelled):''}
  ${row('soilPreparation',defaults.soilPreparationIsReminder?'Préparer le carré — rappel':'Préparation de la terre','soil',soil?.date||c.actualSoilPreparation,defaults.soilPreparationDate,!!(soil||c.actualSoilPreparation))}
  ${!direct?row('planting','Plantation','plant',c.actualStart||plant?.date,defaults.plantingDate,!!c.actualStart,'planting',!c.actualStart&&!c.actualEnd&&!c.cancelled):''}
  ${crop.cultivationProtocol==='endive-forcing'?renderEndiveSteps(c,defaults,events,row):`${crop.cultivationProtocol==='wild-garlic'?renderWildGarlicSteps(c,defaults,events,row):''}${row('harvest',c.actualEnd?'Récolte totale':crop.harvestPlan?.kind==='single'?'Maturité prévue':defaults.harvestWindow?'Récolte prévue':'Première récolte','harvest',c.actualEnd,defaults.harvestDate,!!c.actualEnd,'harvest',false,defaults.harvestEndDate,{status:defaults.harvestConditional?'Prévision conditionnelle':null,emptyText:defaults.harvestConditional?'Après établissement, au printemps':null,canRecord:!c.actualEnd&&defaults.harvestReady!==false&&!!(c.actualStart||c.actualSoilPreparation)})}${defaults.harvestConditional?'<p class="culture-help">Premier prélèvement au printemps prévu, seulement après confirmation de l’établissement des pieds.</p>':''}${!c.actualEnd&&crop.harvestPlan?`<p class="culture-harvest-window">${defaults.computedEndDate?'Fin prévue d’occupation : <strong>'+e(dateLabel(defaults.computedEndDate))+'</strong>.':crop.harvestPlan.kind==='perennial'?'Vivace : reste en place ; récoltes selon la saison.':''}${['estimate','personal'].includes(crop.harvestPlan.basis)?' Durée de récolte choisie pour le planning, ajustable dans la fiche.':''}</p>`:''}`}</section>
  <section class="culture-history surface"><h2>Actions réalisées</h2>${events.length?events.slice().reverse().map(ev=>renderCultureEvent(ev,c)).join(''):'<p class="muted">Aucune action réalisée pour cette culture.</p>'}</section></div>
  ${renderCulturePlacement(c,crop,locked)}
  ${!c.actualStart&&!c.actualEnd&&!c.cancelled?`<footer class="culture-page-footer">${c.id?button('Supprimer la culture','culture-delete','danger',changeLockReason?`disabled title="${e(changeLockReason)}"`:''):''}${button('Annuler','culture-discard')}${button('Enregistrer','culture-save','primary',c.cells.length?'':'disabled')}</footer>`:''}</article>`;
}

function renderEndiveSteps(c,defaults,events,row){
  const lifted=events.find(ev=>ev.type==='rootLift'),started=events.find(ev=>ev.type==='forcingStart'),finished=events.find(ev=>ev.type==='forcingHarvest'&&ev.harvestType==='total'),forcing=c.forcing||{};
  if(c.actualEnd&&!lifted)return row('harvest','Récolte totale nulle','harvest',c.actualEnd,null,true,'harvest');
  const lostAction=c.id&&!c.actualEnd&&(c.actualStart||c.actualSoilPreparation)?`<div class="culture-empty-harvest">${button('Déclarer une récolte totale nulle','culture-event','ghost small',`data-id="${e(c.id)}" data-type="harvest"`)}</div>`:'';
  const rootRow=row('rootLift','Arrachage des racines','harvest',lifted?.date,defaults.rootLiftDate,!!lifted,'rootLift',false,defaults.rootLiftRange?.end,{canRecord:!!c.actualStart&&!c.actualEnd,emptyText:'Selon la maturité des racines'});
  const conflict=defaults.forcingConflict?`<p class="warning forcing-conflict" role="alert">${e(defaults.forcingConflict)}</p>`:'';
  const planning=forcing.actualStart?`<p class="culture-help">Forçage démarré le ${e(dateLabel(forcing.actualStart))}${forcing.location?' · '+e(forcing.location):''}. Les dates réalisées restent conservées.</p>`:c.id?`<form id="forcing-plan-form" class="forcing-plan-form"><label>Date prévue de démarrage<input name="plannedStart" type="date" required min="${today()}" value="${e(forcing.plannedStart||'')}"></label><label>Contenant ou emplacement hors bac<input name="location" maxlength="500" required value="${e(forcing.location||'')}" placeholder="Caisse à la cave, seau dans le garage…"></label><button type="submit" class="button small">Enregistrer le forçage prévu</button><small>Le forçage commence à la date choisie, après l’arrachage. Les racines peuvent rester en attente.</small></form>`:'<p class="culture-help">Enregistre la culture pour prévoir son forçage hors du bac.</p>';
  return `${rootRow}${lostAction}<div class="forcing-stage"><div class="forcing-stage-heading"><h3>Le lot de racines hors bac</h3><span class="badge">${forcing.actualEnd?'Terminé':forcing.actualStart?'En cours':lifted?'Racines disponibles':'À préparer'}</span></div>${lifted?`<p class="culture-help">${e(lifted.quantity)} racines arrachées le ${e(dateLabel(lifted.date))}. Le carré est libéré.</p>`:''}${conflict}${planning}${row('forcingStart','Démarrage du forçage','plant',started?.date||forcing.actualStart,defaults.forcingDate,!!forcing.actualStart,'forcingStart',false,null,{outside:true,canRecord:!!lifted&&!forcing.actualStart&&!forcing.actualEnd,emptyText:'Choisir une date de démarrage hors bac'})}${row('forcingHarvest','Récolte des chicons','harvest',finished?.date||forcing.actualEnd,defaults.forcingHarvestDate,!!forcing.actualEnd,'forcingHarvest',false,defaults.forcingHarvestEndDate,{outside:true,canRecord:!!forcing.actualStart&&!forcing.actualEnd,emptyText:defaults.forcingConflict?'À recalculer après correction du forçage':'Calculée après le démarrage du forçage',status:defaults.forcingConflict?'Prévision à corriger':null})}</div>`;
}
function renderWildGarlicSteps(c,defaults,events,row){
  const emerged=events.find(ev=>ev.type==='emergence'),established=events.find(ev=>ev.type==='establishment');
  return row('emergence','Levée observée','sprout',emerged?.date,defaults.emergenceDate,!!emerged,'emergence',false,null,{canRecord:!!c.actualStart&&!c.actualEnd,emptyText:'Au premier printemps après le semis'})+row('establishment','Établissement des pieds','check',established?.date,defaults.establishmentDate,!!established,'establishment',false,null,{canRecord:!!emerged&&!c.actualEnd,emptyText:'À confirmer quand les pieds sont vigoureux'});
}
function bindForcingPlan(c){
  const form=$('#forcing-plan-form');if(!form)return;
  form.onsubmit=async event=>{
    event.preventDefault();const submit=$('[type=submit]',form);if(submit)submit.disabled=true;
    try{
      const fd=new FormData(form);await action('planForcing',{cycleId:c.id,plannedStart:fd.get('plannedStart'),location:String(fd.get('location')||'').trim()});
      cultureDraft={...structuredClone(state.cycles.find(cycle=>cycle.id===c.id)),pickerOpen:false,dirty:false};await render();notify('Le forçage hors bac est planifié.');
    }catch(error){notify(error.message,true);if(submit)submit.disabled=false;}
  };
}
function renderCulturePlacement(c,crop,locked){
  const candidate={...c,...cultureDefaults(c),id:c.id||'__culture_preview__',cropId:c.cropId,boardId:c.boardId,cells:c.cells,plannedStart:c.plannedStart,startPrecision:c.startPrecision,method:c.method};
  const assessment=!locked&&c.plannedStart?assessPlacement(state,c.cropId,{...candidate,excludeCycleId:c.id,today:today()}):null;
  const warnings=c.cells.length&&!locked?getWarnings(state,candidate,today()):[],edges=placementConflictEdges(c.cells,warnings,state.cycles);
  const range=periodBounds(c.plannedStart,c.startPrecision),beds=[...state.boards].sort((a,b)=>Math.ceil(b.bed/2)-Math.ceil(a.bed/2)||a.bed-b.bed);
  return `<details class="culture-placement surface" id="culture-placement" ${c.pickerOpen?'open':''}><summary>${locked?icon('lock')+' Emplacement verrouillé':c.cells.length?'Emplacement · '+e(boardBy(c.boardId)?.name)+' · '+c.cells.map(cellName).join(', '):'Choisir un emplacement'}</summary><div class="culture-placement-head"><div><h3>${e(boardBy(c.boardId)?.name||'Choisir un bac')}</h3>${crop.requiredShape==='rectangle'?`<p class="placement-dimensions">${crop.footprintRows*40} × ${crop.footprintColumns*40} cm · ${crop.cellsNeeded} carrés réunis · ${crop.density?e(crop.density):'une emprise complète'}</p>`:crop.quantityKind==='area'?'<p class="placement-dimensions">Une série semée par carré, sans comptage de plants.</p>':''}<small>Bac détaillé : S ← · → N</small></div><div class="culture-bac-picker"><div class="mini-bed-nav" role="group" aria-label="Bac de la culture">${beds.map(b=>`<button type="button" class="mini-bed-button ${b.id===c.boardId?'selected':''}" data-culture-bac="${e(b.id)}" aria-label="${e(b.name)}" aria-pressed="${b.id===c.boardId}" ${locked||!b.active?'disabled':''}>${b.bed}</button>`).join('')}</div><small>E ↔ O</small></div></div>
  <div id="culture-placement-map" class="placement-map">${CELL_DISPLAY_ORDER.map(i=>{
    const selected=c.cells.includes(i),option=assessment?.candidates.find(p=>p.anchorCell===i),present=state.cycles.filter(o=>o.id!==c.id&&!o.cancelled&&o.boardId===c.boardId&&o.cells.includes(i)).filter(o=>{const r=plannedBounds(o);return r.start&&range.end&&r.start<=range.end&&(!r.end||r.end>=range.start||o.actualStart&&!o.actualEnd);}),shown=selected?crop:present.length?cycleCrop(present[0]):null,caution=option?.status==='caution',reasons=(selected?warnings:option?.warnings||[]).map(w=>w.message).join('\n');
    return `<button type="button" class="placement-square ${present.length?'occupied':caution?'unavailable':'available'} ${selected?'selected':''}" ${shown?`style="${familyStyle(shown.family)}"`:''} data-culture-cell="${i}" aria-pressed="${selected}" aria-label="Carré ${cellName(i)}${shown?' · '+e(shown.name):''}${reasons?' : '+e(reasons):''}" title="${e(reasons||'Emplacement possible')}" ${locked?'disabled':''}><span class="placement-square-id">${cellName(i)}</span>${shown?`<span class="placement-crop-icon">${TYPE_ICONS[shown.type]||'❧'}</span><strong class="placement-crop-name">${e(shown.name)}</strong>`:`<span class="placement-empty-mark">${caution?'!':'+'}</span>`}${present.length?`<span class="placement-existing-crops">${present.map(o=>e(cycleCrop(o).name)+' · '+(o.actualStart?'En place':'Planifiée')).join('<br>')}</span>`:''}${selected?edges.filter(edge=>edge.cell===i).map(edge=>`<span class="conflict-edge edge-${edge.edge}" title="${e(edge.messages.join('\n'))}"></span>`).join(''):''}</button>`;
  }).join('')}</div><div id="culture-placement-feedback">${locked?'<p>La terre a été préparée ou la culture est en place : son emplacement est conservé.</p>':!c.cells.length?'<p>Clique sur un carré pour vérifier cet emplacement.</p>':warnings.length?`<ul>${warnings.map(w=>`<li>${e(w.message)}</li>`).join('')}</ul>${warnings.some(w=>PLACEMENT_WARNING_CODES.includes(w.code))?'<label class="field-check"><input type="checkbox" id="culture-placement-override">Je garde cet emplacement malgré ces avertissements.</label>':''}`:'<p>Aucun conflit détecté pour cet emplacement.</p>'}</div></details>`;
}
function bindCulturePage(){
  const c=cultureDraft;if(!c)return;
  bindForcingPlan(c);
  $('#culture-placement')?.addEventListener('toggle',ev=>{c.pickerOpen=ev.target.open;});
  $('#culture-plant-date')?.addEventListener('change',ev=>{c.plannedStart=ev.target.value;c.startPrecision='day';c.dirty=true;render();});
  $('#culture-height-profile')?.addEventListener('change',ev=>{if(cultureLocked(c)||c.actualEnd||c.cancelled)return;c.heightProfileId=ev.target.value||null;c.pickerOpen=true;c.dirty=true;render();});
  $$('input[name=cultureMethod]').forEach(input=>input.addEventListener('change',ev=>{if(!ev.target.checked||c.actualStart||c.actualEnd||c.cancelled||(c.id&&cultureEvents(c).some(event=>event.type==='sowing'))||state.lots.find(l=>l.id===c.lotId)?.actualSow)return;c.method=ev.target.value;c.dirty=true;render();}));
  $$('[data-culture-bac]').forEach(el=>el.onclick=()=>{if(cultureLocked(c)||c.actualEnd)return;c.boardId=el.dataset.cultureBac;c.cells=[];c.pickerOpen=true;c.dirty=true;render();});
  $$('[data-culture-cell]').forEach(el=>el.onclick=()=>{if(cultureLocked(c)||c.actualEnd)return;const proposed=suggestPlacementCells(state,c.cropId,{...c,anchorCell:Number(el.dataset.cultureCell),excludeCycleId:c.id});c.cells=proposed.cells||[Number(el.dataset.cultureCell)];c.pickerOpen=true;c.dirty=true;render();});
}
async function saveCultureWorkspace({stay=false}={}){
  const c=cultureDraft;if(!c)return;
  try{
    if(c.actualEnd)throw Error('Cette culture est terminée. Ses prévisions sont conservées.');
    if(!c.cells.length)throw Error('Choisis un carré dans le bac.');
    if(!c.actualStart&&(!planningDate(c.plannedStart,c.startPrecision)||planningDate(c.plannedStart,c.startPrecision)<today()))throw Error('Choisis une date de plantation à partir d’aujourd’hui.');
    const defaults=cultureDefaults(c),candidate={...c,plannedEnd:defaults.plannedEnd,endPrecision:defaults.endPrecision||'month',quantity:defaults.quantity??c.quantity??null};
    const profile=getPlanningProfile(state,c.cropId,candidate);if(!profile.ready)throw Error(profile.blockReasons?.length?'Fiche à compléter : '+profile.blockReasons.join(' ; '):'Les délais de ce parcours sont à renseigner dans la fiche variété.');
    const warnings=getWarnings(state,candidate,today());
    if(!cultureLocked(c)&&warnings.some(w=>PLACEMENT_WARNING_CODES.includes(w.code))&&!$('#culture-placement-override')?.checked){c.pickerOpen=true;$('#culture-placement').open=true;throw Error('Vérifie les avertissements de placement et confirme ton choix.');}
    const data={cropId:c.cropId,boardId:c.boardId,cells:[...c.cells],plannedStart:planningDate(c.plannedStart,c.startPrecision),startPrecision:'day',plannedEnd:candidate.plannedEnd,endPrecision:candidate.endPrecision,method:c.method,quantity:candidate.quantity,trellis:c.trellis||false,...(c.id?{id:c.id}:{}),lotId:c.lotId||null,nurseryDaysOverride:c.nurseryDaysOverride??null,heightProfileId:c.heightProfileId??null};
    const ids=new Set(state.cycles.map(x=>x.id));await action('saveCycle',data);const saved=c.id?state.cycles.find(x=>x.id===c.id):state.cycles.find(x=>!ids.has(x.id));
    if(stay){cultureDraft={...structuredClone(saved),pickerOpen:false,dirty:false};await render();}else await returnToGarden(saved);notify('Culture enregistrée.');return saved;
  }catch(err){notify(err.message,true);return null;}
}
function renderCultureEvent(ev,c){
  const type=CULTURE_STEPS.find(x=>x[0]===ev.type),rectifications=(state.events||[]).filter(x=>x.type==='rectification'&&x.eventId===ev.id);
  return `<article class="culture-event-row"><span class="action-symbol">${icon(type?.[2]||'journal')}</span><div><h3>${e(EVENTS[ev.type]||ev.type)}${ev.harvestType==='total'?' · totale':ev.harvestType==='partial'?' · partielle':''}</h3><p>${ev.quantity!=null?e(ev.quantity)+' '+e(ev.unit||(['sowing'].includes(ev.type)?'graines':ev.type==='planting'?'plants':''))+' · ':''}${[ev.seedReference?'Semence : '+ev.seedReference:'',ev.layoutNote?'Disposition : '+ev.layoutNote:'',ev.location?'Lieu : '+ev.location:'',ev.note].filter(Boolean).map(e).join(' · ')}</p>${ev.corrected?'<small>Rectifié · événement original conservé</small>':''}${rectifications.length?`<details><summary>Voir les rectifications</summary>${rectifications.map(r=>`<p>${dateLabel(r.date)} · ${e(r.reason||'')} · ${r.changes?.date?'Date corrigée : '+dateLabel(r.changes.date):'Informations corrigées'}</p>`).join('')}</details>`:''}</div><time>${dateLabel(ev.date)}</time>${['sowing','soilPreparation','planting','harvest','end','rootLift','forcingStart','forcingHarvest','emergence','establishment'].includes(ev.type)?button('Rectifier','culture-rectify','ghost small',`data-id="${e(ev.id)}" data-cycle="${e(c.id)}"`):''}</article>`;
}
function varietyPlacementWarnings(crop,context={}){
  if(crop.planningRole==='reference'||!context.cells?.length||!context.boardId)return [];
  const suggestedDate=context.plannedStart||(month>=today().slice(0,7)?month:today().slice(0,7))+'-15',plannedStart=suggestedDate<today()?today():suggestedDate;
  const options={planningContext:context.planningContext,boardId:context.boardId,plannedStart,startPrecision:'day',excludeCycleId:context.replace?context.id:undefined};
  const cells=suggestPlacementCells(state,crop.id,{...options,anchorCell:context.cells[0]}).cells||context.cells;
  const defaults=suggestCycleDefaults(state,crop.id,{...options,cells});
  const candidate={...defaults,...options,id:context.replace?context.id:'__variety_preview__',cropId:crop.id,cells,trellis:!!(crop.needsTrellis||crop.trellisRequired)};
  const codes=[...PLACEMENT_WARNING_CODES,'SEASON','EXPOSURE','SOWING_WINDOW_PAST','TIMING_UNCERTAIN'];
  return getWarnings(state,candidate,today(),context.planningContext).filter(w=>codes.includes(w.code));
}
function immediatePlacementWarning(warning){return warning.temporalRelation!=='future'&&warning.code!=='TIMING_UNCERTAIN';}
function varietyWarningMarkup(warnings){
  const immediate=warnings.filter(immediatePlacementWarning),future=warnings.filter(w=>!immediatePlacementWarning(w));
  return `${immediate.length?`<ul class="variety-picker-reasons">${immediate.map(w=>`<li>${e(w.message)}</li>`).join('')}</ul>`:''}${future.length?`<div class="variety-picker-future"><small>Calendrier à anticiper</small><ul>${future.map(w=>`<li>${e(w.message)}</li>`).join('')}</ul></div>`:''}`;
}
function openVarietyPicker(context={}){
  varietyPickerContext={...context,boardId:context.boardId||boardId,cells:context.cells||[]};
  const suggestedDate=context.plannedStart||(month>=today().slice(0,7)?month:today().slice(0,7))+'-15';
  varietyPickerContext.plannedStart=suggestedDate<today()?today():suggestedDate;
  const pickerContext=varietyPickerContext,hasSquare=pickerContext.cells.length>0;
  const planningContext=createPlanningContext(state,today());
  const candidates=state.crops.map(c=>{const crop=resolvedCrop(c.id);return {crop,warnings:varietyPlacementWarnings(crop,{...pickerContext,planningContext})};});
  openDialog(context.replace?'Changer de variété':'Choisir une variété',`<section class="variety-picker"><label class="search">${icon('search')}<input id="variety-picker-search" type="search" placeholder="Rechercher une variété…" aria-label="Rechercher une variété"></label>${hasSquare?`<p class="variety-picker-context">${e(boardBy(pickerContext.boardId)?.name)} · ${pickerContext.cells.map(cellName).join(', ')} · ${dateLabel(pickerContext.plannedStart,'month')}</p>`:''}<div id="variety-picker-list" class="variety-picker-list"></div></section>`);
  const paint=()=>{
    const normalize=s=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase(),query=normalize($('#variety-picker-search').value);
    const matches=candidates.filter(({crop:c})=>!query||normalize([c.name,c.family,TYPES[c.type]].join(' ')).includes(query)).sort((a,b)=>(a.crop.family||'').localeCompare(b.crop.family||'','fr')||a.crop.name.localeCompare(b.crop.name,'fr'));
    const groups=hasSquare?[{label:'Sans incompatibilité au moment choisi',items:matches.filter(item=>!item.warnings.some(immediatePlacementWarning)),kind:'compatible'},{label:'Incompatibilités à vérifier',items:matches.filter(item=>item.warnings.some(immediatePlacementWarning)),kind:'incompatible'}]:[{items:matches,kind:'compatible'}];
    $('#variety-picker-list').innerHTML=groups.filter(group=>group.items.length).map(group=>{
      let family='';return `<section class="variety-picker-group is-${group.kind}">${group.label?`<h2>${group.label}</h2>`:''}${group.kind==='incompatible'?'<p class="muted">Ces cultures restent sélectionnables ; les raisons sont indiquées pour chacune.</p>':''}${group.items.map(({crop:c,warnings})=>{
        const heading=c.family!==family?`<h3 style="${familyStyle(c.family)}">${e(c.family||'Autres cultures')}</h3>`:'';family=c.family;
        return `${heading}<div class="variety-picker-row" style="${familyStyle(c.family)}"><span>${TYPE_ICONS[c.type]||'❧'}</span><div><strong>${e(c.name)}</strong><small>${e(TYPES[c.type]||'')} · ${e(c.density||'')}</small>${varietyWarningMarkup(warnings)}</div>${button('Fiche','crop-detail','ghost small',`data-id="${e(c.id)}"`)}${c.planningRole==='reference'?button('Voir les variétés','crop-detail','small',`data-id="${e(c.id)}"`):c.planningBlocked?button('À compléter','crop-detail','small',`data-id="${e(c.id)}"`):button(context.replace?'Choisir':'Planifier','place-crop','small',`data-id="${e(c.id)}"`)}</div>`;
      }).join('')}</section>`;
    }).join('')||'<p>Aucune variété trouvée.</p>';bindActions($('#variety-picker-list'));
  };$('#variety-picker-search').oninput=paint;paint();
}
function squareAccess(index){
  selectedCell=index;const cycles=projectedCycles(boardId,index);
  if(!cycles.length){if(isPastView()){squareSequence(boardId,index);return;}openVarietyPicker({boardId,cells:[index]});return;}
  openDialog(`Carré ${cellName(index)}`,`<section class="square-access">${cycles.map(c=>{const crop=cycleCrop(c);return `<article class="square-culture-choice" style="${familyStyle(crop.family)}"><div><span>${TYPE_ICONS[crop.type]||'❧'}</span><strong>${e(crop.name)}</strong><small>${e(statusLabel(c))}</small></div><div>${button('Culture','open-culture','primary small',`data-id="${e(c.id)}"`)}${button('Fiche variété','crop-detail','small',`data-id="${e(c.cropId)}"`)}${button('Succession du carré','square-sequence','small',`data-board="${e(boardId)}" data-cell="${index}"`)}</div></article>`;}).join('')}</section>`);
}
function squareSequence(bid,index){
  const cycles=state.cycles.filter(c=>!c.cancelled&&c.boardId===bid&&c.cells.includes(index)).sort((a,b)=>(plannedBounds(a).start||'9999').localeCompare(plannedBounds(b).start||'9999'));
  let previousEnd=null,previousPlanned=false;
  const items=cycles.map(c=>{
    const crop=cycleCrop(c),range=plannedBounds(c),start=range.start,end=c.actualEnd||(!c.actualStart&&!c.actualSoilPreparation?range.end:null),estimatedEnd=!c.actualEnd?cultureDefaults(c).computedEndDate||range.end:null;
    const shiftDay=(date,days)=>new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
    const gap=previousEnd&&start&&shiftDay(previousEnd,1)<start?`<div class="sequence-item sequence-gap"><time>${dateLabel(shiftDay(previousEnd,1))} → ${dateLabel(shiftDay(start,-1))}</time><div class="sequence-cell">${previousPlanned||!c.actualStart&&!c.actualSoilPreparation?'Intervalle libre prévu':'Intervalle libre'}</div></div>`:'';
    previousEnd=end;previousPlanned=!c.actualEnd;
    return gap+`<article class="sequence-item"><time>${dateLabel(start,c.actualStart||c.actualSoilPreparation?'day':c.startPrecision)} → ${c.actualEnd?dateLabel(c.actualEnd):c.actualStart||c.actualSoilPreparation?'en cours':(end?dateLabel(end):crop.harvestPlan?.kind==='perennial'?'vivace en place':'fin à préciser')}</time>${renderCropSquare(c,{cellIndex:index,history:false,sequence:true})}${(c.actualStart||c.actualSoilPreparation)&&estimatedEnd?`<small class="sequence-estimate">Fin estimée : ${dateLabel(estimatedEnd)}</small>`:''}</article>`;
  }).join('');
  openDialog(`Historique du carré ${cellName(index)} (${e(boardBy(bid)?.name)})`,`<div class="square-sequence">${items||'<p>Aucune culture enregistrée dans ce carré.</p>'}</div><div class="side-actions">${button('Planifier la suite','square-plan','primary',`data-board="${e(bid)}" data-cell="${index}"`)}${!isFutureView()?button('Compléter l’historique','past-culture','',`data-board="${e(bid)}" data-cell="${index}"`):''}</div>`);
}
function cultureEventDialog(cycleId,type,rectifyId=null){
  const c=state.cycles.find(c=>c.id===cycleId);if(!c)return;
  const event=rectifyId?effectiveEvents(state).find(ev=>ev.id===rectifyId):null;if(rectifyId&&!event)return;
  if(event)type=event.type;
  const crop=cycleCrop(c),label=CULTURE_STEPS.find(step=>step[0]===type)?.[1]||EVENTS[type],seed=type==='sowing',soil=type==='soilPreparation',plant=type==='planting',harvest=['harvest','forcingHarvest'].includes(type),rootLift=type==='rootLift',forcingStart=type==='forcingStart',forcingHarvest=type==='forcingHarvest',milestone=['emergence','establishment'].includes(type);
  const endiveLoss=crop.cultivationProtocol==='endive-forcing'&&type==='harvest';
  const facts=cultureEvents(c),sow=facts.find(ev=>ev.type==='sowing'),lifted=facts.find(ev=>ev.type==='rootLift'),min=forcingHarvest?c.forcing?.actualStart||'':forcingStart?lifted?.date||'':type==='establishment'?facts.find(ev=>ev.type==='emergence')?.date||c.actualStart||'':rootLift||milestone?c.actualStart||'':harvest?(c.actualStart||c.actualSoilPreparation||''):plant?sow?.date||'':'',max=(soil||seed)&&c.actualStart?c.actualStart:today();
  openDialog((event?'Rectifier · ':seed&&c.method==='direct'?'Semer en place · ':'Confirmer · ')+e(label),`<div class="event-culture-context" style="${familyStyle(crop.family)}"><strong>${e(crop.name)}</strong><span>${forcingStart||forcingHarvest?'Hors bac'+(c.forcing?.location?' · '+e(c.forcing.location):''):e(boardBy(c.boardId)?.name)+' · '+c.cells.map(cellName).join(', ')}</span></div><form id="culture-event-form" class="form-grid">${errorNode}${event?`<div class="rectification-original span2">Événement enregistré le ${dateLabel(event.date)}. L’original restera conservé dans l’historique.</div>`:''}<label class="field span2">Date réelle<input name="date" type="date" required value="${e(event?.date||today())}" max="${max}" ${min?`min="${min}"`:''}></label>
  ${seed?`<label class="field span2">Référence de semence<input name="seedReference" required maxlength="500" placeholder="Marque, variété, référence du sachet…" value="${e(event?.seedReference||'')}"></label><label class="field">Nombre de graines (facultatif)<input name="quantity" type="number" min="1" step="1" value="${e(event?.quantity??'')}"></label>`:''}
  ${seed&&c.method==='direct'?`<label class="field span2">Disposition réalisée<textarea name="layoutNote" required rows="2">${e(event?.layoutNote||crop.layout||'')}</textarea></label>`:''}
  ${plant?`<label class="field">Nombre de plants<input name="quantity" type="number" min="1" step="1" required value="${e(event?.quantity??c.quantity??'')}"></label><label class="field span2">Disposition réalisée<textarea name="layoutNote" required rows="2" placeholder="Décris la disposition des plants…">${e(event?.layoutNote||crop.layout||'')}</textarea></label>`:''}
  ${rootLift||forcingStart?`<label class="field">Nombre de racines<input name="quantity" type="number" min="1" step="1" required value="${e(event?.quantity??c.forcing?.quantity??lifted?.quantity??c.quantity??'')}"></label>${forcingStart?`<label class="field span2">Contenant ou emplacement hors bac<input name="location" required maxlength="500" value="${e(event?.location||c.forcing?.location||'')}" placeholder="Caisse à la cave…"></label>`:'<p class="culture-help span2">L’arrachage libère les carrés. Les racines restent rattachées à cette culture pour leur forçage hors bac.</p>'}`:''}
  ${milestone?`<p class="culture-help span2">${type==='emergence'?'Confirme la levée réellement observée. Aucun comptage de plants n’est imposé.':'Confirme que les pieds sont suffisamment établis pour les prélèvements à la saison prévue.'}</p>`:''}
  ${harvest?`<label class="field">Récolte<select name="harvestType"><option value="partial" ${event?.harvestType!=='total'?'selected':''}>Partielle · ${forcingHarvest?'le lot reste ouvert':'la culture reste en place'}</option><option value="total" ${event?.harvestType==='total'?'selected':''}>Totale · ${forcingHarvest?'terminer ce lot hors bac':'terminer et libérer les carrés'}</option></select></label><label class="field">Quantité<input name="quantity" type="number" min="0" step="any" required value="${e(event?.quantity??'')}"></label><label class="field">Unité<select name="unit">${['kg','g','pièces','bottes'].map(unit=>`<option value="${unit}" ${event?.unit===unit?'selected':''}>${unit}</option>`).join('')}</select></label><p class="culture-help span2">${forcingHarvest?'Une récolte totale termine ce lot de chicons ; le bac a déjà été libéré à l’arrachage.':'Une récolte totale termine la culture sur tous ses carrés.'} Si aucune récolte n’a été obtenue, saisis 0 et explique la raison dans le commentaire.</p>`:''}
  <label class="field span2">${soil?'Préparation réalisée':'Commentaire'}<textarea name="note" ${soil?'required':''} rows="3">${e(event?.note||'')}</textarea></label>${event?'<label class="field span2">Motif de la rectification<textarea name="reason" required rows="2"></textarea></label>':''}${formFooter(event?'Enregistrer la rectification':'Confirmer')}</form>`);
  const form=$('#culture-event-form');
  if(endiveLoss){form.elements.harvestType.value='total';form.elements.harvestType.disabled=true;form.elements.quantity.value='0';form.elements.quantity.readOnly=true;form.elements.note.required=true;}
  form.onsubmit=ev=>formSubmit(ev,async fd=>{
    const data={cycleId:c.id,boardId:forcingStart||forcingHarvest?null:c.boardId,lotId:c.lotId||null,type,date:fd.get('date'),note:String(fd.get('note')||'').trim()};
    if(seed){data.seedReference=String(fd.get('seedReference')||'').trim();data.quantity=numberVal(fd,'quantity');data.trackingCounts=false;if(!data.seedReference)throw Error('Indique la référence de semence.');}
    if(seed&&c.method==='direct'){data.layoutNote=String(fd.get('layoutNote')||'').trim();if(!data.layoutNote)throw Error('Décris la disposition du semis dans le carré.');}
    if(plant){data.quantity=numberVal(fd,'quantity');data.layoutNote=String(fd.get('layoutNote')||'').trim();if(!data.layoutNote)throw Error('Décris la disposition réalisée.');}
    if(rootLift||forcingStart){data.quantity=numberVal(fd,'quantity');data.unit='racines';}
    if(forcingStart){data.location=String(fd.get('location')||'').trim();if(!data.location)throw Error('Indique le contenant ou l’emplacement du forçage.');}
    if(harvest){data.quantity=numberVal(fd,'quantity');data.unit=fd.get('unit');data.harvestType=endiveLoss?'total':fd.get('harvestType');if(endiveLoss)data.quantity=0;if(data.harvestType==='total'&&data.quantity===0&&!data.note)throw Error('Ajoute un commentaire pour expliquer cette fin sans récolte.');}
    if(soil&&!data.note)throw Error('Décris la préparation effectuée.');
    if(data.date>today())throw Error('Une action réalisée ne peut pas être datée dans le futur.');
    if(event){const changes=Object.fromEntries(['date','note','quantity','unit','seedReference','layoutNote','harvestType','location'].filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]]));await action('rectifyEvent',{eventId:event.id,changes,reason:String(fd.get('reason')||'').trim()});}
    else await action('recordEvent',data);
    closeDialog();if(view==='culture')cultureDraft={...structuredClone(state.cycles.find(x=>x.id===c.id)),pickerOpen:false,dirty:false};else month=data.date.slice(0,7);await render();notify(event?'Rectification enregistrée ; l’événement original est conservé.':'✓ '+label+' enregistrée le '+dateLabel(data.date)+'.');
  });
}
function canConfirmCultureType(c,type){
  if(!c||c.cancelled)return false;
  const events=cultureEvents(c),done=events.some(event=>event.type===type);
  if(type==='rootLift')return !!c.actualStart&&!c.actualEnd&&!done;
  if(type==='forcingStart')return events.some(event=>event.type==='rootLift')&&!c.forcing?.actualStart&&!c.forcing?.actualEnd;
  if(type==='forcingHarvest')return !!c.forcing?.actualStart&&!c.forcing?.actualEnd;
  if(type==='emergence')return !!c.actualStart&&!c.actualEnd&&!done;
  if(type==='establishment')return !!c.actualStart&&!c.actualEnd&&!done&&events.some(event=>event.type==='emergence');
  if(c.actualEnd)return false;
  if(type==='harvest')return !!(c.actualStart||c.actualSoilPreparation)&&cultureDefaults(c).harvestReady!==false;
  return !done;
}
function compactActionRows(items,{allowRecord=true}={}){
  return `<div class="compact-action-list">${items.map(item=>{
    const step=CULTURE_STEPS.find(x=>x[0]===item.type)||[item.type,EVENTS[item.type]||'Action','calendar'],done=item.kind==='actual',c=state.cycles.find(c=>c.id===item.cycleId),locations=item.locations?.map(l=>(l.boardName||'Bac')+' · '+l.cells.map(cellName).join(', ')).join(' / ')||'Sans emplacement',recordable=c&&!done&&canConfirmCultureType(c,item.type);
    const label=(item.type==='soilPreparation'&&item.isReminder&&!done?'Préparer le carré — rappel':step[1])+' · '+(item.cropName||cropName(c?.cropId)),lot=state.lots?.find(l=>l.id===item.lotId),quantity=done&&item.quantity!=null?String(item.quantity)+' '+(item.unit||(item.type==='sowing'?'graines':item.type==='planting'?'plants':'')):'';
    const details=[item.outsideBed?'Hors bac'+(c?.forcing?.location?' · '+c.forcing.location:''):locations,lot?.name?'Série : '+lot.name:'',quantity,item.harvestType==='total'?'Récolte totale':item.harvestType==='partial'?'Récolte partielle':''].filter(Boolean).join(' · ');
    return `<article class="compact-action-row ${done?'is-done':''}" data-calendar-entry="${e(item.id)}"><span class="action-symbol task-kind-${item.type}">${icon(done?'check':step[2])}</span><div class="compact-action-name">${c?button(e(label),'open-culture','ghost small',`data-id="${e(c.id)}"`):`<strong>${e(label)}</strong>`}<small>${e(details)}</small>${item.reason?`<small>${e(item.reason)}</small>`:''}</div><span class="compact-action-period">${done?dateLabel(item.start):item.start?e(periodRangeLabel(item)):'Date à préciser'}</span><span class="compact-action-status">${done?'✓ Réalisée':item.kind==='missing-actual'?'Historique à compléter':item.conditional?'Sous réserve d’établissement':['harvest','forcingHarvest'].includes(item.type)?'Estimée':'Planifiée'}${item.corrected?' · rectifiée':''}</span><div class="compact-action-buttons">${allowRecord&&recordable?button('Confirmer','culture-event','small',`data-id="${e(c.id)}" data-type="${e(item.type)}"`):''}${!c&&item.lotId?button('Voir la série','edit-lot','small',`data-id="${e(item.lotId)}"`):''}</div></article>`;
  }).join('')}</div>`;
}

$('#dialog').addEventListener('close',()=>{varietyPickerContext=null;});
window.addEventListener('hashchange',()=>{selectedCell=null;render()});
window.addEventListener('keydown',handleCultureEscape);
try{const health=await api('/api/health');if(health.version!=='1.8.1')throw Error('Cette version de Potager demande une relance. Arrête Potager dans sa fenêtre Terminal, puis ouvre « Lancer Potager.command » et actualise cette page.');await loadState();await render()}catch(err){$('#app').innerHTML=`<div class="error-screen"><div class="empty-icon">${icon('sprout')}</div><h1>Le carnet est au repos</h1><p class="muted">${e(err.message)}</p><p>Vérifie que l’application locale est démarrée, puis réessaie.</p><button class="button primary" id="retry">Réessayer</button></div>`;$('#retry').onclick=()=>location.reload()}
