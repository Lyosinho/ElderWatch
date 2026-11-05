#pragma once
// Conveniência APENAS para desenvolvimento: copie para include/secrets.h (ignorado pelo Git) e
// compile com -DEW_USE_SECRETS_H=1 para gravar valores iniciais na NVS no primeiro boot.
//
// Em uso real, NUNCA compile credenciais no binário: a mesma imagem de firmware é distribuída
// por OTA para todas as pulseiras. Configure cada pulseira pelo console serial USB:
//   wifi "Nome da rede" senha
//   api https://seu-servidor.exemplo.com
//   token ewd.EW-0001.<segredo>
#define EW_DEV_WIFI_SSID "MinhaRede"
#define EW_DEV_WIFI_PASS "minha-senha"
#define EW_DEV_API_URL "http://192.168.0.10:3000"
#define EW_DEV_DEVICE_TOKEN "ewd.EW-0001.cole-aqui-o-token-gerado-no-painel-xxxxxxxxxx"
