-- A quién llegó cada retiro de wallet (pedido del dueño, 26-dic-2026): en Nómina hay que ver a qué persona fue cada pago.
-- Effi lo da en «Solicitudes de retiro de Wallet» (titular de la cuenta bancaria destino, banco y lo que recibió).
-- Se guarda solo el nombre del titular y el banco; nunca la cédula ni el número de cuenta.
alter table public.app_wallet_retiros
  add column if not exists beneficiario text,
  add column if not exists banco_destino text,
  add column if not exists valor_recibido numeric,
  add column if not exists divisa_recibida text;
comment on column public.app_wallet_retiros.beneficiario is 'Titular de la cuenta bancaria a la que llegó el retiro (Effi: solicitud de retiro).';
comment on column public.app_wallet_retiros.valor_recibido is 'Lo que recibió el titular en la moneda de su cuenta (divisa_recibida).';
