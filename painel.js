/* ================= Regras das telas =================
   PU  = pontos das ordens de cliente concluídas ÷ técnicos em campo
         (cada atividade vale os pontos da tabela de PU; sem a tabela, cada ordem vale 1)
         (em campo = com pelo menos uma ordem concluída ou não concluída)
   TME = média do tempo de execução das ordens nos status escolhidos no filtro (Cancelada nunca entra)
         (acima de LIMITE_TME = fora da média, em magenta)
   Não iniciadas = Status "Não Iniciada"
   Abertura de horário = técnicos com ordem de cliente no dia e nenhuma concluída até a hora da base
   PU Consolidada = soma dos pontos ÷ dias trabalhados de cada técnico, nos dias adicionados na tela
         (dia trabalhado = dia com pelo menos uma ordem concluída ou não concluída)
   Ordem de cliente = linha com PON. Refeição, reunião, obra etc. são atividades internas. */
const LIMITE_TME = 120; // minutos: acima disso aparece em magenta
const FAIXAS_TME = [['< 30min',0,30],['30–60min',30,60],['1h–1h30',60,90],['1h30–2h',90,120],['2h–3h',120,180],['3h–4h',180,240],['> 4h',240,1e9]];
const MAX_LINHAS = 300;

/* ================= Estado ================= */
let BASE=[], META=null, PAG='pu';
const SL_EQ = ['emp','gte','coord','sup']; // só aparecem com o cadastro da equipe carregado
const SL = {bv:'Base',janela:'Time slot',st:'Status',emp:'Empresa',gte:'Gerente',coord:'Coordenador',sup:'Supervisor',nat:'Natureza',es:'ES',cidade:'Cidade',at:'AT',tipo:'Tipo de atividade',sub:'Subgrupo',seg:'Segmento',rede:'Rede'}; // filtros do topo
const PF = { // filtros que vêm do clique nos visuais, um conjunto por tela
  pu:{qtd:'PU do técnico',ctx:'Não concluída por',mot:'Motivo'},
  tme:{faixa:'Tempo em execução'},
  'nao-iniciadas':{bkt:'Bucket'},
  abertura:{sit:'Situação',bktT:'Bucket'},
  'hr-tec':{ab:'Abertura',fe:'Fechamento'},
  'pu-consolidada':{dia:'Dia',fpu:'PU média'},
  b2b:{ctx:'Não concluída por',mot:'Motivo'},
  'cliente-v':{sit:'Situação',dias:'Dias em aberto',motSt:'Motivo do status',motivo:'Motivo'} };
const SL_FORA={'hr-tec':['bv','sub','janela','st'],b2b:['bv','sub'],'cliente-v':['janela','emp','gte','coord','sup','nat','es','seg'],tme:['bv','sub','janela'],'nao-iniciadas':['bv','sub','janela'],'pu-consolidada':['bv','sub','janela','st','tipo','seg','rede'],pu:['bv','sub','janela','st'],abertura:['bv','sub','janela','st']}; // filtros que não existem no resumo diário
const F={}; for(const k in SL)F[k]=new Set();
const ST_TELA={tme:new Set(),'nao-iniciadas':new Set(),'cliente-v':new Set(),b2b:new Set()};
const SEG_B=new Set(), SEG_G=F.seg; // B2B não tem Residencial: o segmento escolhido vale só nele // o filtro Status é de cada tela: escolher Concluída no TME não esvazia Não iniciadas
const F_V={},F_GERAL={}; for(const k of ['cidade','at','tipo','rede']){F_V[k]=new Set();F_GERAL[k]=F[k]} // o backlog escreve cidade, AT, tipo e rede de outro jeito: filtros próprios
const P={}; for(const p in PF){P[p]={};for(const k in PF[p])P[p][k]=new Set()}
let internas=false, semOrdem=false, TEC=new Map();
let EXTRA=[]; // técnicos ativos na escala que não têm nenhuma ordem na base
let equipe=true; // tabelas abertas por equipe (true) ou por região (false)
let incluirSem=false; // PU: contar também técnicos fora do cadastro
const doCad=r=>incluirSem||!APOIO.cad||!!r.cad;
let recB=null; // célula clicada na tabela do B2B
let recHR=null; // célula clicada na árvore do HR Téc
let recAb=null; // célula clicada na tabela da abertura
let recorte=null; // célula clicada na tabela de não iniciadas
const GER={v:'nossos',reg:''}; // Gerência e, dentro do ABC, Norte ou Sul
const abertos=new Set(['#puMotREAGENDAMENTO']);
const ordem={pu:{c:'pts',d:-1},tm:{c:'tx',d:-1},tt:{c:'tme',d:-1},ni:{c:'idade',d:-1},ab:{c:'v',d:-1},co:{c:'pu',d:-1}};
let HIST=[], DIAS=[], periodo=''; // histórico da PU Consolidada

/* ================= Utilidades ================= */
const $=s=>document.querySelector(s);
const fmt=n=>n.toLocaleString('pt-BR');
const fx=(n,c=1)=>n!==null&&isFinite(n)?n.toLocaleString('pt-BR',{minimumFractionDigits:c,maximumFractionDigits:c}):'–';
const pct=(a,b)=>b?fx(a/b*100)+'%':'–';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function aviso(t,fica){const a=$('#aviso');a.textContent=t;a.style.display='block';clearTimeout(aviso.t);if(!fica)aviso.t=setTimeout(()=>a.style.display='none',3500)}
function contar(rows,campo){const m=new Map();for(const r of rows)m.set(r[campo],(m.get(r[campo])||0)+(r.w??1));return [...m].sort((a,b)=>b[1]-a[1])}
function grupos(rows,campo){const m=new Map();for(const r of rows){let g=m.get(r[campo]);if(!g)m.set(r[campo],g=[]);g.push(r)}return m}
const conc=r=>r.st==='Concluída', nconc=r=>r.st==='Não Concluída';

/* ================= Filtros ================= */
const ehB2B=r=>!r.interna&&r.seg!=='(sem segmento)'&&!/^residencial/i.test(r.seg); // Segmento de Cliente: tudo menos Residencial e vazio
const daTela={
  pu:r=>!r.interna&&!r.nc&&(conc(r)||nconc(r))&&doCad(r),
  tme:r=>!r.nc&&(internas||!r.interna)&&!!r.st&&!/^cancelad/i.test(r.st),
  'nao-iniciadas':r=>(internas||!r.interna)&&NAO_INI.test(r.st),
  abertura:r=>!r.fila&&!r.nc&&(semOrdem||!r.interna),
  'hr-tec':r=>!r.fila&&!r.nc&&!r.interna,
  'pu-consolidada':r=>!r.nc&&noPeriodo(r.dia)&&doCad(r),
  'cliente-v':r=>true,
  b2b:r=>ehB2B(r)&&!r.nc };
const naGer=r=>!GER.v||((GER.v==='nossos'?r.ger==='ABC'||r.ger==='Mogi':r.ger===GER.v)&&(GER.v!=='ABC'||!GER.reg||r.reg===GER.reg));
function passa(r,ign){ if(!naGer(r)) return false; for(const k in SL) if(k!==ign&&!(Array.isArray(ign)&&ign.includes(k))&&!(SL_FORA[PAG]||[]).includes(k)&&F[k].size&&!F[k].has(r[k])) return false; return true }
const filtrados=ign=>(PAG==='cliente-v'?VB:PAG==='pu-consolidada'?HIST:PAG==='abertura'||PAG==='hr-tec'?BASE.concat(EXTRA):BASE).filter(r=>daTela[PAG](r)&&passa(r,ign));
const alterna=(s,v)=>{s.has(v)?s.delete(v):s.add(v);render()};

/* ================= Segmentações ================= */
function montarSlicers(){
  const s=$('#slicers'); s.innerHTML='';
  const g=document.createElement('div'); g.className='slicer'; g.innerHTML='<label for="selGer">Gerência</label><select id="selGer" class="sel"><option value="nossos">ABC e Mogi</option><option value="">Tudo</option><option value="ABC">ABC</option><option value="Mogi">Mogi</option><option value="Demais">Demais</option></select>'; s.appendChild(g);
  const g2=document.createElement('div'); g2.className='slicer'; g2.id='slReg'; g2.innerHTML='<label for="selReg">Região do ABC</label><select id="selReg" class="sel"><option value="">Norte e Sul</option><option value="Norte">Norte</option><option value="Sul">Sul</option></select>'; g2.title='Norte: Santo André e São Caetano do Sul. Sul: São Bernardo do Campo e Diadema.'; s.appendChild(g2);
  g.querySelector('select').value=GER.v; g2.querySelector('select').value=GER.reg;
  g.querySelector('select').onchange=e=>{GER.v=e.target.value;GER.reg='';$('#selReg').value='';render()};
  g2.querySelector('select').onchange=e=>{GER.reg=e.target.value;render()};
  for(const k in SL){
    const d=document.createElement('div'); d.className='slicer'; d.dataset.k=k;
    d.innerHTML=`<label>${SL[k]}</label><button class="valor" aria-label="${SL[k]}"><span></span></button><div class="pop"></div>`;
    d.querySelector('.valor').onclick=e=>{e.stopPropagation();abrirPop(d,k)}; s.appendChild(d);
  }
  const t=document.createElement('label'); t.className='toggle'; t.id='tgInt'; t.innerHTML='<input type="checkbox" id="chkInt"><span>Incluir atividades internas</span>';
  s.appendChild(t); t.querySelector('input').onchange=e=>{internas=e.target.checked;render()};
  const pe=document.createElement('div'); pe.className='slicer'; pe.id='slPer'; pe.innerHTML='<label for="selPer">Período</label><select id="selPer" class="sel"></select>'; s.insertBefore(pe,s.firstChild);
  pe.querySelector('select').onchange=e=>{periodo=e.target.value;P['pu-consolidada'].dia.clear();render()}; opcoesPeriodo();
  const so=document.createElement('label'); so.className='toggle'; so.id='tgSem'; so.innerHTML='<input type="checkbox" id="chkSem"><span>Incluir folgas, cabistas e sem ordem</span>';
  s.appendChild(so); so.querySelector('input').onchange=e=>{semOrdem=e.target.checked;render()};
  const sc=document.createElement('label'); sc.className='toggle'; sc.id='tgSc'; sc.innerHTML='<input type="checkbox" id="chkSc"><span>Incluir técnicos sem cadastro</span>';
  s.appendChild(sc); sc.querySelector('input').onchange=e=>{incluirSem=e.target.checked;render()}; $('#chkSc').checked=incluirSem;
  $('#chkInt').checked=internas; $('#chkSem').checked=semOrdem;
  const l=document.createElement('button'); l.className='limpar'; l.textContent='Limpar filtros';
  l.onclick=()=>{for(const k in F)F[k].clear();for(const k in ST_TELA)ST_TELA[k].clear();for(const k in F_V){F_V[k].clear();F_GERAL[k].clear()}for(const p in P)for(const k in P[p])P[p][k].clear();internas=semOrdem=incluirSem=false;$('#chkSc').checked=false;periodo=$('#selPer').value='';GER.v='nossos';GER.reg='';recorte=recAb=recB=recHR=null;SEG_B.clear();SEG_G.clear();$('#selGer').value='nossos';$('#selReg').value='';$('#chkSem').checked=false;$('#chkInt').checked=false;render()};
  s.appendChild(l);
}
function abrirPop(d,k){
  document.querySelectorAll('.pop.aberto').forEach(p=>{if(p.parentNode!==d)p.classList.remove('aberto')});
  const p=d.querySelector('.pop'); if(p.classList.toggle('aberto')) desenharPop(p,k,'');
}
function desenharPop(p,k,busca){
  const ops=contar(filtrados(k),k); for(const v of F[k]) if(!ops.find(o=>o[0]===v)) ops.push([v,0]);
  const lista=ops.filter(o=>!busca||o[0].toLowerCase().includes(busca.toLowerCase()));
  p.innerHTML=`${ops.length>8?`<input class="busca" placeholder="Pesquisar" value="${esc(busca)}">`:''}
    <div class="acoes"><button data-a="todos">Selecionar tudo</button><button data-a="nenhum">Limpar</button></div>
    ${lista.map(([v,n])=>`<label class="op"><input type="checkbox" value="${esc(v)}" ${F[k].has(v)?'checked':''}><span>${esc(v)}</span><span class="n">${fmt(n)}</span></label>`).join('')}`;
  p.onclick=e=>e.stopPropagation();
  const b=p.querySelector('.busca'); if(b)b.oninput=()=>{desenharPop(p,k,b.value);const nb=p.querySelector('.busca');if(nb){nb.focus();nb.setSelectionRange(nb.value.length,nb.value.length)}};
  p.querySelectorAll('.op input').forEach(i=>i.onchange=()=>{i.checked?F[k].add(i.value):F[k].delete(i.value);render(true)});
  p.querySelector('[data-a=todos]').onclick=()=>{lista.forEach(o=>F[k].add(o[0]));render(true);desenharPop(p,k,busca)};
  p.querySelector('[data-a=nenhum]').onclick=()=>{F[k].clear();render(true);desenharPop(p,k,busca)};
}
document.addEventListener('click',()=>document.querySelectorAll('.pop.aberto').forEach(p=>p.classList.remove('aberto')));
const rotFiltro=(k,v)=>k==='dias'?V_FAIXAS[v][0]+' dias':k==='dia'?diaCurto(v):k==='fpu'?FAIXAS_PU[v][0]:k==='faixa'?FAIXAS_TME[v][0]:k==='qtd'?FAIXAS_PU[v][0]:v;
function atualizarSlicers(){
  document.querySelectorAll('.slicer[data-k]').forEach(d=>{const s=F[d.dataset.k];d.querySelector('.valor span').textContent=s.size===0?'Tudo':s.size===1?[...s][0]:`${s.size} selecionados`});
  $('#tgInt').hidden=!['tme','nao-iniciadas','hr-tec'].includes(PAG); $('#slPer').hidden=PAG!=='pu-consolidada';
  document.querySelectorAll('.slicer[data-k]').forEach(d=>d.hidden=(SL_FORA[PAG]||[]).includes(d.dataset.k)||(!APOIO.cad&&SL_EQ.includes(d.dataset.k))); $('#tgSem').hidden=PAG!=='abertura'; $('#tgSc').hidden=!APOIO.cad||!['pu','pu-consolidada'].includes(PAG); $('#slReg').hidden=GER.v!=='ABC';
  $('#chips').innerHTML=Object.keys(PF[PAG]).filter(k=>P[PAG][k].size).map(k=>`<span class="chip">${PF[PAG][k]}: ${esc([...P[PAG][k]].sort().map(v=>rotFiltro(k,v)).join(', '))} <button data-k="${k}" aria-label="Remover filtro">×</button></span>`).join('');
  if(PAG==='abertura'&&recAb) $('#chips').innerHTML+=`<span class="chip">Recorte da tabela: ${esc(recAb.nome)} <button data-k="recAb" aria-label="Remover filtro">×</button></span>`;
  if(PAG==='hr-tec'&&recHR) $('#chips').innerHTML+=`<span class="chip">Recorte da tabela: ${esc(recHR.nome)} <button data-k="recHR" aria-label="Remover filtro">×</button></span>`;
  if(PAG==='b2b'&&recB) $('#chips').innerHTML+=`<span class="chip">Recorte da tabela: ${esc(recB.nome)} <button data-k="recB" aria-label="Remover filtro">×</button></span>`;
  if(PAG==='nao-iniciadas'&&recorte) $('#chips').innerHTML+=`<span class="chip">Recorte da tabela: ${esc(recorte.nome)} <button data-k="recorte" aria-label="Remover filtro">×</button></span>`;
  $('#chips').querySelectorAll('button').forEach(b=>b.onclick=()=>{if(b.dataset.k==='recorte')recorte=null;else if(b.dataset.k==='recAb')recAb=null;else if(b.dataset.k==='recB')recB=null;else if(b.dataset.k==='recHR')recHR=null;else P[PAG][b.dataset.k].clear();render()});
}

/* ================= Peças visuais ================= */
const VAZIO='<span class="nota">Sem dados para os filtros atuais</span>';
const kpis=(el,l)=>{$(el).innerHTML=l.map(([r,n,s,m])=>`<div class="kpi ${m?'mag':''}"><div class="rot">${r}</div><div class="num">${n}</div><div class="sub">${s}</div></div>`).join('')};
// d: [chave, rótulo, valor, texto, dica, crítico]
function colunas(el,d,sel){
  const m=Math.max(1,...d.map(x=>x[2]||0)), e=$(el); e.classList.toggle('tem-sel',!!sel&&sel.size>0);
  e.innerHTML=d.length?d.map(x=>`<div class="col ${x[5]?'critico':''} ${sel?'':'fixa'} ${sel&&sel.has(x[0])?'sel':''}" data-v="${esc(x[0])}" data-tip="${esc(x[1])}|${esc(x[4])}"><span class="v">${x[3]}</span><span class="b" style="height:${(x[2]||0)/m*85}%"></span></div>`).join(''):VAZIO;
  $(el+'X').innerHTML=d.map(x=>`<span title="${esc(x[1])}">${esc(x[1])}</span>`).join('');
  if(sel) e.querySelectorAll('.col').forEach(c=>c.onclick=()=>alterna(sel,c.dataset.v));
}
// d: [chave, valor, texto, dica]
function barras(el,d,sel){
  const m=Math.max(1,...d.map(x=>x[1])), e=$(el); e.classList.toggle('tem-sel',sel.size>0);
  e.innerHTML=d.length?d.map(x=>`<div class="r ${sel.has(x[0])?'sel':''}" data-v="${esc(x[0])}" data-tip="${esc(x[0])}|${esc(x[3])}"><span class="l">${esc(x[0])}</span><span class="t"><span class="b" style="width:${x[1]/m*100}%;display:block"></span></span><span class="v">${x[2]}</span></div>`).join(''):VAZIO;
  e.querySelectorAll('.r').forEach(r=>r.onclick=()=>alterna(sel,r.dataset.v));
}
// dois níveis, igual ao status com motivo
function aninhado(el,rows,k1,k2,s1,s2,un){
  const e=$(el), g=[...grupos(rows,k1)].sort((a,b)=>b[1].length-a[1].length), m=Math.max(1,...g.map(x=>x[1].length)); let h='';
  e.classList.toggle('tem-sel',s1.size>0);
  for(const [v,rs] of g){
    const ch=el+v, ab=abertos.has(ch), n=rs.length;
    h+=`<div class="r ${s1.has(v)?'sel':''}" data-v="${esc(v)}" data-tip="${esc(v||'(sem contexto)')}|${fmt(n)} ${un}"><span class="l"><span class="xp" data-x="${esc(ch)}">${ab?'▾':'▸'}</span>${esc(v||'(sem contexto)')}</span><span class="t"><span class="b" style="width:${n/m*100}%;display:block"></span></span><span class="v">${fmt(n)}</span></div>`;
    if(ab) for(const [w,q] of contar(rs,k2)) h+=`<div class="r f ${s2.has(w)?'sel':''}" data-w="${esc(w)}" data-tip="${esc(v)} ▸ ${esc(w||'(sem motivo)')}|${fmt(q)} ${un} (${pct(q,n)})"><span class="l">${esc(w||'(sem motivo)')}</span><span class="t"><span class="b" style="width:${q/m*100}%;display:block"></span></span><span class="v">${fmt(q)}</span></div>`;
  }
  e.innerHTML=h||VAZIO;
  e.querySelectorAll('.xp').forEach(x=>x.onclick=ev=>{ev.stopPropagation();const c=x.dataset.x;abertos.has(c)?abertos.delete(c):abertos.add(c);render()});
  e.querySelectorAll('.r:not(.f)').forEach(r=>r.onclick=()=>alterna(s1,r.dataset.v));
  e.querySelectorAll('.r.f').forEach(r=>r.onclick=()=>alterna(s2,r.dataset.w));
}
// cols: [título, função(linhas) -> [valor, texto, crítico]]; a primeira ganha a minibarra
// abre por equipe (gerente, coordenador, supervisor) ou por região (ES, cidade, AT)
function matriz(el,R,cols,soRegiao){
  const eq=!soRegiao&&equipe&&!!APOIO.cad, nv=eq?['gte','coord','sup']:['es','cidade','at'], t=$(el), mx=Math.max(1e-9,...[...grupos(R,nv[0]).values()].map(rs=>cols[0][1](rs)[0]));
  const cel=(rs,pe)=>cols.map(([,f],i)=>{const [v,x,c]=f(rs);return `<td class="num ${c?'alerta':''}">${i||pe?'':`<span class="minibar" style="width:${v/mx*60}px"></span>`}${x}</td>`}).join('');
  const lin=(n,ch,nome,rs,fi)=>`<tr class="n${n}"><td>${fi?`<span class="exp" data-c="${esc(ch)}">${abertos.has(ch)?'▾':'▸'}</span>`:'<span class="exp"></span>'}${esc(nome)}</td>${cel(rs)}</tr>`;
  const ord=(rs,k)=>[...grupos(rs,k)].sort((a,b)=>cols[0][1](b[1])[0]-cols[0][1](a[1])[0]||b[1].length-a[1].length); let h='';
  for(const [a,ra] of ord(R,nv[0])){const c1=el+a; h+=lin(1,c1,a,ra,true); if(!abertos.has(c1))continue;
    for(const [b,rb] of ord(ra,nv[1])){const c2=c1+'›'+b; h+=lin(2,c2,b,rb,true); if(!abertos.has(c2))continue;
      for(const [c,rc] of ord(rb,nv[2])) h+=lin(3,'',c,rc,false)}}
  t.innerHTML=`<thead><tr><th>${eq?'Gerente / Coordenador / Supervisor':typeof soRegiao==='string'?soRegiao.replace(/ ▸/g,' /'):'ES / Cidade / AT'}</th>${cols.map(c=>`<th class="num">${c[0]}</th>`).join('')}</tr></thead><tbody>${h}</tbody><tfoot><tr><td>Total</td>${cel(R,1)}</tr></tfoot>`;
  t.querySelectorAll('.exp[data-c]').forEach(x=>x.onclick=()=>{const c=x.dataset.c;abertos.has(c)?abertos.delete(c):abertos.add(c);matriz(el,R,cols,soRegiao)});
  const h3=t.closest('.vis').querySelector('h3');
  h3.innerHTML=(APOIO.cad&&!soRegiao?`<span class="modo"><button class="${eq?'on':''}" data-e="1">Por equipe</button><button class="${eq?'':'on'}" data-e="">Por região</button></span>`:typeof soRegiao==='string'?soRegiao:'ES ▸ Cidade ▸ AT')+' <small>clique no ▸ para abrir</small>';
  h3.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>{equipe=!!b.dataset.e;render()});
}
// cols: [campo, título, numérico, formato]
function ordenar(l,o){return l.sort((a,b)=>{const x=a[o.c],y=b[o.c];if(typeof x==='number'||typeof y==='number'){const u=isFinite(x)?x:-1,v=isFinite(y)?y:-1;return (u-v)*o.d}return String(x).localeCompare(String(y),'pt-BR')*o.d})}
function tabela(el,cols,l,o,sub,refaz){
  const t=$(el), cel=r=>cols.map(([k,,num,f,al],i)=>`<td class="${num?'num':''} ${al&&al(r)?'alerta':''}">${sub&&!i?`<span class="exp">${abertos.has(el+r.id)?'▾':'▸'}</span>`:''}${f?f(r[k],r):esc(r[k]||'–')}</td>`).join('');
  t.innerHTML=`<thead><tr>${cols.map(([k,n,num])=>`<th class="${num?'num':''}" data-c="${k}">${n}${o.c===k?(o.d<0?' ↓':' ↑'):''}</th>`).join('')}</tr></thead><tbody>${
    l.slice(0,MAX_LINHAS).map(r=>{const ab=sub&&abertos.has(el+r.id);return `<tr class="${sub?'facrow':''} ${ab?'aberta':''}" ${sub?`data-id="${esc(r.id)}"`:''}>${cel(r)}</tr>${ab?`<tr class="facdet"><td colspan="${cols.length}"><div class="facbox">${sub(r)}</div></td></tr>`:''}`}).join('')||`<tr><td colspan="${cols.length}" class="nota">Nada encontrado com os filtros atuais</td></tr>`}</tbody>`;
  t.querySelectorAll('th[data-c]').forEach(h=>h.onclick=()=>{const c=h.dataset.c;const d=o.c===c?-o.d:-1;o.c=c;o.d=d;refaz()});
  if(sub)t.querySelectorAll('tr.facrow').forEach(r=>r.onclick=()=>{const c=el+r.dataset.id;abertos.has(c)?abertos.delete(c):abertos.add(c);refaz()});
}
const nMais=n=>n>MAX_LINHAS?` · mostrando ${MAX_LINHAS} (use a busca ou exporte)`:'';
const SUBC=[['pon','PON'],['desig','Designador'],['st','Status'],['tipo','Tipo de atividade'],['pts','PU',1],['ini','Início'],['fim','Término'],['dur','Duração',1],['desl','Deslocamento',1],['razao','Encerramento / motivo'],['bairro','Bairro'],['cidade','Cidade'],['at','AT']];
const razao=r=>nconc(r)?[r.ctx,r.mot].filter(Boolean).join(' › '):[r.r1,r.r2,r.r3].filter(Boolean).join(' › ');
const subOs=(t,cols=SUBC)=>`<div style="overflow-x:auto"><table class="tab sub"><thead><tr>${cols.map(c=>`<th class="${c[2]?'num':''}">${c[1]}</th>`).join('')}</tr></thead><tbody>${t.rs.slice().sort((a,b)=>a.ini.localeCompare(b.ini)).map(r=>`<tr>${cols.map(([k,,num])=>`<td class="${num?'num':''} ${k==='st'&&nconc(r)||k==='dur'&&r.dmin>LIMITE_TME?'alerta':''}">${esc((k==='razao'?razao(r):k==='pts'?(r.pts?fx(r.pts):''):r[k])||'–')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function csv(cols,rows,nome){
  const cel=v=>{v=String(v??'');if(/^[=+@]/.test(v))v="'"+v;return /[;"\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
  const out=[cols.map(c=>c[1]).join(';'),...rows.map(r=>cols.map(([k,,,,,x])=>cel(x?x(r):typeof r[k]==='number'?(isFinite(r[k])?r[k].toLocaleString('pt-BR',{maximumFractionDigits:2,useGrouping:false}):''):r[k])).join(';'))].join('\r\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\ufeff'+out],{type:'text/csv;charset=utf-8'})); a.download=nome; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}

/* ================= Rankings de PU: gerente, coordenador, supervisor e técnico ================= */
const NIVEIS=[['emp','Empresas','empresa','empresas',['emp','gte','coord','sup']],['gte','Gerentes regionais','gerente','gerentes',['gte','coord','sup']],['coord','Coordenadores','coordenador','coordenadores',['coord','sup']],['sup','Supervisores','supervisor','supervisores',['sup']],['idt','Técnicos','técnico','técnicos',null]];
// val(linhas) -> PU; busca = campo de busca da lista de técnicos da tela; mais = filtro extra da tela
function rankings(el,val,busca,mais=()=>true){
  const e=$(el); e.hidden=!APOIO.cad; if(!APOIO.cad) return;
  const sel=k=>F[k]&&F[k].size?[...F[k]].join(', '):'', q=$(busca).value.trim();
  const L=NIVEIS.map(([k,,,,ign])=>{const R=filtrados(ign).filter(mais); return {R,l:[...grupos(k==='idt'?R:R.filter(r=>r.cad&&r[k][0]!=='('),k)].map(([v,rs])=>({v,nome:k==='idt'?rs[0].tec:v,pu:val(rs),n:nTec(rs),sup:rs[0].sup})).sort((a,b)=>b.pu-a.pu||a.nome.localeCompare(b.nome))}});
  const mx=Math.max(1e-9,...L.slice(0,-1).flatMap(x=>x.l.map(y=>y.pu)));
  const rol=[...e.querySelectorAll('.rk-l')].map(x=>x.scrollTop);
  e.innerHTML=NIVEIS.map(([k,tit,um,varios],i)=>{const {R,l}=L[i], m=k==='idt'?Math.max(1e-9,...l.map(x=>x.pu)):mx, acima=(a=>a.slice(0,a.indexOf(k)).reverse().map(sel).find(Boolean)||'')(['emp','gte','coord','sup','idt']), nt=nTec(R);
    let pos=0,ant=null; return `<div class="rk"><h3>${tit}<small>${acima?esc(acima)+' · ':''}${fmt(nt)} técnicos</small></h3><div class="rk-l">${l.slice(0,k==='idt'?100:999).map((x,j)=>{if(ant===null||Math.abs(x.pu-ant)>.004)pos=j+1;ant=x.pu;const on=k==='idt'?q&&q===x.v:F[k].has(x.v);
      return `<button class="rk-i ${on?'on':''}" data-k="${k}" data-v="${esc(x.v)}" aria-pressed="${on}"><span class="ps p${pos<4?pos:0}">${pos}º</span><span class="mi"><span class="nm">${esc(x.nome)}</span><span class="tr"><span style="width:${Math.max(0,x.pu/m*100)}%"></span></span></span><span class="vl"><b>${fx(x.pu,2)}</b><small>${k==='idt'?(x.sup[0]==='('?'sem cadastro':'sup. '+esc(x.sup.split(' ')[0])):fmt(x.n)+(x.n>1?' técnicos':' técnico')}</small></span></button>`}).join('')||'<span class="nota" style="padding:10px 14px;display:block">Sem dados para os filtros atuais</span>'}</div><div class="rk-p">${fmt(l.length)} ${l.length===1?um:varios}${k==='idt'&&l.length>100?' · mostrando os 100 primeiros':''}</div></div>`}).join('');
  e.querySelectorAll('.rk-l').forEach((x,i)=>x.scrollTop=rol[i]||0);
  e.querySelectorAll('.rk-i').forEach(b=>b.onclick=()=>{const {k,v}=b.dataset;
    if(k==='idt'){$(busca).value=q===v?'':v;render();return}
    const tinha=F[k].size===1&&F[k].has(v); for(const x of NIVEIS.find(n=>n[0]===k)[4]) F[x].clear(); if(!tinha) F[k].add(v); $(busca).value=''; render()});
}
// quantos técnicos ficaram fora da conta por falta de cadastro
function notaSem(el,rows){ const n=APOIO.cad&&!incluirSem?nTec(rows.filter(r=>!r.cad&&!r.nc&&passa(r))):0; $(el).hidden=!n; $(el).textContent=`${fmt(n)} ${n>1?'técnicos sem cadastro estão':'técnico sem cadastro está'} fora desta conta.${GESTOR?' Preencha a equipe deles na aba Sem cadastro para que entrem.':''}`; }

/* ================= Tela 1: PU ================= */
function porTecnico(R){
  return [...grupos(R,'idt')].map(([id,rs])=>{const c=rs.filter(conc), d=rs.map(r=>r.dsl).filter(isFinite);
    return {id,rs,...eq1(rs),pts:soma(rs,'pts'),nome:rs[0].tec,c:c.length,n:rs.length-c.length,v:rs.length,ef:c.length/rs.length,tme:media(rs.map(r=>r.dmin).filter(isFinite)),max:Math.max(...rs.map(r=>r.dmin).filter(isFinite)),desl:media(d),
      lento:rs.filter(r=>r.dmin>LIMITE_TME).length,min:rs.reduce((s,r)=>s+(r.dmin||0),0),es:contar(rs,'es')[0][0],cidade:contar(rs,'cidade')[0][0]}});
}
const eq1=rs=>({emp:rs[0].emp,gte:rs[0].gte,coord:rs[0].coord,sup:rs[0].sup});
const faixaQtd=t=>String(FAIXAS_PU.findIndex(f=>t.pts>=f[1]&&t.pts<f[2]));
const nTec=rs=>new Set(rs.map(r=>r.idt)).size;
let puLista=[];
const COLS_PU=[['nome','Técnico'],['id','ID'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['cidade','Cidade'],['pts','PU',1,v=>`<b>${fx(v)}</b>`,null,r=>fx(r.pts)],['c','Concluídas',1],['n','Não concluídas',1,v=>v||''],['ef','% concluído',1,v=>fx(v*100,0)+'%',null,r=>fx(r.ef*100,0)+'%'],['min','Tempo em ordens',1,hhmm,null,r=>hhmm(r.min)],['desl','Desloc. médio',1,hhmm,null,r=>hhmm(r.desl)]];
function telaPU(){
  const p=P.pu, R=filtrados(), C=R.filter(conc), N=R.filter(nconc), T=porTecnico(R), zero=T.filter(t=>!t.c).length;
  kpis('#puKpis',[
    ['PU',fx(T.length?soma(C,'pts')/T.length:NaN,2),APOIO.pontos?'pontos por técnico em campo':'ordens por técnico (falta a tabela de PU)'],
    ['Pontos',fmt(Math.round(soma(C,'pts')*10)/10),'soma das ordens concluídas'],
    ['Ordens concluídas',fmt(C.length),`de ${fmt(R.length)} visitas`],
    ['Técnicos em campo',fmt(T.length),'com ordem concluída ou não concluída'],
    ['Não concluídas',fmt(N.length),pct(N.length,R.length)+' das visitas',true],
    ['Técnicos sem conclusão',fmt(zero),pct(zero,T.length)+' dos técnicos em campo',true]]);
  const sp=[...new Set(C.filter(r=>!temPonto(r.tipo)).map(r=>r.tipo))]; $('#puAviso').hidden=!sp.length; $('#puAviso').textContent='Atividades concluídas sem pontuação na tabela de PU (valem 0): '+sp.join(', ')+(GESTOR?'. Preencha na aba Sem cadastro.':'');
  notaSem('#puSem',BASE.filter(r=>!r.interna&&!r.fila&&(conc(r)||nconc(r)))); rankings('#puRank',rs=>soma(rs,'pts')/nTec(rs),'#puBusca');
  const f=FAIXAS_PU.map(()=>0); T.forEach(t=>f[faixaQtd(t)]++);
  colunas('#puFaixa',f.map((n,i)=>[String(i),FAIXAS_PU[i][0],n,fmt(n),`${fmt(n)} técnicos (${pct(n,T.length)})`,i===0]),p.qtd);
  aninhado('#puMot',N,'ctx','mot',p.ctx,p.mot,'ordens');
  barras('#puTipo',contar(filtrados('tipo').filter(conc),'tipo').slice(0,12).map(([k,n])=>[k,n,fmt(n),`${fmt(n)} concluídas × ${fx(pontos(k))} = ${fx(n*pontos(k))} pontos`]),F.tipo);
  matriz('#puMat',R,[['PU',rs=>{const v=soma(rs,'pts')/nTec(rs);return [v,fx(v,2)]}],['Pontos',rs=>[0,fx(soma(rs,'pts'))]],['Concluídas',rs=>{const n=rs.filter(conc).length;return [n,fmt(n)]}],['Técnicos',rs=>{const n=nTec(rs);return [n,fmt(n)]}],['% não concluído',rs=>{const n=rs.filter(nconc).length;return [n,pct(n,rs.length)]}]]);
  const q=$('#puBusca').value.trim().toLowerCase();
  puLista=ordenar(T.filter(t=>(!p.qtd.size||p.qtd.has(faixaQtd(t)))&&(!p.ctx.size||t.rs.some(r=>nconc(r)&&p.ctx.has(r.ctx)))&&(!p.mot.size||t.rs.some(r=>nconc(r)&&p.mot.has(r.mot)))&&(!q||(t.nome+' '+t.id).toLowerCase().includes(q))),ordem.pu);
  $('#puSub').textContent=`${fmt(puLista.length)} técnicos${nMais(puLista.length)} · clique para ver as ordens`;
  tabela('#puTab',COLS_PU,puLista,ordem.pu,subOs,telaPU);
}

/* ================= Tela 2: TME ================= */
const faixaTme=r=>isFinite(r.tx)?String(FAIXAS_TME.findIndex((f,i)=>r.tx<=f[2]-(f[2]===LIMITE_TME?0:1)||i===FAIXAS_TME.length-1)):''; // 2h exatas ainda está dentro
const rotHora=v=>v==='8'?'até 8h59':v==='18'?'18h+':v+'h';
const comTx=rs=>rs.filter(r=>isFinite(r.tx)), tme=rs=>media(comTx(rs).map(r=>r.tx)), foraM=r=>r.tx>LIMITE_TME;
let tmLista=[], tmTec=false;
const COLS_TM=[['tx','Tempo de execução',1,v=>`<b>${hhmm(v)}</b>`,foraM,r=>isFinite(r.tx)?hhmm(r.tx):''],['st','Status'],['ini','Início',0,(v,r)=>isFinite(r.tx)?esc(v):'–'],['tec','Técnico / fila'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['pon','PON'],['tipo','Tipo de atividade'],['janela','Janela'],['cidade','Cidade'],['at','AT'],['bairro','Bairro'],['desl','Deslocamento',1,(v,r)=>isFinite(r.tx)?esc(v):'–'],['desig','Designador']];
const COLS_TT=[['nome','Técnico'],['id','ID'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['cidade','Cidade'],['v','Ordens com tempo',1,fmt],['tme','TME',1,v=>`<b>${hhmm(v)}</b>`,t=>t.tme>LIMITE_TME,t=>hhmm(t.tme)],['max','Mais longa',1,hhmm,t=>t.max>LIMITE_TME,t=>hhmm(t.max)],['fora',`Acima de ${LIMITE_TME/60}h`,1,v=>v||''],['desl','Desloc. médio',1,hhmm,null,t=>hhmm(t.desl)]];
function telaTME(){
  const p=P.tme, okF=r=>!p.faixa.size||p.faixa.has(faixaTme(r)), B=filtrados(), R=B.filter(okF), X=comTx(R), nat=n=>X.filter(r=>r.nat===n), rp=nat('Reparo'), is=nat('Instalação'), fora=X.filter(foraM), den=X.filter(r=>!foraM(r)), L=LIMITE_TME/60+'h';
  kpis('#tmKpis',[
    ['TME',hhmm(tme(X)),`${fmt(X.length)} ordens com tempo${R.length>X.length?`, de ${fmt(R.length)}`:''}`],
    [`Acima de ${L}`,fmt(fora.length),pct(fora.length,X.length)+' das ordens com tempo',true],
    [`Até ${L}`,fmt(den.length),pct(den.length,X.length)+' das ordens com tempo'],
    [`TME sem as acima de ${L}`,hhmm(tme(den)),`média só das que ficaram até ${L}`],
    ['TME de reparo',hhmm(tme(rp)),`${fmt(rp.length)} ordens`],
    ['TME de instalação',hhmm(tme(is)),`${fmt(is.length)} ordens`]]);
  if(META){const d=new Date(META.ref);$('#tmNota').textContent=`Canceladas não entram. Iniciada conta do início até a hora da base (${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}). Não Iniciada e em rota ainda não têm tempo de execução: aparecem na lista, mas não entram na média.`}
  const BX=comTx(B), f=FAIXAS_TME.map(()=>0); BX.forEach(r=>f[faixaTme(r)]++);
  colunas('#tmFaixa',f.map((n,i)=>[String(i),FAIXAS_TME[i][0],n,fmt(n),`${fmt(n)} ordens (${pct(n,BX.length)})`,FAIXAS_TME[i][1]>=LIMITE_TME]),p.faixa);
  $('#tmLeg').innerHTML=`<span><i style="background:var(--roxo)"></i>até ${L}</span><span><i style="background:var(--mag)"></i>acima de ${L}</span>`;
  barras('#tmSt',[...grupos(filtrados('st').filter(okF),'st')].map(([v,rs])=>[v,rs.length,fmt(rs.length),comTx(rs).length?`${fmt(rs.length)} ordens, TME ${hhmm(tme(rs))}`:`${fmt(rs.length)} ordens, sem tempo de execução`]).sort((a,b)=>b[1]-a[1]),F.st);
  const k=APOIO.cad?'sup':'cidade'; $('#tmQuem').textContent=APOIO.cad?'supervisor':'cidade'; $('#tmLim').textContent=L;
  barras('#tmFora',contar(filtrados(k).filter(r=>okF(r)&&foraM(r)),k).slice(0,12).map(([v,n])=>[v,n,fmt(n),`${fmt(n)} ordens acima de ${L}`]),F[k]);
  const Rt=comTx(filtrados('tipo').filter(okF)), min=Rt.length>500?10:1; $('#tmTipoSub').textContent=`12 maiores${min>1?`, com ${min}+ ordens`:''} · clique para filtrar`;
  barras('#tmTipo',[...grupos(Rt,'tipo')].filter(g=>g[1].length>=min||F.tipo.has(g[0])).map(([v,rs])=>[v,tme(rs),hhmm(tme(rs)),`TME ${hhmm(tme(rs))} em ${fmt(rs.length)} ordens`]).sort((a,b)=>b[1]-a[1]).slice(0,12),F.tipo);
  matriz('#tmMat',X,[['Ordens',rs=>[rs.length,fmt(rs.length)]],['TME',rs=>[0,rs.length?hhmm(tme(rs)):'–',tme(rs)>LIMITE_TME]],[`Acima de ${L}`,rs=>[0,fmt(rs.filter(foraM).length)]],[`% acima de ${L}`,rs=>[0,pct(rs.filter(foraM).length,rs.length)]],['Desloc. médio',rs=>[0,hhmm(media(rs.map(r=>r.dsl).filter(isFinite)))]]]);
  const q=$('#tmBusca').value.trim().toLowerCase(), C=tmTec?COLS_TT:COLS_TM, o=tmTec?ordem.tt:ordem.tm, acha=r=>!q||C.some(([c])=>String(r[c]??'').toLowerCase().includes(q));
  document.querySelectorAll('#tmModo button').forEach(b=>b.classList.toggle('on',!!b.dataset.t===tmTec));
  tmLista=ordenar((tmTec?[...grupos(X.filter(r=>!r.fila),'idt')].map(([id,rs])=>({id,rs,...eq1(rs),nome:rs[0].tec,cidade:contar(rs,'cidade')[0][0],v:rs.length,tme:tme(rs),max:Math.max(...rs.map(r=>r.tx)),fora:rs.filter(foraM).length,desl:media(rs.map(r=>r.dsl).filter(isFinite))})):R).filter(acha),o);
  $('#tmSub').textContent=tmTec?`${fmt(tmLista.length)} técnicos${nMais(tmLista.length)} · clique para ver as ordens`:`${fmt(tmLista.length)} ordens${nMais(tmLista.length)}`;
  tabela('#tmTab',C,tmLista,o,tmTec?subOs:null,telaTME);
}

/* ================= Tela 3: Não iniciadas ================= */
let niLista=[];
const COLS_NI=[['pon','PON'],['st','Status'],['desig','Designador'],['grp','Grupo'],['tipo','Tipo de atividade'],['tec','Técnico / fila'],['gte','Gerente'],['emp','Empresa'],['sup','Supervisor'],['janela','Janela',0,(v,r)=>esc(v)+(r.vencida?' <span class="tag cab">vencida</span>':''),null,r=>r.janela+(r.vencida?' (vencida)':'')],['idade','Dias em aberto',1,v=>fx(v)],['prio','Prioridade'],['rep','Repetido',1,v=>+v?esc(v):''],['es','ES'],['cidade','Cidade'],['at','AT'],['bairro','Bairro'],['cto','CTO'],['cabo','Cabo'],['endcto','Endereço CTO'],['bkt','Bucket'],['seg','Segmento']];
// mesmos nomes e mesma ordem da tabela dinâmica usada pela equipe
const GRUPOS_NI=['DEFEITO','INSTALAÇÃO','ME','OUTROS','PREVENTIVA','MUDANÇA DE TECNOLOGIA','ATIVIDADE INTERNA'];
const grupoNI=r=>r.interna?'ATIVIDADE INTERNA':/prevent/i.test(r.tipo)?'PREVENTIVA':({'Reparo':'DEFEITO','Instalação':'INSTALAÇÃO','Mudança de endereço':'ME','Migração de tecnologia':'MUDANÇA DE TECNOLOGIA'})[r.nat]||'OUTROS';
const regiaoNI=r=>r.ger==='Mogi'?'AT':r.ger==='ABC'?'ABC':r.ger?'DEMAIS':'SEM CIDADE';
const gteNI=r=>/^\(/.test(r.gte)?'(vazio)':r.gte;
const colNI=j=>j==='Dia completo'?'Dia Completo':j.replace(' - ','-');
const fimJan=k=>k==='Dia completo'?'99':k.slice(8)+String(99-k.slice(0,2)); // ordena pelo fim; no empate, a mais curta primeiro
const fechadosNI=new Set(['DEMAIS','SEM CIDADE']);
function pivoNI(B){
  const J=[...new Set(B.map(r=>r.janela))].sort((a,b)=>fimJan(a).localeCompare(fimJan(b))), t=$('#niPivo'), ordR=['ABC','AT','DEMAIS','SEM CIDADE'];
  const n1=(q)=>q?fmt(q):'';
  const cels=(rs,ch)=>{const m=new Map(contar(rs,'janela'));return J.map(j=>`<td ${m.get(j)?`data-r="${esc(ch)}" data-j="${esc(j)}"`:''}>${n1(m.get(j))}</td>`).join('')+`<td data-r="${esc(ch)}" data-j="">${fmt(rs.length)}</td>`};
  const bt=(ch)=>`<button class="pm" data-f="${esc(ch)}" aria-label="Abrir ou fechar">${fechadosNI.has(ch)?'+':'−'}</button>`; let h='';
  for(const [g,rg] of [...grupos(B.map(r=>(r.rg=regiaoNI(r),r.gn=gteNI(r),r.grp=grupoNI(r),r)),'rg')].sort((a,b)=>ordR.indexOf(a[0])-ordR.indexOf(b[0]))){
    h+=`<tr class="p1"><td>${bt(g)}${g}</td>${cels(rg,g)}</tr>`; if(fechadosNI.has(g)) continue;
    for(const [s,rs] of [...grupos(rg,'gn')].sort((a,b)=>(a[0]==='(vazio)')-(b[0]==='(vazio)')||a[0].localeCompare(b[0]))){
      const c2=g+'›'+s; h+=`<tr class="p2"><td>${bt(c2)}${esc(s)}</td>${cels(rs,c2)}</tr>`; if(fechadosNI.has(c2)) continue;
      for(const [k,rk] of [...grupos(rs,'grp')].sort((a,b)=>GRUPOS_NI.indexOf(a[0])-GRUPOS_NI.indexOf(b[0]))) h+=`<tr class="p3"><td>${k}</td>${cels(rk,c2+'›'+k)}</tr>`;
    }
  }
  t.innerHTML=`<thead><tr><th>Contagem de PON</th><th colspan="${J.length+1}"></th></tr><tr><th>Rótulos de Linha</th>${J.map(j=>`<th>${colNI(j)}</th>`).join('')}<th>Total Geral</th></tr></thead><tbody>${h||`<tr><td colspan="${J.length+2}">Nenhuma ordem não iniciada nos filtros atuais</td></tr>`}</tbody><tfoot><tr><td>Total Geral</td>${cels(B,'')}</tr></tfoot>`;
  t.querySelectorAll('.pm').forEach(b=>b.onclick=()=>{const f=b.dataset.f;fechadosNI.has(f)?fechadosNI.delete(f):fechadosNI.add(f);pivoNI(B)});
  t.querySelectorAll('td[data-r]').forEach(c=>{const r=c.dataset.r,j=c.dataset.j; if(recorte&&recorte.r===r&&recorte.j===j)c.classList.add('sel');
    c.onclick=()=>{const igual=recorte&&recorte.r===r&&recorte.j===j; recorte=igual||(!r&&!j)?null:{r,j,nome:[...r.split('›').filter(Boolean),j&&colNI(j)].filter(Boolean).join(' ▸ ')}; render(); if(recorte)$('#niLista').scrollIntoView({behavior:'smooth',block:'start'})}});
}
const noRecorte=r=>!recorte||((!recorte.j||r.janela===recorte.j)&&(!recorte.r||(r.rg+'›'+r.gn+'›'+r.grp+'›').startsWith(recorte.r+'›')));
function telaNI(){
  const p=P['nao-iniciadas'], B0=filtrados(), B=p.bkt.size?B0.filter(r=>p.bkt.has(r.bkt)):B0; pivoNI(B);
  const R=B.filter(noRecorte), c=f=>R.filter(f).length, venc=c(r=>r.vencida), fila=c(r=>r.fila), cri=c(r=>/^cr/i.test(r.prio)), rep=c(r=>r.repet);
  kpis('#niKpis',[
    ['Não iniciadas',fmt(R.length),(e=>`${fmt(R.length-e)} não iniciada, ${fmt(e)} em rota`)(c(r=>r.st==='Em rota'))],
    ['Janela vencida',fmt(venc),pct(venc,R.length)+' na hora da base',true],
    ['Sem técnico',fmt(fila),pct(fila,R.length)+' ainda na fila',true],
    ['Prioridade crítica',fmt(cri),pct(cri,R.length)+' do recorte'],
    ['Defeito repetido',fmt(rep),pct(rep,R.length)+' do recorte'],
    ['Dias em aberto',fx(media(R.map(r=>r.idade).filter(isFinite))),'média desde a abertura']]);
  barras('#niBkt',contar(B0.filter(r=>r.bkt),'bkt').slice(0,12).map(([k,n])=>[k,n,fmt(n),`${fmt(n)} não iniciadas`]),p.bkt);
  const q=$('#niBusca').value.trim().toLowerCase();
  niLista=ordenar(q?R.filter(r=>COLS_NI.some(([k])=>String(r[k]).toLowerCase().includes(q))):R.slice(),ordem.ni);
  $('#niSub').textContent=`${fmt(niLista.length)} ordens${nMais(niLista.length)}`;
  tabela('#niTab',COLS_NI,niLista,ordem.ni,null,telaNI);
}

/* ================= Tela 4: Abertura de horário ================= */
let abLista=[];
const COLS_AB=[['nome','Técnico'],['id','ID'],['sit','Situação',0,v=>`<span class="tag ${v==='Não iniciou'||v==='Ativo sem ordem'?'cab':''}">${v==='ok'?'Já baixou':esc(v)}</span>`,null,r=>r.sit==='ok'?'Já baixou':r.sit],['status','Status na escala'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['cidade','Cidade'],['v','Ordens',1,fmt],['ni','Não iniciadas',1,v=>v||''],['cur','Em curso',1,v=>v||''],['n','Não concluídas',1,v=>v||''],['ca','Canceladas',1,v=>v||''],['jan1','1ª janela'],['ini1','1º início'],['mot','Último motivo'],['bkt','Bucket']];
function linhaAb(t){
  const q=t.rs, ab=q.filter(r=>r.st!=='Cancelada'), n=f=>q.filter(f).length, top=k=>{const c=contar(q.filter(r=>r[k]),k)[0];return c?c[0]:''}, min=l=>l.filter(Boolean).sort()[0]||'';
  const nc=q.filter(nconc).sort((a,b)=>a.fim.localeCompare(b.fim)).pop();
  return {id:t.id,nome:t.nome,rs:q.length?q:t.todas,sit:t.sit,status:escalaVale&&t.cad?t.cad.status:'',...(t.cad?{emp:t.cad.emp,gte:t.cad.gte,coord:t.cad.coord,sup:t.cad.sup}:{emp:'(sem cadastro)',gte:q.length?q[0].gte:'(sem cadastro)',coord:'(sem cadastro)',sup:'(sem cadastro)'}),ger:t.ger||contar(q,'ger').map(x=>x[0]==='ABC'?'ABC '+(q.find(r=>r.ger==='ABC').reg):x[0])[0]||'',es:top('es'),cidade:top('cidade'),bkt:top('bkt'),v:q.length,
    ni:n(r=>r.st!=='Cancelada'&&!nconc(r)&&!EM_CURSO.test(r.st)),cur:n(r=>EM_CURSO.test(r.st)),n:n(nconc),ca:n(r=>r.st==='Cancelada'),
    jan1:min(ab.map(r=>r.janela)),ini1:min(q.filter(r=>nconc(r)||EM_CURSO.test(r.st)).map(r=>r.ini)),mot:nc?nc.mot||nc.ctx:''};
}
// entra na conta: quem baixou, quem tem ordem e está ativo (ou fora do cadastro) e quem está ativo sem ordem
const esperado=t=>t.sit==='ok'||(escalaVale&&t.cad&&!t.cad.manual&&t.cad.status?t.cad.status==='ATIVO'&&(t.rs.length>0||!/CABISTA/.test(t.cad.prod)):t.rs.length>0);
const diaEscala=()=>new Date(APOIO.cad.ref).toLocaleDateString('pt-BR');
let escalaVale=false;
function montarEquipe(){ // TEC e EXTRA a partir da base e do cadastro
  TEC=tecnicosDoDia(BASE); EXTRA=[]; escalaVale=false; const C=APOIO.cad; if(!C||!BASE.length) return;
  const porCad=new Map(), reg=new Map();
  for(const t of TEC.values()){const r=t.todas.find(x=>x.cad); t.cad=r?r.cad:null; if(t.cad&&(!porCad.has(t.cad)||t.rs.length)) porCad.set(t.cad,t)}
  for(const r of BASE) if(r.cad&&!r.interna&&(r.ger==='ABC'||r.ger==='Mogi')){let m=reg.get(r.sup);if(!m)reg.set(r.sup,m=new Map());const k=r.ger+'|'+r.reg;m.set(k,(m.get(k)||0)+1)}
  const l=BASE.find(r=>r.dia), d=l&&dataHora(l.dia); escalaVale=!!d&&d.toDateString()===new Date(C.ref).toDateString();
  if(!escalaVale) return;
  for(const c of C.rows){
    if(c.status!=='ATIVO') continue; let t=porCad.get(c); if(t&&t.rs.length) continue;
    if(!t){t={id:c.mat||c.nome,nome:c.nome,rs:[],todas:[],cad:c}; if(TEC.has(t.id)) t.id='SAP '+t.id; TEC.set(t.id,t)}
    t.sit=/CABISTA/.test(c.prod)?'Cabista sem ordem':'Ativo sem ordem';
    const [ger,rg]=(maisVotado(reg.get(c.sup)||new Map())||'ABC|').split('|'), v='(sem ordem)'; // região da equipe do supervisor
    t.ger=ger+(rg?' '+rg:''); EXTRA.push({idt:t.id,tec:t.nome,cad:c,emp:c.emp,gte:c.gte,coord:c.coord,sup:c.sup,ger,reg:rg,es:v,cidade:v,at:v,nat:v,tipo:v,seg:v,rede:v,st:'',interna:false,fila:false,pts:0});
  }
}
// tabela da abertura: um técnico conta uma vez só, na equipe dele
const COL_ABP=[['Técnicos',t=>true],['Já baixaram',t=>t.sit==='ok'],['Sem baixa',t=>t.sit!=='ok',1],['Não iniciou',t=>t.sit==='Não iniciou'],['Iniciou, sem baixa',t=>t.sit==='Iniciou, sem baixa'],['Só não concluída',t=>t.sit==='Só não concluída'],['Todas canceladas',t=>t.sit==='Todas canceladas'],['Ativo sem ordem',t=>t.sit==='Ativo sem ordem']];
const abertosAb=new Set();
const chaveAb=t=>t.gte+'›'+t.coord+'›'+t.sup+'›';
function pivoAb(L){
  $('#abPivoBox').hidden=!APOIO.cad; if(!APOIO.cad) return;
  const fim=(a,b)=>/^\(/.test(a[0])-/^\(/.test(b[0])||a[0].localeCompare(b[0]);
  const cels=(l,ch)=>COL_ABP.map(([,f,ruim],i)=>{const n=l.filter(f).length;return `<td class="${ruim&&n?'ruim':''}" ${n?`data-r="${esc(ch)}" data-j="${i}"`:''}>${n?fmt(n):i<3?'0':''}</td>`}).join('')+`<td>${pct(l.filter(COL_ABP[2][1]).length,l.length)}</td>`;
  const bt=(ch,ab)=>`<button class="pm" data-f="${esc(ch)}" aria-label="Abrir ou fechar">${ab?'−':'+'}</button>`; let h='';
  for(const [g,lg] of [...grupos(L,'gte')].sort(fim)){const ag=!abertosAb.has('x'+g); h+=`<tr class="p1"><td>${bt('x'+g,ag)}${esc(g)}</td>${cels(lg,g+'›')}</tr>`; if(!ag)continue;
    for(const [c,lc] of [...grupos(lg,'coord')].sort(fim)){const k=g+'›'+c+'›', ac=abertosAb.has(k); h+=`<tr class="p2"><td>${c[0]==='('?'':bt(k,ac)}${esc(c)}</td>${cels(lc,k)}</tr>`; if(!ac)continue;
      for(const [s,ls] of [...grupos(lc,'sup')].sort(fim)) h+=`<tr class="p3"><td>${esc(s)}</td>${cels(ls,k+s+'›')}</tr>`}}
  const t=$('#abPivo'); t.innerHTML=`<thead><tr><th>Contagem de técnicos</th><th colspan="${COL_ABP.length+1}"></th></tr><tr><th>Gerente / Coordenador</th>${COL_ABP.map(c=>`<th>${c[0]}</th>`).join('')}<th>% sem baixa</th></tr></thead><tbody>${h}</tbody><tfoot><tr><td>Total Geral</td>${cels(L,'')}</tr></tfoot>`;
  t.querySelectorAll('.pm').forEach(b=>b.onclick=()=>{const f=b.dataset.f;abertosAb.has(f)?abertosAb.delete(f):abertosAb.add(f);pivoAb(L)});
  t.querySelectorAll('td[data-r]').forEach(c=>{const r=c.dataset.r,j=+c.dataset.j,ig=recAb&&recAb.r===r&&recAb.j===j; if(ig)c.classList.add('sel');
    c.onclick=()=>{recAb=ig?null:{r,j,nome:[...r.split('›').filter(Boolean),COL_ABP[j][0]].join(' ▸ ')};render();if(recAb)$('#abLista').scrollIntoView({behavior:'smooth',block:'start'})}});
}
function telaAbertura(){
  const p=P.abertura, R=filtrados(), ids=new Set(R.map(r=>r.idt)), T=[...ids].map(i=>TEC.get(i)).filter(t=>semOrdem||esperado(t)), com=T.filter(esperado), Z=T.filter(t=>t.sit!=='ok').map(linhaAb), zc=com.filter(t=>t.sit!=='ok'), n=s=>Z.filter(t=>t.sit===s).length;
  kpis('#abKpis',[
    ['Sem baixa produtiva',fmt(zc.length),pct(zc.length,com.length)+' dos técnicos do dia',true],
    ['Técnicos do dia',fmt(com.length),`${fmt(com.length-zc.length)} já concluíram alguma`],
    ['Não iniciou',fmt(n('Não iniciou')),'nenhuma começada (inclui em rota)',true],
    ['Iniciou, sem baixa',fmt(n('Iniciou, sem baixa')),'iniciada ou suspensa'],
    ['Só não concluída',fmt(n('Só não concluída')),'foi ao cliente, sem produtiva'],
    ['Sem ordem válida',fmt(n('Todas canceladas')+n('Ativo sem ordem')),`${fmt(n('Todas canceladas'))} só canceladas, ${fmt(n('Ativo sem ordem'))} ativos sem ordem`]]);
  $('#abNota').textContent=!APOIO.cad?'Sem o cadastro da equipe, a tela não sabe quem está de folga.':escalaVale?`Escala de ${diaEscala()}: folgas, faltas, férias e afastados não entram na conta. Quem não está no cadastro entra se tiver ordem.`:`A escala carregada é de ${diaEscala()} e a base é de outro dia. O status (folga, falta) não foi usado: carregue a escala do dia em Bases.`; $('#abNota').classList.toggle('alerta',!!APOIO.cad&&!escalaVale);
  const h=new Map(); com.filter(t=>t.sit==='ok').forEach(t=>{const f=t.rs.filter(conc).map(r=>r.fim).filter(Boolean).sort()[0]; if(!f)return; const k=String(Math.min(18,Math.max(8,+f.slice(0,2)))); h.set(k,(h.get(k)||0)+1)});
  const todos=com.map(linhaAb); pivoAb(todos);
  let ac=0; const d=[...h].sort((a,b)=>a[0]-b[0]).map(([k,q])=>{ac+=q;return [k,rotHora(k),q,fmt(q),`${fmt(q)} técnicos fizeram a 1ª baixa. Até aqui: ${pct(ac,com.length)}`]});
  if(com.length) d.push(['x','Sem baixa',zc.length,fmt(zc.length),`${fmt(zc.length)} técnicos (${pct(zc.length,com.length)})`,true]);
  colunas('#abHora',d,null);
  const okB=t=>!p.bktT.size||p.bktT.has(t.bkt), okS=t=>!p.sit.size||p.sit.has(t.sit);
  barras('#abSit',contar(Z.filter(okB),'sit').map(([k,q])=>[k,q,fmt(q),`${fmt(q)} técnicos`]),p.sit);
  barras('#abBkt',contar(Z.filter(t=>t.bkt&&okS(t)),'bkt').slice(0,12).map(([k,q])=>[k,q,fmt(q),`${fmt(q)} técnicos`]),p.bktT);
  const sb=rs=>nTec(rs.filter(r=>TEC.get(r.idt).sit!=='ok'));
  matriz('#abMat',R.filter(r=>!r.interna&&esperado(TEC.get(r.idt))),[['Sem baixa',rs=>{const v=sb(rs);return [v,fmt(v)]}],['Técnicos do dia',rs=>[0,fmt(nTec(rs))]],['% sem baixa',rs=>[0,pct(sb(rs),nTec(rs))]]],true);
  const q=$('#abBusca').value.trim().toLowerCase();
  $('#abTit').textContent=recAb?recAb.nome:'Técnicos sem baixa produtiva';
  abLista=ordenar((recAb?todos.filter(t=>COL_ABP[recAb.j][1](t)&&chaveAb(t).startsWith(recAb.r)):Z).filter(t=>okB(t)&&okS(t)&&(!q||(t.nome+' '+t.id).toLowerCase().includes(q))),ordem.ab);
  $('#abSub').textContent=`${fmt(abLista.length)} técnicos${nMais(abLista.length)} · clique para ver as ordens`;
  tabela('#abTab',COLS_AB,abLista,ordem.ab,subOs,telaAbertura);
}

/* ================= Tela 5: PU Consolidada ================= */
const FAIXAS_PU=[['0',0,1e-9],['até 1',1e-9,1.0001],['1 a 2',1.0001,2.0001],['2 a 3',2.0001,3.0001],['3 a 4',3.0001,4.0001],['4 a 5',4.0001,5.0001],['5 a 6',5.0001,6.0001],['> 6',6.0001,1e9]];
const SEMANA=['dom','seg','ter','qua','qui','sex','sáb'];
const dData=d=>new Date(+d.slice(0,4),d.slice(5,7)-1,+d.slice(8)), diaCurto=d=>d.slice(8)+'/'+d.slice(5,7), diaLongo=d=>`${diaCurto(d)}/${d.slice(0,4)} (${SEMANA[dData(d).getDay()]})`;
function noPeriodo(d){
  if(!periodo) return true; if(periodo.length===7) return d.startsWith(periodo);
  const u=DIAS.length?DIAS[DIAS.length-1].dia:d; return (dData(u)-dData(d))/864e5 < +periodo-0.5;
}
function opcoesPeriodo(){
  const s=$('#selPer'); if(!s) return; const M=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const ms=[...new Set(DIAS.map(d=>d.dia.slice(0,7)))].reverse(); if(periodo.length===7&&!ms.includes(periodo)) periodo='';
  s.innerHTML='<option value="">Todos os dias</option><option value="7">Últimos 7 dias</option><option value="15">Últimos 15 dias</option><option value="30">Últimos 30 dias</option>'+ms.map(m=>`<option value="${m}">${M[m.slice(5)-1]} de ${m.slice(0,4)}</option>`).join(''); s.value=periodo;
}
const soma=(rs,k)=>rs.reduce((s,r)=>s+r[k],0), tecDias=rs=>new Set(rs.map(r=>r.idt+'|'+r.dia)).size;
const parcial=d=>{const r=new Date(d.ref), x=dData(d.dia); return r.toDateString()===x.toDateString()&&r.getHours()<20};
let coLista=[];
const COLS_CO=[['nome','Técnico'],['id','ID'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['cidade','Cidade'],['dias','Dias trabalhados',1,fmt],['pts','Pontos',1,v=>fx(v),null,r=>fx(r.pts)],['c','Concluídas',1,fmt],['n','Não concluídas',1,v=>v?fmt(v):''],['pu','PU média',1,v=>`<b>${fx(v,2)}</b>`],['mel','Melhor dia',1,v=>fx(v),null,r=>fx(r.mel)],['pior','Pior dia',1,v=>fx(v),null,r=>fx(r.pior)],['ef','% concluído',1,v=>fx(v*100,0)+'%',null,r=>fx(r.ef*100,0)+'%'],['tme','TME',1,hhmm,null,r=>hhmm(r.tme)]];
function consolidar(R){
  return [...grupos(R,'idt')].map(([id,rs])=>{
    const ds=[...grupos(rs,'dia')].sort((a,b)=>a[0].localeCompare(b[0])).map(([dia,x])=>({dia,pts:soma(x,'pts'),c:soma(x,'c'),n:soma(x,'n'),min:soma(x,'min'),cid:contar(x,'cidade').map(q=>q[0]).join(', ')}));
    const c=soma(ds,'c'), n=soma(ds,'n'), g=contar(rs,'ger')[0][0], rg=rs.find(r=>r.ger===g).reg;
    const pts=soma(ds,'pts'); return {id,ds,pts,...eq1(rs),nome:rs[rs.length-1].tec,ger:g+(rg?' '+rg:''),es:contar(rs,'es')[0][0],cidade:contar(rs,'cidade')[0][0],dias:ds.length,c,n,pu:pts/ds.length,mel:Math.max(...ds.map(d=>d.pts)),pior:Math.min(...ds.map(d=>d.pts)),ef:c/(c+n),tme:c?soma(ds,'min')/c:NaN};
  });
}
const faixaPu=t=>String(FAIXAS_PU.findIndex(f=>t.pu>=f[1]&&t.pu<f[2]));
const subDias=t=>`<table class="tab sub" style="width:auto"><thead><tr><th>Dia</th><th class="num">PU</th><th class="num">Concluídas</th><th class="num">Não concluídas</th><th class="num">Diferença para a média</th><th class="num">TME</th><th>Cidades</th></tr></thead><tbody>${t.ds.map(d=>`<tr><td>${diaLongo(d.dia)}</td><td class="num"><b>${fx(d.pts)}</b></td><td class="num">${d.c}</td><td class="num">${d.n||''}</td><td class="num ${d.pts<t.pu-.005?'alerta':''}">${d.pts-t.pu>.005?'+':''}${fx(d.pts-t.pu,2)}</td><td class="num">${d.c?hhmm(d.min/d.c):'–'}</td><td>${esc(d.cid)}</td></tr>`).join('')}</tbody></table>`;
function telaConsolidada(){
  $('#coVazio').hidden=!!DIAS.length; $('#coCorpo').hidden=!DIAS.length; $('#slicers').hidden=!DIAS.length; $('#coAcoes').hidden=!GESTOR; $('#coAtual').hidden=!BASE.length;
  if(!DIAS.length) return;
  const p=P['pu-consolidada'], B=filtrados(), R=p.dia.size?B.filter(r=>p.dia.has(r.dia)):B, T=consolidar(R), td=tecDias(R), c=soma(R,'c'), n=soma(R,'n'), nd=new Set(R.map(r=>r.dia)).size;
  kpis('#coKpis',[
    ['PU média',fx(td?soma(R,'pts')/td:NaN,2),APOIO.pontos?'pontos por técnico, por dia trabalhado':'ordens por técnico e dia (falta a tabela de PU)'],
    ['Ordens concluídas',fmt(c),`de ${fmt(c+n)} visitas`],
    ['Técnicos',fmt(T.length),'com pelo menos um dia trabalhado'],
    ['Dias no período',fmt(nd),`${fmt(DIAS.length)} adicionados no total`],
    ['Dias por técnico',fx(T.length?td/T.length:NaN,1),'média de dias trabalhados'],
    ['Não concluídas',fmt(n),pct(n,c+n)+' das visitas',true]]);
  notaSem('#coSem',HIST.filter(r=>noPeriodo(r.dia))); rankings('#coRank',rs=>soma(rs,'pts')/tecDias(rs),'#coBusca',r=>!p.dia.size||p.dia.has(r.dia));
  const pd=[...grupos(B,'dia')].sort((a,b)=>a[0].localeCompare(b[0])).slice(-31);
  colunas('#coDia',pd.map(([d,rs])=>{const v=soma(rs,'pts')/tecDias(rs);return [d,diaCurto(d),v,fx(v,2),`${diaLongo(d)}: ${fmt(soma(rs,'c'))} concluídas por ${fmt(nTec(rs))} técnicos`]}),p.dia);
  const f=FAIXAS_PU.map(()=>0); T.forEach(t=>f[faixaPu(t)]++);
  colunas('#coFaixa',f.map((q,i)=>[String(i),FAIXAS_PU[i][0],q,fmt(q),`${fmt(q)} técnicos (${pct(q,T.length)})`,i===0]),p.fpu);
  matriz('#coMat',R,[['PU média',rs=>{const v=soma(rs,'pts')/tecDias(rs);return [v,fx(v,2)]}],['Concluídas',rs=>[0,fmt(soma(rs,'c'))]],['Técnicos',rs=>[0,fmt(nTec(rs))]],['% não concluído',rs=>[0,pct(soma(rs,'n'),soma(rs,'w'))]]]);
  $('#coDias').innerHTML=`<thead><tr><th>Dia</th><th>Hora da base</th><th class="num">Técnicos</th><th class="num">Concluídas</th><th class="num">PU</th><th></th></tr></thead><tbody>${DIAS.slice().reverse().map(d=>`<tr><td>${diaLongo(d.dia)}</td><td>${new Date(d.ref).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}${parcial(d)?' <span class="tag cab" title="Base tirada antes das 20h do próprio dia: a produção pode estar incompleta">parcial</span>':''}</td>${(x=>`<td class="num">${fmt(nTec(x))}</td><td class="num">${fmt(soma(x,'c'))}</td><td class="num">${fx(soma(x,'pts')/nTec(x),2)}${x.some(r=>!r.tipo)?' <span class="tag cab" title="Dia gravado antes da pontuação: adicione a planilha dele de novo">refazer</span>':''}</td>`)(HIST.filter(r=>r.dia===d.dia))}<td>${GESTOR?`<button class="lnk" data-del="${d.dia}">Remover</button>`:''}</td></tr>`).join('')}</tbody>`;
  $('#coDias').querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{const d=b.dataset.del; if(!confirm(`Remover ${diaLongo(d)} do histórico? Para voltar, será preciso adicionar a planilha desse dia de novo.`)) return; try{await Acesso.excluirDia(d);aviso('Dia removido')}catch(e){aviso(erroPt(e))}});
  const q=$('#coBusca').value.trim().toLowerCase(), mn=Math.max(1,+$('#coMin').value||1);
  coLista=ordenar(T.filter(t=>t.dias>=mn&&(!p.fpu.size||p.fpu.has(faixaPu(t)))&&(!q||(t.nome+' '+t.id).toLowerCase().includes(q))),ordem.co);
  $('#coSub').textContent=`${fmt(coLista.length)} técnicos${nMais(coLista.length)} · clique para ver o dia a dia`;
  tabela('#coTab',COLS_CO,coLista,ordem.co,subDias,telaConsolidada);
}
const lidos=new Map(); let vendoDias=false;
function abrirDias(){
  if(vendoDias) return; vendoDias=true; $('#coVzTxt').textContent='Abrindo o histórico…';
  Acesso.observarDias(async ds=>{
    try{
      const novo=[]; for(const d of ds){const k=d.dia+'|'+d.ref+'|'+d.bytes.length; if(!lidos.has(k)) lidos.set(k,derivarDia(await descompactar(d.bytes,CAMPOS_DIA),d.dia)); novo.push([d,lidos.get(k)])}
      novo.sort((a,b)=>a[0].dia.localeCompare(b[0].dia)); DIAS=novo.map(x=>x[0]); HIST=vincular(novo.flatMap(x=>x[1]));
      P['pu-consolidada'].dia.forEach(d=>{if(!DIAS.some(x=>x.dia===d))P['pu-consolidada'].dia.delete(d)});
      $('#coVzTxt').textContent=GESTOR?'Adicione a planilha de atividades de cada dia. Pode escolher várias de uma vez.':'O gestor ainda não adicionou nenhum dia.'; opcoesPeriodo(); if(PAG==='pu-consolidada') render(); if(GESTOR) telaSem();
    }catch(e){aviso(erroPt(e))}
  },e=>{$('#coVzTxt').textContent=erroPt(e)});
}
async function guardarDias(rows,ref,arquivo){ // rows já derivadas; devolve os dias gravados
  const feitos=[];
  for(const [dia,l] of resumoPorDia(rows)){
    const bytes=await compactar(l,CAMPOS_DIA);
    await Acesso.gravarDia({dia,ref,arquivo,tecnicos:nTec(l),concluidas:soma(l,'c')},bytes); feitos.push(dia);
  }
  if(!feitos.length) throw new Error('nenhuma ordem de cliente concluída ou não concluída');
  return feitos;
}
async function adicionarDias(files){
  if(!GESTOR||enviando||!files.length) return; enviando=true; const ok=[], erro=[];
  document.querySelectorAll('#coAcoes button').forEach(b=>b.disabled=true);
  for(let i=0;i<files.length;i++){
    const f=files[i], q=files.length>1?`Arquivo ${i+1} de ${files.length}: `:'';
    try{ if(!/\.xlsx$/i.test(f.name)) throw new Error('não é .xlsx');
      const {rows,ref}=await lerXlsx(f,n=>aviso(`${q}lendo ${fmt(n)} linhas`,true)); aviso(q+'gravando…',true); ok.push(...await guardarDias(derivar(rows,ref),ref,f.name));
    }catch(e){erro.push(f.name+': '+erroPt(e))}
  }
  document.querySelectorAll('#coAcoes button').forEach(b=>b.disabled=false); enviando=false;
  const n=new Set(ok).size; aviso((n?`${n} ${n>1?'dias adicionados':'dia adicionado'} (${[...new Set(ok)].sort().map(diaCurto).join(', ')}). `:'')+(erro.length?'Não entrou: '+erro.join('; '):''),!!erro.length);
  if(erro.length) setTimeout(()=>$('#aviso').style.display='none',12000);
}

/* ================= Acessos (gestor) ================= */
let USUARIOS=[];
function telaAcessos(){
  const peso={pendente:0,liberado:1,recusado:2}, l=USUARIOS.slice().sort((a,b)=>peso[a.status]-peso[b.status]||(b.criadoEm?.seconds||9e9)-(a.criadoEm?.seconds||9e9));
  const n=l.filter(u=>u.status==='pendente').length; $('#acN').hidden=!n; $('#acN').textContent=n;
  $('#acSub').textContent=`${n} aguardando · ${l.filter(u=>u.status==='liberado').length} liberados`;
  const tag={pendente:'<span class="tag pend">Aguardando</span>',liberado:'<span class="tag lib">Liberado</span>',recusado:'<span class="tag">Bloqueado</span>'};
  $('#acTab').innerHTML=`<thead><tr><th>Nome</th><th>E-mail</th><th>E-mail confirmado</th><th>Cadastro</th><th>Situação</th><th></th></tr></thead><tbody>${l.map(u=>`<tr><td>${esc(u.nome)}</td><td>${esc(u.email)}</td><td>${u.emailConfirmado?'Sim':'<span class="alerta">Ainda não</span>'}</td><td>${u.criadoEm?u.criadoEm.toDate().toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'agora'}</td><td>${tag[u.status]||''}</td><td data-u="${esc(u.uid)}">${u.status!=='liberado'?'<button class="bt-ok" data-s="liberado">Liberar</button>':''}${u.status!=='recusado'?`<button class="bt-no" data-s="recusado">${u.status==='pendente'?'Recusar':'Bloquear'}</button>`:''}</td></tr>`).join('')||'<tr><td colspan="6" class="nota">Ninguém se cadastrou ainda. Envie o link do site para a equipe.</td></tr>'}</tbody>`;
  $('#acTab').querySelectorAll('[data-s]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await Acesso.decidir(b.parentNode.dataset.u,b.dataset.s);aviso(b.dataset.s==='liberado'?'Acesso liberado':'Acesso bloqueado')}catch(e){aviso(erroPt(e));b.disabled=false}});
}

/* ================= Montagem ================= */
const TELAS={pu:telaPU,tme:telaTME,'nao-iniciadas':telaNI,abertura:telaAbertura,'pu-consolidada':telaConsolidada};
const semBase=()=>PAG==='pu-consolidada'||PAG==='cliente-v'; // tela que não depende da base do dia
function render(manterPop){
  if((!BASE.length&&!semBase())||!TELAS[PAG]) return; $('#slicers').hidden=false; atualizarSlicers(); TELAS[PAG]();
  if(!manterPop) document.querySelectorAll('.pop.aberto').forEach(p=>p.classList.remove('aberto'));
}
let GESTOR=false;
function abrirPag(p){
  if(!(p in TELAS)&&!(p==='acessos'&&GESTOR&&MODO==='nuvem')&&!((p==='bases'||p==='sem-cadastro')&&GESTOR)) p='pu'; PAG=p; if(ST_TELA[p]) F.st=ST_TELA[p]; F.seg=p==='b2b'?SEG_B:SEG_G; for(const k in F_V) F[k]=(p==='cliente-v'?F_V:F_GERAL)[k];
  document.querySelectorAll('#abas button,.pagina').forEach(x=>x.classList.toggle('ativa',x.dataset.pag===p));
  if(p==='pu-consolidada') abrirDias();
  const tem=BASE.length||semBase(); const adm=['acessos','bases','sem-cadastro'].includes(p); $('#painel').hidden=adm||!tem; $('#telaVazia').hidden=adm||!!tem; if(p==='bases') telaBases(); if(p==='sem-cadastro'){abrirDias(); telaSem()} render();
}
$('#abas').querySelectorAll('button').forEach(b=>b.onclick=()=>{history.replaceState(null,'','#'+b.dataset.pag);abrirPag(b.dataset.pag)});
addEventListener('hashchange',()=>abrirPag(location.hash.slice(1)));

function vazio(t,x,drop){$('#vzTit').textContent=t;$('#vzTxt').textContent=x||'';$('#drop').hidden=!drop}
function mostrar(rows,meta){
  BASE=derivar(rows,meta.ref); montarEquipe(); META=meta; const d=new Date(meta.ref),p=n=>String(n).padStart(2,'0');
  $('#infoCarga').textContent=`base de ${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())} · ${fmt(BASE.length)} atividades`;
  montarSlicers(); abrirPag(PAG); if(GESTOR) telaSem(); renovaResumo();
  if(GESTOR&&(meta.v||1)<2) aviso('Carregue a base do dia mais uma vez: a versão nova guarda a matrícula do técnico, que liga ao supervisor');
}
let enviando=false;
/* ---------- base da equipe (gestor) x minha base (cada pessoa, só para si) ----------
   Abre a mais recente das duas; a pessoa pode alternar pela faixa no topo. */
let COMP=null, MINHA=null, escolha='';
const verMinha=()=>!!MINHA&&(escolha?escolha==='minha':!COMP||MINHA.meta.ref>=COMP.ref);
const quando=r=>new Date(r).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
function faixaMinha(){
  const m=verMinha(); $('#minha').hidden=!MINHA; if(!MINHA) return;
  $('#minhaTxt').textContent=m?`Você está vendo a sua base, de ${quando(MINHA.meta.ref)}. Só você vê.${COMP?` A da equipe é de ${quando(COMP.ref)}.`:''}`:`Você está vendo a base da equipe, de ${quando(COMP.ref)}. A sua é de ${quando(MINHA.meta.ref)}.`;
  $('#minhaBt').hidden=!COMP; $('#minhaBt').textContent=m?'Ver a da equipe':'Ver a minha';
}
/* "Carregar base" aceita qualquer uma das três planilhas, juntas ou separadas: o site reconhece pelas colunas */
async function tipoPlanilha(f){
  for(const [t,d,o] of [['cad',...DEF_APOIO.cad],['pontos',...DEF_APOIO.pontos],['base',COLS,COL_OBRIG]]){
    try{ await lerXlsx(f,()=>{if(t==='base')throw new Error('#ok')},d,o); return t }
    catch(e){ if(e.message==='#ok') return t; if(/sem linhas/.test(e.message)) return t; if(!/Faltam as colunas/.test(e.message)) throw e }
  }
  let bk=false; try{await lerXlsxLinhas(f,c=>{bk=c.map(chaveCab).includes('SEGMENTACAO');throw new Error('#ok')})}catch(e){if(e.message!=='#ok')throw e} if(bk) return 'v';
  throw new Error('Não reconheci esta planilha. Use a de atividades, a ABERTURA DE HORÁRIO, a tabela de PU ou o backlog do Cliente V');
}
async function carregarTudo(files){
  if(!LIBERADO||enviando||!files.length) return; const l=[], erros=[];
  aviso('Reconhecendo as planilhas…',true);
  for(const f of files){ try{ if(/\.(csv|txt)$/i.test(f.name)){ l.push(['v',f]); continue } if(!/\.xls[xm]$/i.test(f.name)) throw new Error('não é .xlsx, .xlsm nem .csv'); const t=await tipoPlanilha(f); if(t!=='base'&&t!=='v'&&!GESTOR) throw new Error('esta planilha só o gestor troca; aqui você atualiza a de atividades'); l.push([t,f]) }catch(e){erros.push(f.name+': '+erroPt(e))} }
  const ord=['pontos','cad','base','v'], nome={v:'backlog Cliente V',pontos:'tabela de PU',cad:'cadastro da equipe',base:GESTOR?'base do dia':'base do dia, só para você'}, ok=[]; l.sort((a,b)=>ord.indexOf(a[0])-ord.indexOf(b[0]));
  for(const [t,f] of l){ const e=t==='base'?await carregarArquivo(f):t==='v'?await carregarV(f):await carregarApoio(t,f); e?erros.push(f.name+': '+e):ok.push(nome[t]) }
  aviso((ok.length?'Carregado: '+ok.join(', ')+'. ':'')+(erros.length?'Não entrou: '+erros.join('; '):''),true); setTimeout(()=>$('#aviso').style.display='none',erros.length?12000:5000);
  avisoFalta();
}
const chegou={pontos:false,cad:false};
function avisoFalta(){ // lembra o gestor do que falta carregar
  const f=[!APOIO.cad&&chegou.cad&&'o cadastro da equipe (planilha ABERTURA DE HORÁRIO), que traz gerente, coordenador e supervisor',!APOIO.pontos&&chegou.pontos&&'a tabela de PU, que traz a pontuação de cada atividade'].filter(Boolean);
  $('#falta').hidden=!GESTOR||!f.length; $('#faltaTxt').textContent='Falta carregar '+f.join(' e ')+'.';
}
// números da capa: sempre ABC e Mogi, com as mesmas contas das telas
function fazerResumo(ref=META.ref){
  const nos=r=>r.ger==='ABC'||r.ger==='Mogi', os=BASE.filter(r=>!r.interna&&nos(r)), ok=r=>!r.nc&&(!APOIO.cad||r.cad), c=os.filter(r=>conc(r)&&ok(r)), tec=nTec(os.filter(r=>ok(r)&&(conc(r)||nconc(r)))), ni=os.filter(r=>NAO_INI.test(r.st));
  const T=[...new Set(BASE.concat(EXTRA).filter(r=>!r.fila&&!r.nc&&!r.interna&&nos(r)).map(r=>r.idt))].map(i=>TEC.get(i)).filter(esperado);
  return {escopo:'ABC e Mogi',total:os.length,concluidas:c.length,pontos:APOIO.pontos?Math.round(soma(c,'pts')*10)/10:null,tecnicos:tec,pu:tec?soma(c,'pts')/tec:null,v:6,hr:(h=>({n:h.length,ate:h.filter(t=>t.i<=510).length,med:(m=>isFinite(m)?m:null)(medH(h,'h'))}))(T.map(t=>jornada(t.id,ref,false))),b2b:(b=>({n:b.length,v:b.filter(r=>!/^cancelad/i.test(r.st)).length,c:b.filter(conc).length}))(os.filter(r=>ehB2B(r)&&!r.nc)),...(it=>({tme:it.length?media(it):null,comTempo:it.length,fora:it.filter(x=>x>LIMITE_TME).length}))(os.filter(r=>!r.nc).map(r=>r.tx).filter(isFinite)),ni:ni.length,venc:ni.filter(r=>r.vencida).length,comOrdem:T.length,semBaixa:T.filter(t=>t.sit!=='ok').length};
}
/* ---------- bases de apoio (gestor) ---------- */
const DEF_APOIO={pontos:[COLS_PONTOS,['ativ','pu'],'Tabela de PU'],cad:[COLS_CADASTRO,['nome','sup','coord','gte'],'Cadastro da equipe']};
// cada empresa tem a sua planilha: carregar a de uma troca só as pessoas dela. A data da escala é a da planilha que traz STATUS
function juntarEmpresas(rows,x){
  if(!chegou.cad) throw new Error('O cadastro atual ainda está abrindo. Espere alguns segundos e carregue de novo');
  for(const r of rows) r.emp=String(r.emp||'').trim().toUpperCase()||EMPRESA_CADASTRO;
  const C=APOIO.cad, novas=new Set(rows.map(r=>r.emp)), ficam=C?C.rows.filter(r=>!novas.has(r.emp)):[], partes={}, st=rows.some(r=>r.status);
  for(const e of new Set(ficam.map(r=>r.emp))) partes[e]=(C.partes||{})[e]||{arquivo:C.arquivo,ref:C.ref,st:true};
  for(const e of novas) partes[e]={arquivo:x.arquivo,ref:x.ref,st};
  rows.unshift(...ficam); return metaCad(rows,partes);
}
function metaCad(rows,partes){ const p=Object.values(partes), m=(p.some(a=>a.st)?p.filter(a=>a.st):p).sort((a,b)=>b.ref-a.ref)[0]; return {ref:m.ref,arquivo:m.arquivo,linhas:rows.length,partes} }
async function removerEmpresa(e){
  const C=APOIO.cad, rows=C.rows.filter(r=>r.emp!==e); if(enviando||!rows.length||!confirm(`Tirar as ${C.rows.length-rows.length} pessoas da empresa ${e} do cadastro, para todos?`)) return;
  const partes={}; for(const k of new Set(rows.map(r=>r.emp))) partes[k]=(C.partes||{})[k]||{arquivo:C.arquivo,ref:C.ref,st:true};
  enviando=true; try{ const x=metaCad(rows,partes), bytes=await compactar(rows,Object.keys(COLS_CADASTRO)); await Acesso.gravarApoio('cad',x,bytes); usarApoio('cad',{...x,rows}); reaplicar(true); aviso('Empresa removida do cadastro') }catch(er){aviso(erroPt(er))} enviando=false;
}
async function carregarApoio(tipo,file){
  if(!GESTOR||enviando||!file) return; enviando=true; const [defs,ob,nome]=DEF_APOIO[tipo];
  try{
    aviso('Lendo '+nome.toLowerCase()+'…',true); const {rows,ref}=await lerXlsx(file,null,defs,ob);
    let x={ref,arquivo:file.name,linhas:rows.length}; if(tipo==='cad') x=juntarEmpresas(rows,x); const bytes=await compactar(rows,Object.keys(defs));
    await Acesso.gravarApoio(tipo,x,bytes); if(MODO==='local') chegouApoio(tipo,{...x,bytes},true);
    else {usarApoio(tipo,{...x,rows}); reaplicar(true)}
    aviso(nome+' carregada com sucesso');
  }catch(e){aviso(erroPt(e),true);setTimeout(()=>$('#aviso').style.display='none',9000);enviando=false;return erroPt(e)}
  enviando=false; avisoFalta();
}
async function chegouApoio(tipo,d,resumo){ chegou[tipo]=true; usarApoio(tipo,d?{...d,bytes:null,rows:await descompactar(d.bytes,Object.keys(DEF_APOIO[tipo][0]))}:null); reaplicar(resumo); avisoFalta(); renovaResumo() }
function reaplicar(resumo){
  if(BASE.length){vincular(BASE); montarEquipe(); if(resumo&&GESTOR){const r=fazerResumo(); META.resumo=r; Acesso.gravarResumo(r).catch(()=>{})}}
  if(HIST.length) vincular(HIST); render(); if(GESTOR){telaBases(); telaSem()}
  else if(BASE.length&&verMinha()){const r=fazerResumo(); if(JSON.stringify(r)!==JSON.stringify(MINHA.meta.resumo)){MINHA.meta.resumo=r; Acesso.gravarMinha(MINHA.meta,MINHA.bytes).catch(()=>{})}} // capa em dia
}
/* ---------- Sem cadastro: o gestor completa à mão o que não veio nas planilhas ---------- */
let semMarcados=new Set(), manualJson='';
let chegouMan=false;
// capa gravada por uma versão antiga do site: o gestor refaz ao abrir, com tudo já carregado
function renovaResumo(){ if(!GESTOR||!BASE.length||!META||!chegou.pontos||!chegou.cad||!chegouMan||(META.resumo||{}).v===6) return; META.resumo=fazerResumo(); Acesso.gravarResumo(META.resumo).catch(()=>{}) }
function chegouManual(j){ if((j||'')===manualJson) return; manualJson=j||''; const m=j?JSON.parse(j):{}; APOIO.manual={pontos:m.pontos||{},tec:m.tec||{}}; reaplicar(false) }
let filaManual=Promise.resolve();
function salvarManual(){
  manualJson=JSON.stringify(APOIO.manual); const j=manualJson;
  if(BASE.length){vincular(BASE); montarEquipe()} if(HIST.length) vincular(HIST); render(); contarSem();
  filaManual=filaManual.then(async()=>{ if(j!==manualJson) return; // só grava o último de uma sequência rápida
    try{await Acesso.gravarManual(j); if(BASE.length){META.resumo=fazerResumo(); await Acesso.gravarResumo(META.resumo)} aviso('Salvo. Indicadores atualizados')}catch(e){aviso('Não foi salvo: '+erroPt(e))}});
}
const nossosT=r=>!r.interna&&!r.fila&&(r.ger==='ABC'||r.ger==='Mogi');
function listaSemAtiv(){ // ordens de cliente cujo tipo não está na tabela de PU
  if(!APOIO.pontos) return []; const m=new Map(), pega=(t,q,c)=>{if(!t||naTabela(t))return;const k=ativN(t);let x=m.get(k);if(!x)m.set(k,x={k,nome:t,q:0,c:0});x.q+=q;x.c+=c};
  for(const r of BASE) if(!r.interna) pega(r.tipo,1,conc(r)?1:0);
  const hoje=META&&new Date(META.ref).toDateString(); for(const r of HIST) if(dData(r.dia).toDateString()!==hoje) pega(r.tipo,r.c+r.n,r.c);
  for(const k in APOIO.manual.pontos) if(!m.has(k)&&!naTabela(APOIO.manual.pontos[k].nome)) m.set(k,{k,nome:APOIO.manual.pontos[k].nome,q:0,c:0});
  return [...m.values()].sort((a,b)=>b.c-a.c||b.q-a.q);
}
function listaSemTec(){ // técnicos com ordem em ABC e Mogi que não estão no cadastro
  if(!APOIO.cad) return []; const m=new Map(), H=APOIO.manual.tec;
  for(const r of BASE.concat(HIST)){ if(!(nossosT(r)||(H[r.idt]&&!r.interna&&!r.fila))||(r.cad&&!r.cad.manual)) continue;
    let x=m.get(r.idt); if(!x) m.set(r.idt,x={id:r.idt,nome:r.tec,login:'',cid:new Map(),gt:new Map(),q:0,c:0}); const w=r.w??1;
    x.q+=w; x.c+=r.w!==undefined?r.c:conc(r)?1:0; if(r.login)x.login=r.login; x.cid.set(r.cidade,(x.cid.get(r.cidade)||0)+w); if(!r.cad&&r.gte[0]!=='(')x.gt.set(r.gte,(x.gt.get(r.gte)||0)+w) }
  return [...m.values()].map(x=>({...x,cidade:maisVotado(x.cid),sug:maisVotado(x.gt)})).sort((a,b)=>b.q-a.q);
}
const pendTec=t=>{const h=APOIO.manual.tec[t.id];return !h||(!h.fora&&!h.emp)}, // sem empresa ainda é pendente
   pendAt=a=>!APOIO.manual.pontos[a.k];
function contarSem(){
  const A=listaSemAtiv(), T=listaSemTec(), pa=A.filter(pendAt).length, pt=T.filter(pendTec).length, n=pa+pt;
  $('#smN').hidden=!n; $('#smN').textContent=n;
  $('#smAtSub').textContent=APOIO.pontos?`${fmt(pa)} pendentes de ${fmt(A.length)}`:''; $('#smTcSub').textContent=APOIO.cad?`${fmt(pt)} pendentes de ${fmt(T.length)}`:'';
  return [A,T];
}
const limpo=v=>v.trim().replace(/\s+/g,' ').toUpperCase();
const CAMPOS_SM=[['emp','Empresa'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente']];
// grava só o que foi escrito; tudo em branco volta a ser pendente
function definirTec(t,v){
  const H=APOIO.manual.tec;
  if(v.fora) H[t.id]={nome:t.nome,login:t.login,fora:true};
  else if(!v.emp&&!v.sup&&!v.coord&&!v.gte) delete H[t.id];
  else H[t.id]={nome:t.nome,login:t.login,emp:v.emp||'',sup:v.sup||'',coord:v.coord||'',gte:v.gte||''};
}
function telaSem(){
  const [A,T]=contarSem();
  $('#smAtTab').innerHTML=`<thead><tr><th>Atividade</th><th class="num">Ordens</th><th class="num">Concluídas</th><th class="num">PU</th></tr></thead><tbody>${!APOIO.pontos?'<tr><td colspan="4" class="nota">Carregue antes a tabela de PU, na aba Bases</td></tr>':A.map((a,i)=>`<tr><td>${esc(a.nome)}</td><td class="num">${fmt(a.q)}</td><td class="num ${a.c&&pendAt(a)?'alerta':''}">${fmt(a.c)}</td><td class="num"><input class="cp" inputmode="decimal" data-i="${i}" aria-label="PU de ${esc(a.nome)}" placeholder="0,0" value="${pendAt(a)?'':String(APOIO.manual.pontos[a.k].pu).replace('.',',')}"></td></tr>`).join('')||'<tr><td colspan="4" class="nota">Todas as atividades têm pontuação</td></tr>'}</tbody>`;
  $('#smAtTab').querySelectorAll('input').forEach(x=>x.onchange=()=>{const a=A[x.dataset.i], s=x.value.trim().replace(',','.'), n=Number(s);
    if(s===''){delete APOIO.manual.pontos[a.k];return salvarManual()}
    if(!isFinite(n)||n<0||n>20){aviso('Digite um número entre 0 e 20, por exemplo 1,1');x.classList.add('erro');return}
    x.classList.remove('erro'); x.value=String(n).replace('.',','); APOIO.manual.pontos[a.k]={nome:a.nome,pu:n}; salvarManual()});
  const q=$('#smBusca').value.trim().toLowerCase(), so=$('#smPend').checked, L=T.filter(t=>(!so||pendTec(t))&&(!q||(t.nome+' '+t.id+' '+t.login+' '+t.cidade).toLowerCase().includes(q)));
  $('#smTcTab').innerHTML=`<thead><tr><th><input type="checkbox" id="smTodos" aria-label="Marcar todos"></th><th>Técnico</th><th>Cidade</th><th class="num">Ordens</th><th class="num">Concl.</th><th>Empresa</th><th>Supervisor</th><th>Coordenador</th><th>Gerente</th><th>Não contar</th></tr></thead><tbody>${!APOIO.cad?'<tr><td colspan="10" class="nota">Carregue antes o cadastro da equipe, na aba Bases</td></tr>':L.map(t=>{const h=APOIO.manual.tec[t.id]||{};return `<tr data-id="${esc(t.id)}"><td><input type="checkbox" class="mk" ${semMarcados.has(t.id)?'checked':''} aria-label="Marcar ${esc(t.nome)}"></td><td>${esc(t.nome)}<br><span class="nota">ID ${esc(t.id)}${t.login?' · '+esc(t.login):''}</span></td><td>${esc(t.cidade)}</td><td class="num">${fmt(t.q)}</td><td class="num">${fmt(t.c)}</td>${CAMPOS_SM.map(([k,n])=>`<td><input class="ca" data-c="${k}" value="${esc(h[k]||'')}" ${h.fora?'disabled':''} maxlength="80" autocomplete="off" aria-label="${n} de ${esc(t.nome)}" placeholder="${n}"></td>`).join('')}<td style="text-align:center"><input type="checkbox" class="nc" ${h.fora?'checked':''} aria-label="Não contar ${esc(t.nome)}"></td></tr>`}).join('')||'<tr><td colspan="10" class="nota">Ninguém pendente com estes filtros</td></tr>'}</tbody>`;
  const por=new Map(L.map(t=>[t.id,t])), marc=()=>{const n=semMarcados.size;$('#smAplicar').disabled=$('#smFora').disabled=!n;$('#smAplicar').textContent=n?`Aplicar a ${n} ${n>1?'marcados':'marcado'}`:'Aplicar aos marcados'}; marc();
  $('#smTcTab').querySelectorAll('tbody tr[data-id]').forEach(tr=>{const t=por.get(tr.dataset.id);
    tr.querySelector('.mk').onchange=e=>{e.target.checked?semMarcados.add(t.id):semMarcados.delete(t.id);marc()};
    const cs=[...tr.querySelectorAll('.ca')], cp=k=>cs.find(c=>c.dataset.c===k), nc=tr.querySelector('.nc'), grava=()=>{definirTec(t,{fora:nc.checked,...Object.fromEntries(cs.map(c=>[c.dataset.c,limpo(c.value)]))}); salvarManual()};
    cs.forEach(c=>c.onchange=()=>{ c.value=limpo(c.value);
      if(c.dataset.c==='sup'&&c.value&&!cp('coord').value&&!cp('gte').value){const x=APOIO.cad.rows.find(r=>nomeN(r.sup)===nomeN(c.value)); if(x){cp('coord').value=x.coord;cp('gte').value=x.gte;if(!cp('emp').value)cp('emp').value=x.emp}} // supervisor nosso: completa o resto, que continua editável
      grava()});
    nc.onchange=()=>{cs.forEach(c=>{c.disabled=nc.checked}); grava()}});
  $('#smTodos').onchange=e=>{L.forEach(t=>e.target.checked?semMarcados.add(t.id):semMarcados.delete(t.id));$('#smTcTab').querySelectorAll('.mk').forEach(x=>x.checked=e.target.checked);marc()};
  const lote=f=>{T.filter(t=>semMarcados.has(t.id)).forEach(f); semMarcados.clear(); salvarManual(); telaSem()};
  $('#smAplicar').onclick=()=>{const v=Object.fromEntries(CAMPOS_SM.map(([k])=>[k,limpo($('#smL_'+k).value)])); if(!Object.values(v).some(Boolean)) return aviso('Escreva pelo menos um dos campos antes de aplicar');
    lote(t=>{const h=APOIO.manual.tec[t.id]||{}; definirTec(t,{emp:v.emp||h.emp,sup:v.sup||h.sup,coord:v.coord||h.coord,gte:v.gte||h.gte})}); for(const [k] of CAMPOS_SM) $('#smL_'+k).value=''}; // campo em branco não apaga o que já estava
  $('#smFora').onclick=()=>lote(t=>definirTec(t,{fora:true}));
}
function telaBases(){
  const q=d=>d?`${esc(d.arquivo)} · ${new Date(d.ref).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})}`:'Nenhum arquivo carregado', A=APOIO.pontos, C=APOIO.cad;
  $('#bsPtInfo').textContent=q(A); $('#bsCdInfo').textContent=C?`${fmt(C.rows.length)} pessoas`:'Nenhum arquivo carregado';
  const em=C?[...grupos(C.rows,'emp')]:[]; $('#bsCdEmp').innerHTML=em.length?`<thead><tr><th>Empresa</th><th class="num">Pessoas</th><th>Planilha</th><th></th></tr></thead><tbody>${em.map(([e,r])=>`<tr><td>${esc(e)}</td><td class="num">${fmt(r.length)}</td><td>${q((C.partes||{})[e]||C)}</td><td>${em.length>1?`<button class="lnk" data-e="${esc(e)}">Remover</button>`:''}</td></tr>`).join('')}</tbody>`:'';
  document.querySelectorAll('#bsCdEmp [data-e]').forEach(b=>b.onclick=()=>removerEmpresa(b.dataset.e));
  $('#bsPtTab').innerHTML=A?`<thead><tr><th>Atividade</th><th>Grupo</th><th class="num">PU</th></tr></thead><tbody>${[...new Map(A.rows.map(r=>[ativN(r.ativ),r])).values()].sort((a,b)=>a.grupo.localeCompare(b.grupo)||a.ativ.localeCompare(b.ativ)).map(r=>`<tr><td>${esc(r.ativ)}</td><td>${esc(r.grupo)}</td><td class="num">${fx(pontos(r.ativ))}</td></tr>`).join('')}</tbody>`:'';
  if(!C){$('#bsCdTab').innerHTML='';$('#bsCdRes').textContent='';return}
  const at=r=>r.some(x=>x.status)?r.filter(x=>x.status==='ATIVO').length:'sem escala'; let h='';
  for(const [g,rg] of [...grupos(C.rows,'gte')].sort((a,b)=>a[0].localeCompare(b[0]))){h+=`<tr class="n1"><td>${esc(g)}</td><td class="num">${rg.length}</td><td class="num">${at(rg)}</td></tr>`;
    for(const [c,rc] of [...grupos(rg,'coord')].sort((a,b)=>a[0].localeCompare(b[0]))){h+=`<tr class="n2"><td>${esc(c)}</td><td class="num">${rc.length}</td><td class="num">${at(rc)}</td></tr>`;
      for(const [s,rs] of [...grupos(rc,'sup')].sort((a,b)=>a[0].localeCompare(b[0]))) h+=`<tr class="n3"><td>${esc(s)}</td><td class="num">${rs.length}</td><td class="num">${at(rs)}</td></tr>`}}
  $('#bsCdTab').innerHTML=`<thead><tr><th>Gerente / Coordenador / Supervisor</th><th class="num">Equipe</th><th class="num">Ativos no dia</th></tr></thead><tbody>${h}</tbody>`;
  const T=[...TEC.values()].filter(t=>t.rs.some(r=>r.ger==='ABC'||r.ger==='Mogi')), s=T.filter(t=>!t.cad||t.cad.manual);
  $('#bsCdRes').textContent=(T.length?`Na base do dia, ${fmt(T.length-s.length)} de ${fmt(T.length)} técnicos com ordem em ABC e Mogi estão no cadastro. Os outros ${fmt(s.length)} você completa na aba Sem cadastro.`:'');
  $('#bsFora').hidden=!s.length; $('#bsFora').onclick=()=>csv([['nome','Técnico'],['id','ID técnico'],['login','Login'],['cidade','Cidade'],['q','Ordens']],s.map(t=>({nome:t.nome,id:t.id,login:(t.rs.find(r=>r.login)||{}).login||'',cidade:contar(t.rs,'cidade')[0][0],q:t.rs.length})),'tecnicos_fora_do_cadastro.csv');
}
async function carregarArquivo(file){
  if(!LIBERADO||enviando) return; enviando=true; $('#btnCarregar').disabled=true;
  try{
    if(!/\.xlsx$/i.test(file.name)) throw new Error('Escolha o arquivo .xlsx de atividades');
    aviso('Lendo a planilha…',true);
    const {rows,ref}=await lerXlsx(file,n=>aviso(`Lendo a planilha… ${fmt(n)} linhas`,true));
    aviso('Preparando a base…',true); const bytes=await compactar(rows);
    const meta={v:VERSAO_BASE,ref,arquivo:file.name,linhas:rows.length,resumo:null};
    const antes=BASE; BASE=derivar(rows,ref); montarEquipe(); meta.resumo=fazerResumo(ref); BASE=antes; montarEquipe();
    if(!GESTOR){ // cada pessoa atualiza só para si: não vai para o servidor
      await Acesso.gravarMinha(meta,bytes); MINHA={meta,bytes}; escolha='minha'; await escolherBase();
    } else await Acesso.gravarBase(bytes,meta,(i,n)=>aviso(`Enviando a base… ${i} de ${n}`,true));
    if(MODO==='local'&&GESTOR) mostrar(rows,meta);
    aviso('Base carregada com sucesso');
  }catch(e){aviso(erroPt(e),true);setTimeout(()=>$('#aviso').style.display='none',9000);enviando=false;$('#btnCarregar').disabled=false;return erroPt(e)}
  enviando=false; $('#btnCarregar').disabled=false;
}
let baseId=null;
async function baseMudou(meta){
  const nova=meta&&COMP&&meta.id!==COMP.id&&meta.ref>COMP.ref; COMP=meta;
  if(nova&&MINHA&&escolha==='minha'&&meta.ref>MINHA.meta.ref){escolha='';aviso('O gestor publicou uma base mais nova que a sua')}
  await escolherBase();
}
async function escolherBase(){
  faixaMinha(); const minha=verMinha(), meta=minha?{...MINHA.meta,id:'minha'+MINHA.meta.ref+MINHA.bytes.length}:COMP;
  if(!meta){vazio('Nenhuma base carregada',GESTOR?'Escolha as planilhas: atividades, ABERTURA DE HORÁRIO e tabela de PU. Pode marcar as três de uma vez.':'O gestor ainda não carregou a base. Você pode carregar a sua planilha de atividades, só para você.',true);return}
  if(meta.id===baseId&&(minha||MODO!=='local')) return; baseId=meta.id;
  if(!BASE.length) vazio('Abrindo a base…');
  try{const rows=await descompactar(minha?MINHA.bytes:await Acesso.lerBase(meta)); if(baseId===meta.id) mostrar(rows,meta)}
  catch(e){if(baseId!==meta.id)return; baseId=null; if(BASE.length)aviso(erroPt(e)); else vazio('Não foi possível abrir a base',erroPt(e),false)}
}

$('#titulo').textContent=document.title=NOME_SITE;
$('#btnCarregar').onclick=$('#drop').onclick=$('#faltaBt').onclick=()=>$('#arquivo').click();
$('#btnSair').onclick=()=>Acesso.sair();
$('#arquivo').onchange=e=>{carregarTudo([...e.target.files]);e.target.value=''};
document.addEventListener('dragover',e=>{e.preventDefault();$('#drop').classList.add('sobre')});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('#drop').classList.remove('sobre')});
document.addEventListener('drop',e=>{e.preventDefault();$('#drop').classList.remove('sobre');const f=[...e.dataTransfer.files];if(PAG==='pu-consolidada')adicionarDias(f);else carregarTudo(f)});
$('#puBusca').oninput=telaPU; $('#tmBusca').oninput=telaTME; $('#niBusca').oninput=telaNI; $('#abBusca').oninput=telaAbertura; $('#smBusca').oninput=$('#smPend').onchange=telaSem; $('#coBusca').oninput=$('#coMin').oninput=telaConsolidada;
$('#puExp').onclick=()=>csv(COLS_PU,puLista,'pu_tecnicos.csv');
$('#tmExp').onclick=()=>tmTec?csv(COLS_TT,tmLista,'tme_tecnicos.csv'):csv(COLS_TM,tmLista,'tme_ordens.csv');
document.querySelectorAll('#tmModo button').forEach(b=>b.onclick=()=>{tmTec=!!b.dataset.t;telaTME()});
$('#niExp').onclick=()=>csv(COLS_NI,niLista,'nao_iniciadas.csv');
for(const [t,b,a] of [['pontos','#bsPt','#bsPtArq'],['cad','#bsCd','#bsCdArq']]){$(b).onclick=()=>$(a).click();$(a).onchange=e=>{carregarApoio(t,e.target.files[0]);e.target.value=''}}
$('#coAdd').onclick=()=>$('#coArq').click(); $('#coArq').onchange=e=>{adicionarDias([...e.target.files]);e.target.value=''};
$('#coAtual').onclick=async()=>{if(enviando)return;enviando=true;try{aviso('Dia adicionado: '+(await guardarDias(BASE,META.ref,META.arquivo)).map(diaCurto).join(', '))}catch(e){aviso(erroPt(e))}enviando=false};
$('#coExp').onclick=()=>csv(COLS_CO,coLista,'pu_consolidada.csv');
$('#coExpDia').onclick=()=>csv([['nome','Técnico'],['id','ID'],['ger','Gerência'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['dia','Dia'],['pts','PU'],['c','Concluídas'],['n','Não concluídas']],coLista.flatMap(t=>t.ds.map(d=>({...d,dia:diaCurto(d.dia)+'/'+d.dia.slice(0,4),nome:t.nome,id:t.id,ger:t.ger,emp:t.emp,gte:t.gte,coord:t.coord,sup:t.sup}))),'pu_dia_a_dia.csv');
$('#abExp').onclick=()=>csv(COLS_AB,abLista,'abertura_de_horario.csv');
const tip=$('#tip');
document.addEventListener('mousemove',e=>{const t=e.target.closest&&e.target.closest('[data-tip]');if(!t){tip.style.display='none';return}
  const i=t.dataset.tip.lastIndexOf('|');tip.innerHTML=`<b>${esc(t.dataset.tip.slice(0,i))}</b>${esc(t.dataset.tip.slice(i+1))}`;tip.style.display='block';tip.style.left=Math.min(e.clientX+14,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(e.clientY+14)+'px'});

/* porta de entrada: sem liberação, volta para a capa e os dados saem da tela */
let aberto=false, LIBERADO=false;
$('#minhaBt').onclick=()=>{escolha=verMinha()?'equipe':'minha';escolherBase()};
addEventListener('DOMContentLoaded',()=>Acesso.observar(s=>{ // espera o cliente-v.js
  if(s.estado!=='liberado'){BASE=[];VB=[];$('#painel').remove();location.replace('index.html');return}
  if(aberto) return; aberto=LIBERADO=true; GESTOR=!!s.gestor;
  $('#btnCarregar').hidden=false; if(!GESTOR){$('#btnCarregar').textContent='Atualizar minha base';$('#btnCarregar').title='A planilha de atividades fica só para você. O backlog do Cliente V atualiza para todos.'} $('#btnSair').hidden=!s.user; $('#quem').textContent=s.user?s.user.email:'modo de conferência, sem login';
  if(GESTOR&&MODO==='nuvem'){document.querySelector('#abas [data-pag=acessos]').hidden=false;Acesso.usuarios(l=>{USUARIOS=l;telaAcessos()},e=>aviso(erroPt(e)));telaAcessos()}
  montarSlicers(); abrirPag(location.hash.slice(1)||'pu');
  for(const t of ['pontos','cad']) Acesso.observarApoio(t,d=>chegouApoio(t,d).catch(e=>aviso(erroPt(e))),e=>aviso(erroPt(e)));
  for(const t in V_BASES) Acesso.observarApoio(t,d=>chegouV(t,d).catch(e=>aviso(erroPt(e))),e=>aviso(erroPt(e)));
  Acesso.observarManual(j=>{chegouMan=true;try{chegouManual(j);renovaResumo()}catch(e){aviso(erroPt(e))}},e=>aviso(erroPt(e)));
  if(GESTOR) for(const b of ['bases','sem-cadastro']) document.querySelector(`#abas [data-pag=${b}]`).hidden=false;
  const ver=()=>Acesso.observarBase(baseMudou,e=>vazio('Não foi possível abrir a base',erroPt(e),false));
  if(GESTOR) ver(); else Acesso.lerMinha().then(x=>{MINHA=x;ver()});
}));
