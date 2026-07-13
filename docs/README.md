# 📚 Documentação - Inbox Deal Flow

Bem-vindo à documentação do **Inbox Deal Flow**, um CRM multi-tenant com automações e IA.

> **Nota**: Toda documentação foi consolidada nesta pasta. A pasta antiga `doc/` foi integrada aqui.

## 📂 Estrutura da Documentação

### 🏗️ Architecture (Arquitetura do Sistema)
Documentos técnicos sobre a arquitetura e design do sistema.

- [ARQUITETURA_SISTEMA.md](architecture/ARQUITETURA_SISTEMA.md) - Visão geral da arquitetura
- [BANCO_DADOS_ESQUEMA.md](architecture/BANCO_DADOS_ESQUEMA.md) - Schema completo do banco de dados
- [COMPONENTES_ESTRUTURA.md](architecture/COMPONENTES_ESTRUTURA.md) - Estrutura de componentes React
- [CAMPANHAS_ARQUITETURA.md](architecture/CAMPANHAS_ARQUITETURA.md) - Arquitetura do sistema de campanhas
- [CAMPANHAS_BANCO_DADOS.md](architecture/CAMPANHAS_BANCO_DADOS.md) - Schema de campanhas
- [AI_FUNCTION_CALLING_DESIGN.md](architecture/AI_FUNCTION_CALLING_DESIGN.md) - Design do sistema de AI Function Calling

### 🚀 Setup (Configuração Inicial)
Guias de configuração e deployment.

- [AI_SETUP_GUIDE.md](setup/AI_SETUP_GUIDE.md) - Configuração do sistema de IA (OpenAI, Claude, Gemini)
- [EDGE_FUNCTIONS_SETUP.md](setup/EDGE_FUNCTIONS_SETUP.md) - Deploy de Edge Functions no Supabase
- [DEPLOY_AUTOMATIONS.md](setup/DEPLOY_AUTOMATIONS.md) - Deploy do sistema de automações
- [DEPLOY_WEBHOOK_TRIGGER.md](setup/DEPLOY_WEBHOOK_TRIGGER.md) - Configuração de webhooks externos
- [SETUP_TRIGGERS_AUTOMATICOS.md](setup/SETUP_TRIGGERS_AUTOMATICOS.md) - Triggers automáticos de banco de dados
- [APIs_INTEGRACOES.md](setup/APIs_INTEGRACOES.md) - Integração com APIs externas
- [INSTAGRAM_FACEBOOK_SETUP.md](setup/INSTAGRAM_FACEBOOK_SETUP.md) - Conectar Instagram/Facebook
- [INSTAGRAM_OAUTH_SETUP.md](setup/INSTAGRAM_OAUTH_SETUP.md) - OAuth do Instagram
- [META_APP_SETUP_GUIDE.md](setup/META_APP_SETUP_GUIDE.md) - Configuração do app Meta para WhatsApp Cloud API (Embedded Signup, webhook, templates)

### 📖 Guides (Guias de Uso)
Tutoriais e documentação de funcionalidades.

- [AUTOMATION_SYSTEM.md](guides/AUTOMATION_SYSTEM.md) - Guia completo do sistema de automações visual
- [SYSTEM_TOOLS_MANAGEMENT.md](guides/SYSTEM_TOOLS_MANAGEMENT.md) - Gerenciar AI system tools globais (super_admin)
- [CUSTOM_TOOLS_OUTPUT_BUILDER.md](guides/CUSTOM_TOOLS_OUTPUT_BUILDER.md) - Definir contrato de output (schema + template) em custom tools (fase 49)
- [GUPSHUP_INTEGRATION.md](guides/GUPSHUP_INTEGRATION.md) - Onboarding ponta-a-ponta WhatsApp via Gupshup BSP (fase 51)
- [BROWSER_AUTOMATION.md](guides/BROWSER_AUTOMATION.md) - Automação de navegador com Playwright
- [CAMPANHAS_FLUXOS.md](guides/CAMPANHAS_FLUXOS.md) - Fluxos de trabalho de campanhas
- [SISTEMA_CAMPANHAS.md](guides/SISTEMA_CAMPANHAS.md) - Sistema de campanhas completo
- [DOCUMENTACAO_TECNICA.md](guides/DOCUMENTACAO_TECNICA.md) - Documentação técnica geral

### 🔧 Troubleshooting (Resolução de Problemas)
Soluções para problemas comuns.

- [CONTACT_CREATION.md](troubleshooting/CONTACT_CREATION.md) - Problemas com criação de contatos
- [AI_MESSAGES.md](troubleshooting/AI_MESSAGES.md) - Problemas com mensagens da IA
- [DEBUG_UAZAPI.md](troubleshooting/DEBUG_UAZAPI.md) - Debug de integração UAZApi
- [TROUBLESHOOTING_UAZAPI.md](troubleshooting/TROUBLESHOOTING_UAZAPI.md) - Troubleshooting UAZApi

### 🏗️ Standalone / Instância dedicada (Fase 91)
Como subir uma instância nova e isolada do Inbox Deal Flow (banco, functions e frontend próprios), do zero até o smoke test.

- [INSTALL.md](../INSTALL.md) - Passo a passo completo de instalação (raiz do repo): projeto Supabase → baseline → secrets → bootstrap → frontend → smoke test
- [standalone/BASELINE.md](standalone/BASELINE.md) - Baseline de schema squashed (pg_dump), como foi gerado e a convenção go-forward de migrations
- [standalone/CRON_JOBS.md](standalone/CRON_JOBS.md) - Inventário dos 31 pg_cron jobs e os mecanismos reais de credencial (`app_config_internal`, Vault, GUC legado)
- [standalone/FLAGS.md](standalone/FLAGS.md) - Perfil de feature flags de uma instância standalone (todas OFF por default) e o que não é flag (admin suite, reseller, Asaas)
- [../scripts/standalone/](../scripts/standalone/) - Scripts de instalação: `gen-baseline.sh`, `replay-test.sh`, `deploy-instance.sh`, `bootstrap-org.sql`, `bootstrap-instance.mjs`, `verify-instance.sql`

### 📦 Archive (Arquivos Históricos)
Documentos de implementação, changelogs e status reports anteriores. Mantidos para referência histórica.

**Changelogs:**
- CHANGELOG_PERMISSIONS.md
- CHANGELOG_PIPELINES.md

**Implementações:**
- CUSTOMER_PROFILE_IMPLEMENTATION.md
- IMPLEMENTATION_SUMMARY.md
- LEAD_CREATION_MODE.md

**Multi-tenant & Session:**
- FIX_SESSION_VARIABLE_STABILITY.md
- IMPLEMENTACAO_SESSION_VARIABLE.md
- SOLUCAO_SESSION_VARIABLE_NULL.md
- INVESTIGACAO_COMPLETA_MULTI_TENANT.md
- PLANO_CORRECAO_MULTI_TENANT.md
- PLANO_SISTEMA_ORGANIZACOES.md

**Painel Admin:**
- PAINEL_ADMIN_MASTER.md
- RESUMO_PAINEL_ADMIN.md
- SETUP_PAINEL_ADMIN.md

**Campanhas (histórico):**
- CAMPANHAS_INDEX.md
- CAMPANHAS_APIS.md

**IA (histórico):**
- AICONFIG_INTEGRATION_PATCH.md
- AI_API_VALIDATION_REPORT.md
- AI_FUNCTION_CALLING_IMPLEMENTATION_STATUS.md
- AI_IMPLEMENTATION_STATUS.md
- AI_TEST_AND_MODELS_IMPLEMENTATION.md

**Fase 1 (histórico):**
- FASE1_IMPLEMENTACAO_COMPLETA.md
- FRONTEND_FASE1_COMPLETO.md
- FRONTEND_AI_PAGES_COMPLETED.md
- PLANO_IMPLEMENTACAO_FASE1.md
- INSTRUCOES_IMPLEMENTACAO.md

**Outros:**
- DEPLOY_SIMPLES.md
- QUICK_START_AI.md
- GUIA_RAPIDO_TESTE.md
- GUIA_TESTES_FASE1.md
- PROXIMOS_PASSOS_AI_TOOLS.md
- RESUMO_IMPLEMENTACAO_AI.md

---

## 🎯 Início Rápido

### Para Desenvolvedores
1. Leia o [CLAUDE.md](../CLAUDE.md) na raiz do projeto (visão geral completa)
2. Revise a arquitetura: [ARQUITETURA_SISTEMA.md](architecture/ARQUITETURA_SISTEMA.md)
3. Configure Edge Functions: [EDGE_FUNCTIONS_SETUP.md](setup/EDGE_FUNCTIONS_SETUP.md)
4. Configure IA (se necessário): [AI_SETUP_GUIDE.md](setup/AI_SETUP_GUIDE.md)

### Para Usar Automações
1. Leia o guia: [AUTOMATION_SYSTEM.md](guides/AUTOMATION_SYSTEM.md)
2. Deploy: [DEPLOY_AUTOMATIONS.md](setup/DEPLOY_AUTOMATIONS.md)

### Para Campanhas
1. Leia o guia: [SISTEMA_CAMPANHAS.md](guides/SISTEMA_CAMPANHAS.md)
2. Entenda os fluxos: [CAMPANHAS_FLUXOS.md](guides/CAMPANHAS_FLUXOS.md)

---

## 📊 Estatísticas da Documentação

- **Architecture**: 6 documentos (arquitetura técnica)
- **Setup**: 8 documentos (configuração e deployment)
- **Guides**: 5 documentos (tutoriais de uso)
- **Troubleshooting**: 4 documentos (resolução de problemas)
- **Archive**: 37+ documentos (histórico)

**Total**: ~60 documentos organizados

---

## 📝 Convenções

- **Architecture**: Design técnico e estrutura do sistema
- **Setup**: Configuração inicial, deployment e integrações
- **Guides**: Tutoriais, guias de uso e documentação de features
- **Troubleshooting**: Soluções para problemas comuns e debug
- **Archive**: Documentos históricos (não deletar, mas não priorizar)

---

## 🔗 Links Úteis

- **CLAUDE.md**: [Visão geral completa do projeto](../CLAUDE.md)
- **Supabase Dashboard**: https://supabase.com/dashboard/project/YOUR_PROJECT_REF
- **Scripts SQL**: [../scripts/database/](../scripts/database/)
- **Scripts de Teste**: [../scripts/test/](../scripts/test/)

---

## 🗂️ Migração da pasta `doc/`

Esta documentação foi consolidada a partir de duas pastas (`doc/` e `docs/`). Todos os documentos da pasta antiga `doc/` foram integrados aqui seguindo a nova estrutura organizacional.

**Data da consolidação**: 2025-10-25

---

**Última atualização**: 2025-10-25 (Consolidação completa doc/ + docs/)
