/* ============================================================
   ÚNICO ARQUIVO QUE VOCÊ PRECISA EDITAR
   Cole aqui os dados do seu projeto Firebase (passo 4 do LEIA-ME).
   Estes valores são públicos por natureza: quem protege os dados
   são as regras do arquivo firestore.rules.
   ============================================================ */
const firebaseConfig = {
  apiKey: "AIzaSyAk50_Tia_LnL3J_-cT5XhPVcdNb-ARAzI",
  authDomain: "producao-sp.firebaseapp.com",
  projectId: "producao-sp",
  storageBucket: "producao-sp.firebasestorage.app",
  messagingSenderId: "494837219843",
  appId: "1:494837219843:web:739f3519fda3bac5e3c436"
};

// E-mail do gestor: carrega a base e libera os acessos.
// Se trocar aqui, troque também no firestore.rules.
const EMAIL_GESTOR = "olhovivoabcmogi@gmail.com";

// Nome do site
const NOME_SITE = "Gestão de Produção Vivo";
// Empresa dos técnicos da planilha ABERTURA DE HORÁRIO.
// Se um dia a planilha tiver a coluna EMPRESA, vale o que estiver nela.
const EMPRESA_CADASTRO = "ICOMON";

const NOME_REGIONAL = "Regional São Paulo Capital";
