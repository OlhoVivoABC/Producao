/* Leitura da planilha de atividades, contas comuns e formato compacto da base */
const VERSAO_BASE = 2;

// campo -> cabeçalho da planilha. "ultima" = o cabeçalho aparece repetido e vale a última coluna.
const COLS = {
  tec:'Recurso', idt:'ID do Técnico', jan:'Janela de Serviço', ini:'Início Previsto', fim:'Término da Atividade',
  tipo:'Tipo de Atividade', inter:'Intervalo de Tempo', st:'Status', bairro:'Bairro', cidade:'Cidade', det:'Detalhe da Atividade',
  seg:'Segmento de Cliente', rep:'Contador Defeito Repetido', r1:'Razão completamento 1', r2:'Razão completamento 2', r3:'Razão completamento 3',
  ctx:'Contexto da Pendência', mot:'Motivo da Pendência', dur:'Duração', desl:'Tempo de Deslocamento', venda:'Data de Venda',
  desig:'Designador', pon:'PON', prio:'Tipo de Prioridade', at:'AT', es:'ES', cto:'ID da CTO', endcto:'Endereço CTO', cabo:'Cabo',
  rede:'Tipo Rede Fibra', cat:'Categorias de Capacidade', bkt:'Cidade para Estatística', slafim:'SLA Fim', login:'Login_Tecnico', dia:'Data Agendada para Execução'
};
const COL_ULTIMA = ['mot'];
const COL_OBRIG = ['tec','st','tipo','dur','pon'];
// bases de apoio (só o que o site usa: celular e placa não são guardados)
const COLS_PONTOS = {ativ:'ATIVIDADE ETA', final:'ATIVIDADE FINAL', grupo:'GRUPO', pu:'PU'};
const COLS_CADASTRO = {prod:'PRODUTO', coord:'COORDENADOR', sup:'SUPERVISOR', mat:'MATR_SAP', nome:'NOME', status:'STATUS', gte:'GERENTE_REGIONAL', emp:'EMPRESA'};

/* ---------- xlsx: lido em fluxo, sem abrir os ~190 MB de uma vez ---------- */
async function abrirZip(file){
  const n = Math.min(file.size, 66000), cauda = new DataView(await file.slice(file.size-n).arrayBuffer());
  let p = -1; for(let i=n-22;i>=0;i--) if(cauda.getUint32(i,true)===0x06054b50){p=i;break}
  if(p<0) throw new Error('O arquivo não é um .xlsx válido');
  const tam=cauda.getUint32(p+12,true), ini=cauda.getUint32(p+16,true);
  const buf=await file.slice(ini,ini+tam).arrayBuffer(), dv=new DataView(buf), arqs=[];
  for(let o=0;o+46<=tam && dv.getUint32(o,true)===0x02014b50;){
    const nl=dv.getUint16(o+28,true), xl=dv.getUint16(o+30,true), cl=dv.getUint16(o+32,true);
    // o sistema grava a hora em UTC no campo comum; a hora certa vem no campo estendido (0x5455)
    let ut=null; for(let e=o+46+nl,f=e+xl;e+4<=f;){const id=dv.getUint16(e,true),t=dv.getUint16(e+2,true); if(id===0x5455&&t>=5&&dv.getUint8(e+4)&1) ut=new Date(dv.getUint32(e+5,true)*1000); e+=4+t}
    arqs.push({ut, nome:new TextDecoder().decode(new Uint8Array(buf,o+46,nl)), met:dv.getUint16(o+10,true), csize:dv.getUint32(o+20,true), off:dv.getUint32(o+42,true)});
    o+=46+nl+xl+cl;
  }
  return arqs;
}
async function fluxo(file,a){
  const c=new DataView(await file.slice(a.off,a.off+30).arrayBuffer());
  const i=a.off+30+c.getUint16(26,true)+c.getUint16(28,true);
  let s=file.slice(i,i+a.csize).stream();
  if(a.met===8) s=s.pipeThrough(new DecompressionStream('deflate-raw'));
  return s.pipeThrough(new TextDecoderStream()).getReader();
}
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
const semEnt = s => s.indexOf('&')<0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(/^#x/i.test(e)?parseInt(e.slice(2),16):+e.slice(1)):(ENT[e]??m));
const textoT = x => { let t=''; for(const m of x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t+=m[1]; return semEnt(t); };

async function lerXlsx(file, andamento, defs=COLS, obrig=COL_OBRIG){
  const arqs=await abrirZip(file);
  const plan=arqs.filter(a=>/(^|\/)sheet\d*\.xml$/i.test(a.nome)).sort((a,b)=>a.nome.localeCompare(b.nome,undefined,{numeric:true}))[0];
  if(!plan) throw new Error('Não encontrei a planilha dentro do arquivo');
  let ss=null; const as=arqs.find(a=>/(^|\/)sharedStrings\.xml$/i.test(a.nome));
  if(as){ const r=await fluxo(file,as); let t=''; for(;;){const {done,value}=await r.read(); if(done)break; t+=value} ss=[...t.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m=>textoT(m[1]||'')); }

  const valor=(attr,x)=>{ if(!x) return ''; if(/t="inlineStr"/.test(attr)) return textoT(x); const m=/<v[^>]*>([\s\S]*?)<\/v>/.exec(x); if(!m) return ''; return /t="s"/.test(attr)&&ss ? (ss[+m[1]]??'') : semEnt(m[1]); };
  const rd=await fluxo(file,plan); let buf='', alvo=null, rows=[], lidas=0;
  const linha=x=>{
    const re=/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let m;
    if(!alvo){
      const cab={}, ult={}; while((m=re.exec(x))){const h=valor(m[2],m[3]).trim(); if(!(h in cab))cab[h]=m[1]; ult[h]=m[1]}
      alvo=new Map(); const falta=[];
      for(const k in defs){const l=(COL_ULTIMA.includes(k)?ult:cab)[defs[k]]; if(l) alvo.set(l,k); else if(obrig.includes(k)) falta.push(defs[k])}
      if(falta.length) throw new Error('Arquivo não reconhecido. Faltam as colunas: '+falta.join(', '));
      return;
    }
    const r={}; for(const k in defs) r[k]='';
    while((m=re.exec(x))){const k=alvo.get(m[1]); if(k!==undefined) r[k]=valor(m[2],m[3]).replace(/\u00a0/g,' ').trim()}
    if(obrig.some(k=>r[k])) rows.push(r);
  };
  for(;;){
    const {done,value}=await rd.read(); if(value) buf+=value;
    let i, de=0; while((i=buf.indexOf('</row>',de))>=0){linha(buf.slice(de,i)); de=i+6; lidas++}
    buf=buf.slice(de); if(andamento) andamento(lidas); if(done) break;
  }
  if(!rows.length) throw new Error('A planilha está sem linhas');
  // hora da extração: vem de dentro do próprio arquivo; se foi salvo de novo pelo Excel, usa a data do arquivo
  let salvo=null; const core=arqs.find(a=>/docProps\/core\.xml$/i.test(a.nome));
  if(core){ const r=await fluxo(file,core); let t=''; for(;;){const {done,value}=await r.read(); if(done)break; t+=value} const m=/<dcterms:modified[^>]*>([^<]+)</.exec(t); if(m&&!isNaN(new Date(m[1]))) salvo=new Date(m[1]); }
  const ref = plan.ut || salvo || new Date(file.lastModified);
  return {rows, ref:ref.getTime()};
}

/* ---------- formato compacto: uma lista de valores distintos por coluna ---------- */
async function gz(txt){ return new Uint8Array(await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
async function ungz(u8){ return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
async function compactar(rows, campos=Object.keys(COLS)){
  const o={v:VERSAO_BASE,n:rows.length,c:{}};
  for(const k of campos){const m=new Map(), i=rows.map(r=>{let x=m.get(r[k]); if(x===undefined){x=m.size;m.set(r[k],x)} return x}); o.c[k]={d:[...m.keys()],i}}
  return gz(JSON.stringify(o));
}
async function descompactar(u8, campos=Object.keys(COLS)){
  const o=JSON.parse(await ungz(u8)), rows=new Array(o.n);
  for(let j=0;j<o.n;j++){const r={}; for(const k of campos){const c=o.c[k]; r[k]=c?c.d[c.i[j]]:''} rows[j]=r}
  return rows;
}

/* ---------- campos calculados (refeitos toda vez que a base abre) ---------- */
const minutos = s => {const m=/^(\d{1,3}):(\d{2})/.exec(s||''); return m?+m[1]*60+ +m[2]:NaN};
function dataHora(s){
  let m=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s||''); if(m) return new Date(+m[1],m[2]-1,+m[3],+m[4],+m[5]);
  m=/^(\d{2})\/(\d{2})\/(\d{2,4})(?:\s+(\d{2}):(\d{2}))?/.exec(s||''); if(!m) return null;
  return new Date(+m[3]<100?2000+ +m[3]:+m[3],m[2]-1,+m[1],+(m[4]||0),+(m[5]||0));
}
function natureza(r){
  if(!r.pon) return 'Atividade interna';
  const c=r.cat, t=r.tipo;
  if(/^Reparo/.test(c)||/^Defeito/.test(t)) return 'Reparo';
  if(/^Desconex/.test(t)) return 'Desconexão';
  if(/^Instala/.test(c)) return 'Instalação';
  if(/^Mudan/.test(c)) return 'Mudança de endereço';
  if(/^Migra/.test(c)) return 'Migração de tecnologia';
  return 'Serviços';
}
/* Gerência: cidades dos clusters ABC e Mogi, iguais às do Projeto Cabista FU. Todo o resto é "Demais". */
const GERENCIAS = {
  'SANTO ANDRE':['ABC','Norte'], 'SAO CAETANO DO SUL':['ABC','Norte'], 'SAO BERNARDO DO CAMPO':['ABC','Sul'], 'DIADEMA':['ABC','Sul'],
  'ARUJA':['Mogi',''], 'BIRITIBA MIRIM':['Mogi',''], 'FERRAZ DE VASCONCELOS':['Mogi',''], 'GUARAREMA':['Mogi',''], 'ITAQUAQUECETUBA':['Mogi',''],
  'MAUA':['Mogi',''], 'MOGI DAS CRUZES':['Mogi',''], 'POA':['Mogi',''], 'RIBEIRAO PIRES':['Mogi',''], 'SUZANO':['Mogi','']
};
const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[-\s]+/g,' ').trim();

/* ---------- bases de apoio: pontuação de PU e cadastro da equipe ---------- */
// manual = o que o gestor preenche na aba Sem cadastro: pontos[atividade]={nome,pu}, tec[id]={nome,login,emp,sup,coord,gte} ou {nome,login,fora:true}
const APOIO = {pontos:null, cad:null, manual:{pontos:{},tec:{}}}; // {ref,arquivo,rows,...}
const nomeN = s => semAcento(String(s||'').replace(/^\d+\s*-\s*/,''));
const ativN = s => semAcento(String(s||'')).replace(/\s*\+\s*/g,'+');
function usarApoio(tipo, d){ // d = {ref,arquivo,rows} ou null
  if(!d){APOIO[tipo]=null;return}
  if(tipo==='pontos'){ d.map=new Map(); for(const r of d.rows){const v=Math.round(parseFloat(String(r.pu).replace(',','.'))*1000)/1000; if(!isFinite(v)) continue; for(const k of [r.final,r.ativ]) if(k) d.map.set(ativN(k),v)} }
  else { d.mat=new Map(); d.nome=new Map(); for(const r of d.rows){ for(const k of ['gte','coord','sup','status','prod','emp']) r[k]=String(r[k]||'').trim().toUpperCase(); r.emp=r.emp||EMPRESA_CADASTRO; if(r.mat) d.mat.set(String(r.mat).trim().toUpperCase(),r); d.nome.set(nomeN(r.nome),r)} }
  APOIO[tipo]=d;
}
const naTabela = t => !APOIO.pontos || APOIO.pontos.map.has(ativN(t));
const temPonto = t => naTabela(t) || !!APOIO.manual.pontos[ativN(t)];
const pontos = t => APOIO.pontos ? (APOIO.pontos.map.get(ativN(t))??APOIO.manual.pontos[ativN(t)]?.pu??0) : 1; // sem a tabela, cada ordem vale 1
const maisVotado = m => {let b='',n=0; for(const [k,q] of m) if(q>n){n=q;b=k} return b};
// liga cada linha ao gerente, coordenador e supervisor do técnico (matrícula SAP ou nome)
function vincular(rows){
  const C=APOIO.cad, H=APOIO.manual.tec, id=new Map(), at=new Map(), mao=new Map();
  // preenchido à mão: vale exatamente o que o gestor escreveu
  for(const k in H) if(!H[k].fora){const s=H[k], v='(não informado)'; mao.set(k,{nome:s.nome,emp:s.emp||v,sup:s.sup||v,coord:s.coord||v,gte:s.gte||v,status:'',prod:'',manual:true})}
  if(C) for(const r of rows) if(!r.fila&&!id.has(r.idt)){const c=(r.login&&C.mat.get(r.login.toUpperCase()))||C.nome.get(nomeN(r.tec)); if(c) id.set(r.idt,c)}
  for(const r of rows){
    const c=r.fila?null:id.get(r.idt)||mao.get(r.idt); r.nc=!r.fila&&!id.has(r.idt)&&!!H[r.idt]?.fora; const v=r.fila?'(na fila)':'(sem cadastro)';
    r.cad=c||null; r.emp=c?c.emp:v; r.gte=c?c.gte:v; r.coord=c?c.coord:v; r.sup=c?c.sup:v;
    r.pts = r.w!==undefined ? r.c*(r.tipo?pontos(r.tipo):1) : r.st==='Concluída'&&!r.interna ? pontos(r.tipo) : 0;
    if(c&&!c.manual&&!r.interna&&(r.ger==='ABC'||r.ger==='Mogi')){const k=r.cidade+'|'+r.at; let m=at.get(k); if(!m)at.set(k,m=new Map()); m.set(c.gte,(m.get(c.gte)||0)+1)}
  }
  // ordem na fila ou de técnico fora do cadastro: vale o gerente que atende aquela AT
  if(C) for(const r of rows) if(!r.cad&&!r.interna){const m=at.get(r.cidade+'|'+r.at); if(m) r.gte=maisVotado(m)}
  return rows;
}

/* Abertura de horário: situação de cada técnico, olhando todas as ordens de cliente dele no dia */
const EM_CURSO = /^(iniciada|suspensa)$/i; // em rota ainda não começou
const NAO_INI = /^(não iniciada|em rota)$/i;
function situacaoTec(os){
  if(!os.length) return 'Sem ordem de cliente';
  if(os.some(r=>r.st==='Concluída')) return 'ok';
  if(os.some(r=>EM_CURSO.test(r.st))) return 'Iniciou, sem baixa';
  if(os.some(r=>r.st==='Não Concluída')) return 'Só não concluída';
  if(os.every(r=>r.st==='Cancelada')) return 'Todas canceladas';
  return 'Não iniciou';
}
/* PU Consolidada: cada dia guarda só o resumo por técnico, região e natureza (não as ordens) */
const CAMPOS_DIA = ['idt','login','tec','es','cidade','at','nat','tipo','c','n','min'];
function resumoPorDia(rows){ // linhas já derivadas -> Map('aaaa-mm-dd' -> linhas resumidas)
  const dias=new Map();
  for(const r of rows){
    if(r.interna||(r.st!=='Concluída'&&r.st!=='Não Concluída')) continue;
    const d=dataHora(r.dia); if(!d) continue;
    const dia=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if(!dias.has(dia)) dias.set(dia,new Map());
    const m=dias.get(dia), k=[r.idt,r.es,r.cidade,r.at,r.tipo].join('|'); let x=m.get(k);
    if(!x) m.set(k,x={idt:r.idt,login:r.login,tec:r.tec,es:r.es,cidade:r.cidade,at:r.at,nat:r.nat,tipo:r.tipo,c:0,n:0,min:0});
    if(r.st==='Concluída'){x.c++; x.min+=r.dmin||0} else x.n++;
  }
  return new Map([...dias].map(([d,m])=>[d,[...m.values()]]));
}
function derivarDia(rows, dia){
  for(const r of rows){const g=GERENCIAS[semAcento(r.cidade)]; r.ger=g?g[0]:'Demais'; r.reg=g?g[1]:''; r.dia=dia; r.w=r.c+r.n}
  return rows;
}
function tecnicosDoDia(rows){
  const m=new Map();
  for(const r of rows){ if(r.fila) continue; let t=m.get(r.idt); if(!t) m.set(r.idt,t={id:r.idt,nome:r.tec,rs:[],todas:[]}); t.todas.push(r); if(!r.interna) t.rs.push(r); }
  for(const t of m.values()) t.sit=situacaoTec(t.rs);
  return m;
}
function derivar(rows, ref){
  for(const r of rows){
    if(r.cid0===undefined) r.cid0=r.cidade;
    if(/^em rota$/i.test(r.st)) r.st='Em rota';
    r.interna = !r.pon;                       // ordem de cliente = tem PON
    r.nat = natureza(r);
    r.fila = /^Bucket/i.test(r.tec);          // ainda na fila, sem técnico
    r.idt = r.idt || r.tec;
    const es=r.es.toUpperCase(), at=r.at.toUpperCase();
    r.es = /^[A-Z]{2,3}$/.test(es)&&!r.interna ? es : '(sem ES)';
    r.at = /^[A-Z]{2}$/.test(at)&&!r.interna ? at : '(sem AT)';
    r.cidade = (!r.interna && r.cidade) || '(sem cidade)';
    const g=GERENCIAS[semAcento(r.cid0)]; r.ger = g?g[0]:r.interna?'':'Demais'; r.reg = g?g[1]:'';
    r.seg = r.seg || '(sem segmento)'; r.rede = r.rede || '(sem rede)';
    r.dmin = minutos(r.dur); r.dsl = minutos(r.desl);
    const h=minutos(r.ini); r.hora = isFinite(h)?Math.floor(h/60):-1;
    // janela: "14 - 16" vira "14:00 - 16:00"
    const j=/^(\d{1,2})(?::(\d{2}))?\s*-\s*(\d{1,2})(?::(\d{2}))?$/.exec(r.jan), p=n=>String(n).padStart(2,'0');
    r.janela = j ? `${p(j[1])}:${j[2]||'00'} - ${p(j[3])}:${j[4]||'00'}` : 'Dia completo';
    let lim=null;
    if(j){const d=dataHora(r.dia); if(d) lim=new Date(d.getFullYear(),d.getMonth(),d.getDate(),+j[3],+(j[4]||0))}
    else lim=dataHora(r.slafim);
    r.vencida = !!lim && lim.getTime()<ref;
    const a=dataHora(r.venda); r.idade = a?Math.max(0,(ref-a.getTime())/864e5):NaN;
    r.repet = +r.rep>0;
    // tempo de execução: Duração de quem executou; na Iniciada a Duração é previsão, então conta do início até a hora da base;
    // Não Iniciada e em rota ainda não executaram: ficam sem tempo
    r.tx = /^(Concluída|Não Concluída|Suspensa)$/.test(r.st) ? r.dmin : NaN; if(r.st==='Iniciada'&&isFinite(h)){const d=dataHora(r.dia); if(d) r.tx=Math.max(0,Math.floor((ref-d.getTime())/6e4)-h)}
  }
  return vincular(rows);
}
const media = v => v.length ? v.reduce((s,x)=>s+x,0)/v.length : NaN;
const hhmm = m => isFinite(m)&&m!==null ? `${Math.floor(Math.round(m)/60)}:${String(Math.round(m)%60).padStart(2,'0')}` : '–';
