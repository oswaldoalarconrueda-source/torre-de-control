#!/bin/zsh
# Guarda cifrada en el Vault la clave de API de Smart Commerce (sck_…) de A un clic Guatemala, sin mostrarla ni escribirla en disco.
# Se crea en Smart: Herramientas para desarrolladores → Claves de API. Uso: zsh scripts/guardar-smart.sh
cd "$(dirname "$0")/.." || exit 1
read -s "k?Pega la clave de Smart (empieza por sck_; no se ve al pegar) y pulsa Enter: "
echo
k="${k//[[:space:]]/}"
[[ "$k" == *sck_* ]] || { echo "Lo pegado no tiene una clave sck_. No se guardó."; exit 1; }
SMART_CLAVE="sck_${k##*sck_}" node --env-file=.env scripts/push-smart.mjs
