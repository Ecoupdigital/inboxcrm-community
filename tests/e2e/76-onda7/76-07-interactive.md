# PROOF 76-07 — Mensagens interativas (uazapi-send /send/menu)
- uazapi-send DEPLOYADO com branch interativo (body.interactive -> /send/menu). Backward-compat.
- Smoke PROD (canal fake 00000000): text normal -> 404 "Canal não encontrado" (não-regressão, path text intacto);
  interactive {type:button,choices} -> mesmo 404 (branch interativo não crasha, valida canal igual).
- Envio interativo real não testado (REGRA DE OURO: zero mensagem a cliente). Montagem /send/menu por inspeção.
