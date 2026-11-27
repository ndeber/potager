import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  createPlanningContext, calculatedCycleRange, periodBounds, planningDate, suggestCycleDefaults, suggestPlacementCells, resolveCrop, effectiveEvents,
  assessPlacement, getWarnings, getPlanningTags, getPlanningProfile, getHeightProfiles, PLACEMENT_WARNING_CODES, createInitialState, applyAction, projectMonth, buildSummary,
} from '../lib/domain.mjs';
import { createCalendarView } from '../public/calendar-view.mjs';
import { renderPlantLayout } from '../public/plant-layout.mjs';
import { placementConflictEdges } from '../public/placement-view.mjs';
import { isPlannedGroundMonth } from '../public/crop-square-view.mjs';
import { cropPhoto } from '../public/crop-photos.mjs';

// Exercise the actual form handlers with an isolated, minimal DOM. No server,
// browser profile or personal garden is read or written by these tests.
const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8')
  .replace(/^import[^\n]+\n/gm, '').split("window.addEventListener('hashchange'")[0];
const TODAY = '2026-11-16';

function fixture() {
  const common = {
    parentId: null, cellsNeeded: 1, sowingModes: ['direct'], sowingMonths: [1,2,3,4,5,6,7,8,9,10,11,12],
    plantingMonths: [1,2,3,4,5,6,7,8,9,10,11,12], occupancyReference: 'planting',
    occupancyDaysMin: 30, occupancyDaysMax: 40, harvestDelay: {min:30,max:40,unit:'day',reference:'planting'},
    planningDefaults: { quantityPerSquare: 1, method: 'direct' },
  };
  let state = createInitialState([
    { ...common, id: 'radish', name: 'Radis', family: 'Brassicacées', type: 'racine', rotationYears: 3 },
    { ...common, id: 'courgette', name: 'Courgette', family: 'Cucurbitacées', type: 'fruit',
      cellsNeeded: 4, requiredShape: 'square-2x2', sowingModes: ['nursery'], nurseryDays: 30,
      planningDefaults: { quantityPerFootprint: 1, method: 'nursery' } },
  ], {
    settings: { month: '2027-05' },
    boards: Array.from({ length: 6 }, (_, i) => ({ id: `b${i+1}`, bed: i+1, name: `Bac ${i+1}`, active: i < 2 })),
  });
  state = applyAction(state, { type: 'recordPastCulture', data: {
    cropId: 'radish', boardId: 'b1', cells: [0], method: 'direct', quantity: 1,
    actualStart: '2026-05-13', actualEnd: '2026-06-02', notes: 'Historique à conserver',
  } }, TODAY);
  state = applyAction(state, { type: 'saveCycle', data: {
    cropId: 'radish', boardId: 'b1', cells: [8], method: 'direct', quantity: 1,
    plannedStart: '2027-05-01', startPrecision: 'month',
    plannedEnd: '2027-06-01', endPrecision: 'month',
  } }, TODAY);
  return state;
}

function semisFixture(sowMonth='2027-04',plantMonth='2027-05') {
  let state=fixture();state.cycles=[];state.lots=[];state.events=[];
  state=applyAction(state,{type:'saveLot',data:{cropId:'courgette',name:'Série partagée',plannedSow:sowMonth+'-01',plannedSowPrecision:'month',quantityPlanned:2}},TODAY);
  const shared=state.lots.at(-1).id;
  for(const [boardId,cells]of [['b1',[0,1,3,4]],['b2',[9,10,12,13]]])state=applyAction(state,{type:'saveCycle',data:{cropId:'courgette',boardId,cells,method:'nursery',quantity:1,lotId:shared,plannedStart:plantMonth+'-01',startPrecision:'month',plannedEnd:'2027-09-01',endPrecision:'month'}},TODAY);
  state=applyAction(state,{type:'saveLot',data:{cropId:'courgette',name:'Série en réserve',plannedSow:sowMonth+'-01',plannedSowPrecision:'month',quantityPlanned:3}},TODAY);
  return state;
}

function taskGroup(html,type) {
  const start=html.indexOf(`<section class="task-kind-group task-kind-${type}"`);
  assert.ok(start>=0,`the ${type} monthly group is present`);
  return html.slice(start,html.indexOf('</section>',start)+10);
}

function overviewMonth(ui,month) {
  const button=ui.nodes.get('app').children.find(node=>node.dataset.overviewMonth===month);
  assert.ok(button,`the ${month} overview is present`);
  const counts=Object.fromEntries([...button.innerHTML.matchAll(/<[^>]+data-task-count="([^"]+)"[^>]*data-count="(\d+)"[^>]*>/g)].map(match=>[match[1],Number(match[2])]));
  return {button,counts};
}

function makeHarness(initial = fixture(), options = {}) {
  const nodes = new Map(), errors = [], saved = [], planRequests = [];
  const attributes = text => Object.fromEntries([...text.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(m => [m[1], m[2] ?? true]));
  const dataKey = name => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  class Element {
    constructor(attrs = {}) {
      Object.assign(this, { id: attrs.id, name: attrs.name, type: attrs.type, value: attrs.value ?? '',
        checked: 'checked' in attrs, disabled: 'disabled' in attrs, required: 'required' in attrs,
        readOnly: 'readonly' in attrs, min: attrs.min, max: attrs.max, attrs,
        children: [], regions: [], elements: {}, listeners: {}, dataset: {}, open: 'open' in attrs, textContent: '' });
      for (const [name, value] of Object.entries(attrs)) if (name.startsWith('data-')) this.dataset[dataKey(name.slice(5))] = value;
      this.classList = { add() {}, remove() {}, toggle() {} };
    }
    set innerHTML(html) {
      // Replacing a region removes its former id nodes, notably the explicit
      // warning confirmation checkbox that must not survive a changed choice.
      for (const [id, node] of nodes) if (node.container === this) nodes.delete(id);
      this.html = html; this.children = []; this.regions = []; this.elements = {};
      for (const match of html.matchAll(/<(input|select|textarea|button)\b([^>]*)(?:>([\s\S]*?)<\/\1>|\/?\s*>)/g)) {
        const attrs = attributes(match[2]), node = new Element(attrs); node.container = this; node.sourceOffset = match.index;
        node.html = match[3] || ''; node.textContent = node.html.replace(/<[^>]*>/g, '');
        if (match[1] === 'select') {
          const options = [...(match[3] || '').matchAll(/<option\b([^>]*)>([^<]*)/g)].map(option => ({ attrs: attributes(option[1]), text: option[2] }));
          node.options = options.map(option => ({ value: option.attrs.value ?? option.text, disabled: 'disabled' in option.attrs }));
          const selected = options.find(option => 'selected' in option.attrs) || options[0];
          node.value = selected?.attrs.value ?? selected?.text ?? '';
        }
        if (match[1] === 'textarea') node.value = match[3] || '';
        this.children.push(node); if (attrs.id) nodes.set(attrs.id, node); if (attrs.name) this.elements[attrs.name] = node;
      }
      // Occupied squares are semantic articles containing independent buttons.
      // Keep the live button objects so the tests exercise their actual handlers
      // after the asynchronous grid replacement, not handlers on a fake wrapper.
      for (const match of html.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article>/g)) {
        const attrs = attributes(match[1]);
        if (!/\bgarden-cell\b/.test(attrs.class || '')) continue;
        const node = new Element(attrs); node.container = this; node.html = match[2];
        node.children = this.children.filter(child => child.sourceOffset > match.index && child.sourceOffset < match.index + match[0].length);
        this.regions.push(node);
      }
      for (const match of html.matchAll(/<(?:div|section|details|small)\b([^>]*\bid="[^"]+"[^>]*)>/g)) {
        const node = new Element(attributes(match[1])); node.container = this; nodes.set(node.id, node);
      }
      for (const match of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)) {
        const node = new Element(attributes(match[1])); node.innerHTML = match[2]; node.container = this; nodes.set(node.id, node);
      }
    }
    get innerHTML() { return this.html || ''; }
    querySelector(selector) {
      if (selector.startsWith('#')) return nodes.get(selector.slice(1)) || null;
      if (selector === '.dialog-head' && this.innerHTML.includes('dialog-head')) return this;
      const actionMatch = selector.match(/^\[data-action="([^"]+)"\]$/);
      if (actionMatch) return this.children.find(node => node.dataset.action === actionMatch[1]) || null;
      if (selector === '[type=submit]') return this.children.find(node => node.type === 'submit') || null;
      if (selector === '.form-error') return new Element();
      return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
      if (selector === 'input,select') return this.children.filter(node => node.name);
      if (selector === '[data-cell]:not([data-action])') return this.children.filter(node => 'cell' in node.dataset && !node.dataset.action);
      const namedInput = selector.match(/^input\[name=(?:"([^"]+)"|([^\]]+))\]$/);
      if (namedInput) return this.children.filter(node => node.name === (namedInput[1] || namedInput[2]));
      const match = selector.match(/^\[data-([\w-]+)\]$/);
      return match ? this.children.filter(node => dataKey(match[1]) in node.dataset) : [];
    }
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    insertAdjacentHTML(position, html) {
      assert.equal(position, 'beforebegin');
      const region = new Element(); region.innerHTML = html;
      for (const node of region.children) { node.container = this.container; this.container.children.push(node); }
    }
    async change(value) {
      this.value = value;
      if (this.type === 'radio') for (const sibling of this.container.children) if (sibling.type === 'radio' && sibling.name === this.name) sibling.checked = sibling === this;
      await this.onchange?.({ target: this }); for (const fn of this.listeners.change || []) await fn({ target: this });
    }
    async click() { const event = { target: this, currentTarget: this, preventDefault() {} }; await this.onclick?.(event); for (const fn of this.listeners.click || []) await fn(event); }
    showModal() { this.open = true; } close() { this.open = false; }
    focus() {} scrollIntoView() {} setSelectionRange() {}
  }
  for (const id of ['app', 'dialog', 'toast']) nodes.set(id, new Element({ id }));
  const document = {
    querySelector: selector => selector.startsWith('#') ? nodes.get(selector.slice(1)) || null : nodes.get('app').querySelector(selector),
    // The server projection replaces the grid after the first page render. Its
    // live controls must supersede the initial controls in this minimal DOM.
    querySelectorAll: selector => selector.startsWith('[data-cell]')&&nodes.get('plan-grid')?.html!==undefined ? nodes.get('plan-grid').querySelectorAll(selector) : nodes.get('app').querySelectorAll(selector),
    getElementById: id => nodes.get(id) || null,
  };
  class FormData {
    constructor(form) { this.fields = form.children.filter(node => node.name && !node.disabled && (!['checkbox','radio'].includes(node.type) || node.checked)); }
    get(name) { const value = this.fields.find(node => node.name === name)?.value; return value == null ? null : String(value); }
    getAll(name) { return this.fields.filter(node => node.name === name).map(node => String(node.value)); }
    has(name) { return this.fields.some(node => node.name === name); }
  }
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [`${TODAY}T12:00:00Z`])); } }
  const context = vm.createContext({
    document, location: { hash: '#plan' }, window: {}, URL, Intl, Date: FixedDate, Map, Set, structuredClone,
    createPlanningContext, calculatedCycleRange, periodBounds, planningDate, suggestCycleDefaults, suggestPlacementCells, resolveCrop, effectiveEvents, assessPlacement, getWarnings, getPlanningTags, getPlanningProfile, getHeightProfiles, PLACEMENT_WARNING_CODES, buildSummary,
    createCalendarView, renderPlantLayout, placementConflictEdges, isPlannedGroundMonth, cropPhoto:options.cropPhoto||cropPhoto, FormData, setTimeout: () => 0, clearTimeout() {}, confirm: () => true,
    fixture: structuredClone(initial), errors, saved,
    saveAction: (state, type, data, id) => applyAction(state, { type, data, ...(id ? { id } : {}) }, TODAY),
    fetch() { throw Error('UI fixture must not contact a server'); },
  });
  const run = code => vm.runInContext(code, context);
  run(source);
  const actualRender = run('render');
  let pendingRender = Promise.resolve();
  context.scheduleRender = () => pendingRender = actualRender();
  context.readPlan = async path => {
    const url = new URL(path, 'http://fixture.invalid');
    assert.equal(url.pathname, '/api/plan', 'the plan fixture cannot request other APIs');
    const request = Object.fromEntries(url.searchParams); planRequests.push(request);
    return projectMonth(run('state'), request.boardId, request.month, request.mode, TODAY);
  };
  run("state=fixture; month='2027-05'; boardId='b1'; selectedCell=null; summary={tasks:[],warnings:[]}; render=async()=>{}; navigate=()=>{}; notify=(message,isError)=>{if(isError)errors.push(message);}; formError=message=>errors.push(message); action=async(type,data,id)=>{const next=saveAction(state,type,data,id);saved.push({type,data,id});state=next;return next;};");
  const plain = value => structuredClone(value);
  return {
    run, nodes, errors, saved, plain, planRequests,
    renderPage: async () => { run('api=readPlan;render=scheduleRender;'); await context.scheduleRender(); },
    finishRender: () => pendingRender,
    gardenCell: index => {
      const grid = nodes.get('plan-grid');
      return grid.regions.find(node => node.attrs['aria-label']?.startsWith(`Carré ${run(`cellName(${index})`)} :`)) || grid.children.find(node => node.dataset.cell === String(index) && !node.dataset.action);
    },
    state: () => plain(run('state')),
    form: () => nodes.get('placement-form'),
    mapCell: index => nodes.get('placement-map').children.find(node => node.dataset.placementAnchor === String(index)),
    bac: id => nodes.get('planning-bac-picker').children.find(node => node.dataset.planningBac === id),
    submit: async form => form.onsubmit({ preventDefault() {}, target: form }),
    openLegacyPlacement(cropId = 'radish') {
      context.requestedCrop = cropId; run("placementDialog(null,false,{cropId:requestedCrop,boardId:'b1',chooseBest:true})");
    },
  };
}

function cultureFixture() {
  const state=fixture();state.cycles=[];state.events=[];state.lots=[];
  for(const crop of state.crops){crop.soilPreparationDelay={min:7,max:7,unit:'day',reference:'planting'};crop.planningDurations={nurseryDays:crop.id==='courgette'?30:0,harvestDays:30,soilPreparationDays:7};crop.cultureGuide={soilPreparation:'Ameublir la terre et enlever les racines.'};crop.layout='Au centre du carré.';}
  return state;
}

function protocolFixture(protocol) {
  const initial=cultureFixture(),crop=initial.crops[0];
  Object.assign(crop,{name:protocol==='endive-forcing'?'Endive':'Ail des ours',cultivationProtocol:protocol,planningDurations:{soilPreparationDays:7}});
  if(protocol==='endive-forcing')Object.assign(crop,{rootLiftDelay:{min:5,max:6,unit:'month',reference:'sowing'},forcingHarvestDelay:{min:30,max:40,unit:'day',reference:'forcing'},harvestPlan:{kind:'single',basis:'source'}});
  else Object.assign(crop,{harvestDelay:null,perennial:true,harvestMonths:[3,4,5],firstHarvestSpringAfterSowing:2,harvestPlan:{kind:'perennial',basis:'source'}});
  return applyAction(initial,{type:'recordPastCulture',data:{cropId:'radish',boardId:'b1',cells:[17],method:'direct',quantity:12,actualStart:protocol==='endive-forcing'?'2026-05-15':'2024-10-15'}},TODAY);
}

test('Endive roots free the square while forcing remains editable and its harvest is rectifiable',async()=>{
  const initial=protocolFixture('endive-forcing'),id=initial.cycles.at(-1).id,ui=makeHarness(initial);
  ui.run(`openCulture('${id}')`);await ui.renderPage();
  assert.match(ui.nodes.get('app').innerHTML,/Arrachage des racines/);
  assert.match(ui.nodes.get('app').innerHTML,/Déclarer une récolte totale nulle/);
  await cultureButton(ui,'culture-event',{type:'rootLift'}).click();
  let form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.value,TODAY);assert.equal(form.elements.quantity.required,true);
  form.elements.date.value='2026-10-01';form.elements.quantity.value='12';await ui.submit(form);await ui.finishRender();
  assert.equal(ui.errors.length,0);assert.equal(ui.state().cycles.at(-1).actualEnd,'2026-10-01');
  assert.match(ui.nodes.get('app').innerHTML,/Le carré est libéré/);assert.match(ui.nodes.get('app').innerHTML,/Racines hors bac/);
  const planned=ui.nodes.get('forcing-plan-form');assert.ok(planned);planned.elements.plannedStart.value='2026-12-01';planned.elements.location.value='Caisse à la cave';
  await ui.submit(planned);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.at(-1).forcing.plannedStart,'2026-12-01');
  assert.match(ui.nodes.get('app').innerHTML,/31 déc\. 2026/);
  await cultureButton(ui,'culture-event',{type:'forcingStart'}).click();form=ui.nodes.get('culture-event-form');
  assert.equal(form.elements.date.min,'2026-10-01');assert.equal(form.elements.location.value,'Caisse à la cave');
  form.elements.date.value='2026-10-10';form.elements.quantity.value='10';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.at(-1).forcing.actualStart,'2026-10-10');
  await cultureButton(ui,'culture-event',{type:'forcingHarvest'}).click();form=ui.nodes.get('culture-event-form');
  assert.match(ui.nodes.get('dialog').innerHTML,/Hors bac/);assert.equal(form.elements.date.min,'2026-10-10');
  form.elements.harvestType.value='total';form.elements.quantity.value='2';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.at(-1).forcing.actualEnd,TODAY);assert.equal(ui.state().cycles.at(-1).actualEnd,'2026-10-01');
  const original=ui.state().events.find(ev=>ev.type==='forcingHarvest');
  await cultureButton(ui,'culture-rectify',{id:original.id}).click();form=ui.nodes.get('culture-event-form');
  form.elements.harvestType.value='partial';form.elements.reason.value='Il reste des chicons.';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.at(-1).forcing.actualEnd,null);assert.deepEqual(ui.state().events.find(ev=>ev.id===original.id),original);
  assert.equal(ui.state().cycles.at(-1).actualEnd,'2026-10-01');
  ui.run("location.hash='#semis';month='2026-11';semisBoardFilter='all';");await ui.renderPage();
  assert.match(ui.nodes.get('app').innerHTML,/Chicons récoltés|Récolte des chicons/);assert.match(ui.nodes.get('app').innerHTML,/Hors bac/);
});

test('Wild garlic records observed milestones without counts before allowing a seasonal harvest',async()=>{
  const initial=protocolFixture('wild-garlic'),id=initial.cycles.at(-1).id,ui=makeHarness(initial);
  ui.run(`openCulture('${id}')`);await ui.renderPage();
  assert.match(ui.nodes.get('app').innerHTML,/Prévision conditionnelle/);
  assert.equal(ui.nodes.get('app').children.filter(node=>node.dataset.action==='culture-event'&&['harvest','establishment'].includes(node.dataset.type)).length,0);
  await cultureButton(ui,'culture-event',{type:'emergence'}).click();let form=ui.nodes.get('culture-event-form');
  assert.equal(form.elements.quantity,undefined);form.elements.date.value='2025-03-15';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  await cultureButton(ui,'culture-event',{type:'establishment'}).click();form=ui.nodes.get('culture-event-form');
  assert.equal(form.elements.date.min,'2025-03-15');assert.equal(form.elements.quantity,undefined);form.elements.date.value='2026-04-15';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/Prévision conditionnelle/);assert.ok(cultureButton(ui,'culture-event',{type:'harvest'}));
  assert.equal(ui.state().cycles.at(-1).actualEnd,null);
  assert.equal(ui.state().events.filter(ev=>['emergence','establishment'].includes(ev.type)).length,2);
});

test('A late root lifting explains the forcing conflict and lets the user correct its manual date',async()=>{
  let initial=protocolFixture('endive-forcing');const id=initial.cycles.at(-1).id;
  initial=applyAction(initial,{type:'planForcing',data:{cycleId:id,plannedStart:'2026-10-20',location:'Caisse à la cave'}},'2026-09-01');
  initial=applyAction(initial,{type:'recordEvent',data:{cycleId:id,type:'rootLift',date:'2026-11-01',quantity:12}},TODAY);
  const originalFacts=structuredClone(initial.events),ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();
  let html=ui.nodes.get('app').innerHTML,form=ui.nodes.get('forcing-plan-form');
  assert.match(html,/role="alert"[^>]*>Le début de forçage choisi précède l’arrachage réalisé/);
  assert.match(html,/À recalculer après correction du forçage/);assert.doesNotMatch(html,/Aucun délai exploitable/);
  assert.equal(form.elements.plannedStart.value,'2026-10-20');assert.equal(form.elements.plannedStart.disabled,false);
  assert.equal(ui.run('cultureDefaults(cultureDraft).forcingHarvestDate'),null);
  form.elements.plannedStart.value='2026-12-01';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.at(-1).forcing.plannedStart,'2026-12-01');assert.equal(ui.run('cultureDefaults(cultureDraft).forcingHarvestDate'),'2026-12-31');
  html=ui.nodes.get('app').innerHTML;assert.doesNotMatch(html,/forcing-conflict|Prévision à corriger/);assert.match(html,/31 déc\. 2026/);
  assert.deepEqual(ui.state().events,originalFacts,'fixing the forcing forecast preserves the actual root lifting and all history');
});

test('An endive lost before root lifting records a dated zero harvest and never opens a forcing lot',async()=>{
  const initial=protocolFixture('endive-forcing'),id=initial.cycles.at(-1).id,ui=makeHarness(initial);
  ui.run(`openCulture('${id}')`);await ui.renderPage();await cultureButton(ui,'culture-event',{type:'harvest'}).click();
  const form=ui.nodes.get('culture-event-form');assert.equal(form.elements.harvestType.value,'total');assert.equal(form.elements.quantity.value,'0');assert.equal(form.elements.note.required,true);
  form.elements.note.value='Racines rongées, culture retirée.';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.at(-1).actualEnd,TODAY);assert.match(ui.nodes.get('app').innerHTML,/Récolte totale nulle/);
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/forcing-plan-form|data-type="forcingStart"|data-type="rootLift"/);
  ui.run("location.hash='#semis';month='2026-11';");await ui.renderPage();
  const cal=ui.plain(ui.run('semisCalendar()'));
  assert.equal([...cal.entries,...cal.unknown].filter(item=>item.type.startsWith('forcing')).length,0);
  assert.ok(cal.entries.some(item=>item.type==='harvest'&&item.kind==='actual'&&item.quantity===0));
});

test('Mesclun keeps seed counting optional and displays a series with all its botanical families',async()=>{
  const initial=cultureFixture();Object.assign(initial.crops[0],{name:'Mesclun Crétois',quantityKind:'area',botanicalFamilies:['Astéracées','Brassicacées','Chénopodiacées']});
  const ui=makeHarness(initial);ui.run("openCulture({cropId:'radish',boardId:'b1',cells:[0]})");await ui.renderPage();
  assert.match(ui.nodes.get('app').innerHTML,/Astéracées \/ Brassicacées \/ Chénopodiacées/);assert.match(ui.nodes.get('app').innerHTML,/Une série semée par carré/);
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/1 plant|1 graine/);
});

test('A reference fiche opens its existing varieties and cannot start its own forecast',()=>{
  const initial=cultureFixture();initial.crops.push({id:'reference',name:'Courges',family:'Cucurbitacées',planningRole:'reference',referenceCropIds:['courgette']});
  const ui=makeHarness(initial);ui.run("openCulture({cropId:'reference'})");
  const html=ui.nodes.get('dialog').innerHTML;assert.match(html,/Fiche de référence/);assert.match(html,/Choisir une culture précise/);
  assert.match(html,/data-action="place-crop"[^>]*data-id="courgette"/);assert.doesNotMatch(html,/data-action="place-crop"[^>]*data-id="reference"/);
  assert.equal(ui.run('cultureDraft'),null);assert.equal(ui.saved.length,0);
});

test('The assisted culture selector carries an exact large rectangle into every selected square',async()=>{
  const initial=cultureFixture();Object.assign(initial.crops[1],{cellsNeeded:9,requiredShape:'rectangle',footprintRows:3,footprintColumns:3,density:'1 pied sur 9 carrés'});
  const ui=makeHarness(initial);ui.run("openCulture({cropId:'courgette',boardId:'b1',cells:[17]})");await ui.renderPage();
  const cells=ui.plain(ui.run('cultureDraft.cells'));
  assert.equal(cells.length,9);assert.equal(new Set(cells.map(cell=>Math.floor(cell/3))).size,3);assert.equal(new Set(cells.map(cell=>cell%3)).size,3);
  assert.match(ui.nodes.get('app').innerHTML,/120 × 120 cm · 9 carrés réunis/);
  assert.equal(ui.nodes.get('app').children.filter(node=>node.dataset.cultureCell!==undefined&&node.attrs['aria-pressed']==='true').length,9);
});

function cultureButton(ui,action,{id,type}={}) {
  const button=ui.nodes.get('app').children.find(node=>node.dataset.action===action&&(!id||node.dataset.id===id)&&(!type||node.dataset.type===type));
  assert.ok(button,`the ${action}${type?' '+type:''} control exists`);return button;
}

function cultureMethods(ui) {
  return ui.nodes.get('app').children.filter(node=>node.type==='radio'&&node.name==='cultureMethod');
}

function cultureSave(ui) {
  const page=ui.nodes.get('app'),buttons=page.children.filter(node=>node.dataset.action==='culture-save');
  assert.equal(buttons.length,1,'one save control serves the entire Culture page');
  assert.equal(buttons[0].textContent,'Enregistrer');
  assert.match(page.innerHTML,/<footer class="culture-page-footer">[^]*data-action="culture-save"[^]*<\/footer>\s*<\/article>/);
  assert.ok(page.innerHTML.indexOf('<footer class="culture-page-footer">')>page.innerHTML.indexOf('<section class="culture-history'),'save remains after the history, outside the folded placement section');
  assert.doesNotMatch(page.innerHTML,/culture-placement-footer|Fin d’occupation prévue|Enregistrer la date de plantation/);
  return buttons[0];
}

test('Planning from a fiche saves the culture and returns to the chosen bac',async()=>{
  const ui=makeHarness(cultureFixture()),before=ui.state();
  ui.run("cropDetail('radish')");
  await ui.nodes.get('dialog').children.find(node=>node.dataset.action==='place-crop').click();
  await ui.renderPage();
  assert.equal(ui.run('view'),'culture');assert.equal(ui.run('cultureDraft.cropId'),'radish');
  assert.deepEqual(ui.plain(ui.run('cultureDraft.cells')),[]);
  assert.equal(ui.nodes.get('culture-placement').open,true);
  assert.match(ui.nodes.get('app').innerHTML,/Emplacement à choisir/);
  assert.equal(cultureSave(ui).disabled,true,'saving the culture requires an emplacement');
  assert.deepEqual(ui.state(),before);
  await ui.nodes.get('app').children.find(node=>node.dataset.cultureBac==='b2').click();await ui.finishRender();
  await ui.nodes.get('app').children.find(node=>node.dataset.cultureCell==='17').click();await ui.finishRender();
  assert.match(ui.nodes.get('app').innerHTML,/Aucun conflit détecté/);
  await cultureSave(ui).click();await ui.finishRender();
  const saved=ui.state().cycles.at(-1);
  assert.equal(saved.boardId,'b2');assert.deepEqual(saved.cells,[17]);assert.equal(saved.cropId,'radish');
  assert.equal(saved.startPrecision,'day');assert.equal(saved.plannedStart,'2027-05-15');
  assert.equal(ui.run('view'),'plan');assert.equal(ui.run('cultureDraft'),null);
  assert.equal(ui.nodes.get('dialog').open,false);
  assert.equal(ui.saved.length,1);assert.equal(ui.saved[0].type,'saveCycle');
  ui.run(`openCulture('${saved.id}')`);await ui.renderPage();
  await cultureButton(ui,'crop-detail').click();
  assert.equal(ui.nodes.get('dialog').open,true);assert.match(ui.nodes.get('dialog').innerHTML,/Radis/);
  assert.equal(ui.run('cultureDraft.id'),saved.id,'opening the fiche preserves this particular culture');
});

test('An empty garden square opens the variety picker and carries that square into the same Culture workspace',async()=>{
  const ui=makeHarness(cultureFixture());await ui.renderPage();
  await ui.gardenCell(17).click();await ui.finishRender();
  assert.match(ui.nodes.get('dialog').innerHTML,/Choisir une variété/);
  const search=ui.nodes.get('variety-picker-search');search.value='radis';search.oninput();
  const list=ui.nodes.get('variety-picker-list');
  assert.match(list.innerHTML,/Radis/);assert.doesNotMatch(list.innerHTML,/Courgette/);
  await list.children.find(node=>node.dataset.action==='place-crop').click();await ui.renderPage();
  assert.equal(ui.run('view'),'culture');assert.equal(ui.run('cultureDraft.cropId'),'radish');
  assert.deepEqual(ui.plain(ui.run('cultureDraft.cells')),[17]);
  assert.equal(ui.run('cultureDraft.boardId'),'b1');assert.equal(ui.nodes.get('culture-placement').open,false);
  assert.equal(ui.saved.length,0,'choosing a variety and square is still a draft');
  const save=cultureSave(ui);assert.equal(save.disabled,false);
  await save.click();await ui.finishRender();
  assert.equal(ui.saved.length,1);assert.deepEqual(ui.state().cycles.at(-1).cells,[17]);
  assert.equal(ui.run('view'),'plan');assert.equal(ui.run('cultureDraft'),null);
});

test('A new current-month forecast starts no earlier than today, and Annuler discards drafts without writing',async()=>{
  const ui=makeHarness(),before=ui.state();
  ui.run("month='2026-11';openCulture({cropId:'radish',boardId:'b2',cells:[17]})");await ui.renderPage();
  assert.equal(ui.nodes.get('culture-plant-date').value,TODAY);assert.equal(ui.nodes.get('culture-plant-date').min,TODAY);
  await ui.nodes.get('culture-plant-date').change('2026-11-20');await ui.finishRender();
  const cancel=cultureButton(ui,'culture-discard');assert.equal(cancel.textContent,'Annuler');await cancel.click();
  assert.equal(ui.run('cultureDraft'),null);assert.deepEqual(ui.state(),before);assert.deepEqual(ui.saved,[]);
  const id=before.cycles[1].id;ui.run(`openCulture('${id}')`);await ui.renderPage();
  await ui.nodes.get('culture-plant-date').change('2027-06-22');await ui.finishRender();
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/Annuler cette prévision|data-action="culture-cancel"/);
  await cultureButton(ui,'culture-discard').click();
  assert.equal(ui.run('cultureDraft'),null);assert.deepEqual(ui.state(),before);assert.deepEqual(ui.saved,[]);
});

test('The Culture placement map explains a prior-crop warning and requires an explicit override before saving',async()=>{
  const ui=makeHarness(),before=ui.state();ui.run("openCulture({cropId:'radish',boardId:'b1',cells:[0]})");await ui.renderPage();
  assert.match(ui.nodes.get('app').innerHTML,/rotation|retour|2030/i);
  assert.ok(ui.nodes.get('culture-placement-override'));
  await cultureButton(ui,'culture-save').click();
  assert.match(ui.errors.at(-1),/avertissements de placement/);assert.deepEqual(ui.state(),before);
  assert.equal(ui.nodes.get('culture-placement').open,true);
  ui.nodes.get('culture-placement-override').checked=true;
  await cultureButton(ui,'culture-save').click();await ui.finishRender();
  assert.equal(ui.saved.length,1);assert.deepEqual(ui.state().cycles.at(-1).cells,[0]);
  assert.deepEqual(ui.state().cycles[0],before.cycles[0],'accepting a warning never rewrites the old culture');
  assert.deepEqual(ui.state().events,before.events);
});

test('An exact planting date recalculates the fiche tasks, and the Semis or Plant choice controls sowing',async()=>{
  const ui=makeHarness(cultureFixture());ui.run("openCulture({cropId:'courgette',boardId:'b1',cells:[0]})");await ui.renderPage();
  const before=ui.plain(ui.run('cultureDefaults(cultureDraft)'));
  assert.match(ui.nodes.get('app').innerHTML,/>Semis<\/h3>/);
  assert.deepEqual(cultureMethods(ui).map(input=>input.value),['nursery','purchased'],'the fiche offers its supported growing methods and bought plants');
  assert.equal(cultureMethods(ui).find(input=>input.checked)?.value,'nursery');
  const hero=ui.nodes.get('app').innerHTML.match(/<header class="culture-hero"[^>]*>([^]*?)<\/header>/)?.[1]||'';
  assert.doesNotMatch(hero,/role="radiogroup"/);
  assert.match(ui.nodes.get('app').innerHTML,/<div class="culture-dates-heading"><h2>Le parcours de cette culture<\/h2><div class="culture-method-picker" role="radiogroup"/);
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/id="culture-purchased"|id="culture-method"|<select[^>]*name="cultureMethod"/);
  assert.equal(ui.nodes.get('culture-plant-date').value,'2027-05-15');
  await ui.nodes.get('culture-plant-date').change('2027-06-21');await ui.finishRender();
  const after=ui.plain(ui.run('cultureDefaults(cultureDraft)'));
  assert.equal(ui.run('cultureDraft.plannedStart'),'2027-06-21');assert.equal(ui.run('cultureDraft.startPrecision'),'day');
  assert.equal(after.sowingDate,'2027-05-22');assert.equal(after.soilPreparationDate,'2027-06-14');assert.equal(after.harvestDate,'2027-07-21');
  assert.notEqual(after.sowingRange.start,before.sowingRange.start);
  assert.notEqual(after.harvestRange.start,before.harvestRange.start);
  assert.notEqual(after.plannedEnd,before.plannedEnd);
  const rows=ui.nodes.get('app').innerHTML.split('<div class="culture-date-row ').slice(1).map(html=>html.slice(0,html.indexOf('</section>')>=0?html.indexOf('</section>'):undefined));
  for(const row of rows){
    const columns=[...row.matchAll(/class="(culture-date-copy|culture-date-task|culture-date-control|culture-date-status|culture-date-action)"/g)].map(match=>match[1]);
    assert.deepEqual(columns,['culture-date-copy','culture-date-task','culture-date-control','culture-date-status','culture-date-action']);
    assert.match(row,/class="culture-date-status"><span[^>]*>Planifié<\/span>/);
  }
  assert.match(rows.find(row=>row.includes('Préparation de la terre')),/class="culture-date-task">Ameublir la terre et enlever les racines\./);
  assert.deepEqual(ui.nodes.get('app').children.filter(node=>node.type==='date').map(node=>node.id),['culture-plant-date'],'only planting has an editable planned date');
  await cultureMethods(ui).find(input=>input.value==='purchased').change('purchased');await ui.finishRender();
  assert.equal(ui.run('cultureDraft.method'),'purchased');assert.doesNotMatch(ui.nodes.get('app').innerHTML,/>Semis<\/h3>/);
  assert.deepEqual(cultureMethods(ui).filter(input=>input.checked).map(input=>input.value),['purchased']);
  assert.match(ui.nodes.get('app').innerHTML,/>Plantation<\/h3>/);
  await cultureMethods(ui).find(input=>input.value==='nursery').change('nursery');await ui.finishRender();
  assert.match(ui.nodes.get('app').innerHTML,/>Semis<\/h3>/);
  assert.equal(ui.plain(ui.run('cultureDefaults(cultureDraft)')).sowingRange.start,after.sowingRange.start,'returning to nursery restores its computed sowing period');
  assert.equal(ui.saved.length,0,'switching radio choices only changes the draft');
  await cultureMethods(ui).find(input=>input.value==='purchased').change('purchased');await ui.finishRender();
  await cultureSave(ui).click();await ui.finishRender();
  assert.equal(ui.errors.length,0);assert.equal(ui.state().cycles.at(-1).method,'purchased');
  assert.equal(ui.state().cycles.at(-1).plannedEnd,after.plannedEnd);
});

test('Sowing and preparation confirmations record immutable facts, lock the square, and keep nursery counts optional',async()=>{
  let initial=cultureFixture();
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'courgette',boardId:'b1',cells:[0,1,3,4],method:'nursery',quantity:1,plannedStart:'2026-11-01',startPrecision:'month',plannedEnd:'2026-12-01',endPrecision:'month'}},TODAY);
  const id=initial.cycles.at(-1).id,ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();
  await cultureButton(ui,'culture-event',{type:'sowing'}).click();
  let form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.value,TODAY);
  assert.equal(form.elements.seedReference.required,true);assert.equal(form.elements.quantity.required,false);
  form.elements.date.value='2026-11-01';form.elements.seedReference.value='Semence Bio · Courgette · lot 42';
  await ui.submit(form);await ui.finishRender();
  assert.equal(ui.errors.length,0);
  const seed=ui.state().events.find(event=>event.type==='sowing');
  assert.equal(seed.date,'2026-11-01');assert.equal(seed.seedReference,'Semence Bio · Courgette · lot 42');
  assert.equal(seed.quantity,null);assert.ok(cultureMethods(ui).every(input=>input.disabled));
  await cultureMethods(ui).find(input=>input.value==='purchased').change('purchased');
  assert.equal(ui.run('cultureDraft.method'),'nursery','an actual sowing keeps its method even if a disabled radio handler is triggered');
  assert.ok(ui.nodes.get('culture-plant-date'),'a completed nursery sowing still allows postponing plantation');
  await cultureButton(ui,'culture-event',{type:'soilPreparation'}).click();
  form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.value,TODAY);assert.equal(form.elements.note.required,true);
  form.elements.note.value='Terre ameublie et racines retirées.';
  await ui.submit(form);await ui.finishRender();
  assert.equal(ui.errors.length,0);assert.equal(ui.run('cultureDraft.actualSoilPreparation'),TODAY);
  assert.match(ui.nodes.get('app').innerHTML,/Emplacement verrouillé/);
  const mapControls=ui.nodes.get('app').children.filter(node=>'cultureCell' in node.dataset||'cultureBac' in node.dataset);
  assert.equal(mapControls.length,24);assert.ok(mapControls.every(node=>node.disabled));
  await mapControls.find(node=>node.dataset.cultureCell==='17').click();await ui.finishRender();
  assert.deepEqual(ui.plain(ui.run('cultureDraft.cells')),[0,1,3,4]);
  assert.deepEqual(ui.state().events.find(event=>event.id===seed.id),seed,'preparing the ground does not rewrite sowing');
  const recordedEvents=ui.state().events;
  await ui.nodes.get('culture-plant-date').change('2026-12-20');await ui.finishRender();
  await cultureSave(ui).click();await ui.finishRender();
  assert.equal(ui.state().cycles.find(c=>c.id===id).plannedStart,'2026-12-20');
  assert.deepEqual(ui.state().cycles.find(c=>c.id===id).cells,[0,1,3,4]);
  assert.deepEqual(ui.state().events,recordedEvents,'the single save reschedules planting without moving prepared soil or changing facts');
  ui.run(`openCulture('${id}')`);await ui.renderPage();
  await cultureButton(ui,'culture-event',{type:'planting'}).click();form=ui.nodes.get('culture-event-form');
  assert.equal(form.elements.date.value,TODAY);assert.equal(form.elements.layoutNote.required,true);
  form.elements.layoutNote.value='Un plant au centre des quatre carrés.';form.elements.quantity.value='1';
  await ui.submit(form);await ui.finishRender();
  assert.equal(ui.errors.length,0);assert.equal(ui.run('cultureDraft.actualStart'),TODAY);
  assert.equal(ui.nodes.get('culture-plant-date'),undefined,'actual plantation has no editable date input');
  assert.equal(ui.nodes.get('app').children.filter(node=>node.dataset.action==='culture-save').length,0,'an actual planting is changed through its event, not by saving a forecast');
  assert.equal(ui.state().events.find(event=>event.type==='planting').layoutNote,'Un plant au centre des quatre carrés.');
});

test('Semer en place records the seed reference and text layout once and establishes the crop without a second plantation',async()=>{
  let initial=cultureFixture();
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'radish',boardId:'b1',cells:[17],method:'direct',quantity:1,plannedStart:'2026-11-01',startPrecision:'month',plannedEnd:'2026-12-01',endPrecision:'month'}},TODAY);
  const id=initial.cycles.at(-1).id,ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/data-type="planting"/);
  await cultureButton(ui,'culture-event',{type:'sowing'}).click();
  const form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.value,TODAY);
  form.elements.seedReference.value='Radis · sachet R1';form.elements.layoutNote.value='Trois rangs espacés.';
  await ui.submit(form);await ui.finishRender();
  assert.equal(ui.errors.length,0);const current=ui.state(),cycle=current.cycles.find(c=>c.id===id);
  assert.equal(cycle.actualStart,TODAY);
  const facts=effectiveEvents(current).filter(event=>event.cycleId===id);
  assert.equal(facts.filter(event=>event.type==='sowing').length,1);assert.equal(facts.filter(event=>event.type==='planting').length,0);
  assert.equal(facts.find(event=>event.type==='sowing').layoutNote,'Trois rangs espacés.');
  assert.equal(ui.nodes.get('culture-plant-date'),undefined);assert.doesNotMatch(ui.nodes.get('app').innerHTML,/data-type="planting"/);
});

test('An already planted legacy culture keeps unknown sowing and soil dates historical instead of inventing forecasts',async()=>{
  let initial=cultureFixture();
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'courgette',boardId:'b1',cells:[0,1,3,4],method:'nursery',quantity:1,actualStart:'2026-10-15'}},TODAY);
  const id=initial.cycles.at(-1).id,ui=makeHarness(initial),before=ui.state();
  ui.run(`openCulture('${id}')`);await ui.renderPage();
  const rows=ui.nodes.get('app').innerHTML.split('<div class="culture-date-row ').slice(1);
  for(const [type,label] of [['sowing','Semis'],['soilPreparation','Préparation de la terre']]){
    const row=rows.find(html=>html.includes(`${label}</h3>`));assert.ok(row);
    assert.match(row,/Historique à compléter/);assert.match(row,/Date réelle non renseignée/);
    assert.doesNotMatch(row,/Planifiée|Délai à préciser/);
    assert.equal(cultureButton(ui,'culture-event',{type}).textContent,'Confirmer');
  }
  const planting=rows.find(html=>html.includes('Plantation</h3>'));
  assert.match(planting,/✓ Réalisé/);assert.match(planting,/15 oct\. 2026/);
  assert.equal(ui.nodes.get('culture-plant-date'),undefined);
  await cultureButton(ui,'culture-event',{type:'soilPreparation'}).click();
  const form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.max,'2026-10-15');
  assert.deepEqual(ui.state(),before,'consulting missing history never records a calculated date');
  assert.equal(ui.saved.length,0);
});

test('Task confirmation opens today, retains partial harvests, and rectifies a total harvest without altering the original event',async()=>{
  let initial=cultureFixture();
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'radish',boardId:'b1',cells:[17],method:'direct',quantity:1,actualStart:'2026-10-15'}},TODAY);
  const id=initial.cycles.at(-1).id,ui=makeHarness(initial);
  ui.run("location.hash='#semis';month='2026-11';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  await cultureButton(ui,'culture-event',{id,type:'harvest'}).click();
  let form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.value,TODAY);
  form.elements.quantity.value='2';form.elements.harvestType.value='partial';
  await ui.submit(form);await ui.finishRender();
  assert.equal(ui.errors.length,0);assert.equal(ui.state().cycles.find(c=>c.id===id).actualEnd,null);
  assert.match(ui.nodes.get('app').innerHTML,/compact-action-row is-done/);assert.match(ui.nodes.get('app').innerHTML,/✓ Réalisée/);
  const first=ui.state().events.find(event=>event.type==='harvest');
  ui.run(`openCulture('${id}')`);await ui.renderPage();await cultureButton(ui,'culture-event',{type:'harvest'}).click();
  form=ui.nodes.get('culture-event-form');form.elements.quantity.value='0';form.elements.harvestType.value='total';
  const beforeCount=ui.state().events.length;await ui.submit(form);
  assert.match(ui.errors.at(-1),/commentaire.*fin sans récolte/);assert.equal(ui.state().events.length,beforeCount);
  form.elements.note.value='Derniers radis retirés, aucun restant consommable.';
  await ui.submit(form);await ui.finishRender();
  assert.equal(ui.state().cycles.find(c=>c.id===id).actualEnd,TODAY);assert.match(ui.nodes.get('app').innerHTML,/Récolte totale<\/h3>/);assert.match(ui.nodes.get('app').innerHTML,/Terminée/);
  const original=ui.state().events.find(event=>event.type==='harvest'&&event.harvestType==='total');
  const rectify=cultureButton(ui,'culture-rectify',{id:original.id});
  assert.equal(rectify.dataset.cycle,id);assert.equal(typeof rectify.onclick,'function');
  await rectify.click();form=ui.nodes.get('culture-event-form');
  assert.match(ui.nodes.get('dialog').innerHTML,/Motif de la rectification/);
  assert.equal(form.elements.date.value,TODAY);assert.equal(form.elements.reason.required,true);
  form.elements.harvestType.value='partial';form.elements.quantity.value='1';form.elements.note.value='Il reste des radis dans le carré.';form.elements.reason.value='Récolte totale cochée par erreur.';
  await ui.submit(form);await ui.finishRender();
  const final=ui.state(),rectification=final.events.find(event=>event.type==='rectification');
  assert.deepEqual(final.events.find(event=>event.id===original.id),original);
  assert.deepEqual(final.events.find(event=>event.id===first.id),first);
  assert.equal(rectification.eventId,original.id);assert.equal(rectification.changes.harvestType,'partial');
  assert.equal(final.cycles.find(c=>c.id===id).actualEnd,null);
  assert.equal(effectiveEvents(final).find(event=>event.id===original.id).quantity,1);
  assert.match(ui.nodes.get('app').innerHTML,/Rectifié · événement original conservé/);
});

test('The generic journal routes culture milestones to their complete form and never submits a shortcut event',async()=>{
  let initial=cultureFixture();
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'courgette',boardId:'b1',cells:[0,1,3,4],method:'nursery',quantity:1,actualStart:'2026-10-15'}},TODAY);
  const id=initial.cycles.at(-1).id,ui=makeHarness(initial),before=ui.state();
  ui.run('eventDialog()');let form=ui.nodes.get('event-form');
  assert.equal(form.elements.type.value,'observation');
  assert.ok(form.elements.type.options.every(option=>!['end','rectification'].includes(option.value)));
  await form.elements.cycleId.change(id);assert.ok(ui.nodes.get('event-form'),'an observation stays in the journal form');
  await form.elements.type.change('harvest');
  assert.equal(ui.nodes.get('event-form'),undefined);form=ui.nodes.get('culture-event-form');
  assert.equal(form.elements.date.value,TODAY);assert.ok(form.elements.harvestType);assert.equal(form.elements.quantity.required,true);
  ui.run("eventDialog({type:'sowing'})");form=ui.nodes.get('event-form');
  await form.elements.cycleId.change(id);
  assert.equal(ui.nodes.get('culture-event-form').elements.seedReference.required,true,'choosing the culture last uses the same complete sowing form');
  ui.run(`eventDialog({cycleId:'${id}',type:'end'})`);
  assert.ok(ui.nodes.get('culture-event-form').elements.harvestType,'the former end action now opens harvest confirmation');
  ui.run('eventDialog()');form=ui.nodes.get('event-form');
  form.elements.type.value='planting';form.elements.cycleId.value=id;
  await ui.submit(form);
  assert.equal(ui.nodes.get('culture-event-form').elements.layoutNote.required,true,'bypassing change handlers still cannot record an incomplete milestone');
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
  ui.run('eventDialog()');form=ui.nodes.get('event-form');form.elements.type.value='rectification';await ui.submit(form);
  assert.match(ui.errors.at(-1),/page de la culture.*rectifier/);assert.deepEqual(ui.saved,[]);
});

test('Independent seed-series counts and ordinary observations retain their generic journal flow',async()=>{
  const initial=semisFixture('2026-11','2026-12'),id=initial.lots[1].id,ui=makeHarness(initial);
  for(const [type,quantity]of [['sowing',10],['germination',8],['repot',3],['loss',1]]){
    ui.run(`eventDialog({lotId:'${id}',type:'${type}'})`);
    const form=ui.nodes.get('event-form');assert.ok(form);assert.equal(form.elements.quantity.required,true);
    form.elements.quantity.value=String(quantity);await ui.submit(form);
    assert.equal(ui.errors.length,0);assert.equal(ui.saved.at(-1).data.type,type);assert.equal(ui.saved.at(-1).data.lotId,id);
  }
  const cycleId=initial.cycles[0].id;
  ui.run(`eventDialog({cycleId:'${cycleId}',type:'observation'})`);
  const form=ui.nodes.get('event-form');assert.equal(form.elements.quantity.required,false);
  form.elements.note.value='Paillage observé.';await ui.submit(form);
  assert.equal(ui.errors.length,0);assert.equal(ui.saved.at(-1).data.type,'observation');assert.equal(ui.saved.at(-1).data.note,'Paillage observé.');
  assert.equal(ui.state().cycles.find(c=>c.id===cycleId).actualStart,null,'an observation never declares plantation');
});

test('A missing planning duration is explained before save, and rejects without touching history', async () => {
  const initial=fixture();initial.crops[0].harvestDelay=null;
  const ui=makeHarness(initial),before=ui.state();ui.openLegacyPlacement();
  assert.match(ui.nodes.get('planning-duration-feedback').innerHTML,/délais du parcours choisi.*avant de planifier/);
  assert.ok(ui.nodes.get('placement-edit-timing'));
  ui.mapCell(17).onclick();
  await ui.submit(ui.form());
  assert.match(ui.errors.at(-1),/complète les délais/i);assert.equal(ui.saved.length,0);assert.deepEqual(ui.state(),before);
});

test('Cancel is a non-submit button and only closes the placement form',()=>{
  const ui=makeHarness(),before=ui.state();ui.openLegacyPlacement();
  const cancel=ui.form().children.find(node=>node.dataset.action==='close');
  assert.equal(cancel.type,'button','cancel must not trigger the browser default form submission');
  const boundCancel=ui.nodes.get('dialog').children.find(node=>node.dataset.action==='close'&&node.attrs.class.includes('button '));
  boundCancel.onclick();assert.equal(ui.nodes.get('dialog').open,false);assert.equal(ui.saved.length,0);assert.deepEqual(ui.state(),before);
});

test('The retained placement editor preselects its variety and month but requires a manually chosen square', async () => {
  const ui = makeHarness(), before = ui.state();
  ui.openLegacyPlacement();
  assert.equal(ui.form().elements.cropId.value, 'radish');
  assert.equal(ui.form().elements.boardId.value, 'b1');
  assert.equal(ui.form().elements.boardId.type, 'hidden');
  assert.equal(ui.form().elements.startMonth.value, '2027-05');
  assert.equal(ui.form().elements.startMonth.type, 'month');
  assert.equal(ui.form().elements.startPrecision.value, 'month');
  assert.equal(ui.form().elements.startPrecision.type, 'hidden');
  assert.match(ui.nodes.get('dialog').innerHTML, /Planifier une culture/);
  assert.match(ui.form().innerHTML, /Variété<select/);
  assert.match(ui.form().innerHTML, /Date de plant<input/);
  assert.equal(ui.form().children.find(node => node.type === 'submit').textContent, 'Planifier');
  assert.match(ui.nodes.get('planning-crop-banner').innerHTML, /Brassicacées.*Radis/s);
  assert.equal(String(ui.form().elements.quantity.value), '1', 'quantity comes from the fiche');
  assert.equal(ui.form().elements.method.value, 'direct', 'method comes from the fiche');
  assert.ok(ui.form().elements.endMonth.value, 'the fiche supplies the expected end');
  assert.equal(ui.nodes.get('placement-advanced').open, false);
  assert.deepEqual([...ui.form().innerHTML.matchAll(/<summary>([^<]+)<\/summary>/g)].map(match => match[1]), ['Préciser la culture']);
  for (const id of ['placement-preview', 'placement-summary', 'placement-cells']) assert.equal(ui.nodes.has(id), false);
  assert.equal(ui.form().elements.notes, undefined);
  assert.equal(ui.form().elements.cells, undefined);
  const selected = ui.nodes.get('placement-map').children.filter(node => node.attrs['aria-pressed'] === 'true');
  assert.equal(selected.length, 0, 'opening a fiche must not choose a square on behalf of the user');
  assert.equal(ui.nodes.get('placement-map').children.length, 18);
  assert.deepEqual(ui.nodes.get('planning-bac-picker').children.map(node => node.dataset.planningBac), ['b5','b6','b3','b4','b1','b2']);
  assert.equal(ui.bac('b1').attrs['aria-pressed'], 'true');
  assert.equal(ui.bac('b3').disabled, true);
  await ui.submit(ui.form());
  assert.match(ui.errors.at(-1), /Choisis un carré/);
  assert.deepEqual(ui.state(), before);
  assert.deepEqual(ui.saved, []);
});

test('The map distinguishes occupancy and suitability, then shows the manually placed crop and conflicting border', () => {
  const ui = makeHarness(), before = ui.state(); ui.openLegacyPlacement();
  assert.match(ui.mapCell(8).attrs.class, /\boccupied\b/);
  assert.match(ui.mapCell(8).innerHTML, /placement-crop-icon.*placement-crop-name.*Radis/s);
  assert.match(ui.mapCell(8).attrs.style, /--family/);
  assert.match(ui.mapCell(0).attrs.class, /\bunavailable\b/);
  assert.match(ui.mapCell(0).attrs['aria-label'], /Culture précédente réalisée/);
  assert.match(ui.mapCell(17).attrs.class, /\bavailable\b/);
  assert.equal(ui.mapCell(17).attrs.style, undefined, 'an empty compatible square has no crop family color');
  ui.mapCell(11).onclick();
  assert.equal(ui.mapCell(11).attrs['aria-pressed'], 'true');
  assert.match(ui.mapCell(11).attrs.class, /\bselected\b/);
  assert.match(ui.mapCell(11).attrs.style, /--family/);
  assert.match(ui.mapCell(11).innerHTML, /placement-crop-icon.*placement-crop-name.*Radis/s);
  assert.match(ui.mapCell(11).innerHTML, /conflict-edge edge-left/);
  assert.match(ui.nodes.get('placement-feedback').innerHTML, /famille|voisin/i);
  assert.equal(ui.nodes.get('placement-map').children.filter(node => /conflict-edge/.test(node.innerHTML)).length, 1);
  ui.mapCell(17).onclick();
  assert.equal(ui.mapCell(11).attrs['aria-pressed'], 'false');
  assert.equal(ui.mapCell(17).attrs['aria-pressed'], 'true');
  assert.doesNotMatch(ui.nodes.get('placement-map').innerHTML, /conflict-edge/);
  assert.equal(ui.nodes.has('placement-override'), false);
  assert.deepEqual(ui.state(), before); assert.deepEqual(ui.saved, []);
});

test('Placement explanations are recalculated when the bac or the planned period changes', async () => {
  const ui = makeHarness(), before = ui.state(); ui.openLegacyPlacement();
  assert.match(ui.mapCell(11).attrs['aria-label'], /voisinage|famille/i, 'neighbors across the old half-bed boundary are checked');
  assert.match(ui.mapCell(0).attrs['aria-label'], /Culture précédente réalisée.*Retour à partir de 2030/);
  await ui.form().elements.quantity.change('7');
  await ui.form().elements.method.change('purchased');
  ui.mapCell(17).onclick();
  ui.bac('b2').onclick();
  assert.equal(ui.form().elements.boardId.value, 'b2');
  assert.equal(ui.bac('b2').attrs['aria-pressed'], 'true');
  assert.equal(ui.nodes.get('placement-map').children.some(node => node.attrs['aria-pressed'] === 'true'), false, 'a new bac requires choosing its own square');
  assert.equal(String(ui.form().elements.quantity.value), '7', 'changing the bed preserves the chosen quantity');
  assert.equal(ui.form().elements.method.value, 'purchased', 'changing the bed preserves the chosen production method');
  assert.match(ui.mapCell(0).attrs.class, /\bavailable\b/);
  assert.match(ui.mapCell(11).attrs.class, /\bavailable\b/);
  ui.bac('b1').onclick();
  assert.match(ui.mapCell(11).attrs['aria-label'], /famille/i);
  await ui.form().elements.startMonth.change('2027-09');
  assert.match(ui.mapCell(11).attrs.class, /\bavailable\b/);
  await ui.form().elements.startMonth.change('2030-05');
  assert.doesNotMatch(ui.mapCell(0).attrs['aria-label'], /Retour à partir de/);
  assert.deepEqual(ui.state(), before);
  assert.deepEqual(ui.saved, []);
  assert.deepEqual(ui.errors, []);
});

test('A warned square requires explicit override, then saves only a forecast and preserves exact history', async () => {
  const ui = makeHarness(), before = ui.state(); ui.openLegacyPlacement(); ui.mapCell(0).onclick();
  assert.match(ui.nodes.get('placement-feedback').innerHTML, /Culture précédente réalisée/);
  assert.ok(ui.nodes.get('placement-override'));
  await ui.submit(ui.form());
  assert.equal(ui.saved.length, 0);
  assert.match(ui.errors.at(-1), /confirme le placement/);
  assert.deepEqual(ui.state(), before);
  ui.nodes.get('placement-override').checked = true;
  await ui.form().elements.startMonth.change('2027-06');
  await ui.form().elements.startMonth.change('2027-05');
  assert.equal(ui.nodes.get('placement-override').checked, false, 'an approval must be renewed after changing the planned period');
  ui.nodes.get('placement-override').checked = true;
  await ui.submit(ui.form());
  assert.equal(ui.saved.length, 1);
  assert.equal(ui.saved[0].type, 'saveCycle');
  assert.deepEqual(ui.plain(ui.saved[0].data.cells), [0]);
  assert.equal(ui.saved[0].data.plannedStart, '2027-05-01');
  assert.equal(ui.saved[0].data.startPrecision, 'month');
  assert.equal(ui.saved[0].data.endPrecision, 'month');
  assert.match(ui.saved[0].data.plannedEnd, /^\d{4}-\d{2}-01$/);
  assert.equal('notes' in ui.saved[0].data, false);
  const after = ui.state(), added = after.cycles.at(-1);
  assert.equal(after.cycles.length, before.cycles.length + 1);
  assert.equal(added.actualStart, null); assert.equal(added.actualEnd, null);
  assert.deepEqual(after.events, before.events);
  assert.deepEqual(after.cycles[0], before.cycles[0]);
  assert.equal(after.cycles[0].actualStart, '2026-05-13');
  assert.equal(after.cycles[0].actualEnd, '2026-06-02');
});

test('Picking a corner for a four-square culture preserves a valid 2×2 footprint through saving', async () => {
  const ui = makeHarness(); ui.openLegacyPlacement('courgette');
  ui.bac('b2').onclick();
  ui.mapCell(17).onclick();
  const selected = ui.nodes.get('placement-map').children.filter(node => node.attrs['aria-pressed'] === 'true').map(node => Number(node.dataset.placementAnchor)).sort((a,b) => a-b);
  assert.deepEqual(selected, [13,14,16,17]);
  assert.equal(String(ui.form().elements.quantity.value), '1');
  assert.equal(ui.saved.length, 0);
  await ui.submit(ui.form());
  assert.deepEqual(ui.errors, []);
  assert.deepEqual(ui.plain(ui.saved[0].data.cells), selected);
  assert.equal(ui.saved[0].data.boardId, 'b2');
  assert.equal(ui.saved[0].data.cropId, 'courgette');
  assert.equal(ui.state().cycles.at(-1).actualStart, null);
});

test('Reprogramming an expired culture in the current month recalculates its end from the fiche', async () => {
  const initial = fixture(), old = initial.cycles[1];
  // A saved pre-v15 forecast expired during the first half of the current month.
  Object.assign(old, {boardId:'b2',cells:[17],plannedStart:'2026-11-01',startPrecision:'half-start',plannedEnd:'2026-11-01',endPrecision:'half-start'});
  const ui = makeHarness(initial), before = ui.state();
  ui.run("month='2026-11';cycleDialog(state.cycles[1].id)");
  assert.ok(ui.nodes.get('old-cycle-form'));
  await ui.nodes.get('reschedule-cycle').click();
  const form = ui.form();
  assert.equal(form.elements.startMonth.value, '2026-11');
  assert.equal(form.elements.startPrecision.value, 'month');
  assert.equal(form.elements.endMonth.value, '2027-01', 'up to 40 days after a late-November planting reaches January');
  assert.equal(form.elements.endPrecision.value, 'month');
  assert.deepEqual(ui.state(), before, 'opening the new proposal does not change the saved forecast');
  await ui.submit(form);
  assert.deepEqual(ui.errors, []);
  assert.equal(ui.saved.length, 1);
  assert.equal(ui.saved[0].data.id, old.id);
  assert.equal(ui.saved[0].data.plannedStart, '2026-11-01');
  assert.equal(ui.saved[0].data.startPrecision, 'month', 'the identical month must not revive an expired half-month');
  assert.equal(ui.saved[0].data.plannedEnd, '2027-01-01');
  assert.equal(ui.saved[0].data.endPrecision, 'month');
  assert.equal(ui.state().cycles[1].actualStart, null);
  assert.deepEqual(ui.state().events, before.events);
  assert.deepEqual(ui.state().cycles[0], before.cycles[0]);
});

test('Reprogramming an expired sowing in the current month replaces its old precision only after explicit rescheduling', async () => {
  let initial = fixture();
  initial = applyAction(initial, {type:'saveLot',data:{cropId:'radish',name:'Semis à reprogrammer',plannedSow:'2026-11-01',plannedSowPrecision:'month',quantityPlanned:8}}, TODAY);
  const old = initial.lots.at(-1);
  old.plannedSowPrecision = 'half-start'; // Existing pre-v15 forecast, expired on 15 November.
  const preserve = makeHarness(initial), preservedBefore = preserve.state();
  preserve.run('lotDialog(state.lots.at(-1).id)');
  const locked = preserve.nodes.get('lot-form');
  assert.equal(locked.elements.sowMonth.disabled, true);
  locked.elements.notes.value = 'À reprogrammer plus tard';
  await preserve.submit(locked);
  assert.deepEqual(preserve.errors, []);
  assert.equal(preserve.state().lots.at(-1).plannedSowPrecision, 'half-start', 'notes alone preserve the old forecast');
  assert.deepEqual(preserve.state().events, preservedBefore.events);

  const ui = makeHarness(initial), before = ui.state();
  ui.run('lotDialog(state.lots.at(-1).id)');
  await ui.nodes.get('reschedule-lot').click();
  const form = ui.nodes.get('lot-form');
  assert.equal(form.elements.sowMonth.disabled, false);
  assert.equal(form.elements.sowMonth.value, '2026-11');
  assert.equal(form.elements.sowPrecision.value, 'month');
  assert.deepEqual(ui.state(), before);
  await ui.submit(form);
  assert.deepEqual(ui.errors, []);
  assert.equal(ui.saved.length, 1);
  assert.equal(ui.saved[0].type, 'saveLot');
  assert.equal(ui.saved[0].data.plannedSow, '2026-11-01');
  assert.equal(ui.saved[0].data.plannedSowPrecision, 'month', 'choosing the same month creates a whole-month forecast');
  assert.equal(ui.state().lots.at(-1).actualSow, null);
  assert.deepEqual(ui.state().events, before.events);
  assert.deepEqual(ui.state().cycles, before.cycles);
});

test('An ongoing culture can move an overdue end to the current month without changing its actual dates', async () => {
  let initial = fixture();
  initial = applyAction(initial, {type:'recordPastCulture',data:{cropId:'radish',boardId:'b2',cells:[17],method:'direct',quantity:1,actualStart:'2026-10-12'}}, TODAY);
  const ongoing = initial.cycles.at(-1);
  Object.assign(ongoing, {plannedEnd:'2026-11-01',endPrecision:'half-start'});
  const preserve = makeHarness(initial), preservedBefore = preserve.state();
  preserve.run('cycleDialog(state.cycles.at(-1).id)');
  const unchangedForm = preserve.nodes.get('actual-cycle-form');
  assert.equal(unchangedForm.elements.endMonth.value, '');
  unchangedForm.elements.notes.value = 'La culture reste en place';
  await preserve.submit(unchangedForm);
  assert.deepEqual(preserve.errors, []);
  assert.equal('plannedEnd' in preserve.saved[0].data, false, 'leaving the replacement date blank keeps the old end');
  assert.equal(preserve.state().cycles.at(-1).endPrecision, 'half-start');
  assert.deepEqual(preserve.state().events, preservedBefore.events);

  const ui = makeHarness(initial), before = ui.state();
  ui.run('cycleDialog(state.cycles.at(-1).id)');
  const form = ui.nodes.get('actual-cycle-form');
  assert.equal(form.elements.actualStart, undefined);
  assert.equal(form.elements.actualEnd, undefined);
  await form.elements.endMonth.change('2026-11');
  await ui.submit(form);
  assert.deepEqual(ui.errors, []);
  assert.equal(ui.saved.length, 1);
  assert.equal(ui.saved[0].data.plannedEnd, '2026-11-01');
  assert.equal(ui.saved[0].data.endPrecision, 'month', 'the newly chosen current month must not retain the expired first half');
  const after = ui.state();
  assert.equal(after.cycles.at(-1).actualStart, '2026-10-12');
  assert.equal(after.cycles.at(-1).actualEnd, null);
  assert.deepEqual(after.cycles.at(-1).cropSnapshot, before.cycles.at(-1).cropSnapshot);
  assert.deepEqual(after.events, before.events);
  assert.deepEqual(after.lots, before.lots);
});

test('Consulting and annotating a realized culture never exposes planning controls for its actual dates', async () => {
  const ui = makeHarness(), before = ui.state();
  ui.run('cycleDialog(state.cycles[0].id)');
  const form = ui.nodes.get('actual-cycle-form');
  assert.ok(form);
  assert.equal(form.elements.actualStart, undefined);
  assert.equal(form.elements.actualEnd, undefined);
  assert.equal(form.elements.startMonth, undefined);
  form.elements.notes.value = 'Observation complétée';
  await ui.submit(form);
  assert.deepEqual(ui.errors, []);
  assert.deepEqual(Object.keys(ui.saved[0].data).sort(), ['id','notes']);
  assert.equal(ui.state().cycles[0].actualStart, before.cycles[0].actualStart);
  assert.equal(ui.state().cycles[0].actualEnd, before.cycles[0].actualEnd);
  assert.deepEqual(ui.state().events, before.events);
});

test('Month arrows cross the year boundary and the horizontal bed retains every physical square', () => {
  const ui = makeHarness(); ui.run("month='2027-01';");
  ui.nodes.get('app').innerHTML = ui.run('renderPlan()'); ui.run('bindPage()');
  const arrows = ui.nodes.get('app').children.filter(node => 'monthStep' in node.dataset);
  arrows.find(node => node.dataset.monthStep === '-1').onclick();
  assert.equal(ui.run('month'), '2026-12');
  arrows.find(node => node.dataset.monthStep === '1').onclick();
  assert.equal(ui.run('month'), '2027-01');
  const order = ui.plain(ui.run('CELL_DISPLAY_ORDER'));
  assert.equal(new Set(order).size, 18);
  assert.deepEqual([...order].sort((a,b) => a-b), Array.from({length:18},(_,i) => i));
  // South (physical row A) remains the left column; north (row F) the right.
  for (let row = 0; row < 3; row++) {
    const line = order.slice(row*6,row*6+6);
    assert.equal(Math.floor(line[0]/3), 0);
    assert.equal(Math.floor(line[5]/3), 5);
    assert.ok(line.every(cell => cell%3 === line[0]%3));
    assert.ok(line.slice(1).every((cell,i) => cell-line[i] === 3));
  }
  assert.deepEqual(ui.saved, []);
});

test('The current month remains marked independently of the selected month and the plan stays compact', () => {
  const ui = makeHarness(); ui.run("month='2026-12';");
  const html = ui.run('renderPlan()'); ui.nodes.get('app').innerHTML = html; ui.run('bindPage()');
  const months = ui.nodes.get('app').children.filter(node => 'month' in node.dataset);
  assert.equal(months.length, 12);
  const current = months.find(node => node.dataset.month === '2026-11');
  const selected = months.find(node => node.dataset.month === '2026-12');
  const past = months.find(node => node.dataset.month === '2026-10');
  assert.match(current.attrs.class, /\bis-current\b/);
  assert.equal(current.attrs['aria-current'], 'date');
  assert.equal(current.attrs['aria-pressed'], 'false');
  assert.doesNotMatch(current.attrs.class, /\bactive\b/);
  assert.match(selected.attrs.class, /\bis-future\b/);assert.match(selected.attrs.class, /\bactive\b/);
  assert.equal(selected.attrs['aria-pressed'], 'true');assert.equal(selected.attrs['aria-current'], undefined);
  assert.match(past.attrs.class, /\bis-past\b/);assert.equal(past.attrs['aria-current'], undefined);
  assert.equal(months.filter(node => node.attrs['aria-current']==='date').length, 1);
  assert.equal([...html.matchAll(/<(?:button|article)\b[^>]*class="garden-cell\b/g)].length,18);
  assert.doesNotMatch(html, /data-mode=|id="plan-day"|data-action="new-cycle"|class="legend|warnings-panel|Tous les carrés visibles|Points à corriger/);
  assert.doesNotMatch(html,/annual-activity|calendar-crop-chip|data-calendar-month/,'the garden page leaves the action calendar to Semis & tâches');
  assert.match(html,/Actions à prévoir/);assert.doesNotMatch(html,/id="cell-detail"/,'the removed focus card is not rendered');
  const todayButton=ui.nodes.get('app').children.find(node=>'currentMonth'in node.dataset);assert.ok(todayButton);todayButton.onclick();assert.equal(ui.run('month'),'2026-11');
  current.onclick(); assert.equal(ui.run('month'), '2026-11');
  const currentHtml=ui.run('renderPlan()');ui.nodes.get('app').innerHTML=currentHtml;
  const nowSelected=ui.nodes.get('app').children.find(node=>node.dataset.month==='2026-11');
  assert.match(nowSelected.attrs.class,/\bis-current\b/);assert.match(nowSelected.attrs.class,/\bactive\b/);
  assert.equal(nowSelected.attrs['aria-current'],'date');assert.equal(nowSelected.attrs['aria-pressed'],'true');
  assert.deepEqual(ui.saved, []);
});

test('an atlas illustration keeps the selected crop image and actions consistent between square, fiche and history',async()=>{
  const ui=makeHarness(fixture(),{cropPhoto:()=>({url:'/crop-photos/illustrations-potager.png',alt:'Illustration du radis',width:1774,height:887,sourceType:'generated',frame:{column:2,row:1,columns:4,rows:2}})});
  ui.run("month='2026-05';");await ui.renderPage();
  const square=ui.gardenCell(0);
  assert.match(square.innerHTML,/<span class="crop-square-illustration crop-photo-frame"><img class="crop-photo-atlas"/);
  assert.match(square.innerHTML,/alt="Illustration du radis"/);
  assert.match(square.innerHTML,/width:400%;height:200%;left:-200%;top:-100%/);
  await square.children.find(node=>node.dataset.action==='crop-detail').click();
  assert.match(ui.nodes.get('dialog').innerHTML,/fiche-crop-photo crop-photo-frame/);
  assert.match(ui.nodes.get('dialog').innerHTML,/<figcaption>Illustration créée pour Potager avec l’IA<\/figcaption>/);
  await square.children.find(node=>node.dataset.action==='square-sequence').click();
  assert.match(ui.nodes.get('dialog').innerHTML,/Historique du carré A1/);
  assert.match(ui.nodes.get('dialog').innerHTML,/width:400%;height:200%;left:-200%;top:-100%/);
  assert.deepEqual(ui.saved,[],'viewing illustrations and navigation never changes culture data');
});

test('After the asynchronous plan load, occupied squares expose working variety, culture and history buttons directly', async () => {
  const initial=fixture();
  initial.cycles.push({...structuredClone(initial.cycles[1]),id:'past-unrealized',cells:[5],plannedStart:'2026-05-01',plannedEnd:'2026-06-01'});
  const ui=makeHarness(initial,{cropPhoto:()=>({url:'/crop-photos/radis-test.png',alt:'Radis illustratif',width:600,height:600})}),before=ui.state();ui.run("month='2026-05';");
  await ui.renderPage();
  assert.deepEqual(ui.planRequests.at(-1),{boardId:'b1',month:'2026-05',mode:'actual'});
  assert.match(ui.gardenCell(0).attrs.class,/\boccupied\b/);
  assert.equal(ui.gardenCell(0).dataset.cell,undefined,'the occupied article is not an ambiguous clickable square');
  assert.doesNotMatch(ui.gardenCell(5).attrs.class,/\boccupied\b/,'an unrealized past forecast is not shown as a fact');
  assert.match(ui.gardenCell(17).innerHTML,/class="cell-empty-add"[^>]*>\+/);
  await ui.gardenCell(17).click();
  assert.equal(ui.run('selectedCell'),17);assert.equal(ui.nodes.get('dialog').open,true);
  assert.match(ui.nodes.get('dialog').innerHTML,/Historique du carré F3 \(Bac 1\)/);
  assert.match(ui.nodes.get('dialog').innerHTML,/Aucune culture enregistrée/);
  const square=ui.gardenCell(0);
  assert.deepEqual(square.children.map(node=>node.dataset.action),['crop-detail','open-culture','square-sequence']);
  assert.deepEqual(square.children.map(node=>node.textContent),['Radis','Réalisé','Historique']);
  assert.match(square.innerHTML,/Brassicacées · Racine/);
  assert.match(square.innerHTML,/class="cell-plant crop-square-card[^]*class="cell-number">A1<\/span>/,'the number is inside the colored card');
  assert.match(square.innerHTML,/<img class="crop-square-illustration" src="\/crop-photos\/radis-test.png" alt="Radis illustratif"/);
  assert.doesNotMatch(square.innerHTML,/plant-icon|class="state"|Annulée|Terminée|Planifiée|En place/,'the card uses the requested compact text hierarchy');
  assert.equal(square.children.find(node=>node.dataset.action==='crop-detail').attrs['aria-label'],'Fiche variété : Radis');
  await square.children.find(node=>node.dataset.action==='crop-detail').click();
  assert.equal(ui.nodes.get('dialog').open,true);assert.match(ui.nodes.get('dialog').innerHTML,/Radis/);
  assert.equal(ui.run('view'),'plan','the variety opens in a window without changing page');
  await square.children.find(node=>node.dataset.action==='square-sequence').click();
  assert.match(ui.nodes.get('dialog').innerHTML,/Historique du carré A1 \(Bac 1\)/);
  assert.match(ui.nodes.get('dialog').innerHTML,/sequence-crop-card/);
  await square.children.find(node=>node.dataset.action==='open-culture').click();await ui.renderPage();
  assert.equal(ui.run('view'),'culture');assert.equal(ui.run('cultureDraft.id'),initial.cycles[0].id);
  assert.equal(ui.nodes.get('dialog').open,false,'Culture opens directly without an intermediate choice dialog');
  ui.run("location.hash='#plan';month='2027-05';");await ui.renderPage();
  assert.deepEqual(ui.planRequests.at(-1),{boardId:'b1',month:'2027-05',mode:'plan'});
  assert.match(ui.gardenCell(8).attrs.class,/\boccupied\b/);
  assert.match(ui.gardenCell(8).innerHTML,/is-planned/);
  assert.equal(ui.gardenCell(8).children.find(node=>node.dataset.action==='open-culture').textContent,'Planifié');
  assert.doesNotMatch(ui.gardenCell(0).attrs.class,/\boccupied\b/);
  assert.equal([...ui.nodes.get('plan-grid').innerHTML.matchAll(/<(?:button|article)\b[^>]*class="garden-cell\b/g)].length,18);
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('The current month uses its whole planned view, including facts earlier in the month', async () => {
  let initial=fixture();
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'radish',boardId:'b1',cells:[3],method:'direct',quantity:1,actualStart:'2026-11-02',actualEnd:'2026-11-05'}},TODAY);
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'radish',boardId:'b1',cells:[4],method:'direct',quantity:1,plannedStart:'2026-11-01',startPrecision:'month',plannedEnd:'2027-01-01',endPrecision:'month'}},TODAY);
  const ui=makeHarness(initial),before=ui.state();ui.run("month='2026-11';");await ui.renderPage();
  assert.deepEqual(ui.planRequests.at(-1),{boardId:'b1',month:'2026-11',mode:'plan'});
  assert.match(ui.gardenCell(3).attrs.class,/\boccupied\b/,'a culture ended before today is still part of the selected month');
  assert.match(ui.gardenCell(4).attrs.class,/\boccupied\b/,'a whole-month forecast remains visible beside the realized culture');
  await ui.gardenCell(3).children.find(node=>node.dataset.action==='open-culture').click();await ui.renderPage();
  assert.equal(ui.run('view'),'culture');assert.match(ui.nodes.get('app').innerHTML,/Radis/);assert.match(ui.nodes.get('app').innerHTML,/Terminée/);
  assert.deepEqual(ui.state(),before);assert.deepEqual(ui.saved,[]);
});

test('Square history uses the same crop cards and links each dated culture directly to its own workspace',async()=>{
  const initial=fixture();initial.cycles[1].cells=[0];
  const ui=makeHarness(initial),before=ui.state();await ui.renderPage();
  await ui.gardenCell(0).children.find(node=>node.dataset.action==='square-sequence').click();
  const dialog=ui.nodes.get('dialog'),html=dialog.innerHTML;
  assert.match(html,/id="dialog-title">Historique du carré A1 \(Bac 1\)<\/h2>/);
  assert.doesNotMatch(html,/Les dates réalisées sont conservées/,'the history has no explanatory subtitle');
  assert.match(html,/13 mai 2026/);assert.match(html,/mai 2027/);assert.match(html,/Intervalle libre prévu/);
  assert.equal([...html.matchAll(/class="cell-plant crop-square-card sequence-crop-card/g)].length,2,'actual and forecast use the same named card layout as the garden');
  assert.match(html,/sequence-crop-card\s+is-planned/);
  assert.doesNotMatch(html,/plant-icon|crop-square-history/,'the history cards avoid redundant icons and recursive history links');
  const ficheButtons=dialog.children.filter(node=>node.dataset.action==='crop-detail'),cultureButtons=dialog.children.filter(node=>node.dataset.action==='open-culture');
  assert.deepEqual(ficheButtons.map(node=>node.textContent),['Radis','Radis']);
  assert.deepEqual(cultureButtons.map(node=>node.dataset.id),initial.cycles.map(c=>c.id));
  await cultureButtons[0].click();await ui.renderPage();
  assert.equal(ui.run('cultureDraft.id'),initial.cycles[0].id);assert.match(ui.nodes.get('app').innerHTML,/Terminée/);
  ui.run("squareSequence('b1',0)");
  await ui.nodes.get('dialog').children.find(node=>node.dataset.action==='open-culture'&&node.dataset.id===initial.cycles[1].id).click();await ui.renderPage();
  assert.equal(ui.run('cultureDraft.id'),initial.cycles[1].id);assert.ok(ui.nodes.get('culture-plant-date'));
  assert.deepEqual(ui.state(),before);assert.deepEqual(ui.saved,[]);
});

test('Upcoming actions include estimated first harvests for the selected bac and month, excluding recorded and finished harvests', () => {
  let initial=fixture();
  const addActual=(boardId,cell,actualEnd=null)=>{
    initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'radish',boardId,cells:[cell],method:'direct',quantity:1,actualStart:'2026-10-15',actualEnd}},TODAY);
    return initial.cycles.at(-1).id;
  };
  const expected=addActual('b1',9),otherBac=addActual('b2',9),recorded=addActual('b1',12),finished=addActual('b1',13,'2026-11-10');
  initial=applyAction(initial,{type:'recordEvent',data:{type:'harvest',cycleId:recorded,date:'2026-11-15',quantity:1,unit:'kg'}},TODAY);
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'radish',boardId:'b1',cells:[17],method:'direct',quantity:1,plannedStart:'2026-11-01',startPrecision:'month',plannedEnd:'2027-01-01',endPrecision:'month'}},TODAY);
  const direct=initial.cycles.at(-1).id;
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'courgette',boardId:'b1',cells:[0,1,3,4],method:'nursery',quantity:1,plannedStart:'2026-11-01',startPrecision:'month',plannedEnd:'2027-01-01',endPrecision:'month'}},TODAY);
  const nursery=initial.cycles.at(-1).id;
  const ui=makeHarness(initial),before=ui.state();ui.run("summary=buildSummary(state,'2026-11-16');month='2026-11';");
  const tasks=ui.plain(ui.run('upcomingTasks()'));
  assert.ok(tasks.some(task=>task.type==='sowing'&&task.cycleId===direct));
  assert.ok(tasks.some(task=>task.type==='planting'&&task.cycleId===nursery));
  const harvests=tasks.filter(task=>task.type==='harvest');
  assert.equal(harvests.length,1);assert.equal(harvests[0].cycleId,expected);
  assert.equal(harvests[0].estimated,true);assert.equal(harvests[0].kind,'planned');
  assert.equal(harvests[0].date,'2026-11-14');assert.equal(harvests[0].dateEnd,'2026-11-14');
  assert.ok(tasks.some(task=>task.type==='sowing'&&task.cycleId===direct&&task.date<TODAY),'an unconfirmed action earlier in the selected month stays visible');
  assert.equal(harvests[0].status,'todo');assert.match(harvests[0].note,/estimée/);
  assert.equal(tasks.some(task=>task.status==='done'),false);
  assert.equal(harvests.some(task=>[otherBac,recorded,finished].includes(task.cycleId)),false);
  assert.match(ui.run('renderUpcoming()'),/data-action="open-culture"/,'the garden action links to its culture');
  assert.doesNotMatch(ui.run('renderUpcoming()'),/data-action="culture-event"/,'direct confirmation belongs to the tasks page');
  ui.run("boardId='b2';");
  const other=ui.plain(ui.run('upcomingTasks()'));
  assert.deepEqual(other.filter(task=>task.type==='harvest').map(task=>task.cycleId),[otherBac]);
  ui.run("boardId='b1';month='2026-12';");
  const next=ui.plain(ui.run('upcomingTasks()'));
  assert.equal(next.some(task=>task.cycleId===expected),false,'the November harvest window is not carried into December');
  assert.ok(next.some(task=>task.type==='harvest'&&task.cycleId===direct));
  assert.ok(next.some(task=>task.type==='harvest'&&task.cycleId===nursery));
  assert.equal(next.some(task=>task.type==='sowing'||task.type==='planting'),false);
  assert.deepEqual(ui.state(),before);assert.deepEqual(ui.saved,[]);
});

test('Action previews distinguish sowing, planting and harvest with their dedicated labelled icons',()=>{
  const ui=makeHarness();
  const cases=[['sowing','seed','Semis'],['planting','plant','Planter'],['harvest','harvest','Récolter']];
  const icons=[];
  for(const [type,symbol,label]of cases){
    const html=ui.run(`taskPreview({type:'${type}',date:'2027-05-01',status:'todo',label:'Action Radis'})`);
    assert.ok(html.includes(ui.run(`icon('${symbol}')`)));
    assert.ok(html.includes(`aria-label="${label}"`));
    assert.ok(html.includes(`task-kind-${type}`));
    icons.push(ui.run(`icon('${symbol}')`));
  }
  assert.equal(new Set(icons).size,3);
});

test('The first harvest is one precise appointment instead of repeating across the source duration range',()=>{
  const initial=fixture();
  initial.crops[0].harvestDelay={min:35,max:65,unit:'day',reference:'planting'};
  initial.cycles[1].plannedEnd='2027-09-01';
  const ui=makeHarness(initial);ui.run("month='2027-06';summary=buildSummary(state,'2026-11-16');");
  const harvests=ui.plain(ui.run("upcomingTasks().filter(t=>t.type==='harvest')"));
  assert.equal(harvests.length,1);
  assert.equal(harvests[0].displayMonth,'2027-06');
  assert.equal(harvests[0].date,'2027-06-19');assert.equal(harvests[0].dateEnd,'2027-06-19');
  const html=ui.run("taskPreview(upcomingTasks().find(t=>t.type==='harvest'))");
  assert.match(html,/<span class="task-date"><strong>Juin<\/strong>2027<\/span>/);
  assert.doesNotMatch(html,/class="task-window"/);
  ui.run("month='2027-07'");assert.equal(ui.run("upcomingTasks().filter(t=>t.type==='harvest').length"),0);
  const actual=ui.run("taskPreview({type:'harvest',date:'2026-11-13',dateEnd:'2026-11-13',status:'done',label:'Récolte notée'})");
  assert.match(actual,/<span class="task-date"><strong>13<\/strong>Nov<\/span>/);
  assert.doesNotMatch(actual,/task-window/);
  assert.deepEqual(ui.saved,[]);
});

test('The monthly task calendar shows one compact row per operation and keeps series folded',async()=>{
  const initial=semisFixture(),ui=makeHarness(initial),before=ui.state();
  ui.run("location.hash='#semis';month='2027-04';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  const html=ui.nodes.get('app').innerHTML,sowing=taskGroup(html,'sowing');
  assert.match(html,/<h1>Semis & tâches<\/h1>/);
  for(const label of ['Semis','Plantations','Récoltes'])assert.ok(html.includes(`aria-label="${label} du mois"`));
  assert.doesNotMatch(html,/stat-row|task-table|data-task-filter|Les étapes à venir et les lots/);
  assert.doesNotMatch(sowing,/month-culture-card/);
  assert.equal((sowing.match(/class="compact-action-row /g)||[]).length,2);assert.match(sowing,/Courgette/);
  assert.equal((sowing.match(/data-calendar-entry=/g)||[]).length,2,'one shared sowing plus one unassigned series, not one sowing per bac');
  assert.match(sowing,/Bac 1 · A1, A2, B1, B2 \/ Bac 2 · D1, D2, E1, E2/);
  assert.match(sowing,/Sans emplacement/);
  assert.match(sowing,/data-action="open-culture"/);assert.match(sowing,/data-action="edit-lot"/);
  const seriesTag=html.match(/<details\b[^>]*class="seed-batches-panel surface"[^>]*>/)?.[0];
  assert.ok(seriesTag);assert.doesNotMatch(seriesTag,/\bopen\b/);
  assert.match(html,/Mes semis par série/);assert.match(html,/Une série, c’est une même variété semée ensemble/);
  const may=ui.nodes.get('app').children.find(node=>node.dataset.month==='2027-05');
  await may.click();await ui.finishRender();
  const planting=taskGroup(ui.nodes.get('app').innerHTML,'planting');
  assert.equal((planting.match(/class="compact-action-row /g)||[]).length,2);
  assert.equal((planting.match(/data-calendar-entry=/g)||[]).length,2);
  assert.match(planting,/Bac 1/);assert.match(planting,/Bac 2/);
  assert.deepEqual(ui.planRequests,[]);assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('The monthly bac filter is independent of the garden bac and navigation preserves data',async()=>{
  const initial=semisFixture(),ui=makeHarness(initial),before=ui.state();
  ui.run("location.hash='#semis';month='2027-04';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  const chooseBac=id=>ui.nodes.get('app').children.find(node=>node.dataset.semisBac===id);
  assert.equal(chooseBac('').attrs['aria-pressed'],'true');
  assert.equal(ui.nodes.get('app').children.filter(node=>'semisBac'in node.dataset).length,7);
  assert.equal(ui.nodes.get('app').children.filter(node=>'month'in node.dataset).length,12);
  await chooseBac('b2').click();await ui.finishRender();
  assert.equal(ui.run('semisBoard'),'b2');assert.equal(ui.run('boardId'),'b1');
  const filtered=taskGroup(ui.nodes.get('app').innerHTML,'sowing');
  assert.equal((filtered.match(/data-calendar-entry=/g)||[]).length,1);
  assert.match(filtered,/sowing:lot:/);assert.match(filtered,/Bac 2/);
  assert.doesNotMatch(filtered,/Bac 1|Série en réserve|Série sans bac attribué/);
  assert.equal(chooseBac('b2').attrs['aria-pressed'],'true');
  await chooseBac('').click();await ui.finishRender();
  assert.equal(ui.run('semisBoard'),'');assert.match(taskGroup(ui.nodes.get('app').innerHTML,'sowing'),/Sans emplacement/);
  await chooseBac('b1').click();await ui.finishRender();
  ui.run("month='2027-01';");await ui.renderPage();
  await ui.nodes.get('app').children.find(node=>node.dataset.monthStep==='-1').click();await ui.finishRender();
  assert.equal(ui.run('month'),'2026-12');assert.equal(ui.run('semisBoard'),'b1');
  await ui.nodes.get('app').children.find(node=>node.dataset.monthStep==='1').click();await ui.finishRender();
  assert.equal(ui.run('month'),'2027-01');
  await ui.nodes.get('app').children.find(node=>node.dataset.month==='2027-04').click();await ui.finishRender();
  assert.equal(ui.run('month'),'2027-04');assert.equal(ui.run('boardId'),'b1');
  ui.run("semisBoard='b2';location.hash='#plan';");await ui.renderPage();
  assert.equal(ui.planRequests.at(-1).boardId,'b1','returning to Mon potager retains its own bac');
  assert.equal(ui.nodes.get('dialog').open,false);assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('The twelve-month overview counts operations by category, with one sowing for a shared series',async()=>{
  const ui=makeHarness(semisFixture()),before=ui.state();
  ui.run("location.hash='#semis';month='2027-04';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  assert.equal(ui.nodes.get('app').children.filter(node=>'overviewMonth'in node.dataset).length,12);
  assert.deepEqual(overviewMonth(ui,'2027-01').counts,{sowing:0,soilPreparation:0,planting:0,harvest:0});
  assert.deepEqual(overviewMonth(ui,'2027-04').counts,{sowing:2,soilPreparation:0,planting:0,harvest:0},'one shared sowing and one unassigned series');
  assert.equal(overviewMonth(ui,'2027-05').counts.planting,2,'planting is an operation for each destination culture');
  assert.equal(overviewMonth(ui,'2027-06').counts.harvest,2,'each culture has its own estimated first harvest');
  const label=overviewMonth(ui,'2027-04').button.attrs['aria-label'];
  assert.match(label,/avril 2027/i);assert.match(label,/2 semis/i);
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('The overview excludes recorded actions and unknown historical dates from actions still to do',async()=>{
  let initial=semisFixture('2026-11','2026-12');
  const sharedId=initial.lots[0].id,cycleId=initial.cycles[0].id;
  initial=applyAction(initial,{type:'recordEvent',data:{type:'sowing',lotId:sharedId,date:'2026-11-03',quantity:2}},TODAY);
  initial=applyAction(initial,{type:'recordEvent',data:{type:'germination',lotId:sharedId,date:'2026-11-07',quantity:2}},TODAY);
  initial=applyAction(initial,{type:'recordEvent',data:{type:'planting',cycleId,date:'2026-11-10',quantity:1}},TODAY);
  initial=applyAction(initial,{type:'recordEvent',data:{type:'harvest',cycleId,date:'2026-11-12',quantity:1,unit:'kg'}},TODAY);
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'courgette',boardId:'b1',cells:[9,10,12,13],method:'nursery',quantity:1,actualStart:'2026-11-11'}},TODAY);
  const ui=makeHarness(initial),before=ui.state();
  ui.run("location.hash='#semis';month='2026-11';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  assert.deepEqual(overviewMonth(ui,'2026-11').counts,{sowing:1,soilPreparation:0,planting:0,harvest:0},'only the unassigned sowing remains planned in November');
  const calendar=ui.plain(ui.run('semisCalendar()'));
  assert.ok(calendar.unknown.some(entry=>entry.kind==='missing-actual'&&entry.type==='sowing'));
  for(const type of ['sowing','planting','harvest'])assert.match(taskGroup(ui.nodes.get('app').innerHTML,type),/✓ Réalisée/,'facts remain available in the detailed calendar');
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('Overview counts follow the bac filter and clicking a month preserves the filter and all data',async()=>{
  const ui=makeHarness(semisFixture()),before=ui.state();
  ui.run("location.hash='#semis';month='2027-04';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  const chooseBac=id=>ui.nodes.get('app').children.find(node=>node.dataset.semisBac===id);
  await chooseBac('b2').click();await ui.finishRender();
  assert.equal(overviewMonth(ui,'2027-04').counts.sowing,1);
  assert.equal(overviewMonth(ui,'2027-05').counts.planting,1);
  assert.equal(overviewMonth(ui,'2027-06').counts.harvest,1);
  await overviewMonth(ui,'2027-05').button.click();await ui.finishRender();
  assert.equal(ui.run('month'),'2027-05');assert.equal(ui.run('semisBoard'),'b2');assert.equal(ui.run('boardId'),'b1');
  assert.equal(overviewMonth(ui,'2027-05').button.attrs['aria-pressed'],'true');
  const plantations=taskGroup(ui.nodes.get('app').innerHTML,'planting');
  assert.match(plantations,/Bac 2/);assert.doesNotMatch(plantations,/Bac 1/);
  await chooseBac('').click();await ui.finishRender();
  assert.equal(overviewMonth(ui,'2027-04').counts.sowing,2);
  assert.equal(overviewMonth(ui,'2027-05').counts.planting,2);
  assert.deepEqual(ui.planRequests,[]);assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('Monthly harvest rows retain separate exact observations and never display future realized entries',async()=>{
  let initial=semisFixture();
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'radish',boardId:'b1',cells:[14],method:'direct',quantity:1,actualStart:'2026-11-02'}},TODAY);
  const cycleId=initial.cycles.at(-1).id;
  for(const [date,quantity]of [['2026-11-08',2],['2026-11-12',3]])initial=applyAction(initial,{type:'recordEvent',data:{type:'harvest',cycleId,date,quantity,unit:'kg'}},TODAY);
  // Defensive presentation guard for a malformed future observation in an imported fixture.
  initial.events.push({id:'future-observation',type:'harvest',cycleId,boardId:'b1',date:'2026-11-25',quantity:999,unit:'kg'});
  const ui=makeHarness(initial),before=ui.state();
  ui.run("location.hash='#semis';month='2026-11';summary=buildSummary(state,'2026-11-16');");await ui.renderPage();
  const harvest=taskGroup(ui.nodes.get('app').innerHTML,'harvest');
  assert.equal((harvest.match(/class="compact-action-row is-done"/g)||[]).length,2);
  assert.equal((harvest.match(/data-calendar-entry=/g)||[]).length,2);
  assert.match(harvest,/8 nov\. 2026/);assert.match(harvest,/12 nov\. 2026/);
  assert.match(harvest,/\b2 kg\b/);assert.match(harvest,/\b3 kg\b/);
  assert.equal((harvest.match(/✓ Réalisée/g)||[]).length,2);
  assert.doesNotMatch(harvest,/25 nov|999 kg|future-observation|data-action="calendar-record"/);
  assert.match(taskGroup(ui.nodes.get('app').innerHTML,'sowing'),/2 nov\. 2026/);
  ui.run("month='2027-05';");await ui.renderPage();
  for(const type of ['sowing','planting','harvest'])assert.doesNotMatch(taskGroup(ui.nodes.get('app').innerHTML,type),/✓ Réalisée|future-observation|nov\. 2026/);
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('Calendar recording routes shared nursery sowing to the lot and guards actual or future entries',async()=>{
  let initial=semisFixture('2026-11','2026-12');
  const sharedId=initial.lots[0].id,reserveId=initial.lots[1].id,futureCycle=initial.cycles[0].id,currentCycle=initial.cycles[1].id;
  initial.cycles[1].plannedStart='2026-11-01';
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'radish',boardId:'b1',cells:[14],method:'direct',quantity:1,actualStart:'2026-10-15'}},TODAY);
  const harvestCycle=initial.cycles.at(-1).id;
  const ui=makeHarness(initial),before=ui.state();
  ui.run("location.hash='#semis';month='2026-11';summary=buildSummary(state,'2026-11-16');var eventPresets=[];eventDialog=preset=>eventPresets.push(preset);");await ui.renderPage();
  const record=id=>({click:async()=>ui.run('recordCalendarEntry('+JSON.stringify(id)+')')});
  await record('sowing:lot:'+sharedId).click();
  let presets=ui.plain(ui.run('eventPresets'));
  assert.equal(presets.length,1);assert.equal(presets[0].type,'sowing');assert.equal(presets[0].lotId,sharedId);assert.equal(presets[0].cycleId,null);assert.equal(presets[0].boardId,null);
  assert.equal('date'in presets[0],false,'the planned month must not become a fabricated exact actual date');
  await record('sowing:lot:'+reserveId).click();
  presets=ui.plain(ui.run('eventPresets'));assert.equal(presets[1].lotId,reserveId);assert.equal(presets[1].cycleId,null);assert.equal(presets[1].boardId,null);
  await record('planting:cycle:'+currentCycle).click();
  await record('harvest:cycle:'+harvestCycle).click();
  presets=ui.plain(ui.run('eventPresets'));
  assert.equal(presets[2].type,'planting');assert.equal(presets[2].cycleId,currentCycle);assert.equal(presets[2].boardId,'b2');
  assert.equal(presets[3].type,'harvest');assert.equal(presets[3].cycleId,harvestCycle);assert.equal(presets[3].boardId,'b1');
  ui.run(`recordCalendarEntry(${JSON.stringify('planting:cycle:'+futureCycle)})`);
  ui.run("recordCalendarEntry(semisCalendar().entries.find(item=>item.kind==='actual').id)");
  assert.equal(ui.run('eventPresets.length'),4,'actual and future entries cannot open another recording action');
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('Completing a missing sowing asks for an exact date and rejects a date after the realized planting',async()=>{
  let initial=semisFixture();
  initial=applyAction(initial,{type:'recordPastCulture',data:{cropId:'courgette',boardId:'b1',cells:[9,10,12,13],method:'nursery',quantity:1,actualStart:'2026-11-10'}},TODAY);
  const cycleId=initial.cycles.at(-1).id;
  const ui=makeHarness(initial),before=ui.state();
  ui.run("month='2026-11';view='semis';summary=buildSummary(state,'2026-11-16');recordCalendarEntry(semisCalendar().unknown.find(item=>item.type==='sowing'&&item.kind==='missing-actual').id)");
  const form=ui.nodes.get('culture-event-form');assert.ok(form);
  assert.equal(form.elements.seedReference.required,true);
  assert.equal(form.elements.date.value,TODAY,'every culture action uses the same today default and explicit real-date field');
  assert.equal(form.elements.date.type,'date');assert.equal(form.elements.date.required,true);assert.equal(form.elements.date.max,'2026-11-10');
  form.elements.quantity.value='2';form.elements.seedReference.value='Courgette · lot 12';form.elements.date.value='2026-11-11';
  await ui.submit(form);
  assert.match(ui.errors.at(-1),/semis.*plantation|suivre le semis réel/i);
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
  form.elements.date.value='2026-11-05';await ui.submit(form);
  assert.equal(ui.saved.length,1);assert.equal(ui.saved[0].type,'recordEvent');
  assert.equal(ui.saved[0].data.date,'2026-11-05');assert.equal(ui.saved[0].data.type,'sowing');assert.equal(ui.saved[0].data.cycleId,cycleId);
  const after=ui.state();assert.equal(after.events.at(-1).date,'2026-11-05');
  assert.equal(after.cycles.at(-1).actualStart,'2026-11-10');assert.equal(after.cycles.at(-1).actualEnd,null);
  assert.deepEqual(after.events.slice(0,-1),before.events);
});

test('A shared nursery series uses the earliest recorded destination as its latest possible sowing date',async()=>{
  const initial=semisFixture('2026-11','2026-12');
  // Persisted history may know planting dates while its shared sowing is still missing.
  initial.cycles[0].actualStart='2026-11-10';initial.cycles[1].actualStart='2026-11-05';
  for(const cycle of initial.cycles)cycle.cropSnapshot=resolveCrop(initial,cycle.cropId);
  const shared=initial.lots[0].id,reserve=initial.lots[1].id;
  const ui=makeHarness(initial),before=ui.state();
  ui.run("month='2026-11';view='semis';summary=buildSummary(state,'2026-11-16');recordCalendarEntry(semisCalendar().unknown.find(item=>item.type==='sowing').id)");
  const form=ui.nodes.get('event-form');
  assert.equal(form.elements.cycleId.value,'');assert.equal(form.elements.boardId.value,'');assert.equal(form.elements.lotId.value,shared);
  assert.equal(form.elements.date.value,'');assert.equal(form.elements.date.max,'2026-11-05');
  await form.elements.lotId.change(reserve);assert.equal(form.elements.date.max,TODAY);
  await form.elements.lotId.change(shared);assert.equal(form.elements.date.max,'2026-11-05');
  form.elements.quantity.value='2';form.elements.date.value='2026-11-06';await ui.submit(form);
  assert.match(ui.errors.at(-1),/semis doit précéder la plantation réalisée/);
  assert.deepEqual(ui.saved,[]);assert.deepEqual(ui.state(),before);
});

test('Direct-sown series describe the garden rather than a nursery stock or transplant count',()=>{
  const direct=makeHarness(),directHtml=direct.run('renderSeedBatches()');
  assert.match(directHtml,/Semis directement au jardin\./);
  assert.doesNotMatch(directHtml,/encore en pépinière|>Au jardin</);
  const nursery=makeHarness(semisFixture()),nurseryHtml=nursery.run('renderSeedBatches()');
  assert.match(nurseryHtml,/encore en pépinière/);assert.match(nurseryHtml,/>Au jardin</);
  assert.doesNotMatch(nurseryHtml,/Semis directement au jardin\./);
  assert.deepEqual(direct.saved,[]);assert.deepEqual(nursery.saved,[]);
});

test('Variety choices group family, shade and date warnings below crops without detected conflicts',async()=>{
  let initial=cultureFixture();const base=initial.crops[0];
  initial.crops=[
    {...base,id:'safe',name:'Salade',family:'Astéracées',heightCm:20},
    {...base,id:'radish',name:'Radis',family:'Brassicacées',heightCm:20},
    {...base,id:'shade',name:'Petit légume',family:'Apiacées',heightCm:20,placementConstraints:['Éviter l’ombre des voisins.']},
    {...base,id:'season',name:'Hiver',family:'Lamiacées',sowingMonths:[1,2]},
    {...base,id:'neighbor',name:'Grand chou',family:'Brassicacées',heightCm:180},
  ];
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'neighbor',boardId:'b1',cells:[0],method:'direct',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-07-31',endPrecision:'day'}},TODAY);
  const ui=makeHarness(initial);ui.run("openVarietyPicker({boardId:'b1',cells:[3]})");
  const html=ui.nodes.get('variety-picker-list').innerHTML;
  assert.ok(html.indexOf('>Salade<')<html.indexOf('Incompatibilités à vérifier'));
  assert.ok(html.indexOf('>Radis<')>html.indexOf('Incompatibilités à vérifier'));
  assert.match(html,/famille Brassicacées/);assert.match(html,/Risque d’ombre/);assert.match(html,/hors des mois/);
  assert.ok(ui.nodes.get('variety-picker-list').children.filter(x=>x.dataset.action==='place-crop').every(x=>!x.disabled),'warnings explain, without prohibiting a choice');
  const search=ui.nodes.get('variety-picker-search');search.value='radis';search.oninput();
  assert.match(ui.nodes.get('variety-picker-list').innerHTML,/Incompatibilités à vérifier/);assert.doesNotMatch(ui.nodes.get('variety-picker-list').innerHTML,/>Salade</);
});

test('Escape closes a fiche overlay first, then leaves the culture without saving',async()=>{
  const ui=makeHarness(cultureFixture()),before=ui.state();ui.run("openCulture({cropId:'radish',boardId:'b1',cells:[17]})");await ui.renderPage();
  ui.run("navigate=target=>{location.hash=target;};cropDetail('radish');handleCultureEscape({key:'Escape',preventDefault(){}})");
  assert.equal(ui.nodes.get('dialog').open,false);assert.equal(ui.run('cultureDraft.cropId'),'radish');
  ui.run("handleCultureEscape({key:'Escape',preventDefault(){}})");
  assert.equal(ui.run('location.hash'),'plan');assert.equal(ui.run('cultureDraft'),null);assert.deepEqual(ui.state(),before);assert.equal(ui.saved.length,0);
});

test('February variety choices distinguish future reservations from neighbours present now',async()=>{
  let initial=cultureFixture();const base=initial.crops[0];
  initial.crops=[
    {...base,id:'short',name:'Culture courte',family:'Brassicacées'},
    {...base,id:'garlic',name:'Ail',family:'Alliacées',sowingModes:[],planningDefaults:{method:'vegetative',quantityPerSquare:12},occupancyDurationPreference:'month',occupancyMonthsMin:4,occupancyMonthsMax:9},
    {...base,id:'unknown',name:'Durée inconnue',family:'Alliacées',occupancyDaysMin:null,occupancyDaysMax:null},
    {...base,id:'celery',name:'Céleri-rave Prinz',family:'Apiacées'},
    {...base,id:'summer',name:'Été seulement',family:'Solanacées',sowingMonths:[6]},
  ];
  for(const data of [
    {cropId:'celery',cells:[5],plannedStart:'2027-05-01',plannedEnd:'2027-09-30'},
    {cropId:'garlic',cells:[2],plannedStart:'2027-11-15',plannedEnd:'2028-08-31',method:'vegetative'},
  ])initial=applyAction(initial,{type:'saveCycle',data:{boardId:'b1',method:'direct',startPrecision:'day',endPrecision:'day',...data}},TODAY);
  const ui=makeHarness(initial),before=ui.state();
  ui.run("month='2027-02';openVarietyPicker({boardId:'b1',cells:[5]})");
  const html=ui.nodes.get('variety-picker-list').innerHTML,bottom=html.indexOf('Incompatibilités à vérifier');
  assert.ok(html.indexOf('>Ail<')<bottom,'a later-season neighbour does not demote the variety as a current incompatibility');
  assert.ok(html.indexOf('>Durée inconnue<')<bottom,'an unknown end is not a certain conflict');
  assert.ok(html.indexOf('>Été seulement<')>bottom,'actual planting-season incompatibility remains below');
  assert.match(html,/Calendrier à anticiper/);
  assert.equal(ui.run("varietyPlacementWarnings(resolvedCrop('short'),{boardId:'b1',cells:[5],plannedStart:'2027-02-15'}).some(w=>w.relatedId)"),false,'a short culture ending before May has no future spatial conflicts');
  assert.equal(ui.run("varietyPlacementWarnings(resolvedCrop('garlic'),{boardId:'b1',cells:[5],plannedStart:'2027-02-15'}).filter(w=>w.relatedId).every(w=>w.temporalRelation==='future')"),true);
  assert.equal(ui.run("varietyPlacementWarnings(resolvedCrop('unknown'),{boardId:'b1',cells:[5],plannedStart:'2027-02-15'}).filter(w=>w.relatedId).every(w=>w.code==='TIMING_UNCERTAIN')"),true);
  ui.run("openCulture({cropId:'garlic',boardId:'b1',cells:[5],plannedStart:'2027-02-15'})");await ui.renderPage();
  assert.doesNotMatch(ui.nodes.get('culture-placement-map').innerHTML,/class="placement-existing-crops"/,'May and November reservations are not painted as present in February');
  assert.deepEqual(ui.state(),before);assert.equal(ui.saved.length,0);
});

test('An accidental planned culture can be deleted, leaving past facts intact',async()=>{
  const initial=fixture(),id=initial.cycles[1].id,ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();
  await cultureButton(ui,'culture-delete').click();const form=ui.nodes.get('delete-culture-form');assert.ok(form);
  await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);
  assert.equal(ui.state().cycles.some(c=>c.id===id),false);assert.deepEqual(ui.state().cycles,[initial.cycles[0]]);assert.deepEqual(ui.state().events,initial.events);assert.equal(ui.run('view'),'plan');
  ui.run(`openCulture('${initial.cycles[0].id}')`);await ui.renderPage();assert.equal(cultureButton(ui,'culture-replace').disabled,true);
  ui.run('deleteCultureDialog()');assert.match(ui.errors.at(-1),/terminée|terre/);assert.deepEqual(ui.state().events,initial.events);
});

test('Replacing a planned variety recalculates its defaults and clears the former unrecorded sowing lot',async()=>{
  let initial=cultureFixture();initial=applyAction(initial,{type:'saveLot',data:{cropId:'courgette',name:'Ancien semis prévu',plannedSow:'2027-04-15',plannedSowPrecision:'day',quantityPlanned:1}},TODAY);
  const lotId=initial.lots[0].id;initial=applyAction(initial,{type:'saveCycle',data:{cropId:'courgette',boardId:'b1',cells:[0,1,3,4],method:'nursery',lotId,plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-09-30',endPrecision:'day'}},TODAY);
  const id=initial.cycles[0].id,ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();
  await cultureButton(ui,'culture-replace').click();await ui.nodes.get('variety-picker-list').children.find(x=>x.dataset.action==='place-crop'&&x.dataset.id==='radish').click();await ui.finishRender();
  assert.equal(ui.run('cultureDraft.cropId'),'radish');assert.equal(ui.run('cultureDraft.method'),'direct');assert.equal(ui.run('cultureDraft.lotId'),null);assert.deepEqual(ui.plain(ui.run('cultureDraft.cells')),[0]);assert.equal(ui.run('cultureDraft.plannedStart'),'2027-05-15');
  assert.equal(ui.state().cycles[0].cropId,'courgette','the choice is a draft until saved');
  await cultureSave(ui).click();await ui.finishRender();assert.equal(ui.errors.length,0);assert.equal(ui.state().cycles.length,1);assert.equal(ui.state().cycles[0].id,id);assert.equal(ui.state().cycles[0].cropId,'radish');assert.equal(ui.state().cycles[0].lotId,null);assert.deepEqual(ui.state().lots,initial.lots);
});

test('An unsupported legacy bulb route is corrected before confirming plantation, including from tasks',async()=>{
  let initial=cultureFixture();initial.crops.push({...initial.crops[0],id:'garlic',name:'Ail',family:'Alliacées',sowingModes:[],sowingMonths:[],planningDefaults:{method:'vegetative',quantityPerSquare:9},nurseryDays:null,planningDurations:{harvestDays:120,soilPreparationDays:7}});
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'garlic',boardId:'b1',cells:[17],method:'vegetative',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-09-30',endPrecision:'day'}},TODAY);
  initial.cycles[0].method='nursery';
  const id=initial.cycles[0].id,ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();
  assert.equal(ui.run('cultureDraft.method'),'vegetative');assert.equal(ui.state().cycles[0].method,'nursery');assert.doesNotMatch(ui.nodes.get('app').innerHTML,/data-type="sowing"/);
  await cultureButton(ui,'culture-event',{type:'planting'}).click();let form=ui.nodes.get('culture-event-form');assert.ok(form);assert.equal(ui.state().cycles[0].method,'vegetative');
  form.elements.quantity.value='9';form.elements.layoutNote.value='Trois rangs de trois caïeux.';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);assert.equal(ui.state().cycles[0].actualStart,TODAY);assert.equal(ui.state().events.filter(e=>e.type==='planting').length,1);assert.equal(ui.state().events.filter(e=>e.type==='sowing').length,0);
  const tasks=makeHarness(initial);tasks.run("location.hash='semis';view='semis'");await tasks.renderPage();await tasks.run(`confirmCultureStep('${id}','sowing')`);await tasks.finishRender();
  assert.equal(tasks.state().cycles[0].method,'vegetative');assert.match(tasks.nodes.get('dialog').innerHTML,/Confirmer · Plantation/);assert.ok(tasks.nodes.get('culture-event-form').elements.layoutNote);assert.equal(tasks.nodes.get('culture-event-form').elements.seedReference,undefined);
});

test('Confirming after a method change saves that choice before opening the actual action',async()=>{
  let initial=cultureFixture();initial.crops[1].sowingModes=['nursery','direct'];initial=applyAction(initial,{type:'saveCycle',data:{cropId:'courgette',boardId:'b1',cells:[0,1,3,4],method:'nursery',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-09-30',endPrecision:'day'}},TODAY);
  const id=initial.cycles[0].id,ui=makeHarness(initial);ui.run(`openCulture('${id}')`);await ui.renderPage();await cultureMethods(ui).find(x=>x.value==='direct').change('direct');await ui.finishRender();
  await cultureButton(ui,'culture-event',{type:'sowing'}).click();const form=ui.nodes.get('culture-event-form');assert.ok(form);assert.equal(ui.state().cycles[0].method,'direct');assert.ok(form.elements.layoutNote);
  form.elements.seedReference.value='Courgette lot C1';form.elements.layoutNote.value='Semé au centre';await ui.submit(form);await ui.finishRender();assert.equal(ui.errors.length,0);assert.equal(ui.state().cycles[0].actualStart,TODAY);
});

test('Choosing the height port on a new then existing culture updates shade warnings, saves it and locks after preparation',async()=>{
  let initial=cultureFixture();const base=initial.crops[0];
  initial.crops=[
    {...base,id:'beans',name:'Haricots',family:'Fabacées',type:'fruit',heightCm:null,heightProfilesScope:'general-only',heightProfiles:[
      {id:'dwarf',label:'Nain',heightCm:45,heightMinCm:null,heightMaxCm:45,valueKind:'upper-bound'},
      {id:'climbing',label:'À rames',heightCm:200,heightMinCm:200,heightMaxCm:200,valueKind:'approximate'},
    ]},
    {...base,id:'sun',name:'Piment',family:'Solanacées',type:'fruit',heightCm:50,placementConstraints:['Éviter toute ombre portée.']},
  ];
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'sun',boardId:'b1',cells:[10],method:'direct',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-06-24',endPrecision:'day'}},TODAY);
  const ui=makeHarness(initial);ui.run("openCulture({cropId:'beans',boardId:'b1',cells:[7],plannedStart:'2027-05-15'})");await ui.renderPage();
  assert.equal(ui.nodes.get('culture-height-profile').value,'','a general fiche does not preselect a height');
  assert.match(ui.nodes.get('app').innerHTML,/aucune hauteur n’est supposée/);
  await ui.nodes.get('culture-height-profile').change('dwarf');await ui.finishRender();
  assert.equal(ui.run('cultureDraft.heightProfileId'),'dwarf');
  assert.doesNotMatch(ui.nodes.get('app').innerHTML,/Risque d’ombre/);
  await cultureSave(ui).click();await ui.finishRender();assert.deepEqual(ui.errors,[]);
  const created=ui.state().cycles.find(c=>c.cropId==='beans');assert.equal(created.heightProfileId,'dwarf');
  assert.equal(ui.saved.at(-1).data.heightProfileId,'dwarf');assert.equal(ui.run('view'),'plan');
  ui.run(`openCulture('${created.id}')`);await ui.renderPage();
  assert.equal(ui.nodes.get('culture-height-profile').value,'dwarf');
  await ui.nodes.get('culture-height-profile').change('climbing');await ui.finishRender();
  assert.match(ui.nodes.get('app').innerHTML,/Risque d’ombre/);
  assert.equal(ui.state().cycles.find(c=>c.id===created.id).heightProfileId,'dwarf','the changed port is still a draft');
  ui.nodes.get('culture-placement-override').checked=true;
  await cultureSave(ui).click();await ui.finishRender();assert.deepEqual(ui.errors,[]);
  const saved=ui.state().cycles.find(c=>c.id===created.id);assert.equal(saved.heightProfileId,'climbing');
  assert.equal(saved.plannedStart,created.plannedStart);assert.equal(saved.plannedEnd,created.plannedEnd);
  assert.equal(ui.state().events.length,0,'choosing a port is not a realized action');
  ui.run(`openCulture('${created.id}')`);await ui.renderPage();
  await cultureButton(ui,'culture-event',{type:'soilPreparation'}).click();
  const form=ui.nodes.get('culture-event-form');form.elements.note.value='Terre préparée pour les haricots à rames.';
  await ui.submit(form);await ui.finishRender();assert.deepEqual(ui.errors,[]);
  const locked=ui.state().cycles.find(c=>c.id===created.id),facts=ui.state().events;
  assert.equal(locked.actualSoilPreparation,TODAY);assert.equal(locked.heightProfileSnapshot.heightCm,200);
  assert.equal(ui.nodes.get('culture-height-profile').disabled,true);
  await ui.nodes.get('culture-height-profile').change('dwarf');await ui.finishRender();
  assert.equal(ui.run('cultureDraft.heightProfileId'),'climbing','even a dispatched change on the disabled selector cannot alter the port');
  assert.deepEqual(ui.state().events,facts);assert.equal(ui.state().cycles.find(c=>c.id===created.id).heightProfileId,'climbing');
});

test('A seven-day preparation reminder is visible in the task list and culture without recording a future fact',async()=>{
  let initial=cultureFixture();const crop=initial.crops[0];
  crop.soilPreparationDelay=null;delete crop.planningDurations.soilPreparationDays;crop.soilPreparationReminderDays=7;
  initial=applyAction(initial,{type:'saveCycle',data:{cropId:'radish',boardId:'b1',cells:[17],method:'direct',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-06-24',endPrecision:'day'}},TODAY);
  const id=initial.cycles[0].id,ui=makeHarness(initial);ui.run("location.hash='#semis';month='2027-05';semisBoard=null;");await ui.renderPage();
  const entries=ui.plain(ui.run('semisCalendar().entries')),reminder=entries.find(item=>item.type==='soilPreparation'&&item.cycleId===id);
  assert.ok(reminder);assert.equal(reminder.start,'2027-05-08');assert.equal(reminder.end,'2027-05-08');
  assert.equal(reminder.kind,'planned');assert.equal(reminder.isReminder,true);assert.equal(reminder.timingBasis,'workflow-reminder');
  const group=taskGroup(ui.nodes.get('app').innerHTML,'soilPreparation');
  assert.match(group,/compact-action-row/);assert.match(group,/Préparer le carré — rappel · Radis/);assert.match(group,/mai 2027/);assert.match(group,/Planifiée/);
  assert.doesNotMatch(group,/✓ Réalisée/);assert.equal(ui.state().events.length,0);assert.equal(ui.state().cycles[0].actualSoilPreparation??null,null);
  const link=ui.nodes.get('app').children.find(node=>node.dataset.action==='open-culture'&&node.dataset.id===id&&node.textContent.includes('Préparer le carré'));
  assert.ok(link);await link.click();await ui.renderPage();
  assert.equal(ui.run('cultureDraft.id'),id);assert.match(ui.nodes.get('app').innerHTML,/Préparer le carré — rappel/);
  assert.equal(ui.run('cultureDefaults(cultureDraft).soilPreparationDate'),'2027-05-08');assert.equal(ui.state().events.length,0);
  ui.run("location.hash='#semis';month='2027-05';");await ui.renderPage();
  await cultureButton(ui,'culture-event',{id,type:'soilPreparation'}).click();
  const form=ui.nodes.get('culture-event-form');assert.equal(form.elements.date.value,TODAY,'confirmation asks for the actual date, not the future reminder date');
  assert.equal(ui.state().events.length,0,'opening the confirmation does not record the reminder as completed');
  ui.run('closeDialog()');assert.equal(ui.state().events.length,0);assert.equal(ui.saved.length,0);
});
