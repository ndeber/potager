// Small, deterministic planting diagrams. No source images or private catalogue
// data are bundled here: the caller supplies the resolved crop fiche.
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const positive = value => Number.isInteger(value) && value > 0 && value <= 200;
const text = crop => `${crop.layout || ''} ${crop.density || ''}`.toLocaleLowerCase('fr');
const number = value => Number(value.toFixed(3));
const unit = crop => /poquets/i.test(crop.density || '') ? 'poquet' : /touffes/i.test(crop.density || '') ? 'touffe' : 'plant';
const countLabel = (count, crop) => `${count} ${unit(crop)}${count > 1 ? 's' : ''}`;

function footprint(crop) {
  const count = positive(crop.cellsNeeded) && crop.cellsNeeded <= 18 ? crop.cellsNeeded : 1;
  if (crop.requiredShape === 'rectangle' && positive(crop.footprintRows) && positive(crop.footprintColumns) && crop.footprintRows * crop.footprintColumns === count) return {count, rows:crop.footprintRows, columns:crop.footprintColumns};
  if (crop.requiredShape === 'square-2x2' && count === 4) return { count, columns: 2, rows: 2 };
  if (count === 1) return { count, columns: 1, rows: 1 };
  if (count === 2) return { count, columns: 2, rows: 1 };
  const columns = Math.min(3, Math.ceil(Math.sqrt(count)));
  return { count, columns, rows: Math.ceil(count / columns) };
}

function linePositions(count, start = .16, end = .84) {
  return Array.from({ length: count }, (_, index) => count === 1 ? .5 : start + index * (end - start) / (count - 1));
}

function indicatedSpacing(crop) {
  const layout = String(crop.layout || '');
  const general = Number(crop.spacingCm) || Number(layout.match(/(?:espacement[^.;]*?(?:de|à)|à)\s*(\d+(?:\.\d+)?)\s*cm/i)?.[1]) || null;
  const rows = Number(layout.match(/(?:rangs|lignes)[^.;:]*?(\d+(?:\.\d+)?)\s*cm/i)?.[1]) || Number(layout.match(/(\d+(?:\.\d+)?)\s*cm entre (?:rangs|lignes)/i)?.[1]) || null;
  const plants = Number(layout.match(/(?:graines?\s*(?:tous les|à)|plants? par rang à|plants? espacés de)\s*(\d+(?:\.\d+)?)\s*cm/i)?.[1]) || Number(layout.match(/(\d+(?:\.\d+)?)\s*cm entre (?:les )?plants/i)?.[1]) || null;
  return {x:plants || general,y:rows || general};
}

function positionsAtSpacing(count, spacing) {
  const span = (count - 1) * Number(spacing) / 40;
  return spacing && span > 0 && span <= 1 ? linePositions(count,(1-span)/2,(1+span)/2) : linePositions(count);
}

function gridPositions(count, rows, columns, spacing = {}) {
  const positions = [];
  for (const y of positionsAtSpacing(rows,spacing.y)) for (const x of positionsAtSpacing(columns,spacing.x)) {
    if (positions.length < count) positions.push({ x, y });
  }
  return positions;
}

function squarePositions(count, crop) {
  const layout = text(crop), spacing = indicatedSpacing(crop);
  if (count === 1) return { points: [{x:.5,y:.5}], proposed: false };
  if (count === 3 && /triangle/.test(layout)) {
    const side=spacing.x&&spacing.x<=40?spacing.x/40:.7,altitude=side*Math.sqrt(3)/2;
    return { points: [{x:.5,y:.5-altitude/2},{x:.5-side/2,y:.5+altitude/2},{x:.5+side/2,y:.5+altitude/2}], proposed: false };
  }
  if (count === 4 && /angles|triangle ou/.test(layout)) return { points: gridPositions(4,2,2,spacing), proposed: false };
  if (count === 5 && /quinconce|puis 5|puis cinq/.test(layout)) return { points: [...gridPositions(4,2,2,spacing),{x:.5,y:.5}], proposed: false };
  if (count === 8 && /autour/.test(layout)) return { points: gridPositions(9,3,3,spacing).filter(p => p.x !== .5 || p.y !== .5), proposed: false };
  const numericGrid = layout.match(/(?:grille(?: de)?\s*)?(\d+)\s*[×x]\s*(\d+)/);
  if (numericGrid && Number(numericGrid[1]) * Number(numericGrid[2]) === count) return { points: gridPositions(count,Number(numericGrid[2]),Number(numericGrid[1]),spacing), proposed: false };
  const rowMatch = layout.match(/(?:\b(\d+)\s*(?:rangs|lignes)|\b(deux|trois)\s*(?:rangs|lignes))/);
  const rows = rowMatch ? Number(rowMatch[1]) || ({deux:2,trois:3})[rowMatch[2]] : null;
  if (rows && rows <= 8 && count % rows === 0) return { points: gridPositions(count,rows,count / rows,spacing), proposed: false };
  if (count === 9 && /poquets|15 cm/.test(layout)) return { points: gridPositions(9,3,3,spacing), proposed: true };
  const columns = Math.ceil(Math.sqrt(count));
  return { points: gridPositions(count,Math.ceil(count / columns),columns,spacing), proposed: true };
}

function pointsForCount(count, crop, shape, perSquare) {
  if (perSquare) {
    const square = squarePositions(count, crop), points = [];
    for (let cell = 0; cell < shape.count; cell++) {
      for (const point of square.points) points.push({x:cell % shape.columns + point.x,y:Math.floor(cell / shape.columns) + point.y});
    }
    return {points,proposed:square.proposed};
  }
  if (count === 1) return {points:[{x:shape.columns / 2,y:shape.rows / 2}],proposed:shape.count > 1 && crop.requiredShape !== 'square-2x2'};
  const points = squarePositions(count, crop);
  return {points:points.points.map(point=>({x:point.x*shape.columns,y:point.y*shape.rows})),proposed:true};
}

function spacingText(crop) {
  if (typeof crop.spacingCm === 'number' && crop.spacingCm > 0) return `Repère d’espacement : ${crop.spacingCm} cm`;
  const layout = String(crop.layout || '');
  const rows = layout.match(/(?:rangs|lignes)[^.;:]*?(\d+(?:[–-]\d+)?)\s*cm/i);
  const plants = layout.match(/(?:plants?[^.;]*?(?:à|de)|(?:graines?\s*(?:tous les|à)))[ ]*(\d+(?:[–-]\d+)?)\s*cm/i);
  if (rows && plants && rows[1] !== plants[1]) return `Rangs ${rows[1]} cm · plants ${plants[1]} cm`;
  const general = layout.match(/(?:espacement[^.;]*?(?:de|à)|à)\s*(\d+(?:[–-]\d+)?)\s*cm/i);
  return general ? `Espacement indiqué : ${general[1]} cm` : rows ? `Rangs espacés de ${rows[1]} cm` : '';
}

/** Returns a geometry description, without inventing a planting density. */
export function describePlantLayout(crop = {}) {
  const shape = footprint(crop), defaults = crop.planningDefaults || {}, layout = text(crop);
  const squareCount = positive(defaults.quantityPerSquare) ? defaults.quantityPerSquare : null;
  const totalCount = positive(defaults.quantityPerFootprint) ? defaults.quantityPerFootprint : null;
  const perSquare = squareCount !== null;
  const count = squareCount || totalCount;
  const options = Array.isArray(defaults.quantityPerSquareOptions) ? [...new Set(defaults.quantityPerSquareOptions.filter(positive))] : [];
  const range = defaults.quantityPerSquareRange;
  const ranged = range && positive(range.min) && positive(range.max) && range.max >= range.min;
  const panels = [];
  let status = 'documented', quantityText = '', message = '';
  if (crop.quantityKind === 'area') {
    panels.push({label:'Surface semée',points:[],proposed:false,broadcast:true});
    quantityText = `${shape.count} carré${shape.count > 1 ? 's' : ''} semé${shape.count > 1 ? 's' : ''}`;
    message = 'Une série de jeunes pousses sur cette surface ; aucun nombre de plants n’est imposé.';
  } else if (squareCount && totalCount && squareCount * shape.count !== totalCount) {
    status = 'missing'; quantityText = 'Quantité à préciser'; message = 'Les quantités indiquées ne concordent pas encore.';
  } else if (count) {
    const points = pointsForCount(count,crop,shape,perSquare);
    panels.push({label:positive(defaults.quantityAfterThinning)?'Au départ':'',...points});
    quantityText = `${countLabel(perSquare ? count * shape.count : count,crop)} · ${shape.count} carré${shape.count > 1 ? 's' : ''}`;
    if (points.proposed) status = 'proposal';
    const after = defaults.quantityAfterThinning;
    if (positive(after) && after < count) {
      const retained = pointsForCount(after,{...crop,layout:after===5?'En quinconce':after===4?'Aux quatre angles':crop.layout},shape,perSquare);
      panels.push({label:`Puis ${countLabel(perSquare?after*shape.count:after,crop)}`,...retained});
      panels[0].label = /première année/.test(layout) ? 'Première année' : `${countLabel(perSquare?count*shape.count:count,crop)} au départ`;
      if (/récolter|récolte/.test(layout)) message = 'Les plants retirés en premier laissent de la place aux autres.';
      else message = 'La densité diminue au fil du développement.';
    } else if (options.length > 1) {
      message = `Autre possibilité : ${options.filter(value=>value!==count).map(value=>countLabel(value,crop)).join(' ou ')} par carré.`;
    }
  } else if (options.length > 1 && options.length <= 3) {
    for (const option of options) panels.push({label:countLabel(option,crop),...pointsForCount(option,crop,shape,true)});
    quantityText = `${options.join(' ou ')} plants par carré`; message = 'Choisir la disposition adaptée à l’emplacement.';
  } else if (ranged) {
    status = 'proposal';
    panels.push({label:`Exemple à ${range.min} plants`,...pointsForCount(range.min,crop,shape,true)});
    quantityText = `${range.min} à ${range.max} plants par carré`;
    message = 'Exemple dans la plage prévue ; ajuster après éclaircissage.';
  } else {
    status = 'missing';
    const rowMatch = layout.match(/\b(\d+)\s*(?:rangs|lignes)/);
    const guideRows = rowMatch && Number(rowMatch[1]) <= 8 ? Number(rowMatch[1]) : 0;
    const broadcast = /volée|toute la surface/.test(layout);
    panels.push({label:'',points:[],proposed:false,guideRows,broadcast});
    quantityText = /selon le port/.test(layout) ? 'Choisir le port de la variété' : broadcast ? 'Semis à la volée' : guideRows ? `${guideRows} rangs · quantité à préciser` : 'Quantité à préciser';
    message = /selon le port/.test(layout) ? 'Ouvre la variété naine ou grimpante pour sa disposition.' : broadcast ? 'Répartir sans serrer, puis éclaircir au besoin.' : 'La position exacte sera dessinée une fois la quantité définie.';
  }
  if (!panels.length) panels.push({label:'',points:[],proposed:false});
  return {
    shape, panels, status, quantityText, message, spacing:spacingText(crop),
    border: !!(crop.needsBorder || crop.borderRequired),
    support: crop.needsTrellis || crop.trellisRequired ? 'Palissage' : crop.needsStake ? 'Tuteur' : '',
    glyph: /alliac|amaryllid/i.test(crop.family || '') ? 'blade' : crop.type === 'racine' ? 'root' : crop.type === 'fleur' ? 'flower' : 'leaf',
  };
}

function plantGlyph(x,y,r,kind) {
  const base = `transform="translate(${number(x)} ${number(y)})"`;
  if (kind === 'blade') return `<g ${base}><path d="M0 ${r*.7}Q${-r*1.05} ${-r*.2} ${-r*.65} ${-r}Q${-r*.2} ${-r*.5} 0 ${r*.7}Q${r*.2} ${-r*.5} ${r*.65} ${-r}Q${r*1.05} ${-r*.2} 0 ${r*.7}" fill="#547451"/><path d="M0 ${r*.7}Q${-r*.35} ${-r*.6} 0 ${-r*1.2}Q${r*.4} ${-r*.5} 0 ${r*.7}" fill="#789766"/><circle cy="${r*.55}" r="${r*.28}" fill="#eadfb8"/></g>`;
  const leaves = kind === 'flower' ? 6 : 4;
  return `<g ${base}>${Array.from({length:leaves},(_,i)=>`<ellipse cx="0" cy="${-r*.43}" rx="${r*.37}" ry="${r*.66}" transform="rotate(${i*360/leaves+25})" fill="${i%2?'#789766':'#4d7155'}"/>`).join('')}<circle r="${r*(kind==='root'?.32:.2)}" fill="${kind==='root'?'var(--family, #d9b48b)':'#304e3d'}"/><path d="M${-r*.3} ${r*.32}L${r*.28} ${-r*.35}" stroke="#c1d2a6" stroke-width="${r*.1}" stroke-linecap="round"/></g>`;
}

function diagramSvg(model,panel,crop,compact) {
  const cell = 100, pad = model.border ? 31 : 21, x0=pad, y0=22;
  const w=model.shape.columns*cell,h=model.shape.rows*cell, width=w+pad+21,height=h+61;
  const small = panel.points.length > 16 ? 6.2 : panel.points.length > 8 ? 7.2 : panel.points.length > 4 ? 10 : panel.points.length > 1 ? 13 : model.shape.count === 4 ? 36 : 22;
  const plants=panel.points.map(p=>plantGlyph(x0+p.x*cell,y0+p.y*cell,small,model.glyph)).join('');
  const grid=Array.from({length:model.shape.count},(_,i)=>`<rect x="${x0+i%model.shape.columns*cell}" y="${y0+Math.floor(i/model.shape.columns)*cell}" width="${cell}" height="${cell}" rx="${model.shape.count===1?9:1}" fill="#f2f1e5" stroke="#d4d9c4" stroke-width="1.3"/>`).join('');
  const guides=Array.from({length:panel.guideRows||0},(_,i)=>{const yy=y0+(i+1)*h/((panel.guideRows||0)+1);return `<path d="M${x0+12} ${yy}H${x0+w-12}" stroke="#91a384" stroke-width="2" stroke-dasharray="3 6" stroke-linecap="round"/>`;}).join('');
  const uncertain=!panel.points.length&&!panel.guideRows&&!panel.broadcast ? `<circle cx="${x0+w/2}" cy="${y0+h/2}" r="22" fill="#e6eadc"/><text x="${x0+w/2}" y="${y0+h/2+6}" text-anchor="middle" fill="#708165" font-size="21" font-family="sans-serif">?</text>` : '';
  const broadcast=panel.broadcast?`<rect x="${x0+13}" y="${y0+13}" width="${w-26}" height="${h-26}" rx="15" fill="#dde5cc" opacity=".8"/><path d="M${x0+25} ${y0+35}Q${x0+w/2} ${y0+17} ${x0+w-22} ${y0+43}M${x0+22} ${y0+59}Q${x0+w/2} ${y0+81} ${x0+w-22} ${y0+60}" fill="none" stroke="#8ba37b" stroke-width="1.7" stroke-linecap="round" stroke-dasharray="2 6"/>`:'';
  const support=model.support?`<path d="M${x0+10} ${y0+7}H${x0+w-10}" stroke="#a28c68" stroke-width="3" stroke-linecap="round"/>${model.support==='Palissage'?Array.from({length:5},(_,i)=>`<path d="M${x0+15+i*(w-30)/4} ${y0+3}v8" stroke="#a28c68" stroke-width="1.7"/>`).join(''):''}`:'';
  const border=model.border?`<path d="M${x0-13} ${y0+4}V${y0+h+13}H${x0+w-4}" fill="none" stroke="#e2d8c2" stroke-width="12" stroke-linecap="round"/><text transform="translate(${x0-19} ${y0+h/2}) rotate(-90)" text-anchor="middle" fill="#8b795f" font-size="6.8" letter-spacing="1" font-family="sans-serif">ALLÉE</text>`:'';
  return `<svg class="plant-layout-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(`${crop.name||'Culture'} : ${model.quantityText}${panel.label?', '+panel.label:''}`)}" style="display:block;width:100%;height:auto;fill:none;stroke:none;max-height:${compact?'210':'280'}px"><title>${esc(`${crop.name||'Culture'} — ${model.quantityText}`)}</title>${border}${grid}${support}${broadcast}${guides}${uncertain}${plants}<path d="M${x0+3} ${y0+h+26}H${x0+w-3}M${x0+3} ${y0+h+22}v8M${x0+w-3} ${y0+h+22}v8" stroke="#a6af99" stroke-width="1"/><text x="${x0+w/2}" y="${y0+h+39}" text-anchor="middle" fill="#708165" font-size="8" font-family="sans-serif">${model.shape.columns*40} cm${model.shape.count>1?' · carrés de 40 cm':''}</text></svg>`;
}

/** Render a resolved fiche as a self-contained, family-coloured SVG figure. */
export function renderPlantLayout(crop = {}, { compact = false } = {}) {
  const model=describePlantLayout(crop);
  return `<figure class="plant-layout${compact?' plant-layout-compact':''}" style="margin:0;padding:${compact?'12':'17'}px;border:1px solid #e0e4d7;border-radius:16px;background:linear-gradient(145deg,#fafbf6,#f1f3e8);color:#374c39"><div class="plant-layout-heading" style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong style="font-size:${compact?'12':'13'}px;font-weight:650">${esc(model.quantityText)}</strong><span style="font-size:9px;letter-spacing:.07em;text-transform:uppercase;color:#7b876f">Vue de dessus</span></div><div class="plant-layout-panels" style="display:grid;grid-template-columns:repeat(${model.panels.length},minmax(0,1fr));gap:10px;margin:8px auto 0;max-width:${model.panels.length>1?'500':'380'}px">${model.panels.map(panel=>`<div class="plant-layout-panel">${panel.label?`<div style="text-align:center;font-size:10px;color:#6c7f64;padding-top:5px">${esc(panel.label)}</div>`:''}${diagramSvg(model,panel,crop,compact)}</div>`).join('')}</div><figcaption style="font-size:${compact?'10':'11'}px;line-height:1.5;color:#6b7b63">${[model.spacing,model.support?`${model.support} à prévoir`:'',model.status==='proposal'?'Disposition proposée':'Schéma de principe'].filter(Boolean).map(esc).join(' · ')}${model.message?`<span style="display:block;margin-top:4px">${esc(model.message)}</span>`:''}</figcaption></figure>`;
}
