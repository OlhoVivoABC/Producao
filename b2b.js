/* ================= B2B =================
   Mesma base de atividades do dia. Entram as ordens de cliente com Segmento de Cliente preenchido e diferente de Residencial (ehB2B, no painel.js).
   Efetividade da agenda = concluídas ÷ ordens do dia que não foram canceladas. */
const ST_B2B=['Não Iniciada','Em rota','Iniciada','Suspensa','Não Concluída','Concluída','Cancelada'];
const canc=r=>/^cancelad/i.test(r.st), valB=rs=>rs.filter(r=>!canc(r)).length, efB=rs=>{const v=valB(rs);return v?rs.filter(conc).length/v:NaN}, abertaB=r=>!conc(r)&&!nconc(r)&&!canc(r), pe=v=>isFinite(v)?fx(v*100)+'%':'–';
let b2Lista=[], b2Tec=true;
ordem.b2={c:'janela',d:1}; ordem.b2t={c:'v',d:-1};
const COLS_B2=[['st','Status',0,v=>`<span class="tag ${v==='Concluída'?'lib':v==='Não Concluída'?'pend':''}">${esc(v)}</span>`],['janela','Time slot',0,(v,r)=>esc(colNI(v))+(r.vencida&&abertaB(r)?' <span class="tag cab">vencida</span>':''),null,r=>colNI(r.janela)+(r.vencida&&abertaB(r)?' (vencida)':'')],['tec','Técnico / fila'],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['emp','Empresa'],['pon','PON'],['seg','Segmento'],['tipo','Tipo de atividade'],['ini','Início'],['tx','Execução',1,v=>hhmm(v),null,r=>isFinite(r.tx)?hhmm(r.tx):''],['raz','Encerramento / motivo'],['cidade','Cidade'],['at','AT'],['bairro','Bairro'],['desig','Designador']];
const COLS_B2T=[['nome','Técnico'],['v','Ordens',1,v=>`<b>${fmt(v)}</b>`],['a','Em aberto',1,v=>v||''],['c','Concl.',1,v=>v||''],['n','Não concl.',1,v=>v||'',t=>t.n>0],['x','Canc.',1,v=>v||''],['ef','Efetiv.',1,v=>pe(v),null,t=>pe(t.ef)],['sup','Supervisor'],['coord','Coordenador'],['gte','Gerente'],['slots','Time slots'],['emp','Empresa'],['cidade','Cidade'],['id','ID']];
const SUB_B2=[['janela','Time slot'],['seg','Segmento'],...SUBC.filter(c=>c[0]!=='pts')], subB2=t=>subOs(t,SUB_B2);
const statusB=R=>{const s=new Set(R.map(r=>r.st)); return [...ST_B2B.filter(x=>s.has(x)||x!=='Em rota'),...[...s].filter(x=>!ST_B2B.includes(x))]};
const noRecB=r=>!recB||((!recB.j||r.janela===recB.j)&&(!recB.s||r.st===recB.s));
const slotOrd=(a,b)=>fimJan(a).localeCompare(fimJan(b));
function pivoB2(B){
  const t=$('#b2Pivo'), S=statusB(B), J=[...grupos(B,'janela')].sort((a,b)=>slotOrd(a[0],b[0]));
  const cel=(rs,j)=>S.map(s=>{const n=rs.filter(r=>r.st===s).length;return `<td class="${n&&s==='Não Concluída'?'ruim':''}" ${n?`data-j="${esc(j)}" data-s="${esc(s)}"`:''}>${n?fmt(n):''}</td>`}).join('')+`<td data-j="${esc(j)}" data-s=""><b>${fmt(rs.length)}</b></td><td>${pe(efB(rs))}</td>`;
  t.innerHTML=`<thead><tr><th>Time slot</th>${S.map(s=>`<th>${esc(s)}</th>`).join('')}<th>Total</th><th>Efetividade</th></tr></thead><tbody>${J.map(([j,rs])=>`<tr class="p3"><td>${esc(colNI(j))}</td>${cel(rs,j)}</tr>`).join('')||`<tr><td colspan="${S.length+3}">Nenhuma ordem B2B nos filtros atuais</td></tr>`}</tbody><tfoot><tr><td>Total do dia</td>${cel(B,'')}</tr></tfoot>`;
  t.querySelectorAll('td[data-s]').forEach(c=>{const {j,s}=c.dataset; if(recB&&recB.j===j&&recB.s===s)c.classList.add('sel');
    c.onclick=()=>{const igual=recB&&recB.j===j&&recB.s===s; recB=igual||(!j&&!s)?null:{j,s,nome:[j&&colNI(j),s].filter(Boolean).join(' ▸ ')}; render(); if(recB)$('#b2Box').scrollIntoView({behavior:'smooth',block:'start'})}});
}
function telaB2B(){
  const p=P.b2b, okM=r=>(!p.ctx.size||p.ctx.has(r.ctx))&&(!p.mot.size||p.mot.has(r.mot)), okN=r=>(!p.ctx.size&&!p.mot.size)||(nconc(r)&&okM(r)), B=filtrados().filter(okN); pivoB2(B);
  const R=B.filter(noRecB), n=f=>R.filter(f).length, v=valB(R), c=n(conc), nc=n(nconc), x=n(canc), ab=n(abertaB), ve=n(r=>abertaB(r)&&r.vencida), X=comTx(R);
  kpis('#b2Kpis',[['Ordens B2B no dia',fmt(R.length),`${fmt(new Set(R.map(r=>r.pon)).size)} PONs distintas, `+(x?`${fmt(x)} cancelada${x>1?'s':''}`:'nenhuma cancelada')],['Efetividade da agenda',pe(efB(R)),`${fmt(c)} concluídas de ${fmt(v)} válidas`],['Concluídas',fmt(c),pct(c,c+nc)+' do que já foi baixado'],['Não concluídas',fmt(nc),pct(nc,v)+' das válidas',true],['Em aberto',fmt(ab),`${fmt(ve)} com o time slot vencido`,ve>0],['TME',hhmm(tme(X)),`${fmt(X.length)} ordens com tempo`]]);
  matriz('#b2Mat',R,[['Ordens',rs=>[rs.length,fmt(rs.length)]],['Em aberto',rs=>{const q=rs.filter(abertaB).length;return [q,q?fmt(q):'']}],['Concluídas',rs=>{const q=rs.filter(conc).length;return [q,q?fmt(q):'']}],['Não concl.',rs=>{const q=rs.filter(nconc).length;return [q,q?fmt(q):'',q>0]}],['Efetividade',rs=>[0,pe(efB(rs))]]]);
  barras('#b2Seg',[...grupos(filtrados('seg').filter(r=>okN(r)&&noRecB(r)),'seg')].map(([k,rs])=>[k,rs.length,fmt(rs.length),`${fmt(rs.length)} ordens, efetividade ${pe(efB(rs))}`]).sort((a,b)=>b[1]-a[1]),F.seg);
  aninhado('#b2Mot',filtrados().filter(r=>nconc(r)&&noRecB(r)),'ctx','mot',p.ctx,p.mot,'não concluídas');
  document.querySelectorAll('#b2Modo button').forEach(b=>b.classList.toggle('on',!!b.dataset.t===b2Tec));
  const q=$('#b2Busca').value.trim().toLowerCase(), C=b2Tec?COLS_B2T:COLS_B2, o=b2Tec?ordem.b2t:ordem.b2, acha=r=>!q||C.some(([k])=>String(r[k]??'').toLowerCase().includes(q)); for(const r of R) r.raz=razao(r);
  const fila=n(r=>r.fila);
  b2Lista=ordenar((b2Tec?[...grupos(R.filter(r=>!r.fila),'idt')].map(([id,rs])=>({id,rs,...eq1(rs),nome:rs[0].tec,cidade:contar(rs,'cidade')[0][0],v:rs.length,a:rs.filter(abertaB).length,c:rs.filter(conc).length,n:rs.filter(nconc).length,x:rs.filter(canc).length,ef:efB(rs),slots:[...new Set(rs.map(r=>r.janela))].sort(slotOrd).map(colNI).join(', ')})):R.slice()).filter(acha),o);
  $('#b2Sub').textContent=(b2Tec?`${fmt(b2Lista.length)} técnicos${nMais(b2Lista.length)} · clique para ver as ordens`:`${fmt(b2Lista.length)} ordens${nMais(b2Lista.length)}`);
  $('#b2Fila').hidden=!b2Tec||!fila; $('#b2Fila').textContent=`${fmt(fila)} ${fila>1?'ordens ainda não têm':'ordem ainda não tem'} técnico (na fila). Veja em Por ordem.`;
  tabela('#b2Tab',C,b2Lista,o,b2Tec?subB2:null,telaB2B);
}
TELAS.b2b=telaB2B;
$('#b2Busca').oninput=telaB2B; document.querySelectorAll('#b2Modo button').forEach(b=>b.onclick=()=>{b2Tec=!!b.dataset.t;telaB2B()});
$('#b2Exp').onclick=()=>csv(b2Tec?COLS_B2T:COLS_B2,b2Lista,b2Tec?'b2b_tecnicos.csv':'b2b_ordens.csv');
