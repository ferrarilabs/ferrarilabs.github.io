# Registrar pagamentos dos bolões de loteria (de qualquer dispositivo)

Este é o roteiro para registrar, corrigir ou anular uma cota pelo GitHub Actions. Ele serve para
uma sessão do Claude Code no celular ou na web, que não tem o PC de desenvolvimento, a memória
local nem os arquivos privados. Tudo aqui usa só `gh` e o repositório.

Regras que valem sempre:

- **Nada privado no repositório nem nos inputs.** O repositório é público e o GitHub imprime os
  inputs no log. Isso inclui e-mail, telefone, chave PIX, CPF, ID da transação Zelle/Venmo/Pix
  e print de comprovante. Use só nome, valor, meio e data/hora, que o site já mostra.
- **Rode primeiro sem `apply`** (simulação), leia o plano e só depois rode com `apply=true`.
- **Pessoa nova só entra declarada em PR.** É decisão do organizador. Nunca contorne isso pelo
  input `add_contribution`.
- **Valor em dólar.** A cota é US$10. Quem paga em reais (Pix) entra como `amount: 10`,
  `method: "Pix"`, pela cotação que o organizador definir para o bolão.
- **`publish_site=true`** sincroniza o `data.js` (bilhetes, participantes do site). Só rode com
  pedido explícito do organizador.
- **E-mails** (bilhetes, lembretes, resultado) só são enviados com aprovação do organizador. Nunca
  mande lembrete para quem já pagou.

Workflows usados:

- `powerball_open_draw.yml` ("Loterias — Abrir sorteio no banco (operador)"). Serve para
  todos os sorteios, inclusive a Mega da Virada.
- `powerball_record_payment.yml`. Serve para correções e anulações.

## 1. Depósito de quem JÁ existe no banco

Vale para quem já participou de algum sorteio. O nome tem que ser idêntico ao do banco; veja a
seção 5.

```bash
gh workflow run powerball_open_draw.yml -R ferrarilabs/ferrarilabs.github.io \
  -f manifest=bolao/loterias/operations/<AAAA-MM-DD>.json \
  -f add_contribution='{"name":"Nome Completo","amount":10,"method":"Zelle","paid_at":"2026-12-30T10:00:00-05:00"}' \
  -f apply=false
```

- Confira o log do passo "Abrir sorteio". A linha da pessoa precisa dizer `participacao CRIAR`
  ou mostrar as cotas subindo.
- Depois repita com `-f apply=true`.
- `add_contribution` aceita só as chaves `name`, `amount`, `method` e `paid_at`.
- US$20 = 2 cotas.
- Reexecutar é seguro (idempotente).

Se o log disser `REJECTED … 0 participante(s) no banco com esse nome`, a pessoa é nova: vá para a
seção 2. Não invente variações do nome.

## 2. Pessoa NOVA (nunca participou)

1. Crie um ramo a partir de `main`. No manifesto `bolao/loterias/operations/<AAAA-MM-DD>.json`:
   - acrescente a contribuição em `contributions`;
   - acrescente o nome em `"new_participants": ["Nome Completo"]` (a lista toda, no nível raiz).
2. Faça push do ramo e simule nele:
   `gh workflow run powerball_open_draw.yml --ref <ramo> -f manifest=... -f apply=false`.
   O log deve mostrar `PARTICIPANTE NOVO`.
3. Abra a PR. Espere o `npm run check` do CI passar e faça squash-merge:
   `gh pr merge N --squash --author-email <e-mail do organizador> --subject "..." --body "..."`.
4. Rode em `main` com `-f apply=true` (sem `add_contribution`; o manifesto já tem a pessoa).
   Na PRÓXIMA pessoa nova, tire da lista `new_participants` quem já foi gravado (a contribuição
   dela fica). Senão a simulação recusa com `declarado novo, mas ja existe no banco`.
5. **Contato para os e-mails de bilhete.** O envio é tudo-ou-nada: pessoa sem e-mail bloqueia o
   envio para todos.
   - O e-mail fica num segredo, nunca no repositório.
   - Os segredos suplementares `POWERBALL_PRIVATE_CONTACTS_EXTRA*` já usados não podem ser lidos.
     Então uma pessoa nova precisa de um segredo novo (`_EXTRA_N` seguinte), ligado no código e nos
     workflows por PR.
   - O organizador grava o valor ele mesmo, com:
     `gh secret set POWERBALL_PRIVATE_CONTACTS_EXTRA_N --body '{"Nome Completo": "email"}'`.
   - O agente nunca digita o e-mail num comando.

## 3. Anular um pagamento lançado a mais

1. Liste os pagamentos: `powerball_record_payment.yml` com `operation=list_payments` e
   `apply=true`. Isso só lê o banco, mas sem `apply` não imprime nada.
2. Anule: `operation=void_payment`, com estes campos:
   - `participation_id`;
   - `reverses_transaction_id`;
   - `amount` igual ao inverso exato (ex.: `-10.00`);
   - `reason`.

   Simule e depois use `apply=true`.
3. A anulação **não** recalcula as cotas. Para baixar as cotas, use a seção 4.

## 4. Corrigir o número de cotas

1. Por PR, crie `bolao/loterias/operations/corrections/<sorteio>-<nome>-cotas.json`. Copie o
   formato de um arquivo que já está nessa pasta. As chaves são exatamente estas:
   - `_o_que_e`, `id`, `draw_date`, `name`;
   - `expected` (`{cotas, net_amount}`);
   - `set_cotas`, `reason`.

   A conta precisa fechar: `set_cotas` × preço da cota = `net_amount`.
2. Depois do merge, rode `operation=correct_cotas` com `correction=<caminho>`. Simule e depois
   use `apply=true`.

## 5. Conferir o banco (leitura pública)

Use a RPC `lottery_public_open_draws`. A URL e a chave anônima estão em
`bolao/loterias/js/config.js`. Ela devolve `{draw_date, name, cotas, valor, metodo, paid_at}`
para os sorteios abertos.

```bash
URL=$(grep -oE 'https://[a-z0-9]+\.supabase\.co' bolao/loterias/js/config.js | head -1)
KEY=$(grep -oE 'sb_publishable_[A-Za-z0-9_-]+' bolao/loterias/js/config.js | head -1)
curl -s -X POST "$URL/rest/v1/rpc/lottery_public_open_draws" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d '{}'
```

Use esse resultado para confirmar o total de cotas e a grafia exata de um nome antes da seção 1.
