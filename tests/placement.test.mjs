import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState, assessPlacement, getWarnings, getPlanningTags, resolveCrop, validateState, applyAction} from '../lib/domain.mjs';

const TODAY = '2027-01-01';
const crop = (id='a',extra={}) => ({id,name:'Culture A',parentId:null,family:'Famille A',type:'fruit',heightCm:60,exposure:'soleil',cellsNeeded:1,sowingModes:['direct'],sowingMonths:[5],plantingMonths:[5],rotationYears:3,harvestDelay:{min:60,max:80,unit:'day',reference:'sowing'},...extra});
const fixture = (crops=[crop()]) => createInitialState(crops,{settings:{month:'2027-05'},boards:[{id:'b1',name:'Bac 1',bed:1,active:true},{id:'b2',name:'Bac 2',bed:2,active:true}]});
const cycle = (id='old',extra={}) => ({id,cropId:'a',boardId:'b1',cells:[7],method:'direct',quantity:1,plannedStart:'2027-05-01',startPrecision:'half-start',plannedEnd:'2027-09-16',endPrecision:'half-end',actualStart:null,actualEnd:null,cancelled:false,...extra});
const options = extra => ({boardId:'b1',plannedStart:'2027-05-01',startPrecision:'half-start',plannedEnd:'2027-09-16',endPrecision:'half-end',method:'direct',today:TODAY,...extra});

test('Placement previews all 18 anchors, including neighbours across the former seam, without changing state',()=>{
  const state=fixture();state.cycles=[cycle()];const before=structuredClone(state);
  const report=assessPlacement(state,'a',options());
  assert.equal(report.candidates.length,18);
  assert.equal(report.candidates[7].status,'caution');
  assert.ok(report.candidates[7].warnings.some(w=>w.code==='OCCUPATION'));
  assert.ok(report.candidates[10].warnings.some(w=>w.code==='NEIGHBOR_FAMILY'&&w.message.includes('C2')));
  assert.equal(report.candidates[17].status,'ok');
  assert.deepEqual(state,before);
  assert.equal(assessPlacement(state,'a',options({boardId:'b2'})).candidates.every(c=>c.status==='ok'),true);
});

test('Unknown dates and support remain global notes, not artificial conflicts on every square',()=>{
  const state=fixture([crop('a',{needsTrellis:true})]);
  const result=assessPlacement(state,'a',options({plannedStart:null,plannedEnd:null}));
  assert.equal(result.candidates.every(c=>c.status==='ok'),true);
  assert.ok(result.warnings.some(w=>w.code==='START_MISSING'));
  assert.ok(result.warnings.some(w=>w.code==='END_MISSING'));
  assert.ok(result.warnings.some(w=>w.code==='TRELLIS'));
  assert.ok(result.notes.length);
});

test('Real and projected rotations are distinguished and only affect the occupied square',()=>{
  const state=fixture();state.cycles=[cycle('past',{cells:[0],actualStart:'2026-05-10',actualEnd:'2026-09-10'})];
  let result=assessPlacement(state,'a',options());
  assert.ok(result.candidates[0].warnings.some(w=>w.code==='ROTATION'&&/2030/.test(w.message)));
  assert.equal(result.candidates[1].warnings.some(w=>w.code.startsWith('ROTATION')),false);
  state.cycles=[cycle('past',{cells:[0],plannedStart:'2026-05-01',plannedEnd:'2026-09-16'})];
  result=assessPlacement(state,'a',options());
  assert.ok(result.candidates[0].warnings.some(w=>w.code==='ROTATION_PLANNED'));
  state.cycles[0].cancelled=true;
  assert.equal(assessPlacement(state,'a',options()).candidates.every(c=>c.status==='ok'),true);
});

test('Multi-square placement considers the entire occupation window and chooses a usable footprint',()=>{
  const state=fixture([crop('a',{cellsNeeded:4,requiredShape:'square-2x2'})]);
  state.cycles=[cycle('later',{cells:[3,4,5],plannedStart:'2027-07-01'})];
  const candidate=assessPlacement(state,'a',options()).candidates[7];
  assert.deepEqual(candidate.cells,[6,7,9,10]);
  assert.equal(candidate.warnings.some(w=>w.code==='OCCUPATION'),false);
  assert.equal(candidate.cells.includes(7),true);
});

test('Editing excludes the edited culture and a living predecessor is never silently released',()=>{
  const state=fixture();state.cycles=[cycle('self')];
  assert.equal(assessPlacement(state,'a',options({excludeCycleId:'self'})).candidates.every(c=>c.status==='ok'),true);
  state.cycles=[cycle('alive',{cells:[0],plannedStart:'2026-05-01',plannedEnd:'2026-09-01',actualStart:'2026-05-05'})];
  const report=assessPlacement(state,'a',options());
  assert.ok(report.candidates[0].warnings.some(w=>w.code==='AWAITING_END'));
  assert.ok(report.candidates[1].warnings.some(w=>w.code==='NEIGHBOR_FAMILY'));
});

test('An explicit incompatible neighbour is detected in either placement order',()=>{
  const state=fixture([crop('carrot',{name:'Carotte',family:'Apiacées',placementConstraints:['Éloigner navet, céleri-rave et radis noir selon la fiche.']}),crop('turnip',{name:'Navet',family:'Brassicacées'})]);
  state.cycles=[cycle('carrot-present',{cropId:'carrot',cells:[7]})];
  const first=getWarnings(state,cycle('candidate',{cropId:'turnip',cells:[10]}),TODAY);
  assert.ok(first.some(w=>w.code==='NEIGHBOR_ASSOCIATION'&&w.message.includes('Éloigner navet')));
  state.cycles=[cycle('turnip-present',{cropId:'turnip',cells:[7]})];
  const reverse=getWarnings(state,cycle('candidate',{cropId:'carrot',cells:[10]}),TODAY);
  assert.ok(reverse.some(w=>w.code==='NEIGHBOR_ASSOCIATION'));
  assert.equal(getWarnings(state,cycle('candidate',{cropId:'carrot',cells:[10],boardId:'b2'}),TODAY).some(w=>w.code==='NEIGHBOR_ASSOCIATION'),false);
});

test('Association parsing accepts source negatives but not positive advice, negated avoidance, unrelated or out-of-season neighbours',()=>{
  const state=fixture([crop('leek',{name:'Poireau',placementConstraints:['Éloigner ail, oignon et échalote selon la règle d’association du livre.']}),crop('onion',{name:'Oignon',family:'Alliacées'}),crop('salad',{name:'Laitue',family:'Astéracées'})]);
  state.cycles=[cycle('onion-present',{cropId:'onion',cells:[7]})];
  assert.ok(getWarnings(state,cycle('new',{cropId:'leek',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_ASSOCIATION'));
  for(const text of ['Associer avec les oignons.','Ne pas éviter les oignons.','Éviter l’ombre des voisins.']){
    state.crops[0].placementConstraints=[text];
    assert.equal(getWarnings(state,cycle('new',{cropId:'leek',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_ASSOCIATION'),false);
  }
  state.crops[0].placementConstraints=['Éloigner ail, oignon et échalote.'];
  state.cycles[0].cropId='salad';
  assert.equal(getWarnings(state,cycle('new',{cropId:'leek',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_ASSOCIATION'),false);
  state.cycles[0].cropId='onion';state.cycles[0].plannedEnd='2027-04-01';state.cycles[0].plannedStart='2027-01-01';
  assert.equal(getWarnings(state,cycle('new',{cropId:'leek',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_ASSOCIATION'),false);
});

test('Variants retain the generic neighbour restriction and no rule is inferred from a variety name alone',()=>{
  const state=fixture([crop('carrot',{name:'Carotte',family:'Apiacées',placementConstraints:['Éviter les choux et céleris à côtes au feuillage dense.']}),crop('cabbage',{name:'Chou brocoli',family:'Brassicacées'}),crop('variety',{name:'Calabrese',parentId:'cabbage'})]);
  state.cycles=[cycle('present',{cropId:'variety',cells:[7]})];
  assert.ok(getWarnings(state,cycle('new',{cropId:'carrot',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_ASSOCIATION'));
});

test('Shade warning requires an explicit sensitivity and a taller direct southern neighbour',()=>{
  const state=fixture([crop('sun',{name:'Piment et poivron',heightCm:50,placementConstraints:['Voisins bas ; éviter toute ombre portée.']}),crop('tall',{name:'Maïs doux',family:'Poacées',heightCm:200})]);
  state.cycles=[cycle('tall-present',{cropId:'tall',cells:[7]})];
  assert.ok(getWarnings(state,cycle('new',{cropId:'sun',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_SHADE'));
  assert.equal(getWarnings(state,cycle('new',{cropId:'sun',cells:[4]}),TODAY).some(w=>w.code==='NEIGHBOR_SHADE'),false);
  state.crops[1].heightCm=null;
  assert.equal(getWarnings(state,cycle('new',{cropId:'sun',cells:[10]}),TODAY).some(w=>w.code==='NEIGHBOR_SHADE'),false);
});

test('Planning tags respect manual overrides and do not confuse plant layout or harvest order with bed placement',()=>{
  assert.deepEqual(getPlanningTags({layout:'Un plant au centre ; récolter le plant central en premier.'}),[]);
  assert.deepEqual(getPlanningTags({layout:'En triangle ou aux quatre angles, à 30 cm.'}),[]);
  assert.deepEqual(getPlanningTags({placementConstraints:['Centre de planche possible.'],exposure:'ombre tolérée'}),['center','shade']);
  assert.deepEqual(getPlanningTags({layout:'Deux carrés contigus en angle.'}),['corner']);
  assert.deepEqual(getPlanningTags({layout:'Un plant centré.',planningTags:['first','corner']}),['first','corner']);
  assert.deepEqual(getPlanningTags({exposure:'ombre tolérée',planningTags:[]}),[]);
  assert.deepEqual(getPlanningTags({exposure:'soleil et chaleur',planningTags:null}),[]);
});

test('Planning tags validate null and arrays, and a variety can inherit or clear them',()=>{
  const state=fixture([crop('a',{planningTags:['first','shade']}),crop('v',{parentId:'a',planningTags:null})]);
  assert.equal(validateState(state),true);
  assert.deepEqual(getPlanningTags(resolveCrop(state,'v')),['first','shade']);
  state.crops[1].planningTags=[];
  assert.deepEqual(getPlanningTags(resolveCrop(state,'v')),[]);
  state.crops[1].planningTags=['impossible'];
  assert.throws(()=>validateState(state),/Repères de planification/);
});

test('Placement cautions remain overridable instead of creating new save prohibitions',()=>{
  const state=fixture();state.cycles=[cycle('already')];
  const updated=applyAction(state,{type:'saveCycle',data:{...cycle('ignored'),id:undefined,startPrecision:'month',plannedEnd:'2027-09-01',endPrecision:'month'}},TODAY);
  assert.equal(updated.cycles.length,2);
});

test('Separate seasons create neither occupation nor neighbour conflicts in either chronological order',()=>{
  const state=fixture([crop('a',{heightCm:40,placementConstraints:['Éviter toute ombre portée.']}),crop('b',{name:'Culture B',heightCm:200})]);
  const early=cycle('early',{cells:[10],plannedStart:'2027-02-15',startPrecision:'day',plannedEnd:'2027-04-30',endPrecision:'day'});
  const late=cycle('late',{cropId:'b',cells:[7],plannedStart:'2027-10-15',startPrecision:'day',plannedEnd:'2028-03-15',endPrecision:'day'});
  const spatial=w=>w.code==='OCCUPATION'||w.code.startsWith('NEIGHBOR')||w.code==='TIMING_UNCERTAIN';
  state.cycles=[late];assert.equal(getWarnings(state,early,TODAY).some(spatial),false);
  state.cycles=[early];assert.equal(getWarnings(state,late,TODAY).some(spatial),false);
  late.cells=[10];state.cycles=[late];assert.equal(getWarnings(state,early,TODAY).some(spatial),false);
});

test('An overlapping later reservation is dated and distinguished from a neighbour present at planting',()=>{
  const state=fixture([crop('a',{heightCm:40,placementConstraints:['Éviter toute ombre portée.']}),crop('b',{name:'Culture B',heightCm:200})]);
  const incoming=cycle('incoming',{cells:[10],plannedStart:'2027-02-15',startPrecision:'day',plannedEnd:'2027-11-01',endPrecision:'month'});
  const future=cycle('future',{cropId:'b',cells:[10],plannedStart:'2027-11-15',startPrecision:'day',plannedEnd:'2028-03-15',endPrecision:'day'});
  state.cycles=[future];let warnings=getWarnings(state,incoming,TODAY),occupation=warnings.find(w=>w.code==='OCCUPATION');
  assert.equal(occupation.temporalRelation,'future');assert.equal(occupation.relatedStart,'2027-11-15');assert.equal(occupation.candidateEnd,'2027-11-30');
  assert.match(occupation.message,/Carré réservé.*15 novembre 2027/);assert.match(occupation.message,/fin d’occupation.*novembre 2027/);
  state.cycles[0].cells=[7];warnings=getWarnings(state,incoming,TODAY);
  for(const code of ['NEIGHBOR_FAMILY','NEIGHBOR_SHADE']){const warning=warnings.find(w=>w.code===code);assert.equal(warning.temporalRelation,'future');assert.match(warning.message,/prévu à partir du 15 novembre 2027/);}
});

test('An unknown end on an unstarted forecast is uncertainty, not proof of a later occupation or neighbour conflict',()=>{
  const state=fixture([crop('a',{heightCm:40,placementConstraints:['Éviter toute ombre portée.']}),crop('b',{name:'Culture B',heightCm:200})]);
  const incoming=cycle('incoming',{cells:[10],plannedStart:'2027-02-15',startPrecision:'day',plannedEnd:null});
  state.cycles=[cycle('future',{cropId:'b',cells:[10],plannedStart:'2027-11-15',startPrecision:'day',plannedEnd:'2028-03-15',endPrecision:'day'})];
  const before=structuredClone(state);
  for(const cell of [10,7]){
    state.cycles[0].cells=[cell];const warnings=getWarnings(state,incoming,TODAY);
    assert.equal(warnings.some(w=>w.code==='OCCUPATION'||w.code.startsWith('NEIGHBOR')),false);
    const note=warnings.find(w=>w.code==='TIMING_UNCERTAIN');assert.equal(note.temporalRelation,'future');assert.equal(note.level,'info');assert.equal(note.candidateEnd,null);
    assert.match(note.message,/présence simultanée n’est pas établie/);
  }
  state.cycles[0].cells=[10];assert.deepEqual(state,before);
  const actual={...incoming,actualStart:'2027-02-15'};
  assert.ok(getWarnings(state,actual,TODAY).some(w=>w.code==='OCCUPATION'));
});

test('A previous forecast without an end stays uncertain, but an unclosed actual crop still protects its square',()=>{
  const state=fixture();const incoming=cycle('incoming',{cells:[10],plannedStart:'2027-10-15',startPrecision:'day',plannedEnd:'2028-03-15',endPrecision:'day'});
  state.cycles=[cycle('previous',{cells:[10],plannedStart:'2027-02-15',startPrecision:'day',plannedEnd:null})];
  let warnings=getWarnings(state,incoming,TODAY);assert.equal(warnings.some(w=>w.code==='OCCUPATION'),false);
  assert.equal(warnings.find(w=>w.code==='TIMING_UNCERTAIN').temporalRelation,'previous');
  state.cycles[0].actualSoilPreparation='2027-02-01';warnings=getWarnings(state,incoming,TODAY);assert.ok(warnings.some(w=>w.code==='OCCUPATION'));assert.equal(warnings.some(w=>w.code==='TIMING_UNCERTAIN'),false);
  state.cycles[0].actualStart='2027-02-15';state.cycles[0].plannedEnd='2027-05-01';state.cycles[0].endPrecision='month';
  assert.ok(getWarnings(state,incoming,'2027-09-01').some(w=>w.code==='AWAITING_END'));
});
