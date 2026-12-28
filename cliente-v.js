/* ================= Cliente V =================
   Duas bases de backlog (reparo e altas), .csv/.txt ou .xlsx. Entram só as linhas com SEGMENTACAO = V.
   A coluna é achada pelo nome; se o nome mudar, vale a letra (AQ no reparo, AH nas altas).
   Nome, telefone e endereço do cliente não são guardados. */
const V_BASES={vrep:{nome:'Reparo',letra:'AQ',col:42},valt:{nome:'Altas',letra:'AH',col:33}};
// cartões de situação: [nome, começo do status na base, já saiu do backlog]. Status fora da lista ganha cartão próprio
const V_SIT=[['Pendente',/^PEND/],['Agendada',/^AGEND/],['Em rota',/^(EM )?ROTA|DESLOCAMENTO/],['Execução',/^(EM )?EXECU(CAO|TANDO)|^INICIAD|ANDAMENTO/],['Suspensa',/^SUSPENS/],['Encerrada',/^(ENCERR|CONCLU|FECHAD|FINALIZ|COMPLET|EXECUTAD)/,1],['Cancelada',/^CANCEL/,1]];
const V_SEMPRE=['Pendente','Agendada','Execução','Encerrada','Cancelada']; // aparecem mesmo com zero
const V_FAIXAS=[['< 1',0,1],['1–2',1,2],['2–3',2,3],['3–5',3,5],['5–7',5,7],['7–15',7,15],['15–30',15,30],['> 30',30,1e9]], V_CRITICO=7;
// campo -> nomes possíveis da coluna, na ordem de preferência
const V_COLS={
  ss:['COD_SS','COD_OS','COD_ORDEM','NUM_ORDEM','NUMERO_ORDEM','ORDEM','ID_ORDEM','ORDER_ID','SS','OS','PON'],
  desig:['DESIGNATOR','DESIGNADOR','ACESSO','TERMINAL'], st:['STATUS','STATUS_ORDEM','STATUS_SS','STATUS_OS','ESTADO'],
  motSt:['STATUS_REASON','MOTIVO_STATUS','NOTDONEREASON','MOTIVO_PENDENCIA'], naoExec:['NOTDONEREASON'],
  motivo:['DETAIL','MOTIVO_ABERTURA','MOTIVO','TIPO_ATIVIDADE','TIPO_ORDEM','TIPO_SERVICO','SUBTIPO','TIPO'],
  tipoAtv:['SPECIFICATION_TYPE'], subAtv:['SPECIFICATION_SUBTYPE','SPECIFICATION_SUB_TYPE'], // só altas: colunas L e M
  produto:['SPECIFICATION_PRODUCT','PRODUTO','PRODUCT','OFERTA','PLANO'],
  abertura:['DATA_ABERTURA','DT_ABERTURA','DATA_CRIACAO','DT_CRIACAO','DATA_VENDA','DT_VENDA','DATA_EMISSAO','DATA_ORDEM','DATA_ENTRADA','CREATED_DATE'],
  vencimento:['DATA_VENCIMENTO','DT_VENCIMENTO','VENCIMENTO','DATA_SLA'], agendada:['DATA_AGENDADA','DATA_AGENDAMENTO','DT_AGENDAMENTO','DT_AGENDADA'],
  bairro:['NEIGHBORDHOOD','NEIGHBORHOOD','BAIRRO'], cidade:['CITY','CIDADE','MUNICIPIO','LOCALIDADE'], cluster:['CLUSTER_','CLUSTER'],
  area:['TELEPHONIC_AREA','AT','AREA_TELEFONICA'], parent3:['PARENT3'], rede:['SERVICE_TECHNOLOGY','TECNOLOGIA','TIPO_REDE'],
  massiva:['ID_MASSIVA'], rep30:['TOTAL_REPETIDO_30D_PL'], carga:['DATA_CARGA','DT_CARGA','DATA_EXTRACAO'] };
const V_CAMPOS=Object.keys(V_COLS), V_DATAS=['abertura','vencimento','agendada','carga'];
const V={vrep:null,valt:null}; let VB=[], vLista=[];
const chaveCab=h=>semAcento(String(h||'').replace(/^\ufeff/,'')).replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'');

/* ---------- leitura: um array por linha, sem abrir o arquivo inteiro de uma vez ---------- */
async function lerTextoLinhas(file,cb){
  // UTF-8 ou Windows-1252? confere o começo do arquivo
  let enc='utf-8'; try{new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(await file.slice(0,2e6).arrayBuffer()),{stream:true})}catch(e){enc='windows-1252'}
  const rd=file.stream().pipeThrough(new TextDecoderStream(enc)).getReader(); let buf='', sep=null, meia='';
  const partir=l=>{ if(sep==='|'||l.indexOf('"')<0) return l.split(sep); const o=[]; let c='',q=false;
    for(let i=0;i<l.length;i++){const x=l[i]; if(q){if(x==='"'){if(l[i+1]==='"'){c+='"';i++}else q=false}else c+=x} else if(x==='"')q=true; else if(x===sep){o.push(c);c=''} else c+=x} o.push(c); return o };
  const linha=l=>{ l=l.replace(/\r$/,''); if(!sep){ if(!l.trim()) return; sep=['|',';','\t',','].map(s=>[s,l.split(s).length]).sort((a,b)=>b[1]-a[1])[0][0] }
    if(sep!=='|'){ l=meia?meia+' '+l:l; if((l.match(/"/g)||[]).length%2){meia=l;return} meia='' } if(l.trim()) cb(partir(l)) };
  for(;;){ const {done,value}=await rd.read(); if(value) buf+=value; let i,de=0; while((i=buf.indexOf('\n',de))>=0){linha(buf.slice(de,i));de=i+1} buf=buf.slice(de); if(done) break }
  if(buf) linha(buf);
}
async function lerXlsxLinhas(file,cb){
  const arqs=await abrirZip(file), plan=arqs.filter(a=>/(^|\/)sheet\d*\.xml$/i.test(a.nome)).sort((a,b)=>a.nome.localeCompare(b.nome,undefined,{numeric:true}))[0]; if(!plan) throw new Error('Não encontrei a planilha dentro do arquivo');
  let ss=[]; const as=arqs.find(a=>/(^|\/)sharedStrings\.xml$/i.test(a.nome));
  if(as){const r=await fluxo(file,as);let t='';for(;;){const {done,value}=await r.read();if(done)break;t+=value} ss=[...t.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m=>textoT(m[1]||''))}
  const num=l=>{let n=0;for(const c of l)n=n*26+c.charCodeAt(0)-64;return n-1}, rd=await fluxo(file,plan); let buf='';
  const linha=x=>{const o=[], re=/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let m; while((m=re.exec(x))){let v=''; if(m[3]){ if(/t="inlineStr"/.test(m[2])) v=textoT(m[3]); else {const q=/<v[^>]*>([\s\S]*?)<\/v>/.exec(m[3]); if(q) v=/t="s"/.test(m[2])?(ss[+q[1]]??''):semEnt(q[1])} } o[num(m[1])]=v} if(o.length) cb(Array.from(o,v=>v??''))};
  for(;;){const {done,value}=await rd.read(); if(value) buf+=value; let i,de=0; while((i=buf.indexOf('</row>',de))>=0){linha(buf.slice(de,i));de=i+6} buf=buf.slice(de); if(done) break}
}
const lerLinhas=(f,cb)=>{ if(/\.xls[xm]$/i.test(f.name)) return lerXlsxLinhas(f,cb); if(/\.(csv|txt)$/i.test(f.name)) return lerTextoLinhas(f,cb); throw new Error('Use o arquivo .csv, .txt ou .xlsx') };
function corrigeV(s){ // texto UTF-8 que chegou lido como Windows-1252 (ex.: "NÃ£O")
  if(!/[ÃÂ]/.test(s)) return s; const C={'€':128,'‚':130,'ƒ':131,'„':132,'…':133,'†':134,'‡':135,'ˆ':136,'‰':137,'Š':138,'‹':139,'Œ':140,'Ž':142,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'˜':152,'™':153,'š':154,'›':155,'œ':156,'ž':158,'Ÿ':159};
  try{return new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array([...s].map(c=>{const k=C[c]??c.charCodeAt(0);if(k>255)throw 0;return k})))}catch(e){return s}
}
const letraCol=i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s};
// devolve {rows,meta}; tipo vazio = descobre pela posição da SEGMENTACAO ou pelo nome do arquivo
async function lerBacklog(file,tipo){
  let cab=null, seg=-1, idx={}, total=0, refMax=0, rep=0; const vis=new Map(), vals=new Map(), rows=[];
  await lerLinhas(file,c=>{
    if(!cab){ cab=c.map(chaveCab); seg=cab.findIndex(h=>h==='SEGMENTACAO');
      if(!tipo) tipo=seg===V_BASES.vrep.col?'vrep':seg===V_BASES.valt.col?'valt':/alta/i.test(file.name)?'valt':/repar/i.test(file.name)?'vrep':'';
      if(!tipo) throw new Error('não deu para saber se é reparo ou altas. Carregue pelo botão certo na tela Cliente V');
      const outro=tipo==='vrep'?'valt':'vrep'; if(seg===V_BASES[outro].col) throw new Error(`esta parece ser a base de ${V_BASES[outro].nome.toLowerCase()} (SEGMENTACAO na coluna ${V_BASES[outro].letra}). Use o outro botão`);
      if(seg<0) seg=V_BASES[tipo].col; if(seg>=cab.length) throw new Error('não achei a coluna SEGMENTACAO');
      const ch=n=>chaveCab(n); for(const k in V_COLS) idx[k]=V_COLS[k].map(n=>cab.indexOf(ch(n))).find(i=>i>=0)??-1;
      if(tipo==='valt'){ if(idx.tipoAtv<0&&cab.length>11) idx.tipoAtv=11; if(idx.subAtv<0&&idx.tipoAtv>=0&&idx.tipoAtv+1<cab.length) idx.subAtv=idx.tipoAtv+1 } else idx.tipoAtv=idx.subAtv=-1; return }
    total++; if(total%20000===0) aviso(`Lendo ${V_BASES[tipo].nome.toLowerCase()}… ${fmt(total)} linhas`,true);
    if(idx.carga>=0){const d=dataV(c[idx.carga]); if(d&&+d>refMax) refMax=+d}
    const s=String(c[seg]||'').trim().toUpperCase(); if(vals.size<40||vals.has(s)) vals.set(s,(vals.get(s)||0)+1); if(s!=='V') return;
    const r={}; for(const k of V_CAMPOS) r[k]=idx[k]>=0?corrigeV(String(c[idx[k]]||'').trim()):'';
    if(r.ss&&vis.has(r.ss)){rep++; rows[vis.get(r.ss)]=r} else {if(r.ss)vis.set(r.ss,rows.length); rows.push(r)} // a mesma ordem conta uma vez: vale a última linha
  });
  if(!cab) throw new Error('o arquivo está vazio');
  if(!rows.length) throw new Error(`nenhuma linha com V na coluna ${letraCol(seg)} (${cab[seg]||'sem nome'}). Valores encontrados: ${[...vals].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([v,n])=>`${v.slice(0,20)||'vazio'} (${fmt(n)})`).join(', ')}`);
  return {tipo,rows,meta:{ref:refMax||file.lastModified,refCarga:!!refMax,arquivo:file.name,total,linhas:rows.length,repetidas:rep,coluna:letraCol(seg),nomeSeg:cab[seg]||'',
    tipoCol:idx.tipoAtv>=0?cab[idx.tipoAtv]:'',subCol:idx.subAtv>=0?cab[idx.subAtv]:'',faltam:['ss','st','abertura','cidade'].filter(k=>idx[k]<0),cab:cab.join('|').slice(0,12000)}};
}
function dataV(s){ s=String(s||''); if(/^\d{5}(\.\d+)?$/.test(s)){const d=new Date(Math.round((+s-25569)*864e5));return new Date(d.getTime()+d.getTimezoneOffset()*6e4)} return dataHora(s.replace(/^(\d{4}-\d\d-\d\d)$/,'$1 00:00')) }

/* ---------- gravar e abrir ---------- */
async function carregarV(file,tipo){
  if(!LIBERADO||enviando||!file) return; enviando=true; // qualquer pessoa liberada atualiza, e vale para todos
  try{
    aviso('Lendo o backlog…',true); const x=await lerBacklog(file,tipo); let rows=x.rows, bytes=await compactar(rows,V_CAMPOS);
    if(bytes.length>950000){ rows=rows.filter(r=>GERENCIAS[semAcento(r.cidade)]); x.meta.soNossos=true; x.meta.linhas=rows.length; bytes=await compactar(rows,V_CAMPOS); if(bytes.length>950000) throw new Error('a base filtrada ficou grande demais para guardar') }
    const at=V[x.tipo]; if(at&&at.refCarga&&x.meta.refCarga&&x.meta.ref<at.ref&&!confirm(`Este arquivo é de ${quando(x.meta.ref)}, mais antigo que a base de ${V_BASES[x.tipo].nome.toLowerCase()} que está no site (${quando(at.ref)}). Trocar mesmo assim, para todos?`)) throw new Error('A base do site foi mantida');
    x.meta.por=Acesso.email(); x.meta.em=Date.now(); aviso('Enviando…',true); await Acesso.gravarApoio(x.tipo,x.meta,bytes); if(MODO==='local') await chegouV(x.tipo,{...x.meta,bytes});
    aviso(`${V_BASES[x.tipo].nome}: ${fmt(rows.length)} PONs V de ${fmt(x.meta.total)} linhas`);
  }catch(e){aviso(erroPt(e),true);setTimeout(()=>$('#aviso').style.display='none',12000);enviando=false;return erroPt(e)}
  enviando=false;
}
async function removerV(t){ // tira do site, para todos; o arquivo da pessoa não muda
  const n=V_BASES[t].nome; if(!GESTOR||enviando||!confirm(`Remover a base de ${n.toLowerCase()} do Cliente V, para todos? Para voltar, será preciso carregar o arquivo de novo.\n\nPara só deixar de ver, use os botões Ambas, Só reparo e Só altas.`)) return;
  enviando=true; try{ await Acesso.excluirApoio(t); F.bv.delete(n); await chegouV(t,null); aviso(`Base de ${n.toLowerCase()} removida`) }catch(e){aviso(erroPt(e))} enviando=false;
}
async function chegouV(tipo,d){ V[tipo]=d?{...d,bytes:null,rows:await descompactar(d.bytes,V_CAMPOS)}:null; VB=['vrep','valt'].flatMap(t=>V[t]?derivarV(V[t].rows,V[t].ref,V_BASES[t].nome):[]); if(PAG==='cliente-v') render() }
function derivarV(rows,ref,nome){
  for(const r of rows){
    r.bv=nome; r.tipo=nome==='Reparo'?'REPARO':(r.tipoAtv||'(não informado)').toUpperCase(); r.sub=nome==='Reparo'?'(sem subgrupo)':(r.subAtv||'(sem subgrupo)').toUpperCase(); const d=dataV(r.abertura), v=dataV(r.vencimento); r.idade=d?Math.max(0,(ref-d)/864e5):NaN; r.fx=isFinite(r.idade)?String(V_FAIXAS.findIndex(f=>r.idade>=f[1]&&r.idade<f[2])):''; r.vencida=!!v&&+v<ref;
    r.st=(r.st||'(sem status)').toUpperCase(); r.motSt=(r.motSt||r.naoExec||'').toUpperCase(); r.motivo=(r.motivo||'(sem motivo)').toUpperCase(); r.rede=r.rede||'(sem rede)';
    r.cidade=r.cidade||'(sem cidade)'; r.at=(r.parent3||'').slice(-2)||r.area||'(sem AT)'; const g=GERENCIAS[semAcento(r.cidade)]; r.ger=g?g[0]:'Demais'; r.reg=g?g[1]:''; r.es=r.ger+(r.reg?' '+r.reg:'');
    const t=semAcento(r.st), s=V_SIT.find(x=>x[1].test(t)); r.sit=s?s[0]:r.st[0]+r.st.slice(1).toLowerCase(); r.fechada=!!(s&&s[2]);
    if(r.fechada){r.idade=NaN;r.fx='';r.vencida=false} // dias em aberto e vencida só valem para o que está em aberto
  } return rows;
}

/* ---------- tela ---------- */
const COLS_V=[['bv','Base'],['ss','PON'],['desig','Designador'],['st','Status'],['motSt','Motivo do status'],['tipo','Tipo de atividade'],['sub','Subgrupo'],['motivo','Motivo'],['produto','Produto'],['idade','Dias em aberto',1,v=>fx(v),r=>r.idade>V_CRITICO],['abertura','Abertura',0,(v,r)=>txtData(v)],['agendada','Agendada',0,v=>txtData(v)],['vencimento','Vencimento',0,v=>txtData(v),r=>r.vencida],['cidade','Cidade'],['at','AT'],['bairro','Bairro'],['rede','Rede']];
const txtData=v=>{const d=dataV(v);return d?d.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):esc(v||'–')};
ordem.v={c:'idade',d:-1};
function cartoesV(R,sel){
  const g=grupos(R,'sit'), nomes=[...V_SIT.map(x=>x[0]).filter(s=>g.has(s)||V_SEMPRE.includes(s)||sel.has(s)),...[...g.keys()].filter(s=>!V_SIT.some(x=>x[0]===s)).sort()];
  const c=(v,nome,rs,on)=>`<button class="ct ${v?(V_SIT.find(x=>x[0]===v)||[])[2]?'fim':v==='Pendente'?'pen':'':'tot'} ${on?'on':''}" data-v="${esc(v)}" aria-pressed="${on}"><span class="ct-n">${esc(nome)}</span><b>${fmt(rs.length)}</b><small>${v?pct(rs.length,R.length)+' · ':''}${fmt(rs.filter(r=>r.bv==='Reparo').length)} reparo, ${fmt(rs.filter(r=>r.bv==='Altas').length)} altas</small></button>`;
  const e=$('#cvSit'); e.classList.toggle('tem',sel.size>0); e.innerHTML=c('','Total de PONs',R,false)+nomes.map(s=>c(s,s,g.get(s)||[],sel.has(s))).join('');
  e.querySelectorAll('.ct').forEach(b=>b.onclick=()=>{const v=b.dataset.v; if(!v) sel.clear(); else sel.has(v)?sel.delete(v):sel.add(v); render(); const n=[...document.querySelectorAll('#cvSit .ct')].find(x=>x.dataset.v===v); if(n)n.focus({preventScroll:true})});
}
function telaV(){
  const p=P['cliente-v'], tem=V.vrep||V.valt; $('#cvVazio').hidden=!!tem; $('#cvCorpo').hidden=!tem; $('#slicers').hidden=!tem;
  $('#cvVzTxt').textContent='Carregue a base de reparo e a de altas nos botões acima. O site guarda só as linhas com SEGMENTACAO = V.'; if(!tem) return;
  $('#cvBases').innerHTML=Object.keys(V_BASES).map(t=>{const d=V[t], n=V_BASES[t].nome; return d?`<b>${n}</b>: ${d.refCarga?'':'arquivo de '}${quando(d.ref)}, ${fmt(d.linhas)} PONs V de ${fmt(d.total)} linhas (coluna ${d.coluna}${d.nomeSeg&&d.nomeSeg!=='SEGMENTACAO'?', '+esc(d.nomeSeg):''})${d.repetidas?`, ${fmt(d.repetidas)} linhas repetidas da mesma ordem não contam`:''}${t==='valt'&&d.subCol!==undefined?`, tipo: ${esc(d.tipoCol||'?')}, subgrupo: ${esc(d.subCol||'?')}`:''}${d.soNossos?', só ABC e Mogi':''}${d.por?`, atualizada por ${esc(d.por)} em ${quando(d.em)}`:''}${GESTOR?` <button class="lnk" data-rm="${t}">Remover</button>`:''}`:`<b>${n}</b>: <span class="alerta">ainda não carregada</span>`}).join(' · ');
  $('#cvBases').querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>removerV(b.dataset.rm));
  const vb=F.bv.size===1?[...F.bv][0]:''; $('#cvVer').querySelectorAll('button').forEach(b=>{const on=b.dataset.v===vb;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);b.onclick=()=>{F.bv.clear();if(b.dataset.v)F.bv.add(b.dataset.v);render()}});
  const nm={ss:'número da ordem',st:'status',abertura:'data de abertura',cidade:'cidade'}, falta=t=>((V[t]||{}).faltam||[]).filter(k=>nm[k]), fa=Object.keys(V_BASES).filter(t=>falta(t).length), velha=V.valt&&V.valt.subCol===undefined;
  $('#cvVelha').hidden=!velha;
  $('#cvFalta').hidden=!fa.length; $('#cvFaltaTxt').textContent=fa.map(t=>`Na base de ${V_BASES[t].nome.toLowerCase()} não reconheci a coluna de ${falta(t).map(k=>nm[k]).join(', ')}.`).join(' ')+' Copie os nomes das colunas e mande para ajustar.';
  $('#cvCopia').onclick=()=>navigator.clipboard.writeText(fa.map(t=>V_BASES[t].nome+': '+V[t].cab).join('\n\n')).then(()=>aviso('Nomes das colunas copiados'),()=>aviso('O navegador não deixou copiar'));
  const okD=r=>!p.dias.size||p.dias.has(r.fx), okS=r=>!p.motSt.size||p.motSt.has(r.motSt), okM=r=>!p.motivo.size||p.motivo.has(r.motivo), B0=filtrados(), B=p.sit.size?B0.filter(r=>p.sit.has(r.sit)):B0, R=B.filter(r=>okD(r)&&okS(r)&&okM(r)), n=f=>R.filter(f).length;
  cartoesV(B0.filter(r=>okD(r)&&okS(r)&&okM(r)),p.sit); const ab=n(r=>!r.fechada), nb=x=>n(r=>!r.fechada&&r.bv===x);
  const id=R.map(r=>r.idade).filter(isFinite), cr=id.filter(x=>x>V_CRITICO).length, ve=n(r=>r.vencida);
  kpis('#cvKpis',[['Em aberto',fmt(ab),pct(ab,R.length)+' das PONs'],['Reparo em aberto',fmt(nb('Reparo')),V.vrep?pct(nb('Reparo'),ab)+' do que está em aberto':'base não carregada'],['Altas em aberto',fmt(nb('Altas')),V.valt?pct(nb('Altas'),ab)+' do que está em aberto':'base não carregada'],
    ['Dias em aberto',fx(id.length?media(id):NaN),'média desde a abertura'],[`Acima de ${V_CRITICO} dias`,fmt(cr),pct(cr,id.length)+' com data de abertura',true],['Vencidas',fmt(ve),n(r=>r.vencimento)?pct(ve,ab)+' do que está em aberto':'sem data de vencimento',true]]);
  const q1=(t,f)=>[t,rs=>{const x=rs.filter(f).length;return [x,x?fmt(x):'']}];
  matriz('#cvMat',R,[['Total',rs=>[rs.length,fmt(rs.length)]],q1('Reparo',r=>r.bv==='Reparo'),q1('Altas',r=>r.bv==='Altas'),q1('Em aberto',r=>!r.fechada),['Dias',rs=>{const l=rs.map(r=>r.idade).filter(isFinite);return [0,fx(l.length?media(l):NaN)]}],[`> ${V_CRITICO} dias`,rs=>{const x=rs.filter(r=>r.idade>V_CRITICO).length;return [x,x?fmt(x):'',x>0]}]],'Cluster ▸ Cidade ▸ AT');
  const D=B.filter(r=>okS(r)&&okM(r)&&r.fx!==''), cf=new Map(contar(D,'fx'));
  colunas('#cvDias',V_FAIXAS.map((f,i)=>{const x=cf.get(String(i))||0;return [String(i),f[0],x,fmt(x),`${fmt(x)} PONs (${pct(x,D.length)})`,f[1]>=V_CRITICO]}),p.dias);
  aninhado('#cvSt',filtrados('st').filter(r=>okD(r)&&okM(r)&&(!p.sit.size||p.sit.has(r.sit))),'st','motSt',F.st,p.motSt,'PONs');
  aninhado('#cvTipo',filtrados(['tipo','sub']).filter(r=>(!p.sit.size||p.sit.has(r.sit))&&okD(r)&&okS(r)&&okM(r)),'tipo','sub',F.tipo,F.sub,'PONs');
  const M=B.filter(r=>okD(r)&&okS(r)); barras('#cvMot',contar(M,'motivo').slice(0,12).map(([k,x])=>[k,x,fmt(x),`${fmt(x)} PONs (${pct(x,M.length)})`]),p.motivo);
  const q=$('#cvBusca').value.trim().toLowerCase(); vLista=ordenar(q?R.filter(r=>COLS_V.some(([k])=>String(r[k]??'').toLowerCase().includes(q))):R.slice(),ordem.v);
  $('#cvSub').textContent=`${fmt(vLista.length)} PONs${nMais(vLista.length)}`; tabela('#cvTab',COLS_V,vLista,ordem.v,null,telaV);
}
TELAS['cliente-v']=telaV;
$('#cvBusca').oninput=telaV;
$('#cvExp').onclick=()=>csv(COLS_V.map(([k,n])=>[k,n,,,,V_DATAS.includes(k)?r=>{const t=txtData(r[k]);return t==='–'?'':t}:undefined]),vLista,'cliente_v.csv');
for(const [t,b] of [['vrep','#cvRep'],['valt','#cvAlt']]){$(b).onclick=()=>$(b+'Arq').click();$(b+'Arq').onchange=e=>{carregarV(e.target.files[0],t);e.target.value=''}}
