import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { cropPhoto } from '../public/crop-photos.mjs';
import { planningDate, getPlanningProfile, getHeightProfiles } from '../lib/domain.mjs';

const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function functionSource(name){const start=source.indexOf(`function ${name}(`),end=source.indexOf('\nfunction ',start+10);assert.ok(start>=0&&end>start);return source.slice(start,end);}
const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MONTHS=['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const SHORT=['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Août','Sep','Oct','Nov','Déc'];
function context(extra={}){const ctx=vm.createContext({e,MONTHS,SHORT,structuredClone,cropPhoto,planningDate,getPlanningProfile,getHeightProfiles,URL,...extra});vm.runInContext(['fichePresentation','cropTimingEditor','rotationFact','heightProfileLabel'].map(functionSource).join('\n'),ctx);return ctx;}

test('rotation facts distinguish a numerical delay, an explicit absence of prescription and unknown guidance',()=>{
  const ctx=context();
  assert.equal(ctx.rotationFact({rotationYears:0}).label,'0 année suivante');
  assert.equal(ctx.rotationFact({rotationYears:3}).label,'3 années suivantes');
  assert.equal(ctx.rotationFact({rotationYears:null}).label,'—');
  assert.equal(ctx.rotationFact({}).label,'—');
  assert.equal(ctx.rotationFact({rotationYears:null,rotationRecommendation:{status:'research-incomplete'}}).label,'—');
  for(const status of ['none-prescribed','not-concerned']){
    const crop={rotationYears:null,rotationRecommendation:{status,note:'La note interne et son URL ne sont pas affichées.',source:{url:'https://example.org/internal-source'}}};
    const before=structuredClone(crop),fact=ctx.rotationFact(crop);
    assert.equal(fact.label,'Pas de délai prescrit');
    assert.doesNotMatch(fact.label,/^0|sans risque|libre/i);
    assert.match(fact.title,status==='not-concerned'?/après retrait/:/ne signifie pas un délai nul/);
    assert.doesNotMatch(JSON.stringify(fact),/https:|note interne/);
    assert.deepEqual(crop,before);
    assert.equal(ctx.rotationFact({...crop,rotationYears:4}).label,'4 années suivantes','an explicit numerical value takes precedence over a retained documentary status');
  }
});

test('Special lifecycle fiches explain separate roots and chicons and conditional spring harvests',()=>{
  const ctx=context();vm.runInContext(functionSource('fichePresentation'),ctx);
  const endive=ctx.fichePresentation({cultivationProtocol:'endive-forcing',rootLiftDelay:{min:5,max:6,unit:'month'},forcingHarvestDelay:{min:30,max:40,unit:'day'}},{method:'direct',labels:{plantingToHarvest:'5–6 mois'}});
  assert.deepEqual(Array.from(endive.delays.harvest),['Racines : 5–6 mois après semis','Chicons : 30–40 jours après démarrage du forçage']);
  const garlic=ctx.fichePresentation({cultivationProtocol:'wild-garlic',perennial:true,harvestMonths:[3,4,5]},{method:'direct',labels:{plantingToHarvest:'Deuxième printemps après le semis, après établissement confirmé'}});
  assert.equal(garlic.delays.harvest[0],'Deuxième printemps après le semis · établissement confirmé');
  assert.doesNotMatch(garlic.delays.harvest.join(' '),/après semis après|jours/);
  const rhubarb=ctx.fichePresentation({harvestSeasonStart:true,harvestDelay:{min:24,max:24,unit:'month',reference:'sowing'},harvestMonths:[4,5,6]},{method:'nursery'});
  assert.ok(rhubarb.delays.harvest.includes('Première cueillette reportée au printemps récoltable'));
});

test('the annual fiche calendar includes every month and shows direct sowing as establishment',()=>{
  const ctx=context();vm.runInContext(functionSource('cropCalendarMarkup'),ctx);
  const html=ctx.cropCalendarMarkup({sowingModes:['direct'],sowingMonths:[3,4],harvestMonths:[5,6]});
  assert.equal((html.match(/class="crop-calendar-slot /g)||[]).length,36);
  assert.equal((html.match(/<b title=/g)||[]).length,12);
  assert.equal((html.match(/crop-calendar-slot on/g)||[]).length,6);
  assert.match(html,/Plantation par semis direct : Mars, Avril/);
  assert.doesNotMatch(html,/Mise en place|En place/);
  assert.doesNotMatch(html,/compléter|non indiqué|inconnu/i);
});

test('fiche reading follows the requested order, uses planning delays and moves placement into the header',()=>{
  let body='',headerButton='';
  const crop={id:'ciboulette',name:'Ciboulette',family:'Alliacées',type:'feuille',sowingModes:['nursery'],sowingMonths:[4,5],plantingMonths:[6,7],harvestMonths:[7,8,9,10],cultureGuide:{summary:'Vivace. Récolte jusqu’aux gelées.',sowing:'Semer finement.',soilPreparation:'Ameublir la terre.',planting:'Installer les touffes.',maintenance:'Arroser le pied.',harvest:'Couper les feuilles.'},notes:'La fiche ne fixe pas de dernier mois.'};
  const header={classList:{add:()=>{}}},close={insertAdjacentHTML:(position,html)=>{assert.equal(position,'beforebegin');headerButton=html;}};
  const ctx=context({state:{crops:[crop]},cropBy:()=>crop,resolvedCrop:()=>crop,getPlanningProfile:()=>({method:'nursery',labels:{sowingToPlanting:'60 à 90 jours',plantingToHarvest:'2 à 3 mois'}}),getPlanningTags:()=>[],heightLabel:()=> 'À préciser',occupancyLabel:()=> 'Durée à vérifier',diagramMarkup:()=>'<figure class="plant-layout">Dessin</figure>',placementFlags:()=>[],familyStyle:()=>'',TYPES:{feuille:'Feuille'},button:(label,action,_class,attrs)=>`<button data-action="${action}" ${attrs||''}>${label}</button>`,icon:()=>'',openDialog:(_title,html)=>{body=html;},bindActions:()=>{},$:selector=>selector==='.dialog-head'?header:selector==='[data-action="close"]'?close:{}});
  ctx.cropPhoto=()=>({url:'/crop-photos/ciboulette-test.png',alt:'Ciboulette illustrative',width:600,height:600,source:'https://example.org/ciboulette',credit:'Photo témoin',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/',license:'CC0'});
  vm.runInContext(['cropCalendarMarkup','cropIllustration','safeUrl','fichePresentation','cropDetail'].map(functionSource).join('\n'),ctx);ctx.cropDetail('ciboulette');
  const positions=['fiche-overview','fiche-illustration','detail-facts','fiche-calendar-section','>Semis</h3>','>Préparation de la terre</h3>','>Plantation</h3>','>Entretien</h3>','>Récolte</h3>','fiche-layout-section'].map(marker=>body.indexOf(marker));
  positions.forEach((position,index)=>assert.ok(position>=0&&(index===0||position>positions[index-1])));
  assert.match(body,/60 à 90 jours/);assert.match(body,/2 à 3 mois/);
  assert.match(headerButton,/data-action="place-crop"/);assert.doesNotMatch(body,/data-action="place-crop"/);
  assert.match(body,/<figure class="fiche-illustration"><img[^>]+src="\/crop-photos\/ciboulette-test.png"[^>]+alt="Ciboulette illustrative"/);
  assert.match(body,/Photo illustrative.*Photo témoin/s);assert.match(body,/href="https:\/\/example.org\/ciboulette"/);
  assert.match(body,/>60 à 90 jours avant plantation</);assert.match(body,/>Début : 2 à 3 mois après plantation</);
  assert.doesNotMatch(body,/Famille botanique|Disposition \/ quantité|fiche-calendar-caption|class="fiche-summary"|class="fiche-delays"/);
  assert.doesNotMatch(body,/compléter|préciser|vérifier|ne fixe pas|Choisis le bac/i);
  for(const status of ['none-prescribed','not-concerned']){
    crop.rotationRecommendation={status,source:{url:'https://example.org/private-provenance'}};
    ctx.cropDetail('ciboulette');
    assert.match(body,/<small>Délai de retour<\/small><strong title="[^"]+">Pas de délai prescrit<\/strong>/);
    assert.doesNotMatch(body,/private-provenance/);
  }
  crop.rotationYears=0;ctx.cropDetail('ciboulette');
  assert.match(body,/<small>Délai de retour<\/small><strong>0 année suivante<\/strong>/);
  crop.rotationYears=null;delete crop.rotationRecommendation;ctx.cropDetail('ciboulette');
  assert.match(body,/<small>Délai de retour<\/small><strong>—<\/strong>/);
});

test('fiche sections retain the aubergine instructions while displaying source durations with the correct harvest origin',()=>{
  const summary='Légume de chaleur à démarrer sous abri. Préparer les plants deux mois avant la mise en place et prévoir les premiers fruits environ cinq mois après le semis. Protéger les jeunes plants des nuits fraîches.';
  const crop={name:'Aubergine',occupancyMonthsMin:4,occupancyMonthsMax:5,harvestMonths:[6,7,8,9,10],harvestDelay:{min:5,max:5,unit:'month',reference:'sowing',approximate:true},soilPreparationDelay:{min:15,max:15,unit:'day'},notes:summary,cultureGuide:{summary,sowing:'Semer au chaud, autour de 20 °C.',soilPreparation:'Pailler le carré avant la plantation.',planting:'Installer un plant par carré.',maintenance:'Maintenir le sol frais.',harvest:'Couper les fruits fermes et brillants.'}};
  const before=structuredClone(crop),ctx=context();vm.runInContext(functionSource('fichePresentation'),ctx);
  const result=ctx.fichePresentation(crop,{method:'nursery',sowingToPlanting:{min:2,max:2,unit:'month'},labels:{sowingToPlanting:'3 mois',plantingToHarvest:'1 mois'}});
  assert.equal(result.occupation,'4–5 mois');
  assert.equal(result.delays.sowing[0],'2 mois avant plantation');
  assert.equal(result.delays.soilPreparation[0],'15 jours avant plantation');
  assert.equal(result.delays.harvest[0],'Début : ≈ 5 mois après semis');
  assert.ok(result.delays.harvest.includes('Période : juin–octobre'));
  assert.match(result.sections.sowing,/Semer au chaud/);assert.match(result.sections.sowing,/Préparer les plants deux mois/);
  assert.doesNotMatch(result.sections.sowing,/premiers fruits/);assert.match(result.sections.harvest,/Prévoir les premiers fruits environ cinq mois après le semis/);
  assert.equal((Object.values(result.sections).join('\n').match(/Légume de chaleur/g)||[]).length,1,'the same summary copied into notes is not rendered twice');
  assert.match(result.sections.maintenance,/Protéger les jeunes plants/);
  assert.deepEqual(crop,before,'reading does not rewrite the catalogue');
});

test('a reviewed fiche explains its text-based timing, including inherited timing, and shows the approved harvest origin',()=>{
  const crop={id:'aubergine',name:'Aubergine',planningTimingBasis:'text',nurseryMonths:2,occupancyMonthsMin:4,occupancyMonthsMax:5,harvestMonths:[7,8,9,10],harvestDelay:{min:2,max:2,unit:'month',reference:'planting'},soilPreparationDelay:{min:15,max:15,unit:'day'},cultureGuide:{summary:'',sowing:'Semer en godets au chaud.',harvest:'Récolter régulièrement jusqu’aux gelées.'}};
  const ctx=context({getPlanningTags:()=>[],resolvedCrop:()=>crop,extraNumeric:()=>''});
  vm.runInContext(['harvestPlanFields','cropExtraFields','fichePresentation'].map(functionSource).join('\n'),ctx);
  for(const editable of [crop,{name:'Variété',parentId:'aubergine'}]){
    const fields=ctx.cropExtraFields(editable);
    assert.match(fields,/Délais utilisés par le planning/);
    assert.match(fields,/Personnaliser les délais \(facultatif\)/);
    assert.doesNotMatch(fields,/écart entre les premiers mois/);
  }
  assert.doesNotMatch(ctx.cropExtraFields({name:'Fiche non revue'}),/écart entre les premiers mois/,'all fiches use explicit durations');
  const displayed=ctx.fichePresentation(crop,{method:'nursery',sowingToPlanting:{min:2,max:2,unit:'month'}});
  assert.equal(displayed.occupation,'4–5 mois');
  assert.equal(displayed.delays.sowing[0],'2 mois avant plantation');
  assert.equal(displayed.delays.soilPreparation[0],'15 jours avant plantation');
  assert.equal(displayed.delays.harvest[0],'Début : 2 mois après plantation');
  assert.ok(displayed.delays.harvest.includes('Période : juillet–octobre'));
  assert.ok(displayed.delays.harvest.includes('Fin : aux gelées'));
});

test('occupation conversion remains approximate and first-harvest ranges never invent a final harvest date',()=>{
  const ctx=context();vm.runInContext(functionSource('fichePresentation'),ctx);
  const crop={occupancyDurationPreference:'day',occupancyDaysMin:45,occupancyDaysMax:75,harvestDelay:{min:80,max:90,unit:'day',reference:'sowing'},cultureGuide:{harvest:'Cueillir selon les besoins.'}};
  const result=ctx.fichePresentation(crop,{method:'direct'});
  assert.equal(result.occupation,'≈ 1,5–2,5 mois');assert.match(result.occupationTitle,/1 mois ≈ 30 jours/);
  assert.equal(result.delays.harvest.length,1);assert.equal(result.delays.harvest[0],'Début : 80–90 jours après semis');
  assert.equal(result.delays.sowing[0],'Semis direct');
  assert.equal(ctx.fichePresentation({perennial:true,occupancyYears:3}).occupation,'36 mois');
  assert.equal(ctx.fichePresentation({perennial:true,occupancyYears:4}).occupation,'48 mois');
  assert.equal(ctx.fichePresentation({perennial:true,occupancyYears:4,planningConflicts:['occupancy']}).occupation,'Vivace');
  const seasonal=ctx.fichePresentation({soilPreparationDelay:{min:0,max:0,unit:'day',months:[8,9,10,11,12]},cultureGuide:{harvest:'Récolter jusqu’aux gelées.'}});
  assert.equal(seasonal.delays.soilPreparation[0],'À la plantation');assert.equal(seasonal.delays.soilPreparation[1],'Période : août–décembre');
  assert.ok(seasonal.delays.harvest.includes('Fin : aux gelées'));assert.equal(seasonal.occupation,'—');
});

test('raw source-review notes never leak into the reading guide while agronomic content and stored notes remain intact',()=>{
  const notes='La photo apparaît deux fois dans le PDF (74 et 75). Le cartouche contredit le texte. Durée manquante à confirmer. La levée ne mesure pas la durée de pépinière.';
  const crop={notes,cultureGuide:{summary:'Culture de chaleur à démarrer sous abri.',sowing:'Semer à 20 °C, avec une bonne lumière.',soilPreparation:'Ameublir la terre.',planting:'Planter après les gelées.',maintenance:'Arroser régulièrement.',harvest:'Récolter au fur et à mesure.'},soilPreparationDelay:{min:15,max:15,unit:'day'},occupancyMonthsMin:4,occupancyMonthsMax:5};
  const before=structuredClone(crop),ctx=context();vm.runInContext(functionSource('fichePresentation'),ctx);
  const result=ctx.fichePresentation(crop,{method:'nursery',sowingToPlanting:{min:60,max:60,unit:'day'}});
  const reading=Object.values(result.sections).join('\n');
  for(const text of Object.values(crop.cultureGuide))assert.ok(reading.includes(text));
  assert.doesNotMatch(reading,/PDF|74 et 75|contredit|manquante|pépinière/);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),JSON.parse(JSON.stringify(ctx.fichePresentation({...crop,notes:'Autre diagnostic éditorial sans rapport avec la culture.'},{method:'nursery',sowingToPlanting:{min:60,max:60,unit:'day'}}))),'editing raw review notes must not change the readable fiche');
  assert.deepEqual(crop,before);assert.equal(crop.notes,notes);
  assert.equal(ctx.fichePresentation({occupancyYears:2}).occupation,'24 mois');
  assert.equal(ctx.fichePresentation({perennial:true}).occupation,'Vivace');
  assert.equal(ctx.fichePresentation({perennial:true,occupancyMonthsMin:6,occupancyMonthsMax:8}).occupation,'6–8 mois','an explicit occupation duration remains visible for a perennial');
});

test('generated illustrations isolate the requested atlas cell and use an honest credit without license links',()=>{
  const ctx=context({cropPhoto:crop=>({url:'/crop-photos/illustrations-potager.png',alt:`Illustration de ${crop.name}`,width:1774,height:887,sourceType:'generated',frame:crop.frame})});
  vm.runInContext(functionSource('cropIllustration'),ctx);
  for(let row=0;row<2;row++)for(let column=0;column<4;column++){
    const html=ctx.cropIllustration({name:'Persil',frame:{column,row,columns:4,rows:2}},{fiche:true});
    assert.match(html,/<span class="fiche-crop-photo crop-photo-frame"><img class="crop-photo-atlas"/);
    assert.match(html,/alt="Illustration de Persil"/);
    assert.ok(html.includes(`width:400%;height:200%;left:${-column*100}%;top:${-row*100}%`));
    assert.match(html,/<figcaption>Illustration créée pour Potager avec l’IA<\/figcaption>/);
    assert.doesNotMatch(html,/<a\b|Photo illustrative|href=|null|undefined/);
  }
  assert.equal(ctx.cropIllustration({name:'Persil',frame:{column:4,row:0,columns:4,rows:2}},{fiche:true}),"",'an invalid frame must not expose other species from the atlas');
});

test('editing harvest information preserves the seasonal soil-preparation rule and provenance',async()=>{
  let saved;
  const raw={id:'variety',name:'Variété',parentId:'parent',source:{type:'book',page:12},fieldSources:{harvestDelay:{source:'seed site'}},cultureGuide:{summary:'Résumé personnel'},soilPreparationDelay:{min:0,max:0,unit:'day',reference:'planting',months:[8,9,10,11,12]}};
  const parent={id:'parent',name:'Général',cultureGuide:{sowing:'Conseil général'}};
  const fields=new Proxy({},{get:(target,key)=>target[key]??(target[key]={})}),form={elements:fields};
  const values={harvestPlanKind:'single',name:'Variété',parentId:'parent',guide_summary:'Mon résumé',guide_sowing:'',harvestMin:'50',harvestMax:'70',harvestUnit:'day',harvestReference:'planting',defaultMethod:'nursery',soilPreparationMin:'0',soilPreparationMax:'0',soilPreparationUnit:'day',targetNurseryDays:'40',targetHarvestDays:'50',targetSoilDays:'0'};
  const fd={get:key=>values[key]??'',getAll:()=>[]};
  const ctx=context({state:{crops:[parent,raw]},cropBy:()=>raw,resolvedCrop:()=>parent,getPlanningTags:()=>[],extraNumeric:()=>'',checkedMonths:()=>'',formFooter:()=>'',errorNode:'',FAMILIES:{},TYPES:{},openDialog:()=>{},$:()=>form,$$:()=>[],numberVal:(data,key)=>data.get(key)===''?null:Number(data.get(key)),formSubmit:(_event,callback)=>callback(fd),action:async(_name,data)=>{saved=data;},closeDialog:()=>{},render:()=>{},notify:()=>{}});
  vm.runInContext(['harvestPlanFields','bindHarvestPlanFields','readHarvestPlan','cropExtraFields','eligibleParentCrops','cropForm'].map(functionSource).join('\n'),ctx);ctx.cropForm('variety');
  fields.harvestMin.onchange();await form.onsubmit({});
  assert.equal(saved.cultureGuide.summary,'Mon résumé');assert.equal(saved.cultureGuide.sowing,null);
  assert.deepEqual(JSON.parse(JSON.stringify(saved.fieldSources)),raw.fieldSources);assert.notEqual(saved.fieldSources,raw.fieldSources);
  assert.deepEqual(JSON.parse(JSON.stringify(saved.source)),raw.source);
  assert.equal(saved.harvestDelayByMethod,null);assert.equal(saved.harvestDelay.min,50);
  assert.deepEqual(JSON.parse(JSON.stringify(saved.soilPreparationDelay)),raw.soilPreparationDelay,'editing another duration must not turn an autumn preparation into a year-round rule');
  assert.deepEqual(JSON.parse(JSON.stringify(saved.planningDurations)),{nurseryDays:40,harvestDays:50,soilPreparationDays:0},'the three explicit planning delays, including zero, survive form submission');
});

test('the production duration is editable without relabelling an unchanged source as a personal estimate',()=>{
  const plan={kind:'successive',duration:{value:3,unit:'month'},basis:'source',note:'Deux à trois mois de récoltes.',sources:['Livre']};
  const ctx=context({numberVal:(fd,key)=>fd.get(key)===''?null:Number(fd.get(key)),resolvedCrop:()=>({harvestPlan:plan}),extraNumeric:()=>''});
  vm.runInContext(['harvestPlanFields','readHarvestPlan'].map(functionSource).join('\n'),ctx);
  const values={harvestPlanKind:'successive',harvestPlanDuration:'3',harvestPlanUnit:'month'},fd={get:key=>values[key]??''};
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.readHarvestPlan(fd,{harvestPlan:plan}))),plan);
  values.harvestPlanDuration='2';
  const updated=ctx.readHarvestPlan(fd,{harvestPlan:plan});assert.equal(updated.duration.value,2);assert.equal(updated.basis,'personal');
  assert.equal(plan.duration.value,3);
  values.harvestPlanDuration='';assert.throws(()=>ctx.readHarvestPlan(fd,{harvestPlan:plan}),/durée de récolte positive/);
});

test('the URL import is reached from New fiche and returns an editable draft without saving',async()=>{
  const existing={id:'existing',name:'Fiche existante',family:'Apiacées'},state={crops:[existing]},before=structuredClone(state);
  const elements=new Proxy({},{get:(target,key)=>target[key]??(target[key]={})});
  const forms={'#crop-form':{elements},'#import-form':{}},requests=[],saved=[];
  let current,values={},ctx;
  const actionNode=(action,id)=>({dataset:{action,...(id?{id}:{})}});
  const button=(label,action,_class,attrs='')=>`<button type="button" data-action="${action}" ${attrs}>${label}</button>`;
  ctx=context({state,cropBy:id=>state.crops.find(c=>c.id===id),resolvedCrop:()=>existing,
    getPlanningTags:()=>[],extraNumeric:()=>'',checkedMonths:()=>'',formFooter:()=>'',errorNode:'',FAMILIES:{},TYPES:{},button,icon:()=>'',
    $:selector=>forms[selector],$$:(selector,node)=>selector==='[data-action]'?(node?.actions||[]):[],
    openDialog:(title,body)=>{
      current={title,body,actions:[...body.matchAll(/data-action="([^"]+)"/g)].map(match=>actionNode(match[1]))};
      ctx.bindActions(current);
    },
    api:async(path,options)=>{requests.push({path,options});return {draft:{name:'Radis importé',family:'Brassicacées',cultureGuide:{sowing:'Semer directement en place.'}},notes:['Vérifier la variété.']};},
    numberVal:(data,key)=>data.get(key)===''?null:Number(data.get(key)),
    formSubmit:(_event,callback)=>callback({get:key=>values[key]??'',getAll:()=>[]}),
    saveCultureWorkspace:()=>{},deleteCultureDialog:()=>{},action:async(type,data)=>saved.push({type,data}),closeDialog:()=>{},render:()=>{},notify:()=>{},
  });
  vm.runInContext(['harvestPlanFields','bindHarvestPlanFields','readHarvestPlan','cropExtraFields','eligibleParentCrops','cropForm','importDialog','bindActions'].map(functionSource).join('\n'),ctx);
  const catalogue={actions:[actionNode('new-crop')]};ctx.bindActions(catalogue);catalogue.actions[0].onclick();
  assert.equal(current.title,'Nouvelle fiche');
  const importButton=current.actions.find(node=>node.dataset.action==='import-crop');assert.ok(importButton);
  importButton.onclick();assert.equal(current.title,'Ajouter une fiche depuis le site');
  values={url:'https://www.lasemencebio.com/radis/fiche-test.html'};
  await forms['#import-form'].onsubmit({});
  assert.equal(requests.length,1);assert.equal(requests[0].path,'/api/import-url');
  assert.equal(requests[0].options.method,'POST');
  assert.deepEqual(JSON.parse(requests[0].options.body),values);
  assert.equal(current.title,'Nouvelle fiche');
  assert.match(current.body,/name="name" value="Radis importé"/);
  assert.match(current.body,/Semer directement en place\./);
  assert.deepEqual(saved,[],'reading the URL only prepares a draft');assert.deepEqual(state,before);
  values={name:'Radis corrigé',family:'Brassicacées',guide_sowing:'Semer à faible profondeur.'};
  await forms['#crop-form'].onsubmit({});
  assert.equal(saved.length,1);assert.equal(saved[0].type,'saveCrop');
  assert.equal(saved[0].data.name,'Radis corrigé');
  assert.equal(saved[0].data.cultureGuide.sowing,'Semer à faible profondeur.');
  assert.deepEqual(JSON.parse(JSON.stringify(saved[0].data.reviewNeeded)),['Vérifier la variété.']);
  ctx.cropForm('existing');assert.equal(current.title,'Modifier la fiche');assert.equal(current.actions.some(node=>node.dataset.action==='import-crop'),false);
  ctx.cropForm(null,{parentId:'existing'});assert.equal(current.title,'Nouvelle variété');assert.equal(current.actions.some(node=>node.dataset.action==='import-crop'),false);
});


test('the editor shows effective month-based and inherited delays without inventing personal day values',()=>{
  const parent={id:'parent',name:'Général',sowingModes:['nursery'],nurseryMonths:2,harvestDelay:{min:2,max:3,unit:'month',reference:'planting'},soilPreparationDelay:{min:15,max:15,unit:'day',reference:'planting'}};
  const raw={id:'child',name:'Variété',parentId:'parent'},resolved={...parent,...raw};
  const before=structuredClone(raw),ctx=context({resolvedCrop:id=>id==='parent'?parent:resolved});
  vm.runInContext(functionSource('extraNumeric'),ctx);
  const html=ctx.cropTimingEditor(raw);
  assert.match(html,/>2 mois<br>/);
  assert.match(html,/Hérité de la fiche générale/);
  assert.match(html,/15 jours avant la mise en place/);
  assert.match(html,/<details class="advanced-settings span2">/);
  assert.equal((html.match(/name="target(?:Nursery|Harvest|Soil)Days"[^>]*value=""/g)||[]).length,3);
  assert.doesNotMatch(html,/value="60"|value="15"/);
  assert.deepEqual(raw,before);
  const personal={...resolved,planningDurations:{nurseryDays:45,harvestDays:60,soilPreparationDays:0}};
  ctx.resolvedCrop=()=>personal;
  const adjusted=ctx.cropTimingEditor(personal);
  assert.match(adjusted,/>45 jours<br>/);assert.match(adjusted,/>60 jours<br>/);
  assert.match(adjusted,/À la mise en place/);assert.match(adjusted,/Réglage personnel/);
  assert.match(adjusted,/<details class="advanced-settings span2" open>/);
  assert.match(adjusted,/name="targetSoilDays"[^>]*value="0"/);
});

test('the editor distinguishes direct sowing, bulb propagation and actual missing preparation',()=>{
  const direct={id:'radis',name:'Radis',sowingModes:['direct'],planningDefaults:{method:'direct'},harvestDelay:{min:30,max:45,unit:'day',reference:'sowing'}};
  let current=direct;const ctx=context({resolvedCrop:()=>current});vm.runInContext(functionSource('extraNumeric'),ctx);
  const html=ctx.cropTimingEditor(direct);
  assert.match(html,/Semis en place · pas de pépinière/);assert.match(html,/Semis → première récolte/);
  assert.match(html,/>30 jours<br>/);assert.ok(html.includes('Préparation de la terre</span><strong>Non renseigné'));
  current={id:'ail',name:'Ail',propagationKind:'bulb',planningDefaults:{method:'vegetative'},harvestDelay:{min:5,max:6,unit:'month',reference:'planting'}};
  assert.match(ctx.cropTimingEditor(current),/Bulbe ou division · sans semis/);
});

test('a maximum-only height remains visible without implying a measured average',()=>{
  const ctx=context({rangeLabel:(a,b,unit)=>String(a)+(b!=null&&b!==a?'–'+b:'')+' '+unit});
  vm.runInContext(functionSource('heightLabel'),ctx);
  assert.equal(ctx.heightLabel({heightMaxCm:180}),'Jusqu’à 180 cm');
  assert.equal(ctx.heightLabel({heightMinCm:60,heightMaxCm:90}),'60–90 cm');
  assert.equal(ctx.heightLabel({heightCm:40}),'40 cm');
  assert.equal(ctx.heightLabel({}),'À préciser');
});

test('general plant ports display distinct heights and never select one implicitly',()=>{
  const ctx=context({rangeLabel:(a,b,unit)=>String(a)+(b!=null&&b!==a?'–'+b:'')+' '+unit,cultureLocked:c=>!!(c.actualStart||c.actualSoilPreparation)});
  vm.runInContext(['heightLabel','cultureHeightProfilePicker'].map(functionSource).join('\n'),ctx);
  const crop={heightProfilesScope:'general-only',heightProfiles:[{id:'dwarf',label:'Nain',heightMaxCm:45,valueKind:'upper-bound'},{id:'climbing',label:'À rames',heightCm:200,heightMaxCm:200,valueKind:'approximate'}]};
  assert.equal(ctx.heightLabel(crop),'Nain : jusqu’à 45 cm · À rames : ≈ 200 cm');
  assert.doesNotMatch(ctx.cultureHeightProfilePicker({},crop),/selected/);
  assert.match(ctx.cultureHeightProfilePicker({heightProfileId:'dwarf'},crop),/value="dwarf" selected/);
  assert.match(ctx.cultureHeightProfilePicker({heightProfileId:'dwarf',actualSoilPreparation:'2027-05-10'},crop),/id="culture-height-profile" disabled/);
  assert.equal(ctx.cultureHeightProfilePicker({},{heightCm:45}),'');
});

test('a preparation reminder is labelled as organization and retains seasonal source guidance',()=>{
  const ctx=context();
  const direct=ctx.fichePresentation({soilPreparationReminderDays:7},{method:'direct',targetBasis:{soilPreparationDays:'workflow-reminder'},targetDurations:{soilPreparationDays:{value:7,label:'7 jours'}}});
  assert.deepEqual(Array.from(direct.delays.soilPreparation),['Rappel : 7 jours avant semis en place']);
  const seasonal=ctx.fichePresentation({soilPreparationDelay:{min:0,max:0,unit:'day',months:[8,9,10,11,12]},soilPreparationReminderDays:7},{method:'nursery'});
  assert.deepEqual(Array.from(seasonal.delays.soilPreparation),['À la plantation','Période : août–décembre','Autres périodes · Rappel : 7 jours avant plantation']);
  const source=ctx.fichePresentation({soilPreparationDelay:{min:15,max:15,unit:'day'},soilPreparationReminderDays:7},{method:'nursery'});
  assert.deepEqual(Array.from(source.delays.soilPreparation),['15 jours avant plantation']);
});
