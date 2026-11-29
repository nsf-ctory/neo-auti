# NEXTSTEPS — governança, organização e continuidade

> Registro de investigação de governança e continuidade institucional (separado do roadmap técnico de produto e runtime). Não é decisão arquitetural nem autorização para migração, deploy ou alteração de permissões.

## Contexto

O workspace local mantém projetos sob a estrutura `Chat-as-a-Protocol`, cujo acesso administrativo original encontra-se temporariamente indisponível. O repositório da Auti. opera hoje em `nsf-ctory/neo-auti` e a aplicação pública está ativa em `https://auti.neoprotocol.space/`.

A pergunta não é apenas onde hospedar código: **quais garantias, responsabilidades e mecanismos de colaboração uma organização pode fornecer para que um projeto continue existindo sem depender de uma única identidade?**

## Prompt para Dev Agent — auditoria read-only

Atue como arquiteto de governança open-source e continuidade operacional. Investigue **somente com leitura**, sem executar migrações, convites, alterações de settings, criação de tokens, publicação ou mudanças de código.

1. **Inventário verificável:** identifique os repositórios locais relacionados ao NEØ Protocol e `Chat-as-a-Protocol`, remotes atuais, branches, documentação de governança e dependências entre organizações. A inspeção de repositórios irmãos exige que o diretório-pai (`Chat-as-a-Protocol/`) esteja aberto no workspace; se o escopo estiver restrito a `neo-auti/`, limite a verificação a este repositório e registre os demais como fora de escopo. Diferencie o que está comprovado localmente do que exige acesso administrativo remoto, sem presumir que a cópia local inclua issues, PRs, releases, packages, Actions secrets, configurações ou histórico de membros.
2. **Capacidades da organização:** avalie o que uma organização GitHub acrescenta à mera hospedagem de um repositório: papéis e ownership, equipes, permissões, colaboração externa, proteção de branches, regras de contribuição, discussões, projetos, Actions, packages, security advisories e transferência de manutenção. Diferencie funcionalidades disponíveis no plano aplicável daquelas que exigem plano pago ou configuração específica.
3. **Continuidade e dependência institucional:** analise concentração de controle em uma conta, sucessão de mantenedores, dependência de domínios/identidades, propriedade intelectual, backups exportáveis e portabilidade. Compare manter `nsf-ctory`, retomar `Chat-as-a-Protocol` ou estabelecer governança independente. Não recomende migração sem evidências.
4. **Colaboração:** proponha um modelo mínimo e de baixo custo para mantenedores, contributors e parceiros: `README`, `CONTRIBUTING`, `CODEOWNERS`, `SECURITY`, `GOVERNANCE`, licença, decisões técnicas e processo de revisão. Verifique quais arquivos já existem antes de sugerir novos.
5. **Riscos e oportunidades:** registre riscos de disponibilidade, governança, lock-in, custos, reputação, titularidade e perda de contexto, com evidências e incertezas. Identifique oportunidades concretas de contribuição e sustentabilidade sem presumir apoio institucional ou financiamento.

### Entregável

Produza um relatório curto com:

- **Fatos confirmados**, incluindo caminho local, arquivo e evidência;
- **Não verificável no momento**, especialmente configurações e ativos dependentes de acesso administrativo remoto indisponível;
- **Comparação de alternativas** (continuar em `nsf-ctory`, retomar `Chat-as-a-Protocol` ou reorganizar), com custos conhecidos versus custos a confirmar;
- **Três ações reversíveis prioritárias** e **decisões que exigem aprovação do criador**.

### Restrições

- Somente leitura; não tocar em produção, Railway, DNS, credenciais ou organizações.
- Não pedir nem expor tokens, chaves, incidentes de conta ou dados privados.
- Não assumir prazos nem que o acesso administrativo original será restaurado.
- Não introduzir persistência em banco de dados, memória, regex, agentes adicionais ou novos serviços na aplicação Auti. (o código da aplicação não implementa DB, independentemente de recursos provisionados na hospedagem).
- Priorizar custo zero/baixo, portabilidade, transparência e continuidade.
- Manter esta investigação separada da operação de voz e do runtime Gemini Live em produção.
