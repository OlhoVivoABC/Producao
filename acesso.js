/* Login, liberação de acesso e guarda da base.
   nuvem     = Firebase configurado (uso normal)
   local     = aberto do próprio computador sem Firebase: só para conferir as telas, sem login
   semconfig = publicado sem configurar: não abre nada */
const MODO = firebaseConfig.apiKey && firebaseConfig.projectId ? 'nuvem'
  : (location.protocol==='file:' || ['localhost','127.0.0.1'].includes(location.hostname)) ? 'local' : 'semconfig';
let auth=null, db=null;
if(MODO==='nuvem'){ firebase.initializeApp(firebaseConfig); auth=firebase.auth(); db=firebase.firestore(); auth.languageCode='pt-BR'; }

const Acesso = {
  nome:'', _off:null,
  // chama cb({estado, user, gestor}) sempre que a situação muda
  // estados: fora, verificar, pendente, recusado, liberado, semconfig, erro
  observar(cb){
    if(MODO==='local') return cb({estado:'liberado',gestor:true,user:null});
    if(MODO==='semconfig') return cb({estado:'semconfig'});
    auth.onAuthStateChanged(u=>this._situacao(u,cb));
    this._cb=cb;
  },
  async _situacao(u,cb){
    if(this._off){this._off();this._off=null}
    if(!u){ this.limparMinhas(); return cb({estado:'fora'}); }
    if(u.email.toLowerCase()===EMAIL_GESTOR.toLowerCase()){
      if(!u.emailVerified) return cb({estado:'verificar',user:u});
      await u.getIdToken(true).catch(()=>{});
      return cb({estado:'liberado',gestor:true,user:u});
    }
    const ref=db.collection('usuarios').doc(u.uid);
    try{
      if(u.emailVerified) await u.getIdToken(true);
      const d=await ref.get();
      if(!d.exists) await ref.set({nome:(this.nome||u.email.split('@')[0]).slice(0,80),email:u.email,status:'pendente',emailConfirmado:!!u.emailVerified,criadoEm:firebase.firestore.FieldValue.serverTimestamp()});
      else if(u.emailVerified && !d.data().emailConfirmado) await ref.update({emailConfirmado:true});
    }catch(e){ return cb({estado:'erro',user:u,erro:e}); }
    if(auth.currentUser!==u) return;
    this._off=ref.onSnapshot(d=>{
      const s=d.exists?d.data().status:'recusado'; if(s!=='liberado') this.limparMinhas();
      cb({estado:['liberado','pendente'].includes(s)?s:'recusado',gestor:false,user:u,dados:d.data()});
    },e=>cb({estado:'erro',user:u,erro:e}));
  },
  entrar:(email,senha)=>auth.signInWithEmailAndPassword(email,senha),
  async cadastrar(nome,email,senha){ this.nome=nome; const c=await auth.createUserWithEmailAndPassword(email,senha); await c.user.sendEmailVerification().catch(()=>{}); },
  async conferirEmail(){ const u=auth.currentUser; await u.reload(); if(auth.currentUser.emailVerified){await this._situacao(auth.currentUser,this._cb);return true} return false },
  reenviar:()=>auth.currentUser.sendEmailVerification(),
  esqueci:email=>auth.sendPasswordResetEmail(email),
  sair:()=>MODO==='nuvem'?auth.signOut():Promise.resolve(),

  /* ---------- gestor ---------- */
  usuarios:(cb,err)=>db.collection('usuarios').onSnapshot(s=>cb(s.docs.map(d=>({uid:d.id,...d.data()}))),err),
  decidir:(uid,status)=>db.collection('usuarios').doc(uid).update({status,decididoEm:firebase.firestore.FieldValue.serverTimestamp()}),

  /* ---------- base pessoal: fica só neste navegador, some ao sair ou perder o acesso ---------- */
  _minha:()=>'minha_'+(auth&&auth.currentUser?auth.currentUser.uid:'local'),
  lerMinha(){ return idb('get',null,this._minha()).then(x=>x||null).catch(()=>null) },
  gravarMinha(meta,bytes){ return idb('put',{meta,bytes},this._minha()) },
  limparMinhas:()=>idb('limpar').catch(()=>{}),

  /* ---------- base ---------- */
  observarBase(cb,err){ // meta da base atual, ou null
    if(MODO==='local') return idb('get').then(x=>cb(x?x.meta:null)).catch(()=>cb(null));
    return db.collection('painel').doc('atual').onSnapshot(d=>cb(d.exists?d.data():null),err);
  },
  async lerBase(meta){
    if(MODO==='local') return (await idb('get')).bytes;
    const ds=await Promise.all(Array.from({length:meta.partes},(_,i)=>db.collection('bases').doc(meta.id).collection('partes').doc(String(i)).get()));
    if(ds.some(d=>!d.exists)) throw new Error('A base está sendo trocada, tente de novo em instantes');
    const ps=ds.map(d=>d.data().b.toUint8Array()), t=new Uint8Array(ps.reduce((s,p)=>s+p.length,0)); let o=0; for(const p of ps){t.set(p,o);o+=p.length}
    return t;
  },
  async gravarBase(bytes,meta,andamento){
    if(MODO==='local') return idb('put',{meta:{...meta,id:'local',partes:1},bytes});
    const TAM=900000, id=db.collection('bases').doc().id, partes=Math.ceil(bytes.length/TAM), col=i=>db.collection('bases').doc(i).collection('partes');
    const ant=await db.collection('painel').doc('atual').get();
    for(let i=0;i<partes;i++){ if(andamento) andamento(i+1,partes); await col(id).doc(String(i)).set({b:firebase.firestore.Blob.fromUint8Array(bytes.slice(i*TAM,(i+1)*TAM))}); }
    // só aponta para a base nova depois que ela subiu inteira; a antiga sai em seguida
    await db.collection('painel').doc('atual').set({...meta,id,partes});
    if(ant.exists) for(let i=0;i<ant.data().partes;i++) await col(ant.data().id).doc(String(i)).delete().catch(()=>{});
  },

  /* ---------- bases de apoio: painel/apoio_pontos e painel/apoio_cad ---------- */
  observarApoio(tipo,cb,err){
    if(MODO==='local') return idb('get',null,'apoio_'+tipo).then(x=>cb(x||null)).catch(()=>cb(null));
    return db.collection('painel').doc('apoio_'+tipo).onSnapshot(d=>{if(!d.exists)return cb(null);const x=d.data();cb({...x,bytes:x.b.toUint8Array(),b:null})},err);
  },
  async gravarApoio(tipo,meta,bytes){
    if(MODO==='local') return idb('put',{...meta,bytes},'apoio_'+tipo);
    await db.collection('painel').doc('apoio_'+tipo).set({...meta,b:firebase.firestore.Blob.fromUint8Array(bytes)});
  },
  email:()=>MODO==='nuvem'&&auth.currentUser?auth.currentUser.email:'',
  async excluirApoio(tipo){
    if(MODO==='local') return idb('del',null,'apoio_'+tipo);
    await db.collection('painel').doc('apoio_'+tipo).delete();
  },
  observarManual(cb,err){
    if(MODO==='local') return idb('get',null,'apoio_manual').then(x=>cb(x||null)).catch(()=>cb(null));
    return db.collection('painel').doc('apoio_manual').onSnapshot(d=>cb(d.exists?d.data().json:null),err);
  },
  async gravarManual(json){
    if(MODO==='local') return idb('put',json,'apoio_manual');
    await db.collection('painel').doc('apoio_manual').set({json});
  },
  async gravarResumo(resumo){
    if(MODO==='local'){const x=await idb('get'); if(x){x.meta.resumo=resumo; await idb('put',x)} return}
    await db.collection('painel').doc('atual').update({resumo});
  },

  /* ---------- PU Consolidada: um documento por dia em painel/pu_aaaa-mm-dd ---------- */
  observarDias(cb,err){
    if(MODO==='local'){ this._dias=()=>idb('dias').then(cb).catch(()=>cb([])); return this._dias(); }
    const id=firebase.firestore.FieldPath.documentId();
    return db.collection('painel').where(id,'>=','pu_').where(id,'<','pu_~').onSnapshot(s=>cb(s.docs.map(d=>{const x=d.data();return {...x,bytes:x.b.toUint8Array(),b:null}})),err);
  },
  async gravarDia(meta,bytes){
    if(bytes.length>950000) throw new Error('O resumo deste dia ficou grande demais para o banco');
    if(MODO==='local'){ await idb('put',{...meta,bytes},'pu_'+meta.dia); return this._dias&&this._dias(); }
    await db.collection('painel').doc('pu_'+meta.dia).set({...meta,b:firebase.firestore.Blob.fromUint8Array(bytes)});
  },
  async excluirDia(dia){
    if(MODO==='local'){ await idb('del',null,'pu_'+dia); return this._dias&&this._dias(); }
    await db.collection('painel').doc('pu_'+dia).delete();
  }
};
function idb(op,val,chave='atual'){ return new Promise((ok,er)=>{ const q=indexedDB.open('atividades_dia',1);
  q.onupgradeneeded=()=>q.result.createObjectStore('b'); q.onerror=()=>er(q.error);
  q.onsuccess=()=>{const t=q.result.transaction('b',op==='get'||op==='dias'?'readonly':'readwrite').objectStore('b'),
    r=op==='get'?t.get(chave):op==='dias'?t.getAll(IDBKeyRange.bound('pu_','pu_~')):op==='del'?t.delete(chave):op==='limpar'?t.delete(IDBKeyRange.bound('minha_','minha_~')):t.put(val,chave); r.onsuccess=()=>ok(r.result); r.onerror=()=>er(r.error)}; }); }

function erroPt(e){
  return ({'auth/invalid-email':'E-mail inválido.','auth/email-already-in-use':'Este e-mail já tem cadastro. Use "Entrar".','auth/weak-password':'A senha precisa ter pelo menos 6 caracteres.',
    'auth/password-does-not-meet-requirements':'A senha não atende às regras de segurança do site.',
    'auth/invalid-credential':'E-mail ou senha incorretos.','auth/invalid-login-credentials':'E-mail ou senha incorretos.','auth/wrong-password':'E-mail ou senha incorretos.','auth/user-not-found':'E-mail ou senha incorretos.',
    'auth/too-many-requests':'Muitas tentativas. Aguarde alguns minutos.','auth/network-request-failed':'Sem conexão com o servidor de login.','auth/operation-not-allowed':'O login por e-mail e senha ainda não foi ativado no Firebase.',
    'auth/user-disabled':'Este acesso foi desativado.','permission-denied':'Sem permissão. Confira se as regras do firestore.rules foram publicadas.','resource-exhausted':'Limite diário gratuito do Firebase atingido.'})[e&&e.code] || (e&&e.message) || 'Algo deu errado.';
}
