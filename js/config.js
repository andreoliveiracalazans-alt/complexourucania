/* Complexo Urucânia · configuração do Supabase
   A chave abaixo é a chave PÚBLICA (publishable). A segurança dos dados
   é garantida pelas regras de acesso (RLS) configuradas no banco. */
window.URUCANIA_CONFIG = {
  supabaseUrl: "https://erxeqrlcqjjcwmcwgybe.supabase.co",
  supabaseKey: "sb_publishable_xHdy0zJDkPQE8iJTX1fN4g_KSS9br2H",
  dominioLogin: "login.complexourucania.local",
  // CAPTCHA "não sou um robô" (Cloudflare Turnstile): cole aqui a chave do site (Site Key).
  // Vazio = sem CAPTCHA. Só ative o CAPTCHA no Supabase depois de colocar a chave aqui.
  turnstileSiteKey: ""
};
