// Read-only calendar projections. Garden rules are injected so browser and Node
// tests use the same domain functions without a server-specific import path.
export function createCalendarView({ periodBounds, suggestCycleDefaults, resolveCrop, effectiveEvents = state => state.events.filter(event => event.type !== 'rectification') }) {
  if (![periodBounds, suggestCycleDefaults, resolveCrop].every(fn => typeof fn === 'function')) {
    throw new TypeError('Les fonctions de calendrier du potager sont requises.');
  }

  const types = ['sowing', 'soilPreparation', 'planting', 'emergence', 'establishment', 'rootLift', 'forcingStart', 'forcingHarvest', 'harvest'];
  const verbs = { sowing: 'Semer', soilPreparation: 'Préparer la terre pour', planting: 'Planter', harvest: 'Récolter', emergence:'Observer la levée de', establishment:'Confirmer l’établissement de', rootLift:'Arracher les racines de', forcingStart:'Démarrer le forçage de', forcingHarvest:'Récolter les chicons de' };
  const todayInParis = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const unique = values => [...new Set(values)];
  const bounds = (date, precision = 'day') => {
    const range = periodBounds(date, precision);
    return range?.start && range?.end ? { start: range.start, end: range.end } : null;
  };
  const plannedBounds = (date,precision='day') => bounds(date&&['month','half-start','half-end'].includes(precision)?`${date.slice(0,7)}-15`:date);
  const overlaps = (range, start, end) => !!range?.start && range.start <= end && range.end >= start;
  const emptyCounts = () => Object.fromEntries(types.map(type => [type, { planned: 0, actual: 0, total: 0 }]));

  function cropForCycle(state, cycle) {
    return cycle.cropSnapshot || resolveCrop(state, cycle.cropId) || {};
  }

  function predictions(state, cycle) {
    // The domain preserves the recorded fiche, while supplying a new optional
    // organization reminder to an untouched forecast without rewriting it.
    return suggestCycleDefaults(state, cycle.cropId, {
      ...cycle,
      plannedStart: cycle.actualStart || cycle.plannedStart,
      startPrecision: cycle.actualStart ? 'day' : cycle.startPrecision,
    });
  }

  function locationsFor(state, cycles) {
    const grouped = new Map();
    for (const cycle of cycles) {
      const location = grouped.get(cycle.boardId) || {
        boardId: cycle.boardId,
        boardName: state.boards.find(board => board.id === cycle.boardId)?.name || 'Bac',
        cells: [],
      };
      location.cells = unique([...location.cells, ...(cycle.cells || [])]).sort((a, b) => a - b);
      grouped.set(cycle.boardId, location);
    }
    return [...grouped.values()];
  }

  function buildAnnualCalendar(state, summary, requestedYear, options = {}) {
    const year = Number(requestedYear);
    if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new TypeError('Année de calendrier invalide.');
    const yearStart = `${year}-01-01`, yearEnd = `${year}-12-31`;
    const today = options.today || todayInParis();
    const allCycles = state.cycles.filter(cycle => !cycle.cancelled);
    const selectedCycles = allCycles.filter(cycle => (!options.cycleId || cycle.id === options.cycleId) && (!options.boardId || cycle.boardId === options.boardId));
    const selectedIds = new Set(selectedCycles.map(cycle => cycle.id));
    const projected = new Map(selectedCycles.map(cycle => [cycle.id, predictions(state, cycle)]));
    const entries = [], unknown = [];
    const events = effectiveEvents(state);
    const tasks = summary?.tasks || [];

    function base(type, cycles, lot = null) {
      const first = cycles[0];
      const crop = first ? cropForCycle(state, first) : resolveCrop(state, lot?.cropId) || {};
      const cycleIds = cycles.map(cycle => cycle.id);
      const task = tasks.find(item => item.type === type && (lot && item.lotId === lot.id || cycleIds.includes(item.cycleId) || item.cycleIds?.some(id => cycleIds.includes(id))));
      return {
        type, cropId: first?.cropId || lot?.cropId || null,
        cropName: crop.name || lot?.name || 'Culture', family: crop.family || '',
        label: `${verbs[type]} ${crop.name || lot?.name || 'la culture'}`,
        cycleId: first?.id || null, cycleIds, lotId: lot?.id || first?.lotId || null,
        locations: locationsFor(state, cycles), taskId: task?.id || null,
      };
    }

    function missingRelevant(type, cycles, lot) {
      if (!cycles.length) {
        const date = lot?.actualSow || lot?.plannedSow;
        return !date || Number(date.slice(0, 4)) === year;
      }
      return cycles.some(cycle => {
        const start = cycle.actualStart || cycle.plannedStart;
        if (!start) return true;
        if (['emergence','establishment'].includes(type)) return start <= yearEnd && !cycle.actualEnd;
        if (['forcingStart','forcingHarvest'].includes(type)) return start <= yearEnd && !cycle.forcing?.actualEnd;
        if (type !== 'harvest') return Number(start.slice(0, 4)) === year;
        const proposal = projected.get(cycle.id);
        const end = cycle.actualEnd || (proposal?.occupancyKind ? proposal.computedEndDate : periodBounds(cycle.plannedEnd, cycle.endPrecision).end);
        return start <= yearEnd && (!end || end >= yearStart);
      });
    }

    function push(entry, range, { kind = 'planned', reason = '', note = '', estimated = false, cycles = [], lot = null } = {}) {
      if (!range?.start || !range?.end || range.end < range.start) {
        if (missingRelevant(entry.type, cycles, lot)) unknown.push({ ...entry, kind, start: null, end: null, reason, note, estimated });
        return;
      }
      // Facts cannot leak into future months, even if a malformed imported state
      // reaches this presentation helper before domain validation.
      if (kind === 'actual' && range.start > today) return;
      const actualRange = kind === 'actual' ? { start: range.start, end: range.start } : range;
      if (overlaps(actualRange, yearStart, yearEnd)) entries.push({ ...entry, ...actualRange, kind, note, estimated });
    }

    function seedProposal(cycle, lot) {
      if (lot?.actualSow) return { range: bounds(lot.actualSow), kind: 'actual' };
      if (cycle.method === 'direct' && cycle.actualStart) return { range: bounds(cycle.actualStart), kind: 'actual' };
      if (cycle.actualStart) return {
        range: null, kind: 'missing-actual',
        reason: 'Le semis réel n’a pas été renseigné ; aucune date passée n’est reconstituée.',
      };
      if (lot?.plannedSow) return { range: plannedBounds(lot.plannedSow, lot.plannedSowPrecision), sourceRange:bounds(lot.plannedSow,lot.plannedSowPrecision), kind: 'planned' };
      const proposal = projected.get(cycle.id) || predictions(state, cycle);
      return {
        range: bounds(proposal.sowingDate), sourceRange:proposal.sowingRange, kind: proposal.sowingRange?.actual ? 'actual' : 'planned',
        estimated: cycle.method !== 'direct',
        reason: 'Préciser le délai entre le semis et la mise en place pour calculer le semis.',
        note: proposal.sowingRange?.note || '',
      };
    }

    const seedGroups = new Map();
    for (const cycle of selectedCycles) {
      if (['purchased', 'vegetative'].includes(cycle.method)) continue;
      const lot = state.lots.find(item => item.id === cycle.lotId && item.cropId === cycle.cropId);
      if (cycle.actualEnd && !cycle.actualStart && !lot?.actualSow) continue;
      const key = lot ? `lot:${lot.id}` : `cycle:${cycle.id}`;
      const group = seedGroups.get(key) || { cycles: [], lot };
      group.cycles.push(cycle); seedGroups.set(key, group);
    }
    for (const [key, group] of seedGroups) {
      const { cycles, lot } = group;
      // A shared lot is one sowing operation. Its unassigned date must satisfy
      // every destination, including destinations outside a filtered bac.
      const destinationCycles = lot ? allCycles.filter(cycle => cycle.lotId === lot.id && cycle.cropId === lot.cropId && !['purchased', 'vegetative'].includes(cycle.method)) : cycles;
      const proposals = destinationCycles.map(cycle => seedProposal(cycle, lot));
      const actual = proposals.find(proposal => proposal.kind === 'actual' && proposal.range);
      const entry = { ...base('sowing', cycles, lot), id: `sowing:${key}`,sourceRange:proposals.length===1?proposals[0].sourceRange:undefined };
      if (actual) {
        push(entry, actual.range, { kind: 'actual', cycles, lot, note: lot && destinationCycles.length > 1 ? 'Un seul semis pour ce lot partagé entre plusieurs cultures.' : '' });
      } else if (proposals.some(proposal => !proposal.range?.start)) {
        const missing = proposals.find(proposal => !proposal.range?.start);
        push(entry, null, { kind: missing.kind, reason: missing.reason, cycles, lot });
      } else {
        const range = {
          start: proposals.reduce((latest, item) => item.range.start > latest ? item.range.start : latest, proposals[0].range.start),
          end: proposals.reduce((earliest, item) => item.range.end < earliest ? item.range.end : earliest, proposals[0].range.end),
        };
        push(entry, range, {
          cycles, lot, estimated: proposals.some(proposal => proposal.estimated),
          reason: 'Les destinations de ce lot demandent des périodes de semis différentes ; préciser son calendrier ou séparer les lots.',
          note: destinationCycles.length > 1 ? 'Fenêtre commune aux destinations du lot ; une seule opération de semis.' : proposals[0].note,
        });
      }
    }

    if (!options.cycleId && !options.boardId) for (const lot of state.lots) {
      if (allCycles.some(cycle => cycle.lotId === lot.id)) continue;
      const entry = { ...base('sowing', [], lot), id: `sowing:lot:${lot.id}` };
      push({...entry,sourceRange:lot.actualSow?undefined:bounds(lot.plannedSow,lot.plannedSowPrecision)}, lot.actualSow ? bounds(lot.actualSow) : plannedBounds(lot.plannedSow, lot.plannedSowPrecision), {
        kind: lot.actualSow ? 'actual' : 'planned', lot,
        reason: 'La période de semis de ce lot n’est pas renseignée.', note: 'Lot sans carré destinataire.',
      });
    }

    for (const cycle of selectedCycles) {
      const crop = cropForCycle(state, cycle), preparation = events.find(event => event.type === 'soilPreparation' && event.cycleId === cycle.id);
      if (cycle.actualSoilPreparation || (!cycle.actualEnd && (crop.soilPreparationDelay || crop.soilPreparationReminderDays!=null || crop.planningDurations?.soilPreparationDays!=null || crop.cultureGuide?.soilPreparation))) {
        const proposal=projected.get(cycle.id);
        const isReminder=!!proposal?.soilPreparationIsReminder&&!cycle.actualSoilPreparation&&!cycle.actualStart;
        const entry = { ...base('soilPreparation', [cycle]), id: `soilPreparation:cycle:${cycle.id}`, eventId: preparation?.id || null,sourceRange:proposal?.soilPreparationRange,isReminder,timingBasis:proposal?.soilPreparationBasis||null,...(isReminder?{label:`Préparer le carré — rappel : ${crop.name||'la culture'}`}:{}) };
        push(entry, cycle.actualSoilPreparation ? bounds(cycle.actualSoilPreparation) : cycle.actualStart ? null : bounds(proposal?.soilPreparationDate), {
          kind: cycle.actualSoilPreparation ? 'actual' : cycle.actualStart ? 'missing-actual' : 'planned', cycles: [cycle],
          reason: cycle.actualStart ? 'La préparation réelle n’a pas été renseignée ; aucune date passée n’est reconstituée.' : projected.get(cycle.id)?.soilPreparationNote || 'Préciser le délai de préparation de terre dans la fiche.',
          note: preparation?.note || crop.cultureGuide?.soilPreparation || '',
        });
      }
      if (cycle.method !== 'direct' && (!cycle.actualEnd || cycle.actualStart)) {
        const entry = { ...base('planting', [cycle]), id: `planting:cycle:${cycle.id}`,sourceRange:cycle.actualStart?undefined:bounds(cycle.plannedStart,cycle.startPrecision) };
        push(entry, cycle.actualStart ? bounds(cycle.actualStart) : bounds(projected.get(cycle.id)?.plantingDate), {
          kind: cycle.actualStart ? 'actual' : 'planned', cycles: [cycle],
          reason: 'La période de mise en place n’est pas renseignée.',
        });
      }
      const protocol = crop.cultivationProtocol, proposed = projected.get(cycle.id);
      if (protocol === 'wild-garlic') for (const [type,field,reason] of [
        ['emergence','emergenceDate','Observer la levée réelle au printemps après le semis.'],
        ['establishment','establishmentDate','Confirmer la vigueur des pieds avant les premiers prélèvements.'],
      ]) {
        const actual=events.find(event=>event.cycleId===cycle.id&&event.type===type);
        if(actual)push({...base(type,[cycle]),id:`${type}:event:${actual.id}`,eventId:actual.id,corrected:!!actual.corrected},bounds(actual.date),{kind:'actual',cycles:[cycle],note:actual.note||''});
        else if(!cycle.actualEnd)push({...base(type,[cycle]),id:`${type}:cycle:${cycle.id}`},bounds(proposed?.[field]),{cycles:[cycle],reason,note:reason,estimated:true});
      }
      if (protocol === 'endive-forcing') {
        const lift=events.find(event=>event.cycleId===cycle.id&&event.type==='rootLift');
        if(lift)push({...base('rootLift',[cycle]),id:`rootLift:event:${lift.id}`,eventId:lift.id,quantity:lift.quantity,unit:'racines',corrected:!!lift.corrected},bounds(lift.date),{kind:'actual',cycles:[cycle],note:lift.note||''});
        else if(!cycle.actualEnd)push({...base('rootLift',[cycle]),id:`rootLift:cycle:${cycle.id}`},bounds(proposed?.rootLiftDate),{cycles:[cycle],reason:'L’arrachage se prévoit selon le délai de maturité des racines.',note:'L’arrachage libère le carré ; le forçage se déroule ensuite hors bac.',estimated:true});
        // The lot remains linked to its original culture, while its work is no
        // longer attributed to a garden bed after the roots have been lifted.
        if(cycle.actualEnd&&!lift)for(const event of events.filter(event=>event.cycleId===cycle.id&&event.type==='harvest'))push({...base('harvest',[cycle]),id:`harvest:event:${event.id}`,eventId:event.id,quantity:event.quantity,unit:event.unit,harvestType:event.harvestType,corrected:!!event.corrected},bounds(event.date),{kind:'actual',cycles:[cycle],note:event.note||''});
        if(!options.boardId&&(!cycle.actualEnd||lift||cycle.forcing?.actualStart)){
          const outsideBase=type=>({...base(type,[cycle]),outsideBed:true,locations:[]});
          const started=events.find(event=>event.cycleId===cycle.id&&event.type==='forcingStart');
          if(started)push({...outsideBase('forcingStart'),id:`forcingStart:event:${started.id}`,eventId:started.id,quantity:started.quantity,unit:'racines',corrected:!!started.corrected},bounds(started.date),{kind:'actual',cycles:[cycle],note:started.location||started.note||''});
          else if(!cycle.forcing?.actualEnd)push({...outsideBase('forcingStart'),id:`forcingStart:cycle:${cycle.id}`,reason:proposed?.forcingConflict||''},bounds(proposed?.forcingDate),{cycles:[cycle],reason:proposed?.forcingConflict||'Choisir le début du forçage et son contenant hors bac.',note:cycle.forcing?.location||''});
          const forcedHarvests=events.filter(event=>event.cycleId===cycle.id&&event.type==='forcingHarvest');
          for(const event of forcedHarvests)push({...outsideBase('forcingHarvest'),id:`forcingHarvest:event:${event.id}`,eventId:event.id,quantity:event.quantity,unit:event.unit,harvestType:event.harvestType,corrected:!!event.corrected},bounds(event.date),{kind:'actual',cycles:[cycle],note:event.note||''});
          if(!cycle.forcing?.actualEnd){
            const last=forcedHarvests.map(event=>event.date).sort().at(-1),first=proposed?.forcingHarvestDate,end=proposed?.forcingHarvestEndDate||first;
            const afterLast=last?new Date(Date.parse(`${last}T12:00:00Z`)+86400000).toISOString().slice(0,10):null;
            const start=first&&afterLast&&afterLast>first?afterLast:first;
            if(!start||!end||start<=end)push({...outsideBase('forcingHarvest'),id:`forcingHarvest:cycle:${cycle.id}`},start&&end?{start,end}:null,{cycles:[cycle],reason:proposed?.forcingConflict||'La récolte des chicons se calcule depuis le démarrage du forçage.',estimated:true});
          }
        }
        continue;
      }
      const harvests = events.filter(event => event.type === 'harvest' && event.cycleId === cycle.id && event.date <= today);
      for (const event of harvests) {
        const entry = { ...base('harvest', [cycle]), id: `harvest:event:${event.id}`, eventId: event.id, quantity: event.quantity, unit: event.unit, harvestType: event.harvestType || 'partial', corrected: !!event.corrected };
        push(entry, bounds(event.date), { kind: 'actual', note: event.note || '', cycles: [cycle] });
      }
      const entry = { ...base('harvest', [cycle]), id: `harvest:cycle:${cycle.id}`,conditional:!!proposed?.harvestConditional };
      if (cycle.actualEnd) {
        if (!harvests.length) push(entry, null, { kind: 'missing-actual', cycles: [cycle], reason: 'La culture est terminée sans date de récolte renseignée.' });
        continue;
      }
      const proposal = projected.get(cycle.id);
      if (crop.harvestPlan && proposal?.harvestDate) {
        // A production window is separate from uncertainty about the first
        // harvest. Partial observations leave its remaining portion visible.
        const lastHarvest = harvests.map(event => event.date).sort().at(-1);
        const nextDay = date => new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
        const first = [proposal.harvestDate, lastHarvest ? nextDay(lastHarvest) : null].filter(Boolean).sort().at(-1);
        let windows = [];
        if (crop.harvestPlan.kind === 'perennial') {
          // A perennial keeps its square, but only produces in its documented
          // seasons. Never repeat the planting or invent winter harvests.
          const end = proposal.computedEndDate || yearEnd;
          for (const number of unique(crop.seasonalHarvestMonths || crop.harvestMonths || []).sort((a,b) => a-b)) {
            const monthRange = periodBounds(`${year}-${String(number).padStart(2,'0')}-01`, 'month');
            const start = first > monthRange.start ? first : monthRange.start;
            const stop = end < monthRange.end ? end : monthRange.end;
            if (start <= stop) windows.push({ start, end: stop });
          }
        } else if (crop.harvestPlan.kind === 'single' && proposal.computedEndDate && first <= proposal.computedEndDate) {
          // The spread of possible maturity dates is not a recurring harvest.
          // Reserve one total harvest at the conservative end of that spread.
          windows = [{ start: proposal.computedEndDate, end: proposal.computedEndDate }];
        } else if (proposal.harvestWindow?.end && first <= proposal.harvestWindow.end) {
          windows = [{ start: first, end: proposal.harvestWindow.end }];
        }
        for (const [index, window] of windows.entries()) push({ ...entry, id: `${entry.id}:window:${index}`, sourceRange: proposal.harvestRange }, window, {
          cycles: [cycle], estimated: true,
          note: crop.harvestPlan.note || 'Période de récolte prévue depuis la date de plantation ; à confirmer au jardin.',
        });
        continue;
      }
      if (harvests.length) continue;
      const range = bounds(proposal?.harvestDate);
      entry.sourceRange=proposal?.harvestRange;
      const firstDate = cycle.actualStart || periodBounds(cycle.plannedStart, cycle.startPrecision).start;
      const finalDate = periodBounds(cycle.plannedEnd, cycle.endPrecision).end;
      const contradictoryStart = firstDate && (range?.end ? range.end<firstDate : proposal?.harvestRange?.end&&proposal.harvestRange.end<firstDate);
      const contradictoryEnd = range?.start && finalDate && range.start > finalDate;
      push(entry, contradictoryStart || contradictoryEnd ? null : range, {
        cycles: [cycle], estimated: true,
        reason: contradictoryStart ? 'La récolte calculée précède la mise en place ; revoir les délais de pépinière et de récolte.' : contradictoryEnd ? 'La première récolte calculée arrive après la fin prévue de la culture ; revoir ces durées.' : 'Préciser le délai vers la première récolte et son point de départ ; la saison générale ne suffit pas.',
        note: 'Première récolte estimée pour cette culture ; elle ne libère pas le carré.',
      });
    }

    // Harvest observations can also be recorded without selecting a culture.
    if (!options.cycleId) for (const event of events) {
      if (event.type !== 'harvest' || event.cycleId || options.boardId && event.boardId !== options.boardId) continue;
      const board = state.boards.find(item => item.id === event.boardId);
      push({
        id: `harvest:event:${event.id}`, type: 'harvest', label: 'Récolte', cropId: null, cropName: 'Récolte', family: '',
        cycleId: null, cycleIds: [], lotId: event.lotId || null, eventId: event.id, taskId: null,
        quantity: event.quantity, unit: event.unit,
        locations: board ? [{ boardId: board.id, boardName: board.name, cells: [] }] : [],
      }, bounds(event.date), { kind: 'actual', note: event.note || '' });
    }

    entries.sort((a, b) => a.start.localeCompare(b.start) || types.indexOf(a.type) - types.indexOf(b.type) || a.label.localeCompare(b.label, 'fr'));
    unknown.sort((a, b) => types.indexOf(a.type) - types.indexOf(b.type) || a.label.localeCompare(b.label, 'fr'));
    const months = Array.from({ length: 12 }, (_, index) => {
      const month = `${year}-${String(index + 1).padStart(2, '0')}`;
      const monthRange = periodBounds(`${month}-01`, 'month');
      const items = entries.filter(entry => overlaps(entry, monthRange.start, monthRange.end));
      const counts = emptyCounts();
      for (const entry of items) { counts[entry.type][entry.kind] += 1; counts[entry.type].total += 1; }
      return { month, number: index + 1, items, byType: Object.fromEntries(types.map(type => [type, items.filter(entry => entry.type === type)])), counts };
    });
    return {
      year, months, entries, unknown,
      scope: options.cycleId ? { type: 'cycle', id: options.cycleId } : options.boardId ? { type: 'board', id: options.boardId } : { type: 'garden' },
      cycleIds: [...selectedIds],
    };
  }

  function buildCycleCalendar(state, cycleId, year, options = {}) {
    return buildAnnualCalendar(state, options.summary, year, { ...options, cycleId });
  }

  return { buildAnnualCalendar, buildCycleCalendar };
}
