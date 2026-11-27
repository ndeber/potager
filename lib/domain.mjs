// Calendar and garden rules. No persistence or browser dependencies.
const DAY = 86_400_000;
const ARRAY_KEYS = ['boards', 'crops', 'cycles', 'lots', 'events', 'photos'];
const EVENT_TYPES = ['sowing', 'germination', 'loss', 'repot', 'planting', 'harvest', 'observation', 'disease', 'care', 'end', 'soilPreparation', 'rectification', 'rootLift', 'forcingStart', 'forcingHarvest', 'emergence', 'establishment'];
const METHODS = ['nursery', 'direct', 'purchased', 'vegetative'];
const PRECISIONS = ['day', 'month', 'half-start', 'half-end'];
const copy = value => structuredClone(value);
const id = () => globalThis.crypto.randomUUID();
const fail = message => { throw new Error(message); };
const present = value => value !== null && value !== undefined && value !== '';
const utcToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
const unique = values => [...new Set(values)];
const intersection = (a, b) => a.some(value => b.includes(value));
const CORRECTABLE_EVENT_FIELDS = ['date', 'quantity', 'unit', 'note', 'seedReference', 'layoutNote', 'harvestType', 'location'];
const PROTOCOL_EVENTS = ['rootLift', 'forcingStart', 'forcingHarvest', 'emergence', 'establishment'];

// Corrections are append-only. Consumers use these effective facts while the
// journal retains the original event and every subsequent correction.
export function effectiveEvents(state) {
  const facts = new Map();
  for (const event of state.events || []) {
    if (event.type !== 'rectification') { facts.set(event.id, copy(event)); continue; }
    const original = facts.get(event.eventId);
    if (!original) continue;
    facts.set(event.eventId, { ...original, ...copy(event.changes || {}), id: original.id, corrected: true, rectificationIds: [...(original.rectificationIds || []), event.id] });
  }
  return [...facts.values()];
}

function validateProtocolFacts(state,cycle,facts){
  const crop=cycleCrop(state,cycle),protocol=crop?.cultivationProtocol;
  const one=type=>{const matches=facts.filter(event=>event.type===type);if(matches.length>1)fail('Cette étape a déjà été confirmée.');return matches[0];};
  const lift=one('rootLift'),forcing=one('forcingStart'),emergence=one('emergence'),establishment=one('establishment');
  const harvests=facts.filter(event=>event.type==='forcingHarvest');
  if((lift||forcing||harvests.length)&&protocol!=='endive-forcing')fail('Ce parcours ne prévoit pas de forçage hors bac.');
  if((emergence||establishment)&&protocol!=='wild-garlic')fail('Ce parcours ne prévoit pas ces jalons d’établissement.');
  for(const event of [lift,emergence,establishment].filter(Boolean)){
    if(!cycle.actualStart||event.date<cycle.actualStart)fail('Cette étape doit suivre le semis réel dans le carré.');
    if(cycle.actualEnd&&event.date>cycle.actualEnd)fail('Cette étape est datée après la sortie du carré.');
  }
  if(lift)assertNumber(lift.quantity,'Nombre de racines arrachées',{integer:true,minimum:1,optional:false});
  if(lift&&cycle.actualEnd!==lift.date)fail('La date de sortie du bac doit correspondre à l’arrachage enregistré.');
  if(forcing){
    if(!lift||forcing.date<lift.date)fail('Le forçage doit suivre l’arrachage réel des racines.');
    assertNumber(forcing.quantity,'Nombre de racines mises à forcer',{integer:true,minimum:1,optional:false});
    if(forcing.quantity>lift.quantity)fail('Le lot de forçage dépasse le nombre de racines arrachées.');
    assertText(forcing.location,'Lieu de forçage');
  }
  const final=harvests.filter(event=>event.harvestType==='total');
  if(final.length>1)fail('Le lot de forçage est déjà terminé.');
  if((cycle.forcing?.actualStart||null)!==(forcing?.date||null)||(cycle.forcing?.actualEnd||null)!==(final[0]?.date||null))fail('Les dates réalisées du forçage doivent correspondre aux événements enregistrés.');
  for(const event of harvests){
    if(!forcing||event.date<forcing.date)fail('La récolte des chicons doit suivre le début réel du forçage.');
    if(final[0]&&event.date>final[0].date)fail('Cette récolte est datée après la fin du lot de forçage.');
  }
  if(establishment&&(!emergence||establishment.date<emergence.date))fail('Confirmer la levée avant l’établissement du plant.');
  if(protocol==='wild-garlic')for(const event of facts.filter(event=>event.type==='harvest')){
    if(event.harvestType==='total'&&event.quantity===0)continue;
    if(!establishment||event.date<establishment.date)fail('Confirmer l’établissement de l’ail des ours avant une récolte.');
  }
  if(protocol==='endive-forcing'&&facts.some(event=>event.type==='harvest'&&!(event.harvestType==='total'&&event.quantity===0)))fail('Utilise l’arrachage des racines puis la récolte des chicons hors bac.');
}

function nextHarvestSeason(date,months){
  if(!validDate(date)||!Array.isArray(months)||!months.length)return date;
  if(months.includes(Number(date.slice(5,7))))return date;
  const first=date.slice(0,7)+'-01';
  for(let offset=1;offset<=12;offset++){const next=addCalendarMonths(first,offset);if(months.includes(Number(next.slice(5,7))))return next;}
  return date;
}

export function cropFamilies(crop){
  return unique((Array.isArray(crop?.botanicalFamilies)&&crop.botanicalFamilies.length?crop.botanicalFamilies:[crop?.family]).filter(Boolean));
}

function calculationCrop(crop){
  if(crop?.cultivationProtocol==='endive-forcing')return {...crop,harvestDelay:crop.rootLiftDelay||{min:5,max:6,unit:'month',reference:'sowing'},harvestPlan:{kind:'single',basis:'source'},harvestDelayByMethod:null,harvestDelayByPlantingMonth:null};
  return crop;
}

function validateEventChanges(event, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) fail('Précise la correction à enregistrer.');
  for (const key of Object.keys(changes)) if (!CORRECTABLE_EVENT_FIELDS.includes(key)) fail('Une rectification ne peut pas changer le type, la culture ou l’emplacement de l’événement.');
  if ('date' in changes) assertDate(changes.date, 'Date corrigée', true);
  if ('quantity' in changes) assertNumber(changes.quantity, 'Quantité corrigée', { integer: ['sowing', 'planting', 'germination', 'repot', 'loss', 'rootLift', 'forcingStart'].includes(event.type), minimum: ['harvest','forcingHarvest'].includes(event.type) ? 0 : 1, optional: ['sowing','emergence','establishment'].includes(event.type) });
  for (const key of ['unit', 'note', 'seedReference', 'layoutNote']) if (key in changes) assertText(changes[key], key);
  if ('harvestType' in changes && (!['harvest','forcingHarvest'].includes(event.type) || !['partial', 'total'].includes(changes.harvestType))) fail('Type de récolte corrigé invalide.');
  if ('location' in changes) { if(event.type!=='forcingStart')fail('Le lieu concerne le forçage hors bac.'); assertText(changes.location,'Lieu de forçage'); }
  if ('seedReference' in changes && event.type !== 'sowing') fail('La référence de semence concerne un semis.');
  if ('layoutNote' in changes && !['planting', 'sowing'].includes(event.type)) fail('La disposition concerne une mise en place.');
}

function validateFactChronology(state, events, today) {
  for (const event of events) {
    assertDate(event.date, 'Date de l’événement', true);
    if (event.date > today) fail('Un événement réalisé ne peut pas être daté dans le futur.');
    const cycle = state.cycles.find(item => item.id === event.cycleId);
    const lot = state.lots.find(item => item.id === (event.lotId || cycle?.lotId));
    if (event.type === 'sowing') {
      const destinations = state.cycles.filter(item => item.id === cycle?.id || lot && item.lotId === lot.id);
      if (destinations.some(item => item.actualStart && event.date > item.actualStart)) fail('Le semis doit précéder la plantation réalisée.');
    }
    if (event.type === 'soilPreparation' && cycle?.actualStart && event.date > cycle.actualStart) fail('La préparation de terre doit précéder la plantation réalisée.');
    if (['germination', 'repot', 'planting'].includes(event.type) && lot?.actualSow && event.date < lot.actualSow) fail('Cette étape doit suivre le semis réel.');
    if (['harvest', 'end', 'disease', 'care'].includes(event.type) && cycle?.actualStart && event.date < cycle.actualStart) fail('Cet événement précède la mise en place de la culture.');
    if (cycle?.actualEnd && ['harvest', 'loss', 'care', 'disease'].includes(event.type) && event.date > cycle.actualEnd) fail('Cet événement est daté après la fin de la culture.');
    if (event.type === 'soilPreparation') assertText(event.note, 'Description de la préparation de terre', true);
    if (['harvest','forcingHarvest'].includes(event.type) && event.harvestType === 'total') {
      assertNumber(event.quantity, 'Quantité récoltée', { optional: false });
      if (event.quantity === 0 && !event.note?.trim()) fail('Ajoute un commentaire pour terminer une culture avec une récolte nulle.');
    }
  }
  for (const cycle of state.cycles) {
    const facts = events.filter(event => event.cycleId === cycle.id);
    if (facts.filter(event => event.type === 'soilPreparation').length > 1) fail('La préparation de terre est déjà déclarée.');
    if (facts.filter(event => event.type === 'planting' || event.type === 'sowing' && cycle.method === 'direct').length > 1) fail('Cette culture est déjà déclarée en place.');
    if (facts.filter(event => event.type === 'end' || event.type === 'rootLift' || event.type === 'harvest' && event.harvestType === 'total').length > 1) fail('Cette culture a déjà une fin réalisée.');
    if (cycle.actualStart && cycle.actualSoilPreparation && cycle.actualStart < cycle.actualSoilPreparation) fail('La plantation doit suivre la préparation de terre réalisée.');
    validateProtocolFacts(state,cycle,facts);
  }
  for (const lot of state.lots.filter(item => item.trackingCounts !== false)) {
    if (!events.some(event => event.lotId === lot.id && event.type === 'germination')) continue;
    for (const planting of events.filter(event => event.lotId === lot.id && event.type === 'planting')) {
      if (nurseryStockAtDate(state, lot, planting.date) < 0) fail('À cette date, les levées enregistrées ne fournissent pas assez de plants pour cette plantation.');
    }
  }
}

function factContributions(events, cycles, lotId, type) {
  return events.filter(event => {
    const cycle = cycles.find(item => item.id === event.cycleId);
    if ((event.lotId || cycle?.lotId) !== lotId || event.type !== type) return false;
    return type !== 'loss' || !cycle?.actualStart || event.date < cycle.actualStart;
  }).reduce((total, event) => total + (event.quantity || 0), 0);
}

function materializeCorrections(state, beforeEvents, afterEvents) {
  const beforeCycles = copy(state.cycles);
  for (const cycle of state.cycles) {
    const old = beforeEvents.filter(event => event.cycleId === cycle.id), next = afterEvents.filter(event => event.cycleId === cycle.id);
    const planting = next.find(event => event.type === 'planting' || event.type === 'sowing' && cycle.method === 'direct');
    if (planting) { cycle.actualStart = planting.date; if (planting.type === 'planting') cycle.quantity = planting.quantity; if (planting.layoutNote !== undefined) cycle.layoutNote = planting.layoutNote; }
    const preparation = next.find(event => event.type === 'soilPreparation');
    if (preparation) cycle.actualSoilPreparation = preparation.date;
    const closing = event => event.type === 'end' || event.type === 'rootLift' || event.type === 'harvest' && event.harvestType === 'total';
    if (old.some(closing) || next.some(closing)) cycle.actualEnd = next.find(closing)?.date || null;
    const beforeCycle = beforeCycles.find(item => item.id === cycle.id);
    const losses = (events, start) => events.filter(event => event.type === 'loss' && start && event.date >= start).reduce((sum, event) => sum + (event.quantity || 0), 0);
    cycle.plantsLost = (cycle.plantsLost || 0) - losses(old, beforeCycle.actualStart) + losses(next, cycle.actualStart);
    if(next.some(event=>['forcingStart','forcingHarvest'].includes(event.type))||cycle.forcing){
      const start=next.find(event=>event.type==='forcingStart'),end=next.find(event=>event.type==='forcingHarvest'&&event.harvestType==='total');
      cycle.forcing={...(cycle.forcing||{}),actualStart:start?.date||null,actualEnd:end?.date||null,quantity:start?.quantity??null,...(start?{location:start.location||''}:{})};
    }
  }
  for (const lot of state.lots) {
    const sow = afterEvents.find(event => event.type === 'sowing' && event.lotId === lot.id);
    if (sow) { lot.actualSow = sow.date; lot.quantitySown = sow.quantity || 0; lot.seedReference = sow.seedReference || ''; if (sow.trackingCounts !== undefined) lot.trackingCounts = sow.trackingCounts; }
    for (const [field, type] of [['germinated', 'germination'], ['lost', 'loss'], ['transplanted', 'planting'], ['repotted', 'repot']]) {
      lot[field] = (lot[field] || 0) - factContributions(beforeEvents, beforeCycles, lot.id, type) + factContributions(afterEvents, state.cycles, lot.id, type);
    }
  }
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function validMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function monthBounds(month) {
  if (!validMonth(month)) fail('Le mois doit être au format AAAA-MM.');
  const [year, mon] = month.split('-').map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(year, mon, 0, 12)).toISOString().slice(0, 10) };
}

export function addDays(date, days) {
  if (!validDate(date) || !Number.isFinite(days)) return null;
  return new Date(new Date(`${date}T12:00:00Z`).getTime() + days * DAY).toISOString().slice(0, 10);
}

export function addCalendarMonths(date, months) {
  if (!validDate(date) || !Number.isInteger(months)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function periodBounds(value, precision = 'day') {
  if (!value) return { start: null, end: null };
  if (!validDate(value)) return { start: null, end: null };
  const month = value.slice(0, 7);
  if (precision === 'month') return monthBounds(month);
  if (precision === 'half-start') return { start: `${month}-01`, end: `${month}-15` };
  if (precision === 'half-end') return { start: `${month}-16`, end: monthBounds(month).end };
  return { start: value, end: value };
}
const dateRange = periodBounds;

// Old month forecasts remain stored as months. The planning point is a read-only
// anchor; it must never replace a recorded date or silently move past today.
export function planningDate(value, precision = 'day') {
  if (!validDate(value)) return null;
  return ['month','half-start','half-end'].includes(precision) ? `${value.slice(0,7)}-15` : value;
}

function halfPeriod(date) {
  if (!validDate(date)) return { date: null, precision: null };
  const second = Number(date.slice(8)) > 15;
  return { date: `${date.slice(0, 7)}-${second ? '16' : '01'}`, precision: second ? 'half-end' : 'half-start' };
}

function roundedRange(range) {
  if (!range?.start || !range?.end) return null;
  return { ...range, start: monthBounds(range.start.slice(0, 7)).start, end: monthBounds(range.end.slice(0, 7)).end };
}

export function migrateState(original) {
  if (!original || ![1, 2].includes(original.schemaVersion)) fail('Format de données du potager non reconnu.');
  if (original.schemaVersion === 2) { validateState(original); return copy(original); }
  for (const key of ARRAY_KEYS) if (!Array.isArray(original[key])) fail(`Liste « ${key} » invalide.`);
  const state = copy(original), mapping = new Map(), merged = new Map();
  for (const board of state.boards) {
    if (!board || typeof board.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(board.id) || mapping.has(board.id)) fail('Ancien identifiant de bac invalide ou dupliqué.');
    assertText(board.name, 'Ancien nom du bac', true);
    if (typeof board.active !== 'boolean') fail('Ancienne activation de bac invalide.');
    if (!Number.isInteger(board.bed) || board.bed < 1) fail('Numéro de bac invalide.');
    const legacy = present(board.side);
    if (legacy && !['Nord', 'Sud'].includes(board.side)) fail('Ancienne position de planche invalide.');
    const targetId = legacy ? `b${board.bed}` : board.id;
    mapping.set(board.id, { id: targetId, offset: board.side === 'Nord' ? 9 : 0, legacy });
    let target = merged.get(board.bed);
    if (!target) {
      target = { ...copy(board), id: targetId, name: legacy ? `Bac ${board.bed}` : board.name, active: !!board.active };
      delete target.side;
      if (legacy) target.legacyBoards = [];
      merged.set(board.bed, target);
    } else if (!legacy || !target.legacyBoards || target.legacyBoards.some(item => item.side === board.side)) fail('Plusieurs emplacements incompatibles portent le même numéro de bac.');
    if (legacy) {
      target.legacyBoards.push(copy(board));
      target.active ||= !!board.active;
      const exposures = unique(target.legacyBoards.map(item => item.exposure).filter(Boolean));
      target.exposure = exposures.length === 1 ? exposures[0] : '';
      target.notes = target.legacyBoards.filter(item => item.notes).map(item => `${item.side} : ${item.notes}`).join('\n');
    }
  }
  state.boards = [...merged.values()].sort((a, b) => a.bed - b.bed);
  for (const collection of ['cycles', 'events', 'photos']) for (const item of state[collection]) {
    if (!item.boardId) continue;
    const target = mapping.get(item.boardId);
    if (!target) fail('Un ancien emplacement référencé est introuvable.');
    if (target.legacy && collection === 'cycles') {
      if (!Array.isArray(item.cells) || item.cells.some(cell => !Number.isInteger(cell) || cell < 0 || cell > 8)) fail('Ancien carré invalide.');
      item.cells = item.cells.map(cell => cell + target.offset);
    }
    if (item.boardId !== target.id) item.legacyBoardId = item.boardId;
    item.boardId = target.id;
  }
  const migrateForecast = (item, field, precisionField) => {
    if (!item[field]) return;
    if (!validDate(item[field])) fail('Une ancienne date prévisionnelle est invalide.');
    if ((item[precisionField] || 'day') !== 'day') return;
    item.legacyPlanning = { ...(item.legacyPlanning || {}), [field]: item[field], [precisionField]: item[precisionField] || 'day' };
    const period = halfPeriod(item[field]); item[field] = period.date; item[precisionField] = period.precision;
  };
  for (const cycle of state.cycles) { migrateForecast(cycle, 'plannedStart', 'startPrecision'); migrateForecast(cycle, 'plannedEnd', 'endPrecision'); }
  for (const lot of state.lots) migrateForecast(lot, 'plannedSow', 'plannedSowPrecision');
  state.schemaVersion = 2;
  validateState(state);
  return state;
}

function plannedRange(cycle) {
  return {
    start: cycle.actualSoilPreparation && (!cycle.actualStart || cycle.actualSoilPreparation < cycle.actualStart) ? cycle.actualSoilPreparation : cycle.actualStart || dateRange(cycle.plannedStart, cycle.startPrecision).start,
    end: cycle.actualEnd || dateRange(cycle.plannedEnd, cycle.endPrecision).end,
  };
}

// A context belongs to one synchronous calculation/render. It must not survive
// changes to state; no global cache can safely observe this mutable data model.
export function createPlanningContext(state, today = utcToday()) {
  return { state, today, crops: new Map(), cycleCrops: new WeakMap(), proposals: new WeakMap(), ranges: new WeakMap(), dateLabels: new Map() };
}

function planningContextFor(state, today, context) {
  return context?.state === state && context.today === today ? context : createPlanningContext(state, today);
}

function contextCrop(state, cropId, context) {
  if (!context) return resolveCrop(state, cropId);
  if (!context.crops.has(cropId)) context.crops.set(cropId, resolveCrop(state, cropId));
  return context.crops.get(cropId);
}

function contextProposal(state, cycle, context) {
  if (!context.proposals.has(cycle)) context.proposals.set(cycle, suggestCycleDefaults(state, cycle.cropId, { ...cycle, cropSnapshot: cycleCrop(state, cycle, context), planningContext: context }));
  return context.proposals.get(cycle);
}

// An annual seasonal calendar says when a crop can be grown. It cannot say
// how long a particular planting occupies its square. Reviewed forecasts use
// their dated cultivation profile, even when an older saved end is missing or
// stale. Facts and the fiche recorded with them remain authoritative.
export function calculatedCycleRange(state, cycle, today = utcToday(), planningContext = null) {
  const context = planningContextFor(state, today, planningContext);
  if (context.ranges.has(cycle)) return { ...context.ranges.get(cycle) };
  const crop = cycleCrop(state, cycle, context), range = plannedRange(cycle);
  if (crop?.harvestPlan && !cycle.actualEnd) {
    const proposal = contextProposal(state, cycle, context);
    range.end = proposal.computedEndDate;
    if (!cycle.actualStart && !cycle.actualSoilPreparation) range.start = proposal.plantingDate;
  }
  if ((cycle.actualStart || cycle.actualSoilPreparation) && !cycle.actualEnd && range.end && range.end < today) range.end = null;
  context.ranges.set(cycle, { ...range });
  return range;
}

function overlaps(a, b) {
  return !!a.start && !!b.start && a.start <= (b.end || '9999-12-31') && b.start <= (a.end || '9999-12-31');
}

export function createInitialState(crops = [], config = {}) {
  const state = {
    schemaVersion: config.boards?.some(board => present(board.side)) ? 1 : 2, revision: 0,
    settings: { location: '', month: utcToday().slice(0, 7), rotationScope: 'crop', rotationAnchor: 'lastYear', ...(config.settings || {}) },
    boards: copy(config.boards || []), crops: copy(crops), cycles: [], lots: [], events: [], photos: [],
  };
  return state.schemaVersion === 1 ? migrateState(state) : state;
}

export function resolveCrop(state, cropId) {
  const visited = new Set();
  function visit(target) {
    const raw = state.crops.find(crop => crop.id === target);
    if (!raw) return null;
    if (visited.has(target)) fail('Une variété ne peut pas hériter d’elle-même.');
    visited.add(target);
    const parent = raw.parentId ? visit(raw.parentId) : null;
    const result = parent ? copy(parent) : {};
    // The alternatives of a general fiche are not a height of its varieties.
    if(parent?.heightProfilesScope==='general-only'){delete result.heightProfiles;delete result.heightProfilesScope;}
    // An index is a role of this fiche, never the role of its descendants.
    if(parent){delete result.planningRole;delete result.referenceCropIds;if(parent.planningRole==='reference'){delete result.planningBlocked;delete result.planningBlockReasons;}}
    if (parent && present(raw.harvestDelay)) {
      result.harvestDelayByMethod = null;
      result.harvestDelayByPlantingMonth = null;
    }
    for (const [key, value] of Object.entries(raw)) {
      if (parent && raw.planningBlocked === true && value === null && ['harvestDelay','harvestDelayByMethod','harvestDelayByPlantingMonth','harvestPlan','nurseryDays','nurseryDaysMin','nurseryDaysMax','nurseryMonths','nurseryMonthsMin','nurseryMonthsMax','occupancyDaysMin','occupancyDaysMax','occupancyMonthsMin','occupancyMonthsMax','occupancyYears','planningDurations','planningDefaults','soilPreparationDelay'].includes(key)) {
        result[key] = null;
      } else if (parent && ['planningDefaults', 'planningDurations', 'cultureGuide', 'harvestDelayByMethod'].includes(key) && value && typeof value === 'object' && !Array.isArray(value)) {
        result[key] = { ...copy(result[key] || {}), ...Object.fromEntries(Object.entries(value).filter(([, field]) => present(field)||(key==='planningDefaults'&&field===null&&(raw.planningBlocked===true||present(value.quantityPerSquare)||present(value.quantityPerFootprint)))).map(([name, field]) => [name, copy(field)])) };
        if(key==='planningDefaults'&&present(value.quantityPerFootprint)&&!present(value.quantityPerSquare))delete result[key].quantityPerSquare;
        if(key==='planningDefaults'&&present(value.quantityPerSquare)&&!present(value.quantityPerFootprint))delete result[key].quantityPerFootprint;
      } else if (['harvestDelayByMethod', 'harvestDelayByPlantingMonth'].includes(key) && value === null && present(raw.harvestDelay)) {
        // An explicit personal duration replaces inherited method-specific estimates.
        result[key] = null;
      } else if (!parent || present(value)) result[key] = copy(value);
    }
    result.id = raw.id;
    result.parentId = raw.parentId || null;
    result.name = raw.name;
    result.rootId = parent?.rootId || raw.id;
    if (parent?.family) result.family = parent.family;
    return result;
  }
  return visit(cropId);
}

export function getHeightProfiles(crop = {}) {
  if(!crop||knownHeight(crop)!==null)return [];
  return Array.isArray(crop.heightProfiles)?crop.heightProfiles.filter(profile=>profile&&typeof profile.id==='string'&&typeof profile.label==='string'&&knownHeight(profile)!==null):[];
}

export function applyHeightProfile(crop, profileId) {
  if(!crop)return crop;
  const profile=getHeightProfiles(crop).find(item=>item.id===profileId);
  if(!profile)return crop;
  return withHeightProfile(crop,profile);
}

function withHeightProfile(crop,profile) {
  return {...crop,heightCm:profile.heightCm??profile.heightMaxCm,heightMinCm:profile.heightMinCm??null,heightMaxCm:profile.heightMaxCm??profile.heightCm,heightProfileId:profile.id,heightProfileLabel:profile.label};
}

function captureCropSnapshot(state,cycle) {
  const crop=resolveCrop(state,cycle.cropId),fixed=cycle.heightProfileSnapshot;
  return copy(fixed&&fixed.id===cycle.heightProfileId?withHeightProfile(crop,fixed):applyHeightProfile(crop,cycle.heightProfileId));
}

function cycleCrop(state, cycle, context = null) {
  if (context?.cycleCrops.has(cycle)) return context.cycleCrops.get(cycle);
  // Domain consumers only read this fiche. Copying its source texts repeatedly
  // for every neighbour dominated the placement calculation.
  const current=contextCrop(state,cycle.cropId,context);
  let crop = cycle.cropSnapshot || current;
  if(cycle.cropSnapshot&&!cycle.actualStart&&!cycle.actualSoilPreparation&&current){
    // Old forecasts can contain a timing snapshot. Refresh only their height
    // information; their dates and all other captured cultivation values stay put.
    crop={...crop,...Object.fromEntries(['heightCm','heightMinCm','heightMaxCm','heightProfiles','heightProfilesScope'].map(key=>[key,current[key]]))};
  }
  const fixed=cycle.heightProfileSnapshot;
  crop=fixed&&fixed.id===cycle.heightProfileId?withHeightProfile(crop,fixed):applyHeightProfile(crop,cycle.heightProfileId);
  context?.cycleCrops.set(cycle, crop);
  return crop;
}

export function estimateEndRange(state, cycle) {
  const crop = cycleCrop(state, cycle);
  if (!crop || crop.planningConflicts?.includes('occupancy') || !['sowing', 'planting'].includes(crop.occupancyReference)) return null;
  let start = cycle.actualStart ? dateRange(cycle.actualStart) : dateRange(cycle.plannedStart, cycle.startPrecision);
  if (crop?.occupancyReference === 'sowing') {
    const lot = state.lots.find(item => item.id === cycle.lotId && item.cropId === cycle.cropId);
    if (lot?.actualSow) start = dateRange(lot.actualSow);
    else if (cycle.method === 'direct') { /* Entry into the square is the sowing date. */ }
    else if (lot?.plannedSow) start = dateRange(lot.plannedSow, lot.plannedSowPrecision);
    else if (cycle.method === 'nursery') start = sowingRange(state, cycle, start);
    else return null;
  }
  if (!crop || !start.start) return null;
  const preference = crop.occupancyDurationPreference;
  if (preference === 'year') return present(crop.occupancyYears) ? { start: addCalendarMonths(start.start, crop.occupancyYears * 12), end: addCalendarMonths(start.end, crop.occupancyYears * 12), unit: 'year', estimated: true } : null;
  if ((!preference || preference === 'month') && present(crop.occupancyMonthsMin) && present(crop.occupancyMonthsMax)) {
    return { start: addCalendarMonths(start.start, crop.occupancyMonthsMin), end: addCalendarMonths(start.end, crop.occupancyMonthsMax), unit: 'month', estimated: true };
  }
  if ((!preference || preference === 'day') && present(crop.occupancyDaysMin) && present(crop.occupancyDaysMax)) {
    return { start: addDays(start.start, crop.occupancyDaysMin), end: addDays(start.end, crop.occupancyDaysMax), unit: 'day', estimated: true };
  }
  return null;
}

function sowingRange(state, cycle, start) {
  const crop = cycleCrop(state, cycle);
  if (!start.start) return { start: null, end: null, note: '' };
  if (present(cycle.nurseryDaysOverride)) return { start: addDays(start.start, -Number(cycle.nurseryDaysOverride)), end: addDays(start.end, -Number(cycle.nurseryDaysOverride)), note: 'Délai de pépinière personnalisé pour cette culture.' };
  if (crop?.planningConflicts?.includes('nursery')) return { start: null, end: null, note: 'La fiche contient des délais de pépinière contradictoires ; précise un délai adapté pour calculer le semis.' };
  if (crop?.nurseryDurationPreference) {
    if (crop.nurseryDurationPreference === 'days' && present(crop.nurseryDays)) return { start: addDays(start.start, -crop.nurseryDays), end: addDays(start.end, -crop.nurseryDays), note: 'Délai en jours retenu dans la fiche.' };
    if (crop.nurseryDurationPreference === 'day-range' && present(crop.nurseryDaysMin) && present(crop.nurseryDaysMax)) return { start: addDays(start.start, -crop.nurseryDaysMax), end: addDays(start.end, -crop.nurseryDaysMin), note: 'Fourchette de pépinière en jours retenue dans la fiche.' };
    if (crop.nurseryDurationPreference === 'months' && present(crop.nurseryMonths)) return sowingMonthRange({ ...crop, nurseryMonthsMin: null, nurseryMonthsMax: null }, start);
    return { start: null, end: null, note: 'Compléter le délai de pépinière dans l’unité choisie pour cette fiche.' };
  }
  const hasMonthRange = present(crop?.nurseryMonthsMin) && present(crop?.nurseryMonthsMax);
  const hasMonths = hasMonthRange || present(crop?.nurseryMonths);
  if (crop?.nurseryDaysApproximate && hasMonths) return sowingMonthRange(crop, start);
  if (crop?.nurseryDaysApproximate) return { start: null, end: null, note: 'Le délai en jours est une conversion approximative. Précise un délai adapté à tes conditions pour calculer ce semis.' };
  if (present(crop?.nurseryDaysMin) && present(crop?.nurseryDaysMax)) return { start: addDays(start.start, -crop.nurseryDaysMax), end: addDays(start.end, -crop.nurseryDaysMin), note: `Fenêtre calculée avec ${crop.nurseryDaysMin} à ${crop.nurseryDaysMax} jours de pépinière.` };
  if (hasMonths) return sowingMonthRange(crop, start);
  if (present(crop?.nurseryDays) && Number.isFinite(Number(crop.nurseryDays))) return { start: addDays(start.start, -Number(crop.nurseryDays)), end: addDays(start.end, -Number(crop.nurseryDays)), note: '' };
  return { start: null, end: null, note: 'Renseigner la durée entre semis et plantation pour calculer ce semis.' };
}

function sowingMonthRange(crop, start) {
  const min = Number(present(crop.nurseryMonthsMin) ? crop.nurseryMonthsMin : crop.nurseryMonths);
  const max = Number(present(crop.nurseryMonthsMax) ? crop.nurseryMonthsMax : crop.nurseryMonths);
  const label = min === max ? `${min}` : `${min} à ${max}`;
  const rounded = !Number.isInteger(min) || !Number.isInteger(max);
  return { start: addCalendarMonths(start.start, -Math.ceil(max)), end: addCalendarMonths(start.end, -Math.floor(min)), note: rounded ? `La fiche donne ${label} mois ; cette fenêtre indicative est arrondie aux mois voisins. Précise un délai en jours selon tes conditions pour l’affiner.` : `Délai de ${label} mois calendaires.` };
}

function nurseryDuration(crop, options = {}) {
  if (present(options.nurseryDaysOverride)) return {min:Number(options.nurseryDaysOverride),max:Number(options.nurseryDaysOverride),unit:'day'};
  if (crop.planningConflicts?.includes('nursery')) return null;
  const preference=crop.nurseryDurationPreference;
  let value;
  if (preference==='day-range') value={min:crop.nurseryDaysMin,max:crop.nurseryDaysMax,unit:'day'};
  else if (preference==='days') value={min:crop.nurseryDays,max:crop.nurseryDays,unit:'day'};
  else if (preference==='months') value={min:crop.nurseryMonths,max:crop.nurseryMonths,unit:'month'};
  else if (crop.nurseryDaysApproximate && (present(crop.nurseryMonths)||present(crop.nurseryMonthsMin))) value={min:crop.nurseryMonthsMin??crop.nurseryMonths,max:crop.nurseryMonthsMax??crop.nurseryMonths,unit:'month'};
  else if (present(crop.nurseryDaysMin)&&present(crop.nurseryDaysMax)) value={min:crop.nurseryDaysMin,max:crop.nurseryDaysMax,unit:'day'};
  else if (present(crop.nurseryMonths)||present(crop.nurseryMonthsMin)) value={min:crop.nurseryMonthsMin??crop.nurseryMonths,max:crop.nurseryMonthsMax??crop.nurseryMonths,unit:'month'};
  else if (!crop.nurseryDaysApproximate && present(crop.nurseryDays)) value={min:crop.nurseryDays,max:crop.nurseryDays,unit:'day'};
  return value&&Number.isFinite(value.min)&&Number.isFinite(value.max)&&value.min>=0&&value.max>=value.min?value:null;
}

function harvestDuration(crop, method, options = {}) {
  if(crop.planningConflicts?.includes('harvest'))return null;
  const month = Number(options.plannedStart?.slice(5, 7));
  const seasonal = crop.harvestDelayByPlantingMonth?.[month];
  const delay=(seasonal && (!seasonal.methods || seasonal.methods.includes(method)) ? seasonal : null)||crop.harvestDelayByMethod?.[method]||crop.harvestDelay;
  if(!delay||!['sowing','planting'].includes(delay.reference)||!['day','month'].includes(delay.unit)||!Number.isFinite(delay.min)||!Number.isFinite(delay.max)||delay.min<0||delay.max<delay.min||delay.methods&&!delay.methods.includes(method))return null;
  return copy(delay);
}

function durationLabel(duration) {
  if(!duration)return '';
  const number=value=>String(value).replace('.',',');
  return `${duration.approximate?'≈ ':''}${number(duration.min)}${duration.min!==duration.max?'–'+number(duration.max):''} ${duration.unit==='month'?'mois':duration.max===1?'jour':'jours'}`;
}

// A total duration from sowing is not a second duration after transplanting.
// Mixed units use a conservative 28–31-day month envelope for the overview;
// dated forecasts retain calendar months in suggestCycleDefaults.
function remainingAfterNursery(total, nursery) {
  if(!nursery)return null;
  if(total.unit===nursery.unit){const min=total.min-nursery.max,max=total.max-nursery.min;return min>=0&&max>=min?{min,max,unit:total.unit,derived:true}:null;}
  const envelope=d=>d.unit==='month'?{min:Math.floor(d.min*28),max:Math.ceil(d.max*31)}:d;
  const a=envelope(total),b=envelope(nursery),min=a.min-b.max,max=a.max-b.min;
  return min>=0&&max>=min?{min,max,unit:'day',derived:true,approximate:true}:null;
}

function shiftPlanningDuration(date, duration, direction=1) {
  if (!date || !duration || !Number.isFinite(duration.value)) return null;
  if (duration.unit==='day') return addDays(date,direction*duration.value);
  const whole=Math.floor(duration.value),fraction=duration.value-whole;
  const first=addCalendarMonths(date,direction*whole);
  if (!fraction) return first;
  const next=addCalendarMonths(date,direction*(whole+1));
  return addDays(first,Math.round((Date.parse(next)-Date.parse(first))/DAY*fraction));
}

function planningTargets(crop,method,options,nursery,harvest,sourceLabels) {
  const targetDurations={nurseryDays:null,harvestDays:null,soilPreparationDays:null};
  const make=(value,unit,basis,key,extra={})=>({value,unit,basis,label:durationLabel({min:value,max:value,unit}),sourceLabel:sourceLabels[key]||'',...extra});
  const explicit=crop.planningDurations||{};
  // Seasonal windows never supply a biological duration. This also applies to
  // older fiches that still carry the former planningTimingBasis flag.
  if (present(options.nurseryDaysOverride)) targetDurations.nurseryDays=make(Number(options.nurseryDaysOverride),'day','personal','sowingToPlanting',{scope:'culture'});
  else if (present(explicit.nurseryDays)) targetDurations.nurseryDays=make(explicit.nurseryDays,'day','personal','sowingToPlanting');
  else if (nursery) targetDurations.nurseryDays=make(nursery.min,nursery.unit,'text','sowingToPlanting');
  // A textual sow-to-harvest cycle describes its own nursery stage. Subtracting
  // a seasonal calendar gap instead can make the remaining time negative (for
  // example basil with a three-month calendar gap and a 60-day textual cycle).
  const nurseryTarget=targetDurations.nurseryDays;
  if (method==='direct') targetDurations.nurseryDays=make(0,'day','direct','sowingToPlanting');
  if (present(explicit.harvestDays)) targetDurations.harvestDays=make(explicit.harvestDays,'day','personal','plantingToHarvest');
  else if (harvest) {
    if (harvest.reference==='planting'||method==='direct') targetDurations.harvestDays=make(harvest.min,harvest.unit,'text','plantingToHarvest');
    else if (method!=='vegetative'&&nurseryTarget) {
      const fromSowing={value:harvest.min,unit:harvest.unit};
      if (harvest.unit===nurseryTarget.unit && harvest.min>=nurseryTarget.value) targetDurations.harvestDays=make(harvest.min-nurseryTarget.value,harvest.unit,'text','plantingToHarvest',{fromSowing,nursery:nurseryTarget});
      else if (harvest.unit!==nurseryTarget.unit) targetDurations.harvestDays={value:null,unit:'day',basis:'text',fromSowing,nursery:nurseryTarget,sourceLabel:sourceLabels.plantingToHarvest||'',label:`${durationLabel({min:harvest.min,max:harvest.min,unit:harvest.unit})} depuis le semis − ${nurseryTarget.label} de pépinière`};
    }
  }
  const soil=crop.soilPreparationDelay,anchor=options.actualStart||planningDate(options.plannedStart,options.startPrecision);
  if (present(explicit.soilPreparationDays)) targetDurations.soilPreparationDays=make(explicit.soilPreparationDays,'day','personal','soilPreparation');
  else if (soil && (!soil.months || anchor&&soil.months.includes(Number(anchor.slice(5,7))))) targetDurations.soilPreparationDays=make(soil.min,soil.unit,'text','soilPreparation');
  else if (present(crop.soilPreparationReminderDays)) targetDurations.soilPreparationDays=make(crop.soilPreparationReminderDays,'day','workflow-reminder','soilPreparation',{sourceLabel:'Rappel d’organisation choisi pour le potager',isReminder:true});
  const targetDays={},targetBasis={};
  for (const [key,target] of Object.entries(targetDurations)) {
    let days=target?.unit==='day'?target.value:null;
    if (anchor&&target) {
      if (key==='harvestDays'&&target.fromSowing) {
        const sow=shiftPlanningDuration(anchor,target.nursery,-1),end=shiftPlanningDuration(sow,target.fromSowing);
        days=end?Math.round((Date.parse(end)-Date.parse(anchor))/DAY):null;
        if (days!==null&&days<0) {targetDurations[key]=null;days=null;}
        else if (days!==null&&target.value===null) {target.value=days;target.label=durationLabel({min:days,max:days,unit:'day'});}
      } else if (target.unit==='month') {
        const end=shiftPlanningDuration(anchor,target,key==='harvestDays'?1:-1);
        days=end?Math.abs(Math.round((Date.parse(end)-Date.parse(anchor))/DAY)):null;
      }
    }
    targetDays[key]=days;targetBasis[key]=targetDurations[key]?.basis||null;
  }
  return {targetDurations,targetDays,targetBasis};
}

function timingCrop(state,cropId,options){
  let crop=options.cropSnapshot||contextCrop(state,cropId,options.planningContext);
  // Older forecasts may retain a fiche snapshot. A newly chosen organizational
  // reminder can apply to them without rewriting that snapshot or any fact.
  if(options.cropSnapshot&&state?.crops&&!options.actualStart&&!options.actualEnd){
    const current=contextCrop(state,cropId,options.planningContext);
    if(present(current?.soilPreparationReminderDays))crop={...crop,soilPreparationReminderDays:current.soilPreparationReminderDays};
  }
  return calculationCrop(crop);
}

export function getPlanningProfile(state, cropId, options = {}) {
  const crop=timingCrop(state,cropId,options);
  const modes=crop?.sowingModes||[];
  const method=options.method||crop?.planningDefaults?.method||(modes.includes('nursery')?'nursery':modes.includes('direct')?'direct':crop?.propagationKind&&crop.propagationKind!=='seed'?'vegetative':null);
  const result={method,methods:unique([...(modes.filter(m=>METHODS.includes(m))),...(crop?.propagationKind&&crop.propagationKind!=='seed'?['vegetative']:[]),...(crop?.planningDefaults?.method?[crop.planningDefaults.method]:[])]),ready:false,missing:[],labels:{sowingToPlanting:'',plantingToHarvest:''},sowingToPlanting:null,plantingToHarvest:null};
  result.protocol=crop?.cultivationProtocol||null;
  if(!crop){result.missing.push('CROP');return result;}
  if(crop.planningRole==='reference'){result.missing.push('CROP_REFERENCE');result.blockReasons=['Choisir une fiche précise depuis cette fiche de référence.'];return result;}
  if(crop.planningBlocked===true){
    result.missing.push('CROP_REVIEW');
    result.blockReasons=[...(crop.planningBlockReasons||[])];
    return result;
  }
  if(!METHODS.includes(method)){result.missing.push('METHOD');return result;}
  if(crop.cultivationProtocol==='wild-garlic'){
    result.ready=method==='direct';if(!result.ready)result.missing.push('METHOD');
    result.labels={sowingToPlanting:'Semis directement en place',plantingToHarvest:'Deuxième printemps après le semis, après établissement confirmé'};
    result.sourceLabels={...result.labels};result.targetDays={};result.targetDurations={};result.targetBasis={};result.protocol='wild-garlic';
    const soil=planningTargets(crop,method,options,null,null,result.sourceLabels);
    if(soil.targetDurations.soilPreparationDays)for(const key of ['targetDays','targetDurations','targetBasis'])result[key].soilPreparationDays=soil[key].soilPreparationDays;
    return result;
  }
  const nursery=nurseryDuration(crop,options),harvest=harvestDuration(crop,method,options);
  if(method==='nursery'){
    result.sowingToPlanting=nursery;
    if(!nursery)result.missing.push('NURSERY_DELAY');
    result.labels.sowingToPlanting=durationLabel(nursery);
  }else result.labels.sowingToPlanting=method==='direct'?'Semis directement en place':method==='vegetative'?'Bulbe ou division':'Plant déjà produit';
  if(harvest){
    if(harvest.reference==='planting'||method==='direct')result.plantingToHarvest={min:harvest.min,max:harvest.max,unit:harvest.unit,...(harvest.approximate?{approximate:true}:{}),...(harvest.derived?{derived:true}:{})};
    else if(method!=='vegetative')result.plantingToHarvest=remainingAfterNursery(harvest,nursery);
  }
  if(!result.plantingToHarvest)result.missing.push('HARVEST_DELAY');
  result.labels.plantingToHarvest=durationLabel(result.plantingToHarvest);
  result.sourceLabels={...result.labels};
  Object.assign(result,planningTargets(crop,method,options,nursery,harvest,result.sourceLabels));
  result.missing=result.missing.filter(code=>code!=='NURSERY_DELAY'&&code!=='HARVEST_DELAY');
  if(method==='nursery'&&!result.targetDurations.nurseryDays)result.missing.push('NURSERY_DELAY');
  if(!result.targetDurations.harvestDays)result.missing.push('HARVEST_DELAY');
  if(method==='nursery')result.labels.sowingToPlanting=result.targetDurations.nurseryDays?.label||'';
  result.labels.plantingToHarvest=result.targetDurations.harvestDays?.label||'';
  result.ready=result.missing.length===0;
  return result;
}

export function suggestCycleDefaults(state, cropId, options = {}) {
  const crop = timingCrop(state,cropId,options);
  const result = { quantity: null, method: null, plannedEnd: null, endPrecision: null, occupancyRange: null, harvestRange: null, harvestWindow:null, harvestEndDate:null, computedEndDate:null, occupancyKind:crop?.harvestPlan?.kind==='perennial'?'perennial':'annual', sowingRange: null, soilPreparationRange: null, plantingDate:null, sowingDate:null, soilPreparationDate:null, soilPreparationBasis:null, soilPreparationIsReminder:false, harvestDate:null, targetDays:{}, targetBasis:{}, targetDurations:{}, notes: [], explanations: [] };
  if (!crop) return result;
  if(crop.planningRole==='reference'){result.notes.push('Choisir une fiche précise depuis cette fiche de référence.');return result;}
  if(crop.planningBlocked===true){result.notes.push(...(crop.planningBlockReasons||[]));return result;}
  if (crop.planningTimingNote) result.notes.push(crop.planningTimingNote);
  const defaults = crop.planningDefaults || {};
  result.method = METHODS.includes(options.method) ? options.method : METHODS.includes(defaults.method) ? defaults.method : crop.sowingModes?.includes('nursery') ? 'nursery' : crop.sowingModes?.includes('direct') ? 'direct' : crop.propagationKind && crop.propagationKind !== 'seed' ? 'vegetative' : null;
  const count = options.cells?.length || 0;
  const perSquare = Number.isInteger(defaults.quantityPerSquare) && defaults.quantityPerSquare > 0 && count ? defaults.quantityPerSquare * count : null;
  const perFootprint = Number.isInteger(defaults.quantityPerFootprint) && defaults.quantityPerFootprint > 0 && Number.isInteger(crop.cellsNeeded) && count && count % crop.cellsNeeded === 0 ? defaults.quantityPerFootprint * count / crop.cellsNeeded : null;
  if (present(defaults.quantityPerSquare) && present(defaults.quantityPerFootprint) && perSquare !== perFootprint) result.notes.push('Les quantités par carré et par emprise ne concordent pas ; quantité à choisir manuellement.');
  else result.quantity = perSquare ?? perFootprint;
  if (result.quantity) result.explanations.push('Quantité calculée avec la densité explicite de la fiche et les carrés sélectionnés.');
  else result.notes.push('La fiche ne fournit pas de quantité exploitable pour cette emprise ; quantité à préciser.');
  if (!result.method) result.notes.push('Choisir le mode de mise en place ; la fiche ne donne pas de parcours unique.');
  const cycle = { ...options, cropId, method: result.method, cropSnapshot: crop };
  const start = options.actualStart ? dateRange(options.actualStart) : dateRange(options.plannedStart, options.startPrecision);
  const profile=getPlanningProfile(state,cropId,{...options,method:result.method,cropSnapshot:crop});
  for(const key of ['targetDays','targetBasis','targetDurations'])result[key]=profile[key]||{};
  result.plantingDate=options.actualStart||planningDate(options.plannedStart,options.startPrecision);
  if (!start.start || !result.method) return result;
  if (options.actualSoilPreparation) result.soilPreparationRange = { ...dateRange(options.actualSoilPreparation), actual: true };
  else if (crop.soilPreparationDelay) {
    const delay = crop.soilPreparationDelay;
    if (delay.months && !delay.months.includes(Number(start.start.slice(5, 7)))) {
      result.soilPreparationNote = present(crop.planningDurations?.soilPreparationDays)
        ? 'Le délai source de préparation concerne une autre saison ; le délai personnel en jours est utilisé pour cette planification.'
        : result.targetBasis.soilPreparationDays==='workflow-reminder'&&!options.actualStart
          ? 'Le délai source de préparation concerne une autre saison ; seul le rappel d’organisation est utilisé pour ce mois, sans imposer un temps de repos au sol.'
          : 'Le délai de préparation indiqué dans la fiche concerne une autre saison de mise en place. Aucune date de préparation n’est calculée pour ce mois.';
      result.notes.push(result.soilPreparationNote);
    } else {
      const shift = delay.unit === 'month' ? addCalendarMonths : addDays;
      result.soilPreparationRange = { start: shift(start.start, -Math.ceil(delay.max)), end: shift(start.end, -Math.floor(delay.min)) };
    }
  }

  const lot = state.lots.find(item => item.id === options.lotId && item.cropId === cropId);
  if (options.lotId && !lot) result.notes.push('Le lot sélectionné ne correspond pas à cette fiche ; choisis un lot de la même culture.');
  const sow = lot?.actualSow ? dateRange(lot.actualSow) : lot?.plannedSow ? dateRange(lot.plannedSow, lot.plannedSowPrecision) : result.method === 'direct' ? start : result.method === 'nursery' ? sowingRange(state, cycle, start) : null;
  result.sowingRange = lot?.actualSow ? { ...sow, actual: true } : sow?.start&&sow?.end ? sow : null;
  if (result.sowingRange) result.explanations.push(lot?.actualSow ? 'Le lot a déjà été semé ; sa date réelle est conservée exactement.' : result.method === 'direct' ? 'Le semis direct correspond à la mise en place dans le bac.' : lot?.plannedSow ? 'Fenêtre de semis prévue pour le lot sélectionné.' : 'Fenêtre de semis calculée depuis la plantation avec le délai de pépinière de la fiche.');
  else if (result.method === 'nursery') result.notes.push(sow?.note || 'Le délai entre semis et plantation est inconnu ; aucune date de semis n’est inventée.');
  if (result.sowingRange && sow?.note) result.notes.push(sow.note);
  const occupancy = estimateEndRange(state, cycle);
  if (!crop.harvestPlan && occupancy?.end && occupancy.end >= start.start) {
    result.occupancyRange = roundedRange(occupancy);
    result.plannedEnd = `${occupancy.end.slice(0, 7)}-01`; result.endPrecision = 'month';
    result.explanations.push('Fin proposée selon la borne haute de la durée d’occupation ; elle reste prévisionnelle jusqu’à la fin réelle.');
  } else if (!crop.harvestPlan) result.notes.push(crop.planningConflicts?.includes('occupancy') ? 'La fiche donne des durées d’occupation contradictoires : fin à choisir manuellement.' : 'Durée d’occupation ou point de départ insuffisamment documenté : fin à choisir manuellement.');
  let delay = harvestDuration(crop, result.method, options);
  if(delay?.reference==='sowing'&&['purchased','vegetative'].includes(result.method)){
    const profile=getPlanningProfile(state,cropId,{...options,method:result.method,cropSnapshot:crop});
    if(profile.plantingToHarvest)delay={...profile.plantingToHarvest,reference:'planting'};
  }
  if (delay && !crop.planningConflicts?.includes('harvest') && ['day', 'month'].includes(delay.unit) && Number.isFinite(delay.min) && Number.isFinite(delay.max) && delay.min >= 0 && delay.max >= delay.min) {
    const reference = delay.reference === 'planting' ? start : delay.reference === 'sowing' ? sow : null;
    if (reference?.start && reference?.end) {
      const harvest = delay.unit === 'month' ? { start: addCalendarMonths(reference.start, Math.floor(delay.min)), end: addCalendarMonths(reference.end, Math.ceil(delay.max)) } : { start: addDays(reference.start, delay.min), end: addDays(reference.end, delay.max) };
      result.harvestRange = harvest;
      result.explanations.push('Fenêtre de première récolte calculée avec le délai explicite de la fiche ; elle ne fixe pas la fin d’occupation.');
      if (delay.unit === 'month' && (!Number.isInteger(delay.min) || !Number.isInteger(delay.max))) result.notes.push('Le délai vers la première récolte est exprimé en fractions de mois ; la fenêtre est élargie aux mois voisins pour conserver son incertitude.');
    }
  }
  const targets=result.targetDurations;
  result.soilPreparationDate=options.actualSoilPreparation||shiftPlanningDuration(result.plantingDate,targets.soilPreparationDays,-1);
  if(!options.actualSoilPreparation&&!options.actualStart&&result.soilPreparationDate&&targets.soilPreparationDays?.basis==='workflow-reminder'){
    result.soilPreparationRange={start:result.soilPreparationDate,end:result.soilPreparationDate};
    result.explanations.push(`Rappel d’organisation ${targets.soilPreparationDays.label} avant ${result.method==='direct'?'le semis dans le carré':'la plantation'} ; ce repère n’impose pas de délai de repos au sol et ne réserve pas le carré.`);
  }
  if(result.method==='direct')result.sowingDate=result.plantingDate;
  else if(result.method==='nursery')result.sowingDate=lot?.actualSow||(!options.actualStart?(lot?.plannedSow?planningDate(lot.plannedSow,lot.plannedSowPrecision):shiftPlanningDuration(result.plantingDate,targets.nurseryDays,-1)):null);
  const harvestTarget=targets.harvestDays;
  if(harvestTarget?.fromSowing){
    const origin=lot?.actualSow||result.sowingDate||shiftPlanningDuration(result.plantingDate,harvestTarget.nursery,-1);
    result.harvestDate=shiftPlanningDuration(origin,harvestTarget.fromSowing);
  }else result.harvestDate=shiftPlanningDuration(result.plantingDate,harvestTarget);
  if(result.harvestDate&&result.harvestDate<result.plantingDate){result.harvestDate=null;result.notes.push('Le repère de récolte précède la mise en place ; préciser un délai cohérent dans la fiche.');}
  if (crop.harvestPlan) {
    const plan = crop.harvestPlan;
    if (plan.kind === 'perennial') {
      // Remaining in the ground for several years does not imply continuous
      // harvesting. The calendar intersects seasonal windows separately.
      result.computedEndDate = present(crop.occupancyYears) && crop.occupancyYears > 0
        ? addCalendarMonths(result.plantingDate, crop.occupancyYears * 12) : null;
      if (!result.computedEndDate) result.notes.push('Vivace : le plant reste en place jusqu’à sa fin de culture déclarée. Les récoltes restent saisonnières.');
    } else if (result.harvestDate) {
      let latestMaturity = result.harvestDate;
      const sourceDelay = harvestDuration(crop, result.method, options);
      // Personal harvest targets intentionally replace the source range. For
      // source delays, retain its latest maturity as the conservative release
      // point for a single harvest, without adding another growing season.
      if (sourceDelay && !present(crop.planningDurations?.harvestDays)) {
        const origin = sourceDelay.reference === 'planting' || result.method === 'direct'
          ? result.plantingDate
          : lot?.actualSow || result.sowingDate || shiftPlanningDuration(result.plantingDate, targets.nurseryDays, -1);
        const first = shiftPlanningDuration(origin, { value: sourceDelay.min, unit: sourceDelay.unit });
        const last = shiftPlanningDuration(origin, { value: sourceDelay.max, unit: sourceDelay.unit });
        if (first && last && last >= result.plantingDate) {
          result.harvestRange = { start: first < result.plantingDate ? result.plantingDate : first, end: last };
          if (last > latestMaturity) latestMaturity = last;
        }
      }
      let lastHarvest = latestMaturity;
      if (plan.kind === 'successive') {
        const durationEnd = plan.duration ? shiftPlanningDuration(result.harvestDate, plan.duration) : null;
        const fallback = !plan.duration ? estimateEndRange(state, { ...cycle, plannedStart: result.plantingDate, startPrecision: 'day' })?.end : null;
        lastHarvest = durationEnd || fallback || null;
        if (lastHarvest && lastHarvest < latestMaturity) lastHarvest = latestMaturity;
      }
      if (lastHarvest) {
        result.harvestWindow = { start: result.harvestDate, end: lastHarvest };
        result.harvestEndDate = lastHarvest;
        result.computedEndDate = lastHarvest;
        result.occupancyRange = { start: latestMaturity, end: lastHarvest, estimated: true };
        result.explanations.push(plan.kind === 'single'
          ? 'La fin prévue correspond à la récolte de cette série, au terme du délai de maturité indiqué dans la fiche.'
          : 'La fin prévue ajoute la durée de production de cette culture à sa première récolte ; elle ne prolonge pas le calendrier annuel.');
      } else result.notes.push('Préciser la durée de production après la première récolte pour calculer la fin prévue.');
    }
    result.plannedEnd = result.computedEndDate;
    result.endPrecision = result.plannedEnd ? 'day' : null;
    if (plan.note) result.notes.push(plan.note);
  } else result.computedEndDate = periodBounds(result.plannedEnd, result.endPrecision).end;
  result.protocol=crop.cultivationProtocol||null;
  const facts=options.id?effectiveEvents(state).filter(event=>event.cycleId===options.id):[];
  if(crop.cultivationProtocol==='endive-forcing'){
    const lift=facts.find(event=>event.type==='rootLift'),forcingStart=facts.find(event=>event.type==='forcingStart');
    result.rootLiftDate=lift?.date||result.harvestDate;result.rootLiftRange=lift?{start:lift.date,end:lift.date}:result.harvestRange;
    result.forcingDate=forcingStart?.date||options.forcing?.actualStart||options.forcing?.plannedStart||null;
    const delay=crop.forcingHarvestDelay||{min:30,max:40,unit:'day',reference:'forcing'};
    result.forcingConflict=result.forcingDate&&result.rootLiftDate&&result.forcingDate<result.rootLiftDate?`Le début de forçage choisi précède l’arrachage ${lift?'réalisé':'prévu'} des racines. Reporter le forçage ou rectifier la date erronée ; la date choisie n’a pas été déplacée.`:null;
    result.forcingHarvestDate=result.forcingDate&&!result.forcingConflict?addDays(result.forcingDate,delay.min):null;
    result.forcingHarvestEndDate=result.forcingDate&&!result.forcingConflict?addDays(result.forcingDate,delay.max):null;
    result.harvestDate=result.forcingHarvestDate;result.harvestRange=result.forcingHarvestDate?{start:result.forcingHarvestDate,end:result.forcingHarvestEndDate}:null;
    result.harvestWindow=result.harvestRange;result.harvestEndDate=result.forcingHarvestEndDate;
    result.notes.push('Le carré est libéré à l’arrachage confirmé. Le forçage commence séparément, hors bac, à la date choisie.');
    if(result.forcingConflict)result.notes.push(result.forcingConflict);
  }else if(crop.cultivationProtocol==='wild-garlic'){
    const emergence=facts.find(event=>event.type==='emergence'),established=facts.find(event=>event.type==='establishment');
    result.emergenceDate=emergence?.date||null;result.establishmentDate=established?.date||null;
    const sowDate=result.sowingDate||result.plantingDate,seedYear=Number(sowDate?.slice(0,4));
    const nextSpring=seedYear+(sowDate>`${seedYear}-03-01`?1:0);
    const firstSpring=nextSpring+(crop.firstHarvestSpringAfterSowing||2)-1;
    const earliest=Number.isFinite(firstSpring)?`${firstSpring}-03-01`:null;
    result.harvestDate=nextHarvestSeason(established?.date&&established.date>earliest?established.date:earliest,crop.harvestMonths?.length?crop.harvestMonths:[3,4,5]);
    result.harvestRange=result.harvestDate?{start:result.harvestDate,end:result.harvestDate}:null;
    result.harvestConditional=!established;result.harvestReady=!!established;
    result.computedEndDate=null;result.plannedEnd=null;result.endPrecision=null;result.occupancyKind='perennial';
    result.notes.push(established?'Première cueillette légère au printemps récoltable ; la souche reste en place.':'Première cueillette conditionnelle au deuxième printemps : confirmer la levée puis l’établissement avant toute récolte.');
  }else if(crop.harvestSeasonStart&&result.harvestDate){
    result.harvestDate=nextHarvestSeason(result.harvestDate,crop.harvestMonths);
    if(result.harvestRange){result.harvestRange.start=result.harvestDate;if(result.harvestRange.end<result.harvestDate)result.harvestRange.end=result.harvestDate;}
  }
  if(options.actualStart&&!options.actualSoilPreparation)result.soilPreparationDate=null;
  result.soilPreparationBasis=options.actualSoilPreparation?'actual':result.soilPreparationDate?(targets.soilPreparationDays?.basis||null):null;
  result.soilPreparationIsReminder=result.soilPreparationBasis==='workflow-reminder';
  result.intervalDays={nurseryDays:result.sowingDate&&result.plantingDate?Math.round((Date.parse(result.plantingDate)-Date.parse(result.sowingDate))/DAY):null,harvestDays:result.harvestDate&&result.plantingDate?Math.round((Date.parse(result.harvestDate)-Date.parse(result.plantingDate))/DAY):null,soilPreparationDays:result.soilPreparationDate&&result.plantingDate?Math.round((Date.parse(result.plantingDate)-Date.parse(result.soilPreparationDate))/DAY):null};
  if (!result.harvestDate&&crop.cultivationProtocol==='endive-forcing'&&!result.forcingConflict) result.notes.push('Choisir la date de début du forçage pour prévoir les chicons 30 à 40 jours plus tard.');
  else if (!result.harvestDate&&crop.cultivationProtocol!=='endive-forcing') result.notes.push('Aucun délai exploitable vers la première récolte ; le calendrier saisonnier de récolte reste indicatif.');
  else if(result.harvestDate)result.explanations.push('La date cible utilise les délais explicites retenus dans la fiche, indépendamment des fenêtres saisonnières. Les délais personnels restent prioritaires.');
  return result;
}

function placementFootprints(crop, anchor) {
  if (!crop || !Number.isInteger(anchor) || anchor < 0 || anchor > 17) return [];
  const count = crop.cellsNeeded || 1, row = Math.floor(anchor / 3), col = anchor % 3;
  let candidates = [];
  if(crop.requiredShape==='rectangle'){
    const height=crop.footprintRows,width=crop.footprintColumns;
    if(!Number.isInteger(height)||!Number.isInteger(width)||height<1||height>6||width<1||width>3)return [];
    for(let y=Math.max(0,row-height+1);y<=Math.min(row,6-height);y++)for(let x=Math.max(0,col-width+1);x<=Math.min(col,3-width);x++)candidates.push(Array.from({length:height},(_,dy)=>Array.from({length:width},(_,dx)=>(y+dy)*3+x+dx)).flat());
  } else if (crop.requiredShape === 'square-2x2') {
    for (const y of [row - 1, row]) for (const x of [col - 1, col]) if (y >= 0 && y < 5 && x >= 0 && x < 2) candidates.push([y * 3 + x, y * 3 + x + 1, (y + 1) * 3 + x, (y + 1) * 3 + x + 1]);
  } else if (crop.requiredShape === 'adjacent') {
    for (const other of [anchor + 1, anchor + 3, anchor - 1, anchor - 3]) if (other >= 0 && other < 18 && Math.abs(Math.floor(other / 3) - row) + Math.abs(other % 3 - col) === 1) candidates.push([anchor, other].sort((a, b) => a - b));
  } else {
    candidates = [Array.from({ length: 18 }, (_, index) => index).sort((a, b) => (Math.abs(Math.floor(a / 3) - row) + Math.abs(a % 3 - col)) - (Math.abs(Math.floor(b / 3) - row) + Math.abs(b % 3 - col)) || a - b).slice(0, count).sort((a, b) => a - b)];
  }
  return candidates;
}

export function suggestPlacementCells(state, cropId, options = {}) {
  const today = options.today || options.planningContext?.today || utcToday(), context = planningContextFor(state, today, options.planningContext);
  const crop = contextCrop(state, cropId, context), anchor = options.anchorCell;
  const result = { cells: [], notes: [], explanations: [] };
  if (!crop || !state.boards.some(board => board.id === options.boardId)) return result;
  const candidates = placementFootprints(crop, anchor);
  if (!candidates.length) return result;
  if (crop.cellsNeeded > 1 && !crop.requiredShape) result.notes.push('Emprise contiguë proposée ; vérifier sa disposition avec la fiche.');
  const start = dateRange(options.plannedStart, options.startPrecision);
  const occupied = new Set(state.cycles.filter(cycle => cycle.boardId === options.boardId && !cycle.cancelled && cycle.id !== (options.excludeCycleId || options.cycleId) && (!start.start || overlaps(start, calculatedCycleRange(state, cycle, today, context)))).flatMap(cycle => cycle.cells));
  candidates.sort((a, b) => a.filter(cell => occupied.has(cell)).length - b.filter(cell => occupied.has(cell)).length);
  result.cells = candidates[0] || [];
  result.explanations.push('Emprise proposée autour du carré choisi, dans les limites du bac de dix-huit carrés.');
  if (result.cells.some(cell => occupied.has(cell))) result.notes.push('Cette emprise comporte un carré déjà occupé sur la période ; vérifier le partage avant enregistrement.');
  return result;
}

const PLANNING_TAGS = ['first', 'center', 'corner', 'shade'];
const normalText = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ');
const placementText = crop => [crop.layout, ...(Array.isArray(crop.placementConstraints) ? crop.placementConstraints : [crop.placementConstraints])].filter(Boolean).join(' ');

// Manual choices (including []) take priority. Fallbacks only recognize explicit
// placement wording, never a plant centred inside its own square or a harvest order.
export function getPlanningTags(crop = {}) {
  if (Array.isArray(crop.planningTags)) return PLANNING_TAGS.filter(tag => crop.planningTags.includes(tag));
  const text = normalText(placementText(crop)), exposure = normalText(crop.exposure), tags = [];
  if (crop.placeFirst === true || /(?:placer|installer|positionner|planifier) (?:\w+ ){0,3}en premier/.test(text)) tags.push('first');
  if (crop.prefersCenter === true || /carre central possible|centre (?:de (?:la )?(?:planche|bac) )?(?:possible|adapte)|possible au centre/.test(text)) tags.push('center');
  if (crop.prefersCorner === true || /(?:en|dans un|dans l ) angle|angle (?:de planche|de bac|ou bordure|preferable|pour)|bordure.{0,20}angle|(?:un )?coin/.test(text)) tags.push('corner');
  if (crop.toleratesNeighborShade === true || /ombre toleree|ombre appreciee|ombre partielle|mi[- ]ombre|ombre en ete|davantage d ombre en ete|un peu d ombre toleree|legere ombre estivale toleree/.test(exposure)) tags.push('shade');
  return tags;
}

export const PLACEMENT_WARNING_CODES = ['SPACE', 'SHAPE', 'NORTH_POSITION', 'BORDER', 'CORNER_POSITION', 'OCCUPATION', 'AWAITING_END', 'ROTATION', 'ROTATION_PLANNED', 'NEIGHBOR_FAMILY', 'NEIGHBOR_ASSOCIATION', 'NEIGHBOR_SHADE', 'SUCCESSION_FAMILY', 'SUCCESSION_TYPE'];

// Evaluate every possible anchor before saving. Each anchor can have several
// valid footprints; prefer the footprint with the fewest placement conflicts.
// A caution is advisory, never a hidden prohibition or a persisted modification.
export function assessPlacement(state, cropId, options = {}) {
  const today = options.today || options.planningContext?.today || utcToday(), context = planningContextFor(state, today, options.planningContext);
  const crop = contextCrop(state, cropId, context), board = state.boards.find(item => item.id === options.boardId);
  const result = { cropId, boardId: options.boardId, candidates: [], warnings: [], notes: [] };
  if (!crop || !board) return result;
  const excludedId = options.excludeCycleId || options.cycleId || options.id;
  const defaults = suggestCycleDefaults(state, cropId, { ...options, cropSnapshot: crop, planningContext: context });
  const makeDraft = cells => {
    const draft = { ...options, id: excludedId || '__placement_preview__', cropId, cells, method: options.method || defaults.method, plannedEnd: Object.hasOwn(options, 'plannedEnd') ? options.plannedEnd : defaults.plannedEnd, endPrecision: options.endPrecision || defaults.endPrecision, actualStart: null, actualEnd: null, cropSnapshot: null, cancelled: false };
    context.proposals.set(draft, defaults);
    return draft;
  };
  const score = warnings => warnings.reduce((total, warning) => total + (['OCCUPATION', 'AWAITING_END'].includes(warning.code) ? 10 : ['ROTATION', 'ROTATION_PLANNED'].includes(warning.code) ? 5 : 1), 0);
  for (let anchorCell = 0; anchorCell < 18; anchorCell++) {
    const choices = placementFootprints(crop, anchorCell).map(cells => {
      const allWarnings = getWarnings(state, makeDraft(cells), today, context);
      const warnings = allWarnings.filter(warning => PLACEMENT_WARNING_CODES.includes(warning.code));
      return { anchorCell, cells, status: warnings.length ? 'caution' : 'ok', warnings, reasons: warnings.map(warning => warning.message), allWarnings };
    }).sort((a, b) => score(a.warnings) - score(b.warnings));
    if (choices[0]) {
      const { allWarnings, ...candidate } = choices[0];
      result.candidates.push(candidate);
      for (const warning of allWarnings.filter(warning => !PLACEMENT_WARNING_CODES.includes(warning.code))) if (!result.warnings.some(item => item.code === warning.code && item.relatedId === warning.relatedId)) result.warnings.push(warning);
    }
  }
  if (!periodBounds(options.plannedStart, options.startPrecision).start) result.notes.push('Choisis la période de mise en place pour vérifier les voisins et les cultures précédentes.');
  if (!options.plannedEnd && result.warnings.some(warning => warning.code === 'END_MISSING')) result.notes.push('Fin inconnue : les conflits sont évalués sans supposer que le carré sera libéré.');
  return result;
}

export function projectMonth(state, boardId, month, mode = 'plan', today = utcToday()) {
  const bounds = monthBounds(month);
  const context = createPlanningContext(state, today);
  if (!['plan', 'actual'].includes(mode)) fail('Vue de calendrier inconnue.');
  const cells = Array.from({ length: 18 }, (_, index) => ({ index, cycles: [] }));
  for (const cycle of state.cycles) {
    if (cycle.boardId !== boardId || cycle.cancelled) continue;
    let range;
    if (mode === 'actual') {
      if (!cycle.actualStart && !cycle.actualSoilPreparation) continue;
      range = { start: cycle.actualSoilPreparation && (!cycle.actualStart || cycle.actualSoilPreparation < cycle.actualStart) ? cycle.actualSoilPreparation : cycle.actualStart, end: cycle.actualEnd || today };
    } else {
      range = calculatedCycleRange(state, cycle, today, context);
    }
    if (!overlaps(bounds, range)) continue;
    for (const cell of cycle.cells || []) cells[cell]?.cycles.push(copy(cycle));
  }
  return { boardId, month, mode, cells };
}

function groupId(state, cropId, snapshot = null, context = null) {
  if (state.settings.rotationScope === 'variety') return cropId;
  return snapshot?.rootId || contextCrop(state, cropId, context)?.rootId || cropId;
}

function physicalCells(board, cells) {
  return cells.map(cell => ({ x: cell % 3, y: Math.floor(cell / 3) }));
}

function areNeighbors(state, a, b) {
  const ba = state.boards.find(board => board.id === a.boardId);
  const bb = state.boards.find(board => board.id === b.boardId);
  if (!ba || !bb || ba.bed !== bb.bed) return false;
  const ca = physicalCells(ba, a.cells || []), cb = physicalCells(bb, b.cells || []);
  return ca.some(x => cb.some(y => Math.abs(x.x - y.x) + Math.abs(x.y - y.y) === 1));
}

const cellLabel = cell => `${'ABCDEF'[Math.floor(cell / 3)]}${cell % 3 + 1}`;
const namedAssociationTargets = [
  [/\btomates?\b/, /^tomate\b/],
  [/\bpommes? de terre\b/, /^pomme de terre\b/],
  [/\bchoux\b|\bchou\b/, /^chou/],
  [/\bceleris? a cotes\b/, /^celeri a cotes\b/],
  [/\bceleris?[ -]raves?\b/, /^celeri[ -]rave\b/],
  [/\bnavets?\b/, /^navet\b/],
  [/\bradis noirs?\b/, /^radis noir\b/],
  [/\bharicots?\b/, /^haricot/],
  [/\bail\b/, /^ail\b/],
  [/\boignons?\b/, /^oignon\b/],
  [/\bechalotes?\b/, /^echalote\b/],
];

function explicitAssociationAdvice(state, source, target, context = null) {
  const names = [target.name, contextCrop(state, target.rootId, context)?.name].map(normalText);
  const lines = Array.isArray(source.placementConstraints) ? source.placementConstraints : [source.placementConstraints];
  return lines.filter(line => {
    const text = normalText(line);
    // Deliberately narrow: only an explicit avoid/separate instruction, not a
    // free-form mention, a positive association, or "ne pas éviter".
    return /^(?:eviter|eloigner)\b/.test(text.trim()) && namedAssociationTargets.some(([mention, identity]) => mention.test(text) && names.some(name => identity.test(name)));
  });
}

function knownHeight(crop) {
  const value = crop.heightMaxCm ?? crop.heightCm;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function explicitShadeConcern(crop) {
  return /(?:eviter|sans|ne pas).{0,90}ombre|voisins bas/.test(normalText(placementText(crop)));
}

function hasTallerSouthernNeighbor(crop, cells, otherCrop, otherCells) {
  const height = knownHeight(crop), otherHeight = knownHeight(otherCrop);
  return height !== null && otherHeight !== null && otherHeight > height && cells.some(cell => otherCells.includes(cell - 3));
}

const placementDateFormats = {};

export function getWarnings(state, cycle, today = utcToday(), planningContext = null) {
  const warnings = [];
  const context = planningContextFor(state, today, planningContext);
  const crop = cycleCrop(state, cycle, context);
  const board = state.boards.find(item => item.id === cycle.boardId);
  if (!crop || !board || cycle.cancelled) return warnings;
  const push = (code, message, relatedId = null, details = {}) => {
    if (!warnings.some(w => w.code === code && w.relatedId === relatedId)) warnings.push({ code, level: 'warning', message, relatedId, ...details });
  };
  if(getHeightProfiles(crop).length)push('HEIGHT_PROFILE_UNSPECIFIED',`Le port de ${crop.name} n’est pas précisé. Choisir nain, demi-grimpant ou à rames selon la fiche pour évaluer son ombre ; aucune hauteur n’est supposée.`,null,{level:'info'});
  const displayDate = (value, precision = 'day') => {
    if (!value) return 'à préciser';
    const key = precision === 'day' ? 'day' : 'month';
    const cacheKey = `${value}:${key}`;
    if (context.dateLabels.has(cacheKey)) return context.dateLabels.get(cacheKey);
    placementDateFormats[key] ||= new Intl.DateTimeFormat('fr-FR', { year: 'numeric', month: 'long', ...(key === 'day' ? { day: 'numeric' } : {}), timeZone: 'UTC' });
    const label = placementDateFormats[key].format(new Date(value + 'T12:00:00Z'));
    context.dateLabels.set(cacheKey, label);
    return label;
  };
  const range = calculatedCycleRange(state, cycle, today, context);
  if (!range.start) push('START_MISSING', 'Choisis une date ou un mois de mise en place.');
  if (!range.end && !cycle.actualEnd && crop.harvestPlan?.kind !== 'perennial' && !cycle.actualStart && !cycle.actualSoilPreparation) push('END_MISSING', 'La fin d’occupation reste à prévoir pour organiser la culture suivante.');
  if (cycle.actualStart && !cycle.actualEnd && range.end && range.end < cycle.actualStart) push('END_BEFORE_START', 'La fin prévue précède la mise en place réellement effectuée. Ajuste la fin prévue pour organiser la suite.');
  if (crop.cellsNeeded && (cycle.cells || []).length < crop.cellsNeeded) push('SPACE', `${crop.name} demande ${crop.cellsNeeded} carrés selon sa fiche ; ${(cycle.cells || []).length} sont sélectionnés.`);
  if (crop.requiredShape === 'square-2x2') {
    const rows = unique((cycle.cells || []).map(cell => Math.floor(cell / 3))).sort();
    const columns = unique((cycle.cells || []).map(cell => cell % 3)).sort();
    if ((cycle.cells || []).length !== 4 || rows.length !== 2 || columns.length !== 2 || rows[1] - rows[0] !== 1 || columns[1] - columns[0] !== 1) push('SHAPE', 'Cette fiche demande quatre carrés réunis en un bloc de deux sur deux.');
  }
  if (crop.requiredShape === 'adjacent') {
    const selected = cycle.cells || [];
    if (selected.length !== 2 || Math.abs(Math.floor(selected[0] / 3) - Math.floor(selected[1] / 3)) + Math.abs(selected[0] % 3 - selected[1] % 3) !== 1) push('SHAPE', 'Cette fiche demande deux carrés voisins partageant un côté.');
  }
  if(crop.requiredShape==='rectangle'&&!placementFootprints(crop,(cycle.cells||[])[0]).some(cells=>cells.length===(cycle.cells||[]).length&&cells.every(cell=>cycle.cells.includes(cell))))push('SHAPE',`Cette fiche demande un rectangle de ${crop.footprintRows} × ${crop.footprintColumns} carrés réunis.`);
  if (crop.prefersNorth && !physicalCells(board, cycle.cells || []).some(cell => cell.y === 5)) push('NORTH_POSITION', 'Cette fiche préconise le bord nord du bac pour limiter l’ombre portée sur les autres cultures.');
  const cornerText = normalText(placementText(crop));
  if ((crop.cornerRequired || ((crop.needsBorder || crop.borderRequired) && /(?:dans un angle|en angle)/.test(cornerText))) && ![0, 2, 15, 17].some(cell => (cycle.cells || []).includes(cell))) push('CORNER_POSITION', 'La disposition de cette fiche préconise un angle du bac ; l’emprise choisie ne touche aucun coin.');
  if (/ombre/i.test(board.exposure || '') && !/mi[- ]?ombre/i.test(board.exposure || '') && /soleil/i.test(crop.exposure || '') && !/ombre/i.test(crop.exposure || '')) {
    push('EXPOSURE', 'Cette fiche demande du soleil, alors que le bac est indiqué à l’ombre.');
  }
  const footprint = physicalCells(board, cycle.cells || []);
  const isInterior = cell => cell.x === 1 && cell.y > 0 && cell.y < 5;
  const missesBorder = crop.cellsNeeded > 1 ? footprint.every(isInterior) : footprint.some(isInterior);
  if ((crop.borderRequired || crop.needsBorder) && footprint.length && missesBorder) {
    push('BORDER', crop.cellsNeeded > 1 ? 'Cette culture demande une bordure d’allée ; son emprise ne touche aucune bordure extérieure du bac.' : 'Cette culture demande une bordure d’allée ; certains carrés sélectionnés sont à l’intérieur du bac.');
  }
  if ((crop.trellisRequired || crop.needsTrellis) && !cycle.trellis) push('TRELLIS', 'Prévoir le support ou le palissage indiqué dans la fiche.');
  const plantingStart = cycle.actualStart || dateRange(cycle.plannedStart, cycle.startPrecision).start;
  if (plantingStart) {
    const months = cycle.method === 'direct' ? crop.sowingCalendar?.direct || crop.sowingMonths : crop.plantingMonths;
    if (Array.isArray(months) && months.length && !months.map(Number).includes(Number(plantingStart.slice(5, 7)))) push('SEASON', 'La mise en place se situe hors des mois indiqués dans la fiche. Vérifie les conditions locales et la variété.');
  }
  if (cycle.method === 'nursery' && !cycle.actualStart) {
    const lot = state.lots.find(item => item.id === cycle.lotId);
    const sowingDate=contextProposal(state,cycle,context).sowingDate;
    if (!lot?.actualSow && sowingDate && sowingDate < today) push('SOWING_WINDOW_PAST', 'Date de semis planifiée passée : utiliser un lot déjà semé, adapter le parcours ou reporter la plantation.');
  }
  const previousByCell = new Map();
  for (const other of state.cycles) {
    if (other.id === cycle.id || other.cancelled || other.actualEnd && !other.actualStart) continue;
    const otherRange = calculatedCycleRange(state, other, today, context);
    const shared = other.boardId === cycle.boardId && intersection(other.cells || [], cycle.cells || []);
    const otherCrop = cycleCrop(state, other, context);
    const otherPlantingStart = other.actualStart || dateRange(other.plannedStart, other.startPrecision).start;
    const future = !!(plantingStart && otherPlantingStart && otherPlantingStart > plantingStart && !other.actualStart && !other.actualSoilPreparation);
    const timing = {
      ...(future ? { temporalRelation: 'future' } : {}),
      candidateStart: plantingStart, candidateEnd: range.end,
      relatedStart: otherPlantingStart, relatedEnd: otherRange.end,
      candidateStartPrecision: cycle.actualStart ? 'day' : cycle.startPrecision || 'day',
      candidateEndPrecision: cycle.actualEnd || crop.harvestPlan ? 'day' : cycle.endPrecision || 'day',
      relatedStartPrecision: other.actualStart ? 'day' : other.startPrecision || 'day',
      relatedEndPrecision: other.actualEnd || otherCrop?.harvestPlan ? 'day' : other.endPrecision || 'day',
    };
    // A missing end on a forecast is not evidence that two later seasons will
    // coexist. Actual, unclosed cultures remain protected as before.
    const candidateEndUnknown = range.start && otherRange.start && range.start < otherRange.start && !range.end && !cycle.actualStart && !cycle.actualSoilPreparation && crop.harvestPlan?.kind !== 'perennial';
    const otherEndUnknown = range.start && otherRange.start && otherRange.start < range.start && !otherRange.end && !other.actualStart && !other.actualSoilPreparation && otherCrop?.harvestPlan?.kind !== 'perennial';
    const uncertainTiming = candidateEndUnknown || otherEndUnknown;
    const release = range.end ? ` La fin d’occupation de cette culture est prévue pour ${displayDate(range.end, timing.candidateEndPrecision)}.` : '';
    const futureDate = displayDate(otherPlantingStart, timing.relatedStartPrecision);
    const futureFrom = `${timing.relatedStartPrecision === 'day' ? 'à partir du' : 'à partir de'} ${futureDate}`;
    const otherForecastEnd = otherCrop?.harvestPlan
      ? contextProposal(state, other, context).computedEndDate
      : dateRange(other.plannedEnd, other.endPrecision).end;
    if (shared && (other.actualStart || other.actualSoilPreparation) && !other.actualEnd && otherForecastEnd && range.start && otherForecastEnd < range.start) {
      push('AWAITING_END', `${otherCrop?.name || 'La culture précédente'} doit encore être déclarée terminée pour libérer réellement les carrés.`, other.id);
    } else if (shared && overlaps(range, otherRange) && !uncertainTiming) {
      push('OCCUPATION', future
        ? `Carré réservé à ${otherCrop?.name || 'une autre culture'} ${futureFrom}.${release} Les périodes prévues se chevauchent.`
        : `Occupation commune avec ${otherCrop?.name || 'une autre culture'} : vérifie si le partage des carrés est volontaire.`, other.id, timing);
    }
    if (shared && plantingStart && otherPlantingStart && otherPlantingStart < plantingStart) {
      const sharedFamilies=cropFamilies(crop).filter(family=>cropFamilies(otherCrop).includes(family));
      const mixedFamily=sharedFamilies.length&&(crop.botanicalFamilies?.length>1||otherCrop?.botanicalFamilies?.length>1);
      const sameGroup = groupId(state, cycle.cropId, cycle.cropSnapshot, context) === groupId(state, other.cropId, other.cropSnapshot, context)||mixedFamily;
      const delay = Number(otherCrop?.rotationYears);
      if (sameGroup && present(otherCrop?.rotationYears) && Number.isFinite(delay) && delay > 0) {
        let anchor;
        if (state.settings.rotationAnchor === 'plantingYear') anchor = other.actualStart || other.plannedStart;
        else if (other.actualStart) anchor = other.actualEnd || (today > other.actualStart ? today : other.actualStart);
        else anchor = otherRange.end;
        if (anchor) {
          const lastYear = Number(anchor.slice(0, 4));
          const year = Number(plantingStart.slice(0, 4));
          if (year > lastYear && year <= lastYear + delay) {
            const real = !!other.actualStart;
            push(real ? 'ROTATION' : 'ROTATION_PLANNED', `${real ? 'Culture précédente réalisée' : 'Selon la culture précédente seulement prévue'} : attendre ${delay} années suivantes sans ${crop.name}. Retour à partir de ${lastYear + delay + 1}${other.actualStart && !other.actualEnd && state.settings.rotationAnchor !== 'plantingYear' ? ' au plus tôt, à réévaluer après la fin réelle' : ''}.`, other.id);
          }
        }
      }
      if (otherRange.end && otherRange.end < range.start) {
        for (const cell of cycle.cells || []) {
          if (!(other.cells || []).includes(cell)) continue;
          const prior = previousByCell.get(cell);
          if (!prior || calculatedCycleRange(state, prior, today, context).end < otherRange.end) previousByCell.set(cell, other);
        }
      }
    }
    const neighborRange = other.actualStart && !other.actualEnd && otherRange.end && otherRange.end < today ? { ...otherRange, end: null } : otherRange;
    const near = shared || areNeighbors(state, cycle, other);
    if (otherCrop && near && overlaps(range, neighborRange)) {
      const location = (other.cells || []).map(cellLabel).join(', ');
      const advice = unique([...explicitAssociationAdvice(state, crop, otherCrop, context), ...explicitAssociationAdvice(state, otherCrop, crop, context)]);
      const commonFamilies=cropFamilies(crop).filter(family=>cropFamilies(otherCrop).includes(family));
      const sameFamily = !shared && commonFamilies.length>0;
      const shadeRisk = !shared && ((explicitShadeConcern(crop) && hasTallerSouthernNeighbor(crop, cycle.cells || [], otherCrop, other.cells || [])) || (explicitShadeConcern(otherCrop) && hasTallerSouthernNeighbor(otherCrop, other.cells || [], crop, cycle.cells || [])));
      if(!shared&&explicitShadeConcern(crop)&&getHeightProfiles(otherCrop).length)push('HEIGHT_PROFILE_NEIGHBOR_UNKNOWN',`Le port de ${otherCrop.name} (${location}) n’est pas précisé ; son ombre reste à vérifier sans lui attribuer une hauteur arbitraire.`,other.id,{level:'info',...timing});
      if (uncertainTiming && (shared || sameFamily || advice.length || shadeRisk)) {
        const unknownName = candidateEndUnknown ? crop.name : otherCrop.name;
        push('TIMING_UNCERTAIN', `La fin d’occupation prévue de ${unknownName} n’est pas renseignée. ${shared ? 'La disponibilité de ce carré' : 'Le voisinage'} avec ${otherCrop.name} (${location})${future ? `, prévu ${futureFrom},` : ''} reste à vérifier ; leur présence simultanée n’est pas établie.`, other.id, { ...timing, level: 'info', ...(otherEndUnknown ? { temporalRelation: 'previous' } : {}) });
        continue;
      }
      const neighborLabel = `${otherCrop.name} (${location})${future ? `, prévu ${futureFrom},` : ''}`;
      if (sameFamily) push('NEIGHBOR_FAMILY', `${neighborLabel} appartient aussi à la famille ${commonFamilies.join(', ')}. ${future ? `Les périodes prévues se chevauchent.${release} ` : ''}Diversifier les familles voisines est conseillé ; ce voisinage reste possible.`, other.id, timing);
      if (advice.length) push('NEIGHBOR_ASSOCIATION', `Voisinage ${future ? 'futur ' : ''}à vérifier avec ${neighborLabel.replace(/,$/, '')} : ${advice.join(' ')}${future ? release : ''}`, other.id, timing);
      if (shadeRisk) push('NEIGHBOR_SHADE', `Risque d’ombre ${future ? 'futur ' : ''}à vérifier avec ${neighborLabel.replace(/,$/, '')} : la culture située au sud est plus haute selon les fiches, et sa voisine demande d’éviter l’ombre. L’ombre réelle dépendra de la saison et de la croissance.${future ? release : ''}`, other.id, timing);
    }
  }
  for (const previous of new Set(previousByCell.values())) {
    const prevCrop = cycleCrop(state, previous, context);
    const commonFamilies=cropFamilies(crop).filter(family=>cropFamilies(prevCrop).includes(family));
    if (commonFamilies.length) push('SUCCESSION_FAMILY', `La culture précédente (${prevCrop.name}) appartient aussi à la famille ${commonFamilies.join(', ')}. Le livre conseille d’alterner les familles.`, previous.id);
    if (crop.type && prevCrop?.type === crop.type) push('SUCCESSION_TYPE', `Deux cultures de type « ${crop.type} » se succèdent ; le livre conseille d’alterner les types.`, previous.id);
  }
  return warnings;
}

function taskStatus(date, done, today) {
  return done ? 'done' : !date ? 'missing' : date < today ? 'overdue' : 'todo';
}

export function deriveTasks(state, today = utcToday(), planningContext = null) {
  const tasks = [];
  const context = planningContextFor(state, today, planningContext);
  const linkedLots = new Set();
  for (const cycle of state.cycles) {
    if (cycle.cancelled) continue;
    const crop = cycleCrop(state, cycle, context);
    const lot = state.lots.find(item => item.id === cycle.lotId);
    if (lot) linkedLots.add(lot.id);
    const proposal=contextProposal(state,cycle,context);
    const end = crop?.harvestPlan ? dateRange(proposal.computedEndDate) : dateRange(cycle.plannedEnd, cycle.endPrecision);
    const plannedStart = {start:proposal.plantingDate,end:proposal.plantingDate}, plannedEnd = crop?.harvestPlan ? end : roundedRange(end) || end;
    if (!['purchased', 'vegetative'].includes(cycle.method) && (!cycle.actualEnd || cycle.actualStart || lot?.actualSow)) {
      let date = proposal.sowingDate, dateEnd = proposal.sowingDate, note = proposal.sowingRange?.note||'';
      if (cycle.method === 'direct') note = 'Semis directement dans le carré.';
      const done = !!lot?.actualSow || (cycle.method === 'direct' && !!cycle.actualStart);
      const actualDate = lot?.actualSow || (cycle.method === 'direct' ? cycle.actualStart : null);
      const sowMonths = crop?.sowingCalendar?.[cycle.method] || crop?.sowingMonths || [];
      if (date && sowMonths.length && !sowMonths.map(Number).includes(Number(date.slice(5, 7)))) note += `${note ? ' ' : ''}Date calculée hors des mois de semis de la fiche : vérifier les conditions.`;
      const unrecordedPastSowing = !!cycle.actualStart && !done;
      tasks.push({ id: `sow-${cycle.id}`, cycleId: cycle.id, lotId: lot?.id || null, type: 'sowing', label: `${unrecordedPastSowing ? 'Renseigner le semis de' : 'Semer'} ${crop?.name || 'la culture'}`, date: unrecordedPastSowing ? null : actualDate || date, dateEnd: unrecordedPastSowing ? null : actualDate || dateEnd, status: unrecordedPastSowing ? 'missing' : taskStatus(dateEnd || date, done, today), note: unrecordedPastSowing ? 'La culture est déjà en place ; sa date de semis réelle n’est pas renseignée. Il ne s’agit pas d’un nouveau semis à effectuer.' : note });
    }
    if (cycle.actualSoilPreparation || (!cycle.actualEnd && (crop?.soilPreparationDelay || crop?.planningDurations?.soilPreparationDays!=null || present(crop?.soilPreparationReminderDays) || proposal.soilPreparationIsReminder || crop?.cultureGuide?.soilPreparation))) {
      const date=proposal.soilPreparationDate;
      const isReminder=proposal.soilPreparationIsReminder;
      tasks.push({ id: `soil-${cycle.id}`, cycleId: cycle.id, lotId: null, type: 'soilPreparation', label: isReminder?`Préparer le carré — rappel : ${crop?.name || 'la culture'}`:`Préparer la terre pour ${crop?.name || 'la culture'}`, date, dateEnd:date, status: cycle.actualSoilPreparation ? 'done' : cycle.actualStart ? 'missing' : taskStatus(date, false, today), note: crop?.cultureGuide?.soilPreparation || '', timingBasis:proposal.soilPreparationBasis, isReminder });
    }
    if (cycle.method !== 'direct' && (!cycle.actualEnd || cycle.actualStart)) tasks.push({ id: `plant-${cycle.id}`, cycleId: cycle.id, lotId: lot?.id || null, type: 'planting', label: `Planter ${crop?.name || 'la culture'}`, date: cycle.actualStart || plannedStart.start, dateEnd: cycle.actualStart || plannedStart.end, status: taskStatus(plannedStart.end || plannedStart.start, !!cycle.actualStart, today), note: plannedStart.start && !cycle.actualStart ? 'Date cible planifiée ; la réalisation doit être confirmée séparément.' : '' });
    const facts=effectiveEvents(state).filter(event=>event.cycleId===cycle.id);
    if(crop?.cultivationProtocol==='endive-forcing'){
      const lift=facts.find(event=>event.type==='rootLift'),forcing=facts.find(event=>event.type==='forcingStart'),harvest=facts.find(event=>event.type==='forcingHarvest'&&event.harvestType==='total');
      if(!cycle.actualEnd||lift)tasks.push({id:`lift-${cycle.id}`,cycleId:cycle.id,lotId:null,type:'rootLift',label:`Arracher les racines de ${crop.name}`,date:lift?.date||proposal.rootLiftDate,dateEnd:lift?.date||proposal.rootLiftRange?.end,status:taskStatus(proposal.rootLiftDate,!!lift,today),note:'L’arrachage confirmé libère le carré. Les racines peuvent attendre avant leur forçage.'});
      if(!cycle.actualEnd||lift||forcing){
        tasks.push({id:`force-${cycle.id}`,cycleId:cycle.id,lotId:null,boardId:null,outsideBed:true,type:'forcingStart',label:`Mettre les racines de ${crop.name} à forcer`,date:forcing?.date||proposal.forcingDate,dateEnd:forcing?.date||proposal.forcingDate,status:taskStatus(proposal.forcingDate,!!forcing,today),note:proposal.forcingConflict||'Hors bac. Choisir séparément la date et le lieu de forçage.'});
        if(proposal.forcingHarvestDate||harvest)tasks.push({id:`force-harvest-${cycle.id}`,cycleId:cycle.id,lotId:null,boardId:null,outsideBed:true,type:'forcingHarvest',label:`Récolter les chicons de ${crop.name}`,date:harvest?.date||proposal.forcingHarvestDate,dateEnd:harvest?.date||proposal.forcingHarvestEndDate,status:taskStatus(proposal.forcingHarvestDate,!!harvest,today),note:'Hors bac. La récolte totale termine ce lot, sans modifier la date de libération du carré.'});
      }
    }else{
      if(crop?.cultivationProtocol==='wild-garlic'&&!cycle.actualEnd){
        for(const [type,label,date] of [['emergence','Constater la levée',proposal.emergenceDate],['establishment','Confirmer l’établissement',proposal.establishmentDate]])tasks.push({id:`${type}-${cycle.id}`,cycleId:cycle.id,lotId:null,type,label:`${label} de ${crop.name}`,date:date||null,dateEnd:date||null,status:date?'done':'missing',note:'Jalon observé au jardin ; aucune date réelle n’est supposée.'});
        if(proposal.harvestReady){
          const harvest=facts.filter(event=>event.type==='harvest').sort((a,b)=>a.date.localeCompare(b.date))[0];
          tasks.push({id:`harvest-${cycle.id}`,cycleId:cycle.id,lotId:null,type:'harvest',label:`Prélever légèrement ${crop.name}`,date:harvest?.date||proposal.harvestDate,dateEnd:harvest?.date||proposal.harvestDate,status:taskStatus(proposal.harvestDate,!!harvest,today),note:'Souche établie ; récolte saisonnière, sans libérer le carré.'});
        }
      }
      tasks.push({ id: `end-${cycle.id}`, cycleId: cycle.id, lotId: lot?.id || null, type: 'end', label: `Confirmer la fin de ${crop?.name || 'la culture'}`, date: cycle.actualEnd || plannedEnd.start, dateEnd: cycle.actualEnd || plannedEnd.end, status: taskStatus(plannedEnd.end || plannedEnd.start, !!cycle.actualEnd, today), note: 'La récolte ne libère pas automatiquement le carré.' });
    }
  }
  for (const lot of state.lots) {
    if (linkedLots.has(lot.id)) continue;
    const crop = contextCrop(state, lot.cropId, context);
    const date=planningDate(lot.plannedSow,lot.plannedSowPrecision),range={start:date,end:date};
    tasks.push({ id: `sow-lot-${lot.id}`, cycleId: null, lotId: lot.id, type: 'sowing', label: `Semer ${crop?.name || lot.name}`, date: lot.actualSow || range.start, dateEnd: lot.actualSow || range.end, status: taskStatus(range.end, !!lot.actualSow, today), note: 'Lot sans carré destinataire.' });
  }
  const sorted = tasks.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id));
  const sowByLot = new Map();
  return sorted.filter(task => {
    if (task.type !== 'sowing' || !task.lotId) return true;
    const existing = sowByLot.get(task.lotId);
    if (!existing) { task.cycleIds = task.cycleId ? [task.cycleId] : []; sowByLot.set(task.lotId, task); return true; }
    if (task.cycleId) existing.cycleIds.push(task.cycleId);
    existing.note = 'Lot commun à plusieurs cultures : une seule opération de semis. Vérifier que le calendrier convient à toutes les destinations.';
    return false;
  });
}

export function buildSummary(state, today = utcToday()) {
  const context = createPlanningContext(state, today);
  return { tasks: deriveTasks(state, today, context), warnings: state.cycles.flatMap(cycle => getWarnings(state, cycle, today, context).map(w => ({ cycleId: cycle.id, ...w }))) };
}

function assertDate(value, label, required = false) {
  if (!present(value)) { if (required) fail(`${label} est obligatoire.`); return; }
  if (!validDate(value)) fail(`${label} : date invalide, utiliser AAAA-MM-JJ.`);
}

function assertNumber(value, label, { integer = false, minimum = 0, optional = true } = {}) {
  if (!present(value) && optional) return;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || (integer && !Number.isInteger(value))) fail(`${label} doit être ${integer ? 'un entier' : 'un nombre'} supérieur ou égal à ${minimum}.`);
}

function assertText(value, label, required = false) {
  if (!present(value) && !required) return;
  if (typeof value !== 'string' || (required && !value.trim()) || value.length > 100_000) fail(`${label} : texte invalide.`);
}

function assertPrecision(value, precision) {
  if (!PRECISIONS.includes(precision)) fail('Précision de date inconnue.');
  if (present(value) && precision.startsWith('half-') && value !== dateRange(value, precision).start) fail('Une prévision de début de mois utilise le 1er ; une prévision de fin de mois utilise le 16.');
}

function validateHeightProfile(profile) {
  if(!profile||typeof profile!=='object'||Array.isArray(profile)||typeof profile.id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(profile.id))fail('Profil de port invalide.');
  assertText(profile.label,'Nom du port',true);
  for(const key of ['heightCm','heightMinCm','heightMaxCm'])assertNumber(profile[key],'Hauteur du port',{minimum:1});
  if(knownHeight(profile)===null)fail('Renseigner une hauteur pour ce port.');
  if(present(profile.heightMinCm)&&present(profile.heightMaxCm)&&profile.heightMinCm>profile.heightMaxCm)fail('Les bornes de hauteur du port sont inversées.');
  if(present(profile.valueKind)&&!['upper-bound','approximate','range'].includes(profile.valueKind))fail('Nature du repère de hauteur inconnue.');
}

export function validateState(state) {
  if (!state || typeof state !== 'object' || state.schemaVersion !== 2) fail('Format de données du potager non reconnu.');
  if (!Number.isInteger(state.revision) || state.revision < 0) fail('Révision des données invalide.');
  for (const key of ARRAY_KEYS) {
    if (!Array.isArray(state[key]) || state[key].length > 100_000) fail(`Liste « ${key} » invalide.`);
    const ids = new Set();
    for (const item of state[key]) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(item.id) || ids.has(item.id)) fail(`Identifiant invalide ou dupliqué dans « ${key} ».`);
      ids.add(item.id);
    }
  }
  if (!state.settings || !validMonth(state.settings.month)) fail('Mois sélectionné invalide.');
  if (!['crop', 'variety'].includes(state.settings.rotationScope)) fail('Portée de rotation inconnue.');
  if (!['lastYear', 'plantingYear'].includes(state.settings.rotationAnchor)) fail('Départ du délai de rotation inconnu.');
  const has = (collection, value) => state[collection].some(item => item.id === value);
  const ref = (collection, value, label, required = false) => {
    if (!present(value)) { if (required) fail(`${label} est obligatoire.`); return; }
    if (!has(collection, value)) fail(`${label} introuvable.`);
  };
  const bedNumbers = new Set();
  for (const board of state.boards) {
    assertText(board.name, 'Nom du bac', true);
    if (!Number.isInteger(board.bed) || board.bed < 1 || present(board.side) || bedNumbers.has(board.bed)) fail('Numéro de bac invalide ou dupliqué.');
    bedNumbers.add(board.bed);
    if (typeof board.active !== 'boolean') fail('Activation du bac invalide.');
  }
  for (const crop of state.crops) {
    assertText(crop.name, 'Nom de la fiche', true);
    if (present(crop.planningBlocked) && typeof crop.planningBlocked !== 'boolean') fail('État de validation de la fiche invalide.');
    if (present(crop.planningBlockReasons) && (!Array.isArray(crop.planningBlockReasons) || crop.planningBlockReasons.some(reason=>typeof reason!=='string'||!reason.trim()))) fail('Points de la fiche à vérifier invalides.');
    if(present(crop.planningRole)&&crop.planningRole!=='reference')fail('Rôle de fiche inconnu.');
    if(present(crop.referenceCropIds)&&(!Array.isArray(crop.referenceCropIds)||crop.referenceCropIds.some(value=>typeof value!=='string'||!has('crops',value))))fail('Fiche de référence liée introuvable.');
    if(present(crop.botanicalFamilies)&&(!Array.isArray(crop.botanicalFamilies)||!crop.botanicalFamilies.length||crop.botanicalFamilies.some(value=>typeof value!=='string'||!value.trim())))fail('Familles du mélange invalides.');
    if(present(crop.quantityKind)&&!['plants','area'].includes(crop.quantityKind))fail('Unité de quantité de culture inconnue.');
    if(present(crop.cultivationProtocol)&&!['endive-forcing','wild-garlic'].includes(crop.cultivationProtocol))fail('Parcours spécial de culture inconnu.');
    if(crop.requiredShape==='rectangle'&&(!Number.isInteger(crop.footprintRows)||crop.footprintRows<1||crop.footprintRows>6||!Number.isInteger(crop.footprintColumns)||crop.footprintColumns<1||crop.footprintColumns>3||crop.footprintRows*crop.footprintColumns!==crop.cellsNeeded))fail('Dimensions de l’emprise rectangulaire invalides.');
    if(present(crop.harvestSeasonStart)&&typeof crop.harvestSeasonStart!=='boolean')fail('Option de récolte saisonnière invalide.');
    if(present(crop.firstHarvestSpringAfterSowing)&&(!Number.isInteger(crop.firstHarvestSpringAfterSowing)||crop.firstHarvestSpringAfterSowing<1))fail('Printemps de première récolte invalide.');
    for(const [field,reference,unit] of [['rootLiftDelay','sowing','month'],['forcingHarvestDelay','forcing','day']])if(present(crop[field])){const d=crop[field];if(!d||d.reference!==reference||d.unit!==unit||!Number.isFinite(d.min)||!Number.isFinite(d.max)||d.min<0||d.max<d.min)fail('Délai du parcours de forçage invalide.');}
    ref('crops', crop.parentId, 'Fiche générale');
    resolveCrop(state, crop.id);
    if(present(crop.heightProfilesScope)&&crop.heightProfilesScope!=='general-only')fail('Portée des profils de port inconnue.');
    if(present(crop.heightProfiles)){
      if(!Array.isArray(crop.heightProfiles)||crop.heightProfiles.length>12)fail('Liste des profils de port invalide.');
      crop.heightProfiles.forEach(validateHeightProfile);
      if(new Set(crop.heightProfiles.map(p=>p.id)).size!==crop.heightProfiles.length)fail('Les profils de port doivent avoir des identifiants distincts.');
    }
    for (const field of ['heightCm', 'nurseryDays', 'nurseryDaysMin', 'nurseryDaysMax', 'nurseryMonths', 'nurseryMonthsMin', 'nurseryMonthsMax', 'occupancyDaysMin', 'occupancyDaysMax', 'occupancyMonthsMin', 'occupancyMonthsMax', 'occupancyYears', 'rotationYears']) assertNumber(crop[field], field, { integer: !['heightCm', 'nurseryMonths', 'nurseryMonthsMin', 'nurseryMonthsMax'].includes(field) });
    if (present(crop.nurseryDurationPreference) && !['days', 'day-range', 'months'].includes(crop.nurseryDurationPreference)) fail('Unité de pépinière préférée inconnue.');
    if (present(crop.occupancyDurationPreference) && !['day', 'month', 'year'].includes(crop.occupancyDurationPreference)) fail('Unité d’occupation préférée inconnue.');
    if (present(crop.planningTimingBasis) && !['text', 'calendar'].includes(crop.planningTimingBasis)) fail('Base des délais de planification inconnue.');
    assertNumber(crop.cellsNeeded, 'Nombre de carrés', { integer: true, minimum: 1 });
    if (crop.cellsNeeded > 18) fail('Une culture ne peut réserver plus de dix-huit carrés dans un bac.');
    if (present(crop.planningDefaults)) {
      for (const field of ['quantityPerSquare', 'quantityPerFootprint']) assertNumber(crop.planningDefaults[field], field, { integer: true, minimum: 1 });
      if (present(crop.planningDefaults.method) && !METHODS.includes(crop.planningDefaults.method)) fail('Mode de mise en place par défaut inconnu.');
    }
    if (present(crop.planningDurations)) {
      const durations=crop.planningDurations;
      if (typeof durations!=='object'||Array.isArray(durations)) fail('Délais de planification invalides.');
      for (const [field,value] of Object.entries(durations)) {
        if (!['nurseryDays','harvestDays','soilPreparationDays'].includes(field)) fail('Délai de planification inconnu.');
        assertNumber(value,'Délai de planification',{integer:true});
      }
    }
    const validateHarvestDelay = delay => {
      if (!delay || typeof delay !== 'object' || Array.isArray(delay)) fail('Délai de récolte invalide.');
      assertNumber(delay.min, 'Délai minimal de récolte', { optional: false }); assertNumber(delay.max, 'Délai maximal de récolte', { optional: false });
      if (delay.min > delay.max || !['day', 'month'].includes(delay.unit) || !['sowing', 'planting'].includes(delay.reference)) fail('Délai de récolte invalide.');
      if (present(delay.methods) && (!Array.isArray(delay.methods) || !delay.methods.length || delay.methods.some(method => !METHODS.includes(method)))) fail('Parcours du délai de récolte invalide.');
    };
    if (present(crop.harvestDelay)) validateHarvestDelay(crop.harvestDelay);
    if (present(crop.harvestPlan)) {
      const plan = crop.harvestPlan;
      if (!plan || typeof plan !== 'object' || Array.isArray(plan) || !['single', 'successive', 'perennial'].includes(plan.kind)) fail('Organisation des récoltes invalide.');
      if (present(plan.duration)) {
        if (!plan.duration || typeof plan.duration !== 'object' || Array.isArray(plan.duration) || !['day', 'month'].includes(plan.duration.unit)) fail('Durée de production invalide.');
        assertNumber(plan.duration.value, 'Durée de production', { optional: false, minimum: 0 });
      }
      if (present(plan.basis) && !['source', 'estimate', 'personal'].includes(plan.basis)) fail('Origine de la durée de production invalide.');
      if (present(plan.note)) assertText(plan.note, 'Repère de durée de production');
    }
    if (present(crop.soilPreparationDelay)) {
      const delay = crop.soilPreparationDelay;
      if (!delay || typeof delay !== 'object' || !['day', 'month'].includes(delay.unit) || delay.reference !== 'planting') fail('Délai de préparation de la terre invalide.');
      assertNumber(delay.min, 'Délai minimal de préparation de terre', { optional: false });
      assertNumber(delay.max, 'Délai maximal de préparation de terre', { optional: false });
      if (delay.max < delay.min) fail('Les bornes du délai de préparation de la terre sont inversées.');
      if (delay.months !== undefined && (!Array.isArray(delay.months) || !delay.months.length || delay.months.some(month => !Number.isInteger(month) || month < 1 || month > 12) || unique(delay.months).length !== delay.months.length)) fail('Mois d’application du délai de préparation de la terre invalides.');
    }
    assertNumber(crop.soilPreparationReminderDays,'Rappel de préparation de terre',{integer:true});
    if (present(crop.harvestDelayByMethod)) {
      if (typeof crop.harvestDelayByMethod !== 'object' || Array.isArray(crop.harvestDelayByMethod)) fail('Délais de récolte par parcours invalides.');
      for (const [method, delay] of Object.entries(crop.harvestDelayByMethod)) {
        if (!METHODS.includes(method)) fail('Parcours du délai de récolte invalide.');
        if (present(delay)) validateHarvestDelay(delay);
      }
    }
    if (present(crop.harvestDelayByPlantingMonth)) {
      if (typeof crop.harvestDelayByPlantingMonth !== 'object' || Array.isArray(crop.harvestDelayByPlantingMonth)) fail('Délais saisonniers de récolte invalides.');
      for (const [month, delay] of Object.entries(crop.harvestDelayByPlantingMonth)) {
        if (!/^(?:[1-9]|1[0-2])$/.test(month)) fail('Mois du délai de récolte invalide.');
        validateHarvestDelay(delay);
      }
    }
    if (present(crop.cultureGuide)) {
      if (typeof crop.cultureGuide !== 'object' || Array.isArray(crop.cultureGuide)) fail('Texte de la fiche invalide.');
      for (const [field, value] of Object.entries(crop.cultureGuide)) {
        if (!['summary', 'sowing', 'soilPreparation', 'planting', 'maintenance', 'harvest'].includes(field)) fail('Rubrique de la fiche inconnue.');
        if (present(value)) assertText(value, 'Texte de la fiche');
      }
    }
    if (present(crop.planningConflicts) && (!Array.isArray(crop.planningConflicts) || crop.planningConflicts.some(item => typeof item !== 'string'))) fail('Liste de conflits de calendrier invalide.');
    if (present(crop.planningTags) && (!Array.isArray(crop.planningTags) || crop.planningTags.some(item => !PLANNING_TAGS.includes(item)))) fail('Repères de planification invalides.');
    for (const field of ['sowingMonths', 'plantingMonths', 'harvestMonths', 'seasonalHarvestMonths']) {
      if (present(crop[field]) && (!Array.isArray(crop[field]) || crop[field].some(m => !Number.isInteger(m) || m < 1 || m > 12))) fail(`Calendrier ${field} invalide.`);
    }
    if (present(crop.occupancyDaysMin) && present(crop.occupancyDaysMax) && crop.occupancyDaysMin > crop.occupancyDaysMax) fail('La durée minimale d’occupation dépasse la durée maximale.');
    if (present(crop.occupancyMonthsMin) && present(crop.occupancyMonthsMax) && crop.occupancyMonthsMin > crop.occupancyMonthsMax) fail('La durée minimale d’occupation dépasse la durée maximale.');
    if (present(crop.nurseryDaysMin) && present(crop.nurseryDaysMax) && crop.nurseryDaysMin > crop.nurseryDaysMax) fail('La durée minimale de pépinière dépasse la durée maximale.');
    if (present(crop.nurseryMonthsMin) && present(crop.nurseryMonthsMax) && crop.nurseryMonthsMin > crop.nurseryMonthsMax) fail('La durée minimale de pépinière dépasse la durée maximale.');
  }
  for (const lot of state.lots) {
    ref('crops', lot.cropId, 'Culture du lot', true);
    if (lot.trackingCounts !== undefined && typeof lot.trackingCounts !== 'boolean') fail('Option de comptage des semis invalide.');
    assertText(lot.seedReference, 'Référence de semence');
    assertDate(lot.plannedSow, 'Date de semis prévue'); assertDate(lot.actualSow, 'Date de semis réalisée');
    assertPrecision(lot.plannedSow, lot.plannedSowPrecision || 'day');
    for (const field of ['quantitySown', 'germinated', 'lost', 'transplanted']) assertNumber(lot[field], field, { integer: true, optional: false });
    assertNumber(lot.repotted, 'Plants repiqués', { integer: true });
    assertNumber(lot.quantityPlanned, 'Quantité de semis prévue', { integer: true });
    if (lot.trackingCounts !== false && lot.germinated > lot.quantitySown) fail('Le nombre de plants levés dépasse le nombre de graines semées.');
    if (lot.trackingCounts !== false && lot.lost + lot.transplanted > lot.germinated) fail('Les pertes et plantations dépassent les plants levés disponibles.');
  }
  for (const cycle of state.cycles) {
    ref('crops', cycle.cropId, 'Culture', true); ref('boards', cycle.boardId, 'Bac', true); ref('lots', cycle.lotId, 'Lot de semis');
    if(present(cycle.heightProfileId)&&(typeof cycle.heightProfileId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(cycle.heightProfileId)))fail('Port de la culture invalide.');
    if(present(cycle.heightProfileSnapshot)){
      validateHeightProfile(cycle.heightProfileSnapshot);
      if(cycle.heightProfileSnapshot.id!==cycle.heightProfileId)fail('Le port conservé ne correspond pas au port choisi.');
    }
    if (!Array.isArray(cycle.cells) || !cycle.cells.length || cycle.cells.length > 18 || cycle.cells.some(c => !Number.isInteger(c) || c < 0 || c > 17) || unique(cycle.cells).length !== cycle.cells.length) fail('Sélectionner de un à dix-huit carrés distincts.');
    if (!METHODS.includes(cycle.method)) fail('Mode de mise en place inconnu.');
    for (const field of ['plannedStart', 'plannedEnd', 'actualStart', 'actualEnd', 'actualSoilPreparation']) assertDate(cycle[field], field);
    assertPrecision(cycle.plannedStart, cycle.startPrecision); assertPrecision(cycle.plannedEnd, cycle.endPrecision);
    if (cycle.plannedStart && cycle.plannedEnd && dateRange(cycle.plannedStart, cycle.startPrecision).start > dateRange(cycle.plannedEnd, cycle.endPrecision).end) fail('La fin prévue précède la mise en place.');
    if (cycle.actualEnd && ((!cycle.actualStart && !cycle.actualSoilPreparation) || cycle.actualEnd < (cycle.actualStart || cycle.actualSoilPreparation))) fail('La fin réelle doit suivre la mise en place réelle.');
    if ((cycle.actualStart || cycle.actualSoilPreparation) && cycle.cancelled) fail('Une culture déjà mise en place doit être terminée, pas annulée.');
    if (cycle.actualStart && !cycle.cropSnapshot) fail('La fiche utilisée au moment de la plantation doit être conservée.');
    assertText(cycle.layoutNote, 'Disposition réalisée');
    if (cycle.actualSoilPreparation && cycle.actualStart && cycle.actualSoilPreparation > cycle.actualStart) fail('La préparation de terre ne peut pas suivre la plantation.');
    assertNumber(cycle.quantity, 'Quantité de plants', { integer: true, minimum: 1 });
    assertNumber(cycle.plantsLost, 'Plants perdus au jardin', { integer: true });
    if ((cycle.plantsLost || 0) > (cycle.quantity || 1)) fail('Les pertes au jardin dépassent le nombre de plants mis en place.');
    assertNumber(cycle.nurseryDaysOverride, 'Durée de pépinière', { integer: true });
    if (cycle.lotId && state.lots.find(l => l.id === cycle.lotId).cropId !== cycle.cropId) fail('Le lot de semis doit correspondre à la même fiche de culture.');
    if(present(cycle.forcing)){
      if(typeof cycle.forcing!=='object'||Array.isArray(cycle.forcing)||cycleCrop(state,cycle)?.cultivationProtocol!=='endive-forcing')fail('Lot de forçage invalide.');
      for(const field of ['plannedStart','actualStart','actualEnd'])assertDate(cycle.forcing[field],'Date de forçage');
      assertText(cycle.forcing.location,'Lieu de forçage');assertNumber(cycle.forcing.quantity,'Racines à forcer',{integer:true,minimum:1});
      if(cycle.forcing.actualStart&&(!cycle.actualEnd||cycle.forcing.actualStart<cycle.actualEnd))fail('Le forçage doit suivre la sortie des racines du bac.');
      if(cycle.forcing.actualEnd&&(!cycle.forcing.actualStart||cycle.forcing.actualEnd<cycle.forcing.actualStart))fail('La fin du forçage doit suivre son début.');
    }
  }
  for (const event of state.events) {
    assertDate(event.date, 'Date de l’événement', true);
    if (!EVENT_TYPES.includes(event.type)) fail('Type d’événement inconnu.');
    if (event.type === 'rectification') {
      const target = state.events.slice(0, state.events.indexOf(event)).find(item => item.id === event.eventId && item.type !== 'rectification');
      if (!target) fail('L’événement à rectifier est introuvable.');
      assertText(event.reason, 'Motif de rectification', true);
      validateEventChanges(target, event.changes);
    }
    ref('boards', event.boardId, 'Planche de l’événement'); ref('cycles', event.cycleId, 'Culture de l’événement'); ref('lots', event.lotId, 'Lot de l’événement');
    assertNumber(event.quantity, 'Quantité de l’événement');
    for (const field of ['seedReference', 'layoutNote']) assertText(event[field], field);
    if (event.harvestType !== undefined && (!['harvest','forcingHarvest'].includes(event.type) || !['partial', 'total'].includes(event.harvestType))) fail('Type de récolte invalide.');
    if(PROTOCOL_EVENTS.includes(event.type)){ref('cycles',event.cycleId,'Culture de l’étape',true);assertText(event.location,'Lieu de forçage');}
    if (event.cells !== undefined && (!Array.isArray(event.cells) || event.cells.some(cell => !Number.isInteger(cell) || cell < 0 || cell > 17) || unique(event.cells).length !== event.cells.length)) fail('Emplacement de l’événement invalide.');
    if (!Array.isArray(event.photoIds)) fail('Liste de photos invalide.');
    for (const photoId of event.photoIds) ref('photos', photoId, 'Photo', true);
  }
  for (const photo of state.photos) {
    assertDate(photo.date, 'Date de la photo', true);
    ref('boards', photo.boardId, 'Planche de la photo'); ref('cycles', photo.cycleId, 'Culture de la photo'); ref('events', photo.eventId, 'Événement de la photo');
  }
  const protocolFacts=effectiveEvents(state);
  for(const cycle of state.cycles)if(cycleCrop(state,cycle)?.cultivationProtocol)validateProtocolFacts(state,cycle,protocolFacts.filter(event=>event.cycleId===cycle.id));
  return true;
}

function upsert(state, collection, data, defaults = {}) {
  const current = data.id ? state[collection].find(item => item.id === data.id) : null;
  if (data.id && !current) fail('L’élément à modifier n’existe plus.');
  const value = { ...copy(defaults), ...copy(current || {}), ...copy(data), id: current?.id || id() };
  if (current) state[collection][state[collection].indexOf(current)] = value;
  else state[collection].push(value);
  return value;
}

function assertFuturePlanning(value, precision, label, today) {
  if (!present(value)) return;
  assertDate(value, label, true);
  if (dateRange(value, precision).end < today) fail(`${label} : une nouvelle prévision ne peut pas se situer dans le passé. Pour un fait déjà réalisé, utilise le journal ou la saisie d’une culture passée.`);
}

function assertUnchanged(data, current, fields, message) {
  for (const field of fields) {
    if (field in data && JSON.stringify(data[field]) !== JSON.stringify(current[field])) fail(message);
  }
}

function assertChangedPlanning(data, current, field, precisionField, label, today) {
  const nextDate = field in data ? data[field] : current?.[field];
  const previousPrecision = current?.[precisionField] || 'day';
  const nextPrecision = precisionField ? data[precisionField] ?? (current ? previousPrecision : 'month') : 'month';
  const changed = !current || nextDate !== current[field] || (precisionField && nextPrecision !== previousPrecision);
  if (!changed) return;
  // Existing past forecasts remain readable and can receive notes. A future
  // rescheduling is allowed, but silently erasing their old date is not.
  if (!present(nextDate) && present(current?.[field]) && dateRange(current[field], current[precisionField] || 'day').end < today) fail(`${label} appartient à une ancienne prévision. Conserve cette date ou reprogramme la culture à partir d’aujourd’hui.`);
  assertFuturePlanning(nextDate, nextPrecision, label, today);
  if (present(nextDate)) {
    if (!['day','month'].includes(nextPrecision)) fail(`${label} : choisis une date précise ou un mois entier pour une nouvelle prévision.`);
    if (nextPrecision==='month' && nextDate !== `${nextDate.slice(0, 7)}-01`) fail(`${label} : le mois prévu est enregistré au 1er du mois ; une date précise utilise la précision au jour.`);
    assertPrecision(nextDate, nextPrecision);
  }
}

function nurseryStockAtDate(state, lot, date) {
  const events = effectiveEvents(state).filter(event => event.lotId === lot.id);
  const germinationEvents = events.filter(event => event.type === 'germination');
  // An imported legacy lot may contain counts without detailed events. Its dates
  // cannot be reconstructed, so only dated histories support the extra check.
  if (!germinationEvents.length) return lot.germinated - lot.lost - lot.transplanted;
  const before = events.filter(event => event.date <= date);
  const amount = event => Number(event.quantity) || 0;
  const germinated = before.filter(event => event.type === 'germination').reduce((n, event) => n + amount(event), 0);
  const planted = before.filter(event => event.type === 'planting').reduce((n, event) => n + amount(event), 0);
  const lost = before.filter(event => {
    if (event.type !== 'loss') return false;
    const cycle = state.cycles.find(item => item.id === event.cycleId);
    return !cycle?.actualStart || event.date < cycle.actualStart;
  }).reduce((n, event) => n + amount(event), 0);
  return germinated - planted - lost;
}

export function applyAction(original, action, today = utcToday()) {
  validateState(original);
  if (!action || typeof action.type !== 'string') fail('Action inconnue.');
  const state = copy(original);
  const data = copy(action.data || {});
  switch (action.type) {
    case 'updateSettings': {
      const allowed = ['location', 'month', 'rotationScope', 'rotationAnchor'];
      for (const key of allowed) if (data[key] !== undefined) state.settings[key] = data[key];
      break;
    }
    case 'saveBoard': {
      const current = state.boards.find(item => item.id === data.id);
      if (!current) fail('Bac introuvable.');
      for (const key of ['name', 'active', 'exposure', 'notes']) if (data[key] !== undefined) current[key] = data[key];
      break;
    }
    case 'saveCrop': {
      upsert(state, 'crops', data, { name: '', parentId: null, family: '', type: '', heightCm: null, exposure: '', density: '', layout: '', cellsNeeded: 1, sowingModes: [], sowingMonths: [], plantingMonths: [], harvestMonths: [], nurseryDays: null, occupancyDaysMin: null, occupancyDaysMax: null, rotationYears: null, notes: '', source: { type: 'manual', verified: false }, reviewNeeded: [] });
      break;
    }
    case 'saveCycle': {
      const current = data.id ? state.cycles.find(item => item.id === data.id) : null;
      if(data.heightProfileId==='')data.heightProfileId=null;
      if(current&&present(data.cropId)&&data.cropId!==current.cropId&&!Object.hasOwn(data,'heightProfileId'))data.heightProfileId=null;
      const heightChanged=Object.hasOwn(data,'heightProfileId')&&(data.heightProfileId??null)!==(current?.heightProfileId??null);
      if(heightChanged&&(current?.actualStart||current?.actualSoilPreparation||current?.actualEnd))fail('Le port de cette culture est conservé après la préparation de terre ou la mise en place réalisée.');
      if(present(data.heightProfileId)&&(!current||heightChanged||data.cropId&&data.cropId!==current.cropId)){
        const profiles=getHeightProfiles(resolveCrop(state,data.cropId||current?.cropId));
        if(!profiles.some(profile=>profile.id===data.heightProfileId))fail('Choisir un port proposé par cette fiche de culture.');
      }
      if (current?.lotId && state.lots.find(lot => lot.id === current.lotId)?.actualSow) assertUnchanged(data, current, ['cropId', 'method', 'lotId'], 'La variété, le parcours et la série d’un semis réalisé sont conservés dans l’historique.');
      if (current?.actualEnd) assertUnchanged(data, current, ['cropId', 'boardId', 'cells', 'method', 'lotId', 'quantity', 'plannedStart', 'startPrecision', 'plannedEnd', 'endPrecision'], 'Cette culture est terminée ; son emplacement, son parcours et ses dates sont conservés dans l’historique.');
      if (current?.actualSoilPreparation) {
        assertUnchanged(data, current, ['cropId', 'boardId', 'cells'], 'La préparation de terre a été réalisée : cette culture reste attachée à son emplacement.');
        if (data.cancelled) fail('La préparation réalisée reste dans l’historique ; termine cette culture avec une récolte totale à zéro.');
      }
      if (current?.actualStart) {
        for (const field of ['cropId', 'boardId', 'cells', 'method', 'lotId', 'quantity']) if (field in data && JSON.stringify(data[field]) !== JSON.stringify(current[field])) fail('L’emplacement et la culture réalisés sont conservés dans l’historique. Termine cette culture puis crée la suivante.');
        assertUnchanged(data, current, ['plannedStart', 'startPrecision'], 'La mise en place a déjà été réalisée ; sa prévision d’origine est conservée. Tu peux ajuster la fin prévue de la culture en cours.');
        if (current.actualEnd) assertUnchanged(data, current, ['plannedEnd', 'endPrecision'], 'Cette culture est terminée ; ses dates sont conservées dans l’historique.');
        if (data.cancelled) fail('Une culture déjà commencée doit être déclarée terminée.');
      }
      if (!current) assertDate(data.plannedStart, 'Mise en place prévue', true);
      assertChangedPlanning(data, current, 'plannedStart', 'startPrecision', 'Mise en place prévue', today);
      assertChangedPlanning(data, current, 'plannedEnd', 'endPrecision', 'Fin d’occupation prévue', today);
      const effectiveStart = data.plannedStart ?? current?.plannedStart;
      const effectivePrecision = data.startPrecision ?? current?.startPrecision ?? 'month';
      if (current && !current.actualStart && dateRange(effectiveStart, effectivePrecision).end && dateRange(effectiveStart, effectivePrecision).end < today) {
        if(heightChanged)fail('Cette prévision appartient au passé ; reporter sa mise en place avant de modifier son port.');
        assertUnchanged(data, current, ['cropId', 'boardId', 'cells', 'quantity', 'method', 'lotId', 'nurseryDaysOverride', 'trellis', 'plannedEnd', 'endPrecision'], 'Cette prévision appartient au passé. Tu peux modifier ses notes, l’annuler ou reporter sa mise en place à partir d’aujourd’hui avant de changer son contenu.');
        if (current.cancelled && data.cancelled === false) fail('Pour réactiver cette prévision passée, reporte d’abord sa mise en place à partir d’aujourd’hui.');
      }
      delete data.actualStart; delete data.actualEnd; delete data.actualSoilPreparation; delete data.layoutNote; delete data.cropSnapshot; delete data.plantsLost;delete data.forcing;delete data.heightProfileSnapshot;
      const changesPlan = !current || ['cropId', 'boardId', 'cells', 'quantity', 'method', 'plannedStart', 'startPrecision', 'plannedEnd', 'endPrecision', 'nurseryDaysOverride', 'cancelled'].some(key => key in data && JSON.stringify(data[key]) !== JSON.stringify(current[key]));
      if (changesPlan && !current?.actualStart && !current?.actualEnd && !data.cancelled) {
        const candidate = { ...current, ...data }, crop = cycleCrop(state, candidate);
        if (crop?.harvestPlan) {
          const proposal = suggestCycleDefaults(state, candidate.cropId, { ...candidate, cropSnapshot: candidate.cropSnapshot || crop });
          data.plannedEnd = proposal.computedEndDate;
          data.endPrecision = 'day';
          assertChangedPlanning(data, current, 'plannedEnd', 'endPrecision', 'Fin d’occupation prévue', today);
        }
      }
      const cycle = upsert(state, 'cycles', data, { quantity: 1, plantsLost: 0, method: 'nursery', plannedStart: null, startPrecision: 'month', plannedEnd: null, endPrecision: 'month', nurseryDaysOverride: null, actualStart: null, actualEnd: null, cancelled: false, lotId: null, notes: '', cropSnapshot: null });
      if (changesPlan && !cycle.actualStart && !cycle.cancelled) {
        const profile = getPlanningProfile(state, cycle.cropId, cycle);
        if (!profile.ready) {
          if(profile.missing.includes('CROP_REVIEW')) fail(`Cette fiche reste à compléter avant de planifier : ${profile.blockReasons.join(' ; ')||'les repères de culture doivent être vérifiés'}.`);
          if(profile.missing.includes('CROP_REFERENCE'))fail('Cette fiche est une référence : choisir une variété ou un type précis pour planifier.');
          const labels = { METHOD: 'parcours de culture', CROP: 'fiche de culture', NURSERY_DELAY: 'délai semis → plantation', HARVEST_DELAY: 'délai mise en place → première récolte' };
          fail(`Pour planifier cette culture, renseigne dans sa fiche : ${profile.missing.map(code => labels[code]).join(' ; ')}.`);
        }
      }
      if (cycle.cancelled && state.events.some(event => event.cycleId === cycle.id)) fail('Cette culture possède déjà des événements ; conserve son historique.');
      break;
    }
    case 'planForcing': {
      const cycle=state.cycles.find(item=>item.id===data.cycleId);
      if(!cycle||cycleCrop(state,cycle)?.cultivationProtocol!=='endive-forcing')fail('Choisir une culture d’endive à forcer.');
      if(cycle.cancelled)fail('Cette culture est annulée.');
      if(cycle.forcing?.actualStart)fail('Le forçage est déjà réalisé ; sa date et son lieu restent dans l’historique.');
      assertText(data.location,'Lieu de forçage');
      assertFuturePlanning(data.plannedStart,'day','Début de forçage prévu',today);
      const roots=effectiveEvents(state).find(event=>event.cycleId===cycle.id&&event.type==='rootLift');
      if(cycle.actualEnd&&!roots)fail('Cette culture a été terminée sans lot de racines à forcer.');
      const proposal=suggestCycleDefaults(state,cycle.cropId,cycle);
      if(data.plannedStart&&(roots?.date||proposal.rootLiftDate)&&data.plannedStart<(roots?.date||proposal.rootLiftDate))fail('Le forçage prévu doit suivre l’arrachage des racines.');
      cycle.forcing={...(cycle.forcing||{}),plannedStart:data.plannedStart||null,location:data.location||''};
      break;
    }
    case 'deleteCycle': {
      const cycle = state.cycles.find(item => item.id === action.id);
      if (!cycle) fail('Culture introuvable.');
      const lot = state.lots.find(item => item.id === cycle.lotId);
      if (cycle.actualStart || cycle.actualSoilPreparation || cycle.actualEnd || lot?.actualSow || state.events.some(e => e.cycleId === cycle.id) || state.photos.some(p => p.cycleId === cycle.id)) fail('Une culture avec un historique réalisé ou des photos ne peut pas être supprimée.');
      state.cycles = state.cycles.filter(item => item.id !== cycle.id);
      break;
    }
    case 'saveLot': {
      const current = data.id ? state.lots.find(item => item.id === data.id) : null;
      if (current?.actualSow && data.cropId && current.cropId !== data.cropId) fail('La culture d’un lot déjà semé ne peut pas être remplacée.');
      if (current?.actualSow) assertUnchanged(data, current, ['plannedSow', 'plannedSowPrecision'], 'Ce lot a déjà été semé ; sa date de semis prévue d’origine est conservée.');
      assertChangedPlanning(data, current, 'plannedSow', 'plannedSowPrecision', 'Date de semis prévue', today);
      const effectiveSow = data.plannedSow ?? current?.plannedSow;
      const effectiveSowPrecision = data.plannedSowPrecision ?? current?.plannedSowPrecision ?? (current ? 'day' : 'month');
      if (current && !current.actualSow && dateRange(effectiveSow, effectiveSowPrecision).end && dateRange(effectiveSow, effectiveSowPrecision).end < today) assertUnchanged(data, current, ['cropId', 'quantityPlanned'], 'Ce semis prévu appartient au passé. Conserve son contenu ou reporte sa date à partir d’aujourd’hui avant de le modifier.');
      for (const field of ['actualSow', 'quantitySown', 'germinated', 'lost', 'transplanted', 'repotted', 'seedReference']) delete data[field];
      upsert(state, 'lots', data, { name: '', plannedSow: null, plannedSowPrecision: 'month', actualSow: null, quantitySown: 0, germinated: 0, lost: 0, transplanted: 0, repotted: 0, notes: '' });
      break;
    }
    case 'recordPastCulture': {
      assertDate(data.actualStart, 'Date de mise en place réelle', true);
      assertDate(data.actualEnd, 'Date de fin réelle');
      if (data.actualStart > today || (data.actualEnd && data.actualEnd > today)) fail('Une culture réalisée ne peut pas être datée dans le futur.');
      if (data.actualEnd && data.actualEnd < data.actualStart) fail('La fin réelle doit suivre la mise en place réelle.');
      assertNumber(data.quantity, 'Quantité de plants', { integer: true, minimum: 1, optional: false });
      const historical = {
        id: id(), cropId: data.cropId, boardId: data.boardId, cells: copy(data.cells), quantity: data.quantity,
        method: data.method || 'nursery', plannedStart: null, startPrecision: 'day', plannedEnd: null, endPrecision: 'day',
        actualStart: null, actualEnd: null, cropSnapshot: null, plantsLost: 0, cancelled: false,
        lotId: data.lotId || null, nurseryDaysOverride: null, notes: data.notes || '', historicalEntry: true,
      };
      state.cycles.push(historical);
      let recorded = applyAction(state, { type: 'recordEvent', data: {
        type: historical.method === 'direct' ? 'sowing' : 'planting', cycleId: historical.id,
        lotId: historical.lotId, date: data.actualStart, quantity: historical.quantity,
        unit: historical.method === 'direct' ? 'graines' : 'plants', note: data.notes || '',
      } }, today);
      if (data.actualEnd) recorded = applyAction(recorded, { type: 'recordEvent', data: { type: 'end', cycleId: historical.id, date: data.actualEnd } }, today);
      return recorded;
    }
    case 'recordEvent': {
      assertDate(data.date, 'Date de l’événement', true);
      if (data.date > today) fail('Un événement réalisé ne peut pas être daté dans le futur.');
      if (!EVENT_TYPES.includes(data.type) || data.type === 'rectification') fail('Type d’événement inconnu.');
      const cycle = data.cycleId ? state.cycles.find(item => item.id === data.cycleId) : null;
      if (data.cycleId && !cycle) fail('Culture introuvable.');
      if (cycle?.cancelled) fail('Cette culture est annulée.');
      let lot = state.lots.find(item => item.id === (data.lotId || cycle?.lotId));
      if (data.lotId && !lot) fail('Lot de semis introuvable.');
      if (cycle && lot && cycle.cropId !== lot.cropId) fail('Le lot et la culture ne correspondent pas.');
      if (cycle && data.boardId && cycle.boardId !== data.boardId) fail('Le bac ne correspond pas à la culture.');
      if (cycle?.actualStart && ['harvest', 'end', 'disease', 'care'].includes(data.type) && data.date < cycle.actualStart) fail('Cet événement précède la mise en place de la culture.');
      const integerQty = ['sowing', 'germination', 'loss', 'repot', 'planting'].includes(data.type);
      let quantity = data.quantity;
      if (data.type === 'planting' && !present(quantity)) quantity = cycle?.quantity || 1;
      if (integerQty) assertNumber(quantity, 'Quantité', { integer: true, minimum: 1, optional: data.type === 'sowing' });
      else assertNumber(quantity, 'Quantité');
      for (const key of ['seedReference', 'layoutNote']) assertText(data[key], key);
      if(PROTOCOL_EVENTS.includes(data.type)){
        if(!cycle)fail('Choisir la culture concernée par cette étape.');
        const crop=cycleCrop(state,cycle),facts=effectiveEvents(state).filter(event=>event.cycleId===cycle.id);
        if(['rootLift','forcingStart','forcingHarvest'].includes(data.type)&&crop.cultivationProtocol!=='endive-forcing')fail('Cette culture ne prévoit pas de forçage.');
        if(['emergence','establishment'].includes(data.type)&&crop.cultivationProtocol!=='wild-garlic')fail('Cette culture ne prévoit pas ces jalons d’établissement.');
        if(data.type!=='forcingHarvest'&&facts.some(event=>event.type===data.type))fail('Cette étape a déjà été confirmée.');
        if(data.type==='rootLift'){
          if(!cycle.actualStart||cycle.actualEnd)fail('Les racines doivent être en place avant leur arrachage.');
          assertNumber(quantity,'Nombre de racines arrachées',{integer:true,minimum:1,optional:false});
          cycle.actualEnd=data.date;
        }else if(data.type==='forcingStart'){
          assertNumber(quantity,'Nombre de racines mises à forcer',{integer:true,minimum:1,optional:false});
          assertText(data.location,'Lieu de forçage');
          cycle.forcing={...(cycle.forcing||{}),actualStart:data.date,quantity,location:data.location||''};
        }else if(data.type==='forcingHarvest'){
          if(!cycle.forcing?.actualStart)fail('Confirmer le début réel du forçage avant de récolter les chicons.');
          if(cycle.forcing.actualEnd)fail('Le lot de forçage est déjà terminé.');
          if(data.harvestType!==undefined&&!['partial','total'].includes(data.harvestType))fail('Type de récolte invalide.');
          if(data.harvestType==='total'){assertNumber(quantity,'Quantité récoltée',{optional:false});if(quantity===0)assertText(data.note,'Commentaire pour une récolte totale nulle',true);cycle.forcing.actualEnd=data.date;}
        }
      } else if (data.type === 'sowing') {
        if (!lot && !cycle) fail('Choisir un lot ou une culture pour enregistrer le semis.');
        if (!lot) {
          lot = { id: id(), cropId: cycle.cropId, name: `Semis ${resolveCrop(state, cycle.cropId)?.name || ''}`, plannedSow: null, actualSow: null, quantitySown: 0, germinated: 0, lost: 0, transplanted: 0, repotted: 0, notes: '' };
          state.lots.push(lot); cycle.lotId = lot.id;
        }
        if (lot.actualSow) fail('Ce lot a déjà été semé. Crée un autre lot pour un nouveau semis.');
        if (data.trackingCounts !== undefined && typeof data.trackingCounts !== 'boolean') fail('Option de comptage des semis invalide.');
        const surfaceSowing=(cycle?cycleCrop(state,cycle):resolveCrop(state,lot.cropId))?.quantityKind==='area';
        lot.actualSow = data.date; lot.quantitySown = surfaceSowing&&data.unit!=='graines'?0:quantity || 0;
        lot.trackingCounts = surfaceSowing?false:data.trackingCounts === undefined ? present(quantity) : !!data.trackingCounts;
        lot.seedReference = data.seedReference || '';
        if (cycle?.method === 'direct') {
          if (cycle.actualStart) fail('Cette culture est déjà en place.');
          cycle.cropSnapshot = captureCropSnapshot(state,cycle); cycle.actualStart = data.date; cycle.layoutNote = data.layoutNote || '';
        }
      } else if (data.type === 'soilPreparation') {
        if (!cycle) fail('Choisir la culture dont la terre a été préparée.');
        if (cycle.actualSoilPreparation) fail('La préparation de terre est déjà déclarée.');
        assertText(data.note, 'Description de la préparation de terre', true);
        const selectedHeight=getHeightProfiles(resolveCrop(state,cycle.cropId)).find(profile=>profile.id===cycle.heightProfileId);
        if(selectedHeight)cycle.heightProfileSnapshot=copy(selectedHeight);
        cycle.actualSoilPreparation = data.date;
      } else if (data.type === 'loss' && cycle?.actualStart && data.date >= cycle.actualStart) {
        if (cycle.actualEnd && data.date > cycle.actualEnd) fail('Cette perte est datée après la fin de la culture.');
        cycle.plantsLost = (cycle.plantsLost || 0) + quantity;
      } else if (['germination', 'loss', 'repot'].includes(data.type)) {
        if (!lot?.actualSow) fail('Enregistrer le semis du lot avant cette étape.');
        if (data.date < lot.actualSow) fail('Cette étape ne peut pas précéder le semis.');
        if (data.type === 'germination') lot.germinated += quantity;
        if (data.type === 'loss') lot.lost += quantity;
        if (data.type === 'repot') {
          if (lot.trackingCounts !== false && quantity > lot.germinated - lot.lost - lot.transplanted) fail('Le repiquage dépasse les plants disponibles dans le lot.');
          if (lot.trackingCounts !== false && quantity > nurseryStockAtDate(state, lot, data.date)) fail('À cette date, les levées enregistrées ne fournissent pas encore assez de plants pour ce repiquage.');
          lot.repotted = (lot.repotted || 0) + quantity;
        }
      } else if (data.type === 'planting') {
        if (!cycle) fail('Choisir une culture à mettre en place.');
        if (cycle.actualStart) fail('Cette culture est déjà déclarée en place.');
        if (cycle.method === 'direct') fail('Pour un semis direct, enregistrer le semis dans le carré.');
        if (lot) {
          if (!lot.actualSow || data.date < lot.actualSow) fail('La plantation doit suivre le semis réel.');
          if (lot.trackingCounts !== false && quantity > lot.germinated - lot.lost - lot.transplanted) fail('Le lot ne contient pas assez de plants levés disponibles.');
          if (lot.trackingCounts !== false && quantity > nurseryStockAtDate(state, lot, data.date)) fail('À cette date, les levées enregistrées ne fournissent pas encore assez de plants pour cette plantation.');
          lot.transplanted += quantity; cycle.lotId = lot.id;
        }
        cycle.cropSnapshot = captureCropSnapshot(state,cycle); cycle.actualStart = data.date; cycle.quantity = quantity; cycle.layoutNote = data.layoutNote || '';
      } else if (data.type === 'end') {
        if (!cycle?.actualStart) fail('La culture doit être en place avant d’être terminée.');
        if (cycle.actualEnd) fail('Cette culture a déjà été déclarée terminée.');
        cycle.actualEnd = data.date;
      } else if (data.type === 'harvest' && cycle) {
        const total = data.harvestType === 'total';
        if (data.harvestType !== undefined && !['partial', 'total'].includes(data.harvestType)) fail('Type de récolte invalide.');
        if (!cycle.actualStart && !(total && quantity === 0 && cycle.actualSoilPreparation)) fail('Mettre la culture en place avant d’enregistrer sa récolte.');
        if (cycle.actualEnd && data.date > cycle.actualEnd) fail('Cette récolte est datée après la fin de la culture.');
        if (total) {
          assertNumber(quantity, 'Quantité récoltée', { optional: false });
          if (cycle.actualEnd) fail('Cette culture a déjà été déclarée terminée.');
          if (quantity === 0) assertText(data.note, 'Commentaire pour une récolte totale nulle', true);
          if (data.date < (cycle.actualStart || cycle.actualSoilPreparation)) fail('La fin de culture doit suivre les actions déjà réalisées.');
          cycle.actualEnd = data.date;
        }
      }
      if (data.type === 'harvest' && data.harvestType === 'total' && !cycle) fail('Choisir la culture dont la récolte termine l’occupation.');
      const outsideBed=['forcingStart','forcingHarvest'].includes(data.type);
      const event = { id: id(), date: data.date, type: data.type, boardId: outsideBed?null:data.boardId || cycle?.boardId || null, cycleId: cycle?.id || null, lotId: outsideBed?null:lot?.id || null, quantity: present(quantity) ? quantity : null, unit: data.unit || '', note: data.note || '', photoIds: data.photoIds || [],
        ...(cycle ? { cells: outsideBed?[]:copy(cycle.cells), cropId: cycle.cropId } : {}),
        ...(data.type === 'sowing' ? { seedReference: data.seedReference || '', trackingCounts: lot.trackingCounts } : {}),
        ...(['planting', 'sowing'].includes(data.type) ? { layoutNote: data.layoutNote || '' } : {}),
        ...(['harvest','forcingHarvest'].includes(data.type) ? { harvestType: data.harvestType || 'partial' } : {}),
        ...(outsideBed?{outsideBed:true}:{}),...(data.type==='forcingStart'?{location:data.location||''}:{}),
      };
      state.events.push(event);
      validateFactChronology(state, effectiveEvents(state), today);
      break;
    }
    case 'rectifyEvent': {
      const before = effectiveEvents(state), target = before.find(event => event.id === data.eventId);
      if (!target) fail('L’événement à rectifier est introuvable.');
      validateEventChanges(target, data.changes);
      assertText(data.reason, 'Motif de rectification', true);
      state.events.push({ id: id(), type: 'rectification', date: today, eventId: target.id, changes: data.changes, reason: data.reason,
        boardId: target.boardId || null, cycleId: target.cycleId || null, lotId: target.lotId || null, quantity: null, unit: '', note: data.reason, photoIds: [],
      });
      const after = effectiveEvents(state);
      materializeCorrections(state, before, after);
      validateFactChronology(state, after, today);
      break;
    }
    default: fail('Action inconnue.');
  }
  validateState(state);
  return state;
}
