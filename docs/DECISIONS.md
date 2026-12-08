# Decisões de arquitetura (ADRs)

Formato curto: **contexto → decisão → consequência**.

## ADR-001 — Validação de DTO com zod (não class-validator)

- **Contexto:** a API, os formulários do front e a saída estruturada da IA precisam das mesmas regras.
- **Decisão:** os schemas zod de `packages/shared` são a única fonte de verdade. A API usa um `ZodValidationPipe` próprio e gera o Swagger a partir dos mesmos schemas (`z.toJSONSchema`). Um pipe de ~10 linhas evita mais uma dependência (`nestjs-zod`) entre o zod 4 e o Nest.
- **Consequência:** nenhuma regra duplicada; sem decorators de `class-validator` nos DTOs.

## ADR-002 — Modelo de tempo

- **Contexto:** compromissos são recorrentes ("toda segunda 08:00"), blocos de rotina são instantes.
- **Decisão:** blocos são guardados em UTC (`timestamptz`). Compromissos fixos guardam `daysOfWeek` (0 = domingo … 6 = sábado) + `startTime`/`endTime` em `"HH:mm"` no fuso do usuário (`Preferences.timezone`, padrão `America/Manaus`). Toda alocação cai numa grade de **15 minutos**. As conversões ficam em `packages/shared/src/time.ts` (`date-fns` + `@date-fns/tz`).
- **Consequência:** trocar de fuso não exige migrar dados; durações são sempre múltiplas de 15.

## ADR-003 — Jobs de IA in-process com estado no banco

- **Contexto:** estimar tarefa e gerar rotina são assíncronos; fila/Redis está fora do escopo do MVP.
- **Decisão:** os endpoints respondem imediatamente e o trabalho roda no processo da API. O estado fica em `Task.estimationStatus` e `Routine.status` (`PENDING | READY/DONE | FAILED`); o front faz polling com TanStack Query.
- **Consequência:** um restart da API interrompe jobs em andamento — no boot, itens `PENDING` órfãos são reprocessados (estimativas) ou marcados como `FAILED` (rotinas). Evolução natural: fila persistente.

## ADR-004 — Rotina versionada

- **Decisão:** cada geração/replanejamento/restauração cria uma `Routine` (versão) com seus `RoutineBlock`s; só uma é `active`. Ajustes manuais alteram a versão ativa e marcam o bloco como `locked`. Restaurar copia os blocos de uma versão antiga para uma nova versão, descartando os que conflitam com o estado atual. O `diffSummary` (adicionados/removidos/movidos) é calculado de forma determinística contra a versão anterior.
- **Consequência:** histórico imutável e restauração segura.

## ADR-005 — A IA propõe, o backend valida

- **Nota:** a regra "tudo ou nada por tarefa" foi relaxada pelo ADR-028 (alocação parcial); o resto segue válido.
- **Decisão:** pipeline `janelas livres (determinístico) → LLM → validador`. Se a resposta for inválida: 1 retry com o modelo de retry e a lista de erros. Depois disso, as alocações válidas são mantidas **por tarefa** (somente quando o total alocado é exatamente o estimado) e o restante é completado pelo heurístico (ordenar por deadline/prioridade/complexidade, first-fit). Erro de provedor (429 após 3 tentativas com backoff + jitter, timeout, chave ausente) → heurístico puro. `Routine.source` registra `AI | AI_REPAIRED | HEURISTIC` e o front sinaliza "rotina gerada sem IA".
- **Consequência:** o app nunca fica sem rotina e nenhuma alocação inválida é persistida.

## ADR-006 — Tarefas impossíveis não são alocadas

- **Status:** substituído em parte pelo [ADR-028](#adr-028--tarefa-que-não-cabe-inteira-é-alocada-em-parte-e-sinalizada-nunca-descartada): só ficam fora tarefas sem nenhum horário utilizável; as que cabem em parte são alocadas e sinalizadas.
- **Decisão:** tarefa que não cabe antes do deadline (ou é maior que o bloco máximo e não é divisível) não é agendada depois do prazo; entra em `Routine.unscheduled` com o motivo e a UI avisa.

## ADR-007 — Override manual da estimativa

- **Decisão:** `Task.estimationSource` = `AI | MANUAL | HEURISTIC`. Valores definidos pelo usuário nunca são sobrescritos por uma re-estimativa. O resultado de `estimateTask` é cacheado em `EstimateCache` por `sha256(título + descrição + prioridade)`.

## ADR-008 — Versões fixadas por compatibilidade

- **NestJS 11 (linha `legacy`, mantida):** o NestJS 12 é ESM-only e seu template usa Vitest; como o requisito é Jest na API, a linha 11 (CommonJS) é o caminho estável com Jest + ts-jest.
- **Prisma 6.x:** é a major que mantém `url`/`directUrl` no `schema.prisma` (requisito para a troca para Supabase).
- **TypeScript 6.0:** `typescript-eslint` e `@nestjs/swagger` ainda não aceitam TS 7.
- **`@dnd-kit/core` 6:** API estável (a nova `@dnd-kit/react` ainda é 0.x).

## ADR-009 — `packages/shared` compilado em ESM + CJS

- **Decisão:** build com `tsup` gerando os dois formatos, para ser consumido pelo Nest (CommonJS) e pelo Next (ESM) sem transpilar em cada app.

## ADR-010 — Motion e drag & drop

- **Decisão:** `motion` para molas (criticamente amortecidas por padrão; leve bounce apenas ao soltar um arrasto ou em sheets) e `@dnd-kit` para arrastar/redimensionar. `prefers-reduced-motion`, `prefers-reduced-transparency` e `prefers-contrast` são tratados nos tokens e primitivos de UI.

## ADR-011 — Server Components como casca, dados buscados no cliente

- **Contexto:** a API é um serviço separado, com URL pública (navegador) diferente da interna (rede do Docker), e quase toda tela é interativa.
- **Decisão:** `layout`, páginas, shell e metadados são Server Components; cada página rende **um** componente cliente de tela. Os dados são buscados no cliente com TanStack Query (cache, polling dos jobs de IA, optimistic updates).
- **Consequência:** sem pré-renderização de dados no servidor (aceitável para um app pessoal atrás de login). Evolução: prefetch + `HydrationBoundary` com uma URL interna da API.

## ADR-012 — Semana de segunda a domingo

- **Decisão:** a rotina "da semana" cobre segunda → domingo (`startOfWeek` em `packages/shared`), que é como a semana de trabalho/estudo é planejada.

## ADR-013 — O que sobrevive a um replanejamento

- **Decisão:** blocos concluídos sempre ficam; um bloco em andamento fica; blocos não concluídos no passado são descartados (o tempo deles é replanejado); blocos futuros ficam se estiverem travados ou fora do período planejado; o resto é regenerado. Os minutos a alocar de cada tarefa são `estimado − já coberto pelos blocos mantidos`.
- **Restauração:** blocos concluídos voltam como estavam; blocos não concluídos só voltam se ainda forem válidos hoje (futuro, sem conflito, antes do prazo, tarefa ainda aberta). A quantidade descartada aparece no aviso da nova versão.

## ADR-014 — Ajuste manual: só conflitos reais bloqueiam

- **Decisão:** ao mover/redimensionar, valem as regras duras (compromissos, almoço, outros blocos, janela diária, prazo, bloco máximo, passado). O intervalo mínimo entre blocos e o total estimado da tarefa são critérios do planejador, não travas para o usuário. A mesma função `checkPlacement` roda no front (feedback durante o arrasto) e na API (fonte da verdade).
- **Teclado:** como alternativa acessível ao arrasto, os detalhes do bloco têm um formulário de dia/início/fim com a mesma validação.

## ADR-015 — Estimativa sem IA em vez de erro

- **Decisão:** se a IA estiver indisponível ao estimar uma tarefa (sem chave, 429 após as tentativas, resposta inválida após o retry), a tarefa recebe uma estimativa heurística marcada como `HEURISTIC` ("Estimativa sem IA"), com opção de pedir de novo ou ajustar manualmente. `FAILED` fica reservado a erros inesperados.
- **Motivo:** sem estimativa a tarefa não pode ser planejada; o app precisa funcionar de ponta a ponta mesmo sem chave de API.

## ADR-016 — Blocos de pelo menos 30 minutos

- **Contexto:** em uso real apareceram blocos de 15 min. Todos vinham do heurístico: quando a passada de "pedaços ≥ 30 min" não fechava a tarefa, ele refazia a tarefa **inteira** com pedaços de 15, e compromissos em horários quebrados (08:15, 18:15) criavam janelas de 15 min que alimentavam isso.
- **Decisão:** ao dividir uma tarefa, o heurístico (1) usa pedaços ≥ 30 min; (2) encurta um bloco em vez de deixar uma sobra menor que 30 (90 + 15 vira 75 + 30); (3) só para os minutos que ainda não couberem, estica o bloco encurtado e então usa pedaços de 15. Blocos colados da mesma tarefa são fundidos se couberem num bloco de foco. No validador, uma proposta da IA com bloco < 30 min ao lado de outros blocos da mesma tarefa é rejeitada (`FRAGMENTED`) e a tarefa vai para o heurístico.
- **Consequência:** um bloco de 15 min só existe quando a tarefa inteira tem 15 min ou quando é o único jeito de ela caber antes do prazo. Ajustes manuais continuam livres.

## ADR-017 — Erros 5xx da IA são re-tentados

- **Contexto:** nos logs reais, o Gemini respondeu 503 várias vezes e a geração caía direto no heurístico.
- **Decisão:** além de 429, erros 5xx (tipo `OVERLOADED`) passam pelo mesmo backoff exponencial com jitter, até `LLM_MAX_ATTEMPTS`. Timeout (504) não é re-tentado, para não triplicar a espera.

---

## ADR-018 — Deslocamento como bloco reservado, sobreposição só avisa

Compromissos têm `requiresTravel` (padrão falso) e Ajustes tem `travelMinutes` (padrão 60; 0 desativa). Após o **último** compromisso do dia que exige deslocamento, `travelMinutes` viram um intervalo ocupado, recortado na janela diária. Ele entra em `computeFreeWindows` e em `checkPlacement` (`OVERLAPS_TRAVEL`), então vale para IA, heurístico e arrasto manual. Se o compromisso seguinte começa antes do fim do deslocamento, a UI mostra aviso. Compromissos fixos sobrepostos não são bloqueados: a API devolve `overlapsWith`, a UI avisa, e o planejador trata a união dos intervalos. Migration aditiva.

## ADR-019 — Tarefa vinculada a compromisso fixo

`Task.commitmentId` é opcional (FK com `onDelete: SetNull`: apagar a aula não apaga a tarefa). A API só aceita compromissos do próprio usuário. O vínculo serve a três usos: contexto compacto para a IA (só o título do compromisso na linha da tarefa), **sugestão** de prazo (próxima ocorrência; o usuário confirma com um botão, nunca é aplicada sozinha) e agrupamento/filtro na tela de tarefas (filtro no Redux, dados no TanStack Query). A migração dos dados antigos (sufixo "(Nome)" no título) é o script `pnpm --filter @routinely/api tasks:link`, com `--dry-run` por padrão e `--apply` explícito; títulos ambíguos (mais de um compromisso com o mesmo nome) são ignorados em vez de adivinhados.

## ADR-020 — Instrução rápida como dado não confiável, teto de tokens e modelos validados no boot

- **Instrução rápida** (≤ 40 palavras e ≤ 280 caracteres, vazia permitida) é validada no zod compartilhado (que também remove caracteres de controle e markup), no formulário (contador) e na API. No prompt ela vai **depois** das regras e dos dados, num bloco `PREFERENCIA_DO_USUARIO <<<…>>>` marcado como não confiável; o system prompt diz que ela nunca altera regras, IDs nem o formato. A defesa real não é o texto do prompt: é o validador, que rejeita qualquer saída que viole as regras (teste e2e de injeção com LLM mockado). A instrução não é gravada nem logada.
- **Payload compacto:** aliases `T1…`, janelas por dia, sem `rationale` anteriores. `LLM_MAX_INPUT_TOKENS` (padrão 12000, estimativa de ~3,5 caracteres por token) limita a entrada: as tarefas **menos urgentes** além do teto não vão para a IA e são encaixadas pelo heurístico em volta dos blocos da IA. Cada chamada loga `in=/out= tokens` (contagens do `usageMetadata`), nunca o conteúdo.
- **Modelos:** no boot a API lista os modelos da chave (`models.list`). Se `GEMINI_MODEL`/`GEMINI_RETRY_MODEL` não existirem, avisa no log, troca pelo Flash estável mais novo do mesmo tipo (flash-lite × flash) e expõe os avisos em `/ai/status`. Nunca impede a subida. Com a chave atual, `gemini-3.6-flash` existe (o receio do ADR de pendências não se confirmou); o Flash mais forte disponível é `gemini-3.8-flash`.

## ADR-021 — Estratégia de planejamento da IA escolhida por medição (comparação parcial)

**Decisão:** o padrão passa a ser `AI_PLANNING_STRATEGY=order-day`: a IA decide a **ordem** das tarefas e a **divisão em blocos** (com dia preferido); o backend escolhe os horários exatos (`placeByOrder`, puro e testado) e o validador continua sendo o árbitro final, com o heurístico completando o que sobrar. `times` (a IA propõe horários) e `order` continuam disponíveis por variável de ambiente.

**Como foi medido:** `pnpm eval:ai` (fora do CI, chave real, temperatura 0,2). 4 cenários fixos — uma semana realista (aulas de segunda a sábado, cursos e estudos de CI/CD), semana leve, semana lotada, prazos quase impossíveis com instrução do usuário — × 2 repetições = 8 execuções por linha. Modelo: `gemini-3.5-flash-lite`. "Sem IA" é o heurístico sozinho (1 execução por cenário).

| Modelo                | Estratégia | Execuções | Válido na 1ª | Precisou de fallback | Blocos < 30 min | Não encaixadas | Aderência | Tokens in/out | Latência | Execuções com erro | Descartadas (cota) |
| --------------------- | ---------- | --------: | -----------: | -------------------: | --------------: | -------------: | --------: | ------------: | -------: | -----------------: | -----------------: |
| (sem IA)              | heuristic  |         4 |            – |                 100% |             0.8 |            1.3 |       99% |         0 / 0 |    0.0 s |                  0 |                  0 |
| gemini-3.5-flash-lite | times      |         8 |          25% |                  75% |             0.4 |            1.4 |       85% |   3339 / 2795 |    9.4 s |                  1 |                  0 |
| gemini-3.5-flash-lite | order      |         8 |          50% |                  50% |             0.0 |            1.5 |       80% |    2559 / 803 |    7.2 s |                  1 |                  0 |
| gemini-3.5-flash-lite | order-day  |         8 |          50% |                  50% |             0.0 |            1.5 |       91% |   2755 / 1202 |   12.0 s |                  1 |                  0 |

**Leitura:**

- `order`/`order-day` acertam na 1ª tentativa o dobro de `times` (50% × 25%), geram ~3,5× menos tokens de saída (803–1202 × 2795) e não produziram bloco < 30 min (`times`: 0,4 por execução). `order-day` teve a melhor aderência à ordem prazo/prioridade (91% × 85% de `times` e 80% de `order`), ao custo de ~400 tokens de saída a mais.
- Escolhi `order-day` por aderência e fragmentação; a diferença de latência (12 s × 7 s de `order`) é ruído de 8 amostras e de picos 503 da API.
- A IA **não reduziu** as tarefas não encaixadas em relação ao heurístico (1,4–1,5 × 1,3). No cenário realista o heurístico encaixou tudo, mas às custas de 3 blocos de 15 min; a IA deixa 1 tarefa de fora porque o validador é "tudo ou nada" por tarefa.

**O que NÃO foi medido (limitações):**

- **`gemini-3.6-flash` e `gemini-3.8-flash` não entram na tabela.** A cota diária deles é de apenas 20 requisições (a do 3.5 é 500); a primeira matriz esgotou o 3.6 e essas execuções (`RATE_LIMIT`) foram descartadas, e o 3.8 respondeu 503/504. Portanto a escolha do modelo forte de retry **não** é baseada em medição. O 3.6 segue como `GEMINI_RETRY_MODEL` por padrão, sem evidência.
- `GEMINI_THINKING_LEVEL` existe (opcional), mas o efeito sobre latência/qualidade não foi medido.
- Amostra pequena (n = 8 por linha): serve para descartar `times`, não para ranquear `order` × `order-day` com confiança. A "% válido na 1ª" é limitada por sobrecarga: nos cenários realista e lotado sempre falta tempo para alguma tarefa, então nenhuma estratégia chega a 100%; vale a comparação relativa, não o valor absoluto.
- Rodar de novo quando a cota renovar: `pnpm eval:ai -- --models gemini-3.6-flash,gemini-3.8-flash --reps 1 --scenarios real,crowded` (≈ 6 execuções por modelo e estratégia, perto do limite de 20/dia: use uma estratégia por vez com `--strategies`).

## ADR-022 — Gerações retomáveis, edição travada durante a geração e imagem da API enxuta

- **Retomar em vez de falhar:** ao subir, toda rotina `PENDING` deixada por uma instância anterior é **re-executada** (o plano é determinístico dado os dados). `Routine.resumeCount` limita a 2 retomadas: um job que derruba o processo toda vez é dado como `FAILED` em vez de causar loop de restart. A instrução rápida não é gravada (ADR-020), então uma geração retomada roda sem ela. Versões `FAILED` ganham `POST /routines/:id/retry` (mesmo período e gatilho, nova versão) e o botão "Tentar de novo" no histórico.
- **Travar em vez de reconciliar:** enquanto há uma geração rodando, mover, travar e concluir bloco respondem `409 GENERATION_IN_PROGRESS`; a UI desabilita arrasto e redimensionamento e explica no painel do bloco. É mais simples e previsível do que mesclar edições com um job que trabalha sobre um snapshot.
- **Imagem da API:** 753 MB → 447 MB (medido com `docker images`). A CLI do Prisma passou a `devDependencies`; as migrations e o seed rodam num stage/serviço `migrate` (one-shot, `depends_on: service_completed_successfully`) e o runtime só leva `@prisma/client` + o query engine de biblioteca, sem a CLI, seus engines e o toolchain (`effect`, `typescript`…) e sem os bundles WASM de edge. A meta inicial de < 350 MB **não** foi atingida: a base `node:24-alpine` sozinha tem ~230 MB (o binário do Node tem 126 MB). Para ir além seria preciso empacotar o código (esbuild) ou trocar a base. Em PaaS, o `migrate` vira o _release command_.
- **Logs:** `quietReqLogger` tira o objeto `req` das linhas de serviço e dos jobs em segundo plano.

## ADR-023 — Autenticação própria (e-mail + senha) em vez de Supabase Auth

- **Escolha:** autenticação na própria API NestJS. Senha com **argon2id** (`@node-rs/argon2`, 19 MiB / 2 passes / 1 lane, o mínimo recomendado pela OWASP). Sessão em **cookies httpOnly + SameSite=Lax + Secure** (Secure ligado em produção por padrão): um JWT de acesso curto (15 min, HS256, `typ=access`) e um **refresh token opaco e rotativo** (32 bytes aleatórios; só o SHA-256 vai ao banco). Reutilizar um refresh já usado é tratado como roubo e revoga a **família** inteira (todos os tokens daquele login). Logout revoga a família e limpa os cookies.
- **Por que não Supabase Auth:** o banco é só Postgres (pode ser Supabase ou não); acoplar o login ao Supabase trocaria o provedor de dados por um provedor de identidade e quebraria o `docker compose` local sem internet. O custo é carregar a responsabilidade (hash, rotação, limites). Sem verificação de e-mail e sem OAuth no MVP: **próximo passo**.
- **Guard global** (`JwtAuthGuard`): toda rota exige sessão, exceto as marcadas `@Public()` (`/health`, `/auth/register|login|refresh|logout`). O `userId` vem **só** do token verificado, via `AsyncLocalStorage` preenchido por um middleware; o `CurrentUser` lê dali. Nada no corpo, na query ou em header pode defini-lo. Jobs em segundo plano recebem o `userId` explicitamente (não há requisição).
- **Isolamento:** todo repositório filtra por `userId`; recurso de outro usuário responde **404** (não 403), para não revelar que existe. Testes e2e com dois usuários cobrem todos os recursos e verbos (inclusive `userId` forjado no corpo, vínculo a compromisso alheio e retomada de jobs).
- **Defesas:** rate limit de login/cadastro por e-mail (10 por 15 min) e por IP (o dobro), em memória e com mensagem genérica; erros genéricos (`E-mail ou senha incorretos.`, mesma resposta e mesmo custo para e-mail inexistente; cadastro duplicado não confirma que a conta existe); `helmet`; CORS com lista explícita de origens + `credentials`; força mínima de senha no zod compartilhado (≥ 10 caracteres, letra e número, não é comum nem um caractere repetido). `TRUST_PROXY` define quantos proxies confiáveis alimentam o `X-Forwarded-For` (necessário para o IP correto atrás do proxy do Next).
- **Cota da IA por usuário:** `AI_DAILY_LIMIT` (40 por dia UTC, atômico no banco) conta estimativas e gerações. Passou do limite, o app **continua funcionando com o heurístico** (aviso "Limite diário de uso da IA atingido"). A chave do Gemini só existe no servidor.
- **Dados existentes:** o usuário de seed vira o primeiro usuário com `claim-owner` (`pnpm --filter @routinely/api claim-owner -- --email ...`), que pede a senha no terminal, sem eco. Nada é perdido.
- **Limites conhecidos:** o rate limit é por instância (em memória); os refresh tokens expirados são limpos de forma oportunista; sem recuperação de senha nem troca de senha na UI.

## ADR-024 — Modo portfólio: cadastro fechado, conta demo sem IA e tetos de IA

O app pode ficar público sem expor a chave do Gemini nem a cota gratuita.

- **Cadastro desativável:** `REGISTRATION_ENABLED` (padrão `true` em dev, `false` em produção). Fechado, `POST /auth/register` responde `403 REGISTRATION_DISABLED` com mensagem genérica, **antes** da validação do corpo (um _guard_), e a tela de cadastro some (`GET /auth/config`). Sem código de convite no MVP; o dono entra pela conta criada com `claim-owner`.
- **Conta demo:** `User.isDemo`, criada e restaurada por `pnpm demo:reset` (idempotente; e-mail e senha só em `DEMO_EMAIL`/`DEMO_PASSWORD`, nunca no código) com dados fictícios e uma rotina já gerada. **Nunca chama o Gemini**: a decisão está em um só lugar (`AiQuotaService.acquire` devolve `DEMO`), então estimativa, geração e replanejamento usam o heurístico e a rotina avisa "Modo demo, sem IA". O visitante entra por `POST /auth/demo` (sem senha), só se `DEMO_ENABLED` e a conta existir. Escreve normalmente, mas com teto (`DEMO_MAX_TASKS`, `DEMO_MAX_COMMITMENTS`, 403 `DEMO_LIMIT`). O reset (CLI compilada, `node dist/demo/demo.cli.js`, adequada a cron) apaga e recria os dados sem derrubar sessões; o CLI roda com `BACKGROUND_JOBS_ENABLED=false` para não retomar jobs da API nem consultar o provedor de IA.
- **Teto global de IA:** `AI_GLOBAL_DAILY_LIMIT` (padrão 200, dia UTC), contado no banco (`AiGlobalUsage`, atômico). A ordem é global primeiro e depois o limite do usuário; quem estoura o próprio limite **devolve** o uso global. Estourou qualquer um: heurístico e aviso "Limite diário de IA atingido".
- **Chave nunca exposta:** teste e2e com um provedor cujo erro **contém** a chave (como um fornecedor que ecoa a URL) verifica respostas e logs; `pnpm check:secrets` varre o bundle do front, o build da API e os arquivos versionados por chave no formato do Google e pelos valores reais dos segredos configurados.
- **Limitações:** a demo é uma conta **compartilhada** (visitantes veem as alterações uns dos outros até o reset); limites em banco/memória por instância; sem convite, o cadastro fechado só admite contas criadas manualmente.

## ADR-025 — Cookies first-party: o front faz proxy de `/api/*` para a API

- **Problema:** em produção o front e a API ficam em domínios diferentes. Cookies de sessão definidos pela API seriam de terceiros para o navegador (bloqueados por padrão, ou exigindo `SameSite=None` + CORS com credenciais, o que enfraquece a defesa contra CSRF).
- **Decisão:** o navegador só fala com a origem do front. Um _route handler_ (`apps/web/src/app/api/[...path]/route.ts`) encaminha `/api/*` para `API_INTERNAL_URL`, **lido em runtime** (a mesma imagem serve qualquer ambiente; `rewrites()` do Next seriam fixados no build). Ele repassa só o necessário (`content-type`, `accept`, `cookie`, `x-forwarded-for`), devolve cada `Set-Cookie` separado, não segue redirects, impede caminhos que saiam de `/api` e responde 502 no formato de erro da API (sem vazar o endereço interno) se a API cair. Os cookies continuam `httpOnly; Secure; SameSite=Lax`, agora first-party, e o CORS deixa de ser necessário para o navegador.
- **IP do cliente:** o proxy repassa `X-Forwarded-For`; a API precisa de `TRUST_PROXY=1` para limitar login/cadastro por IP real (o compose já define). Com `TRUST_PROXY` errado, todos os visitantes parecem o mesmo IP.
- **Páginas:** `proxy.ts` (o antigo _middleware_ no Next 16) manda para `/login?next=...` quem não tem cookie de sessão e tira do login quem tem. Ele só checa se o cookie **existe**: a autoridade é a API (401). O cliente HTTP, ao receber 401 fora de `/auth/*`, faz **um** refresh compartilhado entre requisições paralelas (o refresh token rotaciona e só vale uma vez) e repete a requisição; se ainda falhar, limpa o cache e vai para o login. `?next=` só aceita caminhos do mesmo site.
- **Custo:** um salto a mais por requisição (front → API). Em testes locais a latência adicional é de poucos milissegundos; em deploy gratuito soma-se a latência entre as plataformas.
- **Não verificado:** o comportamento dos cookies entre domínios reais (Vercel → Render) só poderá ser confirmado no deploy.
- **Incidente: login "reiniciando" sem fim.** Um `NEXT_PUBLIC_API_URL=http://localhost:3001` herdado do `.env.example` antigo foi embutido no bundle: o navegador falava direto com a API (outra origem), o cookie de sessão não era gravado, o guard de páginas devolvia para `/login`. Correções: o compose **ignora** essa variável (build arg sempre vazio), o cliente envia `credentials: 'include'` e, se a sessão expirar com cookie velho, o app primeiro chama `/auth/logout` (limpa os cookies) e só então vai ao login, nunca mais de uma vez em 10 s (`lib/session-expiry.ts`). Reproduzido e verificado no Chromium com as imagens Docker de produção.

## ADR-026 — Redesign por divulgação progressiva; toda ação com alvo de 44 px

- **Um só caminho primário por tela.** O calendário tem uma barra com título, navegação e **uma** ação primária; tudo o mais (visão, filtros, replanejar) fica em um menu. Avisos viram uma faixa recolhível com contador; detalhes de tarefa (estimativa, justificativa da IA) ficam atrás de "Detalhes". Cor serve a um propósito: a prioridade é uma linha lateral fina e os compromissos fixos são neutros.
- **Alvos de 44 px por construção**, não por remendo: todos os tamanhos de `Button`/`IconButton`/`SegmentedControl`/campos têm ≥ 44 px (em vez de pseudo-elementos que se sobrepõem em controles vizinhos). A exceção são os blocos do calendário, proporcionais à duração.
- **Reduced motion zera transições e animações** (`transition-duration: 0.01ms`), e o menu/estados não dependem de movimento. A auditoria (`scripts/ui-audit.playwright.js`) mede alvos, texto < 12 px, movimento e rótulos duplicados de landmarks, antes e depois (`docs/DESIGN-NOTES.md`).
- **Custo:** controles maiores ocupam mais espaço em barras densas (aceito: menos controles, mais respiro). O menu esconde "Replanejar"; a sugestão de replanejar continua visível na faixa de avisos.

## ADR-027 — Deploy gratuito: Vercel + Render + Supabase, CD por GitHub Actions e deploy hooks

- **Escolha (limites conferidos em 11/11/2026, ver `docs/DEPLOY.md`):** front na **Vercel Hobby** (grátis, uso não comercial), API na **Render** (web service grátis: dorme após 15 min e acorda em ~1 min; 750 h/mês por workspace) e Postgres no **Supabase Free** (500 MB; pausa por inatividade em 7 dias). Plano B: Railway (Free com US$ 1/mês ou Hobby US$ 5) e Fly.io (sem plano grátis; ~US$ 2,19/mês). O Postgres grátis do Render foi descartado: expira em 30 dias.
- **Conexão com o banco:** a _session pooler_ do Supabase (5432) para `DATABASE_URL` e `DIRECT_URL`, porque a conexão direta é só IPv6 no plano grátis e a pooler é IPv4 em todos os planos.
- **CD:** o workflow `deploy.yml` roda só quando o CI conclui com sucesso para um push na `main`; faz checkout do SHA aprovado, aplica as migrations (aditivas) e dispara os deploy hooks do Render e da Vercel (auto-deploy da `main` desligado nas duas: `autoDeploy: false` e `git.deploymentEnabled`). **Por quê:** a integração nativa do Render tem "After CI Checks Pass", mas a da Vercel publica todo push; os hooks dão um portão único e deixam as migrations antes do código. Segurança: ações por SHA, `GITHUB_TOKEN` somente leitura, segredos no ambiente `production` (com aprovação opcional) e nenhum `${{ }}` em scripts.
- **Smoke test pós-deploy** (`scripts/smoke-test.mjs`) pelo mesmo caminho do navegador: health, login/demo, cookies, criar compromisso e tarefa, gerar rotina, limpar. Também usado manualmente.
- **Reset diário da demo** (`demo-reset.yml`) por Actions, que também mantém o Supabase ativo; o GitHub desativa agendamentos de repositório público após 60 dias sem atividade.
- **A confirmar no primeiro deploy:** se o RLS do Supabase afeta a conexão do Prisma (o smoke test cobre), o valor correto de `TRUST_PROXY` atrás de Render + Vercel, se o deploy hook da Vercel funciona com o auto-deploy da `main` desligado e a existência do botão de rollback no plano grátis do Render.

## ADR-028 — Tarefa que não cabe inteira é alocada em parte e sinalizada (nunca descartada)

- **Mudança de regra:** antes valia "tudo ou nada por tarefa" (ADR-016/011): se a tarefa não coubesse inteira antes do prazo, ficava **fora** da rotina. Na prática o usuário ainda precisa fazê-la, então agora o planejador **aloca tudo o que couber** e **avisa**: "precisa de 8h, mas só há 6h livres até o prazo. Foi alocada com 6h: faça com horário mais curto (faltam 2h)". Só fica "fora" a tarefa sem **nenhum** horário utilizável antes do prazo (por exemplo, prazo já passado).
- **Como:** o heurístico tenta alocar a tarefa inteira; se faltar, `placePartial` usa toda a folga: tarefa divisível passa por todas as janelas (pedaços ≥ 30 min e, se ainda sobrar, de 15 min; vence a passada que deixa menos minutos faltando) e tarefa **indivisível** vira **um bloco encurtado** na maior janela (nunca acima do bloco de foco). O prazo nunca é ultrapassado. O resultado traz `shortfalls` (`neededMinutes`, `allocatedMinutes`, `missingMinutes`), que viram itens `PARTIAL` em `Routine.unscheduled` (JSON; campos novos opcionais, então rotinas antigas continuam válidas).
- **IA:** continua só recebendo tarefas que cabem **inteiras** (ela precisa devolver totais exatos e o validador rejeita o contrário). As que só cabem em parte vão direto ao heurístico, depois dos blocos aceitos da IA, e ficam com o que sobrar. O validador segue árbitro final.
- **Divisão justa entre parciais:** o primeiro desenho dava todo o tempo antes do prazo à tarefa que vence primeiro (ótimo para aproveitar o tempo, injusto para tarefas de mesma prioridade: em um cenário de teste, 7h45 para uma e 1h30 para outra, ambas de 8h e prioridade alta). Agora, quando alguma tarefa divisível de uma prioridade sai parcial, **todas** as divisíveis dessa prioridade que receberam tempo (inclusive a que coube inteira só por ter sido colocada primeiro) dividem a escassez e o tempo é repartido de forma _max-min justa_ (`fair-share.ts`): sobe-se igualmente a fração concluída de todas e uma tarefa para de crescer quando o prazo dela esgota o tempo que ela alcança (a que vence depois usa as janelas que a outra não alcança). Depois os alvos são colocados por prazo e as sobras vão, um bloco por vez, a quem tem a menor fração. O novo plano só vale se melhora a pior tarefa, ninguém fica sem nada e o total de minutos não cai mais que 10% (mais blocos custam mais pausas). Prioridades **diferentes** continuam por prazo; tarefas indivisíveis não entram. Como a IA devolve totais exatos e não consegue dividir escassez, as tarefas de uma prioridade "disputada" (alguma saiu parcial numa simulação do heurístico) **não vão para a IA**: ficam com o planejador determinístico, e a IA segue com as demais. Resultado no cenário de teste: 4h45 e 4h45 (antes 7h45 e 1h30).
- **Trade-off:** como a tarefa parcial ocupa as sobras, uma tarefa mais urgente que não coube inteira pode ficar com menos tempo do que teria se fosse planejada antes de tarefas menos urgentes que a IA encaixou. Aceito para manter o contrato "a IA propõe totais exatos"; se incomodar, o caminho é dar a vez às tarefas parciais mais urgentes antes da IA.
- **UI:** o aviso é separado em "alocada com menos tempo do que precisa" (parcial) e "ficou fora" (sem horário), com a explicação por tarefa.
- **Correção junto:** o teste aleatório de invariantes achou que dois blocos da **mesma tarefa** em janelas diferentes (separadas por um compromisso curto) podiam ficar a menos que a pausa mínima; a pausa agora vale entre janelas.

## ADR-029 — Compromisso de data única e progresso da tarefa calculado pelos blocos

- **Compromisso de data única:** `FixedCommitment` ganhou `date` (`YYYY-MM-DD` no fuso do usuário, nulo = semanal), em migration aditiva. O schema de entrada deriva `daysOfWeek = [dia da semana da data]`, para que visões por dia da semana (sobreposições, avisos de deslocamento) continuem funcionando; quem decide se o compromisso acontece num dia é `occursOn` (`packages/shared`), usado por `expandCommitments`, `travelInterval`, `nextCommitmentStart` e pelo calendário. Assim o motor, o validador e o heurístico tratam o novo tipo sem mudança. Dois compromissos únicos em datas diferentes nunca se sobrepõem; os conflitos de deslocamento com um compromisso único são avaliados na data dele. O compromisso único que já passou continua na lista (marcado "Já passou") e deixa de afetar o planejamento por conta própria.
- **Progresso da tarefa:** calculado, não digitado. `completedMinutes` e `scheduledMinutes` vêm dos blocos da tarefa na rotina ativa (os blocos concluídos são copiados ao replanejar, então a rotina ativa tem o histórico). `taskProgress` divide os minutos concluídos pelo maior entre a estimativa e o tempo agendado; tarefa concluída é sempre 100%. Alternativa descartada: um campo manual, que se descolaria dos blocos marcados no calendário.

## ADR-030 — Token pessoal só de leitura para integrações (Jarvis) e `GET /integrations/today`

- **Contexto:** o assistente de voz local (Jarvis, outro repositório) precisa ler a rotina do dia. A API só aceitava sessão por cookie com e-mail e senha (ADR-023); guardar a senha no Jarvis daria a ele acesso total.
- **Token pessoal (PAT):** `ApiToken` (migration aditiva) guarda `label`, `prefix` (8 caracteres para identificar), o **SHA-256** do token, `scopes`, `lastUsedAt` e `revokedAt`. O token é `rtly_` + 32 bytes aleatórios em base64url e aparece **uma vez**, na criação (`POST /api-tokens` com a sessão, ou `pnpm api-token create`). Hash de 256 bits de um segredo aleatório dispensa sal/argon2; a busca é pelo hash (índice único) e a confirmação usa `timingSafeEqual`. Revogar grava `revokedAt` (o histórico fica). A conta demo, compartilhada, não cria tokens. Sem tela por enquanto.
- **Escopo único `read:today`:** o token não é uma sessão. Ele só abre rotas marcadas com `@ApiTokenAuth('read:today')`; em qualquer outra rota o `JwtAuthGuard` global segue exigindo sessão, e o token responde 401. A marca junta a metadata do escopo e o `ApiTokenGuard` num único decorator, então não existe rota que pule o guard global sem passar pelo do token. O `ApiTokenGuard` ignora o cookie (e um JWT de sessão no Bearer), troca o `userId` do contexto pelo dono do token e aplica 30 chamadas/min por token (`RateLimiter`, em memória). Todas as recusas dão o mesmo 401 genérico. `lastUsedAt` é atualizado no máximo uma vez por minuto, sem bloquear a resposta.
- **Contrato do "hoje":** `todaySchema` (`packages/shared`). Horários `HH:mm` no fuso das preferências; o dia vai da meia-noite local à seguinte. Um bloco que cruza a meia-noite é cortado no limite do dia (`00:00` ou `24:00`). Compromissos por `occursOn` (semanais pelo dia da semana, únicos pela data). Só títulos e estados, nunca a descrição. Sem rotina ativa: listas vazias.
- **Acesso:** o proxy `/api/*` da Vercel repassa só um conjunto fixo de headers (não o `Authorization`), de propósito: ele existe para os cookies do navegador. O Jarvis chama a URL do Render direto e faz um `GET /health` antes para acordar a instância grátis.
- **Alternativas descartadas:** liberar o `Authorization` no proxy (abriria um segundo caminho de autenticação pelo front sem necessidade); JWT de longa duração (não dá para revogar um a um nem listar).

## ADR-031 — Identidade visual "Mapa do metrô" e o resultado de cada geração (visual substituído pelo ADR-033)

- **Contexto:** uma crítica de design (impeccable, 23/40) achou o visual competente mas genérico ("estilo Apple" que qualquer calendário poderia ter) e apontou o momento da IA como o mais apagado da interface: depois de "Gerar rotina" só aparecia um toast.
- **Mundo visual:** a semana como uma rede de metrô. Cada compromisso fixo é uma **linha** numerada na tinta da sua cor (`buildLines`, ordem de criação); cada tarefa alocada é uma **estação** nessa linha (borda e anel na tinta da linha; tarefa sem compromisso fica na linha neutra "Horário livre"). O shell é esmalte azul-noite (`--shell`), o chão claro é porcelana, e no escuro o chão inteiro vira esmalte. Ação principal em escarlate; links, foco e seleção em cobalto; a prioridade virou palavra ("URGENTE"), não cor. Fonte Overpass (linhagem Highway Gothic), self-hosted via `next/font/local`. Escolhida numa rodada de direções (sorteio do impeccable) em vez do Concretismo sorteado e do padrão da categoria.
- **Resultado da geração:** ao terminar um job, `compareRuns` compara a nova versão com a que estava no cache por tarefa e horário (os blocos ganham ids novos a cada versão) e grava `lastRun` no Redux (estado de UI, não dado da API). Um cartão de resultado substitui a faixa de avisos: "Semana montada · 13 blocos · 4 novos · 2 movidos · 1 ficou fora · pela IA", com **Desfazer** (restaura a versão anterior pelo endpoint de restore já existente), **Ver o que mudou** e dispensar. As estações novas ou movidas chegam pela linha, dia a dia, e mantêm um anel por 4 s; com `prefers-reduced-motion` só o anel fica. O toast de sucesso saiu; os de erro ficam. Na demo, "sem IA" é informativo; uma falha real da IA continua como aviso. Nenhuma mudança na API.
- **Alternativas descartadas:** toast com Desfazer (some antes de ser lido); comparar pelo `diffSummary` do servidor (só traz contagens, não diz quais blocos destacar).

## ADR-032 — Painel de tarefas ao lado da semana, só de leitura

- **Contexto:** para saber o que ficou de fora, o prazo e quanto tempo a semana dá a cada tarefa, era preciso alternar entre Semana e Tarefas. Os concorrentes (Sunsama, Akiflow, Motion) mantêm a lista ao lado do calendário.
- **Decisão:** em telas a partir de 1280 px, um painel "Tarefas abertas" agrupa as tarefas pela linha (compromisso) e mostra prazo relativo, horas na semana visível sobre a estimativa e o aviso de "parcial" ou "ficou fora" (`buildStations`, função pura). Clicar numa tarefa marca os blocos dela na grade (`focusedTaskId`, estado de UI). O painel pode ser fechado (`tasksPanelOpen`). A troca Semana/Dia saiu do menu e virou controle visível; "Replanejar" virou botão ao lado de "Gerar rotina" a partir de tablets (no celular continua no menu).
- **Fora de escopo:** arrastar uma tarefa do painel para a grade. Exigiria criar blocos fora de uma geração (rota nova validada por `validateAllocations`); fica para quando houver necessidade real.

## ADR-033 — Visual no padrão Sunsama/Motion e seletor de tema

- **Contexto:** o mundo "Mapa do metrô" (ADR-031) foi recusado como pouco moderno. O pedido foi seguir o padrão de mercado de Sunsama e Motion, com destaque índigo, barra lateral e um botão de tema.
- **Decisão:** padrão da categoria executado com cuidado, sem copiar marca, logo ou cores exatas desses produtos. Barra lateral clara (navegação com ícones, seletor de tema e conta no rodapé; no celular, barra superior leve e abas embaixo); fundo quase branco, cartões brancos com sombra suave e cantos de 8 a 12 px; compromissos como eventos em tom claro da sua cor; tarefas como cartões com círculo de check e ponto da cor do compromisso; um único acento índigo; fonte Inter self-hosted; linha vermelha do "agora". O resultado da geração, o Desfazer, o destaque das mudanças (agora um anel índigo) e a coluna de tarefas do ADR-032 continuam.
- **Tema:** "Sistema", "Claro" ou "Escuro", escolhido no app e guardado em `localStorage` (`routinely:theme`). O tema vira `data-theme` no `<html>`, aplicado por `public/theme.js` antes da primeira pintura (sem piscar); em "Sistema" o app acompanha a mudança do sistema ao vivo. Os tokens escuros ficam em `:root[data-theme='dark']`.

## ADR-034 — Matriz de Eisenhower nas tarefas

- **Contexto:** listar tudo o que se tem para fazer e separar o urgente do importante antes de planejar. O Routinely já tinha prioridade, prazo e o motor que monta a semana; faltava decidir o que **não** entra na semana.
- **Decisão:** `Task` ganha `quadrant` (`DO`, `SCHEDULE`, `DELEGATE`, `ELIMINATE`, ou `null` = fora da matriz) e `delegatedTo` (migration aditiva). `isPlannable` (shared) tira do planejamento as tarefas concluídas, delegadas e cortadas; tarefas sem quadrante continuam entrando, então nada muda para quem não usa a matriz. Mover uma tarefa para dentro ou para fora de Delegar/Cortar marca `planChangedAt`, e a sugestão de replanejar aparece como em qualquer outra mudança. "Cortar" não apaga nem conclui: a tarefa só sai da rotina e pode voltar.
- **Triagem ("despejar tarefas"):** `POST /tasks/triage` recebe texto livre e devolve propostas com quadrante, prioridade e prazo, **sem salvar**; o usuário revisa e confirma por `POST /tasks/bulk`. A IA (`triageTasks`, saída validada por zod) devolve o prazo como data local; o backend põe o prazo no fim do dia do usuário e, sem prazo no texto, usa amanhã para `DO` e uma semana para os demais. Fallback heurístico (IA indisponível, cota ou demo): uma tarefa por linha, todas em Agendar, e a UI avisa "Organizado sem IA".
- **Sugestão sem IA:** tarefas fora da matriz mostram um quadrante sugerido por `suggestQuadrant` (urgente = prazo em até 2 dias ou prioridade `URGENT`; importante = `HIGH`/`URGENT`). A sugestão só vale quando o usuário aplica: nunca tira uma tarefa da rotina sozinha.
- **UI:** a matriz é uma visão da tela Tarefas ("Lista | Matriz"), não um destino novo: a barra de abas do celular já tem cinco itens. Arrastar entre quadrantes com `@dnd-kit` (atualização otimista); pelo teclado e no leitor de tela, o menu de cada cartão move a tarefa.
- **Compatibilidade:** `quadrant` e `delegatedTo` têm `default(null)` no `taskSchema`, para um front novo funcionar contra uma API que ainda não manda esses campos.

## ADR-035 — Foco (pomodoro) com relógio no servidor

- **Contexto:** escolher uma tarefa do dia, trabalhar em ciclos de 25/5 e ver para onde foi o tempo. O relógio precisa sobreviver a recarregar a página, a aba em segundo plano e a troca de aparelho.
- **Decisão:** `FocusSession` (`kind` `FOCUS`/`SHORT_BREAK`/`LONG_BREAK`, `taskId` opcional com `SetNull`, `plannedMinutes`, `startedAt`, `endedAt`, `interrupted`; migration aditiva). A fonte da verdade é `startedAt + plannedMinutes` no servidor, nunca um contador de `setInterval`: a tela só calcula o tempo restante. Só existe um ciclo rodando por usuário: começar outro encerra o anterior como interrompido. `GET /focus/active` fecha sozinho um ciclo vencido como concluído no fim planejado, então nada fica "rodando" para sempre se a aba fechar. Parar depois do tempo conta como concluído.
- **Regras do pomodoro:** 25 min de foco, 5 de pausa curta e 15 de pausa longa a cada 4 ciclos do dia (`nextFocusKind`, shared). Pausas não têm tarefa. Fim do ciclo: som curto (WebAudio), notificação do navegador se a aba estiver escondida, e o título da aba mostra a contagem.
- **Relatório:** `GET /focus/report?from&to` (datas locais, até 31 dias) devolve minutos, ciclos e interrupções por dia e por tarefa, com a estimativa da tarefa ao lado do tempo real (`buildFocusReport`, função pura).
- **UI:** Foco virou destino próprio (`/foco`). Para manter cinco itens na barra de abas do celular, Histórico saiu dela: continua na barra lateral e ganhou um atalho em Ajustes.
- **Fora de escopo:** usar os minutos reais para ajustar as estimativas da IA (fase 5 do plano) e duração configurável dos ciclos.

# Pendências e riscos conhecidos

- **Modelo de retry do Gemini:** `gemini-3.6-flash` existe para a chave atual (verificado por `models.list`), mas sua cota é de 20 requisições/dia e o modelo não foi comparado (ADR-021).
- **Sem chamada real ao Gemini nos testes:** testes e CI usam o `FakeLlmProvider`; a integração real foi exercitada pelo `pnpm eval:ai` (fora do CI).
- **Jobs in-process (ADR-003):** um restart durante a geração retoma o job (ADR-022). Com mais de uma instância da API, o rate limit e a fila de estimativas deixam de ser globais, e duas instâncias poderiam retomar o mesmo job — use uma fila persistente.
- **Imagem da API (447 MB):** ver ADR-022; a base do Node domina o tamanho.
- **Provedores Anthropic/Ollama:** stubs documentados, não implementados.
- **Deploy:** o fluxo de CD (ADR-027) é validado no primeiro deploy real; ver "A confirmar" no ADR-027.
- **Autenticação básica (ADR-023):** sem verificação de e-mail, sem recuperação de senha e sem OAuth; rate limit em memória (por instância).
- **Drag & drop por toque:** usa pressionar-e-segurar (220 ms) para não brigar com o scroll; testado em emulação, não em aparelhos físicos.
