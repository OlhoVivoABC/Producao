/* ================= HR Téc =================
   Horário de início e de término de cada técnico e as horas trabalhadas no dia.
   Início = começo da 1ª ordem de cliente executada. Término = fim da última. Refeição nunca conta como atividade.
   Horas trabalhadas = do 1º início ao último término (o almoço está dentro: pouca gente registra). As médias são por técnico que já encerrou. */
const HR_AB=[['Até 08:30',t=>t.i<=510],['08:31 às 09:00',t=>t.i>510&&t.i<=540],['Depois das 09:00',t=>t.i>540],['Sem início',t=>!isFinite(t.i)]];
const HR_FE=[['Antes das 16:00',t=>!t.curso&&t.f<960],['16:00 às 16:59',t=>!t.curso&&t.f>=960&&t.f<1020],['17:00 às 17:30',t=>!t.curso&&t.f>=1020&&t.f<=1050],['Depois das 17:30',t=>!t.curso&&t.f>1050],['Ainda em atividade',t=>t.curso]];
const HR_NV=[['gte','Gerentes'],['coord','Coordenadores'],['sup','Supervisores']], HR_FIM_DIA=18*60; // antes das 18h, quem ainda tem ordem para fazer não encerrou
const HR_CURTO={'Antes das 16:00':'antes 16h','16:00 às 16:59':'até 16:59','17:00 às 17:30':'até 17:30','Depois das 17:30':'após 17:30','Ainda em atividade':'em curso','Depois das 09:00':'após 09:00','08:31 às 09:00':'até 09:00','Até 08:30':'até 08:30','Sem início':'sem início'}; // eixo do gráfico
let hrLista=[], hrNivel='sup';
ordem.hr={c:'i',d:1};
const medH=(ts,k)=>media(ts.map(t=>t[k]).filter(isFinite)), exec=r=>/^(Concluída|Não Concluída|Suspensa|Iniciada)$/.test(r.st);
function jornada(id,ref=META.ref,int=internas){
  const t=TEC.get(id), X=(int?t.todas:t.rs).filter(r=>exec(r)&&!/^refei/i.test(r.tipo)), e=t.rs[0]||t.cad||{}, o={id,nome:t.nome,rs:int?t.todas:t.rs,gte:e.gte||'(sem cadastro)',coord:e.coord||'(sem cadastro)',sup:e.sup||'(sem cadastro)',emp:e.emp||'(sem cadastro)',cidade:t.rs.length?contar(t.rs,'cidade')[0][0]:'',v:X.length};
  const is=X.map(r=>minutos(r.ini)).filter(isFinite), fs=X.filter(r=>r.st!=='Iniciada').map(r=>minutos(r.fim)).filter(isFinite); o.i=is.length?Math.min(...is):NaN; const f=fs.length?Math.max(...fs):NaN;
  const d=dataHora((t.todas[0]||{}).dia||''), R=new Date(ref), hoje=d&&d.toDateString()===R.toDateString(), h=R.getHours()*60+R.getMinutes();
  o.curso=isFinite(o.i)&&(!isFinite(f)||(!!hoje&&t.rs.some(r=>r.st==='Iniciada'||r.st==='Em rota'||(h<HR_FIM_DIA&&NAO_INI.test(r.st)))));
  o.f=o.curso?NaN:f; o.h=o.curso?NaN:f-o.i; o.at=X.reduce((s,r)=>s+(r.st!=='Iniciada'&&isFinite(r.dmin)?r.dmin:0)+(isFinite(r.dsl)?r.dsl:0),0)||NaN;
  o.alm=t.todas.filter(r=>/^refei/i.test(r.tipo)&&r.st==='Concluída').reduce((s,r)=>s+(r.dmin||0),0)||NaN;
  o.ab=HR_AB.find(x=>x[1](o))[0]; o.fe=isFinite(o.i)?(HR_FE.find(x=>x[1](o))||[''])[0]:''; return o;
}
const chHR=t=>[t.gte,t.coord,t.sup,t.id].join('›')+'›', noRecHR=t=>!recHR||(chHR(t).startsWith(recHR.r)&&(!recHR.c||t.ab===recHR.c||t.fe===recHR.c));
function arvoreHR(T){
  const el=$('#hrArv'), A=HR_AB.map(x=>x[0]), Z=HR_FE.map(x=>x[0]), nc=A.length+Z.length+3, sel=(r,c)=>recHR&&recHR.r===r&&recHR.c===c?' sel':'';
  const num=(ts,r,k,c)=>{const n=ts.filter(t=>t[k]===c).length, ruim=c==='Depois das 09:00'||c==='Sem início'||c==='Antes das 16:00';return `<td class="${n&&ruim?'ruim':''}${sel(r,c)}" ${n?`data-r="${esc(r)}" data-c="${esc(c)}" title="${pct(n,ts.length)} dos técnicos"`:''}>${n?fmt(n):''}</td>`};
  const cel=(ts,r)=>`<td class="${sel(r,'')}" data-r="${esc(r)}" data-c=""><b>${fmt(ts.length)}</b></td>`+A.map(c=>num(ts,r,'ab',c)).join('')+`<td class="med">${hhmm(medH(ts,'i'))}</td>`+Z.map(c=>num(ts,r,'fe',c)).join('')+`<td class="med">${hhmm(medH(ts,'f'))}</td><td class="med forte">${hhmm(medH(ts,'h'))}</td>`;
  const lt=t=>`<tr class="pt"><td>${esc(t.nome)}</td><td></td>${A.map(c=>`<td class="${c==='Depois das 09:00'||c==='Sem início'?'ruim':''}">${t.ab===c?(isFinite(t.i)?hhmm(t.i):'sem início'):''}</td>`).join('')}<td></td>${Z.map(c=>`<td class="${c==='Antes das 16:00'?'ruim':''}">${t.fe===c?(t.curso?'em curso':hhmm(t.f)):''}</td>`).join('')}<td></td><td class="forte">${hhmm(t.h)}</td></tr>`;
  let h=''; const KS=['gte','coord','sup'];
  const desce=(ts,n,r)=>{ for(const [k,g] of [...grupos(ts,KS[n])].sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]))){ const c=r+k+'›', ab=abertos.has('hr'+c); h+=`<tr class="h${n+1}"><td><button class="exp" data-x="${esc(c)}" aria-expanded="${ab}">${ab?'▾':'▸'}</button>${esc(k)}</td>${cel(g,c)}</tr>`; if(ab){ if(n<2) desce(g,n+1,c); else g.sort((a,b)=>(isFinite(a.i)?a.i:9999)-(isFinite(b.i)?b.i:9999)).forEach(t=>h+=lt(t)) } } };
  desce(T,0,'');
  el.innerHTML=`<thead><tr><th rowspan="2">Gerente / Coordenador / Supervisor / Técnico</th><th rowspan="2">Técnicos</th><th colspan="${A.length+1}" class="gr">Abertura: 1ª atividade</th><th colspan="${Z.length+1}" class="gr">Fechamento: última atividade</th><th rowspan="2" class="gr">Média de horas</th></tr><tr>${A.map((c,i)=>`<th class="${i?'':'gr'}">${c}</th>`).join('')}<th>Média</th>${Z.map((c,i)=>`<th class="${i?'':'gr'}">${c}</th>`).join('')}<th>Média</th></tr></thead><tbody>${h||`<tr><td colspan="${nc}">Nenhum técnico nos filtros atuais</td></tr>`}</tbody><tfoot><tr><td>Total</td>${cel(T,'')}</tr></tfoot>`;
  el.querySelectorAll('.exp').forEach(b=>b.onclick=()=>{const c='hr'+b.dataset.x;abertos.has(c)?abertos.delete(c):abertos.add(c);arvoreHR(T);const n=[...el.querySelectorAll('.exp')].find(x=>x.dataset.x===b.dataset.x);if(n)n.focus({preventScroll:true})});
  el.querySelectorAll('td[data-r]').forEach(c=>c.onclick=()=>{const {r,c:k}=c.dataset, ig=recHR&&recHR.r===r&&recHR.c===k; recHR=ig||(!r&&!k)?null:{r,c:k,nome:[...r.split('›').filter(Boolean).slice(-1),k].filter(Boolean).join(' ▸ ')}; render(); if(recHR)$('#hrBox').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'})});
}
const COLS_HR=[['nome','Técnico'],['i','1º início',1,v=>hhmm(v),t=>t.i>540||!isFinite(t.i),t=>isFinite(t.i)?hhmm(t.i):''],['f','Último término',1,(v,t)=>t.curso?'em curso':hhmm(v),t=>t.f<960,t=>t.curso?'em curso':isFinite(t.f)?hhmm(t.f):''],['h','Horas trabalhadas',1,v=>`<b>${hhmm(v)}</b>`,null,t=>isFinite(t.h)?hhmm(t.h):''],['at','Em ordem e deslocamento',1,v=>hhmm(v),null,t=>isFinite(t.at)?hhmm(t.at):''],['alm','Almoço registrado',1,v=>hhmm(v),null,t=>isFinite(t.alm)?hhmm(t.alm):''],['v','Atividades',1,v=>v||''],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['cidade','Cidade'],['id','ID']];
const equipeHR=()=>[...new Set(filtrados().map(r=>r.idt))].map(i=>TEC.get(i)).filter(esperado).map(t=>jornada(t.id));
function telaHR(){
  const p=P['hr-tec'], okA=t=>!p.ab.size||p.ab.has(t.ab), okF=t=>!p.fe.size||p.fe.has(t.fe), B=equipeHR(), T=B.filter(t=>okA(t)&&okF(t)), N=T.length, n=(k,c)=>T.filter(t=>t[k]===c).length, enc=T.filter(t=>isFinite(t.h)), a=HR_AB.map(x=>n('ab',x[0]));
  kpis('#hrKpis',[[`Iniciaram até 08:30`,fmt(a[0]),`${pct(a[0],N)} de ${fmt(N)} técnicos`],['Entre 08:31 e 09:00',fmt(a[1]),pct(a[1],N)+' dos técnicos'],['Depois das 09:00',fmt(a[2]),`${pct(a[2],N)} dos técnicos, mais ${fmt(a[3])} sem início`,true],['Início médio',hhmm(medH(T,'i')),`${fmt(N-a[3])} técnicos com início`],['Término médio',hhmm(medH(enc,'f')),`${fmt(enc.length)} técnicos que já encerraram`],['Média de horas',hhmm(medH(enc,'h')),'do 1º início ao último término']]);
  arvoreHR(T);
  const col=(el,D,k,ts,s,mau)=>{const tot=ts.length;colunas(el,D.map(([c])=>{const q=ts.filter(t=>t[k]===c).length;return [c,HR_CURTO[c]||c,q,fmt(q),`${c}: ${fmt(q)} técnicos (${pct(q,tot)})`,mau.includes(c)]}),s)};
  col('#hrAb',HR_AB,'ab',B.filter(okF),p.ab,['Depois das 09:00','Sem início']); col('#hrFe',HR_FE,'fe',B.filter(t=>okA(t)&&t.fe),p.fe,['Antes das 16:00']);
  $('#hrNivel').querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.dataset.n===hrNivel);b.onclick=()=>{hrNivel=b.dataset.n;telaHR()}});
  barras('#hrMed',[...grupos(enc,hrNivel)].map(([k,ts])=>[k,medH(ts,'h'),hhmm(medH(ts,'h')),`${hhmm(medH(ts,'h'))} em média, ${fmt(ts.length)} técnicos que encerraram`]).sort((x,y)=>y[1]-x[1]),F[hrNivel]);
  const q=$('#hrBusca').value.trim().toLowerCase(); hrLista=ordenar(T.filter(t=>noRecHR(t)&&(!q||[t.nome,t.id,t.sup,t.coord,t.gte,t.cidade].join(' ').toLowerCase().includes(q))),ordem.hr);
  $('#hrTit').textContent=recHR?recHR.nome:'Horas de cada técnico'; $('#hrSub').textContent=`${fmt(hrLista.length)} técnicos${nMais(hrLista.length)}, média de ${hhmm(medH(hrLista,'h'))} · clique para ver as ordens`;
  tabela('#hrTab',COLS_HR,hrLista,ordem.hr,subOs,telaHR);
}
TELAS['hr-tec']=telaHR;
// as barras crescem ao entrar na tela, uma vez
const entraHR=()=>{const s=document.querySelector('.pagina[data-pag="hr-tec"]');s.classList.remove('entra');void s.offsetWidth;s.classList.add('entra');setTimeout(()=>s.classList.remove('entra'),900)};
document.querySelector('#abas [data-pag="hr-tec"]').addEventListener('click',entraHR);
$('#hrBusca').oninput=telaHR; $('#hrExp').onclick=()=>csv(COLS_HR,hrLista,'hr_tec.csv');
