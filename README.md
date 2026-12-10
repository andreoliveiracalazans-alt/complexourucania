# Lote 14 · Vigilância em Saúde Ambiental
## Clínica da Família Lenice Maria Monteiro Coelho — CAP 5.3 · Santa Cruz · RJ

Página de apoio da equipe do Lote 14: boletins de campo, requerimentos e calendário epidemiológico 2026 para download.

---

### Como hospedar no GitHub Pages

1. Crie um repositório no GitHub (ex.: `lote14-vsa`)
2. Faça upload de **todos** estes arquivos (incluindo a pasta `assets/`)
3. Vá em **Settings → Pages → Deploy from branch → main → / (root)**
4. Aguarde ~1 minuto. Acesse em: `https://seu-usuario.github.io/lote14-vsa/`

#### Via linha de comando (opcional)
```bash
git init
git add .
git commit -m "Lote 14 – publicação inicial"
git remote add origin https://github.com/SEU-USUARIO/lote14-vsa.git
git push -u origin main
```

---

### Estrutura de pastas

```
/
├── index.html
├── css/style.css
├── js/script.js
├── .nojekyll
└── assets/
    └── docs/       ← 12 PDFs para download
```

---

> Página de uso interno. Não tem vínculo oficial com a Prefeitura do Rio.

---

### Sistema FAD-07 e SVS na Rua (Supabase)

- `app.html` — sistema com login por matrícula: FAD-07 semanal (segunda a sexta + EXTRA), SVS na Rua (quintas-feiras), consolidado do supervisor (por agente, por clínica e total) e menu do administrador.
- `js/app.js`, `js/datas.js`, `css/app.css` — código do sistema. `js/config.js` — endereço e chave pública do Supabase.
- `js/vendor/supabase.js` — biblioteca supabase-js v2.120.0 (licença MIT, `js/vendor/supabase-LICENSE.txt`).
- Banco: projeto Supabase `complexo-urucania` (tabelas `clinicas`, `agentes`, `perfis`, `supervisor_clinicas`, `justificativas`, `fad7_semanas`, `fad7_dias`, `svs_acoes`, `svs_lancamentos`, `svs_indicadores`), com regras de acesso por papel (admin, supervisor, agente). Logins são criados pela função `admin-usuarios`.
