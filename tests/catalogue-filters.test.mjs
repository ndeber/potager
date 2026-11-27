import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolveCrop,getPlanningTags} from '../lib/domain.mjs';

const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('function cropListRow('),app.indexOf('\nfunction renderSemis('));
const blank=()=>({family:[],type:[],sowing:[],planting:[],harvest:[],placement:[]});
const crops=[
  {id:'tomato',name:'Tomate',family:'Solanacées',type:'fruit',sowingModes:['nursery'],sowingMonths:[3,4],plantingMonths:[5,6],planningTags:['corner'],cultureGuide:{maintenance:'Pailler le sol.'}},
  {id:'carrot',name:'Carotte',family:'Apiacées',type:'racine',sowingModes:['direct'],sowingMonths:[3,4,5],plantingMonths:[],planningTags:['center']},
  {id:'celery',name:'Céleri-rave',family:'Apiacées',type:'racine',sowingModes:['nursery'],sowingMonths:[2,3,4],plantingMonths:[5,6],planningTags:['shade']},
  {id:'prinz',name:'Prinz',parentId:'celery',cultureGuide:{summary:'Racine ronde précoce.'}},
];
const plain=value=>JSON.parse(JSON.stringify(value));
function harness(extra={}){
  const state={crops:structuredClone(crops)};
  const context=vm.createContext({state,cropFilters:blank(),cropSearch:'',cropFilterOpen:null,
    MONTHS:['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'],
    TYPES:{racine:'Racine',fruit:'Fruit'},TYPE_ICONS:{racine:'♧',fruit:'●'},
    resolvedCrop:id=>resolveCrop(state,id),getPlanningTags,
    e:value=>String(value??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
    icon:()=>'',familyStyle:family=>'--family:'+family,
    button:(text,action,cls,extra='')=>`<button type="button" data-action="${action}" class="${cls}" ${extra}>${text}</button>`,
    cropCalendarMarkup:()=>'<span class="calendar">Calendrier</span>',emptyState:()=>'<p>Aucune fiche trouvée</p>',
    ...extra,
  });
  vm.runInContext(source,context);return context;
}

test('Tout is exclusive, individual choices accumulate, and clearing the last choice restores all',()=>{
  const ctx=harness();let selected=[];
  selected=ctx.nextCatalogueSelection(selected,'Apiacées',true);
  selected=ctx.nextCatalogueSelection(selected,'Solanacées',true);
  assert.deepEqual(plain(selected),['Apiacées','Solanacées']);
  selected=ctx.nextCatalogueSelection(selected,'Apiacées',true);
  assert.equal(selected.length,2,'a repeated check must not duplicate the choice');
  selected=ctx.nextCatalogueSelection(selected,'',true);assert.deepEqual(plain(selected),[]);
  selected=ctx.nextCatalogueSelection(selected,'Apiacées',true);
  selected=ctx.nextCatalogueSelection(selected,'Apiacées',false);assert.deepEqual(plain(selected),[]);
  ctx.cropFilters.family=selected;
  const html=ctx.catalogueFilterMarkup('family','Famille','Toutes',[['Apiacées','Apiacées']]);
  assert.match(html,/value="" checked/);assert.doesNotMatch(html,/value="Apiacées" checked/);
});

test('A mixed salad is searchable and filterable through each botanical family',()=>{
  const ctx=harness();ctx.state.crops.push({id:'mesclun',name:'Mesclun Crétois',family:'Astéracées',botanicalFamilies:['Astéracées','Brassicacées','Chénopodiacées'],quantityKind:'area'});
  const crop=ctx.state.crops.at(-1);
  for(const family of crop.botanicalFamilies){
    assert.equal(ctx.catalogueMatches(crop,{...blank(),family:[family]},''),true);
    assert.equal(ctx.catalogueMatches(crop,blank(),family),true);
  }
  const html=ctx.renderCrops();assert.match(html,/value="Brassicacées"/);assert.match(html,/value="Chénopodiacées"/);
  assert.equal(ctx.catalogueMatches(crop,{...blank(),family:['Alliacées']},''),false);
});

test('Reference fiches lead to varieties while their concrete children retain Planifier',()=>{
  const ctx=harness();ctx.state.crops.push({id:'squashes',name:'Courges',family:'Cucurbitacées',planningRole:'reference'}, {id:'butternut',name:'Butternut',parentId:'squashes'});
  assert.match(ctx.cropListRow(ctx.state.crops.at(-2)),/Voir les variétés/);
  assert.doesNotMatch(ctx.cropListRow(ctx.state.crops.at(-2)),/data-action="place-crop"/);
  assert.match(ctx.cropListRow(ctx.state.crops.at(-1)),/aria-label="Planifier Butternut"/);
});

test('Choices are OR within a filter and AND across filters; search ignores accents and includes fiche text',()=>{
  const ctx=harness();
  const match=(id,filters,search='')=>ctx.catalogueMatches(ctx.state.crops.find(c=>c.id===id),{...blank(),...filters},search);
  assert.equal(match('tomato',{family:['Apiacées','Solanacées'],planting:['5','9']}),true);
  assert.equal(match('tomato',{family:['Apiacées','Solanacées'],type:['racine']}),false);
  assert.equal(match('celery',{family:['Apiacées'],sowing:['2','7'],placement:['center','shade']}),true);
  assert.equal(match('carrot',{planting:['4']}),true,'direct sowing is its placement month, consistently with the visual calendar');
  assert.equal(match('carrot',{planting:['9']}),false);
  assert.equal(match('prinz',{type:['racine'],planting:['5']},'prinz precoce'),true);
  assert.equal(match('celery',{},'celeri'),true);
  assert.equal(match('tomato',{},'pailler'),true);
  assert.equal(match('tomato',{},'celeri'),false);
});

test('Catalogue stays sorted by family, retains a matching variety beneath its parent, and uses Planifier',()=>{
  const ctx=harness();const html=ctx.renderCrops();
  assert.ok(html.indexOf('data-crop="carrot"')<html.indexOf('data-crop="celery"'));
  assert.ok(html.indexOf('data-crop="prinz"')<html.indexOf('data-crop="tomato"'));
  assert.doesNotMatch(html,/Trier par|crop-sort|<select/);
  assert.match(html,/page-title catalogue-title/);
  assert.match(html,/data-action="new-crop"/);
  assert.doesNotMatch(html,/data-action="import-crop"|Depuis une URL|au fil des saisons/);
  assert.match(html,/type="search"/);assert.equal((html.match(/data-crop-filter-menu=/g)||[]).length,6);
  assert.match(html,/aria-label="Planifier Prinz"/);assert.doesNotMatch(html,/aria-label="Placer /);
  ctx.cropSearch='prinz';const filtered=ctx.renderCrops();
  assert.match(filtered,/data-crop="celery"/);assert.match(filtered,/data-crop="prinz"/);
  assert.doesNotMatch(filtered,/data-crop="carrot"|data-crop="tomato"/);
});

test('A variety nested under a crop type remains visible and a draft opens its fiche',()=>{
  const ctx=harness();
  ctx.state.crops.push({id:'round-prinz',name:'Sous-type visible',parentId:'prinz'});
  ctx.state.crops.push({id:'draft',name:'Fiche préparée',parentId:'celery',planningBlocked:true,planningBlockReasons:['Délai à confirmer.']});
  const all=ctx.renderCrops();assert.match(all,/data-crop="round-prinz"/);assert.match(all,/À compléter/);
  ctx.cropSearch='sous-type';const found=ctx.renderCrops();assert.match(found,/data-crop="round-prinz"/);assert.match(found,/data-crop="celery"/);
  const parents=ctx.eligibleParentCrops(ctx.state.crops.find(c=>c.id==='round-prinz'));
  assert.ok(parents.some(c=>c.id==='prinz'),'The editor retains an intermediate parent instead of silently detaching the variety');
  assert.ok(!parents.some(c=>c.id==='round-prinz'));
});

test('Varieties fold independently and matching results open without changing the full list',()=>{
  const panel={hidden:true}, attributes={'aria-controls':'varieties-celery','aria-expanded':'false'};
  const celery={dataset:{varietiesFor:'celery'},getAttribute:key=>attributes[key],
    setAttribute(key,value){attributes[key]=value;},addEventListener(name,handler){this[name]=handler;}};
  const ctx=harness({$$:selector=>selector==='[data-varieties-for]'?[celery]:[],
    document:{getElementById:id=>id==='varieties-celery'?panel:null}});
  ctx.state.crops.push({id:'round-prinz',name:'Prinz hâtif',parentId:'prinz'},
    {id:'roma',name:'Roma',parentId:'tomato'});
  const group=(id,open=false)=>`data-varieties-for="${id}" aria-expanded="${open}"`;
  const all=ctx.renderCrops();
  assert.ok(all.includes(group('celery')));
  assert.ok(all.includes(group('tomato')));
  assert.ok(!all.includes('data-varieties-for="carrot"'));
  assert.match(all,/aria-label="Céleri-rave · 2 variétés"/);
  ctx.bindCatalogueGroups();
  celery.click();
  assert.equal(panel.hidden,false);assert.equal(attributes['aria-expanded'],'true');
  assert.ok(ctx.renderCrops().includes(group('celery',true)));
  assert.ok(ctx.renderCrops().includes(group('tomato')));
  ctx.cropSearch='hâtif';
  const found=ctx.renderCrops();
  assert.ok(found.includes(group('celery',true)));
  assert.match(found,/aria-label="Céleri-rave · 1 variété"/);
  assert.match(found,/data-crop="round-prinz"/);
  assert.doesNotMatch(found,/data-crop="prinz"/);
  ctx.cropSearch='';
  ctx.cropFilters.type=['fruit'];
  assert.ok(ctx.renderCrops().includes(group('tomato',true)));
  ctx.cropFilters.type=[];
  assert.ok(ctx.renderCrops().includes(group('tomato')));
  assert.ok(ctx.renderCrops().includes(group('celery',true)));
  celery.click();
  assert.equal(panel.hidden,true);assert.equal(attributes['aria-expanded'],'false');
  assert.ok(ctx.renderCrops().includes(group('celery')));
});

test('Each family folds independently, counts vegetables and reveals matching varieties during a search',()=>{
  const family={dataset:{cropFamily:'Apiacées'},isConnected:true,open:false,
    addEventListener(name,handler){this[name]=handler;}};
  const ctx=harness({$$:selector=>selector==='[data-crop-family]'?[family]:[]});
  ctx.state.crops.push({id:'unknown',name:'Légume sans famille'});
  const all=ctx.renderCrops();
  assert.equal((all.match(/data-crop-family="Apiacées"/g)||[]).length,1);
  assert.match(all,/data-crop-family="Apiacées">[\s\S]*?class="family-count">2 légumes</);
  assert.match(all,/data-crop-family="">[\s\S]*?Famille à préciser/);
  assert.doesNotMatch(all,/data-crop-family="[^"]*" open/);
  ctx.bindCatalogueGroups();family.open=true;family.toggle();
  assert.match(ctx.renderCrops(),/data-crop-family="Apiacées" open/);
  assert.match(ctx.renderCrops(),/data-crop-family="Solanacées">/);
  family.open=false;family.toggle();
  ctx.cropSearch='prinz';
  const found=ctx.renderCrops();
  assert.match(found,/data-crop-family="Apiacées" open>[\s\S]*?class="family-count">1 légume</);
  assert.match(found,/data-varieties-for="celery" aria-expanded="true"/);
  assert.doesNotMatch(found,/data-crop-family="Solanacées"/);
  ctx.cropSearch='';ctx.cropFilters.type=['fruit'];
  assert.match(ctx.renderCrops(),/data-crop-family="Solanacées" open/);
  ctx.cropFilters.type=[];
  assert.doesNotMatch(ctx.renderCrops(),/data-crop-family="[^"]*" open/);
});

test('Checkbox handlers keep the menu open while updating all and individual checks',()=>{
  let ctx,inputs=[],renders=0,focused;
  const values=['','Apiacées','Solanacées'];
  const render=()=>{
    renders++;
    inputs=values.map(value=>({dataset:{cropFilter:'family'},value,checked:value?ctx.cropFilters.family.includes(value):ctx.cropFilters.family.length===0,
      addEventListener(name,fn){this[name]=fn;},focus(){focused=this.value;}}));
    ctx.bindCropFilters();
  };
  ctx=harness({$$:selector=>selector==='[data-crop-filter]'?inputs:[],render});render();
  const choose=(value,checked)=>{const input=inputs.find(item=>item.value===value);input.checked=checked;input.change();};
  choose('Apiacées',true);assert.equal(inputs[0].checked,false);assert.equal(ctx.cropFilterOpen,'family');
  choose('Solanacées',true);assert.equal(inputs[1].checked,true);assert.equal(inputs[2].checked,true);assert.equal(focused,'Solanacées');
  choose('',true);assert.equal(inputs[0].checked,true);assert.equal(inputs[1].checked,false);assert.equal(inputs[2].checked,false);
  choose('Apiacées',true);choose('Apiacées',false);assert.equal(inputs[0].checked,true);
  assert.equal(renders,6);
});
